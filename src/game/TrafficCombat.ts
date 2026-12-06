// Traffic combat AI — the reference's attack behavior, ported to this
// milestone's scope.
//
// Ported from the reference (endless-sky, pinned v0.11.4):
//   - AI::Attack (AI.cpp:2934-3010): the attack decision — close in on the
//     target, or keep distance when the ship is fast enough to run.
//   - AI::MoveToAttack (AI.cpp:3014-3044): the approach command — turn toward
//     the aim, thrust when roughly facing the target and far enough not to
//     overshoot, reverse thrusters when the target is behind.
//   - AI::TurnToward (AI.h:162): the turn command with the reference's
//     precision dead zone.
//   - The firing gates (AI.cpp:4183-4210): enemies are gathered within 1.5×
//     the weapon range, and a weapon fires when it is ready inside that band.
//
// Labeled deviations (docs/LIMITS.md):
//   - The reference aims the projectile at a targeting point (turrets turn
//     independently). Our firing model fires along the ship's facing
//     (Weapons.ts), so the AI turns toward a lead point and gates firing on
//     the aim error instead.
//   - The lead point is one intercept estimate (target + velocity × time),
//     not the reference's iterative TargetAim solve.
//   - No artillery stand-off: the reference's min-safe-distance comes from
//     the ShipAICache (blast-radius weapons); that cache is not parsed here,
//     so attackers close in.
//   - Target re-pick every 30 steps instead of every frame (keeps targets
//     stable; the reference re-evaluates continuously).
//   - No ammo or fuel gates: there is no cargo model (docs/LIMITS.md), so the
//     reference's CanUse ammo checks have nothing to check.

import { facingUnit, stepsToDegrees } from './FlightSim';
import type { FlightInput, FlightState, ShipPhysics } from './FlightSim';

const DEG_TO_RAD = Math.PI / 180;

// The reference's TurnToward precision: a dot product of 0.9999 between the
// facing and the aim counts as "already aimed" (AI.h:162).
const AIM_PRECISION_DOT = 0.9999;
// Our facing-based firing: the shot leaves along the facing, so the AI fires
// inside a narrow cone of the aim instead of aiming the projectile itself.
export const AIM_TOLERANCE_DEG = 10;
// The reference's reach band: enemies within 1.5× the weapon range (AI.cpp).
export const RANGE_FACTOR = 1.5;
// Steps between target re-picks (labeled above).
const RETARGET_STEPS = 30;

// One thing the AI can see and shoot at: a combatant view. The view builds
// these from the player's combatant and the traffic ships' combat adapters.
export interface CombatantView {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  government: string;
  dead: boolean;
}

// The ship the AI runs for.
export interface CombatantSelf {
  id: string;
  government: string;
  state: FlightState;
  physics: ShipPhysics;
}

// What the AI remembers about one ship's fight, plus the command it produced
// for this step.
export interface TrafficCombatState {
  // The target's combatant id; null while the ship has no enemy in reach.
  targetId: string | null;
  retargetIn: number;
  // True when a ready weapon may fire: aim inside the tolerance and the
  // target inside the reach band. The view combines this with mount cooldowns.
  aimOk: boolean;
  // The movement command for this step (the reference's Command bits in our
  // FlightInput shape). A still input when the ship is not fighting.
  input: FlightInput;
  // The ship's own reach: the longest weapon range × RANGE_FACTOR. The view
  // sets it from the installed mounts when it builds them.
  maxRange: number;
  // The fastest projectile the ship has, for the lead estimate.
  projectileSpeed: number;
}

export function noCombatState(): TrafficCombatState {
  return {
    targetId: null,
    retargetIn: 0,
    aimOk: false,
    input: { thrust: false, reverse: false, stop: false, turn: 0 },
    maxRange: 0,
    projectileSpeed: 0,
  };
}

// The facing (degrees, the flight sim's convention: 0 is up, clockwise) from
// (sx, sy) to (tx, ty).
export function facingToward(sx: number, sy: number, tx: number, ty: number): number {
  return Math.atan2(tx - sx, -(ty - sy)) / DEG_TO_RAD;
}

// The signed angle difference in degrees, wrapped to (-180, 180].
export function angleDelta(fromDeg: number, toDeg: number): number {
  let d = (toDeg - fromDeg) % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}

// AI::TurnToward: +1 / -1 / 0, with the reference's precision dead zone.
export function turnToward(facingDeg: number, aimDeg: number): number {
  const d = angleDelta(facingDeg, aimDeg);
  const dot = Math.cos(d * DEG_TO_RAD);
  if (dot >= AIM_PRECISION_DOT) return 0;
  return d > 0 ? 1 : -1;
}

// The reference's enemy gather (AI.cpp:4204-4210): the nearest enemy within
// RANGE_FACTOR × the ship's reach. The ship itself is excluded.
export function pickCombatTarget(
  self: { id: string; government: string; x: number; y: number },
  maxRange: number,
  candidates: readonly CombatantView[],
  isEnemy: (a: string, b: string) => boolean,
): string | null {
  let best: string | null = null;
  let bestDist = Infinity;
  const reach = maxRange * RANGE_FACTOR;
  for (const c of candidates) {
    if (c.dead || c.id === self.id) continue;
    if (!isEnemy(self.government, c.government)) continue;
    const dist = Math.hypot(c.x - self.x, c.y - self.y);
    if (dist > reach) continue;
    if (dist < bestDist) {
      bestDist = dist;
      best = c.id;
    }
  }
  return best;
}

// One intercept estimate (the labeled stand-in for the reference's iterative
// TargetAim): where the target will be when a projectile of this speed gets
// there.
export function leadPoint(
  sx: number,
  sy: number,
  target: CombatantView,
  projectileSpeed: number,
): { x: number; y: number } {
  const dist = Math.hypot(target.x - sx, target.y - sy);
  const t = dist / Math.max(1, projectileSpeed);
  return { x: target.x + target.vx * t, y: target.y + target.vy * t };
}

// AI::MoveToAttack (AI.cpp:3014-3044): the approach command. Turn toward the
// aim; thrust when roughly facing the target and far enough that accelerating
// would not overshoot (the reference's turning-radius diameter), or when the
// ship is moving away while facing mostly toward it; reverse thrusters when
// the target is behind and the hull has them.
export function attackMoveInput(
  state: FlightState,
  physics: ShipPhysics,
  target: CombatantView,
  aimDeg: number,
): FlightInput {
  const dx = target.x - state.x;
  const dy = target.y - state.y;
  const dist = Math.hypot(dx, dy) || 1;
  // Angle::Unit() at the quantized facing (the reference's ship.Facing().Unit()).
  const facing = facingUnit(state.facing);
  const facingDot = (facing.x * dx + facing.y * dy) / dist;
  const velDotDir = state.vx * dx + state.vy * dy;
  // The reference's turning radius: the smallest circle the ship can make at
  // its current speed (AI.cpp:3024-3027).
  const stepsInFullTurn = 360 / Math.max(0.001, physics.turnRate);
  const circumference = stepsInFullTurn * state.speed;
  const diameter = Math.max(200, circumference / Math.PI);

  // The turn helper works in degrees (the aiming convention).
  const turn = turnToward(stepsToDegrees(state.facing), aimDeg);
  if (facingDot < -0.75 && physics.reverseThrust > 0) {
    return { thrust: false, reverse: true, stop: false, turn };
  }
  if ((facingDot >= 0 && dist > diameter) || (velDotDir < 0 && facingDot >= 0.9)) {
    return { thrust: true, reverse: false, stop: false, turn };
  }
  return { thrust: false, reverse: false, stop: false, turn };
}

// What one step of the AI needs: the combatant views and the hostility test.
export interface TrafficAIWorld {
  candidates: readonly CombatantView[];
  isEnemy: (a: string, b: string) => boolean;
}

// One step of a fighting ship's AI: re-pick the target when it is due or the
// old one is gone, produce the movement command (consumed by stepTraffic), and
// gate the fire command (the view combines it with mount cooldowns). Returns
// the target view, or null when the ship has no enemy in reach.
export function stepTrafficCombatAI(
  self: CombatantSelf,
  state: TrafficCombatState,
  world: TrafficAIWorld,
): CombatantView | null {
  state.retargetIn -= 1;
  let target = state.targetId
    ? world.candidates.find((c) => c.id === state.targetId && !c.dead) ?? null
    : null;
  if (state.retargetIn <= 0 || !target) {
    state.retargetIn = RETARGET_STEPS;
    state.targetId = pickCombatTarget(
      { id: self.id, government: self.government, x: self.state.x, y: self.state.y },
      state.maxRange,
      world.candidates,
      world.isEnemy,
    );
    target = state.targetId
      ? world.candidates.find((c) => c.id === state.targetId) ?? null
      : null;
  }
  if (!target) {
    state.aimOk = false;
    state.input = { thrust: false, reverse: false, stop: false, turn: 0 };
    return null;
  }
  const lead = leadPoint(self.state.x, self.state.y, target, state.projectileSpeed);
  const aimDeg = facingToward(self.state.x, self.state.y, lead.x, lead.y);
  const dist = Math.hypot(target.x - self.state.x, target.y - self.state.y);
  state.input = attackMoveInput(self.state, self.physics, target, aimDeg);
  const aimErr = Math.abs(angleDelta(stepsToDegrees(self.state.facing), aimDeg));
  state.aimOk = aimErr <= AIM_TOLERANCE_DEG && dist <= state.maxRange * RANGE_FACTOR;
  return target;
}