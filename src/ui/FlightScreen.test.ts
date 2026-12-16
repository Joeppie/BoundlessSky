// The flight view's pure, headless-pinnable logic — the mini-map's display
// gate and mission-pointer selection (the reference's MiniMap.cpp:154-164,
// :219-268), the radar's plot/status math (the reference's Radar.cpp +
// Engine.cpp's FillRadar), the planet label's font sizes and distance
// fade (PlanetLabel.cpp:93-132), the flight help panel's lines (the
// no-course jump rule, SPEC-0007), and the sprite load-time placeholder
// geometry (issue #6 / SPEC-0009). The DOM drawing itself (the rings, the
// arcs, the flame transforms) needs the owner's eyes — this file pins the
// math, the selection and the copy the drawing reads.
import { describe, expect, it, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import { parseSystem } from '../game/System.ts';
import {
  flightHelpGroups,
  statusKey,
  cameraPointToWorld,
  nearestTargetable,
  NEAREST_CLICK_SNAP_PX,
  MINIMAP_DISPLAY_MODE,
  PLANET_LABEL_GOVERNMENT_FONT,
  PLANET_LABEL_LINE_ANGLES,
  PLANET_LABEL_NAME_FONT,
  RADAR_POINTER_RADIUS,
  RADAR_RADIUS,
  RADAR_SCALE,
  STAR_BOX,
  PLANET_BOX,
  MOON_BOX,
  radarScaleFactor,
  ALARM_FRAMES,
  PING_FADE_FRAMES,
  PING_TWEEN_FRAMES,
  alarmLatch,
  jumpChargeCue,
  miniMapDisplayTick,
  miniMapNextTarget,
  miniMapPointerHidden,
  minimapDisplayAlpha,
  objectRadarType,
  planetLabelAlpha,
  radarDotDisc,
  radarDotSize,
  radarPingPlot,
  radarPlot,
  radarRingSize,
  selectMiniMapPointers,
  shipRadarType,
  targetDisposition,
  spritePlaceholderRadius,
  WARP_FADE,
  WARP_SKEW_DEG,
  WARP_SQUEEZE_ACROSS,
  WARP_STRETCH_ALONG,
  WARP_INTERLUDE_EASE_STEPS,
  WARP_INTERLUDE_LEVEL,
  WARP_INTERLUDE_SECONDS,
  WARP_INTERLUDE_STEPS,
  WARP_INTERLUDE_PULSE_PERIOD,
  warpInterludeCountdown,
  warpInterludePulse,
  warpInterludeStretch,
  warpStretch,
  warpTransformSuffix,
  trafficWarpPct,
  targetStatusRingDash,
  WARP_CHROMA_OFFSET,
  flareSlotPlan,
  type JumpChargeSite,
  type MiniMapPointerSlot,
  type SpritePlaceholderKind,
} from './FlightScreen';
import { parseShip } from '../game/Ship';
import { aggregateFlareSprites, parseOutfit } from '../game/Outfit';
import { resolveOwnedOutfits } from '../game/ShipInfo';
import { blinkMissionIndicator, MAX_MISSION_POINTERS_DRAWN, type MapMissionMarker } from '../game/MissionMap';
import {
  type BindingsStorage,
  clearKeyBinding,
  loadKeyBindings,
  setKeyBinding,
} from '../game/KeyBindings';

// A Map-backed bindings storage — the help-group tests rebind and clear
// against an injected store, never the real localStorage (the module runs
// headless; the same idiom as KeyBindings.test.ts and SaveLoad.test.ts).
class MapStorage implements BindingsStorage {
  readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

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

describe('the target status ring gauge (SPEC-0035 REQ-0035.2)', () => {
  it('fills the fraction of the circumference and gaps the rest', () => {
    // A full ring: the dash is the whole circumference, the gap too (only one
    // dash shows). Half: half the circumference filled.
    const full = targetStatusRingDash(60, 1);
    const [fullDash, fullGap] = full.split(' ').map(Number);
    expect(fullDash).toBeCloseTo(2 * Math.PI * 60, 2);
    expect(fullGap).toBeCloseTo(2 * Math.PI * 60, 2);
    const half = targetStatusRingDash(60, 0.5).split(' ').map(Number);
    expect(half[0]).toBeCloseTo(Math.PI * 60, 2);
  });

  it('clamps out-of-range and non-finite fractions to the ends', () => {
    // Above 1 reads full, below 0 reads empty, NaN/Infinity read empty (the
    // gauge never shows a nonsense arc).
    expect(targetStatusRingDash(53, 1.5)).toBe(targetStatusRingDash(53, 1));
    expect(targetStatusRingDash(53, -0.5)).toBe(targetStatusRingDash(53, 0));
    expect(targetStatusRingDash(53, Number.NaN)).toBe(targetStatusRingDash(53, 0));
    expect(targetStatusRingDash(53, Number.POSITIVE_INFINITY)).toBe(targetStatusRingDash(53, 0));
  });
});

describe('the missed click\'s snap (SPEC-0036)', () => {
  it('picks the nearest of the two kinds', () => {
    // Ships and asteroids compete on distance (REQ-0036.1): the ship nearer
    // wins; with the distances swapped, the asteroid.
    const point = { x: 0, y: 0 };
    const shipNear = { kind: 'ship' as const, x: 30, y: 0, ref: 'ship' };
    const rockFar = { kind: 'asteroid' as const, x: 0, y: 90, ref: 'rock' };
    expect(nearestTargetable([rockFar, shipNear], point, 100)?.ref).toBe('ship');
    const rockNear = { kind: 'asteroid' as const, x: -20, y: 0, ref: 'rock' };
    expect(nearestTargetable([shipNear, rockNear], point, 100)?.ref).toBe('rock');
  });

  it('reaches the boundary and no further', () => {
    // REQ-0036.2: a candidate exactly at the radius is in; a step past it
    // is out — the reach bound is the owner's ~100 px call.
    expect(NEAREST_CLICK_SNAP_PX).toBe(100);
    const at = { kind: 'ship' as const, x: 100, y: 0, ref: 'at' };
    const past = { kind: 'ship' as const, x: 101, y: 0, ref: 'past' };
    expect(nearestTargetable([past, at], { x: 0, y: 0 }, 100)?.ref).toBe('at');
  });

  it('returns nothing when every candidate is past the reach', () => {
    // REQ-0036.3: the empty result leaves the current selection alone — the
    // search itself never clears anything.
    expect(nearestTargetable([], { x: 0, y: 0 }, 100)).toBeNull();
    const far = { kind: 'asteroid' as const, x: 500, y: 500, ref: 'far' };
    expect(nearestTargetable([far], { x: 0, y: 0 }, 100)).toBeNull();
  });

  it('inverts the camera transform (the click\'s world position)', () => {
    // REQ-0036.2: translate(rect/2) scale(zoom) translate(-ship) inverted —
    // the click at the screen centre reads the ship's world position, and a
    // px offset divides by the zoom.
    const camera = { rectWidth: 1200, rectHeight: 800, zoom: 2, shipX: 100, shipY: -50 };
    expect(cameraPointToWorld({ x: 600, y: 400 }, camera)).toEqual({ x: 100, y: -50 });
    expect(cameraPointToWorld({ x: 700, y: 400 }, camera)).toEqual({ x: 150, y: -50 });
    expect(cameraPointToWorld({ x: 600, y: 300 }, camera)).toEqual({ x: 100, y: -100 });
  });
});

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

describe('the target disposition (SPEC-0037 REQ-0037.2)', () => {
  it('reads the reputation ladder in three rungs', () => {
    // Below zero is the enemy (Politics::IsEnemy's reputation arm), zero is
    // neutral, above zero friendly — the reference's radar ladder collapses
    // neutral into friendly; this one keeps the rung (the owner's ask).
    expect(targetDisposition({ isEscort: false, reputation: -10, targetingPlayer: false })).toBe('hostile');
    expect(targetDisposition({ isEscort: false, reputation: 0, targetingPlayer: false })).toBe('neutral');
    expect(targetDisposition({ isEscort: false, reputation: 1, targetingPlayer: false })).toBe('friendly');
  });

  it('an escort flies for the player, and a ship shooting us is hostile whatever the number', () => {
    // The reference's two overrides: the IsYours arm and the targetsPlayer
    // arm (Engine.cpp:98-103).
    expect(targetDisposition({ isEscort: true, reputation: -10, targetingPlayer: false })).toBe('friendly');
    expect(targetDisposition({ isEscort: false, reputation: 5, targetingPlayer: true })).toBe('hostile');
  });
});

// --- the owner feel batch 2026-12-07 (radar readability + the warp-in ping
// + the hostile-appearance siren): the drawn contact disc, the ping tween and
// the siren latch — all pure, all pinned here. ---

describe('the radar contact disc (the ring shader\'s drawn dot)', () => {
  it('the contact is an opaque core at size−1 feathering to size', () => {
    // RingShader.cpp's 4-arg dot form (outer=size, inner=0) with ring.frag's
    // alpha ramp `width - |len - radius|`: alpha 1 out to size−1, feathering
    // out to size. The old hard-edged circle at size/2 was half the
    // reference's radius (owner: "trouble seeing them on radar").
    const size = radarDotSize(80, 100);
    const disc = radarDotDisc(size);
    expect(disc.core).toBeCloseTo(size - 1, 6);
    expect(disc.halo).toBeCloseTo(size, 6);
    expect(disc.halo).toBeGreaterThan(size / 2);
    expect(disc.core).toBeGreaterThan(0);
  });
});

describe('the warp-in ping artifact (owner design 2026-12-07)', () => {
  it('the tween runs rim-to-plot with ease-out and clamps outside its span', () => {
    expect(radarPingPlot(0, 100, 0, 20, 40)).toEqual({ x: 100, y: 0 });
    expect(radarPingPlot(1, 100, 0, 20, 40)).toEqual({ x: 20, y: 40 });
    // Ease-out: most of the travel in the first half of the tween.
    expect(radarPingPlot(0.5, 0, 0, 100, 0).x).toBeGreaterThan(50);
    // Clamped at both ends.
    expect(radarPingPlot(-3, 5, 5, 0, 0)).toEqual({ x: 5, y: 5 });
    expect(radarPingPlot(4, 5, 5, 0, 0)).toEqual({ x: 0, y: 0 });
    // Monotonic travel from born to landed.
    let prev = -1;
    for (let t = 0; t <= 1.0001; t += 0.1) {
      const x = radarPingPlot(t, 0, 0, 100, 0).x;
      expect(x).toBeGreaterThanOrEqual(prev);
      prev = x;
    }
  });

  it('the artifact carries the owner\'s frame counts', () => {
    expect(PING_TWEEN_FRAMES).toBeGreaterThan(0);
    expect(PING_FADE_FRAMES).toBeGreaterThan(0);
  });
});

describe('the hostile-appearance siren (Engine.cpp:2889-2900)', () => {
  it('fires once per appearance wave and clears with the hostiles', () => {
    const first = alarmLatch({ alarmTime: 0, hadHostiles: false }, true);
    expect(first.fire).toBe(true);
    expect(first.alarmTime).toBe(ALARM_FRAMES);
    expect(first.hadHostiles).toBe(true);
    // The latch holds: a second hostile arriving inside the window does not
    // re-fire, and the countdown runs.
    const held = alarmLatch(first, true);
    expect(held.fire).toBe(false);
    expect(held.alarmTime).toBe(ALARM_FRAMES - 1);
    // Running out while the hostiles stay: no re-fire while the latch holds.
    let state = first;
    while (state.alarmTime > 0) state = alarmLatch(state, true);
    expect(state.alarmTime).toBe(0);
    expect(alarmLatch(state, true).fire).toBe(false);
    // No hostiles anymore: the latch clears; the next wave fires again.
    const clear = alarmLatch(state, false);
    expect(clear.hadHostiles).toBe(false);
    expect(alarmLatch(clear, true).fire).toBe(true);
  });

  it('the siren window is the reference\'s 300 frames', () => {
    expect(ALARM_FRAMES).toBe(300);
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

describe('the flight help panel (issue #9 — the no-course jump is explained; SPEC-0012 — the keys read live)', () => {
  // The help groups read the live bindings (src/game/KeyBindings.ts): the
  // tests run against the defaults unless they rebind, and reset after.
  beforeEach(() => {
    loadKeyBindings(new MapStorage());
  });

  it('the key group carrying the jump states the no-course rule', () => {
    // Issue #9: with no course plotted the jump picks the facing-nearest
    // seen neighbor (AI.cpp:4889-4911) — faithful, but it read as random
    // because nothing told the player the rule (SPEC-0007). The
    // assertions avoid the key wording ("J or Space jump" on main; PR #12
    // narrows it to "J jumps") so the test survives either merge order.
    const space = flightHelpGroups().find(([name]) => name === 'space');
    expect(space).toBeDefined();
    const line = space?.[1] ?? '';
    expect(line).toContain('with no course plotted the jump picks the neighbor the ship points at');
    expect(line).toContain('plot a course on the map (M) to choose deliberately');
  });

  it('every help group is named and carries a non-empty line', () => {
    // The mutation fix seed (SPEC-0007): the 12 survivors on the help
    // block were the four groups the rule test does not pin — an emptied
    // entry, an emptied group name and an emptied line, each. The panel
    // renders five named groups; a lost name or an emptied line is a
    // defect. The wording beyond the 'space' line's rule is not pinned —
    // a reword is a copy change, not a behavior change.
    const groups = flightHelpGroups();
    const names = groups.map(([name]) => name);
    expect(names).toEqual(['flying', 'planets', 'space', 'weapons', 'touch']);
    for (const [, line] of groups) {
      expect(line.length).toBeGreaterThan(0);
    }
  });

  it('the weapons group names the ship orders (SPEC-0018)', () => {
    // Issue #26: the orders cluster (Destroy / Incapacitate / Board) rides
    // beside the target readout; the help line names the three buttons so
    // the player learns what they do without clicking one first. The group
    // names stay pinned by the test above.
    const weapons = flightHelpGroups().find(([name]) => name === 'weapons');
    const line = weapons?.[1] ?? '';
    expect(line).toContain('Destroy / Incapacitate / Board');
  });

  it('the weapons group names the board key and reads it live (issue #70, REQ-0012.12)', () => {
    // Issue #70: B boards — the reference's "Board selected ship"
    // (keys.txt:11) — the help line names the key beside the target and
    // hail keys, and a rebind moves the letter with it.
    const weapons = flightHelpGroups().find(([name]) => name === 'weapons');
    const line = weapons?.[1] ?? '';
    expect(line).toContain('B boards it');
    setKeyBinding('board', { key: 'y' });
    const rebinded = flightHelpGroups().find(([name]) => name === 'weapons')?.[1] ?? '';
    expect(rebinded).toContain('Y boards it');
    expect(rebinded).not.toContain('B boards it');
  });

  it('the weapons group names the Approach action and the fire-held assist (SPEC-0027)', () => {
    // Issue #61: the Approach action (Space / the touch button) and the
    // fire-held range-keeping are the player-facing halves of the target
    // lock; the help line names both so the shortcut is learnable without
    // the spec.
    const weapons = flightHelpGroups().find(([name]) => name === 'weapons');
    const line = weapons?.[1] ?? '';
    expect(line).toContain('flies to the target and holds firing range');
    expect(line).toContain('keeps the lock without manual input');
  });

  it('the touch line names the thrust hold, the land button and pinch zoom (SPEC-0032 REQ-0032.6)', () => {
    // The owner's phone report named the three gaps — thrust, land, zoom —
    // and the help line is where a thumb player learns the scheme, so the
    // line carries them beside the held-pair gesture it replaces in
    // discoverability terms.
    const touch = flightHelpGroups().find(([name]) => name === 'touch');
    const line = touch?.[1] ?? '';
    expect(line).toContain('add a second finger to thrust');
    expect(line).toContain('pinch two fingers to zoom');
    expect(line).toContain('Thrust button (hold)');
    expect(line).toContain('the Land, Approach and Board buttons');
  });

  it('the lines read the live bindings, not hardcoded strings (REQ-0012.9)', () => {
    // Rebind jump J → K and map M → N: the help follows.
    setKeyBinding('jump', { key: 'k' });
    setKeyBinding('map', { key: 'n' });
    const space = flightHelpGroups().find(([name]) => name === 'space');
    const line = space?.[1] ?? '';
    expect(line).toContain('K jumps');
    expect(line).toContain('plot a course on the map (N) to choose deliberately');
    expect(line).not.toContain('J jumps');
    // The land line follows the land binding too. The key is 'g', not
    // 'b': board owns 'b' by default (issue #70 / REQ-0012.12), so the
    // example stays conflict-free.
    setKeyBinding('land', { key: 'g' });
    const planets = flightHelpGroups().find(([name]) => name === 'planets');
    expect(planets?.[1]).toContain('press G to fly there and land');
  });

  it('an unbound command reads "(unbound)" rather than an empty hole', () => {
    clearKeyBinding('jump');
    const space = flightHelpGroups().find(([name]) => name === 'space');
    expect(space?.[1]).toContain('(unbound) jumps');
  });
});

describe('the status messages\' key citations (issue #25 / SPEC-0029 REQ-0029.4)', () => {
  // The target/hail status lines cite the live bindings, not hardcoded
  // letters (the SPEC-0012 REQ-0012.9 rule extended): hail moved H → T and
  // target T → N (keys.txt:12/:15), and a rebind moves the citation with
  // them. The same storage idiom as the help-group tests above.
  beforeEach(() => {
    loadKeyBindings(new MapStorage());
  });

  it('the defaults cite the reference\'s letters', () => {
    expect(statusKey('hail')).toBe('T');
    expect(statusKey('target')).toBe('N');
  });

  it('a rebind moves the citation', () => {
    setKeyBinding('hail', { key: 'g' });
    expect(statusKey('hail')).toBe('G');
    setKeyBinding('target', { key: 'b' });
    expect(statusKey('target')).toBe('B');
  });

  it('an unbound command reads "(unbound)"', () => {
    clearKeyBinding('target');
    expect(statusKey('target')).toBe('(unbound)');
  });
});

describe('the sprite load-time placeholders (issue #6 / SPEC-0009)', () => {
  // The reference serves content from local disk, so its sprites appear
  // effectively instantly and it has no placeholder state; this build's CDN
  // delivery can lag, and an exhausted sprite family draws nothing forever.
  // Each stand-in rides the nominal world box its <image> element carries,
  // so it is the right size from the first frame. The DOM wiring
  // (buildView / createTrafficEl, e2e flight.spec.ts) reads these radii.
  const EXPECTED: Record<SpritePlaceholderKind, number> = {
    planet: 45,   // half the 90-unit nominal box (PLANET_BOX)
    moon: 25,     // half the 50-unit nominal box (MOON_BOX, the reference's drawn moon)
    star: 22,     // half the 44-unit nominal box (STAR_BOX — the owner's scale bench)
    ship: 17.5,   // half the 35-unit side of the 25×35 hull box
  };

  it('every kind reads a radius that matches its nominal box', () => {
    for (const kind of Object.keys(EXPECTED) as SpritePlaceholderKind[]) {
      expect(spritePlaceholderRadius(kind)).toBe(EXPECTED[kind]);
    }
    // The boxes themselves, cited at their values: the stand-in never
    // overstates scale (REQ-0009.6).
    expect(PLANET_BOX).toBe(90);
    expect(MOON_BOX).toBe(50);
    expect(STAR_BOX).toBe(44);
  });

  it('the ship glow wraps the nominal hull box', () => {
    // Half the box's longer side (17.5) up to its half-diagonal (~21.5):
    // the glow reads around the hull at the default zoom, not far past it.
    const glow = spritePlaceholderRadius('ship');
    expect(glow).toBeGreaterThanOrEqual(35 / 2);
    expect(glow).toBeLessThanOrEqual(Math.hypot(25 / 2, 35 / 2));
  });
});

// The flagship's warp distortion (issue #5 — the DESIGN.md §10 deviation
// SPEC-0010): the sprite stretches along the direction of travel during the
// hyperspace phases. The drawing itself (the transform on the ship group)
// needs the owner's eyes — this pins the math the transform reads.
describe('the flagship\'s warp distortion (issue #5, SPEC-0010)', () => {
  it('is identity at zero percentage and the peak constants at one', () => {
    const zero = warpStretch(0);
    expect(zero.along).toBe(1);
    expect(zero.across).toBe(1);
    expect(zero.skewDeg).toBe(0);
    expect(zero.opacity).toBe(1);
    const peak = warpStretch(1);
    expect(peak.along).toBe(1 + WARP_STRETCH_ALONG);
    expect(peak.across).toBe(1 - WARP_SQUEEZE_ACROSS);
    expect(peak.skewDeg).toBe(WARP_SKEW_DEG);
    expect(peak.opacity).toBe(1 - WARP_FADE);
  });

  it('clamps percentages outside 0..1 to the edges', () => {
    expect(warpStretch(-1)).toEqual(warpStretch(0));
    expect(warpStretch(2)).toEqual(warpStretch(1));
  });

  it('ramps monotonically: the hull stretches along travel and fades as the percentage climbs', () => {
    let prev = warpStretch(0);
    for (let i = 1; i <= 10; i += 1) {
      const cur = warpStretch(i / 10);
      expect(cur.along).toBeGreaterThan(prev.along);
      expect(cur.across).toBeLessThan(prev.across);
      expect(cur.skewDeg).toBeGreaterThan(prev.skewDeg);
      expect(cur.opacity).toBeLessThan(prev.opacity);
      prev = cur;
    }
  });

  it('ships the owner\'s tuned magnitudes (SPEC-0033)', () => {
    // The magnitudes the owner tuned by eye after reviewing the shipped
    // effect (2026-12-11, SPEC-0033): "other ships that warp, should
    // elongate *FAR* more" — the peak along-travel scale rises from
    // SPEC-0031's 1.6 to 2.6, with the squeeze, the shear and the fade
    // scaled to match. The constants are named so the next by-eye retune
    // is a one-liner and this pin follows it.
    expect(WARP_STRETCH_ALONG).toBe(1.6);
    expect(WARP_SQUEEZE_ACROSS).toBe(0.38);
    expect(WARP_SKEW_DEG).toBe(10);
    expect(WARP_FADE).toBe(0.32);
    // The peak reads: along 2.6, across 0.62, opacity 0.68.
    const peak = warpStretch(1);
    expect(peak.along).toBeCloseTo(2.6, 10);
    expect(peak.across).toBeCloseTo(0.62, 10);
    expect(peak.opacity).toBeCloseTo(0.68, 10);
  });
});

// The journey profile (SPEC-0033 — the owner's target shape, confirmed
// 2026-12-11): the elongation is most pronounced when the ship exits and
// enters normal space (the departure ramp and the arrival deceleration read
// the full-peak envelope, warpStretch over the percentage), and less so
// while it is fully in warp (the interlude eases down and holds). The
// drawing needs the owner's eyes — this pins the profile's math.
describe('the warp journey profile (SPEC-0033)', () => {
  it('eases the interlude down from the ramp\'s peak and holds', () => {
    // Continuous with the ramp's end: elapsed 0 equals the full peak.
    expect(warpInterludeStretch(0)).toEqual(warpStretch(1));
    // The hold after the ease: WARP_INTERLUDE_LEVEL of the peak's terms.
    const held = warpInterludeStretch(WARP_INTERLUDE_EASE_STEPS);
    expect(held).toEqual(warpStretch(WARP_INTERLUDE_LEVEL));
    // "Less so when in warp": the hold is below the peak and above
    // identity — toned down, not gone.
    expect(held.along).toBeLessThan(warpStretch(1).along);
    expect(held.along).toBeGreaterThan(1);
    expect(held.skewDeg).toBeLessThan(warpStretch(1).skewDeg);
    expect(held.opacity).toBeGreaterThan(warpStretch(1).opacity);
  });

  it('eases monotonically and holds past the ease window', () => {
    let prev = warpInterludeStretch(0);
    for (let i = 1; i <= WARP_INTERLUDE_EASE_STEPS; i += 1) {
      const cur = warpInterludeStretch(i);
      expect(cur.along).toBeLessThanOrEqual(prev.along);
      expect(cur.across).toBeGreaterThanOrEqual(prev.across);
      expect(cur.skewDeg).toBeLessThanOrEqual(prev.skewDeg);
      expect(cur.opacity).toBeGreaterThanOrEqual(prev.opacity);
      prev = cur;
    }
    // Past the ease the read holds at the level.
    expect(warpInterludeStretch(WARP_INTERLUDE_EASE_STEPS + 100))
      .toEqual(warpInterludeStretch(WARP_INTERLUDE_EASE_STEPS));
    // A negative elapsed (impossible in play) clamps to the peak.
    expect(warpInterludeStretch(-5)).toEqual(warpStretch(1));
  });

  it('pins the interlude ease\'s named constants', () => {
    // The level and the ease length are the owner's by-eye knobs.
    expect(WARP_INTERLUDE_LEVEL).toBe(0.35);
    expect(WARP_INTERLUDE_EASE_STEPS).toBe(60); // one second at the 1/60 s step
  });

  it('reads the full peak at the traffic ships\' two transitions', () => {
    // REQ-0033.3: traffic ships run no interlude — the jump-out ramp and
    // the exit deceleration both read warpStretch at their percentage: the
    // full peak at the ramp's end and at the deceleration's start.
    expect(warpStretch(trafficWarpPct(100))).toEqual(warpStretch(1));
    expect(warpStretch(trafficWarpPct(0)).along).toBe(1);
  });
});

// The flagship's departure charge placement (SPEC-0033 REQ-0033.5 — the
// owner: "a bit earlier, like loading the warp"). The sound itself is not
// observable headless; this pins the decision the autopilot's jump branch
// reads at its one cue site.
describe('the flagship departure charge (SPEC-0033)', () => {
  it('names the two sites the cue can sound at', () => {
    // JumpChargeSite: the maneuver step and the jump step — the two places
    // the autopilot's engagement can sound the charge.
    const sites: JumpChargeSite[] = ['maneuver', 'jump'];
    expect(sites).toEqual(['maneuver', 'jump']);
  });

  it('sounds at the first step of an uncharged engagement', () => {
    // The maneuver step: the ship is not ready, the engagement has not
    // charged — the charge sounds where the loading begins.
    expect(jumpChargeCue(false, false)).toBe('maneuver');
  });

  it('sounds at the jump step when the ship was ready on engagement', () => {
    // No maneuver ran — the fallback keeps the jump audible.
    expect(jumpChargeCue(true, false)).toBe('jump');
  });

  it('sounds nowhere once the engagement has charged', () => {
    // Once per engagement: the latch reads charged at either site.
    expect(jumpChargeCue(false, true)).toBeNull();
    expect(jumpChargeCue(true, true)).toBeNull();
  });
});

// The warp effect on EVERY ship (issue #73 / SPEC-0031 — the owner's answer
// to SPEC-0010's open NPC-ship question). The stretch, fade and glow reach
// the traffic ships beside the flagship, a chromatic shift joins them, and a
// one-shot arrival flash punctuates the flagship's arrival. The drawing
// (the transform on the groups, the #warp-chromatic filter, the flash) needs
// the owner's eyes — this pins the math and the copy they read.
describe('warp on every ship (issue #73 / SPEC-0031)', () => {
  it('reads a traffic ship\'s warp percentage as its hyperspace count over the entry steps', () => {
    // REQ-0031.4: the jump-out ramp counts up (1→100), the exit
    // deceleration counts down (100→0); both read count/100.
    expect(trafficWarpPct(0)).toBe(0);
    expect(trafficWarpPct(100)).toBe(1);
    expect(trafficWarpPct(50)).toBe(0.5);
    // The ramp climbs and the deceleration falls with the count.
    expect(trafficWarpPct(20)).toBeLessThan(trafficWarpPct(80));
  });

  it('clamps the traffic warp percentage outside 0..100', () => {
    expect(trafficWarpPct(-10)).toBe(0);
    expect(trafficWarpPct(150)).toBe(1);
  });

  it('drives a traffic ship\'s stretch with the same magnitudes the flagship\'s read', () => {
    // REQ-0031.1: the traffic ship's distortion is warpStretch at its warp
    // percentage — the shared constants, not a second set.
    const peak = warpStretch(trafficWarpPct(100));
    expect(peak.along).toBe(1 + WARP_STRETCH_ALONG);
    expect(peak.across).toBe(1 - WARP_SQUEEZE_ACROSS);
    expect(peak.skewDeg).toBe(WARP_SKEW_DEG);
    const rest = warpStretch(trafficWarpPct(0));
    expect(rest.along).toBe(1);
    expect(rest.across).toBe(1);
    expect(rest.opacity).toBe(1);
  });

  it('shares one transform suffix between the flagship and the traffic ships', () => {
    // REQ-0031.1: the shear + scale terms the two write cannot drift — both
    // read warpTransformSuffix. The format is the shear then the two-argument
    // scale (the e2e's stretch assertion reads it).
    const suffix = warpTransformSuffix(warpStretch(1));
    expect(suffix).toBe(
      ` skewX(${WARP_SKEW_DEG.toFixed(2)})`
      + ` scale(${(1 - WARP_SQUEEZE_ACROSS).toFixed(3)}, ${(1 + WARP_STRETCH_ALONG).toFixed(3)})`,
    );
    expect(/scale\([\d.]+, [\d.]+\)/.test(suffix)).toBe(true);
    // At zero percentage the suffix is the identity shear/scale.
    expect(warpTransformSuffix(warpStretch(0))).toBe(' skewX(0.00) scale(1.000, 1.000)');
  });

  it('pins the chromatic shift\'s channel-split offset', () => {
    // REQ-0031.2: the offset the #warp-chromatic filter reads (the ship
    // group's local units). Tuned by eye against a frozen-pose render (the
    // owner's artistic-freedom green light): 3 read as an anaglyph, 2 fringes
    // the hull while the ship stays a ship. A retune updates this pin.
    expect(WARP_CHROMA_OFFSET).toBe(2);
  });
});

describe('the warp interlude (issue #30 / SPEC-0026)', () => {
  it('ships the owner\'s 5-second break at the engine step rate', () => {
    // The owner's ask (issue #30, 2026-12-08): "have a 5 second timer in the
    // screen". The engine steps at 1/60 s, so the break is 300 steps.
    expect(WARP_INTERLUDE_SECONDS).toBe(5);
    expect(WARP_INTERLUDE_STEPS).toBe(300);
  });

  it('formats the countdown at one decimal place, clamped at zero', () => {
    // REQ-0026.1: the countdown the overlay reads — "5.0" at full, one
    // decimal as it runs down, "0.0" clamped (the copy the e2e polls).
    expect(warpInterludeCountdown(WARP_INTERLUDE_STEPS)).toBe('5.0');
    expect(warpInterludeCountdown(150)).toBe('2.5');
    expect(warpInterludeCountdown(1)).toBe('0.0');
    expect(warpInterludeCountdown(0)).toBe('0.0');
    expect(warpInterludeCountdown(-30)).toBe('0.0');
  });

  it('waves the streaks in [0, 1] over the interlude pulse period', () => {
    // REQ-0026.4: the pulse modulates the streak flow and alpha so the stars
    // flash by in waves while the interlude loops. A sinusoid in [0, 1] with
    // the period the copy cites — a few waves per 5-second break, not a
    // strobe.
    expect(WARP_INTERLUDE_PULSE_PERIOD).toBe(78);
    for (let i = 0; i <= WARP_INTERLUDE_STEPS; i += 7) {
      const pulse = warpInterludePulse(i);
      expect(pulse).toBeGreaterThanOrEqual(0);
      expect(pulse).toBeLessThanOrEqual(1);
    }
    // One full period returns to the start value.
    expect(warpInterludePulse(0)).toBeCloseTo(warpInterludePulse(WARP_INTERLUDE_PULSE_PERIOD), 6);
    // The extremes are reached within one period.
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < WARP_INTERLUDE_PULSE_PERIOD; i += 1) {
      const pulse = warpInterludePulse(i);
      min = Math.min(min, pulse);
      max = Math.max(max, pulse);
    }
    expect(min).toBeLessThan(0.05);
    expect(max).toBeGreaterThan(0.95);
  });
});

describe('the scale bench (the owner\'s 2026-12-10 note)', () => {
  it('the binary suns keep at least one solar span of clearance at the drawn size', () => {
    // Alhena — the Mainsail start's system: two stars, the first offset
    // 180°, so opposite sides of the center and the separation is the sum
    // of the distances. The stand-in and drawn sun width (STAR_BOX — the
    // reference's half-natural size) must leave at least one solar span,
    // one sun's width, of edge-to-edge clearance; at the old 220u box the
    // two pre-load suns overlapped past their centers (the owner's
    // report — the bench that sets the scale).
    const root = parseData(readFileSync('endless-sky/data/map systems.txt', 'utf8'));
    const node = root.children.find(n => n.tokenOr(0) === 'system' && n.tokenOr(1) === 'Alhena')!;
    const system = parseSystem(node, {});
    const [first, second] = system.stars;
    expect(Math.abs((first.offset ?? 0) - (second.offset ?? 0))).toBe(180);
    const separation = first.distance + second.distance;
    expect(separation - STAR_BOX).toBeGreaterThanOrEqual(STAR_BOX);
  });
});

// --- the flare slot plan (SPEC-0050) ----------------------------------------
// The plan buildFlames turns into flare-sprite images: which declared engine
// point × which aggregated flare entry × which copy (Ship.cpp:182-207). The
// owner's 2026-12-16 ask: the side thrusters go (a kind draws only from
// declared points), the alien effects differ (the engines' own sprites, with
// the node's scale).

// The outfit catalog for a set of data files (the ShipInfo.test.ts idiom).
function flareCatalog(files: string[]): Map<string, ReturnType<typeof parseOutfit>> {
  const catalog = new Map<string, ReturnType<typeof parseOutfit>>();
  for (const file of files) {
    const root = parseData(readFileSync(`endless-sky/data/${file}`, 'utf8'));
    for (const node of root.children) {
      if (node.tokenOr(0) !== 'outfit') continue;
      const outfit = parseOutfit(node);
      if (outfit.name && !catalog.has(outfit.name)) catalog.set(outfit.name, outfit);
    }
  }
  return catalog;
}

function loadFlareShip(file: string, name: string) {
  const root = parseData(readFileSync(`endless-sky/data/${file}`, 'utf8'));
  for (const node of root.children) {
    if (node.tokenOr(0) === 'ship' && node.tokenOr(1) === name) return parseShip(node);
  }
  throw new Error(`ship "${name}" not found in ${file}`);
}

describe('the flare slot plan (SPEC-0050)', () => {
  const human = flareCatalog(['human/outfits.txt', 'human/weapons.txt', 'human/engines.txt', 'human/power.txt']);
  const avgi = flareCatalog([
    'human/outfits.txt', 'human/weapons.txt', 'human/engines.txt', 'human/power.txt',
    'avgi/avgi outfits.txt',
  ]);

  it('the Scout flares its two declared stern engines, no side kind', () => {
    const scout = loadFlareShip('human/ships.txt', 'Scout');
    const installed = resolveOwnedOutfits(scout.outfits, 'Scout', human);
    const lists = aggregateFlareSprites(installed);
    const plan = flareSlotPlan(scout, lists);
    // The hull declares two forward points and no reverse or steering ones:
    // every copy is a forward one, and the side puff the old fallback drew
    // is not in the plan at all (REQ-0050.3).
    expect(scout.enginePoints.length).toBe(2);
    expect(scout.reverseEnginePoints.length).toBe(0);
    expect(scout.steeringEnginePoints.length).toBe(0);
    expect(plan.every(p => p.kind === 'forward')).toBe(true);
    // One merged forward entry (the thrusters' sprite), min(count,3) copies
    // at each point (Ship.cpp:190-196).
    expect(lists.forward.length).toBe(1);
    expect(plan.length).toBe(2 * Math.min(lists.forward[0].count, 3));
    expect(plan.every(p => p.entry === lists.forward[0])).toBe(true);
    // The hull's steering outfit states a steering sprite in the data — with
    // no declared point, none of it reaches the plan.
    expect(lists.steering.length).toBeGreaterThan(0);
  });

  it('Koryfi flares its declared steering points with its engine\'s sprite', () => {
    const koryfi = loadFlareShip('avgi/avgi ships.txt', 'Koryfi');
    const installed = resolveOwnedOutfits(koryfi.outfits, 'Koryfi', avgi);
    const lists = aggregateFlareSprites(installed);
    const plan = flareSlotPlan(koryfi, lists);
    // The Magnetoplasma Drives (×3) state all three kinds; the hull declares
    // forward, reverse AND steering points — the steering copies ride the
    // declared points with the engine's steering sprite (the alien effect).
    expect(lists.forward.length).toBe(1);
    expect(lists.forward[0].sprite).toBe('effect/wanderer flare/tiny');
    expect(lists.steering[0].sprite).toBe('effect/wanderer flare/tiny');
    const steering = plan.filter(p => p.kind === 'steering');
    expect(steering.length).toBe(
      koryfi.steeringEnginePoints.length * Math.min(lists.steering[0].count, 3),
    );
    expect(steering.every(p => p.steeringSide === 'left' || p.steeringSide === 'right')).toBe(true);
    // The forward copies: min(3 engines, 3) at each of the eight points.
    expect(plan.filter(p => p.kind === 'forward').length)
      .toBe(koryfi.enginePoints.length * Math.min(lists.forward[0].count, 3));
  });

  it('parses the flare sprite keys with the node\'s scale', () => {
    const root = parseData(readFileSync('endless-sky/data/avgi/avgi outfits.txt', 'utf8'));
    const node = (name: string) => root.children.find(
      n => n.tokenOr(0) === 'outfit' && n.tokenOr(1) === name)!;
    // The Spark's forward flare scales to 0.75 (avgi outfits.txt:388-390);
    // the Amat Drive's steering flare to 0.5 (:361-363).
    expect(parseOutfit(node('Z-333 "Spark" Fusion Torch')).flareSprites[0])
      .toEqual({ sprite: 'effect/avgi flare/fusion', scaleX: 0.75, scaleY: 0.75 });
    expect(parseOutfit(node('A-3600 "Beam" Amat Drive')).steeringFlareSprites[0])
      .toEqual({ sprite: 'effect/avgi flare/rcs', scaleX: 0.5, scaleY: 0.5 });
    // A human thruster states the bare family — scale 1.
    const humanRoot = parseData(readFileSync('endless-sky/data/human/engines.txt', 'utf8'));
    const thruster = humanRoot.children.find(
      n => n.tokenOr(0) === 'outfit' && n.tokenOr(1) === 'X1700 Ion Thruster')!;
    expect(parseOutfit(thruster).flareSprites[0])
      .toEqual({ sprite: 'effect/ion flare/tiny', scaleX: 1, scaleY: 1 });
  });

  it('merges same-sprite entries summing counts, keeps scales apart', () => {
    const root = parseData(readFileSync('endless-sky/data/human/engines.txt', 'utf8'));
    const thruster = parseOutfit(root.children.find(
      n => n.tokenOr(0) === 'outfit' && n.tokenOr(1) === 'X1700 Ion Thruster')!);
    const one = aggregateFlareSprites([{ outfit: thruster, count: 2 }]);
    expect(one.forward).toHaveLength(1);
    expect(one.forward[0].count).toBe(2);
    const spark = parseOutfit(parseData(readFileSync('endless-sky/data/avgi/avgi outfits.txt', 'utf8'))
      .children.find(n => n.tokenOr(0) === 'outfit' && n.tokenOr(1) === 'Z-333 "Spark" Fusion Torch')!);
    const mixed = aggregateFlareSprites([
      { outfit: thruster, count: 1 },
      { outfit: spark, count: 1 },
    ]);
    // Different families stay separate entries.
    expect(mixed.forward).toHaveLength(2);
  });
});
