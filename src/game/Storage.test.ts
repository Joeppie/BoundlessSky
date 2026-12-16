// Outfit inventory and storage — the reference's planetary storage
// (PlayerInfo.h:516, Storage() PlayerInfo.cpp:1651-1656, save/load :420-429,
// :5135-5150), the buy-back stock (PlayerInfo.h:578, AddStock :3612-3637,
// cleared on takeoff :1895, saved/loaded :446-451, :5179-5185), the Sell-Hull
// storeOutfits flow (ShipyardPanel.cpp:404-469, PlayerInfo.cpp:1379-1416),
// the OutfitsSize tonnage feeding the ship mass, and the move gating
// (OutfitterPanel::CanMoveOutfit). Like Cargo.test.ts, walked headless
// against the real data files.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import { parseOutfit, type Outfit } from './Outfit.ts';
import { parseShip, type Ship } from './Ship.ts';
import { ConditionsStore } from './ConditionsStore.ts';
import { PlayerInfo, createShipHold, type OwnedShip } from './PlayerInfo.ts';
import { PilotProfile } from './PilotProfile.ts';
import { StartConditions } from './StartConditions.ts';
import { serializePlayer, decodeSave, encodeSave, applySaveBlob } from './SaveLoad.ts';
import { checkCanSell, checkCanInstall } from './OutfitShop.ts';
import { resolveOwnedOutfits, physicsInputs } from './ShipInfo.ts';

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

function shipModel(name: string): Ship {
  const root = parseData(readFileSync('endless-sky/data/human/ships.txt', 'utf8'));
  for (const node of root.children) {
    if (node.tokenOr(0) === 'ship' && node.tokenOr(1) === name) return parseShip(node);
  }
  throw new Error(`ship "${name}" not found`);
}

function defaultScenario(): StartConditions {
  const root = parseData(readFileSync('endless-sky/data/starts.txt', 'utf8'));
  const node = root.children.find(n => n.tokens[0] === 'start' && n.tokens[1] === 'default');
  if (!node) throw new Error('default scenario not found');
  const conditions = new ConditionsStore();
  const start = StartConditions.load(node, new ConditionsStore(), conditions);
  start.setState();
  return start;
}

const CATALOG = loadCatalog();
const SHUTTLE = shipModel('Shuttle');
const SHUTTLE_INSTALLED = resolveOwnedOutfits(SHUTTLE.outfits, 'Shuttle', CATALOG);
const BLASTER = CATALOG.get('Energy Blaster')!;

function freshPilot(): PlayerInfo {
  const player = new PlayerInfo();
  player.new(defaultScenario(), new PilotProfile());
  player.setName('Elena', 'Voss');
  player.advanceDate();
  return player;
}

// A pilot with a Shuttle granted and credits to spend.
function pilotWithShuttle(): { player: PlayerInfo; owned: OwnedShip } {
  const player = freshPilot();
  player.grantShip(SHUTTLE, 'Testbed');
  player.account.credits = 1000000;
  return { player, owned: player.flagship()! };
}

describe('buy-back stock (PlayerInfo::stock / AddStock, PlayerInfo.cpp:3612-3637)', () => {
  it('a sold outfit is buyable back at the day it was sold, not gone for good', () => {
    const { player, owned } = pilotWithShuttle();
    player.buyOutfit(owned, BLASTER);
    const dayD = player.today();
    player.advanceDate(10);

    // The sale pays the depreciated value and stocks the unit.
    const refund = player.sellOutfit(owned, BLASTER);
    expect(refund).toBeLessThan(BLASTER.cost);
    expect(player.stockCount('Energy Blaster')).toBe(1);

    // The buy-back prices at the stock unit's record day (the reference's
    // StockDepreciation().Value, OutfitterPanel.cpp:513) — the same
    // depreciated value the sale paid — and the re-acquired entry carries
    // that day, not today (the reference's AddStock(-1) moves the stock
    // record's day into the fleet record, PlayerInfo.cpp:3630-3635).
    expect(player.stockPrice(BLASTER)).toBe(refund);
    expect(player.buyOutfit(owned, BLASTER)).toBe(true);
    const entry = owned.outfits.find(o => o.name === 'Energy Blaster');
    expect(entry).toBeDefined();
    expect(entry!.boughtDay).toBe(dayD);
    expect(player.stockCount('Energy Blaster')).toBe(0);
  });

  it('general shop stock buys at full price with no unit in stock', () => {
    const { player, owned } = pilotWithShuttle();
    expect(player.stockCount('Energy Blaster')).toBe(0);
    expect(player.stockPrice(BLASTER)).toBe(BLASTER.cost);
    player.buyOutfit(owned, BLASTER);
    expect(player.account.credits).toBe(1000000 - BLASTER.cost);
    expect(owned.outfits.some(o => o.name === 'Energy Blaster')).toBe(true);
  });

  it('takeoff clears the stock but keeps the persistent stores (PlayerInfo.cpp:1895)', () => {
    const { player, owned } = pilotWithShuttle();
    player.buyOutfit(owned, BLASTER);
    player.buyOutfit(owned, BLASTER);
    // One into the buy-back stock (sold), one into the fleet cargo hold —
    // the reference's Ship → Cargo destination (OutfitterPanel.cpp:864-875).
    // The hold is filled first (the Shuttle's whole 20 tons), so the
    // uninstall overruns into planetary storage instead.
    player.addCommodity('Food', 20);
    player.sellOutfit(owned, BLASTER);
    player.uninstallOutfit(owned, BLASTER);
    expect(player.stockCount('Energy Blaster')).toBe(1);
    expect(player.storage().get('Energy Blaster')).toBe(1);

    player.takeOff();
    expect(player.stockCount('Energy Blaster')).toBe(0);
    expect(player.planetaryStorage.size).toBe(1);
    expect(player.storage().get('Energy Blaster')).toBe(1);
    // The fleet hold survives takeoff too — commodities are never split
    // onto the ships in this build (the #2 reduction), so no excess is sold.
    expect(player.getCommodity('Food')).toBe(20);
  });

  it('a sold ship\'s outfits go into the buy-back stock (SellShip, PlayerInfo.cpp:1404-1408)', () => {
    const { player, owned } = pilotWithShuttle();
    player.sellShip(owned, CATALOG);
    // The Shuttle's default outfits and anything bought join the stock.
    expect(player.stockCount('X2700 Ion Thruster')).toBe(1);
    // The stock units carry the ship's purchase day: ten days on, the
    // buy-back price is depreciated below full.
    player.advanceDate(10);
    const x2700 = CATALOG.get('X2700 Ion Thruster')!;
    expect(player.stockPrice(x2700)).toBeLessThan(x2700.cost);
  });
});

describe('planetary storage (planetaryStorage / Storage, PlayerInfo.cpp:1651-1656)', () => {
  it('uninstall moves the outfit to the fleet cargo hold with its purchase day', () => {
    const { player, owned } = pilotWithShuttle();
    player.buyOutfit(owned, BLASTER);
    const dayD = player.today();
    player.advanceDate(10);

    // The reference's Ship → Cargo destination (OutfitterPanel.cpp:864-875):
    // the fleet hold takes the unit while it has room for its mass
    // (FreePrecise > Mass).
    expect(player.uninstallOutfit(owned, BLASTER)).toBe(true);
    expect(player.outfitCount(owned, 'Energy Blaster')).toBe(0);
    expect(player.cargo.get('Energy Blaster')).toBe(1);
    const held = player.cargo.serialize().find(([name]) => name === 'Energy Blaster');
    expect(held?.[1]).toEqual([{ count: 1, boughtDay: dayD }]);
  });

  it('uninstall overruns into planetary storage when the fleet hold has no room', () => {
    const { player, owned } = pilotWithShuttle();
    player.buyOutfit(owned, BLASTER);
    // The hold full: FreePrecise 0 is not > the blaster's 5 tons, so the
    // reference switches toLocation to Storage (OutfitterPanel.cpp:870-873).
    player.addCommodity('Food', 20);
    expect(player.uninstallOutfit(owned, BLASTER)).toBe(true);
    expect(player.cargo.get('Energy Blaster')).toBe(0);
    expect(player.storage().get('Energy Blaster')).toBe(1);
  });

  it('uninstall routes an outfit heavier than every hold straight to storage', () => {
    const { player, owned } = pilotWithShuttle();
    player.buyOutfit(owned, BLASTER);
    // The 'u' gate's Cargo-placement condition (OutfitterPanel.cpp:680-700):
    // the Shuttle's 20-ton hold is the fleet's largest, so a 25-ton outfit
    // could not fit any hold — the storage move runs instead (:1480-1488).
    player.outfitMassOf = (name) => (name === 'Energy Blaster' ? 25 : 0);
    expect(player.uninstallOutfit(owned, BLASTER)).toBe(true);
    expect(player.cargo.get('Energy Blaster')).toBe(0);
    expect(player.storage().get('Energy Blaster')).toBe(1);
  });

  it('install from the fleet cargo hold restores the entry with its day', () => {
    const { player, owned } = pilotWithShuttle();
    player.buyOutfit(owned, BLASTER);
    const dayD = player.today();
    player.uninstallOutfit(owned, BLASTER);
    player.advanceDate(10);

    // The reference's Cargo → Ship move (OutfitterPanel.cpp:960-981).
    expect(player.installFromCargo(owned, BLASTER)).toBe(true);
    expect(player.outfitCount(owned, 'Energy Blaster')).toBe(1);
    const entry = owned.outfits.find(o => o.name === 'Energy Blaster');
    expect(entry!.boughtDay).toBe(dayD);
    expect(player.cargo.get('Energy Blaster')).toBe(0);
  });

  it('install from storage restores the entry with its day', () => {
    const { player, owned } = pilotWithShuttle();
    player.buyOutfit(owned, BLASTER);
    // The hold full — the uninstall overruns into storage, the source the
    // 'i' shortcut falls back to (OutfitterPanel.cpp:1473-1478).
    player.addCommodity('Food', 20);
    player.uninstallOutfit(owned, BLASTER);
    expect(player.installFromStorage(owned, BLASTER)).toBe(true);
    expect(player.outfitCount(owned, 'Energy Blaster')).toBe(1);
    expect(player.storage().get('Energy Blaster')).toBe(0);
  });

  it('the moves refuse when the source holds none', () => {
    const { player, owned } = pilotWithShuttle();
    expect(player.uninstallOutfit(owned, BLASTER)).toBe(false);
    expect(player.installFromStorage(owned, BLASTER)).toBe(false);
    expect(player.installFromCargo(owned, BLASTER)).toBe(false);
  });

  it('storage is per planet — the current planet\'s hold (Storage())', () => {
    const { player, owned } = pilotWithShuttle();
    player.buyOutfit(owned, BLASTER);
    // The hold full — the uninstall overruns into storage.
    player.addCommodity('Food', 20);
    player.uninstallOutfit(owned, BLASTER);
    expect(player.planetName).toBe('New Boston');

    // Land elsewhere: a different, empty hold; the first planet keeps its.
    player.planetName = 'New Greenland';
    expect(player.storage().get('Energy Blaster')).toBe(0);
    expect(player.planetaryStorage.get('New Boston')?.get('Energy Blaster')).toBe(1);
  });

  it('selling from storage pays the stored day\'s depreciation and stocks the units', () => {
    const { player, owned } = pilotWithShuttle();
    player.buyOutfit(owned, BLASTER);
    const dayD = player.today();
    // The hold full — the uninstall overruns into storage.
    player.addCommodity('Food', 20);
    player.uninstallOutfit(owned, BLASTER);
    player.advanceDate(10);

    const creditsBefore = player.account.credits;
    const refund = player.sellFromStorage(BLASTER, 1);
    expect(refund).toBeLessThan(BLASTER.cost);
    expect(player.storage().get('Energy Blaster')).toBe(0);
    expect(player.stockCount('Energy Blaster')).toBe(1);
    expect(player.account.credits).toBe(creditsBefore + refund!);
  });

  it('selling from the fleet cargo hold pays the stored day\'s depreciation and stocks the units', () => {
    const { player, owned } = pilotWithShuttle();
    player.buyOutfit(owned, BLASTER);
    const dayD = player.today();
    player.uninstallOutfit(owned, BLASTER); // → the fleet cargo hold
    player.advanceDate(10);

    const creditsBefore = player.account.credits;
    // The reference's Cargo → Shop move (OutfitterPanel.cpp:951-958).
    const refund = player.sellFromCargo(BLASTER, 1);
    expect(refund).toBeLessThan(BLASTER.cost);
    expect(player.cargo.get('Energy Blaster')).toBe(0);
    expect(player.stockCount('Energy Blaster')).toBe(1);
    expect(player.account.credits).toBe(creditsBefore + refund!);
  });
});

describe('Sell Hull (ShipyardPanel.cpp:404-469, SellShip storeOutfits :1396-1402)', () => {
  it('sells the hull alone and stores the outfits with their days', () => {
    const { player, owned } = pilotWithShuttle();
    player.buyOutfit(owned, BLASTER);
    const dayD = player.today();
    player.advanceDate(10);

    const hull = player.shipHullSellValue(owned);
    expect(hull).toBeLessThan(SHUTTLE.cost); // the chassis alone, depreciated
    const proceeds = player.sellShipHull(owned);
    expect(proceeds).toBe(hull);
    expect(player.ships).toHaveLength(0);

    // Every outfit of the ship is in the planet's storage, day preserved.
    const hold = player.storage();
    expect(hold.get('Energy Blaster')).toBe(1);
    expect(hold.get('X2700 Ion Thruster')).toBe(1);
    const stored = hold.serialize().find(([name]) => name === 'Energy Blaster');
    expect(stored?.[1]).toEqual([{ count: 1, boughtDay: dayD }]);
  });

  it('refuses a ship that is not in the fleet', () => {
    const { player } = pilotWithShuttle();
    const model = shipModel('Sparrow');
    const stranger = {
      model, givenName: 'Other', outfits: [], boughtDay: 0,
      hold: createShipHold(model),
      crew: Math.max(1, model.requiredCrew),
    };
    expect(player.sellShipHull(stranger)).toBeNull();
    expect(player.ships).toHaveLength(1);
  });
});

describe('outfit tonnage (OutfitsSize → the ship mass, Ship.cpp:3726-3730)', () => {
  it('installed outfits weigh on the ship the physics consumes', () => {
    const { player, owned } = pilotWithShuttle();
    const before = physicsInputs(SHUTTLE, resolveOwnedOutfits(owned.outfits, SHUTTLE.name, CATALOG)).emptyMass;
    player.buyOutfit(owned, BLASTER);
    const after = physicsInputs(SHUTTLE, resolveOwnedOutfits(owned.outfits, SHUTTLE.name, CATALOG)).emptyMass;
    // The aggregated "mass" attribute sums the outfits' masses (Outfit::Add,
    // Ship.cpp:1066-1074) — the blaster's 5 tons join the ship's mass.
    expect(BLASTER.attributes['mass']).toBe(5);
    expect(after - before).toBe(5);
  });

  it('uninstalled outfits weigh on the fleet hold (ceil over the total)', () => {
    const { player, owned } = pilotWithShuttle();
    // Fractional-mass real outfits: 3 Meteor Missiles (.2 each) are one ton.
    const meteor = CATALOG.get('Meteor Missile')!;
    expect(meteor.attributes['mass']).toBe(0.2);
    player.buyOutfit(owned, meteor);
    player.buyOutfit(owned, meteor);
    player.buyOutfit(owned, meteor);
    player.uninstallOutfit(owned, meteor);
    player.uninstallOutfit(owned, meteor);
    player.uninstallOutfit(owned, meteor);
    const massOf = (name: string) => CATALOG.get(name)?.attributes['mass'] ?? 0;
    // The uninstall's destination is the fleet cargo hold (the reference's
    // Ship → Cargo move, OutfitterPanel.cpp:864-875) — the hold's tonnage
    // reads the same OutfitsSize ceil.
    expect(player.cargo.outfitsSize(massOf)).toBe(1);
  });
});

describe('move gating (OutfitterPanel::CanMoveOutfit)', () => {
  it('the uninstall verb keeps the reference wording for a missing outfit', () => {
    const check = checkCanSell(SHUTTLE, SHUTTLE_INSTALLED, BLASTER, 'uninstall');
    expect(check.ok).toBe(false);
    expect(check.errors[0]).toBe("You don't have any Energy Blasters to uninstall.");
    // The default verb is unchanged.
    expect(checkCanSell(SHUTTLE, SHUTTLE_INSTALLED, BLASTER).errors[0])
      .toBe("You don't have any Energy Blasters to sell.");
  });

  it('the bound refusal carries the verb (ShipCanRemove, OutfitterPanel.cpp:415-475)', () => {
    // A ship with no required-crew base and an outfit that provides it:
    // removing it would drop "required crew" below its minimum of 1 (the
    // reference's automaton special case, Outfit.cpp:668-670).
    const ship = parseShip(parseData('ship "Bare"\n\tattributes\n\t\t"outfit space" 100\n').children[0]);
    const crew: Outfit = {
      name: 'Test Crew Quarters', category: 'Systems', cost: 0, thumbnail: '',
      description: '', attributes: { 'required crew': 1 }, weapon: {}, licenses: [],
      flareSprites: [], reverseFlareSprites: [], steeringFlareSprites: [],
    };
    const installed = [{ outfit: crew, count: 1 }];
    const check = checkCanSell(ship, installed, crew, 'uninstall');
    expect(check.ok).toBe(false);
    expect(check.errors[0]).toContain('You cannot uninstall this from your ship, because:');
    expect(check.errors[0]).toContain('the outfit cannot be removed from this ship');
  });

  it('checkCanInstall refuses an outfit the ship cannot take, without a money check', () => {
    // The real-data case from OutfitShop.test.ts: the Star Barge has no gun
    // port for the blaster — cost 0 moves no money, so only the install
    // check can refuse.
    const barge = shipModel('Star Barge');
    const installed = resolveOwnedOutfits(barge.outfits, 'Star Barge', CATALOG);
    const check = checkCanInstall(barge, installed, BLASTER, 100);
    expect(check.ok).toBe(false);
    expect(check.errors.join('\n')).toContain('gun port');
    // The Shuttle takes it.
    expect(checkCanInstall(SHUTTLE, SHUTTLE_INSTALLED, BLASTER, 0).ok).toBe(true);
  });
});

describe('save/load round-trip (storage/planet/cargo + stock, PlayerInfo.cpp:420-429, 446-451, 5135-5150, 5179-5185)', () => {
  it('planetary storage and the buy-back stock survive the blob', () => {
    const { player, owned } = pilotWithShuttle();
    player.buyOutfit(owned, BLASTER);
    player.buyOutfit(owned, BLASTER);
    const dayD = player.today();
    player.advanceDate(10);
    // One into storage (uninstalled — the fleet hold is filled first so the
    // uninstall overruns into it, OutfitterPanel.cpp:870-873), one into the
    // buy-back stock (sold).
    player.addCommodity('Food', 20);
    player.uninstallOutfit(owned, BLASTER);
    player.sellOutfit(owned, BLASTER);
    expect(player.storage().get('Energy Blaster')).toBe(1);
    expect(player.stockCount('Energy Blaster')).toBe(1);

    const blob = serializePlayer(player, 'planet');
    expect(blob.storage).toBeDefined();
    expect(blob.stock).toBeDefined();
    const decoded = decodeSave(encodeSave(blob));
    expect(decoded).not.toBeNull();

    const restored = new PlayerInfo();
    applySaveBlob(restored, decoded!, { ships: player.ships, start: player.startData });
    // The storage: same planet, same entry, same day.
    expect(restored.planetName).toBe('New Boston');
    expect(restored.storage().get('Energy Blaster')).toBe(1);
    expect(restored.storage().serialize().find(([name]) => name === 'Energy Blaster')?.[1])
      .toEqual([{ count: 1, boughtDay: dayD }]);
    // The stock: same unit, same record day — the buy-back price prices at
    // the restored date.
    expect(restored.stockCount('Energy Blaster')).toBe(1);
    expect(restored.stockPrice(BLASTER)).toBe(player.stockPrice(BLASTER));
  });

  it('writes no storage/stock fields for empty stores', () => {
    const player = freshPilot();
    const blob = serializePlayer(player, 'planet');
    expect(blob.storage).toBeUndefined();
    expect(blob.stock).toBeUndefined();
    // A blob without the fields loads empty stores (the missionDeadlines
    // pattern).
    const restored = new PlayerInfo();
    applySaveBlob(restored, blob, { ships: [], start: player.startData });
    expect(restored.planetaryStorage.size).toBe(0);
    expect(restored.stock.size).toBe(0);
  });
});