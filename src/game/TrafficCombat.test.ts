import { describe, it, expect } from 'vitest';
import {
  AIM_TOLERANCE_DEG,
  RANGE_FACTOR,
  angleDelta,
  attackMoveInput,
  facingToward,
  leadPoint,
  noCombatState,
  pickCombatTarget,
  stepTrafficCombatAI,
  turnToward,
  type CombatantView,
} from './TrafficCombat';
import { createFlightState, type FlightState, type ShipPhysics } from './FlightSim';

// The traffic combat AI is a port of the reference's attack behavior
// (AI.cpp: AI::Attack / MoveToAttack / TurnToward, the firing gates), adapted
// to this milestone's facing-based firing. These tests hold the ported pieces
// at behavior level: who gets shot at, when the ship steers, when it fires.

const PLAYER = 'Escort';
const PIRATE = 'Pirate';
const MERCHANT = 'Merchant';

const isEnemy = (a: string, b: string): boolean =>
  (a === PIRATE && b === PLAYER) || (a === PLAYER && b === PIRATE);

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

function view(over: Partial<CombatantView> & { id: string }): CombatantView {
  return {
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    radius: 16,
    government: MERCHANT,
    dead: false,
    ...over,
  };
}

function selfAt(x: number, y: number, facing: number, government = PIRATE) {
  const state: FlightState = createFlightState(x, y, facing);
  return { id: 'self', government, state, physics: physics() };
}

describe('turnToward (the reference AI::TurnToward)', () => {
  it('holds still inside the precision dead zone', () => {
    expect(turnToward(0, 0)).toBe(0);
    // 0.9999 dot ≈ 0.81° — inside counts as aimed.
    expect(turnToward(0, 0.5)).toBe(0);
  });

  it('turns toward the aim with the right sign, wrapped across ±180', () => {
    expect(turnToward(0, 90)).toBe(1);
    expect(turnToward(0, -90)).toBe(-1);
    // 170 → -170 the short way is +20°, so turn right.
    expect(turnToward(170, -170)).toBe(1);
    expect(turnToward(-170, 170)).toBe(-1);
  });
});

describe('angleDelta / facingToward', () => {
  it('wraps the difference to (-180, 180]', () => {
    expect(angleDelta(350, 10)).toBe(20);
    expect(angleDelta(10, 350)).toBe(-20);
    expect(angleDelta(-180, 180)).toBe(0);
  });

  it('maps world directions to the flight sim facing convention (0 = up)', () => {
    expect(facingToward(0, 0, 0, -10)).toBeCloseTo(0);
    expect(facingToward(0, 0, 10, 0)).toBeCloseTo(90);
    expect(facingToward(0, 0, 0, 10)).toBeCloseTo(180);
  });
});

describe('pickCombatTarget (the reference enemy gather)', () => {
  const self = { id: 'self', government: PIRATE, x: 0, y: 0 };

  it('picks the nearest enemy within the reach band', () => {
    const candidates = [
      view({ id: 'far', x: 900, y: 0, government: PLAYER }),
      view({ id: 'near', x: 300, y: 0, government: PLAYER }),
      view({ id: 'mid', x: 600, y: 0, government: PLAYER }),
    ];
    expect(pickCombatTarget(self, 1000, candidates, isEnemy)).toBe('near');
  });

  it('ignores friendlies, the ship itself and the dead', () => {
    const candidates = [
      view({ id: 'shop', x: 100, y: 0, government: MERCHANT }),
      view({ id: 'self', x: 50, y: 0, government: PIRATE }),
      view({ id: 'wreck', x: 200, y: 0, government: PLAYER, dead: true }),
    ];
    expect(pickCombatTarget(self, 1000, candidates, isEnemy)).toBeNull();
  });

  it('leaves enemies outside 1.5× the weapon range alone', () => {
    const candidates = [view({ id: 'out', x: 400, y: 0, government: PLAYER })];
    expect(pickCombatTarget(self, 100, candidates, isEnemy)).toBeNull();
    expect(pickCombatTarget(self, 300, candidates, isEnemy)).toBe('out');
    expect(RANGE_FACTOR).toBe(1.5);
  });
});

describe('attackMoveInput (the reference MoveToAttack)', () => {
  const target = view({ id: 't', x: 0, y: -1000, government: PLAYER });

  it('thrusts when it faces the target and far enough not to overshoot', () => {
    // Facing 0 = up, straight at the target; the turning-radius diameter for
    // this physics is 200+ so 1000 is far.
    const state = createFlightState(0, 0, 0);
    const input = attackMoveInput(state, physics(), target, 0);
    expect(input.thrust).toBe(true);
    expect(input.reverse).toBe(false);
  });

  it('does not thrust when already inside the turning radius', () => {
    const state = createFlightState(0, -50, 0);
    const close = view({ id: 't', x: 0, y: -60, government: PLAYER });
    const input = attackMoveInput(state, physics(), close, 0);
    expect(input.thrust).toBe(false);
  });

  it('uses reverse thrusters when the target is behind', () => {
    const state = createFlightState(0, 0, 0);
    const behind = view({ id: 't', x: 0, y: 1000, government: PLAYER });
    const input = attackMoveInput(state, physics(), behind, 180);
    expect(input.reverse).toBe(true);
    expect(input.thrust).toBe(false);
  });

  it('keeps thrusting when moving away but facing the target', () => {
    // Inside the turning radius (no thrust on the first clause) but sliding
    // backwards while facing the target: the reference's second clause thrusts.
    const state = createFlightState(0, 0, 0);
    state.vy = 300; // sliding down (away), target above
    const close = view({ id: 't', x: 0, y: -100, government: PLAYER });
    const input = attackMoveInput(state, physics(), close, 0);
    expect(input.thrust).toBe(true);
  });

  it('turns toward the aim in the movement command', () => {
    const state = createFlightState(0, 0, 90);
    const side = view({ id: 't', x: 1000, y: 0, government: PLAYER });
    const input = attackMoveInput(state, physics(), side, 90);
    expect(input.turn).toBe(0); // already aimed
    const turned = attackMoveInput(state, physics(), side, 0);
    expect(turned.turn).toBe(-1);
  });
});

describe('leadPoint', () => {
  it('holds still on a stationary target', () => {
    const t = view({ id: 't', x: 500, y: 0 });
    const lead = leadPoint(0, 0, t, 300);
    expect(lead.x).toBeCloseTo(500);
    expect(lead.y).toBeCloseTo(0);
  });

  it('leads a moving target along its velocity', () => {
    const t = view({ id: 't', x: 300, y: 0, vx: 60, vy: 0 });
    const lead = leadPoint(0, 0, t, 300);
    // flight time ≈ 1 step → the lead is one velocity-length ahead.
    expect(lead.x).toBeGreaterThan(300);
    expect(lead.x).toBeCloseTo(360);
  });
});

describe('stepTrafficCombatAI', () => {
  it('idles when the system holds no enemy in reach', () => {
    const self = selfAt(0, 0, 0);
    const state = noCombatState();
    state.maxRange = 1000;
    const world = { candidates: [view({ id: 'shop', x: 100, y: 0, government: MERCHANT })], isEnemy };
    expect(stepTrafficCombatAI(self, state, world)).toBeNull();
    expect(state.targetId).toBeNull();
    expect(state.aimOk).toBe(false);
  });

  it('acquires the enemy, steers at it and gates fire on aim and reach', () => {
    const self = selfAt(0, 0, 0);
    const state = noCombatState();
    state.maxRange = 1000;
    state.projectileSpeed = 300;
    const enemy = view({ id: 'pirate-hunter', x: 0, y: -500, government: PLAYER });
    const world = { candidates: [enemy], isEnemy };
    const target = stepTrafficCombatAI(self, state, world);
    expect(target?.id).toBe('pirate-hunter');
    expect(state.targetId).toBe('pirate-hunter');
    // Facing 0, target straight up: aimed and in reach.
    expect(state.aimOk).toBe(true);
    expect(state.input.thrust).toBe(true);
  });

  it('will not fire with the aim off-target or out of reach', () => {
    const self = selfAt(0, 0, 120); // facing well off the enemy
    const state = noCombatState();
    state.maxRange = 1000;
    state.projectileSpeed = 300;
    const enemy = view({ id: 'e', x: 0, y: -500, government: PLAYER });
    const world = { candidates: [enemy], isEnemy };
    stepTrafficCombatAI(self, state, world);
    expect(state.aimOk).toBe(false);

    const far = view({ id: 'e2', x: 0, y: -5000, government: PLAYER });
    const state2 = noCombatState();
    state2.maxRange = 1000;
    state2.projectileSpeed = 300;
    stepTrafficCombatAI(selfAt(0, 0, 0), state2, { candidates: [far], isEnemy });
    expect(state2.aimOk).toBe(false);
    expect(AIM_TOLERANCE_DEG).toBe(10);
  });

  it('keeps its target across the retarget interval and drops a dead one', () => {
    const self = selfAt(0, 0, 0);
    const state = noCombatState();
    state.maxRange = 1000;
    const enemy = view({ id: 'e', x: 0, y: -500, government: PLAYER });
    const other = view({ id: 'e2', x: 10, y: -500, government: PLAYER });
    let world = { candidates: [enemy, other], isEnemy };
    stepTrafficCombatAI(self, state, world);
    expect(state.targetId).toBe('e');
    // Within the interval the pick stands even though another enemy is closer.
    world = { candidates: [enemy, other], isEnemy };
    stepTrafficCombatAI(self, state, world);
    expect(state.targetId).toBe('e');
    // A dead target is dropped at once.
    world = { candidates: [view({ ...enemy, dead: true }), other], isEnemy };
    stepTrafficCombatAI(self, state, world);
    expect(state.targetId).toBe('e2');
  });
});