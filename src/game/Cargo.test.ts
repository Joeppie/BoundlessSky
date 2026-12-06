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
import { pickMissionOffer } from './MissionPool.ts';
import { buildMissionMarkers } from './MissionMap.ts';
import { ConditionsStore } from './ConditionsStore.ts';
import { PlayerInfo } from './PlayerInfo.ts';
import { PilotProfile } from './PilotProfile.ts';
import { StartConditions } from './StartConditions.ts';
import { parseShip } from './Ship.ts';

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
    const pick = pickMissionOffer(pool, 'New Greenland', player);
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
    const pick = pickMissionOffer(pool, 'New Greenland', player);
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

    // With the silicon in the hold, the same landing completes it. (Nothing
    // mines in this build — the hold is fed directly here, as a mining
    // implementation would; docs/LIMITS.md.)
    player.commodities.set('Silicon', 5);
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
    player.commodities.set('TestCommodity', 1);
    expect(mission.canCompleteAt('B', player)).toBe(false); // must NOT have
    player.commodities.delete('TestCommodity');
    expect(player.meetsRequirements(mission.onComplete.required)).toBe(true);
  });

  it('a positive require needs the tons in the hold', () => {
    const player = freshPilot();
    expect(player.meetsRequirements(new Map([['Silicon', 5]]))).toBe(false);
    player.commodities.set('Silicon', 5);
    expect(player.meetsRequirements(new Map([['Silicon', 5]]))).toBe(true);
    player.commodities.set('Silicon', 4);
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