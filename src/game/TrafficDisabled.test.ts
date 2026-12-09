// The traffic-combat DISABLE state (parity wave 2, item 1) + the combat
// rating write (item 2), walked headless against the real data files (the
// FleetCargo/JobBoard pattern).
//
// The contract these tests hold (the reference citations live in
// src/game/Traffic.ts / PlayerInfo.ts / FlightScreen.ts):
//   - the disabled boundary: Ship::CacheAttributes' minimum-hull computation
//     (Ship.cpp:4660-4677) on real hulls, and the IsDisabled check
//     (Ship.cpp:2914-2921 — hull below the threshold disables; hull below
//     zero destroys, Entity.cpp:237-240);
//   - the disabled ship's behavior: the drift-to-a-stop (Ship.cpp:5547-5548)
//     and the cannot-act gate (Ship.cpp:2973-2981) — stepTraffic's disabled
//     branch;
//   - the DISABLE event routing: Mission.doShipEvent → NPC.do (the #3
//     closure's gates — a synthetic "disable" npc block succeeds on the
//     bit, NPC.cpp:98; the bit is not player-only, NPC.cpp:481-484);
//   - the combat rating: PlayerInfo::HandleEvent's arm (PlayerInfo.cpp:
//     2891-2901 — (cost + 250000) / 500000 integer division, capped at 2e9),
//     the condition read and the save round-trip;
//   - the hail integration: a disabled enemy ship answers from its
//     government's hostile-disabled pool (Government.cpp:709-714) — the
//     flight view's hail site passes ship.disabled.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import { parseGovernmentNode, type GovernmentInfo } from '../data/GovernmentData.ts';
import { LoadedPhraseRegistry, parsePhraseFile, PHRASE_FILES } from '../data/PhraseData.ts';
import { parseShip, inheritFromBase, type Ship } from './Ship.ts';
import { parseOutfit, type Outfit } from './Outfit.ts';
import {
  assembleTrafficShip,
  crossesDisabledBoundary,
  minimumHullFor,
  totalCostFor,
  stepTraffic,
  type TrafficShip,
  type TrafficFleetTick,
  type TrafficStepContext,
} from './Traffic.ts';
import { applyWeaponDamage, type Combatant, type WeaponSpec } from './Weapons.ts';
import { SHIP_EVENT } from './NPC.ts';
import { ConditionsStore } from './ConditionsStore.ts';
import { parseConditionSet } from './ConditionSet.ts';
import { Mission, parseMission } from './Mission.ts';
import { PlayerInfo } from './PlayerInfo.ts';
import { PilotProfile } from './PilotProfile.ts';
import { StartConditions } from './StartConditions.ts';
import { serializePlayer, decodeSave, encodeSave, applySaveBlob } from './SaveLoad.ts';
import { Politics } from './Politics.ts';
import { hail, playerHailSubstitutions, type HailTarget } from './Hails.ts';
import { Date as GameDate } from '../util/Date.ts';
import type { PhraseRegistry } from './Phrase.ts';

const SHIPS_FILE = 'endless-sky/data/human/ships.txt';
const VARIANTS_FILE = 'endless-sky/data/human/variants.txt';
const STARTS_FILE = 'endless-sky/data/starts.txt';

// The outfit catalog — the same four files the flight view's catalog loads
// (the FleetCargo.test.ts pattern).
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

const SHIPS_ROOT = parseData(readFileSync(SHIPS_FILE, 'utf8'));
const VARIANTS_ROOT = parseData(readFileSync(VARIANTS_FILE, 'utf8'));

// A resolved hull: the model plus its default outfits resolved through the
// catalog (the traffic spawn's resolution, Traffic.ts instantiate). Variant
// names resolve the catalog's way (FleetData.loadShipCatalog :269-276): the
// variant node overrides, the base fills the rest.
function modelWithOutfits(name: string): { model: Ship; installed: { outfit: Outfit; count: number }[] } {
  let model: Ship;
  const variantNode = VARIANTS_ROOT.children.find(
    n => n.tokenOr(0) === 'ship' && n.tokenOr(2) === name,
  );
  if (variantNode) {
    const baseName = variantNode.tokenOr(1);
    const baseNode = SHIPS_ROOT.children.find(
      n => n.tokenOr(0) === 'ship' && n.tokenOr(1) === baseName,
    );
    if (!baseNode) throw new Error(`base ship "${baseName}" not found`);
    model = parseShip(variantNode);
    model.name = variantNode.tokenOr(2) || model.name;
    inheritFromBase(model, parseShip(baseNode));
  } else {
    const baseNode = SHIPS_ROOT.children.find(
      n => n.tokenOr(0) === 'ship' && n.tokenOr(1) === name,
    );
    if (!baseNode) throw new Error(`ship "${name}" not found`);
    model = parseShip(baseNode);
  }
  const installed: { outfit: Outfit; count: number }[] = [];
  for (const entry of model.outfits) {
    const outfit = CATALOG.get(entry.name);
    if (outfit) installed.push({ outfit, count: entry.count });
  }
  return { model, installed };
}

function trafficShip(name: string, personality: string[] = []): TrafficShip {
  const { model, installed } = modelWithOutfits(name);
  return assembleTrafficShip(model, installed, 'Pirate', personality, 0, 0, 0, 0, 0, 0, null);
}

// A step context with no fleet tick (no spawns) — the ships step alone.
function bareCtx(overrides: Partial<TrafficStepContext> = {}): TrafficStepContext {
  return {
    planets: [],
    minables: [],
    center: { x: 0, y: 0 },
    exitRadius: 3000,
    tick: null,
    visuals: [],
    rand: () => 0.5,
    ...overrides,
  };
}

// The real governments + the whole-tree phrase registry (the Hails.test.ts
// pattern), once per file run.
function realGovernments(): Map<string, GovernmentInfo> {
  const root = parseData(readFileSync('endless-sky/data/governments.txt', 'utf8'));
  const governments = new Map<string, GovernmentInfo>();
  for (const node of root.children) {
    if (node.tokenOr(0) !== 'government') continue;
    const gov = parseGovernmentNode(node);
    if (gov.name) governments.set(gov.name, gov);
  }
  return governments;
}
function loadPhraseRegistry(): PhraseRegistry {
  const registry = new LoadedPhraseRegistry();
  for (const url of PHRASE_FILES) {
    parsePhraseFile(parseData(readFileSync(`endless-sky/${url}`, 'utf8')), registry);
  }
  return registry;
}
const GOVERNMENTS = realGovernments();
const PHRASES = loadPhraseRegistry();
const POLITICS = new Politics(GOVERNMENTS);

function defaultScenario(): StartConditions {
  const root = parseData(readFileSync(STARTS_FILE, 'utf8'));
  const node = root.children.find(n => n.tokens[0] === 'start' && n.tokens[1] === 'default');
  if (!node) throw new Error('default scenario not found');
  const conditions = new ConditionsStore();
  const start = StartConditions.load(node, new ConditionsStore(), conditions);
  start.setState();
  return start;
}

function freshPilot(): PlayerInfo {
  const player = new PlayerInfo();
  player.new(defaultScenario(), new PilotProfile());
  player.setName('Elena', 'Voss');
  return player;
}

describe('the minimum-hull computation (Ship::CacheAttributes, Ship.cpp:4660-4677)', () => {
  it('computes the real hulls\' thresholds', () => {
    // Shuttle: hull 600, no threshold attribute — the default formula:
    // transition = 1/(1 + 0.0005×600) = 1/1.3; fraction = 0.1×(1−transition)
    // + 0.5×transition ≈ 0.4077; floor(600 × 0.4077) = 244.
    const shuttle = modelWithOutfits('Shuttle');
    expect(minimumHullFor(shuttle.model, shuttle.installed)).toBe(244);
    // Bulwark (human/ships.txt:822): "threshold percentage" .08 on hull 6500
    // → floor(6500 × 0.08) = 520.
    const bulwark = modelWithOutfits('Bulwark');
    expect(minimumHullFor(bulwark.model, bulwark.installed)).toBe(520);
    // Sparrow: hull 300 → floor(300 × 0.4478…) = 134.
    const sparrow = modelWithOutfits('Sparrow');
    expect(minimumHullFor(sparrow.model, sparrow.installed)).toBe(134);
  });

  it('reads the threshold attributes through the aggregated attributes', () => {
    // The formula reads "threshold percentage" / "absolute threshold" /
    // "hull threshold" off the aggregated attributes (the outfit sum) —
    // an "absolute threshold" wins over the percentage form.
    const { model, installed } = modelWithOutfits('Sparrow');
    model.attributes['absolute threshold'] = 42;
    model.attributes['threshold percentage'] = 0.5;
    expect(minimumHullFor(model, installed)).toBe(42);
    delete model.attributes['absolute threshold'];
    // With the percentage still set: floor(300 × 0.5) = 150.
    expect(minimumHullFor(model, installed)).toBe(150);
    delete model.attributes['threshold percentage'];
    // "hull threshold" adds after the floor: Sparrow's 134 + 6 = 140.
    model.attributes['hull threshold'] = 6;
    expect(minimumHullFor(model, installed)).toBe(140);
  });

  it('the assembled traffic ship carries its threshold', () => {
    const ship = trafficShip('Shuttle');
    expect(ship.minimumHull).toBe(244);
    expect(ship.disabled).toBe(false);
  });
});

describe('the disabled boundary (Ship::IsDisabled, Ship.cpp:2914-2921)', () => {
  // A combatant-shaped damage target mirroring the ship's live hull.
  function combatantOf(ship: TrafficShip): Combatant {
    return {
      id: 'test',
      x: 0, y: 0, vx: 0, vy: 0, radius: 16,
      shields: 0, maxShields: 0,
      hull: ship.minimumHull + 10, maxHull: ship.minimumHull + 10,
      dead: false,
    };
  }

  it('hull depletion disables, it does not destroy — at a real hull', () => {
    // The Shuttle: minimumHull 244. A hit that lands the hull just below
    // the threshold crosses the boundary (the DISABLE event's gate) while
    // the ship is very much alive — hull ≥ 0 is the destroyed boundary
    // (Entity.cpp:237-240), a different event (Ship.cpp:4713-4728).
    const ship = trafficShip('Shuttle');
    const combat = combatantOf(ship);
    // One point above the threshold: not disabled.
    combat.hull = ship.minimumHull + 0.5;
    expect(crossesDisabledBoundary(ship, combat.hull)).toBe(false);
    // A hit lands the hull below it: the boundary crosses, the ship is not
    // dead (hull ≥ 0), and the reference's wasDisabled gate (Ship.cpp:4713)
    // fires the DISABLE event on the TRANSITION only.
    const spec: WeaponSpec = {
      name: 'test', category: 'Guns', velocity: 300, randomVelocity: 0,
      lifetime: 2, randomLifetime: 0, reload: 1, inaccuracy: 0,
      inaccuracyDistribution: 'triangular', acceleration: 0, drag: 0,
      shieldDamage: 0, hullDamage: 10, minableDamage: 0, prospecting: 0,
      missileStrength: 0, antiMissile: 0, tractorBeam: 0, sprite: '',
      sound: '', ammo: null, hitEffect: '', range: 600, isBeam: false,
    };
    applyWeaponDamage(combat, spec);
    expect(combat.hull).toBe(ship.minimumHull - 9.5);
    expect(combat.dead).toBe(false);
    expect(crossesDisabledBoundary(ship, combat.hull)).toBe(true);
    // A second crossing does not re-fire (the ship is already disabled).
    ship.disabled = true;
    expect(crossesDisabledBoundary(ship, combat.hull)).toBe(false);
  });

  it('the boundary gates read inclusively where they say so — zero, the threshold, negative', () => {
    // hull >= 0 is inclusive: a hull of exactly zero still crosses (the
    // destroyed boundary is a different event). hull < minimumHull is
    // strict: the threshold itself does not cross. A negative hull is
    // below the destroyed boundary, not the disabled one.
    const ship = { disabled: false, minimumHull: 10 };
    expect(crossesDisabledBoundary(ship, 0)).toBe(true);
    expect(crossesDisabledBoundary(ship, 10)).toBe(false);
    expect(crossesDisabledBoundary(ship, -1)).toBe(false);
    // An already-disabled ship never re-crosses, whatever the hull.
    expect(crossesDisabledBoundary({ disabled: true, minimumHull: 10 }, 5)).toBe(false);
  });

  it('a disabled ship can still be finished off — hull below zero destroys', () => {
    // The reference's "disabled damage" defaults to hull damage (Weapon.cpp:
    // 403-406) and no served weapon states one, so damage keeps landing on
    // a disabled ship until the hull drops below zero (Entity.cpp:237-240)
    // — the DESTROY event, the flight view's 'destroyed' case.
    const ship = trafficShip('Shuttle');
    ship.disabled = true;
    const combat: Combatant = {
      id: 'test', x: 0, y: 0, vx: 0, vy: 0, radius: 16,
      shields: 0, maxShields: 0, hull: 10, maxHull: 600, dead: false,
    };
    const spec: WeaponSpec = {
      name: 'test', category: 'Guns', velocity: 300, randomVelocity: 0,
      lifetime: 2, randomLifetime: 0, reload: 1, inaccuracy: 0,
      inaccuracyDistribution: 'triangular', acceleration: 0, drag: 0,
      shieldDamage: 0, hullDamage: 50, minableDamage: 0, prospecting: 0,
      missileStrength: 0, antiMissile: 0, tractorBeam: 0, sprite: '',
      sound: '', ammo: null, hitEffect: '', range: 600, isBeam: false,
    };
    const result = applyWeaponDamage(combat, spec);
    expect(combat.hull).toBeLessThan(0);
    expect(result.destroyed).toBe(true);
    expect(combat.dead).toBe(true);
  });
});

describe('the disabled ship\'s behavior (stepTraffic)', () => {
  it('drifts to a stop under drag, ignoring its course', () => {
    // Ship::DoMovement's disabled arm (Ship.cpp:5547-5548): velocity ×=
    // 1 − dragForce, position integrates, no thrust, no turning.
    const ship = trafficShip('Shuttle');
    ship.disabled = true;
    // A course that would otherwise fly it somewhere (the drift branch
    // comes before the landing/roam branches), with both velocity
    // components nonzero — the decay and the integration read each.
    ship.state.x = 100;
    ship.state.y = 0;
    ship.state.vx = 10;
    ship.state.vy = 6;
    ship.state.speed = Math.hypot(10, 6);
    ship.state.facing = 0;
    const decay = 1 - ship.physics.dragForce;
    stepTraffic([ship], bareCtx());
    expect(ship.state.vx).toBeCloseTo(10 * decay, 9);
    expect(ship.state.vy).toBeCloseTo(6 * decay, 9);
    expect(ship.state.x).toBeCloseTo(100 + 10 * decay, 9);
    expect(ship.state.y).toBeCloseTo(6 * decay, 9);
    // The facing never turns (no steering command runs).
    expect(ship.state.facing).toBe(0);
    // Repeated steps bleed the speed toward zero (geometric decay — the
    // Shuttle's dragForce is small, so bound the walk generously).
    let steps = 0;
    while (ship.state.speed >= 0.01 && steps < 5000) {
      stepTraffic([ship], bareCtx());
      steps += 1;
    }
    expect(ship.state.speed).toBeLessThan(0.01);
    expect(steps).toBeLessThan(5000);
  });

  it('a disabled ship cancels its landing and stops mining', () => {
    // The reference cancels an in-progress landing when the ship is
    // disabled at the moment (Ship.cpp:5409-5411 — landingPlanet =
    // nullptr), and CannotAct (Ship.cpp:2973-2981) blocks every other
    // action — the mining behavior included.
    const ship = trafficShip('Shuttle');
    ship.disabled = true;
    ship.phase = 'landing';
    ship.target = { name: 'X', x: 5000, y: 0, radius: 100, inhabited: true, government: '' };
    ship.phaseCount = 0;
    ship.phaseTotal = 1.2;
    ship.state.x = 4000;
    stepTraffic([ship], bareCtx());
    // The landing ease did not run (the position did not move toward the
    // planet) — the ship drifted instead (it is at rest here).
    expect(ship.state.x).toBe(4000);
    expect(ship.dead).toBe(false);

    // A disabled mining ship does not acquire or fly to its asteroid.
    const miner = trafficShip('Sparrow (Miner)', ['mining', 'harvests']);
    miner.disabled = true;
    miner.state.x = 0;
    miner.state.y = 0;
    miner.state.facing = 0;
    const ctx = bareCtx({
      minables: [{ x: 200, y: 0, index: 0 }],
      miningView: { armed: () => true, engaged: () => false },
    });
    stepTraffic([miner], ctx);
    expect(miner.mineId).toBe(-1);
  });

  it('a non-disabled ship still mines — the gate order is the reference\'s', () => {
    // The same setup, ship enabled: the mining block acquires the minable
    // within 800 and ~45° of the heading (AI.cpp:3333-3347) and steers at
    // it (MoveToAttack, AI.cpp:3355).
    const miner = trafficShip('Sparrow (Miner)', ['mining', 'harvests']);
    miner.state.x = 0;
    miner.state.y = 0;
    miner.state.facing = 0; // facing up (−y)…
    // …so put the minable up and slightly right, inside the cone.
    const ctx = bareCtx({
      minables: [{ x: 100, y: -700, index: 3 }],
      miningView: { armed: () => true, engaged: () => false },
    });
    stepTraffic([miner], ctx);
    expect(miner.mineId).toBe(3);
    // Out of the acquire window: no target, no mining.
    const far = trafficShip('Sparrow (Miner)', ['mining', 'harvests']);
    far.state.facing = 0;
    stepTraffic([far], bareCtx({
      minables: [{ x: 5000, y: 0, index: 1 }],
      miningView: { armed: () => true, engaged: () => false },
    }));
    expect(far.mineId).toBe(-1);
  });
});

describe('the DISABLE event routing (Mission.cpp:1479-1487 → NPC.cpp:445-518)', () => {
  function disableMission(): Mission {
    // A synthetic "disable" objective — the grammar the 7 real disable
    // blocks use (the intro-scale ship form the build spawns).
    const root = parseData([
      'mission "Test Disable"',
      '\tnpc disable',
      '\t\tgovernment "Pirate"',
      '\t\tsystem "Anywhere"',
      '\t\tship "Sparrow" "Target"',
      '\ton complete',
      '\t\tpayment 100',
    ].join('\n'));
    return parseMission(root.children[0], new ConditionsStore());
  }

  it('a synthetic npc disable mission succeeds on the disable event', () => {
    const mission = disableMission();
    const npc = mission.npcs[0];
    expect(npc.succeedIf & SHIP_EVENT.DISABLE).toBeTruthy();
    const ship = npc.ships[0];
    // The mission is not satisfied before the event.
    expect(npc.hasSucceeded('Anywhere')).toBe(false);
    // The player's disable lands: the bit records, the NPC succeeds.
    const result = mission.doShipEvent(
      { ship, type: SHIP_EVENT.DISABLE, actorIsPlayer: true },
      'Anywhere',
    );
    expect(result.handled).toBe(true);
    expect(result.succeededNow).toBe(true);
    expect(ship.isDisabled).toBe(true);
  });

  it('the bit counts a traffic-vs-traffic disable too (not player-only)', () => {
    // NPC.cpp:481-484's player-only set excludes DISABLE — pirates
    // disabling each other records the bit the same way (the escort
    // convoy's accompany gate reads ship.isDisabled, NPC.cpp:543-553).
    const mission = disableMission();
    const npc = mission.npcs[0];
    const result = mission.doShipEvent(
      { ship: npc.ships[0], type: SHIP_EVENT.DISABLE, actorIsPlayer: false },
      'Anywhere',
    );
    expect(result.handled).toBe(true);
    expect(npc.ships[0].isDisabled).toBe(true);
    expect(npc.hasSucceeded('Anywhere')).toBe(true);
  });

  it('an accompanied escort disabled by pirates cannot succeed', () => {
    // The convoy block: accompany + save. An escort disabled stands
    // immobile (NPC.cpp:543-553) — the accompany gate fails it while the
    // mission lives (it fails outright only on the destroy).
    const root = parseData([
      'mission "Test Escort"',
      '\tnpc save accompany',
      '\t\tgovernment "Republic"',
      '\t\tsystem "Anywhere"',
      '\t\tship "Shuttle" "Escort"',
    ].join('\n'));
    const mission = parseMission(root.children[0], new ConditionsStore());
    const npc = mission.npcs[0];
    expect(npc.mustAccompany).toBe(true);
    expect(npc.hasSucceeded('Anywhere')).toBe(true); // alive and mobile
    npc.do({ ship: npc.ships[0], type: SHIP_EVENT.DISABLE, actorIsPlayer: false }, 'Anywhere');
    expect(npc.ships[0].isDisabled).toBe(true);
    expect(npc.hasSucceeded('Anywhere')).toBe(false);
    expect(npc.hasFailed()).toBe(false); // disable alone does not fail
  });
});

describe('the combat rating (PlayerInfo::HandleEvent, PlayerInfo.cpp:2891-2901)', () => {
  it('writes the formula on a real hull cost', () => {
    const player = freshPilot();
    // The Shuttle's total cost — the chassis plus its default outfits'
    // costs (Ship::Cost(), Ship.cpp:1612-1615 + the aggregation at
    // Ship.cpp:1065-1074); totalCostFor sums it the same way.
    const shuttle = modelWithOutfits('Shuttle');
    const cost = totalCostFor(shuttle.model, shuttle.installed);
    expect(cost).toBeGreaterThan(shuttle.model.cost); // the outfits add
    const expected = Math.trunc((cost + 250000) / 500000);
    player.addCombatRating(cost);
    expect(player.conditions.get('combat rating')).toBe(expected);
    // A second disable stacks (the reference reads the current value).
    player.addCombatRating(cost);
    expect(player.conditions.get('combat rating')).toBe(expected * 2);
  });

  it('the cheap hulls round down — the integer division is the reference\'s', () => {
    const player = freshPilot();
    // (cost + 250000) / 500000 truncates: a 180000 chassis alone gains
    // (430000)/500000 = 0 — the reference's int64 division (Ship.cpp:
    // 2899's Cost() + 250000 over 500000).
    player.addCombatRating(180000);
    expect(player.conditions.get('combat rating')).toBe(0);
    // 1,000,000: (1250000)/500000 = 2.5 → 2.
    player.addCombatRating(1000000);
    expect(player.conditions.get('combat rating')).toBe(2);
  });

  it('caps at 2e9', () => {
    const player = freshPilot();
    player.conditions.set('combat rating', 1_999_999_999);
    player.addCombatRating(10_000_000_000);
    expect(player.conditions.get('combat rating')).toBe(2_000_000_000);
  });

  it('mission conditions read the written rating', () => {
    // The "combat rating" gates the job files carry (e.g. the defend jobs'
    // `"combat rating" > 100`) read the plain condition entry — the store
    // the write lands in.
    const player = freshPilot();
    player.addCombatRating(50_000_000); // (50250000)/500000 = 100
    expect(player.conditions.get('combat rating')).toBe(100);
    const root = parseData('test\n\t"combat rating" > 100\n');
    const set = parseConditionSet(root.children[0], player.conditions);
    expect(set.evaluate()).toBe(0); // 100 is not > 100
    player.addCombatRating(50_000_000);
    expect(player.conditions.get('combat rating')).toBe(200);
    expect(set.evaluate()).toBe(1);
  });

  it('the rating survives save/load', () => {
    // The reference persists it through the conditions store (PlayerInfo::
    // Save); this build's blob carries the conditions the same way — and
    // the harvested record rides along (SaveLoad.ts).
    const player = freshPilot();
    player.addCombatRating(5_000_000); // (5250000)/500000 = 10
    player.recordHarvest('Silicon');
    const blob = serializePlayer(player, 'space');
    const decoded = decodeSave(encodeSave(blob));
    expect(decoded).not.toBeNull();
    const restored = freshPilot();
    applySaveBlob(restored, decoded!, { ships: [], start: null });
    expect(restored.conditions.get('combat rating')).toBe(10);
    expect(restored.harvested.get(player.systemName)?.has('Silicon')).toBe(true);
  });
});

describe('the hail integration (Government::GetHail, Government.cpp:709-714)', () => {
  it('a disabled enemy ship answers from the hostile-disabled pool', () => {
    // The flight view's hail site passes ship.disabled (FlightScreen.ts) —
    // a pirate traffic ship disabled in combat answers from the Pirate
    // government's hostile-disabled phrase, the real data rendering
    // non-empty (the pool the wave-1 tests exercised only synthetically).
    const ship = trafficShip('Sparrow');
    ship.government = 'Pirate';
    ship.givenName = 'Hostile';
    expect(ship.disabled).toBe(false);
    // Cross the boundary the way combat does.
    ship.disabled = crossesDisabledBoundary(ship, ship.minimumHull - 1);
    expect(ship.disabled).toBe(true);

    const target: HailTarget = {
      government: ship.government,
      givenName: ship.givenName,
      personality: ship.personality,
      category: 'Interceptor',
      isDisabled: ship.disabled,
    };
    const context = {
      governments: GOVERNMENTS,
      politics: POLITICS,
      phrases: PHRASES,
      substitutions: playerHailSubstitutions({
        firstName: 'Tester',
        lastName: 'Testerson',
        systemName: 'Anywhere',
        previousSystem: '',
        previousPlanet: '',
        date: new GameDate(16, 11, 3013),
        flagship: { givenName: 'Testbed', modelName: 'Arrow' },
      }),
      rand: () => 0.5,
    };
    const outcome = hail(target, context);
    expect(outcome.kind).toBe('ship');
    if (outcome.kind !== 'ship') return;
    // The hostile-disabled pool renders — and differs from the hostile one
    // (the two pools are distinct phrases in the data, same context).
    expect(outcome.text.length).toBeGreaterThan(0);
    const enabled = hail({ ...target, isDisabled: false }, context);
    if (enabled.kind === 'ship')
      expect(outcome.text).not.toBe(enabled.text);
  });
});
