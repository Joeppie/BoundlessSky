// Fleet cargo — the per-ship holds, the takeoff distribution/overflow
// (PlayerInfo.cpp:1927 DistributeCargo, :2001-2100 the leftover block), the
// fleet capacity summing (UpdateCargoCapacities, :1696-1712), the cargo term
// of Ship::Mass() (Ship.cpp:3726-3729) and the ship-hold save/load. Like
// Cargo.test.ts, walked headless against the real data files.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import { parseOutfit, type Outfit } from './Outfit.ts';
import { parseMission, type Mission } from './Mission.ts';
import { ConditionsStore } from './ConditionsStore.ts';
import { PlayerInfo, createShipHold } from './PlayerInfo.ts';
import { PilotProfile } from './PilotProfile.ts';
import { StartConditions } from './StartConditions.ts';
import { parseShip, type Ship } from './Ship.ts';
import { resolveOwnedOutfits, physicsInputs } from './ShipInfo.ts';
import { makeShipPhysics } from './FlightSim.ts';
import { serializePlayer, decodeSave, encodeSave, applySaveBlob } from './SaveLoad.ts';

const SHIPS_FILE = 'endless-sky/data/human/ships.txt';
const STARTS_FILE = 'endless-sky/data/starts.txt';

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

function shipModel(name: string): Ship {
  const root = parseData(readFileSync(SHIPS_FILE, 'utf8'));
  const node = root.children.find(n => n.tokenOr(0) === 'ship' && n.tokenOr(1) === name);
  if (!node) throw new Error(`ship "${name}" not found`);
  return parseShip(node);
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

function freshPilot(): PlayerInfo {
  const player = new PlayerInfo();
  player.new(defaultScenario(), new PilotProfile());
  player.setName('Elena', 'Voss');
  player.advanceDate();
  return player;
}

// A mission parsed from an inline body — the Cargo.test.ts pattern.
function mission(player: PlayerInfo, name: string, body: string): Mission {
  const root = parseData(`mission "${name}"\n${body}\n`);
  const node = root.children.find(n => n.tokenOr(0) === 'mission')!;
  return parseMission(node, player.conditions);
}

const CLIPPER = shipModel('Clipper'); // 70 tons, 9 bunks − 3 crew = 6
const SHUTTLE = shipModel('Shuttle'); // 20 tons, 6 bunks − 1 crew = 5

describe("per-ship holds at accept (AddMissionCargo's placement, CargoHold.cpp:565-576)", () => {
  it('the hold is sized to the ship: cargo space and bunks − required crew', () => {
    const player = freshPilot();
    player.grantShip(CLIPPER, 'Hold');
    player.grantShip(SHUTTLE, 'Roomy');
    // Ship.cpp:1136 sets the cargo size; DistributeCargo's SetBunks
    // (PlayerInfo.cpp:2133/:2147) sets bunks − crew (no hired-crew model).
    expect(player.ships[0].hold.size).toBe(70);
    expect(player.ships[0].hold.bunks).toBe(6);
    expect(player.ships[1].hold.size).toBe(20);
    expect(player.ships[1].hold.bunks).toBe(5);
    // The fleet capacity reads the holds (UpdateCargoCapacities' sum).
    expect(player.cargoSpace()).toBe(90);
    expect(player.bunkSpace()).toBe(11);
    expect(player.largestCargoHold()).toBe(70);
  });

  it('a single ship takes the mission\'s cargo and passengers', () => {
    const player = freshPilot();
    player.grantShip(CLIPPER, 'Hold');
    const cargo = mission(player, 'Test Cargo', '\tcargo "iron" 48\n\tpassengers 1\n');
    player.acceptMission(cargo);
    const hold = player.ships[0].hold;
    // AddMissionCargo's order: the cargo tons and the passengers both land
    // (CargoHold.cpp:570-573); the placement clamps to the hold.
    expect(hold.getMissionCargo('Test Cargo')).toBe(48);
    expect(hold.getPassengers('Test Cargo')).toBe(1);
    expect(hold.free(() => 0)).toBe(70 - 48);
    expect(hold.bunksFree()).toBe(5);
    // The fleet-level reservation keeps the FULL share (the gating record).
    expect(player.missionCargo.get('Test Cargo')).toEqual({ commodity: 'iron', size: 48 });
    expect(player.missionPassengers.get('Test Cargo')).toBe(1);
  });

  it('escorts take the cargo first; the passengers go to the flagship first', () => {
    // DistributeCargo's default priority is "passengers"
    // (Preferences.cpp:185-186, index 1): the passengers go to the flagship
    // first (:2135-2138), the escorts take what is left of both — TransferAll's
    // order is passengers, then mission cargo (CargoHold.cpp:481-503) — and
    // the rest goes to the flagship regardless (:2151-2153).
    const player = freshPilot();
    player.grantShip(CLIPPER, 'Flag'); // ships[0] = the flagship
    player.grantShip(SHUTTLE, 'Escort');
    const cargo = mission(player, 'Test Split', '\tcargo "iron" 80\n\tpassengers 8\n');
    player.acceptMission(cargo);
    const [flag, escort] = player.ships;
    // Cargo: the escort (fleet order) takes its 20 first, the flagship the
    // remaining 60.
    expect(escort.hold.getMissionCargo('Test Split')).toBe(20);
    expect(flag.hold.getMissionCargo('Test Split')).toBe(60);
    // Passengers: the flagship's 6 bunks fill first, the escort the last 2.
    expect(flag.hold.getPassengers('Test Split')).toBe(6);
    expect(escort.hold.getPassengers('Test Split')).toBe(2);
    expect(flag.hold.bunksFree()).toBe(0);
    expect(escort.hold.bunksFree()).toBe(3);
  });

  it('the family of five fits the Shuttle exactly (6 bunks − 1 crew)', () => {
    // The quest-line's reservation: the Shuttle's five free bunks carry the
    // transport tier's five — the placement fills them to the last bunk.
    const player = freshPilot();
    player.grantShip(SHUTTLE, 'Roomy');
    const transport = mission(player, 'Test Transport', '\tpassengers 5\n');
    expect(player.hasSpace(transport)).toBe(true);
    player.acceptMission(transport);
    expect(player.ships[0].hold.getPassengers('Test Transport')).toBe(5);
    expect(player.ships[0].hold.bunksFree()).toBe(0);
    // And it still fits at takeoff — nothing is left behind, nothing aborts.
    const report = player.takeOff();
    expect(report.aborted).toEqual([]);
    expect(report.messages).toEqual([]);
    expect(player.acceptedMissions).toHaveLength(1);
  });

  it('a zero-size cargo mission reserves an entry but places nothing', () => {
    // AddMissionCargo creates the entry even at zero size (the "important
    // documents" case, CargoHold.cpp:566-571); the placement transfers
    // nothing at zero (Transfer's rule, :445-447).
    const player = freshPilot();
    player.grantShip(SHUTTLE, 'Roomy');
    const docs = mission(player, 'Test Documents', '\tcargo "documents" 0\n');
    player.acceptMission(docs);
    expect(player.missionCargo.get('Test Documents')).toEqual({ commodity: 'documents', size: 0 });
    expect(player.ships[0].hold.getMissionCargo('Test Documents')).toBe(0);
    const report = player.takeOff();
    expect(report.aborted).toEqual([]);
  });

  it('an over-capacity share stays unplaced at accept and aborts at takeoff', () => {
    // The HasSpace gate is fleet-level; the placement clamps per ship. A
    // mission larger than every hold (accepted past the gate, the way the
    // conversation paths can) leaves its excess unplaced — the takeoff's
    // leftover block aborts it (PlayerInfo.cpp:2001-2025).
    const player = freshPilot();
    player.grantShip(SHUTTLE, 'Roomy'); // 20 tons
    const heavy = mission(player, 'Test Heavy', '\tcargo "iron" 999\n');
    player.acceptMission(heavy);
    expect(player.ships[0].hold.getMissionCargo('Test Heavy')).toBe(20);
    const report = player.takeOff();
    expect(report.aborted).toEqual([{ mission: heavy, reason: 'cargo' }]);
    expect(report.messages).toEqual([{
      text: 'Mission "Test Heavy" aborted because you do not have space for the cargo.',
      category: 'high',
    }]);
    // The abort: the mission leaves the accepted list, the reservation is
    // released and every ship's allocation is pruned (RemoveMission,
    // PlayerInfo.cpp:2857-2874).
    expect(player.acceptedMissions).toHaveLength(0);
    expect(player.missionCargo.size).toBe(0);
    expect(player.ships[0].hold.getMissionCargo('Test Heavy')).toBe(0);
    expect(player.conditions.get('Test Heavy: aborted')).toBe(1);
    expect(player.conditions.get('Test Heavy: failed')).toBe(1);
  });

  it('the passenger abort carries the reference\'s bunk wording', () => {
    const player = freshPilot();
    player.grantShip(SHUTTLE, 'Roomy'); // 5 bunks
    const crowd = mission(player, 'Test Crowd', '\tpassengers 7\n');
    player.acceptMission(crowd);
    expect(player.ships[0].hold.getPassengers('Test Crowd')).toBe(5);
    const report = player.takeOff();
    expect(report.aborted).toEqual([{ mission: crowd, reason: 'passengers' }]);
    expect(report.messages).toEqual([{
      text: 'Mission "Test Crowd" aborted because you do not have enough passenger bunks free.',
      category: 'high',
    }]);
    expect(player.ships[0].hold.getPassengers('Test Crowd')).toBe(0);
  });

  it('an invisible mission aborts silently', () => {
    // The message is visibility-gated (IsVisible, PlayerInfo.cpp:2008/:2017);
    // the abort itself is not.
    const player = freshPilot();
    player.grantShip(SHUTTLE, 'Roomy');
    const hidden = mission(player, 'Test Hidden', '\tinvisible\n\tcargo "iron" 999\n');
    player.acceptMission(hidden);
    const report = player.takeOff();
    expect(report.aborted).toEqual([{ mission: hidden, reason: 'cargo' }]);
    expect(report.messages).toEqual([]);
    expect(player.acceptedMissions).toHaveLength(0);
  });

  it('a mission short of both aborts once, cargo first', () => {
    const player = freshPilot();
    player.grantShip(SHUTTLE, 'Roomy'); // 20 tons, 5 bunks
    const both = mission(player, 'Test Both', '\tcargo "iron" 999\n\tpassengers 7\n');
    player.acceptMission(both);
    const report = player.takeOff();
    // The cargo pass runs first (:2005-2013), the passenger pass second
    // (:2014-2023); the mission aborts once (the reference's second
    // RemoveMission is a no-op — it already left the list).
    expect(report.aborted).toEqual([
      { mission: both, reason: 'cargo' },
      { mission: both, reason: 'passengers' },
    ]);
    expect(report.messages).toHaveLength(2);
    expect(player.acceptedMissions).toHaveLength(0);
  });
});

describe('takeoff distribution retry (DistributeCargo, PlayerInfo.cpp:2130-2155)', () => {
  it('sells nothing — the retry re-places what a sold ship left behind', () => {
    // The ships' holds carry the placed shares; selling a ship drops its
    // allocation with it while the reservation stands. The next takeoff
    // retries the unplaced share (DistributeCargo runs at every takeoff,
    // :1927) — the flagship's free space takes it, and nothing aborts.
    const player = freshPilot();
    player.grantShip(CLIPPER, 'Flag');
    player.grantShip(SHUTTLE, 'Escort');
    const cargo = mission(player, 'Test Retry', '\tcargo "iron" 40\n');
    player.acceptMission(cargo);
    // The escort takes 20, the flagship 20.
    expect(player.ships[1].hold.getMissionCargo('Test Retry')).toBe(20);
    expect(player.ships[0].hold.getMissionCargo('Test Retry')).toBe(20);
    // Sell the escort: its 20 tons leave with it.
    player.sellShip(player.ships[1], new Map());
    const report = player.takeOff();
    expect(report.aborted).toEqual([]);
    // The retry placed the orphaned 20 on the flagship (70 − 20 free).
    expect(player.ships[0].hold.getMissionCargo('Test Retry')).toBe(40);
    expect(player.acceptedMissions).toHaveLength(1);
  });

  it('commodities and the spare-outfit hold are never split onto the ships', () => {
    // The #2 reduction: the pool is fleet-level — the takeoff distributes
    // the mission shares only, so no commodity or outfit is ever left behind
    // (the reference's excess-cargo sale, :2027-2075, has no counterpart).
    const player = freshPilot();
    player.grantShip(SHUTTLE, 'Roomy'); // 20 tons
    player.addCommodity('Food', 20); // the whole hold
    const report = player.takeOff();
    expect(report.aborted).toEqual([]);
    expect(report.messages).toEqual([]);
    expect(player.getCommodity('Food')).toBe(20);
    expect(player.ships[0].hold.isEmpty()).toBe(true);
  });
});

describe('the cargo term of Ship::Mass() (Ship.cpp:3726-3729)', () => {
  it('a filled hold weighs on the flight physics — measured on the real ships', () => {
    const player = freshPilot();
    player.grantShip(SHUTTLE, 'Roomy');
    const massOf = (name: string): number => CATALOG.get(name)?.attributes['mass'] ?? 0;
    const installed = resolveOwnedOutfits(SHUTTLE.outfits, 'Shuttle', CATALOG);
    const inputs = physicsInputs(SHUTTLE, installed);
    const empty = makeShipPhysics(inputs);
    // The empty hold: the cargo term is 0 — the mass is the aggregated one.
    expect(player.ships[0].hold.used(massOf)).toBe(0);
    const bare = makeShipPhysics({ ...inputs, cargoMass: player.ships[0].hold.used(massOf) });
    expect(bare.mass).toBe(empty.mass);

    // The hold fills: a 20-ton mission (the Shuttle's whole capacity) joins
    // the mass — the acceleration falls by the mass ratio (InertialMass =
    // Mass() / inertiaReduction, Ship.cpp:3734-3737).
    const heavy = mission(player, 'Test Mass', '\tcargo "iron" 20\n');
    player.acceptMission(heavy);
    const loaded = player.ships[0].hold.used(massOf);
    expect(loaded).toBe(20);
    const physics = makeShipPhysics({ ...inputs, cargoMass: loaded });
    // makeShipPhysics: mass = (emptyMass + cargoMass) / inertiaReduction —
    // the inputs carry the reduction (ShipPhysics exposes the result only).
    const reduction = Math.max(inputs.inertiaReduction, 0.01);
    expect(physics.mass).toBeCloseTo((inputs.emptyMass + 20) / reduction, 10);
    expect(physics.acceleration).toBeCloseTo(empty.acceleration * empty.mass / physics.mass, 10);
    expect(physics.acceleration).toBeLessThan(empty.acceleration);
  });
});

describe('ship-hold save/load (the reference\'s off-world allocations, PlayerInfo.cpp:5209-5244)', () => {
  it('the placed shares survive the blob', () => {
    const player = freshPilot();
    player.grantShip(CLIPPER, 'Flag');
    player.grantShip(SHUTTLE, 'Escort');
    const cargo = mission(player, 'Test Persist', '\tcargo "iron" 80\n\tpassengers 2\n');
    player.acceptMission(cargo);
    // The escort takes 20 + the 2 passengers' share of what is left; the
    // flagship the rest.
    const blob = serializePlayer(player, 'planet');
    expect(blob.ships[0].hold).toEqual({
      missionCargo: [['Test Persist', 60]],
      passengers: [['Test Persist', 2]],
    });
    expect(blob.ships[1].hold).toEqual({
      missionCargo: [['Test Persist', 20]],
      passengers: [],
    });

    const decoded = decodeSave(encodeSave(blob));
    expect(decoded).not.toBeNull();
    const restored = new PlayerInfo();
    // The app's loadGame pattern: the models resolve by name, the holds
    // re-attach from the blob's entries (createShipHold), the missions
    // re-parse against the restored conditions.
    const ships = decoded!.ships.map(entry => ({
      model: entry.model === 'Clipper' ? CLIPPER : SHUTTLE,
      givenName: entry.givenName,
      outfits: entry.outfits.map(o => ({ ...o })),
      boughtDay: entry.boughtDay,
      hold: createShipHold(entry.model === 'Clipper' ? CLIPPER : SHUTTLE, entry.hold),
      crew: entry.crew ?? Math.max(1, (entry.model === 'Clipper' ? CLIPPER : SHUTTLE).requiredCrew),
    }));
    applySaveBlob(restored, decoded!, { ships, start: player.startData });
    const reAccepted = mission(restored, 'Test Persist', '\tcargo "iron" 80\n\tpassengers 2\n');
    restored.acceptedMissions.push(reAccepted);
    restored.syncMissionCargo();
    expect(restored.ships[0].hold.getMissionCargo('Test Persist')).toBe(60);
    expect(restored.ships[0].hold.getPassengers('Test Persist')).toBe(2);
    expect(restored.ships[1].hold.getMissionCargo('Test Persist')).toBe(20);
    // The reservation maps rebuild from the restored mission list.
    expect(restored.missionCargo.get('Test Persist')).toEqual({ commodity: 'iron', size: 80 });
    expect(restored.missionPassengers.get('Test Persist')).toBe(2);
  });

  it('an empty hold writes no field; a blob without one loads empty holds', () => {
    const player = freshPilot();
    player.grantShip(SHUTTLE, 'Roomy');
    const blob = serializePlayer(player, 'planet');
    expect(blob.ships[0].hold).toBeUndefined();
    // The missionDeadlines pattern: a blob without the field loads empty.
    const bare = { ...blob, ships: blob.ships.map(s => ({ ...s, hold: undefined })) };
    const restored = new PlayerInfo();
    applySaveBlob(restored, bare, {
      ships: blob.ships.map(s => ({
        model: SHUTTLE, givenName: s.givenName, outfits: [], boughtDay: s.boughtDay,
        hold: createShipHold(SHUTTLE),
        crew: s.crew ?? Math.max(1, SHUTTLE.requiredCrew),
      })),
      start: player.startData,
    });
    expect(restored.ships[0].hold.isEmpty()).toBe(true);
  });

  it('a mission that left the list loses its allocation on every ship', () => {
    // RemoveMissionCargo runs on the fleet hold and every ship's hold
    // (PlayerInfo.cpp:2868-2872) — the completion's sweep.
    const player = freshPilot();
    player.grantShip(CLIPPER, 'Flag');
    player.grantShip(SHUTTLE, 'Escort');
    const cargo = mission(player, 'Test Release', '\tcargo "iron" 30\n');
    player.acceptMission(cargo);
    expect(player.ships[0].hold.getMissionCargo('Test Release')).toBe(10);
    expect(player.ships[1].hold.getMissionCargo('Test Release')).toBe(20);
    player.completeMission(cargo);
    expect(player.ships[0].hold.getMissionCargo('Test Release')).toBe(0);
    expect(player.ships[1].hold.getMissionCargo('Test Release')).toBe(0);
  });
});