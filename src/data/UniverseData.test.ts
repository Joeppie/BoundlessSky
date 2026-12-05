// The universe layer's route plotting — mirrored from the reference's
// DistanceMap knowledge gate (endless-sky/source/DistanceMap.cpp CheckLink,
// reduced to hyperdrives): a hop is takeable when the far end is seen and one
// end is visited, so routes reach one hop past the charted frontier and grow
// as the pilot visits systems. Tests mirror the reference's route model, not
// this module's internals.

import { describe, expect, it } from 'vitest';
import { planRoute, type UniverseEntry } from './UniverseData.ts';

function entry(name: string, links: string[]): UniverseEntry {
  return { name, pos: { x: 0, y: 0 }, links, government: '' };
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