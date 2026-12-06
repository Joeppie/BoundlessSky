// The planet loader — fetches and parses planets from the reference's
// `map planets.txt`. The file is memoized and indexed by name, so any planet
// can be loaded (the flight view loads every named planet of a system as a
// landing target; the start flow loads the start planet).

import { parseData } from './DataParser';
import type { DataNode } from './DataNode';
import { fetchText } from './fetchText';
import { parsePlanet, type Planet } from '../game/Planet';
import type { ConditionsStore } from '../game/ConditionsStore';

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
export async function loadPlanet(
  name: string,
  conditions: ConditionsStore,
  onWarn?: (message: string) => void,
): Promise<Planet> {
  const node = await planetNode(name, onWarn);
  return parsePlanet(node, conditions, onWarn);
}
