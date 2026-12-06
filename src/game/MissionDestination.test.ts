// The mission-destination fallback, headless — the fix for the unlandable
// destination dead-end (docs/PARITY-INVENTORY.md gap #8), pinned against the
// real data files the MissionLine/Cargo tests use.
//
// What the reference does (endless-sky, pinned v0.11.4):
//   - Instantiate (Mission.cpp:1561-1578) resolves the destination, then:
//     "If no destination is specified, it is the same as the source planet.
//     Also use the source planet if the given destination is not a valid
//     planet." (Mission.cpp:1570-1571) — `!result.destination ||
//     !result.destination->IsValid()` replaces the destination with
//     player.GetPlanet() at instantiate (offer) time; with no planet under the
//     player the mission fails and is never offered (:1574-1577).
//   - IsValid (Planet.cpp:441-445) = isDefined && bound to a valid system.
//     isDefined is set when the planet's spec loads (Planet.cpp:65); every
//     named object at any depth is bound to its system (System.cpp:1202-1204).
//   - The source is a hard offer gate, not a fallback: CanOffer requires
//     source == player.GetPlanet() (Mission.cpp:1016); a mission whose source
//     the player can never stand on is offered never.
//
// The reduction this build makes: Norn and Ingot (the intro pool's two
// unlandable destination/source names) ARE defined in the reference — both
// carry specs (map planets.txt:4235, :2771) and both are bound to systems as
// nested moons (map systems.txt:2112 under Muspel in Adhara; :32255 under an
// unnamed gas planet in Tania Australis) — and the reference lets the player
// land on them. This build treats nested moons as scenery (System.ts:46-48),
// so those destinations would dead-end. The fallback's shape therefore keys
// on this build's landability (spec in map planets.txt AND top-level named
// object in map systems.txt — the two facts the landing targets and the
// mission markers use) instead of the reference's IsValid, and replaces an
// unlandable destination with the offering planet. The source side keeps the
// reference's hard gate: a mission sourced at an unlandable planet is offered
// never, because the player can never stand on the source.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import type { DataNode } from '../data/DataNode.ts';
import { parseIntroMissionPool, type MissionPool } from '../data/MissionData.ts';
import { indexPlanetsToSystems } from '../data/UniverseData.ts';
import { parseMission } from './Mission.ts';
import { pickMissionOffer, buildOfferList, PLANET_MENU_SURFACE } from './MissionPool.ts';
import { buildMissionMarkers } from './MissionMap.ts';
import { ConditionsStore } from './ConditionsStore.ts';
import { PlayerInfo } from './PlayerInfo.ts';
import { PilotProfile } from './PilotProfile.ts';
import { StartConditions } from './StartConditions.ts';
import { parseShip } from './Ship.ts';

const INTRO_FILE = 'endless-sky/data/human/intro missions.txt';
const PLANETS_FILE = 'endless-sky/data/map planets.txt';
const SYSTEMS_FILE = 'endless-sky/data/map systems.txt';
const SHIPS_FILE = 'endless-sky/data/human/ships.txt';
const STARTS_FILE = 'endless-sky/data/starts.txt';

// The real data files, parsed once per module run.
let introRootCache: DataNode | null = null;
let systemsRootCache: DataNode | null = null;

function introRoot(): DataNode {
  if (!introRootCache) introRootCache = parseData(readFileSync(INTRO_FILE, 'utf8'));
  return introRootCache;
}

function systemsRoot(): DataNode {
  if (!systemsRootCache) systemsRootCache = parseData(readFileSync(SYSTEMS_FILE, 'utf8'));
  return systemsRootCache;
}

// The spec names: the top-level `planet` nodes of map planets.txt — the
// reference's isDefined set (Planet.cpp:65).
function planetSpecNames(): Set<string> {
  const root = parseData(readFileSync(PLANETS_FILE, 'utf8'));
  const names = new Set<string>();
  for (const node of root.children) {
    if (node.tokenOr(0) === 'planet') {
      const name = node.tokenOr(1);
      if (name) names.add(name);
    }
  }
  return names;
}

// The nested named objects of map systems.txt: every named `object` at depth
// >= 1 (below the system's direct children), with the system and the nearest
// named ancestor. The reference binds these to planets like any object
// (System.cpp:1202-1204); this build keeps them as scenery (System.ts:46-48).
function nestedNamedObjects(): Map<string, { system: string; parent: string | null }> {
  const nested = new Map<string, { system: string; parent: string | null }>();
  const walk = (node: DataNode, system: string, depth: number, nearestNamed: string | null): void => {
    for (const child of node.children) {
      if (child.tokenOr(0) !== 'object') continue;
      const childName = child.tokenOr(1) || null;
      if (depth >= 1 && childName && !nested.has(childName)) {
        nested.set(childName, { system, parent: nearestNamed });
      }
      walk(child, system, depth + 1, childName ?? nearestNamed);
    }
  };
  for (const node of systemsRoot().children) {
    if (node.tokenOr(0) !== 'system') continue;
    const systemName = node.tokenOr(1);
    if (systemName) walk(node, systemName, 0, null);
  }
  return nested;
}

// This build's landability rule, the same two facts the landing targets
// (Game.ts loadFlightScene) and the mission markers (UniverseData's
// planet-to-system index) use: a spec in map planets.txt AND a top-level
// named object in map systems.txt.
function landability() {
  const specNames = planetSpecNames();
  const planetToSystem = indexPlanetsToSystems(systemsRoot());
  const isLandable = (name: string) => specNames.has(name) && planetToSystem.has(name);
  return { specNames, planetToSystem, isLandable };
}

// The real default start's pilot (starts.txt), placed like the app places one.
function freshPilot(): PlayerInfo {
  const root = parseData(readFileSync(STARTS_FILE, 'utf8'));
  const node = root.children.find(n => n.tokens[0] === 'start' && n.tokens[1] === 'default');
  if (!node) throw new Error('default scenario not found');
  const conditions = new ConditionsStore();
  const start = StartConditions.load(node, new ConditionsStore(), conditions);
  start.setState();
  const player = new PlayerInfo();
  player.new(start, new PilotProfile());
  player.setName('Elena', 'Voss');
  player.advanceDate();
  return player;
}

function shipModel(name: string) {
  const root = parseData(readFileSync(SHIPS_FILE, 'utf8'));
  const node = root.children.find(n => n.tokenOr(0) === 'ship' && n.tokenOr(1) === name);
  if (!node) throw new Error(`ship "${name}" not found`);
  return parseShip(node);
}

function poolFor(player: PlayerInfo): MissionPool {
  return parseIntroMissionPool(introRoot(), player.conditions);
}

// A single pick: build the offerable list for the planet (the CreateMissions
// equivalent — PlayerInfo.cpp:4839-4876, once per landing) and pick from it
// (the MissionToOffer equivalent — :2554-2568) on the planet menu's surface
// (the spaceport and landing endpoints — the menu stands in for the
// reference's two panels). Mirrors the app's two-phase offer step.
function pickAt(pool: MissionPool, planet: string, player: PlayerInfo) {
  return pickMissionOffer(buildOfferList(pool, planet, player), player, PLANET_MENU_SURFACE);
}

function missionByName(pool: MissionPool, name: string) {
  const mission = pool.missions.find(m => m.name === name);
  if (!mission) throw new Error(`mission "${name}" not found in the pool`);
  return mission;
}

describe('The pool sweep against the planet data (drift guard)', () => {
  it('has exactly two unlandable destination/source names: Norn and Ingot', () => {
    const player = freshPilot();
    const pool = poolFor(player);
    const { specNames, planetToSystem, isLandable } = landability();
    const nested = nestedNamedObjects();

    // Every planet name the pool's source/destination keys carry.
    const names = new Set<string>();
    for (const mission of pool.missions) {
      if (mission.source) names.add(mission.source);
      if (mission.destination) names.add(mission.destination);
    }
    expect(names.size).toBeGreaterThan(20);

    const unlandable = [...names].filter(name => !isLandable(name)).sort();
    expect(unlandable).toEqual(['Ingot', 'Norn']);

    // Both are defined in the reference (specs load) but are nested moons,
    // not top-level objects: the reference's IsValid holds for them, this
    // build's landing model does not.
    for (const name of unlandable) {
      expect(specNames.has(name), `${name} has a spec`).toBe(true);
      expect(planetToSystem.has(name), `${name} is not a top-level object`).toBe(false);
      expect(nested.has(name), `${name} is a nested object`).toBe(true);
    }
    expect(nested.get('Norn')).toEqual({ system: 'Adhara', parent: 'Muspel' });
    // Ingot orbits an unnamed gas planet — the nearest named ancestor is null.
    expect(nested.get('Ingot')?.system).toBe('Tania Australis');
    expect(nested.get('Ingot')?.parent).toBeNull();

    // The missions each name touches.
    const uses = (name: string) => pool.missions
      .filter(m => m.source === name || m.destination === name)
      .map(m => m.name)
      .sort();
    expect(uses('Norn')).toEqual([
      'Midgard Intro [1 Transport Alt]',
      'Midgard Intro [2 Transport Alt]',
    ]);
    expect(uses('Ingot')).toEqual([
      'Intro [2 Freighter]', 'Intro [2 Interceptor]', 'Intro [2.1 Interceptor]',
      'Intro [3 Freighter]', 'Midgard Intro [2 Freighter]', 'Midgard Intro [2 Interceptor]',
      'Midgard Intro [2.1 Interceptor]', 'Midgard Intro [3 Freighter]',
    ]);
  });
});

describe('Midgard Intro [1 Transport Alt] — destination Norn', () => {
  // The pilot the offer step sees: a Transport ship (the tier the mission's
  // toOffer gates on) and the Midgard line's first mission done. The Alt and
  // non-Alt [1 Transport] missions are mutually exclusive on the fleet's
  // passenger space (the reference's "passenger space" condition,
  // PlayerInfo.cpp:4301-4306 — bunks − required crew summed over the fleet):
  // the Alt mission gates `"passenger space" < 5`, the non-Alt `>= 5`. The
  // Arrow (Transport, 5 bunks − 1 crew = 4) lands on the Alt side and still
  // carries the mission's two passengers. (The Shuttle — 6 − 1 = 5 — offers
  // the non-Alt mission instead; that is the reference's behavior, and the
  // reason this pilot flies the Arrow.)
  function midgardPilot(): PlayerInfo {
    const player = freshPilot();
    player.grantShip(shipModel('Arrow'), 'Testbed');
    player.conditions.add('Midgard Intro [0]: done', 1);
    player.planetName = 'Asgard';
    return player;
  }

  it('is offered at its source planet, dead-ends on the raw data, and completes at the source after the fallback', () => {
    const player = midgardPilot();
    const pool = poolFor(player);
    const { isLandable, planetToSystem } = landability();

    const pick = pickAt(pool, 'Asgard', player);
    expect(pick?.mission.name).toBe('Midgard Intro [1 Transport Alt]');
    expect(pick?.blocked).toBe(false);
    const mission = pick!.mission;

    // The raw data: the destination names Norn, a nested moon — no landing
    // target and no planet-to-system index entry in this build, so the
    // mission can never complete where it stands (the dead-end).
    expect(mission.destination).toBe('Norn');
    expect(mission.rawDestination).toBe('Norn');
    expect(planetToSystem.has('Norn')).toBe(false);
    expect(mission.canCompleteAt('Asgard', player)).toBe(false);
    // The source gate: offered only at the source planet (Mission.cpp:1016).
    expect(mission.canOfferAt('Midgard', player)).toBe(false);

    // The fallback (Mission.cpp:1570-1578): the offering planet replaces the
    // unlandable destination.
    expect(mission.resolveDestinationFallback('Asgard', isLandable)).toBe(true);
    expect(mission.destination).toBe('Asgard');

    // Accepted: the resolved destination is a top-level planet, so the star
    // map's mission marker resolves (before the fix the Norn destination
    // carried no system and drew no marker).
    player.acceptMission(mission);
    const markers = buildMissionMarkers(player, planetToSystem, m => m.title);
    expect(markers.length).toBe(1);
    expect(markers[0].system).toBe('Naos');
    expect(markers[0].name).toBe(mission.title);

    // Completed at the source planet — the task's expectation.
    const events = player.checkLanded('Asgard');
    expect(events.length).toBe(1);
    expect(events[0].kind).toBe('completed');
    if (events[0].kind !== 'completed') throw new Error('unreachable');
    expect(events[0].mission.name).toBe('Midgard Intro [1 Transport Alt]');
    expect(player.conditions.get('Midgard Intro [1 Transport Alt]: done')).toBe(1);
    expect(player.acceptedMissions).toEqual([]);
  });

  it('re-resolves at a second offer: the check keys on the raw parsed name', () => {
    // The reference re-instantiates at every landing (PlayerInfo.cpp:4862),
    // so a deferred-then-re-offered mission resolves at the new planet.
    const player = midgardPilot();
    const pool = poolFor(player);
    const { isLandable } = landability();
    const mission = missionByName(pool, 'Midgard Intro [1 Transport Alt]');

    expect(mission.resolveDestinationFallback('Asgard', isLandable)).toBe(true);
    expect(mission.destination).toBe('Asgard');
    // Re-offered elsewhere (the defer path writes no condition): the raw
    // name is still unlandable, so the effective destination follows.
    expect(mission.resolveDestinationFallback('Earth', isLandable)).toBe(true);
    expect(mission.destination).toBe('Earth');
    // And it stays resolved once the offering planet matches.
    expect(mission.resolveDestinationFallback('Earth', isLandable)).toBe(false);
  });
});

describe('Midgard Intro [2 Transport Alt] — source Norn', () => {
  it('is never offered: the source gate holds, and the source planet is unreachable', () => {
    const player = freshPilot();
    player.grantShip(shipModel('Shuttle'), 'Testbed');
    player.conditions.add('Midgard Intro [1 Transport Alt]: done', 1);
    const pool = poolFor(player);
    const { planetToSystem } = landability();
    const mission = missionByName(pool, 'Midgard Intro [2 Transport Alt]');

    // The reference's gate: offered only when the player stands on the source
    // (Mission.cpp:1016) — at Norn itself the conditions pass.
    expect(mission.canOfferAt('Norn', player)).toBe(true);
    // This build never puts the player on Norn (a nested moon is no landing
    // target), so the gate fails at every planet the player can stand on.
    for (const planet of planetToSystem.keys()) {
      expect(mission.canOfferAt(planet, player), `canOfferAt(${planet})`).toBe(false);
    }
    // The offer step picks nothing at the line's next planet either.
    expect(pickAt(pool, 'Asgard', player)?.mission.name).not.toBe('Midgard Intro [2 Transport Alt]');
  });
});

describe('The fallback on synthetic missions', () => {
  function synthetic(text: string) {
    const node = parseData(text).children.find(n => n.tokenOr(0) === 'mission');
    if (!node) throw new Error('synthetic mission not parsed');
    return parseMission(node, new ConditionsStore());
  }

  it('replaces an undefined destination with the offering planet', () => {
    const player = freshPilot();
    const { isLandable } = landability();
    const mission = synthetic(
      'mission "Synthetic Undefined"\n'
      + '\tsource "Asgard"\n'
      + '\tdestination "Nowhere Station"\n');

    // "Nowhere Station" carries no spec and no object — undefined in both
    // the reference's sense (isDefined false) and this build's.
    expect(isLandable('Nowhere Station')).toBe(false);
    expect(mission.resolveDestinationFallback('Asgard', isLandable)).toBe(true);
    expect(mission.destination).toBe('Asgard');
    // Completable where it was offered, nowhere else.
    expect(mission.canCompleteAt('Asgard', player)).toBe(true);
    expect(mission.canCompleteAt('Earth', player)).toBe(false);
  });

  it('leaves a landable destination alone', () => {
    const { isLandable } = landability();
    const mission = synthetic(
      'mission "Synthetic Landable"\n'
      + '\tsource "Asgard"\n'
      + '\tdestination "Earth"\n');
    expect(isLandable('Earth')).toBe(true);
    expect(mission.resolveDestinationFallback('Asgard', isLandable)).toBe(false);
    expect(mission.destination).toBe('Earth');
  });

  it('replaces a nested-moon destination (the real Norn name)', () => {
    const { isLandable } = landability();
    const mission = synthetic(
      'mission "Synthetic Moon"\n'
      + '\tsource "Asgard"\n'
      + '\tdestination "Norn"\n');
    expect(isLandable('Norn')).toBe(false);
    expect(mission.resolveDestinationFallback('Asgard', isLandable)).toBe(true);
    expect(mission.destination).toBe('Asgard');
  });

  it('leaves a mission with no destination key alone (the milestone-1 semantics)', () => {
    const { isLandable } = landability();
    const mission = synthetic(
      'mission "Synthetic No Destination"\n'
      + '\tsource "Asgard"\n');
    // The reference would also fall back on a missing destination
    // (Mission.cpp:1572 `!result.destination`), but this model keeps its
    // milestone-1 semantics for destination-less missions (canCompleteAt
    // completes them anywhere their conditions pass); the pool's only
    // destination-less missions are the shipyard invalid-start guards.
    expect(mission.destination).toBe('');
    expect(mission.resolveDestinationFallback('Asgard', isLandable)).toBe(false);
    expect(mission.destination).toBe('');
  });
});

describe('The Ingot missions — the second unlandable name', () => {
  it('resolves Intro [2 Freighter]\'s Ingot destination to the offering planet', () => {
    const player = freshPilot();
    const pool = poolFor(player);
    const { isLandable } = landability();
    const mission = missionByName(pool, 'Intro [2 Freighter]');

    expect(mission.source).toBe('Heartland');
    expect(mission.destination).toBe('Ingot');
    expect(isLandable('Ingot')).toBe(false);
    // The dead-end: Ingot is no landing target, so the mission can never
    // complete where it stands.
    expect(mission.canCompleteAt('Heartland', player)).toBe(false);

    expect(mission.resolveDestinationFallback('Heartland', isLandable)).toBe(true);
    expect(mission.destination).toBe('Heartland');
    // No `to complete` conditions: landing at the offering planet completes.
    expect(mission.canCompleteAt('Heartland', player)).toBe(true);
  });

  it('never offers Intro [3 Freighter]: its Ingot source is unreachable', () => {
    const player = freshPilot();
    player.conditions.add('Intro [2 Freighter]: done', 1);
    const pool = poolFor(player);
    const mission = missionByName(pool, 'Intro [3 Freighter]');

    expect(mission.source).toBe('Ingot');
    // The gate holds at the source (the reference would offer it there), and
    // fails at every landable planet — the player can never stand on Ingot.
    expect(mission.canOfferAt('Ingot', player)).toBe(true);
    expect(mission.canOfferAt('Heartland', player)).toBe(false);
    expect(mission.canOfferAt('Earth', player)).toBe(false);
  });
});
