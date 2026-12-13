// The universe layer for the star map — a lightweight index over the same
// "map systems.txt" the system loader parses (SystemData): every system's
// name, map position and jump links, without building the full System objects
// (the map charts the whole galaxy; the flight view builds one system at a
// time). Plus route plotting: the reference's DistanceMap::Plan reduced to
// this milestone's model (hyperdrive hops under the player's knowledge;
// jump-drive ranges, fuel and departure limits are Milestone 4+,
// docs/LIMITS.md).

import type { DataNode } from './DataNode.ts';
import { loadSystemsRoot } from './SystemData.ts';
import type { SystemTradeEntry } from '../game/System.ts';

export interface UniverseEntry {
  name: string;
  // The system's map position (the systems.txt "pos" line) — the reference's
  // System::Position on the star map.
  pos: { x: number; y: number };
  links: string[];
  // The system's government (the systems.txt "government" line) — the fleet
  // entry choice weighs neighbor governments against the fleet's; the planet
  // facts' government falls back to it (Planet.cpp:631-634 — "most planets
  // follow the government of the system they are in").
  government: string;
  // The system's own attributes (the "attributes" lines, System.cpp:170-171)
  // — the LocationFilter's system match unions them with the attributes of
  // the planet objects inside (LocationFilter.cpp:655-670). Optional: the
  // galaxy index always sets it, but test fixtures build minimal entries.
  attributes?: string[];
  // `hidden` (System.cpp:797-801): the system does not appear in view range
  // except when linked to a visited system — the Visit rule (PlayerInfo.cpp:
  // 3149-3156) marks a neighbor seen only when it is not hidden or the link
  // is known. `shrouded` (System.cpp:805-810): the system is not remembered
  // out of view — HasSeen drops it (PlayerInfo.cpp:3051-3096). Both feed the
  // knowledge gating the mission offers read (Game.ts's knowledge resolver).
  hidden?: boolean;
  shrouded?: boolean;
  // The names of the system's top-level objects (the named `object` nodes —
  // the landable planets; nested moons are scenery). The system-attribute
  // union reads them (LocationFilter.cpp:660-669).
  planetNames?: string[];
  // The system's trade lines (the "trade" lines, System.cpp:421-422) — the
  // economy layer (src/game/Economy.ts) builds every system's supply state
  // from this index, the way the reference's GameData loads every system at
  // startup. Empty when the system carries none (185 of the 685).
  trade: SystemTradeEntry[];
}

let universePromise: Promise<Map<string, UniverseEntry>> | null = null;

// The galaxy index over a parsed "map systems.txt" root — the loop the fetch
// runs (buildUniverse), exported so the headless tests can build the real
// galaxy from readFileSync the way the index tests do (SPEC-0040).
export function indexUniverse(root: DataNode): Map<string, UniverseEntry> {
  const entries = new Map<string, UniverseEntry>();
  for (const node of root.children) {
    if (node.tokenOr(0) !== 'system') continue;
    const name = node.tokenOr(1);
    if (!name || entries.has(name)) continue;
    const attributes: string[] = [];
    const planetNames: string[] = [];
    const entry: UniverseEntry = {
      name, pos: { x: 0, y: 0 }, links: [], government: '',
      attributes, hidden: false, shrouded: false, planetNames, trade: [],
    };
    for (const child of node.children) {
      const key = child.tokenOr(0);
      if (key === 'link') {
        const link = child.tokenOr(1);
        if (link && !entry.links.includes(link)) entry.links.push(link);
      } else if (key === 'government') {
        entry.government = child.tokenOr(1);
      } else if (key === 'attributes') {
        // One line may carry several attributes (System.cpp:170-171).
        for (let i = 1; i < child.getSize(); ++i) attributes.push(child.token(i));
      } else if (key === 'hidden') {
        entry.hidden = true;
      } else if (key === 'shrouded') {
        entry.shrouded = true;
      } else if (key === 'object') {
        // The named top-level objects — the landable planets (the same rule
        // as indexPlanetsToSystems below).
        const planetName = child.tokenOr(1);
        if (planetName) planetNames.push(planetName);
      } else if (key === 'trade' && child.getSize() >= 3) {
        // The system's base prices (System.cpp:421-422) — the economy's
        // per-system state is built from these (src/game/Economy.ts).
        const commodity = child.tokenOr(1);
        const base = child.value(2);
        const existing = entry.trade.find(t => t.commodity === commodity);
        if (existing) existing.base = base;
        else entry.trade.push({ commodity, base });
      } else if (key === 'pos' && child.getSize() >= 3) {
        const x = Number(child.tokenOr(1));
        const y = Number(child.tokenOr(2));
        if (Number.isFinite(x) && Number.isFinite(y)) entry.pos = { x, y };
      }
    }
    entries.set(name, entry);
  }
  return entries;
}

async function buildUniverse(onWarn?: (message: string) => void): Promise<Map<string, UniverseEntry>> {
  const root: DataNode = await loadSystemsRoot(onWarn);
  return indexUniverse(root);
}

// The galaxy index, memoized over the same fetch as the system loader.
export function loadUniverse(onWarn?: (message: string) => void): Promise<Map<string, UniverseEntry>> {
  if (!universePromise) {
    universePromise = buildUniverse(onWarn);
    // A failed attempt must not poison later attempts — the next call refetches.
    universePromise.catch(() => { universePromise = null; });
  }
  return universePromise;
}

// The planet → system index: every named planet of every system node in map
// systems.txt. The missions' deadlines need it — a relative deadline resolves
// from the jump count between the source and destination planets' systems
// (Mission.cpp:1639-1640, CalculateJumps) — and the star map's mission
// markers (MapPanel::DrawMissions). Memoized over the same fetch.
//
// In systems.txt a planet is a NAMED `object` node (the reference's System
// parses `object` children, System.cpp:174; there is no `planet` key in
// the file) — the name is the node's first quoted token, and unnamed objects
// (stars, scenery, moons) carry none. Nested moons are children of their
// parent object, not of the system, so they never enter the index (mission
// destinations are always top-level planets).
export function indexPlanetsToSystems(root: DataNode): Map<string, string> {
  const index = new Map<string, string>();
  for (const node of root.children) {
    if (node.tokenOr(0) !== 'system') continue;
    const systemName = node.tokenOr(1);
    if (!systemName) continue;
    for (const child of node.children) {
      if (child.tokenOr(0) !== 'object') continue;
      const planetName = child.tokenOr(1);
      // A named planet only — scenery objects carry no landable name.
      if (planetName && !index.has(planetName)) index.set(planetName, systemName);
    }
  }
  return index;
}

let planetSystemPromise: Promise<Map<string, string>> | null = null;

export function loadPlanetSystemIndex(onWarn?: (message: string) => void): Promise<Map<string, string>> {
  if (!planetSystemPromise) {
    planetSystemPromise = (async () => indexPlanetsToSystems(await loadSystemsRoot(onWarn)))();
    planetSystemPromise.catch(() => { planetSystemPromise = null; });
  }
  return planetSystemPromise;
}

// The full-chart hop count between two systems — breadth-first over the
// hyperlane links with NO knowledge gate (the reference's DistanceMap is the
// whole star chart; the seen/visited gate belongs to course plotting,
// planRoute, not to the mission's travel estimate). Null when either system
// is off the chart or no link path exists. SPEC-0040.
export function hopDistance(
  universe: Map<string, UniverseEntry>,
  from: string,
  to: string,
): number | null {
  if (!universe.has(from) || !universe.has(to)) return null;
  if (from === to) return 0;
  const reached = new Set<string>([from]);
  let level: string[] = [from];
  let hops = 0;
  while (level.length > 0) {
    ++hops;
    const next: string[] = [];
    for (const current of level) {
      const entry = universe.get(current);
      if (!entry) continue;
      for (const link of entry.links) {
        if (reached.has(link) || !universe.has(link)) continue;
        if (link === to) return hops;
        reached.add(link);
        next.push(link);
      }
    }
    level = next;
  }
  return null;
}

// The reference's Mission::CalculateJumps (Mission.cpp:1796-1842) reduced to
// this milestone's hyperlane model: the greedy nearest-first walk over the
// mission's waypoints, stopover systems and destination — each leg counted in
// full-chart hops (the reference counts travel DAYS, DistanceMap::Days; the
// repo's standing jump-count reduction, SPEC-0040 Deviations), an unreachable
// leg counting −1 ("to match previous behavior", :1831/:1838). The walk runs
// over the WHOLE chart, no knowledge gate: a new pilot's uncharted job
// destinations estimate like anyone's, so every relative deadline and
// payload-scaled payment instantiates (SPEC-0040.1/.2). Stopovers arrive as
// systems (the caller resolves the planet names through the planet→system
// index, skipping the ones it does not resolve). SPEC-0040.
export function estimateTripJumps(
  universe: Map<string, UniverseEntry>,
  from: string,
  to: string,
  waypointSystems: Iterable<string>,
  stopoverSystems: Iterable<string>,
): number {
  const destinations = [...waypointSystems, ...stopoverSystems];
  let current = from;
  let total = 0;
  while (destinations.length > 0) {
    // The reference's nearest-first pick (:1811-1823): the lowest reachable
    // leg wins; when none is reachable the FIRST destination is picked and
    // the leg counts −1 (:1826-1831).
    let best = -1;
    let bestHops = Infinity;
    for (let i = 0; i < destinations.length; ++i) {
      const hops = hopDistance(universe, current, destinations[i]);
      if (hops !== null && hops < bestHops) {
        best = i;
        bestHops = hops;
      }
    }
    if (best === -1) {
      total += -1;
      destinations.splice(0, 1);
      continue;
    }
    current = destinations[best];
    total += bestHops;
    destinations.splice(best, 1);
  }
  const finalHops = hopDistance(universe, current, to);
  total += finalHops ?? -1;
  return total;
}

// Plot a course from `from` to `to` over hyperlane links, under the
// reference's knowledge gate (DistanceMap::CheckLink, reduced to hyperdrives):
// a hop a→b is takeable when b is SEEN and at least one end is VISITED. So a
// route reaches one hop past the charted frontier and grows as the pilot
// visits systems (PlayerInfo::Visit marks a system and everything within the
// neighbor distance seen). The reference's search minimizes fuel, then days,
// then danger; hyperdrive fuel is a constant 100 per link
// (Outfit::DEFAULT_HYPERDRIVE_COST), which reduces to fewest hops — a
// breadth-first search. Returns the route in jump order (from … to), or null
// when no route exists under the gate.
export function planRoute(
  universe: Map<string, UniverseEntry>,
  visited: Set<string>,
  seen: Set<string>,
  from: string,
  to: string,
): string[] | null {
  if (!universe.has(from) || !universe.has(to)) return null;
  // Can never go where you don't know about.
  if (!seen.has(to)) return null;
  if (from === to) return [from];
  const previous = new Map<string, string>();
  const reached = new Set<string>([from]);
  const queue: string[] = [from];
  while (queue.length > 0) {
    const current = queue.shift()!;
    const entry = universe.get(current);
    if (!entry) continue;
    for (const link of entry.links) {
      if (reached.has(link)) continue;
      // The knowledge gate: the far end must be seen, and one of the two ends
      // visited (an unknown link is only trusted from a visited system).
      if (!seen.has(link)) continue;
      if (!visited.has(current) && !visited.has(link)) continue;
      reached.add(link);
      previous.set(link, current);
      if (link === to) {
        const route: string[] = [to];
        let cursor = current;
        while (cursor !== from) {
          const prev = previous.get(cursor);
          if (prev === undefined) return null;
          route.push(cursor);
          cursor = prev;
        }
        route.push(from);
        return route.reverse();
      }
      queue.push(link);
    }
  }
  return null;
}