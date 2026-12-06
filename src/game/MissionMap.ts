// Mission markers on the star map — the reference's MapPanel::DrawMissions
// (MapPanel.cpp:1713-1760): a pointer per accepted mission at its destination
// system, coloured by whether the mission is satisfiable now (the "active
// mission" vs "blocked mission" colors, interfaces.txt:94-96), with the
// mission's name on it. The reference also draws waypoint/stopover/mark
// pointers (waypoint color) and available-job pointers (available/unavailable
// job color) — this model has no waypoints/stopovers and no job missions; and
// it blinks a marker whose deadline is near (BlinkMissionIndicator) — the
// colors here are steady (docs/LIMITS.md).
//
// Pure: the planet→system index and the text substitution are injected, so the
// builder is testable headless against the real data.

import type { PlayerInfo } from './PlayerInfo';
import type { Mission } from './Mission';

export interface MapMissionMarker {
  // The destination system's name.
  system: string;
  // Whether the mission is satisfiable now (Mission.isSatisfiedNow) — the
  // marker's color rung.
  satisfied: boolean;
  // The substituted mission name (the marker's label).
  name: string;
}

export function buildMissionMarkers(
  player: PlayerInfo,
  planetToSystem: Map<string, string>,
  text: (mission: Mission) => string = (m) => m.title,
): MapMissionMarker[] {
  const markers: MapMissionMarker[] = [];
  for (const mission of player.acceptedMissions) {
    // The reference skips the invisible missions (DrawMissions :IsVisible).
    if (mission.invisible) continue;
    const system = planetToSystem.get(mission.destination);
    if (!system) continue;
    markers.push({ system, satisfied: mission.isSatisfiedNow(player), name: text(mission) });
  }
  return markers;
}