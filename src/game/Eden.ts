// Eden — the debug test system (SPEC-0045). Debug-only content, not reference
// content: it exists as TypeScript alone, never as a data file, and never in
// the universe index or on the star map — only the debug warp reaches it.
//
// What Eden carries (the owner's ask, 2026-12-15):
//   - one star at the system center;
//   - one asteroid ring per mineral the harvest data defines — every harvest
//     outfit with the `minable` attribute, enumerated from harvesting.txt at
//     runtime, never a hardcoded list — each ring's asteroids being the
//     minables that drop that mineral;
//   - one landable planet with a spaceport and a shipyard whose stock is the
//     entire ship catalog of every race (the catalog the fleet layer builds,
//     src/data/FleetData.ts — enumerated, not copied);
//   - no traffic, no raid fleets, no hazards, no trade (REQ-0045.5/.6).
//
// The rings reuse the port's existing minable placement machinery
// (SystemScene.buildScene's minable arm): the reference places minables on
// ellipses whose scale is a random fraction of a belt radius (Minable.cpp:
// 171-205). The reference's systems carry a weighted list of belt radii
// (System.cpp:330-338) but this build reduces belts to the single
// System.belt; Eden's per-mineral rings ride the debug-only `ringRadius` hook
// SystemAsteroid carries (SPEC-0045 Deviations) — parsed systems never set it.

import { DataNode } from '../data/DataNode';
import type { HarvestOutfit, MinableInfo } from '../data/MinablesData';
import { loadHarvestOutfits, loadMinables } from '../data/MinablesData';
import { loadShipCatalog } from '../data/FleetData';
import type { Shipyard } from '../data/ShipyardData';
import type { ConditionsStore } from './ConditionsStore';
import { parsePlanet, type Planet } from './Planet';
import type { Ship } from './Ship';
import type { System, SystemAsteroid } from './System';

// The names the three loaders resolve. None exists in the data tree: "Eden"
// names no system in map systems.txt, "Eden Prime" no planet in map planets.
// txt, "Eden Yards" no shipyard in sales.txt (checked at the pin).
export const EDEN_SYSTEM_NAME = 'Eden';
export const EDEN_PLANET_NAME = 'Eden Prime';
export const EDEN_SHIPYARD_NAME = 'Eden Yards';

export function isEdenSystem(name: string): boolean {
  return name === EDEN_SYSTEM_NAME;
}

export function isEdenPlanet(name: string): boolean {
  return name === EDEN_PLANET_NAME;
}

export function isEdenShipyard(name: string): boolean {
  return name === EDEN_SHIPYARD_NAME;
}

// The ring layout (debug scale — SPEC-0045 Deviations): ring i sits at
// base + i × step; the spread keeps the outermost ring inside the hyperspace
// arrival distance (11000 + the star's habitable 625).
export const EDEN_RING_BASE_RADIUS = 1500;
export const EDEN_RING_STEP = 350;
export const EDEN_RING_COUNT = 12;
export const EDEN_RING_ENERGY = 2.0;
// The star: sun-like, the same sprite the start system uses (star/g5 —
// stars.txt: habitable 625, mass 3906.25). The planet sprite and landscape
// are sprites the served data carries (planet/cloud6, land/water2).
export const EDEN_STAR_SPRITE = 'star/g5';
export const EDEN_PLANET_SPRITE = 'planet/cloud6';
export const EDEN_PLANET_LANDSCAPE = 'land/water2';
export const EDEN_PLANET_DISTANCE = 800;
// A normal system's departure distance (map systems.txt: "departure 1000").
export const EDEN_DEPARTURE_DISTANCE = 1000;

// One mineral's ring: the mineral (a harvest outfit with the `minable`
// attribute), the minable whose sprite and hull the ring's asteroids use —
// the first minable in file order that drops the mineral — and the ring's
// radius.
export interface EdenRing {
  mineral: string;
  minable: string;
  radius: number;
}

// The rings of the real data: one per mineral the harvest registry defines,
// enumerated from the parsed harvesting.txt (REQ-0045.2). A mineral no
// minable drops gets no ring (none at the pin — every `minable`-flagged
// outfit is dropped by at least one minable); a minable with no payload
// (the "unknown" minable, the tiny water droplet) is no mineral's source.
export function edenRings(
  minables: Map<string, MinableInfo>,
  outfits: Map<string, HarvestOutfit>,
): EdenRing[] {
  const rings: EdenRing[] = [];
  let index = 0;
  for (const [mineral, outfit] of outfits) {
    if (!outfit.minable) continue;
    let source: string | null = null;
    for (const [name, info] of minables) {
      if (info.payloads.some(p => p.outfit === mineral)) {
        source = name;
        break;
      }
    }
    if (source === null) continue;
    rings.push({
      mineral,
      minable: source,
      radius: EDEN_RING_BASE_RADIUS + index * EDEN_RING_STEP,
    });
    ++index;
  }
  return rings;
}

// The synthetic system (pure — the loaders fetch the registries and call
// this). No government, no fleet events, no raid fleets, no links, no trade:
// the traffic spawner rolls nothing and the trading button stays hidden
// (REQ-0045.5/.6).
export function buildEdenSystem(
  minables: Map<string, MinableInfo>,
  outfits: Map<string, HarvestOutfit>,
): System {
  const asteroids: SystemAsteroid[] = edenRings(minables, outfits).map((ring) => ({
    sprite: minables.get(ring.minable)!.sprite,
    count: EDEN_RING_COUNT,
    energy: EDEN_RING_ENERGY,
    name: ring.minable,
    minable: true,
    ringRadius: ring.radius,
  }));
  return {
    name: EDEN_SYSTEM_NAME,
    government: '',
    attributes: [],
    fleetEvents: [],
    raidFleets: [],
    stars: [{ sprite: EDEN_STAR_SPRITE, distance: 0, offset: 0, period: 0 }],
    sprite: EDEN_STAR_SPRITE,
    pos: { x: 0, y: 0 },
    hyperDepartureDistance: EDEN_DEPARTURE_DISTANCE,
    jumpDepartureDistance: EDEN_DEPARTURE_DISTANCE,
    extraHyperArrivalDistance: null,
    extraJumpArrivalDistance: null,
    explicitHabitable: null,
    links: [],
    planets: [{
      name: EDEN_PLANET_NAME,
      sprite: EDEN_PLANET_SPRITE,
      distance: EDEN_PLANET_DISTANCE,
      offset: 0,
      period: 0,
      moons: [],
    }],
    belt: EDEN_RING_BASE_RADIUS,
    asteroids,
    trade: [],
  };
}

// The synthetic planet spec (pure): the real planet parser reads it, so the
// service grants are the parser's (a bare `spaceport` key grants every
// service, Port.cpp:193-198), not re-implemented here. The description names
// the system's debug purpose (the wording rule: plain, no flavor).
export function buildEdenPlanet(
  conditions: ConditionsStore,
  onWarn?: (message: string) => void,
): Planet {
  const node = new DataNode(null, 0);
  node.tokens = ['planet', EDEN_PLANET_NAME];
  const add = (tokens: string[]): void => {
    const child = new DataNode(node, 0);
    child.tokens = tokens;
    node.children.push(child);
  };
  add(['description',
    'Eden Prime is a debug testing world: one asteroid ring per mineral and a shipyard that sells every ship model, for testing jumps, mining and purchases.']);
  add(['landscape', EDEN_PLANET_LANDSCAPE]);
  add(['spaceport']);
  add(['shipyard', EDEN_SHIPYARD_NAME]);
  return parsePlanet(node, conditions, onWarn);
}

// The synthetic shipyard stock (pure): the entire catalog, enumerated — the
// stock IS the catalog's values, in catalog order (REQ-0045.3).
export function buildEdenShipyardStock(catalog: Map<string, Ship>): Shipyard {
  return { name: EDEN_SHIPYARD_NAME, ships: [...catalog.values()] };
}

// The async loaders the three resolution hooks call (SystemData.loadSystem,
// PlanetData.loadPlanet, ShipyardData.loadShipyards).
export async function loadEdenSystem(onWarn?: (message: string) => void): Promise<System> {
  const [minables, outfits] = await Promise.all([
    loadMinables(onWarn),
    loadHarvestOutfits(onWarn),
  ]);
  return buildEdenSystem(minables, outfits);
}

export async function loadEdenStock(onWarn?: (message: string) => void): Promise<Shipyard> {
  return buildEdenShipyardStock(await loadShipCatalog(onWarn));
}