import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import { ConditionsStore } from './ConditionsStore.ts';
import { StartConditions } from './StartConditions.ts';
import { PlayerInfo, createShipHold, type OwnedShip } from './PlayerInfo.ts';
import { PilotProfile } from './PilotProfile.ts';
import { BookEntry } from './GameAction.ts';
import { parseShip, type Ship } from './Ship.ts';
import { parseMission } from './Mission.ts';
import { Date as GameDate } from '../util/Date.ts';
import { parseOutfit, type Outfit } from './Outfit.ts';
import { Politics, PLAYER_GOVERNMENT } from './Politics.ts';
import { parseGovernmentNode, type GovernmentInfo } from '../data/GovernmentData.ts';
import { Mortgage } from './Account.ts';
import { Economy } from './Economy.ts';
import { tradePrice } from './Erf.ts';
import type { UniverseEntry } from '../data/UniverseData.ts';
import type { Commodity } from '../data/CommoditiesData.ts';
import {
  applySaveBlob,
  allocateSlot,
  canAutoSave,
  decodeSave,
  deleteSlot,
  encodeSave,
  importSlot,
  listSlots,
  readSlot,
  recentSlotId,
  serializePlayer,
  slotFileName,
  slotKey,
  writeSlot,
  SAVE_KEY,
  SAVE_VERSION,
  SLOT_LIMIT,
  type SaveBlob,
  type SaveStorage,
} from './SaveLoad.ts';

// The save/load round-trip against the real data files — the same oracle the
// PlayerInfo tests use. The save stores ship models and missions by NAME (the
// reference resolves its saved nodes against GameData the same way), so the
// tests resolve them back from the submodule files exactly the way the app's
// loadSlot does (src/app/Game.ts).

function loadDefaultScenario() {
  const root = parseData(readFileSync('endless-sky/data/starts.txt', 'utf8'));
  const node = root.children.find(n => n.tokens[0] === 'start' && n.tokens[1] === 'default');
  if (!node) throw new Error('default scenario not found');
  const conditions = new ConditionsStore();
  const start = StartConditions.load(node, new ConditionsStore(), conditions);
  start.setState();
  return start;
}

function findShipNode(name: string) {
  const root = parseData(readFileSync('endless-sky/data/human/ships.txt', 'utf8'));
  const node = root.children.find(n => n.tokenOr(0) === 'ship' && n.tokenOr(1) === name);
  if (!node) throw new Error(`ship "${name}" not found`);
  return node;
}

function findIntroMissionNode() {
  const root = parseData(readFileSync('endless-sky/data/human/intro missions.txt', 'utf8'));
  const node = root.children.find(n => n.tokenOr(0) === 'mission' && n.tokenOr(1) === 'Intro [0]');
  if (!node) throw new Error('mission "Intro [0]" not found');
  return node;
}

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

// A Map-backed storage — the tests never touch the browser's localStorage.
function memoryStorage(): SaveStorage & { backing: Map<string, string> } {
  const backing = new Map<string, string>();
  return {
    backing,
    getItem: (key) => backing.get(key) ?? null,
    setItem: (key, value) => { backing.set(key, value); },
    removeItem: (key) => { backing.delete(key); },
  };
}

// The synthetic universe the economy save-block tests ride through the blob:
// A trades Food (base 231, the "1 Axis" value), B trades Heavy Metals (base
// 1241), linked pair.
const SYNTHETIC_COMMODITIES: Commodity[] = [
  { name: 'Food', special: false, low: 100, high: 600 },
  { name: 'Heavy Metals', special: false, low: 610, high: 1310 },
];

function syntheticEconomy(): Economy {
  const universe = new Map<string, UniverseEntry>([
    ['A', {
      name: 'A', pos: { x: 0, y: 0 }, links: ['B'], government: '',
      trade: [{ commodity: 'Food', base: 231 }],
    }],
    ['B', {
      name: 'B', pos: { x: 0, y: 0 }, links: ['A'], government: '',
      trade: [{ commodity: 'Heavy Metals', base: 1241 }],
    }],
  ]);
  return new Economy(SYNTHETIC_COMMODITIES, universe);
}

// Build a pilot with a full, interesting state: fleet with two purchase days,
// a bought outfit, a license, an accepted mission (logs + special log), chart
// knowledge, a travel plan and an account with a mortgage.
function buildPlayer(): PlayerInfo {
  const player = new PlayerInfo();
  player.new(loadDefaultScenario(), new PilotProfile());
  player.setName('Elena', 'Voss');
  player.advanceDate(3);

  player.account.credits = 1_000_000;
  player.account.creditScore = 420;
  const mortgage = new Mortgage();
  mortgage.type = 'Test mortgage';
  mortgage.principal = 5000;
  mortgage.interest = 3;
  mortgage.term = 10;
  player.account.mortgages = [mortgage];

  const shuttle = parseShip(findShipNode('Shuttle'));
  const sparrow = parseShip(findShipNode('Sparrow'));
  player.buyShip(shuttle, 'Watchful', CATALOG);
  player.advanceDate(2);
  player.buyShip(sparrow, 'Fast', CATALOG);
  // An outfit bought on a third day — the depreciation record differs from the
  // ship's purchase day.
  const blaster = CATALOG.get('Energy Blaster')!;
  player.advanceDate(5);
  player.buyOutfit(player.flagship()!, blaster);

  const license: Outfit = {
    name: 'Navy License',
    category: 'Licenses',
    cost: 5000,
    thumbnail: '',
    description: '',
    attributes: {},
    weapon: {},
    licenses: [],
    flareSprites: [], reverseFlareSprites: [], steeringFlareSprites: [],
  };
  player.buyLicense(license);

  const mission = parseMission(findIntroMissionNode(), player.conditions);
  player.acceptMission(mission);

  const log = new BookEntry();
  log.paragraphs.push('First line.', 'Second line.');
  player.addLogEntry(log);
  const special = new BookEntry();
  special.paragraphs.push('Republic: democracies.');
  player.addSpecialLog('Factions', 'Republic', special);

  player.visitSystem('Rutilicus');
  player.markSeen('Genserra');
  player.setTravelPlan(['New Greenland', 'Genserra']);
  return player;
}

// Resolve the blob's fleet and missions the way the app's loadSlot does:
// models by name from the ships file, the accepted mission re-parsed against
// the restored conditions.
function restore(player: PlayerInfo, blob: SaveBlob): void {
  const models = new Map<string, Ship>();
  for (const name of ['Shuttle', 'Sparrow']) {
    const model = parseShip(findShipNode(name));
    models.set(model.name, model);
  }
  const ships: OwnedShip[] = [];
  for (const entry of blob.ships) {
    const model = models.get(entry.model);
    if (!model) continue;
    ships.push({
      model,
      givenName: entry.givenName,
      outfits: entry.outfits.map(o => ({ name: o.name, count: o.count, boughtDay: o.boughtDay })),
      boughtDay: entry.boughtDay,
      // The ship hold's mission allocations re-attach the way the app's
      // loadSlot does it (PlayerInfo.cpp:587-588's distribution).
      hold: createShipHold(model, entry.hold),
      crew: entry.crew ?? Math.max(1, model.requiredCrew),
    });
  }
  const starts = [loadDefaultScenario()];
  const start = starts.find(s => s.getIdentifier() === blob.startIdentifier) ?? null;
  applySaveBlob(player, blob, { ships, start });
  for (const name of blob.missions) {
    if (name === 'Intro [0]') {
      const mission = parseMission(findIntroMissionNode(), player.conditions);
      // The resolved deadline comes back with the mission (the app's loadSlot
      // does the same against the pool).
      const saved = blob.missionDeadlines?.[name];
      if (saved) mission.deadline = new GameDate(saved.day, saved.month, saved.year);
      player.acceptedMissions.push(mission);
    }
  }
}

describe('SaveLoad', () => {
  it('round-trips a full game state through the blob', () => {
    const player = buildPlayer();
    const blob = serializePlayer(player, 'space');

    // The blob is plain JSON with the version first.
    const decoded = decodeSave(encodeSave(blob));
    expect(decoded).not.toBeNull();
    expect(decoded!.v).toBe(1);

    const restored = new PlayerInfo();
    restore(restored, decoded!);

    // Identity and placement.
    expect(restored.isLoaded()).toBe(true);
    expect(restored.pilot!.fullName()).toBe('Elena Voss');
    expect(restored.firstName).toBe('Elena');
    expect(restored.lastName).toBe('Voss');
    expect(restored.getSystem()).toBe('Rutilicus');
    expect(restored.getPlanet()).toBe('New Boston');
    expect(restored.getDate()?.toString()).toBe(player.getDate()?.toString());
    expect(restored.startData?.getIdentifier()).toBe('default');

    // The account — credits, score and the mortgage.
    expect(restored.account.credits).toBe(player.account.credits);
    expect(restored.account.creditScore).toBe(420);
    expect(restored.account.mortgages).toHaveLength(1);
    expect(restored.account.mortgages[0].principal).toBe(5000);
    expect(restored.account.mortgages[0].interest).toBe(3);
    expect(restored.account.mortgages[0].term).toBe(10);

    // The fleet — order (flagship first), given names, purchase days and the
    // per-ship outfits with their depreciation days.
    expect(restored.ships).toHaveLength(2);
    expect(restored.flagship()?.givenName).toBe('Watchful');
    expect(restored.flagship()?.model.name).toBe('Shuttle');
    expect(restored.ships[1].givenName).toBe('Fast');
    const originalFlagship = player.flagship()!;
    const restoredFlagship = restored.flagship()!;
    expect(restoredFlagship.boughtDay).toBe(originalFlagship.boughtDay);
    expect(restoredFlagship.outfits).toHaveLength(originalFlagship.outfits.length);
    for (let i = 0; i < originalFlagship.outfits.length; i++) {
      expect(restoredFlagship.outfits[i].name).toBe(originalFlagship.outfits[i].name);
      expect(restoredFlagship.outfits[i].count).toBe(originalFlagship.outfits[i].count);
      expect(restoredFlagship.outfits[i].boughtDay).toBe(originalFlagship.outfits[i].boughtDay);
    }
    // The bought outfit's day differs from the ship's purchase day and survives.
    const blasterEntry = restoredFlagship.outfits.find(o => o.name === 'Energy Blaster');
    expect(blasterEntry).toBeDefined();
    expect(blasterEntry!.boughtDay).toBeGreaterThan(restoredFlagship.boughtDay);

    // The conditions — the scenario's, the license, the mission tracking, and
    // the derived fleet conditions re-registered against the restored fleet.
    expect(restored.conditions.has('start: default')).toBe(true);
    expect(restored.conditions.has('species: human')).toBe(true);
    expect(restored.conditions.has('license: Navy')).toBe(true);
    expect(restored.conditions.get('Intro [0]: offered')).toBe(1);
    expect(restored.conditions.get('Intro [0]: active')).toBe(1);
    expect(restored.conditions.get('total ships')).toBe(2);
    expect(restored.conditions.get('ships: Transport')).toBe(1);
    expect(restored.conditions.get('ships: Interceptor')).toBe(1);
    expect(restored.conditions.get('ship model: Shuttle')).toBe(1);

    // The mission — re-parsed against the restored conditions.
    expect(restored.acceptedMissions).toHaveLength(1);
    expect(restored.acceptedMissions[0].name).toBe('Intro [0]');

    // The logbook and the special logs.
    expect(restored.logbook).toHaveLength(player.logbook.length);
    const originalLog = player.logbook.find(e => e.paragraphs[0] === 'First line.');
    const restoredLog = restored.logbook.find(e => e.paragraphs[0] === 'First line.');
    expect(restoredLog).toBeDefined();
    expect(restoredLog!.paragraphs).toEqual(originalLog!.paragraphs);
    expect(restored.specialLogs.get('Factions')?.get('Republic')?.paragraphs)
      .toEqual(['Republic: democracies.']);

    // The chart knowledge and the travel plan (front = destination, back = next hop).
    expect(restored.hasVisited('Rutilicus')).toBe(true);
    expect(restored.hasSeen('Genserra')).toBe(true);
    expect(restored.hasVisited('Genserra')).toBe(false);
    expect(restored.canView('Rutilicus')).toBe(true);
    expect(restored.travelPlan).toEqual(['New Greenland', 'Genserra']);
    expect(restored.travelPlanNext()).toBe('Genserra');
  });

  it('round-trips the reputations (the "reputation with" block)', () => {
    // The reference's "reputation with" block (PlayerInfo.cpp:5098-5104:
    // every government but the player's with its live Reputation()), read
    // into reputationChanges at load (:385-392) and applied by ApplyChanges
    // (:3817-3819 — Government::SetReputation delegates to the GameData
    // politics, Government.cpp:948-980).
    const governments = new Map<string, GovernmentInfo>();
    {
      const root = parseData(readFileSync('endless-sky/data/governments.txt', 'utf8'));
      for (const node of root.children) {
        if (node.tokenOr(0) !== 'government') continue;
        const info = parseGovernmentNode(node);
        if (info.name) governments.set(info.name, info);
      }
    }

    const player = buildPlayer();
    // The app's contract: the politics is injected before the save (Game.
    // wirePolitics; clear() keeps the field).
    player.politics = new Politics(governments);
    // Mission-style writes through the "reputation: " provider: the bunrodea
    // accept block writes = 0 (bunrodea missions.txt:56-59) and the cheats
    // write arbitrary values. A fractional write rides raw — the condition
    // READ truncates (the reference's int64 conversion, PlayerInfo.cpp:4726).
    player.conditions.set('reputation: Bunrodea', 0);
    player.conditions.set('reputation: Pirate', -20);
    player.conditions.set('reputation: Republic', 2.7);

    const blob = serializePlayer(player, 'space');
    // Every government but the player's (the reference's IsPlayer() filter).
    expect(blob.reputations).toBeDefined();
    expect(blob.reputations!.length).toBe(governments.size - 1);
    expect(blob.reputations!.every(([name]) => name !== PLAYER_GOVERNMENT)).toBe(true);
    expect(blob.reputations!.find(([n]) => n === 'Bunrodea')![1]).toBe(0);
    expect(blob.reputations!.find(([n]) => n === 'Pirate')![1]).toBe(-20);
    expect(blob.reputations!.find(([n]) => n === 'Republic')![1]).toBe(2.7);
    // Untouched governments keep their seeds (measured: Avgi 1).
    expect(blob.reputations!.find(([n]) => n === 'Avgi')![1]).toBe(1);

    // The round-trip: a fresh player with the app's injected politics
    // (resolved before the apply, Game.loadSlot) reads them back.
    const decoded = decodeSave(encodeSave(blob))!;
    const restored = new PlayerInfo();
    restored.politics = new Politics(governments);
    restore(restored, decoded);
    expect(restored.politics!.reputation('Bunrodea')).toBe(0);
    expect(restored.politics!.reputation('Pirate')).toBe(-20);
    // The provider's read side truncates the raw value (PlayerInfo.cpp:4726).
    expect(restored.conditions.get('reputation: Republic')).toBe(2);
    expect(restored.conditions.get('reputation: Avgi')).toBe(1);
  });

  it('round-trips the commodities, the fleet hold, the basis and the economy', () => {
    // The reference's CargoHold::Save blocks (CargoHold.cpp:99-150 — the
    // "commodities" and "outfits" entries, non-zero only), the "basis" block
    // (PlayerInfo.cpp:5167-5176) and the GameData save blocks (GameData.cpp:
    // 384-415 — the supplies table and the deferred purchases).
    const player = buildPlayer();
    player.addCommodity('Food', 10);
    player.adjustBasis('Food', 2260);
    // Repair components (SPEC-0030) ride the same round-trip.
    player.repairParts = 3;
    // A zero-ton entry stays out of the save (the reference writes non-zero
    // tons only, CargoHold.cpp:102-116).
    player.commodities.set('Metal', 0);
    const day = player.today();
    // Two acquisition days of Silicon — the hold's entries carry their day.
    player.cargo.add('Silicon', 7, day);
    player.cargo.add('Silicon', 3, day - 1);
    player.cargo.add('Lead', 2, day);

    // The economy — the caller's universe state; the snapshot rides the blob.
    const economy = syntheticEconomy();
    economy.setSupply('A', 'Food', 1234.75);
    economy.setSupply('B', 'Heavy Metals', 500);
    economy.addPurchase('A', 'Food', -30);

    const blob = serializePlayer(player, 'space', economy.snapshot());
    expect(blob.commodities).toEqual([['Food', 10]]);
    expect(blob.repairParts).toBe(3);
    // The hold's manifest in insertion order, each entry carrying its day.
    expect(blob.cargoOutfits).toEqual([
      ['Silicon', [{ count: 7, boughtDay: day }, { count: 3, boughtDay: day - 1 }]],
      ['Lead', [{ count: 2, boughtDay: day }]],
    ]);
    expect(blob.costBasis).toEqual([['Food', 2260]]);
    // The supplies truncate toward zero (the reference's save cast,
    // GameData.cpp:413); the pending purchases ride along.
    expect(blob.economy!.supplies).toEqual([
      ['A', [['Food', 1234]]],
      ['B', [['Heavy Metals', 500]]],
    ]);
    expect(blob.economy!.purchases).toEqual([['A', 'Food', -30]]);

    const decoded = decodeSave(encodeSave(blob));
    expect(decoded).not.toBeNull();
    const restored = new PlayerInfo();
    restore(restored, decoded!);

    expect(restored.getCommodity('Food')).toBe(10);
    expect(restored.commodities.get('Metal')).toBeUndefined();
    // The basis survived — the per-ton average reads the same.
    expect(restored.getBasis('Food')).toBe(226); // trunc(2260 / 10)
    expect(restored.cargo.serialize()).toEqual(blob.cargoOutfits);
    expect(restored.cargo.get('Silicon')).toBe(10);
    expect(restored.cargo.get('Lead')).toBe(2);
    expect(restored.repairParts).toBe(3);

    // The economy is the caller's to apply (the app's loadSlot does the same:
    // Game.ts applies blob.economy with applySnapshot).
    const restoredEconomy = syntheticEconomy();
    restoredEconomy.applySnapshot(decoded!.economy!);
    expect(restoredEconomy.supply('A', 'Food')).toBe(1234);
    expect(restoredEconomy.trade('A', 'Food')).toBe(tradePrice(231, 1234));
    expect(restoredEconomy.supply('B', 'Heavy Metals')).toBe(500);
    expect(restoredEconomy.pendingPurchases()).toEqual([['A', 'Food', -30]]);
  });

  it('a blob without the optional blocks loads them empty', () => {
    // A save from before these fields (or a pilot holding nothing) loads an
    // empty hold / basis / economy — the fields are optional by design.
    const player = buildPlayer();
    const blob = serializePlayer(player, 'space');
    expect(blob.commodities).toBeUndefined();
    expect(blob.cargoOutfits).toBeUndefined();
    expect(blob.costBasis).toBeUndefined();
    expect(blob.economy).toBeUndefined();
    // Zero components write no field (SPEC-0030).
    expect(blob.repairParts).toBeUndefined();

    const decoded = decodeSave(encodeSave(blob));
    expect(decoded).not.toBeNull();
    const restored = new PlayerInfo();
    restore(restored, decoded!);
    expect(restored.getCommodity('Food')).toBe(0);
    expect(restored.cargo.isEmpty()).toBe(true);
    expect(restored.getBasis('Food')).toBe(0);
    expect(restored.repairParts).toBe(0);
  });

  it('a malformed repair-parts count is rejected like any other shape error', () => {
    const player = buildPlayer();
    const blob = serializePlayer(player, 'space');
    for (const bad of [-1, Number.NaN, 1.5 as unknown as number]) {
      const encoded = encodeSave({ ...blob, repairParts: bad });
      // 1.5 survives the shape check but restore floors it; the negatives
      // and the NaN are the blob's shape errors.
      const decoded = decodeSave(encoded);
      if (bad === 1.5) {
        expect(decoded).not.toBeNull();
        const restored = new PlayerInfo();
        restore(restored, decoded!);
        expect(restored.repairParts).toBe(1);
      } else {
        expect(decoded).toBeNull();
      }
    }
    // A stated zero is a valid count — the guard rejects negatives only
    // (the mutation gate's fix seed: a `<=` guard rejects the zero that
    // an older or hand-written blob carries).
    const zero = decodeSave(encodeSave({ ...blob, repairParts: 0 }));
    expect(zero).not.toBeNull();
    const zeroRestored = new PlayerInfo();
    restore(zeroRestored, zero!);
    expect(zeroRestored.repairParts).toBe(0);
  });

  it('round-trips a resolved mission deadline', () => {
    // A relative deadline is resolved once — at offer/accept (the app) — and
    // the reference writes it back with the mission (Mission::Save). The blob
    // carries it as a day/month/year triple; the restore rebuilds the Date.
    const player = buildPlayer();
    const mission = player.acceptedMissions.find(m => m.name === 'Intro [0]');
    expect(mission).toBeDefined();
    mission!.deadline = new GameDate(5, 8, 3013);

    const blob = serializePlayer(player, 'planet');
    expect(blob.missionDeadlines?.['Intro [0]']).toEqual({ day: 5, month: 8, year: 3013 });

    const decoded = decodeSave(encodeSave(blob));
    expect(decoded).not.toBeNull();
    const restored = new PlayerInfo();
    restore(restored, decoded!);
    const restoredMission = restored.acceptedMissions.find(m => m.name === 'Intro [0]');
    expect(restoredMission?.deadline?.day).toBe(5);
    expect(restoredMission?.deadline?.month).toBe(8);
    expect(restoredMission?.deadline?.year).toBe(3013);
    // And the deadline drives the lifecycle on the restored mission.
    const after = new GameDate(6, 8, 3013);
    expect(restoredMission!.checkDeadlinePassed(after)).toBe(true);
  });

  it('writes, reads, lists and deletes the slots (the registry CRUD)', () => {
    const storage = memoryStorage();
    expect(listSlots(storage)).toEqual([]);

    const player = buildPlayer();
    // The allocation is the new pilot's slot; the write lands the blob and
    // moves the recent pointer.
    const slotId = allocateSlot(player, 'planet', storage)!;
    expect(slotId).toBe('slot-1');
    expect(listSlots(storage)).toHaveLength(1);
    // One blob key per slot + the registry key — nothing under the legacy key.
    expect(storage.backing.has(SAVE_KEY)).toBe(false);
    expect(storage.backing.has(slotKey(slotId))).toBe(true);

    const blob = readSlot(slotId, storage);
    expect(blob).not.toBeNull();
    expect(blob!.pilot.firstName).toBe('Elena');
    expect(blob!.scene).toBe('planet');
    // The registry carries the list metadata.
    const info = listSlots(storage)[0];
    expect(info.id).toBe(slotId);
    expect(info.name).toBe('Elena Voss');
    expect(info.system).toBe('Rutilicus');
    expect(info.scene).toBe('planet');
    // The metadata's credits read the blob's account (the purchases in
    // buildPlayer have already spent into it).
    expect(info.credits).toBe(blob!.account.credits);
    expect(info.shipCount).toBe(2);
    expect(info.savedAt).toBeGreaterThan(0);

    // A second pilot's slot — a distinct id, the recent pointer follows.
    const second = new PlayerInfo();
    second.new(loadDefaultScenario(), new PilotProfile());
    second.setName('Bjorn', 'Karlsson');
    const slot2 = allocateSlot(second, 'planet', storage)!;
    expect(slot2).toBe('slot-2');
    expect(recentSlotId(storage)).toBe(slot2);
    expect(writeSlot(slotId, player, 'space', storage)).toBe(true);
    expect(recentSlotId(storage)).toBe(slotId);
    // The list holds both, registry (creation) order.
    expect(listSlots(storage).map(s => s.id)).toEqual([slotId, slot2]);
    // The refreshed record's metadata reads the new scene and the pilot name.
    const refreshed = listSlots(storage).find(s => s.id === slotId)!;
    expect(refreshed.scene).toBe('space');
    expect(refreshed.name).toBe('Elena Voss');
  });

  it('deletes a slot, drops its blob and moves the recent pointer', () => {
    const storage = memoryStorage();
    const player = buildPlayer();
    const slot = allocateSlot(player, 'planet', storage)!;
    const slot2 = allocateSlot(player, 'planet', storage)!;
    writeSlot(slot, player, 'planet', storage);
    expect(recentSlotId(storage)).toBe(slot);

    expect(deleteSlot(slot, storage)).toBe(true);
    expect(readSlot(slot, storage)).toBeNull();
    expect(listSlots(storage).map(s => s.id)).toEqual([slot2]);
    // The pointer pointed at the deleted slot — it falls back to the
    // remaining slot (the newest savedAt).
    expect(recentSlotId(storage)).toBe(slot2);
    // Deleting a slot that is gone reports false and changes nothing.
    expect(deleteSlot(slot, storage)).toBe(false);
  });

  it('holds the registry at the slot cap', () => {
    const storage = memoryStorage();
    const player = buildPlayer();
    for (let i = 0; i < SLOT_LIMIT; i += 1)
      expect(allocateSlot(player, 'planet', storage)).toBe(`slot-${i + 1}`);
    // The cap — the ninth allocation refuses (the caller reports it; the
    // slot screen's Delete frees one).
    expect(allocateSlot(player, 'planet', storage)).toBeNull();
    expect(listSlots(storage)).toHaveLength(SLOT_LIMIT);
    // A write into a deleted slot re-creates the record (the reference
    // re-creates the save file) — but an id past the cap does not sneak in.
    expect(deleteSlot('slot-3', storage)).toBe(true);
    expect(writeSlot('slot-3', player, 'planet', storage)).toBe(true);
    expect(listSlots(storage)).toHaveLength(SLOT_LIMIT);
    expect(writeSlot('slot-99', player, 'planet', storage)).toBe(false);
    expect(listSlots(storage)).toHaveLength(SLOT_LIMIT);
  });

  it('refuses to write an unloaded player and reports a failed write', () => {
    const storage = memoryStorage();
    expect(allocateSlot(new PlayerInfo(), 'planet', storage)).toBeNull();
    expect(writeSlot('slot-1', new PlayerInfo(), 'planet', storage)).toBe(false);
    expect(listSlots(storage)).toEqual([]);

    // A storage that refuses the write (quota, private mode) reports false.
    const broken: SaveStorage = {
      getItem: () => null,
      setItem: () => { throw new Error('quota exceeded'); },
      removeItem: () => {},
    };
    expect(allocateSlot(buildPlayer(), 'space', broken)).toBeNull();
    expect(writeSlot('slot-1', buildPlayer(), 'space', broken)).toBe(false);
  });

  it('rejects a malformed or foreign blob instead of misreading it', () => {
    expect(decodeSave('not json')).toBeNull();
    expect(decodeSave('null')).toBeNull();

    const blob = serializePlayer(buildPlayer(), 'space');
    expect(decodeSave(encodeSave({ ...blob, v: 99 }))).toBeNull();
    // The shape mutations go through JSON directly — they are blobs this
    // build never writes.
    expect(decodeSave(JSON.stringify({ ...blob, scene: 'nowhere' }))).toBeNull();
    expect(decodeSave(JSON.stringify({ ...blob, ships: 'nope' }))).toBeNull();
    expect(decodeSave(encodeSave(blob))?.v).toBe(1);
  });
});

describe('the single-key migration', () => {
  // The pre-slot build wrote the whole game under SAVE_KEY; the owner may
  // have a save in there. The first read after the upgrade moves it into the
  // first slot — the bytes move as-is, the legacy key drops.
  it('moves an existing legacy save into the first slot', () => {
    const storage = memoryStorage();
    const blob = serializePlayer(buildPlayer(), 'planet');
    const legacyJson = encodeSave(blob);
    storage.setItem(SAVE_KEY, legacyJson);

    const slots = listSlots(storage);
    expect(slots).toHaveLength(1);
    expect(slots[0].id).toBe('slot-1');
    expect(slots[0].name).toBe('Elena Voss');
    expect(slots[0].system).toBe('Rutilicus');
    // The bytes moved as-is — no re-encode.
    expect(storage.getItem(slotKey('slot-1'))).toBe(legacyJson);
    // The legacy key dropped; the recent pointer reads the migrated slot.
    expect(storage.getItem(SAVE_KEY)).toBeNull();
    expect(recentSlotId(storage)).toBe('slot-1');
    // And the slot reads back through the normal path.
    expect(readSlot('slot-1', storage)?.pilot.firstName).toBe('Elena');
  });

  it('leaves a malformed legacy blob untouched and lists no slots', () => {
    const storage = memoryStorage();
    storage.setItem(SAVE_KEY, 'not a save');
    expect(listSlots(storage)).toEqual([]);
    // Never destroyed — the migration retries on the next read.
    expect(storage.getItem(SAVE_KEY)).toBe('not a save');
  });

  it('leaves a foreign-version legacy blob untouched', () => {
    const storage = memoryStorage();
    const blob = serializePlayer(buildPlayer(), 'planet');
    storage.setItem(SAVE_KEY, encodeSave({ ...blob, v: 99 }));
    expect(listSlots(storage)).toEqual([]);
    expect(storage.getItem(SAVE_KEY)).not.toBeNull();
  });

  it('does not migrate once the registry exists', () => {
    const storage = memoryStorage();
    const player = buildPlayer();
    const slot = allocateSlot(player, 'planet', storage)!;
    // A legacy key coexisting with the registry (somehow) is left alone —
    // the migration runs only while no registry exists.
    storage.setItem(SAVE_KEY, encodeSave(serializePlayer(buildPlayer(), 'planet')));
    expect(listSlots(storage).map(s => s.id)).toEqual([slot]);
    expect(storage.getItem(SAVE_KEY)).not.toBeNull();
  });

  it('migrates on the read paths too (recentSlotId)', () => {
    const storage = memoryStorage();
    storage.setItem(SAVE_KEY, encodeSave(serializePlayer(buildPlayer(), 'planet')));
    // recentSlotId migrates as well — Continue finds the owner's old save
    // even when the slot list was never read first.
    expect(recentSlotId(storage)).toBe('slot-1');
    expect(storage.getItem(SAVE_KEY)).toBeNull();
  });
});

describe('upload — importSlot', () => {
  it('imports a valid file as a new slot', () => {
    const storage = memoryStorage();
    const json = encodeSave(serializePlayer(buildPlayer(), 'planet'));
    const result = importSlot(json, storage);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.slotId).toBe('slot-1');
    expect(result.name).toBe('Elena Voss');
    expect(readSlot(result.slotId, storage)?.pilot.firstName).toBe('Elena');
    expect(listSlots(storage)).toHaveLength(1);
    // The recent pointer does NOT move on an import — an import is not a
    // save; the fallback covers an imported-only registry.
    expect(recentSlotId(storage)).toBe(result.slotId);
  });

  it('suffixes a colliding pilot name', () => {
    const storage = memoryStorage();
    const json = encodeSave(serializePlayer(buildPlayer(), 'planet'));
    expect(importSlot(json, storage)).toMatchObject({ ok: true, name: 'Elena Voss' });
    // The same pilot imported again — the display name takes a numeric
    // suffix; the registry's label, so it survives the slot's later saves.
    const second = importSlot(json, storage);
    expect(second).toMatchObject({ ok: true, name: 'Elena Voss 2' });
    if (!second.ok) return;
    // A third takes the next number.
    expect(importSlot(json, storage)).toMatchObject({ ok: true, name: 'Elena Voss 3' });
    expect(listSlots(storage).map(s => s.name)).toEqual(['Elena Voss', 'Elena Voss 2', 'Elena Voss 3']);
    // The label survives a later save's metadata refresh (the slot's name,
    // not the blob's).
    writeSlot(second.slotId, buildPlayer(), 'planet', storage);
    expect(listSlots(storage).find(s => s.id === second.slotId)?.name).toBe('Elena Voss 2');
  });

  it('reports a malformed file and imports nothing', () => {
    const storage = memoryStorage();
    expect(importSlot('not json', storage)).toEqual({ ok: false, reason: 'malformed' });
    expect(importSlot('null', storage)).toEqual({ ok: false, reason: 'malformed' });
    expect(importSlot('[1,2,3]', storage)).toEqual({ ok: false, reason: 'malformed' });
    // A right version, wrong shape — the decode checks reject it.
    expect(importSlot(JSON.stringify({ v: SAVE_VERSION }), storage))
      .toEqual({ ok: false, reason: 'malformed' });
    expect(listSlots(storage)).toEqual([]);
    expect(storage.backing.size).toBe(0);
  });

  it('reports a foreign version and imports nothing', () => {
    const storage = memoryStorage();
    const blob = serializePlayer(buildPlayer(), 'planet');
    expect(importSlot(encodeSave({ ...blob, v: 99 }), storage))
      .toEqual({ ok: false, reason: 'version' });
    expect(listSlots(storage)).toEqual([]);
  });

  it('refuses a full registry', () => {
    const storage = memoryStorage();
    const player = buildPlayer();
    for (let i = 0; i < SLOT_LIMIT; i += 1)
      allocateSlot(player, 'planet', storage);
    const json = encodeSave(serializePlayer(buildPlayer(), 'planet'));
    expect(importSlot(json, storage)).toEqual({ ok: false, reason: 'full' });
    expect(listSlots(storage)).toHaveLength(SLOT_LIMIT);
  });
});

describe('slotFileName', () => {
  it('sanitizes the pilot name and carries the in-game date', () => {
    expect(slotFileName('Elena Voss', { day: 16, month: 11, year: 3013 }))
      .toBe('Elena_Voss_16-11-3013.json');
    // No date — the name alone.
    expect(slotFileName('Bjorn Karlsson', null)).toBe('Bjorn_Karlsson.json');
    // Path separators, quotes and other junk drop; whitespace collapses.
    expect(slotFileName('  Weird /Name: "x"  ', null)).toBe('Weird_Name_x.json');
    // An empty name still names a file.
    expect(slotFileName('', null)).toBe('pilot.json');
  });
});

describe('canAutoSave — the gate', () => {
  // This build's reading of the reference's CanBeSaved (PlayerInfo.cpp:
  // 5621-5624): the bound slot stands in for the file path; the dead-player
  // and locked-pilot gates have no faithful counterpart here (no death model,
  // no locked pilot). The reference's planet gate — no save while not landed —
  // is read from the resume scene: planetName persists past takeoff, so the
  // scene is the landed marker (SPEC-0013, issue #29).
  it('refuses with no slot bound', () => {
    expect(canAutoSave(buildPlayer(), null, 'planet')).toBe(false);
  });

  it('refuses an unloaded player', () => {
    expect(canAutoSave(new PlayerInfo(), 'slot-1', 'planet')).toBe(false);
  });

  it('refuses a player not in a system', () => {
    const player = buildPlayer();
    player.systemName = '';
    expect(canAutoSave(player, 'slot-1', 'planet')).toBe(false);
  });

  it('the gate refuses a save in flight', () => {
    // The reference's CanBeSaved requires a planet; the port reads "landed"
    // from the resume scene. A loaded pilot in a system with a slot, but in
    // flight (scene 'space'), is refused (SPEC-0013, issue #29).
    expect(canAutoSave(buildPlayer(), 'slot-1', 'space')).toBe(false);
  });

  it('passes for a landed pilot in a system with a slot', () => {
    expect(canAutoSave(buildPlayer(), 'slot-1', 'planet')).toBe(true);
  });
});

describe('the save blob carries no precise in-system state', () => {
  // The reference's save carries no traffic and no ship positions — a resume
  // drops the player into the stored system (SPEC-0013, REQ-0013.5, issue
  // #29). The guard: the serialized ships carry no position/velocity/facing,
  // and the blob carries no traffic block.
  it('the ships carry no positions and the blob carries no traffic', () => {
    const blob = serializePlayer(buildPlayer(), 'planet');
    expect(blob.ships.length).toBeGreaterThan(0);
    for (const ship of blob.ships) {
      const keys = Object.keys(ship);
      expect(keys).not.toContain('x');
      expect(keys).not.toContain('y');
      expect(keys).not.toContain('position');
      expect(keys).not.toContain('velocity');
      expect(keys).not.toContain('facing');
    }
    expect(blob).not.toHaveProperty('traffic');
  });
});