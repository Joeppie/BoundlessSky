// The offer step — which mission the planet menu offers, and how the
// reference's offer contention reduces to this model.
//
// The reference rebuilds the offerable list on every landing
// (PlayerInfo::CreateMissions, PlayerInfo.cpp:4839): every mission whose
// CanOffer passes is instantiated into `availableMissions`, sorted
// (SortMissions, :120-160 — stable by descending offer precedence over the
// alphabetically-stored list; if any priority mission is present, only
// priority + non-blocking ones survive), and the first offerable+acceptable
// one is offered (MissionToOffer, :2554). When nothing is acceptable, the
// first offerable-but-unacceptable one shows its blocked message
// (HandleBlockedMissions, :2718).
//
// The "once per pilot" behavior is not a session set here — it is the
// condition the reference uses: ": offered" is written by accept and decline
// (Mission.cpp:1319-1330), and CanOffer caps it at the mission's repeat count
// (1 for every unique mission, the default). A deferred mission writes no
// condition and is offered again at the next landing; a declined or accepted
// one never is.
//
// Deviations (docs/LIMITS.md): the planet menu stands in for every sub-panel,
// so the in-flight locations are not routed (the JOB location has its own
// lifecycle — PlayerInfo.createJobs, not this pick); the minor-erasing tail of
// SortMissions is skipped (the intro file defines no minor missions); the
// blocked message is surfaced through the game's info channel rather than the
// mission panel.

import type { MissionPool } from '../data/MissionData';
import type { Mission } from './Mission';
import type { PlayerInfo } from './PlayerInfo';

export interface MissionOfferPick {
  mission: Mission;
  // True when the mission can be offered but not accepted — the pick carries
  // its blocked message instead of its conversation.
  blocked: boolean;
}

// The reference's SortMissions, reduced: alphabetical by name (the data's map
// order), stable-sorted by descending offer precedence, then the priority
// filter (priority + non-blocking survive when any priority mission is
// present).
export function sortMissionOffers(missions: Mission[]): Mission[] {
  const sorted = [...missions].sort((a, b) => a.name.localeCompare(b.name));
  sorted.sort((a, b) => b.offerPrecedence - a.offerPrecedence);
  const hasPriority = sorted.some(m => m.priority);
  if (!hasPriority) return sorted;
  return sorted.filter(m => m.priority || m.nonBlocking);
}

// Pick the mission to offer at the given planet, or null when none is
// offerable. The acceptable pick wins; otherwise the first offerable but
// unacceptable one (the blocked pick).
//
// Location routing: the planet menu stands in for the spaceport and landing
// panels, so only those two locations are offered from here. The JOB
// location never rides this pick: the reference's CreateMissions routes JOB
// missions into availableJobs and every other non-in-flight location into
// availableMissions (PlayerInfo.cpp:4852-4860), and MissionToOffer iterates
// availableMissions only (:2554-2568) — the job board panel reads the
// available list directly (PlayerInfo.createJobs). The reference offers the
// shipyard/outfitter missions from their own panels (ShopPanel.cpp:314,
// SpaceportPanel.cpp:78) — this app's shipyard screen has no offer step yet
// (docs/LIMITS.md), so those missions stay put; the invalid-start guards
// (Intro [0 Fighter/Drone/Jackal], shipyard location) are the ones this
// filter holds back. The 24 spaceport-default bounty/advisory missions in
// the job files (no `job` keyword — location SPACEPORT) ride this surface
// once the registry loads (coverage #8).
export function pickMissionOffer(pool: MissionPool, planet: string, player: PlayerInfo): MissionOfferPick | null {
  const offerable = sortMissionOffers(
    pool.missions.filter(m =>
      (m.location === 'spaceport' || m.location === 'landing') && m.canOfferAt(planet, player)),
  );
  for (const mission of offerable) {
    if (mission.canAccept(player)) return { mission, blocked: false };
  }
  for (const mission of offerable) {
    if (!mission.canAccept(player)) return { mission, blocked: true };
  }
  return null;
}