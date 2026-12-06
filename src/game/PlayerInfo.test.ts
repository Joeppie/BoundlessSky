import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import { ConditionsStore } from './ConditionsStore.ts';
import { StartConditions } from './StartConditions.ts';
import { PlayerInfo, createShipHold } from './PlayerInfo.ts';
import { PilotProfile, DEFAULT_GAMERULES } from './PilotProfile.ts';
import { BookEntry } from './GameAction.ts';
import { parseShip, type Ship } from './Ship.ts';
import { parseOutfit, type Outfit } from './Outfit.ts';
import { parseMission, type Mission } from './Mission.ts';
import { applySaveBlob, decodeSave, encodeSave, serializePlayer } from './SaveLoad.ts';
import { CargoHold } from './CargoHold.ts';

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
    expect(player.sellShip({
      model: stranger, givenName: 'Other', outfits: [], boughtDay: 0,
      hold: createShipHold(stranger),
    }, CATALOG)).toBeNull();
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

describe('Derived conditions — the gap-#8 readers (PlayerInfo.cpp:3987-4015 and after)', () => {
  // The condition providers registerGap8Conditions carries. The oracle
  // values are hand-computed over the default scenario's date (16 11 3013,
  // starts.txt:22) and the ships.txt stats the tests quote.

  it('reads the date conditions off the scenario date', () => {
    const player = makePlayer();
    expect(player.conditions.get('day')).toBe(16);
    expect(player.conditions.get('month')).toBe(11);
    expect(player.conditions.get('year')).toBe(3013);
    // Zeller's congruence (Date.cpp:346-359 — Saturday = 0): 16 11 3013 is
    // a Tuesday; the other weekdays read 0.
    expect(player.conditions.get('weekday: tuesday')).toBe(1);
    expect(player.conditions.get('weekday: saturday')).toBe(0);
    // The simplified leap rule (Date.cpp:302-318 — !(Year()%4) alone): 3013
    // is not a leap year, Nov 16 is day 320 of the year, 45 remain.
    expect(player.conditions.get('days since year start')).toBe(320);
    expect(player.conditions.get('days until year end')).toBe(45);
    // The full Gregorian epoch count (Date.cpp:320-343).
    expect(player.conditions.get('days since epoch')).toBe(1100430);
  });

  it('reads and writes the account conditions, clamping credits at zero', () => {
    const player = makePlayer();
    // The scenario's account block (starts.txt:26-31): 480000 credits,
    // score 400, a 480000-principal mortgage.
    expect(player.conditions.get('credits')).toBe(480000);
    expect(player.conditions.get('credit score')).toBe(400);
    expect(player.conditions.get('unpaid mortgages')).toBe(480000);
    // The credits setter clamps at zero (the reference's
    // SetCredits(clamp(value, 0, limit)), PlayerInfo.cpp:4019-4030).
    player.conditions.set('credits', 5000);
    expect(player.account.credits).toBe(5000);
    player.conditions.set('credits', -100);
    expect(player.account.credits).toBe(0);
  });

  it('reads and writes the salary income map (PlayerInfo.cpp:4049-4059)', () => {
    const player = makePlayer();
    expect(player.conditions.get('salary: merchant marine')).toBe(0);
    player.conditions.set('salary: merchant marine', 2000);
    expect(player.account.salaries.get('merchant marine')).toBe(2000);
    expect(player.conditions.get('salary: merchant marine')).toBe(2000);
  });

  it('sums the fleet space conditions (PlayerInfo.cpp:4294-4318)', () => {
    const player = makePlayer();
    expect(player.conditions.get('passenger space')).toBe(0);
    player.grantShip(parseShip(findShipNode('Shuttle')), 'Watchful');
    player.grantShip(parseShip(findShipNode('Wasp')), 'Fast');
    // Shuttle: bunks 6, required crew 1 (ships.txt:3662-3663) → 5 free
    // bunks; Wasp: bunks 2, crew 1 (ships.txt:4227-4228) → 1.
    expect(player.conditions.get('passenger space')).toBe(6);
    // Wasp carries cargo space 10 (ships.txt:4233), the Shuttle 20
    // (ships.txt:3668).
    expect(player.conditions.get('cargo space')).toBe(30);
    // The free forms read the pooled hold: nothing carried, the whole
    // fleet's space is free (the mission reservations are zero).
    expect(player.conditions.get('passenger space free')).toBe(6);
    expect(player.conditions.get('cargo space free')).toBe(30);
  });

  it('counts the outfit holdings across cargo, storage and ships (PlayerInfo.cpp:4388-4417)', () => {
    const player = makePlayer();
    player.account.credits = 1000000;
    expect(player.conditions.get('outfit: Energy Blaster')).toBe(0);
    player.buyShip(parseShip(findShipNode('Shuttle')), 'Watchful', CATALOG);
    // The installed copy counts.
    player.buyOutfit(player.flagship()!, CATALOG.get('Energy Blaster')!);
    expect(player.conditions.get('outfit: Energy Blaster')).toBe(1);
    // Planetary storage counts too.
    const storage = player.planetaryStorage.get('New Boston') ?? new CargoHold();
    storage.add('Energy Blaster', 2, player.today());
    player.planetaryStorage.set('New Boston', storage);
    expect(player.conditions.get('outfit: Energy Blaster')).toBe(3);
  });

  it('sums the ship attribute conditions (PlayerInfo.cpp:4196-4207)', () => {
    const player = makePlayer();
    player.grantShip(parseShip(findShipNode('Wasp')), 'Fast');
    // Wasp: cargo space 10, outfit space 150 (ships.txt:4233-4234).
    expect(player.conditions.get('ship attribute: cargo space')).toBe(10);
    expect(player.conditions.get('ship attribute: outfit space')).toBe(150);
    // An attribute no owned ship carries reads 0 (the parsed model does not
    // recompute on purchase — the documented partial).
    expect(player.conditions.get('ship attribute: quantum keystone')).toBe(0);
  });

  it('reads landing access off the flagship and the location index (PlayerInfo.cpp:4669-4672)', () => {
    const player = makePlayer();
    // No flagship: no landing access anywhere.
    expect(player.conditions.get('landing access: New Boston')).toBe(0);
    player.grantShip(parseShip(findShipNode('Shuttle')), 'Watchful');
    // With a flagship and no location index, every known planet reads 1
    // (this build gates no landability — docs/LIMITS.md).
    expect(player.conditions.get('landing access: New Boston')).toBe(1);
    // The index answers the known-planet half when the app injected it.
    player.locationContext = {
      planets: new Map([['New Boston',
        { attributes: [], government: 'Republic', system: 'Rutilicus', hasSpaceport: true }]]),
      systems: new Map(),
      distance: () => -1,
      visitedSystems: new Set(),
      visitedPlanets: new Set(),
      rand: () => 0,
    };
    expect(player.conditions.get('landing access: New Boston')).toBe(1);
    expect(player.conditions.get('landing access: Nowhere')).toBe(0);
  });

  it('reads the visited sets (PlayerInfo.cpp:4654-4667)', () => {
    const player = makePlayer();
    expect(player.conditions.get('visited system: Rutilicus')).toBe(0);
    player.visitSystem('Rutilicus');
    player.landOn('New Boston');
    expect(player.conditions.get('visited system: Rutilicus')).toBe(1);
    expect(player.conditions.get('visited planet: New Boston')).toBe(1);
    expect(player.conditions.get('visited system: Aludra')).toBe(0);
    expect(player.conditions.get('visited planet: Midgard')).toBe(0);
  });

  it('reads the charted hop counts and the no-route -1 (PlayerInfo.cpp:4673-4717)', () => {
    const player = makePlayer();
    player.hyperjumpDistance = (from, to) => (from === 'Rutilicus' && to === 'Aludra' ? 2 : -1);
    player.planetSystemResolver = name => (name === 'Aludra Prime' ? 'Aludra' : undefined);
    expect(player.conditions.get('hyperjumps to system: Aludra')).toBe(2);
    // An unknown system or no route reads the reference's -1.
    expect(player.conditions.get('hyperjumps to system: Nowhere')).toBe(-1);
    expect(player.conditions.get('hyperjumps to planet: Aludra Prime')).toBe(2);
    // A planet the index does not resolve reads -1.
    expect(player.conditions.get('hyperjumps to planet: Unknown')).toBe(-1);
    // Without the injected distance, every read is -1 too.
    player.hyperjumpDistance = null;
    expect(player.conditions.get('hyperjumps to system: Aludra')).toBe(-1);
  });

  it('reads the entry and previous records (PlayerInfo.cpp:4592-4625)', () => {
    const player = makePlayer();
    // TakeOff sets the entry to TAKE_OFF (Engine.cpp:270).
    player.takeOff();
    expect(player.conditions.get('entered system by: takeoff')).toBe(1);
    expect(player.conditions.get('entered system by: hyperdrive')).toBe(0);
    // The warp entry the flight view sets at the jump arrival.
    player.entry = 'hyperdrive';
    expect(player.conditions.get('entered system by: hyperdrive')).toBe(1);
    // The move records: setSystem keeps the old system, landOn the old
    // planet (PlayerInfo.cpp:986-991, :2106).
    player.setSystem('Aludra');
    player.landOn('Midgard');
    expect(player.conditions.get('previous system: Rutilicus')).toBe(1);
    expect(player.conditions.get('previous planet: New Boston')).toBe(1);
    expect(player.conditions.get('previous system: Aludra')).toBe(0);
    expect(player.conditions.get('previous planet: Midgard')).toBe(0);
  });

  it('reads the pilot name (PlayerInfo.cpp:4224-4231)', () => {
    const player = makePlayer();
    player.setName('Elena', 'Voss');
    expect(player.conditions.get('name: Elena Voss')).toBe(1);
    expect(player.conditions.get('name: Ivan Voss')).toBe(0);
    expect(player.conditions.get('first name: Elena')).toBe(1);
    expect(player.conditions.get('last name: Voss')).toBe(1);
    expect(player.conditions.get('first name: Ivan')).toBe(0);
  });
});

describe('Knowledge gating — hidden and shrouded systems (PlayerInfo.cpp:3051-3143)', () => {
  // The synthetic neighborhood: Alpha (current, visited) links Beta, Gamma,
  // Veil, Cloaked and Delta; Delta is hidden and links Alpha; Epsilon is
  // hidden and unlinked; Eta (unvisited here) links Zeta; Shrouded links
  // Eta; Veil is shrouded and links only the unviewable Zeta; Cloaked is
  // hidden and shrouded, linking only Zeta. The Visit rule (PlayerInfo.cpp:
  // 3149-3156) checks the visited system's own links for the hidden neighbors.

  function knowledgePlayer(): PlayerInfo {
    const player = makePlayer();
    player.systemName = 'Alpha';
    player.visitSystem('Alpha');
    const facts: Record<string, { hidden?: boolean; shrouded?: boolean; links: string[] }> = {
      Alpha: { links: ['Beta', 'Gamma', 'Veil', 'Cloaked', 'Delta'] },
      Beta: { links: ['Alpha'] },
      Gamma: { links: ['Alpha'] },
      Delta: { hidden: true, links: ['Alpha'] },
      Epsilon: { hidden: true, links: ['Nowhere'] },
      Eta: { links: ['Zeta'] },
      Shrouded: { shrouded: true, links: ['Eta'] },
      Veil: { shrouded: true, links: ['Zeta'] },
      Cloaked: { hidden: true, shrouded: true, links: ['Zeta'] },
    };
    player.systemKnowledge = name => {
      const fact = facts[name];
      return fact
        ? { hidden: fact.hidden ?? false, shrouded: fact.shrouded ?? false, links: fact.links }
        : undefined;
    };
    return player;
  }

  it('marks a hidden neighbor seen only when the visited system links it (PlayerInfo.cpp:3149-3156)', () => {
    const player = knowledgePlayer();
    // Delta: hidden, but Alpha links it directly → marked.
    player.markSeenNeighbor('Alpha', 'Delta');
    expect(player.seenSystems.has('Delta')).toBe(true);
    // Epsilon: hidden, Alpha does not link it → not marked.
    player.markSeenNeighbor('Alpha', 'Epsilon');
    expect(player.seenSystems.has('Epsilon')).toBe(false);
    // Beta: not hidden → marked whatever the links.
    player.markSeenNeighbor('Alpha', 'Beta');
    expect(player.seenSystems.has('Beta')).toBe(true);
  });

  it('hasSeen: the current system, the seen worlds, and the shrouded rules (:3051-3096)', () => {
    const player = knowledgePlayer();
    // The current system always.
    expect(player.hasSeen('Alpha')).toBe(true);
    // A seen, non-shrouded system.
    player.visitSystem('Beta');
    player.markSeenNeighbor('Alpha', 'Beta');
    expect(player.hasSeen('Beta')).toBe(true);
    // An unseen, non-shrouded system with nothing charting it.
    expect(player.hasSeen('Gamma')).toBe(false);
    // Shrouded, linked to a viewable system (Eta visited, not shrouded).
    player.visitSystem('Eta');
    expect(player.hasSeen('Shrouded')).toBe(true);
    // Shrouded, no viewable link, but a direct link of the current system
    // and not hidden: visible from here.
    expect(player.hasSeen('Veil')).toBe(true);
    // Hidden and shrouded, in the same position: the hidden rule holds it.
    expect(player.hasSeen('Cloaked')).toBe(false);
    // A hidden, seen system (Delta was marked above by the linking rule).
    player.markSeenNeighbor('Alpha', 'Delta');
    expect(player.hasSeen('Delta')).toBe(true);
  });

  it('hasSeen: a mission charts its waypoint and destination (:3064-3080)', () => {
    const player = knowledgePlayer();
    player.planetSystemResolver = name => (name === 'Midgard' ? 'Beta' : undefined);
    const root = parseData(`
mission "Chart Test"
	waypoint "Zeta"
	destination "Midgard"
`);
    player.acceptMission(parseMission(root.children[0], player.conditions));
    // The waypoint charts Zeta (the mission-chart check runs for every
    // visible mission, shrouded or not).
    expect(player.hasSeen('Zeta')).toBe(true);
    // The destination charts Beta for KnowsName — which the exclusion
    // argument does not remove (KnowsName carries its own mission half,
    // :3135-3137).
    expect(player.hasSeen('Beta', true)).toBe(true);
    // An invisible mission charts nothing.
    const hiddenRoot = parseData(`
mission "Hidden Chart"
	invisible
	waypoint "Gamma"
`);
    player.acceptMission(parseMission(hiddenRoot.children[0], player.conditions));
    expect(player.hasSeen('Gamma')).toBe(false);
  });

  it('canView: visited and not shrouded, or current (:3101-3106)', () => {
    const player = knowledgePlayer();
    expect(player.canView('Alpha')).toBe(true); // current
    player.visitSystem('Beta');
    expect(player.canView('Beta')).toBe(true); // visited, not shrouded
    player.visitSystem('Shrouded');
    expect(player.canView('Shrouded')).toBe(false); // shrouded
    expect(player.canView('Gamma')).toBe(false); // unvisited
  });

  it('knowsName: canView, or a job/mission destination charts the system (:3128-3143)', () => {
    const player = knowledgePlayer();
    player.visitSystem('Beta');
    expect(player.knowsName('Beta')).toBe(true); // canView
    // No resolver: nothing else is known.
    expect(player.knowsName('Gamma')).toBe(false);
    // With the resolver, an available job's destination charts its system.
    player.planetSystemResolver = name => (name === 'Midgard' ? 'Gamma' : undefined);
    const root = parseData(`
mission "Chart Job"
	job
	destination "Midgard"
`);
    player.availableJobs = [parseMission(root.children[0], player.conditions)];
    expect(player.knowsName('Gamma')).toBe(true);
    // An invisible accepted mission does not chart (the reference's
    // IsVisible check on the mission half).
    player.availableJobs = [];
    const hiddenRoot = parseData(`
mission "Hidden Chart Job"
	invisible
	destination "Midgard"
`);
    player.acceptMission(parseMission(hiddenRoot.children[0], player.conditions));
    expect(player.knowsName('Gamma')).toBe(false);
  });
});

// U13 — the on-visit action execution and the visit-dialog anti-spam
// (PlayerInfo.cpp:4917-4954, Mission::Do's VISIT route Mission.cpp:1262-
// 1358, MissionAction::Do's display rules MissionAction.cpp:316-357): the
// landing's visit branch runs the action's GameAction half (VISIT writes no
// conditions), then the dialog follows the reference's two paths — the
// unique missions' own panels, the non-unique missions' aggregated panel
// with the count note — and the freshlyLoaded guard skips the branch on a
// save-resume landing.
describe('The landing\'s on-visit step (U13 — PlayerInfo.cpp:4930-4954)', () => {
  // One synthetic mission node over the game's parser (the knowledge-gating
  // tests' pattern). The `to complete` gate keeps the mission from being
  // completable at its destination, so the landing reaches the visit branch
  // (the reference's else-if chain: failed → complete → visit).
  function visitMission(text: string, player: PlayerInfo): Mission {
    const root = parseData(text);
    const node = root.children.find(n => n.tokenOr(0) === 'mission');
    if (!node) throw new Error('mission node not found');
    return parseMission(node, player.conditions);
  }

  it('executes the on-visit GameAction half AND shows the text', () => {
    const player = makePlayer();
    const mission = visitMission(`
mission "Visit Test"
	source "A"
	destination "Gemstone"
	to complete
		has "never"
	on visit
		payment 500
		log "Visited."
		dialog \`The view from orbit is stunning.\`
`, player);
    player.acceptMission(mission);
    const before = player.account.credits;
    const events = player.checkLanded('Gemstone');
    // The action half ran: the payment landed, the log was written.
    expect(player.account.credits).toBe(before + 500);
    expect(player.logbook.some(e => e.paragraphs.includes('Visited.'))).toBe(true);
    // The unique mission's own dialog event rides (the app draws the
    // phrase form; this one carries the inline text).
    expect(events).toHaveLength(1);
    expect(events[0].kind).toBe('visited');
    if (events[0].kind !== 'visited') throw new Error('unreachable');
    expect(events[0].mission).toBe(mission);
    expect(events[0].text).toBe('The view from orbit is stunning.');
  });

  it('an on-visit with NO text still executes its action half', () => {
    const player = makePlayer();
    const mission = visitMission(`
mission "Visit Silent Test"
	source "A"
	destination "Gemstone"
	to complete
		has "never"
	on visit
		payment 700
`, player);
    player.acceptMission(mission);
    const before = player.account.credits;
    // A unique mission with no dialog: Do runs the action, pushes nothing;
    // the collection never joins a unique mission (:4933-4934) — no event.
    const events = player.checkLanded('Gemstone');
    expect(events).toEqual([]);
    expect(player.account.credits).toBe(before + 700);
  });

  it('the anti-spam guard: two non-unique missions at one destination', () => {
    const player = makePlayer();
    const first = visitMission(`
mission "Stacked Job One"
	repeat 2
	source "A"
	destination "Gemstone"
	to complete
		has "never"
	on visit
		payment 100
		dialog \`First arrival.\`
`, player);
    const second = visitMission(`
mission "Stacked Job Two"
	repeat 2
	source "A"
	destination "Gemstone"
	to complete
		has "never"
	on visit
		payment 200
		dialog \`Second arrival.\`
`, player);
    player.acceptMission(first);
    player.acceptMission(second);
    const before = player.account.credits;
    const events = player.checkLanded('Gemstone');
    // Both action halves ran (the reference's Do(VISIT) runs per mission,
    // :4932) — the dialogs aggregate into ONE event: the first non-empty
    // text wins (:4939-4944), the count carries every non-unique visible
    // mission at the destination (:4945) — the app appends the count note.
    expect(player.account.credits).toBe(before + 300);
    expect(events).toHaveLength(1);
    expect(events[0].kind).toBe('visit-summary');
    if (events[0].kind !== 'visit-summary') throw new Error('unreachable');
    expect(events[0].mission).toBe(first);
    expect(events[0].text).toBe('First arrival.');
    expect(events[0].missions).toBe(2);
  });

  it('the guard counts a textless non-unique mission and skips an invisible one', () => {
    const player = makePlayer();
    const withText = visitMission(`
mission "Guard Count One"
	repeat 2
	source "A"
	destination "Gemstone"
	to complete
		has "never"
	on visit
		dialog \`Counted.\`
`, player);
    const textless = visitMission(`
mission "Guard Count Two"
	repeat 2
	source "A"
	destination "Gemstone"
	to complete
		has "never"
`, player);
    const invisible = visitMission(`
mission "Guard Hidden"
	repeat 2
	invisible
	source "A"
	destination "Gemstone"
	to complete
		has "never"
	on visit
		dialog \`Never shown.\`
`, player);
    player.acceptMission(withText);
    player.acceptMission(textless);
    player.acceptMission(invisible);
    const events = player.checkLanded('Gemstone');
    // The textless mission counts (:4945 — every non-unique visible mission
    // joins), the invisible one joins neither path (Do does not push a
    // non-unique visit dialog, MissionAction.cpp:342-350; the collection
    // skips invisibles, :4933-4934). One summary: the counted text, count 2.
    expect(events).toHaveLength(1);
    expect(events[0].kind).toBe('visit-summary');
    if (events[0].kind !== 'visit-summary') throw new Error('unreachable');
    expect(events[0].mission).toBe(withText);
    expect(events[0].text).toBe('Counted.');
    expect(events[0].missions).toBe(2);
  });

  it('a unique mission keeps its own dialog beside the aggregated one', () => {
    const player = makePlayer();
    const unique = visitMission(`
mission "Visit Unique Beside"
	source "A"
	destination "Gemstone"
	to complete
		has "never"
	on visit
		dialog \`Unique arrival.\`
`, player);
    const stacked = visitMission(`
mission "Visit Stacked Beside"
	repeat 2
	source "A"
	destination "Gemstone"
	to complete
		has "never"
	on visit
		dialog \`Stacked arrival.\`
`, player);
    player.acceptMission(unique);
    player.acceptMission(stacked);
    const events = player.checkLanded('Gemstone');
    // The unique mission's own event mid-loop, the aggregated one after —
    // the reference's order (Do pushes inside the loop, :4932; the panel
    // after it, :4948-4954). The unique mission never counts (:4933-4934).
    expect(events.map(e => e.kind)).toEqual(['visited', 'visit-summary']);
    if (events[0].kind !== 'visited' || events[1].kind !== 'visit-summary')
      throw new Error('unreachable');
    expect(events[0].mission).toBe(unique);
    expect(events[1].mission).toBe(stacked);
    expect(events[1].missions).toBe(1);
  });

  it('a save-resume landing does not fire the visit; the next one does', () => {
    const player = makePlayer();
    const text = `
mission "Visit Resume Test"
	source "A"
	destination "Gemstone"
	to complete
		has "never"
	on visit
		payment 500
		dialog \`Resume arrival.\`
`;
    player.acceptMission(visitMission(text, player));
    // A new game is not guarded (the field's divergence note: the
    // reference spends its flag on the load-placement Land, this build's
    // resume path does not land) — the first landing fires.
    expect(player.freshlyLoaded).toBe(false);
    // The save-resume path: applySaveBlob sets the flag, the way the
    // reference's Load leaves it true until the first Land (PlayerInfo.h:
    // 607, :1870).
    const decoded = decodeSave(encodeSave(serializePlayer(player, 'space')));
    expect(decoded).not.toBeNull();
    const restored = new PlayerInfo();
    applySaveBlob(restored, decoded!, { ships: [], start: loadDefaultScenario() });
    expect(restored.freshlyLoaded).toBe(true);
    const mission = visitMission(text, restored);
    restored.acceptedMissions.push(mission);
    const before = restored.account.credits;
    const events = restored.checkLanded('Gemstone');
    // The visit branch skipped (:4930 — !freshlyLoaded): no action ran, no
    // dialog event.
    expect(events).toEqual([]);
    expect(restored.account.credits).toBe(before);
    // The landing processed: the flag cleared (:1870) — the next landing
    // fires the visit like any other.
    expect(restored.freshlyLoaded).toBe(false);
    const again = restored.checkLanded('Gemstone');
    expect(again).toHaveLength(1);
    expect(again[0].kind).toBe('visited');
    expect(restored.account.credits).toBe(before + 500);
  });
});
