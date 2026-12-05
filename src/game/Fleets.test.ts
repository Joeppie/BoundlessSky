// The fleet system's pure logic: variant choice, the entry roll, the seeded
// system-entry placement and the roam choice (src/game/Fleets.ts, ported from
// Fleet.cpp and AI.cpp:2102-2186).

import { describe, it, expect } from 'vitest';
import {
  canJump,
  chooseRoam,
  enterIntent,
  isDerelict,
  isLingering,
  isSurveillance,
  lingerSeconds,
  pickVariant,
  rollArrivalFleets,
  rollSeededFleets,
  type FleetWorld,
} from './Fleets';
import type { FleetDefinition } from '../data/FleetData';
import { Ship } from './Ship';

function def(overrides: Partial<FleetDefinition> = {}): FleetDefinition {
  return {
    name: 'Test Fleet',
    government: 'Republic',
    variants: [{ weight: 1, ships: [{ name: 'Shuttle', count: 2 }] }],
    personality: [],
    ...overrides,
  };
}

function ship(name: string, attributes: Record<string, number> = {}): Ship {
  const s = new Ship();
  s.name = name;
  s.attributes = attributes;
  return s;
}

const planet = (name: string, inhabited = true) => ({
  name,
  x: 100,
  y: 0,
  radius: 50,
  inhabited,
  government: 'Republic',
});

const world = (links: { name: string; dx: number; dy: number }[] = [], planets = [planet('Here')]): FleetWorld => ({
  links,
  planets,
  center: { x: 0, y: 0 },
  minFleetPeriod: 600,
});

describe('personality traits', () => {
  it('reads the movement-relevant traits', () => {
    expect(isDerelict(['derelict'])).toBe(true);
    expect(isSurveillance(['surveillance', 'lingering'])).toBe(true);
    expect(isLingering(['lingering'])).toBe(true);
    expect(isDerelict(['heroic'])).toBe(false);
  });

  it('a lingering ship stays for a quarter of the minimum period', () => {
    expect(lingerSeconds(600)).toBe(150);
    expect(lingerSeconds(4)).toBe(5);
  });
});

describe('pickVariant', () => {
  it('chooses by weight', () => {
    const d = def({
      variants: [
        { weight: 1, ships: [{ name: 'A', count: 1 }] },
        { weight: 9, ships: [{ name: 'B', count: 1 }] },
      ],
    });
    let b = 0;
    for (let i = 0; i < 200; i += 1) {
      const ships = pickVariant(d, Math.random);
      if (ships?.[0]?.name === 'B') b += 1;
    }
    expect(b).toBeGreaterThan(100);
  });

  it('returns null for a fleet with no variants', () => {
    expect(pickVariant(def({ variants: [] }), Math.random)).toBeNull();
  });
});

describe('canJump', () => {
  it('is true when a hull has a hyperdrive or jump drive', () => {
    const catalog = new Map<string, Ship>([
      ['Hyper', ship('Hyper', { hyperdrive: 1 })],
      ['Jumpy', ship('Jumpy', { 'jump drive': 2 })],
      ['Plain', ship('Plain', {})],
    ]);
    expect(canJump([{ name: 'Hyper' }], catalog)).toBe(true);
    expect(canJump([{ name: 'Jumpy' }], catalog)).toBe(true);
    expect(canJump([{ name: 'Plain' }], catalog)).toBe(false);
    expect(canJump([{ name: 'Unknown' }], catalog)).toBe(false);
  });
});

describe('enterIntent', () => {
  const catalog = new Map<string, Ship>([
    ['Hyper', ship('Hyper', { hyperdrive: 1 })],
    ['Plain', ship('Plain', {})],
    // The default variant's hull, with a drive so jump entry is possible.
    ['Shuttle', ship('Shuttle', { hyperdrive: 1 })],
  ]);
  const links = [{ name: 'There', dx: 1, dy: 0 }];

  it('refuses fleets with no government, no variants, or derelict personalities', () => {
    expect(enterIntent({ name: 'Missing', period: 600 }, new Map(), catalog, world(links), Math.random)).toBeNull();
    const noGov = new Map([['x', def({ government: '' })]]);
    expect(enterIntent({ name: 'x', period: 600 }, noGov, catalog, world(links), Math.random)).toBeNull();
    const derelict = new Map([['x', def({ personality: ['derelict'] })]]);
    expect(enterIntent({ name: 'x', period: 600 }, derelict, catalog, world(links), Math.random)).toBeNull();
  });

  it('spawns nothing when no hull resolves against the catalog', () => {
    const unknown = new Map([['x', def({ variants: [{ weight: 1, ships: [{ name: 'Ghost', count: 1 }] }] })]]);
    expect(enterIntent({ name: 'x', period: 600 }, unknown, catalog, world(links), Math.random)).toBeNull();
  });

  it('a surveillance fleet never takes off from a planet', () => {
    const d = new Map([['x', def({ personality: ['surveillance'] })]]);
    for (let i = 0; i < 50; i += 1) {
      const intent = enterIntent({ name: 'x', period: 1 }, d, catalog, world(links), Math.random);
      expect(intent?.mode).toBe('jump');
    }
  });

  it('a fleet with no drive cannot enter from another system', () => {
    const plain = new Map([['x', def({ variants: [{ weight: 1, ships: [{ name: 'Plain', count: 1 }] }] })]]);
    for (let i = 0; i < 50; i += 1) {
      const intent = enterIntent({ name: 'x', period: 1 }, plain, catalog, world(links, [planet('Here')]), Math.random);
      expect(intent?.mode).toBe('takeoff');
    }
  });
});

describe('rollSeededFleets', () => {
  it('places nothing when every period is huge, and always with period 1', () => {
    const defs = new Map([['x', def()]]);
    const quiet = rollSeededFleets([{ name: 'x', period: 1_000_000 }], defs, new Map([['Shuttle', ship('Shuttle')]]), world(), () => 0.99);
    expect(quiet).toHaveLength(0);
    const busy = rollSeededFleets([{ name: 'x', period: 1 }], defs, new Map([['Shuttle', ship('Shuttle')]]), world(), () => 0.5);
    expect(busy).toHaveLength(5);
    expect(busy.every((i) => i.mode === 'place')).toBe(true);
  });
});

describe('rollArrivalFleets', () => {
  it('rolls each event once per second by its period', () => {
    const defs = new Map([['x', def()]]);
    const catalog = new Map([['Shuttle', ship('Shuttle')]]);
    // floor(rand * period) === 0 fires: period 1 always, period 1000 almost never.
    const always = rollArrivalFleets([{ name: 'x', period: 1 }], defs, catalog, world(), () => 0.0);
    expect(always).toHaveLength(1);
    const rarely = rollArrivalFleets([{ name: 'x', period: 1000 }], defs, catalog, world(), () => 0.99);
    expect(rarely).toHaveLength(0);
  });
});

describe('chooseRoam', () => {
  it('a ship with no jump drive can only land', () => {
    for (let i = 0; i < 50; i += 1) {
      const choice = chooseRoam({ x: 0, y: 0, facingDeg: 0, jumps: 0 }, world([{ name: 'There', dx: 1, dy: 0 }]), Math.random);
      expect(choice.kind).toBe('planet');
    }
  });

  it('a ship with a drive sometimes jumps and sometimes lands', () => {
    let systems = 0;
    let planets = 0;
    for (let i = 0; i < 200; i += 1) {
      const choice = chooseRoam({ x: 0, y: 0, facingDeg: 0, jumps: 1 }, world([{ name: 'There', dx: 1, dy: 0 }, { name: 'Other', dx: -1, dy: 0 }]), Math.random);
      if (choice.kind === 'system') systems += 1;
      if (choice.kind === 'planet') planets += 1;
    }
    expect(systems).toBeGreaterThan(0);
    expect(planets).toBeGreaterThan(0);
  });

  it('prefers the direction the ship faces', () => {
    // Facing up (0 degrees): the link ahead (0, -1) outweighs the one behind.
    const w = world([
      { name: 'Ahead', dx: 0, dy: -1 },
      { name: 'Behind', dx: 0, dy: 1 },
    ]);
    const counts = new Map<string, number>();
    for (let i = 0; i < 400; i += 1) {
      const choice = chooseRoam({ x: 0, y: 0, facingDeg: 0, jumps: 1 }, { ...w, planets: [] }, Math.random);
      if (choice.kind === 'system') counts.set(choice.name, (counts.get(choice.name) ?? 0) + 1);
    }
    expect((counts.get('Ahead') ?? 0)).toBeGreaterThan(counts.get('Behind') ?? 0);
  });

  it('hovers when there is nowhere to land and nowhere to jump', () => {
    const choice = chooseRoam({ x: 0, y: 0, facingDeg: 0, jumps: 0 }, world([], []), Math.random);
    expect(choice.kind).toBe('hover');
  });

  it('skips uninhabited planets', () => {
    const w = world([], [planet('Rock', false)]);
    const choice = chooseRoam({ x: 0, y: 0, facingDeg: 0, jumps: 0 }, w, Math.random);
    expect(choice.kind).toBe('hover');
  });
});