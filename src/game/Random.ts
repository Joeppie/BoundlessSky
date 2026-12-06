// The reference's random-number primitives (endless-sky/source/Random.cpp),
// the ones the job-board and economy mechanics read:
//   - Random::Int(upper_bound) (Random.cpp:77-84): a uniform integer in
//     [0, upper_bound). The reference computes (x * upper_bound) >> 32 from
//     a uniform 32-bit x; this build's established pattern is the same
//     range from the injected generator: Math.floor(rand() * n) (the
//     citation MissionTimer.ts carries, :194-196).
//   - Random::Polya(k, p) (Random.cpp:100-108): std::
//     negative_binomial_distribution<uint32_t>(k, p) — the number of
//     failures before the k-th success when each trial succeeds with
//     probability p. The mean is k(1-p)/p (the comment at Random.cpp:98-99
//     says k/(1-p), which does not match the standard distribution the code
//     constructs; the code is the spec — verified against the standard's
//     moments: k=8, p=.2 samples at mean 32.0 = 8(.8)/(.2)). Sampled as the
//     sum of k independent geometrics, each floor(log(U)/log(1-p)) with
//     U ~ U(0,1) — the exact inverse-transform of the geometric, so the sum
//     is exactly negative binomial. p >= 1 degenerates to 0 (a certain
//     success means no failures); the reference's callers gate the call on
//     a nonzero probability (Mission.cpp:1611, 1621), so p <= 0 never
//     reaches the sampler here either.

// A uniform integer in [0, n), mirroring Random::Int(n).
export function randomInt(rand: () => number, n: number): number {
  if (n <= 0) return 0;
  return Math.floor(rand() * n);
}

// The number of failures before k successes, each trial succeeding with
// probability p — Random::Polya's distribution (see the header note).
export function polya(rand: () => number, k: number, p: number): number {
  if (k <= 0 || p <= 0) return 0;
  if (p >= 1) return 0;
  const logOneMinusP = Math.log(1 - p);
  let failures = 0;
  for (let i = 0; i < k; i += 1) {
    // U in (0, 1]: log(U) is finite and negative; U exactly 0 would give
    // -Infinity, which floors to 0 failures anyway — the same draw the
    // geometric makes.
    const u = rand() || Number.MIN_VALUE;
    failures += Math.floor(Math.log(u) / logOneMinusP);
  }
  return failures;
}

// A normally distributed draw — the reference's Random::Normal (Random.cpp:
// 124-129): sigma × std::normal_distribution<double>() + mean, the defaults
// mean 0 / sigma 1 (Random.h:47). std::normal_distribution's uniform-to-
// normal transform is implementation-defined; this uses the Box-Muller
// transform (the standard one): z = sqrt(-2 ln U1) × cos(2π U2), with the
// sine partner drawn and discarded (a stateless cache would change how many
// uniforms a draw consumes — the injected generator's sequence is part of
// this codebase's determinism contract). The distribution is exact either
// way: the economy's daily supply drift (System.cpp:1107) reads only its
// shape, N(0, 1) × 2000.
export function randomNormal(rand: () => number, mean = 0, sigma = 1): number {
  const u1 = rand() || Number.MIN_VALUE; // (0, 1]: ln is finite.
  const u2 = rand();
  const radius = Math.sqrt(-2 * Math.log(u1));
  return sigma * (radius * Math.cos(2 * Math.PI * u2)) + mean;
}

// A binomial draw — the reference's Random::Binomial (Random.cpp:112-119):
// std::binomial_distribution<uint32_t>(t, p), the number of successes in t
// independent trials each succeeding with probability p. Sampled as the sum
// of t Bernoulli draws — exactly the distribution the standard defines (the
// counts here are small: a minable payload's maxDrops − minDrops runs to a
// few dozen, Minable.cpp:275).
export function randomBinomial(rand: () => number, trials: number, p: number): number {
  if (trials <= 0 || p <= 0) return 0;
  if (p >= 1) return trials;
  let successes = 0;
  for (let i = 0; i < trials; i += 1)
    if (rand() < p) successes += 1;
  return successes;
}