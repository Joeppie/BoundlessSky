// The target-lock assist's pure logic (issue #61 / SPEC-0025): the band and
// the range states, the hold-station margin rule, the close steering and the
// two entry points. The view's wiring (the engagement gates, the Approach
// autopilot, the readout, the indicators) rides e2e/target-lock.spec.ts;
// these tests hold the commands at behavior level, the way ShipOrders.test.ts
// holds the orders.
//
// Conventions (the flight sim's): 0 degrees is up, clockwise positive; screen
// coordinates are y-down, so a target "ahead" of a ship facing 0 sits at
// negative y.
import { describe, it, expect } from 'vitest';
import {
  ASSIST_CHASE_LIMIT,
  ASSIST_HOLD_FLOOR,
  ASSIST_MARGIN_STEPS,
  type LockKind,
  type LockRangeState,
  type LockStatus,
  type TargetLockView,
  approachLockInput,
  closeOnLock,
  holdStationInput,
  lockAimDeg,
  lockBand,
  lockStatus,
  targetLockAssistInput,
} from './TargetLock';
import {
  createFlightState,
  degreesToSteps,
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

// One lock view: a ship (the kind only labels it) at (x, y) with the given
// velocity; the gone latch as stated.
function lock(
  x: number,
  y: number,
  over: { vx?: number; vy?: number; gone?: boolean; kind?: 'ship' | 'asteroid' } = {},
): TargetLockView {
  return {
    kind: over.kind ?? 'ship',
    x,
    y,
    vx: over.vx ?? 0,
    vy: over.vy ?? 0,
    gone: over.gone ?? false,
    name: 'Test Lock',
  };
}

// A ship at the origin; the facing in degrees (0 = up).
function ship(facingDeg = 0, vx = 0, vy = 0): FlightState {
  const state = createFlightState(0, 0, facingDeg);
  state.vx = vx;
  state.vy = vy;
  state.speed = Math.hypot(vx, vy);
  return state;
}

describe('the constants (the owner\'s decisions, issue #61)', () => {
  it('the chase bound is the reference\'s short-range engage distance', () => {
    // AI.cpp:1613-1618 — the 4000 band.
    expect(ASSIST_CHASE_LIMIT).toBe(4000);
  });

  it('the hold margin is 1.5 seconds at the reference\'s 60 steps per second', () => {
    expect(ASSIST_MARGIN_STEPS).toBe(90);
  });

  it('the hold floor sits well outside the ship radius', () => {
    // SHIP_RADIUS is 16 in the flight view; the floor is combat personal
    // space, not a collision model.
    expect(ASSIST_HOLD_FLOOR).toBeGreaterThan(16);
  });
});

describe('lockBand (REQ-0025.2)', () => {
  it('is 1.5× the longest weapon range — the reference\'s reach band', () => {
    expect(lockBand(500)).toBeCloseTo(750);
  });

  it('reads zero unarmed — every distance is out of range', () => {
    expect(lockBand(0)).toBe(0);
  });
});

describe('lockStatus (REQ-0025.2, REQ-0025.6)', () => {
  const band = 750; // maxRange 500.

  it('reads none without a lock, and none for a gone lock', () => {
    expect(lockStatus(ship(), null, 500).state).toBe<LockRangeState>('none');
    expect(lockStatus(ship(), lock(0, -100, { gone: true }), 500).state).toBe('none');
  });

  it('reads in range inside the band', () => {
    const status: LockStatus = lockStatus(ship(), lock(0, -700), 500);
    expect(status.state).toBe('in-range');
    expect(status.dist).toBeCloseTo(700);
    expect(status.band).toBe(band);
  });

  it('reads out of range outside the band but within the chase bound', () => {
    expect(lockStatus(ship(), lock(0, -1000), 500).state).toBe('out-of-range');
    // The bound's edge reads out of range, not out of reach.
    expect(lockStatus(ship(), lock(0, -4000), 500).state).toBe('out-of-range');
  });

  it('reads out of reach beyond the bound', () => {
    expect(lockStatus(ship(), lock(0, -4001), 500).state).toBe('out-of-reach');
  });

  it('reads an unarmed ship out of range at any distance', () => {
    expect(lockStatus(ship(), lock(0, -10), 0).state).toBe('out-of-range');
  });
});

describe('the lock view (REQ-0025.1)', () => {
  it('carries the kind — a ship lock or an asteroid lock', () => {
    // The view reads the kind: the ship lock takes precedence and carries
    // the order buttons; the asteroid lock (the owner: "this also goes for
    // asteroids") shows the readout alone.
    const shipLock: LockKind = lock(0, -300).kind;
    const rockLock: LockKind = lock(0, -300, { kind: 'asteroid' }).kind;
    expect(shipLock).toBe('ship');
    expect(rockLock).toBe('asteroid');
  });
});

describe('holdStationInput (REQ-0025.5)', () => {
  // The aim straight ahead: the lead of a target directly ahead with any
  // lateral-free velocity reads 0 degrees.
  const aimAhead = 0;

  it('thrusts when the gap is projected to leave the band within the margin', () => {
    // Ahead at 700 (band 750), the lock moves away at 10/step: the gap
    // exits the band in (750-700)/10 = 5 steps — within the 90-step margin.
    const input = holdStationInput(ship(), physics(), lock(0, -700, { vy: -10 }), 750, aimAhead);
    expect(input.thrust).toBe(true);
    expect(input.reverse).toBe(false);
  });

  it('coasts when the exit projection is beyond the margin', () => {
    // The same gap, a 0.5/step drift: (750-700)/0.5 = 100 steps > 90.
    const input = holdStationInput(ship(), physics(), lock(0, -700, { vy: -0.5 }), 750, aimAhead);
    expect(input.thrust).toBe(false);
  });

  it('coasts at matched velocities (the gap neither grows nor shrinks)', () => {
    // Both move up at 5/step: sep = 0 — the owner's "match it speed".
    const input = holdStationInput(ship(0, 0, -5), physics(), lock(0, -700, { vy: -5 }), 750, aimAhead);
    expect(input.thrust).toBe(false);
    expect(input.reverse).toBe(false);
  });

  it('reverses when the gap is projected to fall below the floor within the margin', () => {
    // Ahead at 300, closing at 10/step: the floor (150) is (300-150)/10 = 15
    // steps off — within the margin.
    const input = holdStationInput(ship(0, 0, -10), physics(), lock(0, -300), 750, aimAhead);
    expect(input.reverse).toBe(true);
    expect(input.thrust).toBe(false);
  });

  it('coasts at the floor projection when the hull has no reverse thrusters', () => {
    const hull = physics({ reverseThrust: 0, reverseAcceleration: 0 });
    const input = holdStationInput(ship(0, 0, -10), hull, lock(0, -300), 750, aimAhead);
    expect(input.reverse).toBe(false);
    expect(input.thrust).toBe(false);
  });

  it('turns without thrusting when the lock is behind', () => {
    // Facing down (180), the lock ahead-up at 700 drifting away: the margin
    // says thrust, but the facing guard withholds it — the turn owns the
    // step.
    const input = holdStationInput(ship(180), physics(), lock(0, -700, { vy: -10 }), 750, aimAhead);
    expect(input.thrust).toBe(false);
    expect(input.turn).not.toBe(0);
  });

  it('turns toward the aim', () => {
    // The lock sits to the right (east) of a ship facing up: the aim leans
    // right, the turn commands right.
    const input = holdStationInput(ship(0), physics(), lock(300, 0), 750, 90);
    expect(input.turn).toBeGreaterThan(0);
  });
});

describe('closeOnLock / lockAimDeg (REQ-0025.4)', () => {
  it('aims at the lead point of a moving target', () => {
    const state = ship();
    // The target 300 ahead drifting east at 60; a 300-speed projectile
    // covers the 300 in one step, so the lead sits 60 east — the aim leans
    // right by atan(60/300).
    const aim = lockAimDeg(state, lock(0, -300, { vx: 60 }), 300);
    expect(aim).toBeCloseTo((Math.atan2(60, 300) * 180) / Math.PI);
  });

  it('aims straight at a stationary target ahead', () => {
    expect(lockAimDeg(ship(), lock(0, -300), 300)).toBeCloseTo(0);
  });

  it('thrusts toward a stationary target ahead, far enough not to overshoot', () => {
    // dist 300 > the turning diameter floor (200): the MoveToAttack rule
    // thrusts.
    const input = closeOnLock(ship(), physics(), lock(0, -300), 300);
    expect(input.thrust).toBe(true);
  });
});

describe('targetLockAssistInput (REQ-0025.3-6)', () => {
  it('commands nothing beyond the chase bound — the ship coasts', () => {
    const input = targetLockAssistInput(ship(), physics(), lock(0, -5000), 500, 300);
    expect(input.thrust).toBe(false);
    expect(input.reverse).toBe(false);
    expect(input.turn).toBe(0);
  });

  it('closes outside the band but within the bound', () => {
    // 1000 out, band 750: the close steering thrusts toward the target.
    const input = targetLockAssistInput(ship(), physics(), lock(0, -1000), 500, 300);
    expect(input.thrust).toBe(true);
  });

  it('holds station inside the band', () => {
    // 700 out (band 750), the lock drifting away at 10/step: the margin
    // rule thrusts.
    const input = targetLockAssistInput(ship(), physics(), lock(0, -700, { vy: -10 }), 500, 300);
    expect(input.thrust).toBe(true);
  });
});

describe('approachLockInput (REQ-0025.8)', () => {
  it('closes without the chase bound', () => {
    // 6000 out — beyond the assist's bound; Approach is the way in.
    const input = approachLockInput(ship(), physics(), lock(0, -6000), 500, 300);
    expect(input.thrust).toBe(true);
  });

  it('holds station inside the band', () => {
    const input = approachLockInput(ship(), physics(), lock(0, -700, { vy: -10 }), 500, 300);
    expect(input.thrust).toBe(true);
    const coast = approachLockInput(ship(0, 0, -5), physics(), lock(0, -700, { vy: -5 }), 500, 300);
    expect(coast.thrust).toBe(false);
  });

  it('closes to the lock when unarmed (a zero band reads as always closing)', () => {
    const input = approachLockInput(ship(), physics(), lock(0, -300), 0, 300);
    expect(input.thrust).toBe(true);
  });
});

describe('the angle round-trip the hold reads (quantized facing)', () => {
  it('the facing the sim carries reads back through stepsToDegrees', () => {
    const state = createFlightState(0, 0, 45);
    expect(stepsToDegrees(degreesToSteps(45))).toBeCloseTo(45);
  });
});