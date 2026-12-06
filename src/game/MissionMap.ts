// Mission markers on the star map — the reference's MapPanel::DrawMissions
// (MapPanel.cpp:1713-1788). Five pointer kinds ride the same per-system
// accounting:
//   - the destination pointer, coloured by satisfiability ("active mission"
//     vs "blocked mission", interfaces.txt:94-97) with the deadline blink
//     (BlinkMissionIndicator, MapPanel.cpp:216-230 — blinkMissionIndicator
//     below);
//   - the four waypoint-color kinds — waypoint, stopover, marked, tracked
//     (MapPanel.cpp:1761-1776; the "waypoint" color, interfaces.txt:99,
//     .1 .2 .9 1. = rgb(26,51,230)).
//
// Out of this model: the available/unavailable job pointers (MapPanel.cpp:
// 1734-1745, :1778-1787 — gap #6's, with the job-board mechanics); the
// special-mission pointer (:1723-1731, the "special mission" color) — it
// needs a map opened from a conversation carrying a `system` key
// (ConversationPanel.cpp:277 → MapDetailPanel's special system), which
// this build does not have.
//
// Per-system accounting (PointerDrawCount, MapPanel.cpp:78-101): one
// counter per system, max 12 pointers (MAX_MISSION_POINTERS_DRAWN, :195);
// the destination pointer's cap reserves half for the job pointers
// (maximumActive = max(12/2, 12 − jobs), :97-101 — 0 jobs here, so 12).
// Every pointer sits at 30° × its post-increment per-system index
// (MISSION_POINTERS_ANGLE_DELTA, :74; the inner DrawPointer increments
// before the angle, :204-208 — the first pointer on a system sits at 30°).
//
// Pure: the planet→system index is injected, so the builder is testable
// headless against the real data.

import type { PlayerInfo } from './PlayerInfo';
import type { Mission } from './Mission';

// The reference's per-system pointer cap (MAX_MISSION_POINTERS_DRAWN,
// MapPanel.cpp:195).
export const MAX_MISSION_POINTERS_DRAWN = 12;

export type MapPointerKind = 'destination' | 'waypoint' | 'stopover' | 'marked' | 'tracked';

export interface MapMissionMarker {
  // The system the pointer sits on — a waypoint/marked/tracked system by
  // name; a stopover's system via the planet→system index (a stopover the
  // index does not resolve is skipped, the reference's GetSystem always
  // resolving).
  system: string;
  // What the pointer marks — the kind's draw order within its mission
  // (the reference's :1749-1776).
  kind: MapPointerKind;
  // The mission's satisfiability — the destination pointer's color rung
  // (destination pointers only; the waypoint-color kinds carry no rung).
  satisfied: boolean;
  // The deadline days left (blinkMissionIndicator's input; null = no
  // deadline or a failed mission — the reference's daysLeft 1 default,
  // MapPanel.cpp:218-228).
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
  // The PointerDrawCount tally (MapPanel.cpp:78-101): drawn per system;
  // available/unavailable (the job pointers, gap #6) are zero here, so
  // Reserve()'s maximumActive = max(12/2, 12 − 0) = 12 for every system.
  const drawn = new Map<string, number>();
  const maximumActive = Math.max(MAX_MISSION_POINTERS_DRAWN / 2, MAX_MISSION_POINTERS_DRAWN);
  // One pointer: the cap gates (drawn < maximumActive — the destination
  // pointer's :1756 check and the waypoint kinds' inner overload, :1792-
  // 1797 — then the post-increment > 12 check, :204-207), the angle is
  // 30° × the post-increment count. Returns false when the system is full.
  const pointer = (system: string, kind: MapPointerKind, mission: Mission): boolean => {
    const count = drawn.get(system) ?? 0;
    if (count >= maximumActive || count >= MAX_MISSION_POINTERS_DRAWN) return false;
    drawn.set(system, count + 1);
    markers.push({
      system,
      kind,
      satisfied: mission.isSatisfiedNow(player),
      daysLeft: mission.deadline && !mission.failed ? player.remainingDeadlineDays(mission) : null,
      name: text(mission),
      angleIndex: count + 1,
    });
    return true;
  };
  for (const mission of player.acceptedMissions) {
    // The reference skips the invisible missions (DrawMissions :IsVisible).
    if (mission.invisible) continue;
    // The destination pointer (MapPanel.cpp:1749-1764).
    const system = planetToSystem.get(mission.destination);
    if (system) pointer(system, 'destination', mission);
    // The four waypoint-color kinds, in the reference's order (:1765-1776).
    for (const waypoint of mission.waypoints) pointer(waypoint, 'waypoint', mission);
    for (const stopover of mission.stopovers) {
      const stopoverSystem = planetToSystem.get(stopover);
      if (stopoverSystem) pointer(stopoverSystem, 'stopover', mission);
    }
    for (const mark of mission.markedSystems) pointer(mark, 'marked', mission);
    for (const tracked of mission.trackedSystems) pointer(tracked, 'tracked', mission);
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