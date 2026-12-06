// The universe economy — GameData::StepEconomy's three phases (GameData.cpp:
// 422-457), the deferred-purchase record (GameData.cpp:461-466) and the
// snapshot round-trip, against the reference's math and the real map
// systems.txt trade lines.
//
// The daily drift is Random::Normal() × 2000 (System.cpp:1107) — the tests
// inject a uniform generator that makes the Box-Muller draw land on ~0
// (u2 = 1/4 → cos(π/2) ≈ 6e-17), so the phase arithmetic is exact to well
// below a ton; the distribution itself is checked in Random.test.ts.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import type { DataNode } from '../data/DataNode.ts';
import { Economy } from './Economy.ts';
import { tradePrice } from './Erf.ts';
import type { UniverseEntry } from '../data/UniverseData.ts';
import type { Commodity } from '../data/CommoditiesData.ts';

// u1 = 1/4, u2 = 1/4: Box-Muller's cos(2π × 1/4) = cos(π/2) ≈ 6.1e-17 —
// the drift term lands at ~2e-13 tons, zero for every assertion here.
const ZERO_DRIFT = () => 0.25;

const RANGED: Commodity[] = [
  { name: 'Food', special: false, low: 100, high: 600 },
  { name: 'Heavy Metals', special: false, low: 610, high: 1310 },
  { name: 'Garbage', special: true, low: 0, high: 0 },
];

function entry(name: string, links: string[], trade: [string, number][]): UniverseEntry {
  return {
    name,
    pos: { x: 0, y: 0 },
    links,
    government: '',
    trade: trade.map(([commodity, base]) => ({ commodity, base })),
  };
}

describe('the daily supply economy (GameData::StepEconomy)', () => {
  it('exports, drifts and redistributes across a linked pair', () => {
    // A (Food base 231, supply 1000) ↔ B (Food base 100, supply 500).
    const universe = new Map<string, UniverseEntry>([
      ['A', entry('A', ['B'], [['Food', 231]])],
      ['B', entry('B', ['A'], [['Food', 100]])],
    ]);
    const economy = new Economy(RANGED, universe);
    economy.setSupply('A', 'Food', 1000);
    economy.setSupply('B', 'Food', 500);

    economy.step(ZERO_DRIFT);

    // Phase 2 (System.cpp:1105-1107): exports = .10 × supply; supply =
    // supply × .89 (+ ~0 drift). Phase 3 (GameData.cpp:439-456): each system
    // adds the neighbor's exports / the neighbor's link count.
    expect(economy.exports('A', 'Food')).toBeCloseTo(100, 6);
    expect(economy.exports('B', 'Food')).toBeCloseTo(50, 6);
    // A: 1000 × .89 = 890, + B's exports 50/1 → 940.
    expect(economy.supply('A', 'Food')).toBeCloseTo(940, 6);
    // B: 500 × .89 = 445, + A's exports 100/1 → 545.
    expect(economy.supply('B', 'Food')).toBeCloseTo(545, 6);
    // The prices follow the supplies (System.cpp:1305-1308).
    expect(economy.trade('A', 'Food')).toBe(tradePrice(231, economy.supply('A', 'Food')));
    expect(economy.trade('B', 'Food')).toBe(tradePrice(100, economy.supply('B', 'Food')));
  });

  it('a deferred sale raises the supply at the next step', () => {
    const universe = new Map<string, UniverseEntry>([
      ['A', entry('A', ['B'], [['Food', 231]])],
      ['B', entry('B', ['A'], [['Food', 100]])],
    ]);
    const economy = new Economy(RANGED, universe);
    economy.setSupply('A', 'Food', 1000);
    economy.setSupply('B', 'Food', 500);

    // The trading panel's sale: the signed (negative) amount is recorded
    // (TradingPanel.cpp:339 → GameData.cpp:461-466).
    economy.addPurchase('A', 'Food', -100);
    expect(economy.pendingPurchases()).toEqual([['A', 'Food', -100]]);

    economy.step(ZERO_DRIFT);

    // Phase 1: A's supply = 1000 - (-100) = 1100. Phase 2: exports = 110,
    // supply = 1100 × .89 = 979. Phase 3: + B's exports 50 → 1029. B:
    // 500 × .89 = 445 + A's 110 → 555.
    expect(economy.supply('A', 'Food')).toBeCloseTo(1029, 6);
    expect(economy.supply('B', 'Food')).toBeCloseTo(555, 6);
    // The purchase has applied — the record is empty.
    expect(economy.pendingPurchases()).toEqual([]);
  });

  it('a deferred BUY records nothing (AddPurchase ignores non-negative tons)', () => {
    const universe = new Map<string, UniverseEntry>([
      ['A', entry('A', [], [['Food', 231]])],
    ]);
    const economy = new Economy(RANGED, universe);
    economy.setSupply('A', 'Food', 1000);
    economy.addPurchase('A', 'Food', 100);
    expect(economy.pendingPurchases()).toEqual([]);
    economy.step(ZERO_DRIFT);
    // Only the drift: 1000 × .89.
    expect(economy.supply('A', 'Food')).toBeCloseTo(890, 6);
  });

  it('a purchase for a system that does not trade the commodity is a no-op', () => {
    const universe = new Map<string, UniverseEntry>([
      ['A', entry('A', [], [['Food', 231]])],
      ['B', entry('B', [], [])],
    ]);
    const economy = new Economy(RANGED, universe);
    expect(economy.hasTrade('B')).toBe(false);
    expect(economy.trade('B', 'Food')).toBe(0);
    economy.setSupply('B', 'Food', 500); // System::SetSupply's miss path.
    expect(economy.supply('B', 'Food')).toBe(0);
    economy.addPurchase('B', 'Food', -100);
    economy.step(ZERO_DRIFT);
    expect(economy.supply('B', 'Food')).toBe(0);
  });

  it('a system without links redistributes nothing', () => {
    const universe = new Map<string, UniverseEntry>([
      ['A', entry('A', [], [['Food', 231]])],
    ]);
    const economy = new Economy(RANGED, universe);
    economy.setSupply('A', 'Food', 1000);
    economy.step(ZERO_DRIFT);
    expect(economy.supply('A', 'Food')).toBeCloseTo(890, 6);
  });

  it('the redistribution scale is the neighbor\'s link count', () => {
    // A ↔ B ↔ C: A takes B's exports / B's 2 links; B takes A's / 1 + C's / 1.
    const universe = new Map<string, UniverseEntry>([
      ['A', entry('A', ['B'], [['Food', 231]])],
      ['B', entry('B', ['A', 'C'], [['Food', 231]])],
      ['C', entry('C', ['B'], [['Food', 231]])],
    ]);
    const economy = new Economy(RANGED, universe);
    economy.setSupply('A', 'Food', 1000);
    economy.setSupply('B', 'Food', 0);
    economy.setSupply('C', 'Food', 0);
    economy.step(ZERO_DRIFT);
    // Phase 2: A exports 100 (supply 890); B exports 0; C exports 0.
    // Phase 3: A += B.exports/2 = 0 → 890. B += A.exports/1 + C.exports/1
    // = 100 → 100. C += B.exports/1 = 0 → 0.
    expect(economy.supply('A', 'Food')).toBeCloseTo(890, 6);
    expect(economy.supply('B', 'Food')).toBeCloseTo(100, 6);
    expect(economy.supply('C', 'Food')).toBeCloseTo(0, 6);
  });

  it('steps the real "1 Axis" system with its real neighbors', () => {
    // 1 Axis (map systems.txt:99-126) and its four links — the economy
    // state built from the real trade lines.
    const root = parseData(readFileSync('endless-sky/data/map systems.txt', 'utf8'));
    const wanted = new Set(['1 Axis', '3 Axis', '4 Spring Rising', '4 Winter Rising', 'Sol Kimek']);
    const universe = new Map<string, UniverseEntry>();
    for (const node of root.children) {
      if (node.tokenOr(0) !== 'system' || !wanted.has(node.tokenOr(1))) continue;
      const name = node.tokenOr(1);
      const links: string[] = [];
      const trade: [string, number][] = [];
      for (const child of node.children) {
        if (child.tokenOr(0) === 'link') links.push(child.tokenOr(1));
        else if (child.tokenOr(0) === 'trade' && child.getSize() >= 3)
          trade.push([child.tokenOr(1), child.value(2)]);
      }
      universe.set(name, entry(name, links, trade));
    }
    const economy = new Economy(RANGED, universe);
    expect(economy.hasTrade('1 Axis')).toBe(true);
    expect(economy.trade('1 Axis', 'Food')).toBe(231); // supply 0 → the base.
    economy.setSupply('1 Axis', 'Food', 2000);
    economy.step(ZERO_DRIFT);
    // 1 Axis: 2000 × .89 = 1780 + Σ neighbors' Food exports / their link
    // counts (the neighbors start at supply 0 — their exports are ~0).
    expect(economy.supply('1 Axis', 'Food')).toBeCloseTo(1780, 6);
    // 3 Axis receives 1 Axis's exports (200) over 1 Axis's 4 links = 50;
    // its other in-universe neighbor (4 Winter Rising) exports ~0. (The
    // links to systems outside this test's universe scale 0 and drop out —
    // a test artifact; the reference loads every system.)
    expect(economy.supply('3 Axis', 'Food')).toBeCloseTo(50, 6);
    // 4 Spring Rising: 1 Axis's exports / 4 = 50 (its other links export 0).
    expect(economy.supply('4 Spring Rising', 'Food')).toBeCloseTo(50, 6);
  });
});

describe('the economy snapshot (the save\'s economy blocks)', () => {
  it('round-trips the supplies (truncated ints) and the pending purchases', () => {
    const universe = new Map<string, UniverseEntry>([
      ['A', entry('A', ['B'], [['Food', 231], ['Metal', 520]])],
      ['B', entry('B', ['A'], [['Food', 100]])],
    ]);
    const economy = new Economy(RANGED, universe);
    economy.setSupply('A', 'Food', 1234.75);
    economy.setSupply('A', 'Metal', -50.25);
    economy.addPurchase('A', 'Food', -30);

    const snapshot = economy.snapshot();
    // The reference's save cast: static_cast<int> truncates toward zero
    // (GameData.cpp:413).
    expect(snapshot.supplies).toEqual([
      ['A', [['Food', 1234], ['Metal', -50]]],
      ['B', [['Food', 0]]],
    ]);
    expect(snapshot.purchases).toEqual([['A', 'Food', -30]]);

    const restored = new Economy(RANGED, universe);
    restored.applySnapshot(snapshot);
    expect(restored.supply('A', 'Food')).toBe(1234);
    expect(restored.supply('A', 'Metal')).toBe(-50);
    expect(restored.trade('A', 'Food')).toBe(tradePrice(231, 1234));
    expect(restored.pendingPurchases()).toEqual([['A', 'Food', -30]]);
  });
});