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
  clearSave,
  decodeSave,
  encodeSave,
  hasSave,
  readSave,
  serializePlayer,
  writeSave,
  SAVE_KEY,
  type SaveBlob,
  type SaveStorage,
} from './SaveLoad.ts';

// The save/load round-trip against the real data files — the same oracle the
// PlayerInfo tests use. The save stores ship models and missions by NAME (the
// reference resolves its saved nodes against GameData the same way), so the
// tests resolve them back from the submodule files exactly the way the app's
// loadGame does (src/app/Game.ts).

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

// Resolve the blob's fleet and missions the way the app's loadGame does:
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
      // loadGame does it (PlayerInfo.cpp:587-588's distribution).
      hold: createShipHold(model, entry.hold),
    });
  }
  const starts = [loadDefaultScenario()];
  const start = starts.find(s => s.getIdentifier() === blob.startIdentifier) ?? null;
  applySaveBlob(player, blob, { ships, start });
  for (const name of blob.missions) {
    if (name === 'Intro [0]') {
      const mission = parseMission(findIntroMissionNode(), player.conditions);
      // The resolved deadline comes back with the mission (the app's loadGame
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
    // (resolved before the apply, Game.loadGame) reads them back.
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

    // The economy is the caller's to apply (the app's loadGame does the same:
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

    const decoded = decodeSave(encodeSave(blob));
    expect(decoded).not.toBeNull();
    const restored = new PlayerInfo();
    restore(restored, decoded!);
    expect(restored.getCommodity('Food')).toBe(0);
    expect(restored.cargo.isEmpty()).toBe(true);
    expect(restored.getBasis('Food')).toBe(0);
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

  it('writes, reads, reports and clears the single slot', () => {
    const storage = memoryStorage();
    expect(hasSave(storage)).toBe(false);

    const player = buildPlayer();
    expect(writeSave(player, 'planet', storage)).toBe(true);
    expect(hasSave(storage)).toBe(true);
    // One slot — one key.
    expect(storage.backing.size).toBe(1);
    expect(storage.backing.has(SAVE_KEY)).toBe(true);

    const blob = readSave(storage);
    expect(blob).not.toBeNull();
    expect(blob!.pilot.firstName).toBe('Elena');
    expect(blob!.scene).toBe('planet');

    clearSave(storage);
    expect(hasSave(storage)).toBe(false);
    expect(readSave(storage)).toBeNull();
  });

  it('refuses to write an unloaded player and reports a failed write', () => {
    const storage = memoryStorage();
    expect(writeSave(new PlayerInfo(), 'planet', storage)).toBe(false);
    expect(hasSave(storage)).toBe(false);

    // A storage that refuses the write (quota, private mode) reports false.
    const broken: SaveStorage = {
      getItem: () => null,
      setItem: () => { throw new Error('quota exceeded'); },
      removeItem: () => {},
    };
    expect(writeSave(buildPlayer(), 'space', broken)).toBe(false);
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