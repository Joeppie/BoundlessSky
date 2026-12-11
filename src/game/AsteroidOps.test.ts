// The asteroid interactions' pure mechanics (SPEC-0030, issue #71) — the
// job timing and the crew assignment, the board gate and the dispatch
// decision, the composition reads and the scavenge pick, the repair
// application, the interruption rules and the depletion fragments. The
// view's DOM wiring (the panel, the HUD action) is for the owner's eyes
// and the e2e's key leg, as FlightScreen.test.ts's header states.
import { describe, expect, it } from 'vitest';
import {
  ASTEROID_BOARD_RADIUS,
  boardClosingSpeed,
  BOARD_MAX_CLOSING,
  BOARD_MIN_CLOSING,
  DEBRIS_COUNT,
  MINE_CLIMB_FACTOR,
  MINE_CLIMB_STEP_SECONDS,
  MINE_CREW_HALF_LIFE,
  MINE_HULL_RATE,
  MINE_ROLL_MAX,
  MINE_ROLL_MIN,
  MINE_SHIELD_DECAY_SECONDS,
  MINE_SHIELD_FLOOR_FRACTION,
  MINE_VALUE_CAP,
  REPAIR_COMPONENT_SECONDS,
  REPAIR_MIN_SECONDS,
  REPAIR_PART_HULL_FRACTION,
  SCAVENGE_AMOUNT,
  SCAVENGE_CHANCE,
  SCAVENGE_MIN_SECONDS,
  SCAVENGE_SECONDS,
  STEPS_PER_SECOND,
  applyRepairPart,
  asteroidFamily,
  assignCrew,
  boardApproachSteer,
  boardDecision,
  canBoardAsteroid,
  depletedRockDeparts,
  inSystemMinerals,
  jobShouldCancel,
  jobSeconds,
  jobTotalSteps,
  mineralFamily,
  initMineState,
  mineCrewEffectiveness,
  mineDepositUnits,
  mineJobSeconds,
  mineRoll,
  pickMineableMineral,
  pickScavengeMineral,
  rollScavenge,
  similarInSystemMinerals,
  spawnDebrisFragments,
  startAsteroidJob,
  stepAsteroidJob,
  stepDebrisFragments,
  stepMineShieldDecay,
  stepTethered,
  tetherDelta,
  mineShieldDecayPerStep,
} from './AsteroidOps';
import { createFlightState, makeShipPhysics, stepFlight, NO_INPUT } from './FlightSim';
import type { PhysicsInputs } from './FlightSim';
import type { MinableInfo, MinablePayload } from '../data/MinablesData';
import type { AsteroidFamily, AsteroidJobKind, BoardDecision, DebrisFragment, MineState } from './AsteroidOps';

// The Shuttle's real values from FlightSim.test.ts — the physics the
// boarding approach's convergence pins run on (maxVelocity 13.375 u/step =
// 802 u/s, acceleration 0.125 u/step², turnRate 2.875 °/step).
const SHUTTLE_INPUTS: PhysicsInputs = {
  emptyMass: 192,
  drag: 1.8,
  thrust: 24.075,
  reverseThrust: 0,
  turn: 552,
  accelerationMult: 1,
  turnMult: 1,
  inertiaReduction: 1,
  dragReduction: 1,
};

// A representative mid-range closing for the steering pins — the view reads
// the closing from the distance via boardClosingSpeed (REQ-0030.4); the
// steering itself takes it as a parameter, so the pins fix one.
const APPROACH_CLOSING = boardClosingSpeed(500); // 100 u/s

// A rand source over a fixed sequence — the draws are the test's.
function seqRand(values: number[]): () => number {
  let i = 0;
  return () => values[i++ % values.length];
}

function minableDef(payloads: string[]): MinableInfo {
  const payload: MinablePayload[] = payloads.map(outfit => ({
    outfit, minDrops: 1, maxDrops: 20, dropRate: 0.25, toughness: 1,
  }));
  return { sprite: 'asteroid/iron/spin', hull: 1000, randomHull: 0, payloads: payload };
}

describe('the job timing (REQ-0030.7, .8)', () => {
  it('one crew member takes the full base — the repair minute, the mine half', () => {
    expect(REPAIR_COMPONENT_SECONDS).toBe(60);
    expect(SCAVENGE_SECONDS).toBe(30);
    expect(jobTotalSteps('repair', 1)).toBe(60 * STEPS_PER_SECOND);
    expect(jobTotalSteps('scavenge', 1)).toBe(30 * STEPS_PER_SECOND);
  });

  it('more crew drops the time asymptotically toward the floor', () => {
    // The owner's 2026-12-10 amendment: "if you have more crew, it drops
    // down asymptotically, so its still a minimum of 10 seconds ... if you
    // have 300 crew, you dont magically make a repair kit in 0.1 seconds."
    // The shape is floor + (base − floor)/crew: n=1 reads the base, the
    // floor holds however large the crew.
    expect(jobSeconds('repair', 1)).toBe(60);
    expect(jobSeconds('repair', 2)).toBe(35);
    expect(jobSeconds('repair', 5)).toBe(20);
    expect(jobSeconds('repair', 10)).toBe(15);
    expect(jobSeconds('repair', 300)).toBeCloseTo(10 + 50 / 300, 6);
    expect(jobSeconds('repair', 300)).toBeGreaterThanOrEqual(REPAIR_MIN_SECONDS);
    // The mine job: starts at 30, floors at 2.
    expect(jobSeconds('scavenge', 1)).toBe(30);
    expect(jobSeconds('scavenge', 2)).toBe(16);
    expect(jobSeconds('scavenge', 300)).toBeCloseTo(2 + 28 / 300, 6);
    expect(jobSeconds('scavenge', 300)).toBeGreaterThanOrEqual(SCAVENGE_MIN_SECONDS);
    // Monotone — more crew never slows the job, and the floor is never crossed.
    expect(jobSeconds('repair', 4)).toBeLessThan(jobSeconds('repair', 3));
    expect(jobSeconds('scavenge', 1000)).toBeGreaterThanOrEqual(SCAVENGE_MIN_SECONDS);
    // A zero or fractional crew reads at minimum one (the captain).
    expect(jobSeconds('repair', 0)).toBe(60);
    expect(jobSeconds('repair', 2.5)).toBeCloseTo(jobSeconds('repair', 2), 6);
  });

  it('a minable\'s mine time reads its hardness — the hull over the rate', () => {
    // The owner's 2026-12-10 amendment: mining a minable "should be scaled
    // depending on how hard the asteroid itself is ... silicon is quick, but
    // uranium takes proportionally just as long as the amount of damage taken
    // to break." The base is hull / MINE_HULL_RATE; the served hulls are
    // multiples of 180, so /60 lands every mineral on a clean integer.
    expect(MINE_HULL_RATE).toBe(60);
    // Silicon (hull 360) is quick: 6 s at one crew member.
    expect(jobSeconds('scavenge', 1, 360)).toBe(6);
    // Uranium (hull 2880) takes proportionally longer: 48 s = 8× silicon.
    expect(jobSeconds('scavenge', 1, 2880)).toBe(48);
    expect(jobSeconds('scavenge', 1, 2880) / jobSeconds('scavenge', 1, 360))
      .toBeCloseTo(2880 / 360, 6);
    // Yottrite (hull 18000) — the hardest — at 300 s.
    expect(jobSeconds('scavenge', 1, 18000)).toBe(300);
    // Crew still drops it asymptotically toward the 2 s floor.
    expect(jobSeconds('scavenge', 2, 2880)).toBe(2 + 46 / 2);
    expect(jobSeconds('scavenge', 300, 18000)).toBeGreaterThanOrEqual(SCAVENGE_MIN_SECONDS);
    // A regular asteroid (no hull) keeps the fixed 30 s base; the repair
    // job ignores a hull (its base is fixed).
    expect(jobSeconds('scavenge', 1)).toBe(30);
    expect(jobSeconds('repair', 1, 2880)).toBe(60);
    // An unset hull (harvesting.txt states 0 when a minable carries no hull
    // line) reads the fixed base, not hull/rate = 0 — the guard routes it.
    expect(jobSeconds('scavenge', 1, 0)).toBe(30);
    expect(jobSeconds('scavenge', 1, -100)).toBe(30);
  });

  it('a job completes at exactly its step count and not before', () => {
    const { job, assignment } = startAsteroidJob('repair', 3, 1);
    expect(job.kind).toBe('repair');
    expect(job.asteroidIndex).toBe(3);
    expect(job.elapsedSteps).toBe(0);
    expect(job.assignedCrew).toBe('captain');
    expect(assignment.assigned).toBe('captain');
    let done = false;
    for (let i = 0; i < job.totalSteps - 1; ++i) {
      expect(stepAsteroidJob(job)).toBe(false);
    }
    done = stepAsteroidJob(job);
    expect(done).toBe(true);
    expect(job.elapsedSteps).toBe(job.totalSteps);
  });

  it('the job duration reads the kind, the hull and the climb', () => {
    // The repair job: the owner's full minute at one crew member.
    const repair = startAsteroidJob('repair', 0, 1);
    expect(repair.job.totalSteps).toBe(60 * STEPS_PER_SECOND);
    // A minable's mine job: the hardness base, climbed by the chunks mined.
    const mine = startAsteroidJob('scavenge', 0, 3, 360, 2);
    expect(mine.job.totalSteps)
      .toBe(mineJobSeconds(360, 3, 2) * STEPS_PER_SECOND);
    // The climb is observable through the job: two chunks dearer than none.
    const fresh = startAsteroidJob('scavenge', 0, 3, 360, 0);
    expect(mine.job.totalSteps).toBeGreaterThan(fresh.job.totalSteps);
  });
});

describe('the crew assignment (REQ-0030.7, .10)', () => {
  it('a captain-only ship assigns the captain and reads incapacitated', () => {
    const a = assignCrew(1);
    expect(a.crewCount).toBe(1);
    expect(a.assigned).toBe('captain');
    expect(a.incapacitated).toBe(true);
  });

  it('a multi-crew ship assigns a spare and stays flyable', () => {
    const a = assignCrew(3);
    expect(a.crewCount).toBe(3);
    expect(a.assigned).toBe('spare');
    expect(a.incapacitated).toBe(false);
  });

  it('the crew reads at minimum one — the captain', () => {
    const a = assignCrew(0);
    expect(a.crewCount).toBe(1);
    expect(a.assigned).toBe('captain');
    expect(a.incapacitated).toBe(true);
  });

  it('the job carries the assignment\'s member', () => {
    const kind: AsteroidJobKind = 'scavenge';
    const { job } = startAsteroidJob(kind, 0, 2);
    expect(job.assignedCrew).toBe('spare');
  });
});

describe('the board gate and the dispatch decision (REQ-0030.3, .4)', () => {
  it('the radius is the rock plus the approach band, read inclusively', () => {
    expect(ASTEROID_BOARD_RADIUS).toBe(57.5);
    expect(canBoardAsteroid(0)).toBe(true);
    expect(canBoardAsteroid(ASTEROID_BOARD_RADIUS)).toBe(true);
    expect(canBoardAsteroid(ASTEROID_BOARD_RADIUS + 0.1)).toBe(false);
  });

  it('the ship lock takes the board order; the asteroid reads the radius', () => {
    const decision: BoardDecision = boardDecision({ shipLocked: true, asteroidLocked: true, asteroidInRange: true });
    expect(decision).toBe('ship-order');
    expect(boardDecision({ shipLocked: false, asteroidLocked: true, asteroidInRange: true }))
      .toBe('open-panel');
    expect(boardDecision({ shipLocked: false, asteroidLocked: true, asteroidInRange: false }))
      .toBe('hint-too-far');
    expect(boardDecision({ shipLocked: false, asteroidLocked: false, asteroidInRange: false }))
      .toBe('hint-none');
  });
});

describe('the boarding approach (REQ-0030.4)', () => {
  // The owner's complaint, 2026-12-10: the weapon-lock-style pursuit
  // "can never land" on a moving rock — pursuit of a tangentially moving
  // target never closes the gap. The steering matches the rock's velocity
  // and keeps a low closing speed instead; these pins are the claim.
  it('lands on a fast-moving rock the pursuit never could', () => {
    const physics = makeShipPhysics(SHUTTLE_INPUTS);
    // The ship off-axis, facing up; the rock 900u away along +x at a
    // minable's speed — 300 u/s (5 u/step).
    const state = createFlightState(0, 200, 0);
    const rock = { x: 900, y: 0, vx: 5, vy: 0 };
    const jitter = physics.acceleration; // one step of thrust, u/step
    const bound = APPROACH_CLOSING / STEPS_PER_SECOND + 2 * jitter + 1e-9;
    let prevDist = Math.hypot(rock.x - state.x, rock.y - state.y);
    let maxClosing = 0;
    let steps = 0;
    let arrived = false;
    for (; steps < 60 * 40; steps += 1) {
      rock.x += rock.vx;
      rock.y += rock.vy;
      stepFlight(state, boardApproachSteer(state, physics, rock, APPROACH_CLOSING), physics);
      const dist = Math.hypot(rock.x - state.x, rock.y - state.y);
      maxClosing = Math.max(maxClosing, prevDist - dist);
      prevDist = dist;
      if (dist <= ASTEROID_BOARD_RADIUS) {
        arrived = true;
        break;
      }
    }
    expect(arrived, `the approach lands within the 40 s budget (${steps} steps)`).toBe(true);
    // The landing is gentle — the gap never shrinks faster than the closing
    // speed plus the thrust jitter band (a ram reads far above it).
    expect(maxClosing).toBeLessThanOrEqual(bound);
    // And matched at the end — the ship rides the rock's velocity, the
    // tether's hand-off.
    const rel = Math.hypot(state.vx - rock.vx, state.vy - rock.vy);
    expect(rel).toBeLessThanOrEqual(bound);
  });

  it('lands on an orbiting rock — the velocity direction curves, the ship still closes', () => {
    const physics = makeShipPhysics(SHUTTLE_INPUTS);
    // The owner's "it orbits it": a minable rides its belt ellipse, so the
    // rock's velocity direction rotates every step — pure pursuit circles
    // forever. Here the rock rides a circle of radius 400 at 200 u/s
    // (3.33 u/step); its tangential velocity turns at ω = v/R each step.
    const R = 400;
    const speed = 200 / STEPS_PER_SECOND; // 3.33 u/step
    const omega = speed / R; // rad per step
    let theta = 0;
    const rock = { x: R, y: 0, vx: 0, vy: speed };
    // The ship far out, at rest, facing the rock.
    const state = createFlightState(0, 1400, 180);
    const start = Math.hypot(rock.x - state.x, rock.y - state.y);
    let steps = 0;
    let arrived = false;
    let farthest = 0;
    for (; steps < 60 * 60; steps += 1) {
      theta += omega;
      rock.x = R * Math.cos(theta);
      rock.y = R * Math.sin(theta);
      rock.vx = -R * omega * Math.sin(theta);
      rock.vy = R * omega * Math.cos(theta);
      stepFlight(state, boardApproachSteer(state, physics, rock, APPROACH_CLOSING), physics);
      const dist = Math.hypot(rock.x - state.x, rock.y - state.y);
      farthest = Math.max(farthest, dist);
      if (dist <= ASTEROID_BOARD_RADIUS) {
        arrived = true;
        break;
      }
    }
    // It lands — and it tracks: the gap never balloons past where it began
    // plus a closing margin (a ship that gave up on the curve reads far
    // above the start distance).
    expect(arrived, `the approach lands on the orbiting rock within the 60 s budget (${steps} steps)`).toBe(true);
    expect(farthest).toBeLessThanOrEqual(start + 400);
  });

  it('a matched ship rides with the rock — no input', () => {
    const physics = makeShipPhysics(SHUTTLE_INPUTS);
    const rock = { x: 100, y: 0, vx: 2, vy: 0 };
    // The desired velocity: the rock's plus the closing component toward
    // the rock at +x — the ship already flies it.
    const state = createFlightState(0, 0, 90);
    state.vx = 2 + APPROACH_CLOSING / STEPS_PER_SECOND;
    state.vy = 0;
    state.speed = state.vx;
    expect(boardApproachSteer(state, physics, rock, APPROACH_CLOSING)).toEqual(NO_INPUT);
  });

  it('turns toward the velocity error, and reverses when it lies behind', () => {
    const rock = { x: 100, y: 0, vx: 0, vy: 0 };
    // Facing 270° — away from the error (the rock at +x reads 90°).
    const away = createFlightState(0, 0, 270);
    const withReverse = makeShipPhysics({ ...SHUTTLE_INPUTS, reverseThrust: 5 });
    const reversed = boardApproachSteer(away, withReverse, rock, APPROACH_CLOSING);
    // The error lies behind (facingDot −1) and the hull has reverse
    // thrusters — the attack rule's reverse arm, shape included.
    expect(reversed.reverse).toBe(true);
    expect(reversed.thrust).toBe(false);
    expect(reversed.stop).toBe(false);
    // Without them the ship turns toward the error instead.
    const plain = boardApproachSteer(away, makeShipPhysics(SHUTTLE_INPUTS), rock, APPROACH_CLOSING);
    expect(plain.reverse).toBe(false);
    // The coast return, not the thrust arm (a forced thrust condition
    // fires here) — and the stop literal stands.
    expect(plain.thrust).toBe(false);
    expect(plain.stop).toBe(false);
    expect(plain.turn).not.toBe(0);
  });

  it('reverses only for an error behind — a lateral error turns instead', () => {
    const physics = makeShipPhysics({ ...SHUTTLE_INPUTS, reverseThrust: 5 });
    // The rock at +x, still; the ship faces up — the error lies lateral
    // (facingDot 0), clear of the reverse band's edge.
    const lateral = createFlightState(0, 0, 0);
    const input = boardApproachSteer(lateral, physics, { x: 100, y: 0, vx: 0, vy: 0 }, APPROACH_CLOSING);
    // facingDot 0 is not < −0.75: no reverse (a +0.75 threshold would
    // reverse here); the ship turns toward the error and coasts.
    expect(input.reverse).toBe(false);
    expect(input.thrust).toBe(false);
    expect(input.turn).not.toBe(0);
  });

  it('thrusts toward an error ahead, coasts within a step of the match', () => {
    const physics = makeShipPhysics({ ...SHUTTLE_INPUTS, reverseThrust: 5 });
    // The rock above (−y), moving up: the error points up and the ship
    // faces up — the error lies ahead (facingDot +1). A flipped facingDot
    // term or a forced reverse condition reverses instead of thrusting.
    const ahead = createFlightState(0, 0, 0);
    const input = boardApproachSteer(ahead, physics, { x: 0, y: -100, vx: 0, vy: -2 }, APPROACH_CLOSING);
    expect(input.thrust).toBe(true);
    expect(input.reverse).toBe(false);
    expect(input.stop).toBe(false);
    // Within a step of the match the ship coasts — thrusting would
    // overshoot the error (the overshoot guard's coast arm).
    const nearly = createFlightState(0, 0, 90);
    // The rock at +x, still: the desired velocity is the closing component
    // (close, 0); the ship flies just under it — the error inside one step
    // of thrust, so the ship coasts.
    const close = APPROACH_CLOSING / STEPS_PER_SECOND;
    nearly.vx = close - 0.05;
    nearly.speed = nearly.vx;
    const coast = boardApproachSteer(nearly, physics, { x: 100, y: 0, vx: 0, vy: 0 }, APPROACH_CLOSING);
    expect(coast.thrust).toBe(false);
  });

  it('does not thrust toward an error it is not facing — the dot stays a cosine', () => {
    const physics = makeShipPhysics(SHUTTLE_INPUTS);
    // The ship faces up; the error lies 60° off the bow with a large
    // magnitude (|err| = 4): the normalized dot reads 0.5 — below the thrust
    // threshold, so the ship turns toward the error instead of thrusting. A
    // facingDot not normalized by err scales it by err² (0.5 × 16 = 8) and
    // would thrust toward an error the bow is not on.
    const state = createFlightState(0, 0, 0); // facing up
    // The rock along (√3/2, −1/2), 1000u out, still; closing 240 u/s puts
    // the 4 u/step closing component along that direction.
    const rock = { x: Math.sqrt(3) * 500, y: -500, vx: 0, vy: 0 };
    const input = boardApproachSteer(state, physics, rock, 240);
    expect(input.thrust).toBe(false);
    expect(input.turn).not.toBe(0);
  });

  it('the ship at the rock reads no input — the view\'s backstop guard', () => {
    const physics = makeShipPhysics(SHUTTLE_INPUTS);
    const state = createFlightState(50, 50, 0);
    // dist 0: the view opens the panel on arrival before steering, so the
    // guard is the backstop — an emptied return would read as a corrupted
    // facing downstream (stepFlight turns on the undefined).
    expect(boardApproachSteer(state, physics, { x: 50, y: 50, vx: 1, vy: 0 }, APPROACH_CLOSING))
      .toEqual(NO_INPUT);
  });

  it('reads the closing speed it is given — the component scales with it', () => {
    const physics = makeShipPhysics(SHUTTLE_INPUTS);
    // Off-axis so both components carry the closing: the rock at (100, 100),
    // still — dir (√2/2, √2/2); at 120 u/s the closing component is 2 u/step
    // along it. The ship already flies the matched velocity.
    const rock = { x: 100, y: 100, vx: 0, vy: 0 };
    const state = createFlightState(0, 0, 0);
    const close = 120 / STEPS_PER_SECOND; // 2 u/step
    state.vx = Math.SQRT1_2 * close;
    state.vy = Math.SQRT1_2 * close;
    state.speed = Math.hypot(state.vx, state.vy);
    expect(boardApproachSteer(state, physics, rock, 120)).toEqual(NO_INPUT);
    // At 60 u/s the same ship is NOT matched — the component halves and
    // the error reads a u/step along the diagonal.
    expect(boardApproachSteer(state, physics, rock, 60)).not.toEqual(NO_INPUT);
  });

  it('the closing speed reads the distance — fast to intercept, gentle to land', () => {
    // The owner's "the speed left to help intercept is too low": the closing
    // covers the gap in about BOARD_APPROACH_SECONDS, floored at the gentle
    // landing speed and capped at the fast-intercept one.
    expect(boardClosingSpeed(0)).toBe(BOARD_MIN_CLOSING);
    expect(boardClosingSpeed(100)).toBe(BOARD_MIN_CLOSING); // 20 → floored
    expect(boardClosingSpeed(500)).toBe(100); // in band
    expect(boardClosingSpeed(3000)).toBe(BOARD_MAX_CLOSING); // 600 → capped
  });
});

describe('the tether and the boarded rock (REQ-0030.12, .13)', () => {
  it('the tether delta is the rock\'s per-step displacement, the wrap jump included', () => {
    // A regular drift step reads as itself.
    expect(tetherDelta({ x: 10, y: 10 }, { x: 10.25, y: 9.5 }))
      .toEqual({ dx: 0.25, dy: -0.5 });
    // A wrap jump reads as the jump: the rock at the square's edge stepping
    // past it lands at the far side, and the ship warps with it.
    const jump = tetherDelta({ x: 2040, y: 0 }, { x: -2048, y: 0 });
    expect(jump.dx).toBe(-4088);
    expect(jump.dy).toBe(0);
  });

  // The owner's 2026-12-10 complaint: "it doesnt actually tie my ship to the
  // asteoird!!! a menu opens and my ship just sits there, drifting." The
  // tether ties the ship: the rock's velocity carries it (no drift) and the
  // wrap jump shifts it (it warps with the rock).
  it('ties the ship to the rock — the offset holds across drift and the wrap', () => {
    const WRAP = 4096;
    const FIELD_HALF = 2048;
    // A regular asteroid drifting +x/+y at 5 u/step near the field's corner;
    // the ship tied beside it at offset (+7, +7), velocity matched (as after
    // attach). Both axes wrap within the five frames.
    const rock = { x: 2040, y: 2040, vx: 5, vy: 5 };
    let rockPrev = { x: 2040, y: 2040 };
    const ship = { x: 2047, y: 2047, vx: 5, vy: 5 };
    const offset0 = { x: ship.x - rock.x, y: ship.y - rock.y }; // (7, 7)
    // Five frames in the view's order — stepFlight integrates the ship's
    // velocity, stepScene moves the rock (wrapping at the edges), stepTether
    // matches the velocity and shifts the wrap excess.
    for (let i = 0; i < 5; i += 1) {
      ship.x += ship.vx;
      ship.y += ship.vy;
      rockPrev = { x: rock.x, y: rock.y };
      rock.x += rock.vx;
      rock.y += rock.vy;
      if (rock.x >= FIELD_HALF) rock.x -= WRAP;
      if (rock.y >= FIELD_HALF) rock.y -= WRAP;
      stepTethered(ship, rockPrev, rock);
      // The offsets hold — the ship is tied to the rock on both axes, drift
      // and wrap included (the y shift carries the y wrap jump).
      expect(ship.x - rock.x, `frame ${i} x`).toBeCloseTo(offset0.x, 6);
      expect(ship.y - rock.y, `frame ${i} y`).toBeCloseTo(offset0.y, 6);
    }
    // The velocity stays matched — it never bled to a stop or drifted.
    expect(ship.vx).toBe(5);
    expect(ship.vy).toBe(5);
  });

  it('a minable\'s ellipse step carries the ship with its displacement', () => {
    // A minable's velocity IS its per-step displacement (Minable::Move):
    // the shift reads zero and the velocity match alone carries the ship.
    const rockPrev = { x: 100, y: 0 };
    const rock = { x: 101.5, y: 0.8, vx: 1.5, vy: 0.8 };
    const ship = { x: 105, y: 2, vx: 0, vy: 0 };
    stepTethered(ship, rockPrev, rock);
    expect(ship.vx).toBe(1.5);
    expect(ship.vy).toBe(0.8);
    // delta = (1.5, 0.8) = velocity → the shift is zero; stepFlight carries
    // the ship by the velocity next frame.
    expect(ship.x).toBe(105);
    expect(ship.y).toBe(2);
  });

  it('a depleted minable departs only when it is no longer boarded', () => {
    expect(depletedRockDeparts(true, true)).toBe(false);
    expect(depletedRockDeparts(false, true)).toBe(true);
    expect(depletedRockDeparts(true, false)).toBe(false);
    expect(depletedRockDeparts(false, false)).toBe(false);
  });
});

describe('the interruption rules (REQ-0030.11)', () => {
  it('the rock gone, the system changing or the ship destroyed cancel', () => {
    expect(jobShouldCancel({ rockGone: true, systemChange: false, destroyed: false })).toBe(true);
    expect(jobShouldCancel({ rockGone: false, systemChange: true, destroyed: false })).toBe(true);
    expect(jobShouldCancel({ rockGone: false, systemChange: false, destroyed: true })).toBe(true);
  });

  it('a quiet scene keeps the job — distance is not among the rules', () => {
    expect(jobShouldCancel({ rockGone: false, systemChange: false, destroyed: false })).toBe(false);
  });
});

describe('the families and the composition (REQ-0030.6)', () => {
  it('the six served asteroid names split metal from rock', () => {
    const family: AsteroidFamily | null = asteroidFamily('small metal');
    expect(family).toBe('metal');
    expect(asteroidFamily('small metal')).toBe('metal');
    expect(asteroidFamily('medium metal')).toBe('metal');
    expect(asteroidFamily('large metal')).toBe('metal');
    expect(asteroidFamily('small rock')).toBe('rock');
    expect(asteroidFamily('medium rock')).toBe('rock');
    expect(asteroidFamily('large rock')).toBe('rock');
    expect(asteroidFamily('copper')).toBeNull();
  });

  it('the harvested minerals split the eleven metals from the two rocks', () => {
    // The whole table — every served metal reads metal, the two rocky reads
    // read rock, and anything else reads null (the mutation gate's fix seed:
    // a member emptied from the set silently drops that mineral's family).
    for (const metal of ['Aluminum', 'Copper', 'Gold', 'Iron', 'Lead',
      'Neodymium', 'Platinum', 'Silver', 'Titanium', 'Tungsten', 'Uranium'])
      expect(mineralFamily(metal), metal).toBe('metal');
    expect(mineralFamily('Silicon')).toBe('rock');
    expect(mineralFamily('Yottrite')).toBe('rock');
    expect(mineralFamily('Unobtainium')).toBeNull();
  });

  it('the in-system minerals are the listed minables\' payloads, deduplicated in order', () => {
    const defs = new Map<string, MinableInfo>([
      ['lead', minableDef(['Lead'])],
      ['silicon', minableDef(['Silicon'])],
      ['iron', minableDef(['Iron', 'Lead'])],
    ]);
    expect(inSystemMinerals(['lead', 'silicon', 'iron'], defs))
      .toEqual(['Lead', 'Silicon', 'Iron']);
    // An undefined minable contributes nothing; an empty list is empty.
    expect(inSystemMinerals(['cobalt'], defs)).toEqual([]);
    expect(inSystemMinerals([], defs)).toEqual([]);
  });

  it('the resembles are the in-system minerals of the same family', () => {
    const system = ['Silicon', 'Iron', 'Lead'];
    expect(similarInSystemMinerals('metal', system)).toEqual(['Iron', 'Lead']);
    expect(similarInSystemMinerals('rock', system)).toEqual(['Silicon']);
    expect(similarInSystemMinerals(null, system)).toEqual([]);
    // A family-less rock resembles nothing — not even an unknown-family
    // mineral slips into the list (the mutation gate's fix seed).
    expect(similarInSystemMinerals(null, ['Iron', 'Unobtainium'])).toEqual([]);
  });
});

describe('the scavenge pick (REQ-0030.8)', () => {
  it('the family-similar in-system minerals are preferred', () => {
    const system = ['Silicon', 'Iron'];
    // Any draw inside the one-metal pool lands on Iron.
    for (const r of [0, 0.5, 0.999])
      expect(pickScavengeMineral('metal', system, seqRand([r]))).toBe('Iron');
  });

  it('without a similar mineral any in-system mineral is drawn', () => {
    // The system carries no rock-family mineral: the metal-family rock
    // reads the whole pool at random.
    const metals = ['Iron', 'Lead'];
    expect(pickScavengeMineral('rock', metals, seqRand([0]))).toBe('Iron');
    expect(pickScavengeMineral('rock', metals, seqRand([0.99]))).toBe('Lead');
    // A family-less rock reads the whole pool too.
    expect(pickScavengeMineral(null, ['Silicon', 'Iron'], seqRand([0.99]))).toBe('Iron');
  });

  it('a system without minable minerals is barren — the pick is null', () => {
    expect(pickScavengeMineral('metal', [], seqRand([0.5]))).toBeNull();
    expect(pickScavengeMineral(null, [], seqRand([0.5]))).toBeNull();
  });

  it('a minable yields its own composition, not the family pool', () => {
    // The owner's 2026-12-10 amendment: mining a minable yields the rock's
    // own composition (its payloads) — the sustainable way to work it.
    expect(pickMineableMineral(minableDef(['Uranium']), seqRand([0.5]))).toBe('Uranium');
    // A multi-payload minable draws among its payloads.
    const mixed = minableDef(['Iron', 'Gold']);
    expect(pickMineableMineral(mixed, seqRand([0]))).toBe('Iron');
    expect(pickMineableMineral(mixed, seqRand([0.99]))).toBe('Gold');
    // A missing def or an empty composition is barren — null.
    expect(pickMineableMineral(undefined, seqRand([0.5]))).toBeNull();
    expect(pickMineableMineral(minableDef([]), seqRand([0.5]))).toBeNull();
  });

  it('a success harvests the single stated unit', () => {
    expect(SCAVENGE_AMOUNT).toBe(1);
  });

  it('the chance roll reads the small chance', () => {
    expect(SCAVENGE_CHANCE).toBe(0.25);
    // The roll succeeds below the chance and fails at it.
    expect(rollScavenge(seqRand([0.24]))).toBe(true);
    expect(rollScavenge(seqRand([0.25]))).toBe(false);
  });
});

describe('the mining economy (REQ-0030.8, .15 — the owner 2026-12-10 redesign + live-test amendment)', () => {
  it('the value cap is 2× yottrite, and the deposit is value-capped', () => {
    expect(MINE_VALUE_CAP).toBe(400_000);
    // A mineral worth V credits allows floor(cap / V) units.
    expect(mineDepositUnits(400)).toBe(1000);     // silicon — a large amount
    expect(mineDepositUnits(5000)).toBe(80);      // uranium
    expect(mineDepositUnits(200_000)).toBe(2);    // yottrite — "mine 2 yottrite"
    expect(mineDepositUnits(0)).toBe(0);          // a worthless mineral: no deposit
  });

  it('the yield is dice — each member rolls 0..12, scaled by position effectiveness', () => {
    const state = initMineState(); // 400,000 credits of deposit
    expect(state.chunksMined).toBe(0);
    expect(state.valueRemaining).toBe(MINE_VALUE_CAP);
    // One member: the die reads raw — 0 at the low end (empty-handed, NOT
    // worked out), MINE_ROLL_MAX at the high end, the mean at mid.
    expect(MINE_ROLL_MIN).toBe(0);
    expect(MINE_ROLL_MAX).toBe(12);
    const low = mineRoll(state, 400, 1, seqRand([0]));
    expect(low.units).toBe(0);
    expect(low.depleted).toBe(false);
    const high = mineRoll(state, 400, 1, seqRand([0.999999]));
    expect(high.units).toBe(MINE_ROLL_MAX);
    const mid = mineRoll(state, 400, 1, seqRand([0.5]));
    expect(mid.units).toBe(6); // floor(0.5 × 13)
    // The state climbs per yielding job: the chunk counts, units, value.
    expect(high.state.chunksMined).toBe(1);
    expect(high.state.unitsMined).toBe(MINE_ROLL_MAX);
    expect(high.state.valueRemaining).toBe(MINE_VALUE_CAP - MINE_ROLL_MAX * 400);
    expect(high.depleted).toBe(false);
    // The original state is not mutated — the view keys the rock's state.
    expect(state.chunksMined).toBe(0);
    // An empty-handed job leaves the state standing (no climb, no yield).
    const empty = mineRoll(state, 400, 1, seqRand([0]));
    expect(empty.units).toBe(0);
    expect(empty.state).toBe(state);
    expect(empty.depleted).toBe(false);
    // A zero crew reads at minimum one (the captain).
    const zero = mineRoll(state, 400, 0, seqRand([0.999999]));
    expect(zero.units).toBe(MINE_ROLL_MAX);
  });

  it('the crew effectiveness halves every 49 members — the 50th adds ~50% of the first', () => {
    // The owner's anchor: "more than 50 crew makes the 50th crew member only
    // add 50% or so of what a new crew member did compared to having just
    // 1 crew."
    expect(MINE_CREW_HALF_LIFE).toBe(49);
    expect(mineCrewEffectiveness(1)).toBe(1);
    expect(mineCrewEffectiveness(50)).toBeCloseTo(0.5, 9);
    expect(mineCrewEffectiveness(99)).toBeCloseTo(0.25, 9);
    // The effectiveness sum converges — the total yield rises asymptotically
    // instead of with the crew count (~71 members' worth at mean roll 6).
    let sum = 0;
    for (let i = 1; i <= 1000; i += 1) sum += mineCrewEffectiveness(i);
    expect(sum).toBeGreaterThan(50);
    expect(sum).toBeLessThan(72);
    // Two members at the high die: 12 + floor(12 × eff(2)).
    const two = mineRoll(initMineState(), 400, 2,
      seqRand([0.999999, 0.999999]));
    expect(two.units).toBe(MINE_ROLL_MAX + Math.floor(12 * mineCrewEffectiveness(2)));
  });

  it('the climb escalates each job ×1.2 + 1 s per chunk mined, after crew scaling', () => {
    const base = jobSeconds('scavenge', 3, 360);
    // The first chunk (n=0) is the crew-scaled hardness base, un-climbed.
    expect(mineJobSeconds(360, 3, 0)).toBeCloseTo(base, 6);
    // Each chunk mined: ×1.2 and +1 s — a big crew cannot divide it away.
    expect(mineJobSeconds(360, 3, 1)).toBeCloseTo(base * MINE_CLIMB_FACTOR + MINE_CLIMB_STEP_SECONDS, 6);
    expect(mineJobSeconds(360, 3, 5))
      .toBeCloseTo(base * Math.pow(MINE_CLIMB_FACTOR, 5) + 5 * MINE_CLIMB_STEP_SECONDS, 6);
    // Monotone — the more mined, the dearer the next job.
    expect(mineJobSeconds(360, 3, 2)).toBeGreaterThan(mineJobSeconds(360, 3, 1));
    // The floor holds on the first job even at a huge crew (the logical minimum).
    expect(mineJobSeconds(360, 300, 0)).toBeGreaterThanOrEqual(SCAVENGE_MIN_SECONDS);
  });

  it('the yield caps at the deposit left, and the rock depletes', () => {
    // Yottrite at 200,000/unit: the 400k cap allows exactly 2 units — even
    // the highest dice at 3 crew (12 × (1 + eff(2) + eff(3)) = 35) cap at
    // 2 and deplete the rock in one job.
    const state = initMineState();
    const win = mineRoll(state, 200_000, 3, seqRand([0.999]));
    expect(win.units).toBe(2);
    expect(win.depleted).toBe(true);
    expect(win.state.valueRemaining).toBe(0);
    // A depleted rock yields nothing more, however high the dice.
    const again = mineRoll(win.state, 200_000, 3, seqRand([0.999]));
    expect(again.units).toBe(0);
    expect(again.depleted).toBe(true);
  });

  it('a mineral worth more than the value left reads worked out', () => {
    // 150 credits left, a 400/unit mineral: no whole unit is affordable.
    const state: MineState = { chunksMined: 0, unitsMined: 0, valueRemaining: 150 };
    const roll = mineRoll(state, 400, 3, seqRand([0.0]));
    expect(roll.units).toBe(0);
    expect(roll.depleted).toBe(true);
  });

  it('the spent rock and the worthless mineral both read worked out', () => {
    // A spent rock reads worked out, however the draw lands.
    const spent: MineState = { chunksMined: 3, unitsMined: 36, valueRemaining: 0 };
    const spentRoll = mineRoll(spent, 400, 3, seqRand([0.999]));
    expect(spentRoll.units).toBe(0);
    expect(spentRoll.depleted).toBe(true);
    // A mineral worth nothing yields nothing — the rock reads worked out.
    const worthless = mineRoll(initMineState(), 0, 3, seqRand([0.0]));
    expect(worthless.units).toBe(0);
    expect(worthless.depleted).toBe(true);
  });

  it('the 50-silicon target: a 3-crew vessel reaches ~50 in a couple of quick jobs', () => {
    // The owner's target holds under the dice model: 3 crew at the mid roll
    // (6 each) sum to floor(6 × (1 + eff(2) + eff(3))) = 17/job → ~50
    // silicon in three jobs; the climb keeps those jobs quick (the hardness
    // base is small).
    let state: MineState = initMineState();
    let totalSeconds = 0;
    let jobs = 0;
    while (state.unitsMined < 50 && jobs < 4) {
      totalSeconds += mineJobSeconds(360, 3, state.chunksMined);
      state = mineRoll(state, 400, 3, seqRand([0.5])).state; // 17/job at mid
      jobs += 1;
    }
    expect(state.unitsMined).toBeGreaterThanOrEqual(50); // ~50 silicon
    expect(jobs).toBeLessThanOrEqual(3);                  // "a couple of quick jobs"
    expect(totalSeconds).toBeLessThan(60);                 // "relatively easily"
  });

  // The boarding lockout is withdrawn (SPEC-0034 REQ-0034.1): landing on a
  // rock is instantaneous — the panel's actions work the moment it opens.
  // The board gate itself stands (canBoardAsteroid, pinned above); the old
  // five-seconds pin is gone with the constant.
});

describe('the unmaintained shields while mining (SPEC-0034 REQ-0034.2)', () => {
  // The owner's 2026-12-11 rule: "when mining my ship should have its
  // shields drop to about 50% slowly, as they are not maintained."
  it('the floor is half the maximum and the full-to-floor time is flagged', () => {
    expect(MINE_SHIELD_FLOOR_FRACTION).toBe(0.5);
    expect(MINE_SHIELD_DECAY_SECONDS).toBe(30);
  });

  it('the per-step rate spans the full-to-floor drop over the seconds', () => {
    // Half the maximum over 30 s at 60 steps/s.
    expect(mineShieldDecayPerStep(1000)).toBeCloseTo(500 / (30 * 60), 9);
    // A ship with no shield maximum decays nothing.
    expect(mineShieldDecayPerStep(0)).toBe(0);
  });

  it('full shields decay to the floor over the seconds and stop there', () => {
    let shields = 1000;
    for (let i = 0; i < 30 * 60; i += 1) shields = stepMineShieldDecay(shields, 1000);
    expect(shields).toBeCloseTo(500, 6);
    // One more step does not push below the floor.
    expect(stepMineShieldDecay(shields, 1000)).toBeCloseTo(500, 6);
  });

  it('the first step drops exactly one step\'s worth, not a jump to the floor', () => {
    // Fix seed (the PR #78 mutation gate): the clamp's Math.min mutant
    // jumped straight to the floor — the full-to-floor run ends there
    // either way, so the first step's value is the observable that tells
    // the two apart.
    expect(stepMineShieldDecay(1000, 1000)).toBeCloseTo(1000 - 500 / (30 * 60), 9);
  });

  it('a ship at or below the floor does not decay further', () => {
    expect(stepMineShieldDecay(400, 1000)).toBe(400);
    expect(stepMineShieldDecay(500, 1000)).toBe(500);
  });

  it('a ship with no shield maximum does not decay', () => {
    expect(stepMineShieldDecay(0, 0)).toBe(0);
  });
});

describe('the repair application (REQ-0030.9)', () => {
  it('one component restores a tenth of the maximum, capped', () => {
    expect(REPAIR_PART_HULL_FRACTION).toBe(0.10);
    const r = applyRepairPart(400, 800);
    expect(r.hull).toBeCloseTo(480, 6);
    expect(r.repaired).toBeCloseTo(80, 6);
    expect(r.consumed).toBe(true);
    // At 750/800 the tenth caps at the maximum.
    const capped = applyRepairPart(750, 800);
    expect(capped.hull).toBe(800);
    expect(capped.consumed).toBe(true);
  });

  it('a full hull consumes nothing', () => {
    const r = applyRepairPart(800, 800);
    expect(r.consumed).toBe(false);
    expect(r.repaired).toBe(0);
    expect(r.hull).toBe(800);
    // And a ship without a maximum cannot be repaired by it.
    const zero = applyRepairPart(0, 0);
    expect(zero.consumed).toBe(false);
  });
});

describe('the depletion fragments (REQ-0030.2)', () => {
  it('three fragments spawn at the depletion point, inside the bands', () => {
    const frags = spawnDebrisFragments('asteroid/copper/spin', 10, -5, seqRand([0.25, 0.5, 0.75, 0, 0.5, 0.25, 0.5, 0.9, 0.1]));
    expect(frags).toHaveLength(DEBRIS_COUNT);
    for (const f of frags) {
      expect(f.sprite).toBe('asteroid/copper/spin');
      expect(f.x).toBe(10);
      expect(f.y).toBe(-5);
      expect(f.scale).toBeGreaterThanOrEqual(0.3);
      expect(f.scale).toBeLessThanOrEqual(0.5);
      const speed = Math.hypot(f.vx, f.vy) * STEPS_PER_SECOND;
      expect(speed).toBeGreaterThanOrEqual(40 - 1e-9);
      expect(speed).toBeLessThanOrEqual(90 + 1e-9);
      expect(f.lifetimeSteps).toBeGreaterThanOrEqual(150);
      expect(f.lifetimeSteps).toBeLessThanOrEqual(240);
    }
  });

  it('the fragments drift, age and leave at their lifetime', () => {
    const frags = spawnDebrisFragments('asteroid/copper/spin', 0, 0, seqRand([0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5]));
    const started = frags.map(f => ({ x: f.x, y: f.y }));
    let living = stepDebrisFragments(frags);
    expect(living).toHaveLength(DEBRIS_COUNT);
    expect(living[0].x).not.toBe(started[0].x);
    expect(living[0].ageSteps).toBe(1);
    // Run past the longest lifetime: nothing is left.
    for (let i = 0; i < 240; ++i) living = stepDebrisFragments(living);
    expect(living).toHaveLength(0);
  });

  // The mutation gate's fix seeds for the drift band: the bands read as a
  // linear interpolation of the draw (a direction-only pin cannot see a
  // mutated angle, a magnitude-only pin cannot see a mutated component).
  it('the drift reads the bands exactly — angle, speed and lifetime', () => {
    // Fragment 0 draws angle 0.125 (π/4 — both components equal), speed 0.5
    // (the band's middle: 40 + 0.5 × 50 = 65 u/s) and lifetime 0.5 (the
    // band's middle: 150 + 0.5 × 90 = 195 steps).
    const frags = spawnDebrisFragments('asteroid/copper/spin', 0, 0,
      seqRand([0.125, 0.5, 0.5, 0.5, 0.25, 0.75, 0.1, 0.9, 0.3]));
    const f = frags[0];
    const speed = 65 / STEPS_PER_SECOND;
    const comp = Math.SQRT1_2 * speed; // π/4 splits the speed equally
    expect(f.vx).toBeCloseTo(comp, 9);
    expect(f.vy).toBeCloseTo(comp, 9);
    expect(f.lifetimeSteps).toBe(195);
    // One step drifts by exactly the per-step velocity — the sign included
    // (a flipped += reads as a change too, in the wrong direction).
    const living = stepDebrisFragments([f]);
    expect(living).toHaveLength(1);
    expect(living[0].x).toBeCloseTo(comp, 9);
    expect(living[0].y).toBeCloseTo(comp, 9);
  });

  it('a fragment leaves at its lifetime, not a step later', () => {
    // The expiry reads strictly: at ageSteps === lifetimeSteps the fragment
    // is gone (the boundary is the only place `<` and `<=` differ).
    const frag: DebrisFragment = {
      sprite: 'asteroid/copper/spin', x: 0, y: 0, vx: 1, vy: 0,
      ageSteps: 0, lifetimeSteps: 2, scale: 0.4,
    };
    let living = stepDebrisFragments([frag]);
    expect(living).toHaveLength(1); // age 1 < 2 — still drifting
    living = stepDebrisFragments(living);
    expect(living).toHaveLength(0); // age 2 === 2 — gone
  });
});