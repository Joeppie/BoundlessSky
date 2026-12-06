// The hail system — the reference's hail selection at this build's scale.
//
// The reference's pieces, and where each lives:
//   - Government::GetHail (Government.cpp:705-717): the ship's government
//     picks its phrase pool by Politics::IsEnemy (Government.cpp:832-835 →
//     Politics.cpp:77-103 — the player's reputation with it, below zero) and
//     the ship's disabled state: hostile / hostile disabled / friendly /
//     friendly disabled. A government that states no such phrase renders "".
//   - Ship::GetHail (Ship.cpp:1965-1974): the ship's OWN hail phrase first —
//     but that pointer is only ever set from a `person` definition's `hail`
//     key (Person.cpp:55, Engine.cpp:2110 SetHailPhrase), and this build
//     spawns no persons (traffic comes from fleets), so the government pool
//     always answers. Then: empty string short-circuits; otherwise
//     `<npc>` = the ship's given name and Format::Replace runs the player's
//     substitutions (PlayerInfo::GetSubstitutions, PlayerInfo.cpp:2942-2992).
//   - HailPanel's ship constructor (HailPanel.cpp:49-140) — the H-key flow's
//     message selection, in order: mute personality or Drone category →
//     "(There is no response to your hail.)" (:61-67); a government language
//     the player does not know → "(An alien voice says something in a
//     language you do not recognize.)" (:63, :68-69); an enemy government →
//     the bribe offer plus the hostile hail (:70-83, :138-139); a friendly
//     ship → help offers when the flagship needs fuel/energy/repair
//     (:84-136); otherwise the ship's own hail (:138-139).
//   - The display layer: Message::Text (Message.cpp:251-269) runs
//     Format::Replace(Phrase::ExpandPhrases(text), subs) — the ${...}
//     expansion happens at display, the <key> substitution at GetHail.
//   - Engine::SendHails (Engine.cpp:2153-2177): the AMBIENT hail — every
//     frame, Random::Int(600) (≈ once per 600 frames), one random ship from
//     those passing CanSendHail(player, true) (Ship.cpp:1998-2024) sends its
//     hail to the message log.
//
// What this build carries, and what it does not (docs/LIMITS.md):
//   - The H-key flow shows the selection's text in the status message; the
//     reference's panel chrome, the bribe action, the fuel/energy/repair
//     assistance and the tribute flow are not modeled (no bribery, no
//     assistance, no domination — an enemy ship still answers with its
//     hostile hail, as the reference's panel does under the bribe offer).
//   - The flagship-need branches (HailPanel.cpp:84-136) have no counterpart:
//     this build models no fuel/energy/repair need and no disabled state.
//     The hailed ship's isDisabled is therefore always false at the call
//     site (combat destroys rather than disables — a dead ship cannot be
//     targeted), and the two disabled pools are exercised by tests only.
//   - The player knows no language: the reference grants "language: X"
//     through campaign missions (avgi 0 first contact.txt:267, heliarch
//     intro.txt:2114, ...) — none loaded — so the language gate reduces to
//     the government's language being empty (the reference's condition read
//     is 0 for an ungranted condition; our conditions store reads unset as 0
//     too, ConditionSet.ts).
//   - The ambient SendHails cadence is NOT wired: the selection and the
//     CanSendHail gates are ported here (canSendHail, tested), but no
//     per-frame roll posts ambient hails — the H-key hail is the build's
//     hail surface. The reference's message log (which the ambient hail
//     posts to, Engine.cpp:2175) has no counterpart; the status message is
//     the one channel.
//   - The substitution keys this build does not carry stay out of the map
//     (playerHailSubstitutions below): <original first>/<original last>, the
//     start-derived keys (<start planet>, <start credits>, ...) and the
//     global text replacements (GameData::GetTextReplacements —
//     PlayerInfo.cpp:2944; substitutions.txt). Measured 2026-12-06: the
//     <...> tokens inside the phrases the governments' hail keys reference
//     are exactly <last> (friendly civilian, human/hails.txt:2526), <ship>
//     and <system> (the ka'het pools) — all player keys; the mission-surface
//     tokens (<payment>, <planet>, ...) ride on the mission/dialog phrases,
//     which the mission-text layer renders (MissionText.ts). An unknown
//     <key> renders raw exactly as the reference's Format::Replace leaves it.

import { Phrase, type PhraseRegistry, type Rand } from './Phrase';
import { replace } from '../util/Format';
import { PLAYER_GOVERNMENT, type Politics } from './Politics';
import type { GovernmentInfo } from '../data/GovernmentData';
import type { Date } from '../util/Date';

// The reference's two fixed, non-phrase responses (HailPanel.cpp:66-69).
export const NO_RESPONSE_HAIL = '(There is no response to your hail.)';
export const UNRECOGNIZED_LANGUAGE_HAIL = '(An alien voice says something in a language you do not recognize.)';

// Government::GetHail's four pools (Government.cpp:709-714).
export type HailPool = 'friendly' | 'friendly-disabled' | 'hostile' | 'hostile-disabled';

// The pool a hail draws from (Government.cpp:709-714).
export function hailPool(isEnemy: boolean, isDisabled: boolean): HailPool {
  if (isEnemy) return isDisabled ? 'hostile-disabled' : 'hostile';
  return isDisabled ? 'friendly-disabled' : 'friendly';
}

// The phrase name a government states for a pool (Government.cpp:505-512 —
// the load-time pointers); null when the government states none, and
// GetHail returns "" then (Government.cpp:714).
export function governmentHailPhraseName(gov: GovernmentInfo | null | undefined, pool: HailPool): string | null {
  switch (pool) {
    case 'friendly': return gov?.friendlyHail ?? null;
    case 'friendly-disabled': return gov?.friendlyDisabledHail ?? null;
    case 'hostile': return gov?.hostileHail ?? null;
    case 'hostile-disabled': return gov?.hostileDisabledHail ?? null;
  }
}

// Government::GetHail (Government.cpp:705-717): the pool's phrase rendered,
// or "" when the government states no such phrase or the registry knows
// none. The reference resolves the name through GameData::Phrases().Get at
// government load (get-or-create — an undefined name holds an empty phrase,
// Phrase.cpp:158/172, rendering ""); find() here is the same outcome without
// the registry side effect.
export function governmentHail(
  gov: GovernmentInfo | null | undefined,
  pool: HailPool,
  phrases: PhraseRegistry | null,
  rand: Rand = Math.random,
): string {
  const name = governmentHailPhraseName(gov, pool);
  if (!name) return '';
  const phrase = phrases?.find(name);
  return phrase ? phrase.get(rand) : '';
}

// The display layer over a hail's text: the ${...} phrase expansion, then
// the <key> substitution (Message.cpp:251-269 — ExpandPhrases inside
// Format::Replace; this build runs the two layers in the order MissionText
// already uses, MissionText.ts:33-35, citing Mission.cpp:1783-1786). The
// reference bakes the player substitutions at GetHail (Ship.cpp:1972-1973)
// and expands at display; the difference is observable only when a
// substitution value or an expansion introduces another token — none does
// (measured: the data's substitution values are plain names and numbers).
export function renderHailText(
  text: string,
  subs: Map<string, string>,
  phrases: PhraseRegistry | null,
  rand: Rand = Math.random,
): string {
  return replace(Phrase.expandPhrases(text, phrases, rand), subs);
}

// The player state the hail substitutions read — the slice of PlayerInfo the
// flight view carries.
export interface HailPlayerState {
  firstName: string;
  lastName: string;
  systemName: string;
  previousSystem: string;
  previousPlanet: string;
  date: Date | null;
  flagship: { givenName: string; modelName: string } | null;
}

// PlayerInfo::AddPlayerSubstitutions (PlayerInfo.cpp:2952-2992) — the keys
// this build knows. <current planet> is absent exactly as in flight: the
// reference sets it only while landed (SetPlanet(nullptr) on leaving,
// Engine.cpp:360); <previous system>/<previous planet> only when known.
export function playerHailSubstitutions(state: HailPlayerState): Map<string, string> {
  const subs = new Map<string, string>();
  subs.set('<first>', state.firstName);
  subs.set('<last>', state.lastName);
  if (state.flagship) {
    subs.set('<ship>', state.flagship.givenName);
    subs.set('<model>', state.flagship.modelName);
    subs.set('<flagship>', state.flagship.givenName);
    subs.set('<flagship model>', state.flagship.modelName);
  }
  subs.set('<system>', state.systemName);
  subs.set('<current system>', state.systemName);
  if (state.previousSystem) subs.set('<previous system>', state.previousSystem);
  if (state.previousPlanet) subs.set('<previous planet>', state.previousPlanet);
  if (state.date && state.date.valid()) {
    subs.set('<date>', state.date.toString());
    subs.set('<day>', state.date.longString());
  }
  return subs;
}

// The hailed ship, as the flight view knows it.
export interface HailTarget {
  // The ship's government (the fleet's — Fleet.cpp:89-98).
  government: string;
  // Its given name — the <npc> substitution (Ship.cpp:1972).
  givenName: string;
  // The personality trait tokens the fleet states (Fleet.cpp:100-105); the
  // reference's IsMute reads the MUTE flag (Personality.cpp:101, :442-445).
  personality: string[];
  // The hull's category (categories.txt) — "Drone" is always unpiloted
  // (HailPanel.cpp:61-62).
  category: string;
  // The reference's Ship::IsDisabled — always false at this build's call
  // site (combat destroys rather than disables; header above).
  isDisabled: boolean;
}

// The selection context — the flight view's loaded state.
export interface HailContext {
  governments: Map<string, GovernmentInfo> | null;
  politics: Politics | null;
  phrases: PhraseRegistry | null;
  // The player's substitutions (playerHailSubstitutions).
  substitutions: Map<string, string>;
  rand?: Rand;
}

// What the hail answered:
//   - 'fixed' — one of the reference's two canned responses (HailPanel.cpp
//     :66-69);
//   - 'ship' — the government pool's hail. An empty text means the ship has
//     nothing to say (Government.cpp:714): the reference leaves the panel
//     message empty and skips the log line (HailPanel.cpp:432-434), and this
//     build's status line stays untouched.
export type HailOutcome =
  | { kind: 'fixed'; text: string }
  | { kind: 'ship'; text: string };

// The H-key hail's selection — HailPanel's ship-constructor order
// (HailPanel.cpp:56-140): mute → no response; unknown language → the alien
// voice; otherwise the government pool (enemy or friendly, Politics::
// IsEnemy — Government.cpp:832-835) rendered through the substitution and
// expansion layers.
export function hail(target: HailTarget, context: HailContext): HailOutcome {
  const rand = context.rand ?? Math.random;
  const gov = context.governments?.get(target.government);
  // HailPanel.cpp:61-67 — drones and mute personalities never respond.
  const isMute = target.personality.includes('mute') || target.category === 'Drone';
  if (isMute) return { kind: 'fixed', text: NO_RESPONSE_HAIL };
  // HailPanel.cpp:63, :68-69 — the language gate (the player knows no
  // language in this build; header above).
  if (gov?.language) return { kind: 'fixed', text: UNRECOGNIZED_LANGUAGE_HAIL };
  // Government::GetHail's pool (Government.cpp:709-714). Without politics
  // loaded the fleet tick has not resolved; the reference always has a
  // politics, and the phrases load in the same pass, so this is unreachable
  // together with a rendered hail.
  const isEnemy = context.politics
    ? context.politics.isEnemy(PLAYER_GOVERNMENT, target.government)
    : false;
  const text = governmentHail(gov, hailPool(isEnemy, target.isDisabled), context.phrases, rand);
  if (text === '') return { kind: 'ship', text: '' };
  // Ship::GetHail (Ship.cpp:1967-1973): <npc> — the hailed ship's given
  // name — then the substitution layer, with the display-time ${...}
  // expansion in the same pass (renderHailText).
  const subs = new Map(context.substitutions);
  subs.set('<npc>', target.givenName);
  return { kind: 'ship', text: renderHailText(text, subs, context.phrases, rand) };
}

// CanSendHail (Ship.cpp:1998-2024) — the gate the AMBIENT path (SendHails,
// Engine.cpp:2153-2177) and the AI's helper hails (Engine.cpp:2928-2956)
// run; the H-key panel does not consult it (it checks mute/language itself,
// HailPanel.cpp:61-69). Exported and tested because the ambient wiring is
// deferred (header above): the gates are ported, the cadence is not.
// CannotAct(COMMUNICATION) (Ship.cpp:2014) is treated as always able — this
// build models no communication action state.
export interface CanSendHailInput {
  sameSystem: boolean;
  isPlayerShip: boolean;
  // The personality's MUTE/QUIET flags (Personality.cpp:101, :115).
  isMute: boolean;
  isQuiet: boolean;
  government: GovernmentInfo | null | undefined;
  // The player's "language: X" condition (Ship.cpp:2021) — false always in
  // this build (header above).
  playerKnowsLanguage: boolean;
  // SendHails' allowUntranslated (Engine.cpp:2163); false for the direct-
  // hail and AI paths (Ship.cpp:2020-2021).
  allowUntranslated: boolean;
}

export function canSendHail(input: CanSendHailInput): boolean {
  if (!input.sameSystem) return false;
  const gov = input.government;
  if (!gov || input.isPlayerShip) return false;
  if (input.isMute || input.isQuiet) return false;
  if (!(input.allowUntranslated && gov.sendUntranslatedHails)
      && gov.language && !input.playerKnowsLanguage)
    return false;
  return true;
}
