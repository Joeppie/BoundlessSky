// The Eden test scenario, the cheats flag and the Eden wormhole (SPEC-0046),
// plus the scenario's test upgrades (SPEC-0047: 1B credits, every license
// granted at start). Headless: the real data files are read from the served
// tree and parsed with the loaders' pure functions (the Eden.test.ts
// pattern); the loader hooks ride a mocked fetch layer.

import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import { parseMinables, parseHarvestOutfits } from '../data/MinablesData.ts';
import { ConditionsStore } from './ConditionsStore.ts';
import { PlayerInfo, licenseRoot } from './PlayerInfo.ts';
import { parseOutfit, type Outfit } from './Outfit.ts';
import { StartConditions } from './StartConditions.ts';
import { cheatMenuAllowed } from './Cheats.ts';
import { isDebugCheatsEnabled, setDebugCheatsEnabled } from './DebugCheats.ts';
import {
  EDEN_PLANET_DISTANCE,
  EDEN_PLANET_NAME,
  EDEN_RING_BASE_RADIUS,
  EDEN_SYSTEM_NAME,
  EDEN_TEST_CREDITS,
  EDEN_TEST_DESCRIPTION,
  EDEN_TEST_DISPLAY_NAME,
  EDEN_TEST_IDENTIFIER,
  EDEN_WORMHOLE_DESTINATION,
  EDEN_WORMHOLE_DISTANCE,
  EDEN_WORMHOLE_NAME,
  EDEN_WORMHOLE_OFFSET,
  EDEN_WORMHOLE_SPRITE,
  buildEdenSystem,
  buildEdenTestScenario,
  buildEdenTestStartNode,
  buildEdenWormholePlanet,
  edenLicenseRoots,
  isEdenTestScenario,
} from './Eden.ts';

const DATA = 'endless-sky/data';
const read = (path: string): string => readFileSync(`${DATA}/${path}`, 'utf8');
const readDataFile = (url: string): string => read(url.replace(/^data\//, ''));

const harvestRoot = parseData(read('harvesting.txt'));
const minables = parseMinables(harvestRoot);
const outfits = parseHarvestOutfits(harvestRoot);

// The outfit catalog the outfitter loader reads (the four files), parsed
// headless with the pure parser — the scenario fixture and the grant test run
// over the real data (the ShipyardData ship-file pattern).
const OUTFIT_FILES = ['human/outfits.txt', 'human/weapons.txt', 'human/engines.txt', 'human/power.txt'];
const catalog = new Map<string, Outfit>();
for (const file of OUTFIT_FILES) {
  for (const node of parseData(read(file)).children) {
    if (node.tokenOr(0) !== 'outfit') continue;
    const outfit = parseOutfit(node);
    if (outfit.name) catalog.set(outfit.name, outfit);
  }
}

// The flag is session state (SPEC-0046 Interpretations) — every test that
// flips it restores it, so the module-level fixtures above (built with the
// flag off) never see a leak.
afterEach(() => {
  setDebugCheatsEnabled(false);
});

describe('the Eden test scenario (REQ-0046.1, REQ-0047)', () => {
  const start = buildEdenTestScenario(new ConditionsStore(), new ConditionsStore(), catalog);

  it('starts in Eden on Eden Prime with the test credits', () => {
    expect(start.getSystemName()).toBe(EDEN_SYSTEM_NAME);
    expect(start.getPlanetName()).toBe(EDEN_PLANET_NAME);
    expect(start.core.getAccounts().credits).toBe(EDEN_TEST_CREDITS);
    // SPEC-0047: 1B credits — "that way its all testable".
    expect(EDEN_TEST_CREDITS).toBe(1_000_000_000);
  });

  it('is unlocked and visible like a file scenario', () => {
    expect(start.visible()).toBe(true);
    expect(start.isUnlocked()).toBe(true);
    expect(start.getIdentifier()).toBe(EDEN_TEST_IDENTIFIER);
  });

  it('is clearly labelled a test and says what it carries', () => {
    expect(start.getDisplayName()).toBe(EDEN_TEST_DISPLAY_NAME);
    expect(start.getDisplayName().toLowerCase()).toContain('test');
    const description = start.getDescription();
    expect(description).toContain('debug test');
    expect(description).toContain('not a game scenario');
    // SPEC-0047 REQ-0047.4: the text says what the scenario now carries.
    expect(description).toContain('1,000,000,000 credits');
    expect(description).toContain('every license');
    expect(description).toContain('outfitter');
    expect(description).toContain('shipyard');
    expect(EDEN_TEST_DESCRIPTION).toContain('1,000,000,000 credits');
  });

  it('the start node parses through StartConditions.load like the file scenarios', () => {
    // The synthetic node the scenario builder feeds the loader.
    const node = buildEdenTestStartNode(edenLicenseRoots(catalog));
    expect(node.tokenOr(0)).toBe('start');
    expect(node.tokenOr(1)).toBe(EDEN_TEST_IDENTIFIER);
    // The starts.txt oracle: the first scenario loads through the same class.
    const startsRoot = parseData(read('starts.txt'));
    const fileStart = StartConditions.load(
      startsRoot.children.find(n => n.tokenOr(0) === 'start')!,
      new ConditionsStore(),
      new ConditionsStore(),
    );
    expect(isEdenTestScenario(fileStart)).toBe(false);
    expect(isEdenTestScenario(start)).toBe(true);
  });
});

describe('the scenario grants every license at start (REQ-0047.2)', () => {
  const roots = edenLicenseRoots(catalog);
  const start = buildEdenTestScenario(new ConditionsStore(), new ConditionsStore(), catalog);

  it('enumerates exactly the catalog\'s " License"-suffixed outfits', () => {
    // The enumeration is the catalog's, not a list: every outfit the
    // reference's IsLicense rule reads as a license, no others.
    const expected = [...catalog.values()]
      .filter(o => licenseRoot(o.name) !== null)
      .map(o => licenseRoot(o.name)!);
    expect(roots).toEqual(expected);
    expect(roots.length).toBeGreaterThan(0);
    // The pin's seven human licenses, spot-checked.
    for (const root of [
      "Pilot's", 'Navy', 'Navy Auxiliary', 'Navy Cruiser', 'Navy Carrier',
      'Militia', 'City-Ship',
    ]) {
      expect(roots).toContain(root);
    }
  });

  it('carries one assignment per license and nothing else', () => {
    const node = buildEdenTestStartNode(roots);
    const sets = node.children.filter(c => c.tokenOr(0) === 'set');
    expect(sets).toHaveLength(roots.length);
    expect(start.conditions.assignments).toHaveLength(roots.length);
    for (const root of roots) {
      expect(
        start.conditions.assignments.some(
          a => a.condition === `license: ${root}` && a.op === 'ASSIGN',
        ),
      ).toBe(true);
    }
  });

  it('applies through the condition assignments to a fresh player', () => {
    // PlayerInfo.new applies start.conditions (PlayerInfo.ts:420-421) — the
    // same line the scenario start runs; every license reads as held and no
    // other condition is set.
    const player = new PlayerInfo();
    player.registerDerivedConditions();
    start.conditions.apply(player.conditions);
    for (const root of roots) expect(player.hasLicense(root)).toBe(true);
    expect(player.conditions.has('license: Not a License')).toBe(false);
  });
});

describe('the cheats flag gates the Eden wormhole (REQ-0046.4)', () => {
  it('carries no wormhole while the flag is off', () => {
    setDebugCheatsEnabled(false);
    const system = buildEdenSystem(minables, outfits);
    expect(system.planets).toHaveLength(1);
    expect(system.planets.some(p => p.wormhole)).toBe(false);
  });

  it('carries the wormhole while the flag is on', () => {
    setDebugCheatsEnabled(true);
    const system = buildEdenSystem(minables, outfits);
    expect(system.planets).toHaveLength(2);
    const wormhole = system.planets.find(p => p.wormhole)!;
    expect(wormhole).toBeDefined();
    expect(wormhole.name).toBe(EDEN_WORMHOLE_NAME);
    expect(wormhole.sprite).toBe('planet/wormhole-red');
    expect(EDEN_WORMHOLE_SPRITE).toBe('planet/wormhole-red');
    expect(wormhole.wormhole!.destination).toBe(EDEN_WORMHOLE_DESTINATION);
  });

  it('places the wormhole near the planet/star, clear of the rings', () => {
    const wormhole = buildEdenWormholePlanet(EDEN_WORMHOLE_DESTINATION);
    // Between the planet (800) and the first mineral ring (1500) — and on the
    // far side of the star from the planet (offset 180).
    expect(wormhole.distance).toBe(EDEN_WORMHOLE_DISTANCE);
    expect(wormhole.distance).toBeGreaterThan(EDEN_PLANET_DISTANCE);
    expect(wormhole.distance).toBeLessThan(EDEN_RING_BASE_RADIUS);
    expect(wormhole.offset).toBe(EDEN_WORMHOLE_OFFSET);
    expect(wormhole.offset).toBe(180);
  });
});

describe('the destination pick and the Holeb injection (REQ-0046.4)', () => {
  const systemsRoot = parseData(read('map systems.txt'));

  const systemNode = (name: string) => systemsRoot.children.find(
    n => n.tokenOr(0) === 'system' && n.tokenOr(1) === name,
  )!;

  it('picks the nearest of Rutilicus\'s linked neighbours', () => {
    // The recorded interpretation: Holeb, nearest to Rutilicus by map
    // position — near New Boston, the first starter planet (starts.txt).
    const rutilicus = systemNode('Rutilicus');
    const links: string[] = [];
    for (const child of rutilicus.children) {
      if (child.tokenOr(0) === 'link') links.push(child.tokenOr(1));
    }
    expect(links).toContain(EDEN_WORMHOLE_DESTINATION);
    const pos = (name: string): { x: number; y: number } => {
      const line = systemNode(name).children.find(c => c.tokenOr(0) === 'pos')!;
      return { x: Number(line.tokenOr(1)), y: Number(line.tokenOr(2)) };
    };
    const here = pos('Rutilicus');
    const distance = (name: string): number => {
      const there = pos(name);
      return Math.hypot(there.x - here.x, there.y - here.y);
    };
    for (const link of links) {
      expect(distance(EDEN_WORMHOLE_DESTINATION)).toBeLessThanOrEqual(distance(link));
    }
  });

  it('the wormhole end links both ways', () => {
    expect(buildEdenWormholePlanet(EDEN_WORMHOLE_DESTINATION).wormhole!.destination)
      .toBe(EDEN_WORMHOLE_DESTINATION);
    expect(buildEdenWormholePlanet(EDEN_SYSTEM_NAME).wormhole!.destination).toBe(EDEN_SYSTEM_NAME);
  });
});

const { fetchMock } = vi.hoisted(() => ({ fetchMock: vi.fn() }));
vi.mock('../data/fetchText.ts', () => ({ fetchText: fetchMock }));

describe('the loader injects the destination end only while cheats is on (REQ-0046.4)', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (url: string) => readDataFile(url));
  });

  // Each test resets the module registry so the loader starts clean; the flag
  // must then be flipped through the SAME fresh instance the loader reads —
  // importing it after the same vi.resetModules() gives the shared instance.
  const fresh = async (): Promise<{
    loadSystem: typeof import('../data/SystemData.ts')['loadSystem'];
    setFlag: typeof import('./DebugCheats.ts')['setDebugCheatsEnabled'];
  }> => {
    vi.resetModules();
    const [{ loadSystem }, { setDebugCheatsEnabled: setFlag }] = await Promise.all([
      import('../data/SystemData.ts'),
      import('./DebugCheats.ts'),
    ]);
    return { loadSystem, setFlag };
  };

  it('Holeb carries no wormhole while the flag is off', async () => {
    const { loadSystem, setFlag } = await fresh();
    setFlag(false);
    const system = await loadSystem(EDEN_WORMHOLE_DESTINATION);
    expect(system.planets.some(p => p.wormhole)).toBe(false);
  });

  it('Holeb carries the Eden end while the flag is on, and the cache stays clean', async () => {
    const { loadSystem, setFlag } = await fresh();
    setFlag(true);
    const injected = await loadSystem(EDEN_WORMHOLE_DESTINATION);
    const end = injected.planets.find(p => p.wormhole)!;
    expect(end).toBeDefined();
    expect(end.name).toBe(EDEN_WORMHOLE_NAME);
    expect(end.sprite).toBe(EDEN_WORMHOLE_SPRITE);
    expect(end.wormhole!.destination).toBe(EDEN_SYSTEM_NAME);
    // The flag off again: the next load carries no wormhole — the cached
    // parsed system was never mutated by the injection (a fresh copy per call).
    setFlag(false);
    const clean = await loadSystem(EDEN_WORMHOLE_DESTINATION);
    expect(clean.planets.some(p => p.wormhole)).toBe(false);
    expect(clean.planets).toEqual(injected.planets.filter(p => !p.wormhole));
  });

  it('Eden built through the loader carries the end only while the flag is on', async () => {
    const { loadSystem, setFlag } = await fresh();
    setFlag(false);
    const off = await loadSystem(EDEN_SYSTEM_NAME);
    expect(off.planets).toHaveLength(1);
    setFlag(true);
    const on = await loadSystem(EDEN_SYSTEM_NAME);
    expect(on.planets).toHaveLength(2);
    expect(on.planets[1].wormhole!.destination).toBe(EDEN_WORMHOLE_DESTINATION);
  });
});

describe('the F2 gate and the wormhole entry record (REQ-0046.3/.5)', () => {
  it('the cheat menu is inert while the flag is off and active while on', () => {
    setDebugCheatsEnabled(false);
    expect(isDebugCheatsEnabled()).toBe(false);
    expect(cheatMenuAllowed()).toBe(false);
    setDebugCheatsEnabled(true);
    expect(cheatMenuAllowed()).toBe(true);
  });

  it('recordWormholeEntry records the WORMHOLE entry and the visited planet', () => {
    const player = new PlayerInfo();
    player.registerDerivedConditions();
    player.recordWormholeEntry(EDEN_WORMHOLE_NAME);
    expect(player.entry).toBe('wormhole');
    expect(player.visitedPlanets.has(EDEN_WORMHOLE_NAME)).toBe(true);
    // The "entered system by: " condition reads the entry (the reference's
    // playerSystemEntry, PlayerInfo.cpp:4592-4594).
    expect(player.conditions.get('entered system by: WORMHOLE')).toBe(1);
  });
});