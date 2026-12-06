// The offer step — which mission the planet menu offers, and how the
// reference's offer contention reduces to this model.
//
// The reference rebuilds the offerable list on every landing
// (PlayerInfo::CreateMissions, PlayerInfo.cpp:4839): every mission whose
// CanOffer passes is instantiated into `availableMissions`, sorted
// (SortMissions, :120-160 — stable by descending offer precedence over the
// name-ordered list; if any priority mission is present, only priority +
// non-blocking ones survive; otherwise the minor-erasing tail keeps the list
// down to 1 + nonBlocking missions), and the first offerable+acceptable one
// is offered (MissionToOffer, :2554). When nothing is acceptable, the first
// offerable-but-unacceptable one shows its blocked message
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
// lifecycle — PlayerInfo.createJobs, not this pick); the blocked message is
// surfaced through the game's info channel rather than the mission panel.

import type { MissionPool } from '../data/MissionData';
import type { Mission } from './Mission';
import type { PlayerInfo } from './PlayerInfo';

export interface MissionOfferPick {
  mission: Mission;
  // True when the mission can be offered but not accepted — the pick carries
  // its blocked message instead of its conversation.
  blocked: boolean;
}

// The reference's SortMissions (PlayerInfo.cpp:120-160):
//   1. the list is in alphabetical (byte) order by name — the reference's
//      std::map storage; re-asserted here so the pool's order cannot leak in;
//   2. stable-sorted by descending offer precedence (ties keep the name
//      order — Array.prototype.sort is stable, ES2019+);
//   3. if ANY mission is priority, only priority + non-blocking survive;
//   4. otherwise, while the list is longer than 1 + the non-blocking count,
//      erase minor missions from the front — a minor mission is offered only
//      when no other mission competes with it (the reference's comment: "to
//      avoid having two or three missions pop up as soon as you enter the
//      spaceport"; the lowest-precedence minor is the one that gets offered,
//      :148-151).
// The counts the tail needs (hasPriorityMissions, nonBlockingMissions) are
// computed by the caller over the whole available list BEFORE the sort
// (CreateMissions, :4847-4871); sortMissionOffers derives them from its input
// — the same set, the same numbers.
export function sortMissionOffers(missions: Mission[]): Mission[] {
  if (missions.length === 0) return [];
  const sorted = [...missions].sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  sorted.sort((a, b) => b.offerPrecedence - a.offerPrecedence);
  const hasPriority = sorted.some(m => m.priority);
  if (hasPriority)
    return sorted.filter(m => m.priority || m.nonBlocking);
  const nonBlocking = sorted.filter(m => m.nonBlocking).length;
  if (sorted.length <= 1 + nonBlocking) return sorted;
  // The minor-erasing tail: erase from the front while the list is still too
  // long (PlayerInfo.cpp:152-159 — the erase shifts the list, so the iterator
  // does not advance on an erased element).
  const result = [...sorted];
  let i = 0;
  while (i < result.length) {
    if (result[i].minor) {
      result.splice(i, 1);
      if (result.length <= 1 + nonBlocking) break;
    } else {
      ++i;
    }
  }
  return result;
}

// The reference's CreateMissions offer half (PlayerInfo.cpp:4839-4876, run
// on Land at :1827-1829 and once at game start at :287-288): every mission
// whose CanOffer passes is instantiated into the available list — evaluated
// ONCE per landing — and the list is sorted (SortMissions, :120-160). This
// is the build half of the offer step; the app runs it at the visit boundary
// and caches the result (Game.runLandingMissions / buildOfferCache), because
// the evaluation is per-landing, not per-pick. A `to offer: random < N` gate
// therefore rolls once per landing — the reference's CreateMissions evaluation
// — not once per offer step (the bug this split fixes: re-evaluating per pick
// re-threw the roll every step, turning a 10%-per-landing side event into a
// near-certain one).
//
// Location routing: the planet menu stands in for the spaceport and landing
// panels, so only those two locations are offered from here. The JOB
// location never rides this list: the reference's CreateMissions routes JOB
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
// now that the registry loads (coverage #8).
//
// Invalid missions never ride any surface: the reference's load path erases
// them from the available lists (PlayerInfo.cpp:3966-3970 — "there is no
// guarantee the player will be on the correct planet when a plugin is
// re-added"), and its Instantiate philosophy is "If anything goes wrong
// below, this mission should not be offered" (Mission.cpp:1508-1509). The
// pool records the reason at build (Mission.invalidReason — validate()); the
// build skips them here.
export function buildOfferList(pool: MissionPool, planet: string, player: PlayerInfo): Mission[] {
  // The reference's CreateMissions instantiates every CanOffer-passer into
  // the available list (PlayerInfo.cpp:4852-4860) and drops a failed
  // instantiation (:4858-4859). The location instantiation (waypoint/
  // stopover/destination filter picks, Mission.cpp:1527-1568) runs per
  // candidate — once per landing here — a failed pick drops the candidate
  // for this visit (the template keeps its non-failed state — the next
  // landing retries), and the sort runs over the instantiated set. A
  // candidate with no location world to pick from (the app has not injected
  // the context) drops like a failed pick — the reference always has its
  // distance map.
  const origin = player.systemName || null;
  const context = player.locationContext ?? null;
  const offerable: Mission[] = [];
  for (const mission of pool.missions) {
    if (mission.invalidReason !== null) continue;
    if (mission.location !== 'spaceport' && mission.location !== 'landing') continue;
    if (!mission.canOfferAt(planet, player)) continue;
    if (!mission.instantiateLocation(origin, context)) continue;
    offerable.push(mission);
  }
  return sortMissionOffers(offerable);
}

// Pick the mission to offer from a built list — the reference's MissionToOffer
// (PlayerInfo.cpp:2554-2568) — or null when none is offerable. The acceptable
// pick wins; otherwise the first offerable but unacceptable one (the blocked
// pick). The list is the one buildOfferList produced for this landing; the
// pick re-evaluates neither CanOffer nor the build — the reference's list is
// fixed per landing, and its MissionToOffer scans it for the first acceptable
// entry. CanAccept stays per-pick on purpose: the reference evaluates CanAccept
// at offer time (MissionToOffer, :2562), not at CreateMissions — and the
// accept conditions CAN carry a `random` gate, so a per-pick CanAccept is the
// faithful reading (the offer's own CanOffer gate already rolled at build).
//
// The reference's MissionToOffer re-checks CanOffer per step too (:2562); for
// a `random`-gated mission that re-check can only ever confirm or defer the
// entry the landing's build already made — the binding decision (whether the
// mission is in the list at all) is CreateMissions' once-per-landing one, and
// this model keeps exactly that. A mission consumed during the visit (accepted,
// declined, deferred or silently auto-accepted) is lifted from the list by the
// caller (the reference's MissionCallback splices/pops it, :2803-2839).
export function pickMissionOffer(available: Mission[], player: PlayerInfo): MissionOfferPick | null {
  // The reference's MissionToOffer first gate (PlayerInfo.cpp:2556-2557): a
  // pilot without a ship is offered nothing — and HandleBlockedMissions
  // carries the same gate (:2720-2721), so the blocked pick is silent too.
  // The start flow rides on it: the shipyard opens over the planet menu at
  // game start (StartConditionsPanel.cpp:266-273), and the first offer is
  // the planet panel's step once the pilot owns a ship (PlanetPanel.cpp:
  // 186-198).
  if (player.ships.length === 0) return null;
  for (const mission of available) {
    if (mission.canAccept(player)) return { mission, blocked: false };
  }
  for (const mission of available) {
    if (!mission.canAccept(player)) return { mission, blocked: true };
  }
  return null;
}