// The AI personality catalog — the reference's Personality class
// (endless-sky/source/Personality.h/.cpp, pinned v0.11.4) ported whole.
//
// The reference defines personalities in code, not data: there is no
// personalities.txt. A `personality` block (in a fleet definition, an `npc`
// block or a `person` block — Fleet.cpp:112-113, NPC.cpp:154-155,
// Person.cpp:52-53) names traits; Personality::Load (Personality.cpp:126-160)
// parses the block's tokens against the TOKEN map (Personality.cpp:37-79,
// 39 traits) and the COMPOSITE_TOKEN map (Personality.cpp:112-115: "heroic"
// = daring + hunting), storing them in a bitset. Unknown tokens warn
// ("Skipping unrecognized personality", Personality.cpp:Parse) and are
// dropped; a "confusion" child is parsed separately (Personality.cpp:141-150)
// and never reads as a trait.
//
// This build stores personality as the raw token lists the parsers keep
// (src/data/FleetData.ts:160-167 for fleets and fighters blocks, src/game/
// NPC.ts for npc blocks). The npc parse carries the block form the way the
// reference's Load reads it — the key line's tokens plus every child that is
// not a "confusion" child (the reference parses confusion separately into a
// Confusion object and this build models none); the fleets' convention folds
// a named confusion line's both tokens in and the constructor below skips
// them — the same trait set either way. Measured 2026-12-06: of 1211 npc
// personality blocks, 1171 are key-line and 40 are block-form (the avgi and
// incipias first contacts carry confusion sub-blocks, gegno's corroborations
// named confusions).
// Personality resolves those stored token lists here: the same trait set,
// the same composite expansion, the same unknown-token warning. Two shapes
// the reference keeps separate arrive folded into the token list and are
// skipped below:
//   - "confusion" and the confusion name that follows it — FleetData pushes
//     both tokens of a `confusion "name"` line. The reference parses
//     confusion into a Confusion object (named from confusions.txt or inline,
//     Personality.cpp:141-150) that feeds the ship's targeting inaccuracy
//     (Ship.cpp:1941-1946 — personality confusion beats government
//     confusion). This build models no confusion at all (measured 2026-12-06:
//     the only src mention is GovernmentData.ts:124's ignored-key comment),
//     so the personality's confusion is a documented reduction. The data does
//     use it: 48 `confusion` children across the tree.
//   - "add"/"remove" prefixes — the reference's Personality::Load reads them
//     from the block's first token for merge semantics (Personality.cpp:128-
//     131); this build's parsers never produce them (FleetData.ts:175-178
//     skips add/remove fleet lines; measured 2026-12-06: zero
//     `add personality` / `remove personality` lines in the data tree).
//
// Where each trait is consulted in the reference, and what this build does
// with it (wave 4A wiring):
//   - Who a ship decides to attack (AI::FindTarget, AI.cpp:1554-1727) —
//     IsPacifist, IsHunting, IsNemesis, IsDaring, IsTimid, IsMerciful,
//     IsVindictive, Disables, Plunders: src/game/TrafficCombat.ts ports the
//     decision points with citations.
//   - Retreat (AI::ShouldFlee, AI.cpp:350-370 + the flee action at
//     AI.cpp:918-957) — IsFleeing, IsStaying, IsCoward, IsDaring, IsGetaway:
//     src/game/TrafficCombat.ts shouldFlee/healthFraction, wired in
//     src/ui/FlightScreen.ts stepTrafficCombat.
//   - Holding station (AI::StayOrLinger, AI.cpp:373-406) — IsStaying,
//     IsLingering, IsUninterested: src/game/Fleets.ts shouldStay + the
//     lingering spawn (src/game/Traffic.ts).
//   - Mining/harvesting gates (AI.cpp:1057-1098) — IsMining, Harvests:
//     src/game/Traffic.ts (wave 2) + the !shouldFlee gate (wave 4A).
//   - Placement (Engine.cpp:308-320) — IsStaying, IsWaiting, IsLaunching,
//     IsEntering: src/ui/FlightScreen.ts spawnNpcShip.
//   - Hail silence (Ship.cpp:2014) — IsMute, IsQuiet: already wired in
//     src/game/Hails.ts:217/:249 (wave 2).
//   - Not expressible here, documented at each site: IsFrugal (ammo economy
//     — no ammunition model), IsOpportunistic (multi-target turret economy),
//     IsAppeasing (cargo jettison — traffic ships carry no cargo hold),
//     IsRamming (ramming damage), IsSwarming (flock behavior — no formation
//     flying), IsSecretive (cloaking economy — no cloaking), IsSurveillance
//     (scan/survey behavior — no scanning; the fleet entry gate at
//     Fleet.cpp:256 IS wired), IsUnconstrained/IsRestricted/IsUnrestricted
//     (the invisible fence and travel restrictions — neither modeled),
//     IsTarget/IsMarked/IsTracked (mission-target visibility and the
//     tracking system — our tracked NPCs are the waypoint layer),
//     IsDerelict at the NPC sites (no stranding/help model; the fleet gate
//     at Fleet.cpp:193 IS wired), IsWaiting/IsUninterested beyond placement.

// The reference's PersonalityTrait enum (Personality.cpp:37-79), in enum
// order — PERSONALITY_COUNT is 39 and the build fails if the enum drifts
// (Personality.h:118-120, Personality.cpp:122-125).
export const PERSONALITY_TRAITS = [
  'pacifist',
  'forbearing',
  'timid',
  'disables',
  'plunders',
  'hunting',
  'staying',
  'entering',
  'nemesis',
  'surveillance',
  'uninterested',
  'waiting',
  'derelict',
  'fleeing',
  'escort',
  'frugal',
  'coward',
  'vindictive',
  'swarming',
  'unconstrained',
  'mining',
  'harvests',
  'appeasing',
  'mute',
  'opportunistic',
  'merciful',
  'target',
  'marked',
  'tracked',
  'launching',
  'lingering',
  'daring',
  'secretive',
  'ramming',
  'unrestricted',
  'restricted',
  'decloaked',
  'quiet',
  'getaway',
] as const;

export type PersonalityTrait = (typeof PERSONALITY_TRAITS)[number];

const TRAIT_SET: ReadonlySet<string> = new Set(PERSONALITY_TRAITS);

// The reference's COMPOSITE_TOKEN map (Personality.cpp:112-115): tokens that
// combine two or more flags. "heroic" is the only one, and the most-used
// token in the data tree (measured 2026-12-06: 653 uses across 1466
// personality blocks).
export const COMPOSITE_TRAITS: Readonly<Record<string, readonly PersonalityTrait[]>> = {
  heroic: ['daring', 'hunting'],
};

// The reference's default personality (Personality::Personality,
// Personality.cpp:120-123): every ship starts with the DISABLES flag set —
// the player's ships' default. A `personality` block replaces the whole set
// (flags.reset() unless the block is an add/remove merge, Personality.cpp:
// 128-130).
export function playerDefaultTraits(): PersonalityTrait[] {
  return ['disables'];
}

// The reference's two code-defined personalities for planet defense
// (Personality::Defender / DefenderFighter, Personality.cpp:288-303): the
// ships a planet rallies when it is dominated. This build models no planet
// domination (docs/LIMITS.md), so neither is consumed — the catalog ports
// them whole so the surface is complete.
export function defenderTraits(): PersonalityTrait[] {
  return ['staying', 'marked', 'hunting', 'daring', 'unconstrained', 'target'];
}
export function defenderFighterTraits(): PersonalityTrait[] {
  // Defender minus target and marked: the defender defeat check does not
  // care about carried ships (Personality.cpp:297-298).
  return ['staying', 'hunting', 'daring', 'unconstrained'];
}

// One ship's resolved personality: the trait set behind a stored token list.
//
// The constructor mirrors Personality::Load over the token list the parsers
// keep (header above): every token is read in order; a trait sets its flag,
// a composite token sets all of its members, "confusion" and the name that
// follows it are skipped (the reference parses them into a Confusion this
// build does not model), and anything else warns through onWarn with the
// reference's message and sets nothing. A fresh Personality always starts
// from the empty set — the reference resets the flags unless the block is an
// add/remove merge (Personality.cpp:128-130), and this build's token lists
// never carry merge prefixes (header above).
export class Personality {
  private readonly flags: Set<PersonalityTrait>;
  private readonly defined: boolean;

  constructor(tokens: readonly string[], onWarn?: (message: string) => void) {
    this.flags = new Set();
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (token === 'confusion') {
        // The confusion name follows on the same line (FleetData stores both
        // tokens; the reference reads the name as a Confusion key or an
        // inline value, Personality.cpp:141-150). Neither reads as a trait.
        if (i + 1 < tokens.length && !TRAIT_SET.has(tokens[i + 1])) i += 1;
        continue;
      }
      const composite = COMPOSITE_TRAITS[token];
      if (composite) {
        for (const trait of composite) this.flags.add(trait);
        continue;
      }
      if (TRAIT_SET.has(token)) {
        this.flags.add(token as PersonalityTrait);
        continue;
      }
      // The reference's unknown-token warning (Personality.cpp:Parse).
      onWarn?.(`Skipping unrecognized personality "${token}":`);
    }
    this.defined = true;
  }

  // Personality::IsDefined (Personality.cpp:163-166): whether a block was
  // loaded at all. Every Personality here comes from a stored token list (a
  // fleet, npc or fighters block that stated a personality), so this is true
  // for every instance; the reference's fighters-block question
  // (Fleet.cpp:530-533 — the carried fighters fly by the fighters
  // personality when it is defined) is answered by the parsers' null vs list
  // (FleetData.ts:51-54).
  isDefined(): boolean {
    return this.defined;
  }

  // The resolved trait set, in catalog order (for tests and display — the
  // reference's bitset has no order).
  traits(): PersonalityTrait[] {
    return PERSONALITY_TRAITS.filter((t) => this.flags.has(t));
  }

  has(trait: PersonalityTrait): boolean {
    return this.flags.has(trait);
  }

  // --- who a ship decides to attack (Personality.h:42-48) ---
  isPacifist(): boolean { return this.flags.has('pacifist'); }
  isForbearing(): boolean { return this.flags.has('forbearing'); }
  isTimid(): boolean { return this.flags.has('timid'); }
  isHunting(): boolean { return this.flags.has('hunting'); }
  isNemesis(): boolean { return this.flags.has('nemesis'); }
  isDaring(): boolean { return this.flags.has('daring'); }

  // --- how they fight (Personality.h:50-63) ---
  isFrugal(): boolean { return this.flags.has('frugal'); }
  disables(): boolean { return this.flags.has('disables'); }
  plunders(): boolean { return this.flags.has('plunders'); }
  isVindictive(): boolean { return this.flags.has('vindictive'); }
  isUnconstrained(): boolean { return this.flags.has('unconstrained'); }
  isUnrestricted(): boolean { return this.flags.has('unrestricted'); }
  isRestricted(): boolean { return this.flags.has('restricted'); }
  isCoward(): boolean { return this.flags.has('coward'); }
  isAppeasing(): boolean { return this.flags.has('appeasing'); }
  isOpportunistic(): boolean { return this.flags.has('opportunistic'); }
  isMerciful(): boolean { return this.flags.has('merciful'); }
  isRamming(): boolean { return this.flags.has('ramming'); }
  isGetaway(): boolean { return this.flags.has('getaway'); }

  // --- mission NPC states (Personality.h:65-73) ---
  isStaying(): boolean { return this.flags.has('staying'); }
  isEntering(): boolean { return this.flags.has('entering'); }
  isWaiting(): boolean { return this.flags.has('waiting'); }
  isLaunching(): boolean { return this.flags.has('launching'); }
  isFleeing(): boolean { return this.flags.has('fleeing'); }
  isDerelict(): boolean { return this.flags.has('derelict'); }
  isUninterested(): boolean { return this.flags.has('uninterested'); }

  // --- non-combat goals (Personality.h:75-81) ---
  isSurveillance(): boolean { return this.flags.has('surveillance'); }
  isMining(): boolean { return this.flags.has('mining'); }
  harvests(): boolean { return this.flags.has('harvests'); }
  isSwarming(): boolean { return this.flags.has('swarming'); }
  isLingering(): boolean { return this.flags.has('lingering'); }
  isSecretive(): boolean { return this.flags.has('secretive'); }

  // --- special flags (Personality.h:83-90) ---
  isEscort(): boolean { return this.flags.has('escort'); }
  isTarget(): boolean { return this.flags.has('target'); }
  isMarked(): boolean { return this.flags.has('marked'); }
  isTracked(): boolean { return this.flags.has('tracked'); }
  isMute(): boolean { return this.flags.has('mute'); }
  isDecloaked(): boolean { return this.flags.has('decloaked'); }
  isQuiet(): boolean { return this.flags.has('quiet'); }

  // GetConfusion (Personality.h:102-103, Personality.cpp:383-386): the
  // targeting inaccuracy the ship fights through. No confusion model here
  // (header above) — the reference's consumer is Ship::CacheAttributes
  // (Ship.cpp:1941-1946).
}