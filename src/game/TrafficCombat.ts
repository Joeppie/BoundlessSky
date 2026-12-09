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
//   - AI::FindTarget (AI.cpp:1554-1727), wave 4A: the personality-driven
//     target choice — the engagement band (hunting / long-range / 4000),
//     the nemesis filter, the merciful / disables / plunders / unarmed /
//     nearly-dead range modifiers, the old-target preferences and drops,
//     and the vindictive keep. The ship-strength (daring) check, the
//     targeter-count deprioritization, the overheated penalty, the scorn
//     history and the boarded-plunder keep have no model here and are
//     documented at each site.
//   - AI::ShouldFlee (AI.cpp:350-370) + the flee action (AI.cpp:918-957),
//     wave 4A: the retreat decision (fleeing / staying / coward / daring /
//     getaway) and the drop-the-target-and-head-for-the-exit action.
//   - Entity::HealthFraction (Entity.cpp:195-206), wave 4A: the pooled
//     health the retreat decision reads.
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
//     stable; the reference re-evaluates continuously — its own retarget
//     cadence is every 32 steps, AI.cpp:897).
//   - No ammo or fuel gates: there is no cargo model (docs/LIMITS.md), so the
//     reference's CanUse ammo checks have nothing to check.

import { facingUnit, stepsToDegrees } from './FlightSim';
import type { FlightInput, FlightState, ShipPhysics } from './FlightSim';
import type { Personality } from './Personality';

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
// The reference's retreat health (AI.cpp:349): the health remaining before
// becoming disabled at which fighters and other ships consider retreating.
export const RETREAT_HEALTH = 0.25;
// The reference's short-weapon engagement distance (AI.cpp:1618): a ship
// that is not hunting and does not carry only long-range weapons engages any
// ship within 4000 (the reference's comment at :1613-1615 says 3000; the
// code's 4000 is what runs).
export const SHORT_RANGE_ENGAGE_DISTANCE = 4000;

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
  // --- wave 4A: the FindTarget modifiers' reads. All optional — absent
  // reads as the neutral value the pre-wave-4A gather gave, so the existing
  // callers and tests stand. ---
  // Ship::IsDisabled — the disables/plunders target rules (AI.cpp:1661-1665,
  // :1682-1694) and the retarget drop (AI.cpp:897-901). Absent: not disabled.
  disabled?: boolean;
  // Ship::IsFleeing — the merciful rules (AI.cpp:1657-1659, :4286). Absent:
  // not fleeing.
  fleeing?: boolean;
  // IsArmed — the unarmed-target preference (AI.cpp:1695). Absent: armed.
  armed?: boolean;
  // ShieldFraction + HullFraction (Entity.cpp:47-50, each clamped to 0..1) —
  // the "focus on nearly dead ships" term (AI.cpp:1698). Absent: full health
  // (2), the maximum deprioritization.
  health?: number;
  // IsYours — the nemesis filter's player arm (AI.cpp:1634-1637). Absent:
  // not the player's.
  player?: boolean;
  // The target's personality IsEscort — the nemesis filter's escort arm
  // (AI.cpp:1634-1637: "NPCs being escorted by the player"). Absent: no.
  escort?: boolean;
}

// The ship the AI runs for.
export interface CombatantSelf {
  id: string;
  government: string;
  state: FlightState;
  physics: ShipPhysics;
  // --- wave 4A: the personality-aware target choice (AI::FindTarget) and
  // the retreat decision (AI::ShouldFlee). Absent personality → the
  // pre-wave-4A gather (nearest enemy within 1.5× reach), no fleeing. ---
  personality?: Personality;
  // Cargo().Free() — the getaway retreat arm (AI.cpp:367) and the plunder
  // capacity (AI.cpp:1620). Absent: the getaway arm reads as not full, the
  // plunder arm reads as unavailable.
  holdFree?: number;
  // CanBeCarried (AI.cpp:1620's third arm) — a carriable hull cannot plunder.
  carriable?: boolean;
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
  // The ship's shortest weapon range — the engagement band's long-weapon arm
  // (AI.cpp:1616-1618: every weapon out-ranging 1000 engages 1.5× maxRange).
  // The view sets it with maxRange; 0 (no weapons) reads as the short-range
  // 4000 band. Unarmed ships never fight here regardless (the view builds no
  // combat state for them).
  minRange: number;
  // The fastest projectile the ship has, for the lead estimate.
  projectileSpeed: number;
  // The reference's fleeing flag (Ship::IsFleeing, Ship.cpp:2939-2942),
  // wave 4A: true the step the ship dropped an enemy target to head for the
  // system exit (AI.cpp:918-957). The view mirrors it onto the traffic ship
  // (a fleeing ship does not hold station to linger, AI.cpp:384).
  fleeing: boolean;
}

export function noCombatState(): TrafficCombatState {
  return {
    targetId: null,
    retargetIn: 0,
    aimOk: false,
    input: { thrust: false, reverse: false, stop: false, turn: 0 },
    maxRange: 0,
    minRange: 0,
    projectileSpeed: 0,
    fleeing: false,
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

// --- the wave-4A target choice (AI::FindTarget) ----------------------------

// The extra reads the personality-driven pick needs. All optional: without a
// personality the pick is the pre-wave-4A gather (nearest enemy within
// RANGE_FACTOR × the reach), so the existing callers and tests stand.
export interface TargetPickOptions {
  personality?: Personality;
  // The ship's current target — the old-target preferences (AI.cpp:1634-1636,
  // −500 when nearby) and the disables clause's old-target arm
  // (AI.cpp:1661-1665).
  oldTargetId?: string | null;
  // The engagement band's long-weapon arm (AI.cpp:1616-1618). Absent (0):
  // the short-range 4000 band.
  minRange?: number;
  // Cargo().Free() — the plunder capacity's free-cargo arm (AI.cpp:1620).
  holdFree?: number;
  // CanBeCarried (AI.cpp:1620) — a carriable hull cannot plunder.
  carriable?: boolean;
}

// The reference's enemy gather + FindTarget's choice (AI.cpp:1815-1843 for
// the gather's gates, :1554-1727 for the choice). The gather itself reduces
// to: in-system (every view here is), targetable (no cloaking model), not
// dead, an enemy of the ship's government. The reference's IsMarked
// visibility arms (AI.cpp:1836-1837) have no counterpart — no marked-ship
// visibility model here.
export function pickCombatTarget(
  self: { id: string; government: string; x: number; y: number; vx?: number; vy?: number },
  maxRange: number,
  candidates: readonly CombatantView[],
  isEnemy: (a: string, b: string) => boolean,
  options?: TargetPickOptions,
): string | null {
  const persona = options?.personality;
  if (!persona) {
    // The pre-wave-4A gather: the nearest enemy within RANGE_FACTOR × the
    // ship's reach. The ship itself is excluded.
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

  // --- the reference's FindTarget (AI.cpp:1554-1727) ---
  // A pacifist never attacks: FindTarget routes it to FindNonHostileTarget
  // (:1559), the scan-target search — no scanning model here, so null.
  if (persona.isPacifist()) return null;

  // The engagement band (AI.cpp:1616-1618): hunting engages any ship in the
  // system; every weapon out-ranging 1000 engages 1.5× the longest range;
  // otherwise 4000.
  const minRange = options?.minRange ?? 0;
  let closest = persona.isHunting()
    ? Infinity
    : minRange > 1000
      ? maxRange * RANGE_FACTOR
      : SHORT_RANGE_ENGAGE_DISTANCE;

  // The old target (AI.cpp:1592-1593): an untargetable one is dropped — no
  // cloaking model here, so the reference's IsTargetable arms have nothing
  // to drop. The timid drop rides the caller (stepTrafficCombatAI).
  const oldTargetId = options?.oldTargetId ?? null;
  // The parent's target preference (AI.cpp:1594-1597): our escorts pick
  // their own targets — the parent's targeting is not fed to them
  // (documented reduction).
  // The plunder capacity (AI.cpp:1620): Plunders with free cargo space in a
  // hull that cannot be carried.
  const canPlunder = persona.plunders()
    && (options?.holdFree ?? 0) > 0
    && options?.carriable !== true;
  // The ship-strength check (AI.cpp:1619-1625, :1640-1646 — a non-daring
  // ship does not chase much stronger ships): no ship-strength model here
  // (documented reduction).
  let best: string | null = null;
  // Whether a nemesis target has been found (the reference's hasNemesis,
  // AI.cpp:1619, :1636, :1703-1707) — a plain flag mutated in the loop.
  let nemesisFound = false;

  for (const foe of candidates) {
    if (foe.dead || foe.id === self.id) continue;
    if (!isEnemy(self.government, foe.government)) continue;
    // The CanPursue gate (AI.cpp:1402-1417): the invisible fence — not
    // modeled here, every ship can always pursue (documented reduction).
    // The nemesis filter (AI.cpp:1633-1637): a "nemesis" ship considers the
    // player's owned fleet and the ships the player escorts; once it has one,
    // it considers only those.
    const isPotentialNemesis = persona.isNemesis()
      && (foe.player === true || foe.escort === true);
    if (nemesisFound && !isPotentialNemesis) continue;
    // The range a second from now, so ships prefer foes they are approaching
    // (AI.cpp:1630-1632 — 60 frames is a second at the reference's rate).
    const dx = (foe.x + 60 * foe.vx) - (self.x + 60 * (self.vx ?? 0));
    const dy = (foe.y + 60 * foe.vy) - (self.y + 60 * (self.vy ?? 0));
    let range = Math.hypot(dx, dy);
    // Prefer the previous target when it is nearby (AI.cpp:1634-1636).
    const preferredTarget = foe.id === oldTargetId;
    if (preferredTarget) range -= 500;
    // Merciful ships do not attack any ships that are trying to escape
    // (AI.cpp:1657-1659).
    if (persona.isMerciful() && foe.fleeing === true) continue;
    // Ships which only disable never target already-disabled ships, except
    // the old target of a non-nemesis and a plunderer that can board
    // (AI.cpp:1661-1665 — the boarded arm has no model here: no boarding).
    if ((persona.disables() || (!persona.isNemesis() && !preferredTarget))
      && foe.disabled === true && !canPlunder) continue;
    // The targeter-count deprioritization (AI.cpp:1667-1679): no ally-
    // strength model here (documented reduction).
    // Ships that don't (or can't) plunder strongly prefer active targets;
    // those that do prefer them too, but only mildly — disabled wrecks stay
    // pickable when no live enemy is closer (AI.cpp:1682-1694; the boarders
    // exclusion at :1686-1690 and the boarded term have no model here).
    if (!canPlunder) {
      range += 5000 * (foe.disabled === true ? 1 : 0);
    } else {
      range += 2000 * (2 * (foe.disabled === true ? 1 : 0) - 1);
    }
    // Prefer to go after armed targets, especially if not a plunderer
    // (AI.cpp:1695).
    range += 1000 * (foe.armed === false ? 1 : 0) * (1 + (persona.plunders() ? 0 : 1));
    // The scorn for a target that plundered this ship's faction (AI.cpp:1696-
    // 1697): no ShipEvent history here (documented reduction).
    // Focus on nearly dead ships (AI.cpp:1698).
    range += 500 * (foe.health ?? 2);
    // The overheated penalty (AI.cpp:1700-1702): no heat model here
    // (documented reduction).
    if ((isPotentialNemesis && !nemesisFound) || range < closest) {
      closest = range;
      best = foe.id;
      nemesisFound = isPotentialNemesis;
    }
  }

  // The surveillance scan-target fallback (AI.cpp:1706-1709) and the
  // vindictive keep: the vindictive arm rides the caller (it needs the
  // ship's standing target, which the pick does not see) — no scan model
  // here for the first.
  return best;
}

// --- the wave-4A retreat decision (AI::ShouldFlee) -------------------------

// The reference's retreat decision (AI::ShouldFlee, AI.cpp:350-370):
//   - the "fleeing" personality always flees;
//   - the "staying" personality never does;
//   - a ship that is not "daring" flees below the retreat health — a
//     "coward" flees from twice as far out (RETREAT_HEALTH + .25);
//   - a ship out of ammunition flees (NeedsAmmo, :364-365) — no ammunition
//     model here (docs/LIMITS.md);
//   - a "getaway" ship with a full hold and no parent flees.
export function shouldFlee(opts: {
  personality: Personality;
  healthFraction: number;
  holdFree?: number;
  hasParent?: boolean;
}): boolean {
  const p = opts.personality;
  if (p.isFleeing()) return true;
  if (p.isStaying()) return false;
  const lowHealth = opts.healthFraction < RETREAT_HEALTH + 0.25 * (p.isCoward() ? 1 : 0);
  if (!p.isDaring() && lowHealth) return true;
  if (p.isGetaway() && opts.holdFree === 0 && !opts.hasParent) return true;
  return false;
}

// The reference's pooled health (Entity::HealthFraction, Entity.cpp:195-206):
// the hull above the minimum-hull threshold over the same divisor, or the
// pooled hull+shields over shields+divisor, whichever is lower. The
// disruption term (levels.disruption) has no model here — no damage type
// reduces effective shields (documented).
export function healthFraction(
  hull: number,
  maxHull: number,
  shields: number,
  maxShields: number,
  minimumHull: number,
): number {
  const hullDivisor = maxHull - minimumHull;
  const divisor = maxShields + hullDivisor;
  if (divisor <= 0 || hullDivisor <= 0) return 0;
  const spareHull = hull - minimumHull;
  return Math.min(spareHull / hullDivisor, (spareHull + shields) / divisor);
}

// The retreat context the flee decision reads beyond the target itself
// (AI.cpp:918-957's gates). The personality comes from the AI's self.
export interface FleeContext {
  healthFraction: number;
  // Cargo().Free() — the getaway arm (AI.cpp:367). Absent: not full.
  holdFree?: number;
  // The parent gate (AI.cpp:930): a ship flees when it has no parent, or a
  // parent that is not its enemy.
  hasParent?: boolean;
  parentIsEnemy?: boolean;
  // The "somewhere to flee to" check (AI.cpp:926-938): a jump out (a jump
  // budget, and either system links or the ship's own jump drive) or a
  // landable inhabited planet. The reference's CanLand travel-restriction
  // arm (Ship.cpp:3057-3069) has no model here — any inhabited planet
  // counts (documented).
  jumps: number;
  linksAvailable: boolean;
  hasJumpDrive: boolean;
  inhabitedPlanet: boolean;
}

// What one step of the AI needs: the combatant views, the hostility test and
// (wave 4A) the retreat context.
export interface TrafficAIWorld {
  candidates: readonly CombatantView[];
  isEnemy: (a: string, b: string) => boolean;
  // The flee context (AI.cpp:918-957). Absent headless → no fleeing (the
  // pre-wave-4A behavior).
  flee?: FleeContext;
}

// One step of a fighting ship's AI: re-pick the target when it is due or the
// old one is gone, produce the movement command (consumed by stepTraffic),
// and gate the fire command (the view combines it with mount cooldowns).
// Returns the target view, or null when the ship has no enemy in reach —
// including the step it dropped the target to flee (state.fleeing).
export function stepTrafficCombatAI(
  self: CombatantSelf,
  state: TrafficCombatState,
  world: TrafficAIWorld,
): CombatantView | null {
  const persona = self.personality;
  const findView = (id: string | null, requireAlive = true): CombatantView | null =>
    id
      ? world.candidates.find((c) => c.id === id && (!requireAlive || !c.dead)) ?? null
      : null;
  state.retargetIn -= 1;
  // The ship's standing target (the reference's GetTargetShip): the drop
  // rules below reset state.targetId, but the vindictive keep reinstates
  // THIS id — the reference's :1718-1723 arm re-reads the ship's target.
  const shipTargetId = state.targetId;
  let target = findView(shipTargetId);
  // The reference's target-holding drops (AI.cpp:897-901): the re-pick
  // triggers beyond a dead target — a disables ship lets go of a disabled
  // target, a merciful one of a fleeing target. (The reference's third arm,
  // !FighterHitHelper::IsValidTarget, is about fighters hitting fighters —
  // no fighter model here, so it reads as a valid target, AI.cpp:900.)
  if (persona && target) {
    if ((target.disabled === true && persona.disables())
      || (target.fleeing === true && persona.isMerciful())) {
      state.targetId = null;
      target = null;
    }
  }
  if (state.retargetIn <= 0 || !target) {
    state.retargetIn = RETARGET_STEPS;
    // The FindTarget old-target drops (AI.cpp:1596-1605): a timid ship
    // drops a disabled target too far away to bother with — the preference
    // is reset, but the ship's target stands until the pick resolves (the
    // vindictive arm below can still reinstate it). The plunders boarded-keep
    // arm (:1601-1605) needs boarding — no model here.
    let preferredId = state.targetId;
    if (persona && preferredId) {
      const pv = findView(preferredId);
      if (pv && persona.isTimid() && pv.disabled === true
        && Math.hypot(pv.x - self.state.x, pv.y - self.state.y) > 1000) {
        preferredId = null;
      }
    }
    const picked = pickCombatTarget(
      {
        id: self.id,
        government: self.government,
        x: self.state.x,
        y: self.state.y,
        vx: self.state.vx,
        vy: self.state.vy,
      },
      state.maxRange,
      world.candidates,
      world.isEnemy,
      persona
        ? {
          personality: persona,
          oldTargetId: preferredId,
          minRange: state.minRange,
          holdFree: self.holdFree,
          carriable: self.carriable,
        }
        : undefined,
    );
    if (picked) {
      state.targetId = picked;
    } else if (persona && persona.isVindictive() && shipTargetId
      && findView(shipTargetId)) {
      // Vindictive personalities without in-range hostile targets keep
      // firing at an old target (AI.cpp:1718-1723 — the cloak and
      // out-of-system arms have no counterpart here). Note the reference's
      // quirk this mirrors: a disables+vindictive ship that just dropped a
      // disabled target (AI.cpp:899-900) gets it straight back — the keep
      // arm re-reads the ship's target, and the drop only reset the
      // preference FindTarget works from.
      state.targetId = shipTargetId;
    } else {
      state.targetId = null;
    }
    target = findView(state.targetId);
  }

  // The flee decision (AI.cpp:918-957): a ship that should flee drops an
  // active enemy target when it has somewhere to flee to — a jump out or a
  // landable inhabited planet — and heads for the exit; with nowhere to go
  // it keeps fighting. The flag clears every step it does not fire (the
  // reference's :956-957).
  state.fleeing = false;
  if (world.flee && persona && target) {
    const flees = shouldFlee({
      personality: persona,
      healthFraction: world.flee.healthFraction,
      holdFree: world.flee.holdFree,
      hasParent: world.flee.hasParent,
    });
    const enemyTarget = world.isEnemy(self.government, target.government);
    const parentBlocks = world.flee.hasParent === true && world.flee.parentIsEnemy === true;
    if (flees && enemyTarget && target.disabled !== true && !parentBlocks) {
      const canJumpOut = world.flee.jumps > 0
        && (world.flee.linksAvailable || world.flee.hasJumpDrive);
      if (canJumpOut || world.flee.inhabitedPlanet) {
        state.targetId = null;
        state.fleeing = true;
        target = null;
      }
    }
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

// One intercept estimate (the labeled stand-in for the reference's iterative
// TargetAim): where the target will be when a projectile of this speed gets
// there. The target reads as the position/velocity subset, so the ship orders
// (ShipOrders.ts) can pass a bare view.
export function leadPoint(
  sx: number,
  sy: number,
  target: { x: number; y: number; vx: number; vy: number },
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
// the target is behind and the hull has them. The target reads as the
// position subset, so the ship orders (ShipOrders.ts) can pass a bare view.
export function attackMoveInput(
  state: FlightState,
  physics: ShipPhysics,
  target: { x: number; y: number },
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