// Waypoints, stopovers, marks, tracked systems — gap #4, headless (the
// MissionLine/NPC pattern: the reference's real data files where they carry
// the form, synthetic missions over the same parser elsewhere).
//
// The reference's rules (endless-sky v0.11.4, source/Mission.cpp unless
// noted):
//   - Parse (Mission::Load, Mission.cpp:320-343): `waypoint <system>` /
//     `visited` / filter; `stopover <planet>` / `visited` / filter; `mark
//     <system>` / `unmarked`. The filter forms are LocationFilters — not
//     the condition model; this build warns and skips them (NPC.ts's system
//     filter reduction).
//   - Clears: a waypoint clears on system entry — the flagship JUMP event
//     (Engine.cpp:491-495 → PlayerInfo.cpp:2903-2904 → Mission::Do,
//     Mission.cpp:1463-1471 — erase, insert into visitedWaypoints, run
//     `on waypoint`, then `on enter`); a stopover clears on landing (Do
//     (STOPOVER), Mission.cpp:1264-1282, invoked per mission by StepMissions
//     PlayerInfo.cpp:4924).
//   - Completion gate: IsSatisfied false while waypoints or stopovers
//     remain (Mission.cpp:1109-1110).
//   - Source-system pre-visit (Instantiate, Mission.cpp:1536-1538).
//   - Once-per-action: didEnter/didLand (Mission.h:318-320; Enter/Land,
//     Mission.cpp:1848-1892); `on waypoint`/`on stopover` fire on the LAST
//     waypoint/stopover only (Mission.cpp:1281-1287).
//   - Marks gate NOTHING (Mission.h:293-296 — "systems that don't need to
//     be visited, but which the mission still wants to highlight"); Mark/
//     Unmark at Mission.cpp:870-886; the GameAction keys at GameAction.cpp:
//     226-235, applied at :476-499.
//   - Tracked systems: the NPC personality token `tracked` (Personality.cpp:
//     106; hasTrackedNpcs Mission.cpp:420; RecalculateTrackedSystems
//     Mission.cpp:848-866 — called on load/accept/NPC events).
//   - Map pointers: MapPanel::DrawMissions (MapPanel.cpp:1713-1788) — the
//     four waypoint-color kinds (:1765-1776), the 30° per-pointer angle
//     (:74, :204-208), the 12/system cap (:195) with the half-cap job
//     reservation (:97-101); the blink (BlinkMissionIndicator, :216-230).
//   - Text substitutions: <waypoints>/<stopovers>/<planet stopovers>/<marks>
//     (Mission.cpp:1672-1690, Format::List text/Format.h:133-149).
//
// The visible delta: Delve Intro [2.1 Interceptor] (data/human/intro
// missions.txt:2193-2219) — accept puts a waypoint-colored pointer on
// Procyon (`mark "Procyon"` :2199); jumping in runs `on enter "Procyon"` →
// `unmark` (:2211-2212); the mark never gates completion (the gate is the
// destination Relic + `require "Silicon" 5` :2218 + the on-visit dialog).

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import { parseIntroMissionPool, type MissionPool } from '../data/MissionData.ts';
import { Mission, parseMission, formatList } from './Mission.ts';
import { GameAction } from './GameAction.ts';
import {
  buildMissionMarkers,
  blinkMissionIndicator,
  MAX_MISSION_POINTERS_DRAWN,
} from './MissionMap.ts';
import { ConditionsStore } from './ConditionsStore.ts';
import { PlayerInfo } from './PlayerInfo.ts';
import { PilotProfile } from './PilotProfile.ts';
import { StartConditions } from './StartConditions.ts';
import { parseShip } from './Ship.ts';
import { SHIP_EVENT } from './NPC.ts';

const INTRO_FILE = 'endless-sky/data/human/intro missions.txt';
const SHIPS_FILE = 'endless-sky/data/human/ships.txt';
const STARTS_FILE = 'endless-sky/data/starts.txt';
const PLANETS_FILE = 'endless-sky/data/map planets.txt';

function introRoot() {
  return parseData(readFileSync(INTRO_FILE, 'utf8'));
}

function defaultScenario(): StartConditions {
  const root = parseData(readFileSync(STARTS_FILE, 'utf8'));
  const node = root.children.find(n => n.tokens[0] === 'start' && n.tokens[1] === 'default');
  if (!node) throw new Error('default scenario not found');
  const conditions = new ConditionsStore();
  const start = StartConditions.load(node, new ConditionsStore(), conditions);
  start.setState();
  return start;
}

function shipModel(name: string) {
  const root = parseData(readFileSync(SHIPS_FILE, 'utf8'));
  const node = root.children.find(n => n.tokenOr(0) === 'ship' && n.tokenOr(1) === name);
  if (!node) throw new Error(`ship "${name}" not found`);
  return parseShip(node);
}

// A fresh default-start pilot: system Rutilicus, planet New Boston.
function freshPilot(): PlayerInfo {
  const player = new PlayerInfo();
  player.new(defaultScenario(), new PilotProfile());
  player.setName('Elena', 'Voss');
  player.advanceDate();
  return player;
}

function poolFor(player: PlayerInfo): MissionPool {
  return parseIntroMissionPool(introRoot(), player.conditions);
}

// Parse one synthetic mission node over the game's parser.
function parseOne(text: string, conditions = new ConditionsStore(), onWarn?: (m: string) => void): Mission {
  const root = parseData(text);
  const node = root.children.find(n => n.tokenOr(0) === 'mission');
  if (!node) throw new Error('mission node not found');
  return parseMission(node, conditions, onWarn);
}

describe('Parse — the waypoint/stopover/mark keys (Mission.cpp:320-343)', () => {
  it('parses waypoint with its explicit and visited forms', () => {
    const mission = parseOne(`
mission "Test Waypoints"
	waypoint "Alpha Centauri"
	waypoint "Beta Centauri" visited
`);
    expect([...mission.waypoints]).toEqual(['Alpha Centauri']);
    expect([...mission.visitedWaypoints]).toEqual(['Beta Centauri']);
  });

  it('parses stopover with its explicit and visited forms', () => {
    const mission = parseOne(`
mission "Test Stopovers"
	stopover "Aera"
	stopover "Other" visited
`);
    expect([...mission.stopovers]).toEqual(['Aera']);
    expect([...mission.visitedStopovers]).toEqual(['Other']);
  });

  it('parses mark with its explicit and unmarked forms', () => {
    const mission = parseOne(`
mission "Test Marks"
	mark "Procyon"
	mark "Already Gone" unmarked
`);
    expect([...mission.markedSystems]).toEqual(['Procyon']);
    expect([...mission.unmarkedSystems]).toEqual(['Already Gone']);
  });

  it('parses the LocationFilter forms (Mission.cpp:327-328, :336-337)', () => {
    const warnings: string[] = [];
    const mission = parseOne(`
mission "Test Filters"
	waypoint
		system "Alpha Centauri"
	stopover
		planet "Aera"
`, new ConditionsStore(), (m) => warnings.push(m));
    // The filter language is modeled now (gap #8): each form parses into its
    // filter list, and the picks resolve at instantiate (instantiateLocation).
    expect(warnings).toEqual([]);
    expect(mission.waypointFilters.length).toBe(1);
    expect([...mission.waypointFilters[0].systems]).toEqual(['Alpha Centauri']);
    expect(mission.stopoverFilters.length).toBe(1);
    expect([...mission.stopoverFilters[0].planets]).toEqual(['Aera']);
  });

  it('parses on enter/on land named and generic, on waypoint/on stopover', () => {
    const mission = parseOne(`
mission "Test Triggers"
	on enter "SysA"
		log "Entered SysA."
	on enter
		log "Entered somewhere."
	on land "Aera"
		log "Landed on Aera."
	on waypoint
		log "Waypoint done."
	on stopover
		log "Stopover done."
`);
    expect(mission.onEnter.has('SysA')).toBe(true);
    expect(mission.genericOnEnter.length).toBe(1);
    expect(mission.onLand.has('Aera')).toBe(true);
    expect(mission.onWaypoint).not.toBeNull();
    expect(mission.onStopover).not.toBeNull();
  });

  it('parses the generic on-enter/on-land LocationFilter children (MissionAction.cpp:112-125)', () => {
    const warnings: string[] = [];
    const mission = parseOne(`
mission "Test Generic Filter"
	on enter
		system
			attributes "rim"
		log "Entered the rim."
`, new ConditionsStore(), (m) => warnings.push(m));
    // GameAction carries the system/planet filters (MissionAction.cpp:112-125)
    // and canBeDone matches them against the player's location (:295-300).
    expect(warnings).toEqual([]);
    const enter = mission.genericOnEnter[0];
    expect(enter.systemFilter.isEmpty).toBe(false);
    expect(enter.systemFilter.attributes).toEqual([['rim']]);
    expect(enter.logEntries.length).toBe(1);
  });

  it('the real Delve [2.1] mark and on-enter parse silently (intro missions.txt:2199, :2211-2212)', () => {
    const player = freshPilot();
    const warnings: string[] = [];
    const pool = parseIntroMissionPool(introRoot(), player.conditions, (m) => warnings.push(m));
    // No warning mentions the Delve line's mark / on-enter keys anymore —
    // gap #8 parses the whole intro file silently now (MissionLine.test.ts
    // pins the count at 0).
    expect(warnings.some(w => w.includes('Delve Intro [2.1'))).toBe(false);
    const mission = pool.missions.find(m => m.name === 'Delve Intro [2.1 Interceptor]')!;
    expect([...mission.markedSystems]).toEqual(['Procyon']);
    expect(mission.unmarkedSystems.size).toBe(0);
    const enter = mission.onEnter.get('Procyon');
    expect(enter).toBeDefined();
    // The on-enter action carries the unmark (GameAction.cpp:231-235).
    expect(enter!.unmarks).toEqual(['Procyon']);
    expect(enter!.marks).toEqual([]);
  });
});

describe('The completion gate — IsSatisfied emptiness (Mission.cpp:1109-1110)', () => {
  it('a waypoint mission cannot complete at the destination until every waypoint is entered', () => {
    const player = freshPilot();
    const mission = parseOne(`
mission "Test Waypoint Gate"
	source "A"
	destination "B"
	waypoint "SysA"
	waypoint "SysB"
`);
    player.acceptMission(mission);
    expect(mission.isSatisfiedNow(player)).toBe(false);
    expect(mission.canCompleteAt('B', player)).toBe(false);
    // Enter the first: still gated.
    player.systemName = 'SysA';
    player.enterSystem('SysA');
    expect(mission.canCompleteAt('B', player)).toBe(false);
    // Enter the second: the gate opens.
    player.systemName = 'SysB';
    player.enterSystem('SysB');
    expect(mission.isSatisfiedNow(player)).toBe(true);
    expect(mission.canCompleteAt('B', player)).toBe(true);
    expect([...mission.visitedWaypoints]).toEqual(['SysA', 'SysB']);
    expect(mission.waypoints.size).toBe(0);
  });

  it('a stopover mission cannot complete until every stopover is landed on', () => {
    const player = freshPilot();
    const mission = parseOne(`
mission "Test Stopover Gate"
	source "A"
	destination "B"
	stopover "Aera"
	stopover "Other"
`);
    player.acceptMission(mission);
    expect(mission.canCompleteAt('B', player)).toBe(false);
    // Land on the first stopover: cleared, still gated.
    const events = player.checkLanded('Aera');
    expect(events).toEqual([]);
    expect(mission.stopovers.has('Aera')).toBe(false);
    expect(mission.visitedStopovers.has('Aera')).toBe(true);
    expect(mission.canCompleteAt('B', player)).toBe(false);
    // Land on the second: the gate opens — but completion still needs the
    // destination landing.
    player.checkLanded('Other');
    expect(mission.stopovers.size).toBe(0);
    expect(mission.canCompleteAt('B', player)).toBe(true);
    expect(player.checkLanded('B')[0].kind).toBe('completed');
  });
});

describe('Source-system pre-visit (Mission.cpp:1536-1538)', () => {
  it('a waypoint that is the player\'s system is already visited at accept', () => {
    const player = freshPilot(); // system Rutilicus
    const mission = parseOne(`
mission "Test Source Waypoint"
	waypoint "Rutilicus"
	waypoint "Elsewhere"
`);
    player.acceptMission(mission);
    expect(mission.waypoints.has('Rutilicus')).toBe(false);
    expect(mission.visitedWaypoints.has('Rutilicus')).toBe(true);
    expect(mission.waypoints.has('Elsewhere')).toBe(true);
    // The mission is not gated by the pre-visited system.
    expect(mission.isSatisfiedNow(player)).toBe(false); // Elsewhere remains
  });
});

describe('Once-per-action semantics (Mission.cpp:1848-1892, :1281-1287)', () => {
  it('on enter fires once per action, even entering the system twice', () => {
    const player = freshPilot();
    const mission = parseOne(`
mission "Test Enter Once"
	on enter "SysA"
		log "Entered SysA."
`);
    player.acceptMission(mission);
    player.systemName = 'SysA';
    player.enterSystem('SysA');
    expect(player.logbook.length).toBe(1);
    player.enterSystem('SysA');
    player.enterSystem('SysA');
    expect(player.logbook.length).toBe(1);
  });

  it('the specific on enter wins; a spent specific falls through to the generic', () => {
    const player = freshPilot();
    const mission = parseOne(`
mission "Test Enter Specific Generic"
	on enter "SysA"
		log "Specific."
	on enter
		log "Generic."
`);
    player.acceptMission(mission);
    player.systemName = 'SysA';
    player.enterSystem('SysA');
    // The specific fired; the generic did not.
    expect(player.logbook.map(e => e.paragraphs.join(' '))).toEqual(['Specific.']);
    // A different system: the generic fires.
    player.systemName = 'SysB';
    player.enterSystem('SysB');
    expect(player.logbook.map(e => e.paragraphs.join(' '))).toEqual(['Specific.', 'Generic.']);
    // Re-enter SysA: the specific is spent — the reference's Enter falls
    // through to the generic loop (Mission.cpp:1852-1866), which is spent
    // too; nothing fires.
    player.systemName = 'SysA';
    player.enterSystem('SysA');
    expect(player.logbook.length).toBe(2);
  });

  it('on waypoint fires only when the last waypoint is entered', () => {
    const player = freshPilot();
    const mission = parseOne(`
mission "Test Waypoint Action"
	waypoint "SysA"
	waypoint "SysB"
	on waypoint
		log "All waypoints done."
`);
    player.acceptMission(mission);
    player.systemName = 'SysA';
    player.enterSystem('SysA');
    expect(player.logbook.length).toBe(0);
    player.systemName = 'SysB';
    player.enterSystem('SysB');
    expect(player.logbook.map(e => e.paragraphs.join(' '))).toEqual(['All waypoints done.']);
  });

  it('on stopover fires only when the last stopover is landed on', () => {
    const player = freshPilot();
    const mission = parseOne(`
mission "Test Stopover Action"
	destination "B"
	stopover "Aera"
	stopover "Other"
	on stopover
		log "All stopovers done."
`);
    player.acceptMission(mission);
    player.checkLanded('Aera');
    expect(player.logbook.length).toBe(0);
    player.checkLanded('Other');
    expect(player.logbook.map(e => e.paragraphs.join(' '))).toEqual(['All stopovers done.']);
  });

  it('on land fires once on landing (0 uses at this pin, parsed per the grammar)', () => {
    const player = freshPilot();
    const mission = parseOne(`
mission "Test Land Once"
	destination "B"
	on land "Aera"
		log "Landed on Aera."
`);
    player.acceptMission(mission);
    player.checkLanded('Aera');
    expect(player.logbook.map(e => e.paragraphs.join(' '))).toEqual(['Landed on Aera.']);
    // Landing again: the action is spent (didLand, Mission.h:320).
    player.checkLanded('Aera');
    expect(player.logbook.length).toBe(1);
    // A landing elsewhere: the named action does not fire.
    player.checkLanded('C');
    expect(player.logbook.length).toBe(1);
  });

  it('a left-behind escorted ship blocks the stopover clear (Mission.cpp:1272-1277)', () => {
    const player = freshPilot();
    const mission = parseOne(`
mission "Test Left Behind"
	destination "B"
	stopover "Aera"
	npc accompany save
		ship "Freighter" "Faithful"
`);
    player.acceptMission(mission);
    // The escort is elsewhere: IsLeftBehind (NPC.cpp:583-596).
    mission.npcs[0].ships[0].system = 'Elsewhere';
    const events = player.checkLanded('Aera');
    expect(events.length).toBe(1);
    expect(events[0].kind).toBe('left-behind');
    // The stopover stays — the landing cleared nothing.
    expect(mission.stopovers.has('Aera')).toBe(true);
    expect(mission.visitedStopovers.size).toBe(0);
    expect(player.checkLanded('B')).toEqual([]); // no completion: gated
    // The escort arrives: the landing clears the stopover, and the
    // destination landing completes.
    mission.npcs[0].ships[0].system = player.systemName;
    expect(player.checkLanded('Aera')).toEqual([]);
    expect(mission.stopovers.size).toBe(0);
    expect(player.checkLanded('B')[0].kind).toBe('completed');
  });
});

describe('The visible delta — Delve Intro [2.1 Interceptor] (intro missions.txt:2193-2219)', () => {
  it('accept marks Procyon; the jump in runs on-enter → unmark; the mark gates nothing', () => {
    const player = freshPilot();
    const pool = poolFor(player);
    player.conditions.add('Delve Intro [2 Interceptor]: done', 1);
    const mission = pool.missions.find(m => m.name === 'Delve Intro [2.1 Interceptor]')!;
    player.acceptMission(mission);

    // Accept puts a waypoint-colored pointer on Procyon (mark "Procyon").
    expect(mission.markedSystems.has('Procyon')).toBe(true);
    let markers = buildMissionMarkers(player, new Map(), m => m.title);
    expect(markers.some(k => k.kind === 'marked' && k.system === 'Procyon')).toBe(true);

    // Jumping into Procyon runs on enter "Procyon" → unmark "Procyon".
    player.systemName = 'Procyon';
    player.enterSystem('Procyon');
    expect(mission.markedSystems.has('Procyon')).toBe(false);
    expect(mission.unmarkedSystems.has('Procyon')).toBe(true);
    // The pointer is gone.
    markers = buildMissionMarkers(player, new Map(), m => m.title);
    expect(markers.some(k => k.kind === 'marked' && k.system === 'Procyon')).toBe(false);

    // The mark NEVER gated completion — the gates are the destination
    // Relic + require "Silicon" 5 (:2218) + the on-visit dialog. Before
    // and after the unmark, the completion answer is the same. The gate
    // reads the outfit holdings (Silicon is the harvest outfit
    // harvesting.txt:178 defines — measured 2026-12-06).
    expect(mission.canCompleteAt('Relic', player)).toBe(false); // no silicon
    player.cargo.add('Silicon', 5, player.today());
    expect(mission.canCompleteAt('Relic', player)).toBe(true);
    expect(mission.canCompleteAt('Procyon', player)).toBe(false); // wrong planet
  });

  it('the on-enter action fires once — re-entering Procyon keeps it unmarked', () => {
    const player = freshPilot();
    const pool = poolFor(player);
    player.conditions.add('Delve Intro [2 Interceptor]: done', 1);
    const mission = pool.missions.find(m => m.name === 'Delve Intro [2.1 Interceptor]')!;
    player.acceptMission(mission);
    player.systemName = 'Procyon';
    player.enterSystem('Procyon');
    player.enterSystem('Procyon');
    expect(mission.unmarkedSystems.has('Procyon')).toBe(true);
    // Re-marking through the mark key would re-mark (Mission.cpp:870-877).
    mission.mark(['Procyon']);
    expect(mission.markedSystems.has('Procyon')).toBe(true);
    expect(mission.unmarkedSystems.has('Procyon')).toBe(false);
  });
});

describe('Stopover on a spaceport-less planet (Mission.cpp:1552-1556)', () => {
  // Aera: planet Aera (map planets.txt:64), object Aera (map systems.txt:
  // 26653 — top-level, landable in this build), and NO spaceport node —
  // the reference allows stopovers on planets without a spaceport (its
  // filter form's PickPlanet passes allowSpaceport = false; the explicit
  // form accepts any valid planet).
  it('clears on landing even though the planet has no spaceport', () => {
    // The oracle: the real file carries no spaceport for Aera.
    const root = parseData(readFileSync(PLANETS_FILE, 'utf8'));
    const aera = root.children.find(n => n.tokenOr(0) === 'planet' && n.tokenOr(1) === 'Aera');
    expect(aera).toBeDefined();
    expect(aera!.children.some(c => c.tokenOr(0) === 'spaceport')).toBe(false);

    const player = freshPilot();
    const mission = parseOne(`
mission "Test Spaceportless Stopover"
	source "A"
	destination "B"
	stopover "Aera"
`);
    player.acceptMission(mission);
    expect(mission.canCompleteAt('B', player)).toBe(false);
    player.checkLanded('Aera');
    expect(mission.stopovers.size).toBe(0);
    expect(mission.visitedStopovers.has('Aera')).toBe(true);
    expect(player.checkLanded('B')[0].kind).toBe('completed');
  });
});

describe('Text substitutions (Mission.cpp:1672-1690)', () => {
  it('fills <waypoints>/<stopovers>/<planet stopovers>/<marks> like Format::List', () => {
    const mission = parseOne(`
mission "Test Substitutions"
	waypoint "SysA"
	waypoint "SysB"
	stopover "Aera"
	stopover "Other"
	mark "SysC"
`);
    mission.fillTextSubstitutions((planet) =>
      planet === 'Aera' ? 'Alpha Centauri' : 'Other System');
    expect(mission.textSubs.get('<waypoints>')).toBe('SysA and SysB');
    expect(mission.textSubs.get('<stopovers>')).toBe(
      'Aera in the Alpha Centauri system and Other in the Other System system');
    expect(mission.textSubs.get('<planet stopovers>')).toBe('Aera and Other');
    expect(mission.textSubs.get('<marks>')).toBe('SysC');
  });

  it('an unresolvable planet keeps its bare name in <stopovers>', () => {
    const mission = parseOne(`
mission "Test Unknown Stopover"
	stopover "Nowhere"
`);
    mission.fillTextSubstitutions(() => undefined);
    expect(mission.textSubs.get('<stopovers>')).toBe('Nowhere');
  });

  it('the lists are the ones at capture time — cleared sets drop their key', () => {
    const mission = parseOne(`
mission "Test Baked Lists"
	waypoint "SysA"
`);
    mission.fillTextSubstitutions(() => undefined);
    expect(mission.textSubs.get('<waypoints>')).toBe('SysA');
    // The reference bakes at Instantiate; a later clear does not rewrite
    // the captured list (the model's accept-time capture).
    mission.takeWaypoint('SysA');
    expect(mission.textSubs.get('<waypoints>')).toBe('SysA');
  });

  it('formatList joins like the reference (text/Format.h:133-149)', () => {
    expect(formatList([])).toBe('');
    expect(formatList(['A'])).toBe('A');
    expect(formatList(['A', 'B'])).toBe('A and B');
    expect(formatList(['A', 'B', 'C'])).toBe('A, B, and C');
    expect(formatList(['A', 'B', 'C', 'D'])).toBe('A, B, C, and D');
  });
});

describe('Tracked systems (Personality.cpp:106; Mission.cpp:848-866)', () => {
  // No intro npc block carries the "tracked" personality token — the
  // derivation is proven synthetically; the full personality catalog rides
  // on coverage (#8).
  it('a tracked NPC\'s system is tracked from accept, following its ships', () => {
    const player = freshPilot(); // system Rutilicus
    const mission = parseOne(`
mission "Test Tracked"
	source "A"
	npc
		personality tracked
		ship "Freighter" "Slow Pole"
`);
    expect(mission.hasTrackedNpcs).toBe(true);
    player.acceptMission(mission);
    // The ships are placed into the NPC's home system at instantiate
    // (NPC.cpp:674-693) — the origin, the block names none.
    expect([...mission.trackedSystems]).toEqual(['Rutilicus']);

    // A JUMP event for the NPC's ship recalculates (Mission.cpp:1479-1486).
    const ship = mission.npcs[0].ships[0];
    ship.system = 'Elsewhere';
    mission.doShipEvent({ ship, type: SHIP_EVENT.JUMP, actorIsPlayer: false }, player.systemName);
    expect([...mission.trackedSystems]).toEqual(['Elsewhere']);

    // Destroyed: every tracked ship gone — the tracking latches off
    // (Mission.cpp:862-865).
    ship.destroyed = true;
    mission.doShipEvent({ ship, type: SHIP_EVENT.DESTROY, actorIsPlayer: false }, player.systemName);
    expect(mission.trackedSystems.size).toBe(0);
    expect(mission.hasTrackedNpcs).toBe(false);
    // The latched-off mission ignores further recalculations.
    ship.destroyed = false;
    ship.system = 'Rutilicus';
    mission.recalculateTrackedSystems();
    expect(mission.trackedSystems.size).toBe(0);
  });

  it('a mission without a tracked NPC never tracks', () => {
    const player = freshPilot();
    const mission = parseOne(`
mission "Test Not Tracked"
	npc
		personality timid
		ship "Freighter" "Slow Pole"
`);
    expect(mission.hasTrackedNpcs).toBe(false);
    player.acceptMission(mission);
    mission.recalculateTrackedSystems();
    expect(mission.trackedSystems.size).toBe(0);
  });
});

describe('Map markers — the four kinds, the cap and the angle accounting', () => {
  // A pilot with one synthetic mission whose destination, waypoint,
  // stopover, mark and tracked system all resolve to the same system.
  function allKindsOn(player: PlayerInfo, system: string): Mission {
    const mission = parseOne(`
mission "Test All Kinds"
	source "A"
	destination "P"
	waypoint "${system}"
	stopover "Q"
	mark "${system}"
	npc
		personality tracked
		ship "Freighter" "Slow Pole"
`);
    player.acceptMission(mission);
    // The tracked NPC's ship is in the system; the recalculation picks it
    // up (accept already recalculated — the ship was placed at the origin).
    mission.npcs[0].ships[0].system = system;
    mission.recalculateTrackedSystems();
    return mission;
  }

  it('emits destination + the four waypoint-color kinds, 30° per pointer', () => {
    const player = freshPilot();
    allKindsOn(player, 'SysX');
    const index = new Map([['P', 'SysX'], ['Q', 'SysX']]);
    const markers = buildMissionMarkers(player, index, m => m.title);
    expect(markers.map(m => [m.kind, m.system, m.angleIndex])).toEqual([
      ['destination', 'SysX', 1],
      ['waypoint', 'SysX', 2],
      ['stopover', 'SysX', 3],
      ['marked', 'SysX', 4],
      ['tracked', 'SysX', 5],
    ]);
    // The destination rung reads the mission's satisfiability — and the
    // un-entered waypoint keeps it unsatisfied (the IsSatisfied gate,
    // Mission.cpp:1109-1110).
    expect(markers[0].satisfied).toBe(false);
    // Clearing the waypoint is not enough — the stopover gates too.
    player.systemName = 'SysX';
    player.enterSystem('SysX');
    player.checkLanded('Q');
    const after = buildMissionMarkers(player, index, m => m.title);
    expect(after[0].satisfied).toBe(true);
    // The waypoint and stopover pointers are gone (the sets emptied) —
    // mark and tracked remain, re-indexed.
    expect(after.map(m => m.kind)).toEqual(['destination', 'marked', 'tracked']);
    expect(after.map(m => m.angleIndex)).toEqual([1, 2, 3]);
  });

  it('caps at 12 pointers per system (MapPanel.cpp:195, :204-207)', () => {
    const player = freshPilot();
    // The reference's sets dedupe by system (std::set<const System *>), so
    // the cap contends ACROSS missions: 13 missions, each with a
    // destination pointer and a waypoint pointer on the same system — 26
    // pointers for 12 slots.
    for (let i = 0; i < 13; ++i) {
      const mission = parseOne(`
mission "Test Cap ${i}"
	source "A"
	destination "P${i}"
	waypoint "SysX"
`);
      player.acceptMission(mission);
    }
    const index = new Map(Array.from({ length: 13 }, (_, i) => [`P${i}`, 'SysX']));
    const markers = buildMissionMarkers(player, index, m => m.title);
    expect(markers.length).toBe(MAX_MISSION_POINTERS_DRAWN);
    expect(markers.map(m => m.angleIndex)).toEqual(
      Array.from({ length: MAX_MISSION_POINTERS_DRAWN }, (_, i) => i + 1));
    expect(markers.every(m => m.system === 'SysX')).toBe(true);
    // A different system is unaffected (its own counter).
    const other = parseOne(`
mission "Test Cap Other"
	source "A"
	destination "R"
`);
    player.acceptMission(other);
    const all = buildMissionMarkers(player, new Map([['R', 'SysY']]), m => m.title);
    expect(all.some(m => m.system === 'SysY' && m.angleIndex === 1)).toBe(true);
  });

  it('the reservation shape: maximumActive = max(12/2, 12 − jobs) — 0 jobs here', () => {
    // The job pointers (gap #6) would reserve half the cap; with zero of
    // them the destination pointer's cap is the full 12 — the accounting
    // shape (MapPanel.cpp:97-101) is exercised by the cap test above.
    expect(MAX_MISSION_POINTERS_DRAWN).toBe(12);
  });

  it('an invisible mission draws nothing', () => {
    const player = freshPilot();
    const mission = parseOne(`
mission "Test Invisible Marks"
	invisible
	mark "SysX"
`);
    player.acceptMission(mission);
    expect(buildMissionMarkers(player, new Map(), m => m.title)).toEqual([]);
  });
});

describe('mark/unmark GameActions (GameAction.cpp:226-235, :476-499)', () => {
  it('parses the bare and named-mission forms', () => {
    const root = parseData(`
	mark "SysA"
	unmark "SysB"
	mark "SysC" "Other Mission"
	unmark "SysD" "Other Mission"
`);
    const action = GameAction.parse(root, new ConditionsStore());
    expect(action.marks).toEqual(['SysA']);
    expect(action.unmarks).toEqual(['SysB']);
    expect(action.marksOther.get('Other Mission')).toEqual(['SysC']);
    expect(action.unmarkOther.get('Other Mission')).toEqual(['SysD']);
    expect(action.isEmpty()).toBe(false);
  });

  it('Mission.mark/unmark follow the reference (Mission.cpp:870-886)', () => {
    const mission = new Mission(new ConditionsStore());
    mission.mark(['SysA', 'SysB']);
    expect([...mission.markedSystems]).toEqual(['SysA', 'SysB']);
    // Unmark records only what was actually marked.
    mission.unmark(['SysB', 'SysC']);
    expect([...mission.markedSystems]).toEqual(['SysA']);
    expect([...mission.unmarkedSystems]).toEqual(['SysB']);
    // Mark re-marks and erases from unmarked.
    mission.mark(['SysB']);
    expect([...mission.markedSystems]).toEqual(['SysA', 'SysB']);
    expect(mission.unmarkedSystems.has('SysB')).toBe(false);
  });

  it('applyMarks lands the caller\'s marks on the owning mission', () => {
    const player = freshPilot();
    const owner = parseOne(`
mission "Test Mark Owner"
	on enter "SysA"
		mark "SysX"
		unmark "SysY"
	mark "SysY"
`);
    const other = parseOne(`
mission "Test Mark Other"
`);
    player.acceptMission(owner);
    player.acceptMission(other);
    // The mission-level mark stands; the on-enter action moves SysY.
    expect(owner.markedSystems.has('SysY')).toBe(true);
    player.systemName = 'SysA';
    player.enterSystem('SysA');
    expect(owner.markedSystems.has('SysX')).toBe(true);
    expect(owner.markedSystems.has('SysY')).toBe(false);
    expect(owner.unmarkedSystems.has('SysY')).toBe(true);
    // The named-mission form lands on the named mission.
    const action = GameAction.parse(parseData(`
mark "SysZ" "Test Mark Other"
`), player.conditions);
    action.applyMarks(null, player.acceptedMissions);
    expect(other.markedSystems.has('SysZ')).toBe(true);
    expect(owner.markedSystems.has('SysZ')).toBe(false);
  });

  it('a failed mission runs no on-enter action (CanBeDone, MissionAction.cpp:257-258)', () => {
    const player = freshPilot();
    const mission = parseOne(`
mission "Test Failed Enter"
	on enter "SysA"
		log "Should not fire."
`);
    player.acceptMission(mission);
    mission.failed = true;
    player.systemName = 'SysA';
    player.enterSystem('SysA');
    expect(player.logbook.length).toBe(0);
  });
});

describe('The deadline blink (MapPanel.cpp:216-230)', () => {
  it('blinkMissionIndicator mirrors the reference', () => {
    // No deadline (or a failed mission): never blinks, stays on the ok rung.
    expect(blinkMissionIndicator(null, 0)).toEqual({ blink: false, ok: true });
    expect(blinkMissionIndicator(null, 7)).toEqual({ blink: false, ok: true });
    // daysLeft 3: factor 3 — blink on step % 30 > 15.
    expect(blinkMissionIndicator(3, 15).blink).toBe(false);
    expect(blinkMissionIndicator(3, 16).blink).toBe(true);
    expect(blinkMissionIndicator(3, 29).blink).toBe(true);
    expect(blinkMissionIndicator(3, 30).blink).toBe(false);
    // The satisfied rung gates on daysLeft > 0.
    expect(blinkMissionIndicator(1, 0).ok).toBe(true);
    expect(blinkMissionIndicator(0, 0).ok).toBe(false);
    // The factor clamps: 100 days → factor 6 (step % 60 > 30)...
    expect(blinkMissionIndicator(100, 30).blink).toBe(false);
    expect(blinkMissionIndicator(100, 31).blink).toBe(true);
    // ...and daysLeft ≤ 0 clamps to 1 (step % 10 > 5).
    expect(blinkMissionIndicator(-2, 5).blink).toBe(false);
    expect(blinkMissionIndicator(-2, 6).blink).toBe(true);
  });

  it('remainingDeadlineDays is deadline − today + 1 (PlayerInfo.cpp:2272-2315)', () => {
    const player = freshPilot();
    const today = player.date!;
    const mission = parseOne(`
mission "Test Deadline Days"
	deadline 20 11 3013
`);
    expect(player.remainingDeadlineDays(mission)).toBe(
      mission.deadline!.daysSinceEpoch() - today.daysSinceEpoch() + 1);
    // No deadline: null (the reference's RemainingDeadline 0 default never
    // feeds the blink — BlinkMissionIndicator checks Deadline() first).
    expect(player.remainingDeadlineDays(new Mission(player.conditions))).toBeNull();
  });

  it('the marker carries daysLeft only for a live deadline mission', () => {
    const player = freshPilot();
    const live = parseOne(`
mission "Test Blink Live"
	source "A"
	destination "P"
	deadline 20 11 3013
`);
    const failed = parseOne(`
mission "Test Blink Failed"
	source "A"
	destination "Q"
	deadline 1 1 3000
`);
    failed.failed = true;
    player.acceptMission(live);
    player.acceptMission(failed);
    const index = new Map([['P', 'SysP'], ['Q', 'SysQ']]);
    const markers = buildMissionMarkers(player, index, m => m.title);
    const liveMarker = markers.find(m => m.system === 'SysP')!;
    const failedMarker = markers.find(m => m.system === 'SysQ')!;
    expect(liveMarker.daysLeft).not.toBeNull();
    expect(failedMarker.daysLeft).toBeNull();
  });
});