import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import { ConditionsStore } from './ConditionsStore.ts';
import { Mission, parseMission } from './Mission.ts';
import { SHIP_EVENT } from './NPC.ts';
import { Date as GameDate } from '../util/Date.ts';

// Tests mirror the reference's Intro [0] mission against the real
// intro missions.txt — the source of the first quest of the default start.

function missionNode() {
  const root = parseData(readFileSync('endless-sky/data/human/intro missions.txt', 'utf8'));
  const node = root.children.find(n => n.tokenOr(0) === 'mission' && n.tokenOr(1) === 'Intro [0]');
  if (!node) throw new Error('mission "Intro [0]" not found in intro missions.txt');
  return node;
}

describe('Mission (Intro [0] from intro missions.txt)', () => {
  it('parses identity, placement and conditions', () => {
    const conditions = new ConditionsStore();
    const mission = parseMission(missionNode(), conditions);

    expect(mission.name).toBe('Intro [0]');
    expect(mission.displayName).toBe('Passenger to <planet>');
    expect(mission.description).toContain('destination');
    expect(mission.landing).toBe(true);
    expect(mission.passengers).toBe(1);
    expect(mission.source).toBe('New Boston');
    expect(mission.destination).toBe('New Greenland');
    expect(mission.toOffer.test()).toBe(false); // "start: default" not set yet
    expect(mission.toAccept.test()).toBe(false);  // no ships yet
    expect(mission.onOfferConversation).toBe('intro mission');
    expect(mission.substitutions.get('<trade>')).toBe('stock up on medical goods');
    expect(mission.substitutions.get('<while>')).toContain('big manufacturing worlds');
  });

  it('is offerable once the start is applied and the player owns a ship', () => {
    const conditions = new ConditionsStore();
    conditions.set('start: default', 1);
    // Derived condition: one ship present.
    conditions.provideNamed('total ships', () => 1);
    conditions.providePrefixed('ships: ', () => 0);

    const mission = parseMission(missionNode(), conditions);

    expect(mission.toOffer.test()).toBe(true);
    expect(mission.toAccept.test()).toBe(true);
    expect(mission.isOfferable()).toBe(true);
  });

  it('an interceptor-only fleet makes the mission unofferable', () => {
    const conditions = new ConditionsStore();
    conditions.set('start: default', 1);
    conditions.provideNamed('total ships', () => 1);
    conditions.providePrefixed('ships: ', (category) => (category === 'Fighter' ? 1 : 0));

    const mission = parseMission(missionNode(), conditions);

    // "total ships" > "ships: Fighter" + "ships: Drone" → 1 > 1 → false
    expect(mission.toAccept.test()).toBe(false);
    expect(mission.isOfferable()).toBe(false);
  });

  it('parses the on-accept log entries (plain + special)', () => {
    const conditions = new ConditionsStore();
    const mission = parseMission(missionNode(), conditions);

    expect(mission.onAccept.logEntries.length).toBe(1);
    expect(mission.onAccept.logEntries[0].paragraphs[0]).toContain('James');
    expect(mission.onAccept.specialLogEntries.get('Minor People')?.get('James')).toBeTruthy();
    expect(mission.onAccept.specialLogEntries.get('Minor People')?.get('James')?.paragraphs[0]).toContain('old man');
  });

  it('parses the conversation', () => {
    const root = parseData(readFileSync('endless-sky/data/human/intro missions.txt', 'utf8'));
    const conversationNode = root.children.find(n => n.tokenOr(0) === 'conversation' && n.tokenOr(1) === 'intro mission');
    expect(conversationNode).toBeTruthy();
  });
});

describe('Mission payment (Intro [0])', () => {
  it('reads the payment from the on-complete action, not an apparent one', () => {
    const conditions = new ConditionsStore();
    const mission = parseMission(missionNode(), conditions);
    // intro missions.txt:579-603 — `on complete: payment 10000`. The
    // reference fills "<payment>" from the apparent payment when one is set
    // (Mission.cpp:1670-1671), otherwise from the complete action's payment
    // (MissionAction.cpp:374-389) — the intro line's case.
    expect(mission.onComplete.payment).toBe(10000);
    expect(mission.paymentApparent).toBe(0);
  });
});

describe('Mission grammar (the keys the quest line uses)', () => {
  // Each synthetic node carries one key; the parser reads it into the field
  // the reference's Mission::Load (Mission.cpp:146-421) fills it into.
  function parseOne(body: string, conditions = new ConditionsStore()): Mission {
    const root = parseData(`mission "Test"\n${body}\n`);
    const node = root.children.find(n => n.tokenOr(0) === 'mission')!;
    return parseMission(node, conditions);
  }

  it('reads priority, non-blocking, minor, precedence, invisible and autosave', () => {
    const mission = parseOne(`
	priority
	non-blocking
	"offer precedence" 3
	invisible
	autosave
`);
    expect(mission.priority).toBe(true);
    expect(mission.nonBlocking).toBe(true);
    expect(mission.minor).toBe(false);
    expect(mission.offerPrecedence).toBe(3);
    expect(mission.invisible).toBe(true);
    expect(mission.autosave).toBe(true);
    expect(parseOne('\tminor').minor).toBe(true);
  });

  it('reads the location keys and the blocked message', () => {
    expect(parseOne('\tlanding').location).toBe('landing');
    expect(parseOne('\tshipyard').location).toBe('shipyard');
    expect(parseOne('\tjob board').location).toBe('job');
    expect(parseOne('\tblocked `Need <capacity>.`').blocked).toBe('Need <capacity>.');
    // The default location is the spaceport (Mission.cpp:240-264).
    expect(parseOne('').location).toBe('spaceport');
  });

  it('reads cargo and repeat', () => {
    const cargo = parseOne('\tcargo "raw eel" 34');
    expect(cargo.cargoName).toBe('raw eel');
    expect(cargo.cargoSize).toBe(34);
    // `repeat` bare: unlimited; `repeat n`: offered while under n; default 1.
    expect(parseOne('\trepeat').repeatCount).toBe(0);
    expect(parseOne('\trepeat 3').repeatCount).toBe(3);
    expect(parseOne('').repeatCount).toBe(1);
  });

  it('reads to complete / to fail as condition sets', () => {
    const conditions = new ConditionsStore();
    conditions.set('gate', 1);
    const mission = parseOne(`
	to complete
		has "gate"
	to fail
		never
`, conditions);
    expect(mission.hasToComplete).toBe(true);
    expect(mission.toComplete.test()).toBe(true);
    expect(mission.hasToFail).toBe(true);
    expect(mission.toFail.test()).toBe(false);
    expect(mission.isFailedNow({ conditions })).toBe(false);
    conditions.set('gate', 0);
    expect(mission.toComplete.test()).toBe(false);
  });

  it('reads the on-visit dialog and the on-decline / on-fail actions', () => {
    const visit = parseOne(`
	on visit
		dialog \`You've reached <destination>, but not yet.\`
`);
    expect(visit.onVisitText).toContain('not yet');
    const phrase = parseOne(`
	on visit
		dialog phrase "generic arrived-without-npc dialog"
`);
    expect(phrase.onVisitPhrase).toBe('generic arrived-without-npc dialog');
    const actions = parseOne(`
	on decline
		log "Declined."
	on fail
		log "Failed."
`);
    expect(actions.onDecline?.logEntries.length).toBe(1);
    expect(actions.onFail?.logEntries.length).toBe(1);
  });

  it('reads both deadline forms', () => {
    // Fixed: `deadline <day> <month> <year>` (Mission.cpp:180-181).
    const fixed = parseOne('\tdeadline 5 8 3013');
    expect(fixed.deadline?.day).toBe(5);
    expect(fixed.deadline?.month).toBe(8);
    expect(fixed.deadline?.year).toBe(3013);
    expect(fixed.needsDeadlineResolution()).toBe(false);
    // Bare: multiplier += 2 (:182-190).
    const bare = parseOne('\tdeadline');
    expect(bare.deadlineMultiplier).toBe(2);
    expect(bare.deadlineBase).toBe(0);
    expect(bare.needsDeadlineResolution()).toBe(true);
    // base + multiplier.
    const both = parseOne('\tdeadline 4 6');
    expect(both.deadlineBase).toBe(4);
    expect(both.deadlineMultiplier).toBe(6);
  });

  it('resolves a relative deadline only with a date and a jump count', () => {
    const mission = parseOne('\tdeadline');
    mission.deadlineMultiplier = 2;
    // No jumps: unresolved.
    mission.resolveRelativeDeadline(new GameDate(1, 1, 3013), null);
    expect(mission.deadline).toBeNull();
    // A date but no jumps: still unresolved.
    mission.resolveRelativeDeadline(null, 3);
    expect(mission.deadline).toBeNull();
    // Both: today + base + multiplier × jumps.
    const today = new GameDate(1, 1, 3013);
    mission.resolveRelativeDeadline(today, 3);
    expect(mission.deadline).not.toBeNull();
    expect(mission.deadline!.daysSinceEpoch() - today.daysSinceEpoch()).toBe(6);
    // Resolving again is a no-op.
    const first = mission.deadline;
    mission.resolveRelativeDeadline(new GameDate(20, 1, 3013), 9);
    expect(mission.deadline).toBe(first);
  });

  it('fails on a passed deadline, once', () => {
    const mission = parseOne('\tdeadline 5 8 3013');
    const before = new GameDate(4, 8, 3013);
    expect(mission.checkDeadlinePassed(before)).toBe(false);
    expect(mission.failed).toBe(false);
    const after = new GameDate(6, 8, 3013);
    expect(mission.checkDeadlinePassed(after)).toBe(true);
    expect(mission.failed).toBe(true);
    // Already failed: no re-marking.
    expect(mission.checkDeadlinePassed(after)).toBe(false);
  });

  it('keeps an inline conversation and parses the npc block', () => {
    const conditions = new ConditionsStore();
    const root = parseData(`
mission "Test"
	on offer
		conversation
			\`Text.\`
				accept
	on complete
		payment 100
		conversation "some stock conversation"
	npc save
		system destination
`);
    const node = root.children.find(n => n.tokenOr(0) === 'mission')!;
    const warnings: string[] = [];
    const mission = parseMission(node, conditions, (m) => warnings.push(m));
    expect(mission.onOfferConversation).toBeNull();
    expect(mission.onOfferConversationNode).not.toBeNull();
    expect(mission.onCompleteConversation).toBe('some stock conversation');
    expect(mission.onComplete.payment).toBe(100);
    // The npc block parses into the NPC model (gap #3): `save` sets
    // failIf DESTROY (NPC.cpp:89-90) and `system destination` marks the
    // block at the mission's destination (NPC.cpp:130-131).
    expect(mission.npcs.length).toBe(1);
    expect(mission.npcs[0].failIf & SHIP_EVENT.DESTROY).toBeTruthy();
    expect(mission.npcs[0].isAtDestination).toBe(true);
    // The drift detector: the npc key no longer warns.
    expect(warnings.some(w => w.includes('npc'))).toBe(false);
  });
});
