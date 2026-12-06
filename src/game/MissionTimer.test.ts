import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import { ConditionsStore } from './ConditionsStore.ts';
import { Mission, parseMission } from './Mission.ts';
import {
  DEFAULT_IDLE_MAX_SPEED,
  MissionTimer,
  parseMissionTimer,
  type TimerActivationContext,
  type TimerActionPlayer,
} from './MissionTimer.ts';
import { GameAction } from './GameAction.ts';
import { PlayerInfo } from './PlayerInfo.ts';
import { PilotProfile } from './PilotProfile.ts';
import { StartConditions } from './StartConditions.ts';
import { createFlightState, stepFlight, makeShipPhysics, NO_INPUT, type FlightInput } from './FlightSim.ts';
import { isSpecialWeapon } from './Weapons.ts';
import { applySaveBlob, decodeSave, encodeSave, serializePlayer } from './SaveLoad.ts';
import { resolveTimerFireDisplay } from './MissionText.ts';
import type { DataNode } from '../data/DataNode.ts';

// Mission timers — the reference's MissionTimer (endless-sky/source/
// MissionTimer.cpp) proved headless. The two timer missions in the data tree
// (sheragi "Sad Archie", wanderer "Wanderers: Mereti Observation") are in
// files the mission pool never loads (coverage gap #8), so the mechanics are
// proven against synthetic nodes plus those two real files as parse oracles —
// the Mission.test.ts pattern.

function loadDefaultScenario() {
  const root = parseData(readFileSync('endless-sky/data/starts.txt', 'utf8'));
  const node = root.children.find(n => n.tokens[0] === 'start' && n.tokens[1] === 'default');
  if (!node) throw new Error('default scenario not found');
  const conditions = new ConditionsStore();
  const start = StartConditions.load(node, new ConditionsStore(), conditions);
  start.setState();
  return start;
}

function makePlayer(): PlayerInfo {
  const player = new PlayerInfo();
  player.new(loadDefaultScenario(), new PilotProfile());
  return player;
}

// A synthetic `timer` node: the headline line plus its sub-keys.
function timerNode(timerLine: string, body = ''): DataNode {
  const root = parseData(`${timerLine}\n${body}\n`);
  const node = root.children.find(n => n.tokenOr(0) === 'timer');
  if (!node) throw new Error(`timer node not found: ${timerLine}`);
  return node;
}

// Parse a synthetic timer node against a fresh condition store.
function parseTimer(timerLine: string, body = '', onWarn?: (m: string) => void): MissionTimer | null {
  return parseMissionTimer(timerNode(timerLine, body), new ConditionsStore(), onWarn);
}

// A synthetic mission carrying the given keys.
function missionWith(body: string, conditions = new ConditionsStore(), onWarn?: (m: string) => void): Mission {
  const root = parseData(`mission "Timer Test"\n${body}\n`);
  const node = root.children.find(n => n.tokenOr(0) === 'mission');
  if (!node) throw new Error('mission node not found');
  return parseMission(node, conditions, onWarn);
}

// A calm flight context: the flagship sits still in Ildaria, no commands, no
// weapons fired.
const CALM: TimerActivationContext = {
  systemName: 'Ildaria',
  thrusting: false,
  steering: false,
  reversing: false,
  velocitySquared: 0,
  nonSpecialWeaponFired: false,
};

function ctx(overrides: Partial<TimerActivationContext> = {}): TimerActivationContext {
  return { ...CALM, ...overrides };
}

// A timer action sink that records what fired.
function actionRecorder(): TimerActionPlayer & { fired: GameAction[] } {
  const fired: GameAction[] = [];
  return { fired, applyGameAction: (action) => { fired.push(action); } };
}

// Thrust 300 on a mass of 100 → 3 u/step² (accelerationMult 1); drag force
// 0.3. One thrust step reaches v = 3 (squared 9, under the default idle
// threshold 25); the second reaches v = 5.1 (squared 26.01, over it) — the
// real FlightSim velocities the idle gating is proved against.
function thrustPhysics() {
  return makeShipPhysics({
    emptyMass: 100,
    drag: 30,
    thrust: 300,
    reverseThrust: 0,
    turn: 300,
    accelerationMult: 1,
    turnMult: 1,
    inertiaReduction: 1,
    dragReduction: 1,
  });
}

const THRUST_INPUT: FlightInput = { thrust: true, reverse: false, stop: false, turn: 0 };

describe('MissionTimer parse (the grammar, MissionTimer.cpp:56-158)', () => {
  it('reads the wait times and the sub-keys the data uses', () => {
    const timer = parseTimer('timer 7200 3600', `
	elapsed 100
	optional
	"pause when inactive"
	"activation requirements"
		system "Ildaria"
		idle
		peaceful
	on timeup
		log "Time is up."
	on deactivation
		log "Paused."
	"triggered actions"
		deactivation
`);
    expect(timer).not.toBeNull();
    // The headline: waitTime + randomWaitTime = max(1, second) (:65-67).
    expect(timer!.waitTime).toBe(7200);
    expect(timer!.randomWaitTime).toBe(3600);
    // Save/load-only elapsed (:74-75), optional (:76-77), pauses (:78-79).
    expect(timer!.elapsed).toBe(100);
    expect(timer!.optional).toBe(true);
    expect(timer!.pauses).toBe(true);
    // The activation requirements (:80-133).
    expect(timer!.hasRequirements).toBe(true);
    expect(timer!.requireIdle).toBe(true);
    expect(timer!.idleMaxSpeed).toBe(DEFAULT_IDLE_MAX_SPEED);
    expect(timer!.requirePeaceful).toBe(true);
    expect(timer!.system).toBe('Ildaria');
    // The trigger actions (:134-143) and the pre-marked trigger (:144-154).
    expect(timer!.onTimeup?.logEntries.length).toBe(1);
    expect(timer!.onDeactivation?.logEntries.length).toBe(1);
    expect(timer!.deactivationTriggered).toBe(true);
  });

  it('squares the idle threshold, defaulting to 25 (speed 5²)', () => {
    const bare = parseTimer('timer 10', '\t"activation requirements"\n\t\tidle');
    expect(bare!.requireIdle).toBe(true);
    expect(bare!.idleMaxSpeed).toBe(DEFAULT_IDLE_MAX_SPEED);
    // `idle <maxSpeed>`: the reference squares it at parse (:91-97).
    const squared = parseTimer('timer 10', '\t"activation requirements"\n\t\tidle 3');
    expect(squared!.idleMaxSpeed).toBe(9);
  });

  it('clamps randomWaitTime to at least 1 when present', () => {
    expect(parseTimer('timer 100 0')!.randomWaitTime).toBe(1);
    expect(parseTimer('timer 100 4')!.randomWaitTime).toBe(4);
    // No second value: no variance (:66-67).
    expect(parseTimer('timer 100')!.randomWaitTime).toBe(0);
  });

  it('disables a cloak requirement the other one contradicts, last wins', () => {
    const warnings: string[] = [];
    const both = parseTimer('timer 10', `
	"activation requirements"
		cloaked
		uncloaked
		system "X"
	on timeup
		log "x"
	`, (m) => warnings.push(m));
    expect(both!.requireUncloaked).toBe(true);
    expect(both!.requireCloaked).toBe(false);
    // The later `uncloaked` disabled the earlier `cloaked` (:113-117).
    expect(warnings.some(w => w.includes('"cloaked"'))).toBe(true);
    const reversed = parseTimer('timer 10', `
	"activation requirements"
		uncloaked
		cloaked
		system "X"
	`);
    expect(reversed!.requireCloaked).toBe(true);
    expect(reversed!.requireUncloaked).toBe(false);
  });

  it('warns on the forms it does not carry', () => {
    const warnings: string[] = [];
    const warn = (m: string) => warnings.push(m);
    // The system LocationFilter form (children) and the bare `system` (:125-128).
    parseTimer('timer 10', '\t"activation requirements"\n\t\tsystem\n\t\t\tregion "foo"', warn);
    parseTimer('timer 10', '\t"activation requirements"\n\t\tsystem', warn);
    // An unrecognized requirement (:130-131) and an unrecognized child (:155-156).
    parseTimer('timer 10', '\t"activation requirements"\n\t\thasflags', warn);
    parseTimer('timer 10', '\tbogus', warn);
    // An unrecognized trigger (:141-142) and triggered-action grandchild (:151-152).
    parseTimer('timer 10', '\ton bogus\n\t\tlog "x"', warn);
    parseTimer('timer 10', '\t"triggered actions"\n\t\tbogus', warn);
    expect(warnings.length).toBe(6);
    // A timer node without a value: the reference traces and returns
    // (:59-63) — this model warns and yields nothing.
    expect(parseTimer('timer', '', warn)).toBeNull();
    expect(warnings.length).toBe(7);
  });

  it('a valueless timer key at mission level warns as unrecognized', () => {
    const warnings: string[] = [];
    missionWith('\ttimer', new ConditionsStore(), (m) => warnings.push(m));
    expect(warnings.some(w => w.includes('timer'))).toBe(true);
  });
});

describe('MissionTimer on the two real data missions', () => {
  it('parses "Sad Archie" (archaeology missions.txt:344)', () => {
    const root = parseData(readFileSync('endless-sky/data/sheragi/archaeology missions.txt', 'utf8'));
    const node = root.children.find(n => n.tokenOr(0) === 'mission' && n.tokenOr(1) === 'Sad Archie');
    expect(node).toBeTruthy();
    const warnings: string[] = [];
    const mission = parseMission(node!, new ConditionsStore(), (m) => warnings.push(m));
    expect(mission.timers.length).toBe(1);
    const timer = mission.timers[0];
    expect(timer.waitTime).toBe(7200);
    expect(timer.randomWaitTime).toBe(3600);
    expect(timer.system).toBe('Ildaria');
    expect(timer.requireIdle).toBe(true);
    expect(timer.idleMaxSpeed).toBe(DEFAULT_IDLE_MAX_SPEED);
    expect(timer.requireUncloaked).toBe(true);
    expect(timer.requirePeaceful).toBe(true);
    expect(timer.optional).toBe(false);
    expect(timer.pauses).toBe(false);
    // The on-timeup conversation parses through GameAction's `conversation`
    // key (MissionAction.cpp:94-97 — gap #8): the inline node is resident on
    // the action. The condition-assignment drift warning the old parser
    // emitted for it is gone because the grammar is now modeled; a fired
    // timer's fire carries the action to the display path (TimerFire,
    // MissionTimer.ts), and the headless resolver renders the conversation
    // (resolveTimerFireDisplay — see the display-path tests below).
    expect(timer.onTimeup).not.toBeNull();
    expect(timer.onTimeup!.conversationNode).not.toBeNull();
    expect(warnings.some(w => w.includes('conversation'))).toBe(false);
  });

  it('parses "Wanderers: Mereti Observation" (wanderers middle.txt:644)', () => {
    const root = parseData(readFileSync('endless-sky/data/wanderer/wanderers middle.txt', 'utf8'));
    const node = root.children.find(n => n.tokenOr(0) === 'mission' && n.tokenOr(1) === 'Wanderers: Mereti Observation');
    expect(node).toBeTruthy();
    const mission = parseMission(node!, new ConditionsStore());
    expect(mission.timers.length).toBe(1);
    const timer = mission.timers[0];
    expect(timer.waitTime).toBe(3600);
    expect(timer.randomWaitTime).toBe(3600);
    expect(timer.pauses).toBe(true);
    expect(timer.system).toBe('Mesuket');
    expect(timer.hasRequirements).toBe(true);
    expect(timer.onTimeup).not.toBeNull();
  });
});

describe('wait-time randomization (MissionTimer.cpp:239-242)', () => {
  it('adds Random.Int(randomWaitTime) at instantiate, within [0, n)', () => {
    const template = parseTimer('timer 7200 3600')!;
    // The reference's Random::Int(upper) is uniform over [0, upper)
    // (Random.cpp:77-84); Math.floor(Math.random() * n) mirrors the range.
    expect(template.instantiate(() => 0).waitTime).toBe(7200);
    expect(template.instantiate(() => 0.99999999).waitTime).toBe(7200 + 3599);
    // No random component: no variance.
    const plain = parseTimer('timer 100')!;
    expect(plain.instantiate(() => 0.99999999).waitTime).toBe(100);
    // The template is untouched — instantiate returns a copy.
    expect(template.waitTime).toBe(7200);
  });
});

describe('MissionTimer.step (MissionTimer.cpp:281-311)', () => {
  it('increments each step and completes at waitTime, firing on timeup once', () => {
    const timer = parseTimer('timer 3', '\ton timeup\n\t\tlog "Up."')!;
    const rec = actionRecorder();
    // No requirements: always active (:317-319).
    timer.step(ctx(), rec);
    expect(timer.elapsed).toBe(1);
    expect(timer.isActive).toBe(true);
    expect(timer.complete).toBe(false);
    timer.step(ctx(), rec);
    expect(timer.elapsed).toBe(2);
    // elapsed >= waitTime fires the action and completes (:304-310).
    timer.step(ctx(), rec);
    expect(timer.elapsed).toBe(3);
    expect(timer.complete).toBe(true);
    expect(rec.fired.length).toBe(1);
    expect(rec.fired[0]).toBe(timer.onTimeup);
    // A completed timer skips (:283-284).
    timer.step(ctx(), rec);
    expect(timer.elapsed).toBe(3);
    expect(rec.fired.length).toBe(1);
  });
});

describe('MissionTimer.canActivate (MissionTimer.cpp:315-370)', () => {
  it('is always true without requirements', () => {
    const timer = parseTimer('timer 10')!;
    expect(timer.hasRequirements).toBe(false);
    expect(timer.canActivate(ctx({ thrusting: true, velocitySquared: 999, nonSpecialWeaponFired: true }))).toBe(true);
  });

  it('gates on the system filter', () => {
    const timer = parseTimer('timer 10', '\t"activation requirements"\n\t\tsystem "Ildaria"')!;
    expect(timer.canActivate(ctx({ systemName: 'Ildaria' }))).toBe(true);
    expect(timer.canActivate(ctx({ systemName: 'Genserra' }))).toBe(false);
    expect(timer.canActivate(ctx({ systemName: null }))).toBe(false);
  });

  it('gates idle on the movement commands and the real FlightSim velocity', () => {
    const timer = parseTimer('timer 10', '\t"activation requirements"\n\t\tidle')!;
    const physics = thrustPhysics();
    const state = createFlightState(0, 0, 0);
    // At rest: velocity² 0 ≤ 25.
    stepFlight(state, NO_INPUT, physics);
    expect(timer.canActivate(ctx({ velocitySquared: state.vx * state.vx + state.vy * state.vy }))).toBe(true);
    // Movement commands fail the idle check even at rest (:342-346).
    expect(timer.canActivate(ctx({ thrusting: true }))).toBe(false);
    expect(timer.canActivate(ctx({ steering: true }))).toBe(false);
    expect(timer.canActivate(ctx({ reversing: true }))).toBe(false);
    // One thrust step: v = 3, squared 9 — under the threshold (:347-349).
    stepFlight(state, THRUST_INPUT, physics);
    const v1 = state.vx * state.vx + state.vy * state.vy;
    expect(v1).toBeLessThanOrEqual(DEFAULT_IDLE_MAX_SPEED);
    expect(timer.canActivate(ctx({ velocitySquared: v1 }))).toBe(true);
    // The second: v = 5.1, squared 26.01 — over it.
    stepFlight(state, THRUST_INPUT, physics);
    const v2 = state.vx * state.vx + state.vy * state.vy;
    expect(v2).toBeGreaterThan(DEFAULT_IDLE_MAX_SPEED);
    expect(timer.canActivate(ctx({ velocitySquared: v2 }))).toBe(false);
  });

  it('compares against the squared custom idle threshold', () => {
    const timer = parseTimer('timer 10', '\t"activation requirements"\n\t\tidle 3')!;
    expect(timer.idleMaxSpeed).toBe(9);
    expect(timer.canActivate(ctx({ velocitySquared: 9 }))).toBe(true);
    expect(timer.canActivate(ctx({ velocitySquared: 10 }))).toBe(false);
  });

  it('gates peaceful on non-special weapon fire', () => {
    const timer = parseTimer('timer 10', '\t"activation requirements"\n\t\tpeaceful')!;
    expect(timer.canActivate(ctx({ nonSpecialWeaponFired: false }))).toBe(true);
    expect(timer.canActivate(ctx({ nonSpecialWeaponFired: true }))).toBe(false);
    // Special weapons (anti-missile, tractor beam) never count against the
    // player — Hardpoint::IsSpecial (Hardpoint.cpp:188-193); the flight view
    // filters them out of the signal with isSpecialWeapon.
    const plain = { antiMissile: 0, tractorBeam: 0 };
    expect(isSpecialWeapon({ ...CALM_SPEC, ...plain })).toBe(false);
    expect(isSpecialWeapon({ ...CALM_SPEC, antiMissile: 5 })).toBe(true);
    expect(isSpecialWeapon({ ...CALM_SPEC, tractorBeam: 1 })).toBe(true);
  });

  it('reduces the cloak requirements to the no-cloaking-device truth', () => {
    // This build has no cloaking device: the ship is always uncloaked
    // (MissionTimer.ts header) — `uncloaked` passes trivially, `cloaked`
    // never does, `solo` rides on the absent escort mechanic.
    const uncloaked = parseTimer('timer 10', '\t"activation requirements"\n\t\tuncloaked')!;
    expect(uncloaked.canActivate(ctx())).toBe(true);
    const cloaked = parseTimer('timer 10', '\t"activation requirements"\n\t\tcloaked')!;
    expect(cloaked.canActivate(ctx())).toBe(false);
    const solo = parseTimer('timer 10', '\t"activation requirements"\n\t\tsolo')!;
    expect(solo.requireSolo).toBe(true);
    expect(solo.canActivate(ctx())).toBe(true);
  });
});

describe('MissionTimer.deactivate (MissionTimer.cpp:374-391)', () => {
  function systemTimer(body = ''): MissionTimer {
    return parseTimer('timer 100', `
	"activation requirements"
		system "X"
	on deactivation
		log "Deactivated."
${body}
`)!;
  }

  it('resets the elapsed count and fires the on-deactivation action once', () => {
    const timer = systemTimer();
    const rec = actionRecorder();
    timer.step(ctx({ systemName: 'X' }), rec);
    expect(timer.isActive).toBe(true);
    expect(timer.elapsed).toBe(1);
    // The requirement is lost: deactivate (:294-299).
    timer.step(ctx({ systemName: 'Y' }), rec);
    expect(timer.isActive).toBe(false);
    expect(timer.elapsed).toBe(0); // reset — no `pause when inactive` (:381-383)
    expect(rec.fired.length).toBe(1);
    expect(rec.fired[0]).toBe(timer.onDeactivation);
    // Inactive: the next deactivate is a no-op (:376-378) — the action
    // never fires twice (:385-391, the reference's insert().second).
    timer.step(ctx({ systemName: 'Y' }), rec);
    expect(rec.fired.length).toBe(1);
  });

  it('keeps the elapsed count when it pauses', () => {
    const timer = systemTimer('\t"pause when inactive"\n');
    const rec = actionRecorder();
    timer.step(ctx({ systemName: 'X' }), rec);
    timer.step(ctx({ systemName: 'X' }), rec);
    expect(timer.elapsed).toBe(2);
    timer.step(ctx({ systemName: 'Y' }), rec);
    expect(timer.isActive).toBe(false);
    expect(timer.elapsed).toBe(2); // paused, not reset (:381-383)
    expect(rec.fired.length).toBe(1);
  });

  it('fires at most once across reactivations', () => {
    const timer = systemTimer();
    const rec = actionRecorder();
    timer.step(ctx({ systemName: 'X' }), rec);
    timer.step(ctx({ systemName: 'Y' }), rec); // deactivate, fires
    timer.step(ctx({ systemName: 'X' }), rec); // active again
    timer.step(ctx({ systemName: 'Y' }), rec); // deactivate — no re-fire
    expect(rec.fired.length).toBe(1);
  });

  it('never fires a pre-marked deactivation', () => {
    // `triggered actions: deactivation` pre-inserts the trigger
    // (MissionTimer.cpp:144-154).
    const timer = systemTimer('\t"triggered actions"\n\t\tdeactivation\n');
    const rec = actionRecorder();
    timer.step(ctx({ systemName: 'X' }), rec);
    timer.step(ctx({ systemName: 'Y' }), rec);
    expect(timer.isActive).toBe(false);
    expect(rec.fired.length).toBe(0);
  });

  it('is a no-op while inactive', () => {
    const timer = systemTimer();
    const rec = actionRecorder();
    timer.deactivate(rec);
    expect(rec.fired.length).toBe(0);
    expect(timer.elapsed).toBe(0);
  });
});

describe('Mission timer wiring', () => {
  // The mission-level player surface (MissionPlayer): conditions plus the
  // two space/requirement predicates — the tests' player always has space
  // and meets every requirement.
  function missionPlayer(conditions: ConditionsStore) {
    return { conditions, hasSpace: () => true, meetsRequirements: () => true };
  }

  it('parses the timer key into the mission', () => {
    const mission = missionWith('\ttimer 60 30\n\t\toptional');
    expect(mission.timers.length).toBe(1);
    expect(mission.timers[0].waitTime).toBe(60);
    expect(mission.timers[0].randomWaitTime).toBe(30);
    expect(mission.timers[0].optional).toBe(true);
  });

  it('a non-optional incomplete timer gates completion; optional gates nothing', () => {
    const player = missionPlayer(new ConditionsStore());
    const gated = missionWith('\ttimer 10');
    expect(gated.timers[0].gatesCompletion()).toBe(true);
    expect(gated.isSatisfiedNow(player)).toBe(false);
    gated.timers[0].complete = true;
    expect(gated.isSatisfiedNow(player)).toBe(true);

    const optional = missionWith('\ttimer 10\n\t\toptional');
    expect(optional.timers[0].gatesCompletion()).toBe(false);
    expect(optional.isSatisfiedNow(player)).toBe(true);
  });

  it('accept instantiates the timers — the random variance rolls at accept', () => {
    const player = makePlayer();
    const mission = missionWith('\ttimer 100 50');
    player.acceptMission(mission);
    // The reference rolls at Instantiate (Mission.cpp:1713-1715); the model
    // rolls at accept (Mission.instantiateTimers).
    expect(mission.timers[0].waitTime).toBeGreaterThanOrEqual(100);
    expect(mission.timers[0].waitTime).toBeLessThanOrEqual(149);
  });
});

describe('a timer mission through accept → step → complete', () => {
  it('steps the accepted mission\'s timers and completes the mission at landing', () => {
    const player = makePlayer();
    const mission = missionWith(`
	destination "New Greenland"
	timer 3
		on timeup
			log "The dust settles."
`);
    player.acceptMission(mission);
    // Two of three steps: still gated.
    player.stepMissionTimers(ctx());
    player.stepMissionTimers(ctx());
    expect(mission.timers[0].elapsed).toBe(2);
    expect(mission.isSatisfiedNow(player)).toBe(false);
    expect(mission.canCompleteAt('New Greenland', player)).toBe(false);
    // The third step: the timer completes, its action fires into the
    // logbook, the mission satisfies.
    player.stepMissionTimers(ctx());
    expect(mission.timers[0].complete).toBe(true);
    expect(player.logbook.some(e => e.paragraphs[0] === 'The dust settles.')).toBe(true);
    expect(mission.isSatisfiedNow(player)).toBe(true);
    expect(mission.canCompleteAt('New Greenland', player)).toBe(true);
    // And the landing completes it (the on-visit path never sees it).
    const events = player.checkLanded('New Greenland');
    expect(events.some(e => e.kind === 'completed')).toBe(true);
    expect(player.conditions.get('Timer Test: done')).toBe(1);
  });

  it('a timer action payment lands in the account (clamped at zero)', () => {
    // GameAction.cpp:451-466 — a negative payment the account cannot cover
    // takes the account to zero, never below. GameAction.parse takes the
    // container node (the action keys are its children), as Mission does.
    const player = makePlayer();
    const pay = GameAction.parse(parseData('action\n\tpayment 100\n').children[0], player.conditions);
    expect(pay.payment).toBe(100);
    player.account.credits = 50;
    player.applyGameAction(pay);
    expect(player.account.credits).toBe(150);
    const fine = GameAction.parse(parseData('action\n\tpayment -100\n').children[0], player.conditions);
    // 150 covers the -100: the payment lands in full.
    player.applyGameAction(fine);
    expect(player.account.credits).toBe(50);
    // Now the account cannot cover it: clamped to zero, never below.
    player.account.credits = 50;
    player.applyGameAction(fine);
    expect(player.account.credits).toBe(0);
    player.applyGameAction(fine);
    expect(player.account.credits).toBe(0);
  });

  it('a timer action condition assignment lands in the store', () => {
    const player = makePlayer();
    // The condition-assignment grammar (ConditionAssignments.add): a bare
    // `set "name"` writes 1.
    const action = GameAction.parse(parseData('action\n\tset "timer test: seen"\n').children[0], player.conditions);
    player.applyGameAction(action);
    expect(player.conditions.get('timer test: seen')).toBe(1);
  });
});

describe('timer save/load (the missionDeadlines pattern)', () => {
  const BODY = `
	timer 10
	timer 5
		optional
`;

  it('round-trips elapsed and completion through the blob', () => {
    const player = makePlayer();
    const mission = missionWith(BODY);
    player.acceptMission(mission);
    // Five steps: the first timer is at 5 of 10, the optional one completes.
    for (let i = 0; i < 5; i += 1) player.stepMissionTimers(ctx());
    expect(mission.timers[0].elapsed).toBe(5);
    expect(mission.timers[1].complete).toBe(true);

    const blob = serializePlayer(player, 'space');
    expect(blob.missionTimers?.['Timer Test']).toEqual([
      { elapsed: 5 },
      { elapsed: 5, complete: true },
    ]);

    const decoded = decodeSave(encodeSave(blob));
    expect(decoded).not.toBeNull();
    const restored = new PlayerInfo();
    applySaveBlob(restored, decoded!, { ships: [], start: loadDefaultScenario() });
    // The accepted mission re-parses against the restored conditions (the
    // app's loadGame does the same against the pool) and the timer state
    // comes back with it — entries aligned with the re-parsed timer order.
    const reParsed = missionWith(BODY);
    for (const name of decoded!.missions) {
      if (name !== 'Timer Test') continue;
      const saved = decoded!.missionTimers?.[name];
      if (saved) {
        for (let i = 0; i < Math.min(saved.length, reParsed.timers.length); i += 1) {
          reParsed.timers[i].elapsed = saved[i].elapsed;
          if (saved[i].complete) reParsed.timers[i].complete = true;
        }
      }
      restored.acceptedMissions.push(reParsed);
    }
    expect(restored.acceptedMissions.length).toBe(1);
    const timers = restored.acceptedMissions[0].timers;
    expect(timers[0].elapsed).toBe(5);
    expect(timers[0].complete).toBe(false);
    expect(timers[1].complete).toBe(true);
    // The completed optional timer gates nothing; the running non-optional
    // one still does (Mission.cpp:1126-1129).
    expect(restored.acceptedMissions[0].isSatisfiedNow(restored)).toBe(false);
    timers[0].complete = true;
    expect(restored.acceptedMissions[0].isSatisfiedNow(restored)).toBe(true);
  });

  it('omits the field for missions without timers', () => {
    const player = makePlayer();
    player.acceptMission(missionWith('\tdestination "X"'));
    const blob = serializePlayer(player, 'space');
    expect(blob.missionTimers).toBeUndefined();
    // A blob without the field decodes (the optional-field pattern).
    expect(decodeSave(encodeSave(blob))).not.toBeNull();
  });
});

// A WeaponSpec-shaped object for the isSpecialWeapon checks (the fields the
// helper reads plus the rest of the interface, inert).
const CALM_SPEC = {
  name: 'Test',
  category: 'Guns',
  velocity: 10,
  randomVelocity: 0,
  lifetime: 50,
  randomLifetime: 0,
  reload: 12,
  inaccuracy: 0,
  inaccuracyDistribution: 'triangular' as const,
  acceleration: 0,
  drag: 0,
  shieldDamage: 0,
  hullDamage: 0,
  minableDamage: 0,
  prospecting: 0,
  missileStrength: 0,
  antiMissile: 0,
  tractorBeam: 0,
  sprite: '',
  sound: '',
  ammo: null,
  hitEffect: '',
  range: 500,
  isBeam: false,
};

// U12 — the fired timer's display path. The reference's MissionTimer::Step
// fires the action's MissionAction::Do (MissionTimer.cpp:304-310), which
// pushes the action's conversation panel or dialog text BEFORE the
// GameAction half runs (MissionAction.cpp:319-356 — conversation first,
// dialog second; a timer trigger is neither "offer" nor "visit", so the
// dialog always pushes, :349-350). The fire carries the action (TimerFire);
// resolveTimerFireDisplay renders its content headless through the same
// phrase + substitution layer the mission text uses (MissionText.ts).
describe('The fired timer\'s display path (U12 — MissionAction.cpp:319-356)', () => {
  function loadRealMission(file: string, name: string, onWarn?: (m: string) => void): Mission {
    const root = parseData(readFileSync(file, 'utf8'));
    const node = root.children.find(n => n.tokenOr(0) === 'mission' && n.tokenOr(1) === name);
    if (!node) throw new Error(`mission "${name}" not found`);
    return parseMission(node, new ConditionsStore(), onWarn);
  }

  const ARCHIE_FILE = 'endless-sky/data/sheragi/archaeology missions.txt';
  const MERETI_FILE = 'endless-sky/data/wanderer/wanderers middle.txt';

  it('both timer actions parse with their content — no condition-assignment drift', () => {
    // Sad Archie: the inline conversation parses warning-free (the old
    // parser's condition-assignment fallthrough for the MissionAction-level
    // keys is gone — GameAction.ts models `conversation`/`dialog`).
    const archWarnings: string[] = [];
    const arch = loadRealMission(ARCHIE_FILE, 'Sad Archie', (m) => archWarnings.push(m));
    expect(archWarnings).toEqual([]);
    expect(arch.timers[0].onTimeup?.conversationNode).not.toBeNull();

    // Mereti: the dialog key parses with its text resident. The two npc
    // blocks' custom fleet definitions parse too (wave 3A — NPC.ts's fleet
    // conversion; the block's fleets carry the definitions' variants), so
    // the mission parses warning-free, timer action included.
    const merWarnings: string[] = [];
    const mer = loadRealMission(MERETI_FILE, 'Wanderers: Mereti Observation', (m) => merWarnings.push(m));
    expect(merWarnings).toEqual([]);
    expect(mer.npcs.length).toBe(2);
    for (const npc of mer.npcs) {
      expect(npc.fleets.length).toBe(1);
      expect(npc.fleets[0].custom).not.toBeNull();
      expect(npc.fleets[0].count).toBe(1);
    }
    expect(mer.timers[0].onTimeup?.dialog.isEmpty()).toBe(false);
  });

  it('Sad Archie\'s fired conversation reaches the display path', () => {
    const player = makePlayer();
    const mission = loadRealMission(ARCHIE_FILE, 'Sad Archie');
    player.acceptMission(mission);
    const timer = mission.timers[0];
    // One step from firing: the random roll landed at accept (the reference
    // rolls at Instantiate, Mission.cpp:1713-1715).
    timer.elapsed = timer.waitTime - 1;
    // CALM: Ildaria, adrift, no weapons fired — the timer's requirements
    // (system/idle/uncloaked/peaceful, MissionTimer.cpp:321-362) all hold.
    const fires = player.stepMissionTimers(ctx());
    expect(fires).toHaveLength(1);
    expect(fires[0].mission).toBe(mission);
    expect(fires[0].trigger).toBe('timeup');
    // The fire carries the action — its conversation IS the display content.
    expect(fires[0].action).toBe(timer.onTimeup);
    const display = resolveTimerFireDisplay(fires[0].action, mission, {
      firstName: player.firstName,
      lastName: player.lastName,
    });
    expect(display?.kind).toBe('conversation');
    if (display?.kind !== 'conversation') throw new Error('unreachable');
    expect(display.node).toBe(timer.onTimeup!.conversationNode);
    expect(display.title).toBe('Sad Archie');
  });

  it('Mereti\'s fired dialog reaches the display path — <planet> filled', () => {
    const player = makePlayer();
    const mission = loadRealMission(MERETI_FILE, 'Wanderers: Mereti Observation');
    // The mission carries no `destination` key: the reference resolves one
    // at Instantiate to the player's planet (Mission.cpp:1570-1577 — "if no
    // destination is specified, it is the same as the source planet"); the
    // test sets the state that resolution produces.
    mission.destination = 'Spera Anatrusk';
    player.acceptMission(mission);
    const timer = mission.timers[0];
    timer.elapsed = timer.waitTime - 1;
    // The timer's system requirement: Mesuket (MissionTimer.cpp:321-325).
    const fires = player.stepMissionTimers(ctx({ systemName: 'Mesuket' }));
    expect(fires).toHaveLength(1);
    expect(fires[0].trigger).toBe('timeup');
    const display = resolveTimerFireDisplay(fires[0].action, mission, {
      firstName: player.firstName,
      lastName: player.lastName,
    });
    expect(display?.kind).toBe('dialog');
    if (display?.kind !== 'dialog') throw new Error('unreachable');
    // The <planet> substitution filled with the mission destination.
    expect(display.text).toContain('Time to return to Spera Anatrusk.');
    expect(display.text).not.toContain('<planet>');
  });

  it('the on-timeup GameAction half runs beside the display', () => {
    const player = makePlayer();
    const mission = missionWith(`
	destination "New Greenland"
	timer 2
		on timeup
			payment 500
			log "The device chimed."
			dialog \`Time is up.\`
`);
    player.acceptMission(mission);
    const timer = mission.timers[0];
    timer.elapsed = timer.waitTime - 1;
    const before = player.account.credits;
    const fires = player.stepMissionTimers(ctx());
    expect(fires).toHaveLength(1);
    // The half ran through the player (the reference's action.Do,
    // MissionAction.cpp:356): the payment landed, the log was written.
    expect(player.account.credits).toBe(before + 500);
    expect(player.logbook.some(e => e.paragraphs.includes('The device chimed.'))).toBe(true);
    // And the fire still carries the display content (the reference pushes
    // the dialog panel before the half runs, MissionAction.cpp:335-351).
    const display = resolveTimerFireDisplay(fires[0].action, mission, {
      firstName: player.firstName,
      lastName: player.lastName,
    });
    expect(display?.kind).toBe('dialog');
    if (display?.kind !== 'dialog') throw new Error('unreachable');
    expect(display.text).toBe('Time is up.');
  });
});