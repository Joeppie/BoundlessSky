// The fleet cargo screen's data assembly (buildFleetCargo, src/ui/CargoScreen.ts)
// — the owner-report batch's item 1: the fleet holds → the rows. Like the
// cargo tests (Cargo.test.ts, FleetCargo.test.ts), walked headless against
// the real data files: starts.txt for the pilot, ships.txt for the hulls,
// harvesting.txt for the minable split.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import { parseShip, type Ship } from '../game/Ship.ts';
import { parseMission, type Mission } from '../game/Mission.ts';
import { ConditionsStore } from '../game/ConditionsStore.ts';
import { PlayerInfo, type OwnedShip } from '../game/PlayerInfo.ts';
import { PilotProfile } from '../game/PilotProfile.ts';
import { StartConditions } from '../game/StartConditions.ts';
import { parseHarvestOutfits, type HarvestOutfit } from '../data/MinablesData.ts';
import { buildFleetCargo } from './CargoScreen.ts';

const SHIPS_FILE = 'endless-sky/data/human/ships.txt';
const STARTS_FILE = 'endless-sky/data/starts.txt';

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

// The real harvesting.txt's outfits — the minable tag's source (Silicon is
// the minable the Cargo.test.ts chain mines, mass 1 cost 400).
const HARVESTING = parseHarvestOutfits(parseData(readFileSync('endless-sky/data/harvesting.txt', 'utf8')));

function mission(player: PlayerInfo, name: string, body: string): Mission {
  const root = parseData(`mission "${name}"\n${body}\n`);
  const node = root.children.find(n => n.tokenOr(0) === 'mission')!;
  return parseMission(node, player.conditions);
}

// The app's mass injection shape (Game.injectOutfitMassLookup): the harvest
// outfits first, then the catalog. Here the harvest file's own masses.
function injectMass(player: PlayerInfo): void {
  player.outfitMassOf = (name) => HARVESTING.get(name)?.mass ?? 0;
}

const CLIPPER = shipModel('Clipper'); // 70 tons, 9 bunks − 3 crew = 6
const SHUTTLE = shipModel('Shuttle'); // 20 tons, 6 bunks − 1 crew = 5

describe('buildFleetCargo — the fleet holds → the rows (owner ask 2026-12-06)', () => {
  it('an empty fleet reads empty', () => {
    const player = freshPilot();
    injectMass(player);
    const view = buildFleetCargo(player, {
      harvestOutfits: HARVESTING,
      missionTitle: name => name,
    });
    expect(view.isEmpty).toBe(true);
    expect(view.commodities).toEqual([]);
    expect(view.outfits).toEqual([]);
    expect(view.ships).toEqual([]);
    expect(view.capacity).toBe(0);
  });

  it('the pooled commodities and outfits become named rows, minables split', () => {
    const player = freshPilot();
    player.grantShip(CLIPPER, 'Hold');
    injectMass(player);
    // The trading buys land in the fleet-level commodities map (the #2
    // reduction — commodities never ride a ship's hold).
    player.addCommodity('iron', 30);
    // The fleet hold's spare outfits: a minable (Silicon, mass 1 from the
    // real harvesting.txt) and a non-minable name the lookup does not know
    // (mass 0 — the skip the holds do).
    expect(HARVESTING.get('Silicon')?.minable).toBe(true);
    player.cargo.add('Silicon', 12, player.today());
    player.cargo.add('Quantum Key', 1, player.today());

    const view = buildFleetCargo(player, {
      harvestOutfits: HARVESTING,
      missionTitle: name => name,
    });
    expect(view.isEmpty).toBe(false);
    expect(view.commodities).toEqual([{ name: 'iron', tons: 30 }]);
    const silicon = view.outfits.find(o => o.name === 'Silicon');
    expect(silicon).toEqual({ name: 'Silicon', count: 12, tons: 12, minable: true });
    const key = view.outfits.find(o => o.name === 'Quantum Key');
    expect(key?.minable).toBe(false);
    // The sell-path split's totals (TradingPanel.cpp:126-127).
    expect(view.minablesTons).toBe(12);
    expect(view.outfitsTons).toBe(0);
    // The fleet totals: capacity is the holds' sum; used counts the pooled
    // commodities + outfits + mission reservations; free is the difference
    // (the reference's Free(), CargoHold.cpp:175-178).
    expect(view.capacity).toBe(70);
    expect(view.used).toBe(30 + 12);
    expect(view.free).toBe(70 - 42);
  });

  it('every owned ship reads its hold: capacity, bunks, mission rows', () => {
    const player = freshPilot();
    player.grantShip(CLIPPER, 'Flag');
    player.grantShip(SHUTTLE, 'Escort');
    injectMass(player);
    // A mission whose cargo (80) and passengers (8) exceed one hold — the
    // accept-time distribution splits it (PlayerInfo.cpp:2130-2155, the
    // FleetCargo.test.ts placement).
    const cargo = mission(player, 'Test Split', '\tcargo "iron" 80\n\tpassengers 8\n');
    player.acceptMission(cargo);

    const view = buildFleetCargo(player, {
      harvestOutfits: HARVESTING,
      missionTitle: name => `T:${name}`,
    });
    expect(view.ships.map(s => s.name)).toEqual(['Flag', 'Escort']);
    const [flag, escort] = view.ships;
    // The capacity math per hold (CargoHold Size/Used/Free, :167-178).
    expect(flag.capacity).toBe(70);
    expect(escort.capacity).toBe(20);
    expect(flag.used + escort.used).toBe(80);
    expect(flag.free).toBe(70 - flag.used);
    // The bunk math (BunksFree, :306-309): the fleet's bunks less the
    // reserved passengers.
    expect(view.bunkSpace).toBe(11);
    expect(view.passengers).toBe(8);
    expect(view.bunkFree).toBe(3);
    // The fleet's reservation rows (the FULL share, mission-title resolved).
    expect(view.missionCargo).toEqual([{ mission: 'T:Test Split', commodity: 'iron', tons: 80 }]);
    expect(view.missionPassengers).toEqual([{ mission: 'T:Test Split', count: 8 }]);
    // Each ship's hold rows carry its placed shares (missionCargoEntries /
    // passengerEntries — the placement the accept made).
    const placedCargo = flag.missionCargo.concat(escort.missionCargo);
    expect(placedCargo.reduce((sum, row) => sum + row.tons, 0)).toBe(80);
    expect(placedCargo.every(row => row.mission === 'T:Test Split')).toBe(true);
    const placedPax = flag.passengerRows.concat(escort.passengerRows);
    expect(placedPax.reduce((sum, row) => sum + row.count, 0)).toBe(8);
    // The totals: capacity 90, used = the mission tons, free the difference.
    expect(view.capacity).toBe(90);
    expect(view.used).toBe(80);
    expect(view.free).toBe(10);
  });

  it('a completed mission releases its rows (RemoveMissionCargo, CargoHold.cpp:579-584)', () => {
    const player = freshPilot();
    player.grantShip(CLIPPER, 'Flag');
    injectMass(player);
    const cargo = mission(player, 'Test Done', '\tcargo "iron" 10\n\tpassengers 1\n\ton complete\n\t\tpayment 500\n');
    player.acceptMission(cargo);
    let view = buildFleetCargo(player, { harvestOutfits: HARVESTING, missionTitle: n => n });
    expect(view.missionCargo).toHaveLength(1);
    expect(view.ships[0].missionCargo).toHaveLength(1);

    player.completeMission(cargo);
    view = buildFleetCargo(player, { harvestOutfits: HARVESTING, missionTitle: n => n });
    // The release reaches the fleet record AND every ship's hold (the
    // reference runs RemoveMissionCargo on both, PlayerInfo.cpp:2868-2872).
    expect(view.missionCargo).toEqual([]);
    expect(view.missionPassengers).toEqual([]);
    expect(view.ships[0].missionCargo).toEqual([]);
    expect(view.ships[0].passengerRows).toEqual([]);
    expect(view.used).toBe(0);
  });

  it('the ship rows read the live holds, not a copy', () => {
    const player = freshPilot();
    const ship: OwnedShip = player.grantShip(SHUTTLE, 'Roomy');
    injectMass(player);
    expect(buildFleetCargo(player, { harvestOutfits: HARVESTING, missionTitle: n => n }).ships[0].capacity).toBe(20);
    // The hold's size moves with the ship's cargo space (the resize the
    // outfit changes carry, Ship.cpp:4144-4149) — the view reads it live.
    ship.hold.setSize(35);
    expect(buildFleetCargo(player, { harvestOutfits: HARVESTING, missionTitle: n => n }).ships[0].capacity).toBe(35);
  });
});