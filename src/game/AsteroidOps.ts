// The asteroid interactions' pure mechanics — SPEC-0030 (issue #71). The
// mining-fire parity fix lives in Weapons.ts (the minable-damage default,
// REQ-0030.1); this module carries the rest: the board-radius gate, the
// panel's composition reads, the repair-component and scavenge jobs with
// their crew assignment, the repair application, the board dispatch
// decision and the depletion fragments.
//
// The owner's request (issue #71, 2026-12-10) is an original mechanic —
// the reference has no asteroid boarding, no component crafting and no
// manual mining of the regular asteroids (its rocks are scenery or
// shootable minables; DESIGN.md §10 records the deviations). The numbers
// the owner stated are constants here — the 1-minute component ("making 1
// repair component will take 1 minute") and the crew rule ("Only spare
// crew can make such things … if its just the captain (you) it will mean
// the ship is temporarily incapacitated"); the rest are the port's reads
// of "small chance, small harvest" and "small time", flagged for the
// owner in the spec's Deviations.
//
// The crew reading is minimal and scoped (SPEC-0030's Deviations): the
// ship's crew is its hull's required crew, minimum one — the captain, the
// pilot; the spare crew is the difference. Issue #32's crew vision (roles,
// food, rumors) stays research; nothing here reads or writes it.

import type { MinableInfo } from '../data/MinablesData';
import { facingUnit, NO_INPUT, stepsToDegrees } from './FlightSim';
import type { FlightInput, FlightState, ShipPhysics } from './FlightSim';
import { facingToward, turnToward } from './TrafficCombat';

// --- the tuning constants (SPEC-0030's Deviations) --------------------------

// The engine steps per second — the view's fixed step; the same 60 the
// captain's self-repair divides its rate by (CaptainRepair.ts).
export const STEPS_PER_SECOND = 60;

// The board radius (REQ-0030.4): the flight view's rock radius (17.5 —
// FlightScreen's ASTEROID_RADIUS) plus the 40-unit approach band the ship
// board uses (ShipOrders' BOARD_APPROACH_RADIUS). The gate reads when the
// board command activates; a running job is anchored to its rock, not to
// distance (REQ-0030.11 — the minables ride their ellipses and the field
// steps every frame, so a distance rule would cancel jobs within seconds
// on drift alone).
export const ASTEROID_BOARD_RADIUS = 57.5;

// The boarding approach's closing speed (units per second) reads the
// distance (REQ-0030.4, the owner's 2026-12-10 follow-on: "the speed left
// to help intercept is too low"): fast enough to intercept quickly from
// far, gentle enough to land soft up close — the closing covers the gap
// in about BOARD_APPROACH_SECONDS, floored at the gentle-landing speed and
// capped at the fast-intercept one. Flagged tuning, like the module's
// other numbers.
export const BOARD_APPROACH_SECONDS = 5;
export const BOARD_MIN_CLOSING = 40;
export const BOARD_MAX_CLOSING = 300;

export function boardClosingSpeed(dist: number): number {
  return Math.min(BOARD_MAX_CLOSING, Math.max(BOARD_MIN_CLOSING, dist / BOARD_APPROACH_SECONDS));
}

// The repair-component job (REQ-0030.7): the owner's stated minute — the
// time a single crew member (the captain alone) takes. More crew drops it
// asymptotically toward the floor (the owner, 2026-12-10: "if you have more
// crew, it drops down asymptotically, so its still a minimum of 10 seconds
// ... if you have 300 crew, you dont magically make a repair kit in 0.1
// seconds").
export const REPAIR_COMPONENT_SECONDS = 60;
export const REPAIR_MIN_SECONDS = 10;

// The scavenge mine job (REQ-0030.8): the owner's 2026-12-10 amendment —
// "same with mining a 'roid, minimum of 2 seconds there, and it starts with
// 30": one crew member takes 30 seconds, more crew drops it asymptotically
// toward the 2-second floor (the same shape as the repair job); the chance
// and the harvest are the port's reads of "small chance, small harvest"
// (flagged for the owner).
export const SCAVENGE_SECONDS = 30;
export const SCAVENGE_MIN_SECONDS = 2;
export const SCAVENGE_CHANCE = 0.25;
export const SCAVENGE_AMOUNT = 1;

// The mine rate (REQ-0030.8, the owner's 2026-12-10 amendment): a minable's
// mine-job base in seconds is its hull — the damage taken to break it that
// harvesting.txt states — over this rate, so the time reads the rock's
// hardness. The hulls are all multiples of 180, so /60 lands every mineral
// on a clean integer: silicon (360) quick at 6 s, uranium (2880) at 48 s,
// yottrite (18000) at 300 s — "scaled depending on how hard the asteroid
// itself is ... uranium takes proportionally just as long as the amount of
// damage taken to break these asteroids would in EndlessSky". A regular
// asteroid (no minable hull) keeps the fixed SCAVENGE_SECONDS base.
export const MINE_HULL_RATE = 60;

// The tether's per-step coupling (REQ-0030.12): the boarded ship advances
// by its rock's displacement. A wrap jump reads as the jump it is (the
// reference's field repeats every WRAP — AsteroidField.h — and the ship
// warps with the rock); drift and ellipse motion read as themselves.
export function tetherDelta(
  prev: { x: number; y: number },
  next: { x: number; y: number },
): { dx: number; dy: number } {
  return { dx: next.x - prev.x, dy: next.y - prev.y };
}

// One engine step of the tether (REQ-0030.12, the owner's 2026-12-10
// direction: the ship is TIED to the rock, not carried beside it). The
// rock's per-step velocity carries the ship — the view's stepFlight
// integrates it, so the ship rides the rock and does not drift off — and
// the field's wrap jump, which is not in the rock's velocity (a regular
// asteroid's position jumps at the edge while its drift stands), shifts
// the ship's position by the jump's excess, so it warps with the rock.
// Together the two moves add up to exactly the rock's displacement per
// step: velocity on the normal steps, velocity plus the shift on the jump
// step. Thrust stays free — the view applies it on top, and the match
// re-reads the rock's velocity each step.
export function stepTethered(
  ship: { x: number; y: number; vx: number; vy: number },
  rockPrev: { x: number; y: number },
  rock: { x: number; y: number; vx: number; vy: number },
): void {
  const delta = tetherDelta(rockPrev, rock);
  ship.vx = rock.vx;
  ship.vy = rock.vy;
  ship.x += delta.dx - rock.vx;
  ship.y += delta.dy - rock.vy;
}

// The boarded rock's deferral (REQ-0030.13): a depleted minable departs
// the field only when it is no longer boarded — while the panel is open
// its body stays, inert and visible, until the close.
export function depletedRockDeparts(boarded: boolean, depleted: boolean): boolean {
  return depleted && !boarded;
}

// One repair component restores this fraction of the ship's maximum hull
// (REQ-0030.9) — the owner's 2026-12-10 amendment: "+10% for each further
// repair made", one kit per attempt. The "minimum required to fly" anchor
// (the disable threshold) is the owner's open reading; flagged.
export const REPAIR_PART_HULL_FRACTION = 0.10;

// The depletion fragments (REQ-0030.2): three cosmetic rocks per depleted
// minable — the owner asked to see the rocks break up; the reference
// deletes the minable with its explosion and flotsam (Minable.cpp:251-283)
// and never splits it. The fragments collide with nothing and drop
// nothing; the bands are the port's picks (flagged).
export const DEBRIS_COUNT = 3;
const DEBRIS_SCALE_MIN = 0.3;
const DEBRIS_SCALE_MAX = 0.5;
// The drift speed in units per second (converted to per-step below).
const DEBRIS_SPEED_MIN = 40;
const DEBRIS_SPEED_MAX = 90;
// The lifetime in engine steps — 2.5 to 4 seconds.
const DEBRIS_LIFETIME_MIN = 150;
const DEBRIS_LIFETIME_MAX = 240;

// --- the jobs (REQ-0030.7, .8, .11) -----------------------------------------

export type AsteroidJobKind = 'repair' | 'scavenge';

// One running job on one boarded rock. The view anchors the job to the
// scene's asteroid index and its instance; the module carries the timing
// and the crew assignment only.
export interface AsteroidJob {
  kind: AsteroidJobKind;
  // The scene asteroid's index (the anchor the view reads).
  asteroidIndex: number;
  elapsedSteps: number;
  totalSteps: number;
  // The crew member the job assigned (assignCrew's reading).
  assignedCrew: 'spare' | 'captain';
}

// The job's duration in seconds for a given crew count (REQ-0030.7/.8, the
// owner's 2026-12-10 amendment): one crew member (the captain alone) takes
// the full base time; each further crew member drops it asymptotically
// toward the floor — floor + (base − floor)/crew — so the time never dips
// below the floor however large the crew ("if you have 300 crew, you dont
// magically make a repair kit in 0.1 seconds"). The base above the floor is
// divided by the crew count: n=1 reads the base, n→∞ reads the floor.
//
// The base reads the rock for a mine job: a minable's hull (the damage to
// break it, harvesting.txt) over the mine rate gives its hardness-scaled
// base, a regular asteroid (no hull) the fixed SCAVENGE_SECONDS base. The
// repair job's base is fixed.
export function jobSeconds(kind: AsteroidJobKind, crewCount: number, hull?: number): number {
  const n = Math.max(1, Math.floor(crewCount));
  const floor = kind === 'repair' ? REPAIR_MIN_SECONDS : SCAVENGE_MIN_SECONDS;
  let base: number;
  if (kind === 'repair') {
    base = REPAIR_COMPONENT_SECONDS;
  } else if (hull !== undefined && hull > 0) {
    base = hull / MINE_HULL_RATE;
  } else {
    base = SCAVENGE_SECONDS;
  }
  return floor + (base - floor) / n;
}

export function jobTotalSteps(kind: AsteroidJobKind, crewCount: number, hull?: number): number {
  return jobSeconds(kind, crewCount, hull) * STEPS_PER_SECOND;
}

// The crew assignment (REQ-0030.7, REQ-0030.10): the ship's crew is its
// required crew, minimum one — the captain. The job assigns one member: a
// spare when the ship carries crew beyond the captain, otherwise the
// captain — and when the captain is the assigned member no one is left to
// fly, so the ship is incapacitated for the job's duration (the owner's
// "if its just the captain (you) it will mean the ship is temporarily
// incapacitated").
export interface CrewAssignment {
  // The ship's crew count (required crew, minimum 1).
  crewCount: number;
  // The member the job assigns.
  assigned: 'spare' | 'captain';
  // True when the assignment leaves no crew to fly — the view gates the
  // controls on it (the disabled drift path) until the job ends.
  incapacitated: boolean;
}

export function assignCrew(requiredCrew: number): CrewAssignment {
  const crewCount = Math.max(1, Math.floor(requiredCrew));
  const hasSpare = crewCount - 1 >= 1;
  return {
    crewCount,
    assigned: hasSpare ? 'spare' : 'captain',
    incapacitated: !hasSpare,
  };
}

// Start one job: the timing and the crew assignment together — the view
// gates the start on the board radius (canBoardAsteroid). A mine job carries
// the rock's hull (its hardness scales the base) and the chunks already mined
// (the climb escalates the time); a regular asteroid carries no hull and a
// repair job neither, so both read the fixed base.
export function startAsteroidJob(
  kind: AsteroidJobKind,
  asteroidIndex: number,
  requiredCrew: number,
  hull?: number,
  chunksMined?: number,
): { job: AsteroidJob; assignment: CrewAssignment } {
  const assignment = assignCrew(requiredCrew);
  const seconds = kind === 'repair'
    ? jobSeconds('repair', assignment.crewCount)
    : mineJobSeconds(hull, assignment.crewCount, chunksMined ?? 0);
  const job: AsteroidJob = {
    kind,
    asteroidIndex,
    elapsedSteps: 0,
    totalSteps: seconds * STEPS_PER_SECOND,
    assignedCrew: assignment.assigned,
  };
  return { job, assignment };
}

// Advance one engine step of the running job. True when the step completed
// it — the view then applies the outcome (the component count, the
// scavenge roll) and clears the job; the crew returns either way (the
// cancel reads the same return).
export function stepAsteroidJob(job: AsteroidJob): boolean {
  job.elapsedSteps += 1;
  return job.elapsedSteps >= job.totalSteps;
}

// The interruption rules (REQ-0030.11) as one pure read: the rock is gone
// (depleted or off the field), the ship is leaving the scene (landing,
// hyperspace, jump) or the ship is destroyed. Distance is deliberately
// not among them — the job is anchored to its rock, not to the gap
// (ASTEROID_BOARD_RADIUS's comment).
export function jobShouldCancel(input: {
  rockGone: boolean;
  systemChange: boolean;
  destroyed: boolean;
}): boolean {
  return input.rockGone || input.systemChange || input.destroyed;
}

// --- the board gate and the dispatch decision (REQ-0030.3, .4) --------------

export function canBoardAsteroid(distance: number): boolean {
  return distance <= ASTEROID_BOARD_RADIUS;
}

// What the board command does (the key and the orders cluster's Board
// button share the decision): a ship lock takes the board order — the
// CanBoard gate and the order path are the Board button's existing ones
// (SPEC-0018); an asteroid lock inside the board radius opens the panel;
// an asteroid lock outside it reads the too-far hint; nothing locked reads
// the hint naming both targets.
export type BoardDecision =
  | 'ship-order'
  | 'open-panel'
  | 'hint-too-far'
  | 'hint-none';

export function boardDecision(input: {
  shipLocked: boolean;
  asteroidLocked: boolean;
  asteroidInRange: boolean;
}): BoardDecision {
  if (input.shipLocked) return 'ship-order';
  if (!input.asteroidLocked) return 'hint-none';
  return input.asteroidInRange ? 'open-panel' : 'hint-too-far';
}

// The boarding approach's steering (REQ-0030.4, the owner's 2026-12-10
// direction as amended): the weapon-lock-style pure pursuit cannot land on
// a moving rock — pursuit of a tangentially moving target never closes the
// gap, and the hold-station margin rule is a firing-range holder, not a
// landing controller. The approach instead matches the rock's motion: the
// desired velocity is the rock's per-step velocity plus a low closing
// component along the ship-to-rock direction, and each step steers the
// ship's velocity error toward that — turn toward the error, thrust while
// facing it and a step of thrust would not overshoot it, reverse when the
// error lies behind and the hull has reverse thrusters (the attack rule's
// shape, AI::MoveToAttack, AI.cpp:3014-3044, read against the velocity
// error). Matched velocities coast — the ship rides the rock's motion, and
// the tether (tetherDelta) takes over from the arrival.
export function boardApproachSteer(
  state: FlightState,
  physics: ShipPhysics,
  rock: { x: number; y: number; vx: number; vy: number },
  closingSpeed: number,
): FlightInput {
  const dx = rock.x - state.x;
  const dy = rock.y - state.y;
  const dist = Math.hypot(dx, dy);
  if (dist <= 0) return { ...NO_INPUT };
  // The desired velocity — the rock's per-step motion plus the closing
  // component toward it (units per second read per step).
  const close = closingSpeed / STEPS_PER_SECOND;
  const ex = rock.vx + (dx / dist) * close - state.vx;
  const ey = rock.vy + (dy / dist) * close - state.vy;
  const err = Math.hypot(ex, ey);
  if (err < 1e-9) return { ...NO_INPUT }; // matched — ride with the rock
  const aimDeg = facingToward(state.x, state.y, state.x + ex, state.y + ey);
  const turn = turnToward(stepsToDegrees(state.facing), aimDeg);
  const facing = facingUnit(state.facing);
  const facingDot = (facing.x * ex + facing.y * ey) / err;
  if (facingDot < -0.75 && physics.reverseThrust > 0) {
    return { thrust: false, reverse: true, stop: false, turn };
  }
  // Thrust while facing the error and a step of thrust would not overshoot
  // it; within a step of the match, coast — the ship rides the rock's
  // motion from there (the drag rides thrust only, Ship.cpp DoMovement).
  if (facingDot >= 0.9 && err > physics.acceleration) {
    return { thrust: true, reverse: false, stop: false, turn };
  }
  return { thrust: false, reverse: false, stop: false, turn };
}

// --- the composition reads (REQ-0030.6) -------------------------------------

// The regular asteroid's type family — the system files' six asteroid
// names split cleanly: "small/medium/large metal" read metal, "small/
// medium/large rock" read rock. A name carrying neither word reads null
// (no served data does).
export type AsteroidFamily = 'metal' | 'rock';

export function asteroidFamily(name: string): AsteroidFamily | null {
  if (name.includes('metal')) return 'metal';
  if (name.includes('rock')) return 'rock';
  return null;
}

// The mineral families for the scavenge similarity (REQ-0030.8): the
// harvested outfits split metals from the two rocky reads — Silicon (the
// silicon sprite family) and Yottrite (the exotic rock). A mineral in
// neither set reads null (no served data does).
const METAL_MINERALS: ReadonlySet<string> = new Set([
  'Aluminum', 'Copper', 'Gold', 'Iron', 'Lead', 'Neodymium',
  'Platinum', 'Silver', 'Titanium', 'Tungsten', 'Uranium',
]);
const ROCK_MINERALS: ReadonlySet<string> = new Set(['Silicon', 'Yottrite']);

export function mineralFamily(mineral: string): AsteroidFamily | null {
  if (METAL_MINERALS.has(mineral)) return 'metal';
  if (ROCK_MINERALS.has(mineral)) return 'rock';
  return null;
}

// The in-system minerals (REQ-0030.8's pool): the payload outfits of the
// minables the system file lists, in the scene's order then the file's —
// deterministic for the tests and stable across visits. A minable the
// harvesting registry does not define contributes nothing.
export function inSystemMinerals(
  minableNames: readonly string[],
  defs: Map<string, MinableInfo>,
): string[] {
  const out: string[] = [];
  for (const name of minableNames) {
    const def = defs.get(name);
    if (!def) continue;
    for (const payload of def.payloads)
      if (!out.includes(payload.outfit)) out.push(payload.outfit);
  }
  return out;
}

// The in-system minerals the rock's family resembles (REQ-0030.6's hint
// and REQ-0030.8's preference).
export function similarInSystemMinerals(
  family: AsteroidFamily | null,
  systemMinerals: readonly string[],
): string[] {
  if (!family) return [];
  return systemMinerals.filter(m => mineralFamily(m) === family);
}

// The scavenge pick (REQ-0030.8): the family-similar in-system minerals
// when the system carries any, else any in-system mineral at random —
// "a random in-system occuring mineral, or adjacent-existing minerals
// based on what similarity they have to minerals that exist in system"
// (the owner). Null when the system carries no minable minerals at all:
// the rock is barren, and the view reads that as the nothing-workable
// outcome.
export function pickScavengeMineral(
  family: AsteroidFamily | null,
  systemMinerals: readonly string[],
  rand: () => number,
): string | null {
  const similar = similarInSystemMinerals(family, systemMinerals);
  const pool = similar.length > 0 ? similar : [...systemMinerals];
  if (pool.length === 0) return null;
  return pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))];
}

// The mine pick on a minable (REQ-0030.8, the owner's 2026-12-10
// amendment): the rock's own composition minerals — its payload outfits,
// the ones harvesting.txt states and the panel's composition line reads.
// Null when the rock's def is missing or carries no payloads (a barren
// rock, the nothing-workable outcome the view reads).
export function pickMineableMineral(
  def: MinableInfo | undefined,
  rand: () => number,
): string | null {
  if (!def || def.payloads.length === 0) return null;
  const pool = def.payloads.map(p => p.outfit);
  return pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))];
}

// The scavenge chance roll (REQ-0030.8): true on the small-chance success.
export function rollScavenge(rand: () => number): boolean {
  return rand() < SCAVENGE_CHANCE;
}

// --- the mining economy (REQ-0030.8, the owner's 2026-12-10 redesign) -------
//
// Mining an asteroid is the sustainable way to work it — the owner's design:
// a per-rock extraction with diminishing returns, so rocks deplete
// naturally, the rare minerals stay rare, and blasting a rock up front is
// the wasteful path ("simply destroying them is wasteful").
//
//   - Value cap: the total yield value any one rock gives is capped at 2×
//     yottrite (400,000 — "the value of mining 2 yottrite"), so a common
//     rock (silicon, 400/unit) yields a large amount (1000 units) but never
//     more value than the rarest rock.
//   - Yield: the owner's live-test amendments (2026-12-10: "the waiting and
//     getting nothing is somewhat annoying ... the yield, not the chance of
//     getting one, should be random," then the dice shape: "a roll, like a
//     DND, but if with 100 crews, you get 100 rolls ... a function to
//     reduce effectiveness, so yield starts rising asymptotically, and more
//     than 50 crew makes the 50th crew member only add 50% or so of what a
//     new crew member did"): every job succeeds — no roll decides whether
//     the crew comes away empty — and the yield is dice: each member rolls
//     one die (MINE_ROLL_MIN..MINE_ROLL_MAX), scaled by its position
//     effectiveness (halving every MINE_CREW_HALF_LIFE members), summed and
//     floored, capped by the rock's remaining value.
//   - Climb: each chunk mined makes the next job dearer — the time ×1.2 and
//     +1 s per chunk, applied AFTER crew scaling so a big crew cannot divide
//     the climb away ("successful yields will make it harder to then mine
//     more from the rock ... asteroids naturally deplete").
//   - State: the rock remembers its mined state while you are in-system;
//     hyperspace or a planet landing (which advance time) reset it, re-boarding
//     the same rock does not (that does not pause the game — "and thus is
//     risky").
//   - Jettison: anything mined beyond the hold's fit is thrown into space.

// The value cap: the most total yield value any one rock gives — 2× yottrite.
export const MINE_VALUE_CAP = 400_000;

// The dice: each crew member rolls one die — a uniform integer in
// [MINE_ROLL_MIN..MINE_ROLL_MAX] (the owner's DND shape: "if with 100
// crews, you get 100 rolls, with a chance of the amount of rocks per crew
// member being e.g. 0-12"). A member may roll the low end; a whole crew
// may come away empty (units 0 — the rock is NOT worked out).
export const MINE_ROLL_MIN = 0;
export const MINE_ROLL_MAX = 12;

// The crew effectiveness: each member's roll is scaled by its POSITION —
// the first member reads full, effectiveness halves every 49 members (the
// owner: "more than 50 crew makes the 50th crew member only add 50% or so
// of what a new crew member did compared to having just 1 crew"), so the
// effectiveness sum converges and the total yield rises asymptotically
// instead of with the crew count.
export const MINE_CREW_HALF_LIFE = 49;

export function mineCrewEffectiveness(memberIndex: number): number {
  return Math.pow(0.5, Math.max(0, memberIndex - 1) / MINE_CREW_HALF_LIFE);
}

// The climb: each chunk mined makes the next job dearer by ×this factor and
// +this many seconds (applied after crew scaling).
export const MINE_CLIMB_FACTOR = 1.2;
export const MINE_CLIMB_STEP_SECONDS = 1;

// The deposit: measured in VALUE, not units — a rock's composition can mix
// minerals of different worth, and the owner's cap reads "the value that can
// be gotten out of one asteroid" (2× yottrite, 400,000 credits). Each
// successful chunk draws its units × the mineral's value off the remaining
// value; when none is left the rock is worked out. mineDepositUnits reads the
// units a single-mineral rock allows (silicon 1000, yottrite 2).
export function initMineState(): MineState {
  return { chunksMined: 0, unitsMined: 0, valueRemaining: MINE_VALUE_CAP };
}

// The units a single-mineral rock's deposit allows — the whole cap in units
// of one mineral (silicon 1000, uranium 80, yottrite 2). A display helper;
// the roll itself reads valueRemaining directly.
export function mineDepositUnits(mineralValue: number): number {
  if (mineralValue <= 0) return 0;
  return Math.floor(MINE_VALUE_CAP / mineralValue);
}

// The per-rock mining state the rock carries while you are in-system —
// reset by hyperspace or a planet landing (time advancing), not by
// re-boarding. chunksMined drives the climb; valueRemaining is the value left.
export interface MineState {
  chunksMined: number;
  unitsMined: number;
  valueRemaining: number;
}

// The seconds the next mining job takes: the crew-scaled hardness base
// (jobSeconds), climbed ×1.2 and +1 s per chunk already mined. The climb
// lands after crew scaling, so a big crew makes the early jobs quick but
// cannot divide the climb away — keeping at one rock grows dearer.
export function mineJobSeconds(
  hull: number | undefined,
  crewCount: number,
  chunksMined: number,
): number {
  const base = jobSeconds('scavenge', crewCount, hull);
  const n = Math.max(0, Math.floor(chunksMined));
  return base * Math.pow(MINE_CLIMB_FACTOR, n) + n * MINE_CLIMB_STEP_SECONDS;
}

// The outcome of one mining job. Every job rolls — the owner's live-test
// amendments killed the success gate ("the waiting and getting nothing is
// somewhat annoying"): the yield is the dice. units reads 0 when the rock
// is worked out (depleted) or the whole crew rolled empty (not depleted —
// the rock holds more; re-roll).
export interface MineRollResult {
  units: number;
  state: MineState;
  depleted: boolean;
}

// One mining job's yield, at this mineral's worth per unit: each crew
// member rolls a die (0..12), scaled by its position effectiveness, the
// sum floored and capped by the deposit's remaining value. The state is
// not mutated — the yield reads a new state; the view keeps the rock's
// state keyed to it. A spent rock (value under one unit) reads worked out;
// a crew that rolled empty comes away with 0 units and the rock stands.
export function mineRoll(
  state: MineState,
  mineralValue: number,
  crewCount: number,
  rand: () => number,
): MineRollResult {
  const affordable = mineralValue > 0
    ? Math.floor(state.valueRemaining / mineralValue)
    : 0;
  if (affordable <= 0) {
    // The value left is under one unit — a spent rock or a worthless
    // mineral: nothing more to get, the rock reads worked out.
    return { units: 0, state, depleted: true };
  }
  const crew = Math.max(1, Math.floor(crewCount));
  let total = 0;
  for (let i = 0; i < crew; i += 1) {
    const roll = MINE_ROLL_MIN
      + Math.floor(rand() * (MINE_ROLL_MAX - MINE_ROLL_MIN + 1));
    total += roll * mineCrewEffectiveness(i + 1);
  }
  const units = Math.min(affordable, Math.floor(total));
  if (units <= 0) {
    // The whole crew rolled low — empty-handed, but the rock holds more.
    return { units: 0, state, depleted: false };
  }
  const next: MineState = {
    chunksMined: state.chunksMined + 1,
    unitsMined: state.unitsMined + units,
    valueRemaining: state.valueRemaining - units * mineralValue,
  };
  return { units, state: next, depleted: next.valueRemaining <= 0 };
}

// --- the unmaintained shields (SPEC-0034 REQ-0034.2) --------------------------
//
// The owner's 2026-12-11 playtest rule: "when mining my ship should have its
// shields drop to about 50% slowly, as they are not maintained." While a mine
// job runs the ship's shields are not maintained: regeneration stops and the
// shields decay toward a floor of half the maximum at a constant rate. The
// rate is flagged tuning (the owner's "slowly"): MINE_SHIELD_DECAY_SECONDS is
// the full-to-floor time at that constant rate. The repair job does not decay
// (the owner's "when mining"). The reference regenerates regardless of what
// the ship does (Ship.cpp:5004-5067) — the decay is the owner's mechanic.

// The floor: the fraction of the maximum the decay stops at.
export const MINE_SHIELD_FLOOR_FRACTION = 0.5;

// The full-to-floor time in seconds (flagged tuning).
export const MINE_SHIELD_DECAY_SECONDS = 30;

// The decay per engine step: the full-to-floor span (half the maximum) over
// this many seconds at the engine's step rate. A ship with no shield maximum
// decays nothing.
export function mineShieldDecayPerStep(maxShields: number): number {
  if (maxShields <= 0) return 0;
  return (maxShields * MINE_SHIELD_FLOOR_FRACTION)
    / (MINE_SHIELD_DECAY_SECONDS * STEPS_PER_SECOND);
}

// One engine step of the decay: the shields fall toward the floor and stop
// there; a ship at or below the floor does not decay further — and the decay
// never raises them (combat damage below the floor stands; the owner's
// "drop to about 50%" reads the floor as where the sag stops, not a floor
// the decay lifts back to).
export function stepMineShieldDecay(shields: number, maxShields: number): number {
  const floor = maxShields * MINE_SHIELD_FLOOR_FRACTION;
  if (shields <= floor) return shields;
  return Math.max(floor, shields - mineShieldDecayPerStep(maxShields));
}

// --- the repair application (REQ-0030.9) ------------------------------------

export interface RepairPartResult {
  // The hull after the component.
  hull: number;
  // The hull points restored.
  repaired: number;
  // Whether a component was consumed — false at a full hull (the view
  // hides the action then; a stray call changes nothing).
  consumed: boolean;
}

// One repair component: +10% of the maximum hull, capped at it (the
// owner's "+10% for each further repair made", one kit per attempt). The
// disabled clear rides the existing read — the captain's self-repair
// clears the disabled state when the hull reaches the repair-to-undisable
// target (CaptainRepair.ts), and the component's hull passes through that
// check on the next step.
export function applyRepairPart(hull: number, maxHull: number): RepairPartResult {
  if (maxHull <= 0 || hull >= maxHull) return { hull, repaired: 0, consumed: false };
  const next = Math.min(maxHull, hull + maxHull * REPAIR_PART_HULL_FRACTION);
  return { hull: next, repaired: next - hull, consumed: true };
}

// --- the depletion fragments (REQ-0030.2) -----------------------------------

// One cosmetic fragment of a depleted minable: a small copy of the rock's
// sprite drifting outward and fading. The view draws it and steps it; the
// module owns the spawn bands and the expiry.
export interface DebrisFragment {
  // The parent minable's sprite name (the fragments read like the rock).
  sprite: string;
  x: number;
  y: number;
  // Per-step drift (the speed band in units per second, over the step).
  vx: number;
  vy: number;
  ageSteps: number;
  lifetimeSteps: number;
  // The draw scale (the parent sprite's fraction).
  scale: number;
}

export function spawnDebrisFragments(
  sprite: string,
  x: number,
  y: number,
  rand: () => number,
): DebrisFragment[] {
  const fragments: DebrisFragment[] = [];
  for (let i = 0; i < DEBRIS_COUNT; ++i) {
    const angle = rand() * Math.PI * 2;
    const speed =
      (DEBRIS_SPEED_MIN + rand() * (DEBRIS_SPEED_MAX - DEBRIS_SPEED_MIN))
      / STEPS_PER_SECOND;
    fragments.push({
      sprite,
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      ageSteps: 0,
      lifetimeSteps: Math.round(
        DEBRIS_LIFETIME_MIN + rand() * (DEBRIS_LIFETIME_MAX - DEBRIS_LIFETIME_MIN),
      ),
      scale: DEBRIS_SCALE_MIN + rand() * (DEBRIS_SCALE_MAX - DEBRIS_SCALE_MIN),
    });
  }
  return fragments;
}

// One engine step of the fragments: drift, age, and the expired leave —
// the returned list is the living fragments (the view re-syncs its
// elements from it, the flotsam pattern).
export function stepDebrisFragments(fragments: DebrisFragment[]): DebrisFragment[] {
  const living: DebrisFragment[] = [];
  for (const f of fragments) {
    f.x += f.vx;
    f.y += f.vy;
    f.ageSteps += 1;
    if (f.ageSteps < f.lifetimeSteps) living.push(f);
  }
  return living;
}