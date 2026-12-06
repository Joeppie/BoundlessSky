// Cargo and passengers — the reference's CargoHold mission reservations
// (CargoHold.cpp:565-584), the HasSpace acceptance gate (Mission.cpp:1074-1089),
// the blocked message's "<capacity>" text (BlockedMessage, Mission.cpp:1186-1236)
// and the on-complete require gate (MissionAction.cpp:255-292). Like
// MissionLine.test.ts, walked headless against the real data files.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import { parseIntroMissionPool, type MissionPool } from '../data/MissionData.ts';
import { parseMission, type Mission } from './Mission.ts';
import { pickMissionOffer, buildOfferList, PLANET_MENU_SURFACE } from './MissionPool.ts';
import { buildMissionMarkers } from './MissionMap.ts';
import { ConditionsStore } from './ConditionsStore.ts';
import { PlayerInfo } from './PlayerInfo.ts';
import { PilotProfile } from './PilotProfile.ts';
import { StartConditions } from './StartConditions.ts';
import { parseShip } from './Ship.ts';
import { Economy } from './Economy.ts';
import { tradePrice } from './Erf.ts';
import type { UniverseEntry } from '../data/UniverseData.ts';
import type { Commodity } from '../data/CommoditiesData.ts';

const INTRO_FILE = 'endless-sky/data/human/intro missions.txt';
const SHIPS_FILE = 'endless-sky/data/human/ships.txt';
const STARTS_FILE = 'endless-sky/data/starts.txt';

function introRoot() {
  return parseData(readFileSync(INTRO_FILE, 'utf8'));
}

function defaultScenario(): StartConditions {
  const root = parseData(readFileSync(STARTS_FILE, 'utf8'));
  const node = root.children.find(n => n.tokens[0] === 'start' && n.tokens[1] === 'default');
  if (!node) throw new Error('default scenario not found');
  const conditions = new ConditionsStore();
  const start = StartConditions.load(node, new ConditionsStore(), conditions);
  start.setState();
  return start;
}

function shipModel(name: string) {
  const root = parseData(readFileSync(SHIPS_FILE, 'utf8'));
  const node = root.children.find(n => n.tokenOr(0) === 'ship' && n.tokenOr(1) === name);
  if (!node) throw new Error(`ship "${name}" not found`);
  return parseShip(node);
}

function freshPilot(): PlayerInfo {
  const player = new PlayerInfo();
  player.new(defaultScenario(), new PilotProfile());
  player.setName('Elena', 'Voss');
  player.advanceDate();
  return player;
}

function poolFor(player: PlayerInfo): MissionPool {
  return parseIntroMissionPool(introRoot(), player.conditions);
}

// A single pick: build the offerable list for the planet (the CreateMissions
// equivalent — PlayerInfo.cpp:4839-4876, once per landing) and pick from it
// (the MissionToOffer equivalent — :2554-2568) on the planet menu's surface
// (the spaceport and landing endpoints — the menu stands in for the
// reference's two panels; the shipyard guards ride the built list but the
// menu never offers them). Mirrors the app's two-phase offer step; the
// once-per-landing roll semantics are pinned in MissionLine.test.ts.
function pickAt(pool: MissionPool, planet: string, player: PlayerInfo) {
  return pickMissionOffer(buildOfferList(pool, planet, player), player, PLANET_MENU_SURFACE);
}

// A pilot with a ship and Intro [0] accepted, with the pool bound to the
// player's conditions.
function pilotWithIntro(ship: string): { player: PlayerInfo; intro: Mission } {
  const player = freshPilot();
  player.grantShip(shipModel(ship), 'Testbed');
  const p = poolFor(player);
  const intro = p.missions.find(m => m.name === 'Intro [0]')!;
  player.acceptMission(intro);
  return { player, intro };
}

describe('Fleet capacity (UpdateCargoCapacities, PlayerInfo.cpp:1696-1712)', () => {
  it('reads the ships\' cargo space, bunks and crew from the real ships.txt', () => {
    const shuttle = shipModel('Shuttle');
    expect(shuttle.category).toBe('Transport');
    expect(shuttle.bunks).toBe(6);
    expect(shuttle.requiredCrew).toBe(1);
    expect(shuttle.cargoSpace).toBe(20);
    const clipper = shipModel('Clipper');
    expect(clipper.category).toBe('Light Freighter');
    expect(clipper.bunks).toBe(9);
    expect(clipper.cargoSpace).toBe(70);
  });

  it('sums the fleet — each ship contributes its cargo space and bunks − crew', () => {
    const player = freshPilot();
    player.grantShip(shipModel('Shuttle'), 'One');
    expect(player.cargoSpace()).toBe(20);
    expect(player.bunkSpace()).toBe(5); // 6 bunks − 1 required crew
    player.grantShip(shipModel('Clipper'), 'Two');
    expect(player.cargoSpace()).toBe(90);
    expect(player.bunkSpace()).toBe(11); // 5 + (9 bunks − 3 required crew)
  });
});

describe('Mission cargo and passenger reservations (CargoHold::AddMissionCargo)', () => {
  it('reserves on accept and releases on complete', () => {
    const { player } = pilotWithIntro('Clipper');
    // Complete Intro [0] (1 passenger) at New Greenland.
    const events = player.checkLanded('New Greenland');
    expect(events[0].kind).toBe('completed');
    expect(player.missionPassengers.size).toBe(0);

    // Intro [1 Freighter]: 48 tons of vaccines + James.
    const pool = poolFor(player);
    const pick = pickAt(pool, 'New Greenland', player);
    expect(pick?.mission.name).toBe('Intro [1 Freighter]');
    expect(pick?.blocked).toBe(false);
    player.acceptMission(pick!.mission);
    expect(player.missionCargo.get('Intro [1 Freighter]')).toEqual({ commodity: 'vaccines', size: 48 });
    expect(player.missionPassengers.get('Intro [1 Freighter]')).toBe(1);
    expect(player.missionCargoSize()).toBe(48);

    // Delivered at Heartland: the reservation is released (RemoveMissionCargo).
    player.checkLanded('Heartland');
    expect(player.missionCargo.size).toBe(0);
    expect(player.missionPassengers.size).toBe(0);
  });

  it('a reservation eats the space the next mission needs', () => {
    // The Clipper holds 70 tons. Intro [1 Freighter]'s 48 aboard, Intro [2
    // Freighter]'s 34 raw eel no longer fit (48 + 34 > 70) — Free() subtracts
    // the mission cargo (CargoHold.cpp:190-196) — and they fit again once the
    // delivery releases the 48.
    const player = freshPilot();
    player.grantShip(shipModel('Clipper'), 'Hold');
    const pool = poolFor(player);
    const intro = pool.missions.find(m => m.name === 'Intro [0]')!;
    player.acceptMission(intro);
    player.checkLanded('New Greenland');
    const freighter = pool.missions.find(m => m.name === 'Intro [1 Freighter]')!;
    player.acceptMission(freighter);
    const rush = pool.missions.find(m => m.name === 'Intro [2 Freighter]')!;
    expect(rush.cargoSize).toBe(34);
    expect(player.hasSpace(rush)).toBe(false);
    player.checkLanded('Heartland'); // completes [1 Freighter], releases 48
    expect(player.hasSpace(rush)).toBe(true);
  });

  it('the family of five needs five bunks — Arrow\'s four block the transport tier', () => {
    // The Arrow: 5 bunks − 1 crew = 4. Intro [1 Transport] carries 5:
    // offerable (toOffer passes) but not acceptable (HasSpace fails) — the
    // blocked pick, with the reference's capacity wording.
    const player = freshPilot();
    player.grantShip(shipModel('Arrow'), 'Small');
    const pool = poolFor(player);
    const intro = pool.missions.find(m => m.name === 'Intro [0]')!;
    player.acceptMission(intro);
    player.checkLanded('New Greenland');

    const transport = pool.missions.find(m => m.name === 'Intro [1 Transport]')!;
    expect(transport.canOfferAt('New Greenland', player)).toBe(true);
    expect(transport.canAccept(player)).toBe(false); // 5 passengers > 4 bunks
    const pick = pickAt(pool, 'New Greenland', player);
    expect(pick?.mission.name).toBe('Intro [1 Transport]');
    expect(pick?.blocked).toBe(true);
    // BlockedMessage: one bunk short → "another bunk" (Mission.cpp:1207-1213).
    expect(player.capacityText(transport)).toBe('another bunk');

    // The Shuttle (6 bunks − 1 crew = 5) fits exactly — the offer conversation's
    // "your shuttlecraft has plenty of bunks".
    const roomy = freshPilot();
    roomy.grantShip(shipModel('Shuttle'), 'Roomy');
    const pool2 = poolFor(roomy);
    const intro2 = pool2.missions.find(m => m.name === 'Intro [0]')!;
    roomy.acceptMission(intro2);
    roomy.checkLanded('New Greenland');
    const transport2 = pool2.missions.find(m => m.name === 'Intro [1 Transport]')!;
    expect(transport2.canAccept(roomy)).toBe(true);
    expect(roomy.capacityText(transport2)).toBe('no additional space');
  });

  it('capacityText words every shortfall the reference\'s way', () => {
    const player = freshPilot();
    player.grantShip(shipModel('Shuttle'), 'Testbed'); // 20 tons, 5 bunks
    const mk = (body: string): Mission =>
      parseMission(parseData(`mission "Test Cap"\n${body}\n`).children.find(n => n.tokenOr(0) === 'mission')!, player.conditions);

    const both = mk('\tpassengers 9\n\tcargo "iron" 999\n');
    expect(player.capacityText(both)).toBe('4 more bunks and 979 more tons of cargo space');
    const bunksOnly = mk('\tpassengers 6\n');
    expect(player.capacityText(bunksOnly)).toBe('another bunk');
    const cargoOnly = mk('\tcargo "iron" 21\n');
    expect(player.capacityText(cargoOnly)).toBe('another ton of cargo space');
    const none = mk('');
    expect(player.capacityText(none)).toBe('no additional space');
  });
});

describe('The commodity inventory (CargoHold\'s commodity store + TradingPanel::Buy)', () => {
  // u1 = 1/4, u2 = 1/4: Box-Muller's cos(π/2) ≈ 6e-17 — the day-step's drift
  // term lands at ~1e-13 tons (Economy.test.ts carries the same generator).
  const ZERO_DRIFT = () => 0.25;

  const FOOD: Commodity = { name: 'Food', special: false, low: 100, high: 600 };

  function tradingEconomy(supply: number): Economy {
    const universe = new Map<string, UniverseEntry>([
      ['A', {
        name: 'A', pos: { x: 0, y: 0 }, links: [], government: '',
        trade: [{ commodity: 'Food', base: 231 }],
      }],
    ]);
    const economy = new Economy([FOOD], universe);
    economy.setSupply('A', 'Food', supply);
    return economy;
  }

  it('commodities eat the free space but never block mission cargo', () => {
    // The reference's Free() + CommoditiesSize() cancellation
    // (Mission.cpp:1074-1089 over CargoHold.cpp:175-196): the HasSpace
    // formula adds the commodity space back, so the mission tons compete
    // with the EMPTY hold — commodities and the fleet hold's spare outfits
    // do not.
    const player = freshPilot();
    player.grantShip(shipModel('Clipper'), 'Hold'); // 70 tons
    const mk = (cargo: number): Mission =>
      parseMission(parseData(`mission "Test Cargo"\n\tcargo "iron" ${cargo}\n`).children.find(n => n.tokenOr(0) === 'mission')!, player.conditions);
    const mission = mk(20);

    expect(player.addCommodity('Food', 50)).toBe(50);
    expect(player.freeSpace()).toBe(20); // the commodities eat the free space
    expect(player.missionCargoRoom()).toBe(70); // ...but not the mission room
    expect(player.hasSpace(mission)).toBe(true);
    expect(player.capacityText(mission)).toBe('no additional space');

    // The fleet hold's spare outfits DO eat the mission room (the harvest
    // chain's flotsam, src/game/Harvest.ts).
    player.outfitMassOf = () => 1;
    player.cargo.add('TestOutfit', 10, player.today());
    expect(player.missionCargoRoom()).toBe(60);
    expect(player.hasSpace(mk(60))).toBe(true);
    expect(player.hasSpace(mk(61))).toBe(false);
  });

  it('add/remove clamp to the hold (CargoHold.cpp:508-550)', () => {
    const player = freshPilot();
    player.grantShip(shipModel('Shuttle'), 'Testbed'); // 20 tons
    // A positive amount clamps to the free space and reports what moved.
    expect(player.addCommodity('Food', 30)).toBe(20);
    expect(player.getCommodity('Food')).toBe(20);
    expect(player.addCommodity('Food', 5)).toBe(0); // the hold is full
    // A negative amount removes and reports signed.
    expect(player.addCommodity('Food', -5)).toBe(-5);
    expect(player.getCommodity('Food')).toBe(15);
    // Removal clamps to what is held.
    expect(player.removeCommodity('Food', 25)).toBe(15);
    expect(player.getCommodity('Food')).toBe(0);
    expect(player.commoditiesSize()).toBe(0);
  });

  it('the cost basis averages per ton with the C++ truncation', () => {
    // PlayerInfo.cpp:1667-1688: the basis is the total spent on the tons
    // still held; GetBasis divides by the total and the C++ integer division
    // truncates toward zero.
    const player = freshPilot();
    player.grantShip(shipModel('Shuttle'), 'Testbed'); // the free space to hold in
    player.adjustBasis('Food', 1005);
    player.addCommodity('Food', 10);
    expect(player.getBasis('Food')).toBe(100); // trunc(1005 / 10)
    expect(player.getBasis('Food', 5)).toBe(502); // trunc(1005 × 5 / 10)
    expect(player.getBasis('Metal')).toBe(0); // holds none
  });

  it('buying moves credits and the hold, records no supply shift', () => {
    // TradingPanel.cpp:322-330: the amount clamps to the free space AND the
    // credits (integer division); AddPurchase ignores non-negative tons
    // (GameData.cpp:461-466) — buying never moves the price mid-day.
    const player = freshPilot();
    player.grantShip(shipModel('Shuttle'), 'Testbed'); // 20 tons
    player.account.credits = 10_000;
    const economy = tradingEconomy(1000);
    const price = economy.trade('A', 'Food'); // supply 1000 → 226
    expect(price).toBe(tradePrice(231, 1000));

    const bought = player.buyCommodity(economy, 'A', 'Food', 10);
    expect(bought).toEqual({ tons: 10, price });
    expect(player.getCommodity('Food')).toBe(10);
    expect(player.account.credits).toBe(10_000 - 10 * price);
    expect(player.getBasis('Food')).toBe(price);
    // The supply does not move, and nothing is recorded for the next step.
    expect(economy.supply('A', 'Food')).toBe(1000);
    expect(economy.pendingPurchases()).toEqual([]);

    // The credits clamp: trunc(credits / price) tons at most.
    player.account.credits = 500;
    const small = player.buyCommodity(economy, 'A', 'Food', 10);
    expect(small!.tons).toBe(Math.trunc(500 / price));

    // The free-space clamp.
    player.account.credits = 10_000;
    expect(player.buyCommodity(economy, 'A', 'Food', 100)!.tons).toBe(8); // 20 − 10 − 2 left

    // A system that does not trade the commodity refuses (price 0).
    expect(player.buyCommodity(economy, 'B', 'Food', 1)).toBeNull();
  });

  it('selling credits the account and raises the supply at the next step', () => {
    // TradingPanel.cpp:331-339 + GameData.cpp:461-466: the signed (negative)
    // amount is recorded; the supply RAISE lands at the next day step.
    const player = freshPilot();
    player.grantShip(shipModel('Shuttle'), 'Testbed');
    player.account.credits = 10_000;
    const economy = tradingEconomy(1000);
    const price = economy.trade('A', 'Food');
    player.buyCommodity(economy, 'A', 'Food', 10);
    player.account.credits = 0; // isolate the sale's credit

    const sold = player.sellCommodity(economy, 'A', 'Food', -10);
    expect(sold).toEqual({ tons: -10, price });
    expect(player.getCommodity('Food')).toBe(0);
    expect(player.account.credits).toBe(10 * price);
    // The basis of the sold tons left the record.
    expect(player.getBasis('Food')).toBe(0);
    // The deferred purchase is on the books.
    expect(economy.pendingPurchases()).toEqual([['A', 'Food', -10]]);
    // The supply has NOT moved yet.
    expect(economy.supply('A', 'Food')).toBe(1000);

    // One day step: phase 1 applies the sale (supply - (-10) = 1010),
    // phase 2 keeps .89 of it.
    economy.step(ZERO_DRIFT);
    expect(economy.supply('A', 'Food')).toBeCloseTo(1010 * 0.89, 6);
    expect(economy.pendingPurchases()).toEqual([]);

    // A sale never exceeds what is held (max(amount, -Get)).
    expect(player.sellCommodity(economy, 'A', 'Food', -99)!.tons).toBe(0);
  });
});

describe('The require gate (MissionAction.cpp:255-292)', () => {
  it('Intro [2.1 Interceptor] needs five tons of silicon — the visit dialog explains', () => {
    const player = freshPilot();
    player.grantShip(shipModel('Arrow'), 'Small'); // 4 bunks >= the 1 passenger
    const pool = poolFor(player);
    // The chain state the mission gates on.
    player.conditions.add('Intro [2 Interceptor]: done', 1);
    const mining = pool.missions.find(m => m.name === 'Intro [2.1 Interceptor]')!;
    expect(mining.canOfferAt('Ingot', player)).toBe(true);
    player.acceptMission(mining);
    expect(mining.onComplete.required.get('Silicon')).toBe(5);
    expect(mining.isSatisfiedNow(player)).toBe(false);

    // Landed on the destination without silicon: not completable — the
    // on-visit dialog fires instead (the reference's exact text), and the
    // mission stays active.
    const events = player.checkLanded('New Sahara');
    expect(events.length).toBe(1);
    expect(events[0].kind).toBe('visited');
    if (events[0].kind !== 'visited') throw new Error('unreachable');
    expect(events[0].text).toContain('five tons of silicon');
    expect(player.conditions.get('Intro [2.1 Interceptor]: active')).toBe(1);

    // With the silicon in the hold, the same landing completes it. The gate
    // reads the OUTFIT holdings (measured 2026-12-06: `require` resolves
    // through GameData::Outfits() — Silicon is the harvest outfit
    // harvesting.txt:178 defines), and the fleet hold is fed directly here —
    // the mining chain (src/game/Harvest.ts) is what fills it in play.
    player.cargo.add('Silicon', 5, player.today());
    expect(mining.isSatisfiedNow(player)).toBe(true);
    const done = player.checkLanded('New Sahara');
    expect(done[0].kind).toBe('completed');
    expect(player.conditions.get('Intro [2.1 Interceptor]: done')).toBe(1);
  });

  it('a require of 0 means must not have', () => {
    const player = freshPilot();
    const root = parseData(`
mission "Test Require"
	source "A"
	destination "B"
	on complete
		require "TestCommodity" 0
		payment 100
`);
    const node = root.children.find(n => n.tokenOr(0) === 'mission')!;
    const mission = parseMission(node, player.conditions);
    player.acceptMission(mission);
    expect(mission.canCompleteAt('B', player)).toBe(true); // holds none
    player.cargo.add('TestCommodity', 1, player.today());
    expect(mission.canCompleteAt('B', player)).toBe(false); // must NOT have
    player.cargo.remove('TestCommodity', 1);
    expect(player.meetsRequirements(mission.onComplete.required)).toBe(true);
  });

  it('a positive require needs the outfits in the fleet', () => {
    const player = freshPilot();
    expect(player.meetsRequirements(new Map([['Silicon', 5]]))).toBe(false);
    player.cargo.add('Silicon', 5, player.today());
    expect(player.meetsRequirements(new Map([['Silicon', 5]]))).toBe(true);
    player.cargo.remove('Silicon', 1);
    expect(player.meetsRequirements(new Map([['Silicon', 5]]))).toBe(false);
  });
});

describe('Map markers (MapPanel::DrawMissions, MapPanel.cpp:1713-1788)', () => {
  it('builds one marker per accepted mission at the destination system', () => {
    const { player } = pilotWithIntro('Shuttle');
    const index = new Map([
      ['New Greenland', 'Alpha Centauri'],
      ['New China', 'Beta Centauri'],
    ]);
    const markers = buildMissionMarkers(player, index, (m) => m.name);
    // The gap-#4 shape: the kind, the deadline daysLeft (Intro [0] carries
    // none) and the per-system 30° angle index (MapPanel.cpp:204-208).
    expect(markers).toEqual([
      { system: 'Alpha Centauri', kind: 'destination', satisfied: true, daysLeft: null, name: 'Intro [0]', angleIndex: 1 },
    ]);
  });

  it('marks an unsatisfiable mission on the blocked rung and skips the invisible', () => {
    const player = freshPilot();
    const root = parseData(`
mission "Test Marker"
	source "A"
	destination "B"
	to complete
		never
mission "Test Hidden"
	invisible
	source "A"
	destination "C"
`);
    const nodes = root.children.filter(n => n.tokenOr(0) === 'mission');
    const shown = parseMission(nodes[0], player.conditions);
    const hidden = parseMission(nodes[1], player.conditions);
    player.acceptMission(shown);
    player.acceptMission(hidden);
    const index = new Map([['B', 'Sys B'], ['C', 'Sys C']]);
    const markers = buildMissionMarkers(player, index, (m) => m.title);
    expect(markers).toEqual([
      { system: 'Sys B', kind: 'destination', satisfied: false, daysLeft: null, name: 'Test Marker', angleIndex: 1 },
    ]);
  });

  it('a marker the planet index does not resolve is skipped', () => {
    const { player } = pilotWithIntro('Shuttle');
    expect(buildMissionMarkers(player, new Map(), (m) => m.name)).toEqual([]);
  });
});