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
//   - `names` / `fighters` — phrase names for the fleet's ships (and its
//     carried fighters): the phrase key, applied at spawn by the spawner
//     (Fleet.cpp:89-105, 526-528 — see src/game/Traffic.ts);
//   - `formation` / `cargo` — formations and cargo: not read (no formation
//     flying, no cargo — docs/LIMITS.md).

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
  // The `names` phrase key (Fleet.cpp:89-90): the phrase the traffic ships'
  // given names draw from ('' when the fleet names none — the reference then
  // leaves the given name empty, and the display falls back to the model
  // name, Engine.cpp:126-131).
  namesPhrase: string;
  // The `fighters` phrase key (Fleet.cpp:91-105): the phrase the carried
  // fighters' names draw from — used for a hull that can be carried (its
  // category is a "bay type", categories.txt) when the fleet states one.
  fighterNames: string;
  // The `fighters` block's `personality` (Fleet.cpp:100-101): the traits the
  // carried fighters fly by instead of the fleet's, when stated (null when
  // the block carries none — Personality::IsDefined, Personality.cpp:183).
  fighterPersonality: string[] | null;
}

// The faction fleet files (every file in the reference data tree that defines
// fleets — `grep '^fleet ' data/`), and the ship files that complete the
// catalog a variant's hull names resolve against.
export const FLEET_FILES = [
  'data/avgi/avgi fleets.txt',
  'data/bunrodea/bunrodea.txt',
  'data/coalition/coalition.txt',
  'data/drak/indigenous.txt',
  'data/gegno/gegno fleets.txt',
  'data/hai/hai fleets.txt',
  'data/human/campaign events.txt',
  'data/human/derelicts.txt',
  'data/human/fleets.txt',
  'data/iije/iije.txt',
  'data/incipias/incipias.txt',
  'data/kahet/aberrant.txt',
  'data/kahet/beyond patir assets.txt',
  'data/kahet/kahet.txt',
  'data/korath/korath.txt',
  'data/korath/nanobots.txt',
  'data/pug/pug.txt',
  'data/quarg/quarg.txt',
  'data/remnant/remnant.txt',
  'data/successors/successor fleets.txt',
  'data/vyrmeid/vyrmeid.txt',
  'data/wanderer/wanderers start.txt',
  'data/wanderer/wanderers.txt',
];

// Every file in the reference data tree that defines top-level `ship` nodes —
// the ship files, the variant files (a variant node names only what it
// changes and inherits the rest from its base, Ship.cpp:937), and the mission
// files that define the hulls their NPCs fly. The reference loads all of them
// into one catalog; so do we. Exported so the tests (and Eden's full-catalog
// stock, SPEC-0045) build the catalog from the same file list.
export const SHIP_FILES = [
  'data/avgi/avgi ships.txt',
  'data/avgi/windjammers.txt',
  'data/bunrodea/bunrodea ships.txt',
  'data/coalition/coalition ships.txt',
  'data/drak/drak ships.txt',
  'data/drak/indigenous.txt',
  'data/gegno/gegno ships.txt',
  'data/hai/hai ships.txt',
  'data/human/deep missions.txt',
  'data/human/derelicts.txt',
  'data/human/free worlds 0 prologue.txt',
  'data/human/free worlds 1 start.txt',
  'data/human/free worlds 3 reconciliation.txt',
  'data/human/free worlds side plots.txt',
  'data/human/human missions.txt',
  'data/human/intro missions.txt',
  'data/human/kestrel.txt',
  'data/human/marauders.txt',
  'data/human/ships.txt',
  'data/human/syndicate jobs.txt',
  'data/human/variants.txt',
  'data/iije/iije.txt',
  'data/incipias/incipias first contact.txt',
  'data/incipias/incipias ships.txt',
  'data/incipias/tace mesa.txt',
  'data/kahet/aberrant ships.txt',
  'data/kahet/beyond patir assets.txt',
  'data/kahet/kahet missions.txt',
  'data/kahet/kahet ships.txt',
  'data/korath/korath missions.txt',
  'data/korath/korath ships.txt',
  'data/korath/korath variants.txt',
  'data/korath/nanobots.txt',
  'data/persons.txt',
  'data/pug/pug ships.txt',
  'data/quarg/quarg ships.txt',
  'data/remnant/remnant 1 introduction.txt',
  'data/remnant/remnant jobs.txt',
  'data/remnant/remnant ships.txt',
  'data/rulei/rulei ships.txt',
  'data/sheragi/archaeology missions.txt',
  'data/sheragi/sheragi ships.txt',
  'data/starts.txt',
  'data/successors/predecessors.txt',
  'data/successors/successor ships.txt',
  'data/successors/successor variants.txt',
  'data/vyrmeid/vyrmeid.txt',
  'data/wanderer/wanderer ships.txt',
  'data/wanderer/wanderers start.txt',
];

// Pure parse: one `fleet` node into a definition. Exported so tests can feed
// the real files in.
export function parseFleetNode(node: DataNode, onWarn?: (message: string) => void): FleetDefinition {
  const def: FleetDefinition = {
    name: node.tokenOr(1),
    government: '',
    variants: [],
    personality: [],
    namesPhrase: '',
    fighterNames: '',
    fighterPersonality: null,
  };
  for (const child of node.children) {
    const key = child.tokenOr(0);
    const hasValue = child.getSize() >= 2;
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
    } else if (key === 'names' && hasValue) {
      // The fleet's ship-name phrase (Fleet.cpp:89-90).
      def.namesPhrase = child.tokenOr(1);
    } else if (key === 'fighters' && (hasValue || child.hasChildren())) {
      // The carried fighters' name phrase and personality (Fleet.cpp:91-105):
      // a value key, and/or a block with `names` and `personality` children.
      if (hasValue) def.fighterNames = child.tokenOr(1);
      for (const grand of child.children) {
        const fighterKey = grand.tokenOr(0);
        if (fighterKey === 'names' && grand.getSize() >= 2) {
          def.fighterNames = grand.tokenOr(1);
        } else if (fighterKey === 'personality') {
          def.fighterPersonality = def.fighterPersonality ?? [];
          for (const token of grand.tokens) {
            if (token !== 'personality') def.fighterPersonality.push(token);
          }
          for (const inner of grand.children) {
            for (const token of inner.tokens) def.fighterPersonality.push(token);
          }
        }
      }
    }
    // formation / cargo: not read (see the header note).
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
// :515). Extracted as a pure function over the fetched texts so the tests
// (and Eden's full-catalog stock, SPEC-0045) share the one build.
export function buildShipCatalog(texts: string[], onWarn?: (message: string) => void): Map<string, Ship> {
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
}

// Memoized; a failed attempt does not poison.
export function loadShipCatalog(onWarn?: (message: string) => void): Promise<Map<string, Ship>> {
  if (!catalogPromise) {
    const promise = (async () => {
      const texts = await Promise.all(SHIP_FILES.map((url) => fetchText(url).catch(() => '')));
      return buildShipCatalog(texts, onWarn);
    })();
    promise.catch(() => { if (catalogPromise === promise) catalogPromise = null; });
    catalogPromise = promise;
  }
  return catalogPromise;
}