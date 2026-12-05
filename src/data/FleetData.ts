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
import { inheritFromBase, parseShip, type Ship } from '../game/Ship';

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

// Every file in the reference data tree that defines top-level `ship` nodes —
// the ship files, the variant files (a variant node names only what it
// changes and inherits the rest from its base, Ship.cpp:937), and the mission
// files that define the hulls their NPCs fly. The reference loads all of them
// into one catalog; so do we.
const SHIP_FILES = [
  '/content/data/avgi/avgi ships.txt',
  '/content/data/avgi/windjammers.txt',
  '/content/data/bunrodea/bunrodea ships.txt',
  '/content/data/coalition/coalition ships.txt',
  '/content/data/drak/drak ships.txt',
  '/content/data/drak/indigenous.txt',
  '/content/data/gegno/gegno ships.txt',
  '/content/data/hai/hai ships.txt',
  '/content/data/human/deep missions.txt',
  '/content/data/human/derelicts.txt',
  '/content/data/human/free worlds 0 prologue.txt',
  '/content/data/human/free worlds 1 start.txt',
  '/content/data/human/free worlds 3 reconciliation.txt',
  '/content/data/human/free worlds side plots.txt',
  '/content/data/human/human missions.txt',
  '/content/data/human/intro missions.txt',
  '/content/data/human/kestrel.txt',
  '/content/data/human/marauders.txt',
  '/content/data/human/ships.txt',
  '/content/data/human/syndicate jobs.txt',
  '/content/data/human/variants.txt',
  '/content/data/iije/iije.txt',
  '/content/data/incipias/incipias first contact.txt',
  '/content/data/incipias/incipias ships.txt',
  '/content/data/incipias/tace mesa.txt',
  '/content/data/kahet/aberrant ships.txt',
  '/content/data/kahet/beyond patir assets.txt',
  '/content/data/kahet/kahet missions.txt',
  '/content/data/kahet/kahet ships.txt',
  '/content/data/korath/korath missions.txt',
  '/content/data/korath/korath ships.txt',
  '/content/data/korath/korath variants.txt',
  '/content/data/korath/nanobots.txt',
  '/content/data/persons.txt',
  '/content/data/pug/pug ships.txt',
  '/content/data/quarg/quarg ships.txt',
  '/content/data/remnant/remnant 1 introduction.txt',
  '/content/data/remnant/remnant jobs.txt',
  '/content/data/remnant/remnant ships.txt',
  '/content/data/rulei/rulei ships.txt',
  '/content/data/sheragi/archaeology missions.txt',
  '/content/data/sheragi/sheragi ships.txt',
  '/content/data/starts.txt',
  '/content/data/successors/predecessors.txt',
  '/content/data/successors/successor ships.txt',
  '/content/data/successors/successor variants.txt',
  '/content/data/vyrmeid/vyrmeid.txt',
  '/content/data/wanderer/wanderer ships.txt',
  '/content/data/wanderer/wanderers start.txt',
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

// The full ship catalog — every file that defines ship nodes, so any fleet
// variant's hull names resolve (the reference resolves against all of its
// data). Two passes: plain `ship "Name"` nodes first, then variant nodes
// (`ship "Base" "Variant name"`), which inherit everything they do not state
// from their base (Ship.cpp:937, 964-975). Ships a file does not define are
// skipped by the spawner, as the reference skips invalid models (Fleet.cpp
// :515). Memoized; a failed attempt does not poison.
export function loadShipCatalog(onWarn?: (message: string) => void): Promise<Map<string, Ship>> {
  if (!catalogPromise) {
    const promise = (async () => {
      const texts = await Promise.all(SHIP_FILES.map((url) => fetchText(url).catch(() => '')));
      const ships = new Map<string, Ship>();
      const variants: { node: DataNode }[] = [];
      for (const text of texts) {
        if (!text) continue;
        const root = parseData(text, { onWarn });
        for (const node of root.children) {
          if (node.tokenOr(0) !== 'ship') continue;
          if (node.getSize() >= 3) {
            variants.push({ node });
            continue;
          }
          const ship = parseShip(node, onWarn);
          if (ship.isValid) ships.set(ship.name, ship);
        }
      }
      for (const { node } of variants) {
        const base = ships.get(node.tokenOr(1));
        const ship = parseShip(node, onWarn);
        if (!ship.isValid) continue;
        ship.name = node.tokenOr(2) || ship.name;
        if (base) inheritFromBase(ship, base);
        ships.set(ship.name, ship);
      }
      return ships;
    })();
    promise.catch(() => { if (catalogPromise === promise) catalogPromise = null; });
    catalogPromise = promise;
  }
  return catalogPromise;
}