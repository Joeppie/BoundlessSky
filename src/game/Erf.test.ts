// The erf / price-formula validation — the reference's price is
// base + static_cast<int>(-100. * erf(supply / 20000)) (System.cpp:1305-1308,
// LIMIT = 20000 at :47), and JavaScript has no erf. The tables below are
// g++-computed (<cmath>'s erf, %.17g) — the harness that produced them:
//
//   g++ -O2 ref.cpp && ./ref > ref.txt
//
// (scratch under /tmp/opencode, deleted after the run — the values are
// pinned here so the test stays hermetic). The grid covers the price
// formula's argument range (supply/LIMIT for supply in [-100000, 100000]
// plus the underflow extreme) and BOTH sides of the implementation's
// branch split (the Taylor series below 1.5, the continued fraction at and
// above it). The price table pins the truncating int cast: static_cast<int>
// TRUNCATES toward zero (Math.trunc mirrors it) — the sampled supplies
// straddle the boundaries where -100·erf crosses an integer.

import { describe, expect, it } from 'vitest';
import { erf, tradePrice, PRICE_LIMIT } from './Erf';

// [x, g++ erf(x)] — g++ <cmath>, %.17g.
const ERF_TABLE: [number, number][] = [
  [-30, -1],
  [-27, -1],
  [-26, -1],
  [-20, -1],
  [-10, -1],
  [-6, -1],
  [-5, -0.99999999999846256],
  [-4, -0.99999998458274209],
  [-3, -0.99997790950300136],
  [-2.5, -0.99959304798255499],
  [-2, -0.99532226501895271],
  [-1.51, -0.96727674812871167],
  [-1.5, -0.96610514647531076],
  [-1.49, -0.96489786484320417],
  [-1.4, -0.95228511976264885],
  [-1.39, -0.95067329580509652],
  [-1, -0.84270079294971489],
  [-0.5, -0.52049987781304652],
  [-0.01, -0.011283415555849618],
  [0, 0],
  [0.01, 0.011283415555849618],
  [0.5, 0.52049987781304652],
  [1, 0.84270079294971489],
  [1.39, 0.95067329580509652],
  [1.4, 0.95228511976264885],
  [1.49, 0.96489786484320417],
  [1.5, 0.96610514647531076],
  [1.51, 0.96727674812871167],
  [2, 0.99532226501895271],
  [2.5, 0.99959304798255499],
  [3, 0.99997790950300136],
  [4, 0.99999998458274209],
  [5, 0.99999999999846256],
  [6, 1],
  [10, 1],
  [20, 1],
  [26, 1],
  [27, 1],
  [30, 1],
];

// [supply, price@base 100, price@base 231, price@base 1241] — the reference's
// exact computation (base + (int)(-100. * erf(supply/20000))), g++-computed.
// The bases are real trade lines from "1 Axis" (map systems.txt:117-126:
// Food 231, Heavy Metals 1241) plus the commodity range ends (commodities.txt:
// Food's low 100).
const PRICE_TABLE: [number, number, number, number][] = [
  [-100000.0, 199, 330, 1340],
  [-60000.0, 199, 330, 1340],
  [-50000.0, 199, 330, 1340],
  [-40000.0, 199, 330, 1340],
  [-30000.0, 196, 327, 1337],
  [-20000.0, 184, 315, 1325],
  [-19999.999, 184, 315, 1325],
  [-15000.0, 171, 302, 1312],
  [-10000.0, 152, 283, 1293],
  [-5000.0, 127, 258, 1268],
  [-4386.0, 124, 255, 1265],
  [-2000.0, 111, 242, 1252],
  [-1000.0, 105, 236, 1246],
  [-987.654, 105, 236, 1246],
  [-500.0, 102, 233, 1243],
  [-100.0, 100, 231, 1241],
  [-10.0, 100, 231, 1241],
  [-1.0, 100, 231, 1241],
  [-0.5, 100, 231, 1241],
  [0.0, 100, 231, 1241],
  [0.5, 100, 231, 1241],
  [1.0, 100, 231, 1241],
  [10.0, 100, 231, 1241],
  [100.0, 100, 231, 1241],
  [123.456, 100, 231, 1241],
  [500.0, 98, 229, 1239],
  [1000.0, 95, 226, 1236],
  [2000.0, 89, 220, 1230],
  [4385.9995, 76, 207, 1217],
  [4386.0, 76, 207, 1217],
  [5000.0, 73, 204, 1214],
  [10000.0, 48, 179, 1189],
  [15000.0, 29, 160, 1170],
  [19999.999, 16, 147, 1157],
  [20000.0, 16, 147, 1157],
  [20000.001, 16, 147, 1157],
  [30000.0, 4, 135, 1145],
  [40000.0, 1, 132, 1142],
  [50000.0, 1, 132, 1142],
  [60000.0, 1, 132, 1142],
  [100000.0, 1, 132, 1142],
];

describe('erf against g++ <cmath>', () => {
  it('matches to double precision across the grid (both branches)', () => {
    // The series/CF split is at |x| = 1.5; the grid straddles it (1.49/1.5/
    // 1.51) and runs to the underflow extreme. 1e-13 is far below anything
    // the truncating int cast can see; the measured error is ~1 ulp.
    for (const [x, reference] of ERF_TABLE) {
      expect(Math.abs(erf(x) - reference), `erf(${x})`).toBeLessThan(1e-13);
    }
  });

  it('is odd and hits the anchor values', () => {
    expect(erf(0)).toBe(0);
    for (const [x, reference] of ERF_TABLE)
      expect(erf(-x), `erf(-${x})`).toBeCloseTo(-reference, 13);
    // erf(1) = 0.8427007929497149 (the standard anchor).
    expect(erf(1)).toBeCloseTo(0.84270079294971489, 15);
  });
});

describe('the price formula (System.cpp:1305-1308)', () => {
  it('reproduces the g++ prices exactly at the sampled supplies', () => {
    for (const [supply, p100, p231, p1241] of PRICE_TABLE) {
      expect(tradePrice(100, supply), `price@100 supply=${supply}`).toBe(p100);
      expect(tradePrice(231, supply), `price@231 supply=${supply}`).toBe(p231);
      expect(tradePrice(1241, supply), `price@1241 supply=${supply}`).toBe(p1241);
    }
  });

  it('reads the reference\'s LIMIT and truncates toward zero', () => {
    expect(PRICE_LIMIT).toBe(20000);
    // supply = 0 → erf 0 → the base itself.
    expect(tradePrice(231, 0)).toBe(231);
    // The truncation direction: a positive product (-100·erf for negative
    // supply) truncates down, a negative one up — both toward zero. The
    // sampled -20000 supply lands -100·erf(−1) = +84.27… → +84 (base+84),
    // while +20000 lands -84.27… → -84 (base−84): the same magnitude, the
    // truncation never rounding away from zero.
    expect(tradePrice(100, -20000)).toBe(184);
    expect(tradePrice(100, 20000)).toBe(16);
  });
});