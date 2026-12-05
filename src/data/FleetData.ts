// The fleet definitions and the ship catalog — the data the reference's fleets
// are built from (Fleet.h/.cpp): every faction's fleet file defines fleets
// (government, personality, weighted variants of hulls), and the ship catalog
// resolves a variant's hull names to models with sprites and movement stats.
//
// The reference discovers these files by scanning its data directory at boot;
// this loader enumerates the same files (the pattern the other loaders use —
// a bounded fetch per concern) and loads them lazily, memoized, so a failed
// fetch can be retried and the boot path stays light.
//
// What a fleet node carries (Fleet.cpp:62 Load):
//   - `government` — the fleet's government;
//   - `personality` — a block of trait lines (lingering, surveillance,
//     derelict, unrestricted, ...); only the traits that move ships are read;
//   - `variant <weight>` — a weighted list of hulls and counts;
//   - `names` / `fighters` / `formation` / `cargo` — phrase names, formations
//     and cargo: not read (no phrase loader, no formation flying, no cargo).

import { parseData } from './DataParser';
import type { DataNode } from './DataNode';
import { fetchText } from './fetchText';
import { parseShip, type Ship } from '../game/Ship';

// One weighted variant: the hulls it spawns and how often the variant occurs.
export interface FleetVariant {
  weight: number;
  ships: { name: string; count: number }[];
}

// A parsed fleet definition.
export interface FleetDefinition {
  name: string;
  // The government the fleet flies for ('' when the node names none — the
  // reference refuses to spawn such fleets, Fleet.cpp:2060).
  government: string;
  variants: FleetVariant[];
  // The personality trait tokens (movement-relevant ones are acted on).
  personality: string[];
}

// The faction fleet files (every file in the reference data tree that defines
// fleets — `grep '^fleet ' data/`), and the ship files that complete the
// catalog a variant's hull names resolve against.
const FLEET_FILES = [
  '/content/data/avgi/avgi fleets.txt',
  '/content/data/bunrodea/bunrodea.txt',
  '/content/data/coalition/coalition.txt',
  '/content/data/drak/indigenous.txt',
  '/content/data/gegno/gegno fleets.txt',
  '/content/data/hai/hai fleets.txt',
  '/content/data/human/campaign events.txt',
  '/content/data/human/derelicts.txt',
  '/content/data/human/fleets.txt',
  '/content/data/iije/iije.txt',
  '/content/data/incipias/incipias.txt',
  '/content/data/kahet/aberrant.txt',
  '/content/data/kahet/beyond patir assets.txt',
  '/content/data/kahet/kahet.txt',
  '/content/data/korath/korath.txt',
  '/content/data/korath/nanobots.txt',
  '/content/data/pug/pug.txt',
  '/content/data/quarg/quarg.txt',
  '/content/data/remnant/remnant.txt',
  '/content/data/successors/successor fleets.txt',
  '/content/data/vyrmeid/vyrmeid.txt',
  '/content/data/wanderer/wanderers start.txt',
  '/content/data/wanderer/wanderers.txt',
];

const SHIP_FILES = [
  '/content/data/avgi/avgi ships.txt',
  '/content/data/bunrodea/bunrodea ships.txt',
  '/content/data/coalition/coalition ships.txt',
  '/content/data/drak/drak ships.txt',
  '/content/data/gegno/gegno ships.txt',
  '/content/data/hai/hai ships.txt',
  '/content/data/human/ships.txt',
  '/content/data/incipias/incipias ships.txt',
  '/content/data/kahet/aberrant ships.txt',
  '/content/data/kahet/kahet ships.txt',
  '/content/data/korath/korath ships.txt',
  '/content/data/pug/pug ships.txt',
  '/content/data/quarg/quarg ships.txt',
  '/content/data/remnant/remnant ships.txt',
  '/content/data/rulei/rulei ships.txt',
  '/content/data/sheragi/sheragi ships.txt',
  '/content/data/successors/successor ships.txt',
  '/content/data/wanderer/wanderer ships.txt',
];

// Pure parse: one `fleet` node into a definition. Exported so tests can feed
// the real files in.
export function parseFleetNode(node: DataNode, onWarn?: (message: string) => void): FleetDefinition {
  const def: FleetDefinition = {
    name: node.tokenOr(1),
    government: '',
    variants: [],
    personality: [],
  };
  for (const child of node.children) {
    const key = child.tokenOr(0);
    if (key === 'government') {
      def.government = child.tokenOr(1);
    } else if (key === 'personality') {
      // The traits are the tokens of the block's lines.
      for (const token of child.tokens) {
        if (token !== 'personality') def.personality.push(token);
      }
      for (const grand of child.children) {
        for (const token of grand.tokens) def.personality.push(token);
      }
    } else if (key === 'variant') {
      const weight = Math.max(1, Number(child.tokenOr(1)) || 1);
      const ships: { name: string; count: number }[] = [];
      for (const hull of child.children) {
        const name = hull.tokenOr(0);
        if (!name) continue;
        ships.push({ name, count: Math.max(1, Number(hull.tokenOr(1)) || 1) });
      }
      if (ships.length === 0) {
        onWarn?.(`fleet "${def.name}": variant with no ships (line ${child.lineNumber})`);
        continue;
      }
      def.variants.push({ weight, ships });
    } else if (key === 'add' || key === 'remove') {
      // The reference merges variants across files with add/remove; the enum-
      // erated file list loads each fleet once, so there is nothing to merge.
      continue;
    }
    // names / fighters / formation / cargo: not read (see the header note).
  }
  if (def.variants.length === 0) {
    onWarn?.(`fleet "${def.name}": contains no variants`);
  }
  return def;
}

let fleetPromise: Promise<Map<string, FleetDefinition>> | null = null;
let catalogPromise: Promise<Map<string, Ship>> | null = null;

// Load every fleet definition, later files replacing same-named fleets (the
// reference's repeated Load replaces the variants). Memoized; a failed attempt
// does not poison later ones.
export function loadFleetDefinitions(onWarn?: (message: string) => void): Promise<Map<string, FleetDefinition>> {
  if (!fleetPromise) {
    const promise = (async () => {
      const texts = await Promise.all(FLEET_FILES.map((url) => fetchText(url).catch(() => '')));
      const defs = new Map<string, FleetDefinition>();
      for (const text of texts) {
        if (!text) continue;
        const root = parseData(text, { onWarn });
        for (const node of root.children) {
          if (node.tokenOr(0) !== 'fleet') continue;
          const def = parseFleetNode(node, onWarn);
          if (def.name) defs.set(def.name, def);
        }
      }
      return defs;
    })();
    promise.catch(() => { if (fleetPromise === promise) fleetPromise = null; });
    fleetPromise = promise;
  }
  return fleetPromise;
}

// The full ship catalog — every faction's ships.txt, so any fleet variant's
// hull names resolve (the reference resolves against all of its data). Ships
// a file does not define are skipped by the spawner, as the reference skips
// invalid models (Fleet.cpp:515). Memoized; a failed attempt does not poison.
export function loadShipCatalog(onWarn?: (message: string) => void): Promise<Map<string, Ship>> {
  if (!catalogPromise) {
    const promise = (async () => {
      const texts = await Promise.all(SHIP_FILES.map((url) => fetchText(url).catch(() => '')));
      const ships = new Map<string, Ship>();
      for (const text of texts) {
        if (!text) continue;
        const root = parseData(text, { onWarn });
        for (const node of root.children) {
          if (node.tokenOr(0) !== 'ship') continue;
          const ship = parseShip(node, onWarn);
          if (ship.isValid) ships.set(ship.name, ship);
        }
      }
      return ships;
    })();
    promise.catch(() => { if (catalogPromise === promise) catalogPromise = null; });
    catalogPromise = promise;
  }
  return catalogPromise;
}