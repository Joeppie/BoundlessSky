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
import {
  pointerOffsets, trianglePath, markersToDraw,
  searchIndex, findMapTarget, systemDetailRows,
} from './MapScreen.ts';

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

// The Find facility and the service listing (SPEC-0049 — MapPanel::Find,
// MapPanel.cpp:1075-1116, and the MapPlanetCard reads). The matching is the
// reference's Format::Search (text/Format.cpp:1019-1026): case-insensitive
// substring, the first hit's index.
describe('findMapTarget — the reference MapPanel::Find', () => {
  function entry(name: string, planetNames: string[] = []): UniverseEntry {
    return { name, pos: { x: 0, y: 0 }, links: [], government: '', trade: [], planetNames };
  }
  const universe = new Map<string, UniverseEntry>([
    ['Rutilicus', entry('Rutilicus', ['New Boston'])],
    ['Arcturus', entry('Arcturus', ['New Greenland'])],
    ['Menkent', entry('Menkent', ['New Austria'])],
  ]);
  const charted = ['Rutilicus', 'Arcturus', 'Menkent'];

  it('matches a system name, case-insensitively (REQ-0049.1)', () => {
    expect(findMapTarget('arcturus', charted, universe)).toEqual({
      system: 'Arcturus', planet: null, index: 0,
    });
    // A mid-name match: "util" starts at index 1 of "Rutilicus".
    expect(findMapTarget('util', charted, universe)).toEqual({
      system: 'Rutilicus', planet: null, index: 1,
    });
  });

  it('matches a planet name and selects its system (REQ-0049.1)', () => {
    expect(findMapTarget('new boston', charted, universe)).toEqual({
      system: 'Rutilicus', planet: 'New Boston', index: 0,
    });
    // "austria" starts at index 4 of "New Austria".
    expect(findMapTarget('austria', charted, universe)).toEqual({
      system: 'Menkent', planet: 'New Austria', index: 4,
    });
  });

  it('the smallest match index wins across systems and planets (REQ-0049.1)', () => {
    // "new" is a prefix of all three planets (index 0 each) — the
    // alphabetically first planet name wins at once (the reference iterates
    // GameData::Planets() alphabetically, :1094).
    const match = findMapTarget('new', charted, universe);
    expect(match).toEqual({ system: 'Menkent', planet: 'New Austria', index: 0 });
    // A system at an equal index beats a planet (a planet only wins on a
    // strictly smaller index — the reference's `index < bestIndex`).
    const tie = new Map<string, UniverseEntry>([
      ['Zeta', entry('Zeta', ['Zeta Minus'])],
    ]);
    expect(findMapTarget('eta', ['Zeta'], tie)).toEqual({
      system: 'Zeta', planet: null, index: 1,
    });
  });

  it('a prefix match wins at once — the scan stops (REQ-0049.1)', () => {
    // "del" prefixes the system "Delta" at index 0; the planet "Delta Force"
    // in another system never gets its turn (the reference's `if(!index)`
    // early return, :1088).
    const uni = new Map<string, UniverseEntry>([
      ['Zulu', entry('Zulu', ['Delta Force'])],
      ['Delta', entry('Delta')],
    ]);
    expect(findMapTarget('del', ['Zulu', 'Delta'], uni)).toEqual({
      system: 'Delta', planet: null, index: 0,
    });
  });

  it('an uncharted system is not a candidate — seen or revealed decides (REQ-0049.2)', () => {
    // Offmap carries the only "offmap" match; the charted set excludes it.
    const uni = new Map<string, UniverseEntry>([
      ['Rutilicus', entry('Rutilicus', ['New Boston'])],
      ['Offmap', entry('Offmap', ['Hidden World'])],
    ]);
    expect(findMapTarget('offmap', ['Rutilicus'], uni)).toBeNull();
    // The planet of an uncharted system is not a candidate either.
    expect(findMapTarget('hidden', ['Rutilicus'], uni)).toBeNull();
    // Under the debug reveal the whole universe is charted (chartedSystems
    // with revealAll) — the match then resolves.
    expect(findMapTarget('offmap', ['Rutilicus', 'Offmap'], uni)).toEqual({
      system: 'Offmap', planet: null, index: 0,
    });
  });

  it('no match changes nothing; an empty query matches nothing (REQ-0049.3)', () => {
    expect(findMapTarget('xyzzy', charted, universe)).toBeNull();
    expect(findMapTarget('', charted, universe)).toBeNull();
    expect(findMapTarget('   ', charted, universe)).toBeNull();
  });

  it('searchIndex is the reference Format::Search (REQ-0049.1)', () => {
    expect(searchIndex('Menkent', 'menk')).toBe(0);
    expect(searchIndex('Menkent', 'ENT')).toBe(4);
    expect(searchIndex('Menkent', 'zk')).toBe(-1);
  });
});

describe('systemDetailRows — the planet-service listing (REQ-0049.4)', () => {
  const entry: UniverseEntry = {
    name: 'Rutilicus', pos: { x: 0, y: 0 }, links: [], government: '', trade: [],
    planetNames: ['New Boston', 'Alta Hai', 'Alta Hai'],
  };

  it('lists the system planets once each — the ringworld dedupe', () => {
    // The reference's GeneratePlanetCards skips a planet already shown
    // (MapDetailPanel.cpp:545/:556 — a ringworld's repeated landing points).
    const rows = systemDetailRows(entry, null);
    expect(rows.map(r => r.planet)).toEqual(['New Boston', 'Alta Hai']);
  });

  it('carries the shipyard/outfitter presence from the services index', () => {
    const services = new Map([
      ['New Boston', { hasShipyard: true, hasOutfitter: true }],
      ['Alta Hai', { hasShipyard: false, hasOutfitter: true }],
    ]);
    expect(systemDetailRows(entry, services)).toEqual([
      { planet: 'New Boston', hasShipyard: true, hasOutfitter: true },
      { planet: 'Alta Hai', hasShipyard: false, hasOutfitter: true },
    ]);
  });

  it('an unresolved index (null) or an unknown planet leaves the flags false', () => {
    expect(systemDetailRows(entry, null)[0]).toEqual({
      planet: 'New Boston', hasShipyard: false, hasOutfitter: false,
    });
    const rows = systemDetailRows(entry, new Map());
    expect(rows.every(r => !r.hasShipyard && !r.hasOutfitter)).toBe(true);
  });

  it('a system the index does not carry lists nothing', () => {
    expect(systemDetailRows(undefined, null)).toEqual([]);
  });
});