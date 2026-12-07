// The flight view's pure, headless-pinnable logic — the mini-map's display
// gate and mission-pointer selection (the reference's MiniMap.cpp:154-164,
// :219-268), the radar's plot/status math (the reference's Radar.cpp +
// Engine.cpp's FillRadar), and the planet label's font sizes and distance
// fade (PlanetLabel.cpp:93-132). The DOM drawing itself (the rings, the
// arcs, the flame transforms) needs the owner's eyes — this file pins the
// math and the selection the drawing reads.
import { describe, expect, it } from 'vitest';
import {
  MINIMAP_DISPLAY_MODE,
  PLANET_LABEL_GOVERNMENT_FONT,
  PLANET_LABEL_LINE_ANGLES,
  PLANET_LABEL_NAME_FONT,
  RADAR_POINTER_RADIUS,
  RADAR_RADIUS,
  RADAR_SCALE,
  radarScaleFactor,
  miniMapDisplayTick,
  miniMapNextTarget,
  miniMapPointerHidden,
  minimapDisplayAlpha,
  objectRadarType,
  planetLabelAlpha,
  radarDotSize,
  radarPlot,
  radarRingSize,
  selectMiniMapPointers,
  shipRadarType,
  type MiniMapPointerSlot,
} from './FlightScreen';
import { blinkMissionIndicator, MAX_MISSION_POINTERS_DRAWN, type MapMissionMarker } from '../game/MissionMap';

// One marker of the shape the app's resolver hands the view (MissionMap.ts's
// MapMissionMarker).
function marker(
  system: string,
  kind: MapMissionMarker['kind'],
  over: Partial<MapMissionMarker> = {},
): MapMissionMarker {
  return {
    system,
    kind,
    satisfied: false,
    daysLeft: null,
    name: 'test',
    angleIndex: 1,
    ...over,
  };
}

describe('the mini-map display gate (MiniMap.cpp:154-164)', () => {
  it('this build defaults to always-on — the reference ships "when jumping"', () => {
    // The reference's default is minimapDisplayIndex = 1 ("when jumping",
    // Preferences.cpp:182-183); this build has no preferences screen, so the
    // gate defaults to "always on" and the owner sees the chart without
    // jumping (the documented choice).
    expect(MINIMAP_DISPLAY_MODE).toBe('always');
  });

  it('off draws nothing; always draws at the reference\'s .5 alpha', () => {
    expect(minimapDisplayAlpha('off', 300, 30)).toBe(0);
    expect(minimapDisplayAlpha('always', 0, 0)).toBe(0.5);
    expect(minimapDisplayAlpha('always', 300, 30)).toBe(0.5);
  });

  it('when-jumping hides unless the minimap lingers, and fades over the last 30', () => {
    // MiniMap.cpp:159-164: no lingering display → nothing; the fade ramps
    // with fadeMinimap/30.
    expect(minimapDisplayAlpha('when-jumping', 0, 0)).toBe(0);
    expect(minimapDisplayAlpha('when-jumping', 300, 30)).toBe(0.5);
    expect(minimapDisplayAlpha('when-jumping', 300, 15)).toBe(0.25);
    expect(minimapDisplayAlpha('when-jumping', 5, 0)).toBe(0);
  });

  it('the linger/fade tick mirrors the reference\'s countdown (MiniMap.cpp:104-114)', () => {
    // The countdown runs only while the display is up; the fade ramps up
    // once the countdown dips under 30 and back down while it runs out.
    expect(miniMapDisplayTick(300, 0)).toEqual({ display: 299, fade: 1 });
    expect(miniMapDisplayTick(31, 1)).toEqual({ display: 30, fade: 2 });
    expect(miniMapDisplayTick(30, 2)).toEqual({ display: 29, fade: 1 });
    expect(miniMapDisplayTick(29, 1)).toEqual({ display: 28, fade: 0 });
    expect(miniMapDisplayTick(28, 0)).toEqual({ display: 27, fade: 1 });
    // Down with the display: the fade zeroes.
    expect(miniMapDisplayTick(0, 17)).toEqual({ display: 0, fade: 0 });
  });
});

describe('the mini-map target selection (MiniMap.cpp:69-102)', () => {
  it('a new target replaces; the same target stays', () => {
    expect(miniMapNextTarget('Menkent', null, 'Rutilicus', 0)).toBe('Menkent');
    expect(miniMapNextTarget('Menkent', 'Menkent', 'Rutilicus', 300)).toBe('Menkent');
  });

  it('a cleared target lingers while the minimap is up, then drops', () => {
    // The jump was cancelled (next null) but displayMinimap lingers → the
    // target stays (:92's `next || !displayMinimap`).
    expect(miniMapNextTarget(null, 'Menkent', 'Rutilicus', 300)).toBe('Menkent');
    // No lingering → the target clears.
    expect(miniMapNextTarget(null, 'Menkent', 'Rutilicus', 0)).toBeNull();
  });

  it('the target clears once the flagship reaches it, or when the linger runs out (:92-102)', () => {
    // Reached (target == current, next == target): the else-arm clears it.
    expect(miniMapNextTarget('Rutilicus', 'Rutilicus', 'Rutilicus', 300)).toBeNull();
    // No new target and the linger is spent: the target clears to null
    // (:92's `next || !displayMinimap` — a cancelled jump's target lingers
    // only while displayMinimap is up).
    expect(miniMapNextTarget(null, 'Menkent', 'Rutilicus', 0)).toBeNull();
  });
});

describe('the mini-map mission pointers (MiniMap.cpp:219-268)', () => {
  it('filters to the system, drops the job kinds, keeps the order', () => {
    // The reference's minimap iterates the accepted missions only — the
    // star map's available/unavailable job pointers are not minimap
    // pointers.
    const markers = [
      marker('Other', 'destination'),
      marker('Here', 'available job'),
      marker('Here', 'destination', { satisfied: true }),
      marker('Here', 'waypoint'),
      marker('Here', 'unavailable job'),
      marker('Here', 'stopover'),
      marker('Here', 'marked'),
      marker('Here', 'tracked'),
    ];
    const slots = selectMiniMapPointers(markers, 'Here');
    expect(slots.map(s => s.color)).toEqual(['active', 'waypoint', 'waypoint', 'waypoint', 'waypoint']);
    // The angle slots post-increment from 1 (DrawPointer's ++systemCount,
    // MapPanel.cpp:204-208) — the skipped job kinds take no slot.
    expect(slots.map(s => s.angleIndex)).toEqual([1, 2, 3, 4, 5]);
  });

  it('the destination\'s colour is the satisfiability rung, gated on the deadline', () => {
    // MiniMap.cpp:233: isSatisfied = IsSatisfied && !IsFailed && blink.second
    // (daysLeft > 0) — satisfied with a dead deadline reads blocked.
    const ok = selectMiniMapPointers([marker('Here', 'destination', { satisfied: true, daysLeft: 4 })], 'Here');
    const expired = selectMiniMapPointers([marker('Here', 'destination', { satisfied: true, daysLeft: 0 })], 'Here');
    const unsatisfied = selectMiniMapPointers([marker('Here', 'destination', { satisfied: false })], 'Here');
    expect(ok[0].color).toBe('active');
    expect(expired[0].color).toBe('blocked');
    expect(unsatisfied[0].color).toBe('blocked');
    // The waypoint kinds carry no rung and never blink.
    const wp = selectMiniMapPointers([marker('Here', 'waypoint')], 'Here');
    expect(wp[0].color).toBe('waypoint');
    expect(wp[0].blinkDaysLeft).toBeNull();
  });

  it('the deadline blink keeps the slot but hides the pointer (MiniMap.cpp:230-237)', () => {
    const slots = selectMiniMapPointers(
      [marker('Here', 'destination', { satisfied: true, daysLeft: 5 })], 'Here');
    expect(slots[0].blinkDaysLeft).toBe(5);
    // The blink phase (MapPanel.cpp:216-230): factor = min(6, max(1, 5)) = 5,
    // hiding on step % 50 > 25.
    expect(miniMapPointerHidden(slots[0], 0)).toBe(false);
    expect(miniMapPointerHidden(slots[0], 26)).toBe(true);
    expect(miniMapPointerHidden(slots[0], 50)).toBe(false);
    // The hidden slot still consumes its angle — a later pointer keeps its
    // place (the reference's else-arm increments the counter).
    const two = selectMiniMapPointers([
      marker('Here', 'destination', { daysLeft: 5 }),
      marker('Here', 'waypoint'),
    ], 'Here');
    expect(two.map(s => s.angleIndex)).toEqual([1, 2]);
  });

  it('caps at the reference\'s MAX_MISSION_POINTERS_DRAWN (MapPanel.cpp:195)', () => {
    const markers: MapMissionMarker[] = [];
    for (let i = 0; i < MAX_MISSION_POINTERS_DRAWN + 5; i += 1)
      markers.push(marker('Here', i % 2 === 0 ? 'destination' : 'waypoint'));
    const slots = selectMiniMapPointers(markers, 'Here');
    expect(slots).toHaveLength(MAX_MISSION_POINTERS_DRAWN);
    expect(slots[slots.length - 1].angleIndex).toBe(MAX_MISSION_POINTERS_DRAWN);
  });
});

describe('the radar plot and status (the reference\'s Radar.cpp + FillRadar)', () => {
  // The reference's radar (Radar::Draw, Radar.cpp:114-126): plots are
  // camera-relative, world-fixed (north up — NOT heading-oriented), scaled
  // by .025 and clamped to the 110px radius, so an off-scope contact rides
  // the rim and still reads its bearing.
  it('plots a contact relative to the player, scaled', () => {
    // A ship 1000 units ahead (north, y negative) of the player.
    const plot = radarPlot(0, -1000, 0, 0);
    expect(plot.x).toBeCloseTo(0);
    expect(plot.y).toBeCloseTo(-1000 * RADAR_SCALE);
    expect(plot.clamped).toBe(false);
    // The plot measures from the camera (the player), not the origin.
    const shifted = radarPlot(500, -500, 500, 0);
    expect(shifted.y).toBeCloseTo(-500 * RADAR_SCALE);
  });

  it('clamps an off-scope contact to the rim, keeping its bearing', () => {
    // 10000 units east: past the 110px radius (4400 world units at .025).
    const plot = radarPlot(10000, 0, 0, 0);
    expect(plot.clamped).toBe(true);
    const length = Math.hypot(plot.x, plot.y);
    expect(length).toBeCloseTo(RADAR_RADIUS);
    // The bearing survives the clamp: due east stays on the +x axis.
    expect(plot.x).toBeCloseTo(RADAR_RADIUS);
    expect(plot.y).toBeCloseTo(0);
    // A diagonal clamps onto the rim along its own bearing.
    const diag = radarPlot(10000, 10000, 0, 0);
    expect(diag.clamped).toBe(true);
    expect(diag.x / diag.y).toBeCloseTo(1);
    expect(Math.hypot(diag.x, diag.y)).toBeCloseTo(RADAR_RADIUS);
  });

  it('the ship dot and the object ring carry the reference\'s sizes', () => {
    // Engine.cpp:2880: sqrt(width + height) × .14 + .5 (world units).
    expect(radarDotSize(30, 45)).toBeCloseTo(Math.sqrt(75) * 0.14 + 0.5);
    // Engine.cpp:2839: max(2, radius × .03 + .5) — the floor binds for the
    // ordinary planets (a 45-unit planet reads 1.85 → 2); the star (110)
    // does not (3.8).
    expect(radarRingSize(45)).toBe(2);
    expect(radarRingSize(110)).toBeCloseTo(110 * 0.03 + 0.5);
    expect(radarRingSize(10)).toBe(2);
  });

  it('shipRadarType is the reference\'s ladder, reduced (Engine.cpp:85-103)', () => {
    // Disabled reads INACTIVE; the player's own (our mission NPCs fly for
    // the player) reads PLAYER; a non-enemy government reads FRIENDLY; an
    // enemy shooting at the player reads HOSTILE; any other enemy reads
    // UNFRIENDLY.
    expect(shipRadarType({ disabled: true, isYours: false, governmentIsEnemy: false, targetsPlayer: false })).toBe('inactive');
    expect(shipRadarType({ disabled: false, isYours: true, governmentIsEnemy: true, targetsPlayer: false })).toBe('player');
    expect(shipRadarType({ disabled: false, isYours: false, governmentIsEnemy: false, targetsPlayer: true })).toBe('friendly');
    expect(shipRadarType({ disabled: false, isYours: false, governmentIsEnemy: true, targetsPlayer: true })).toBe('hostile');
    expect(shipRadarType({ disabled: false, isYours: false, governmentIsEnemy: true, targetsPlayer: false })).toBe('unfriendly');
  });

  it('objectRadarType is the reference\'s stellar ladder, reduced', () => {
    // StellarObject.cpp:118-133: the star reads STAR; the named planets are
    // landable here (FRIENDLY — the CanLand arm); the scenery reads
    // INACTIVE.
    expect(objectRadarType(true, false)).toBe('star');
    expect(objectRadarType(false, true)).toBe('friendly');
    expect(objectRadarType(false, false)).toBe('inactive');
  });

  it('the neighbour pointers ride the rim radius', () => {
    // Radar.cpp:128-132 — the pointers sit at "radar pointer radius" (130,
    // interfaces.txt:1288), just past the 110 scope.
    expect(RADAR_POINTER_RADIUS).toBe(130);
    expect(RADAR_POINTER_RADIUS).toBeGreaterThan(RADAR_RADIUS);
  });
});

describe('the planet label geometry (PlanetLabel.cpp)', () => {
  it('the name reads at the reference\'s font 18, the government at 14', () => {
    // PlanetLabel.cpp:127-129 — FontSet::Get(18) for the name, Get(14) for
    // the government. The old fixed 14px text read too small (the owner's
    // report); the CSS (.flight-planet-label-name/--government) carries the
    // same sizes.
    expect(PLANET_LABEL_NAME_FONT).toBe(18);
    expect(PLANET_LABEL_GOVERNMENT_FONT).toBe(14);
  });

  it('the label angles are the reference\'s preference order', () => {
    // PlanetLabel.cpp:41 — LINE_ANGLES, non-negative only, 60° first.
    expect(PLANET_LABEL_LINE_ANGLES).toEqual([60, 120, 300, 240, 30, 150, 330, 210, 90, 270, 0, 180]);
  });

  it('the distance fade eases from .6 to the .5 cap and hides at 600 px', () => {
    // PlanetLabel.cpp:95-102: offset >= 600 hides; alpha = min(.5, .6 -
    // offset × .001).
    expect(planetLabelAlpha(0)).toBe(0.5);
    expect(planetLabelAlpha(100)).toBe(0.5);
    expect(planetLabelAlpha(200)).toBeCloseTo(0.4);
    expect(planetLabelAlpha(599)).toBeCloseTo(0.001);
    expect(planetLabelAlpha(600)).toBe(0);
    expect(planetLabelAlpha(900)).toBe(0);
  });

  it('the blink the pointers read matches the reference\'s indicator', () => {
    // The slot's hidden flag delegates to MissionMap's blinkMissionIndicator
    // (MapPanel.cpp:216-230) — no deadline never blinks; a deadline blinks
    // faster as the days run out.
    const noDeadline: MiniMapPointerSlot = { angleIndex: 1, color: 'blocked', blinkDaysLeft: null };
    expect(miniMapPointerHidden(noDeadline, 7)).toBe(false);
    const deadline: MiniMapPointerSlot = { angleIndex: 1, color: 'active', blinkDaysLeft: 2 };
    const ref = blinkMissionIndicator(2, 13);
    expect(miniMapPointerHidden(deadline, 13)).toBe(ref.blink);
  });
});

describe('the radar\'s small-viewport scale (the phone layout deviation)', () => {
  // The reference draws the radar at fixed pixels (interfaces.txt:1284-1288);
  // desktop windows read that as a corner instrument, phone viewports do not
  // (the owner: "the radar covers more than half the screen"). The factor is
  // 1 at and above a 720 px smallest dimension — pixel-identical to the
  // reference — and scales down toward a 0.45 floor below it.
  it('desktop viewports keep the reference layout exactly', () => {
    expect(radarScaleFactor(1280, 720)).toBe(1);
    expect(radarScaleFactor(1920, 1080)).toBe(1);
    expect(radarScaleFactor(1366, 768)).toBe(1);
  });

  it('a phone viewport scales the radar down to a corner instrument', () => {
    // A 390 px-wide phone: the 256 px sprite would be two thirds of the
    // width; at 390/720 it is about a third.
    const s = radarScaleFactor(390, 844);
    expect(s).toBeCloseTo(390 / 720, 6);
    expect(256 * s).toBeLessThan(390 / 2);
  });

  it('the floor keeps the radar readable on the smallest screens', () => {
    expect(radarScaleFactor(320, 480)).toBe(0.45);
  });

  it('a degenerate rect does not scale', () => {
    expect(radarScaleFactor(0, 0)).toBe(1);
    expect(radarScaleFactor(Number.NaN, 500)).toBe(1);
  });
});