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
import { sellValue } from './Depreciation.ts';
import { parseMission, type Mission } from './Mission.ts';
import { applySaveBlob, decodeSave, encodeSave, serializePlayer } from './SaveLoad.ts';
import { CargoHold } from './CargoHold.ts';
import { Politics } from './Politics.ts';
import { parseGovernmentNode, type GovernmentInfo } from '../data/GovernmentData.ts';
import { ConditionAssignments } from './ConditionAssignments.ts';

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
      crew: Math.max(1, stranger.requiredCrew),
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
      flareSprites: [], reverseFlareSprites: [], steeringFlareSprites: [],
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
    // An attribute no owned ship carries reads 0. Without the injected
    // outfit resolver the aggregate reads the chassis alone (the block below
    // pins the resolver's live recompute).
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

// --- wave 4B -----------------------------------------------------------------

describe('The start date is a copy of the scenario\'s (PlayerInfo.cpp:271)', () => {
  // The reference's PlayerInfo::New runs `date = start.GetDate()` into a Date
  // VALUE member (PlayerInfo.h:488 — `Date date;`), so the scenario's date is
  // copied and AdvanceDate moves only the player's; the scenario's StartConditions
  // carries its own value member (StartConditions.h:62). This build's Date is a
  // mutable class, so new() copies explicitly — binding the scenario's object
  // would let advanceDate move it and the "days since start" provider would
  // read 0 forever (the bug wave 3B measured).

  it('binds a copy — advancing never moves the scenario date', () => {
    const start = loadDefaultScenario();
    const player = new PlayerInfo();
    player.new(start, new PilotProfile());
    expect(player.date).not.toBe(start.core.getDate());
    const scenarioDay = start.core.getDate().daysSinceEpoch();
    player.advanceDate(5);
    expect(start.core.getDate().daysSinceEpoch()).toBe(scenarioDay);
    expect(player.date!.daysSinceEpoch() - scenarioDay).toBe(5);
  });

  it('"days since start" counts real days (the provider, PlayerInfo.cpp:4016)', () => {
    const player = makePlayer();
    expect(player.conditions.get('days since start')).toBe(0);
    player.advanceDate();
    expect(player.conditions.get('days since start')).toBe(1);
    player.advanceDate(3);
    expect(player.conditions.get('days since start')).toBe(4);
  });

  it('the intro invalid-start guards gate day 0 (human/intro missions.txt)', () => {
    // "Intro [0 Fighter]" — the shipyard guard that fires when the player
    // tries to use an invalid starting ship (the Fighter/Drone/Jackal trio:
    // intro missions.txt:490,504,519 — `"days since start" == 0`).
    const root = parseData(readFileSync('endless-sky/data/human/intro missions.txt', 'utf8'));
    const node = root.children.find(
      n => n.tokenOr(0) === 'mission' && n.tokenOr(1) === 'Intro [0 Fighter]');
    if (!node) throw new Error('mission "Intro [0 Fighter]" not found');
    const player = makePlayer();
    const mission = parseMission(node, player.conditions);
    // Day 0: the guard reads true...
    expect(mission.toOffer.test()).toBe(true);
    // ...and day 1: false. The aliasing bug made the reading 0 forever, so
    // the guard was always true in-app.
    player.advanceDate();
    expect(mission.toOffer.test()).toBe(false);
  });
});

describe('The owned ship\'s live attribute aggregate (the wave-4B recompute)', () => {
  // The reference: Ship::attributes — the chassis (baseAttributes) plus every
  // installed outfit's attributes × count (the constructor: Ship.cpp:1065-
  // 1074; Outfit::Add sums each numeric attribute, Outfit.cpp:687-692),
  // maintained by Ship::AddOutfit on every install/uninstall (Ship.cpp:
  // 4131-4136) and read by the condition providers (the "ship attribute: "
  // sum, PlayerInfo.cpp:4196-4207; "cargo space", :4294-4299). This build
  // derives the aggregate from the ship's CURRENT outfit list wherever a
  // reader asks (PlayerInfo.ownedShipAttributes); the resolver is the app's
  // catalog injection (Game.injectOutfitMassLookup). The cargo-space arm of
  // the reference's AddOutfit (Ship.cpp:4144-4149) resizes the hold.

  function playerWithCatalog(): PlayerInfo {
    const player = makePlayer();
    player.outfitAttributesOf = (name) => CATALOG.get(name)?.attributes;
    return player;
  }

  it('the default outfits sum into the aggregate (the Shuttle)', () => {
    const player = playerWithCatalog();
    const shuttle = parseShip(findShipNode('Shuttle'));
    player.buyShip(shuttle, 'Watchful', CATALOG);
    // The Shuttle's chassis block carries no drive/thrust keys — its default
    // outfits do (measured: Hyperdrive "hyperdrive" 1, X2700 Ion Thruster
    // "thrust" 24.075, X2200 Ion Steering "turn" 552).
    expect(shuttle.attributes['hyperdrive']).toBeUndefined();
    expect(player.conditions.get('ship attribute: hyperdrive')).toBe(1);
    expect(player.conditions.get('ship attribute: thrust')).toBe(24.075);
    expect(player.conditions.get('ship attribute: turn')).toBe(552);
    // The chassis keys sum with the outfits': mass 80 + 112 (the default
    // outfits' masses), engine capacity 60 − 47, outfit space 120 − 112.
    expect(player.conditions.get('ship attribute: mass')).toBe(192);
    expect(player.conditions.get('ship attribute: engine capacity')).toBe(13);
    expect(player.conditions.get('ship attribute: outfit space')).toBe(8);
    // The hardpoint seeding (Ship.cpp:1053-1054): the gun line.
    expect(player.conditions.get('ship attribute: gun ports')).toBe(1);
  });

  it('buying a cargo-space outfit moves the reading and resizes the hold', () => {
    const player = playerWithCatalog();
    const shuttle = parseShip(findShipNode('Shuttle'));
    player.buyShip(shuttle, 'Watchful', CATALOG);
    expect(player.conditions.get('cargo space')).toBe(20);
    const expansion = CATALOG.get('Cargo Expansion')!;
    player.account.credits = 1000000;
    expect(player.buyOutfit(player.flagship()!, expansion)).toBe(true);
    // Ship.cpp:4144-4149 — the hold follows the aggregate.
    expect(player.flagship()!.hold.size).toBe(35);
    expect(player.conditions.get('cargo space')).toBe(35);
    expect(player.conditions.get('ship attribute: cargo space')).toBe(35);
  });

  it('uninstalling moves it back (the store flow)', () => {
    const player = playerWithCatalog();
    const shuttle = parseShip(findShipNode('Shuttle'));
    player.buyShip(shuttle, 'Watchful', CATALOG);
    const expansion = CATALOG.get('Cargo Expansion')!;
    player.account.credits = 1000000;
    player.buyOutfit(player.flagship()!, expansion);
    expect(player.uninstallOutfit(player.flagship()!, expansion)).toBe(true);
    expect(player.flagship()!.hold.size).toBe(20);
    expect(player.conditions.get('cargo space')).toBe(20);
  });

  it('selling the hyperdrive removes it from the aggregate', () => {
    const player = playerWithCatalog();
    const shuttle = parseShip(findShipNode('Shuttle'));
    player.buyShip(shuttle, 'Watchful', CATALOG);
    const hyperdrive = CATALOG.get('Hyperdrive')!;
    expect(player.sellOutfit(player.flagship()!, hyperdrive)).not.toBeNull();
    expect(player.conditions.get('ship attribute: hyperdrive')).toBe(0);
    expect(player.conditions.get('ship attribute: jump speed')).toBe(0);
  });

  it('the install-from-cargo and install-from-storage flows ride too', () => {
    const player = playerWithCatalog();
    const shuttle = parseShip(findShipNode('Shuttle'));
    player.buyShip(shuttle, 'Watchful', CATALOG);
    const expansion = CATALOG.get('Cargo Expansion')!;
    player.cargo.add('Cargo Expansion', 1, player.today());
    expect(player.installFromCargo(player.flagship()!, expansion)).toBe(true);
    expect(player.conditions.get('ship attribute: cargo space')).toBe(35);
    expect(player.uninstallOutfit(player.flagship()!, expansion)).toBe(true);
    player.planetName = 'New Boston';
    player.storage().add('Cargo Expansion', 1, player.today());
    expect(player.installFromStorage(player.flagship()!, expansion)).toBe(true);
    expect(player.conditions.get('ship attribute: cargo space')).toBe(35);
    expect(player.flagship()!.hold.size).toBe(35);
  });

  it('the negative case — Outfits Expansion trades cargo space for outfit space', () => {
    const player = playerWithCatalog();
    const shuttle = parseShip(findShipNode('Shuttle'));
    player.buyShip(shuttle, 'Watchful', CATALOG);
    const expansion = CATALOG.get('Outfits Expansion')!;
    player.account.credits = 1000000;
    expect(player.buyOutfit(player.flagship()!, expansion)).toBe(true);
    // "cargo space" −20, "outfit space" +15 (human/outfits.txt): the
    // aggregate's outfit space is the chassis 120 − 112 (default outfits)
    // + 15.
    expect(player.conditions.get('ship attribute: cargo space')).toBe(0);
    expect(player.conditions.get('ship attribute: outfit space')).toBe(23);
    expect(player.flagship()!.hold.size).toBe(0);
  });

  it('the shared model is never mutated — each owned ship aggregates alone', () => {
    const player = playerWithCatalog();
    const shuttle = parseShip(findShipNode('Shuttle'));
    player.account.credits = 1000000;
    player.buyShip(shuttle, 'One', CATALOG);
    player.buyShip(shuttle, 'Two', CATALOG);
    const expansion = CATALOG.get('Cargo Expansion')!;
    player.buyOutfit(player.ships[1], expansion);
    // The fleet sum moves (20 + 35), the per-ship readings stay apart.
    expect(player.conditions.get('cargo space')).toBe(55);
    expect(player.ownedShipAttribute(player.ships[0], 'cargo space')).toBe(20);
    expect(player.ownedShipAttribute(player.ships[1], 'cargo space')).toBe(35);
    expect(shuttle.attributes['cargo space']).toBe(20);
    expect(shuttle.outfits.some(o => o.name === 'Cargo Expansion')).toBe(false);
  });

  it('without the resolver the aggregate reads the chassis alone', () => {
    const player = makePlayer();
    player.buyShip(parseShip(findShipNode('Shuttle')), 'Watchful', CATALOG);
    // The pre-recompute readings: no resolver, the default outfits do not
    // sum — the documented skip (Game.injectOutfitMassLookup injects it).
    expect(player.conditions.get('ship attribute: hyperdrive')).toBe(0);
    expect(player.conditions.get('ship attribute: mass')).toBe(80);
    expect(player.conditions.get('cargo space')).toBe(20);
  });
});

describe('The reputation: condition — read and write (PlayerInfo.cpp:4724-4739)', () => {
  // The reference's provider reads/writes the government's reputation over
  // the global politics (Government::Reputation/SetReputation delegate to
  // GameData::GetPolitics, Government.cpp:948-980; Politics::Reputation/
  // SetReputation, Politics.cpp:409-429). The writes in the data are mission
  // trigger blocks and conversation action nodes. This build's model is the
  // injected Politics, seeded from each government's `player reputation`
  // (Politics::Reset, Politics.cpp:60-67 — the Politics constructor).

  const governments = new Map<string, GovernmentInfo>();
  {
    const root = parseData(readFileSync('endless-sky/data/governments.txt', 'utf8'));
    for (const node of root.children) {
      if (node.tokenOr(0) !== 'government') continue;
      const info = parseGovernmentNode(node);
      if (info.name) governments.set(info.name, info);
    }
  }

  function makePlayerWithPolitics(): { player: PlayerInfo; politics: Politics } {
    const player = makePlayer();
    const politics = new Politics(governments);
    player.politics = politics;
    return { player, politics };
  }

  // Parse an assignment block the way ConditionAssignments.test.ts does and
  // apply it to the store.
  function assign(text: string, store: ConditionsStore): void {
    const root = parseData(`toplevel\n${text.split('\n').map(l => `\t${l}`).join('\n')}\n`);
    const assignments = new ConditionAssignments(store);
    for (const child of root.children[0].children) assignments.add(child);
    assignments.apply(store);
  }

  it('reads the seeded reputation (Politics::Reset, Politics.cpp:60-67)', () => {
    const { player } = makePlayerWithPolitics();
    // governments.txt seeds (measured): Pirate −10, Republic 2, Avgi 1.
    expect(player.conditions.get('reputation: Pirate')).toBe(-10);
    expect(player.conditions.get('reputation: Republic')).toBe(2);
    expect(player.conditions.get('reputation: Avgi')).toBe(1);
    // An unknown government reads 0 (the reference's unknown-government reading).
    expect(player.conditions.get('reputation: Nowhere')).toBe(0);
  });

  it('writes through the condition land in the model', () => {
    const { player, politics } = makePlayerWithPolitics();
    player.conditions.set('reputation: Avgi', 10);
    expect(politics.reputation('Avgi')).toBe(10);
    expect(player.conditions.get('reputation: Avgi')).toBe(10);
  });

  it('the write grammar — the reference\'s assign operators (ConditionAssignments.cpp:96-127)', () => {
    const { player, politics } = makePlayerWithPolitics();
    // "+=" reads the current value through the provider (the reference's
    // ConditionEntry::operator+= reuses operator= over the int64 conversion,
    // ConditionEntry.cpp:112-118): seed 1 + 10.
    assign('"reputation: Avgi" += 10', player.conditions);
    expect(politics.reputation('Avgi')).toBe(11);
    // "=" assigns outright.
    assign('"reputation: Avgi" = 0', player.conditions);
    expect(politics.reputation('Avgi')).toBe(0);
    // ">?=" raises to the value, "<?=" lowers to it (the reference's
    // AssignOp::GT/LT arms, ConditionAssignments.cpp:121-126).
    assign('"reputation: Avgi" >?= 5', player.conditions);
    expect(politics.reputation('Avgi')).toBe(5);
    assign('"reputation: Avgi" <?= 3', player.conditions);
    expect(politics.reputation('Avgi')).toBe(3);
  });

  it('the mission trigger path — the real data writes (bunrodea / avgi)', () => {
    const { player, politics } = makePlayerWithPolitics();
    // "First Contact: Bunrodea (Hostile)" — the on-accept block sets the four
    // Bunrodea reputations to 0 (bunrodea missions.txt:56-59; the seeds are 1,
    // except (Guard)'s −1).
    const bunrodeaRoot = parseData(readFileSync('endless-sky/data/bunrodea/bunrodea missions.txt', 'utf8'));
    const bunrodeaNode = bunrodeaRoot.children.find(
      n => n.tokenOr(0) === 'mission' && n.tokenOr(1) === 'First Contact: Bunrodea (Hostile)');
    if (!bunrodeaNode) throw new Error('mission not found');
    player.acceptMission(parseMission(bunrodeaNode, player.conditions));
    expect(politics.reputation('Bunrodea')).toBe(0);
    expect(politics.reputation('Bunrodea (Guard)')).toBe(0);
    expect(player.conditions.get('reputation: Bunrodea')).toBe(0);
    // "Avgi: First Contact" — TWO writes: the on-accept block raises the
    // three Avgi reputations to 5 ("reputation: Avgi" >?= 5, avgi 0 first
    // contact.txt:170-173 — the seed 1 rises to 5), and the on-complete
    // block adds 10 (:243-245 — 5 + 10 = 15).
    const avgiRoot = parseData(readFileSync('endless-sky/data/avgi/avgi 0 first contact.txt', 'utf8'));
    const avgiNode = avgiRoot.children.find(
      n => n.tokenOr(0) === 'mission' && n.tokenOr(1) === 'Avgi: First Contact');
    if (!avgiNode) throw new Error('mission not found');
    const avgi = parseMission(avgiNode, player.conditions);
    player.acceptMission(avgi);
    expect(politics.reputation('Avgi')).toBe(5);
    expect(politics.reputation('Avgi (Consonance)')).toBe(5);
    player.completeMission(avgi);
    expect(politics.reputation('Avgi')).toBe(15);
    expect(politics.reputation('Avgi (Consonance)')).toBe(15);
    expect(politics.reputation('Avgi (Twilight Guard)')).toBe(15);
    expect(player.conditions.get('reputation: Avgi')).toBe(15);
  });

  it('the read truncates toward zero (the reference\'s int64 return, PlayerInfo.cpp:4726)', () => {
    const { player, politics } = makePlayerWithPolitics();
    politics.setReputation('Avgi', 10.7);
    expect(player.conditions.get('reputation: Avgi')).toBe(10);
    politics.setReputation('Avgi', -10.7);
    expect(player.conditions.get('reputation: Avgi')).toBe(-10);
  });

  it('no politics: the reference\'s unknown-government readings (0 / no-op)', () => {
    const player = makePlayer();
    expect(player.conditions.get('reputation: Pirate')).toBe(0);
    player.conditions.set('reputation: Pirate', 5);
    expect(player.conditions.get('reputation: Pirate')).toBe(0);
  });

  it('event:/language: stay plain entries — the writes stay blocked-by-absence', () => {
    // Campaign events are Milestone 4 and there is no language model: the
    // two families keep the plain-entry semantics (documented, not faked).
    const { player } = makePlayerWithPolitics();
    player.conditions.set('event: outer limits label', 1);
    expect(player.conditions.get('event: outer limits label')).toBe(1);
    player.conditions.set('language: Hai', 1);
    expect(player.conditions.get('language: Hai')).toBe(1);
  });
});

// SPEC-0043 — the buy-back stock chain: selling at the shop puts the unit
// in the player's stock at its record day (AddStock, PlayerInfo.cpp:3612-
// 3637), the stock prices the buy-back (StockDepreciation().Value,
// OutfitterPanel.cpp:513) and the takeoff clears it (PlayerInfo.cpp:1895,
// stock.clear()) — sold outfits are buyable at that planet's outfitter
// until departure.
describe('The buy-back stock — sold outfits stay buyable until departure (SPEC-0043)', () => {
  it('sells an installed outfit into the stock at its acquisition day', () => {
    const player = makePlayer();
    const shuttle = parseShip(findShipNode('Shuttle'));
    player.buyShip(shuttle, 'Watchful', CATALOG);
    const owned = player.flagship()!;
    const blaster = CATALOG.get('Energy Blaster')!;
    player.advanceDate(10);
    player.buyOutfit(owned, blaster);   // bought at day D + 10
    player.advanceDate(5);              // now D + 15
    const refund = player.sellOutfit(owned, blaster)!;
    expect(player.stockCount('Energy Blaster')).toBe(1);
    expect(player.stock.get('Energy Blaster')).toEqual([player.today() - 5]);
    // The refund is the depreciated value of that acquisition (age 5 — the
    // grace period keeps it at full value).
    expect(refund).toBe(sellValue(blaster.cost, player.today() - 5, player.today()));
  });

  it('prices the buy-back at its record day and consumes the unit', () => {
    const player = makePlayer();
    const shuttle = parseShip(findShipNode('Shuttle'));
    player.buyShip(shuttle, 'Watchful', CATALOG);
    const owned = player.flagship()!;
    const blaster = CATALOG.get('Energy Blaster')!;
    player.advanceDate(10);
    player.buyOutfit(owned, blaster);
    player.advanceDate(100);            // the stock unit is a hundred days old
    player.sellOutfit(owned, blaster);
    expect(player.stockCount('Energy Blaster')).toBe(1);
    const price = player.stockPrice(blaster);
    expect(price).toBeLessThan(blaster.cost);
    expect(price).toBe(sellValue(blaster.cost, player.today() - 100, player.today()));

    const credits = player.account.credits;
    expect(player.buyOutfit(owned, blaster)).toBe(true);
    expect(player.account.credits).toBe(credits - price);
    expect(player.stockCount('Energy Blaster')).toBe(0);
    // The bought-back unit carries the stock's record day.
    expect(owned.outfits.find(o => o.name === 'Energy Blaster')?.boughtDay).toBe(player.today() - 100);
  });

  it('clears on takeoff (PlayerInfo.cpp:1895, stock.clear())', () => {
    const player = makePlayer();
    const shuttle = parseShip(findShipNode('Shuttle'));
    player.buyShip(shuttle, 'Watchful', CATALOG);
    const blaster = CATALOG.get('Energy Blaster')!;
    player.buyOutfit(player.flagship()!, blaster);
    player.sellOutfit(player.flagship()!, blaster);
    expect(player.stockCount('Energy Blaster')).toBe(1);
    player.takeOff();
    expect(player.stockCount('Energy Blaster')).toBe(0);
  });
});
