// The asteroid interactions' pure mechanics (SPEC-0030, issue #71) — the
// job timing and the crew assignment, the board gate and the dispatch
// decision, the composition reads and the scavenge pick, the repair
// application, the interruption rules and the depletion fragments. The
// view's DOM wiring (the panel, the HUD action) is for the owner's eyes
// and the e2e's key leg, as FlightScreen.test.ts's header states.
import { describe, expect, it } from 'vitest';
import {
  ASTEROID_BOARD_RADIUS,
  BOARD_CLOSING_SPEED,
  DEBRIS_COUNT,
  REPAIR_COMPONENT_SECONDS,
  REPAIR_PART_HULL_FRACTION,
  SCAVENGE_AMOUNT,
  SCAVENGE_CHANCE,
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
  jobTotalSteps,
  mineralFamily,
  pickScavengeMineral,
  rollScavenge,
  similarInSystemMinerals,
  spawnDebrisFragments,
  startAsteroidJob,
  stepAsteroidJob,
  stepDebrisFragments,
  tetherDelta,
} from './AsteroidOps';
import { createFlightState, makeShipPhysics, stepFlight, NO_INPUT } from './FlightSim';
import type { PhysicsInputs } from './FlightSim';
import type { MinableInfo, MinablePayload } from '../data/MinablesData';
import type { AsteroidFamily, AsteroidJobKind, BoardDecision, DebrisFragment } from './AsteroidOps';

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
  it('the repair job is the owner\'s minute and the mine job the small time', () => {
    expect(REPAIR_COMPONENT_SECONDS).toBe(60);
    expect(jobTotalSteps('repair')).toBe(60 * STEPS_PER_SECOND);
    expect(SCAVENGE_SECONDS).toBe(10);
    expect(jobTotalSteps('scavenge')).toBe(10 * STEPS_PER_SECOND);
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
    const bound = BOARD_CLOSING_SPEED / STEPS_PER_SECOND + 2 * jitter + 1e-9;
    let prevDist = Math.hypot(rock.x - state.x, rock.y - state.y);
    let maxClosing = 0;
    let steps = 0;
    let arrived = false;
    for (; steps < 60 * 40; steps += 1) {
      rock.x += rock.vx;
      rock.y += rock.vy;
      stepFlight(state, boardApproachSteer(state, physics, rock, BOARD_CLOSING_SPEED), physics);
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
      stepFlight(state, boardApproachSteer(state, physics, rock, BOARD_CLOSING_SPEED), physics);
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
    // The desired velocity: the rock's plus the closing component (1 u/step)
    // toward the rock at +x — (3, 0). The ship already flies it.
    const state = createFlightState(0, 0, 90);
    state.vx = 3;
    state.vy = 0;
    state.speed = 3;
    expect(boardApproachSteer(state, physics, rock, BOARD_CLOSING_SPEED)).toEqual(NO_INPUT);
  });

  it('turns toward the velocity error, and reverses when it lies behind', () => {
    const rock = { x: 100, y: 0, vx: 0, vy: 0 };
    // Facing 270° — away from the error (the rock at +x reads 90°).
    const away = createFlightState(0, 0, 270);
    const withReverse = makeShipPhysics({ ...SHUTTLE_INPUTS, reverseThrust: 5 });
    const reversed = boardApproachSteer(away, withReverse, rock, BOARD_CLOSING_SPEED);
    // The error lies behind (facingDot −1) and the hull has reverse
    // thrusters — the attack rule's reverse arm, shape included.
    expect(reversed.reverse).toBe(true);
    expect(reversed.thrust).toBe(false);
    expect(reversed.stop).toBe(false);
    // Without them the ship turns toward the error instead.
    const plain = boardApproachSteer(away, makeShipPhysics(SHUTTLE_INPUTS), rock, BOARD_CLOSING_SPEED);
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
    const input = boardApproachSteer(lateral, physics, { x: 100, y: 0, vx: 0, vy: 0 }, BOARD_CLOSING_SPEED);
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
    const input = boardApproachSteer(ahead, physics, { x: 0, y: -100, vx: 0, vy: -2 }, BOARD_CLOSING_SPEED);
    expect(input.thrust).toBe(true);
    expect(input.reverse).toBe(false);
    expect(input.stop).toBe(false);
    // Within a step of the match the ship coasts — thrusting would
    // overshoot the error (the overshoot guard's coast arm).
    const nearly = createFlightState(0, 0, 90);
    // The rock at +x, still: the desired velocity is (1, 0); the ship
    // already flies (0.95, 0) — err 0.05, inside one step of thrust.
    nearly.vx = 0.95;
    nearly.speed = 0.95;
    const coast = boardApproachSteer(nearly, physics, { x: 100, y: 0, vx: 0, vy: 0 }, BOARD_CLOSING_SPEED);
    expect(coast.thrust).toBe(false);
  });

  it('the ship at the rock reads no input — the view\'s backstop guard', () => {
    const physics = makeShipPhysics(SHUTTLE_INPUTS);
    const state = createFlightState(50, 50, 0);
    // dist 0: the view opens the panel on arrival before steering, so the
    // guard is the backstop — an emptied return would read as a corrupted
    // facing downstream (stepFlight turns on the undefined).
    expect(boardApproachSteer(state, physics, { x: 50, y: 50, vx: 1, vy: 0 }, BOARD_CLOSING_SPEED))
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
    expect(boardApproachSteer(state, physics, rock, BOARD_CLOSING_SPEED)).not.toEqual(NO_INPUT);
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

describe('the repair application (REQ-0030.9)', () => {
  it('one component restores a quarter of the maximum, capped', () => {
    expect(REPAIR_PART_HULL_FRACTION).toBe(0.25);
    const r = applyRepairPart(400, 800);
    expect(r.hull).toBeCloseTo(600, 6);
    expect(r.repaired).toBeCloseTo(200, 6);
    expect(r.consumed).toBe(true);
    // At 700/800 the quarter caps at the maximum.
    const capped = applyRepairPart(700, 800);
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