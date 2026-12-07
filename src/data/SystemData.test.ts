import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from './DataParser.ts';
import { parseSystem } from '../game/System.ts';

function loadSystem(name: string) {
  const root = parseData(readFileSync('endless-sky/data/map systems.txt', 'utf8'));
  for (const node of root.children) {
    if (node.tokenOr(0) === 'system' && node.tokenOr(1) === name) {
      return parseSystem(node);
    }
  }
  throw new Error(`system "${name}" not found`);
}

describe('parseSystem (the real Rutilicus system)', () => {
  const system = loadSystem('Rutilicus');

  it('reads the name, government, and star', () => {
    expect(system.name).toBe('Rutilicus');
    expect(system.government).toBe('Republic');
    expect(system.sprite).toBe('star/g5');
  });

  it('reads the jump neighbors', () => {
    expect(system.links).toEqual(['Arcturus', 'Cebalrai', 'Holeb', 'Menkent']);
  });

  it('reads fleet-arrival events and warns on broken lines', () => {
    const warnings: string[] = [];
    const root = parseData('system "Test"\n\tfleet "Small Southern Merchants" 600\n\tfleet\n\tfleet "Broken" 0\n');
    const parsed = parseSystem(root.children[0]!, { onWarn: (m) => warnings.push(m) });
    expect(parsed.fleetEvents).toEqual([{ name: 'Small Southern Merchants', period: 600 }]);
    expect(warnings).toHaveLength(2);
  });

  it('reads raid fleets with their attraction band', () => {
    const root = parseData('system "Test"\n\traid "pirate raid"\n\traid "Heavy Raiders" 8 2\n\traid "Zero Floor" 0 5\n');
    const parsed = parseSystem(root.children[0]!);
    expect(parsed.raidFleets).toEqual([
      // No numbers: the reference's defaults — min 2, max 0, no ceiling
      // (RaidFleet.cpp:46-47; PlayerInfo.cpp:1569).
      { name: 'pirate raid', minAttraction: 2, maxAttraction: 0 },
      // The first number is the floor, the second the ceiling
      // (RaidFleet.cpp:45-47).
      { name: 'Heavy Raiders', minAttraction: 8, maxAttraction: 2 },
      // A stated 0 is used, not defaulted (RaidFleet.cpp:46-47).
      { name: 'Zero Floor', minAttraction: 0, maxAttraction: 5 },
    ]);
  });

  it('warns and skips a raid line with no fleet name', () => {
    const warnings: string[] = [];
    const root = parseData('system "Test"\n\traid\n\traid "pirate raid"\n');
    const parsed = parseSystem(root.children[0]!, { onWarn: (m) => warnings.push(m) });
    expect(parsed.raidFleets).toEqual([{ name: 'pirate raid', minAttraction: 2, maxAttraction: 0 }]);
    expect(warnings.some(w => w.includes('raid line with no fleet'))).toBe(true);
    // No collector wired: the malformed line is still skipped, not thrown —
    // the loaders parse without onWarn on paths the app does not warn on.
    expect(() => parseSystem(root.children[0]!)).not.toThrow();
  });

  it('reads a non-numeric attraction as 0 and warns (DataNode.cpp:121-131)', () => {
    const warnings: string[] = [];
    const root = parseData('system "Test"\n\traid "Broken" abc 5\n');
    const parsed = parseSystem(root.children[0]!, { onWarn: (m) => warnings.push(m) });
    expect(parsed.raidFleets).toEqual([{ name: 'Broken', minAttraction: 0, maxAttraction: 5 }]);
    expect(warnings.some(w => w.includes('is not a number'))).toBe(true);
    expect(() => parseSystem(root.children[0]!)).not.toThrow();
  });

  it('lists the planets — named New Boston, with scenery', () => {
    expect(system.planets.length).toBe(5);
    const newBoston = system.planets.find(p => p.name === 'New Boston')!;
    expect(newBoston.sprite).toBe('planet/cloud6');
    expect(newBoston.distance).toBeCloseTo(513.86, 2);
    expect(system.planets.filter(p => p.name === null).length).toBe(4);
  });

  it('reads the moons — ice7-b on gas14, ganymede + rock0 on gas16-b', () => {
    const gas14 = system.planets.find(p => p.sprite === 'planet/gas14')!;
    expect(gas14.moons.length).toBe(1);
    expect(gas14.moons[0].sprite).toBe('planet/ice7-b');
    expect(gas14.moons[0].distance).toBeCloseTo(249, 2);
    const gas16b = system.planets.find(p => p.sprite === 'planet/gas16-b')!;
    expect(gas16b.moons.length).toBe(2);
    expect(gas16b.moons.map(m => m.sprite)).toEqual(['planet/ganymede', 'planet/rock0']);
    expect(gas16b.moons.map(m => m.distance)).toEqual([237, 356]);
  });

  it('reads the belt', () => {
    expect(system.belt).toBeCloseTo(1771, 2);
  });

  it('reads the regular asteroids — 76 of them', () => {
    const regular = system.asteroids.filter(a => !a.minable);
    expect(regular.length).toBe(6);
    expect(regular.reduce((sum, a) => sum + a.count, 0)).toBe(76);
    expect(regular.map(a => a.sprite)).toEqual([
      'asteroid/small rock/spin',
      'asteroid/medium rock/spin',
      'asteroid/large rock/spin',
      'asteroid/small metal/spin',
      'asteroid/medium metal/spin',
      'asteroid/large metal/spin',
    ]);
  });
});

describe('parseSystem (minables — resolved via a sprite resolver)', () => {
  const resolveMinable = (name: string) => {
    const table: Record<string, string> = {
      copper: 'asteroid/gold/spin',
      lead: 'asteroid/lead/spin',
      titanium: 'asteroid/titanium/spin',
    };
    return table[name] ?? null;
  };
  it('reads minable counts — 7 copper, 14 lead, 9 titanium', () => {
    const root = parseData(readFileSync('endless-sky/data/map systems.txt', 'utf8'));
    const node = root.children.find(n => n.tokenOr(0) === 'system' && n.tokenOr(1) === 'Rutilicus')!;
    const system = parseSystem(node, { resolveMinable });
    const minables = system.asteroids.filter(a => a.minable);
    expect(minables.map(a => [a.name, a.count])).toEqual([
      ['copper', 7],
      ['lead', 14],
      ['titanium', 9],
    ]);
    expect(minables.map(a => a.sprite)).toEqual([
      'asteroid/gold/spin',
      'asteroid/lead/spin',
      'asteroid/titanium/spin',
    ]);
  });

  it('skips unknown minables with a warning, not an invented sprite', () => {
    const root = parseData(readFileSync('endless-sky/data/map systems.txt', 'utf8'));
    const node = root.children.find(n => n.tokenOr(0) === 'system' && n.tokenOr(1) === 'Rutilicus')!;
    const warnings: string[] = [];
    const system = parseSystem(node, {
      onWarn: (m) => warnings.push(m),
      resolveMinable: () => null,
    });
    expect(system.asteroids.filter(a => a.minable).length).toBe(0);
    expect(warnings.length).toBe(3);
  });
});

describe('parseSystem (jump neighbors — warp destinations)', () => {
  it('Arcturus and Menkent carry a named, landable planet', () => {
    expect(loadSystem('Arcturus').planets.filter(p => p.name).map(p => p.name)).toEqual(['New Greenland']);
    expect(loadSystem('Menkent').planets.filter(p => p.name).map(p => p.name)).toEqual(['New Austria']);
  });

  it('Cebalrai carries a named planet too (Tundra)', () => {
    const tundra = loadSystem('Cebalrai').planets.filter(p => p.name).map(p => p.name);
    expect(tundra).toEqual(['Tundra']);
  });

  it('Holeb has no named planet — not landable here', () => {
    expect(loadSystem('Holeb').planets.filter(p => p.name).length).toBe(0);
  });
});
