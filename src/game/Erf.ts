// The error function — the reference's price formula reads erf from <cmath>
// (System.cpp:1307: price = base + static_cast<int>(-100. * erf(supply /
// LIMIT))), and JavaScript has no erf. This module implements it to double
// precision as a hybrid:
//
//   - |x| < 1.5: the Taylor series  erf(x) = (2/√π) Σ (-1)^n x^(2n+1) /
//     (n! (2n+1)). At |x| = 1.5 the largest term is ~0.76 against a result
//     of ~0.97 — no cancellation, and the terms fall below 1e-17 within
//     ~20 iterations.
//   - |x| >= 1.5: erfc via the classic continued fraction (Lentz's method)
//       erfc(x) = e^{-x²}/√π · 1/(x + (1/2)/(x + 1/(x + (3/2)/(x + ...))))
//     with numerators a_n = n/2 and partial denominators b_n = x, then
//     erf(x) = 1 - erfc(x) for x > 0 (erf is odd: erf(-x) = -erf(x)).
//     For x > ~26.6 e^{-x²} underflows to 0 — erfc reads 0 and erf reads 1,
//     which is the double-precision truth (erf(6) already rounds to 1).
//
// Validation (Erf.test.ts): the series/CF split is checked against g++-
// computed erf values at the sampled supply points the price formula reads,
// and the price itself is compared as the truncated integer the reference
// computes. Precision target: |erf error| < 1e-13 everywhere (the CF
// converges to the iteration cap well before that at x = 1.5+).

const SQRT_PI = Math.sqrt(Math.PI);
const TWO_OVER_SQRT_PI = 2 / SQRT_PI;

// The Taylor series branch — see the header note. Iterates until the added
// term is below the result's own scale (a fixed cap of 60 iterations is the
// backstop; at |x| < 1.5 the terms are far below 1e-17 well before it).
function erfSeries(x: number): number {
  const x2 = x * x;
  let term = x; // (-1)^n x^(2n+1) / n! at n = 0.
  let sum = term;
  for (let n = 1; n < 60; ++n) {
    term *= -x2 / n;
    const add = term / (2 * n + 1);
    sum += add;
    if (Math.abs(add) <= Math.abs(sum) * 1e-18) break;
  }
  return TWO_OVER_SQRT_PI * sum;
}

// The continued-fraction branch: erfc(x) for x >= 1.5 via Lentz's method on
//   f = x + (1/2)/(x + 1/(x + (3/2)/(x + 2/(x + ...)))),   erfc = e^{-x²}/(√π f).
// b_0 = x, b_n = x (n >= 1), a_n = n/2.
function erfc(x: number): number {
  const tiny = Number.MIN_VALUE;
  let f = x;
  if (Math.abs(f) < tiny) f = tiny;
  let c = f;
  let d = 0;
  for (let n = 1; n <= 1000; ++n) {
    const a = n / 2;
    let denominator = x + a * d;
    if (Math.abs(denominator) < tiny) denominator = tiny;
    d = 1 / denominator;
    let numerator = x + a / c;
    if (Math.abs(numerator) < tiny) numerator = tiny;
    c = numerator;
    const delta = c * d;
    f *= delta;
    if (Math.abs(delta - 1) < 1e-17) break;
  }
  return (Math.exp(-x * x) / SQRT_PI) * (1 / f);
}

// erf(x) — the error function, to double precision (see the header note).
export function erf(x: number): number {
  if (!Number.isFinite(x) || x === 0) return x === 0 ? 0 : x; // ±Inf keeps ±Inf/NaN semantics loosely; callers never pass them.
  if (x < 0) return -erf(-x);
  if (x < 1.5) return erfSeries(x);
  return 1 - erfc(x);
}

// The reference's live price (System.cpp:1305-1308 + :47 LIMIT):
//   price = base + static_cast<int>(-100. * erf(supply / LIMIT))
// static_cast<int> TRUNCATES toward zero — Math.trunc mirrors it (a negative
// product truncates up, a positive one down, both toward zero).
export const PRICE_LIMIT = 20000;

export function tradePrice(base: number, supply: number): number {
  return base + Math.trunc(-100 * erf(supply / PRICE_LIMIT));
}