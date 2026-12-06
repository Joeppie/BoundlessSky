// The offer-surface parity (wave 3B) — the endpoint types parse into
// locations (Mission.cpp:240-264, Mission.h:108), the CanOffer location
// dispatch gates them on the player's actual state per endpoint
// (Mission.cpp:999-1051), the built list routes them (CreateMissions,
// PlayerInfo.cpp:4839-4876), and each surface scans it for its own
// endpoint (MissionToOffer's IsAtLocation filter, :2562; HandleBlocked-
// Missions, :2725): the planet menu for spaceport/landing, the shipyard
// and outfitter panels for theirs (ShipyardPanel.cpp:73, OutfitterPanel.cpp:
// 137 → ShopPanel.cpp:314-324), and the in-flight lists for entering/
// transition (PlayerInfo.cpp:2604-2684, MainPanel.cpp:109-121).
//
// Everything here runs headless against the real reference data (the
// read-only submodule) with the game's own parsers — the repo's test
// convention. The measured reach (2026-12-06, v0.11.4 tree): landing 981,
// job 748, spaceport 533 (default), entering 46, transition 15, assisting
// 11, boarding 8, shipyard 4, outfitter 1, job board 0 — 2347 total; the
// intro pool's 53 are 46 spaceport + 4 landing + 3 shipyard (the invalid-
// start guards). The panel-offerable space is the 1519
// spaceport/landing/shipyard/outfitter missions (docs/PARITY-INVENTORY.md).

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import type { DataNode } from '../data/DataNode.ts';
import { buildMissionPool, parseIntroMissionPool, type MissionPool } from '../data/MissionData.ts';
import { buildMissionRegistry, REGISTRY_FILES } from '../data/MissionRegistry.ts';
import { indexPlanetsToSystems } from '../data/UniverseData.ts';
import { buildPlanetFacts } from '../data/PlanetData.ts';
import { parseMission, type MissionLocation } from './Mission.ts';
import {
  buildOfferList, pickMissionOffer, buildInFlightOfferList, pickInFlightOffer,
  PLANET_MENU_SURFACE,
} from './MissionPool.ts';
import type { LocationContext, PlanetFacts, SystemFacts } from './LocationFilter.ts';
import { ConditionsStore } from './ConditionsStore.ts';
import { PlayerInfo } from './PlayerInfo.ts';
import { PilotProfile } from './PilotProfile.ts';
import { StartConditions } from './StartConditions.ts';
import { parseShip } from './Ship.ts';
import { Date as GameDate } from '../util/Date.ts';

const INTRO_FILE = 'endless-sky/data/human/intro missions.txt';
const SHIPS_FILE = 'endless-sky/data/human/ships.txt';
const STARTS_FILE = 'endless-sky/data/starts.txt';

// --- the real data -----------------------------------------------------------

function fileRoot(path: string): DataNode {
  return parseData(readFileSync(path, 'utf8'));
}

// One mission node by name from a real file.
function missionNode(path: string, name: string): DataNode {
  const node = fileRoot(path).children.find(
    n => n.tokenOr(0) === 'mission' && n.tokenOr(1) === name);
  if (!node) throw new Error(`mission "${name}" not found in ${path}`);
  return node;
}

function defaultScenario(): StartConditions {
  const node = fileRoot(STARTS_FILE).children.find(
    n => n.tokens[0] === 'start' && n.tokens[1] === 'default');
  if (!node) throw new Error('default scenario not found');
  const start = StartConditions.load(node, new ConditionsStore(), new ConditionsStore());
  start.setState();
  return start;
}

function shipModel(name: string) {
  const node = fileRoot(SHIPS_FILE).children.find(
    n => n.tokenOr(0) === 'ship' && n.tokenOr(1) === name);
  if (!node) throw new Error(`ship "${name}" not found`);
  return parseShip(node);
}

// A fresh default-start pilot. The date is ASSIGNED, never advanced:
// PlayerInfo.new binds the scenario's own Date object (CoreStartData.
// getDate returns it by reference) and advanceDate would move the scenario
// date with it — the reference copies (PlayerInfo.cpp:271, `date =
// start.GetDate()`), so "days since start" there counts real days. The
// aliasing is reported, not fixed here (PlayerInfo.ts / StartConditions.ts
// are outside this wave's file set); assigning a fresh Date keeps the
// scenario date fixed and the reading faithful.
function pilotAtDay(day: number): PlayerInfo {
  const player = new PlayerInfo();
  player.new(defaultScenario(), new PilotProfile());
  player.setName('Elena', 'Voss');
  if (day > 0) player.date = new GameDate(16 + day, 11, 3013);
  return player;
}

function introPool(player: PlayerInfo): MissionPool {
  return parseIntroMissionPool(fileRoot(INTRO_FILE), player.conditions);
}

// The whole-tree pool — the reference's GameData::Missions() (the registry
// the offer step reads, PlayerInfo.cpp:4849).
function wholeTreePool(player: PlayerInfo): MissionPool {
  const roots = REGISTRY_FILES.map(f => parseData(readFileSync('endless-sky/' + f, 'utf8')));
  return buildMissionPool(buildMissionRegistry(roots), player.conditions);
}

// The real planet/system facts (the LocationFilter.test.ts pattern): the
// indexes the app's injectPlayerLocation builds, minus the charted-route
// distance (the tail tests below pin their own).
function realContext(overrides: Partial<LocationContext> = {}): LocationContext {
  const planetsRoot = fileRoot('endless-sky/data/map planets.txt');
  const systemsRoot = fileRoot('endless-sky/data/map systems.txt');
  const planetSystem = indexPlanetsToSystems(systemsRoot);
  const raw = buildPlanetFacts(planetsRoot, planetSystem);
  const sysGov = new Map<string, string>();
  const sysAttr = new Map<string, string[]>();
  const sysLinks = new Map<string, string[]>();
  const sysPlanets = new Map<string, string[]>();
  for (const node of systemsRoot.children) {
    if (node.tokenOr(0) !== 'system') continue;
    const name = node.tokenOr(1);
    let gov = '';
    const attrs: string[] = [];
    const links: string[] = [];
    const planetNames: string[] = [];
    for (const child of node.children) {
      if (child.tokenOr(0) === 'government') gov = child.tokenOr(1);
      else if (child.tokenOr(0) === 'attributes') for (let i = 1; i < child.getSize(); ++i) attrs.push(child.token(i));
      else if (child.tokenOr(0) === 'link') { const l = child.tokenOr(1); if (l) links.push(l); }
      else if (child.tokenOr(0) === 'object') { const p = child.tokenOr(1); if (p) planetNames.push(p); }
    }
    sysGov.set(name, gov);
    sysAttr.set(name, attrs);
    sysLinks.set(name, links);
    sysPlanets.set(name, planetNames);
  }
  const planets = new Map<string, PlanetFacts>();
  for (const [name, f] of raw) {
    const sys = f.system ? sysGov.get(f.system) ?? '' : '';
    planets.set(name, { ...f, government: f.government || sys });
  }
  const systems = new Map<string, SystemFacts>();
  for (const name of sysGov.keys()) {
    systems.set(name, {
      government: sysGov.get(name) ?? '',
      attributes: sysAttr.get(name) ?? [],
      links: sysLinks.get(name) ?? [],
      planetNames: sysPlanets.get(name) ?? [],
    });
  }
  return {
    planets,
    systems,
    distance: () => -1,
    visitedSystems: new Set(),
    visitedPlanets: new Set(),
    rand: () => 0,
    ...overrides,
  };
}

// A hand-built mission node from inline text (the grammar forms the data
// tree does not carry — e.g. the quoted "job board").
function inlineMission(text: string): DataNode {
  const root = parseData(text);
  const node = root.children.find(n => n.tokenOr(0) === 'mission');
  if (!node) throw new Error(`no mission node in:\n${text}`);
  return node;
}

// --- the endpoint parse (Mission.cpp:240-264) ---------------------------------

describe('the endpoint parse — real missions per endpoint type', () => {
  const samples: Array<[string, string, string]> = [
    // [file, mission name, the parsed location]
    ['endless-sky/data/drak/drak missions.txt', 'Conversation on Sayaiban', 'entering'],
    ['endless-sky/data/avgi/avgi events.txt', 'Avgi: Initial Wandering Fleet', 'transition'],
    ['endless-sky/data/human/boarding missions.txt', 'Assisting Merchant (Small)', 'assisting'],
    ['endless-sky/data/human/boarding missions.txt', 'Boarding Pirate (Small)', 'boarding'],
    ['endless-sky/data/human/campaign events.txt', 'Central Outfitters Expansion', 'outfitter'],
    ['endless-sky/data/human/intro missions.txt', 'Intro [0 Fighter]', 'shipyard'],
    ['endless-sky/data/human/intro missions.txt', 'Intro [0]', 'landing'],
    ['endless-sky/data/hai/unfettered side missions.txt', 'Hai Legacy 1', 'shipyard'],
  ];

  it('parses every endpoint key into its location, warning-free', () => {
    for (const [file, name, location] of samples) {
      const conditions = new ConditionsStore();
      const warnings: string[] = [];
      const mission = parseMission(missionNode(file, name), conditions, m => warnings.push(m));
      expect(mission.location, name).toBe(location);
      // The endpoint keys themselves trace nothing — the build's drift
      // detector is the unrecognized-key warning (the other keys a real
      // mission carries are pinned by their own tests).
      const endpointWarnings = warnings.filter(w =>
        /unrecognized key "(landing|shipyard|outfitter|job|job board|boarding|assisting|entering|transition)"/.test(w));
      expect(endpointWarnings, name).toEqual([]);
    }
  });

  it('parses landing with the landing flag and the default with spaceport', () => {
    const conditions = new ConditionsStore();
    const landing = parseMission(missionNode(INTRO_FILE, 'Intro [0]'), conditions);
    expect(landing.location).toBe('landing');
    expect(landing.landing).toBe(true);
    // The default (Mission.h:227 — `Location location = SPACEPORT`): a
    // mission with no location key.
    const job = parseMission(
      missionNode('endless-sky/data/human/jobs.txt', 'Escort (Tiny, Northern, Dangerous Destination)'),
      conditions);
    expect(job.location).toBe('job');
    // A default-location mission from the tree (no location key at all).
    const plain = parseMission(inlineMission('mission "Plain"\n\tname "Plain"\n'), conditions);
    expect(plain.location).toBe('spaceport');
    expect(plain.landing).toBe(false);
  });

  it('distinguishes the quoted "job board" from the unquoted job board', () => {
    // Mission.cpp:240 vs :259 — Token(0) is "job" for the unquoted line, so
    // the reference's `key == "job"` branch (:240) claims it first; only the
    // QUOTED single-token form reaches the JOB_BOARD branch (:259-260).
    const conditions = new ConditionsStore();
    const quoted = parseMission(inlineMission('mission "QB"\n\t"job board"\n'), conditions);
    expect(quoted.location).toBe('job board');
    const unquoted = parseMission(inlineMission('mission "UQ"\n\tjob board\n'), conditions);
    expect(unquoted.location).toBe('job');
    // Zero uses of either form at this pin (measured tree-wide): the
    // distinction is grammar-faithful, not data-reachable.
  });

  it('carries the boarding override-capture child and traces the rest', () => {
    // Mission.cpp:246-254 — the `override capture` grandchild sets the flag.
    // The reference compares grand.Token(0) to "override capture" (:250),
    // so only the QUOTED single-token form matches — an unquoted
    // `override capture` line's Token(0) is "override", and the reference
    // traces it as an unrecognized attribute (its own save path writes the
    // unquoted form, Mission.cpp:488-495 — a round-trip quirk; zero uses in
    // the data at this pin, measured). Any other child traces the same.
    const conditions = new ConditionsStore();
    const mission = parseMission(
      inlineMission('mission "OC"\n\tboarding\n\t\t"override capture"\n'), conditions);
    expect(mission.location).toBe('boarding');
    expect(mission.overridesCapture).toBe(true);

    const unquoted = parseMission(
      inlineMission('mission "OC1"\n\tboarding\n\t\toverride capture\n'), conditions);
    expect(unquoted.location).toBe('boarding');
    expect(unquoted.overridesCapture).toBe(false);

    const warnings: string[] = [];
    const bad = parseMission(
      inlineMission('mission "OC2"\n\tboarding\n\t\tweird thing\n'), conditions,
      m => warnings.push(m));
    expect(bad.location).toBe('boarding');
    expect(bad.overridesCapture).toBe(false);
    expect(warnings.join('\n')).toContain('Skipping unrecognized attribute');
  });
});

describe('the endpoint parse — the measured tree counts', () => {
  it('counts every location key of the 2347-mission tree', () => {
    // The drift detector: the reference data at this pin (v0.11.4) carries
    // exactly these (docs/PARITY-INVENTORY.md's "By location key" row —
    // measured through the game's own parser).
    const player = pilotAtDay(0);
    const pool = wholeTreePool(player);
    expect(pool.missions.length).toBe(2347);
    const counts = new Map<string, number>();
    for (const mission of pool.missions)
      counts.set(mission.location, (counts.get(mission.location) ?? 0) + 1);
    expect(Object.fromEntries([...counts].sort())).toEqual({
      assisting: 11,
      boarding: 8,
      entering: 46,
      job: 748,
      landing: 981,
      outfitter: 1,
      shipyard: 4,
      spaceport: 533,
      transition: 15,
    });
    // The quoted "job board" form: zero uses at this pin.
    expect(counts.get('job board')).toBeUndefined();
  });

  it('counts the intro pool: 46 spaceport, 4 landing, 3 shipyard', () => {
    const player = pilotAtDay(0);
    const pool = introPool(player);
    expect(pool.missions.length).toBe(53);
    const counts = new Map<string, number>();
    for (const mission of pool.missions)
      counts.set(mission.location, (counts.get(mission.location) ?? 0) + 1);
    expect(counts.get('spaceport')).toBe(46);
    expect(counts.get('landing')).toBe(4);
    expect(counts.get('shipyard')).toBe(3);
    // No in-flight or panel mission rides the intro line.
    expect(counts.has('entering')).toBe(false);
    expect(counts.has('transition')).toBe(false);
    expect(counts.has('outfitter')).toBe(false);
  });
});

// --- the CanOffer location dispatch (Mission.cpp:999-1051) --------------------

describe('CanOffer gates per player state', () => {
  it('entering/transition match the source filter against the player\'s SYSTEM', () => {
    // "Conversation on Sayaiban" (drak missions.txt): source filter
    // `system "Sayaiban"` — the in-flight reading (:1009-1013).
    const player = pilotAtDay(0);
    player.locationContext = realContext();
    const mission = parseMission(
      missionNode('endless-sky/data/drak/drak missions.txt', 'Conversation on Sayaiban'),
      player.conditions);
    // In the system: the gate passes (whatever planet the caller names —
    // the in-flight endpoints do not read the planet).
    player.systemName = 'Sayaiban';
    expect(mission.canOfferAt('', player)).toBe(true);
    expect(mission.canOfferAt('Earth', player)).toBe(true);
    // In any other system: the filter fails.
    player.systemName = 'Sol';
    expect(mission.canOfferAt('Earth', player)).toBe(false);
    // No location world: a filter cannot match (LocationFilter.cpp:346).
    player.systemName = 'Sayaiban';
    player.locationContext = null;
    expect(mission.canOfferAt('', player)).toBe(false);
  });

  it('a transition mission\'s near-filter reads the charted distance', () => {
    // "Avgi: Initial Wandering Fleet" (avgi events.txt): source
    // `near "Ne-20" 100` — a system within 100 jumps of the center matches,
    // one beyond (or uncharted, -1) does not.
    const ctx: LocationContext = {
      planets: new Map(),
      systems: new Map([
        ['NearSys', { government: '', attributes: [], links: [], planetNames: [] }],
        ['FarSys', { government: '', attributes: [], links: [], planetNames: [] }],
        ['Uncharted', { government: '', attributes: [], links: [], planetNames: [] }],
      ]),
      distance: (_from, to) => (to === 'NearSys' ? 50 : to === 'FarSys' ? 500 : -1),
      visitedSystems: new Set(),
      visitedPlanets: new Set(),
      rand: () => 0,
    };
    const player = pilotAtDay(0);
    player.locationContext = ctx;
    const mission = parseMission(
      missionNode('endless-sky/data/avgi/avgi events.txt', 'Avgi: Initial Wandering Fleet'),
      player.conditions);
    player.systemName = 'NearSys';
    expect(mission.canOfferAt('', player)).toBe(true);
    player.systemName = 'FarSys';
    expect(mission.canOfferAt('', player)).toBe(false);
    player.systemName = 'Uncharted';
    expect(mission.canOfferAt('', player)).toBe(false);
  });

  it('entering/transition skip the explicit source planet check', () => {
    // Mission.cpp:1009-1013 — the `source` planet comparison (:1016) runs
    // only in the else branch. Measured: 0 of the 61 in-flight data
    // missions carry an explicit source — the rule is pinned by grammar.
    const conditions = new ConditionsStore();
    const entering = parseMission(
      inlineMission('mission "ES"\n\tentering\n\tsource "Nowhere"\n'), conditions);
    const player = pilotAtDay(0);
    player.locationContext = realContext();
    player.systemName = 'Sol';
    expect(entering.location).toBe('entering');
    // The source planet does not gate; the (empty) source filter does not
    // either — the mission offers in any system.
    expect(entering.canOfferAt('SomeOtherPlanet', player)).toBe(true);
    const transition = parseMission(
      inlineMission('mission "ET"\n\ttransition\n\tsource "Nowhere"\n'), conditions);
    expect(transition.canOfferAt('SomeOtherPlanet', player)).toBe(true);
  });

  it('boarding/assisting never pass without the boarded ship', () => {
    // Mission.cpp:1001-1008 — the boarding ship is required and the source
    // filter matches the SHIP. No offer surface of this build carries one
    // (the boarding flow — BoardingMission, PlayerInfo.cpp:2574-2600 — is
    // the flight view's), so the reference's own no-ship reading stands.
    const player = pilotAtDay(0);
    player.locationContext = realContext();
    player.systemName = 'Sol';
    for (const name of ['Assisting Merchant (Small)', 'Boarding Pirate (Small)']) {
      const mission = parseMission(
        missionNode('endless-sky/data/human/boarding missions.txt', name),
        player.conditions);
      expect(mission.canOfferAt('Earth', player), name).toBe(false);
    }
  });

  it('the panel endpoints match the source filter against the planet', () => {
    // "Central Outfitters Expansion" (campaign events.txt): source filter
    // `planet "Earth" "Heartland" "Luna" "New China" "New Wales"` and a
    // campaign-event gate — the outfit surface's only data mission.
    const player = pilotAtDay(0);
    player.locationContext = realContext();
    player.conditions.set('event: central outfitters expansion', 1);
    const mission = parseMission(
      missionNode('endless-sky/data/human/campaign events.txt', 'Central Outfitters Expansion'),
      player.conditions);
    expect(mission.location).toBe('outfitter');
    expect(mission.canOfferAt('Earth', player)).toBe(true);
    expect(mission.canOfferAt('New China', player)).toBe(true);
    // A planet outside the source set fails the filter (:1019-1020).
    expect(mission.canOfferAt('New Boston', player)).toBe(false);
    // The event gate itself: unset, the mission does not offer anywhere.
    player.conditions.set('event: central outfitters expansion', 0);
    expect(mission.canOfferAt('Earth', player)).toBe(false);
  });

  it('the shipyard guards gate on the day count', () => {
    // Intro [0 Fighter] (intro missions.txt): `to offer: "days since
    // start" == 0` — the guard is offerable only on the start day (the
    // reference's reading; the aliasing above keeps this honest).
    const day0 = pilotAtDay(0);
    day0.locationContext = realContext();
    const guard = parseMission(missionNode(INTRO_FILE, 'Intro [0 Fighter]'), day0.conditions);
    expect(guard.location).toBe('shipyard');
    expect(guard.canOfferAt('New Boston', day0)).toBe(true);
    const day1 = pilotAtDay(1);
    day1.locationContext = realContext();
    const guardLater = parseMission(missionNode(INTRO_FILE, 'Intro [0 Fighter]'), day1.conditions);
    expect(guardLater.canOfferAt('New Boston', day1)).toBe(false);
  });
});

// --- the built list's routing (CreateMissions, PlayerInfo.cpp:4839-4876) ------

describe('buildOfferList routes the endpoints', () => {
  it('the whole tree\'s panel missions ride; job and in-flight never do', () => {
    const player = pilotAtDay(0);
    player.locationContext = realContext();
    const pool = wholeTreePool(player);
    const list = buildOfferList(pool, 'New Boston', player);
    expect(list.length).toBeGreaterThan(0);
    // NEVER_RIDES_OFFER_LIST: the in-flight locations (:4851-4853) and JOB
    // (:4854-4860 — the availableJobs lifecycle, createJobs, with the
    // planet's JobBoard service gate, :4846). Everything else rides — the
    // surfaces scan for their own endpoint (MissionToOffer, :2562).
    for (const mission of list) {
      expect(['spaceport', 'landing', 'shipyard', 'outfitter', 'job board'], mission.name)
        .toContain(mission.location);
    }
  });

  it('the shipyard guards ride the built list on day 0 and drop on day 1', () => {
    const day0 = pilotAtDay(0);
    day0.locationContext = realContext();
    const list = buildOfferList(introPool(day0), 'New Boston', day0);
    const guards = ['Intro [0 Fighter]', 'Intro [0 Drone]', 'Intro [0 Jackal]'];
    for (const name of guards)
      expect(list.some(m => m.name === name), name).toBe(true);
    // The invalid-start guards are shipyard-endpoint: they ride the list
    // (CreateMissions routes every non-in-flight, non-JOB location into
    // availableMissions, :4859-4860) — the shipyard panel's surface is what
    // offers them (ShipyardPanel.cpp:73).
    const day1 = pilotAtDay(1);
    day1.locationContext = realContext();
    const later = buildOfferList(introPool(day1), 'New Boston', day1);
    for (const name of guards)
      expect(later.some(m => m.name === name), name).toBe(false);
  });
});

// --- the surface picks (MissionToOffer's IsAtLocation filter, :2562) ----------

describe('the shipyard surface picks its endpoint', () => {
  const SHIPYARD: readonly MissionLocation[] = ['shipyard'];

  it('offers the guard whose to-accept the fleet meets', () => {
    // A Fighter pilot on day 0: Intro [0 Fighter]'s to-accept ("ships:
    // Fighter" == "total ships") holds — the offer pops (the reference's
    // shipyard step, ShipyardPanel.cpp:73 → ShopPanel.cpp:314-324).
    const player = pilotAtDay(0);
    player.locationContext = realContext();
    player.grantShip(shipModel('Barb'), 'Fighter One');
    const list = buildOfferList(introPool(player), 'New Boston', player);
    const pick = pickMissionOffer(list, player, SHIPYARD);
    expect(pick?.mission.name).toBe('Intro [0 Fighter]');
    expect(pick?.blocked).toBe(false);
  });

  it('a fleet no guard accepts leaves the blocked pick silent', () => {
    // A Shuttle pilot: every guard's to-accept fails — the first
    // offerable-but-unacceptable one is the blocked pick (byte order:
    // "Intro [0 Drone)" first), and the guards carry no blocked message
    // (Mission.cpp:1187-1189 — the reference stays silent).
    const player = pilotAtDay(0);
    player.locationContext = realContext();
    player.grantShip(shipModel('Shuttle'), 'Testbed');
    const list = buildOfferList(introPool(player), 'New Boston', player);
    const pick = pickMissionOffer(list, player, SHIPYARD);
    expect(pick?.mission.name).toBe('Intro [0 Drone]');
    expect(pick?.blocked).toBe(true);
    expect(pick?.mission.blockedText(player)).toBe('');
  });

  it('the planet menu never offers a shipyard mission', () => {
    // The menu stands in for the spaceport and landing panels; the guards
    // ride the built list but the menu's surface excludes them.
    // A Shuttle pilot: Intro [0] is acceptable (1 > 0 + 0) — the menu's
    // pick is the landing mission, never a guard.
    const shuttle = pilotAtDay(0);
    shuttle.locationContext = realContext();
    shuttle.grantShip(shipModel('Shuttle'), 'Testbed');
    const shuttleList = buildOfferList(introPool(shuttle), 'New Boston', shuttle);
    const pick = pickMissionOffer(shuttleList, shuttle, PLANET_MENU_SURFACE);
    expect(pick?.mission.name).toBe('Intro [0]');
    expect(pick?.mission.location).toBe('landing');
    // A surface-less scan (the whole list) would pick a guard first — the
    // Fighter pilot's guard is the first ACCEPTABLE entry (byte order
    // ahead of Intro [0]), so the surface filter is what keeps the menus
    // honest. (The Fighter pilot stands alone: the guard's to-accept reads
    // "ships: Fighter" == "total ships" — 1 == 1.)
    const fighter = pilotAtDay(0);
    fighter.locationContext = realContext();
    fighter.grantShip(shipModel('Barb'), 'Fighter One');
    const list = buildOfferList(introPool(fighter), 'New Boston', fighter);
    const any = pickMissionOffer(list, fighter);
    expect(any?.mission.name).toBe('Intro [0 Fighter]');
    expect(any?.mission.location).toBe('shipyard');
    // The menu's surface excludes it: Intro [0] is not acceptable with a
    // Fighter-only fleet (1 > 1 + 0 false) — the blocked pick.
    const menuPick = pickMissionOffer(list, fighter, PLANET_MENU_SURFACE);
    expect(menuPick?.mission.name).toBe('Intro [0]');
    expect(menuPick?.blocked).toBe(true);
  });

  it('a pilot without a ship is offered nothing (the ships gate)', () => {
    // PlayerInfo.cpp:2556-2557 (MissionToOffer) and :2720-2721
    // (HandleBlockedMissions) — the start flow's shipyard opens over the
    // planet menu before the pilot owns a ship.
    const player = pilotAtDay(0);
    player.locationContext = realContext();
    const list = buildOfferList(introPool(player), 'New Boston', player);
    expect(pickMissionOffer(list, player, SHIPYARD)).toBeNull();
    expect(pickMissionOffer(list, player, PLANET_MENU_SURFACE)).toBeNull();
  });
});

describe('the outfitter surface picks its endpoint', () => {
  it('offers the outfitter mission at its source planets, never elsewhere', () => {
    const player = pilotAtDay(0);
    player.locationContext = realContext();
    player.conditions.set('event: central outfitters expansion', 1);
    player.grantShip(shipModel('Shuttle'), 'Testbed');
    const pool = wholeTreePool(player);
    // The mission rides the built list (CreateMissions routes OUTFITTER
    // into availableMissions, PlayerInfo.cpp:4859-4860).
    const atEarth = buildOfferList(pool, 'Earth', player);
    expect(atEarth.some(m => m.name === 'Central Outfitters Expansion')).toBe(true);
    const pick = pickMissionOffer(atEarth, player, ['outfitter']);
    expect(pick?.mission.name).toBe('Central Outfitters Expansion');
    expect(pick?.blocked).toBe(false);
    // The planet menu's surface excludes it.
    const menuPick = pickMissionOffer(atEarth, player, PLANET_MENU_SURFACE);
    expect(menuPick?.mission.location).not.toBe('outfitter');
    // At a planet outside the source set the mission never rides.
    const atBoston = buildOfferList(pool, 'New Boston', player);
    expect(atBoston.some(m => m.name === 'Central Outfitters Expansion')).toBe(false);
    expect(pickMissionOffer(atBoston, player, ['outfitter'])).toBeNull();
  });
});

// --- the in-flight lists (PlayerInfo.cpp:2604-2684) ---------------------------

describe('buildInFlightOfferList builds the entering/transition lists', () => {
  it('an entering mission rides when the player is in its source system', () => {
    const player = pilotAtDay(0);
    player.locationContext = realContext();
    player.systemName = 'Sayaiban';
    player.grantShip(shipModel('Shuttle'), 'Testbed');
    const pool = wholeTreePool(player);
    const list = buildInFlightOfferList(pool, 'Sayaiban', player, 'entering');
    expect(list.some(m => m.name === 'Conversation on Sayaiban')).toBe(true);
    // In another system the list does not carry it (the source filter
    // matches the system, Mission.cpp:1009-1013).
    player.systemName = 'Sol';
    const elsewhere = buildInFlightOfferList(pool, 'Sol', player, 'entering');
    expect(elsewhere.some(m => m.name === 'Conversation on Sayaiban')).toBe(false);
  });

  it('a destination-less mission fails the in-flight instantiation rule', () => {
    // Mission.cpp:1570-1577 — Instantiate runs in flight, where the player
    // stands on no planet: a mission left without a destination fails and
    // never rides the list (:2614-2615, :2638-2639). "Ka'het: Patir
    // Mystery 37B" (kahet missions.txt:4353 — entering, source system
    // Patir, no destination key) is the measured case (2 of the 61).
    const player = pilotAtDay(0);
    player.locationContext = realContext();
    player.systemName = 'Patir';
    player.grantShip(shipModel('Shuttle'), 'Testbed');
    player.conditions.set("Ka'het: Patir Mystery 37A: active", 1);
    const pool = wholeTreePool(player);
    const mission = parseMission(
      missionNode('endless-sky/data/kahet/kahet missions.txt', "Ka'het: Patir Mystery 37B"),
      player.conditions);
    // Every gate but the destination passes...
    expect(mission.canOfferAt('', player)).toBe(true);
    // ...and the list drops it.
    const list = buildInFlightOfferList(pool, 'Patir', player, 'entering');
    expect(list.some(m => m.name === "Ka'het: Patir Mystery 37B")).toBe(false);
  });

  it('a transition mission rides the near-filtered system only', () => {
    const ctx: LocationContext = {
      planets: new Map(),
      systems: new Map([
        ['NearSys', { government: '', attributes: [], links: [], planetNames: [] }],
        ['FarSys', { government: '', attributes: [], links: [], planetNames: [] }],
      ]),
      distance: (_from, to) => (to === 'NearSys' ? 50 : 500),
      visitedSystems: new Set(),
      visitedPlanets: new Set(),
      rand: () => 0,
    };
    const player = pilotAtDay(0);
    player.locationContext = ctx;
    player.grantShip(shipModel('Shuttle'), 'Testbed');
    const pool = wholeTreePool(player);
    player.systemName = 'NearSys';
    const near = buildInFlightOfferList(pool, 'NearSys', player, 'transition');
    expect(near.some(m => m.name === 'Avgi: Initial Wandering Fleet')).toBe(true);
    player.systemName = 'FarSys';
    const far = buildInFlightOfferList(pool, 'FarSys', player, 'transition');
    expect(far.some(m => m.name === 'Avgi: Initial Wandering Fleet')).toBe(false);
  });
});

describe('pickInFlightOffer reads space, not acceptance', () => {
  it('picks the first mission the flagship has space for', () => {
    const player = pilotAtDay(0);
    player.grantShip(shipModel('Arrow'), 'Testbed');
    // Intro [1 Transport] carries 5 passengers — Arrow's four bunks block
    // it (the Cargo.test.ts figure); the hand-built mission below has no
    // passengers and a to-accept that fails.
    const pool = introPool(player);
    const transport = pool.missions.find(m => m.name === 'Intro [1 Transport]')!;
    expect(transport.passengers).toBe(5);
    expect(player.hasSpace(transport)).toBe(false);
    // PlayerInfo.cpp:2652-2684 — EnteringMission/TransitionMission check
    // HasSpace ONLY: the in-flight path never checks CanAccept/toAccept
    // (the offer pops; the conversation's endpoints decide).
    const noAccept = parseMission(
      inlineMission('mission "NoAccept"\n\tentering\n\tto accept\n\t\tnever\n'),
      player.conditions);
    expect(noAccept.toAccept.test()).toBe(false);
    expect(player.hasSpace(noAccept)).toBe(true);
    expect(pickInFlightOffer([transport, noAccept], player)?.name).toBe('NoAccept');
    expect(pickInFlightOffer([transport], player)).toBeNull();
  });

  it('offers nothing without a flagship', () => {
    // MainPanel.cpp:110 (the loop's gate), PlayerInfo.cpp:2654, :2672.
    const player = pilotAtDay(0);
    const pool = introPool(player);
    const mission = pool.missions.find(m => m.name === 'Intro [0]')!;
    expect(player.flagship()).toBeNull();
    expect(pickInFlightOffer([mission], player)).toBeNull();
  });
});