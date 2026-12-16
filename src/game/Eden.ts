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
//   - one landable planet with a spaceport, a shipyard whose stock is the
//     entire ship catalog of every race (the catalog the fleet layer builds,
//     src/data/FleetData.ts — enumerated, not copied) and an outfitter whose
//     stock is the entire outfit catalog (SPEC-0047);
//   - no traffic, no raid fleets, no hazards, no trade (REQ-0045.5/.6);
//   - the test scenario (SPEC-0046/0047): 1,000,000,000 credits, every license
//     in the outfit catalog granted at start, cheats on.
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
import { licenseRoot } from './PlayerInfo';
import type { Outfit } from './Outfit';
import { parsePlanet, type Planet } from './Planet';
import type { Ship } from './Ship';
import type { System, SystemAsteroid, SystemPlanet } from './System';
import { StartConditions } from './StartConditions';
import { isDebugCheatsEnabled } from './DebugCheats';

// The names the loaders resolve. None exists in the data tree: "Eden" names
// no system in map systems.txt, "Eden Prime" no planet in map planets.txt,
// "Eden Yards" no shipyard and "Eden Outfitter" no outfitter in sales.txt
// (checked at the pin).
export const EDEN_SYSTEM_NAME = 'Eden';
export const EDEN_PLANET_NAME = 'Eden Prime';
export const EDEN_SHIPYARD_NAME = 'Eden Yards';
export const EDEN_OUTFITTER_NAME = 'Eden Outfitter';

export function isEdenSystem(name: string): boolean {
  return name === EDEN_SYSTEM_NAME;
}

export function isEdenPlanet(name: string): boolean {
  return name === EDEN_PLANET_NAME;
}

export function isEdenShipyard(name: string): boolean {
  return name === EDEN_SHIPYARD_NAME;
}

export function isEdenOutfitter(name: string): boolean {
  return name === EDEN_OUTFITTER_NAME;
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

// The Eden wormhole (SPEC-0046) — debug-only, present while the cheats flag
// is on. The look is the base game's wormhole object (data/map systems.txt's
// "Ember Wormhole": sprite planet/wormhole-red); the placement is this port's:
// distance 1150, offset 180 — between the planet (800) and the first mineral
// ring (1500), on the far side of the star from the planet, clear of both.
// The destination end lands in Holeb, the nearest of Rutilicus's four linked
// neighbours by map position (SPEC-0046 Interpretations) — near New Boston,
// the first starter planet.
export const EDEN_WORMHOLE_NAME = 'Eden Wormhole';
export const EDEN_WORMHOLE_DESTINATION = 'Holeb';
export const EDEN_WORMHOLE_SPRITE = 'planet/wormhole-red';
export const EDEN_WORMHOLE_DISTANCE = 1150;
export const EDEN_WORMHOLE_OFFSET = 180;

// The Eden test scenario (SPEC-0046) — the start picker's debug-test option:
// landed on Eden Prime with a large round credit amount, every license in the
// catalog granted at start, and the planet's outfitter and shipyard selling
// the entire catalogs (SPEC-0047).
export const EDEN_TEST_IDENTIFIER = 'Eden Test Scenario';
export const EDEN_TEST_DISPLAY_NAME = 'Eden Test Scenario (debug)';
export const EDEN_TEST_DESCRIPTION =
  'A debug test start, not a game scenario: you begin landed on Eden Prime in '
  + 'the Eden test system with 1,000,000,000 credits and every license granted. '
  + 'The planet carries an outfitter that sells the entire outfit catalog and a '
  + 'shipyard that sells every ship model. Cheats are on for the run: the debug '
  + 'menu (F2) and the Eden wormhole are available.';
export const EDEN_TEST_CREDITS = 1_000_000_000;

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

// One end of the Eden wormhole (SPEC-0046): the SystemPlanet the synthetic
// Eden system carries (destination: the neighbour system) and the destination
// end the Holeb load injects (destination: Eden). The marker rides
// SystemPlanet.wormhole — debug-only, the file parser never sets it.
export function buildEdenWormholePlanet(destination: string): SystemPlanet {
  return {
    name: EDEN_WORMHOLE_NAME,
    sprite: EDEN_WORMHOLE_SPRITE,
    distance: EDEN_WORMHOLE_DISTANCE,
    offset: EDEN_WORMHOLE_OFFSET,
    period: 0,
    moons: [],
    wormhole: { name: EDEN_WORMHOLE_NAME, destination },
  };
}

// The synthetic system (pure — the loaders fetch the registries and call
// this). No government, no fleet events, no raid fleets, no links, no trade:
// the traffic spawner rolls nothing and the trading button stays hidden
// (REQ-0045.5/.6). The wormhole end rides only while the cheats flag is on
// (SPEC-0046 REQ-0046.4) — read at build time, so a system rebuilt after the
// flag flips reflects it.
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
  const planets: SystemPlanet[] = [{
    name: EDEN_PLANET_NAME,
    sprite: EDEN_PLANET_SPRITE,
    distance: EDEN_PLANET_DISTANCE,
    offset: 0,
    period: 0,
    moons: [],
  }];
  if (isDebugCheatsEnabled()) planets.push(buildEdenWormholePlanet(EDEN_WORMHOLE_DESTINATION));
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
    planets,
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
    'Eden Prime is a debug testing world: one asteroid ring per mineral, a shipyard that sells every ship model and an outfitter that sells every outfit, for testing jumps, mining and purchases.']);
  add(['landscape', EDEN_PLANET_LANDSCAPE]);
  add(['spaceport']);
  add(['shipyard', EDEN_SHIPYARD_NAME]);
  add(['outfitter', EDEN_OUTFITTER_NAME]);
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

// --- the Eden test scenario (SPEC-0046 REQ-0046.1, SPEC-0047) --------------

// The license roots of a catalog (SPEC-0047 REQ-0047.2): every outfit the
// reference's IsLicense rule reads as a license (the name ends " License",
// PlayerInfo.ts licenseRoot), the root being the name without the suffix —
// the "license: <root>" condition key. Enumerated from the catalog data at
// build time, never a hardcoded list: a data change moves the grant with it.
export function edenLicenseRoots(catalog: Map<string, Outfit>): string[] {
  const roots: string[] = [];
  for (const outfit of catalog.values()) {
    const root = licenseRoot(outfit.name);
    if (root !== null) roots.push(root);
  }
  return roots;
}

// The scenario's start node (pure): the same synthetic-node pattern the planet
// and shipyard builders use — StartConditions.load parses it like any starts.txt
// scenario, so the picker shows it through its own machinery (name,
// description, system/planet/credits details, UNLOCKED state). The license
// roots ride as condition assignments — the reference's own mechanism (a
// starts scenario sets "license: ..." conditions; PlayerInfo.new applies
// start.conditions, PlayerInfo.ts:420-421) — so every license is held from
// the first moment (SPEC-0047 REQ-0047.2).
export function buildEdenTestStartNode(licenseRoots: string[]): DataNode {
  const node = new DataNode(null, 0);
  node.tokens = ['start', EDEN_TEST_IDENTIFIER];
  const add = (tokens: string[]): DataNode => {
    const child = new DataNode(node, 0);
    child.tokens = tokens;
    node.children.push(child);
    return child;
  };
  add(['name', EDEN_TEST_DISPLAY_NAME]);
  add(['description', EDEN_TEST_DESCRIPTION]);
  add(['system', EDEN_SYSTEM_NAME]);
  add(['planet', EDEN_PLANET_NAME]);
  const account = add(['account']);
  const credits = new DataNode(account, 0);
  credits.tokens = ['credits', String(EDEN_TEST_CREDITS)];
  account.children.push(credits);
  for (const root of licenseRoots) add(['set', `license: ${root}`]);
  return node;
}

// The scenario itself: loaded, state-set and visible like the file scenarios
// (GameData's loop). The catalog is the caller's (Game.ts loads the memoized
// outfit catalog and passes it in — the enumeration stays here). The date is
// left unset — the model's default start date.
export function buildEdenTestScenario(
  globalConditions: ConditionsStore,
  playerConditions: ConditionsStore,
  catalog: Map<string, Outfit>,
  onWarn?: (message: string) => void,
): StartConditions {
  const start = StartConditions.load(
    buildEdenTestStartNode(edenLicenseRoots(catalog)),
    globalConditions,
    playerConditions,
    onWarn,
  );
  start.setState();
  return start;
}

// The scenario's marker the start flow reads (Game.startConversation): the
// Eden test scenario turns the cheats flag on at start — the ask wants the
// wormhole and the debug options there from the beginning.
export function isEdenTestScenario(start: StartConditions): boolean {
  return start.getIdentifier() === EDEN_TEST_IDENTIFIER;
}