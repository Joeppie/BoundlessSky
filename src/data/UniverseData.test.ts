// The universe layer's route plotting — mirrored from the reference's
// DistanceMap knowledge gate (endless-sky/source/DistanceMap.cpp CheckLink,
// reduced to hyperdrives): a hop is takeable when the far end is seen and one
// end is visited, so routes reach one hop past the charted frontier and grow
// as the pilot visits systems. Tests mirror the reference's route model, not
// this module's internals.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from './DataParser.ts';
import {
  estimateTripJumps, hopDistance, indexPlanetsToSystems, indexUniverse,
  planRoute, type UniverseEntry,
} from './UniverseData.ts';

function entry(name: string, links: string[]): UniverseEntry {
  return { name, pos: { x: 0, y: 0 }, links, government: '', trade: [] };
}

function galaxy(): Map<string, UniverseEntry> {
  return new Map([
    // Rutilicus — Menkent — Arcturus, and Rutilicus — Sol as a second branch.
    ['Rutilicus', entry('Rutilicus', ['Menkent', 'Sol'])],
    ['Menkent', entry('Menkent', ['Rutilicus', 'Arcturus'])],
    ['Arcturus', entry('Arcturus', ['Menkent'])],
    ['Sol', entry('Sol', ['Rutilicus'])],
  ]);
}

describe('planRoute (the reference DistanceMap gate, reduced to hyperdrives)', () => {
  it('routes one hop past the visited frontier into seen systems', () => {
    const visited = new Set(['Rutilicus']);
    const seen = new Set(['Rutilicus', 'Menkent', 'Sol']);
    expect(planRoute(galaxy(), visited, seen, 'Rutilicus', 'Menkent')).toEqual(['Rutilicus', 'Menkent']);
    expect(planRoute(galaxy(), visited, seen, 'Rutilicus', 'Sol')).toEqual(['Rutilicus', 'Sol']);
  });

  it('refuses a hop whose far end is unseen', () => {
    const visited = new Set(['Rutilicus']);
    const seen = new Set(['Rutilicus', 'Menkent']);
    expect(planRoute(galaxy(), visited, seen, 'Rutilicus', 'Arcturus')).toBeNull();
  });

  it('refuses a linked hop with neither end visited', () => {
    // Fresh pilot at Rutilicus: Menkent is seen but nothing beyond it is
    // takeable until a system besides Rutilicus is visited.
    const visited = new Set(['Rutilicus']);
    const seen = new Set(['Rutilicus', 'Menkent', 'Arcturus']);
    expect(planRoute(galaxy(), visited, seen, 'Rutilicus', 'Arcturus')).toBeNull();
  });

  it('grows the frontier as the pilot visits', () => {
    const visited = new Set(['Rutilicus', 'Menkent']);
    const seen = new Set(['Rutilicus', 'Menkent', 'Arcturus', 'Sol']);
    expect(planRoute(galaxy(), visited, seen, 'Rutilicus', 'Arcturus'))
      .toEqual(['Rutilicus', 'Menkent', 'Arcturus']);
  });

  it('routes from a visited system back through the chain', () => {
    const visited = new Set(['Arcturus', 'Rutilicus']);
    const seen = new Set(['Rutilicus', 'Menkent', 'Arcturus']);
    expect(planRoute(galaxy(), visited, seen, 'Arcturus', 'Rutilicus'))
      .toEqual(['Arcturus', 'Menkent', 'Rutilicus']);
  });

  it('the current system to itself is a one-step route', () => {
    expect(planRoute(galaxy(), new Set(['Rutilicus']), new Set(['Rutilicus']), 'Rutilicus', 'Rutilicus'))
      .toEqual(['Rutilicus']);
  });

  it('an unknown destination system has no route at all', () => {
    expect(planRoute(galaxy(), new Set(['Rutilicus']), new Set(['Rutilicus']), 'Rutilicus', 'Nowhere'))
      .toBeNull();
  });
});

describe('estimateTripJumps / hopDistance (the reference CalculateJumps, reduced — SPEC-0040.1/.2)', () => {
  // The mission's travel estimate: the greedy nearest-first walk over the
  // waypoints, stopover systems and destination across the WHOLE chart
  // (Mission.cpp:1796-1842 — no knowledge gate; the reference's unit is
  // travel days, this build's is hyperlane hops, SPEC-0040 Deviations), an
  // unreachable leg counting -1.
  it('counts the full-chart hops with no waypoints or stopovers', () => {
    expect(hopDistance(galaxy(), 'Rutilicus', 'Arcturus')).toBe(2);
    expect(hopDistance(galaxy(), 'Rutilicus', 'Rutilicus')).toBe(0);
    expect(hopDistance(galaxy(), 'Rutilicus', 'Nowhere')).toBeNull();
    expect(estimateTripJumps(galaxy(), 'Sol', 'Arcturus', [], [])).toBe(3);
  });

  it('walks the waypoints nearest-first, covering the whole trip', () => {
    // Sol → Arcturus direct is 3; with Arcturus as a waypoint the walk goes
    // Sol → Arcturus (3) and on to the destination Menkent (1) — 4, where
    // the direct Sol → Menkent count would be 2.
    expect(estimateTripJumps(galaxy(), 'Sol', 'Menkent', ['Arcturus'], [])).toBe(4);
  });

  it('counts an unreachable leg -1 and still resolves', () => {
    const isolated = new Map(galaxy());
    isolated.set('Iso', entry('Iso', []));
    // The waypoint leg to Iso counts -1 and the walk moves on; the final
    // Rutilicus → Sol leg is 1. Total 0.
    expect(estimateTripJumps(isolated, 'Rutilicus', 'Sol', ['Iso'], [])).toBe(0);
    // A destination reachable by no path: the leg alone, -1.
    expect(estimateTripJumps(isolated, 'Rutilicus', 'Iso', [], [])).toBe(-1);
  });

  it('estimates the real galaxy without any knowledge — the new pilot\'s case', () => {
    const root = parseData(readFileSync('endless-sky/data/map systems.txt', 'utf8'));
    const universe = indexUniverse(root);
    // Rutilicus links Arcturus directly (map systems.txt — the Rutilicus
    // node's link lines); the estimate reads the whole chart, so a pilot who
    // has never seen the destination estimates like anyone else (the old
    // charted-route count returned null here — the raw <date> the owner
    // reported).
    expect(hopDistance(universe, 'Rutilicus', 'Arcturus')).toBe(1);
    expect(estimateTripJumps(universe, 'Rutilicus', 'Arcturus', [], [])).toBe(1);
  });
});

describe('The planet → system index (map systems.txt)', () => {
  // The missions' deadlines and the star map's mission markers both resolve
  // planet names through this index. In systems.txt a planet is a NAMED
  // `object` node — there is no `planet` key in the file (the reference's
  // System parses `object` children, System.cpp:174).
  const root = parseData(readFileSync('endless-sky/data/map systems.txt', 'utf8'));
  const index = indexPlanetsToSystems(root);

  it('indexes the intro line\'s planets at their systems', () => {
    expect(index.get('New Boston')).toBe('Rutilicus');
    expect(index.get('New Greenland')).toBe('Arcturus');
  });

  it('skips unnamed objects — stars and scenery carry no name', () => {
    // Rutilicus's star and its scenery planets are unnamed object nodes;
    // the index holds only the named ones (its size is the count of named
    // objects, minus first-occurrence duplicates across systems).
    expect(index.size).toBeGreaterThan(100);
    for (const name of index.keys()) expect(name.length).toBeGreaterThan(0);
  });

  it('keeps the first system of a duplicated planet name', () => {
    // The reference never duplicates a planet name across systems (the file
    // is generated), but a duplicate must not overwrite the first entry.
    const dup = parseData(`
system One
	object "Shared"
		sprite planet/rock6
system Two
	object "Shared"
		sprite planet/rock6
`);
    const dupIndex = indexPlanetsToSystems(dup);
    expect(dupIndex.get('Shared')).toBe('One');
  });
});