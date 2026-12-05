import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import { ConditionsStore } from './ConditionsStore.ts';
import { StartConditions } from './StartConditions.ts';
import { PlayerInfo } from './PlayerInfo.ts';
import { PilotProfile, DEFAULT_GAMERULES } from './PilotProfile.ts';
import { BookEntry } from './GameAction.ts';
import { parseShip, type Ship } from './Ship.ts';
import { parseOutfit, type Outfit } from './Outfit.ts';
import { parseMission } from './Mission.ts';

// Tests mirror the reference's PlayerInfo::New semantics for the start flow:
// creating a pilot from a scenario applies the scenario's conditions, and
// naming the pilot updates the pilot profile. The economy tests mirror the
// reference's BuyShip / SellShip / AddStock values: a ship's price is its
// chassis plus its default outfits' value, and a sale pays the depreciated
// value (full within the grace period).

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

// The same catalog the outfitter loads (the four outfit files).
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

function makePlayer(): PlayerInfo {
  const player = new PlayerInfo();
  player.new(loadDefaultScenario(), new PilotProfile());
  return player;
}

describe('PlayerInfo', () => {
  it('starts empty (no pilot)', () => {
    const player = new PlayerInfo();
    expect(player.isLoaded()).toBe(false);
    expect(player.getSystem()).toBe('');
    expect(player.getPlanet()).toBe('');
    expect(player.getDate()).toBeNull();
  });

  it('creates a pilot from a start scenario', () => {
    const start = loadDefaultScenario();
    const pilot = new PilotProfile(DEFAULT_GAMERULES);
    pilot.new(DEFAULT_GAMERULES);
    const player = new PlayerInfo();
    player.new(start, pilot);

    expect(player.isLoaded()).toBe(true);
    expect(player.getSystem()).toBe('Rutilicus');
    expect(player.getPlanet()).toBe('New Boston');
    expect(player.getDate()?.toString()).toBe('Tue, 16 Nov 3013');
    expect(player.getAccounts().credits).toBe(480000);
    expect(player.getAccounts().creditScore).toBe(400);
  });

  it('applies the scenario condition assignments', () => {
    const start = loadDefaultScenario();
    const pilot = new PilotProfile();
    const player = new PlayerInfo();
    player.new(start, pilot);

    expect(player.conditions.has('license: Pilot\'s')).toBe(true);
    expect(player.conditions.has('species: human')).toBe(true);
    expect(player.conditions.has('human space start')).toBe(true);
    expect(player.conditions.has('start: default')).toBe(true);
    expect(player.conditions.has('start: vanilla')).toBe(true);
  });

  it('clears any previous player when creating a new one', () => {
    const start = loadDefaultScenario();
    const first = new PilotProfile();
    const player = new PlayerInfo();
    player.new(start, first);
    player.addLogEntry(new BookEntry());
    expect(player.logbook.length).toBe(1);

    player.new(start, new PilotProfile());
    expect(player.logbook.length).toBe(0);
  });

  it('sets the pilot name and propagates it to the pilot profile', () => {
    const start = loadDefaultScenario();
    const pilot = new PilotProfile();
    const player = new PlayerInfo();
    player.new(start, pilot);
    player.setName('Elena', 'Voss');

    expect(player.firstName).toBe('Elena');
    expect(player.lastName).toBe('Voss');
    expect(player.pilot!.fullName()).toBe('Elena Voss');
  });

  it('keeps a copy of the scenario (startData)', () => {
    const start = loadDefaultScenario();
    const player = new PlayerInfo();
    player.new(start, new PilotProfile());
    expect(player.startData).toBe(start);
  });

  it('buys a ship: pays for it and adds it to the fleet', () => {
    const player = makePlayer();

    const shuttle = parseShip(findShipNode('Shuttle'));
    expect(player.canAffordShip(shuttle, CATALOG)).toBe(true);
    expect(player.buyShip(shuttle, 'Watchful', CATALOG)).toBe(true);
    expect(player.ships).toHaveLength(1);
    expect(player.ships[0].givenName).toBe('Watchful');
    // The reference's price: the chassis plus the default outfits' value
    // (PlayerInfo::BuyShip charges Depreciation::Value(*model) = hull +
    // outfits).
    const outfitsValue = shuttle.outfits
      .reduce((sum, o) => sum + (CATALOG.get(o.name)?.cost ?? 0) * o.count, 0);
    expect(player.account.credits).toBe(480000 - shuttle.cost - outfitsValue);
    expect(player.flagship()?.givenName).toBe('Watchful');
  });

  it('prices a ship as its chassis plus its default outfits', () => {
    const player = makePlayer();
    const shuttle = parseShip(findShipNode('Shuttle'));
    const outfitsValue = shuttle.outfits
      .reduce((sum, o) => sum + (CATALOG.get(o.name)?.cost ?? 0) * o.count, 0);
    // The Shuttle: 180,000 chassis + 35,000 + 6,000 + 20,000 + 26,000 +
    // 21,000 + 50,000 outfits = 338,000 (the reference's listed price).
    expect(shuttle.cost).toBe(180000);
    expect(outfitsValue).toBe(158000);
    expect(player.shipCost(shuttle, CATALOG)).toBe(338000);
  });

  it('records the purchase day and the default outfits on the owned ship', () => {
    const player = makePlayer();
    const shuttle = parseShip(findShipNode('Shuttle'));
    player.buyShip(shuttle, 'Watchful', CATALOG);

    const owned = player.flagship()!;
    expect(owned.boughtDay).toBe(player.today());
    expect(owned.outfits.map(o => o.name)).toEqual(shuttle.outfits.map(o => o.name));
    expect(owned.outfits.every(o => o.boughtDay === player.today())).toBe(true);
    // The shared model is never mutated — each owned ship carries its own
    // outfit list.
    expect((shuttle.outfits[0] as unknown as Record<string, unknown>).boughtDay).toBeUndefined();
  });

  it('refuses to buy a ship the player cannot afford', () => {
    const player = makePlayer();

    const shuttle = parseShip(findShipNode('Shuttle'));
    player.account.credits = 100; // too little

    expect(player.canAffordShip(shuttle, CATALOG)).toBe(false);
    expect(player.buyShip(shuttle, 'Watchful', CATALOG)).toBe(false);
    expect(player.ships).toHaveLength(0);
    expect(player.account.credits).toBe(100); // unchanged
  });

  it('sells a ship back at its value within the grace period and promotes the next ship', () => {
    const player = makePlayer();
    // The test is about the sale and the flagship promotion, not about prices
    // — fund the buys.
    player.account.credits = 2000000;
    const shuttle = parseShip(findShipNode('Shuttle'));
    const sparrow = parseShip(findShipNode('Sparrow'));
    player.buyShip(shuttle, 'Watchful', CATALOG);
    player.buyShip(sparrow, 'Fast', CATALOG);
    const creditsAfterBuys = player.account.credits;

    // Within the grace period the sale pays the full value — hull + outfits —
    // so the sale returns exactly what the purchase took.
    const proceeds = player.sellShip(player.flagship()!, CATALOG);
    expect(proceeds).toBe(338000);
    expect(player.account.credits).toBe(creditsAfterBuys + 338000);
    expect(player.ships).toHaveLength(1);
    // The reference's SellShip resets the flagship; the next ship takes over.
    expect(player.flagship()?.givenName).toBe('Fast');
  });

  it('sells a ship for less once it depreciates', () => {
    const player = makePlayer();
    const shuttle = parseShip(findShipNode('Shuttle'));
    player.buyShip(shuttle, 'Watchful', CATALOG);
    player.advanceDate(30);

    const value = player.shipSellValue(player.flagship()!, CATALOG);
    expect(value).toBeLessThan(338000);
    // 30 days in: past the 7-day grace, still high (the decay is gentle).
    expect(value).toBeGreaterThan(338000 * 0.9);

    const creditsBefore = player.account.credits;
    player.sellShip(player.flagship()!, CATALOG);
    expect(player.account.credits).toBe(creditsBefore + value);
    expect(player.ships).toHaveLength(0);
    expect(player.flagship()).toBeNull();
  });

  it('sells a ship that is not in the fleet for nothing', () => {
    const player = makePlayer();
    const shuttle = parseShip(findShipNode('Shuttle'));
    const stranger = parseShip(findShipNode('Shuttle'));
    player.buyShip(shuttle, 'Watchful', CATALOG);

    const creditsBefore = player.account.credits;
    expect(player.sellShip({ model: stranger, givenName: 'Other', outfits: [], boughtDay: 0 }, CATALOG)).toBeNull();
    expect(player.account.credits).toBe(creditsBefore);
    expect(player.ships).toHaveLength(1);
  });

  it('buys and installs an outfit: credits move and the ship gains the entry', () => {
    const player = makePlayer();
    const shuttle = parseShip(findShipNode('Shuttle'));
    player.buyShip(shuttle, 'Watchful', CATALOG);
    const creditsBefore = player.account.credits;

    const blaster = CATALOG.get('Energy Blaster')!;
    expect(player.buyOutfit(player.flagship()!, blaster)).toBe(true);
    expect(player.account.credits).toBe(creditsBefore - blaster.cost);
    const owned = player.flagship()!;
    const entry = owned.outfits.find(o => o.name === 'Energy Blaster');
    expect(entry).toBeDefined();
    expect(entry!.count).toBe(1);
    expect(entry!.boughtDay).toBe(player.today());
  });

  it('refuses to buy an outfit the player cannot afford', () => {
    const player = makePlayer();
    const shuttle = parseShip(findShipNode('Shuttle'));
    player.buyShip(shuttle, 'Watchful', CATALOG);
    player.account.credits = 10;

    const blaster = CATALOG.get('Energy Blaster')!;
    expect(player.buyOutfit(player.flagship()!, blaster)).toBe(false);
    expect(player.account.credits).toBe(10);
    expect(player.outfitCount(player.flagship()!, 'Energy Blaster')).toBe(0);
  });

  it('sells an installed outfit back at its full value within the grace period', () => {
    const player = makePlayer();
    const shuttle = parseShip(findShipNode('Shuttle'));
    player.buyShip(shuttle, 'Watchful', CATALOG);
    const creditsBefore = player.account.credits;

    const blaster = CATALOG.get('Energy Blaster')!;
    player.buyOutfit(player.flagship()!, blaster);
    const refund = player.sellOutfit(player.flagship()!, blaster);
    expect(refund).toBe(blaster.cost);
    expect(player.account.credits).toBe(creditsBefore);
    expect(player.outfitCount(player.flagship()!, 'Energy Blaster')).toBe(0);
  });

  it('sells the newest acquisition of an outfit first (the least depreciated)', () => {
    const player = makePlayer();
    const shuttle = parseShip(findShipNode('Shuttle'));
    player.buyShip(shuttle, 'Watchful', CATALOG);

    const blaster = CATALOG.get('Energy Blaster')!;
    const owned = player.flagship()!;
    player.buyOutfit(owned, blaster);       // bought day D
    player.advanceDate(10);
    player.buyOutfit(owned, blaster);       // bought day D + 10
    player.advanceDate(10);                 // now day D + 20

    // The reference's fleet record sells the least depreciated items first:
    // the day D + 10 acquisition (age 10) sells for ~99% of full, while the
    // day D acquisition (age 20) would sell for ~96% — the refund lands in
    // the newest bin's range, not the oldest's.
    const refund = player.sellOutfit(owned, blaster);
    expect(refund).toBeLessThan(blaster.cost);
    expect(refund).toBeGreaterThan(blaster.cost * 0.98);
    expect(player.outfitCount(owned, 'Energy Blaster')).toBe(1);
  });

  it('buys a license: credits move and the license condition is recorded', () => {
    const player = makePlayer();
    const creditsBefore = player.account.credits;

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
    expect(player.conditions.has('license: Navy')).toBe(false);
    expect(player.buyLicense(license)).toBe(true);
    expect(player.account.credits).toBe(creditsBefore - 5000);
    expect(player.conditions.has('license: Navy')).toBe(true);
  });

  it('exposes fleet-derived conditions to missions', () => {
    const player = makePlayer();
    // The fleet-conditions test is not about prices — fund the buys.
    player.account.credits = 1000000;

    const shuttle = parseShip(findShipNode('Shuttle'));
    const sparrow = parseShip(findShipNode('Sparrow'));
    player.buyShip(shuttle, 'Watchful', CATALOG);
    player.buyShip(sparrow, 'Fast', CATALOG);

    expect(player.conditions.get('total ships')).toBe(2);
    expect(player.conditions.get('ships: Transport')).toBe(1);
    expect(player.conditions.get('ships: Interceptor')).toBe(1);
    expect(player.conditions.get('ships: Fighter')).toBe(0);
    expect(player.conditions.get('ship model: Shuttle')).toBe(1);
  });

  it('accepts the intro mission: conditions, logs and tracking', () => {
    const player = makePlayer();

    const shuttle = parseShip(findShipNode('Shuttle'));
    player.buyShip(shuttle, 'Watchful', CATALOG);

    const mission = parseMission(findIntroMissionNode(), player.conditions);
    expect(mission.isOfferable()).toBe(true);

    player.acceptMission(mission);

    expect(player.conditions.get('Intro [0]: offered')).toBe(1);
    expect(player.conditions.get('Intro [0]: active')).toBe(1);
    expect(player.acceptedMissions.some(m => m.name === 'Intro [0]')).toBe(true);
    expect(player.logbook.length).toBe(1);
    expect(player.logbook[0].paragraphs[0]).toContain('James');
    expect(player.specialLogs.get('Minor People')?.get('James')?.paragraphs[0]).toContain('old man');
  });

  it('declines the intro mission: conditions only', () => {
    const start = loadDefaultScenario();
    const player = new PlayerInfo();
    player.new(start, new PilotProfile());

    const mission = parseMission(findIntroMissionNode(), player.conditions);
    player.declineMission(mission);

    expect(player.conditions.get('Intro [0]: offered')).toBe(1);
    expect(player.conditions.get('Intro [0]: declined')).toBe(1);
    expect(player.conditions.has('Intro [0]: active')).toBe(false);
  });

  it('stores special log entries by category and heading', () => {
    const player = new PlayerInfo();
    const entry = new BookEntry();
    entry.paragraphs.push('Republic: democracies.');
    player.addSpecialLog('Factions', 'Republic', entry);

    expect(player.specialLogs.get('Factions')?.get('Republic')).toBe(entry);
  });
});
