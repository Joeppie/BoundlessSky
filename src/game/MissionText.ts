// The mission's display text — the substitutions and the phrase expansion
// layered over a mission's title/description/dialog. The reference bakes
// them at Instantiate (Mission.cpp:1652-1690 — the display substitutions,
// :1783-1786 — Format::Replace(ExpandPhrases(text), subs)); this build
// renders at display time through the same layer (DialogSettings.ts header).
// Extracted from the app's missionText (Game.ts) so the headless tests can
// resolve a fired timer action's content (U12) against the same machinery —
// the reference's timer fire displays through MissionAction::Do's dialog
// path (MissionAction.cpp:335-351), substitutions included.

import { Phrase, type PhraseRegistry } from './Phrase.ts';
import { replace, CreditString, MassString } from '../util/Format.ts';
import type { Mission } from './Mission.ts';
import type { GameAction } from './GameAction.ts';
import type { DataNode } from '../data/DataNode.ts';

export interface MissionTextContext {
  // The pilot's name keys (<first>/<last>).
  firstName: string;
  lastName: string;
  // The player's current planet keys <origin> (the reference's Instantiate
  // reads player.GetPlanet(), Mission.cpp:1663-1667) — empty in flight, where
  // the mission's fixed source name stands in.
  origin?: string;
  // The loaded phrase registry (null until loaded — unknown ${...} names
  // degrade to the bare name, the reference's fallback).
  phrases?: PhraseRegistry | null;
  // The flagship's display names (<ship>/<model>), null without one.
  flagship?: { givenName: string; modelName: string } | null;
}

// Substitute a mission's title/description with the same substitutions the
// mission conversation uses (<planet>, <destination>, <origin>, <trade>,
// <while>, plus the player's reserved keys). The mission's own display
// substitutions (the reference's Instantiate, Mission.cpp:1652-1667) ride
// on top: cargo, passengers, payment and the resolved deadline. The
// reference expands ${...} phrases over the raw text first, then applies
// the substitutions (Mission.cpp:1783-1786: Format::Replace(ExpandPhrases
// (text), subs)) — this does the same, in the same order.
export function renderMissionText(text: string, mission: Mission, context: MissionTextContext): string {
  const subs = new Map<string, string>();
  subs.set('<first>', context.firstName);
  subs.set('<last>', context.lastName);
  subs.set('<planet>', mission.destination);
  subs.set('<destination>', mission.destination);
  // <origin> — the player's planet at the reference's Instantiate
  // (Mission.cpp:1663-1667); the mission's fixed source name stands in when
  // no planet is set (in flight) or none is carried (SPEC-0040.5).
  subs.set('<origin>', context.origin || mission.source);
  for (const [key, value] of mission.substitutions) subs.set(key, value);
  // The NPC substitutions (Mission.cpp:1697-1707 → NPC.cpp:704-708):
  // "<npc>" — the last NPC block's first ship's given name — and
  // "<npc model>", filled at instantiate (accept). They layer over the
  // mission's own substitutions, the reference's shared-map order.
  for (const [key, value] of mission.npcSubs) subs.set(key, value);
  // The waypoint/stopover/mark list substitutions (Mission.cpp:1672-1690)
  // — <waypoints>, <stopovers>, <planet stopovers>, <marks> — captured
  // at accept (Mission.fillTextSubstitutions), like the reference's text
  // baked at Instantiate.
  for (const [key, value] of mission.textSubs) subs.set(key, value);
  if (mission.cargoName) {
    subs.set('<commodity>', mission.cargoName);
    subs.set('<tons>', MassString(mission.cargoSize));
    subs.set('<cargo>', `${MassString(mission.cargoSize)} of ${mission.cargoName}`);
  }
  subs.set('<bunks>', String(mission.passengers));
  subs.set('<passengers>', mission.passengers === 1 ? 'passenger' : 'passengers');
  subs.set('<fare>', mission.passengers === 1 ? 'a passenger' : `${mission.passengers} passengers`);
  // The "<payment>" substitution, in the reference's Instantiate order:
  // the apparent payment pre-fills it (Mission.cpp:1670-1671), and the
  // on-complete action's instantiated payment overwrites it when the
  // action computes one (GameAction.cpp:548-549 — the COMPLETE trigger
  // instantiates first so its "<payment>" lands before the other actions'
  // text read it).
  if (mission.paymentApparent !== 0)
    subs.set('<payment>', CreditString(Math.abs(mission.paymentApparent)));
  if (mission.onComplete.paid() !== 0)
    subs.set('<payment>', CreditString(Math.abs(mission.onComplete.paid())));
  if (mission.deadline) {
    subs.set('<date>', mission.deadline.toString());
    subs.set('<day>', mission.deadline.longString());
  }
  if (context.flagship) {
    subs.set('<ship>', context.flagship.givenName);
    subs.set('<model>', context.flagship.modelName);
  }
  return replace(Phrase.expandPhrases(text, context.phrases ?? null), subs);
}

// What a fired timer action displays — the reference's MissionAction::Do
// (MissionAction.cpp:319-351): the action's conversation panel when it
// carries a non-empty conversation, else its dialog text. A timer trigger
// is neither "offer" nor "visit", so the dialog always pushes (:349-350 —
// `isUnique || trigger != "visit"`). The descriptor carries the mission and
// the rendered content; the app layer hosts it (FlightScreen's overlay).
// The conversation variant's substitutions/phrases are the app's display
// resources (the mission pool's file-level replacements and the loaded
// phrase registry) — the resolver leaves them for the app to fill.
export type TimerFireDisplay =
  | {
    kind: 'conversation';
    mission: Mission;
    node: DataNode;
    title: string;
    substitutions?: Map<string, string>;
    phrases?: PhraseRegistry | null;
  }
  | { kind: 'dialog'; mission: Mission; text: string; title: string };

export interface TimerFireContext extends MissionTextContext {
  // Resolve a stock conversation name to its node — the reference resolves
  // conversations tree-wide at Instantiate (MissionAction.cpp:94-97), so a
  // timer action carrying `conversation "<name>"` finds it there. Null when
  // the name is unknown (the action then falls through to its dialog).
  lookupConversation?: (name: string) => DataNode | null;
  onWarn?: (message: string) => void;
}

// Resolve a fired timer action's display content — the reference's
// MissionAction::Do's panel push (MissionAction.cpp:319-351). Headless: the
// U12 tests fire a real data mission's timer and resolve the fire through
// this function, which runs the same phrase + substitution layer the
// mission text uses (renderMissionText) — so <planet> and the other keys
// fill exactly as they do at landing. Returns null when the action carries
// neither a conversation nor dialog text (the GameAction half still ran —
// the timer fires it through the player before the display is resolved).
export function resolveTimerFireDisplay(
  action: GameAction,
  mission: Mission,
  context: TimerFireContext,
): TimerFireDisplay | null {
  const title = renderMissionText(mission.title, mission, context);
  // Conversation first (MissionAction.cpp:322-334): the inline node, or the
  // stock name resolved through the caller's lookup.
  const node = action.conversationNode
    ?? (action.conversationName
      ? context.lookupConversation?.(action.conversationName) ?? null
      : null);
  if (action.conversationName && !node)
    context.onWarn?.(`mission "${mission.name}": timer conversation "${action.conversationName}" is not among the loaded conversations — not shown`);
  if (node) return { kind: 'conversation', mission, node, title };
  // Otherwise the dialog (MissionAction.cpp:335-351): the lines render
  // through the phrase hook (named phrases draw; the reference's dialog
  // bakes them at Instantiate, DialogSettings.cpp:127-144 — this build
  // renders at display time, the DialogSettings.ts header's note), then the
  // substitution layer runs over the joined text.
  if (!action.dialog.isEmpty()) {
    const raw = action.dialog.text((name) => {
      if (!name) return '';
      const phrase = context.phrases?.find(name);
      return phrase ? phrase.get() : name;
    });
    const text = renderMissionText(raw, mission, context);
    if (text) return { kind: 'dialog', mission, text, title };
  }
  return null;
}