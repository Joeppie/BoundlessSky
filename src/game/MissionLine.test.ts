// The starter quest line, headless — the structure that makes the mission
// lifecycle testable beyond e2e.
//
// Every test here runs the same pieces the app runs, with no DOM and no
// network: the reference's real `intro missions.txt` (parsed with the game's
// parser), the game's mission model (Mission/MissionPool), and the game's
// PlayerInfo lifecycle (accept → land → complete/fail/visit). The whole
// New Boston line — Intro [0] → [1] → [2] → [3] in both the Transport and
// the Freighter tier — is walked end to end against the data file, exactly
// the way the e2e walks it through the UI, but at the class-behavior level
// (state, fields, conditions), per the repo's test convention.
//
// The reference has no unit tests of its own for Mission (its coverage is
// integration scenarios over the condition machinery — see docs/PARITY.md);
// these tests are the mirror of that integration layer, data-oracle'd like
// the reference's tests are.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import { parseIntroMissionPool, buildMissionPool, type MissionPool } from '../data/MissionData.ts';
import { REGISTRY_FILES, buildMissionRegistry } from '../data/MissionRegistry.ts';
import { Mission, parseMission } from './Mission.ts';
import { SHIP_EVENT } from './NPC.ts';
import { pickMissionOffer, buildOfferList, sortMissionOffers, PLANET_MENU_SURFACE } from './MissionPool.ts';
import { ConditionsStore } from './ConditionsStore.ts';
import { PlayerInfo } from './PlayerInfo.ts';
import { PilotProfile } from './PilotProfile.ts';
import { StartConditions } from './StartConditions.ts';
import { parseShip } from './Ship.ts';

const INTRO_FILE = 'endless-sky/data/human/intro missions.txt';
const SHIPS_FILE = 'endless-sky/data/human/ships.txt';
const STARTS_FILE = 'endless-sky/data/starts.txt';

function introRoot() {
  return parseData(readFileSync(INTRO_FILE, 'utf8'));
}

// The real default start (starts.txt): date 16 11 3013, system Rutilicus,
// planet New Boston, and the "start: default" condition the line gates on.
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

// A fresh default-start pilot, placed like the app places one: named, dated
// (the reference advances the date when it places the player) and at New
// Boston. No ship yet — the shipyard is the next step of the start flow.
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

// A single pick: build the offerable list for the planet (the CreateMissions
// equivalent — PlayerInfo.cpp:4839-4876, evaluated once per landing) and pick
// from it (the MissionToOffer equivalent — :2554-2568) on the planet menu's
// surface — the spaceport and landing endpoints (the menu stands in for the
// reference's two panels; the shipyard guards ride the built list but the
// menu never offers them). Mirrors the app's two-phase offer step. Tests that
// pick repeatedly at one planet build the list ONCE and pick from the same
// list — the once-per-landing roll semantics are pinned by "the random gate
// rolls at the visit build, not per pick".
function pickAt(pool: MissionPool, planet: string, player: PlayerInfo) {
  return pickMissionOffer(buildOfferList(pool, planet, player), player, PLANET_MENU_SURFACE);
}

// The credit total a full transport-line walk pays out: Intro [0] 10000 +
// [1] 40000 + [2] 20000 + [3] 30000 (intro missions.txt:602, 638, 670, 695).
const TRANSPORT_PAYMENTS = 10000 + 40000 + 20000 + 30000;

describe('The mission pool (intro missions.txt)', () => {
  it('parses every mission and indexes every conversation', () => {
    const player = freshPilot();
    const pool = poolFor(player);
    expect(pool.missions.length).toBeGreaterThan(40);
    // The conversations the line's offers and completions name.
    for (const name of ['intro mission', 'mission intro end', 'end of intro missions', 'intro ingot', 'mining intro']) {
      expect(pool.conversationNodes.has(name), `conversation "${name}"`).toBe(true);
    }
    // Every mission of the line is present — nothing is hardcoded to a name.
    for (const name of [
      'Intro [0]', 'Intro [0 Fighter]', 'Intro [0 Drone]', 'Intro [0 Jackal]',
      'Intro [1 Transport]', 'Intro [2 Transport]', 'Intro [3 Transport]',
      'Intro [1 Freighter]', 'Intro [2 Freighter]', 'Intro [3 Freighter]',
      'Intro [1 Interceptor]', 'Intro [2 Interceptor]', 'Intro [2.1 Interceptor]', 'Intro [3 Interceptor]',
      'Midgard Intro [0]', 'Mainsail Intro [0]', 'Delve Intro [0]',
    ]) {
      expect(pool.missions.some(m => m.name === name), `mission "${name}"`).toBe(true);
    }
  });

  it('parses Intro [0] the way the reference defines it', () => {
    const player = freshPilot();
    const pool = poolFor(player);
    const intro = pool.missions.find(m => m.name === 'Intro [0]')!;
    expect(intro.source).toBe('New Boston');
    expect(intro.destination).toBe('New Greenland');
    expect(intro.passengers).toBe(1);
    expect(intro.landing).toBe(true);
    expect(intro.location).toBe('landing');
    expect(intro.onOfferConversation).toBe('intro mission');
    expect(intro.onComplete.payment).toBe(10000);
    expect(intro.onCompleteConversation).toBe('mission intro end');
    // The on-accept logs: the plain one and the Minor People special.
    expect(intro.onAccept.logEntries.length).toBe(1);
    expect(intro.onAccept.specialLogEntries.get('Minor People')?.has('James')).toBe(true);
  });

  it('parses the tier missions: priority, blocked text, cargo and deadlines', () => {
    const player = freshPilot();
    const pool = poolFor(player);
    const byName = (name: string) => pool.missions.find(m => m.name === name)!;

    const transport = byName('Intro [1 Transport]');
    expect(transport.priority).toBe(true);
    expect(transport.blocked).toContain('<capacity>');
    // Its offer conversation is inline in the mission node, not a stock one.
    expect(transport.onOfferConversation).toBeNull();
    expect(transport.onOfferConversationNode).not.toBeNull();

    const freighter = byName('Intro [2 Freighter]');
    expect(freighter.cargoName).toBe('raw eel');
    expect(freighter.cargoSize).toBe(34);
    // The bare `deadline`: multiplier 2, no base (Mission.cpp:182-190).
    expect(freighter.deadlineBase).toBe(0);
    expect(freighter.deadlineMultiplier).toBe(2);
    expect(freighter.deadline).toBeNull();

    // The invalid-start guards are shipyard-location and invisible — the
    // planet menu's offer step (location-filtered) never picks them.
    const fighterGuard = byName('Intro [0 Fighter]');
    expect(fighterGuard.location).toBe('shipyard');
    expect(fighterGuard.invisible).toBe(true);
  });

  it('warns about the keys the model does not carry (the drift detector)', () => {
    const player = freshPilot();
    const warnings: string[] = [];
    parseIntroMissionPool(introRoot(), player.conditions, (m) => warnings.push(m));
    // The npc keys resolve into the NPC model (gap #3) — the escort line's
    // blocks parse silently now.
    expect(warnings.some(w => w.includes('npc'))).toBe(false);
    // The mark and on-enter keys resolve into the waypoint/mark model
    // (gap #4) — the Delve line's Procyon hint (intro missions.txt:2199,
    // :2211-2212) parses silently now.
    expect(warnings.some(w => w.includes('mark'))).toBe(false);
    expect(warnings.some(w => w.includes('"on" "enter"'))).toBe(false);
    // Gap #8 closes the file out: the 50 conversation fall-through warnings
    // (GameAction's else branch used to take the `conversation` and `dialog`
    // children as condition assignments) and the two `clearance` keys are
    // parsed grammar now (MissionAction.cpp:92-97, Mission.cpp:267-271). The
    // drift detector pins the intro file as fully modeled — a pin bump adding
    // an unparseable key shows up here. (History: 66 → 54 → 52 → 0.)
    expect(warnings.length).toBe(0);
    // The interceptor tier's escort mission carries its two npc blocks.
    const escort = parseIntroMissionPool(introRoot(), player.conditions).missions
      .find(m => m.name === 'Intro [1 Interceptor]')!;
    expect(escort.npcs.length).toBe(2);
  });

  it('resolves the file-level substitutions for the running start', () => {
    const player = freshPilot();
    const pool = poolFor(player);
    // The top-level `substitutions` node (intro missions.txt:2244-2250): the
    // finale's "<intro end suit>" — the default start's variant is the
    // textile-worker one, and it overrides the unconditional empty variant.
    expect(pool.substitutions.get('<intro end suit>')).toContain('lifelong textile worker');
  });
});

describe('Offer gating (CanOffer / CanAccept / the repeat cap)', () => {
  it('offers Intro [0] to a fresh pilot only once it can be accepted', () => {
    const player = freshPilot();
    const pool = poolFor(player);
    const intro = pool.missions.find(m => m.name === 'Intro [0]')!;

    // No ship: offerable (start: default, at New Boston) but not acceptable
    // ("total ships" > "ships: Fighter" + "ships: Drone" → 0 > 0 false), and
    // the mission carries no blocked message — the reference stays silent
    // (Mission.cpp:1187-1189).
    expect(intro.canOfferAt('New Boston', player)).toBe(true);
    expect(intro.canAccept(player)).toBe(false);
    expect(intro.blockedText(player)).toBe('');
    // The pick itself carries the reference's ships gate (PlayerInfo.cpp:
    // 2556-2557 — MissionToOffer returns null with no ships; HandleBlocked-
    // Missions the same, :2720-2721): nothing is offered and nothing is
    // blocked until the pilot owns a ship — the start flow's shipyard opens
    // over the planet menu (StartConditionsPanel.cpp:266-273) and the first
    // offer waits for it (PlanetPanel.cpp:186-198).
    expect(pickAt(pool, 'New Boston', player)).toBeNull();

    // A Fighter does not open the acceptance either (1 > 1 + 0 is false):
    // the mission is offered but not accepted — the blocked pick.
    player.grantShip(shipModel('Barb'), 'Fighter One');
    const blockedPick = pickAt(pool, 'New Boston', player);
    expect(blockedPick?.mission.name).toBe('Intro [0]');
    expect(blockedPick?.blocked).toBe(true);

    // A ship that is not a Fighter or a Drone opens the acceptance.
    player.grantShip(shipModel('Arrow'), 'Testbed');
    expect(intro.canAccept(player)).toBe(true);
    const ok = pickAt(pool, 'New Boston', player);
    expect(ok?.mission.name).toBe('Intro [0]');
    expect(ok?.blocked).toBe(false);
  });

  it('a Fighter-only fleet cannot accept Intro [0]', () => {
    const player = freshPilot();
    const pool = poolFor(player);
    player.grantShip(shipModel('Barb'), 'Fighter One');
    const intro = pool.missions.find(m => m.name === 'Intro [0]')!;
    // 1 total ship > 1 Fighter + 0 Drone → false.
    expect(intro.canOfferAt('New Boston', player)).toBe(true);
    expect(intro.canAccept(player)).toBe(false);
  });

  it('the offer never leaves the source planet', () => {
    const player = freshPilot();
    player.grantShip(shipModel('Arrow'), 'Testbed');
    const pool = poolFor(player);
    const intro = pool.missions.find(m => m.name === 'Intro [0]')!;
    expect(intro.canOfferAt('New Greenland', player)).toBe(false);
    expect(pickAt(pool, 'New Greenland', player)).toBeNull();
  });

  it('accepting or declining closes the mission for good (the repeat cap)', () => {
    const player = freshPilot();
    player.grantShip(shipModel('Arrow'), 'Testbed');
    const pool = poolFor(player);
    const intro = pool.missions.find(m => m.name === 'Intro [0]')!;

    player.acceptMission(intro);
    // Mission.cpp:1319-1320: ++offered, ++active.
    expect(player.conditions.get('Intro [0]: offered')).toBe(1);
    expect(player.conditions.get('Intro [0]: active')).toBe(1);
    // The cap: ": offered" >= repeat (1, the unique default) → never again.
    expect(intro.canOfferAt('New Boston', player)).toBe(false);

    // A declined mission writes the same ": offered" (Mission.cpp:1329-1330)
    // and is closed the same way.
    const player2 = freshPilot();
    player2.grantShip(shipModel('Arrow'), 'Testbed');
    const pool2 = poolFor(player2);
    const intro2 = pool2.missions.find(m => m.name === 'Intro [0]')!;
    player2.declineMission(intro2);
    expect(player2.conditions.get('Intro [0]: offered')).toBe(1);
    expect(player2.conditions.get('Intro [0]: declined')).toBe(1);
    expect(intro2.canOfferAt('New Boston', player2)).toBe(false);
  });

  it('a deferred mission writes no condition and stays offerable', () => {
    const player = freshPilot();
    player.grantShip(shipModel('Arrow'), 'Testbed');
    const pool = poolFor(player);
    const intro = pool.missions.find(m => m.name === 'Intro [0]')!;
    // DEFER (PlayerInfo.cpp:2835-2839): Do(DEFER) runs the on-defer action
    // and writes nothing — the mission is offered again at the next landing.
    expect(intro.canOfferAt('New Boston', player)).toBe(true);
    expect(player.conditions.get('Intro [0]: offered')).toBe(0);
  });

  it('the tier missions exclude each other through ": offered"', () => {
    const player = freshPilot();
    player.grantShip(shipModel('Arrow'), 'Testbed');
    player.conditions.add('Intro [0]: done', 1);
    const pool = poolFor(player);
    const byName = (name: string) => pool.missions.find(m => m.name === name)!;

    // The Transport tier opens: [0] done + a Transport ship, siblings unoffered.
    expect(byName('Intro [1 Transport]').canOfferAt('New Greenland', player)).toBe(true);
    expect(byName('Intro [1 Freighter]').canOfferAt('New Greenland', player)).toBe(false);

    // Once the Freighter sibling has been offered (accepted or declined),
    // the Transport tier closes — and so does the Interceptor's.
    player.conditions.add('Intro [1 Freighter]: offered', 1);
    expect(byName('Intro [1 Transport]').canOfferAt('New Greenland', player)).toBe(false);
    expect(byName('Intro [1 Interceptor]').canOfferAt('New Greenland', player)).toBe(false);
  });

  it('sorts offers the way SortMissions does: precedence, then the priority filter', () => {
    const store = new ConditionsStore();
    const mk = (name: string, priority: boolean, nonBlocking = false): Mission => {
      const m = new Mission(store);
      m.name = name;
      m.priority = priority;
      m.nonBlocking = nonBlocking;
      return m;
    };
    // Alphabetical (the data's map order), stable by descending precedence.
    const plain = sortMissionOffers([mk('B', false), mk('A', false), mk('C', false)]);
    expect(plain.map(m => m.name)).toEqual(['A', 'B', 'C']);
    // Any priority mission present: only priority + non-blocking survive
    // (PlayerInfo.cpp:120-160). The sort itself is by offer precedence (all
    // zero here → the alphabetical order stands); priority only filters.
    const filtered = sortMissionOffers([mk('B', false), mk('P', true), mk('N', false, true)]);
    expect(filtered.map(m => m.name)).toEqual(['N', 'P']);
  });
});

describe('The transport line, headless (New Boston → Hestia)', () => {
  // The full walk: offer → accept → land → complete at each hop, the credit
  // payments, the condition assignments and the on-complete conversations.
  it('walks Intro [0] → [1] → [2] → [3] to the end of the intro missions', () => {
    const player = freshPilot();
    // The start flow buys a ship before the first offer; the Shuttle (a
    // Transport with 6 bunks − 1 crew = 5) opens Intro [0]'s acceptance and
    // the Transport tier after it — and its bunks exactly fit the family of
    // five Intro [1 Transport] carries.
    player.grantShip(shipModel('Shuttle'), 'Testbed');
    const pool = poolFor(player);
    const creditsBefore = player.account.credits;

    // --- Intro [0]: New Boston → New Greenland ---------------------------
    let pick = pickAt(pool, 'New Boston', player);
    expect(pick?.mission.name).toBe('Intro [0]');
    expect(pick?.blocked).toBe(false);
    player.acceptMission(pick!.mission);
    expect(player.conditions.get('Intro [0]: active')).toBe(1);
    // The on-accept log entries landed in the logbook.
    expect(player.logbook.length).toBe(1);
    expect(player.specialLogs.get('Minor People')?.has('James')).toBe(true);

    // Landing anywhere else completes nothing.
    expect(player.checkLanded('Heartland')).toEqual([]);
    // Landing on the destination completes it: −active, +done, the payment,
    // the on-complete conversation.
    let events = player.checkLanded('New Greenland');
    expect(events.length).toBe(1);
    expect(events[0].kind).toBe('completed');
    if (events[0].kind !== 'completed') throw new Error('unreachable');
    expect(events[0].mission.name).toBe('Intro [0]');
    expect(events[0].conversationName).toBe('mission intro end');
    expect(pool.conversationNodes.has('mission intro end')).toBe(true);
    expect(player.conditions.get('Intro [0]: active')).toBe(0);
    expect(player.conditions.get('Intro [0]: done')).toBe(1);
    expect(player.account.credits).toBe(creditsBefore + 10000);
    expect(player.acceptedMissions).toEqual([]);

    // --- Intro [1 Transport]: New Greenland → New China ------------------
    pick = pickAt(pool, 'New Greenland', player);
    expect(pick?.mission.name).toBe('Intro [1 Transport]');
    expect(pick?.blocked).toBe(false);
    player.acceptMission(pick!.mission);
    // The family of five boards: the reservation occupies the bunks.
    expect(player.missionPassengers.get('Intro [1 Transport]')).toBe(5);
    events = player.checkLanded('New China');
    expect(events[0].kind).toBe('completed');
    expect(player.account.credits).toBe(creditsBefore + 10000 + 40000);

    // --- Intro [2 Transport]: New China → Earth --------------------------
    pick = pickAt(pool, 'New China', player);
    expect(pick?.mission.name).toBe('Intro [2 Transport]');
    player.acceptMission(pick!.mission);
    events = player.checkLanded('Earth');
    expect(events[0].kind).toBe('completed');
    expect(player.account.credits).toBe(creditsBefore + 10000 + 40000 + 20000);

    // --- Intro [3 Transport]: Earth → Hestia -----------------------------
    pick = pickAt(pool, 'Earth', player);
    expect(pick?.mission.name).toBe('Intro [3 Transport]');
    player.acceptMission(pick!.mission);
    events = player.checkLanded('Hestia');
    expect(events[0].kind).toBe('completed');
    if (events[0].kind !== 'completed') throw new Error('unreachable');
    expect(events[0].conversationName).toBe('end of intro missions');
    expect(player.account.credits).toBe(creditsBefore + TRANSPORT_PAYMENTS);
    // The finale's logs: the plain one and James's retirement entry.
    const james = player.specialLogs.get('Minor People')?.get('James');
    expect(james?.paragraphs.join(' ')).toContain('Hestia');

    // --- The line is closed ----------------------------------------------
    // Every step's ": offered" is at the cap: nothing re-offers, at any
    // planet of the line (the repeat cap, Mission.cpp:1029).
    for (const planet of ['New Boston', 'New Greenland', 'New China', 'Earth', 'Hestia']) {
      expect(pickAt(pool, planet, player), planet).toBeNull();
    }
    const done = ['Intro [0]', 'Intro [1 Transport]', 'Intro [2 Transport]', 'Intro [3 Transport]']
      .every(name => player.conditions.get(`${name}: done`) === 1);
    expect(done).toBe(true);
  });

  it('the freighter tier opens for a freighter pilot and pays its own sums', () => {
    const player = freshPilot();
    // Clipper (Light Freighter): opens Intro [0]'s acceptance, then the
    // Freighter tier — and only it (no Transport, no warship).
    player.grantShip(shipModel('Clipper'), 'Hold');
    const pool = poolFor(player);
    const creditsBefore = player.account.credits;

    let pick = pickAt(pool, 'New Boston', player);
    expect(pick?.mission.name).toBe('Intro [0]');
    player.acceptMission(pick!.mission);
    player.checkLanded('New Greenland');

    pick = pickAt(pool, 'New Greenland', player);
    expect(pick?.mission.name).toBe('Intro [1 Freighter]');
    player.acceptMission(pick!.mission);
    // The cargo substitutions the offer text fills from.
    const mission = pick!.mission;
    expect(mission.cargoName).toBe('vaccines');
    expect(mission.cargoSize).toBe(48);
    const events = player.checkLanded('Heartland');
    expect(events[0].kind).toBe('completed');
    expect(player.account.credits).toBe(creditsBefore + 10000 + 30000);

    // Intro [2 Freighter] at Heartland carries the rush-delivery deadline.
    pick = pickAt(pool, 'Heartland', player);
    expect(pick?.mission.name).toBe('Intro [2 Freighter]');
  });
});

describe('Deadlines (Intro [2 Freighter])', () => {
  // The reference resolves a relative deadline at instantiation/accept from
  // the jump count (Mission.cpp:1639-1640) and fails the mission when the
  // date crosses it (CheckDeadline, Mission.cpp:956). The jump count comes
  // from the star map in the app; here it is passed directly.
  function freighterPilot(): { player: PlayerInfo; pool: MissionPool; mission: Mission } {
    const player = freshPilot();
    player.grantShip(shipModel('Clipper'), 'Hold');
    const pool = poolFor(player);
    const intro = pool.missions.find(m => m.name === 'Intro [0]')!;
    player.acceptMission(intro);
    player.checkLanded('New Greenland');
    const pick = pickAt(pool, 'New Greenland', player);
    expect(pick?.mission.name).toBe('Intro [1 Freighter]');
    player.acceptMission(pick!.mission);
    player.checkLanded('Heartland');
    const rush = pickAt(pool, 'Heartland', player);
    expect(rush?.mission.name).toBe('Intro [2 Freighter]');
    return { player, pool, mission: rush!.mission };
  }

  it('resolves the bare deadline from the jump count at accept', () => {
    const { player, mission } = freighterPilot();
    const today = player.date!;
    // acceptMission resolves it: today + base + multiplier × jumps.
    player.acceptMission(mission, 3);
    expect(mission.deadline).not.toBeNull();
    // The deadline is six days out (multiplier 2 × 3 jumps).
    const days = mission.deadline!.daysSinceEpoch() - today.daysSinceEpoch();
    expect(days).toBe(6);
  });

  it('stays unresolved when the jump count is unknown', () => {
    const { player, mission } = freighterPilot();
    player.acceptMission(mission, null);
    expect(mission.deadline).toBeNull();
    // And a null deadline never fails.
    player.advanceDate(365);
    expect(player.checkDeadlines()).toEqual([]);
    const events = player.checkLanded('Ingot');
    expect(events[0].kind).toBe('completed');
  });

  it('fails the mission when the date crosses the deadline', () => {
    const { player, mission } = freighterPilot();
    player.acceptMission(mission, 3); // six days out
    player.advanceDate(5);
    expect(player.checkDeadlines()).toEqual([]); // not yet
    player.advanceDate(2); // day 7 > 6
    const expired = player.checkDeadlines();
    expect(expired.map(m => m.name)).toEqual(['Intro [2 Freighter]']);
    expect(mission.failed).toBe(true);
    // The flag alone writes nothing — the next landing fails it properly
    // (the reference removes failed missions in StepMissions, not AdvanceDate).
    expect(player.conditions.get('Intro [2 Freighter]: failed')).toBe(0);
    const events = player.checkLanded('Ingot');
    expect(events.length).toBe(1);
    expect(events[0].kind).toBe('failed');
    expect(player.conditions.get('Intro [2 Freighter]: active')).toBe(0);
    expect(player.conditions.get('Intro [2 Freighter]: failed')).toBe(1);
    expect(player.acceptedMissions).toEqual([]);
  });

  it('completes in time when the deadline is met', () => {
    const { player, mission } = freighterPilot();
    player.acceptMission(mission, 3); // six days out
    player.advanceDate(4);
    const events = player.checkLanded('Ingot');
    expect(events[0].kind).toBe('completed');
    expect(player.account.credits).toBeGreaterThan(0);
  });
});

describe('Abort (the mission panel flow)', () => {
  // The reference's Mission::Do(ABORT) + RemoveMission (Mission.cpp:1284-1310,
  // 2857): --active, ++aborted, ++failed (the legacy-compat pair), the on-abort
  // action falling back to the on-fail one, and an already-failed mission is a
  // no-op. The panel's abort button/key drives this through the app.
  it('aborts an accepted mission: the condition triple, out of the list, closed for good', () => {
    const player = freshPilot();
    player.grantShip(shipModel('Arrow'), 'Testbed');
    const pool = poolFor(player);
    const intro = pool.missions.find(m => m.name === 'Intro [0]')!;
    player.acceptMission(intro);

    player.abortMission(intro);
    expect(player.conditions.get('Intro [0]: active')).toBe(0);
    expect(player.conditions.get('Intro [0]: aborted')).toBe(1);
    expect(player.conditions.get('Intro [0]: failed')).toBe(1);
    expect(player.acceptedMissions).toEqual([]);
    expect(intro.failed).toBe(true);
    // The failed flag and the repeat cap both close it: never offered again.
    expect(intro.canOfferAt('New Boston', player)).toBe(false);
  });

  it('runs the on-fail action when the mission carries no on-abort (the reference fallback)', () => {
    const player = freshPilot();
    const root = parseData(`
mission "Test Abort"
	source "A"
	destination "B"
	on fail
		log "Failed at the end."
`);
    const node = root.children.find(n => n.tokenOr(0) === 'mission')!;
    const mission = parseMission(node, player.conditions);
    player.acceptMission(mission);
    player.abortMission(mission);
    expect(player.logbook.some(e => e.paragraphs.join(' ').includes('Failed at the end.'))).toBe(true);
    expect(player.conditions.get('Test Abort: aborted')).toBe(1);
  });

  it('an already-failed mission is a no-op abort (Mission.cpp:1284-1285)', () => {
    const player = freshPilot();
    const root = parseData(`
mission "Test Abort2"
	source "A"
	destination "B"
	to fail
		has "test: failed"
`);
    const node = root.children.find(n => n.tokenOr(0) === 'mission')!;
    const mission = parseMission(node, player.conditions);
    player.acceptMission(mission);
    player.conditions.add('test: failed', 1);
    player.abortMission(mission);
    // Untouched: the fail happens at the next landing, not through the abort.
    expect(player.conditions.get('Test Abort2: active')).toBe(1);
    expect(player.conditions.get('Test Abort2: aborted')).toBe(0);
    expect(player.acceptedMissions).toHaveLength(1);
  });

  it('isSatisfiedNow dims the entries the reference would dim', () => {
    const player = freshPilot();
    const root = parseData(`
mission "Test Dim"
	source "A"
	destination "B"
	to complete
		never
`);
    const node = root.children.find(n => n.tokenOr(0) === 'mission')!;
    const dim = parseMission(node, player.conditions);
    expect(dim.isSatisfiedNow(player)).toBe(false);
    const plain = parseMission(parseData('mission "Test Plain"\nsource "A"\n').children.find(n => n.tokenOr(0) === 'mission')!, player.conditions);
    expect(plain.isSatisfiedNow(player)).toBe(true);
  });
});

describe('Visit dialogs and to-fail (synthetic missions over the real parser)', () => {
  // The intro line has no `to complete` and no reachable visit dialog (its
  // completion is landing-based), so the visit/fail mechanisms are exercised
  // over synthetic mission nodes — parsed with the same parser, walked with
  // the same lifecycle.
  function syntheticPlayer(): PlayerInfo {
    return freshPilot();
  }

  it('a mission with an unsatisfiable to-complete visits instead of completing', () => {
    const player = syntheticPlayer();
    const root = parseData(`
mission "Test Visit"
	source "A"
	destination "B"
	to complete
		never
	on visit
		dialog \`You've reached <destination>, but not quite yet.\`
`);
    const node = root.children.find(n => n.tokenOr(0) === 'mission')!;
    const mission = parseMission(node, player.conditions);
    expect(mission.hasToComplete).toBe(true);
    expect(mission.onVisitText).toContain('not quite yet');

    player.acceptMission(mission);
    expect(mission.canCompleteAt('B', player)).toBe(false);
    // Landing elsewhere: nothing.
    expect(player.checkLanded('C')).toEqual([]);
    // Landing on the destination: the visit dialog, no completion.
    const events = player.checkLanded('B');
    expect(events.length).toBe(1);
    expect(events[0].kind).toBe('visited');
    if (events[0].kind !== 'visited') throw new Error('unreachable');
    expect(events[0].text).toContain('not quite yet');
    expect(player.conditions.get('Test Visit: done')).toBe(0);
    expect(player.conditions.get('Test Visit: active')).toBe(1);
  });

  it('a to-fail condition fails the mission at the next landing', () => {
    const player = syntheticPlayer();
    const root = parseData(`
mission "Test Fail"
	source "A"
	destination "B"
	to fail
		has "test: failed"
	on fail
		log "The test mission failed."
`);
    const node = root.children.find(n => n.tokenOr(0) === 'mission')!;
    const mission = parseMission(node, player.conditions);
    expect(mission.hasToFail).toBe(true);

    // toFail untested: the mission is offerable.
    expect(mission.canOfferAt('A', player)).toBe(true);
    // toFail tested: the offer closes (Mission.cpp:1026-1027).
    player.conditions.add('test: failed', 1);
    expect(mission.canOfferAt('A', player)).toBe(false);
    // Back to untested, then the accepted-mission path: the condition fails
    // it at the next landing.
    player.conditions.add('test: failed', -1);
    player.acceptMission(mission);
    player.conditions.add('test: failed', 1);
    const events = player.checkLanded('B');
    expect(events.length).toBe(1);
    expect(events[0].kind).toBe('failed');
    expect(player.conditions.get('Test Fail: failed')).toBe(1);
    expect(player.conditions.get('Test Fail: active')).toBe(0);
    // The on-fail action's log.
    expect(player.logbook.some(e => e.paragraphs.join(' ').includes('test mission failed'))).toBe(true);
  });

  it('the blocked message carries the reference\'s <conditions> substitution', () => {
    const player = syntheticPlayer();
    const root = parseData(`
mission "Test Blocked"
	blocked \`You need <capacity> and you <conditions> the terms, <first>.\`
	to accept
		never
`);
    const node = root.children.find(n => n.tokenOr(0) === 'mission')!;
    const mission = parseMission(node, player.conditions);
    // Mission.cpp:1216: "meet" / "do not meet" from toAccept.Test().
    // <capacity> needs the cargo/bunks model and stays unresolved
    // (docs/LIMITS.md); <first> is layered by the caller (Game.missionText).
    expect(mission.blockedText(player)).toBe('You need <capacity> and you do not meet the terms, <first>.');
    expect(mission.canAccept(player)).toBe(false);
  });
});

describe('The escort line\'s NPC gates (gap #3 — real data over the lifecycle)', () => {
  // The 4 escort missions of the intro line: a pirate hazard block and a
  // `save` convoy block (the #3 report's table). The gates are the
  // reference's — IsSatisfied requires every NPC HasSucceeded
  // (Mission.cpp:1123-1125), IsFailed any NPC HasFailed (:1158-1160),
  // HasSucceeded/HasFailed at NPC.cpp:522-578 / 599-618 — walked through
  // the takeoff → flight → landing lifecycle the app runs.

  function escort(player: PlayerInfo, name: string): Mission {
    const pool = poolFor(player);
    const mission = pool.missions.find(m => m.name === name)!;
    player.acceptMission(mission);
    return mission;
  }

  it('walks Intro [1 Interceptor]: the convoy lives, the destination completes it', () => {
    const player = freshPilot();
    const mission = escort(player, 'Intro [1 Interceptor]');
    // Accept instantiates the NPCs: "<npc>" fills from the last block's
    // first ship (NPC.cpp:704-708) — the convoy's "Horn of Plenty" (:820).
    expect(mission.npcSubs.get('<npc>')).toBe('Horn of Plenty');
    expect(mission.npcSubs.get('<npc model>')).toBe('Freighter');
    // Takeoff re-evaluates the spawn conditions (Engine.cpp:284-286): the
    // empty toSpawn blocks were spawned at parse (NPC.cpp:242-243).
    player.takeOff();
    expect(mission.npcs.every(npc => npc.shouldSpawn())).toBe(true);
    // Convoy alive: the save block's succeedIf is 0 and nothing failed —
    // landing at the destination completes: payment, conversation,
    // conditions (PlayerInfo.cpp:4928-4945).
    const before = player.account.credits;
    const events = player.checkLanded('Gemstone');
    expect(events.length).toBe(1);
    expect(events[0].kind).toBe('completed');
    if (events[0].kind !== 'completed') throw new Error('unreachable');
    expect(events[0].conversationName).toBe('interceptor escort end');
    expect(player.account.credits - before).toBe(35000);
    expect(player.conditions.get('Intro [1 Interceptor]: done')).toBe(1);
    expect(player.conditions.get('Intro [1 Interceptor]: active')).toBe(0);
  });

  it('a freighter destroyed in flight fails the mission at the landing', () => {
    const player = freshPilot();
    const mission = escort(player, 'Intro [1 Interceptor]');
    player.takeOff();
    // A pirate destroys one of the convoy's Freighters: the DESTROY bit
    // lands on the save block (failIf DESTROY, NPC.cpp:89-90), the block
    // fails, and any failed NPC fails the mission (Mission.cpp:1158-1160).
    const convoy = mission.npcs[1];
    const result = mission.doShipEvent(
      { ship: convoy.ships[1], type: SHIP_EVENT.DESTROY, actorIsPlayer: false },
      player.systemName,
    );
    expect(result.handled).toBe(true);
    expect(result.failedNow).toBe(true);
    expect(mission.isFailedNow(player)).toBe(true);
    // The landing's fail path: the mission fails, ": failed" is written.
    const events = player.checkLanded('Gemstone');
    expect(events.length).toBe(1);
    expect(events[0].kind).toBe('failed');
    expect(player.conditions.get('Intro [1 Interceptor]: failed')).toBe(1);
    expect(player.conditions.get('Intro [1 Interceptor]: done')).toBe(0);
  });

  it('killing the pirates changes nothing — the save gate is only DESTROY on the convoy', () => {
    const player = freshPilot();
    const mission = escort(player, 'Intro [1 Interceptor]');
    player.takeOff();
    // Both pirates destroyed: the bare block has no failIf, and its
    // destroy-while-owing clause needs an owed succeedIf bit (NPC.cpp:
    // 610-613) — there is none. The convoy gates the mission alone.
    const pirates = mission.npcs[0];
    for (const ship of pirates.ships)
      mission.doShipEvent({ ship, type: SHIP_EVENT.DESTROY, actorIsPlayer: true }, player.systemName);
    expect(pirates.hasFailed()).toBe(false);
    expect(mission.isFailedNow(player)).toBe(false);
    const events = player.checkLanded('Gemstone');
    expect(events.length).toBe(1);
    expect(events[0].kind).toBe('completed');
  });

  it('the landing sweep routes unregistered destroys (PlayerInfo.cpp:4884-4890)', () => {
    const player = freshPilot();
    const mission = escort(player, 'Intro [1 Interceptor]');
    player.takeOff();
    // A destroy that never reached the mission (the reference's
    // self-destruct case): the ship is destroyed, no event recorded. The
    // landing sweep routes it, and the mission fails like any registered
    // destroy.
    const convoy = mission.npcs[1];
    convoy.ships[0].destroyed = true;
    const events = player.checkLanded('Gemstone');
    expect(events.length).toBe(1);
    expect(events[0].kind).toBe('failed');
    expect(convoy.ships[0].events & SHIP_EVENT.DESTROY).toBeTruthy();
  });

  it('takeoff re-evaluates the spawn conditions (PlayerInfo.cpp:1819-1821, Engine.cpp:284)', () => {
    const player = freshPilot();
    const root = parseData(`
mission "Test Convoy Gate"
	source "A"
	destination "B"
	npc save
		to spawn
			has "convoy ready"
		ship "Freighter" "Slow Pole"
`);
    const node = root.children.find(n => n.tokenOr(0) === 'mission')!;
    const mission = parseMission(node, player.conditions);
    player.acceptMission(mission);
    // The condition does not hold: the block has not spawned — its
    // objectives are ignored (NPC.cpp:522-527), nothing fails.
    player.takeOff();
    expect(mission.npcs[0].shouldSpawn()).toBe(false);
    expect(mission.isFailedNow(player)).toBe(false);
    // The condition passes at the next takeoff: the block spawns, and a
    // destroy of its ship now fails the mission.
    player.conditions.add('convoy ready', 1);
    player.takeOff();
    expect(mission.npcs[0].shouldSpawn()).toBe(true);
    mission.doShipEvent(
      { ship: mission.npcs[0].ships[0], type: SHIP_EVENT.DESTROY, actorIsPlayer: false },
      player.systemName,
    );
    expect(mission.isFailedNow(player)).toBe(true);
  });

  it('an accompanied ship left behind fires the on-visit dialog at the destination', () => {
    const player = freshPilot();
    const root = parseData(`
mission "Test Escort Visit"
	source "A"
	destination "B"
	npc accompany save
		ship "Freighter" "Faithful"
	on visit
		dialog phrase "generic arrived-without-npc dialog"
`);
    const node = root.children.find(n => n.tokenOr(0) === 'mission')!;
    const mission = parseMission(node, player.conditions);
    player.acceptMission(mission);
    // "<npc>" fills from the escorted ship (NPC.cpp:704-708) — the phrase
    // ("You have reached <planet>, but you left the <npc> behind!…") draws
    // it at the visit (Phrase.test.ts covers the phrase's parts).
    expect(mission.npcSubs.get('<npc>')).toBe('Faithful');
    // The escort is elsewhere in the universe: the accompany gate withholds
    // success (NPC.cpp:537-563) — landing at the destination visits. (The
    // intro line's own escort blocks are bare `save` — their visit phrases
    // are unreachable by the same reference rule; the mechanism is the
    // accompanied block's.)
    mission.npcs[0].ships[0].system = 'Elsewhere';
    expect(mission.canCompleteAt('B', player)).toBe(false);
    const events = player.checkLanded('B');
    expect(events.length).toBe(1);
    expect(events[0].kind).toBe('visited');
    if (events[0].kind !== 'visited') throw new Error('unreachable');
    expect(mission.onVisitPhrase).toBe('generic arrived-without-npc dialog');
    // Landing elsewhere: nothing.
    expect(player.checkLanded('C')).toEqual([]);
    // The escort arrives with the player: success returns, the destination
    // completes.
    mission.npcs[0].ships[0].system = player.systemName;
    expect(mission.canCompleteAt('B', player)).toBe(true);
  });
});

// The whole-tree oracle — the requirement that the loader replaces the pool's
// SOURCE, not its behavior. The intro line above rides the single-file pool
// (parseIntroMissionPool); the app rides the whole-tree pool (buildMissionPool
// over the 86-file registry, 2347 missions). This walks the same New Boston →
// Hestia transport line against the whole-tree pool and pins that the picks are
// identical — the 37 culture minor missions (human/culture conversations.txt,
// `"offer precedence" 5`, `to offer random < 1`) and the rest of the tree do
// not dislodge the intro line.
//
// The random gate is pinned deterministic: the player's injected generator
// returns 0.99, so `random` reads 99 and every `random < 1` culture gate fails
// (the reference's Random is the global generator; the test swaps it the way
// every other roll-reading test does). The SortMissions minor-erasing tail
// (PlayerInfo.cpp:152-159) is the backstop the line rides on even so.
describe('The whole-tree pool rides the same intro line', () => {
  // The whole-tree registry, parsed from the read-only submodule (the 86
  // manifest files) — the same buildMissionRegistry the app's loader runs.
  function wholeTreePool(player: PlayerInfo): MissionPool {
    const roots = REGISTRY_FILES.map(f => parseData(readFileSync('endless-sky/' + f, 'utf8')));
    const registry = buildMissionRegistry(roots);
    return buildMissionPool(registry, player.conditions);
  }

  // The reference's planet-panel step (PlanetPanel::Step, PlanetPanel.cpp:
  // 96, :190-198) offers one mission per step, and an offer that carries no
  // conversation and no dialog is accepted with no UI (Mission.cpp:
  // 1352-1356 — the auto-accept; MissionAction.cpp:344-346): the mission
  // leaves the available list, its on-offer action runs, and the next step
  // offers the next mission. At New Boston the whole tree's first step
  // picks the 0.9.15 compatibility patch — "Archon Personality
  // Compatibility Patch" (drak missions.txt:146-156): byte-order first
  // (it and Intro [0] both carry precedence 0), every gate passing — whose
  // bare "fail" fails it on offer (GameAction.cpp:238-239, :503-504 →
  // PlayerInfo::FailMission, :2878-2887). The step after it offers Intro
  // [0] — the first mission that produces UI, which is what the player
  // (and the e2e) sees.
  function pickVisibleOffer(pool: MissionPool, planet: string, player: PlayerInfo, shared?: Mission[]) {
    // One visit = one build (the reference's CreateMissions on Land,
    // PlayerInfo.cpp:1827-1829): the offerable list is built once for the
    // planet and the step-loop picks from that fixed list, lifting each
    // consumed mission out of it (MissionCallback, :2803-2839). `shared` lets
    // a caller that already drew from this visit's list (the walk's manual
    // Archon pick) continue on the same list instead of rebuilding.
    const available = shared ?? buildOfferList(pool, planet, player);
    let consumed = 0;
    for (;;) {
      const pick = pickMissionOffer(available, player, PLANET_MENU_SURFACE);
      expect(pick, `an offerable mission at ${planet}`).not.toBeNull();
      const m = pick!.mission;
      const silent = !pick!.blocked
        && !m.onOfferConversation && !m.onOfferConversationNode
        && !(m.onOffer && !m.onOffer.dialog.isEmpty());
      if (!silent) return pick!;
      // Consume the silent offer the way the reference does: the accept
      // (MissionCallback) first, then the action's GameAction half — the
      // compatibility patch's bare fail fails the caller — and lift it out
      // of the list so the next step offers the next mission.
      player.acceptMission(m);
      if (m.onOffer) player.applyMissionAction(m, m.onOffer);
      available.splice(available.indexOf(m), 1);
      if (++consumed > 20) throw new Error(`${planet}: the silent offers never stop`);
    }
  }

  it('holds the whole tree: 2347 missions, 54 conversations', () => {
    const player = freshPilot();
    const pool = wholeTreePool(player);
    expect(pool.missions.length).toBe(2347);
    expect(pool.conversationNodes.size).toBe(54);
    // Every mission validates (no dangling stock-conversation reference).
    expect(pool.missions.filter(m => m.invalidReason !== null).map(m => m.name)).toEqual([]);
  });

  it('the random gate rolls at the visit build, not per pick', () => {
    const player = freshPilot();
    const pool = wholeTreePool(player);
    const exotic = 'Exotic Life: New Greenland';

    // The side event's gate (`random < 10`, culture conversations.txt:923-928)
    // is evaluated by CreateMissions at the landing — once per visit — not by
    // each offer step. Pin the roll to PASS (randomInt -> 0 < 10) and the
    // mission is in the built offerable list.
    player.rand = () => 0.0;
    const visit = buildOfferList(pool, 'New Greenland', player);
    expect(visit.some(m => m.name === exotic)).toBe(true);

    // A fresh visit re-rolls the gate at its build: pinned to FAIL (99 < 10 is
    // false), the mission is no longer offerable. The roll belongs to the
    // build — pickMissionOffer scans the fixed list and re-evaluates neither
    // CanOffer nor the build, so a visit's offerable set is stable across its
    // picks. (The bug this pins: re-evaluating per step re-threw `random < 10`
    // every step, turning a 10%-per-landing side event into a near-certain
    // one — the quest-line walk's flaky menu-settle at its :101 assertion.)
    player.rand = () => 0.99;
    const nextVisit = buildOfferList(pool, 'New Greenland', player);
    expect(nextVisit.some(m => m.name === exotic)).toBe(false);
  });

  it('walks Intro [0] → [1 Transport] → [2] → [3] with the same picks as the single-file pool', () => {
    const player = freshPilot();
    player.rand = () => 0.99; // pin the random gates (see the describe header)
    player.grantShip(shipModel('Shuttle'), 'Testbed');
    const pool = wholeTreePool(player);
    const creditsBefore = player.account.credits;

    // --- Intro [0]: New Boston → New Greenland ---------------------------
    // One visit to New Boston = one offer step: the list is built once, the
    // first pick is the Archon compatibility patch (silent — it fails itself
    // on offer), and the step after it offers Intro [0] from the same list.
    const bostonOffers = buildOfferList(pool, 'New Boston', player);
    const archon = pickMissionOffer(bostonOffers, player, PLANET_MENU_SURFACE);
    expect(archon?.mission.name).toBe('Archon Personality Compatibility Patch');
    player.acceptMission(archon!.mission);
    player.applyMissionAction(archon!.mission, archon!.mission.onOffer!);
    expect(archon!.mission.failed).toBe(true);
    expect(player.acceptedMissions).not.toContain(archon!.mission);
    bostonOffers.splice(bostonOffers.indexOf(archon!.mission), 1);
    let pick = pickVisibleOffer(pool, 'New Boston', player, bostonOffers);
    expect(pick.mission.name).toBe('Intro [0]');
    expect(pick.blocked).toBe(false);
    player.acceptMission(pick.mission);
    let events = player.checkLanded('New Greenland');
    expect(events[0].kind).toBe('completed');
    expect(player.account.credits).toBe(creditsBefore + 10000);

    // --- Intro [1 Transport]: New Greenland → New China ------------------
    pick = pickVisibleOffer(pool, 'New Greenland', player);
    expect(pick.mission.name).toBe('Intro [1 Transport]');
    player.acceptMission(pick.mission);
    events = player.checkLanded('New China');
    expect(events[0].kind).toBe('completed');
    expect(player.account.credits).toBe(creditsBefore + 10000 + 40000);

    // --- Intro [2 Transport]: New China → Earth --------------------------
    pick = pickVisibleOffer(pool, 'New China', player);
    expect(pick.mission.name).toBe('Intro [2 Transport]');
    player.acceptMission(pick.mission);
    events = player.checkLanded('Earth');
    expect(events[0].kind).toBe('completed');
    expect(player.account.credits).toBe(creditsBefore + 10000 + 40000 + 20000);

    // --- Intro [3 Transport]: Earth → Hestia -----------------------------
    pick = pickVisibleOffer(pool, 'Earth', player);
    expect(pick.mission.name).toBe('Intro [3 Transport]');
    player.acceptMission(pick.mission);
    events = player.checkLanded('Hestia');
    expect(events[0].kind).toBe('completed');
    expect(player.account.credits).toBe(creditsBefore + TRANSPORT_PAYMENTS);

    // The line is closed: the intro missions never re-offer (the ": offered"
    // repeat cap, Mission.cpp:1319-1330). What the line's planets offer
    // afterwards is the rest of the tree — at Hestia the minor "Pookie,
    // Part 1" (human missions.txt:230-234), at the others the silent
    // compatibility set (the Spaceport Reminder Resetter, human
    // missions.txt:4422-4432, rides the same self-fail path).
    const lineMissions = new Set(['Intro [0]', 'Intro [1 Transport]', 'Intro [2 Transport]', 'Intro [3 Transport]']);
    for (const planet of ['New Boston', 'New Greenland', 'New China', 'Earth', 'Hestia']) {
      // One visit = one build: the list is fixed for the planet, and the
      // silent offers are lifted from it as they are consumed (the reference
      // splices availableMissions, PlayerInfo.cpp:2803-2839).
      const available = buildOfferList(pool, planet, player);
      let consumed = 0;
      for (;;) {
        const rest = pickMissionOffer(available, player, PLANET_MENU_SURFACE);
        if (!rest) break;
        const m = rest.mission;
        const silent = !rest.blocked
          && !m.onOfferConversation && !m.onOfferConversationNode
          && !(m.onOffer && !m.onOffer.dialog.isEmpty());
        if (silent) {
          player.acceptMission(m);
          if (m.onOffer) player.applyMissionAction(m, m.onOffer);
          expect(m.failed, m.name).toBe(true);
          available.splice(available.indexOf(m), 1);
          if (++consumed > 20) throw new Error(`${planet}: the silent offers never stop`);
          continue;
        }
        expect(lineMissions.has(m.name), `${planet}: ${m.name} re-offered`).toBe(false);
        break;
      }
    }
  });

  it('the freighter tier rides the whole tree too', () => {
    const player = freshPilot();
    player.rand = () => 0.99;
    // The Clipper (Light Freighter) opens the Freighter tier — and only it.
    player.grantShip(shipModel('Clipper'), 'Hold');
    const pool = wholeTreePool(player);
    const creditsBefore = player.account.credits;

    let pick = pickVisibleOffer(pool, 'New Boston', player);
    expect(pick.mission.name).toBe('Intro [0]');
    player.acceptMission(pick.mission);
    player.checkLanded('New Greenland');

    pick = pickVisibleOffer(pool, 'New Greenland', player);
    expect(pick.mission.name).toBe('Intro [1 Freighter]');
    player.acceptMission(pick.mission);
    let events = player.checkLanded('Heartland');
    expect(events[0].kind).toBe('completed');
    // The verified freighter sum (the single-file pool's own figure).
    expect(player.account.credits).toBe(creditsBefore + 10000 + 30000);

    // The rest of the freighter line offers and completes at each hop (the
    // picks are the tier's; the completion is the lifecycle, not a sum).
    pick = pickVisibleOffer(pool, 'Heartland', player);
    expect(pick.mission.name).toBe('Intro [2 Freighter]');
    player.acceptMission(pick.mission);
    events = player.checkLanded('Ingot');
    expect(events[0].kind).toBe('completed');

    pick = pickVisibleOffer(pool, 'Ingot', player);
    expect(pick.mission.name).toBe('Intro [3 Freighter]');
    player.acceptMission(pick.mission);
    // The line's final hop lands at Hestia, the same terminus as the transport
    // tier (intro missions.txt: Intro [3 Freighter] destination "Hestia").
    events = player.checkLanded('Hestia');
    expect(events[0].kind).toBe('completed');
  });
});

describe('The fail action — the compatibility missions (GameAction.cpp:236-239, :481-504)', () => {
  // `fail "<mission>"` fails the accepted mission carrying that name; a bare
  // `fail` (failCaller) fails the mission owning the action. The reference's
  // applied half (GameAction::Do, GameAction.cpp:481-504) iterates the
  // player's accepted missions for the named form and calls
  // PlayerInfo::FailMission (:2878-2887) for both. The offer path runs the
  // accept first (MissionCallback, MissionAction.cpp:344-346) and the action
  // second (:356) — the compatibility missions ride that order.

  it('parses the named and the bare forms (GameAction.cpp:236-239)', () => {
    const player = freshPilot();
    const root = parseData(`
mission "Test Fail Parse"
	source "A"
	on offer
		fail "Other Mission"
		fail
`);
    const mission = parseMission(root.children.find(n => n.tokenOr(0) === 'mission')!, player.conditions);
    expect(mission.onOffer!.failNames).toEqual(['Other Mission']);
    expect(mission.onOffer!.failCaller).toBe(true);
    // An action without either form stays empty of the fail keys.
    const plain = parseMission(parseData('mission "Test Plain"\nsource "A"\n')
      .children.find(n => n.tokenOr(0) === 'mission')!, player.conditions);
    expect(plain.onAccept.failNames).toEqual([]);
    expect(plain.onAccept.failCaller).toBe(false);
  });

  it('a named fail lifts the accepted mission out of the list', () => {
    const player = freshPilot();
    const root = parseData(`
mission "Test Fail Target"
	source "A"
mission "Test Fail Caster"
	source "A"
	on offer
		fail "Test Fail Target"
`);
    // Parse both missions by name.
    const missions = root.children.filter(n => n.tokenOr(0) === 'mission').map(n => parseMission(n, player.conditions));
    const victim = missions.find(m => m.name === 'Test Fail Target')!;
    const caster = missions.find(m => m.name === 'Test Fail Caster')!;
    player.acceptMission(victim);
    expect(player.acceptedMissions).toContain(victim);
    // The caster's on-offer action fails the target (the reference's
    // GameAction.cpp:482-490 loop over player.Missions()).
    player.applyMissionAction(caster, caster.onOffer!);
    expect(victim.failed).toBe(true);
    expect(player.acceptedMissions).not.toContain(victim);
    expect(player.conditions.get('Test Fail Target: failed')).toBe(1);
    expect(player.conditions.get('Test Fail Target: active')).toBe(0);
    // The caster itself is untouched (no failCaller on it, and it is not
    // even accepted).
    expect(caster.failed).toBe(false);
  });

  it('a bare fail fails the owning mission — and only when it is accepted', () => {
    const player = freshPilot();
    const root = parseData(`
mission "Test Fail Self"
	source "A"
	on offer
		fail
`);
    const self = parseMission(root.children.find(n => n.tokenOr(0) === 'mission')!, player.conditions);
    // Not accepted: the reference's FailMission iterates the accepted list —
    // a caller that is not in it is a no-op (PlayerInfo.cpp:2878-2887).
    player.applyMissionAction(self, self.onOffer!);
    expect(self.failed).toBe(false);
    // Accepted: the offer path's order — the accept (MissionCallback) first,
    // the action second (MissionAction.cpp:344-356) — fails the caller.
    player.acceptMission(self);
    player.applyMissionAction(self, self.onOffer!);
    expect(self.failed).toBe(true);
    expect(player.acceptedMissions).not.toContain(self);
    expect(player.conditions.get('Test Fail Self: failed')).toBe(1);
    // The repeat cap closes it for good (": offered" stands from the accept).
    expect(self.canOfferAt('A', player)).toBe(false);
  });

  it('the real tree carries the mechanism on its compatibility missions', () => {
    const player = freshPilot();
    const roots = REGISTRY_FILES.map(f => parseData(readFileSync('endless-sky/' + f, 'utf8')));
    const pool = buildMissionPool(buildMissionRegistry(roots), player.conditions);
    // The Archon patch (drak missions.txt:147-156): fails the three old
    // Archon missions by name, then itself.
    const archon = pool.missions.find(m => m.name === 'Archon Personality Compatibility Patch')!;
    expect(archon.onOffer!.failNames).toEqual([
      'Drak guarding Korath space',
      'Drak guarding Sayaiban',
      'Drak guarding Void Sprites',
    ]);
    expect(archon.onOffer!.failCaller).toBe(true);
    // The Spaceport Reminder Resetter (human missions.txt:4422-4432): sets
    // its reminder conditions, then fails itself.
    const resetter = pool.missions.find(m => m.name === 'Spaceport Reminder Resetter')!;
    expect(resetter.onOffer!.failNames).toEqual([]);
    expect(resetter.onOffer!.failCaller).toBe(true);
  });
});