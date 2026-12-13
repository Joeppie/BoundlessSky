// Weapons — the reference's firing, projectile, beam and damage models,
// reverse-engineered from the pinned reference (v0.10.9-1340):
//   endless-sky/source/Ship.cpp        (Ship::Fire — the per-step fire loop)
//   endless-sky/source/Hardpoint.cpp   (Hardpoint::Fire — aim, inaccuracy,
//                                       spawn position, reload counters)
//   endless-sky/source/Projectile.cpp  (the Projectile constructor — velocity
//                                       composition — and Projectile::Move)
//   endless-sky/source/Distribution.cpp (GenerateInaccuracy — the aim scatter)
//   endless-sky/source/Engine.cpp      (FindCollisions / DoCollisions — the
//                                       swept-segment collision and the damage
//                                       application order)
//   endless-sky/source/CollisionSet.cpp (Line — the government filter on what
//                                       a projectile may hit)
//   endless-sky/source/DamageProfile.cpp (CalculateDamage — shields block hull
//                                       damage while the shields are up)
//   endless-sky/source/Entity.cpp      (TakeDamage / IsDestroyed — hull < 0)
//
// The pinned reference has NO separate beam class (there is no Beam.cpp at
// this pin and no "beams" outfit attribute anywhere in data/): a "beam" weapon
// is an ordinary weapon fired at velocity 300-400 with lifetime 1 — Beam Laser
// (data/human/weapons.txt:254) and Heavy Laser (:318). Its range is
// velocity × lifetime (300 / 400 units), it crosses that range in a single
// step, and the collision sweep (a segment of one velocity length) resolves
// the hit on the firing step. The effects layer draws these as glowing quads;
// everything here treats them as the fast, short-lived projectiles they are.
//
// Not modeled (recorded for docs/LIMITS.md):
//   - Ammunition consumption: Hardpoint.cpp:517 (ExpendAmmo) draws ammo from
//     the ship's cargo; this milestone has no cargo model (docs/LIMITS.md), so
//     firing never expends anything. An installed Ammunition outfit (e.g.
//     "Meteor Missile") therefore fires through a labeled stand-in: the firing
//     attributes of the launcher that consumes it (Meteor Missile Launcher,
//     data/human/weapons.txt:900), because the ammo outfit itself carries no
//     weapon block. When the launcher itself is installed, the launcher fires
//     and the stand-in is skipped (the reference would load the launcher).
//   - Homing / "turn" / tracking: missiles fly straight (acceleration and drag
//     are integrated; the turning is not).
//   - Per-gun hardpoint offsets: the ships.txt "gun x y" lines are parsed as
//     counts only (src/game/Ship.ts), so every weapon fires from the ship's
//     position (Hardpoint.cpp:296-300 would rotate a per-gun offset).
//   - Bursts: every weapon in the served files has the default burst count of
//     1 (Weapon.cpp:285-286), so the cooldown is simply the reload time
//     (Hardpoint.cpp:499-503 + Step at :236-252).
//   - Damage dropoff ("distanceTraveled" scales damage — DamageProfile.cpp
//     :33-36): no weapon in the served files has a dropoff; the distance is
//     tracked but not applied.
//
// Turrets (the feature this build added — the owner: "we also want the
// capacity to perhaps fire things that are turrets and omnidirectional"):
// turrets aim at the ship's CURRENT TARGET and fire along the aim, not the
// facing. The pieces mirrored from the reference: turret-ness is the outfit's
// "turret mounts" attribute (the reference's own test, Ship.cpp:1124); the
// swivel rate is the weapon's "turret turn" (Weapon.cpp:263-264) applied the
// reference's way — FireCommand::SetAim clamps the turn amount to [-1, 1]
// (FireCommand.cpp:152-158) and Hardpoint::Aim turns by TurnRate × amount
// (Hardpoint.cpp:266-286), so the mount turns at most its turret-turn rate
// per step and lands exactly on a delta smaller than one step; the aim point
// is the reference's intercept — the target advanced one step by its relative
// velocity, then by AI::RendezvousTime's solution (AI.cpp:3938-4035,
// :4379-4407); a target outside a mount's arc is aimed at by the nearer arc
// edge (AI.cpp:4010-4022); with no target the focused branch swings the
// turret back to its idle angle (AI.cpp:3892-3903 — "Turrets focus fire"
// defaults on, Preferences.cpp:240), which is facing forward in this flat
// mount model. The reductions: one aim target per ship (the reference also
// aims at its mining target asteroid, AI.cpp:3868-3869), the ship-file
// hardpoint arcs (Ship.cpp:590-660) are not parsed — a weapon's own "arc"
// attribute would restrict the mount, but no served weapon carries one, so
// every served turret is omnidirectional (Hardpoint.h:165's default), and the
// opportunistic sweep (AI.cpp:3905-3925) is not ported.

import { parseData } from '../data/DataParser';
import type { DataNode } from '../data/DataNode';
import { fetchText } from '../data/fetchText';

// --- the weapon spec ---------------------------------------------------------

// One weapon's firing attributes — the reference's Weapon (source/Weapon.cpp's
// parse list), limited to the attributes the served weapon files actually
// define plus the ones the simulation needs.
export interface WeaponSpec {
  // The outfit name that carries the weapon block.
  name: string;
  // The outfit category ("Guns", "Turrets", "Secondary Weapons", ...).
  category: string;
  // Muzzle velocity in units per step — the reference's WeightedVelocity
  // (Weapon.cpp:411): the "velocity override" when it states one, else the
  // "velocity" attribute (Weapon.cpp:240-241).
  velocity: number;
  // Added to the velocity, uniformly at random, per shot (Weapon.cpp:242).
  randomVelocity: number;
  // Lifetime in steps (Weapon.cpp:220-221); the range is velocity × lifetime.
  // A "range override" (Weapon.cpp:386-387) sets the lifetime to
  // rangeOverride / velocity (TotalLifetime, Weapon.cpp:561-572).
  lifetime: number;
  // Added to the lifetime, uniformly at random, per shot (Weapon.cpp:222).
  randomLifetime: number;
  // Reload time in steps, minimum 1 (Weapon.cpp:226-227).
  reload: number;
  // Aim scatter in degrees (Weapon.cpp:191-193).
  inaccuracy: number;
  // The scatter distribution (Weapon.cpp:195-212). Only the two distributions
  // the served weapons use are ported; anything else falls back to triangular.
  inaccuracyDistribution: 'triangular' | 'uniform';
  // Acceleration along the aim in units per step² (Weapon.cpp:244-245).
  acceleration: number;
  // Per-step velocity retention loss (Weapon.cpp:246-247): the reference's
  // Projectile::Move integrates `velocity = velocity × (1 - drag) + accel × aim`.
  drag: number;
  // Shield damage per hit (Weapon.cpp:324-325).
  shieldDamage: number;
  // Hull damage per hit (Weapon.cpp:326-327).
  hullDamage: number;
  // Minable damage per hit (Weapon.cpp:333-337): the hull damage a hit deals
  // to a MINABLE — the Mining Laser's 1.9 (data/human/weapons.txt:399). The
  // reference's DamageProfile picks this over hullDamage for minable
  // entities (DamageProfile.cpp:117-121); the minable side lives in
  // src/game/Harvest.ts. The reference defaults it to the weapon's hull
  // damage when the file states none (Weapon.cpp:407-409) — SPEC-0030
  // REQ-0030.1; the port defaulted 0 before, so only the mining lasers
  // depleted minables. (The "relative minable damage" form, Weapon.cpp:
  // 369-373, is not parsed — no data file uses it.)
  minableDamage: number;
  // Prospecting per hit (Weapon.cpp:384-385): the drop-rate boost a mining
  // hit accumulates on the minable (Minable.cpp:322-326 → the drop rolls,
  // Minable.cpp:268-271).
  prospecting: number;
  // Anti-missile strength (Weapon.cpp:232-233) — recorded, never used: no
  // anti-missile fire exists in this milestone.
  missileStrength: number;
  // Anti-missile rating (Weapon.cpp:234-235, clamped at 0) — one half of the
  // "special" marker the peaceful mission-timer requirement excludes from
  // the firing count (Hardpoint::IsSpecial, Hardpoint.cpp:188-193;
  // MissionTimer.cpp:355-361 — see isSpecialWeapon). Recorded; no
  // anti-missile fire exists in this milestone.
  antiMissile: number;
  // Tractor beam strength (Weapon.cpp:236-237, clamped at 0) — the other
  // half of the special marker. Recorded, never used.
  tractorBeam: number;
  // The projectile sprite name (e.g. "projectile/blaster") — the effects layer
  // keys its glow color off it.
  sprite: string;
  // The fire sound name (Weapon.cpp / sounds/: "blaster", "laser", "meteor",
  // ...). The reference registers "laser~.wav" as the sound "laser"
  // (audio/Audio.cpp:158-164 — the "~" suffix is stripped).
  sound: string;
  // The ammunition outfit this weapon consumes (Weapon.cpp:126-129), or null.
  ammo: string | null;
  // The hit effect name (e.g. "blaster impact") — recorded for the report.
  hitEffect: string;
  // Derived: velocity × lifetime — the range in world units.
  range: number;
  // True for the pinned reference's "beam" weapons: fired at velocity ≥ 100
  // with a lifetime of 1-2 steps, so the projectile crosses its whole range in
  // one step (Beam Laser 300×1, Heavy Laser 400×1). The effects layer draws
  // these as glowing beam quads instead of point bolts. Labeled heuristic —
  // the reference has no beam flag at this pin.
  isBeam: boolean;
  // The turret swivel rate in degrees per step (Weapon.cpp:263-264, "turret
  // turn"; 0 when the weapon block does not state one — the reference's
  // default). A turret mount with a zero rate cannot aim (Hardpoint::CanAim
  // is TurnRate(ship), Hardpoint.cpp:198-201) — it keeps its idle angle.
  // The legacy default of 4 for turret outfits without a stated rate lives
  // in parseOutfitWeaponInfo (Outfit.cpp:463-471).
  turretTurn?: number;
  // The weapon's firing arc in degrees (Weapon.cpp:265-266, "arc") — the
  // width the mount may swivel across (Hardpoint::UpdateArc restricts the
  // hardpoint's arc to it, Hardpoint.cpp:523-560). Absent/0 = 360: no
  // served weapon states one, so every served turret is omnidirectional.
  arc?: number;
}

// What one outfit node carries, weapon or not. The outfit catalog
// (src/game/Outfit.ts) keeps only the NUMERIC weapon attributes — the string
// attributes the fire loop needs (sprite, sound, ammo) are parsed here, from
// the same files.
export interface OutfitWeaponInfo {
  name: string;
  category: string;
  // Null when the outfit has no `weapon` block (engines, ammo, systems, ...).
  spec: WeaponSpec | null;
  // The `ammo` attribute of the weapon block (a launcher), or null.
  ammo: string | null;
  // True for the storage outfits (Meteor Missile Box / Pod, Javelin Storage
  // Crate, ...) that carry a top-level `ammo` line: they store ammunition,
  // they are not itself fired.
  isContainer: boolean;
  // The outfit's "turret mounts" attribute (0 when absent): the reference's
  // turret test — a hardpoint is a turret exactly when the installed outfit's
  // "turret mounts" is non-zero (Ship.cpp:1117-1131). Negative values mark
  // the mount count the outfit consumes (e.g. "turret mounts" -1).
  turretMounts: number;
}

function num(node: DataNode, key: string, fallback = 0): number {
  const child = node.children.find(c => c.tokenOr(0) === key);
  if (!child) return fallback;
  const n = Number(child.tokenOr(1));
  return Number.isFinite(n) ? n : fallback;
}

function str(node: DataNode, key: string): string | null {
  const child = node.children.find(c => c.tokenOr(0) === key);
  if (!child || child.getSize() < 2) return null;
  return child.token(1);
}

// Parse one `weapon` child block into a WeaponSpec. Returns null when the node
// is not a weapon block.
function parseWeaponBlock(outfitName: string, category: string, weaponNode: DataNode): WeaponSpec {
  // The reference's WeightedVelocity (Weapon.cpp:411): a "velocity override"
  // (Weapon.cpp:388-389) replaces the muzzle velocity when it is positive.
  // "range override" (Weapon.cpp:386-387) sets the projectile's range, and
  // TotalLifetime (Weapon.cpp:561-572) becomes rangeOverride /
  // WeightedVelocity() in that case. Both are folded into the effective
  // velocity / lifetime / range this spec carries, so the fire loop, the aim
  // and the draw all read the reference's effective values — a weapon that
  // states only an override (the twin blasters, the torpedo launcher/pod) is
  // no longer left at velocity 0.
  const statedVelocity = num(weaponNode, 'velocity');
  const velocityOverride = Math.max(0, num(weaponNode, 'velocity override'));
  const velocity = velocityOverride > 0 ? velocityOverride : statedVelocity;
  const rangeOverride = Math.max(0, num(weaponNode, 'range override'));
  const statedLifetime = num(weaponNode, 'lifetime');
  const lifetime = rangeOverride > 0 && velocity > 0
    ? rangeOverride / velocity
    : statedLifetime;
  const hullDamage = num(weaponNode, 'hull damage');
  // The inaccuracy distribution: a sub-node of "inaccuracy" names it
  // (Weapon.cpp:195-212). The served weapons all use the reference's default
  // (triangular); uniform is ported too, the normal-family ones fall back to
  // triangular with a warning.
  let distribution: WeaponSpec['inaccuracyDistribution'] = 'triangular';
  const inaccuracyNode = weaponNode.children.find(c => c.tokenOr(0) === 'inaccuracy');
  if (inaccuracyNode) {
    for (const sub of inaccuracyNode.children) {
      const token = sub.tokenOr(0);
      if (token === 'uniform' || token === 'triangular') distribution = token;
      else if (token === 'narrow' || token === 'medium' || token === 'wide') distribution = 'triangular';
    }
  }
  return {
    name: outfitName,
    category,
    velocity,
    randomVelocity: num(weaponNode, 'random velocity'),
    lifetime,
    randomLifetime: num(weaponNode, 'random lifetime'),
    reload: Math.max(1, num(weaponNode, 'reload', 1)),
    inaccuracy: num(weaponNode, 'inaccuracy'),
    inaccuracyDistribution: distribution,
    acceleration: num(weaponNode, 'acceleration'),
    drag: num(weaponNode, 'drag'),
    shieldDamage: num(weaponNode, 'shield damage'),
    hullDamage,
    // "Minable damage defaults to hull damage instead of 0" when the file
    // states none (Weapon.cpp:407-409) — SPEC-0030 REQ-0030.1; a stated
    // line, 0 included, stands as written. The port defaulted 0 before
    // this, so only the mining lasers' stated lines chipped a minable.
    minableDamage: weaponNode.children.some(c => c.tokenOr(0) === 'minable damage')
      ? num(weaponNode, 'minable damage')
      : hullDamage,
    prospecting: num(weaponNode, 'prospecting'),
    missileStrength: num(weaponNode, 'missile strength'),
    // The special-weapon markers (Weapon.cpp:234-237: max(0., value)).
    antiMissile: Math.max(0, num(weaponNode, 'anti-missile')),
    tractorBeam: Math.max(0, num(weaponNode, 'tractor beam')),
    sprite: str(weaponNode, 'sprite') ?? '',
    sound: str(weaponNode, 'sound') ?? '',
    ammo: str(weaponNode, 'ammo'),
    hitEffect: str(weaponNode, 'hit effect') ?? '',
    range: rangeOverride > 0 ? rangeOverride : velocity * lifetime,
    isBeam: velocity >= 100 && lifetime <= 2,
    // The turret swivel rate (Weapon.cpp:263-264) and the weapon's firing arc
    // (Weapon.cpp:265-266); an absent attribute parses as 0 — the mount
    // builder reads 0 as the defaults (0 rate / 360° arc).
    turretTurn: num(weaponNode, 'turret turn'),
    arc: num(weaponNode, 'arc'),
  };
}

// Hardpoint::IsSpecial (Hardpoint.cpp:188-193): an anti-missile or tractor
// beam weapon. The peaceful mission-timer requirement does not count them
// against the player — they are defensive and automatic
// (MissionTimer.cpp:355-361).
export function isSpecialWeapon(spec: WeaponSpec): boolean {
  return spec.antiMissile > 0 || spec.tractorBeam > 0;
}

// Parse one `outfit "<name>"` node into an OutfitWeaponInfo.
export function parseOutfitWeaponInfo(node: DataNode, onWarn?: (message: string) => void): OutfitWeaponInfo {
  const name = node.tokenOr(1);
  let category = '';
  let spec: WeaponSpec | null = null;
  let ammo: string | null = null;
  let isContainer = false;
  let turretMounts = 0;
  for (const child of node.children) {
    const key = child.tokenOr(0);
    if (key === 'category') category = child.tokenOr(1);
    else if (key === 'weapon') {
      if (!spec) spec = parseWeaponBlock(name, category, child);
    } else if (key === 'ammo') {
      // A top-level `ammo` line marks a storage container (Outfit.cpp:371-375
      // stores it as a linked outfit); inside a weapon block it is the weapon's
      // ammunition — handled in parseWeaponBlock.
      isContainer = true;
    } else if (key === 'turret mounts') {
      const value = Number(child.tokenOr(1));
      turretMounts = Number.isFinite(value) ? value : 0;
    }
  }
  if (spec) ammo = spec.ammo;
  if (isContainer && !spec) {
    // Storage outfit — record what it stores so the outfitter's linked-outfit
    // checks could read it later (not modeled — docs/LIMITS.md).
    const ammoNode = node.children.find(c => c.tokenOr(0) === 'ammo');
    if (ammoNode) ammo = ammoNode.tokenOr(1);
  }
  // Legacy support for turrets that don't specify a turn rate (Outfit.cpp:
  // 463-471): a turret outfit whose weapon has no "turret turn" (and is not
  // an anti-missile or tractor beam) gets the reference's default of 4.
  if (
    spec && turretMounts !== 0 && !spec.turretTurn
    && spec.antiMissile <= 0 && spec.tractorBeam <= 0
  ) {
    spec.turretTurn = 4;
  }
  return { name, category, spec, ammo, isContainer, turretMounts };
}

// Read every `outfit` node of one parsed file.
export function parseWeaponInfos(root: DataNode, onWarn?: (message: string) => void): Map<string, OutfitWeaponInfo> {
  const infos = new Map<string, OutfitWeaponInfo>();
  for (const node of root.children) {
    if (node.tokenOr(0) !== 'outfit') continue;
    const info = parseOutfitWeaponInfo(node, onWarn);
    if (!info.name) continue;
    if (infos.has(info.name)) {
      onWarn?.(`duplicate outfit "${info.name}" — skipped`);
      continue;
    }
    infos.set(info.name, info);
  }
  return infos;
}

// The same four outfit files the outfit catalog loads (src/data/OutfitterData.ts
// :90-95) — the weapons live in weapons.txt, but a weapon block can appear in
// any of them, so all four are parsed. Memoized like the catalog's loader.
const WEAPON_INFO_URLS = [
  'data/human/outfits.txt',
  'data/human/weapons.txt',
  'data/human/engines.txt',
  'data/human/power.txt',
];

let weaponInfosPromise: Promise<Map<string, OutfitWeaponInfo>> | null = null;

export function loadWeaponInfos(onWarn?: (message: string) => void): Promise<Map<string, OutfitWeaponInfo>> {
  if (!weaponInfosPromise) {
    const promise = (async () => {
      const texts = await Promise.all(WEAPON_INFO_URLS.map(u => fetchText(u)));
      const infos = new Map<string, OutfitWeaponInfo>();
      for (const text of texts) {
        for (const [name, info] of parseWeaponInfos(parseData(text), onWarn)) {
          if (!infos.has(name)) infos.set(name, info);
        }
      }
      return infos;
    })();
    promise.catch(() => { if (weaponInfosPromise === promise) weaponInfosPromise = null; });
    weaponInfosPromise = promise;
  }
  return weaponInfosPromise;
}

// --- aim inaccuracy (Distribution.cpp:64-81) ----------------------------------

// The reference's GenerateInaccuracy. The served weapons use the default
// (triangular): (Random::Real() - Random::Real()) × value degrees. Uniform:
// 2 × (rand - .5) × value. The normal family (narrow/medium/wide) is not
// ported — parseWeaponBlock maps it onto triangular.
export function generateInaccuracy(value: number, distribution: WeaponSpec['inaccuracyDistribution'], rand: () => number): number {
  if (!value) return 0;
  if (distribution === 'uniform') return 2 * (rand() - 0.5) * value;
  return (rand() - rand()) * value;
}

// --- turret aim (AI::AimTurrets, AI.cpp:3820-4079) ----------------------------

// Normalize degrees into [-180, 180) — the reference's Angle wrap (Angle.cpp:
// 107-112 keeps [0, 360); the aim arithmetic here works in degrees and only
// the deltas need the wrap).
function wrapDeg(deg: number): number {
  let d = deg % 360;
  if (d >= 180) d -= 360;
  if (d < -180) d += 360;
  return d;
}

// The reference's Angle(Point) in degrees (Angle.cpp:91-94): TO_DEG ×
// atan2(x, -y) — the same clock orientation the flight view's facing uses
// (0 = up, clockwise positive, y down).
function angleDegOf(x: number, y: number): number {
  return (180 / Math.PI) * Math.atan2(x, -y);
}

// AI::RendezvousTime (AI.cpp:4379-4407): how many steps it takes a
// projectile at speed vp to intercept a body at relative position p moving
// at relative velocity v — the quadratic
//   (v·v − vp²) t² + 2 (p·v) t + (p·p) = 0
// solved for the smallest non-negative root. Null when no root is non-
// negative (the projectile can never catch the body) — the caller falls back
// to the reference's stand-in time (AI.cpp:3985-3988). The degenerate
// a ≈ 0 case (vp == |v|) reduces to the linear root; the reference divides
// by 2a there (inf/NaN) and its root filters absorb it — labeled.
export function rendezvousTime(
  px: number, py: number, vx: number, vy: number, vp: number,
): number | null {
  const a = vx * vx + vy * vy - vp * vp;
  const b = 2 * (px * vx + py * vy);
  const c = px * px + py * py;
  if (Math.abs(a) < 1e-12) {
    if (Math.abs(b) < 1e-12) return null;
    const t = -c / b;
    return t >= 0 ? t : null;
  }
  const discriminant = b * b - 4 * a * c;
  if (discriminant < 0) return null;
  const root = Math.sqrt(discriminant);
  const r1 = (-b + root) / (2 * a);
  const r2 = (-b - root) / (2 * a);
  if (r1 >= 0 && r2 >= 0) return Math.min(r1, r2);
  if (r1 >= 0 || r2 >= 0) return Math.max(r1, r2);
  return null;
}

// --- combatants and projectiles ------------------------------------------------

// Anything a projectile can hit or a damage event can land on. The flight view
// adapts the player's ship and each traffic ship to this; tests build them by
// hand. Positions/velocities are in the flight view's world units (units per
// step, y down — FlightSim).
export interface Combatant {
  // View-side identity (the traffic ship object, "player", ...).
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  // Collision radius in world units. The reference collides against the ship's
  // sprite mask (CollisionSet.cpp:188-190); a circle is the labeled stand-in
  // (the flight view uses one radius for every hull).
  radius: number;
  shields: number;
  maxShields: number;
  hull: number;
  maxHull: number;
  // Set when hull drops below 0 — the reference's IsDestroyed (Entity.cpp:237-240).
  dead: boolean;
}

// A live projectile — the reference's Projectile (source/Projectile.h), the
// homing/targeting/submunition fields stripped.
export interface Projectile {
  x: number;
  y: number;
  vx: number;
  vy: number;
  // The unit aim at spawn — the reference keeps the projectile's angle fixed
  // for non-homing weapons and integrates acceleration along it
  // (Projectile.cpp:295-303).
  aimX: number;
  aimY: number;
  // The velocity change relative to the firing ship (Projectile.cpp:88:
  // dV = angle.Unit() × (velocity + Random × randomVelocity)); tracked so
  // distanceTraveled measures the projectile's own power, as the reference
  // does (Projectile.cpp:307). Not applied to damage (no dropoff weapons).
  dvX: number;
  dvY: number;
  distanceTraveled: number;
  spec: WeaponSpec;
  // Remaining lifetime in steps (Projectile.cpp:78).
  lifetime: number;
  dead: boolean;
}

// One installed weapon type on the firing ship. `count` outfits of the same
// name fire together each time the mount is ready — the reference gives every
// hardpoint its own reload counter (Hardpoint.cpp:499-503), and identical
// outfits all start ready and reload together, so one shared counter with a
// volley of `count` shots is the same cadence (labeled).
export interface WeaponMount {
  outfitName: string;
  spec: WeaponSpec;
  count: number;
  // Steps until ready; ready at ≤ 0 (Hardpoint::IsReady: burstReload ≤ 0).
  cooldown: number;
  // True when this mount is an Ammunition outfit firing through its launcher's
  // spec (the labeled stand-in — see the header note).
  standIn: boolean;
  // True for a turret mount — the outfit's "turret mounts" attribute is
  // non-zero (the reference's test, Ship.cpp:1117-1131). Turrets swivel
  // toward the aim target and fire along the aim (aimTurrets/fire); guns
  // fire along the facing as before.
  turret: boolean;
  // The swivel rate in degrees per step (Hardpoint::TurnRate, Hardpoint.cpp:
  // 139-145 — the weapon's "turret turn"; the ship's turret-turn multiplier
  // is not folded in, labeled in the header). 0 = the mount cannot aim
  // (Hardpoint::CanAim, Hardpoint.cpp:198-201) — it keeps its idle angle and
  // fires along it.
  turretTurn: number;
  // The mount's current aim, in degrees RELATIVE to the ship's facing (the
  // reference stores the hardpoint angle the same way — Hardpoint::Fire:
  // aim = ship.Facing() + angle, Hardpoint.cpp:296-300). Guns keep 0.
  aim: number;
  // The firing arc relative to the facing (degrees), or null when the mount
  // is omnidirectional (Hardpoint.h:165's default — no served weapon states
  // an "arc", so every served turret lands here). The aim turns within the
  // arc (Hardpoint::Aim's clamp, Hardpoint.cpp:266-286).
  minArc: number | null;
  maxArc: number | null;
}

// Build the firing mounts from the ship's installed outfit names. Rules:
//   - an outfit with a weapon block fires its own spec;
//   - an Ammunition outfit with no weapon block and no top-level `ammo` line
//     (a consumable, e.g. "Meteor Missile") fires through the launcher that
//     consumes it (the spec whose `ammo` names it) — the labeled stand-in;
//   - the stand-in is skipped when the launcher itself is installed (then the
//     launcher fires, and the reference would consume the ammo from cargo —
//     no cargo model, docs/LIMITS.md);
//   - storage containers (top-level `ammo` line) never fire.
// A mount is a turret when the outfit's "turret mounts" attribute is
// non-zero — the reference's test (Ship.cpp:1117-1131); its arc comes from
// the weapon's "arc" attribute (none of the served weapons states one, so
// every served turret is omnidirectional — Hardpoint.h:165's default).
export function createWeaponMounts(
  infos: Map<string, OutfitWeaponInfo>,
  installed: readonly { name: string; count: number }[],
): WeaponMount[] {
  const mounts: WeaponMount[] = [];
  // A launcher installed for this ammo cancels the ammo's stand-in.
  const launchedAmmo = new Set<string>();
  for (const entry of installed) {
    const info = infos.get(entry.name);
    if (info?.spec?.ammo) launchedAmmo.add(info.spec.ammo);
  }
  const build = (outfitName: string, spec: WeaponSpec, count: number, standIn: boolean, turret: boolean): WeaponMount => {
    // The arc: a weapon's "arc" restricts the mount to that width around the
    // idle angle (0 = forward); absent/0/360 leaves it omnidirectional.
    const arc = spec.arc ?? 0;
    const restricted = arc > 0 && arc < 360;
    return {
      outfitName,
      spec,
      count,
      cooldown: 0,
      standIn,
      turret,
      turretTurn: spec.turretTurn ?? 0,
      aim: 0,
      minArc: restricted ? -arc / 2 : null,
      maxArc: restricted ? arc / 2 : null,
    };
  };
  for (const entry of installed) {
    if (entry.count <= 0) continue;
    const info = infos.get(entry.name);
    if (!info) continue;
    const turret = info.turretMounts !== 0;
    if (info.spec) {
      mounts.push(build(entry.name, info.spec, entry.count, false, turret));
      continue;
    }
    if (info.isContainer || info.category !== 'Ammunition') continue;
    if (launchedAmmo.has(entry.name)) continue;
    // Find the launcher that consumes this ammo.
    let launcherSpec: WeaponSpec | null = null;
    let launcherTurret = false;
    for (const candidate of infos.values()) {
      if (candidate.spec?.ammo === entry.name) {
        launcherSpec = candidate.spec;
        launcherTurret = candidate.turretMounts !== 0;
        break;
      }
    }
    if (launcherSpec) {
      mounts.push(build(entry.name, launcherSpec, entry.count, true, launcherTurret));
    }
  }
  return mounts;
}

// --- the weapon system ----------------------------------------------------------

// What one step of the weapon system produced, for the view to draw and sound.
export type WeaponEvent =
  // A weapon fired: the muzzle position, the aim, and the beam geometry for
  // beam weapons (start → start + aim × range). `audible` gates the fire
  // sound: the view mutes distant traffic fire (a swarm would otherwise be a
  // wall of noise and audio buffers); undefined means audible.
  | { kind: 'fire'; x: number; y: number; aimX: number; aimY: number; spec: WeaponSpec; beamLength: number; audible?: boolean }
  // A projectile hit a ship or an asteroid at (x, y). `asteroidId` names the
  // asteroid when the hit was on one that carries an id (the flight view's
  // minables — Engine.cpp:2501-2502 lets weapons that CanCollideMinables hit
  // them, and the view applies the minable damage the event reports).
  | { kind: 'hit'; x: number; y: number; targetId: string | null; spec: WeaponSpec; asteroidId?: string }
  // A ship's hull went below 0 — the reference's ShipEvent::DESTROY
  // (Ship.cpp:4721-4728). `mass`-free: the view picks the explosion tier.
  | { kind: 'destroyed'; x: number; y: number; targetId: string; spec: WeaponSpec }
  // A projectile ran out of lifetime (its die effect would appear here —
  // Projectile.cpp:152-163; not drawn in this milestone).
  | { kind: 'expire'; x: number; y: number; spec: WeaponSpec };

export interface WeaponWorld {
  // The firing ship.
  shooter: { x: number; y: number; vx: number; vy: number; facing: number };
  // Whether the fire command is held (the reference's Command::PRIMARY —
  // keys.txt:7 "Fire primary weapon").
  firing: boolean;
  // Every combatant in the world except the shooter (the reference's ship list;
  // the flagship never hits itself — CollisionSet.cpp:184-187 skips a ship
  // whose government is not the projectile's enemy and that is not targeted).
  targets: Combatant[];
  // The asteroid field's rocks — and the system's minables when the world
  // carries them: the reference's FindCollisions runs CollideMinables for
  // every weapon that allows it (Engine.cpp:2501-2502; minable collisions
  // are on by default and only "phasing" / "no minable collisions" turn
  // them off, Weapon.cpp:55-61/:75-76 — no served weapon carries either,
  // so every weapon here can hit a minable). An entry with an `id` reports
  // which body the hit landed on (the view applies the minable damage the
  // event reports); regular field rocks carry no id and take no damage
  // (they are scenery the projectile stops on — AsteroidField.cpp:127-155).
  asteroids: readonly { x: number; y: number; radius: number; id?: string }[];
  // The body the ship's turrets aim at (the reference's AimTurrets target:
  // the ship's current target — AI.cpp:3830-3864; the mining-target-asteroid
  // arm, AI.cpp:3868-3869, is not ported — one aim target per ship, labeled
  // in the header). Null/absent: no target — the turrets swing back to their
  // idle angle (the focused branch, AI.cpp:3892-3903).
  turretTarget?: { x: number; y: number; vx: number; vy: number } | null;
  // The government/target filter on what a projectile may hit
  // (CollisionSet.cpp:184-187). True = hittable.
  hittable: (target: Combatant) => boolean;
  // The injected random source (the reference's Random::Real()).
  rand: () => number;
}

// The outcome of one step: the events plus the (mutated) projectile list.
export interface WeaponStepResult {
  events: WeaponEvent[];
  projectiles: Projectile[];
}

const DEG_TO_RAD = Math.PI / 180;

// The fraction along segment (ax,ay)→(bx,by) where it first enters the circle
// around (px,py) — the reference's intersection range (the mask sweep returns
// where the projectile touches the body, CollisionSet.cpp:188-196). Null when
// the segment never enters.
function segmentHitT(ax: number, ay: number, bx: number, by: number, px: number, py: number, radius: number): number | null {
  const dx = bx - ax;
  const dy = by - ay;
  const fx = ax - px;
  const fy = ay - py;
  // Starting inside counts as an immediate hit (the reference's mask sweep
  // does the same for an overlap at the segment start).
  if (fx * fx + fy * fy <= radius * radius) return 0;
  const a = dx * dx + dy * dy;
  if (a <= 1e-12) return null;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - radius * radius;
  const discriminant = b * b - 4 * a * c;
  if (discriminant < 0) return null;
  const t = (-b - Math.sqrt(discriminant)) / (2 * a);
  if (t < 0 || t > 1) return null;
  return t;
}

export class WeaponSystem {
  mounts: WeaponMount[];
  projectiles: Projectile[] = [];
  // The beam fire events awaiting a collision clip (REQ-0035.1): a beam's
  // fire event is emitted at the weapon's full range in fire(); if the beam
  // hits in that same step, collide() shortens the event to the impact.
  // Keyed by the projectile, cleared at the start of every step (fire and
  // collide both run inside one step, so an entry never outlives its step).
  private beamFireEvents = new Map<Projectile, WeaponEvent>();

  constructor(mounts: WeaponMount[]) {
    this.mounts = mounts;
  }

  // One engine step, in the reference's order (Engine::Advance):
  //   1. the existing projectiles move (Projectile::Move — the reference fires
  //      first but splices the new projectiles onto the list AFTER the Move
  //      loop, Engine.cpp:1855-1883, so this step's shots do not move this
  //      step);
  //   2. the turrets swivel (Ship::Update "Move the turrets" —
  //      armament.Aim, Ship.cpp:2113-2115, applied before the movement);
  //   3. the ships fire (Ship::Fire → Hardpoint::Fire), then the reload
  //      counters step (armament.Step, Ship.cpp:2755);
  //   4. every projectile is collision-checked along a segment of one velocity
  //      length (Engine::FindCollisions) and the closest hit resolves
  //      (DoCollisions) — including this step's fresh shots.
  step(world: WeaponWorld): WeaponStepResult {
    const events: WeaponEvent[] = [];
    this.beamFireEvents.clear();
    this.move(world, events);
    this.aimTurrets(world);
    this.fire(world, events);
    this.stepCooldowns();
    this.collide(world, events);
    return { events, projectiles: this.projectiles };
  }

  // The turret swivel — AI::AimTurrets (AI.cpp:3820-4079) reduced to one aim
  // target per ship, applied the reference's way: the aim command is the
  // delta to the intercept point over the turret turn rate, clamped to
  // [-1, 1] (FireCommand::SetAim, FireCommand.cpp:152-158), and Hardpoint::
  // Aim turns by TurnRate × amount within the arc (Hardpoint.cpp:266-286) —
  // so each step the mount turns at most its turret-turn rate toward the
  // aim point and lands exactly on it when the delta is smaller than one
  // step. No target: the focused branch swings back to the idle angle (0 =
  // forward in this flat mount model — AI.cpp:3892-3903). A mount whose
  // turret turn rate is 0 cannot aim (Hardpoint::CanAim, Hardpoint.cpp:
  // 198-201) — it keeps its angle (an anti-missile turret fires along its
  // idle angle like the reference does).
  private aimTurrets(world: WeaponWorld): void {
    const { shooter } = world;
    const target = world.turretTarget ?? null;
    for (const mount of this.mounts) {
      if (!mount.turret || mount.turretTurn <= 0) continue;
      let desired: number;
      if (!target) {
        desired = 0;
      } else {
        // The aim point (AI.cpp:3940-3991): the target relative to the
        // muzzle, advanced one step by its velocity relative to the ship
        // (the subtraction applies only to weapons without their own
        // acceleration), then by the rendezvous time — the intercept.
        let px = target.x - shooter.x;
        let py = target.y - shooter.y;
        let vx = target.vx;
        let vy = target.vy;
        if (mount.spec.acceleration <= 0) {
          vx -= shooter.vx;
          vy -= shooter.vy;
        }
        px += vx;
        py += vy;
        // WeightedVelocity + .5 × RandomVelocity (AI.cpp:3946-3947).
        const vp = mount.spec.velocity + 0.5 * mount.spec.randomVelocity;
        const distance = Math.hypot(px, py);
        // Beam weapons hit instantaneously when in range (AI.cpp:3955-3963).
        const instantaneous = mount.spec.lifetime === 1 && mount.spec.randomLifetime === 0;
        let t = instantaneous && distance < vp ? 0 : rendezvousTime(px, py, vx, vy, vp);
        if (t === null) {
          // No intersection — the reference's stand-in time keeps the turret
          // pointed along the target's motion (AI.cpp:3983-3986).
          t = Math.max(distance / (vp > 0 ? vp : 1), 2 * mount.spec.lifetime);
        }
        px += vx * t;
        py += vy * t;
        // The aim direction: the angle of that point (Angle(Point),
        // Angle.cpp:91-94), made relative to the ship's facing.
        desired = wrapDeg(angleDegOf(px, py) - shooter.facing);
        // Arc gating (AI.cpp:4004-4022): a target outside the arc is aimed
        // at by the nearer arc edge (the reference's strict < picks the max
        // edge on a tie).
        if (mount.minArc !== null && mount.maxArc !== null) {
          if (desired < mount.minArc || desired > mount.maxArc) {
            const toMin = Math.abs(wrapDeg(desired - mount.minArc));
            const toMax = Math.abs(wrapDeg(desired - mount.maxArc));
            desired = toMin < toMax ? mount.minArc : mount.maxArc;
          }
        }
      }
      // Turn toward the desired angle at the turret turn rate — the clamped
      // SetAim amount: the full delta within one step's turn, the rate
      // itself beyond it. Hardpoint::Aim's arc clamp keeps the angle inside
      // [minArc, maxArc] (Hardpoint.cpp:272-284).
      const delta = wrapDeg(desired - mount.aim);
      const stepDeg = Math.max(-mount.turretTurn, Math.min(mount.turretTurn, delta));
      mount.aim = wrapDeg(mount.aim + stepDeg);
      if (mount.minArc !== null && mount.maxArc !== null) {
        mount.aim = Math.max(mount.minArc, Math.min(mount.maxArc, mount.aim));
      }
    }
  }

  // Hardpoint::Step (Hardpoint.cpp:236-252) — one step of every reload
  // counter. With the default burst count of 1 the whole readiness rule
  // reduces to this counter (IsReady: burstReload ≤ 0 && burstCount).
  private stepCooldowns(): void {
    for (const mount of this.mounts) {
      if (mount.cooldown > 0) mount.cooldown -= 1;
    }
  }

  // Ship::Fire (Ship.cpp:2702-2757) → Hardpoint::Fire (Hardpoint.cpp:291-320).
  private fire(world: WeaponWorld, events: WeaponEvent[]): void {
    if (!world.firing) return;
    const { shooter, rand } = world;
    for (const mount of this.mounts) {
      if (mount.cooldown > 0) continue;
      mount.cooldown += mount.spec.reload;
      for (let i = 0; i < mount.count; i += 1) {
        // The aim: the ship's facing plus the weapon's inaccuracy
        // (Hardpoint.cpp:305-307 — the same scatter the firing effects get).
        // A turret mount adds its swiveled angle (Hardpoint.cpp:298-300:
        // aim = ship.Facing() + angle) — turrets fire along the aim, guns
        // along the facing.
        const scatter = generateInaccuracy(mount.spec.inaccuracy, mount.spec.inaccuracyDistribution, rand);
        const aimDeg = shooter.facing + (mount.turret ? mount.aim : 0) + scatter;
        const aimRad = aimDeg * DEG_TO_RAD;
        const aimX = Math.sin(aimRad);
        const aimY = -Math.cos(aimRad);
        // The velocity composition (Projectile.cpp:86-88): the projectile
        // inherits the ship's velocity and adds the muzzle velocity along the
        // aim, plus the random velocity.
        const speed = mount.spec.velocity + rand() * mount.spec.randomVelocity;
        const dvX = aimX * speed;
        const dvY = aimY * speed;
        // The lifetime, plus the random lifetime (Projectile.cpp:90-92).
        let lifetime = mount.spec.lifetime;
        if (mount.spec.randomLifetime > 0) {
          lifetime += Math.floor(rand() * (mount.spec.randomLifetime + 1));
        }
        // Spawn position: the ship's position. (The reference spawns at the
        // hardpoint — ship position + facing.Rotate(gun offset) — and offsets
        // the draw position by half the ship velocity, Hardpoint.cpp:296-308;
        // the per-gun offsets are not parsed here — see the header note.)
        const projectile: Projectile = {
          x: shooter.x,
          y: shooter.y,
          vx: shooter.vx + dvX,
          vy: shooter.vy + dvY,
          aimX,
          aimY,
          dvX,
          dvY,
          distanceTraveled: 0,
          spec: mount.spec,
          lifetime,
          dead: false,
        };
        this.projectiles.push(projectile);
        const fireEvent: WeaponEvent = {
          kind: 'fire',
          x: shooter.x,
          y: shooter.y,
          aimX,
          aimY,
          spec: mount.spec,
          beamLength: mount.spec.isBeam ? mount.spec.range : 0,
        };
        events.push(fireEvent);
        // The beam clip (REQ-0035.1): remember the fire event so collide()
        // can shorten it to the impact if this beam hits in this step.
        if (mount.spec.isBeam) this.beamFireEvents.set(projectile, fireEvent);
        // Hardpoint.cpp:505-509: the weapon's sound plays at the muzzle.
        // (Ammo expenditure — Hardpoint.cpp:515-517 — is absent: no cargo model.)
      }
    }
  }

  // Projectile::Move (Projectile.cpp:146-320), the homing/split/fade parts
  // stripped: lifetime first, then the acceleration/drag integration and the
  // position step.
  private move(world: WeaponWorld, events: WeaponEvent[]): void {
    for (const p of this.projectiles) {
      if (p.dead) continue;
      p.lifetime -= 1;
      if (p.lifetime <= 0) {
        p.dead = true;
        events.push({ kind: 'expire', x: p.x, y: p.y, spec: p.spec });
        continue;
      }
      if (p.spec.acceleration > 0) {
        // Projectile.cpp:295-303: velocity = velocity × (1 - drag) + accel × aim.
        const d = 1 - p.spec.drag;
        p.vx = p.vx * d + p.spec.acceleration * p.aimX;
        p.vy = p.vy * d + p.spec.acceleration * p.aimY;
        p.dvX = p.dvX * d + p.spec.acceleration * p.aimX;
        p.dvY = p.dvY * d + p.spec.acceleration * p.aimY;
      }
      p.x += p.vx;
      p.y += p.vy;
      // The reference measures the distance traveled under the projectile's own
      // power (Projectile.cpp:306-307); used for damage dropoff, which no
      // served weapon has — tracked, not applied.
      p.distanceTraveled += Math.hypot(p.dvX, p.dvY);
    }
    // Prune the dead (the reference's Prune, Engine.cpp:1859).
    this.projectiles = this.projectiles.filter(p => !p.dead);
  }

  // Engine::FindCollisions (Engine.cpp:2446-2543) + DoCollisions
  // (Engine.cpp:2599-2643), reduced to circles: every live projectile sweeps a
  // segment of one velocity length from its current position; the closest hit
  // wins and the projectile dies (hitsRemaining defaults to 1 —
  // Projectile.cpp:83). The reference pools same-frame hits per ship and sorts
  // them by shield damage (DoCollisions) — with the served weapons' single
  // hits per volley the ordering is immaterial; hits apply in list order.
  private collide(world: WeaponWorld, events: WeaponEvent[]): void {
    for (const p of this.projectiles) {
      if (p.dead) continue;
      const ax = p.x;
      const ay = p.y;
      const bx = p.x + p.vx;
      const by = p.y + p.vy;

      let bestT: number | null = null;
      let bestTarget: Combatant | null = null;
      let bestAsteroid: { x: number; y: number; radius: number; id?: string } | null = null;

      for (const target of world.targets) {
        if (target.dead || !world.hittable(target)) continue;
        const t = segmentHitT(ax, ay, bx, by, target.x, target.y, target.radius);
        if (t !== null && (bestT === null || t < bestT)) {
          bestT = t;
          bestTarget = target;
          bestAsteroid = null;
        }
      }
      for (const rock of world.asteroids) {
        const t = segmentHitT(ax, ay, bx, by, rock.x, rock.y, rock.radius);
        if (t !== null && (bestT === null || t < bestT)) {
          bestT = t;
          bestTarget = null;
          bestAsteroid = rock;
        }
      }

      if (bestT === null) continue;
      // The impact point: the reference places the hit effect at
      // position + velocity × intersection (Projectile.cpp:330-336).
      const hx = ax + (bx - ax) * bestT;
      const hy = ay + (by - ay) * bestT;
      p.dead = true;
      // The beam clip (REQ-0035.1): a beam that hits in the step it was fired
      // stops at the impact — its drawn length becomes the distance from the
      // ship to the impact point and its direction points at that point,
      // instead of running to the weapon's full range. The fire event is the
      // one fire() recorded for this projectile; the hit effect below lands
      // at the same (hx, hy), so beam and impact meet.
      const fireEvent = this.beamFireEvents.get(p);
      if (fireEvent && fireEvent.kind === 'fire') {
        const segLen = Math.hypot(p.vx, p.vy);
        if (segLen > 0) {
          fireEvent.beamLength = bestT * segLen;
          fireEvent.aimX = p.vx / segLen;
          fireEvent.aimY = p.vy / segLen;
        }
      }
      events.push({
        kind: 'hit',
        x: hx,
        y: hy,
        targetId: bestTarget ? bestTarget.id : null,
        spec: p.spec,
        asteroidId: bestAsteroid?.id,
      });
      if (bestTarget) {
        const wasDead = bestTarget.dead;
        const result = applyWeaponDamage(bestTarget, p.spec);
        if (!wasDead && result.destroyed) {
          events.push({ kind: 'destroyed', x: bestTarget.x, y: bestTarget.y, targetId: bestTarget.id, spec: p.spec });
        }
      }
      // Asteroids take no damage in the reference's regular field (they are
      // scenery the projectile stops on — AsteroidField.cpp:127-155); a
      // minable's damage is the world's to apply — the hit event carries the
      // body's id when it has one (Engine.cpp:2573-2578 routes the minable
      // collision through a DamageProfile; src/game/Harvest.ts is that
      // profile's minable path).
    }
    this.projectiles = this.projectiles.filter(p => !p.dead);
  }
}

// --- damage (DamageProfile.cpp + Entity::TakeDamage) -----------------------------

export interface DamageResult {
  // The shield damage that landed (the excess over the current shields is
  // lost — DamageProfile.cpp:96-99 caps the bleed-through, never overflows
  // into the hull).
  shieldDamage: number;
  // The hull damage that landed.
  hullDamage: number;
  // True when the hull dropped below 0 (Entity::IsDestroyed — Entity.cpp:237-240).
  destroyed: boolean;
}

// Apply one hit's damage. The reference's rule (DamageProfile.cpp:64-113):
// shield damage always strikes the shields (blocked 0% by them); hull damage
// is blocked 100% while the shields are up (shieldFraction = 1 with no
// piercing/permeability — the served weapons carry none) and only lands once
// the shields are down. Shield damage with the shields down is wasted
// (ResourceLevels::Damage clamps shields at 0). Hull damage per hit is capped
// at the hull level until disabled (hull + 0.25 above the minimum-hull
// threshold, Entity.cpp:217-223 — the threshold attribute is not parsed, so
// the cap is hull + 0.25); the excess would become "disabled damage", which
// the served weapons do not have.
export function applyWeaponDamage(target: Combatant, spec: WeaponSpec): DamageResult {
  let shieldDamage = 0;
  let hullDamage = 0;
  if (target.shields > 0) {
    // Shield damage lands on the shields, capped at what they hold.
    shieldDamage = Math.min(spec.shieldDamage, target.shields);
    target.shields -= shieldDamage;
    // Hull damage is fully blocked while the shields hold (no piercing).
  } else {
    // Shields down: hull damage lands, capped at hull + 0.25 (the disabled
    // threshold); shield damage is wasted.
    hullDamage = Math.min(spec.hullDamage, Math.max(0, target.hull + 0.25));
    target.hull -= hullDamage;
  }
  const destroyed = target.hull < 0;
  if (destroyed) target.dead = true;
  return { shieldDamage, hullDamage, destroyed };
}

// Shield regeneration — the reference regenerates shields at the aggregated
// "shield generation" × 60 per second once the (zero by default) "shield
// delay" has elapsed (Ship.cpp:5004-5067; ShipAttributeCache.cpp:129). The
// delay attribute is not parsed here, so regeneration is immediate (labeled).
// Hull repair ("hull repair rate") is not modeled — docs/LIMITS.md.
export function regenerateShields(target: Combatant, perStep: number): void {
  if (perStep <= 0 || target.shields >= target.maxShields) return;
  target.shields = Math.min(target.maxShields, target.shields + perStep);
}
