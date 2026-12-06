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
  NPC_MAX_MINING_SECONDS,
  type TrafficShip,
  type TrafficStepContext,
} from './Traffic.ts';
import { parseShip, inheritFromBase, type Ship } from './Ship.ts';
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
