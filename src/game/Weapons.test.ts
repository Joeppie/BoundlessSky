// The weapon mechanics — the reference's firing, projectile, beam and damage
// models (src/game/Weapons.ts), verified against the real data files and the
// reference's own arithmetic:
//   - the velocity composition (Projectile.cpp:86-88: the ship's velocity plus
//     the muzzle velocity along the aim),
//   - the travel, the swept-segment collision and the range expiry
//     (Projectile.cpp:146-320, Engine.cpp:2446-2543),
//   - the "beam" weapons of the pinned reference (velocity 300-400, lifetime 1
//     — data/human/weapons.txt:254/:318: no Beam class exists at this pin),
//   - the shield-then-hull damage order (DamageProfile.cpp:64-113) and the
//     destruction rule (hull < 0 — Entity.cpp:237-240),
//   - the reload cooldown (Hardpoint.cpp:499-503 + Step),
//   - and the Rutilicus coverage: every weapon New Boston's outfitters sell
//     (Energy Blaster, Meteor Missile — data/human/sales.txt) parses as a
//     weapon with firing attributes and the fire loop spawns its projectile.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser';
import { parseOutfitterStockSet } from '../data/OutfitterData';
import {
  WeaponSystem,
  applyWeaponDamage,
  createWeaponMounts,
  generateInaccuracy,
  parseOutfitWeaponInfo,
  parseWeaponInfos,
  regenerateShields,
  rendezvousTime,
  type Combatant,
  type WeaponEvent,
  type WeaponMount,
  type WeaponSpec,
} from './Weapons.ts';

// The real outfit files, parsed the way the loaders parse them.
function loadInfos(): Map<string, ReturnType<typeof parseOutfitWeaponInfo>> {
  const infos = new Map<string, ReturnType<typeof parseOutfitWeaponInfo>>();
  for (const file of ['outfits.txt', 'weapons.txt', 'engines.txt', 'power.txt']) {
    const root = parseData(readFileSync(`endless-sky/data/human/${file}`, 'utf8'));
    for (const [name, info] of parseWeaponInfos(root)) {
      if (!infos.has(name)) infos.set(name, info);
    }
  }
  return infos;
}

const infos = loadInfos();

// A synthetic spec for the mechanics tests (the real-data tests below use the
// parsed ones).
function spec(overrides: Partial<WeaponSpec> = {}): WeaponSpec {
  return {
    name: 'Test Weapon',
    category: 'Guns',
    velocity: 10,
    randomVelocity: 0,
    lifetime: 50,
    randomLifetime: 0,
    reload: 12,
    inaccuracy: 0,
    inaccuracyDistribution: 'triangular',
    acceleration: 0,
    drag: 0,
    shieldDamage: 5,
    hullDamage: 5,
    minableDamage: 0,
    prospecting: 0,
    missileStrength: 0,
    antiMissile: 0,
    tractorBeam: 0,
    sprite: 'projectile/test',
    sound: 'blaster',
    ammo: null,
    hitEffect: '',
    range: 500,
    isBeam: false,
    ...overrides,
  };
}

function combatant(overrides: Partial<Combatant> = {}): Combatant {
  return {
    id: 'target',
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    radius: 16,
    shields: 0,
    maxShields: 0,
    hull: 100,
    maxHull: 100,
    dead: false,
    ...overrides,
  };
}

const ALWAYS = () => true;

function world(overrides: Partial<Parameters<WeaponSystem['step']>[0]> = {}) {
  return {
    shooter: { x: 0, y: 0, vx: 0, vy: 0, facing: 0 },
    firing: true,
    targets: [] as Combatant[],
    asteroids: [] as { x: number; y: number; radius: number }[],
    hittable: ALWAYS,
    rand: () => 0.5,
    ...overrides,
  };
}

describe('weapon parsing (the real outfit files)', () => {
  it('parses the Energy Blaster with its firing attributes', () => {
    const info = infos.get('Energy Blaster');
    expect(info).toBeDefined();
    const s = info!.spec!;
    // data/human/weapons.txt:14-36.
    expect(s.velocity).toBeCloseTo(10.625, 6);
    expect(s.lifetime).toBe(48);
    expect(s.reload).toBe(12);
    expect(s.inaccuracy).toBe(3);
    expect(s.shieldDamage).toBeCloseTo(10.6, 6);
    expect(s.hullDamage).toBeCloseTo(6.6, 6);
    // The minable-damage default (Weapon.cpp:407-409, SPEC-0030
    // REQ-0030.1): no "minable damage" line stated — the hull damage is
    // the default, so ordinary fire chips a minable.
    expect(s.minableDamage).toBeCloseTo(6.6, 6);
    expect(s.sprite).toBe('projectile/blaster');
    expect(s.sound).toBe('blaster');
    expect(s.ammo).toBeNull();
    // The range is velocity × lifetime.
    expect(s.range).toBeCloseTo(10.625 * 48, 6);
    expect(s.isBeam).toBe(false);
  });

  it('folds the velocity and range overrides into the effective values', () => {
    // Weapon.cpp:386-389, :411, :561-580 — "velocity override" replaces the
    // muzzle velocity (WeightedVelocity); "range override" sets the range and
    // the lifetime becomes rangeOverride / velocity (TotalLifetime). The twin
    // blasters and the torpedo launcher/pod state only an override — without
    // the fold they parsed at velocity 0 and could not fire.
    const twin = infos.get('Twin Blaster')!.spec!;
    expect(twin.velocity).toBeCloseTo(10.625, 6);  // the velocity override
    expect(twin.lifetime).toBeCloseTo(48, 6);       // range override 510 / 10.625
    expect(twin.range).toBeCloseTo(510, 6);         // the range override
    const twinMod = infos.get('Twin Modified Blaster')!.spec!;
    expect(twinMod.velocity).toBe(10);
    expect(twinMod.lifetime).toBeCloseTo(48, 6);    // 480 / 10
    expect(twinMod.range).toBe(480);
    const torpedo = infos.get('Torpedo Launcher')!.spec!;
    expect(torpedo.velocity).toBe(6);               // the override; stated velocity 0
    expect(torpedo.lifetime).toBe(900);             // no range override — the stated lifetime
    expect(torpedo.range).toBe(5400);               // 6 × 900
  });

  it('keeps a stated minable damage over the hull-damage default', () => {
    // data/human/weapons.txt:399-405 — the Mining Laser states hull 1.4 and
    // minable 1.9; the stated line stands (Weapon.cpp:407-409 only fills
    // what the file leaves unstated). SPEC-0030 REQ-0030.1.
    const info = infos.get('Mining Laser');
    expect(info).toBeDefined();
    const s = info!.spec!;
    expect(s.hullDamage).toBeCloseTo(1.4, 6);
    expect(s.minableDamage).toBeCloseTo(1.9, 6);
    expect(s.prospecting).toBe(1);
  });

  it('an explicit minable damage of 0 stays 0 — the default fills only the unstated', () => {
    const root = parseData(
      'outfit "Stated Zero"\n'
      + ' category "Guns"\n'
      + ' weapon\n'
      + '  velocity 100\n'
      + '  lifetime 10\n'
      + '  "hull damage" 3\n'
      + '  "minable damage" 0\n',
    );
    const parsed = parseWeaponInfos(root);
    expect(parsed.get('Stated Zero')?.spec?.minableDamage).toBe(0);
  });

  it('parses the pinned reference\'s "beam" weapons as fast, short-lived projectiles', () => {
    // The pin (v0.10.9-1340) has no Beam class and no "beams" attribute: the
    // Beam Laser is velocity 300 / lifetime 1 (weapons.txt:254-277) and the
    // Heavy Laser velocity 400 / lifetime 1 (:318-341).
    const beam = infos.get('Beam Laser')!.spec!;
    expect(beam.velocity).toBe(300);
    expect(beam.lifetime).toBe(1);
    expect(beam.range).toBe(300);
    expect(beam.isBeam).toBe(true);
    expect(beam.sound).toBe('laser');
    const heavy = infos.get('Heavy Laser')!.spec!;
    expect(heavy.velocity).toBe(400);
    expect(heavy.lifetime).toBe(1);
    expect(heavy.range).toBe(400);
    expect(heavy.isBeam).toBe(true);
  });

  it('parses the Meteor Missile as ammunition and its launcher as its firing source', () => {
    // weapons.txt:877-885 — the Meteor Missile is Ammunition with no weapon
    // block; the launcher (:900-940) carries the firing attributes and the
    // ammo link.
    const missile = infos.get('Meteor Missile')!;
    expect(missile.category).toBe('Ammunition');
    expect(missile.spec).toBeNull();
    expect(missile.isContainer).toBe(false);
    const launcher = infos.get('Meteor Missile Launcher')!;
    expect(launcher.spec!.ammo).toBe('Meteor Missile');
    expect(launcher.spec!.velocity).toBe(11);
    expect(launcher.spec!.lifetime).toBe(350);
    expect(launcher.spec!.shieldDamage).toBe(360);
    expect(launcher.spec!.hullDamage).toBe(220);
    // The Box is a storage container (top-level ammo line, :887-898).
    expect(infos.get('Meteor Missile Box')!.isContainer).toBe(true);
  });

  it('parses the turret outfits — "turret mounts", "turret turn", no arc', () => {
    // data/human/weapons.txt:75-101 — the Blaster Turret: category "Turrets",
    // "turret mounts" -1, the weapon's "turret turn" 3.6.
    const blaster = infos.get('Blaster Turret')!;
    expect(blaster.category).toBe('Turrets');
    expect(blaster.turretMounts).toBe(-1);
    expect(blaster.spec!.turretTurn).toBe(3.6);
    // No served weapon states an "arc" — every served turret is
    // omnidirectional (Hardpoint.h:165's default).
    expect(blaster.spec!.arc ?? 0).toBe(0);
    // A gun carries no turret mounts (Ship.cpp:1124's test reads 0).
    expect(infos.get('Energy Blaster')!.turretMounts).toBe(0);
    // The Anti-Missile Turret is a turret too — and the legacy default of 4
    // does not apply to anti-missiles (Outfit.cpp:463-471 excludes them).
    const antiMissile = infos.get('Anti-Missile Turret')!;
    expect(antiMissile.turretMounts).toBe(-1);
    expect(antiMissile.spec!.turretTurn ?? 0).toBe(0);
  });

  it('gives a turret outfit without a stated turn rate the legacy default of 4', () => {
    // Outfit.cpp:463-471: "Legacy support for turrets that don't specify a
    // turn rate" — a turret outfit whose weapon has no "turret turn" (and is
    // not an anti-missile or tractor beam) gets 4.
    const root = parseData([
      'outfit "Legacy Turret"',
      '\tcategory "Turrets"',
      '\t"turret mounts" -1',
      '\tweapon',
      '\t\tvelocity 10',
      '\t\tlifetime 50',
      '',
      'outfit "Legacy Gun"',
      '\tcategory "Guns"',
      '\tweapon',
      '\t\tvelocity 10',
      '\t\tlifetime 50',
    ].join('\n'));
    const turret = parseOutfitWeaponInfo(root.children[0]);
    expect(turret.turretMounts).toBe(-1);
    expect(turret.spec!.turretTurn).toBe(4);
    // A non-turret outfit keeps the plain default of 0.
    const gun = parseOutfitWeaponInfo(root.children[1]);
    expect(gun.turretMounts).toBe(0);
    expect(gun.spec!.turretTurn ?? 0).toBe(0);
  });
});

describe('aim inaccuracy (Distribution.cpp:64-81)', () => {
  it('scatters the triangular default within ±value, deterministically', () => {
    // (Random::Real() - Random::Real()) × value.
    const seq = [0.75, 0.25];
    let i = 0;
    const rand = () => seq[i++];
    expect(generateInaccuracy(3, 'triangular', rand)).toBeCloseTo((0.75 - 0.25) * 3, 9);
    // The scatter stays within the bounds.
    for (let k = 0; k < 100; k += 1) {
      const v = generateInaccuracy(3, 'triangular', Math.random);
      expect(Math.abs(v)).toBeLessThanOrEqual(3);
    }
  });

  it('scatters the uniform distribution symmetrically', () => {
    // 2 × (rand - .5) × value (Distribution.cpp:70-71).
    expect(generateInaccuracy(4, 'uniform', () => 0.75)).toBeCloseTo(2, 9);
    expect(generateInaccuracy(4, 'uniform', () => 0.25)).toBeCloseTo(-2, 9);
    expect(generateInaccuracy(4, 'uniform', () => 0.5)).toBeCloseTo(0, 9);
  });

  it('returns zero when the weapon has no inaccuracy', () => {
    expect(generateInaccuracy(0, 'triangular', () => 0.9)).toBe(0);
  });
});

describe('the fire loop (Ship::Fire → Hardpoint::Fire)', () => {
  it('composes the velocity: the ship\'s velocity plus the muzzle velocity along the aim', () => {
    // Projectile.cpp:86-88: velocity = parent.Velocity() + aimUnit × (velocity
    // + Random × randomVelocity). Facing 0 is up (0, -1) — the clock
    // orientation (FlightSim).
    const system = new WeaponSystem([
      { outfitName: 'Test', spec: spec({ velocity: 10, randomVelocity: 2, reload: 12 }), count: 1, cooldown: 0, standIn: false, turret: false, turretTurn: 0, aim: 0, minArc: null, maxArc: null },
    ]);
    const result = system.step(world({
      shooter: { x: 0, y: 0, vx: 2, vy: -1, facing: 0 },
      // rand 0.5 → the random velocity contributes its half.
      rand: () => 0.5,
    }));
    expect(result.projectiles).toHaveLength(1);
    const p = result.projectiles[0];
    // aimUnit at facing 0 = (0, -1); speed = 10 + 0.5 × 2 = 11.
    expect(p.vx).toBeCloseTo(2, 9);
    expect(p.vy).toBeCloseTo(-1 - 11, 9);
    // The projectile spawns at the ship (the per-gun hardpoint offsets are not
    // parsed — Weapons.ts header).
    expect(p.x).toBe(0);
    expect(p.y).toBe(0);
    // The lifetime is the weapon's.
    expect(p.lifetime).toBe(50);
  });

  it('enforces the reload cooldown (Hardpoint.cpp:499-503)', () => {
    const system = new WeaponSystem([
      { outfitName: 'Test', spec: spec({ reload: 12 }), count: 1, cooldown: 0, standIn: false, turret: false, turretTurn: 0, aim: 0, minArc: null, maxArc: null },
    ]);
    // Fires on the first step...
    let fired = system.step(world({})).events.filter(e => e.kind === 'fire');
    expect(fired).toHaveLength(1);
    // ...and not during the 12-step reload...
    for (let i = 0; i < 11; i += 1) {
      const r = system.step(world({}));
      expect(r.events.filter(e => e.kind === 'fire')).toHaveLength(0);
    }
    // ...then fires again exactly reload steps later.
    fired = system.step(world({})).events.filter(e => e.kind === 'fire');
    expect(fired).toHaveLength(1);
  });

  it('does not fire while the command is not held', () => {
    const system = new WeaponSystem([
      { outfitName: 'Test', spec: spec({}), count: 1, cooldown: 0, standIn: false, turret: false, turretTurn: 0, aim: 0, minArc: null, maxArc: null },
    ]);
    const result = system.step(world({ firing: false }));
    expect(result.projectiles).toHaveLength(0);
    expect(result.events).toHaveLength(0);
  });

  it('fires one projectile per installed outfit (count)', () => {
    const system = new WeaponSystem([
      { outfitName: 'Test', spec: spec({}), count: 3, cooldown: 0, standIn: false, turret: false, turretTurn: 0, aim: 0, minArc: null, maxArc: null },
    ]);
    const result = system.step(world({}));
    expect(result.projectiles).toHaveLength(3);
  });
});

describe('the owner\'s sweep — every installable weapon fires', () => {
  it('each weapon the outfitters sell spawns a live projectile at a nonzero speed', () => {
    // The installable set is every weapon outfit with a stated category — the
    // outfitter groups an outfit by its category, and the submunitions (the
    // twin blasters' bolts, the proton fragments, the flamethrower's flame,
    // the gatling's gbullet) state none and are fired by their parent, never
    // installed. Each installable weapon must build a mount and the fire loop
    // must spawn a projectile that moves (nonzero speed) and lives. The
    // velocity/range-override weapons (the twin blasters, the torpedo
    // launcher/pod) regressed to velocity 0 before the override fold.
    const broken: string[] = [];
    for (const [name, info] of infos) {
      const s = info.spec;
      if (!s || !s.category) continue;
      const mounts = createWeaponMounts(infos, [{ name, count: 1 }]);
      if (mounts.length !== 1) {
        broken.push(`${name}: built ${mounts.length} mounts`);
        continue;
      }
      const result = new WeaponSystem(mounts).step(world({}));
      const p = result.projectiles[0];
      if (!p || Math.hypot(p.vx, p.vy) === 0 || p.lifetime <= 0)
        broken.push(`${name}: velocity=${s.velocity} lifetime=${s.lifetime}`);
    }
    expect(broken, 'installable weapons that fired no live projectile').toEqual([]);
  });
});

describe('projectile travel, hits and range (Projectile::Move, Engine::FindCollisions)', () => {
  it('travels, hits a ship in its path and applies the damage', () => {
    const target = combatant({ x: 0, y: -30, hull: 100, shields: 0 });
    const system = new WeaponSystem([
      { outfitName: 'Test', spec: spec({ velocity: 10, lifetime: 5, shieldDamage: 0, hullDamage: 20 }), count: 1, cooldown: 0, standIn: false, turret: false, turretTurn: 0, aim: 0, minArc: null, maxArc: null },
    ]);
    // Step 0: the shot spawns (fresh shots do not move this step — the
    // reference splices them after the Move loop) and the sweep runs from the
    // muzzle: the segment (0,0)→(0,-10) stops 20 units short of the target's
    // centre — outside its 16-unit radius.
    let result = system.step(world({ targets: [target] }));
    expect(result.projectiles).toHaveLength(1);
    expect(result.events.some(e => e.kind === 'hit')).toBe(false);
    // Step 1: the projectile moves to (0, -10); its sweep to (0, -20) enters
    // the target's 16-unit radius at t = 0.4 — (0, -14) — so the hit resolves
    // on this step at the entry point and the hull damage lands.
    result = system.step(world({ targets: [target] }));
    const hit = result.events.find(e => e.kind === 'hit');
    expect(hit).toBeDefined();
    expect(hit!.kind === 'hit' && hit!.x).toBeCloseTo(0, 9);
    expect(hit!.kind === 'hit' && hit!.y).toBeCloseTo(-14, 9);
    expect(target.hull).toBeCloseTo(80, 9);
    // The projectile is gone after the hit (hitsRemaining defaults to 1).
    expect(system.projectiles).toHaveLength(0);
  });

  it('expires at its range when it hits nothing', () => {
    const system = new WeaponSystem([
      { outfitName: 'Test', spec: spec({ velocity: 10, lifetime: 5 }), count: 1, cooldown: 0, standIn: false, turret: false, turretTurn: 0, aim: 0, minArc: null, maxArc: null },
    ]);
    let expired = false;
    for (let i = 0; i < 6; i += 1) {
      const result = system.step(world({}));
      if (result.events.some(e => e.kind === 'expire')) expired = true;
    }
    expect(expired).toBe(true);
    expect(system.projectiles).toHaveLength(0);
  });

  it('misses when the target is off-path', () => {
    const target = combatant({ x: 50, y: 0 });
    const system = new WeaponSystem([
      { outfitName: 'Test', spec: spec({ velocity: 10, lifetime: 50 }), count: 1, cooldown: 0, standIn: false, turret: false, turretTurn: 0, aim: 0, minArc: null, maxArc: null },
    ]);
    for (let i = 0; i < 50; i += 1) {
      const result = system.step(world({ targets: [target] }));
      expect(result.events.some(e => e.kind === 'hit')).toBe(false);
    }
    expect(target.hull).toBe(100);
  });

  it('stops a projectile at an asteroid in its path', () => {
    const system = new WeaponSystem([
      { outfitName: 'Test', spec: spec({ velocity: 10, lifetime: 50 }), count: 1, cooldown: 0, standIn: false, turret: false, turretTurn: 0, aim: 0, minArc: null, maxArc: null },
    ]);
    let hitRock = false;
    for (let i = 0; i < 10; i += 1) {
      const result = system.step(world({ asteroids: [{ x: 0, y: -25, radius: 17.5 }] }));
      const hit = result.events.find(e => e.kind === 'hit');
      if (hit) {
        hitRock = true;
        // The rock takes no damage in the reference's regular field — the hit
        // event carries no target.
        expect(hit!.kind === 'hit' && hit!.targetId).toBeNull();
      }
    }
    expect(hitRock).toBe(true);
    expect(system.projectiles).toHaveLength(0);
  });

  it('honours the hittable filter (CollisionSet.cpp:184-187)', () => {
    // A projectile may only hit ships that pass the filter (the government /
    // target rule) — a filtered-out ship lets the shot through.
    const target = combatant({ x: 0, y: -30 });
    const system = new WeaponSystem([
      { outfitName: 'Test', spec: spec({ velocity: 10, lifetime: 5 }), count: 1, cooldown: 0, standIn: false, turret: false, turretTurn: 0, aim: 0, minArc: null, maxArc: null },
    ]);
    let hits = 0;
    for (let i = 0; i < 5; i += 1) {
      const result = system.step(world({ targets: [target], hittable: () => false }));
      hits += result.events.filter(e => e.kind === 'hit').length;
    }
    expect(hits).toBe(0);
    expect(target.hull).toBe(100);
  });
});

describe('the pinned reference\'s "beam" weapons', () => {
  // No Beam class exists at this pin: a beam is a weapon fired at velocity
  // 300-400 with lifetime 1, so its whole range (velocity × lifetime) is one
  // swept segment resolved on the firing step.
  const beamSpec = () => spec({ velocity: 300, lifetime: 1, isBeam: true, shieldDamage: 0, hullDamage: 10, range: 300 });

  it('resolves its hit on the firing step and clips the beam to the impact', () => {
    const inRange = combatant({ x: 0, y: -200, hull: 100, shields: 0 });
    const system = new WeaponSystem([
      { outfitName: 'Test', spec: beamSpec(), count: 1, cooldown: 0, standIn: false, turret: false, turretTurn: 0, aim: 0, minArc: null, maxArc: null },
    ]);
    const result = system.step(world({ targets: [inRange] }));
    const fire = result.events.find(e => e.kind === 'fire');
    const hit = result.events.find(e => e.kind === 'hit');
    expect(fire).toBeDefined();
    expect(hit).toBeDefined();
    expect(inRange.hull).toBe(90);
    // REQ-0035.1: the beam stops where it impacts. Its drawn length is the
    // ship-to-impact distance (not the weapon's full 300 range), and its
    // direction points at the impact point the hit effect lands on.
    const f = fire as Extract<WeaponEvent, { kind: 'fire' }>;
    const dist = Math.hypot(hit!.x - f.x, hit!.y - f.y);
    expect(dist).toBeGreaterThan(0);
    expect(f.beamLength).toBeCloseTo(dist, 6);
    expect(f.beamLength).toBeLessThan(300);
    expect(f.aimX).toBeCloseTo((hit!.x - f.x) / dist, 6);
    expect(f.aimY).toBeCloseTo((hit!.y - f.y) / dist, 6);
  });

  it('aims the clipped beam along the projectile path when the ship moves', () => {
    // A ship moving +x while firing -y: the projectile travels along
    // (ship velocity + aim × speed), so the impact — and the beam — sit
    // along that combined path, not along the pure aim axis (REQ-0035.1).
    const target = combatant({ x: 50, y: -150, hull: 100, shields: 0 });
    const system = new WeaponSystem([
      { outfitName: 'Test', spec: beamSpec(), count: 1, cooldown: 0, standIn: false, turret: false, turretTurn: 0, aim: 0, minArc: null, maxArc: null },
    ]);
    const result = system.step(world({ targets: [target], shooter: { x: 0, y: 0, vx: 100, vy: 0, facing: 0 } }));
    const fire = result.events.find(e => e.kind === 'fire') as Extract<WeaponEvent, { kind: 'fire' }>;
    const hit = result.events.find(e => e.kind === 'hit');
    expect(hit).toBeDefined();
    const dist = Math.hypot(hit!.x - fire.x, hit!.y - fire.y);
    expect(fire.beamLength).toBeCloseTo(dist, 6);
    expect(fire.aimX).toBeCloseTo((hit!.x - fire.x) / dist, 6);
    expect(fire.aimY).toBeCloseTo((hit!.y - fire.y) / dist, 6);
    // The ship's +x motion tilts the path off the -y aim axis.
    expect(Math.abs(fire.aimX)).toBeGreaterThan(0.1);
  });

  it('damages only what is in the beam\'s path', () => {
    const onPath = combatant({ id: 'on', x: 0, y: -200 });
    const offPath = combatant({ id: 'off', x: 200, y: 0 });
    const system = new WeaponSystem([
      { outfitName: 'Test', spec: beamSpec(), count: 1, cooldown: 0, standIn: false, turret: false, turretTurn: 0, aim: 0, minArc: null, maxArc: null },
    ]);
    system.step(world({ targets: [onPath, offPath] }));
    expect(onPath.hull).toBe(90);
    expect(offPath.hull).toBe(100);
  });

  it('stops at its range', () => {
    const beyond = combatant({ x: 0, y: -400 });
    const system = new WeaponSystem([
      { outfitName: 'Test', spec: beamSpec(), count: 1, cooldown: 0, standIn: false, turret: false, turretTurn: 0, aim: 0, minArc: null, maxArc: null },
    ]);
    const result = system.step(world({ targets: [beyond] }));
    expect(result.events.some(e => e.kind === 'hit')).toBe(false);
    expect(beyond.hull).toBe(100);
    // REQ-0035.1: a beam that hits nothing is drawn at the full swept
    // segment (the weapon's range), unchanged — the clip only fires on a hit.
    const fire = result.events.find(e => e.kind === 'fire') as Extract<WeaponEvent, { kind: 'fire' }>;
    expect(fire.beamLength).toBe(300);
    // The beam projectile then expires (its one-step lifetime is up).
    const next = system.step(world({ targets: [beyond] }));
    expect(next.events.some(e => e.kind === 'expire')).toBe(true);
  });
});

describe('damage (DamageProfile.cpp, Entity::TakeDamage)', () => {
  it('makes the shields absorb the hull damage while they hold', () => {
    const target = combatant({ shields: 100, maxShields: 100, hull: 100 });
    const result = applyWeaponDamage(target, spec({ shieldDamage: 30, hullDamage: 20 }));
    // Shield damage always lands on the shields...
    expect(target.shields).toBe(70);
    // ...while hull damage is fully blocked (no piercing on the served
    // weapons — DamageProfile.cpp:96-113).
    expect(target.hull).toBe(100);
    expect(result.shieldDamage).toBe(30);
    expect(result.hullDamage).toBe(0);
    expect(result.destroyed).toBe(false);
  });

  it('loses the shield damage that exceeds the current shields', () => {
    const target = combatant({ shields: 10, maxShields: 100, hull: 100 });
    applyWeaponDamage(target, spec({ shieldDamage: 30, hullDamage: 0 }));
    expect(target.shields).toBe(0);
    // The excess does not overflow into the hull this hit.
    expect(target.hull).toBe(100);
  });

  it('lets hull damage land once the shields are down', () => {
    const target = combatant({ shields: 0, hull: 100 });
    const result = applyWeaponDamage(target, spec({ shieldDamage: 5, hullDamage: 20 }));
    expect(target.hull).toBe(80);
    expect(result.hullDamage).toBe(20);
    // Shield damage with the shields down is wasted (clamped at 0).
    expect(target.shields).toBe(0);
  });

  it('destroys when the hull drops below zero, and caps the overkill', () => {
    const target = combatant({ hull: 10 });
    // The per-hit hull damage is capped at hull + 0.25 (the disabled
    // threshold — Entity.cpp:217-223); the excess would become disabled
    // damage, which the served weapons do not have.
    const result = applyWeaponDamage(target, spec({ hullDamage: 500 }));
    expect(target.hull).toBeCloseTo(-0.25, 9);
    expect(result.destroyed).toBe(true);
    expect(target.dead).toBe(true);
    // Hull exactly at zero is not destroyed (IsDestroyed: hull < 0).
    const atZero = combatant({ hull: 10 });
    const r2 = applyWeaponDamage(atZero, spec({ hullDamage: 10 }));
    expect(atZero.hull).toBe(0);
    expect(r2.destroyed).toBe(false);
  });

  it('regenerates shields up to the maximum', () => {
    const target = combatant({ shields: 0, maxShields: 100 });
    regenerateShields(target, 5);
    expect(target.shields).toBe(5);
    regenerateShields(target, 1000);
    expect(target.shields).toBe(100);
    regenerateShields(target, 0);
    expect(target.shields).toBe(100);
  });
});

describe('the weapon mounts (installed outfits → firing mounts)', () => {
  it('fires an Ammunition outfit through its launcher\'s spec (the labeled stand-in)', () => {
    const mounts = createWeaponMounts(infos, [
      { name: 'Energy Blaster', count: 1 },
      { name: 'Meteor Missile', count: 10 },
    ]);
    expect(mounts).toHaveLength(2);
    const blaster = mounts.find(m => m.outfitName === 'Energy Blaster')!;
    expect(blaster.spec.name).toBe('Energy Blaster');
    expect(blaster.standIn).toBe(false);
    const missile = mounts.find(m => m.outfitName === 'Meteor Missile')!;
    expect(missile.standIn).toBe(true);
    // The stand-in carries the Meteor Missile Launcher's firing attributes.
    expect(missile.spec.name).toBe('Meteor Missile Launcher');
    expect(missile.spec.velocity).toBe(11);
    expect(missile.count).toBe(10);
  });

  it('skips the stand-in when the launcher itself is installed', () => {
    const mounts = createWeaponMounts(infos, [
      { name: 'Meteor Missile Launcher', count: 1 },
      { name: 'Meteor Missile', count: 30 },
    ]);
    expect(mounts).toHaveLength(1);
    expect(mounts[0].outfitName).toBe('Meteor Missile Launcher');
    expect(mounts[0].standIn).toBe(false);
  });

  it('never fires the storage containers', () => {
    const mounts = createWeaponMounts(infos, [
      { name: 'Meteor Missile Box', count: 1 },
      { name: 'D14-RN Shield Generator', count: 1 },
    ]);
    expect(mounts).toHaveLength(0);
  });

  it('marks turret mounts and builds the arc from the weapon attributes', () => {
    // The reference's turret test is the outfit's "turret mounts" attribute
    // (Ship.cpp:1117-1131); the mount's arc comes from the weapon's "arc"
    // attribute (none of the served weapons states one).
    const mounts = createWeaponMounts(infos, [
      { name: 'Energy Blaster', count: 1 },
      { name: 'Blaster Turret', count: 2 },
    ]);
    const gun = mounts.find(m => m.outfitName === 'Energy Blaster')!;
    const turret = mounts.find(m => m.outfitName === 'Blaster Turret')!;
    expect(gun.turret).toBe(false);
    expect(turret.turret).toBe(true);
    expect(turret.turretTurn).toBe(3.6);
    expect(turret.minArc).toBeNull();
    expect(turret.maxArc).toBeNull();
    const root = parseData([
      'outfit "Arc Turret"',
      '\t"turret mounts" -1',
      '\tweapon',
      '\t\t"turret turn" 3',
      '\t\tarc 60',
      '\t\tvelocity 10',
      '\t\tlifetime 50',
    ].join('\n'));
    const arcInfo = parseOutfitWeaponInfo(root.children[0]);
    const arcMounts = createWeaponMounts(
      new Map([[arcInfo.name, arcInfo]]),
      [{ name: arcInfo.name, count: 1 }],
    );
    expect(arcMounts[0].minArc).toBe(-30);
    expect(arcMounts[0].maxArc).toBe(30);
  });
});

describe('turret aim and fire (AI::AimTurrets, Hardpoint::Fire)', () => {
  // A synthetic turret mount: omnidirectional, 3.6 degrees per step (the
  // Blaster Turret's rate).
  function turretMount(overrides: Partial<WeaponMount> = {}): WeaponMount {
    return {
      outfitName: 'Test Turret',
      spec: spec({ velocity: 10, lifetime: 50, inaccuracy: 0 }),
      count: 1,
      cooldown: 0,
      standIn: false,
      turret: true,
      turretTurn: 3.6,
      aim: 0,
      minArc: null,
      maxArc: null,
      ...overrides,
    };
  }

  // Run the system's aim for `steps` steps without firing.
  function aimSteps(system: WeaponSystem, w: Parameters<WeaponSystem['step']>[0], steps: number): void {
    for (let i = 0; i < steps; i += 1) system.step({ ...w, firing: false });
  }

  it('swivels toward the target at the turret turn rate', () => {
    const system = new WeaponSystem([turretMount()]);
    // The target sits east of the ship: bearing 90° in the clock orientation.
    const w = world({ turretTarget: { x: 100, y: 0, vx: 0, vy: 0 } });
    system.step({ ...w, firing: false });
    // One step of turn: exactly the turret turn rate toward the bearing
    // (FireCommand::SetAim's clamp + Hardpoint::Aim).
    expect(system.mounts[0].aim).toBeCloseTo(3.6, 9);
    aimSteps(system, w, 60);
    // Converged on the bearing — the static target's intercept is the target
    // itself (no rendezvous root; the stand-in time keeps the aim on it).
    expect(system.mounts[0].aim).toBeCloseTo(90, 6);
  });

  it('fires along the aim, not the facing', () => {
    const system = new WeaponSystem([turretMount()]);
    const w = world({ turretTarget: { x: 100, y: 0, vx: 0, vy: 0 } });
    aimSteps(system, w, 60);
    // The ship faces up (facing 0) but the turret tracks the target east:
    // the shot flies east, not along the facing (Hardpoint.cpp:298-300:
    // aim = ship.Facing() + angle).
    const result = system.step(w);
    const fire = result.events.find(e => e.kind === 'fire');
    expect(fire).toBeDefined();
    // The aim unit at 90° = (1, 0) — east.
    expect(fire!.aimX).toBeCloseTo(1, 6);
    expect(fire!.aimY).toBeCloseTo(0, 6);
    // The projectile travels toward the target.
    system.step({ ...w, firing: false });
    const p = system.projectiles[0];
    expect(p.x).toBeGreaterThan(0);
    expect(Math.abs(p.y)).toBeLessThan(0.001);
  });

  it('leads a moving target — the rendezvous intercept', () => {
    const system = new WeaponSystem([turretMount()]);
    // The target sits east and moves down (+y): the intercept point is
    // south-east of the ship, so the aim leads past the straight 90°
    // bearing (AI.cpp:3940-3991 — the aim rides the rendezvous point).
    const w = world({ turretTarget: { x: 100, y: 0, vx: 0, vy: 5 } });
    aimSteps(system, w, 200);
    expect(system.mounts[0].aim).toBeGreaterThan(90);
  });

  it('swings back to the idle angle with no target', () => {
    const system = new WeaponSystem([turretMount()]);
    const withTarget = world({ turretTarget: { x: 100, y: 0, vx: 0, vy: 0 } });
    aimSteps(system, withTarget, 60);
    expect(system.mounts[0].aim).toBeCloseTo(90, 6);
    // The target is gone: the focused branch (AI.cpp:3892-3903) swings the
    // turret back to facing forward.
    aimSteps(system, world({}), 60);
    expect(system.mounts[0].aim).toBeCloseTo(0, 6);
  });

  it('clamps the aim to a restricted arc — the nearer edge for an out-of-arc target', () => {
    const system = new WeaponSystem([turretMount({ minArc: -30, maxArc: 30 })]);
    // The target is at bearing 90° — outside the ±30° arc: the aim rides the
    // nearer edge (30), not the bearing (AI.cpp:4010-4022).
    const w = world({ turretTarget: { x: 100, y: 0, vx: 0, vy: 0 } });
    aimSteps(system, w, 60);
    expect(system.mounts[0].aim).toBeCloseTo(30, 6);
  });

  it('a zero turn rate cannot aim — the mount keeps its idle angle', () => {
    // Hardpoint::CanAim is TurnRate(ship) (Hardpoint.cpp:198-201): an
    // anti-missile turret with no stated rate keeps firing along its idle.
    const system = new WeaponSystem([turretMount({ turretTurn: 0 })]);
    const w = world({ turretTarget: { x: 100, y: 0, vx: 0, vy: 0 } });
    aimSteps(system, w, 60);
    expect(system.mounts[0].aim).toBe(0);
  });

  it('solves the rendezvous quadratic (AI::RendezvousTime, AI.cpp:4379-4407)', () => {
    // Head-on: the target closes at 5 u/step, the projectile flies 10 —
    // they meet after 100/15 steps.
    expect(rendezvousTime(100, 0, -5, 0, 10)).toBeCloseTo(100 / 15, 9);
    // Fleeing faster than the projectile flies: no intercept.
    expect(rendezvousTime(10, 0, 20, 0, 10)).toBeNull();
  });
});

describe('Rutilicus coverage — what New Boston\'s outfitters sell', () => {
  // data/human/sales.txt: New Boston (map planets.txt:3889) carries
  // "Basic Outfits" (:149) and "Ammo South" (:216). Their weapon stock:
  // Energy Blaster (a gun) and Meteor Missile (ammunition — the reference's
  // ammo, which fires through its launcher's spec here because no cargo/ammo
  // model exists).
  const salesRoot = parseData(readFileSync('endless-sky/data/human/sales.txt', 'utf8'));

  it('parses every weapon New Boston sells as a weapon with firing attributes', () => {
    const stock = parseOutfitterStockSet(salesRoot, ['Basic Outfits', 'Ammo South']);
    // The stock the task names.
    expect(stock.has('Energy Blaster')).toBe(true);
    expect(stock.has('Meteor Missile')).toBe(true);

    const weapons = ['Energy Blaster', 'Meteor Missile'];
    for (const name of weapons) {
      const info = infos.get(name);
      expect(info, `${name} missing from the outfit catalog`).toBeDefined();
      // Resolve the firing spec the same way the mounts do: the weapon block
      // itself, or the launcher that consumes the ammo.
      let firing: WeaponSpec | null = info!.spec;
      if (!firing) {
        for (const candidate of infos.values()) {
          if (candidate.spec?.ammo === name) {
            firing = candidate.spec;
            break;
          }
        }
      }
      expect(firing, `${name} has no firing attributes`).not.toBeNull();
      expect(firing!.velocity).toBeGreaterThan(0);
      expect(firing!.lifetime).toBeGreaterThan(0);
      expect(firing!.reload).toBeGreaterThanOrEqual(1);
      expect(firing!.shieldDamage + firing!.hullDamage).toBeGreaterThan(0);
    }
  });

  it('spawns a projectile for every weapon New Boston sells', () => {
    const stock = parseOutfitterStockSet(salesRoot, ['Basic Outfits', 'Ammo South']);
    const installed = ['Energy Blaster', 'Meteor Missile']
      .filter(name => stock.has(name))
      .map(name => ({ name, count: 1 }));
    const system = new WeaponSystem(createWeaponMounts(infos, installed));
    // Fire at a target straight ahead so both weapons' shots are in flight.
    const result = system.step(world({ targets: [combatant({ x: 0, y: -250 })] }));
    const firedNames = result.events
      .filter(e => e.kind === 'fire')
      .map(e => (e.kind === 'fire' ? e.spec.name : ''));
    expect(firedNames).toContain('Energy Blaster');
    // The Meteor Missile fires through the launcher stand-in.
    expect(firedNames).toContain('Meteor Missile Launcher');
    expect(result.projectiles).toHaveLength(2);
    // One of them is the missile (velocity 11 along the aim).
    const missile = result.projectiles.find(p => p.spec.name === 'Meteor Missile Launcher');
    expect(missile).toBeDefined();
    expect(missile!.vy).toBeCloseTo(-11, 9);
  });
});
