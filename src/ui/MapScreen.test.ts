// The star map's mission-pointer geometry and selection (src/ui/MapScreen.ts)
// — the owner-report batch's item 4: the pointers draw as the reference's
// DrawPointer triangles (MapPanel.cpp:204-211 over shaders/pointer.vert), not
// the 3px dots they replaced. The geometry is pure and pinned here against
// the reference's sizes; the chart selection rides the real player (SPEC-0040.4).

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import type { UniverseEntry } from '../data/UniverseData.ts';
import { ConditionsStore } from '../game/ConditionsStore.ts';
import { PlayerInfo } from '../game/PlayerInfo.ts';
import { PilotProfile } from '../game/PilotProfile.ts';
import { StartConditions } from '../game/StartConditions.ts';
import type { MapMissionMarker } from '../game/MissionMap.ts';
import { pointerOffsets, trianglePath, markersToDraw } from './MapScreen.ts';

const STARTS_FILE = 'endless-sky/data/starts.txt';

function freshPilot(): PlayerInfo {
  const root = parseData(readFileSync(STARTS_FILE, 'utf8'));
  const node = root.children.find(n => n.tokens[0] === 'start' && n.tokens[1] === 'default');
  if (!node) throw new Error('default scenario not found');
  const conditions = new ConditionsStore();
  const start = StartConditions.load(node, new ConditionsStore(), conditions);
  start.setState();
  const player = new PlayerInfo();
  player.new(start, new PilotProfile());
  player.setName('Elena', 'Voss');
  player.advanceDate();
  return player;
}

function marker(system: string, overrides: Partial<MapMissionMarker> = {}): MapMissionMarker {
  return {
    system,
    kind: 'destination',
    satisfied: true,
    daysLeft: null,
    name: 'Test',
    angleIndex: 1,
    ...overrides,
  };
}

const dist = (a: { x: number; y: number }): number => Math.hypot(a.x, a.y);
const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-9;

describe('pointerOffsets — the reference DrawPointer geometry (MapPanel.cpp:204-211)', () => {
  it('the first pointer on a system sits at 30° (the post-increment index)', () => {
    const shape = pointerOffsets(1, false);
    // The tip sits 6px from the system center on the -angle side (the
    // shader's offset -6): at 30°, the tip is (-6cos30, -6sin30).
    const rad = (30 * Math.PI) / 180;
    expect(near(shape.color.tip.x, -6 * Math.cos(rad))).toBe(true);
    expect(near(shape.color.tip.y, -6 * Math.sin(rad))).toBe(true);
    expect(near(dist(shape.color.tip), 6)).toBe(true);
  });

  it('the color pointer: width 8, height 15, offset -6 (tip 6px, base 21px)', () => {
    const shape = pointerOffsets(2, false);
    expect(near(dist(shape.color.tip), 6)).toBe(true);
    // Both base corners sit 6+15 = 21px out, 4px either side of the axis
    // (the width 8's half).
    expect(near(dist(shape.color.baseA), Math.hypot(21, 4))).toBe(true);
    expect(near(dist(shape.color.baseB), Math.hypot(21, 4))).toBe(true);
    // The base corners are 8px apart (the width), perpendicular to the axis.
    const dx = shape.color.baseA.x - shape.color.baseB.x;
    const dy = shape.color.baseA.y - shape.color.baseB.y;
    expect(near(Math.hypot(dx, dy), 8)).toBe(true);
    // The base midpoint sits on the -angle axis at 21px.
    const mid = {
      x: (shape.color.baseA.x + shape.color.baseB.x) / 2,
      y: (shape.color.baseA.y + shape.color.baseB.y) / 2,
    };
    expect(near(dist(mid), 21)).toBe(true);
  });

  it('the satisfied pointer draws bigger: width 9, height 17 (:211)', () => {
    const shape = pointerOffsets(1, true);
    expect(near(dist(shape.color.tip), 6)).toBe(true);
    expect(near(dist(shape.color.baseA), Math.hypot(23, 4.5))).toBe(true);
    const dx = shape.color.baseA.x - shape.color.baseB.x;
    const dy = shape.color.baseA.y - shape.color.baseB.y;
    expect(near(Math.hypot(dx, dy), 9)).toBe(true);
  });

  it('the black backing sits a size larger under the color pointer (:209)', () => {
    const plain = pointerOffsets(1, false);
    // Backing: width 14 (half 7), height 19, offset -4 — tip 4px, base 23px.
    expect(near(dist(plain.backing.tip), 4)).toBe(true);
    expect(near(dist(plain.backing.baseA), Math.hypot(23, 7))).toBe(true);
    // The backing's base reaches past the color pointer's base (23 > 21),
    // so the black edge reads around the colored triangle.
    expect(dist(plain.backing.baseA)).toBeGreaterThan(dist(plain.color.baseA));
    const bigger = pointerOffsets(1, true);
    expect(near(dist(bigger.backing.tip), 4)).toBe(true);
    expect(near(dist(bigger.backing.baseA), Math.hypot(25, 7.5))).toBe(true);
    expect(dist(bigger.backing.baseA)).toBeGreaterThan(dist(bigger.color.baseA));
  });

  it('each pointer index rotates the fan by another 30°', () => {
    const first = pointerOffsets(1, false);
    const second = pointerOffsets(2, false);
    const angleOf = (tip: { x: number; y: number }): number =>
      Math.atan2(-tip.y, -tip.x);
    const delta = angleOf(second.color.tip) - angleOf(first.color.tip);
    expect(near((delta * 180) / Math.PI, 30)).toBe(true);
  });
});

describe('trianglePath — the SVG placement', () => {
  it('places the triangle at the system center, one decimal, closed', () => {
    const shape = pointerOffsets(1, false);
    const path = trianglePath({ x: 100, y: 50 }, shape.color);
    expect(path.startsWith('M ')).toBe(true);
    expect(path.endsWith(' Z')).toBe(true);
    // The tip's placement: center + offset.
    expect(path).toContain(`M ${(100 + shape.color.tip.x).toFixed(1)},${(50 + shape.color.tip.y).toFixed(1)}`);
    expect(path.split(' L ')).toHaveLength(3);
  });
});

describe('markersToDraw — the chart selection (SPEC-0040.4)', () => {
  const universe = new Map<string, UniverseEntry>([
    ['Rutilicus', { name: 'Rutilicus', pos: { x: 0, y: 0 }, links: [], government: '', trade: [] }],
    ['Uncharted System Beyond', { name: 'Uncharted System Beyond', pos: { x: 10, y: 10 }, links: [], government: '', trade: [] }],
  ]);

  it('keeps a marker on a charted system the pilot has never seen', () => {
    const player = freshPilot();
    // The fresh pilot stands in the start system (Rutilicus); the marker's
    // system is off the pilot's chart — the selection reads the chart, not
    // the pilot's knowledge (DrawMissions carries no seen check,
    // MapPanel.cpp:1713-1788).
    const home = player.systemName;
    expect(home).toBeTruthy();
    expect(player.hasSeen('Uncharted System Beyond')).toBe(false);
    const kept = markersToDraw(universe, [marker(home), marker('Uncharted System Beyond')]);
    expect(kept).toHaveLength(2);
    expect(kept.map(m => m.system)).toEqual([home, 'Uncharted System Beyond']);
  });

  it('drops a marker on a system off the chart — no position to draw at', () => {
    const kept = markersToDraw(universe, [marker('Off The Chart')]);
    expect(kept).toHaveLength(0);
  });
});