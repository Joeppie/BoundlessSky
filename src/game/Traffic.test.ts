// Traffic spawn — the given names (src/game/Traffic.ts), the reference's
// Fleet::Instantiate (Fleet.cpp:510-540): every spawned ship draws a given
// name from its fleet's `names`/`fighters` phrase (:526-528
// SetGivenName(phrase->Get())), a carried fighter (its category is a "bay
// type", Ship.cpp:1166) drawing the fighters phrase when the fleet states
// one. Walked headless against the real fleet files and the real name
// phrases (the Cargo.test.ts pattern).

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import { parseFleetNode, type FleetDefinition } from '../data/FleetData.ts';
import { LoadedPhraseRegistry, parsePhraseFile } from '../data/PhraseData.ts';
import { Ship, parseShips } from './Ship.ts';
import { parseOutfits, type Outfit } from './Outfit.ts';
import type { InstalledOutfit } from './ShipInfo.ts';
import {
  assembleTrafficShip,
  isCarriableHull,
  stepTraffic,
  trafficGivenName,
  type TrafficFleetTick,
  type TrafficShip,
  type TrafficStepContext,
} from './Traffic.ts';
import type { FleetEvent } from './System.ts';

const FLEETS_FILE = 'endless-sky/data/human/fleets.txt';
const NAMES_FILE = 'endless-sky/data/human/names.txt';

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
      elapsed: 0,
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
