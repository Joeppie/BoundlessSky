// The offer step — which mission each surface offers, and how the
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
// Surface routing (this wave's offer-surface parity): CreateMissions skips
// the in-flight locations into their own lists (:4841-4843, :4851-4853 —
// buildInFlightOfferList) and JOB missions into availableJobs (:4854-4860 —
// PlayerInfo.createJobs, with the planet's JobBoard service gate, :4846);
// every other endpoint rides availableMissions and each surface scans it
// for its own location (MissionToOffer's IsAtLocation filter, :2562): the
// planet menu for spaceport/landing, the shipyard and outfitter panels for
// theirs (ShipyardPanel.cpp:73, OutfitterPanel.cpp:137 →
// ShopPanel.cpp:314-324), the mission panel for job board (MissionPanel.cpp:
// 213-235 — unwired this wave; 0 data missions carry it). Deviations
// (docs/LIMITS.md): the planet menu stands in for the reference's spaceport
// and landing panels as one; the blocked message is surfaced through the
// game's info channel rather than the mission panel.

import type { MissionPool } from '../data/MissionData';
import type { Mission, MissionLocation } from './Mission';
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

// The locations that never ride the built list — the reference's
// CreateMissions routing (PlayerInfo.cpp:4849-4860): the in-flight ones
// (boarding/assisting/entering/transition — :4851-4853; their own lists,
// buildInFlightOfferList below) and JOB (:4854-4860 — the availableJobs
// lifecycle, PlayerInfo.createJobs, with the planet's JobBoard service gate,
// :4846). Everything else — spaceport, landing, shipyard, outfitter, job
// board — rides availableMissions here, and each surface scans it for its
// own endpoint (MissionToOffer's IsAtLocation filter, :2562; pickMissionOffer's
// surface parameter).
const NEVER_RIDES_OFFER_LIST: ReadonlySet<MissionLocation> = new Set([
  'job', 'assisting', 'boarding', 'entering', 'transition',
]);

// The reference's CreateMissions offer half (PlayerInfo.cpp:4839-4876, run
// on Land at :1827-1829 and once at game start at :287-288): every mission
// whose CanOffer passes is instantiated into the available list — evaluated
// ONCE per landing — and the list is sorted (SortMissions, :120-160). This
// is the build half of the offer step; the app runs it at the visit boundary
// and caches the result (Game.runLandingMissions / buildOfferCache), because
// the evaluation is per-landing, not per-pick. A `to offer: random < N` gate
// therefore rolls once per landing — the reference's CreateMissions
// evaluation — not once per offer step (the bug this split fixes:
// re-evaluating per pick re-threw the roll every step, turning a 10%-per-
// landing side event into a near-certain one).
//
// Location routing: the in-flight locations and JOB never ride this list
// (NEVER_RIDES_OFFER_LIST above). Every other endpoint does — the
// reference's CreateMissions instantiates all of them into one
// availableMissions (:4859-4860) and the panels scan it per location
// (:2562): the planet menu stands in for the spaceport and landing panels,
// the shipyard and outfitter panels scan their own endpoint (this wave's
// offer surfaces — Game.runPanelOfferStep), and the mission panel's job-
// board scan (MissionPanel.cpp:213-235) is unwired this wave (0 data
// missions carry the location at this pin — measured). The invalid-start
// guards (Intro [0 Fighter/Drone/Jackal], shipyard location) ride here now
// — the shipyard panel's surface is what offers them (ShipyardPanel.cpp:73).
// The 24 spaceport-default bounty/advisory missions in the job files (no
// `job` keyword — location SPACEPORT) ride this surface since the registry
// loads (coverage #8).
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
    if (NEVER_RIDES_OFFER_LIST.has(mission.location)) continue;
    if (!mission.canOfferAt(planet, player)) continue;
    if (!mission.instantiateLocation(origin, context)) continue;
    offerable.push(mission);
  }
  return sortMissionOffers(offerable);
}

// The offer surfaces that scan the built list — the reference's
// MissionToOffer(location) filters availableMissions by IsAtLocation
// (PlayerInfo.cpp:2562; HandleBlockedMissions carries the same filter,
// :2725). One location or a set of them; undefined scans the whole list.
// The planet menu passes the pair (this build stands the one menu in for
// the reference's spaceport and landing panels — PlanetPanel.cpp:186-198
// offers LANDING from every non-spaceport tab, SpaceportPanel.cpp:78-82
// SPACEPORT with a LANDING fallback); the panels pass their own endpoint.
export type OfferSurface = MissionLocation | readonly MissionLocation[];

// The planet menu's surface — the spaceport and landing endpoints.
export const PLANET_MENU_SURFACE: readonly MissionLocation[] = ['spaceport', 'landing'];

function surfaceLocations(surface: OfferSurface): readonly MissionLocation[] {
  return typeof surface === 'string' ? [surface] : surface;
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
//
// `surface` scopes the scan to the endpoints the offering surface routes
// (MissionToOffer's IsAtLocation filter, :2562) — the blocked scan carries
// it too (HandleBlockedMissions, :2725).
export function pickMissionOffer(
  available: Mission[],
  player: PlayerInfo,
  surface?: OfferSurface,
): MissionOfferPick | null {
  // The reference's MissionToOffer first gate (PlayerInfo.cpp:2556-2557): a
  // pilot without a ship is offered nothing — and HandleBlockedMissions
  // carries the same gate (:2720-2721), so the blocked pick is silent too.
  // The start flow rides on it: the shipyard opens over the planet menu at
  // game start (StartConditionsPanel.cpp:266-273), and the first offer is
  // the planet panel's step once the pilot owns a ship (PlanetPanel.cpp:
  // 186-198).
  if (player.ships.length === 0) return null;
  const eligible = surface === undefined
    ? available
    : available.filter(m => surfaceLocations(surface).includes(m.location));
  for (const mission of eligible) {
    if (mission.canAccept(player)) return { mission, blocked: false };
  }
  for (const mission of eligible) {
    if (!mission.canAccept(player)) return { mission, blocked: true };
  }
  return null;
}

// The reference's CreateEnteringMissions / CreateTransitionMissions
// (PlayerInfo.cpp:2604-2648) — the in-flight offer lists. Built at system
// entry: the transition list when the new system is set up (Engine.cpp:
// 488-489) and the entering list on the flagship's JUMP event (MainPanel.
// cpp:697-700) — this build's single warp-arrival hook (Game's onWarp)
// stands in for both triggers. Every mission at the location whose CanOffer
// passes is instantiated into the list (:2610-2621, :2634-2645); a failed
// instantiation is dropped (:2614-2615, :2638-2639 — this build's
// instantiateLocation false, and the reference's destination rule for the
// in-flight reading: a mission with no destination fails the instantiation
// when the player stands on no planet — Mission.cpp:1570-1577, measured:
// 2 of the 61 in-flight data missions carry none, Ka'het Patir Mystery
// 37B/38B); the list is sorted (SortMissions over the whole list —
// :2618-2623, :2640-2647, the same tail sortMissionOffers derives).
//
// CanOffer's in-flight gate reads the player's system (Mission.cpp:1009-
// 1013 — canOfferAt dispatches on the location). The `planet` argument is
// unused for these endpoints; '' marks that reading.
export function buildInFlightOfferList(
  pool: MissionPool,
  system: string,
  player: PlayerInfo,
  location: 'entering' | 'transition',
): Mission[] {
  const origin = system || null;
  const context = player.locationContext ?? null;
  const offerable: Mission[] = [];
  for (const mission of pool.missions) {
    if (mission.invalidReason !== null) continue;
    if (mission.location !== location) continue;
    if (!mission.canOfferAt('', player)) continue;
    if (!mission.instantiateLocation(origin, context)) continue;
    // The reference's in-flight destination rule (Mission.cpp:1570-1577):
    // Instantiate runs in flight (no planet to fall back to), so a mission
    // left without a destination fails the instantiation and never rides
    // the list (:2614-2615, :2638-2639). A mission whose explicit
    // destination is not a valid planet fails the same way — this build's
    // landability table is an async fetch, so that half of the rule rides
    // the offer step's destination fallback instead (documented reduction,
    // Game.runInFlightOfferStep).
    if (!mission.destination) continue;
    offerable.push(mission);
  }
  return sortMissionOffers(offerable);
}

// The reference's EnteringMission / TransitionMission (PlayerInfo.cpp:
// 2652-2684): the first entry with space for the flagship — HasSpace ONLY;
// the in-flight path never checks CanAccept/toAccept (the offer pops, the
// conversation's endpoints decide; the reference's HasSpace(player) reading
// at :1074-1081 is fleet-level like this build's hasSpace — the flagship's
// exact hold at :1086-1089 differs only in the landed fleet pooling this
// build does not model). Null without a flagship (:2654, :2672 — and the
// MainPanel loop's own gate, MainPanel.cpp:110). The reference splices the
// pick to the list's front so its callback finds it (:2662, :2680); this
// build's caller lifts the pick from the held list instead.
export function pickInFlightOffer(list: Mission[], player: PlayerInfo): Mission | null {
  if (!player.flagship()) return null;
  for (const mission of list) {
    if (player.hasSpace(mission)) return mission;
  }
  return null;
}