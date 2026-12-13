// The mission's display-text layer (src/game/MissionText.ts) — the
// substitutions the reference bakes at Instantiate (Mission.cpp:1652-1690)
// rendered at display time. SPEC-0040.5: <origin> reads the player's planet
// (Mission.cpp:1663-1667); the mission's fixed source name stands in only
// when no planet is set (in flight) — a filter-source job carries none.

import { describe, expect, it } from 'vitest';
import { parseData } from '../data/DataParser.ts';
import { ConditionsStore } from './ConditionsStore.ts';
import { parseMission } from './Mission.ts';
import { renderMissionText } from './MissionText.ts';

function missionOf(body: string) {
  const root = parseData(`mission "Test"\n${body}\n`);
  const node = root.children.find(n => n.tokenOr(0) === 'mission');
  if (!node) throw new Error('mission node not found');
  return parseMission(node, new ConditionsStore());
}

describe('<origin> (SPEC-0040.5)', () => {
  it('fills <origin> from the player\'s planet', () => {
    // A filter-source job carries no fixed source name (Mission.ts reads
    // `source "Name"` only) — the player's planet fills the placeholder.
    const mission = missionOf('\tdescription "From <origin>."');
    expect(mission.source).toBe('');
    const text = renderMissionText(mission.description, mission, {
      firstName: 'Elena', lastName: 'Voss', origin: 'New Boston',
    });
    expect(text).toBe('From New Boston.');
  });

  it('the mission\'s fixed source name stands in when no planet is set', () => {
    const mission = missionOf('\tdescription "From <origin>."\n\tsource "Mars"');
    expect(mission.source).toBe('Mars');
    const inFlight = renderMissionText(mission.description, mission, {
      firstName: 'Elena', lastName: 'Voss', origin: '',
    });
    expect(inFlight).toBe('From Mars.');
    // The player's planet wins when both are present (the reference reads
    // player.GetPlanet() first, Mission.cpp:1663-1667).
    const landed = renderMissionText(mission.description, mission, {
      firstName: 'Elena', lastName: 'Voss', origin: 'New Boston',
    });
    expect(landed).toBe('From New Boston.');
  });
});