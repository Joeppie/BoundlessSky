// The boarding parley's pure logic (issue #31 / SPEC-0020): the ally-
// presence assessment, the acquiescence/refusal resolution, the randomised
// tribute kind and the reputation-weighted amount. The view's wiring (the
// surface, the landings on the player) rides e2e/boarding-parley.spec.ts;
// these tests hold the resolution at behavior level, checked against the
// real data the way Hails.test.ts checks the hail — the governments of
// governments.txt and the politics seeded from the real `player
// reputation` values.
//
// The contract these tests hold (the reference citations live in Parley.ts):
//   - the ally scan: alive, not disabled, same government or a positive
//     attitude either way (the attitude matrix's friend signal, complementing
//     IsEnemy's negatives — Politics.cpp:100-102); neutral and hostile
//     bystanders excluded, the reference's per-system able-ship reading
//     (AI.cpp:5195-5227) reduced to not-dead/not-disabled;
//   - the owner's rule from issue #31: a lone target acquiesces, a target
//     with allies alive and well refuses;
//   - the randomisation: the kind uniform among credits/crew/goods, the
//     amount from the target's cost × the 5-15% band × the reputation
//     multiplier (1 at reputation 0, floored at one half at −100).

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import { parseGovernmentNode, type GovernmentInfo } from '../data/GovernmentData.ts';
import { Politics } from './Politics.ts';
import {
  TRIBUTE_BAND_MAX,
  TRIBUTE_BAND_MIN,
  TRIBUTE_REP_DIVISOR,
  TRIBUTE_REP_FLOOR,
  type ParleyAllyCandidate,
  type ParleyResolution,
  type TributeKind,
  alliesPresent,
  reputationMultiplier,
  resolveParley,
  tributeAmount,
  tributeKind,
} from './Parley.ts';

// The three kinds the roll covers (REQ-0020.5's "a random be paid in
// either credits, or crew handed over, or goods given to us").
const KINDS: readonly TributeKind[] = ['credits', 'crew', 'goods'];

// The real governments, once per file run (the Hails.test.ts pattern).
function realGovernments(): Map<string, GovernmentInfo> {
  const root = parseData(readFileSync('endless-sky/data/governments.txt', 'utf8'));
  const governments = new Map<string, GovernmentInfo>();
  for (const node of root.children) {
    if (node.tokenOr(0) !== 'government') continue;
    const gov = parseGovernmentNode(node);
    if (gov.name) governments.set(gov.name, gov);
  }
  return governments;
}

const governments = realGovernments();
const politics = new Politics(governments);

// A candidate ship for the ally scan.
function candidate(
  government: string,
  over: { dead?: boolean; disabled?: boolean } = {},
): ParleyAllyCandidate {
  return { government, dead: over.dead ?? false, disabled: over.disabled ?? false };
}

// A rand reading the given sequence in order (the resolution reads the kind
// roll first, then the amount roll — Parley.ts's header).
function sequence(...values: number[]): () => number {
  let i = 0;
  return () => values[Math.min(i++, values.length - 1)];
}

describe('alliesPresent (the ally scan, REQ-0020.3)', () => {
  const pirate = { government: 'Pirate' };

  it('counts a same-government ship as an ally', () => {
    expect(alliesPresent(pirate, [candidate('Pirate')], politics)).toBe(true);
  });

  it('counts a government the target holds a positive attitude toward', () => {
    // The real data: Pirate's attitude toward Bounty is +1.
    expect(politics.attitudeToward('Pirate', 'Bounty')).toBeGreaterThan(0);
    expect(alliesPresent(pirate, [candidate('Bounty')], politics)).toBe(true);
  });

  it('counts a government holding a positive attitude toward the target — the reverse arm', () => {
    // The real data: Avgi (Twilight Guard) regards Avgi (Consonance) at +1
    // while Consonance's matrix is silent about Twilight Guard (0) — the
    // regard runs one way only (one of the data's 76 asymmetric pairs), and
    // REQ-0020.3's "or the reverse" still counts it: the forward arm cannot
    // see this pair.
    const consonance = { government: 'Avgi (Consonance)' };
    expect(politics.attitudeToward('Avgi (Consonance)', 'Avgi (Twilight Guard)')).toBe(0);
    expect(politics.attitudeToward('Avgi (Twilight Guard)', 'Avgi (Consonance)')).toBeGreaterThan(0);
    expect(alliesPresent(consonance, [candidate('Avgi (Twilight Guard)')], politics)).toBe(true);
  });

  it('excludes hostile bystanders — the attitude is negative either way', () => {
    // The real data: Pirate → Author −.01, Author → Pirate −.2; Pirate →
    // Merchant −.1, Merchant → Pirate −.2. Neither holds a positive
    // attitude, so neither counts (the reference's IsEnemy reads these
    // negatives — Politics.cpp:100-102).
    expect(alliesPresent(pirate, [candidate('Author')], politics)).toBe(false);
    expect(alliesPresent(pirate, [candidate('Merchant')], politics)).toBe(false);
  });

  it('excludes a neutral bystander — the attitude is zero, not merely negative', () => {
    // The real data: Pirate's matrix carries no entry for Alpha and Alpha
    // carries no matrix — both directions read 0. "Positive" reads strict
    // (> 0): the bystander holds no regard either way, so it is no ally
    // (the test above exercises the negative; this pins the zero).
    expect(politics.attitudeToward('Pirate', 'Alpha')).toBe(0);
    expect(politics.attitudeToward('Alpha', 'Pirate')).toBe(0);
    expect(alliesPresent(pirate, [candidate('Alpha')], politics)).toBe(false);
  });

  it('excludes ships that are dead or disabled — "alive and well"', () => {
    // The reference's able-ship gate (AI.cpp:5204): a disabled ship is not
    // "alive and well"; a dead one is gone.
    expect(alliesPresent(pirate, [candidate('Pirate', { disabled: true })], politics)).toBe(false);
    expect(alliesPresent(pirate, [candidate('Pirate', { dead: true })], politics)).toBe(false);
    // One healthy ship among the wrecks still counts.
    expect(
      alliesPresent(pirate, [candidate('Pirate', { disabled: true }), candidate('Pirate')], politics),
    ).toBe(true);
  });

  it('reads no allies in an empty system, and falls back to the same government without politics', () => {
    expect(alliesPresent(pirate, [], politics)).toBe(false);
    // A null politics (the fleet tick unresolved) reads the same-government
    // arm only.
    expect(alliesPresent(pirate, [candidate('Pirate')], null)).toBe(true);
    expect(alliesPresent(pirate, [candidate('Bounty')], null)).toBe(false);
  });
});

describe('reputationMultiplier (REQ-0020.5)', () => {
  it('reads 1 at reputation 0 and falls with hostility', () => {
    expect(reputationMultiplier(0)).toBe(1);
    // The real enemy band: Pirate sits at −10, the hive governments at
    // −1000.
    expect(reputationMultiplier(-10)).toBeCloseTo(1 - 10 / TRIBUTE_REP_DIVISOR, 10);
  });

  it('floors at one half at −100 and below, and clamps above zero', () => {
    expect(reputationMultiplier(-100)).toBe(TRIBUTE_REP_FLOOR);
    expect(reputationMultiplier(-1000)).toBe(TRIBUTE_REP_FLOOR);
    expect(reputationMultiplier(10)).toBe(1);
  });
});

describe('tributeAmount (REQ-0020.5)', () => {
  it('reads the cost × the band × the multiplier, rounded', () => {
    // rand 0.5 → the band's midpoint: 0.05 + 0.10 × 0.5 = 0.10.
    expect(tributeAmount(sequence(0.5), 1_000_000, 0)).toBe(100_000);
    // The Pirate reputation (−10): the multiplier 0.95.
    expect(tributeAmount(sequence(0.5), 1_000_000, -10)).toBe(95_000);
    // The −1000 band: the floored multiplier 0.5.
    expect(tributeAmount(sequence(0.5), 1_000_000, -1000)).toBe(50_000);
  });

  it('stays inside the band', () => {
    const cost = 2_200_000; // the data's median traffic hull cost
    const min = Math.round(cost * TRIBUTE_BAND_MIN * TRIBUTE_REP_FLOOR);
    const max = Math.round(cost * TRIBUTE_BAND_MAX * 1);
    for (const roll of [0, 0.25, 0.5, 0.75, 1]) {
      const amount = tributeAmount(sequence(roll), cost, -1000);
      expect(amount).toBeGreaterThanOrEqual(min);
      expect(amount).toBeLessThanOrEqual(max);
    }
  });
});

describe('tributeKind (REQ-0020.5)', () => {
  it('rolls uniform among the three kinds', () => {
    expect(tributeKind(sequence(0))).toBe('credits');
    expect(tributeKind(sequence(0.34))).toBe('crew');
    expect(tributeKind(sequence(0.66))).toBe('crew');
    expect(tributeKind(sequence(0.67))).toBe('goods');
    expect(tributeKind(sequence(0.99))).toBe('goods');
  });

  it('pins the boundaries at exactly one third and two thirds', () => {
    // The roll reads strict (<): a roll of exactly 1/3 leaves the credits
    // band and lands 'crew'; exactly 2/3 lands 'goods' — the boundary
    // belongs to the upper band.
    expect(tributeKind(sequence(1 / 3))).toBe('crew');
    expect(tributeKind(sequence(2 / 3))).toBe('goods');
  });

  it('covers all three kinds across the band', () => {
    // The roll walks [0, 1): every kind appears, and nothing outside the
    // three does (the band's thirds are the kind's bands).
    const seen = new Set<TributeKind>();
    for (let i = 0; i < 300; i += 1) seen.add(tributeKind(sequence(i / 300)));
    for (const kind of KINDS) expect(seen.has(kind)).toBe(true);
    expect(seen.size).toBe(KINDS.length);
  });
});

describe('resolveParley (the owner\'s rule, REQ-0020.3-5)', () => {
  const base = {
    holdEmpty: false,
    cost: 1_000_000,
    reputation: -10,
    crewCount: 2,
  };

  it('refuses a target with allies alive and well — no tribute, no rolls', () => {
    const rand = sequence(0.1);
    // The resolution's shape: refusal carries no demand (ParleyResolution).
    const resolution: ParleyResolution = resolveParley({ ...base, alliesPresent: true, rand });
    expect(resolution.resolved).toBe('refused');
    expect(resolution.demand).toBeNull();
  });

  it('acquiesces a lone target with the randomised kind and amount', () => {
    // rand 0.1 → credits; the band 0.05 + 0.10 × 0.1 = 0.06; the Pirate
    // reputation −10 → the multiplier 0.95: 57_000.
    const resolution = resolveParley({ ...base, alliesPresent: false, rand: sequence(0.1, 0.1) });
    expect(resolution.resolved).toBe('acquiesced');
    if (resolution.resolved !== 'acquiesced') return;
    expect(resolution.demand.kind).toBe('credits');
    expect(resolution.demand.amount).toBe(57_000);
    expect(resolution.demand.crewCount).toBe(2);
  });

  it('carries the crew count on the crew arm', () => {
    // rand 0.5 → crew (0.34-0.66 band); the amount roll reads 0.5 → 0.10.
    const resolution = resolveParley({ ...base, alliesPresent: false, rand: sequence(0.5, 0.5) });
    expect(resolution.resolved).toBe('acquiesced');
    if (resolution.resolved !== 'acquiesced') return;
    expect(resolution.demand.kind).toBe('crew');
    expect(resolution.demand.crewCount).toBe(2);
  });

  it('keeps the goods arm when the hold carries something', () => {
    // rand 0.9 → goods; hold not empty → the kind stands.
    const resolution = resolveParley({ ...base, alliesPresent: false, holdEmpty: false, rand: sequence(0.9, 0.5) });
    expect(resolution.resolved).toBe('acquiesced');
    if (resolution.resolved !== 'acquiesced') return;
    expect(resolution.demand.kind).toBe('goods');
  });

  it('falls back to credits when the goods arm meets an empty hold', () => {
    // rand 0.9 → goods; the hold is empty → the effective kind is credits
    // (REQ-0020.7's fallback — the traffic hold only carries flotsam).
    const resolution = resolveParley({ ...base, alliesPresent: false, holdEmpty: true, rand: sequence(0.9, 0.5) });
    expect(resolution.resolved).toBe('acquiesced');
    if (resolution.resolved !== 'acquiesced') return;
    expect(resolution.demand.kind).toBe('credits');
  });

  it('rewrites only the goods kind on an empty hold — a crew roll stands', () => {
    // rand 0.5 → crew; the hold is empty → the fallback rewrites the goods
    // arm alone (REQ-0020.7); the crew kind stands.
    const resolution = resolveParley({ ...base, alliesPresent: false, holdEmpty: true, rand: sequence(0.5, 0.5) });
    expect(resolution.resolved).toBe('acquiesced');
    if (resolution.resolved !== 'acquiesced') return;
    expect(resolution.demand.kind).toBe('crew');
  });
});