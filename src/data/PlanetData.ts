// The planet loader — fetches and parses planets from the reference's
// `map planets.txt`. The file is memoized and indexed by name, so any planet
// can be loaded (the flight view loads every named planet of a system as a
// landing target; the start flow loads the start planet).

import { parseData } from './DataParser';
import type { DataNode } from './DataNode';
import { fetchText } from './fetchText';
import { parsePlanet, type Planet } from '../game/Planet';
import type { ConditionsStore } from '../game/ConditionsStore';
import type { PlanetFacts } from '../game/LocationFilter';
import { indexPlanetsToSystems } from './UniverseData';
import { loadSystemsRoot } from './SystemData';
import { buildEdenPlanet, isEdenPlanet } from '../game/Eden';

const PLANETS_URL = 'data/map planets.txt';

let planetsPromise: Promise<DataNode> | null = null;
let planetIndex: Map<string, DataNode> | null = null;

function loadPlanetsFile(onWarn?: (message: string) => void): Promise<DataNode> {
  if (!planetsPromise) {
    const promise = (async () => {
      const text = await fetchText(PLANETS_URL);
      return parseData(text, { onWarn });
    })();
    // A failed attempt must not poison later attempts — the next call refetches.
    promise.catch(() => { if (planetsPromise === promise) planetsPromise = null; });
    planetsPromise = promise;
  }
  return planetsPromise;
}

// The name → node index, built once over the parsed tree: a lookup is a map
// hit instead of a linear scan over ~1000 planet nodes (the warp picker and
// the flight scene resolve dozens of planet specs per visit).
async function planetNode(name: string, onWarn?: (message: string) => void): Promise<DataNode> {
  const root = await loadPlanetsFile(onWarn);
  if (!planetIndex) {
    planetIndex = new Map();
    for (const node of root.children) {
      if (node.tokenOr(0) === 'planet') {
        const key = node.tokenOr(1);
        if (key && !planetIndex.has(key)) planetIndex.set(key, node);
      }
    }
  }
  const node = planetIndex.get(name);
  if (!node) throw new Error(`planet "${name}" not found in map planets.txt`);
  return node;
}

// The set of planet names the file defines — the spec half of this build's
// landability rule: a mission destination names a landable planet only when
// this set holds it and the system file places it as a top-level object (the
// offer step's destination fallback, Mission.resolveDestinationFallback, and
// its Game.ts caller). Memoized over the same fetch as the index above.
let specNamesPromise: Promise<Set<string>> | null = null;

export function loadPlanetSpecNames(onWarn?: (message: string) => void): Promise<Set<string>> {
  if (!specNamesPromise) {
    const promise = loadPlanetsFile(onWarn).then(root => {
      const names = new Set<string>();
      for (const node of root.children) {
        if (node.tokenOr(0) === 'planet') {
          const key = node.tokenOr(1);
          if (key) names.add(key);
        }
      }
      return names;
    });
    specNamesPromise = promise;
    // A failed attempt must not poison later attempts — the next call refetches.
    specNamesPromise.catch(() => { if (specNamesPromise === promise) specNamesPromise = null; });
  }
  return specNamesPromise;
}

// Load the planet named by the start scenario. The result is re-parsed per
// call (the description conditions evaluate against the LIVE conditions store).
//
// Eden Prime (SPEC-0045) resolves ahead of the file lookup: the debug test
// system's planet exists only in TypeScript, never in map planets.txt.
export async function loadPlanet(
  name: string,
  conditions: ConditionsStore,
  onWarn?: (message: string) => void,
): Promise<Planet> {
  if (isEdenPlanet(name)) return buildEdenPlanet(conditions, onWarn);
  const node = await planetNode(name, onWarn);
  return parsePlanet(node, conditions, onWarn);
}

// The planet-facts index the LocationFilter matches against (gap #8): every
// named planet of map planets.txt with the four facts a filter reads —
// its attributes, its government, its system and whether its port offers
// missions. One memoized parse of the file plus the planet→system index over
// systems.txt; the LocationContext (Game.ts) wraps it in the full
// LocationContext with the distance function and the visited sets.
//
// The facts and the reference's readings:
//   - attributes: the planet's `attributes` line (Planet.cpp:247-248).
//   - government: the explicit `government` line when the planet carries one
//     (117 of the 613 at this pin — mostly "Uninhabited"); '' when the
//     planet carries none — the LocationContext builder (Game.ts) applies
//     the reference's fallback to the system's government there (Planet.cpp:
//     631-634 — "most planets follow the government of the system they are
//     in"), since it holds the universe index.
//   - system: the planet→system index (the object placement in systems.txt).
//   - hasSpaceport: the mission-offering port. A `spaceport` line grants the
//     default port, whose services are ALL (Port.cpp:193-198 —
//     LoadDefaultSpaceport); a `port` block carries explicit `services`
//     lines (Port.cpp:78-92 — "offers missions" / "all" both offer); a
//     planet with neither has no port (the station planets are the exceptions
//     with an explicit port block).

// Pure build: the planet-facts map from a parsed map planets.txt root plus the
// planet→system index. Extracted so the loader and the tests share one parse.
export function buildPlanetFacts(root: DataNode, planetSystem: Map<string, string>): Map<string, PlanetFacts> {
  const facts = new Map<string, PlanetFacts>();
  for (const node of root.children) {
    if (node.tokenOr(0) !== 'planet') continue;
    const name = node.tokenOr(1);
    if (!name || facts.has(name)) continue;
    const attributes: string[] = [];
    let government: string | null = null;
    let hasSpaceport = false;
    for (const child of node.children) {
      const key = child.tokenOr(0);
      if (key === 'attributes') {
        for (let i = 1; i < child.getSize(); ++i) attributes.push(child.token(i));
      } else if (key === 'government' && child.getSize() >= 2) {
        government = child.token(1);
      } else if (key === 'spaceport') {
        hasSpaceport = true;
      } else if (key === 'port') {
        // An explicit port block: the services lines decide (Port.cpp:
        // 78-92). A port with no services line offers nothing.
        for (const grand of child.children) {
          if (grand.tokenOr(0) !== 'services') continue;
          for (let i = 1; i < grand.getSize(); ++i) {
            const value = grand.token(i);
            if (value === 'offers missions' || value === 'all') hasSpaceport = true;
          }
        }
      }
    }
    const system = planetSystem.get(name);
    facts.set(name, { attributes, government: government ?? '', system, hasSpaceport });
  }
  return facts;
}

// The star map's service listing (SPEC-0049): which planets sell ships and
// which sell outfits — the reference's MapPlanetCard reads (MapPlanetCard.cpp:
// 51-52, HasShipyard/HasOutfitter, Planet.cpp:566-570/:599-602). The
// reference gates on a non-empty sales list AND the access condition; the
// port's reduction is the named-key test alone — the same one the Planet
// carries (planetHasOutfitter, src/game/Planet.ts:222-231 — no planet at this
// pin sets an access condition), and the shop screens read the stock.
export interface PlanetServices {
  hasShipyard: boolean;
  hasOutfitter: boolean;
}

// Pure build: the shipyard/outfitter presence per named planet of a parsed
// map planets.txt root. Extracted so the loader and the tests share one
// parse, the way buildPlanetFacts above is.
export function buildPlanetServices(root: DataNode): Map<string, PlanetServices> {
  const services = new Map<string, PlanetServices>();
  for (const node of root.children) {
    if (node.tokenOr(0) !== 'planet') continue;
    const name = node.tokenOr(1);
    if (!name || services.has(name)) continue;
    let hasShipyard = false;
    let hasOutfitter = false;
    for (const child of node.children) {
      const key = child.tokenOr(0);
      if (key === 'shipyard') hasShipyard = true;
      else if (key === 'outfitter') hasOutfitter = true;
    }
    services.set(name, { hasShipyard, hasOutfitter });
  }
  return services;
}

let planetServicesPromise: Promise<Map<string, PlanetServices>> | null = null;

// The memoized services index over the same fetch as the planet facts above.
export function loadPlanetServices(onWarn?: (message: string) => void): Promise<Map<string, PlanetServices>> {
  if (!planetServicesPromise) {
    const promise = loadPlanetsFile(onWarn).then(buildPlanetServices);
    planetServicesPromise = promise;
    // A failed attempt must not poison later attempts — the next call refetches.
    planetServicesPromise.catch(() => { planetServicesPromise = null; });
  }
  return planetServicesPromise;
}

let planetFactsPromise: Promise<Map<string, PlanetFacts>> | null = null;

export function loadPlanetFacts(onWarn?: (message: string) => void): Promise<Map<string, PlanetFacts>> {
  if (!planetFactsPromise) {
    const promise = (async () => {
      const [root, planetSystem] = await Promise.all([
        loadPlanetsFile(onWarn),
        // The planet→system index over the same memoized systems.txt fetch
        // the universe index uses.
        loadSystemsRoot(onWarn).then(indexPlanetsToSystems),
      ]);
      return buildPlanetFacts(root, planetSystem);
    })();
    planetFactsPromise = promise;
    // A failed attempt must not poison later attempts — the next call refetches.
    planetFactsPromise.catch(() => { planetFactsPromise = null; });
  }
  return planetFactsPromise;
}
