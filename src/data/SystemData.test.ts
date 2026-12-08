import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from './DataParser.ts';
import { parseSystem, systemHabitableDistance } from '../game/System.ts';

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
    // hidden, starfield density, music, speed — "system-level facts the flight
    // view does not show — skipped deliberately". The reference reads most of
    // them (System.cpp: hazard :313, haze :417, jump range :415, shrouded
    // :212, hidden :210, starfield density :419-420, music :408); speed
    // carries no line in the shipped data (defensive entry). (`arrival` and
    // `habitable` left this chain — they feed the hyperspace exit distance,
    // SPEC-0005, and have their own tests below.) One mismatch remains,
    // recorded and routed to the owner (PR #4 review round 1, sibling drift):
    // the chain's 'ramscop' literal matches nothing — the data writes
    // 'ramscoop' (System.cpp:218; 93 lines, map systems.txt), which falls
    // through to the unrecognized-key warning. A broken chain operand would
    // drop its key to the unrecognized-key warning, so asserting silence on
    // every key pins every operand and string literal in the chain.
    const keys: [string, string][] = [
      ['hazard', 'pirates'],
      ['haze', '_menu/haze-67'],
      ['ramscop', '1'],
      ['"jump range"', '3'],
      ['shrouded', '1'],
      ['hidden', '1'],
      // The data writes the quoted two-word key "starfield density" (23
      // systems); the chain skips it as intended. The literal was fixed
      // per SPEC-0004 (REQ-0004.1 — the owner's decision 2026-12-07);
      // the drift record in docs/feedback-log.md is resolved.
      ['"starfield density"', '.2'],
      ['music', 'domestic'],
      ['speed', '120'],
    ];
    for (const [key, value] of keys) {
      const warnings: string[] = [];
      parseOne(`${key} ${value}`, (m) => warnings.push(m));
      expect(warnings, `the "${key}" key must skip silently`).toHaveLength(0);
    }
  });

  it('the one-word starfield form warns — it matches no shipped line (SPEC-0004, REQ-0004.2)', () => {
    // The chain skips only the quoted form the data actually uses; a bare
    // `starfield` key is unrecognized (the form carries no shipped line).
    const warnings: string[] = [];
    parseOne('starfield 1', (m) => warnings.push(m));
    expect(warnings.some(w => w.includes('unrecognized key'))).toBe(true);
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

  it('reads the extra arrival distances and the per-drive child overrides (System.cpp:427-441, SPEC-0005)', () => {
    // `arrival <n>` sets both extra distances (the jump value takes the
    // absolute); the `link <v>` child overrides hyperspace, the `jump <v>`
    // child overrides jump (absolute). These add to the hyperspace exit
    // distance (Ship::DoHyperspaceLogic).
    const withChildren = parseData('system "Test"\n\tarrival 1313.28\n\t\tlink 800\n\t\tjump 900\n');
    const parsed = parseSystem(withChildren.children[0]!);
    expect(parsed.extraHyperArrivalDistance).toBe(800);
    expect(parsed.extraJumpArrivalDistance).toBe(900);

    const bare = parseSystem(parseData('system "Test"\n\tarrival 1313.28\n').children[0]!);
    expect(bare.extraHyperArrivalDistance).toBe(1313.28);
    expect(bare.extraJumpArrivalDistance).toBe(1313.28);

    // A negative parent: jump takes the absolute, hyper keeps the value; the
    // valueless `link` child and the non-numeric `jump` child are skipped
    // (the port's isFinite discipline — unreachable in shipped data).
    const negatives = parseData('system "Test"\n\tarrival -500\n\t\tlink\n\t\tjump abc\n');
    const neg = parseSystem(negatives.children[0]!);
    expect(neg.extraHyperArrivalDistance).toBe(-500);
    expect(neg.extraJumpArrivalDistance).toBe(500);
  });

  it('leaves the extra arrival distances and habitable unset with no lines (Rutilicus)', () => {
    const system = loadSystem('Rutilicus');
    expect(system.extraHyperArrivalDistance).toBeNull();
    expect(system.extraJumpArrivalDistance).toBeNull();
    expect(system.explicitHabitable).toBeNull();
  });

  it('reads the shipped arrival lines (Aaura-Kaska, Valkraa-Uuoru — SPEC-0005)', () => {
    // map systems.txt:1563 and :34086 — the two systems carrying an explicit
    // `arrival` line; the explicit distance wins over the habitable clamp.
    expect(loadSystem('Aaura-Kaska').extraHyperArrivalDistance).toBeCloseTo(1313.28, 6);
    expect(loadSystem('Valkraa-Uuoru').extraHyperArrivalDistance).toBeCloseTo(3651.37, 6);
  });

  it('reads an explicit habitable line and the star-sprite sum (System.cpp:410-413, :579-597)', () => {
    // The explicit `habitable` line wins; otherwise the habitable distance
    // sums the star sprites' (a sprite with no habitable value contributes 0).
    const explicit = parseSystem(parseData('system "Test"\n\thabitable 1234\n').children[0]!);
    expect(explicit.explicitHabitable).toBe(1234);

    const starHabitable = new Map<string, number>([['star/g5', 625], ['star/g0', 1080]]);
    // An explicit line short-circuits the sum.
    expect(systemHabitableDistance(explicit, starHabitable)).toBe(1234);
    // No explicit line: the sum over the system's stars. Rutilicus is a single
    // star/g5 system, so its habitable distance is star/g5's 625.
    const rutilicus = loadSystem('Rutilicus');
    expect(systemHabitableDistance(rutilicus, starHabitable)).toBe(625);
    // A star sprite with no habitable value contributes 0.
    const empty = parseSystem(parseData('system "Test"\n').children[0]!);
    expect(systemHabitableDistance(empty, starHabitable)).toBe(0);
  });

  it('skips a valueless, non-numeric or unknown-child arrival / habitable line (SPEC-0005)', () => {
    // A valueless `arrival` (the reference's hasValue guard) leaves the extras
    // unset — the habitable-based gamerule distance applies.
    const valueless = parseSystem(parseData('system "Test"\n\tarrival\n').children[0]!);
    expect(valueless.extraHyperArrivalDistance).toBeNull();
    expect(valueless.extraJumpArrivalDistance).toBeNull();
    // A non-numeric arrival value is skipped (the port's isFinite discipline —
    // the reference's Value() would read 0; unreachable in shipped data).
    const nonNumeric = parseSystem(parseData('system "Test"\n\tarrival abc\n').children[0]!);
    expect(nonNumeric.extraHyperArrivalDistance).toBeNull();
    // An unknown arrival child is ignored; the plain value stands.
    const unknownChild = parseSystem(parseData('system "Test"\n\tarrival 800\n\t\tfoo 5\n').children[0]!);
    expect(unknownChild.extraHyperArrivalDistance).toBe(800);
    expect(unknownChild.extraJumpArrivalDistance).toBe(800);
    // A valueless `habitable` is skipped (the reference's hasValue guard,
    // System.cpp:234-238): the star-sprite sum applies, not a stated 0.
    const valuelessHabitable = parseSystem(parseData('system "Test"\n\thabitable\n').children[0]!);
    expect(valuelessHabitable.explicitHabitable).toBeNull();
    // A non-numeric habitable value is skipped.
    const habitable = parseSystem(parseData('system "Test"\n\thabitable abc\n').children[0]!);
    expect(habitable.explicitHabitable).toBeNull();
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

describe('parseSystem (guard and warning paths — wave 2)', () => {
  const parseOne = (body: string, onWarn?: (m: string) => void) => {
    const root = parseData(`system "Test"\n${body}\n`);
    return parseSystem(root.children[0]!, onWarn ? { onWarn } : {});
  };

  it('throws on a node that is not a system, citing the line (System.ts:171-172)', () => {
    const root = parseData('planet "Rock"\n');
    expect(() => parseSystem(root.children[0]!)).toThrow(/not a system \(line 1\)/);
  });

  it('defaults the bare fields (System.ts:175-176)', () => {
    const s = parseOne('');
    expect(s.name).toBe('Test');
    expect(s.government).toBe('');
    expect(s.sprite).toBe('');
  });

  it('pushes each link once, skipping a nameless one (System.ts:198-200)', () => {
    const s = parseOne('\tlink There\n\tlink There\n\tlink\n');
    expect(s.links).toEqual(['There']);
  });

  it('warns on a fleet line with no name or no valid period (System.ts:201-211)', () => {
    // The reference reads the fleet name through GameData::Fleets().Get
    // (System.cpp:297-310); an empty name or period is the port's warned
    // skip, the same shape as its no-key trace (System.cpp:120).
    const warnings: string[] = [];
    const s = parseOne(
      '\tfleet\n\tfleet "X"\n\tfleet "X" abc\n\tfleet "X" 0\n\tfleet "X" 600.6\n',
      (m) => warnings.push(m),
    );
    // Four warned lines: no name, no period, non-numeric period, zero period.
    expect(warnings).toHaveLength(4);
    expect(warnings[0]).toContain('fleet line with no name');
    expect(warnings[1]).toContain('has no valid period');
    expect(warnings[2]).toContain('has no valid period');
    expect(warnings[3]).toContain('has no valid period');
    // The valid line lands rounded: 600.6 -> 601.
    expect(s.fleetEvents).toEqual([{ name: 'X', period: 601 }]);
  });

  it('warns and skips an asteroid line with no name (System.ts:265-274)', () => {
    // The reference's asteroid line carries the name first
    // (`asteroids "small rock" 1 1.9188`, System.cpp:280-295); a bare key
    // is the malformed shape the port warns about.
    const warnings: string[] = [];
    const s = parseOne('\tasteroids\n', (m) => warnings.push(m));
    expect(warnings.some(w => w.includes('asteroid line with no name'))).toBe(true);
    expect(s.asteroids).toHaveLength(0);
  });

  it('skips an object with no sprite (System.ts:308)', () => {
    const s = parseOne('\tobject "Rock"\n\t\tdistance 100\n');
    expect(s.planets).toHaveLength(0);
  });

  it('warns and skips an object with a negative distance (System.ts:316-318)', () => {
    const warnings: string[] = [];
    const s = parseOne('\tobject\n\t\tsprite planet/rock\n\t\tdistance -5\n', (m) => warnings.push(m));
    expect(warnings).toHaveLength(1);
    // The nameless object: the warning names the sprite (objectName ?? sprite).
    expect(warnings[0]).toContain('planet/rock');
    expect(warnings[0]).toContain('negative distance');
    expect(s.planets).toHaveLength(0);
  });
});

describe('parseSystem (wave 3: counts, minables, moons, no-sink warnings)', () => {
  const parseOne = (body: string, onWarn?: (m: string) => void, options?: { resolveMinable?: (n: string) => string | null }) => {
    const root = parseData(`system "Test"\n${body}\n`);
    return parseSystem(root.children[0]!, { onWarn, ...options });
  };

  it('takes an asteroid count of 0 or a non-numeric count as 0 (System.ts:269)', () => {
    // `asteroids "rock" 0 1.9` and `asteroids "rock" abc 1.9` both read a
    // count of 0 — the reference's Value() reads a non-numeric token as 0
    // (DataNode.cpp:121-131), and Math.max(0, ...) floors the negatives.
    const zero = parseOne('\tasteroids "rock" 0 1.9\n');
    expect(zero.asteroids[0]!.count).toBe(0);
    const bad = parseOne('\tasteroids "rock" abc 1.9\n');
    expect(bad.asteroids[0]!.count).toBe(0);
    const negative = parseOne('\tasteroids "rock" -3 1.9\n');
    expect(negative.asteroids[0]!.count).toBe(0);
  });

  it('resolves a known minable and warns on an unknown one (System.ts:275-281)', () => {
    const known = parseOne('\tminables copper 7 2.11726\n', undefined, {
      resolveMinable: (n) => (n === 'copper' ? 'minable/copper' : null),
    });
    expect(known.asteroids).toEqual([
      { sprite: 'minable/copper', count: 7, energy: 2.11726, name: 'copper', minable: true },
    ]);
    const warnings: string[] = [];
    const unknown = parseOne('\tminables titanium 3 1\n', (m) => warnings.push(m), {
      resolveMinable: (n) => (n === 'copper' ? 'minable/copper' : null),
    });
    expect(unknown.asteroids).toHaveLength(0);
    expect(warnings.some(w => w.includes('unknown minable "titanium"'))).toBe(true);
  });

  it('reads the moon distance, offset and period, skipping a spriteless moon (System.ts:296-306)', () => {
    const s = parseOne(
      '\tobject "X"\n\t\tsprite planet/x\n\t\tdistance 100\n'
      + '\t\tobject "Moon"\n\t\t\tsprite planet/moon\n\t\t\tdistance 10\n\t\t\toffset 0.2\n\t\t\tperiod 1.5\n'
      + '\t\tobject "NoSprite"\n\t\t\tdistance 5\n',
    );
    expect(s.planets).toHaveLength(1);
    expect(s.planets[0]!.moons).toEqual([
      { sprite: 'planet/moon', distance: 10, offset: 0.2, period: 1.5 },
    ]);
  });

  it('warns without a sink: every warning path is silent, never throwing', () => {
    // The port's discipline: onWarn is optional — a parse without a sink
    // must not throw on any warning path (the OptionalChaining guards).
    const body =
      '\tfleet\n\tfleet "X" abc\n\tasteroids\n'
      + '\tobject\n\t\tsprite planet/rock\n\t\tdistance -5\n'
      + '\tnonsense 1\n';
    expect(() => parseOne(body)).not.toThrow();
  });
});

describe('parseSystem (wave 3b: the departure child guards)', () => {
  it('an unknown departure child type changes nothing (System.ts:259-260)', () => {
    // `link` sets the hyper distance, `jump` the jump distance (absolute);
    // any other child type is skipped — the reference's grand-child loop
    // traces unsupported limitations (System.cpp:452-457).
    const s = (() => {
      const root = parseData('system "Test"\n\tdeparture 1000\n\t\tnonsense 500\n');
      return parseSystem(root.children[0]!);
    })();
    expect(s.jumpDepartureDistance).toBe(1000);
    expect(s.hyperDepartureDistance).toBe(1000);
  });
});
