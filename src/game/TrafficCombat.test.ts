import { describe, it, expect } from 'vitest';
import {
  AIM_TOLERANCE_DEG,
  RANGE_FACTOR,
  RETREAT_HEALTH,
  SHORT_RANGE_ENGAGE_DISTANCE,
  angleDelta,
  attackMoveInput,
  facingToward,
  healthFraction,
  leadPoint,
  noCombatState,
  pickCombatTarget,
  shouldFlee,
  stepTrafficCombatAI,
  turnToward,
  type CombatantView,
} from './TrafficCombat';
import { Personality } from './Personality';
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
// --- wave 4A: the personality-driven target choice (AI::FindTarget,
// AI.cpp:1554-1727) and the retreat decision (AI::ShouldFlee, AI.cpp:
// 350-370 + :918-957). The reference citations live inline. ---

const persona = (...traits: string[]) => new Personality(traits);

describe('shouldFlee (AI.cpp:350-370)', () => {
  it('the fleeing personality always flees; the staying never does', () => {
    expect(shouldFlee({ personality: persona('fleeing'), healthFraction: 1 })).toBe(true);
    expect(shouldFlee({ personality: persona('staying'), healthFraction: 0 })).toBe(false);
    // Staying reads second — a fleeing+staying ship flees (:354-358).
    expect(shouldFlee({ personality: persona('fleeing', 'staying'), healthFraction: 1 })).toBe(true);
  });

  it('a non-daring ship flees below the retreat health; a coward from twice as far out', () => {
    expect(RETREAT_HEALTH).toBe(0.25);
    expect(shouldFlee({ personality: persona(), healthFraction: 0.24 })).toBe(true);
    expect(shouldFlee({ personality: persona(), healthFraction: 0.25 })).toBe(false);
    // The coward's +.25 (:360).
    expect(shouldFlee({ personality: persona('coward'), healthFraction: 0.4 })).toBe(true);
    expect(shouldFlee({ personality: persona('coward'), healthFraction: 0.5 })).toBe(false);
    expect(shouldFlee({ personality: persona(), healthFraction: 0.4 })).toBe(false);
  });

  it('the daring never flee on health', () => {
    expect(shouldFlee({ personality: persona('daring'), healthFraction: 0.01 })).toBe(false);
  });

  it('the getaway flees with a full hold and no parent', () => {
    // Cargo().Free() == 0 && !GetParent() (:367).
    expect(shouldFlee({ personality: persona('getaway'), healthFraction: 1, holdFree: 0, hasParent: false })).toBe(true);
    expect(shouldFlee({ personality: persona('getaway'), healthFraction: 1, holdFree: 0, hasParent: true })).toBe(false);
    expect(shouldFlee({ personality: persona('getaway'), healthFraction: 1, holdFree: 5, hasParent: false })).toBe(false);
  });
});

describe('healthFraction (Entity.cpp:195-206)', () => {
  it('pools the hull above the minimum over the shields+divisor', () => {
    // Full health: spareHull/hullDivisor = 90/90, pooled = 140/140.
    expect(healthFraction(100, 100, 50, 50, 10)).toBeCloseTo(1);
    // Half hull, no shields: min(45/90, 45/140) — the pooled arm is lower.
    expect(healthFraction(55, 100, 0, 50, 10)).toBeCloseTo(45 / 140);
    // At the minimum-hull threshold: zero.
    expect(healthFraction(10, 100, 0, 50, 10)).toBe(0);
    // Shield-heavy: the pooled arm caps it below 1.
    expect(healthFraction(100, 100, 25, 50, 10)).toBeCloseTo(115 / 140);
  });

  it('the degenerate guards read zero', () => {
    // hullDivisor <= 0 (the hull is all minimum) or divisor <= 0.
    expect(healthFraction(100, 100, 0, 0, 100)).toBe(0);
    expect(healthFraction(0, 0, 0, 0, 0)).toBe(0);
  });
});

describe('pickCombatTarget with a personality (AI::FindTarget, AI.cpp:1554-1727)', () => {
  const self = { id: 'self', government: PIRATE, x: 0, y: 0 };
  const foe = (id: string, x: number, over: Partial<CombatantView> = {}): CombatantView =>
    view({ id, x, y: 0, government: PLAYER, ...over });

  it('a pacifist never attacks (:1559 — FindNonHostileTarget has no scan model)', () => {
    const candidates = [foe('e', 300)];
    expect(pickCombatTarget(self, 1000, candidates, isEnemy, { personality: persona('pacifist') })).toBeNull();
  });

  it('the engagement band: hunting is system-wide, long weapons 1.5×, else 4000 (:1616-1618)', () => {
    expect(SHORT_RANGE_ENGAGE_DISTANCE).toBe(4000);
    // maxRange 500 → the legacy reach would be 750; the band is what reads.
    const far = foe('far', 3500);
    expect(pickCombatTarget(self, 500, [far], isEnemy, { personality: persona('hunting') })).toBe('far');
    expect(pickCombatTarget(self, 500, [far], isEnemy, { personality: persona() })).toBeNull();
    // Every weapon out-ranging 1000: the band is maxRange × 1.5 = 3000.
    const near = foe('near', 1800); // 1800 + 1000 health = 2800 < 3000
    const mid = foe('mid', 2200); // 3200 > 3000
    expect(pickCombatTarget(self, 2000, [near], isEnemy, { personality: persona(), minRange: 1500 })).toBe('near');
    expect(pickCombatTarget(self, 2000, [mid], isEnemy, { personality: persona(), minRange: 1500 })).toBeNull();
  });

  it('the nemesis takes the player\'s fleet first, then only it (:1633-1637, :1699-1703)', () => {
    const candidates = [
      foe('civilian', 300), // no player/escort flag
      foe('escort', 2000, { escort: true }),
      foe('player', 2500, { player: true }),
    ];
    // The nemesis ship: the close civilian is considered first (no nemesis
    // found yet), then the escort overrides it — and the civilian is never
    // reconsidered once hasNemesis stands.
    expect(pickCombatTarget(self, 1000, candidates, isEnemy, { personality: persona('nemesis') })).toBe('escort');
    // The control: no nemesis filter — the nearest wins.
    expect(pickCombatTarget(self, 1000, candidates, isEnemy, { personality: persona() })).toBe('civilian');
  });

  it('the merciful let fleeing ships go (:1657-1659)', () => {
    const fleeing = foe('run', 300, { fleeing: true });
    const live = foe('stay', 2000);
    expect(pickCombatTarget(self, 1000, [fleeing], isEnemy, { personality: persona('merciful') })).toBeNull();
    expect(pickCombatTarget(self, 1000, [fleeing, live], isEnemy, { personality: persona('merciful') })).toBe('stay');
    // The control: a non-merciful ship takes the fleeing one.
    expect(pickCombatTarget(self, 1000, [fleeing], isEnemy, { personality: persona() })).toBe('run');
  });

  it('disables ships never target the disabled — even the old target (:1661-1665)', () => {
    const wreck = foe('wreck', 300, { disabled: true });
    // Hunting band (Infinity) isolates the skip from the range modifiers.
    expect(pickCombatTarget(self, 1000, [wreck], isEnemy, { personality: persona('hunting', 'disables') })).toBeNull();
    // The old-target exception arm: a non-disables ship keeps a disabled old
    // target under the hunting band (the clause's foe != oldTarget arm).
    expect(pickCombatTarget(self, 1000, [wreck], isEnemy,
      { personality: persona('hunting'), oldTargetId: 'wreck' })).toBe('wreck');
  });

  it('plunders prefer live targets but still take wrecks; non-plunderers avoid them (:1682-1694)', () => {
    const wreck = foe('wreck', 900, { disabled: true });
    const live = foe('live', 2000);
    // A plunderer with free cargo in a non-carriable hull (AI.cpp:1620):
    // wreck 900 + 2000·(2−1) + 1000 health = 3900; live 2000 − 2000 + 1000
    // = 1000 — the live target wins, the wreck stands down.
    const plunderer = { personality: persona('plunders'), holdFree: 10, carriable: false };
    expect(pickCombatTarget(self, 1000, [wreck, live], isEnemy, plunderer)).toBe('live');
    // Alone, the wreck is still taken (3900 < the 4000 band).
    expect(pickCombatTarget(self, 1000, [wreck], isEnemy, plunderer)).toBe('wreck');
    // Without the free cargo the plunder arm closes: the wreck reads as
    // non-plunderable (+5000, :1683).
    expect(pickCombatTarget(self, 1000, [wreck], isEnemy,
      { personality: persona('plunders'), holdFree: 0 })).toBeNull();
    // A carriable hull cannot plunder (CanBeCarried, :1620).
    expect(pickCombatTarget(self, 1000, [wreck], isEnemy,
      { personality: persona('plunders'), holdFree: 10, carriable: true })).toBeNull();
    // The control: a non-plunderer avoids the wreck even when it is close
    // (500 + 5000 + 1000 = 6500 > the band); the live target reads
    // 2800 + 1000 = 3800 < 4000.
    expect(pickCombatTarget(self, 1000, [foe('close-wreck', 500, { disabled: true }), foe('live2', 2800)], isEnemy,
      { personality: persona() })).toBe('live2');
  });

  it('unarmed targets are deprioritized, especially for non-plunderers (:1695)', () => {
    const armed = foe('armed', 2900); // 2900 + 1000 health = 3900 < the band
    const unarmed = foe('unarmed', 2000, { armed: false }); // 2000 + 2000 + 1000 = 5000
    expect(pickCombatTarget(self, 1000, [armed, unarmed], isEnemy, { personality: persona() })).toBe('armed');
    // A plunderer's unarmed penalty is half ((1 + !Planders)'s factor,
    // :1695) — the unarmed target at 2500 reads 2500 + 1000 + 1000 = 4500
    // against the armed one's 3000 − 2000 (the plunder live-preference) +
    // 1000 = 2000.
    expect(pickCombatTarget(self, 1000, [foe('a2', 3000), foe('u2', 2500, { armed: false })], isEnemy,
      { personality: persona('plunders'), holdFree: 10 })).toBe('a2');
  });

  it('nearly dead ships draw focus (:1698)', () => {
    const dying = foe('dying', 3200, { health: 0.2 }); // 3200 + 100 = 3300
    const healthy = foe('healthy', 3000); // 3000 + 1000 = 4000
    expect(pickCombatTarget(self, 1000, [healthy, dying], isEnemy, { personality: persona() })).toBe('dying');
  });

  it('the old target is preferred when nearby (:1634-1636)', () => {
    const old = foe('old', 3000); // with preference: 3000 − 500 + 1000 = 3500
    const fresh = foe('fresh', 2800); // 3800
    expect(pickCombatTarget(self, 1000, [old, fresh], isEnemy,
      { personality: persona(), oldTargetId: 'old' })).toBe('old');
    // Without the preference the fresh target wins (3800 < 4000; the old
    // reads 4000, not < the band).
    expect(pickCombatTarget(self, 1000, [old, fresh], isEnemy, { personality: persona() })).toBe('fresh');
  });

  it('the range estimates a second from now (:1630-1632)', () => {
    // A holds still at 1600; B slides away from 1000 at 5/step — a second
    // from now B is at 1300, A still at 1600: B wins despite the closer raw
    // distance reading backwards.
    const a = foe('a', 1600);
    const b = foe('b', 1000, { vx: 5 });
    expect(pickCombatTarget(self, 1000, [a, b], isEnemy, { personality: persona() })).toBe('b');
  });
});

describe('stepTrafficCombatAI with a personality (AI.cpp:897-901, :1596-1605, :1718-1723, :918-957)', () => {
  function aiSelf(traits: string[] = [], over: Partial<import('./TrafficCombat').CombatantSelf> = {}) {
    const state = createFlightState(0, 0, 0);
    return {
      id: 'self',
      government: PIRATE,
      state,
      physics: physics(),
      personality: persona(...traits),
      ...over,
    };
  }
  function aiState(maxRange = 1000) {
    const state = noCombatState();
    state.maxRange = maxRange;
    state.projectileSpeed = 300;
    return state;
  }
  const at = (id: string, x: number, y: number, over: Partial<CombatantView> = {}): CombatantView =>
    view({ id, x, y, government: PLAYER, ...over });

  it('a disables ship lets go of a disabled target and re-picks (:899-900)', () => {
    const self = aiSelf(['disables']);
    const state = aiState();
    const wreck = at('wreck', 0, -500, { disabled: true });
    const live = at('live', 300, -500);
    const target = stepTrafficCombatAI(self, state, { candidates: [wreck, live], isEnemy });
    expect(target?.id).toBe('live');
    // Alone, the disabled target is let go (null).
    const alone = aiState();
    expect(stepTrafficCombatAI(aiSelf(['disables']), alone, { candidates: [wreck], isEnemy })).toBeNull();
    expect(alone.targetId).toBeNull();
  });

  it('a merciful ship lets go of a fleeing target (:901)', () => {
    const runner = at('run', 0, -500, { fleeing: true });
    const live = at('live', 300, -500);
    const state = aiState();
    const target = stepTrafficCombatAI(aiSelf(['merciful']), state, { candidates: [runner, live], isEnemy });
    expect(target?.id).toBe('live');
  });

  it('a timid ship drops a disabled old target too far to bother with (:1598-1600)', () => {
    // Hunting band isolates the drop from the range modifiers: the timid
    // ship's preference resets, the wreck skips (no old-target exception),
    // the pick is null.
    const wreck = at('wreck', 0, -1500, { disabled: true });
    const timid = aiState();
    timid.targetId = 'wreck';
    expect(stepTrafficCombatAI(aiSelf(['timid', 'hunting']), timid, { candidates: [wreck], isEnemy })).toBeNull();
    expect(timid.targetId).toBeNull();
    // The control: a non-timid hunting ship keeps the disabled old target
    // (the clause's foe != oldTarget arm spares it).
    const bold = aiState();
    bold.targetId = 'wreck';
    expect(stepTrafficCombatAI(aiSelf(['hunting']), bold, { candidates: [wreck], isEnemy })?.id).toBe('wreck');
  });

  it('a vindictive ship keeps its old target when nothing in range turns up (:1718-1723)', () => {
    const far = at('far', 0, -5000); // outside the 4000 band
    const state = aiState();
    state.targetId = 'far';
    expect(stepTrafficCombatAI(aiSelf(['vindictive']), state, { candidates: [far], isEnemy })?.id).toBe('far');
    // The control: without the trait the target drops.
    const calm = aiState();
    calm.targetId = 'far';
    expect(stepTrafficCombatAI(aiSelf(), calm, { candidates: [far], isEnemy })).toBeNull();
    expect(calm.targetId).toBeNull();
  });

  it('the disables+vindictive quirk: the keep arm reinstates the dropped wreck (:899 + :1718)', () => {
    // The drop rule fires (disabled + disables), the pick skips the wreck
    // (disables clause), and the vindictive keep re-reads the ship's target
    // — the reference (:1718-1723) hands it straight back.
    const wreck = at('wreck', 0, -500, { disabled: true });
    const state = aiState();
    state.targetId = 'wreck';
    expect(stepTrafficCombatAI(aiSelf(['disables', 'vindictive']), state, { candidates: [wreck], isEnemy })?.id)
      .toBe('wreck');
  });

  describe('the flee decision (AI.cpp:918-957)', () => {
    const enemy = at('e', 0, -500);
    const fleeCtx = (over: Partial<import('./TrafficCombat').FleeContext> = {}) => ({
      healthFraction: 1,
      holdFree: 5,
      hasParent: false,
      parentIsEnemy: false,
      jumps: 1,
      linksAvailable: true,
      hasJumpDrive: true,
      inhabitedPlanet: false,
      ...over,
    });

    it('a badly damaged coward drops the target and flees by jump', () => {
      const state = aiState();
      const self = aiSelf(['coward']);
      const target = stepTrafficCombatAI(self, state, {
        candidates: [enemy],
        isEnemy,
        flee: fleeCtx({ healthFraction: 0.3 }),
      });
      expect(target).toBeNull();
      expect(state.targetId).toBeNull();
      expect(state.fleeing).toBe(true);
    });

    it('with nowhere to flee it keeps fighting (:946-948)', () => {
      const state = aiState();
      const target = stepTrafficCombatAI(aiSelf(['coward']), state, {
        candidates: [enemy],
        isEnemy,
        flee: fleeCtx({ healthFraction: 0.3, jumps: 0, linksAvailable: false, hasJumpDrive: false }),
      });
      expect(target?.id).toBe('e');
      expect(state.fleeing).toBe(false);
    });

    it('a landable inhabited planet is an exit too (:931-937)', () => {
      const state = aiState();
      const target = stepTrafficCombatAI(aiSelf(['coward']), state, {
        candidates: [enemy],
        isEnemy,
        flee: fleeCtx({ healthFraction: 0.3, jumps: 0, linksAvailable: false, hasJumpDrive: false, inhabitedPlanet: true }),
      });
      expect(target).toBeNull();
      expect(state.fleeing).toBe(true);
    });

    it('the daring and the staying stand their ground', () => {
      const bold = aiState();
      expect(stepTrafficCombatAI(aiSelf(['daring']), bold, {
        candidates: [enemy], isEnemy, flee: fleeCtx({ healthFraction: 0.01 }),
      })?.id).toBe('e');
      const stay = aiState();
      expect(stepTrafficCombatAI(aiSelf(['staying']), stay, {
        candidates: [enemy], isEnemy, flee: fleeCtx({ healthFraction: 0.01 }),
      })?.id).toBe('e');
    });

    it('the fleeing token flees at full health; a disabled target is not fled from', () => {
      const runner = aiState();
      expect(stepTrafficCombatAI(aiSelf(['fleeing']), runner, {
        candidates: [enemy], isEnemy, flee: fleeCtx(),
      })).toBeNull();
      expect(runner.fleeing).toBe(true);
      // The reference will not flee from a ship it has disabled (:922's
      // !target->IsDisabled()): the standing disabled target fails the
      // flee block's gate — the ship keeps it and fights. (The target is
      // the ship's standing one — no re-pick due — as the reference's
      // :897-901 drop rules leave an ordinary ship's disabled target.)
      const wreckState = aiState();
      wreckState.targetId = 'w';
      wreckState.retargetIn = 30;
      expect(stepTrafficCombatAI(aiSelf(['fleeing']), wreckState, {
        candidates: [at('w', 0, -500, { disabled: true })], isEnemy, flee: fleeCtx(),
      })?.id).toBe('w');
      expect(wreckState.fleeing).toBe(false);
    });

    it('a hostile parent blocks the flee (:930)', () => {
      const state = aiState();
      const target = stepTrafficCombatAI(aiSelf(['fleeing']), state, {
        candidates: [enemy],
        isEnemy,
        flee: fleeCtx({ hasParent: true, parentIsEnemy: true }),
      });
      expect(target?.id).toBe('e');
      expect(state.fleeing).toBe(false);
    });

    it('the flag clears the step it does not fire, and the getaway hold arm reads', () => {
      // A fleeing ship's next step (no target left): the flag clears.
      const state = aiState();
      stepTrafficCombatAI(aiSelf(['fleeing']), state, { candidates: [enemy], isEnemy, flee: fleeCtx() });
      expect(state.fleeing).toBe(true);
      state.retargetIn = 30;
      // No enemy in reach any more: the flee block needs a target — the flag
      // clears (the reference's :956-957).
      stepTrafficCombatAI(aiSelf(['fleeing']), state, { candidates: [], isEnemy, flee: fleeCtx() });
      expect(state.fleeing).toBe(false);
      // The getaway: a full hold with no parent flees at full health.
      const getaway = aiState();
      expect(stepTrafficCombatAI(aiSelf(['getaway']), getaway, {
        candidates: [enemy], isEnemy, flee: fleeCtx({ holdFree: 0 }),
      })).toBeNull();
      expect(getaway.fleeing).toBe(true);
    });
  });
});
