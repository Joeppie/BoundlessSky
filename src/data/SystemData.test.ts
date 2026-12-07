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

describe('parseSystem (system-level keys — skip chain, departure, belt, pos, attributes)', () => {
  const parseOne = (line: string, onWarn?: (m: string) => void) => {
    const root = parseData(`system "Test"\n\t${line}\n`);
    return parseSystem(root.children[0]!, onWarn ? { onWarn } : {});
  };

  it('skips the system-level facts the flight view does not show, silently', () => {
    // The skip chain (System.ts): hazard, haze, ramscop, jump range, shrouded,
    // hidden, starfield, arrival, music, speed — "system-level facts the
    // flight view does not show — skipped deliberately". The reference reads
    // most of them (System.cpp: hazard :313, haze :417, jump range :415,
    // shrouded :212, hidden :210, arrival :423, music :408); ramscop,
    // starfield and speed carry no lines in the shipped data (defensive
    // entries). A broken chain operand would drop its key to the
    // unrecognized-key warning, so asserting silence on every key pins every
    // operand and string literal in the chain.
    const keys: [string, string][] = [
      ['hazard', 'pirates'],
      ['haze', '_menu/haze-67'],
      ['ramscop', '1'],
      ['"jump range"', '3'],
      ['shrouded', '1'],
      ['hidden', '1'],
      // The 'starfield' entry matches no shipped line: the data writes the
      // quoted two-word key "starfield density" (23 systems), which does not
      // match this one-word literal and falls to the unrecognized-key
      // warning — recorded as drift in docs/feedback-log.md, pending the
      // owner's decision. The test pins the chain as written.
      ['starfield', 'density .2'],
      ['arrival', '1313.28'],
      ['music', 'domestic'],
      ['speed', '120'],
    ];
    for (const [key, value] of keys) {
      const warnings: string[] = [];
      parseOne(`${key} ${value}`, (m) => warnings.push(m));
      expect(warnings, `the "${key}" key must skip silently`).toHaveLength(0);
    }
  });

  it('reads the departure distances and the per-type child overrides (System.cpp:442-460)', () => {
    // `departure <n>` sets jump to the value and hyper to its absolute; the
    // `link <v>` child overrides hyper, the `jump <v>` child overrides jump
    // (absolute). A child with no value is skipped (the port skips it
    // silently — the reference traces it; unreachable in shipped data).
    const withChildren = parseData('system "Test"\n\tdeparture 1000\n\t\tlink 1200\n\t\tjump 900\n');
    const parsed = parseSystem(withChildren.children[0]!);
    expect(parsed.jumpDepartureDistance).toBe(900);
    expect(parsed.hyperDepartureDistance).toBe(1200);

    const bare = parseSystem(parseData('system "Test"\n\tdeparture 1000\n').children[0]!);
    expect(bare.jumpDepartureDistance).toBe(1000);
    expect(bare.hyperDepartureDistance).toBe(1000);

    // Negative parent: hyper takes the absolute; the valueless `link` child
    // leaves it; the `jump` child takes its own absolute; the non-numeric
    // `jump` child is skipped (the port's isFinite discipline — the
    // reference's Value() would read 0; unreachable in shipped data).
    const negatives = parseData('system "Test"\n\tdeparture -1000\n\t\tlink\n\t\tjump -900\n\t\tjump abc\n');
    const neg = parseSystem(negatives.children[0]!);
    expect(neg.jumpDepartureDistance).toBe(900);
    expect(neg.hyperDepartureDistance).toBe(1000);
  });

  it('takes a non-finite departure value as unset', () => {
    const parsed = parseSystem(parseData('system "Test"\n\tdeparture abc\n').children[0]!);
    expect(parsed.jumpDepartureDistance).toBe(0);
    expect(parsed.hyperDepartureDistance).toBe(0);
  });

  it('takes the belt only from a positive finite radius (System.cpp:330)', () => {
    // The default is 1500 (the reference's default); the port's guard is
    // isFinite && > 0 — shipped belts are positive (Rutilicus 1771 above),
    // and the guard's edges exclude zero, negatives and non-finite values.
    expect(parseOne('belt 0').belt).toBe(1500);
    expect(parseOne('belt -5').belt).toBe(1500);
    expect(parseOne('belt abc').belt).toBe(1500);
    expect(parseOne('belt Infinity').belt).toBe(1500);
    expect(parseOne('belt 1771').belt).toBe(1771);
  });

  it('reads pos only from a finite pair (System.cpp:401-405)', () => {
    expect(parseOne('pos 100 200').pos).toEqual({ x: 100, y: 200 });
    // A non-finite pair leaves the default {0, 0} — the port's discipline
    // (the reference's Value() would read 0 into the position; unreachable
    // in shipped data — every pos line is numeric).
    expect(parseOne('pos abc 200').pos).toEqual({ x: 0, y: 0 });
    // Too few tokens: the branch does not match, and the key falls to the
    // unrecognized-key warning (the reference traces the same shape,
    // System.cpp:464).
    const warnings: string[] = [];
    parseOne('pos 100', (m) => warnings.push(m));
    expect(warnings.some(w => w.includes('unrecognized key'))).toBe(true);
  });

  it('collects the attributes tokens, quotes stripped (System.cpp:240-246)', () => {
    expect(parseOne('attributes "dense fog" "stable"').attributes).toEqual(['dense fog', 'stable']);
  });
});
