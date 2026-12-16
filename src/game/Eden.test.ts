// Eden — the debug test system (SPEC-0045) and its test-world upgrades
// (SPEC-0047: the outfitter). Headless: the real data files are
// read from the served tree and parsed with the loaders' pure functions (the
// SystemData.test.ts pattern); the loader hooks ride a mocked fetch layer (the
// GovernmentData.test.ts pattern).

import { describe, expect, it, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import { parseMinables, parseHarvestOutfits } from '../data/MinablesData.ts';
import { buildShipCatalog, SHIP_FILES } from '../data/FleetData.ts';
import { indexUniverse, indexPlanetsToSystems } from '../data/UniverseData.ts';
import { parseStarMasses } from '../data/StarsData.ts';
import { parseOutfit, type Outfit } from './Outfit.ts';
import { ConditionsStore } from './ConditionsStore.ts';
import { buildScene } from './SystemScene.ts';
import { Date } from '../util/Date.ts';
import {
  EDEN_DEPARTURE_DISTANCE,
  EDEN_OUTFITTER_NAME,
  EDEN_PLANET_DISTANCE,
  EDEN_PLANET_LANDSCAPE,
  EDEN_PLANET_NAME,
  EDEN_PLANET_SPRITE,
  EDEN_RING_BASE_RADIUS,
  EDEN_RING_COUNT,
  EDEN_RING_ENERGY,
  EDEN_RING_STEP,
  EDEN_SHIPYARD_NAME,
  EDEN_STAR_SPRITE,
  EDEN_SYSTEM_NAME,
  buildEdenPlanet,
  buildEdenShipyardStock,
  buildEdenSystem,
  edenRings,
  isEdenOutfitter,
  isEdenPlanet,
  isEdenShipyard,
  isEdenSystem,
  loadEdenStock,
  loadEdenSystem,
} from './Eden.ts';

const DATA = 'endless-sky/data';
const read = (path: string): string => readFileSync(`${DATA}/${path}`, 'utf8');
const readDataFile = (url: string): string => read(url.replace(/^data\//, ''));

const harvestRoot = parseData(read('harvesting.txt'));
const minables = parseMinables(harvestRoot);
const outfits = parseHarvestOutfits(harvestRoot);
// The minerals: every harvest outfit with the `minable` attribute, in file
// order — the set the rings enumerate (REQ-0045.2).
const minerals = [...outfits.values()].filter(o => o.minable).map(o => o.name);
const rings = edenRings(minables, outfits);
const eden = buildEdenSystem(minables, outfits);

// The outfit catalog the outfitter loader reads (the four files), parsed
// headless with the pure parser (the ship-file pattern below).
const OUTFIT_FILES = ['human/outfits.txt', 'human/weapons.txt', 'human/engines.txt', 'human/power.txt'];
const buildOutfitCatalog = (): Map<string, Outfit> => {
  const catalog = new Map<string, Outfit>();
  for (const file of OUTFIT_FILES) {
    for (const node of parseData(read(file)).children) {
      if (node.tokenOr(0) !== 'outfit') continue;
      const outfit = parseOutfit(node);
      if (outfit.name) catalog.set(outfit.name, outfit);
    }
  }
  return catalog;
};

describe('Eden rings (the real harvesting.txt)', () => {
  it('carries one ring per mineral, each ring\'s minable dropping it', () => {
    // Every mineral has exactly one ring, in the harvest file's order.
    expect(rings.map(r => r.mineral)).toEqual(minerals);
    expect(minerals.length).toBeGreaterThan(0);
    for (const ring of rings) {
      const def = minables.get(ring.minable);
      expect(def, `ring for ${ring.mineral}: minable "${ring.minable}"`).toBeDefined();
      expect(def!.payloads.some(p => p.outfit === ring.mineral)).toBe(true);
    }
    // Each ring sits at its own radius, base + index × step.
    rings.forEach((ring, i) => {
      expect(ring.radius).toBe(EDEN_RING_BASE_RADIUS + i * EDEN_RING_STEP);
    });
    expect(new Set(rings.map(r => r.radius)).size).toBe(rings.length);
  });

  it('spots the conventional minerals and the exotic ones', () => {
    const byMineral = new Map(rings.map(r => [r.mineral, r]));
    // A conventional mineral's ring is its own minable (first file-order
    // dropper — the same-named minable comes first).
    expect(byMineral.get('Aluminum')!.minable).toBe('aluminum');
    expect(byMineral.get('Copper')!.minable).toBe('copper');
    expect(byMineral.get('Yottrite')!.minable).toBe('yottrite');
    // The exotic minerals take their first file-order dropper: the tiny water
    // droplet carries no payload, so the small droplet is Voidfish's source.
    expect(byMineral.get('Void Orchid')!.minable).toBe('plant');
    expect(byMineral.get('Voidfish')!.minable).toBe('small water droplet');
    expect(byMineral.get('Integral Wood')!.minable).toBe('integral tree a');
  });

  it('places one ring per mineral in the system, at the debug count', () => {
    // One asteroid entry per ring; the scene builder expands each entry's
    // count into instances (the test below counts those).
    expect(eden.asteroids).toHaveLength(minerals.length);
    expect(eden.asteroids.every(a => a.minable)).toBe(true);
    expect(eden.asteroids.every(a => a.ringRadius !== undefined)).toBe(true);
    expect(eden.asteroids.every(a => a.count === EDEN_RING_COUNT)).toBe(true);
    // The ring sprite and name are the minable's — the harvest layer resolves
    // the hull and payloads through the name (src/game/Harvest.ts).
    eden.asteroids.forEach((a, i) => {
      const ring = rings[i];
      expect(a.name).toBe(ring.minable);
      expect(a.sprite).toBe(minables.get(ring.minable)!.sprite);
      expect(a.ringRadius).toBe(ring.radius);
    });
  });
});

describe('Eden system shape (REQ-0045.1/.5/.6)', () => {
  it('carries one star at the center and one landable planet', () => {
    expect(eden.name).toBe(EDEN_SYSTEM_NAME);
    expect(eden.stars).toHaveLength(1);
    expect(eden.stars[0].sprite).toBe(EDEN_STAR_SPRITE);
    expect(eden.stars[0].distance).toBe(0);
    expect(eden.sprite).toBe(EDEN_STAR_SPRITE);
    expect(eden.planets).toHaveLength(1);
    expect(eden.planets[0].name).toBe(EDEN_PLANET_NAME);
    expect(eden.planets[0].sprite).toBe(EDEN_PLANET_SPRITE);
    expect(eden.planets[0].distance).toBe(EDEN_PLANET_DISTANCE);
  });

  it('carries no traffic, no raids, no links and no trade', () => {
    expect(eden.government).toBe('');
    expect(eden.fleetEvents).toEqual([]);
    expect(eden.raidFleets).toEqual([]);
    expect(eden.links).toEqual([]);
    expect(eden.trade).toEqual([]);
    expect(eden.attributes).toEqual([]);
  });

  it('carries a normal system\'s departure distance and no arrival line', () => {
    expect(eden.hyperDepartureDistance).toBe(EDEN_DEPARTURE_DISTANCE);
    expect(eden.jumpDepartureDistance).toBe(EDEN_DEPARTURE_DISTANCE);
    expect(eden.extraHyperArrivalDistance).toBeNull();
    expect(eden.explicitHabitable).toBeNull();
  });

  it('gives every ring the debug energy', () => {
    expect(eden.asteroids.every(a => a.energy === EDEN_RING_ENERGY)).toBe(true);
  });

  it('recognizes its own names and nothing else', () => {
    expect(isEdenSystem(EDEN_SYSTEM_NAME)).toBe(true);
    expect(isEdenSystem('Rutilicus')).toBe(false);
    expect(isEdenPlanet(EDEN_PLANET_NAME)).toBe(true);
    expect(isEdenPlanet('New Boston')).toBe(false);
    expect(isEdenShipyard(EDEN_SHIPYARD_NAME)).toBe(true);
    expect(isEdenShipyard('Basic Ships')).toBe(false);
    expect(isEdenOutfitter(EDEN_OUTFITTER_NAME)).toBe(true);
    expect(isEdenOutfitter('Basic Outfits')).toBe(false);
  });
});

describe('Eden planet spec (REQ-0045.3, REQ-0047.3)', () => {
  const planet = buildEdenPlanet(new ConditionsStore());

  it('is landable with a spaceport, the Eden shipyard and the Eden outfitter', () => {
    expect(planet.name).toBe(EDEN_PLANET_NAME);
    expect(planet.inhabited).toBe(true);
    expect(planet.shipyards).toEqual([EDEN_SHIPYARD_NAME]);
    expect(planet.outfitters).toEqual([EDEN_OUTFITTER_NAME]);
    expect(planet.landscape).toBe(EDEN_PLANET_LANDSCAPE);
    // A bare `spaceport` key grants every service (Port.cpp:193-198).
    expect([...planet.services].sort()).toEqual(
      ['bank', 'hire crew', 'job board', 'offers missions', 'trading'].sort(),
    );
    expect(planet.description.length).toBeGreaterThan(0);
    expect(planet.requiredReputation).toBe(0);
  });
});

describe('Eden shipyard stock (the real ship files, REQ-0045.3)', () => {
  const catalog = buildShipCatalog(SHIP_FILES.map(readDataFile));
  const stock = buildEdenShipyardStock(catalog);

  it('sells the entire catalog — count and names', () => {
    expect(stock.name).toBe(EDEN_SHIPYARD_NAME);
    expect(stock.ships).toHaveLength(catalog.size);
    expect(stock.ships.map(s => s.name)).toEqual([...catalog.keys()]);
  });

  it('covers every race with spot checks', () => {
    const names = new Set(stock.ships.map(s => s.name));
    // One model per race's ship files: human, hai, bunrodea, drak, korath,
    // quarg, pug, remnant, iije, avgi, incipias, vyrmeid, wanderer.
    for (const name of [
      'Shuttle', 'Anomalocaris', 'Kaiken', 'Archon', "Rano'erek",
      'Quarg Lindwyrm', 'Pug Zibruka', 'Starling', 'Jje', 'Koryfi',
      'Venta', 'Vyrmeid', 'Earth Shaper',
    ]) {
      expect(names.has(name), `stock missing ${name}`).toBe(true);
    }
  });
});

describe('Eden is off the chart (REQ-0045.4)', () => {
  const systemsRoot = parseData(read('map systems.txt'));

  it('never enters the universe index and no system links to it', () => {
    const universe = indexUniverse(systemsRoot);
    expect(universe.has(EDEN_SYSTEM_NAME)).toBe(false);
    expect([...universe.values()].some(e => e.links.includes(EDEN_SYSTEM_NAME))).toBe(false);
  });

  it('never enters the planet-to-system index or the planets file', () => {
    const planetSystem = indexPlanetsToSystems(systemsRoot);
    expect(planetSystem.has(EDEN_PLANET_NAME)).toBe(false);
    expect([...planetSystem.values()].includes(EDEN_SYSTEM_NAME)).toBe(false);
    const planetsRoot = parseData(read('map planets.txt'));
    expect(planetsRoot.children.some(
      n => n.tokenOr(0) === 'planet' && n.tokenOr(1) === EDEN_PLANET_NAME,
    )).toBe(false);
  });

  it('never names a shipyard or an outfitter in sales.txt', () => {
    const salesRoot = parseData(read('human/sales.txt'));
    expect(salesRoot.children.some(
      n => n.tokenOr(0) === 'shipyard' && n.tokenOr(1) === EDEN_SHIPYARD_NAME,
    )).toBe(false);
    expect(salesRoot.children.some(
      n => n.tokenOr(0) === 'outfitter' && n.tokenOr(1) === EDEN_OUTFITTER_NAME,
    )).toBe(false);
  });
});

describe('Eden in the scene (the buildScene arm, REQ-0045.2)', () => {
  const starMasses = parseStarMasses(parseData(read('stars.txt')));
  const date = new Date(16, 11, 3013);
  const scene = buildScene(eden, starMasses, date, 1337);

  it('places the star at the center, the planet, and every minable', () => {
    expect(scene.stars).toHaveLength(1);
    // The star sits at the center: distance 0 places it at the origin (the
    // coordinates are ±0 there — hypot is the honest test).
    expect(Math.hypot(scene.stars[0].x, scene.stars[0].y)).toBe(0);
    expect(scene.planets).toHaveLength(1);
    expect(scene.planets[0].planet.name).toBe(EDEN_PLANET_NAME);
    expect(scene.asteroids).toHaveLength(minerals.length * EDEN_RING_COUNT);
    expect(scene.asteroids.every(a => a.minable)).toBe(true);
  });

  it('places each ring at its own radius', () => {
    // The instances arrive ring by ring (buildScene walks the system's
    // asteroid list in order). Without the ringRadius hook every ring would
    // sit at the system belt (1500) and the outer rings' mean distance would
    // collapse toward it — the band below only holds when each ring rides
    // its own radius.
    rings.forEach((ring, i) => {
      const chunk = scene.asteroids.slice(i * EDEN_RING_COUNT, (i + 1) * EDEN_RING_COUNT);
      expect(chunk).toHaveLength(EDEN_RING_COUNT);
      const mean = chunk.reduce((sum, a) => sum + Math.hypot(a.x, a.y), 0) / chunk.length;
      expect(mean / ring.radius, `ring ${i} (${ring.mineral})`).toBeGreaterThan(0.5);
      expect(mean / ring.radius).toBeLessThan(2.5);
    });
  });
});

// --- the loader hooks (REQ-0045.1): the fetch layer mocked over the real files.

const { fetchMock } = vi.hoisted(() => ({ fetchMock: vi.fn() }));
vi.mock('../data/fetchText.ts', () => ({ fetchText: fetchMock }));

describe('the loaders resolve Eden', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (url: string) => readDataFile(url));
  });

  it('loadSystem("Eden") returns the synthetic system without the map file', async () => {
    vi.resetModules();
    const { loadSystem } = await import('../data/SystemData.ts');
    const system = await loadSystem('Eden');
    expect(system.name).toBe(EDEN_SYSTEM_NAME);
    expect(system.asteroids).toHaveLength(minerals.length);
    expect(system.asteroids.every(a => a.count === EDEN_RING_COUNT)).toBe(true);
    const urls = fetchMock.mock.calls.map(c => c[0] as string);
    expect(urls).toContain('data/harvesting.txt');
    expect(urls).not.toContain('data/map systems.txt');
  });

  it('loadPlanet("Eden Prime") returns the synthetic planet without any fetch', async () => {
    vi.resetModules();
    const { loadPlanet } = await import('../data/PlanetData.ts');
    const planet = await loadPlanet('Eden Prime', new ConditionsStore());
    expect(planet.name).toBe(EDEN_PLANET_NAME);
    expect(planet.shipyards).toEqual([EDEN_SHIPYARD_NAME]);
    expect(planet.outfitters).toEqual([EDEN_OUTFITTER_NAME]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('loadShipyards(["Eden Yards"]) sells the full catalog without sales.txt', async () => {
    vi.resetModules();
    const { loadShipyards } = await import('../data/ShipyardData.ts');
    const stock = await loadShipyards(['Eden Yards']);
    const catalog = buildShipCatalog(SHIP_FILES.map(readDataFile));
    expect(stock.name).toBe(EDEN_SHIPYARD_NAME);
    expect(stock.ships).toHaveLength(catalog.size);
    const urls = fetchMock.mock.calls.map(c => c[0] as string);
    expect(urls).not.toContain('data/human/sales.txt');
    expect(urls.every(u => SHIP_FILES.includes(u))).toBe(true);
  });

  it('loadOutfitterStock(["Eden Outfitter"]) sells the full catalog without sales.txt', async () => {
    vi.resetModules();
    const { loadOutfitterStock, loadOutfitCategories } = await import('../data/OutfitterData.ts');
    const stock = await loadOutfitterStock([EDEN_OUTFITTER_NAME]);
    const catalog = buildOutfitCatalog();
    // The stock IS the catalog: every outfit, once each.
    const names = [...stock.values()].flat().map(o => o.name);
    expect(names).toHaveLength(catalog.size);
    expect(new Set(names)).toEqual(new Set(catalog.keys()));
    // Grouped in the loaded category order; a category categories.txt does
    // not list (an empty category reads as 'Other') rides after, as
    // groupStockByCategory orders it.
    const categories = await loadOutfitCategories();
    const keys = [...stock.keys()];
    expect(keys.filter(c => categories.includes(c))).toEqual(categories.filter(c => stock.has(c)));
    const listedCount = keys.filter(c => categories.includes(c)).length;
    expect(keys.slice(listedCount).every(c => !categories.includes(c))).toBe(true);
    const urls = fetchMock.mock.calls.map(c => c[0] as string);
    expect(urls).not.toContain('data/human/sales.txt');
  });

  it('the hook payloads build the same Eden the pure builders build', async () => {
    vi.resetModules();
    const system = await loadEdenSystem();
    expect(system).toEqual(eden);
    const stock = await loadEdenStock();
    expect(stock).toEqual(buildEdenShipyardStock(buildShipCatalog(SHIP_FILES.map(readDataFile))));
  });
});