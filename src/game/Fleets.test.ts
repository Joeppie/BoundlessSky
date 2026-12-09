// The fleet system's pure logic: variant choice, the entry roll, the seeded
// system-entry placement and the roam choice (src/game/Fleets.ts, ported from
// Fleet.cpp and AI.cpp:2102-2186).

import { describe, it, expect } from 'vitest';
import {
  canJump,
  chooseRoam,
  enterIntent,
  fleetStrengthCap,
  isDerelict,
  isLingering,
  isSurveillance,
  lingerSeconds,
  npcLaunchesWithPlayer,
  pickVariant,
  placeIntent,
  resolveNpcFleetHulls,
  rollArrivalFleets,
  rollSeededFleets,
  shouldStay,
  type FleetWorld,
  type NpcFleetSpec,
} from './Fleets';
import type { FleetDefinition } from '../data/FleetData';
import type { GovernmentInfo } from '../data/GovernmentData';
import { PLAYER_GOVERNMENT, Politics } from './Politics';
import {
  raidAttraction,
  raidFleetsFor,
  type FleetLinkDir,
} from './Fleets';
import { Ship } from './Ship';
import type { Outfit } from './Outfit';
import type { FleetEvent } from './System';
import { parseShips } from './Ship';
import { parseOutfits } from './Outfit';
import { parseData } from '../data/DataParser';
import { readFileSync } from 'node:fs';

function def(overrides: Partial<FleetDefinition> = {}): FleetDefinition {
  return {
    name: 'Test Fleet',
    government: 'Republic',
    variants: [{ weight: 1, ships: [{ name: 'Shuttle', count: 2 }] }],
    personality: [],
    namesPhrase: '',
    fighterNames: '',
    fighterPersonality: null,
    ...overrides,
  };
}

function ship(name: string, attributes: Record<string, number> = {}): Ship {
  const s = new Ship();
  s.name = name;
  s.attributes = attributes;
  return s;
}

const planet = (name: string, inhabited = true) => ({
  name,
  x: 100,
  y: 0,
  radius: 50,
  inhabited,
  government: 'Republic',
});

const world = (links: FleetLinkDir[] = [], planets = [planet('Here')]): FleetWorld => ({
  links,
  planets,
  center: { x: 0, y: 0 },
  minFleetPeriod: 600,
  politics: null,
  governments: null,
  systemGovernment: '',
});

describe('personality traits', () => {
  it('reads the movement-relevant traits', () => {
    expect(isDerelict(['derelict'])).toBe(true);
    expect(isSurveillance(['surveillance', 'lingering'])).toBe(true);
    expect(isLingering(['lingering'])).toBe(true);
    expect(isDerelict(['heroic'])).toBe(false);
  });

  it('the helpers read through the catalog (src/game/Personality.ts)', () => {
    // The stored token lists carry the folded-in confusion line (FleetData
    // keeps both tokens; the reference parses them into a Confusion this
    // build does not model) — they read as no trait.
    expect(isDerelict(['confusion', 'miner', 'derelict'])).toBe(true);
    expect(isLingering(['confusion', 'miner'])).toBe(false);
    // The composite token resolves (Personality.cpp:112-115).
    expect(isDerelict(['heroic'])).toBe(false);
    expect(isSurveillance(['heroic', 'surveillance'])).toBe(true);
  });

  it('the stay gate reads the staying trait (StayOrLinger, AI.cpp:373-377)', () => {
    expect(shouldStay(['staying'])).toBe(true);
    expect(shouldStay(['staying', 'waiting'])).toBe(true);
    expect(shouldStay(['heroic'])).toBe(false);
    expect(shouldStay([])).toBe(false);
  });

  it('the NPC launch gate (Engine.cpp:308-320)', () => {
    // A launching block launches regardless of the player's planet.
    expect(npcLaunchesWithPlayer(['launching'], false)).toBe(true);
    // An ordinary block launches with the player's planet, unless it is
    // staying or waiting (those are placed already in action).
    expect(npcLaunchesWithPlayer([], true)).toBe(true);
    expect(npcLaunchesWithPlayer(['staying'], true)).toBe(false);
    expect(npcLaunchesWithPlayer(['waiting'], true)).toBe(false);
    // No player planet: nothing to launch from.
    expect(npcLaunchesWithPlayer([], false)).toBe(false);
    expect(npcLaunchesWithPlayer(['timid', 'escort'], true)).toBe(true);
  });

  it('a lingering ship stays for a quarter of the minimum period', () => {
    expect(lingerSeconds(600)).toBe(150);
    expect(lingerSeconds(4)).toBe(5);
  });
});

describe('pickVariant', () => {
  it('chooses by weight', () => {
    const d = def({
      variants: [
        { weight: 1, ships: [{ name: 'A', count: 1 }] },
        { weight: 9, ships: [{ name: 'B', count: 1 }] },
      ],
    });
    let b = 0;
    for (let i = 0; i < 200; i += 1) {
      const ships = pickVariant(d, Math.random);
      if (ships?.[0]?.name === 'B') b += 1;
    }
    expect(b).toBeGreaterThan(100);
  });

  it('returns null for a fleet with no variants', () => {
    expect(pickVariant(def({ variants: [] }), Math.random)).toBeNull();
  });
});

describe('resolveNpcFleetHulls — the npc fleet conversion (NPC.cpp:675-676)', () => {
  const spec = (name: string, count = 1, custom: FleetDefinition | null = null): NpcFleetSpec =>
    ({ name, count, custom });
  // rand 0 always draws the first variant.
  const first = () => 0;
  const allKnown = () => true;

  it('draws one variant per copy and repeats each hull its count (Variant.cpp:41-47)', () => {
    const d = def({
      variants: [
        { weight: 1, ships: [{ name: 'A', count: 2 }, { name: 'B', count: 1 }] },
        { weight: 1, ships: [{ name: 'C', count: 1 }] },
      ],
    });
    const defs = new Map([['Test Fleet', d]]);
    // One copy: the first variant's hulls, A twice then B.
    expect(resolveNpcFleetHulls([spec('Test Fleet')], defs, allKnown, first))
      .toEqual([{ name: 'A', fleet: d }, { name: 'A', fleet: d }, { name: 'B', fleet: d }]);
    // Two copies: two independent draws — the same variant twice under a
    // constant rand, each expanding on its own.
    expect(resolveNpcFleetHulls([spec('Test Fleet', 2)], defs, allKnown, first).map(h => h.name))
      .toEqual(['A', 'A', 'B', 'A', 'A', 'B']);
  });

  it('the custom definition wins over the stock map (NPC.cpp:224-234)', () => {
    const stock = def({ name: 'Test Fleet', variants: [{ weight: 1, ships: [{ name: 'Stock', count: 1 }] }] });
    const custom = def({ name: 'Custom', variants: [{ weight: 1, ships: [{ name: 'Own', count: 1 }] }] });
    const defs = new Map([['Test Fleet', stock]]);
    const hulls = resolveNpcFleetHulls([spec('Test Fleet', 1, custom)], defs, allKnown, first);
    expect(hulls).toEqual([{ name: 'Own', fleet: custom }]);
  });

  it('skips an unknown fleet with a warning; a count of 0 still places one copy', () => {
    const warnings: string[] = [];
    expect(resolveNpcFleetHulls([spec('No Such Fleet')], new Map(), allKnown, first, m => warnings.push(m)))
      .toEqual([]);
    expect(warnings.some(w => w.includes('No Such Fleet'))).toBe(true);
    // NPC.cpp:238-241 — the count over 1 duplicates, anything else one.
    const d = def({ variants: [{ weight: 1, ships: [{ name: 'A', count: 1 }] }] });
    const defs = new Map([['Test Fleet', d]]);
    expect(resolveNpcFleetHulls([spec('Test Fleet', 0)], defs, allKnown, first)).toHaveLength(1);
    expect(resolveNpcFleetHulls([spec('Test Fleet', 1)], defs, allKnown, first)).toHaveLength(1);
    expect(resolveNpcFleetHulls([spec('Test Fleet', 3)], defs, allKnown, first)).toHaveLength(3);
  });

  it('skips an unknown model with the reference\'s warning (Fleet.cpp:513-518)', () => {
    const warnings: string[] = [];
    const d = def({ variants: [{ weight: 1, ships: [{ name: 'Ghost', count: 2 }, { name: 'A', count: 1 }] }] });
    const hulls = resolveNpcFleetHulls(
      [spec('Test Fleet')], new Map([['Test Fleet', d]]),
      (name) => name === 'A', first, m => warnings.push(m),
    );
    expect(hulls.map(h => h.name)).toEqual(['A']);
    expect(warnings).toEqual(['Skipping invalid ship model "Ghost" in fleet "Test Fleet".']);
  });

  it('places nothing for a fleet with no variants, silently (Fleet.cpp:387-388)', () => {
    const warnings: string[] = [];
    const d = def({ variants: [] });
    expect(resolveNpcFleetHulls(
      [spec('Test Fleet')], new Map([['Test Fleet', d]]), allKnown, first, m => warnings.push(m),
    )).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it('a fleet\'s fighters stay ordinary hulls — no carry resolution (NPC.cpp:676)', () => {
    // The reference places npc-fleet fighters as ordinary ships too
    // (carried = false at NPC.cpp:676 — the note at src/game/Fleets.ts:218-
    // 219): the conversion returns every hull, fighters included (SPEC-0021,
    // REQ-0021.4). A regression pin: carry resolution belongs to the traffic
    // spawn paths only.
    const d = def({
      variants: [{
        weight: 1,
        ships: [{ name: 'Auxiliary', count: 1 }, { name: 'Dropship', count: 2 }],
      }],
    });
    const defs = new Map([['Test Fleet', d]]);
    expect(resolveNpcFleetHulls([spec('Test Fleet')], defs, allKnown, first).map(h => h.name))
      .toEqual(['Auxiliary', 'Dropship', 'Dropship']);
  });
});

describe('canJump', () => {
  const noOutfits = new Map<string, Outfit>();

  it('is true when a hull has a hyperdrive or jump drive', () => {
    const catalog = new Map<string, Ship>([
      ['Hyper', ship('Hyper', { hyperdrive: 1 })],
      ['Jumpy', ship('Jumpy', { 'jump drive': 2 })],
      ['Plain', ship('Plain', {})],
    ]);
    // A chassis-stated drive still reads true (the aggregate carries it).
    expect(canJump([{ name: 'Hyper' }], catalog, noOutfits)).toBe(true);
    expect(canJump([{ name: 'Jumpy' }], catalog, noOutfits)).toBe(true);
    expect(canJump([{ name: 'Plain' }], catalog, noOutfits)).toBe(false);
    expect(canJump([{ name: 'Unknown' }], catalog, noOutfits)).toBe(false);
  });

  it('reads the drive through the default outfits (the real data)', () => {
    // The Shuttle's chassis block states no drive; its default outfit list
    // carries the Hyperdrive outfit ("hyperdrive" 1, human/outfits.txt) —
    // measured: 61 of 74 human ships state their drive only that way, so a
    // chassis-only read is false for every one of them.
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
    expect(canJump([{ name: 'Shuttle' }], new Map([['Shuttle', shuttle!]]), outfitCatalog)).toBe(true);
  });
});

describe('enterIntent', () => {
  const catalog = new Map<string, Ship>([
    ['Hyper', ship('Hyper', { hyperdrive: 1 })],
    ['Plain', ship('Plain', {})],
    // The default variant's hull, with a drive so jump entry is possible.
    ['Shuttle', ship('Shuttle', { hyperdrive: 1 })],
  ]);
  const noOutfits = new Map<string, Outfit>();
  const links = [{ name: 'There', dx: 1, dy: 0, government: '' }];

  it('refuses fleets with no government, no variants, or derelict personalities', () => {
    expect(enterIntent({ name: 'Missing', period: 600 }, new Map(), catalog, noOutfits, world(links), Math.random)).toBeNull();
    const noGov = new Map([['x', def({ government: '' })]]);
    expect(enterIntent({ name: 'x', period: 600 }, noGov, catalog, noOutfits, world(links), Math.random)).toBeNull();
    const derelict = new Map([['x', def({ personality: ['derelict'] })]]);
    expect(enterIntent({ name: 'x', period: 600 }, derelict, catalog, noOutfits, world(links), Math.random)).toBeNull();
  });

  it('spawns nothing when no hull resolves against the catalog', () => {
    const unknown = new Map([['x', def({ variants: [{ weight: 1, ships: [{ name: 'Ghost', count: 1 }] }] })]]);
    expect(enterIntent({ name: 'x', period: 600 }, unknown, catalog, noOutfits, world(links), Math.random)).toBeNull();
  });

  it('a surveillance fleet never takes off from a planet', () => {
    const d = new Map([['x', def({ personality: ['surveillance'] })]]);
    for (let i = 0; i < 50; i += 1) {
      const intent = enterIntent({ name: 'x', period: 1 }, d, catalog, noOutfits, world(links), Math.random);
      expect(intent?.mode).toBe('jump');
    }
  });

  it('a fleet with no drive cannot enter from another system', () => {
    const plain = new Map([['x', def({ variants: [{ weight: 1, ships: [{ name: 'Plain', count: 1 }] }] })]]);
    for (let i = 0; i < 50; i += 1) {
      const intent = enterIntent({ name: 'x', period: 1 }, plain, catalog, noOutfits, world(links, [planet('Here')]), Math.random);
      expect(intent?.mode).toBe('takeoff');
    }
  });
});

describe('rollSeededFleets', () => {
  it('places nothing when every period is huge, and always with period 1', () => {
    const defs = new Map([['x', def()]]);
    const quiet = rollSeededFleets([{ name: 'x', period: 1_000_000 }], defs, new Map([['Shuttle', ship('Shuttle')]]), world(), () => 0.99);
    expect(quiet).toHaveLength(0);
    const busy = rollSeededFleets([{ name: 'x', period: 1 }], defs, new Map([['Shuttle', ship('Shuttle')]]), world(), () => 0.5);
    expect(busy).toHaveLength(5);
    expect(busy.every((i) => i.mode === 'place')).toBe(true);
  });
});

describe('rollArrivalFleets', () => {
  it('rolls each event by its period on every call (the reference rolls every step)', () => {
    // The math per call is 1/period; the reference's caller (Engine::
    // SpawnFleets, Engine.cpp:1871) runs it every step — 60 calls per
    // simulated second. The per-step cadence is pinned in Traffic.test.ts
    // ("the arrival roll runs every step").
    const defs = new Map([['x', def()]]);
    const catalog = new Map([['Shuttle', ship('Shuttle')]]);
    const noOutfits = new Map<string, Outfit>();
    // floor(rand * period) === 0 fires: period 1 always, period 1000 almost never.
    const always = rollArrivalFleets([{ name: 'x', period: 1 }], defs, catalog, noOutfits, world(), () => 0.0);
    expect(always).toHaveLength(1);
    const rarely = rollArrivalFleets([{ name: 'x', period: 1000 }], defs, catalog, noOutfits, world(), () => 0.99);
    expect(rarely).toHaveLength(0);
  });
});

// --- the anti-mobbing spawn cap (Engine.cpp:2062-2068 reads the strength
// sums AI::UpdateStrengths maintains, AI.cpp:5195-5227). ---

describe('the spawn cap (Engine.cpp:2062-2068, AI.cpp:5195-5227)', () => {
  const gov = (name: string, attitudes: Record<string, number> = {}, playerReputation = 0): GovernmentInfo => ({
    name,
    displayName: name,
    initialPlayerReputation: playerReputation,
    defaultAttitude: 0,
    attitudeToward: new Map(Object.entries(attitudes)),
    raidFleets: [],
  });
  // Republic and Pirate are enemies; everyone else is neutral to everyone.
  const warring = new Politics(new Map([
    ['Republic', gov('Republic', { Pirate: -1 })],
    ['Pirate', gov('Pirate', { Republic: -1 })],
  ]));
  const inSystem = (government: string, cost: number, disabled = false) =>
    ({ government, cost, disabled });

  it('sums the able ships per government — the disabled out, the player in', () => {
    // The player (Escort) is Republic's enemy (reputation < 0); Republic and
    // Pirate are enemies too, but the only Pirate ship is disabled.
    const playerHostile = new Politics(new Map([
      ['Republic', gov('Republic', { Pirate: -1 }, -1)],
    ]));
    const cap = fleetStrengthCap(
      [inSystem('Republic', 100), inSystem('Republic', 50), inSystem('Pirate', 40, true)],
      new Map([['Escort', 30]]),
      playerHostile,
    );
    // The strengths: Republic 150, Escort 30 — the disabled Pirate ship adds
    // nothing (AI.cpp:5203-5204), so Pirate is not a government present at
    // all. Republic's in-system enemy is the player: 30.
    expect(cap!.enemy.get('Republic')).toBe(30);
    // "The enemy of my enemy is my friend" (AI.cpp:5219-5224): Republic
    // fights the player, so Republic itself counts among its own allies.
    expect(cap!.ally.get('Republic')).toBe(150);
    // Round-trip: Republic (150) is the player government's in-system
    // enemy; Escort itself counts among its own allies — it fights Republic,
    // the enemy it is weighed against (AI.cpp:5219-5224 — the allies of the
    // enemy, each counted once).
    expect(cap!.enemy.get('Escort')).toBe(150);
    expect(cap!.ally.get('Escort')).toBe(30);
  });

  it('the player\'s fleet strength can flip the cap on its own', () => {
    // The player is Republic's enemy; Republic holds 2000 in-system and the
    // player 500. Republic's only in-system enemy is the player (500), and
    // Republic itself is its ally (2000 > 2·500) — a Republic fleet does not
    // enter. Without the player's ships there is no enemy at all, and the
    // guard's `if(enemyStrength && ...)` stays off (Engine.cpp:2065).
    const hostile = new Politics(new Map([
      ['Republic', gov('Republic', {}, -1)],
    ]));
    const cap = fleetStrengthCap(
      [inSystem('Republic', 2000)],
      new Map([['Escort', 500]]),
      hostile,
    );
    expect(cap!.enemy.get('Republic')).toBe(500);
    expect(cap!.ally.get('Republic')).toBe(2000);
    const capNoPlayer = fleetStrengthCap([inSystem('Republic', 2000)], null, hostile);
    expect(capNoPlayer!.enemy.get('Republic')).toBe(0);
  });

  it('a fleet does not enter while its allies in-system far outnumber its enemies', () => {
    const defs = new Map([
      ['republic fleet', def({ name: 'republic fleet', government: 'Republic' })],
      ['pirate fleet', def({ name: 'pirate fleet', government: 'Pirate' })],
    ]);
    const catalog = new Map([['Shuttle', ship('Shuttle')]]);
    const noOutfits = new Map<string, Outfit>();
    const events: FleetEvent[] = [
      { name: 'republic fleet', period: 1 },
      { name: 'pirate fleet', period: 1 },
    ];
    // Republic strong (1000) against a weak Pirate (100): a Republic fleet's
    // allies (Republic itself, 1000 — it fights the Pirate) far outnumber
    // its enemies (the Pirate, 100) — the Republic arrival is skipped; the
    // Pirate one enters (its ally total, 100, does not outnumber its
    // enemies, 1000).
    const cap = fleetStrengthCap(
      [inSystem('Republic', 1000), inSystem('Pirate', 100)],
      null,
      warring,
    );
    const capped = rollArrivalFleets(events, defs, catalog, noOutfits, world(), () => 0.0, cap);
    expect(capped.map((i) => i.def.name)).toEqual(['pirate fleet']);
    // Without the cap (no politics — or no guard), both enter.
    const open = rollArrivalFleets(events, defs, catalog, noOutfits, world(), () => 0.0, null);
    expect(open).toHaveLength(2);
  });

  it('a government with no enemies in-system is never capped', () => {
    // Neutral holds ships against the warring governments but is hostile to
    // neither: its fleets always enter (enemy strength 0 — the guard's
    // `if(enemyStrength && ...)`).
    const gobs = new Politics(new Map([
      ['Republic', gov('Republic', { Pirate: -1 })],
      ['Pirate', gov('Pirate', { Republic: -1 })],
      ['Neutral', gov('Neutral')],
    ]));
    const cap = fleetStrengthCap(
      [inSystem('Neutral', 10), inSystem('Pirate', 1)],
      null,
      gobs,
    );
    expect(cap!.enemy.get('Neutral')).toBe(0);
    const defs = new Map([['neutral fleet', def({ name: 'neutral fleet', government: 'Neutral' })]]);
    const intents = rollArrivalFleets(
      [{ name: 'neutral fleet', period: 1 }], defs,
      new Map([['Shuttle', ship('Shuttle')]]), new Map(), world(), () => 0.0, cap,
    );
    expect(intents).toHaveLength(1);
  });
});

// --- the map-wide fleet events: the measured shape of the reference's
// "map systems.txt" (the diagnosis behind the arrival-rate fix). ---

describe('the map-wide fleet events (map systems.txt)', () => {
  it('3213 fleet assignment lines across 591 systems, periods 100-90000', () => {
    const root = parseData(readFileSync('endless-sky/data/map systems.txt', 'utf8'));
    let lines = 0;
    const systems = new Set<string>();
    let totalSystems = 0;
    let min = Number.POSITIVE_INFINITY;
    let max = 0;
    for (const node of root.children) {
      if (node.tokenOr(0) !== 'system') continue;
      totalSystems += 1;
      for (const child of node.children) {
        if (child.tokenOr(0) !== 'fleet') continue;
        // The parser accepts quoted and unquoted names alike (`fleet "Small
        // Arach" 700`, `fleet Heliarch 450`); every line in the file carries
        // a numeric period (measured 2026-12-06: 0 non-numeric).
        const period = Number(child.tokenOr(2));
        expect(Number.isFinite(period)).toBe(true);
        lines += 1;
        systems.add(node.tokenOr(1));
        if (period < min) min = period;
        if (period > max) max = period;
      }
    }
    expect(lines).toBe(3213);
    // 591 systems carry at least one fleet line; the file holds 685 systems
    // in all (the diagnosis's "685 systems" is the file's total).
    expect(systems.size).toBe(591);
    expect(totalSystems).toBe(685);
    expect(min).toBe(100);
    expect(max).toBe(90000);
  });
});

describe('chooseRoam', () => {
  it('a ship with no jump drive can only land', () => {
    for (let i = 0; i < 50; i += 1) {
      const choice = chooseRoam({ x: 0, y: 0, facingDeg: 0, jumps: 0 }, world([{ name: 'There', dx: 1, dy: 0, government: '' }]), Math.random);
      expect(choice.kind).toBe('planet');
    }
  });

  it('a ship with a drive sometimes jumps and sometimes lands', () => {
    let systems = 0;
    let planets = 0;
    for (let i = 0; i < 200; i += 1) {
      const choice = chooseRoam({ x: 0, y: 0, facingDeg: 0, jumps: 1 }, world([
        { name: 'There', dx: 1, dy: 0, government: '' },
        { name: 'Other', dx: -1, dy: 0, government: '' },
      ]), Math.random);
      if (choice.kind === 'system') systems += 1;
      if (choice.kind === 'planet') planets += 1;
    }
    expect(systems).toBeGreaterThan(0);
    expect(planets).toBeGreaterThan(0);
  });

  it('prefers the direction the ship faces', () => {
    // Facing up (0 degrees): the link ahead (0, -1) outweighs the one behind.
    const w = world([
      { name: 'Ahead', dx: 0, dy: -1, government: '' },
      { name: 'Behind', dx: 0, dy: 1, government: '' },
    ]);
    const counts = new Map<string, number>();
    for (let i = 0; i < 400; i += 1) {
      const choice = chooseRoam({ x: 0, y: 0, facingDeg: 0, jumps: 1 }, { ...w, planets: [] }, Math.random);
      if (choice.kind === 'system') counts.set(choice.name, (counts.get(choice.name) ?? 0) + 1);
    }
    expect((counts.get('Ahead') ?? 0)).toBeGreaterThan(counts.get('Behind') ?? 0);
  });

  it('hovers when there is nowhere to land and nowhere to jump', () => {
    const choice = chooseRoam({ x: 0, y: 0, facingDeg: 0, jumps: 0 }, world([], []), Math.random);
    expect(choice.kind).toBe('hover');
  });

  it('skips uninhabited planets', () => {
    const w = world([], [planet('Rock', false)]);
    const choice = chooseRoam({ x: 0, y: 0, facingDeg: 0, jumps: 0 }, w, Math.random);
    expect(choice.kind).toBe('hover');
  });
});
describe('raid fleets', () => {
  const defOf = (government: string): FleetDefinition => def({ government });
  const gov = (name: string, reputation: number): GovernmentInfo => ({
    name,
    displayName: name,
    initialPlayerReputation: reputation,
    defaultAttitude: 0,
    attitudeToward: new Map(),
    raidFleets: [],
  });
  const politicsOf = (reputations: [string, number][]) =>
    new Politics(new Map(reputations.map(([name, rep]) => [name, gov(name, rep)])));
  const defs = new Map([
    ['pirate raid', defOf('Pirate')],
    ['merchant raid', defOf('Merchant')],
  ]);

  it('a system\'s own raid lines override its government\'s', () => {
    const governments = new Map<string, GovernmentInfo>([['Republic', {
      ...gov('Republic', 0),
      raidFleets: [{ name: 'merchant raid', minAttraction: 2, maxAttraction: 0 }],
    }]]);
    expect(raidFleetsFor([], governments, 'Republic')).toHaveLength(1);
    expect(raidFleetsFor(
      [{ name: 'pirate raid', minAttraction: 8, maxAttraction: 0 }],
      governments,
      'Republic',
    )).toEqual([{ name: 'pirate raid', minAttraction: 8, maxAttraction: 0 }]);
    expect(raidFleetsFor([], governments, 'Unknown')).toHaveLength(0);
  });

  it('only a government the player is enemy of raids, and only inside its attraction band', () => {
    const p = politicsOf([[PLAYER_GOVERNMENT, 0], ['Pirate', -10], ['Merchant', 0]]);
    // A bare `raid "pirate raid"` line: the reference's defaults — min 2,
    // max 0, no ceiling (RaidFleet.cpp:46-47; PlayerInfo.cpp:1569).
    const raid = { name: 'pirate raid', minAttraction: 2, maxAttraction: 0 };
    // Pirate reputation -10: the player is its enemy.
    // Below the floor the port returns the negative scaled value (no
    // clamp — REQ-0003.4's clamp equivalence); at the floor it is 0. The
    // callers skip non-positive results (Traffic.ts:734-735).
    expect(raidAttraction(p, raid, defs, 1)).toBeCloseTo(-0.005, 6);
    expect(raidAttraction(p, raid, defs, 2)).toBe(0);
    expect(raidAttraction(p, raid, defs, 5)).toBeCloseTo(0.015, 6);
    // Above a positive maximum: no raid (PlayerInfo.cpp:1569-1570).
    const capped = { name: 'pirate raid', minAttraction: 0, maxAttraction: 2 };
    expect(raidAttraction(p, capped, defs, 1.5)).toBeCloseTo(0.0075, 6);
    expect(raidAttraction(p, capped, defs, 5)).toBe(0);
    // A government the player is not enemy of never raids.
    expect(raidAttraction(p, { ...raid, name: 'merchant raid' }, defs, 5)).toBe(0);
  });
});

// --- wave 2: the entry-option guards, the placement and seeded-roll guards,
// and the roam choice's weighting (the reference's Fleet::Enter rules and
// AI.cpp:2102-2186). ---

describe('entry options and guards (wave 2)', () => {
  const catalog = new Map<string, Ship>([
    ['Hyper', ship('Hyper', { hyperdrive: 1 })],
    ['Plain', ship('Plain', {})],
    ['Shuttle', ship('Shuttle', { hyperdrive: 1 })],
  ]);
  const noOutfits = new Map<string, Outfit>();
  const gov = (name: string, attitudes: Record<string, number> = {}): GovernmentInfo => ({
    name,
    displayName: name,
    initialPlayerReputation: 0,
    defaultAttitude: 0,
    attitudeToward: new Map(Object.entries(attitudes)),
    raidFleets: [],
  });
  // Republic and Pirate are enemies; Merchant is neutral to everyone.
  const warring = new Politics(new Map([
    ['Republic', gov('Republic', { Pirate: -1 })],
    ['Pirate', gov('Pirate', { Republic: -1 })],
  ]));
  const hyperFleet = (government: string) =>
    new Map([['x', def({ government, variants: [{ weight: 1, ships: [{ name: 'Hyper', count: 1 }] }] })]]);
  const planetAt = (name: string, government: string, inhabited = true) => ({
    name,
    x: 100,
    y: 0,
    radius: 50,
    inhabited,
    government,
  });
  const withPolitics = (
    links: FleetLinkDir[],
    planets: ReturnType<typeof planetAt>[],
    systemGovernment: string,
  ): FleetWorld => ({
    links,
    planets,
    center: { x: 0, y: 0 },
    minFleetPeriod: 600,
    politics: warring,
    governments: null,
    systemGovernment,
  });

  it('weights a not-welcome, non-enemy neighbour eight times', () => {
    // Fleet government Pirate in a Republic system: not welcome; Republic is
    // its enemy (pushed once), Merchant and a governmentless link are not
    // (eight times each — the port's reading of the reference's entry roll).
    // linkVector = [EnemyAlly, Neutral x8, Nameless x8] = 17 entries; the
    // choice at rand 0.25 is slot 4 — Neutral — where the unweighted roll
    // (2 entries) would give slot 0, EnemyAlly.
    const links: FleetLinkDir[] = [
      { name: 'EnemyAlly', dx: 1, dy: 0, government: 'Republic' },
      { name: 'Neutral', dx: -1, dy: 0, government: 'Merchant' },
      { name: 'Nameless', dx: 0, dy: 1, government: '' },
    ];
    const w = withPolitics(links, [], 'Republic');
    const intent = enterIntent({ name: 'x', period: 1 }, hyperFleet('Pirate'), catalog, noOutfits, w, () => 0.25);
    expect(intent?.mode).toBe('jump');
    expect(intent?.source).toBe('Neutral');
  });

  it('a welcome system pushes every link once, even against an enemy neighbour', () => {
    // Fleet government Republic in a Republic system: welcome — the Pirate
    // neighbour is an enemy, yet pushed once, not eight times. Without the
    // welcome arm the roll would weight Merchant eight times and slot 0 of
    // the unweighted roll... at rand 0.25 the real code gives slot 0
    // (PirateHub); the mis-weighted code gives slot 2 (Mkt).
    const links: FleetLinkDir[] = [
      { name: 'PirateHub', dx: 1, dy: 0, government: 'Pirate' },
      { name: 'Mkt', dx: -1, dy: 0, government: 'Merchant' },
    ];
    const w = withPolitics(links, [], 'Republic');
    const intent = enterIntent({ name: 'x', period: 1 }, hyperFleet('Republic'), catalog, noOutfits, w, () => 0.25);
    expect(intent?.mode).toBe('jump');
    expect(intent?.source).toBe('PirateHub');
  });

  it('excludes enemy and uninhabited planets from takeoff', () => {
    // Fleet government Pirate, system Republic (not welcome), no links:
    // takeoff only from inhabited planets that are not the fleet's enemy.
    const planets = [
      planetAt('Here', 'Republic'),        // the system government: enemy — out
      planetAt('Foreign', 'Merchant'),     // neutral — in
      planetAt('Rock', 'Republic', false), // uninhabited — out
    ];
    const w = withPolitics([], planets, 'Republic');
    const intent = enterIntent({ name: 'x', period: 1 }, hyperFleet('Pirate'), catalog, noOutfits, w, () => 0);
    expect(intent?.mode).toBe('takeoff');
    expect(intent?.planet?.name).toBe('Foreign');
  });

  it('a fleet with no drive takes off from a friendly planet when the entry rolled a jump', () => {
    // The only link is an enemy neighbour (pushed once), the roll picks it —
    // but a Plain hull cannot jump: the fallback takes off from an inhabited
    // non-enemy planet (the enemy-government hub planet stays out).
    const links: FleetLinkDir[] = [
      { name: 'EnemyAlly', dx: 1, dy: 0, government: 'Republic' },
    ];
    const planets = [
      planetAt('Home', 'Merchant'),
      planetAt('Hub', 'Republic'),
    ];
    const w = withPolitics(links, planets, 'Republic');
    const plain = new Map([['x', def({ variants: [{ weight: 1, ships: [{ name: 'Plain', count: 1 }] }] })]]);
    const intent = enterIntent({ name: 'x', period: 1 }, plain, catalog, noOutfits, w, () => 0);
    expect(intent?.mode).toBe('takeoff');
    expect(intent?.planet?.name).toBe('Home');
  });

  it('spawns nothing when the variant hull list is empty', () => {
    const empty = new Map([['x', def({ variants: [{ weight: 1, ships: [] }] })]]);
    expect(enterIntent({ name: 'x', period: 1 }, empty, catalog, noOutfits, world(), () => 0.5)).toBeNull();
  });

  it('places around no planet when none is inhabited', () => {
    const intent = placeIntent(def(), catalog, world([], [planetAt('Rock', 'Republic', false)]), () => 0.5);
    expect(intent?.mode).toBe('place');
    expect(intent?.planet).toBeNull();
  });

  it('rollSeededFleets skips events whose definition is missing or unusable', () => {
    const cat = new Map([['Shuttle', ship('Shuttle')]]);
    // A missing definition would crash placeIntent without the guard.
    expect(rollSeededFleets([{ name: 'nope', period: 1 }], new Map(), cat, world(), () => 0.5)).toHaveLength(0);
    const noGov = new Map([['x', def({ government: '' })]]);
    expect(rollSeededFleets([{ name: 'x', period: 1 }], noGov, cat, world(), () => 0.5)).toHaveLength(0);
    const noVariants = new Map([['x', def({ variants: [] })]]);
    expect(rollSeededFleets([{ name: 'x', period: 1 }], noVariants, cat, world(), () => 0.5)).toHaveLength(0);
  });
});

describe('chooseRoam weighting (AI.cpp:2102-2186 — wave 2)', () => {
  const planetAt = (name: string) => ({
    name,
    x: 100,
    y: 0,
    radius: 50,
    inhabited: true,
    government: 'Republic',
  });

  it('hovers when there is nowhere to land and nowhere to jump', () => {
    const choice = chooseRoam({ x: 0, y: 0, facingDeg: 0, jumps: 0 }, world([], []), () => 0.5);
    expect(choice).toEqual({ kind: 'hover' });
  });

  it('weighs the direction the ship faces (AI.cpp:2129)', () => {
    const links: FleetLinkDir[] = [
      { name: 'East', dx: 1, dy: 0, government: '' },
      { name: 'North', dx: 0, dy: -1, government: '' },
    ];
    const w = world(links, []);
    // Facing 0 (north): East weighs 11, North 21 — the choice at rand 0.5 is
    // slot 16 of 32, North. Facing 180 (south): East 11, North 1 — slot 6 of
    // 12, East.
    expect(chooseRoam({ x: 0, y: 0, facingDeg: 0, jumps: 1 }, w, () => 0.5))
      .toEqual({ kind: 'system', name: 'North' });
    expect(chooseRoam({ x: 0, y: 0, facingDeg: 180, jumps: 1 }, w, () => 0.5))
      .toEqual({ kind: 'system', name: 'East' });
    // The choice landing exactly on the first weight's edge: 11 of 32 — the
    // loop must continue (choice >= 0) to North, not stop at East.
    expect(chooseRoam({ x: 0, y: 0, facingDeg: 0, jumps: 1 }, w, () => 11 / 32))
      .toEqual({ kind: 'system', name: 'North' });
  });

  it('picks a landing planet by weight, the division capping the index', () => {
    const planets = [planetAt('West'), planetAt('East')];
    const w = world([], planets);
    // jumps 1: planet weight 41, no links — total 82. rand 0.1 gives choice
    // 8: 8/41 floors to West (a ceiling would say East); rand 0.5 gives
    // choice 41: 41/41 is East (a multiplication would overshoot to East as
    // well, but the 8/41 case already pins the division).
    expect(chooseRoam({ x: 0, y: 0, facingDeg: 0, jumps: 1 }, w, () => 0.1))
      .toEqual({ kind: 'planet', planet: planets[0] });
    expect(chooseRoam({ x: 0, y: 0, facingDeg: 0, jumps: 1 }, w, () => 20 / 82))
      .toEqual({ kind: 'planet', planet: planets[0] });
    expect(chooseRoam({ x: 0, y: 0, facingDeg: 0, jumps: 1 }, w, () => 0.5))
      .toEqual({ kind: 'planet', planet: planets[1] });
  });
});

// --- wave 3: the guard and weighting fix seeds (every survivor of the
// wave-2 run triaged: fix seeds here, recorded equivalents in the
// feedback-log). ---

describe('wave 3 guard and weighting seeds', () => {
  const catalog = new Map<string, Ship>([
    ['Hyper', ship('Hyper', { hyperdrive: 1 })],
    ['Plain', ship('Plain', {})],
    ['Shuttle', ship('Shuttle', { hyperdrive: 1 })],
  ]);
  const noOutfits = new Map<string, Outfit>();
  const gov = (name: string, attitudes: Record<string, number> = {}, playerReputation = 0): GovernmentInfo => ({
    name,
    displayName: name,
    initialPlayerReputation: playerReputation,
    defaultAttitude: 0,
    attitudeToward: new Map(Object.entries(attitudes)),
    raidFleets: [],
  });
  const warring = new Politics(new Map([
    ['Republic', gov('Republic', { Pirate: -1 })],
    ['Pirate', gov('Pirate', { Republic: -1 })],
  ]));
  const planetAt = (name: string, government: string, inhabited = true) => ({
    name,
    x: 100,
    y: 0,
    radius: 50,
    inhabited,
    government,
  });
  const withPolitics = (
    links: FleetLinkDir[],
    planets: ReturnType<typeof planetAt>[],
    systemGovernment: string,
  ): FleetWorld => ({
    links,
    planets,
    center: { x: 0, y: 0 },
    minFleetPeriod: 600,
    politics: warring,
    governments: null,
    systemGovernment,
  });
  const fleetOf = (government: string, hull = 'Hyper') =>
    new Map([['x', def({ government, variants: [{ weight: 1, ships: [{ name: hull, count: 1 }] }] })]]);

  it('picks the variant a weight-boundary roll lands on (Fleets.ts:188-192)', () => {
    // Two variants of weight 1: rand 0.5 gives choice 1 — exactly the first
    // variant's edge. choice < 0 (strict) moves on: the second variant wins.
    const two = def({
      variants: [
        { weight: 1, ships: [{ name: 'Hyper', count: 1 }] },
        { weight: 1, ships: [{ name: 'Plain', count: 1 }] },
      ],
    });
    expect(pickVariant(two, () => 0.5)).toEqual([{ name: 'Plain', count: 1 }]);
    // A zero-weight variant leaves the roll never negative — the fallback
    // returns the last variant's ships (the defensive tail, Fleets.ts:192).
    const zero = def({ variants: [{ weight: 0, ships: [{ name: 'Shuttle', count: 1 }] }] });
    expect(pickVariant(zero, () => 0.5)).toEqual([{ name: 'Shuttle', count: 1 }]);
  });

  it('a governmentless world never touches politics (Fleets.ts:273-275)', () => {
    // politics null: the neighbour-enemy guard is false without evaluating
    // isEnemy (a null politics would throw); the system welcomes the fleet.
    const links: FleetLinkDir[] = [{ name: 'There', dx: 1, dy: 0, government: 'Republic' }];
    const w: FleetWorld = {
      links,
      planets: [],
      center: { x: 0, y: 0 },
      minFleetPeriod: 600,
      politics: null,
      governments: null,
      systemGovernment: '',
    };
    const intent = enterIntent({ name: 'x', period: 1 }, fleetOf('Pirate'), catalog, noOutfits, w, () => 0);
    expect(intent?.mode).toBe('jump');
    expect(intent?.source).toBe('There');
  });

  it('the eight-fold weight counts exactly eight (Fleets.ts:276-277)', () => {
    // linkVector = [EnemyAlly(1), Neutral(8), Nameless(8)] = 17 slots.
    const links: FleetLinkDir[] = [
      { name: 'EnemyAlly', dx: 1, dy: 0, government: 'Republic' },
      { name: 'Neutral', dx: -1, dy: 0, government: 'Merchant' },
      { name: 'Nameless', dx: 0, dy: 1, government: '' },
    ];
    const w = withPolitics(links, [], 'Republic');
    const d = fleetOf('Pirate');
    // slot 4 of 17 (rand 0.25) and slot 8 of 17 (rand 0.5): both Neutral.
    // A nine-fold weighting would put slot 9 (Nameless) at rand 0.5; a
    // guard-false link treated as an enemy (one copy) would put slot 0
    // (EnemyAlly) at rand 0.08. At rand 0.055 the real 17-slot vector
    // still gives slot 0 (EnemyAlly) where a 19-slot one gives slot 1.
    expect(enterIntent({ name: 'x', period: 1 }, d, catalog, noOutfits, w, () => 0.25)?.source).toBe('Neutral');
    expect(enterIntent({ name: 'x', period: 1 }, d, catalog, noOutfits, w, () => 0.08)?.source).toBe('Neutral');
    expect(enterIntent({ name: 'x', period: 1 }, d, catalog, noOutfits, w, () => 0.5)?.source).toBe('Neutral');
    expect(enterIntent({ name: 'x', period: 1 }, d, catalog, noOutfits, w, () => 0.055)?.source).toBe('EnemyAlly');
  });

  it('a world with no entry options spawns nothing (Fleets.ts:285, :312)', () => {
    // Surveillance (never takes off) + no links + no planets: zero options.
    const d = new Map([['x', def({ personality: ['surveillance'] })]]);
    expect(enterIntent({ name: 'x', period: 1 }, d, catalog, noOutfits, world([], []), () => 0)).toBeNull();
  });

  it('the jump fallback filters enemy, uninhabited and governmentless planets (Fleets.ts:316-317)', () => {
    // Planet order matters: the first planet is the one a broken filter
    // would pick. Hub is the system government (enemy of the fleet's),
    // Rock is uninhabited, Home is neutral — only Home survives.
    const links: FleetLinkDir[] = [{ name: 'EnemyAlly', dx: 1, dy: 0, government: 'Republic' }];
    const planets = [
      planetAt('Hub', 'Republic'),
      planetAt('Rock', '', false),
      planetAt('Home', 'Merchant'),
    ];
    const w = withPolitics(links, planets, 'Republic');
    const plain = new Map([['x', def({ government: 'Pirate', variants: [{ weight: 1, ships: [{ name: 'Plain', count: 1 }] }] })]]);
    const intent = enterIntent({ name: 'x', period: 1 }, plain, catalog, noOutfits, w, () => 0);
    expect(intent?.mode).toBe('takeoff');
    expect(intent?.planet?.name).toBe('Home');
  });

  it('the jump fallback with no friendly planet spawns nothing (Fleets.ts:319)', () => {
    const links: FleetLinkDir[] = [{ name: 'EnemyAlly', dx: 1, dy: 0, government: 'Republic' }];
    const w = withPolitics(links, [planetAt('Hub', 'Republic')], 'Republic');
    const plain = new Map([['x', def({ government: 'Pirate', variants: [{ weight: 1, ships: [{ name: 'Plain', count: 1 }] }] })]]);
    expect(enterIntent({ name: 'x', period: 1 }, plain, catalog, noOutfits, w, () => 0)).toBeNull();
  });

  it('the fallback index is floor(rand * count), never scaled (Fleets.ts:324)', () => {
    // Three enemy-neighbour links (one copy each) + two neutral planets:
    // options 5, rand 0.5 rolls the jump (slot 2 of 3); the fallback then
    // picks slot 1 of 2 — the second planet. A *count or /count mutation
    // lands outside the array.
    const links: FleetLinkDir[] = [
      { name: 'A', dx: 1, dy: 0, government: 'Republic' },
      { name: 'B', dx: -1, dy: 0, government: 'Republic' },
      { name: 'C', dx: 0, dy: 1, government: 'Republic' },
    ];
    const w = withPolitics(links, [planetAt('Home', 'Merchant'), planetAt('Safe', 'Merchant')], 'Republic');
    const plain = new Map([['x', def({ variants: [{ weight: 1, ships: [{ name: 'Plain', count: 1 }] }] })]]);
    const intent = enterIntent({ name: 'x', period: 1 }, plain, catalog, noOutfits, w, () => 0.5);
    expect(intent?.mode).toBe('takeoff');
    expect(intent?.planet?.name).toBe('Safe');
  });

  it('placeIntent refuses unusable definitions (Fleets.ts:342-344)', () => {
    expect(placeIntent(def({ variants: [] }), catalog, world(), () => 0.5)).toBeNull();
    const ghost = def({ variants: [{ weight: 1, ships: [{ name: 'Ghost', count: 1 }] }] });
    expect(placeIntent(ghost, catalog, world(), () => 0.5)).toBeNull();
  });

  it('placeIntent picks among the inhabited planets, index floor(rand * count) (Fleets.ts:345-347)', () => {
    const planets = [planetAt('West', 'Republic'), planetAt('East', 'Republic')];
    const intent = placeIntent(def(), catalog, world([], planets), () => 0.5);
    expect(intent?.mode).toBe('place');
    expect(intent?.planet?.name).toBe('East');
  });

  it('the seeded roll fires at exactly 60/period, not above (Fleets.ts:368)', () => {
    // period 120, rand 0.5: floor(60) — the reference fires on < 60, so a
    // 60 does not fire.
    const defs = new Map([['x', def()]]);
    const cat = new Map([['Shuttle', ship('Shuttle')]]);
    expect(rollSeededFleets([{ name: 'x', period: 120 }], defs, cat, world(), () => 0.5)).toHaveLength(0);
    // A variant with an empty hull list places nothing either (the
    // placeIntent guard, not the seeded-roll guard).
    const empty = new Map([['x', def({ variants: [{ weight: 1, ships: [] }] })]]);
    expect(rollSeededFleets([{ name: 'x', period: 1 }], empty, cat, world(), () => 0.5)).toHaveLength(0);
  });

  it('raidFleetsFor tolerates a missing government table (Fleets.ts:384)', () => {
    expect(raidFleetsFor([], null, 'Republic')).toEqual([]);
  });

  it('raidAttraction refuses an unknown fleet and a non-enemy government (Fleets.ts:403-404)', () => {
    const pirateHatesPlayer = new Politics(new Map([['Pirate', gov('Pirate', {}, -10)]]));
    const defs = new Map([['x', def({ government: 'Pirate' })]]);
    const raid = { name: 'missing', minAttraction: 0, maxAttraction: 0 };
    expect(raidAttraction(pirateHatesPlayer, raid, defs, 10)).toBe(0);
    const friendly = new Politics(new Map([['Merchant', gov('Merchant')]]));
    expect(raidAttraction(friendly, { name: 'x', minAttraction: 0, maxAttraction: 0 }, defs, 10)).toBe(0);
  });

  it('raidAttraction: attraction equal to the maximum is not blocked (Fleets.ts:405)', () => {
    // The reference blocks above a positive maximum (PlayerInfo.cpp:1569-
    // 1572) — equal is not above.
    const pirateHatesPlayer = new Politics(new Map([['Pirate', gov('Pirate', {}, -10)]]));
    const defs = new Map([['x', def({ government: 'Pirate' })]]);
    expect(raidAttraction(pirateHatesPlayer, { name: 'x', minAttraction: 0, maxAttraction: 5 }, defs, 5))
      .toBe(0.005 * 5);
  });

  it('the strength cap ignores a governmentless ship (Fleets.ts:436)', () => {
    const cap = fleetStrengthCap(
      [{ government: '', cost: 10, disabled: false }],
      new Map([['', 5]]),
      warring,
    );
    expect(cap?.enemy.size).toBe(0);
    expect(cap?.ally.size).toBe(0);
  });

  it('an ally is counted once however many enemies it holds (Fleets.ts:458-463)', () => {
    // Republic's enemies: Pirate and X. Both hold Z as an enemy — Z counts
    // once in Republic's ally sum (AI.cpp:5219-5224).
    const four = new Politics(new Map([
      ['Republic', gov('Republic', { Pirate: -1, X: -1 })],
      ['Pirate', gov('Pirate', { Republic: -1, Z: -1 })],
      ['X', gov('X', { Republic: -1, Z: -1 })],
      ['Z', gov('Z', { Pirate: -1, X: -1 })],
    ]));
    const ships = [
      { government: 'Republic', cost: 100, disabled: false },
      { government: 'Pirate', cost: 50, disabled: false },
      { government: 'X', cost: 30, disabled: false },
      { government: 'Z', cost: 10, disabled: false },
    ];
    const cap = fleetStrengthCap(ships, null, four)!;
    expect([...cap.enemy].sort()).toEqual([['Pirate', 110], ['Republic', 80], ['X', 110], ['Z', 80]].sort());
    expect([...cap.ally].sort()).toEqual([['Pirate', 80], ['Republic', 110], ['X', 80], ['Z', 110]].sort());
  });

  it('the arrival roll with a cap tolerates an event whose fleet is unknown (Fleets.ts:496)', () => {
    const cap = {
      enemy: new Map([['Republic', 10]]),
      ally: new Map([['Republic', 0]]),
    };
    expect(rollArrivalFleets([{ name: 'missing', period: 1 }], new Map(), catalog, noOutfits, world(), () => 0, cap))
      .toHaveLength(0);
  });

  it('the arrival cap blocks strictly above twice the enemy strength (Fleets.ts:498)', () => {
    // Allies exactly twice the enemy strength do NOT block (the reference
    // reads "far outnumber", Engine.cpp:2062-2068).
    const cap = {
      enemy: new Map([['Republic', 10]]),
      ally: new Map([['Republic', 20]]),
    };
    const intents = rollArrivalFleets([{ name: 'x', period: 1 }], fleetOf('Republic'), catalog, noOutfits, world(), () => 0, cap);
    expect(intents).toHaveLength(1);
  });

  it('the roam planet weight divides by the jump budget (Fleets.ts:515)', () => {
    // jumps 3: planet weight 1 + 40/3. One link (weight 11) + two landing
    // planets: total 11 + 28.67; rand 0.6 rolls choice 23 — past the link,
    // 12 into the planets: 12/14.33 floors to the first planet. A 40*jumps
    // or a constant weight lands elsewhere.
    const links: FleetLinkDir[] = [{ name: 'East', dx: 1, dy: 0, government: '' }];
    const w = world(links, [planetAt('West', 'Republic'), planetAt('EastLanding', 'Republic')]);
    const choice = chooseRoam({ x: 0, y: 0, facingDeg: 0, jumps: 3 }, w, () => 0.6);
    expect(choice).toEqual({ kind: 'planet', planet: { name: 'West', x: 100, y: 0, radius: 50, inhabited: true, government: 'Republic' } });
  });

  it('the weighted loop stops when the choice goes negative, not at the index bound (Fleets.ts:542-543)', () => {
    // Three links weighing 21, 11, 5 (total 37): choice 25 stops inside the
    // second weight (25-21=4, then 4-11<0) — the second link. An additive
    // accumulation would run to the index bound and pick the third.
    const links: FleetLinkDir[] = [
      { name: 'A', dx: 0, dy: -1, government: '' },
      { name: 'B', dx: 1, dy: 0, government: '' },
      { name: 'C', dx: 0, dy: 0.6, government: '' },
    ];
    const w = world(links, []);
    expect(chooseRoam({ x: 0, y: 0, facingDeg: 0, jumps: 1 }, w, () => 25 / 37))
      .toEqual({ kind: 'system', name: 'B' });
  });

  it('the planet branch subtracts the system total before indexing (Fleets.ts:547)', () => {
    // One link (weight 11) + two landing planets (weight 41 each): total
    // 93; rand 0.5 rolls choice 46 — past the link, 35 into the planets:
    // 35/41 floors to the first. An additive or multiplicative remainder
    // lands on the second.
    const links: FleetLinkDir[] = [{ name: 'East', dx: 1, dy: 0, government: '' }];
    const w = world(links, [planetAt('West', 'Republic'), planetAt('EastLanding', 'Republic')]);
    const choice = chooseRoam({ x: 0, y: 0, facingDeg: 0, jumps: 1 }, w, () => 0.5);
    expect(choice).toEqual({ kind: 'planet', planet: { name: 'West', x: 100, y: 0, radius: 50, inhabited: true, government: 'Republic' } });
  });
});

describe('wave 3b: resolveNpcFleetHulls without a sink', () => {
  it('unknown fleets and invalid models skip silently when onWarn is absent', () => {
    // The OptionalChaining guards (Fleets.ts:233, :241): a conversion
    // without a sink must not throw on either warning path.
    expect(() => resolveNpcFleetHulls(
      [
        { name: 'unknown', count: 1, custom: null },
        { name: 'x', count: 2, custom: null },
      ],
      new Map([['x', def({ variants: [{ weight: 1, ships: [{ name: 'Ghost', count: 1 }] }] })]]),
      () => false,
      () => 0.5,
    )).not.toThrow();
  });
});
