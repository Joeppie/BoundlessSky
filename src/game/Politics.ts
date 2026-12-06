// Politics — the reference's Politics (endless-sky/source/Politics.cpp): the
// player's reputation with every government, and the hostility question both
// sides of the fleet logic ask (is this government my enemy; is that
// government enemy of that one).
//
//   - Reputation is seeded per government from its `player reputation`
//     (Politics::Reset:60-67) — "Pirate" is -10, so a fresh pilot is the
//     pirate government's enemy from the first day.
//   - A government is the player's enemy when the player's reputation with it
//     is below zero (Politics::IsEnemy:96-97).
//   - Two governments that are neither the player are enemies when either
//     holds a negative attitude toward the other (Politics::IsEnemy:100-102,
//     the attitude matrix from governments.txt).
//
// Reputation does move during play: the mission actions' "reputation: "
// writes land here through the player's condition provider (PlayerInfo.ts),
// the cheats menu writes it directly (Cheats.ts), and the save round-trip
// carries it (SaveLoad's "reputations" block — the reference's "reputation
// with", PlayerInfo.cpp:5098-5104). One divergence stands: the reference
// gates writes on the government's existence (an unknown name no-ops) —
// Politics carries no existence accessor, so any name lands (measured
// 2026-12-06: every reputation write in the data tree names a government
// governments.txt defines). Still not modeled (docs/LIMITS.md): bribery and
// provocation (the two exceptions IsEnemy consults before reputation),
// fines, and the offense machinery that moves reputation during play.

import type { GovernmentInfo } from '../data/GovernmentData';

// The player's government is fixed by the reference's loader
// (GameData.cpp:193: playerGovernment = governments.Get("Escort")).
export const PLAYER_GOVERNMENT = 'Escort';

export class Politics {
  private reputationWith = new Map<string, number>();

  constructor(private governments: Map<string, GovernmentInfo>) {
    for (const [name, gov] of governments) {
      this.reputationWith.set(name, gov.initialPlayerReputation);
    }
  }

  // The player's reputation with a government (0 when unknown).
  reputation(government: string): number {
    return this.reputationWith.get(government) ?? 0;
  }

  addReputation(government: string, value: number): void {
    this.setReputation(government, this.reputation(government) + value);
  }

  setReputation(government: string, value: number): void {
    this.reputationWith.set(government, value);
  }

  // The reputations the save writes — every government but the player's,
  // with its live reputation (PlayerInfo::Save's "reputation with" block,
  // PlayerInfo.cpp:5098-5104: write each government's Reputation() except
  // the player's). The load writes them back (SaveLoad's "reputations"
  // block; the reference reads them into reputationChanges and ApplyChanges
  // writes them to the governments, :385-392, :3817-3819 — Government::
  // SetReputation delegates to the GameData politics, Government.cpp:948-980).
  saveReputations(): [string, number][] {
    const entries: [string, number][] = [];
    for (const name of this.governments.keys())
      if (name !== PLAYER_GOVERNMENT) entries.push([name, this.reputation(name)]);
    return entries;
  }

  // A government's attitude toward another: the matrix entry where the file
  // states one, its default attitude where it is silent (Government.cpp:590-
  // 601).
  attitudeToward(first: string, second: string): number {
    const gov = this.governments.get(first);
    if (!gov) return 0;
    return gov.attitudeToward.get(second) ?? gov.defaultAttitude;
  }

  // The reference's hostility question (Politics.cpp:77-103), minus bribery
  // and provocation (not modeled).
  isEnemy(first: string, second: string): boolean {
    if (!first || !second || first === second) return false;
    let a = first;
    let b = second;
    if (b === PLAYER_GOVERNMENT) {
      a = second;
      b = first;
    }
    if (a === PLAYER_GOVERNMENT) {
      return this.reputation(b) < 0;
    }
    return this.attitudeToward(a, b) < 0 || this.attitudeToward(b, a) < 0;
  }

  // The reference's CanUseServices (Politics.cpp:205-217), minus bribery and
  // domination (not modeled — docs/LIMITS.md): the planet's services are
  // available when the player's reputation with the planet's government meets
  // the planet's required reputation. The planet panel gates the shipyard and
  // outfitter on it (PlanetPanel.cpp:212-235, 305-316).
  canUseServices(government: string, requiredReputation: number): boolean {
    return this.reputation(government) >= requiredReputation;
  }

  // The government's display name (its own name when unset —
  // Government::DisplayName, Government.cpp).
  displayName(government: string): string {
    return this.governments.get(government)?.displayName ?? government;
  }
}