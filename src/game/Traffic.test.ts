// Traffic spawn — the given names (src/game/Traffic.ts), the reference's
// Fleet::Instantiate (Fleet.cpp:510-540): every spawned ship draws a given
// name from its fleet's `names`/`fighters` phrase (:526-528
// SetGivenName(phrase->Get())), a carried fighter (its category is a "bay
// type", Ship.cpp:1166) drawing the fighters phrase when the fleet states
// one. Walked headless against the real fleet files and the real name
// phrases (the Cargo.test.ts pattern). The arrival-rate pins at the foot
// walk the real map systems.txt through the parser and the traffic tick.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import type { DataNode } from '../data/DataNode.ts';
import { parseFleetNode, type FleetDefinition } from '../data/FleetData.ts';
import type { GovernmentInfo } from '../data/GovernmentData.ts';
import { LoadedPhraseRegistry, parsePhraseFile } from '../data/PhraseData.ts';
import { Ship, inheritFromBase, parseShip, parseShips } from './Ship.ts';
import { parseOutfits, type Outfit } from './Outfit.ts';
import type { InstalledOutfit } from './ShipInfo.ts';
import {
  assembleTrafficShip,
  isCarriableHull,
  jumpEntryFacing,
  resolveCarriedHulls,
  stepTraffic,
  trafficGivenName,
  type TrafficFleetTick,
  type TrafficShip,
  type TrafficStepContext,
  type TrafficVisual,
} from './Traffic.ts';
import { canJump } from './Fleets.ts';
import { Politics } from './Politics.ts';
import { parseSystem, type FleetEvent } from './System.ts';
import { degreesToSteps, HYPERSPACE_EXIT_DISTANCE } from './FlightSim.ts';

const FLEETS_FILE = 'endless-sky/data/human/fleets.txt';
const NAMES_FILE = 'endless-sky/data/human/names.txt';
const SYSTEMS_FILE = 'endless-sky/data/map systems.txt';
const SHIPS_FILE = 'endless-sky/data/human/ships.txt';

// The real human catalogs — the same two passes the production catalog runs
// (loadShipCatalog, FleetData.ts:250-277): plain `ship "Name"` nodes first,
// then variant nodes (`ship "Base" "Variant name"`) from every file — the
// base file carries some (ships.txt:271/:293 — "Auxiliary (Cargo)" /
// "Auxiliary (Transport)", the Republic Logistics fleets list them by name),
// the variant files the rest ("Mule (Heavy)", "Star Barge (Armed)", ...) —
// and a variant inherits everything it does not state from its base.
function humanCatalogs() {
  const texts = [
    readFileSync(SHIPS_FILE, 'utf8'),
    readFileSync('endless-sky/data/human/variants.txt', 'utf8'),
  ];
  const catalog = new Map<string, Ship>();
  const variantNodes: DataNode[] = [];
  for (const text of texts) {
    const root = parseData(text);
    for (const node of root.children) {
      if (node.tokenOr(0) !== 'ship') continue;
      if (node.getSize() >= 3) {
        variantNodes.push(node);
        continue;
      }
      const ship = parseShip(node);
      if (ship.isValid) catalog.set(ship.name, ship);
    }
  }
  for (const node of variantNodes) {
    const base = catalog.get(node.tokenOr(1));
    const ship = parseShip(node);
    if (!ship.isValid) continue;
    ship.name = node.tokenOr(2) || ship.name;
    if (base) inheritFromBase(ship, base);
    catalog.set(ship.name, ship);
  }
  const outfitCatalog = new Map<string, Outfit>();
  for (const file of ['outfits', 'weapons', 'engines', 'power']) {
    for (const o of parseOutfits(parseData(readFileSync(`endless-sky/data/human/${file}.txt`, 'utf8'))))
      if (!outfitCatalog.has(o.name)) outfitCatalog.set(o.name, o);
  }
  return { catalog, outfitCatalog };
}

function fleetNode(name: string) {
  const root = parseData(readFileSync(FLEETS_FILE, 'utf8'));
  const node = root.children.find(n => n.tokenOr(0) === 'fleet' && n.tokenOr(1) === name);
  if (!node) throw new Error(`fleet "${name}" not found`);
  return node;
}

// The real registry for the human name phrases (human/names.txt defines
// "civilian", "pirate", "republic capital", "republic fighter", ...).
function namesRegistry(): LoadedPhraseRegistry {
  const registry = new LoadedPhraseRegistry();
  parsePhraseFile(parseData(readFileSync(NAMES_FILE, 'utf8')), registry);
  return registry;
}

function hull(name: string, category: string): Ship {
  const s = new Ship();
  s.name = name;
  s.category = category;
  return s;
}

describe('The fleet name keys (FleetData.ts, Fleet.cpp:89-105)', () => {
  it('reads the names and fighters keys of a real fleet', () => {
    // "Large Republic" (human/fleets.txt:1358-1363): names "republic
    // capital", a fighters block with names "republic fighter".
    const def = parseFleetNode(fleetNode('Large Republic'));
    expect(def.namesPhrase).toBe('republic capital');
    expect(def.fighterNames).toBe('republic fighter');
    expect(def.fighterPersonality).toBeNull();
  });

  it('reads the fighters block personality when stated', () => {
    // A fleet whose fighters block carries a personality: the carried
    // fighters fly by it (Fleet.cpp:530-533).
    const root = parseData(`
fleet "Test Fighters"
	government "Republic"
	names "civilian"
	fighters
		names "republic fighter"
		personality
			persistent
	variant 1
		"Shuttle" 2
`);
    const def = parseFleetNode(root.children[0]);
    expect(def.fighterNames).toBe('republic fighter');
    expect(def.fighterPersonality).toEqual(['persistent']);
  });

  it('a fleet without the keys states none', () => {
    const root = parseData(`
fleet "Plain"
	government "Republic"
	variant 1
		"Shuttle"
`);
    const def = parseFleetNode(root.children[0]);
    expect(def.namesPhrase).toBe('');
    expect(def.fighterNames).toBe('');
    expect(def.fighterPersonality).toBeNull();
  });
});

describe('trafficGivenName (Fleet.cpp:524-528)', () => {
  const registry = namesRegistry();
  const largeRepublic = parseFleetNode(fleetNode('Large Republic'));

  it('draws the fighters phrase for a carriable hull', () => {
    const fighter = hull('Slaver', 'Fighter');
    expect(isCarriableHull(fighter)).toBe(true);
    for (let i = 0; i < 20; i++) {
      const name = trafficGivenName(largeRepublic, fighter, registry, Math.random);
      expect(name.length).toBeGreaterThan(0);
      expect(name).not.toBe('Slaver');
    }
  });

  it('draws the names phrase for an ordinary hull', () => {
    const cruiser = hull('Cruiser', 'Light Warship');
    expect(isCarriableHull(cruiser)).toBe(false);
    for (let i = 0; i < 20; i++) {
      const name = trafficGivenName(largeRepublic, cruiser, registry, Math.random);
      expect(name.length).toBeGreaterThan(0);
      expect(name).not.toBe('Cruiser');
    }
  });

  it('falls back to the hull name — no key, no registry, or an unknown key', () => {
    const plain: FleetDefinition = {
      name: 'Plain', government: 'Republic', variants: [], personality: [],
      namesPhrase: '', fighterNames: '', fighterPersonality: null,
    };
    const shuttle = hull('Shuttle', 'Transport');
    // The fleet states no phrase: the reference leaves the given name empty
    // and the display falls back to the model name (Engine.cpp:126-131).
    expect(trafficGivenName(plain, shuttle, registry, Math.random)).toBe('Shuttle');
    // The registry has not loaded: the same fallback (Traffic.ts header).
    expect(trafficGivenName(largeRepublic, shuttle, null, Math.random)).toBe('Shuttle');
    // Our reduction of the whole-tree registry: a key the loaded files do
    // not define falls back to the hull name (PhraseData.ts header).
    const unknownKey: FleetDefinition = { ...plain, namesPhrase: 'no such phrase' };
    expect(trafficGivenName(unknownKey, shuttle, registry, Math.random)).toBe('Shuttle');
  });
});

describe('isCarriableHull (Ship.cpp:1166 — the "bay type" categories)', () => {
  it('reads the bay categories from categories.txt', () => {
    // categories.txt "bay type": Drone, Fighter, Unclassified Minor.
    expect(isCarriableHull(hull('Bug', 'Fighter'))).toBe(true);
    expect(isCarriableHull(hull('Sentry Turret', 'Drone'))).toBe(true);
    expect(isCarriableHull(hull('Minor', 'Unclassified Minor'))).toBe(true);
    expect(isCarriableHull(hull('Shuttle', 'Transport'))).toBe(false);
    expect(isCarriableHull(hull('Bulwark', 'Heavy Warship'))).toBe(false);
  });
});

// --- SPEC-0021 (issue #23): the reference carries the carriable hulls of a
// traffic fleet in a parent's bay instead of spawning them as in-system
// independents — Fleet::Enter's PlaceFighter pass (Fleet.cpp:296-298), the
// placement skip (Fleet.cpp:351), Fleet::Place's carry arm (:404-405), Ship::
// Carry (Ship.cpp:3924-3944). ---

describe('resolveCarriedHulls (Fleet::PlaceFighter, Fleet.cpp:543-553)', () => {
  // A catalog of the census shapes — the bay counts the served data states
  // (Mule 1×Fighter, Auxiliary 4×Fighter, Cruiser 4×Drone, Carrier 8×Fighter
  // + 6×Drone; the carriable hulls state none).
  function bayHull(name: string, category: string, bays: string[]): Ship {
    const s = new Ship();
    s.name = name;
    s.category = category;
    s.bays = bays;
    return s;
  }
  const catalog = new Map<string, Ship>([
    ['Mule', bayHull('Mule', 'Utility', ['Fighter'])],
    ['Auxiliary', bayHull('Auxiliary', 'Utility', ['Fighter', 'Fighter', 'Fighter', 'Fighter'])],
    ['Cruiser', bayHull('Cruiser', 'Heavy Warship', ['Drone', 'Drone', 'Drone', 'Drone'])],
    ['Carrier', bayHull('Carrier', 'Heavy Warship', [
      'Fighter', 'Fighter', 'Fighter', 'Fighter', 'Fighter', 'Fighter', 'Fighter', 'Fighter',
      'Drone', 'Drone', 'Drone', 'Drone', 'Drone', 'Drone',
    ])],
    ['Dagger', bayHull('Dagger', 'Fighter', [])],
    ['Lance', bayHull('Lance', 'Fighter', [])],
    ['Dropship', bayHull('Dropship', 'Fighter', [])],
    ['Combat Drone', bayHull('Combat Drone', 'Drone', [])],
    ['Frigate', bayHull('Frigate', 'Light Warship', [])],
  ]);

  it('a carriable hull with an open matching bay rides; the parent spawns', () => {
    // The Dagger rides Mule's one Fighter bay (Small Northern Merchants'
    // variant shape, fleets.txt:517-518).
    expect(resolveCarriedHulls(
      [{ name: 'Mule', count: 1 }, { name: 'Dagger', count: 1 }], catalog,
    )).toEqual([false, true]);
  });

  it('bay occupancy carries over as the list is walked', () => {
    // Auxiliary's four Fighter bays take Dropship 2 + Lance 2 — the issue's
    // Republic Logistics variant-19 shape (fleets.txt:1408-1415).
    expect(resolveCarriedHulls(
      [
        { name: 'Auxiliary', count: 1 },
        { name: 'Dropship', count: 2 },
        { name: 'Lance', count: 2 },
      ],
      catalog,
    )).toEqual([false, true, true, true, true]);
  });

  it('a hull listed later is a valid parent (Fleet.cpp:546-550 scans the whole placed list)', () => {
    // The Combat Drones come first, the Cruiser after: they still ride its
    // four Drone bays.
    expect(resolveCarriedHulls(
      [{ name: 'Combat Drone', count: 4 }, { name: 'Cruiser', count: 1 }], catalog,
    )).toEqual([true, true, true, true, false]);
  });

  it('a carry that fails spawns the hull as an ordinary ship (Fleet.cpp:543-553)', () => {
    // No bay-holding parent: the Dagger spawns — the reference's fallback
    // (SPEC-0011's hover then keeps the drive-less one flying).
    expect(resolveCarriedHulls([{ name: 'Dagger', count: 1 }], catalog)).toEqual([false]);
    // Capacity overflow: 9 Lances into a Carrier's 8 Fighter bays — the 9th
    // spawns (the reference places a failed carry like any hull).
    expect(resolveCarriedHulls(
      [{ name: 'Carrier', count: 1 }, { name: 'Lance', count: 9 }], catalog,
    )).toEqual([false, true, true, true, true, true, true, true, true, false]);
    // A bay only takes its own category: a Drone cannot ride a Fighter bay.
    expect(resolveCarriedHulls(
      [{ name: 'Mule', count: 1 }, { name: 'Combat Drone', count: 1 }], catalog,
    )).toEqual([false, false]);
  });

  it('an unknown model is neither parent nor carried (Fleet.cpp:513-518)', () => {
    expect(resolveCarriedHulls(
      [{ name: 'No Such Hull', count: 1 }, { name: 'Dagger', count: 1 }], catalog,
    )).toEqual([false, false]);
  });
});

describe('the served traffic carries its fighters (SPEC-0021, issue #23)', () => {
  it('Republic Logistics variant 19 spawns its five parents, its fighters ride', () => {
    const def = parseFleetNode(fleetNode('Republic Logistics'));
    // The file's first variant (fleets.txt:1408-1415).
    expect(def.variants[0].ships).toEqual([
      { name: 'Auxiliary', count: 1 },
      { name: 'Dropship', count: 2 },
      { name: 'Lance', count: 2 },
      { name: 'Cruiser', count: 1 },
      { name: 'Combat Drone', count: 4 },
      { name: 'Frigate', count: 1 },
      { name: 'Gunboat', count: 2 },
    ]);
    const { catalog } = humanCatalogs();
    // Expansion order: Auxiliary, Dropship ×2, Lance ×2, Cruiser, Combat
    // Drone ×4, Frigate, Gunboat ×2. Auxiliary's four Fighter bays take the
    // Dropships and the Lances; Cruiser's four Drone bays take the drones;
    // five hulls spawn.
    expect(resolveCarriedHulls(def.variants[0].ships, catalog)).toEqual([
      false, true, true, true, true, false, true, true, true, true, false, false, false,
    ]);
  });

  it('the Menkalinan census: every variant carries every carriable hull', () => {
    // The five fleet events of map systems.txt:22292-22296 — the served
    // Menkalinan fleets. The issue's census: every drive-less hull in them
    // is carriable, and every variant that lists one also lists a parent
    // with a matching empty bay — so none warps in as an independent.
    const root = parseData(readFileSync(SYSTEMS_FILE, 'utf8'));
    const node = root.children.find(
      n => n.tokenOr(0) === 'system' && n.tokenOr(1) === 'Menkalinan',
    );
    if (!node) throw new Error('system "Menkalinan" not found in map systems.txt');
    const system = parseSystem(node);
    expect(system.fleetEvents.map(e => e.name)).toEqual([
      'Small Northern Merchants', 'Large Northern Merchants', 'Small Republic',
      'Large Republic', 'Republic Logistics',
    ]);
    const { catalog } = humanCatalogs();
    for (const event of system.fleetEvents) {
      const def = parseFleetNode(fleetNode(event.name));
      for (const variant of def.variants) {
        const carried = resolveCarriedHulls(variant.ships, catalog);
        let i = 0;
        for (const ship of variant.ships) {
          const model = catalog.get(ship.name);
          expect(model, `hull "${ship.name}" of "${event.name}"`).toBeDefined();
          for (let c = 0; c < ship.count; c += 1, i += 1) {
            if (isCarriableHull(model!)) {
              expect(
                carried[i],
                `${event.name} weight ${variant.weight}: ${ship.name} must ride`,
              ).toBe(true);
            }
          }
        }
      }
    }
  });

  it('the census hulls state no drive (the reference\'s fleet guard reads them)', () => {
    // Dagger / Dropship / Lance / Combat Drone — issue #23's census table:
    // no hyperdrive, no jump drive on the default-outfit aggregate.
    const { catalog, outfitCatalog } = humanCatalogs();
    for (const name of ['Dagger', 'Dropship', 'Lance', 'Combat Drone']) {
      expect(canJump([{ name }], catalog, outfitCatalog), `${name} drive-less`).toBe(false);
    }
  });

  it('the arrival spawn end to end: no fighter ship reaches the system', () => {
    // A period-1 event fires every roll and rand 0 draws the first variant
    // and the takeoff planet; seeded: true — the arrival arm only. The
    // carried hulls never reach the system: Ship::Carry takes them out of
    // it (SetSystem(nullptr), Ship.cpp:3933).
    const def = parseFleetNode(fleetNode('Republic Logistics'));
    const { catalog, outfitCatalog } = humanCatalogs();
    const tick: TrafficFleetTick = {
      events: [{ name: 'Republic Logistics', period: 1 }],
      defs: new Map([[def.name, def]]),
      catalog,
      outfitCatalog,
      links: [],
      minFleetPeriod: 600,
      seeded: true,
      politics: null,
      governments: null,
      systemGovernment: 'Republic',
      phrases: null,
      raidFleets: [],
      playerAttraction: () => 0,
    };
    const ships: TrafficShip[] = [];
    stepTraffic(ships, {
      planets: [{ name: 'Here', x: 400, y: 0, radius: 100, inhabited: true, government: 'Republic' }],
      minables: [],
      center: { x: 0, y: 0 },
      exitRadius: 3000,
      tick,
      visuals: [],
      rand: () => 0,
    });
    expect(ships.map(s => s.name).sort()).toEqual(['Auxiliary', 'Cruiser', 'Frigate', 'Gunboat', 'Gunboat']);
    for (const ridden of ['Dropship', 'Lance', 'Combat Drone']) {
      expect(ships.some(s => s.name === ridden), `${ridden} rides in a bay`).toBe(false);
    }
  });
});

describe('the raiding parties ride the carry wiring too (stepTraffic raids, Engine.cpp:1582-1595 — SPEC-0021)', () => {
  it('a raid party spawns on entry and its carriable hulls ride', () => {
    // REQ-0021.2's third path: the raid rolls at system entry (Engine.cpp:
    // 1582-1595) place through Fleet::Place with `carried` defaulting true
    // (Fleet.h:65-68), so a party's carriable hulls ride the parent's bays
    // exactly like the seeding and arrival paths. A tick with the raid
    // fleet at attraction > 0 (0.005 * (5 - 0) = 0.025): rand 0 fires all
    // ten rolls, and every party's two Raid Fighters ride its carrier's
    // two Fighter bays — no fighter reaches the system.
    const raidGov: GovernmentInfo = {
      name: 'Raiders',
      displayName: 'Raiders',
      initialPlayerReputation: -10,
      defaultAttitude: 0,
      attitudeToward: new Map(),
      raidFleets: [],
    };
    const def: FleetDefinition = {
      name: 'Test Raiders',
      government: 'Raiders',
      variants: [{
        weight: 1,
        ships: [{ name: 'Raid Carrier', count: 1 }, { name: 'Raid Fighter', count: 2 }],
      }],
      personality: [],
      namesPhrase: '',
      fighterNames: '',
      fighterPersonality: null,
    };
    const carrier = new Ship();
    carrier.name = 'Raid Carrier';
    carrier.category = 'Heavy Warship';
    carrier.bays = ['Fighter', 'Fighter'];
    const fighter = new Ship();
    fighter.name = 'Raid Fighter';
    fighter.category = 'Fighter';
    const tick: TrafficFleetTick = {
      events: [],
      defs: new Map([[def.name, def]]),
      catalog: new Map([[carrier.name, carrier], [fighter.name, fighter]]),
      outfitCatalog: new Map(),
      links: [],
      minFleetPeriod: 600,
      seeded: false,
      politics: new Politics(new Map([[raidGov.name, raidGov]])),
      governments: null,
      systemGovernment: raidGov.name,
      phrases: null,
      raidFleets: [{ name: def.name, minAttraction: 0, maxAttraction: 0 }],
      playerAttraction: () => 5,
    };
    const raids: string[] = [];
    tick.onRaid = name => raids.push(name);
    const ships: TrafficShip[] = [];
    stepTraffic(ships, {
      planets: [{ name: 'Here', x: 400, y: 0, radius: 100, inhabited: true, government: 'Republic' }],
      minables: [],
      center: { x: 0, y: 0 },
      exitRadius: 3000,
      tick,
      visuals: [],
      rand: () => 0,
    });
    // Ten fired rolls: ten parties, each its carrier; the engine told the
    // player ten times (governments null → the raw government name, the
    // displayName fallback at Traffic.ts:899).
    expect(ships.map(s => s.name)).toEqual(Array(10).fill('Raid Carrier'));
    expect(raids).toEqual(Array(10).fill('Raiders'));
  });
});

describe('The spawn path draws the given names (stepTraffic seeding)', () => {
  it('every seeded ship carries its fleet\'s phrase draw', () => {
    // A synthetic fleet whose name phrase renders only "Alpha"/"Beta": the
    // seeded ships must all carry one of the two, never the hull name.
    const registry = new LoadedPhraseRegistry();
    parsePhraseFile(parseData(`
phrase "test names"
	word
		"Alpha"
		"Beta"
`), registry);
    const def: FleetDefinition = {
      name: 'Test Traffic',
      government: 'Republic',
      variants: [{ weight: 1, ships: [{ name: 'Shuttle', count: 2 }] }],
      personality: [],
      namesPhrase: 'test names',
      fighterNames: '',
      fighterPersonality: null,
    };
    const model = hull('Shuttle', 'Transport');
    const catalog = new Map([[model.name, model]]);
    const events: FleetEvent[] = [{ name: 'Test Traffic', period: 60 }];
    const tick: TrafficFleetTick = {
      events,
      defs: new Map([[def.name, def]]),
      catalog,
      outfitCatalog: new Map(),
      links: [],
      minFleetPeriod: 600,
      seeded: false,
      politics: null,
      governments: null,
      systemGovernment: 'Republic',
      phrases: registry,
      raidFleets: [],
      playerAttraction: () => 0,
    };
    const ships: TrafficShip[] = [];
    // The system-entry seeding (Engine.cpp:1552-1580): a period-60 event
    // fires every one of the five seeding rolls.
    stepTraffic(ships, {
      planets: [],
      minables: [],
      center: { x: 0, y: 0 },
      exitRadius: 3000,
      tick,
      visuals: [],
      rand: Math.random,
    });
    expect(ships.length).toBeGreaterThan(0);
    for (const ship of ships) {
      expect(ship.name).toBe('Shuttle');
      expect(['Alpha', 'Beta']).toContain(ship.givenName);
    }
  });
});
// --- wave 4A: the personality movement gates (src/game/Personality.ts's
// catalog reads them here): the stay gate (StayOrLinger, AI.cpp:373-377 +
// :2100-2104) and the fleeing no-linger rule (AI.cpp:384). ---

describe('the stay gate (StayOrLinger, AI.cpp:373-377)', () => {
  const planet = { name: 'Here', x: 400, y: 0, radius: 100, inhabited: true, government: 'Republic' };

  function roamShip(personality: string[], vx = 0): TrafficShip {
    return assembleTrafficShip(
      hull('Shuttle', 'Transport'), [], 'Republic', personality,
      0, 0, vx, 0, 0, 0, null,
    );
  }
  const ctx = (rand = () => 0.5): TrafficStepContext => ({
    planets: [planet],
    minables: [],
    center: { x: 0, y: 0 },
    exitRadius: 3000,
    tick: null,
    visuals: [],
    rand,
  });

  it('a staying ship holds station — it never picks a destination', () => {
    const ship = roamShip(['staying'], 50);
    for (let i = 0; i < 10; i++) stepTraffic([ship], ctx());
    // No roam choice: no planet, no system, no hover (AI.cpp:2100-2104).
    expect(ship.target).toBeNull();
    expect(ship.targetSystem).toBeNull();
    expect(ship.hover).toBe(false);
    // It drifts to a stop under the hold's decay (0.9 per step).
    expect(ship.state.vx).toBeLessThan(50);
  });

  it('the control: an ordinary ship roams (picks the planet)', () => {
    const ship = roamShip([]);
    stepTraffic([ship], ctx());
    expect(ship.target?.name).toBe('Here');
  });

  it('a lingering ship holds while it lingers; a fleeing one does not (AI.cpp:384)', () => {
    // A ship that arrived with a lingering budget: the hold runs.
    const lingering = assembleTrafficShip(
      hull('Shuttle', 'Transport'), [], 'Republic', ['lingering'],
      0, 0, 0, 0, 0, 10, null,
    );
    stepTraffic([lingering], ctx());
    expect(lingering.linger).toBeLessThan(10);
    expect(lingering.target).toBeNull();
    // The fleeing flag skips the hold — the ship roams instead (the combat
    // AI set the flag; stepTraffic reads it).
    const fleeing = assembleTrafficShip(
      hull('Shuttle', 'Transport'), [], 'Republic', ['lingering'],
      0, 0, 0, 0, 0, 10, null,
    );
    fleeing.fleeing = true;
    stepTraffic([fleeing], ctx());
    expect(fleeing.linger).toBe(10);
    expect(fleeing.target?.name).toBe('Here');
  });
});

// --- the departure rework (owner feel batch 2026-12-07): a ship leaving for
// a linked system works the reference's departure — PrepareForHyperspace
// (AI.cpp:2745-2797) + the JUMP command + the DoHyperspaceLogic entry
// (Ship.cpp:5247-5400) — instead of cruising past a soft boundary at full
// speed. The old flow vanished ships at cruise speed at a 3000 boundary; the
// reference's ships slow to a crawl at the system's departure ring, face the
// linked system, and then accelerate away (HYPER_A per step for
// HYPERSPACE_ENTRY_STEPS steps) before they leave. ---

describe('the system departure (PrepareForHyperspace + JUMP + DoHyperspaceLogic)', () => {
  const link = { name: 'Hereafter', dx: 0.6, dy: -0.8, government: 'Republic' };

  // The real Shuttle with its default outfits resolved (the jump-capability
  // test's pattern) — the departure needs real physics: a turn rate to face
  // the link and a jump speed from the Hyperdrive outfit.
  function realShuttleInstalled(): InstalledOutfit[] {
    const ships = parseShips(parseData(readFileSync('endless-sky/data/human/ships.txt', 'utf8')));
    const shuttle = ships.find(s => s.name === 'Shuttle')!;
    const catalog = new Map<string, Outfit>();
    for (const file of ['outfits', 'weapons', 'engines', 'power']) {
      for (const o of parseOutfits(parseData(readFileSync(`endless-sky/data/human/${file}.txt`, 'utf8'))))
        if (!catalog.has(o.name)) catalog.set(o.name, o);
    }
    const installed: InstalledOutfit[] = [];
    for (const entry of shuttle.outfits) {
      const outfit = catalog.get(entry.name);
      if (outfit) installed.push({ outfit, count: entry.count });
    }
    return installed;
  }

  function departShip(x: number, y: number, vx: number, vy: number): TrafficShip {
    const ships = parseShips(parseData(readFileSync('endless-sky/data/human/ships.txt', 'utf8')));
    const shuttle = ships.find(s => s.name === 'Shuttle')!;
    const ship = assembleTrafficShip(
      shuttle, realShuttleInstalled(), 'Republic', [],
      x, y, vx, vy, 0, 0, null,
    );
    // The Shuttle's default Hyperdrive: jump-capable at 0.2 u/step.
    expect(ship.jumps).toBe(1);
    expect(ship.jumpSpeed).toBeCloseTo(0.2, 6);
    ship.targetSystem = link.name;
    return ship;
  }

  function ctxOf(visuals: TrafficVisual[]): TrafficStepContext {
    return {
      planets: [],
      minables: [],
      center: { x: 0, y: 0 },
      exitRadius: 3000,
      departureDistance: 1000,
      tick: {
        events: [],
        defs: new Map(),
        catalog: new Map(),
        outfitCatalog: new Map(),
        links: [link],
        minFleetPeriod: 600,
        seeded: true,
        politics: null,
        governments: null,
        systemGovernment: 'Republic',
        phrases: null,
        raidFleets: [],
        playerAttraction: () => 0,
      },
      visuals,
      rand: () => 0.5,
    };
  }

  it('slows to the jump speed at the departure ring, then rockets away', () => {
    // Inside the ring, moving fast: the ship works the ring first (the
    // reference's closest-departure-point approach), then slows, faces the
    // link, and enters.
    const visuals: TrafficVisual[] = [];
    const ship = departShip(600, 0, 0, -6);
    const ctx = ctxOf(visuals);
    let steps = 0;
    let entryStartSpeed = -1;
    let entryStartRadius = 0;
    while (!ship.dead && steps < 60 * 60) {
      stepTraffic([ship], ctx);
      steps += 1;
      if (ship.hyperspaceCount === 1) {
        entryStartSpeed = ship.state.speed;
        entryStartRadius = Math.hypot(ship.state.x, ship.state.y);
      }
    }
    expect(ship.dead).toBe(true);
    // The entry began at the ring (the departure distance + safety), not
    // out at a 3000 boundary.
    expect(entryStartRadius).toBeGreaterThan(1000);
    expect(entryStartRadius).toBeLessThan(1400);
    // The ship enters at the crawl — the jump speed gate, not a cruise.
    expect(entryStartSpeed).toBeLessThanOrEqual(0.2);
    // The cue posts where the entry begins (Engine.cpp:1962-1978 — the
    // jump-out sound plays as the ship begins entering), not at the
    // disappearance point far outside.
    expect(visuals.length).toBe(1);
    expect(visuals[0].kind).toBe('warp-out');
    expect(Math.hypot(visuals[0].x, visuals[0].y)).toBeCloseTo(entryStartRadius, 0);
    // The entry is the reference's acceleration away: HYPER_A per step for
    // HYPERSPACE_ENTRY_STEPS steps — the ship leaves at ~200 u/step after
    // a ~10,000-unit departure run.
    expect(ship.state.speed).toBeGreaterThan(100);
  });

  it('a vanished link drops the target instead of stranding the ship', () => {
    const ship = departShip(1200, 0, 0, 0);
    ship.targetSystem = 'Nowhere';
    const ctx = ctxOf([]);
    ctx.tick!.links = [];
    stepTraffic([ship], ctx);
    expect(ship.targetSystem).toBeNull();
  });
});

// --- the fleet takeoff (owner feel batch 2026-12-07): Fleet.cpp:355-362
// places a departing ship at a random point inside the planet's disc with
// the velocity 1 unit/step along the same random heading
// (Place(pos, angle.Unit(), angle)), and the DoLandingLogic takeoff arm
// (Ship.cpp:5466-5472) eases it out — zoom 0→1 at the landing speed while
// the position advances at velocity × zoom. The old burst off the surface
// at a fraction of max speed was ours. ---

describe('the fleet takeoff ramp (DoLandingLogic, Ship.cpp:5466-5472)', () => {
  it('a takeoff ship eases out at the landing speed — zoom 0→1, position at velocity × zoom', () => {
    const ship = assembleTrafficShip(
      hull('Shuttle', 'Transport'), [], 'Republic', [],
      100, 0, 1, 0, 0, 0, null,
    );
    // An in-flight ship carries no ramp; the spawn paths set it to 0.
    expect(ship.takeoffZoom).toBe(1);
    expect(ship.landingSpeed).toBeCloseTo(0.02, 6);
    ship.takeoffZoom = 0;
    const ctx: TrafficStepContext = {
      planets: [],
      minables: [],
      center: { x: 0, y: 0 },
      exitRadius: 3000,
      tick: null,
      visuals: [],
      rand: () => 0.5,
    };
    stepTraffic([ship], ctx);
    // One ramp step: zoom += landingSpeed, position += velocity × zoom.
    expect(ship.takeoffZoom).toBeCloseTo(0.02, 6);
    expect(ship.state.x).toBeCloseTo(100 + 0.02, 6);
    expect(ship.state.y).toBeCloseTo(0, 6);
    // The ramp completes in 1/landingSpeed steps (50 at the default).
    for (let i = 0; i < 60; i++) stepTraffic([ship], ctx);
    expect(ship.takeoffZoom).toBe(1);
  });
});

// --- wave 4B follow-up: the jump capability (canJumpHull) reads the ship's
// live attribute aggregate — the drive a default outfit carries counts
// (the reference's JumpNavigation calibrates off the aggregate the
// constructor builds from the model's default outfit list, Ship.cpp:1065-
// 1074, :4163-4166). ---

describe('the jump capability reads the live aggregate', () => {
  it('a human ship whose drive comes only from its default outfits is jump-capable', () => {
    // The Shuttle (human/ships.txt): the chassis block states no drive; its
    // default outfit list carries the Hyperdrive outfit ("hyperdrive" 1,
    // human/outfits.txt). Measured: 61 of 74 human ships state their drive
    // only that way — the old chassis-only read was false for every one.
    const ships = parseShips(parseData(readFileSync('endless-sky/data/human/ships.txt', 'utf8')));
    const shuttle = ships.find(s => s.name === 'Shuttle');
    expect(shuttle).toBeDefined();
    expect(shuttle!.attributes['hyperdrive']).toBeUndefined();
    const outfitCatalog = new Map<string, Outfit>();
    for (const file of ['outfits', 'weapons', 'engines', 'power']) {
      for (const o of parseOutfits(parseData(readFileSync(`endless-sky/data/human/${file}.txt`, 'utf8'))))
        if (!outfitCatalog.has(o.name)) outfitCatalog.set(o.name, o);
    }
    expect(outfitCatalog.get('Hyperdrive')?.attributes['hyperdrive']).toBe(1);
    // The spawn paths resolve the model's default outfits the way
    // instantiate does (Traffic.ts) — the factory's aggregate carries them.
    const installed: InstalledOutfit[] = [];
    for (const entry of shuttle!.outfits) {
      const outfit = outfitCatalog.get(entry.name);
      if (outfit) installed.push({ outfit, count: entry.count });
    }
    const ship = assembleTrafficShip(shuttle!, installed, 'Republic', [], 0, 0, 0, 0, 0, 0, null);
    expect(ship.jumps).toBe(1);
    // A hull with no drive anywhere reads 0 (the control).
    const plain = assembleTrafficShip(hull('Plain', 'Transport'), [], 'Republic', [], 0, 0, 0, 0, 0, 0, null);
    expect(plain.jumps).toBe(0);
  });
});

// --- the arrival rate (the diagnosed bug: the roll bucketed to once per
// simulated second made the sky 60× too sparse — Rutilicus merchants arrived
// ≈ once per 10 minutes instead of ≈ once per 10 seconds). The reference
// rolls every event EVERY step — 60 rolls per simulated second (Engine::
// SpawnFleets rides the step loop, Engine.cpp:1871; the roll at :2057-2058) —
// and the frame loop is a fixed-step accumulator at 60 steps/sec (the
// flight view's advanceOneStep), so stepTraffic rolls once per call. ---

// A seeded generator (an LCG — the JobBoard.test.ts pattern) for the
// distribution checks: the sample sequence is deterministic, so the test
// never flakes.
function seededRand(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe('the arrival roll runs every step (Engine.cpp:1871/:2057-2058)', () => {
  // One fleet event, period 600, one hull per variant, a jump-capable model
  // and one linked system: every fired roll yields exactly one ship.
  function arrivalTick(period: number): { tick: TrafficFleetTick; ships: TrafficShip[] } {
    const def: FleetDefinition = {
      name: 'Rate Test',
      government: 'Republic',
      variants: [{ weight: 1, ships: [{ name: 'Shuttle', count: 1 }] }],
      personality: [],
      namesPhrase: '',
      fighterNames: '',
      fighterPersonality: null,
    };
    const model = new Ship();
    model.name = 'Shuttle';
    model.attributes = { hyperdrive: 1 };
    const tick: TrafficFleetTick = {
      events: [{ name: 'Rate Test', period }],
      defs: new Map([[def.name, def]]),
      catalog: new Map([[model.name, model]]),
      outfitCatalog: new Map(),
      links: [{ name: 'There', dx: 1, dy: 0, government: '' }],
      minFleetPeriod: 600,
      // The entry seeding already ran — these pins measure the arrival roll.
      seeded: true,
      politics: null,
      governments: null,
      systemGovernment: 'Republic',
      phrases: null,
      raidFleets: [],
      playerAttraction: () => 0,
    };
    return { tick, ships: [] };
  }
  const ctx = (rand: () => number): TrafficStepContext => ({
    planets: [],
    minables: [],
    center: { x: 0, y: 0 },
    exitRadius: 3000,
    tick: null, // set by the caller
    visuals: [],
    rand,
  });

  it('rolls once per stepTraffic call: 60 calls = one simulated second', () => {
    const { tick, ships } = arrivalTick(600);
    const stepCtx = ctx(() => 0.0);
    stepCtx.tick = tick;
    // rand() = 0: floor(0 · 600) === 0 fires every roll — the reference's
    // expectation at the fixed rate is 60 steps × 1/600, all firing = 60
    // arrivals. The bucketed per-second roll gave exactly 1 (one bucket per
    // simulated second) — this is the pin that would have caught it.
    for (let i = 0; i < 60; i += 1) stepTraffic(ships, stepCtx);
    expect(ships.length).toBe(60);
  });

  it('the seeded outcome at the reference rate: ≈ 60·N/period spawns', () => {
    const { tick, ships } = arrivalTick(600);
    const stepCtx = ctx(seededRand(1234));
    stepCtx.tick = tick;
    // 3600 steps = one simulated minute at 60 steps/sec: the reference
    // expects 3600/600 = 6 arrivals (Poisson-ish, σ ≈ 2.4). The bucketed
    // rate gave 60 rolls total → ≈ 0.1. Pin the seeded outcome and a sane
    // band around the expectation.
    for (let i = 0; i < 3600; i += 1) stepTraffic(ships, stepCtx);
    expect(ships.length).toBe(7); // the seeded outcome at this pin
    expect(ships.length).toBeGreaterThanOrEqual(2);
    expect(ships.length).toBeLessThanOrEqual(14);
  });

  // SPEC-0011: the hyperspace entry leaves hyperspace at the arrival distance
  // (the base + the system's extra) — not a stationary pop-in inside a
  // 1000-unit ring — on the side its facing points away from. The facing is
  // the fleet's (REQ-0011.3): the reference faces every hull at the entered
  // system from the neighbour it stages the ship in (Fleet.cpp:366). The
  // ship carries the entry-ramp velocity along it (Ship.cpp:5354) and runs
  // the exit deceleration (REQ-0011.1). The warp-in visual marks the entry
  // point, so it pins the spawn position exactly.
  it('the jump entry exits at the arrival distance on the neighbour side, facing the centre', () => {
    const { tick, ships } = arrivalTick(600);
    const stepCtx = ctx(() => 0.0);
    stepCtx.tick = tick;
    // base 11000 + the extra arrival distance (SPEC-0005: habitable 625).
    stepCtx.entryDistance = 11625;
    stepTraffic(ships, stepCtx);
    expect(ships.length).toBe(1);
    // The intent's source is the link "There" at (1, 0) — east of the
    // centre: the reference's facing points from the neighbour toward the
    // centre, (-1, 0) = -90°, so the ship exits on the neighbour's side at
    // (11625, 0), facing back at the centre.
    const entry = stepCtx.visuals.find(v => v.kind === 'warp-in');
    expect(entry).toBeDefined();
    expect(entry!.x).toBeCloseTo(11625, 6);
    expect(entry!.y).toBeCloseTo(0, 6);
    // The spawn step already ran the exit deceleration once (the ramp
    // velocity HYPER_A × HYPER_C = 200 along the facing is down to 198),
    // the ship closed on the centre (11625 → 11427), and the facing did
    // not turn — the deceleration phase does not steer.
    expect(ships[0].state.facing).toBe(degreesToSteps(-90));
    expect(ships[0].state.vx).toBeCloseTo(-198, 6);
    expect(ships[0].state.vy).toBeCloseTo(0, 6);
    expect(Math.hypot(ships[0].state.x, ships[0].state.y)).toBeCloseTo(11427, 6);
  });

  // The fleet's shared facing (REQ-0011.3): every hull of one fleet leaves
  // hyperspace together at one point on the neighbour's side — "Have all
  // ships exit hyperspace at the same distance so that your escorts always
  // stay with you" (Ship.cpp:5345-5346) — not scattered around the ring.
  it('the fleet shares the neighbour facing — every hull exits at one point', () => {
    const { tick, ships } = arrivalTick(600);
    tick.defs.get('Rate Test')!.variants[0].ships = [{ name: 'Shuttle', count: 2 }];
    const stepCtx = ctx(() => 0.0);
    stepCtx.tick = tick;
    stepCtx.entryDistance = 11625;
    stepTraffic(ships, stepCtx);
    expect(ships.length).toBe(2);
    const entries = stepCtx.visuals.filter(v => v.kind === 'warp-in');
    expect(entries.length).toBe(2);
    expect(entries[0].x).toBeCloseTo(entries[1].x, 6);
    expect(entries[0].y).toBeCloseTo(entries[1].y, 6);
    expect(entries[0].x).toBeCloseTo(11625, 6);
    expect(entries[0].y).toBeCloseTo(0, 6);
  });

  it('jumpEntryFacing: the neighbour direction, else a random fallback', () => {
    const links = [{ name: 'There', dx: 1, dy: 0, government: '' }];
    // The reference's facing (Fleet.cpp:366): from the neighbour toward the
    // centre — the link's direction negated: (1, 0) east → (-1, 0) west.
    expect(jumpEntryFacing('There', links, () => 0.9)).toBeCloseTo(-90, 6);
    // Links with a non-zero dy pin the negation's second component:
    // (0, 1) south → (0, -1) north = 0°; (-1, 0) west → (1, 0) east = 90°.
    const mixed = [
      { name: 'Down', dx: 0, dy: 1, government: '' },
      { name: 'Left', dx: -1, dy: 0, government: '' },
    ];
    expect(jumpEntryFacing('Down', mixed, () => 0.9)).toBeCloseTo(0, 6);
    expect(jumpEntryFacing('Left', mixed, () => 0.9)).toBeCloseTo(90, 6);
    // No source, or a source the context does not carry: the defensive
    // per-ship random facing.
    expect(jumpEntryFacing(null, links, () => 0.5)).toBeCloseTo(180, 6);
    expect(jumpEntryFacing('Nowhere', links, () => 0.25)).toBeCloseTo(90, 6);
  });

  it('the jump entry falls back to the base exit distance when none is stated', () => {
    const { tick, ships } = arrivalTick(600);
    const stepCtx = ctx(() => 0.0);
    stepCtx.tick = tick;
    // no entryDistance — the headless context's fallback to the base.
    stepTraffic(ships, stepCtx);
    expect(ships.length).toBe(1);
    const entry = stepCtx.visuals.find(v => v.kind === 'warp-in');
    expect(entry).toBeDefined();
    expect(Math.hypot(entry!.x, entry!.y)).toBeCloseTo(HYPERSPACE_EXIT_DISTANCE, 6);
  });

  // The exit deceleration (REQ-0011.1, Ship.cpp:5356-5385): the velocity
  // falls by HYPER_A per step along the facing; at or below the exit
  // velocity it is set to that velocity and the phase ends — the ship
  // resumes at the exit velocity ~1000-1800 from the centre, not cruising
  // in at terminal speed from 11625.
  it('the exit deceleration runs to the exit velocity and ends the phase', () => {
    const { tick, ships } = arrivalTick(600);
    const stepCtx = ctx(() => 0.0);
    stepCtx.tick = tick;
    stepCtx.entryDistance = 11625;
    stepTraffic(ships, stepCtx);
    expect(ships.length).toBe(1);
    // The arrival roll fires every step at rand=0 — drop the tick so the
    // deceleration runs on the one ship without new spawns joining.
    stepCtx.tick = null;
    // 50 steps ran: the ramp velocity 200 is down to 200 − 2×50 = 100, and
    // the counter has counted down to 50.
    for (let i = 0; i < 49; i += 1) stepTraffic(ships, stepCtx);
    expect(ships[0].exitingHyperspace).toBe(true);
    expect(ships[0].state.speed).toBeCloseTo(100, 6);
    expect(ships[0].hyperspaceCount).toBe(50);
    // The synthetic hull states no engines: no thrust, no drag — the exit
    // velocity is the base HYPER_A (max(HYPER_A, MaxVelocity) with the
    // stopping-distance algebra degenerate). 200 → 2 at 2 per step ends
    // the phase at step 99.
    for (let i = 0; i < 49; i += 1) stepTraffic(ships, stepCtx);
    expect(ships[0].exitingHyperspace).toBe(false);
    expect(ships[0].hyperspaceCount).toBe(0);
    expect(ships[0].state.speed).toBeCloseTo(2, 6);
    // The deceleration covered ~10100 of the 11625: the ship resumed at
    // the exit velocity ~1500 from the centre (the reference ends it ~1000
    // out — Ship.cpp:5356-5385's stopping-distance algebra). The hull has
    // no thrust or turn rate, so nothing can change its speed afterwards.
    for (let i = 0; i < 21; i += 1) stepTraffic(ships, stepCtx);
    expect(ships[0].state.speed).toBeCloseTo(2, 6);
    expect(Math.hypot(ships[0].state.x, ships[0].state.y)).toBeLessThan(3000);
  });

  // The deceleration with a non-zero velocity component (the west-facing
  // pin above carries vy = 0): the link "There" pointing south — the fleet
  // faces north (0°), the exit stands on the south side, and the y
  // component carries the deceleration, the clamp and the integration.
  it('the exit deceleration runs for a north-facing entry (south link)', () => {
    const { tick, ships } = arrivalTick(600);
    tick.links = [{ name: 'There', dx: 0, dy: 1, government: '' }];
    const stepCtx = ctx(() => 0.0);
    stepCtx.tick = tick;
    stepCtx.entryDistance = 11625;
    stepTraffic(ships, stepCtx);
    expect(ships.length).toBe(1);
    // Facing north (0°), unit (0, -1): the exit at (0, 11625) — the south
    // side, where "There" is — facing back at the centre; the ramp velocity
    // (0, -200), decelerated once to (0, -198).
    const entry = stepCtx.visuals.find(v => v.kind === 'warp-in');
    expect(entry).toBeDefined();
    expect(entry!.x).toBeCloseTo(0, 6);
    expect(entry!.y).toBeCloseTo(11625, 6);
    expect(ships[0].state.vx).toBeCloseTo(0, 6);
    expect(ships[0].state.vy).toBeCloseTo(-198, 6);
    stepCtx.tick = null;
    for (let i = 0; i < 49; i += 1) stepTraffic(ships, stepCtx);
    expect(ships[0].hyperspaceCount).toBe(50);
    expect(ships[0].state.speed).toBeCloseTo(100, 6);
    for (let i = 0; i < 49; i += 1) stepTraffic(ships, stepCtx);
    expect(ships[0].exitingHyperspace).toBe(false);
    expect(ships[0].state.speed).toBeCloseTo(2, 6);
    expect(Math.hypot(ships[0].state.x, ships[0].state.y)).toBeLessThan(3000);
    // The clamped velocity is observed after the phase: the ship drifts at
    // the exit velocity along the facing — 2 units/step toward the centre
    // (the hull has no thrust, so nothing changes its velocity).
    const yBefore = ships[0].state.y;
    for (let i = 0; i < 5; i += 1) stepTraffic(ships, stepCtx);
    expect(yBefore - ships[0].state.y).toBeCloseTo(10, 6);
  });

  // The exit phase is the jump entry's (REQ-0011.1): a takeoff spawn runs
  // the takeoff ramp instead — no hyperspace counter, no deceleration.
  it('a takeoff spawn does not enter the exit phase', () => {
    const { tick, ships } = arrivalTick(600);
    // No links: the entry choice can only take off — from the one
    // inhabited planet.
    tick.links = [];
    const stepCtx = ctx(() => 0.0);
    stepCtx.tick = tick;
    stepCtx.planets = [{
      name: 'Home', x: 500, y: 0, radius: 50,
      inhabited: true, government: 'Republic',
    }];
    stepTraffic(ships, stepCtx);
    expect(ships.length).toBe(1);
    // The takeoff ramp ran (one step at the default landing speed) — the
    // ship is rising from the planet, not decelerating from hyperspace.
    expect(ships[0].takeoffZoom).toBeCloseTo(0.02, 6);
    expect(ships[0].hyperspaceCount).toBe(0);
    expect(ships[0].exitingHyperspace).toBe(false);
  });
});

// --- the hover fallback (SPEC-0011 REQ-0011.4) --------------------------------
// A ship with nowhere to land and nowhere to jump flies the system's first
// object — the reference's Objects().front(), the star (AI.cpp:2157-2163) —
// and keeps flying: within 100 of it the target clears (AI.cpp:2222-2223)
// and the next step re-chooses. The parked standstill this replaced is what
// the owner's Menkalinan screenshot showed (2026-12-08): drive-less hulls
// stopped at the system centre while arrivals kept coming.

describe('the hover fallback flies the star and keeps flying', () => {
  // A drive-less hull (no drive in the aggregate) with plain movement
  // attributes — the physics the hover flight reads.
  function plainShip(y: number): TrafficShip {
    const plain = new Ship();
    plain.name = 'Plain';
    plain.attributes = { thrust: 200, drag: 20, turn: 400, mass: 100 };
    return assembleTrafficShip(plain, [], 'Republic', [], 0, y, 0, 0, 0, 0, null);
  }

  it('flies the star, not the centre, and never holds station', () => {
    const ship = plainShip(-7000);
    expect(ship.jumps).toBe(0);
    const stepCtx: TrafficStepContext = {
      planets: [],
      minables: [],
      center: { x: 0, y: 0 },
      exitRadius: 3000,
      tick: null,
      visuals: [],
      rand: () => 0.0,
    };
    // The star 1000 above the ship, 8000 above the centre: a ship parked
    // at the centre would sit ~8000 from the star.
    stepCtx.starPoint = { x: 0, y: -8000 };
    const ships = [ship];
    for (let i = 0; i < 400; i += 1) stepTraffic(ships, stepCtx);
    const toStar = Math.hypot(ship.state.x, ship.state.y + 8000);
    expect(toStar).toBeLessThan(1500);
    // It is still flying: over the last two simulated seconds the position
    // moved (a parked ship's does not) — the clear-and-re-choose cycle
    // keeps it circling the star.
    const before = { x: ship.state.x, y: ship.state.y };
    for (let i = 0; i < 120; i += 1) stepTraffic(ships, stepCtx);
    const moved = Math.hypot(ship.state.x - before.x, ship.state.y - before.y);
    expect(moved).toBeGreaterThan(5);
  });

  it('falls back to the centre when no first-object position is carried', () => {
    const ship = plainShip(3000);
    const stepCtx: TrafficStepContext = {
      planets: [],
      minables: [],
      center: { x: 0, y: 0 },
      exitRadius: 3000,
      tick: null,
      visuals: [],
      rand: () => 0.0,
    };
    // no starPoint — the headless fallback: the hover flies the centre.
    const ships = [ship];
    for (let i = 0; i < 200; i += 1) stepTraffic(ships, stepCtx);
    expect(Math.hypot(ship.state.x, ship.state.y)).toBeLessThan(2000);
  });
});

describe('Rutilicus: the real map data at the fixed rate', () => {
  function rutilicus() {
    const root = parseData(readFileSync(SYSTEMS_FILE, 'utf8'));
    const node = root.children.find(
      n => n.tokenOr(0) === 'system' && n.tokenOr(1) === 'Rutilicus',
    );
    if (!node) throw new Error('system "Rutilicus" not found in map systems.txt');
    return parseSystem(node);
  }

  it('carries its four fleet events, the names resolving against human/fleets.txt', () => {
    const system = rutilicus();
    expect(system.government).toBe('Republic');
    // The measured map data: the four events in file order (the diagnosis
    // listed three — the data also carries "Human Miners" 3000).
    expect(system.fleetEvents).toEqual([
      { name: 'Small Southern Merchants', period: 600 },
      { name: 'Large Southern Merchants', period: 2000 },
      { name: 'Small Militia', period: 6000 },
      { name: 'Human Miners', period: 3000 },
    ]);
    // Every event's name resolves against the real fleet definitions, and
    // every variant hull resolves against the real ship catalog — the rate
    // run below spawns real ships, not filtered-out ghosts.
    const fleetRoot = parseData(readFileSync(FLEETS_FILE, 'utf8'));
    const { catalog } = humanCatalogs();
    for (const event of system.fleetEvents) {
      const node = fleetRoot.children.find(
        n => n.tokenOr(0) === 'fleet' && n.tokenOr(1) === event.name,
      );
      expect(node, `fleet "${event.name}" in human/fleets.txt`).toBeDefined();
      const def = parseFleetNode(node!);
      expect(def.government).not.toBe('');
      for (const variant of def.variants)
        for (const ship of variant.ships)
          expect(catalog.has(ship.name), `hull "${ship.name}" in human/ships.txt`).toBe(true);
    }
  });

  it('one simulated minute of the tick: merchant arrivals fire at the reference rate', () => {
    const system = rutilicus();
    const { catalog, outfitCatalog } = humanCatalogs();
    const fleetRoot = parseData(readFileSync(FLEETS_FILE, 'utf8'));
    const defs = new Map<string, FleetDefinition>();
    for (const event of system.fleetEvents) {
      const node = fleetRoot.children.find(
        n => n.tokenOr(0) === 'fleet' && n.tokenOr(1) === event.name,
      )!;
      defs.set(event.name, parseFleetNode(node));
    }
    // The map data carries no planet governments/services (those live in the
    // planet files): one synthetic inhabited planet gives the takeoff option
    // the reference's entry choice reads beside the linked systems.
    const planets = [{
      name: 'New Boston', x: 513.86, y: 0, radius: 50,
      inhabited: true, government: 'Republic',
    }];
    const links = system.links.map(name => ({ name, dx: 1, dy: 0, government: '' }));
    const tickOf = (events: FleetEvent[]): TrafficFleetTick => ({
      events,
      defs,
      catalog,
      outfitCatalog,
      links,
      minFleetPeriod: Math.min(...events.map(e => e.period)),
      seeded: true,
      politics: null,
      governments: null,
      systemGovernment: 'Republic',
      phrases: null,
      raidFleets: [],
      playerAttraction: () => 0,
    });

    // The merchant-class arrivals alone (the two Southern Merchants fleets):
    // the reference rate expects 3600 × (1/600 + 1/2000) ≈ 7.8 triggers in
    // one simulated minute; the bucketed rate gave ≈ 0.13. The ship count
    // runs above the trigger count — the weighted variants carry 1-4 hulls
    // (Small ≈ 1.2 ships/trigger, Large ≈ 2.25). The buggy sky was "a ship
    // or two after a jump, then nothing" — this is the fix's shape.
    const merchants = system.fleetEvents.filter(
      e => e.name === 'Small Southern Merchants' || e.name === 'Large Southern Merchants',
    );
    const merchantShips: TrafficShip[] = [];
    const merchantCtx: TrafficStepContext = {
      planets,
      minables: [],
      center: { x: 0, y: 0 },
      exitRadius: 3000,
      tick: tickOf(merchants),
      visuals: [],
      rand: seededRand(77),
    };
    for (let i = 0; i < 3600; i += 1) stepTraffic(merchantShips, merchantCtx);
    // The seeded outcome at this pin — it moved with the traffic hyperspace
    // entry rework (SPEC-0011: the jump entry now faces the fleet's shared
    // neighbour direction off no roll instead of one facing roll per ship,
    // and the ships arrive at the reference's exit deceleration, so the
    // shared RNG stream and the ship lifetimes both shift), and again with
    // the carried-fighter fix (SPEC-0021: the two Southern Merchants fleets'
    // Dagger variants now ride — Mule / Mule (Heavy)'s one Fighter bay,
    // Bactrian's three — instead of spawning as drive-less independents, and
    // the carried hulls draw no spawn positions, shifting the shared RNG
    // stream). The rate sanity is the bounds below.
    expect(merchantShips.length).toBe(14);
    expect(merchantShips.length).toBeGreaterThan(0);
    expect(merchantShips.length).toBeGreaterThanOrEqual(3);
    expect(merchantShips.length).toBeLessThanOrEqual(20);

    // The whole system's tick at once: all four events together — the
    // reference rate expects ≈ 9.6 triggers ≈ 13 ships in one simulated
    // minute (the weighted variants carry 1-4 hulls; Human Miners flies
    // for the same "Merchant" government as the two merchant fleets).
    const allShips: TrafficShip[] = [];
    const allCtx: TrafficStepContext = {
      planets,
      minables: [],
      center: { x: 0, y: 0 },
      exitRadius: 3000,
      tick: tickOf(system.fleetEvents),
      visuals: [],
      rand: seededRand(99),
    };
    for (let i = 0; i < 3600; i += 1) stepTraffic(allShips, allCtx);
    // The seeded outcome at this pin — it moved with the traffic hyperspace
    // entry rework (SPEC-0011: the jump entry now leaves hyperspace at the
    // arrival distance off the fleet's shared neighbour facing — no per-ship
    // roll — and decelerates at the reference's exit rate, so the shared
    // RNG stream and the ship lifetimes shift). The rate sanity is the
    // bounds.
    expect(allShips.length).toBe(27);
    expect(allShips.length).toBeGreaterThan(0);
    expect(allShips.length).toBeGreaterThanOrEqual(5);
    expect(allShips.length).toBeLessThanOrEqual(30);
  });
});
