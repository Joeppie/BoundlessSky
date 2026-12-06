// Mission markers on the star map — the reference's MapPanel::DrawMissions
// (MapPanel.cpp:1713-1788). Seven pointer kinds ride the same per-system
// accounting:
//   - the destination pointer, coloured by satisfiability ("active mission"
//     vs "blocked mission", interfaces.txt:94-97) with the deadline blink
//     (BlinkMissionIndicator, MapPanel.cpp:216-230 — blinkMissionIndicator
//     below);
//   - the four waypoint-color kinds — waypoint, stopover, marked, tracked
//     (MapPanel.cpp:1761-1776; the "waypoint" color, interfaces.txt:99,
//     .1 .2 .9 1. = rgb(26,51,230));
//   - the available/unavailable job pointers (MapPanel.cpp:1734-1745,
//     :1778-1787 — the "available job" color .9 .6 0. 1. = rgb(230,153,0)
//     and the "unavailable job" color .5 .3 0. 1. = rgb(128,77,0),
//     interfaces.txt:90,92): one per available job at its destination's
//     system, can-accept deciding the color, drawn after the accepted
//     missions' pointers.
//
// Out of this model: the special-mission pointer (:1723-1731, the "special
// mission" color) — it needs a map opened from a conversation carrying a
// `system` key (ConversationPanel.cpp:277 → MapDetailPanel's special system),
// which this build does not have.
//
// Per-system accounting (PointerDrawCount, MapPanel.cpp:78-101): one
// counter per system, max 12 pointers (MAX_MISSION_POINTERS_DRAWN, :195).
// The job count reserves the accepted pointers' cap first
// (maximumActive = max(12/2, 12 − jobs), :97-101 — Reserve runs over every
// counted system before the accepted loop, :1746); the job pointers then
// draw to the full 12 (:1781-1786). Every pointer sits at 30° × its
// post-increment per-system index (MISSION_POINTERS_ANGLE_DELTA, :74; the
// inner DrawPointer increments before the angle, :204-208 — the first
// pointer on a system sits at 30°). The reference iterates the job-count
// map in System-pointer order (:1778); this build iterates it in
// first-seen order — the per-system angle layout is identical either way.
//
// Pure: the planet→system index is injected, so the builder is testable
// headless against the real data.

import type { PlayerInfo } from './PlayerInfo';
import type { Mission } from './Mission';

// The reference's per-system pointer cap (MAX_MISSION_POINTERS_DRAWN,
// MapPanel.cpp:195).
export const MAX_MISSION_POINTERS_DRAWN = 12;

export type MapPointerKind =
  | 'destination' | 'waypoint' | 'stopover' | 'marked' | 'tracked'
  | 'available job' | 'unavailable job';

export interface MapMissionMarker {
  // The system the pointer sits on — a waypoint/marked/tracked system by
  // name; a stopover's or a job destination's system via the planet→system
  // index (an entry the index does not resolve is skipped, the reference's
  // GetSystem always resolving).
  system: string;
  // What the pointer marks — the kind's draw order within its mission
  // (the reference's :1749-1776).
  kind: MapPointerKind;
  // The mission's satisfiability — the destination pointer's color rung
  // (destination pointers only; the waypoint-color and job kinds carry no
  // rung — the job kinds' color is the can-accept split).
  satisfied: boolean;
  // The deadline days left (blinkMissionIndicator's input; null = no
  // deadline or a failed mission — the reference's daysLeft 1 default,
  // MapPanel.cpp:218-228). The job pointers never blink.
  daysLeft: number | null;
  // The label (the mission title — the tooltip is this build's addition;
  // the reference's pointers carry no text).
  name: string;
  // The per-system pointer index, post-increment (MapPanel.cpp:204-208):
  // the angle is 30° × angleIndex.
  angleIndex: number;
}

export function buildMissionMarkers(
  player: PlayerInfo,
  planetToSystem: Map<string, string>,
  text: (mission: Mission) => string = (m) => m.title,
): MapMissionMarker[] {
  const markers: MapMissionMarker[] = [];
  // The available jobs grouped by their destination's system, in list order
  // (MapPanel.cpp:1734-1745 — the counting pass; a job whose destination the
  // index does not resolve carries no pointer, the reference's GetSystem
  // always resolving).
  const jobsBySystem = new Map<string, Mission[]>();
  for (const mission of player.availableJobs) {
    const system = planetToSystem.get(mission.destination);
    if (!system) continue;
    const list = jobsBySystem.get(system);
    if (list) list.push(mission);
    else jobsBySystem.set(system, [mission]);
  }
  // The PointerDrawCount tally (MapPanel.cpp:78-101): drawn per system; the
  // job counts reserve each system's accepted-pointer cap
  // (maximumActive = max(12/2, 12 − jobs), :97-101 — Reserve runs over every
  // counted system before the accepted loop, :1746).
  const drawn = new Map<string, number>();
  const maximumActive = (system: string): number => {
    const jobs = jobsBySystem.get(system);
    return Math.max(MAX_MISSION_POINTERS_DRAWN / 2,
      MAX_MISSION_POINTERS_DRAWN - (jobs ? jobs.length : 0));
  };
  // One pointer: the cap gates (drawn < cap — the destination pointer's :1756
  // check and the inner overload's :204-207, then the post-increment > 12
  // check), the angle is 30° × the post-increment count. Returns false when
  // the system is full.
  const pointer = (system: string, kind: MapPointerKind, mission: Mission, cap: number): boolean => {
    const count = drawn.get(system) ?? 0;
    if (count >= cap || count >= MAX_MISSION_POINTERS_DRAWN) return false;
    drawn.set(system, count + 1);
    markers.push({
      system,
      kind,
      satisfied: mission.isSatisfiedNow(player),
      daysLeft: kind === 'available job' || kind === 'unavailable job'
        ? null
        : mission.deadline && !mission.failed ? player.remainingDeadlineDays(mission) : null,
      name: text(mission),
      angleIndex: count + 1,
    });
    return true;
  };
  for (const mission of player.acceptedMissions) {
    // The reference skips the invisible missions (DrawMissions :IsVisible).
    if (mission.invisible) continue;
    // The destination pointer (MapPanel.cpp:1749-1764), capped at the
    // system's reserved maximum.
    const system = planetToSystem.get(mission.destination);
    if (system) pointer(system, 'destination', mission, maximumActive(system));
    // The four waypoint-color kinds, in the reference's order (:1765-1776) —
    // also capped at the system's reserved maximum.
    for (const waypoint of mission.waypoints) pointer(waypoint, 'waypoint', mission, maximumActive(waypoint));
    for (const stopover of mission.stopovers) {
      const stopoverSystem = planetToSystem.get(stopover);
      if (stopoverSystem) pointer(stopoverSystem, 'stopover', mission, maximumActive(stopoverSystem));
    }
    for (const mark of mission.markedSystems) pointer(mark, 'marked', mission, maximumActive(mark));
    for (const tracked of mission.trackedSystems) pointer(tracked, 'tracked', mission, maximumActive(tracked));
  }
  // The job pointers (MapPanel.cpp:1778-1787): per system, the can-accept
  // jobs first, then the rest, to the full per-system 12. The can-accept
  // split is computed once per job (the reference's counting pass, :1734-
  // 1745, evaluates CanAccept once and draws the counters).
  for (const [system, jobs] of jobsBySystem) {
    const acceptable: Mission[] = [];
    const blocked: Mission[] = [];
    for (const mission of jobs) (mission.canAccept(player) ? acceptable : blocked).push(mission);
    for (const mission of acceptable)
      pointer(system, 'available job', mission, MAX_MISSION_POINTERS_DRAWN);
    for (const mission of blocked)
      pointer(system, 'unavailable job', mission, MAX_MISSION_POINTERS_DRAWN);
  }
  return markers;
}

// The reference's BlinkMissionIndicator (MapPanel.cpp:216-230): a mission
// with a deadline blinks faster as the days run out — blinkFactor =
// min(6, max(1, daysLeft)), blinking on the step % (10 × factor) > 5 ×
// factor half-phase; daysLeft > 0 also gates the satisfied color rung
// (the caller folds it in: IsSatisfied && blink.second, :1760). Null
// daysLeft (no deadline, or a failed mission) never blinks and stays on
// the ok rung — the reference's daysLeft 1 default.
export function blinkMissionIndicator(
  daysLeft: number | null,
  step: number,
): { blink: boolean; ok: boolean } {
  if (daysLeft === null) return { blink: false, ok: true };
  const factor = Math.min(6, Math.max(1, daysLeft));
  return { blink: step % (10 * factor) > 5 * factor, ok: daysLeft > 0 };
}