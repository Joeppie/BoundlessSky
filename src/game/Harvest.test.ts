// The harvest chain — src/game/Harvest.ts against the real harvesting.txt
// (the JobBoard/Cargo pattern: headless, real data, fixed generators). The
// reference path the tests mirror:
//
//   - Minable.cpp:225-229 — the placement init: hull = the "hull" attribute
//     (default 1000 unset) + Random::Real() × "random hull".
//   - Minable.cpp:251-283 — hull below 0 destroys: each payload rolls
//     dropRate (default .25, Minable.h:52; prospecting-boosted, :268-271),
//     the amount is minDrops + Random::Binomial(maxDrops - minDrops, rate)
//     (:275), box-split at TONS_PER_BOX = 5 (:277-281).
//   - Flotsam.cpp:75-95 — Place(Body): the source's position and velocity
//     plus a random drift up to .5, lifetime Random::Int(3600) + 7200.
//   - Flotsam.cpp:98-118 — Move: position += velocity, velocity ×=.999,
//     lifetime--; fresh boxes do not move this step (Engine.cpp:1880-1884).
//   - Ship.cpp:4424-4431 (CanPickUp) + Flotsam.cpp:196-212 (TransferTo) +
//     CargoHold.cpp:523-537 (Add's clamp) — the collection pass.
//   - The real minables (harvesting.txt): "silicon" hull 360 + random 80,
//     payload "Silicon" 1 50, toughness 5000 (:168-177); "lead" hull 720 +
//     random 160, payload "Lead" 1 32, toughness 7000 (:102-111). The
//     harvest outfits: Silicon mass 1 cost 400 (:178-186), Lead mass 1
//     cost 900 (:112-120). Mining Laser carries minable damage 1.9 and
//     prospecting 1 (human/weapons.txt:383-405) — the chain test below
//     substitutes a larger per-hit damage to keep the hit count small; the
//     arithmetic is the weapon's, only the scale differs.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import {
  parseMinables,
  parseHarvestOutfits,
  parseMinablePayload,
  type MinableInfo,
  type HarvestOutfit,
} from '../data/MinablesData.ts';
import {
  FLOTSAM_TONS_PER_BOX,
  createMinableStates,
  applyMinableHit,
  rollPayloadDrops,
  spawnFlotsam,
  stepFlotsam,
  canPickUp,
  transferFlotsam,
  type FlotsamItem,
} from './Harvest.ts';
import { ConditionsStore } from './ConditionsStore.ts';
import { StartConditions } from './StartConditions.ts';
import { PlayerInfo } from './PlayerInfo.ts';
import { PilotProfile } from './PilotProfile.ts';
import { parseShip } from './Ship.ts';

const HARVESTING_FILE = 'endless-sky/data/harvesting.txt';
const SHIPS_FILE = 'endless-sky/data/human/ships.txt';

const harvestingRoot = parseData(readFileSync(HARVESTING_FILE, 'utf8'));
const MINABLES = parseMinables(harvestingRoot);
const OUTFITS = parseHarvestOutfits(harvestingRoot);

// Fixed generators — the codebase's deterministic-injection pattern.
const randAlways = (value: number) => () => value;

// The real silicon payload (harvesting.txt:168-177): minDrops 1, maxDrops
// 50 (49 binomial trials), default drop rate .25, toughness 5000.
const SILICON_PAYLOAD = MINABLES.get('silicon')!.payloads[0];

describe('the real harvesting.txt definitions', () => {
  it('parses the 34 minables and 16 harvest outfits', () => {
    expect(MINABLES.size).toBe(34);
    expect(OUTFITS.size).toBe(16);
  });

  it('reads silicon and lead (harvesting.txt:102-120, :168-186)', () => {
    const silicon = MINABLES.get('silicon')!;
    expect(silicon.sprite).toBe('asteroid/silicon/spin');
    expect(silicon.hull).toBe(360);
    expect(silicon.randomHull).toBe(80);
    expect(silicon.payloads).toHaveLength(1);
    expect(SILICON_PAYLOAD).toMatchObject({
      outfit: 'Silicon', minDrops: 1, maxDrops: 50, dropRate: 0.25, toughness: 5000,
    });

    const lead = MINABLES.get('lead')!;
    expect(lead.hull).toBe(720);
    expect(lead.randomHull).toBe(160);
    expect(lead.payloads[0]).toMatchObject({
      outfit: 'Lead', minDrops: 1, maxDrops: 32, dropRate: 0.25, toughness: 7000,
    });

    const siliconOutfit = OUTFITS.get('Silicon')!;
    expect(siliconOutfit).toMatchObject({
      name: 'Silicon', mass: 1, cost: 400,
      flotsamSprite: 'effect/flotsam silicon', minable: true,
    });
    expect(OUTFITS.get('Lead')).toMatchObject({ mass: 1, cost: 900 });
  });

  it('a payload line without drop bounds takes the reference\'s defaults', () => {
    // Minable.h:47-53: minDrops 0, maxDrops 1, dropRate .25, toughness 1.
    const root = parseData('minable "test"\n\tpayload "Ore"\n');
    const payload = parseMinablePayload(root.children[0]!.children[0]!);
    expect(payload).toEqual({
      outfit: 'Ore', minDrops: 0, maxDrops: 1, dropRate: 0.25, toughness: 1,
    });
  });
});

describe('createMinableStates (Minable.cpp:225-229)', () => {
  it('the hull is the attribute plus Random::Real() × the random hull', () => {
    const placements = [{ type: 'silicon', x: 10, y: -20 }];
    // rand 0 → the bare attribute; rand → 1 (exclusive in practice) → the
    // attribute + the random hull.
    expect(createMinableStates(placements, MINABLES, () => 0)[0]!.hull).toBe(360);
    expect(createMinableStates(placements, MINABLES, () => 1)[0]!.hull).toBeCloseTo(440, 9);
    expect(createMinableStates(placements, MINABLES, () => 0.5)[0]!.hull).toBe(400);
  });

  it('an unknown minable takes the 1000-hull placement default', () => {
    const [state] = createMinableStates(
      [{ type: 'mystery rock', x: 0, y: 0 }], MINABLES, () => 0.9,
    );
    expect(state!.hull).toBe(1000);
    expect(state!.type).toBe('mystery rock');
    expect(state!.depleted).toBe(false);
    expect(state!.prospecting).toBe(0);
  });

  it('the placement position carries through', () => {
    const [state] = createMinableStates(
      [{ type: 'lead', x: 123.5, y: -42.25 }], MINABLES, () => 0.5,
    );
    expect(state!.x).toBe(123.5);
    expect(state!.y).toBe(-42.25);
  });
});

describe('applyMinableHit (Minable.cpp:251, :322-326)', () => {
  it('accumulates the prospecting and damages the hull', () => {
    const [state] = createMinableStates([{ type: 'silicon', x: 0, y: 0 }], MINABLES, () => 0);
    // Hull 360, Mining-Laser-scale hits: 1.9 damage + 1 prospecting each.
    expect(applyMinableHit(state!, 1.9, 1)).toBe(false);
    expect(state!.hull).toBeCloseTo(358.1, 9);
    expect(state!.prospecting).toBe(1);
    expect(applyMinableHit(state!, 1.9, 1)).toBe(false);
    expect(state!.hull).toBeCloseTo(356.2, 9);
    expect(state!.prospecting).toBe(2);
  });

  it('hull below 0 destroys — and only once', () => {
    const [state] = createMinableStates([{ type: 'silicon', x: 0, y: 0 }], MINABLES, () => 0);
    expect(applyMinableHit(state!, 360, 0)).toBe(false); // hull exactly 0
    expect(state!.depleted).toBe(false);
    expect(applyMinableHit(state!, 0.5, 0)).toBe(true); // hull -0.5
    expect(state!.depleted).toBe(true);
    // A depleted instance takes no further damage (the field has it removed).
    expect(applyMinableHit(state!, 1000, 0)).toBe(false);
    expect(state!.hull).toBeCloseTo(-0.5, 9);
  });

  it('the destroying hit\'s prospecting feeds its own drop rolls', () => {
    // DoTakeDamage accumulates before the Move's destruction check reads it
    // (Minable.cpp:322-326 before :251).
    const [state] = createMinableStates([{ type: 'silicon', x: 0, y: 0 }], MINABLES, () => 0);
    applyMinableHit(state!, 100, 3);
    expect(applyMinableHit(state!, 300, 7)).toBe(true);
    expect(state!.prospecting).toBe(10);
  });
});

describe('rollPayloadDrops (Minable.cpp:265-283)', () => {
  it('the binomial draws between minDrops and maxDrops', () => {
    // Every Bernoulli trial succeeds (rand .2 < .25): amount = 1 + 49 = 50.
    expect(rollPayloadDrops([SILICON_PAYLOAD], 0, randAlways(0.2)))
      .toEqual([{ outfit: 'Silicon', count: 50 }]);
    // None succeed (rand .9 >= .25): the minDrops floor stands.
    expect(rollPayloadDrops([SILICON_PAYLOAD], 0, randAlways(0.9)))
      .toEqual([{ outfit: 'Silicon', count: 1 }]);
  });

  it('prospecting boosts the drop rate (Minable.cpp:268-271)', () => {
    // rate = .25 + .75 / (1 + 5000/prospecting); at prospecting 5000 the
    // rate is .625 — rand .5 succeeds, rand .7 does not.
    const boosted = randAlways(0.5);
    expect(rollPayloadDrops([SILICON_PAYLOAD], 5000, boosted))
      .toEqual([{ outfit: 'Silicon', count: 50 }]);
    expect(rollPayloadDrops([SILICON_PAYLOAD], 5000, randAlways(0.7)))
      .toEqual([{ outfit: 'Silicon', count: 1 }]);
    // Without prospecting the rate stays .25 — rand .5 fails.
    expect(rollPayloadDrops([SILICON_PAYLOAD], 0, randAlways(0.5)))
      .toEqual([{ outfit: 'Silicon', count: 1 }]);
  });

  it('a zero drop rate with no prospecting drops nothing', () => {
    const payload = { ...SILICON_PAYLOAD, dropRate: 0 };
    expect(rollPayloadDrops([payload], 0, randAlways(0.1))).toEqual([]);
  });

  it('keeps the payload order', () => {
    const payloads = [
      { outfit: 'A', minDrops: 2, maxDrops: 3, dropRate: 1, toughness: 1 },
      { outfit: 'B', minDrops: 0, maxDrops: 5, dropRate: 1, toughness: 1 },
    ];
    expect(rollPayloadDrops(payloads, 0, randAlways(0.5)))
      .toEqual([{ outfit: 'A', count: 3 }, { outfit: 'B', count: 5 }]);
  });
});

describe('spawnFlotsam (Minable.cpp:275-281, Flotsam.cpp:75-95)', () => {
  it('box-splits the drops at TONS_PER_BOX', () => {
    expect(FLOTSAM_TONS_PER_BOX).toBe(5);
    // rand .5: angle π, speed .25, lifetime floor(.5 × 3600) + 7200 = 9000.
    const boxes = spawnFlotsam([{ outfit: 'Silicon', count: 12 }], 100, 200, 0, 0, randAlways(0.5));
    expect(boxes.map(b => b.count)).toEqual([5, 5, 2]);
    for (const box of boxes) {
      expect(box.outfit).toBe('Silicon');
      expect(box.x).toBe(100);
      expect(box.y).toBe(200);
      expect(box.lifetime).toBe(9000);
      expect(box.fresh).toBe(true);
      expect(box.dead).toBe(false);
    }
    // The drift: cos(π) × .25 = -.25, sin(π) × .25 ≈ 0.
    expect(boxes[0]!.vx).toBeCloseTo(-0.25, 9);
    expect(boxes[0]!.vy).toBeCloseTo(0, 9);
  });

  it('carries the source velocity into the drift', () => {
    const [box] = spawnFlotsam([{ outfit: 'Lead', count: 5 }], 0, 0, 2, -1, randAlways(0.5));
    expect(box!.vx).toBeCloseTo(2 - 0.25, 9);
    expect(box!.vy).toBeCloseTo(-1, 9); // sin(π) ≈ 0
  });

  it('an exact multiple makes one full box', () => {
    const boxes = spawnFlotsam([{ outfit: 'Silicon', count: 5 }], 0, 0, 0, 0, randAlways(0.5));
    expect(boxes).toHaveLength(1);
    expect(boxes[0]!.count).toBe(5);
  });
});

describe('stepFlotsam (Flotsam.cpp:98-118, Engine.cpp:1880-1884)', () => {
  function box(overrides: Partial<FlotsamItem> = {}): FlotsamItem {
    return {
      outfit: 'Silicon', count: 5, x: 0, y: 0, vx: 1, vy: -2,
      lifetime: 100, fresh: false, dead: false, ...overrides,
    };
  }

  it('a fresh box does not move on its spawn step', () => {
    const item = box({ fresh: true });
    stepFlotsam([item]);
    expect(item.x).toBe(0);
    expect(item.y).toBe(0);
    expect(item.lifetime).toBe(100);
    expect(item.fresh).toBe(false);
  });

  it('drifts, drags and ages', () => {
    const item = box();
    stepFlotsam([item]);
    expect(item.x).toBe(1);
    expect(item.y).toBe(-2);
    expect(item.vx).toBeCloseTo(0.999, 9);
    expect(item.vy).toBeCloseTo(-1.998, 9);
    expect(item.lifetime).toBe(99);
  });

  it('dies when the lifetime reaches zero; dead boxes are skipped', () => {
    const item = box({ lifetime: 1 });
    stepFlotsam([item]);
    expect(item.dead).toBe(true);
    // A dead box takes no further steps.
    item.x = 50;
    stepFlotsam([item]);
    expect(item.x).toBe(50);
  });
});

describe('canPickUp / transferFlotsam (Ship.cpp:4424-4431, Flotsam.cpp:196-212)', () => {
  it('the free space must cover one unit\'s size', () => {
    expect(canPickUp(5, 5)).toBe(true);
    expect(canPickUp(4.9, 5)).toBe(false);
    expect(canPickUp(0, 0)).toBe(true);
  });

  it('a partial transfer leaves the box alive and stabilizes its velocity', () => {
    const item = { outfit: 'Silicon', count: 5, x: 0, y: 0, vx: 1, vy: 0, lifetime: 100, fresh: false, dead: false };
    // The collector at rest takes 3 of 5: velocity moves 3/5 of the way.
    const moved = transferFlotsam(item, () => 3, 0, 0);
    expect(moved).toBe(3);
    expect(item.count).toBe(2);
    expect(item.dead).toBe(false);
    expect(item.vx).toBeCloseTo(1 + (0 - 1) * (3 / 5), 9);
  });

  it('an emptied box is removed', () => {
    const item = { outfit: 'Silicon', count: 2, x: 0, y: 0, vx: 0, vy: 0, lifetime: 100, fresh: false, dead: false };
    expect(transferFlotsam(item, () => 2, 0, 0)).toBe(2);
    expect(item.count).toBe(0);
    expect(item.dead).toBe(true);
  });

  it('a refused transfer leaves the box and its velocity alone', () => {
    const item = { outfit: 'Silicon', count: 5, x: 0, y: 0, vx: 1, vy: 1, lifetime: 100, fresh: false, dead: false };
    expect(transferFlotsam(item, () => 0, 10, 10)).toBe(0);
    expect(item.count).toBe(5);
    expect(item.dead).toBe(false);
    expect(item.vx).toBe(1);
    expect(item.vy).toBe(1);
  });
});

// --- the full chain, headless against the real data -------------------------

function freshPilot(): PlayerInfo {
  const root = parseData(readFileSync('endless-sky/data/starts.txt', 'utf8'));
  const node = root.children.find(n => n.tokens[0] === 'start' && n.tokens[1] === 'default');
  if (!node) throw new Error('default scenario not found');
  const conditions = new ConditionsStore();
  const start = StartConditions.load(node, new ConditionsStore(), conditions);
  start.setState();
  const player = new PlayerInfo();
  player.new(start, new PilotProfile());
  player.setName('Elena', 'Voss');
  player.advanceDate();
  return player;
}

function shuttleModel() {
  const root = parseData(readFileSync(SHIPS_FILE, 'utf8'));
  const node = root.children.find(n => n.tokenOr(0) === 'ship' && n.tokenOr(1) === 'Shuttle');
  if (!node) throw new Error('ship "Shuttle" not found');
  return parseShip(node);
}

describe('the full harvest chain (real harvesting.txt + a real ship)', () => {
  it('mines silicon, drops flotsam, and the Shuttle holds exactly what fits', () => {
    const player = freshPilot();
    player.grantShip(shuttleModel(), 'Testbed'); // cargoSpace 20
    // The app's mass injection (src/app/Game.ts injectOutfitMassLookup) — the
    // harvest outfits first, then the human catalog; here the file's own.
    const massOf = (name: string) => OUTFITS.get(name)?.mass ?? 0;
    player.outfitMassOf = massOf;

    // A placed silicon minable, rand .5 → hull 360 + 40 = 400.
    const [minable] = createMinableStates(
      [{ type: 'silicon', x: 0, y: 0 }], MINABLES, () => 0.5,
    );
    expect(minable!.hull).toBe(400);

    // Two Mining-Laser-scale hits (prospecting 1 each): hull 400 → 0 →
    // depleted. (Mining Laser's own 1.9 damage would take 211 hits — the
    // arithmetic is the same, only the per-hit damage differs.)
    expect(applyMinableHit(minable!, 400, 1)).toBe(false);
    expect(applyMinableHit(minable!, 400, 1)).toBe(true);
    expect(minable!.prospecting).toBe(2);

    // The drop: rate = .25 + .75 / (1 + 5000/2) ≈ .2503; rand .2 < rate →
    // all 49 trials succeed → 1 + 49 = 50 units → 10 boxes of 5.
    const drops = rollPayloadDrops(MINABLES.get('silicon')!.payloads, minable!.prospecting, randAlways(0.2));
    expect(drops).toEqual([{ outfit: 'Silicon', count: 50 }]);
    const flotsam = spawnFlotsam(drops, 0, 0, 0, 0, randAlways(0.2));
    expect(flotsam).toHaveLength(10);
    expect(flotsam.every(b => b.count === 5)).toBe(true);

    // The collection pass (FlightScreen.collectFlotsam's loop, headless):
    // bound = free space >= unit size (mass 1); the hold's clamp takes
    // floor(freePrecise / mass) — the Shuttle's 20 tons hold exactly 20
    // mass-1 units, so 4 boxes land and 6 stay adrift.
    const unitSize = OUTFITS.get('Silicon')!.mass;
    let collected = 0;
    for (const box of flotsam) {
      if (!canPickUp(player.freeSpace(), unitSize)) continue;
      collected += transferFlotsam(
        box,
        (outfit, count) => player.addHarvestedOutfit(outfit, count),
        0, 0,
      );
    }
    expect(collected).toBe(20);
    expect(player.cargo.get('Silicon')).toBe(20);
    expect(player.freeSpace()).toBe(0);
    expect(flotsam.filter(b => b.dead)).toHaveLength(4);
    expect(flotsam.filter(b => !b.dead)).toHaveLength(6);
  });

  it('the hold clamp: at most floor(FreePrecise / mass) fit, mass 0 fits anything', () => {
    const player = freshPilot();
    player.grantShip(shuttleModel(), 'Testbed'); // 20 tons
    player.outfitMassOf = (name) => OUTFITS.get(name)?.mass ?? 0;

    // 30 requested, 20 fit (CargoHold.cpp:523-537).
    expect(player.addHarvestedOutfit('Silicon', 30)).toBe(20);
    expect(player.cargo.get('Silicon')).toBe(20);
    // Nothing left to fit.
    expect(player.addHarvestedOutfit('Silicon', 5)).toBe(0);

    // A mass-0 outfit is unclamped (the reference's Add skips the clamp).
    player.outfitMassOf = () => 0;
    expect(player.addHarvestedOutfit('TestMass0', 100)).toBe(100);
    expect(player.cargo.get('TestMass0')).toBe(100);
  });

  it('the harvest outfit\'s acquired day rides the hold entry', () => {
    const player = freshPilot();
    player.grantShip(shuttleModel(), 'Testbed'); // free space for the clamp
    player.outfitMassOf = (name) => OUTFITS.get(name)?.mass ?? 0;
    player.addHarvestedOutfit('Silicon', 3);
    const day = player.today();
    // The manifest carries the day (CargoHold entries — the trading panel's
    // sell values read it); the save round-trip guard is SaveLoad.test.ts.
    expect(player.cargo.serialize()).toEqual([['Silicon', [{ count: 3, boughtDay: day }]]]);
  });
});