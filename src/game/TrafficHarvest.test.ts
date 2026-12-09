// The traffic harvest behavior (parity wave 2, item 3) — src/game/Traffic.ts's
// stepMining / stepHarvestChase and the TrafficHold clamp, walked headless
// against the real data files (the Harvest/FleetCargo pattern: real data,
// fixed generators).
//
// The contract these tests hold (the reference citations live in
// src/game/Traffic.ts / src/game/Harvest.ts):
//   - the mining gates (AI.cpp:1067-1098): free cargo space >= 5, IsArmed,
//     the !target gate, the per-ship mining budget (npcMaxMiningTime = 3600
//     frames = 60 s, AI.cpp:781) and the concurrent-miner cap
//     (maxMinerCount = 9, AI.cpp:778);
//   - the flotsam chase (AI::DoHarvesting, AI.cpp:3368-3429 + AI::PickUp,
//     :3058-3085): the 1-in-10 acquisition roll, the 800/100/.9 candidate
//     gates, the rendezvous-time intercept budget (< 600 steps), the chase
//     steering and the collection transfer (Flotsam::TransferTo +
//     CargoHold::Add's clamp, CargoHold.cpp:523-537) into the ship's OWN
//     hold;
//   - the full chain at a real minable: the silicon depleted → the payload
//     drops → the boxes → the harvest ship's hold;
//   - the harvested record's write side (PlayerInfo::Harvest,
//     PlayerInfo.cpp:3655-3659) — the player's record, gated on a known
//     outfit and system.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import { parseMinables, parseHarvestOutfits } from '../data/MinablesData.ts';
import {
  createMinableStates,
  applyMinableHit,
  rollPayloadDrops,
  spawnFlotsam,
  stepFlotsam,
  createTrafficHold,
  trafficHoldFree,
  trafficHoldAdd,
  type FlotsamItem,
} from './Harvest.ts';
import {
  assembleTrafficShip,
  stepTraffic,
  MAX_MINERS,
  MINING_FREE_CARGO,
  MINING_DROP_RANGE,
  MINING_ACQUIRE_RANGE,
  FLOTSAM_CHECK_CHANCE,
  NPC_MAX_MINING_SECONDS,
  rendezvousTime,
  type TrafficShip,
  type TrafficStepContext,
} from './Traffic.ts';
import { degreesToSteps } from './FlightSim.ts';
import { parseShip, inheritFromBase, Ship } from './Ship.ts';
import { parseOutfit, type Outfit } from './Outfit.ts';
import type { InstalledOutfit } from './ShipInfo.ts';
import { ConditionsStore } from './ConditionsStore.ts';
import { PlayerInfo } from './PlayerInfo.ts';
import { PilotProfile } from './PilotProfile.ts';
import { StartConditions } from './StartConditions.ts';

const HARVESTING_FILE = 'endless-sky/data/harvesting.txt';
const SHIPS_FILE = 'endless-sky/data/human/ships.txt';
const VARIANTS_FILE = 'endless-sky/data/human/variants.txt';
const STARTS_FILE = 'endless-sky/data/starts.txt';

const MINABLES = parseMinables(parseData(readFileSync(HARVESTING_FILE, 'utf8')));
const OUTFITS = parseHarvestOutfits(parseData(readFileSync(HARVESTING_FILE, 'utf8')));
const SHIPS_ROOT = parseData(readFileSync(SHIPS_FILE, 'utf8'));
const VARIANTS_ROOT = parseData(readFileSync(VARIANTS_FILE, 'utf8'));

// Fixed generators — the codebase's deterministic-injection pattern.
const randAlways = (value: number) => () => value;

// The outfit catalog — the same files the traffic spawn's catalog loads
// (the FleetCargo/TrafficDisabled pattern): the Sparrow (Miner)'s default
// outfits resolve through it.
function loadCatalog(): Map<string, Outfit> {
  const catalog = new Map<string, Outfit>();
  for (const file of ['outfits.txt', 'weapons.txt', 'engines.txt', 'power.txt']) {
    const root = parseData(readFileSync(`endless-sky/data/human/${file}`, 'utf8'));
    for (const node of root.children) {
      if (node.tokenOr(0) !== 'outfit') continue;
      const outfit = parseOutfit(node);
      if (outfit.name && !catalog.has(outfit.name)) catalog.set(outfit.name, outfit);
    }
  }
  return catalog;
}
const CATALOG = loadCatalog();

// The Sparrow (Miner) — the Human Miners fleet's workhorse hull
// (human/fleets.txt:999-1024: government Merchant, personality
// "timid frugal mining harvests"; the variant is human/variants.txt:3208 —
// 2× Mining Laser over the Sparrow base, cargo space 15 inherited).
function sparrowMiner(): TrafficShip {
  const baseNode = SHIPS_ROOT.children.find(
    n => n.tokenOr(0) === 'ship' && n.tokenOr(1) === 'Sparrow',
  );
  const variantNode = VARIANTS_ROOT.children.find(
    n => n.tokenOr(0) === 'ship' && n.tokenOr(2) === 'Sparrow (Miner)',
  );
  if (!baseNode || !variantNode) throw new Error('Sparrow / Sparrow (Miner) not found');
  const model = parseShip(variantNode);
  model.name = variantNode.tokenOr(2) || model.name;
  inheritFromBase(model, parseShip(baseNode));
  const installed: InstalledOutfit[] = [];
  for (const entry of model.outfits) {
    const outfit = CATALOG.get(entry.name);
    if (outfit) installed.push({ outfit, count: entry.count });
  }
  // Facing 0 = up (0, -1) — the FlightSim clock convention.
  return assembleTrafficShip(
    model, installed, 'Merchant', ['mining', 'harvests'],
    0, 0, 0, 0, 0, 0, null,
  );
}

// A step context with no fleet tick (no spawns). The harvest default: the
// 1-in-10 acquisition roll (AI.cpp:3383-3384) always passes, the pickup
// bound is a fixed 30.
function harvestCtx(
  flotsam: FlotsamItem[],
  overrides: Partial<TrafficStepContext> = {},
): TrafficStepContext {
  return {
    planets: [],
    minables: [],
    center: { x: 0, y: 0 },
    exitRadius: 3000,
    tick: null,
    visuals: [],
    rand: randAlways(0.05),
    harvest: {
      flotsam,
      unitSizeOf: (outfit) => OUTFITS.get(outfit)?.mass ?? 0,
      pickupRadius: 30,
    },
    ...overrides,
  };
}

function freshPilot(): PlayerInfo {
  const root = parseData(readFileSync(STARTS_FILE, 'utf8'));
  const node = root.children.find(n => n.tokens[0] === 'start' && n.tokens[1] === 'default');
  if (!node) throw new Error('default scenario not found');
  const conditions = new ConditionsStore();
  const start = StartConditions.load(node, new ConditionsStore(), conditions);
  start.setState();
  const player = new PlayerInfo();
  player.new(start, new PilotProfile());
  player.setName('Elena', 'Voss');
  return player;
}

describe('the traffic hold clamp (CargoHold::Add, CargoHold.cpp:523-537)', () => {
  it('caps the units at the truncated free tonnage over the mass', () => {
    const hold = createTrafficHold(20);
    expect(trafficHoldFree(hold)).toBe(20);
    // 30 requested, 20 fit — floor(free / mass).
    expect(trafficHoldAdd(hold, 'Silicon', 30, 1)).toBe(20);
    expect(trafficHoldFree(hold)).toBe(0);
    expect(hold.cargo.get('Silicon')).toBe(20);
    // Nothing left to fit.
    expect(trafficHoldAdd(hold, 'Silicon', 5, 1)).toBe(0);
    // A mass-0 outfit is unclamped (the reference's Add skips the clamp).
    expect(trafficHoldAdd(hold, 'TestMass0', 100, 0)).toBe(100);
    expect(trafficHoldFree(hold)).toBe(0);
  });
});

describe('the mining gates (AI.cpp:1067-1098)', () => {
  // The mining view: armed (the hull carries mounts), not engaged.
  const miningView = { armed: () => true, engaged: () => false };
  // A minable up and slightly right — inside the 800 range and the ~45°
  // acquire cone of a ship facing up (AI.cpp:3333-3347).
  const minables = [{ x: 100, y: -700, index: 3 }];

  it('a fresh ship acquires and steers at the minable', () => {
    const miner = sparrowMiner();
    stepTraffic([miner], harvestCtx([], {
      minables,
      miningView,
    }));
    expect(miner.mineId).toBe(3);
  });

  it('the spent budget drops the target — npcMaxMiningTime, AI.cpp:781', () => {
    const miner = sparrowMiner();
    // The 60-second budget spent: the gate fails, the target drops, the ship
    // does not steer at the asteroid.
    miner.miningFrames = NPC_MAX_MINING_SECONDS;
    stepTraffic([miner], harvestCtx([], { minables, miningView }));
    expect(miner.mineId).toBe(-1);
    // A fresh ship under the same context does mine (the control).
    const fresh = sparrowMiner();
    stepTraffic([fresh], harvestCtx([], { minables, miningView }));
    expect(fresh.mineId).toBe(3);
  });

  it('a ship that should flee stops mining — the !shouldFlee gate, AI.cpp:1066', () => {
    // Wave 4A: the view's ShouldFlee reads (AI.cpp:350-370) gate mining the
    // way the engaged gate does — a badly damaged miner runs instead.
    const fleeing = { armed: () => true, engaged: () => false, shouldFlee: () => true };
    const miner = sparrowMiner();
    stepTraffic([miner], harvestCtx([], { minables, miningView: fleeing }));
    expect(miner.mineId).toBe(-1);
    // The budget does not spend either — the gate fails before the counters
    // run (the engaged gate's note).
    expect(miner.miningFrames).toBe(0);
    // The control: the same ship without the flee gate mines.
    const fresh = sparrowMiner();
    stepTraffic([fresh], harvestCtx([], { minables, miningView }));
    expect(fresh.mineId).toBe(3);
  });

  it('an engaged ship neither mines nor spends its budget (AI.cpp:1067)', () => {
    // The outer gate fails before the counters run: the combat-target gate
    // is checked first, so miningFrames stays at 0.
    const miner = sparrowMiner();
    stepTraffic([miner], harvestCtx([], {
      minables,
      miningView: { armed: () => true, engaged: () => true },
    }));
    expect(miner.mineId).toBe(-1);
    expect(miner.miningFrames).toBe(0);
  });

  it('the concurrent-miner cap: 9 mine, the 10th does not (AI.cpp:778)', () => {
    const miners: TrafficShip[] = [];
    for (let i = 0; i < MAX_MINERS + 1; i += 1) {
      const miner = sparrowMiner();
      miner.state.x = i * 50; // spread out; the gates are per-ship
      miners.push(miner);
    }
    stepTraffic(miners, harvestCtx([], { minables, miningView }));
    const mining = miners.filter(m => m.mineId === 3);
    expect(mining).toHaveLength(MAX_MINERS);
    // The counter increments for every candidate past the time gate — the
    // 10th ship passes it, hits the cap, and keeps its -1.
    expect(miners[MAX_MINERS].mineId).toBe(-1);
  });

  it('a full hold stops the mining — free cargo < 5, AI.cpp:1069', () => {
    const miner = sparrowMiner();
    // The Sparrow's 15-ton hold: fill it past the gate's 5-ton floor.
    trafficHoldAdd(miner.hold, 'Silicon', 15 - MINING_FREE_CARGO + 1, 1);
    expect(trafficHoldFree(miner.hold)).toBeLessThan(MINING_FREE_CARGO);
    stepTraffic([miner], harvestCtx([], { minables, miningView }));
    expect(miner.mineId).toBe(-1);
  });
});

describe('the harvest chase at a real minable (the full chain)', () => {
  it('the ship mines silicon into its own hold until the hold is full', () => {
    // The chain's first half (the player-side Harvest.test.ts chain, the
    // same arithmetic): a placed silicon minable, rand .5 → hull 360 + 40 =
    // 400; two Mining-Laser-scale hits (prospecting 1 each) deplete it.
    const [minable] = createMinableStates(
      [{ type: 'silicon', x: 0, y: -200 }], MINABLES, () => 0.5,
    );
    expect(minable!.hull).toBe(400);
    expect(applyMinableHit(minable!, 400, 1)).toBe(false);
    expect(applyMinableHit(minable!, 400, 1)).toBe(true);
    expect(minable!.prospecting).toBe(2);

    // The drop: rate = .25 + .75 / (1 + 5000/2) ≈ .2503; rand .2 < rate →
    // all 49 trials succeed → 50 units → 10 boxes of 5 (Flotsam.cpp:75-95).
    const drops = rollPayloadDrops(MINABLES.get('silicon')!.payloads, minable!.prospecting, randAlways(0.2));
    expect(drops).toEqual([{ outfit: 'Silicon', count: 50 }]);
    const flotsam = spawnFlotsam(drops, 0, -200, 0, 0, randAlways(0.2));
    expect(flotsam).toHaveLength(10);

    // The chase half: the harvest ship (the real fleet's hull and
    // personality) at the origin facing the belt. No miningView — the test
    // is the chase; the mining gates have their own block above.
    const ship = sparrowMiner();
    const ctx = harvestCtx(flotsam);
    // 10 seconds of steps — the boxes drift (stepFlotsam, the view's pass),
    // the ship intercepts (PickUp steering) and collects.
    for (let i = 0; i < 600; i += 1) {
      stepFlotsam(flotsam);
      stepTraffic([ship], ctx);
      if (ship.hold.used >= ship.hold.capacity) break;
    }
    // The Sparrow's 15-ton hold takes exactly 3 boxes of 5 (mass 1) —
    // the clamp leaves the rest adrift (the reference's traffic keeps its
    // ore when full and lands with it, Ship.cpp:5427-5456).
    expect(ship.hold.cargo.get('Silicon')).toBe(15);
    expect(ship.hold.used).toBe(15);
    expect(trafficHoldFree(ship.hold)).toBe(0);
    expect(flotsam.filter(b => b.dead)).toHaveLength(3);
    expect(flotsam.filter(b => !b.dead)).toHaveLength(7);
    // The hold-full state also stops any mining the ship might attempt.
    expect(ship.mineId).toBe(-1);
  });

  it('a box the hold cannot take is dropped as a target (CanPickUp, Ship.cpp:4424-4431)', () => {
    // One box, a hold with zero free space: the acquisition finds nothing
    // pickable, the ship never chases.
    const ship = sparrowMiner();
    trafficHoldAdd(ship.hold, 'Silicon', 15, 1);
    const box: FlotsamItem = {
      outfit: 'Silicon', count: 5, x: 0, y: -200, vx: 0, vy: 0,
      lifetime: 10000, fresh: true, dead: false,
    };
    const ctx = harvestCtx([box]);
    for (let i = 0; i < 60; i += 1) stepTraffic([ship], ctx);
    expect(box.dead).toBe(false);
    expect(box.count).toBe(5);
    expect(ship.flotsamTarget).toBe(null);
  });
});

describe('the harvested record (PlayerInfo::Harvest, PlayerInfo.cpp:3655-3659)', () => {
  it('records the (system, outfit) pair, gated on a known outfit and system', () => {
    const player = freshPilot();
    const system = player.systemName;
    expect(system).toBeTruthy();
    // The write: the pair lands in the system's set.
    player.recordHarvest('Silicon');
    expect(player.harvested.get(system)?.has('Silicon')).toBe(true);
    // Dedup — the record is a set.
    player.recordHarvest('Silicon');
    expect(player.harvested.get(system)!.size).toBe(1);
    // The gates (the reference's `type && system`): no system, no record.
    player.systemName = '';
    player.recordHarvest('Lead');
    expect(player.harvested.size).toBe(1);
    // An empty outfit name records nothing either.
    player.systemName = system;
    player.recordHarvest('');
    expect(player.harvested.get(system)!.size).toBe(1);
    // A second system is its own set.
    player.systemName = 'Otherplace';
    player.recordHarvest('Lead');
    expect(player.harvested.get('Otherplace')?.has('Lead')).toBe(true);
    expect(player.harvested.get(system)?.has('Lead')).toBe(false);
  });
});

// --- module mutation debt pins (owner decision 2026-12-09, PR #55) ---------
//
// The harvest-chase and mining-target arms the suite left unconstrained. The
// chase pins run on a pinned movement hull (below) so every steering number
// is exact; each test cites the reference behavior (or the port's stated
// guard) the mutant fakes. The equivalents the pins cannot reach are
// recorded in docs/feedback-log.md.

// Traffic.ts's STEP_SECONDS (not exported) — the seconds one step spends of
// the mining budget.
const STEP = 1 / 60;

// The pinned movement hull: max velocity 10, turn rate 4 deg/step,
// acceleration 2, drag force 0.2, cargo space 15 — the attributes the
// traffic tests' movement pins run on. The personality pair selects which
// behavior block runs (the chase needs "harvests", mining needs "mining").
function harvestUnit(
  personality: readonly string[],
  x = 0, y = 0, vx = 0, vy = 0, facingDeg = 0,
): TrafficShip {
  const model = new Ship();
  model.name = 'Harvest Unit';
  model.attributes = { thrust: 200, drag: 20, mass: 100, turn: 400, 'cargo space': 15 };
  return assembleTrafficShip(
    model, [], 'Republic', personality, x, y, vx, vy, facingDeg, 0, null,
  );
}

// A flotsam box (the FlotsamItem shape the chase reads) — Silicon ×5, mass 1
// against the hull's 15-ton hold.
function box(x: number, y: number, extra: Partial<FlotsamItem> = {}): FlotsamItem {
  return {
    outfit: 'Silicon', count: 5, x, y, vx: 0, vy: 0,
    lifetime: 10000, fresh: true, dead: false, ...extra,
  };
}

describe('rendezvousTime — the interception quadratic (AI.cpp:3402-3409, mutation debt pin, PR #55)', () => {
  it('the stationary target: the non-negative root at the closing speed', () => {
    // p = (100, 0), v = 0, vp = 10: a = -100, b = 0, c = 10000 — the roots
    // are -10 and +10; the >= gates pick the non-negative one: 10 s.
    expect(rendezvousTime(100, 0, 0, 0, 10)).toBe(10);
  });

  it('both roots non-negative: the smaller wins', () => {
    // p = (-100, 50), v = (12, 5), vp = 10: a = 69, b = -1900, c = 12500,
    // disc = 160000, root = 400 — the roots 2300/138 and 1500/138.
    expect(rendezvousTime(-100, 50, 12, 5, 10)).toBe(1500 / 138);
    // The interception invariant the chase reads: |p + v t| = vp t.
    const t = 1500 / 138;
    expect(Math.hypot(-100 + 12 * t, 50 + 5 * t)).toBeCloseTo(10 * t, 9);
  });

  it('a zero offset returns negative zero, not zero', () => {
    // p = 0: b = 0, c = 0, disc = 0 — min(0, -0) is -0 and the >= gates read
    // it as non-negative. Object.is pins the sign the min/max pick leaves.
    expect(Object.is(rendezvousTime(0, 0, 10, 0, 5), -0)).toBe(true);
  });

  it('both roots negative: no rendezvous', () => {
    // p = (100, 0), v = (20, 0), vp = 10: the target outruns the ship along
    // the offset — the roots -10/3 and -10, both negative.
    expect(rendezvousTime(100, 0, 20, 0, 10)).toBeNaN();
  });

  it('a negative discriminant: no rendezvous', () => {
    // p = (100, 0), v = (15, 15), vp = 10: a = 350, b = 3000, c = 10000 —
    // disc = 9e6 - 14e6 < 0; the sqrt would be NaN before the roots.
    expect(rendezvousTime(100, 0, 15, 15, 10)).toBeNaN();
  });

  it('a double root: the tangential solve', () => {
    // p = (1, 0), v = (-2, 3), vp = 3: a = 4, b = -4, c = 1 — disc = 0, the
    // single root 4/8 = 0.5.
    expect(rendezvousTime(1, 0, -2, 3, 3)).toBe(0.5);
  });

  it('the r1 divisor: a small positive a swaps which root the min picks', () => {
    // p = (-1, 0), v = (sqrt(1.1), 0), vp = 1: a = 0.1, b = -2 sqrt(1.1),
    // c = 1 — disc = 4, both roots non-negative: the min is r2 =
    // 1 / (sqrt(1.1) + 1). The (2 * a) -> (2 / a) mutant scales r1 by a²
    // and the min takes it instead.
    expect(rendezvousTime(-1, 0, Math.sqrt(1.1), 0, 1))
      .toBeCloseTo(1 / (Math.sqrt(1.1) + 1), 12);
  });
});

describe('the harvest-chase target gates (AI.cpp:3371-3384 — mutation debt pin, PR #55)', () => {
  it('keeps a valid current target instead of re-searching', () => {
    // The validity gate (target && (dead || !canPickUp)) fails for B: the
    // ship keeps chasing B. The mutants that force the gate open drop it,
    // the roll passes (rand .05 < .1), and A — the better intercept — takes
    // the target instead.
    const ship = harvestUnit(['harvests']);
    const a = box(0, -200);
    const b = box(700, -100);
    ship.flotsamTarget = b;
    stepTraffic([ship], harvestCtx([a, b]));
    expect(ship.flotsamTarget).toBe(b);
  });

  it('drops a dead target and re-searches', () => {
    // The || gate drops the dead box even though the hold could take it (the
    // && mutant keeps it); the re-search picks the live box.
    const ship = harvestUnit(['harvests']);
    const dead = box(0, -200, { dead: true });
    const live = box(0, -700);
    ship.flotsamTarget = dead;
    stepTraffic([ship], harvestCtx([dead, live]));
    expect(ship.flotsamTarget).toBe(live);
  });

  it('a valid target chases without consulting the acquisition roll', () => {
    // rand .5 would fail the 1-in-10 gate — the !target mutant enters it and
    // freezes; the kept target never reads the roll.
    const ship = harvestUnit(['harvests']);
    const target = box(0, -200);
    ship.flotsamTarget = target;
    stepTraffic([ship], harvestCtx([target], { rand: randAlways(0.5) }));
    expect(ship.state.vy).toBeLessThan(0);
  });

  it('the acquisition roll is >= at exactly 1 in 10', () => {
    // At the boundary the gate returns false and the ship roams (it already
    // sits on the star, so it does not move); the > mutant searches and
    // chases instead.
    const ship = harvestUnit(['harvests']);
    stepTraffic([ship], harvestCtx([box(0, -200)], { rand: randAlways(0.1) }));
    expect(ship.state.vy).toBe(0);
  });

  it('a failing roll lets the roam run; the return-true mutant freezes', () => {
    // The gate's return-false falls through to the roam — the ship leaves
    // (300, 0) for the star; the return-true mutant skips the roam.
    const ship = harvestUnit(['harvests'], 300, 0);
    const ctx = () => harvestCtx([], { rand: randAlways(0.5) });
    stepTraffic([ship], ctx());
    for (let i = 0; i < 120; i += 1) stepTraffic([ship], ctx());
    expect(ship.state.x).toBeLessThan(300);
  });

  it('the chase return-true ends the step; the false mutant lets the roam run on top', () => {
    // One thrust step from rest facing up: vy = -2, y = -2, facing unchanged
    // (the aim is dead-ahead). The return-false mutant runs the roam's
    // fly-to on top — the ship moves again.
    const ship = harvestUnit(['harvests']);
    const target = box(0, -200);
    ship.flotsamTarget = target;
    stepTraffic([ship], harvestCtx([target]));
    expect(ship.state.vy).toBe(-2);
    expect(ship.state.y).toBe(-2);
    expect(ship.state.facing).toBe(0);
  });
});

describe('the harvest-chase steering (AI::PickUp, AI.cpp:3058-3085 — mutation debt pin, PR #55)', () => {
  it('the pX sign: the turn points at the box, not its mirror', () => {
    // Ship at (100, 0) facing up, resting box at the origin: pX = -100 —
    // the intercept aims 90 deg left, the turn is -1, the facing wraps past
    // 32768. The + mutant mirrors the aim (turn +1).
    const ship = harvestUnit(['harvests'], 100, 0);
    const target = box(0, 0);
    ship.flotsamTarget = target;
    stepTraffic([ship], harvestCtx([target]));
    expect(ship.state.facing).toBeGreaterThan(32768);
  });

  it('the pY sign: a box below is chased, its mirror is not', () => {
    // Ship at (0, 100) facing up, resting box at the origin: pY = -100 —
    // dead-ahead, dp = 1, the ship thrusts. The + mutant puts the box
    // "above" (pY = +100): the aim flips to 180 deg, dp = -1, no thrust.
    const ship = harvestUnit(['harvests'], 0, 100);
    const target = box(0, 0);
    ship.flotsamTarget = target;
    stepTraffic([ship], harvestCtx([target]));
    expect(ship.state.vy).toBeLessThan(0);
  });

  it('the vX sign: crossing right-to-left turns left', () => {
    // Ship at the origin moving right (vx 5), box at (0, -200) moving right
    // slower (vx 2): vX = -3 — the intercept sits left of the heading, the
    // turn is -1 (the facing wraps past 32768). The + mutant (vX = 7)
    // mirrors it to +1.
    const ship = harvestUnit(['harvests'], 0, 0, 5, 0);
    const target = box(0, -200, { vx: 2 });
    ship.flotsamTarget = target;
    stepTraffic([ship], harvestCtx([target]));
    expect(ship.state.facing).toBeGreaterThan(32768);
  });

  it('the vY sign: a climbing ship meets a faster-climbing box above', () => {
    // Ship climbing at 14, box at (100, -200) climbing at 5: vY = +9 — the
    // box closes relative to the ship, the intercept lands wide of the dp
    // bound (.23) — no thrust, the climb stays -14. The + mutant (vY =
    // -19) puts the quadratic's roots negative — the fallback time drives
    // the intercept far above (dp .99) — thrust, the climb changes.
    const ship = harvestUnit(['harvests'], 0, 0, 0, -14);
    const target = box(100, -200, { vy: -5 });
    ship.flotsamTarget = target;
    stepTraffic([ship], harvestCtx([target]));
    expect(ship.state.vy).toBe(-14);
  });

  it('maxVelocity feeds the intercept: the min(1, ...) mutant starves it', () => {
    // Box at (0, -200) moving right at 5: vp = 10 intercepts at t 23.1,
    // dp .87 — thrust. The min mutant (vp = 1) makes the quadratic NaN; the
    // fallback t = 200 puts the intercept at dp .20 — the ship only turns.
    const ship = harvestUnit(['harvests']);
    const target = box(0, -200, { vx: 5 });
    ship.flotsamTarget = target;
    stepTraffic([ship], harvestCtx([target]));
    expect(ship.state.vy).toBeLessThan(0);
  });

  it('the NaN fallback fires for a box fleeing faster than the ship', () => {
    // Box at (100, -200) climbing at 20 (> max velocity 10): both roots
    // negative -> NaN -> the fallback t = hypot/maxV intercepts at dp .99 —
    // thrust. The never-fallback mutant keeps the NaN time: dp NaN, no
    // thrust, turn -1.
    const ship = harvestUnit(['harvests']);
    const target = box(100, -200, { vy: -20 });
    ship.flotsamTarget = target;
    stepTraffic([ship], harvestCtx([target]));
    expect(ship.state.vy).toBeLessThan(0);
  });

  it('the fallback does not run when the quadratic solves', () => {
    // Box at (20, -90) descending at 8: the quadratic solves at t 8.35 —
    // the intercept dp .757 thrusts. The always-fallback mutant uses the
    // straight-line t 12.35: the box has passed the ship's altitude
    // (iy +8.8), dp -.40 — no thrust.
    const ship = harvestUnit(['harvests']);
    const target = box(20, -90, { vy: 8 });
    ship.flotsamTarget = target;
    stepTraffic([ship], harvestCtx([target]));
    expect(ship.state.vy).toBeLessThan(0);
  });

  it('the fallback distance scales down, not up', () => {
    // Box at (100, -10) moving (-3, 12): the quadratic is NaN (both roots
    // negative) -> the fallback t = |p|/10 (+ turn time) = 31.1: the
    // intercept aims 179 deg, turn +1. The * mutant (t = |p|·10) puts the
    // intercept far past the box: the aim -166 deg, turn -1 (the facing
    // wraps past 32768).
    const ship = harvestUnit(['harvests']);
    const target = box(100, -10, { vx: -3, vy: 12 });
    ship.flotsamTarget = target;
    stepTraffic([ship], harvestCtx([target]));
    expect(ship.state.facing).toBeLessThan(32768);
  });

  it('a box past the ship: the -vY t and vY/t mutants thrust where the aim does not', () => {
    // Same scene: the original intercept sits above the ship (iy +363),
    // dp -.9998 — no thrust, vy stays 0. The pY - vY t mutant puts the
    // intercept below (iy -383, dp +.9999); the vY/t mutant at iy -9.6
    // (dp .82) — both thrust.
    const ship = harvestUnit(['harvests']);
    const target = box(100, -10, { vx: -3, vy: 12 });
    ship.flotsamTarget = target;
    stepTraffic([ship], harvestCtx([target]));
    expect(ship.state.vy).toBe(0);
  });

  it('the aim reads ship + intercept, not ship - intercept', () => {
    // Box at (100, -10) moving (-3, 12), as above: the intercept ix = +6.6;
    // the aim - mutant reads sx - ix and flips the aim to -179 deg — the
    // turn mirrors from +1 to -1 (the facing wraps past 32768).
    const ship = harvestUnit(['harvests']);
    const target = box(100, -10, { vx: -3, vy: 12 });
    ship.flotsamTarget = target;
    stepTraffic([ship], harvestCtx([target]));
    expect(ship.state.facing).toBeLessThan(32768);
  });

  it('the turn-time term: a left-moving box, dTT 45 deg, turns the aim left', () => {
    // Box at (100, -100) moving left at 5: the intercept lands at ix -11
    // (aim -6.3 deg) — turn -1, the facing wraps past 32768 — and dp .99
    // thrusts. The dTT mutants that collapse the turn angle (the /180pi,
    // the clamp flips, the pLen degenerates, the +-pLen forms) move the
    // intercept right (turn +1); the 180pi and NaN-dot mutants kill the
    // thrust instead (dp .19 / NaN). Both assertions read the original.
    const ship = harvestUnit(['harvests']);
    const target = box(100, -100, { vx: -5 });
    ship.flotsamTarget = target;
    stepTraffic([ship], harvestCtx([target]));
    expect(ship.state.facing).toBeGreaterThan(32768);
    expect(ship.state.vy).toBeLessThan(0);
  });

  it('the turn-time term grows the intercept past the box for a slow left drift', () => {
    // Box at (100, -100) moving left at 2: the original intercept ix = +52
    // (aim 27.7 deg) — turn +1 — and dp .89 thrusts. The dTT-180 and
    // dTT·turnRate mutants push the intercept to ix -15 / -285: the turn
    // mirrors to -1 (the facing wraps past 32768); the 180pi mutant kills
    // the thrust too (dp .56).
    const ship = harvestUnit(['harvests']);
    const target = box(100, -100, { vx: -2 });
    ship.flotsamTarget = target;
    stepTraffic([ship], harvestCtx([target]));
    expect(ship.state.facing).toBeLessThan(32768);
    expect(ship.state.vy).toBeLessThan(0);
  });

  it('the time += term: the -= and no-turn mutants move the intercept the other way', () => {
    // Box at (100, -100) moving left at 5, as above: the original adds
    // dTT/turnRate (11.25 steps) to the intercept time. The -= mutant
    // subtracts it (t -0.28: the intercept ix +101, turn +1) and the
    // turnRate-gate-false mutants drop it (t 11.0: ix +45, turn +1) —
    // both flip the turn the original makes (-1).
    const ship = harvestUnit(['harvests']);
    const target = box(100, -100, { vx: -5 });
    ship.flotsamTarget = target;
    stepTraffic([ship], harvestCtx([target]));
    expect(ship.state.facing).toBeGreaterThan(32768);
  });

  it('the dead zone: an aim inside it does not turn; the aim-y mutant turns', () => {
    // Box at (10.5, -100) moving left at 1: the intercept ix = -1.0 —
    // the aim -0.57 deg sits inside the 0.81 deg dead zone: turn 0, the
    // facing stays 0. The aim-y mutant reads sy - iy and flips the aim to
    // -179 deg: the turn -1 wraps the facing past 32768.
    const ship = harvestUnit(['harvests']);
    const target = box(10.5, -100, { vx: -1 });
    ship.flotsamTarget = target;
    stepTraffic([ship], harvestCtx([target]));
    expect(ship.state.facing).toBe(0);
  });

  it('the intercept length guards its divisor: the degenerate mutants do not thrust', () => {
    // Box at (0.5, -0.5): the intercept length 0.707 puts dp at 0.707 —
    // thrust. The || 1 mutants (the true/false/&& forms) read dp at 0.5
    // (or NaN): no thrust, the ship only turns.
    const ship = harvestUnit(['harvests']);
    const target = box(0.5, -0.5);
    ship.flotsamTarget = target;
    stepTraffic([ship], harvestCtx([target]));
    expect(ship.state.vy).toBeLessThan(0);
  });

  it('the thrust gate: dp 0 at the box does not thrust; the always-thrust and /facing.x mutants do', () => {
    // Box at (30, 0), ship at the origin facing up: the intercept is
    // dead-ahead-side — dp 0, no thrust, the ship holds (0, 0) and the box
    // sits at exactly the 30 pickup bound: it transfers. The always-true
    // mutant and the (ix/iLen)/facing.x mutant (Infinity) thrust — the
    // ship moves and the box stays adrift. The < and > distance mutants
    // miss the bound.
    const ship = harvestUnit(['harvests']);
    const target = box(30, 0);
    ship.flotsamTarget = target;
    stepTraffic([ship], harvestCtx([target]));
    expect(target.dead).toBe(true);
    expect(ship.hold.cargo.get('Silicon')).toBe(5);
  });

  it('the collection distance reads target minus ship, not plus', () => {
    // Ship at (5, 0), box at (30, 0): the distance 25 is inside the 30
    // pickup bound — the box transfers. The + mutant reads hypot(35, 0) —
    // outside — and the box stays adrift.
    const ship = harvestUnit(['harvests'], 5, 0);
    const target = box(30, 0);
    ship.flotsamTarget = target;
    stepTraffic([ship], harvestCtx([target]));
    expect(target.dead).toBe(true);
    expect(ship.hold.cargo.get('Silicon')).toBe(5);
  });

  it('the collection gate is the distance AND the space: a far box does not transfer', () => {
    // Box at (0, -200), far past the pickup bound: the ship chases but the
    // box stays adrift. The always-true and || mutants transfer it anyway.
    const ship = harvestUnit(['harvests']);
    const target = box(0, -200);
    ship.flotsamTarget = target;
    stepTraffic([ship], harvestCtx([target]));
    expect(target.dead).toBe(false);
    expect(ship.hold.cargo.get('Silicon')).toBeUndefined();
  });

  it('the dp gate: a 45-degree box does not thrust; the /facing.y mutant does', () => {
    // Facing 45 deg, box at (-60, -80): the intercept dp 0.1414 — no
    // thrust, vy stays 0. The (iy/iLen)/facing.y mutant reads dp 0.7071 —
    // thrust.
    const ship = harvestUnit(['harvests'], 0, 0, 0, 0, 45);
    const target = box(-60, -80);
    ship.flotsamTarget = target;
    stepTraffic([ship], harvestCtx([target]));
    expect(ship.state.vy).toBe(0);
  });

  it('the dp gate: the ix·iLen mutant thrusts at a box behind the facing', () => {
    // Facing 45 deg, box at (6, 8): the intercept dp -0.1414 — no thrust,
    // vy stays 0. The ix·iLen mutant reads dp 41.9 (the 60x-scaled x term)
    // — thrust.
    const ship = harvestUnit(['harvests'], 0, 0, 0, 0, 45);
    const target = box(6, 8);
    ship.flotsamTarget = target;
    stepTraffic([ship], harvestCtx([target]));
    expect(ship.state.vy).toBe(0);
  });
});

describe('the flotsam acquisition gates (AI.cpp:3386-3416 — mutation debt pin, PR #55)', () => {
  // The search runs on a passing roll (rand .05 < .1); each test asserts
  // the target identity (or null) the search leaves.

  it('a dead box is never acquired', () => {
    const ship = harvestUnit(['harvests']);
    const dead = box(0, -200, { dead: true });
    const live = box(0, -700);
    stepTraffic([ship], harvestCtx([dead, live]));
    expect(ship.flotsamTarget).toBe(live);
  });

  it('the range gate is > 800: exactly 800 is acquired, beyond skips', () => {
    // Box at (0, -800): range exactly 800 — 800 > 800 is false, the box is
    // acquired (t 80, inside the 600-step budget). The >= mutant skips it.
    const ship = harvestUnit(['harvests']);
    const near = box(0, -800);
    stepTraffic([ship], harvestCtx([near, box(0, -2000)]));
    expect(ship.flotsamTarget).toBe(near);
  });

  it('the range gate skips beyond 800; the gate-off mutant acquires the far box', () => {
    // Box at (0, -2000): past the range — skipped. The gate-off mutant
    // reads it anyway (t 200, inside the budget) and acquires it.
    const ship = harvestUnit(['harvests']);
    stepTraffic([ship], harvestCtx([box(0, -2000)]));
    expect(ship.flotsamTarget).toBe(null);
  });

  it('the facing gate skips only past 100: a near off-axis box is acquired', () => {
    // Box at (50, -50) — range 70.7, inside the facing-free band; its dot
    // 0.707 would fail the gate. The gate-always-on mutant skips it.
    const ship = harvestUnit(['harvests']);
    const target = box(50, -50);
    stepTraffic([ship], harvestCtx([target]));
    expect(ship.flotsamTarget).toBe(target);
  });

  it('the facing gate skips a low-dot box past 100', () => {
    // Box at (190, -50): range 196.5, dot 0.2545 < 0.9 — skipped. The
    // gate-off / block-emptied / dot-1 / never-skip mutants acquire it.
    const ship = harvestUnit(['harvests']);
    stepTraffic([ship], harvestCtx([box(190, -50)]));
    expect(ship.flotsamTarget).toBe(null);
  });

  it('the facing gate is > at exactly 100: a 100-range box skips the dot check', () => {
    // Box at (60, -80): range exactly 100, dot 0.8 — the gate does not run
    // (100 is not > 100) and the box is acquired. The >= / <= mutants run
    // it and skip on the dot.
    const ship = harvestUnit(['harvests']);
    const target = box(60, -80);
    stepTraffic([ship], harvestCtx([target]));
    expect(ship.flotsamTarget).toBe(target);
  });

  it('the dot gate is < at exactly 0.9: a 0.9 dot passes', () => {
    // Box at (sqrt(7600), -180): range exactly 200, the dot exactly 0.9 —
    // 0.9 < 0.9 is false, the box passes. The <= mutant skips it.
    const ship = harvestUnit(['harvests']);
    const target = box(Math.sqrt(7600), -180);
    stepTraffic([ship], harvestCtx([target]));
    expect(ship.flotsamTarget).toBe(target);
  });

  it('the pX sign: the dot reads box minus ship, not plus', () => {
    // Ship at (100, 0) facing east, box at (200, -50): pX = 100 — the dot
    // 0.894 fails the 0.9 gate and the box is skipped. The + mutant reads
    // pX = 300: the dot 0.986 passes and the box is acquired.
    const ship = harvestUnit(['harvests'], 100, 0, 0, 0, 90);
    stepTraffic([ship], harvestCtx([box(200, -50)]));
    expect(ship.flotsamTarget).toBe(null);
  });

  it('the pY sign: the dot reads box minus ship, not plus', () => {
    // Ship at (100, 50) facing east, box at (200, -50): pY = -100 — the
    // dot 0.707 fails the gate. The + mutant reads pY = 0: the range drops
    // to exactly 100, the facing gate does not run, and the box is
    // acquired.
    const ship = harvestUnit(['harvests'], 100, 50, 0, 0, 90);
    stepTraffic([ship], harvestCtx([box(200, -50)]));
    expect(ship.flotsamTarget).toBe(null);
  });

  it('a box at the ship is acquired and collected on the spot', () => {
    // The box sits on the ship: range 0 — the facing gate does not run,
    // the quadratic returns -0 (not NaN), the turn angle takes its zero-
    // range form, and the total (-0) beats the budget: acquired, and the
    // collection pass transfers it within the same step. The zero-range
    // ternary mutants NaN the dot instead — no acquire, no transfer.
    const ship = harvestUnit(['harvests']);
    const target = box(0, 0);
    stepTraffic([ship], harvestCtx([target]));
    expect(target.dead).toBe(true);
    expect(ship.hold.cargo.get('Silicon')).toBe(5);
  });

  it('the dTT dot reads divided components: the facing-45 winner flips', () => {
    // Facing 45 deg: A = (70.71, -70.71) aligned with the heading (range
    // 100, the gate passes on its dot ~1, dTT 0, total 10); B = (80, -40)
    // inside the facing-free band (range 89.4, dTT 18.4, total 13.55). A
    // wins. The L1360 dot mutants (the *range forms, the /facing.y
    // divide) zero or reshape B's turn angle — B's total drops under A's
    // and B wins.
    const ship = harvestUnit(['harvests'], 0, 0, 0, 0, 45);
    const a = box(100 * Math.SQRT1_2, -100 * Math.SQRT1_2);
    const b = box(80, -40);
    stepTraffic([ship], harvestCtx([a, b]));
    expect(ship.flotsamTarget).toBe(a);
  });

  it('the dot reads divided components: the facing-45 box passes every mutant', () => {
    // Facing 45 deg, box at (100, -20): range 102, dot 0.832 < 0.9 —
    // skipped. The /facing.x, *range and sign mutants push the dot past
    // 0.9 (1.53 / 7211 / 0.97 / 1443) and acquire it.
    const ship = harvestUnit(['harvests'], 0, 0, 0, 0, 45);
    stepTraffic([ship], harvestCtx([box(100, -20)]));
    expect(ship.flotsamTarget).toBe(null);
  });

  it('the intercept velocity reads box minus ship', () => {
    // Ship moving right at 5 (facing east), box at (200, 0) moving left at
    // 15: vX = -20 — the quadratic solves at 6.67 and the box is acquired.
    // The + mutant (vX = -10) makes a = 0: the roots divide by zero — NaN,
    // the box is skipped.
    const ship = harvestUnit(['harvests'], 0, 0, 5, 0, 90);
    const target = box(200, 0, { vx: -15 });
    stepTraffic([ship], harvestCtx([target]));
    expect(ship.flotsamTarget).toBe(target);
  });

  it('the vY sign: a climbing ship closes on a slower climbing box', () => {
    // Ship climbing at 14, box at (0, -200) climbing at 5: vY = +9 — the
    // box closes, the quadratic solves at 10.53. The + mutant (vY = -19)
    // puts both roots negative — NaN, skipped.
    const ship = harvestUnit(['harvests'], 0, 0, 0, -14);
    const target = box(0, -200, { vy: -5 });
    stepTraffic([ship], harvestCtx([target]));
    expect(ship.flotsamTarget).toBe(target);
  });

  it('maxVelocity scales the intercept budget: the min(1, ...) mutant busts the 600-step cap', () => {
    // Box at (0, -790): vp = 10 intercepts at 79 — inside the 600-step
    // budget. The min mutant (vp = 1) intercepts at 790 — over the cap,
    // skipped.
    const ship = harvestUnit(['harvests']);
    const target = box(0, -790);
    stepTraffic([ship], harvestCtx([target]));
    expect(ship.flotsamTarget).toBe(target);
  });

  it('the turn time decides the winner: the aligned box beats the closer off-axis one', () => {
    // A = (0, -100) dead-ahead (t 10, no turn time); B = (70, -70) inside
    // the facing-free band (t 9.9 + 11.25 turn = 21.15). A wins on the
    // total. Every mutant that collapses or inverts the turn angle (the
    // clamp flips, the /180pi, the dot sign, the *range forms, the NaN
    // facing.x divide, the -= time, the no-turn-time forms) puts B's total
    // under A's — or NaNs A's out — and B wins.
    const ship = harvestUnit(['harvests']);
    const a = box(0, -100);
    const b = box(70, -70);
    stepTraffic([ship], harvestCtx([a, b]));
    expect(ship.flotsamTarget).toBe(a);
  });

  it('the turn time scaled up flips the winner the other way', () => {
    // A = (70, -70) off-axis (t 9.9 + 11.25 = 21.15); B = (0, -220) dead-
    // ahead past the facing gate (t 22, no turn time). A wins. The 180pi
    // mutant (A's turn time 111) and the dTT·turnRate mutant (180) push A
    // past B — B wins.
    const ship = harvestUnit(['harvests']);
    const a = box(70, -70);
    const b = box(0, -220);
    stepTraffic([ship], harvestCtx([a, b]));
    expect(ship.flotsamTarget).toBe(a);
  });

  it('the winner gate is < at equal totals: the first box wins', () => {
    // Two boxes at the same spot, the same total (10): the strict < keeps
    // the first; the <= mutant takes the second.
    const ship = harvestUnit(['harvests']);
    const first = box(0, -100);
    const second = box(0, -100);
    stepTraffic([ship], harvestCtx([first, second]));
    expect(ship.flotsamTarget).toBe(first);
  });
});

describe('the mining target behavior (AI.cpp:3330-3362 — mutation debt pin, PR #55)', () => {
  const miningView = { armed: () => true, engaged: () => false };
  // A minable up and slightly right — inside the 800 range and the ~45 deg
  // acquire cone of a ship facing up.
  const up = [{ x: 100, y: -700, index: 3 }];

  it('no minables: the target clears, the budget stays, the ship roams', () => {
    const miner = harvestUnit(['mining'], 300, 0);
    const ctx = () => harvestCtx([], { minables: [], miningView });
    stepTraffic([miner], ctx());
    expect(miner.mineId).toBe(-1);
    expect(miner.miningFrames).toBe(0);
    // The roam: nowhere to land or jump, the ship heads for the star — it
    // leaves (300, 0). The length-gate mutants spend the budget (the frames
    // read nonzero); the return-true mutant freezes the ship.
    for (let i = 0; i < 120; i += 1) stepTraffic([miner], ctx());
    expect(miner.state.x).toBeLessThan(300);
  });

  it('an engaged ship drops its hold and roams — the return-false gate', () => {
    const miner = harvestUnit(['mining'], 300, 0);
    const ctx = () => harvestCtx([], {
      minables: up,
      miningView: { armed: () => true, engaged: () => true },
    });
    stepTraffic([miner], ctx());
    expect(miner.mineId).toBe(-1);
    for (let i = 0; i < 120; i += 1) stepTraffic([miner], ctx());
    // The engaged gate's return-false lets the roam run (the ship leaves
    // (300, 0) for the star); the return-true mutant freezes it there.
    expect(miner.state.x).toBeLessThan(300);
  });

  it('a fleeing ship drops its hold and roams — the return-false gate', () => {
    const miner = harvestUnit(['mining'], 300, 0);
    const ctx = () => harvestCtx([], {
      minables: up,
      miningView: { armed: () => true, engaged: () => false, shouldFlee: () => true },
    });
    stepTraffic([miner], ctx());
    expect(miner.mineId).toBe(-1);
    for (let i = 0; i < 120; i += 1) stepTraffic([miner], ctx());
    // The flee gate's return-false lets the roam run; the return-true
    // mutant freezes the ship at (300, 0).
    expect(miner.state.x).toBeLessThan(300);
  });

  it('a hold with exactly 5 free still mines — the gate is <, not <=', () => {
    // 15 capacity, 10 in: exactly 5 free — the < gate passes; the <= mutant
    // drops the target.
    const miner = harvestUnit(['mining']);
    trafficHoldAdd(miner.hold, 'Silicon', 10, 1);
    expect(trafficHoldFree(miner.hold)).toBe(5);
    stepTraffic([miner], harvestCtx([], { minables: up, miningView }));
    expect(miner.mineId).toBe(3);
  });

  it('a full hold drops the target and lets the ship roam', () => {
    const miner = harvestUnit(['mining'], 300, 0);
    trafficHoldAdd(miner.hold, 'Silicon', 15, 1); // full: 0 free < 5
    const ctx = () => harvestCtx([], { minables: [{ x: 400, y: -700, index: 3 }], miningView });
    stepTraffic([miner], ctx());
    expect(miner.mineId).toBe(-1);
    for (let i = 0; i < 120; i += 1) stepTraffic([miner], ctx());
    // The return-false lets the roam run; the return-true mutant freezes.
    expect(miner.state.x).toBeLessThan(300);
  });

  it('the budget gate is >= at exactly 60 seconds', () => {
    const miner = harvestUnit(['mining']);
    // One step under the budget: (60 - 1/60) + 1/60 === 60 exactly in
    // doubles — the >= gate drops the target; the > mutant mines anyway.
    miner.miningFrames = NPC_MAX_MINING_SECONDS - STEP;
    stepTraffic([miner], harvestCtx([], { minables: up, miningView }));
    expect(miner.mineId).toBe(-1);
  });

  it('a spent budget drops the target and lets the ship roam', () => {
    const miner = harvestUnit(['mining'], 300, 0);
    miner.miningFrames = NPC_MAX_MINING_SECONDS;
    const ctx = () => harvestCtx([], { minables: [{ x: 400, y: -700, index: 3 }], miningView });
    stepTraffic([miner], ctx());
    expect(miner.mineId).toBe(-1);
    for (let i = 0; i < 120; i += 1) stepTraffic([miner], ctx());
    // The return-false lets the roam run; the return-true mutant freezes.
    expect(miner.state.x).toBeLessThan(300);
  });

  it('keeps the current target inside 1600 instead of re-acquiring', () => {
    const miner = harvestUnit(['mining']);
    miner.mineId = 0;
    const minables = [
      { x: 1500, y: 0, index: 0 },   // kept: 1500 <= 1600
      { x: 100, y: -700, index: 1 }, // the re-acquire candidate
    ];
    stepTraffic([miner], harvestCtx([], { minables, miningView }));
    // Every mutant that skips the keep-block (the gate flips, the find
    // fails, the ?? becomes &&) re-acquires B instead.
    expect(miner.mineId).toBe(0);
  });

  it('the keep reads the target index, not the list position', () => {
    const miner = harvestUnit(['mining']);
    miner.mineId = 1;
    const minables = [
      { x: 100, y: -700, index: 0 }, // the re-acquire candidate (first)
      { x: 1500, y: 0, index: 1 },   // kept: the target, 1500 <= 1600
    ];
    stepTraffic([miner], harvestCtx([], { minables, miningView }));
    // The find reads the index (B, kept); the always-true / always-false
    // predicate mutants read the list position (A) or re-acquire it.
    expect(miner.mineId).toBe(1);
  });

  it('the cap-exceeding ship drops its hold and roams — the return-false gate', () => {
    const miners: TrafficShip[] = [];
    for (let i = 0; i <= MAX_MINERS; i += 1) {
      miners.push(harvestUnit(['mining'], i * 50, 0));
    }
    const ctx = () => harvestCtx([], { minables: up, miningView });
    stepTraffic(miners, ctx());
    const tenth = miners[MAX_MINERS];
    // The 10th ship passes the time gate, hits the cap, and keeps -1...
    expect(tenth.mineId).toBe(-1);
    for (let i = 0; i < 120; i += 1) stepTraffic(miners, ctx());
    // ...and roams like any gate-failed ship (it leaves (450, 0) for the
    // star); the return-true mutant freezes it there.
    expect(tenth.state.x).toBeLessThan(450);
  });

  it('the drop range is > 1600: exactly 1600 keeps', () => {
    const miner = harvestUnit(['mining']);
    miner.mineId = 1;
    const minables = [
      { x: 0, y: -1600, index: 1 },  // kept: exactly 1600, not > 1600
      { x: 100, y: -700, index: 2 }, // the re-acquire candidate
    ];
    stepTraffic([miner], harvestCtx([], { minables, miningView }));
    expect(miner.mineId).toBe(1);
  });

  it('a target beyond 1600 drops and re-acquires', () => {
    const miner = harvestUnit(['mining']);
    miner.mineId = 1;
    const minables = [
      { x: 0, y: -5000, index: 1 },  // dropped: 5000 > 1600
      { x: 100, y: -700, index: 2 },
    ];
    stepTraffic([miner], harvestCtx([], { minables, miningView }));
    // The never-drop mutant keeps the far asteroid.
    expect(miner.mineId).toBe(2);
  });

  it('the drop distance reads target minus ship, not plus', () => {
    const miner = harvestUnit(['mining'], 500, 900);
    miner.mineId = 1;
    const minables = [
      { x: 1200, y: 900, index: 1 }, // dx 700: kept (700 <= 1600)
      { x: 500, y: 300, index: 2 },  // the re-acquire candidate (range 600, dot 1)
    ];
    stepTraffic([miner], harvestCtx([], { minables, miningView }));
    // The + mutants read 1700 / 1931 — past the drop range — and re-acquire.
    expect(miner.mineId).toBe(1);
  });

  it('the acquire dy reads minable minus ship', () => {
    const miner = harvestUnit(['mining'], 0, 100);
    stepTraffic([miner], harvestCtx([], { minables: [{ x: 0, y: 50, index: 4 }], miningView }));
    // dy = -50: the minable sits dead-ahead inside the range — acquired.
    // The + mutant reads dy = 150 behind the ship — the cone skips it.
    expect(miner.mineId).toBe(4);
  });

  it('the acquire range is >= 800: exactly 800 and beyond skip', () => {
    const miner = harvestUnit(['mining']);
    const minables = [{ x: 0, y: -800, index: 5 }, { x: 0, y: -2000, index: 6 }];
    stepTraffic([miner], harvestCtx([], { minables, miningView }));
    expect(miner.mineId).toBe(-1);
  });

  it('a minable behind the ship fails the cone', () => {
    const miner = harvestUnit(['mining']);
    stepTraffic([miner], harvestCtx([], { minables: [{ x: 0, y: 500, index: 7 }], miningView }));
    // dot -1 <= 0.7 — skipped. The zero-range-form and cone-gate mutants
    // read dot 1 (or never skip) and acquire it.
    expect(miner.mineId).toBe(-1);
  });

  it('the cone dot reads divided components: the 45-degree minable is acquired', () => {
    const miner = harvestUnit(['mining'], 0, 0, 0, 0, 45);
    stepTraffic([miner], harvestCtx([], { minables: [{ x: 0.3, y: -0.4, index: 8 }], miningView }));
    // dot 0.99 > 0.7 — acquired. The *range mutants read 0.67 / 0.57 —
    // the cone skips them.
    expect(miner.mineId).toBe(8);
  });

  it('the cone dot with facing east: the /facing.y mutant acquires what the dot rejects', () => {
    const miner = harvestUnit(['mining'], 0, 0, 0, 0, 90);
    stepTraffic([miner], harvestCtx([], { minables: [{ x: 100, y: -500, index: 9 }], miningView }));
    // dot 0.196 <= 0.7 — skipped. The (dy/range)/facing.y mutant divides
    // by facing.y ~ -6e-17: dot ~ +1.6e16 — acquired.
    expect(miner.mineId).toBe(-1);
  });

  it('the cone gate is <=: a dot of exactly 0.7 skips', () => {
    const miner = harvestUnit(['mining']);
    // dot exactly 0.7: dy/range = -21/30 with the range exactly 30 — the
    // <= gate skips; the < mutant acquires.
    stepTraffic([miner], harvestCtx([], { minables: [{ x: Math.sqrt(459), y: -21, index: 10 }], miningView }));
    expect(miner.mineId).toBe(-1);
  });

  it('a ship past every cone gate roams instead of holding', () => {
    const miner = harvestUnit(['mining'], 300, 0);
    const ctx = () => harvestCtx([], { minables: [{ x: 300, y: 500, index: 11 }], miningView });
    stepTraffic([miner], ctx());
    expect(miner.mineId).toBe(-1);
    for (let i = 0; i < 120; i += 1) stepTraffic([miner], ctx());
    // The gates pass (the minable is behind, dot -1) — the acquire finds
    // nothing and the return-false lets the roam run; the return-true
    // mutant freezes the ship at (300, 0).
    expect(miner.state.x).toBeLessThan(300);
  });

  it('the acquired target is flown at: the aim object, the step, the return', () => {
    const miner = harvestUnit(['mining']);
    stepTraffic([miner], harvestCtx([], { minables: up, miningView }));
    expect(miner.mineId).toBe(3);
    // The approach ran: the aim (8.13 deg) turns +1 (the facing 4 deg) and
    // the thrust fires (facingDot .99, dist 707 past the 200 diameter) —
    // the ship moves up. The {} aim-object mutant NaNs the coordinates
    // (no thrust, y stays 0); the removed-step mutant never moves; the
    // return-false mutant lets the roam's fly-to turn on top.
    expect(Number.isFinite(miner.state.y)).toBe(true);
    expect(miner.state.y).toBeLessThan(0);
    expect(miner.state.facing).toBe(degreesToSteps(4));
  });
});
