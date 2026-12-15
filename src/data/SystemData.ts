// The system loader — fetches and parses a system from the reference's
// "map systems.txt". The file is fetched and parsed once (memoized), and a
// name → node index is built over the parsed tree so a lookup is a map hit
// instead of a linear scan over ~3000 system nodes. Parsed System results are
// cached per name: parseSystem is deterministic given the (also memoized)
// minable resolver, so every caller of loadSystem("X") gets the same object.
// Same bounded-fetch pattern as the planet/shipyard loaders: a stalled fetch
// shows an error state, never a silent hang.

import { parseData } from './DataParser';
import type { DataNode } from './DataNode';
import { fetchText } from './fetchText';
import { parseSystem, type System } from '../game/System';
import { isEdenSystem, loadEdenSystem } from '../game/Eden';

const SYSTEMS_URL = 'data/map systems.txt';

let systemsPromise: Promise<DataNode> | null = null;
let systemIndex: Map<string, DataNode> | null = null;
const systemCache = new Map<string, System>();

// The parsed "map systems.txt" tree, memoized — the universe map's lightweight
// index (UniverseData) walks the same tree instead of refetching the file.
export function loadSystemsRoot(onWarn?: (message: string) => void): Promise<DataNode> {
  return loadSystemsFile(onWarn);
}

function loadSystemsFile(onWarn?: (message: string) => void): Promise<DataNode> {
  if (!systemsPromise) {
    const promise = (async () => {
      const text = await fetchText(SYSTEMS_URL);
      return parseData(text, { onWarn });
    })();
    // A failed attempt must not poison later attempts — the next call refetches.
    promise.catch(() => { if (systemsPromise === promise) systemsPromise = null; });
    systemsPromise = promise;
  }
  return systemsPromise;
}

async function systemNode(name: string, onWarn?: (message: string) => void): Promise<DataNode> {
  const root = await loadSystemsFile(onWarn);
  if (!systemIndex) {
    systemIndex = new Map();
    for (const node of root.children) {
      if (node.tokenOr(0) === 'system') {
        const key = node.tokenOr(1);
        if (key && !systemIndex.has(key)) systemIndex.set(key, node);
      }
    }
  }
  const node = systemIndex.get(name);
  if (!node) throw new Error(`system "${name}" not found in map systems.txt`);
  return node;
}

// Load one system by name. Throws a clear error when the system is missing.
// Pass `resolveMinable` to resolve minable names to sprite names (e.g. from
// the harvesting minables registry). Results are cached per name.
//
// Eden (SPEC-0045) resolves ahead of the file lookup: the debug test system
// exists only in TypeScript, never in map systems.txt, so the universe index
// and the star map never carry it — only the debug warp reaches it.
export async function loadSystem(
  name: string,
  onWarn?: (message: string) => void,
  resolveMinable?: (minableName: string) => string | null,
): Promise<System> {
  if (isEdenSystem(name)) return loadEdenSystem(onWarn);
  const cached = systemCache.get(name);
  if (cached) return cached;
  const node = await systemNode(name, onWarn);
  const system = parseSystem(node, { onWarn, resolveMinable });
  systemCache.set(name, system);
  return system;
}

// The neighbor systems of `system` (its `link` lines), in file order.
export function jumpNeighbors(system: System): string[] {
  return system.links;
}