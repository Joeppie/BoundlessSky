// The ship orders' pure logic (issue #26 / SPEC-0018): the CanBoard reduction,
// the attack orders' pursuit and fire gate, the hold, the board approach's
// gates and docking maneuver, the friendly repair formula and the status
// readout's strings. The view's wiring (the buttons, the engage gates, the
// fire integration) rides e2e/ship-orders.spec.ts; these tests hold the
// maneuvers at behavior level, the way TrafficCombat.test.ts holds the
// traffic AI.
import { describe, it, expect } from 'vitest';
import {
  BOARD_APPROACH_RADIUS,
  BOARD_APPROACH_SLOW,
  BOARD_CLOSE_DISTANCE,
  BOARD_CLOSE_REL_SPEED,
  BOARD_LOCK_DISTANCE,
  type BoardGate,
  type DockStep,
  type OrderAim,
  type OrderStep,
  type OrderTarget,
  type RepairResult,
  type ShipOrder,
  type ShipOrderKind,
  type ShipOrderPhase,
  attackOrderAim,
  attackOrderStep,
  boardDockStep,
  boardGate,
  canBoardTarget,
  initialOrderPhase,
  orderFireGate,
  orderStatusText,
  repairFriendlyTarget,
} from './ShipOrders';
import {
  createFlightState,
  stepsToDegrees,
  type FlightState,
  type ShipPhysics,
} from './FlightSim';

function physics(over: Partial<ShipPhysics> = {}): ShipPhysics {
  return {
    mass: 200,
    accelerationMult: 1,
    thrust: 100,
    reverseThrust: 60,
    turn: 80,
    drag: 1,
    dragForce: 0.5,
    acceleration: 2,
    reverseAcceleration: 1,
    turnRate: 3,
    maxVelocity: 200,
    maxReverseVelocity: 100,
    ...over,
  };
}

// One order target: a flight state at (x, y) with the given facing, the
// disabled/dead latches as stated.
function target(
  x: number,
  y: number,
  over: { disabled?: boolean; dead?: boolean; facingDeg?: number; vx?: number; vy?: number } = {},
): OrderTarget {
  const state = createFlightState(x, y, over.facingDeg ?? 0);
  state.vx = over.vx ?? 0;
  state.vy = over.vy ?? 0;
  state.speed = Math.hypot(state.vx, state.vy);
  return { state, dead: over.dead ?? false, disabled: over.disabled ?? false };
}

describe('canBoardTarget (the reference CanBoard, AI.cpp:95-105, reduced)', () => {
  it('boards a living disabled target', () => {
    expect(canBoardTarget(target(0, 0, { disabled: true }))).toBe(true);
  });

  it('refuses a target that is not disabled', () => {
    // The stranded arm (NeedsFuel || NeedsEnergy) has no model — no
    // fuel/energy model here — so "not disabled" refuses (SPEC-0018).
    expect(canBoardTarget(target(0, 0))).toBe(false);
  });

  it('refuses a destroyed target', () => {
    expect(canBoardTarget(target(0, 0, { dead: true, disabled: true }))).toBe(false);
  });
});

describe('initialOrderPhase', () => {
  it('engages Board into the approach', () => {
    const kind: ShipOrderKind = 'board';
    const phase: ShipOrderPhase = initialOrderPhase(kind, target(0, 0));
    expect(phase).toBe('close');
  });

  it('engages Incapacitate on an already-disabled target into the hold', () => {
    expect(initialOrderPhase('incapacitate', target(0, 0, { disabled: true }))).toBe('hold');
    expect(initialOrderPhase('incapacitate', target(0, 0))).toBe('attack');
  });

  it('engages Destroy into the pursuit even on a disabled target (the finish-off arm, AI.cpp:608-612)', () => {
    expect(initialOrderPhase('destroy', target(0, 0))).toBe('attack');
    expect(initialOrderPhase('destroy', target(0, 0, { disabled: true }))).toBe('attack');
  });
});

describe('attackOrderAim / attackOrderStep (the pursuit, via the traffic attack AI)', () => {
  it('aims straight at a stationary target ahead', () => {
    const state = createFlightState(0, 0, 0);
    const t = target(0, -300);
    const aim: OrderAim = attackOrderAim(state, t, 300);
    expect(aim.aimDeg).toBeCloseTo(0);
    expect(aim.dist).toBeCloseTo(300);
  });

  it('leads a moving target (the intercept estimate)', () => {
    const state = createFlightState(0, 0, 0);
    // The target drifts east at 60; a 300-speed projectile covers the 300 in
    // one step, so the lead point sits 60 east of it — the aim leans right.
    const t = target(0, -300, { vx: 60 });
    const aim = attackOrderAim(state, t, 300);
    expect(aim.aimDeg).toBeGreaterThan(0);
    expect(aim.aimDeg).toBeCloseTo((Math.atan2(60, 300) * 180) / Math.PI);
  });

  it('thrusts at a far target and coaxes the turn toward the aim', () => {
    const state = createFlightState(0, 0, 0);
    const step: OrderStep = attackOrderStep(state, physics(), target(0, -1000), 300);
    expect(step.input.thrust).toBe(true);
    expect(step.input.turn).toBe(0);
  });

  it('reverses when the target is behind and the hull has reverse thrusters', () => {
    const state = createFlightState(0, 0, 0);
    const step = attackOrderStep(state, physics(), target(0, 1000), 300);
    expect(step.input.reverse).toBe(true);
    expect(step.input.thrust).toBe(false);
    expect(step.input.turn).toBe(1);
  });

  it('does not thrust inside the turning radius', () => {
    const state = createFlightState(0, -50, 0);
    const step = attackOrderStep(state, physics(), target(0, -60), 300);
    expect(step.input.thrust).toBe(false);
  });
});

describe('orderFireGate (the facing-based aim stand-in)', () => {
  it('opens when aimed inside the tolerance and inside the reach band', () => {
    expect(orderFireGate(0, 0, 400, 300)).toBe(true);
    // The tolerance boundary (AIM_TOLERANCE_DEG) and the reach boundary
    // (RANGE_FACTOR × maxRange) both count.
    expect(orderFireGate(0, 10, 400, 300)).toBe(true);
    expect(orderFireGate(0, 0, 450, 300)).toBe(true);
  });

  it('stays closed outside the tolerance or the reach', () => {
    expect(orderFireGate(0, 11, 400, 300)).toBe(false);
    expect(orderFireGate(0, 0, 451, 300)).toBe(false);
  });
});

describe('the board gates (Ship.cpp:5662, :5690; AI.cpp:2054)', () => {
  it('anchors the reference distances and speeds', () => {
    expect(BOARD_CLOSE_DISTANCE).toBe(50);
    expect(BOARD_CLOSE_REL_SPEED).toBe(1);
    expect(BOARD_LOCK_DISTANCE).toBe(10);
    expect(BOARD_APPROACH_RADIUS).toBe(40);
    expect(BOARD_APPROACH_SLOW).toBe(0.8);
  });

  it('closes inside 50 at a relative speed under 1', () => {
    const state = createFlightState(0, 0, 0);
    const gate: BoardGate = boardGate(state, createFlightState(0, -40, 0));
    expect(gate.dist).toBeCloseTo(40);
    expect(gate.relSpeed).toBeCloseTo(0);
    expect(gate.closed).toBe(true);
  });

  it('reads the RELATIVE speed, not the absolute one', () => {
    // Both ships slide east at 5: the relative speed is 0, the gate closes.
    const state = createFlightState(0, 0, 0);
    state.vx = 5;
    const other = createFlightState(0, -30, 0);
    other.vx = 5;
    expect(boardGate(state, other).closed).toBe(true);
    // Ours stops while the target keeps sliding: the relative speed is the
    // target's, and the gate stays open.
    const drifting = createFlightState(0, -30, 0);
    drifting.vx = 2;
    const stopped = createFlightState(0, 0, 0);
    expect(boardGate(stopped, drifting).closed).toBe(false);
  });

  it('stays open beyond 50', () => {
    const state = createFlightState(0, 0, 0);
    expect(boardGate(state, createFlightState(0, -60, 0)).closed).toBe(false);
  });
});

describe('boardDockStep (the reference docking maneuver, Ship.cpp:5666-5698)', () => {
  const TURN_RATE = 3;

  it('closes at 0.5/step and initiates inside 10 once parallel', () => {
    // The target 40 north, both hulls parallel (facing north) and still: the
    // turn cancels at parallel, the position nudge closes, and the initiation
    // fires inside distance 10 at the relative speed under 1.
    const state = createFlightState(0, 0, 0);
    const other = createFlightState(0, -40, 0);
    let steps = 0;
    let dock: DockStep = { initiated: false, turned: 0 };
    while (!dock.initiated && steps < 200) {
      dock = boardDockStep(state, other, TURN_RATE);
      steps += 1;
    }
    expect(dock.initiated).toBe(true);
    expect(dock.turned).toBe(0);
    expect(steps).toBeLessThanOrEqual(100);
    const dist = Math.hypot(other.x - state.x, other.y - state.y);
    expect(dist).toBeLessThan(BOARD_LOCK_DISTANCE);
  });

  it('turns toward parallel with the target facing before it may initiate', () => {
    // The ship faces east, the target north, 8 units out (inside the lock
    // distance): the turn must run to parallel first — the initiation waits
    // for the aligned step (Ship.cpp:5690's !turn).
    const state = createFlightState(0, -8, 90);
    const other = createFlightState(0, 0, 0);
    let steps = 0;
    let dock: DockStep = { initiated: false, turned: 0 };
    while (!dock.initiated && steps < 200) {
      dock = boardDockStep(state, other, TURN_RATE);
      steps += 1;
    }
    expect(dock.initiated).toBe(true);
    // The turn ran: the facing converged on the target's (north).
    expect(Math.abs(stepsToDegrees(state.facing)) % 360).toBeLessThan(10);
    expect(steps).toBeGreaterThan(1);
  });

  it('matches the relative velocity at 0.1/step', () => {
    const state = createFlightState(0, -40, 0);
    const other = createFlightState(0, -80, 0);
    other.vx = 2;
    for (let i = 0; i < 10; i += 1) boardDockStep(state, other, TURN_RATE);
    // Ten steps of the 0.1 nudge toward the target's 2: roughly 1 reached,
    // give or take the zero-relative-velocity oscillation (Point::Unit's
    // (1, 0) at zero length).
    expect(state.vx).toBeGreaterThan(0.5);
    expect(state.vx).toBeLessThan(1.6);
  });

  it('does not produce NaN at contact (the zero-vector guard)', () => {
    const state = createFlightState(0, 0, 0);
    const other = createFlightState(0, 0, 0);
    const dock = boardDockStep(state, other, TURN_RATE);
    expect(Number.isFinite(state.x)).toBe(true);
    expect(Number.isFinite(state.vx)).toBe(true);
    // Both hulls at the same point, parallel and still: the initiation holds.
    expect(dock.initiated).toBe(true);
  });

  it('keeps the facing on the quantization grid', () => {
    const state = createFlightState(0, -40, 90);
    const other = createFlightState(0, 0, 0);
    for (let i = 0; i < 30; i += 1) boardDockStep(state, other, TURN_RATE);
    expect(state.facing).toBeGreaterThanOrEqual(0);
    expect(state.facing).toBeLessThan(0x10000);
    expect(Number.isInteger(state.facing)).toBe(true);
  });
});

describe('repairFriendlyTarget (the Ship::Board friendly arm, Ship.cpp:2424-2430)', () => {
  it('raises a disabled hull to minimumHull × 1.5', () => {
    const result: RepairResult = repairFriendlyTarget({
      hull: 10,
      maxHull: 600,
      minimumHull: 100,
      disabled: true,
    });
    expect(result.hull).toBe(150);
    expect(result.helped).toBe(true);
  });

  it('leaves a healthy hull untouched and reports no help', () => {
    const result = repairFriendlyTarget({
      hull: 400,
      maxHull: 600,
      minimumHull: 100,
      disabled: false,
    });
    expect(result.hull).toBe(400);
    expect(result.helped).toBe(false);
  });

  it('reports help on a disabled hull even when the hull does not move', () => {
    const result = repairFriendlyTarget({
      hull: 400,
      maxHull: 600,
      minimumHull: 100,
      disabled: true,
    });
    expect(result.hull).toBe(400);
    expect(result.helped).toBe(true);
  });

  it('clamps at the max hull', () => {
    const result = repairFriendlyTarget({
      hull: 590,
      maxHull: 600,
      minimumHull: 400,
      disabled: true,
    });
    // max(590, 400 × 1.5 = 600) = 600, clamped at MaxHull 600.
    expect(result.hull).toBe(600);
  });
});

describe('orderStatusText (REQ-0018.9)', () => {
  const t = target(0, 0);

  it('reads the destroy order', () => {
    const order: ShipOrder = { kind: 'destroy', phase: 'attack', target: t };
    expect(orderStatusText(order, 'Kestrel')).toBe('destroying Kestrel…');
  });

  it('reads the incapacitate order and its hold', () => {
    const attack: ShipOrder = { kind: 'incapacitate', phase: 'attack', target: t };
    const hold: ShipOrder = { kind: 'incapacitate', phase: 'hold', target: t };
    expect(orderStatusText(attack, 'Kestrel')).toBe('incapacitating Kestrel…');
    expect(orderStatusText(hold, 'Kestrel')).toBe('holding — Kestrel disabled');
  });

  it('reads the board order in both phases', () => {
    const close: ShipOrder = { kind: 'board', phase: 'close', target: t };
    const lock: ShipOrder = { kind: 'board', phase: 'lock', target: t };
    expect(orderStatusText(close, 'Kestrel')).toBe('boarding Kestrel…');
    expect(orderStatusText(lock, 'Kestrel')).toBe('boarding Kestrel…');
  });
});