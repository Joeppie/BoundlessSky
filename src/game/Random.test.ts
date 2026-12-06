// The random primitives the economy and the harvest chain read — the
// reference's Random::Normal (Random.cpp:124-129) and Random::Binomial
// (Random.cpp:112-119) sampled as the exact distributions they stand for
// (src/game/Random.ts's header notes). The checks are distributional: a
// seeded generator, the sample moments against the distribution's own.

import { describe, expect, it } from 'vitest';
import { randomInt, randomNormal, randomBinomial, polya } from './Random';

// A seeded LCG — the codebase's deterministic-generator pattern (the
// JobBoard tests carry the same shape).
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

describe('randomNormal (Random::Normal, Random.cpp:124-129)', () => {
  it('draws N(mean, sigma) — the moments over 20000 samples', () => {
    const rand = seeded(42);
    const n = 20000;
    let sum = 0;
    let sumSq = 0;
    for (let i = 0; i < n; i += 1) {
      const z = randomNormal(rand, 5, 2);
      sum += z;
      sumSq += z * z;
    }
    const mean = sum / n;
    const variance = sumSq / n - mean * mean;
    // N(5, 2): mean 5 ± the standard error (2/sqrt(n) ≈ 0.014 — three
    // standard errors), variance 4 ± a comparable band.
    expect(Math.abs(mean - 5)).toBeLessThan(0.15);
    expect(variance).toBeGreaterThan(3.7);
    expect(variance).toBeLessThan(4.3);
  });

  it('the defaults are mean 0 / sigma 1 (Random.h:47)', () => {
    const rand = seeded(7);
    let sum = 0;
    let sumSq = 0;
    const n = 20000;
    for (let i = 0; i < n; i += 1) {
      const z = randomNormal(rand);
      sum += z;
      sumSq += z * z;
    }
    expect(Math.abs(sum / n)).toBeLessThan(0.05);
    expect(sumSq / n).toBeGreaterThan(0.9);
    expect(sumSq / n).toBeLessThan(1.1);
  });
});

describe('randomBinomial (Random::Binomial, Random.cpp:112-119)', () => {
  it('the minable drop shape: t=49, p=0.25 draws a mean of 12.25', () => {
    // A silicon payload's shape (harvesting.txt: payload "Silicon" 1 50,
    // drop rate .25 — Minable.cpp:275 draws Binomial(49, .25)).
    const rand = seeded(99);
    let sum = 0;
    const n = 4000;
    for (let i = 0; i < n; i += 1) sum += randomBinomial(rand, 49, 0.25);
    expect(sum / n).toBeCloseTo(12.25, 0);
  });

  it('the degenerate draws', () => {
    const rand = seeded(1);
    expect(randomBinomial(rand, 0, 0.5)).toBe(0);
    expect(randomBinomial(rand, 10, 0)).toBe(0);
    expect(randomBinomial(rand, 10, 1)).toBe(10);
    // A certain success is every trial.
    let all = true;
    for (let i = 0; i < 50; i += 1)
      if (randomBinomial(rand, 7, 1) !== 7) all = false;
    expect(all).toBe(true);
  });

  it('the bounds hold: 0 <= draw <= trials', () => {
    const rand = seeded(5);
    for (let i = 0; i < 2000; i += 1) {
      const draw = randomBinomial(rand, 32, 0.4);
      expect(draw).toBeGreaterThanOrEqual(0);
      expect(draw).toBeLessThanOrEqual(32);
    }
  });
});

describe('the job-board primitives stay green', () => {
  it('randomInt and polya keep their documented shapes', () => {
    const rand = seeded(3);
    for (let i = 0; i < 500; i += 1) {
      const roll = randomInt(rand, 100);
      expect(roll).toBeGreaterThanOrEqual(0);
      expect(roll).toBeLessThan(100);
    }
    // Polya(8, .2): mean 8(.8)/(.2) = 32 (Random.ts's header note).
    const p = seeded(11);
    let sum = 0;
    const n = 3000;
    for (let i = 0; i < n; i += 1) sum += polya(p, 8, 0.2);
    expect(sum / n).toBeCloseTo(32, 0);
  });
});