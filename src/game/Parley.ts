// The boarding parley — the tribute demand (issue #31 / SPEC-0020): when
// boarding initiates against an enemy target, the player demands tribute,
// and the target either acquiesces (a lone ship) or refuses (allies alive
// and well in the system).
//
// The reference has no ransom/parley mechanic: boarding an enemy is the
// siphon/plunder and the combat outside Ship::Board (Ship.cpp:2465-2507),
// and hailing an enemy is a hail (HailPanel.cpp:56-140). This is the
// owner's Pirates!-flavoured original feature (issue #31: "Design from
// scratch; record it in the spec"). What the reference does carry is the
// framing this port reads:
//   - AI.cpp:5195-5227 (AI::UpdateStrengths) — the reference's own ally
//     reading: strengths tally per system (`GetSystem() == playerSystem`),
//     and an "able" ship is one that is not disabled (nor overheated/
//     ionized/needs-energy — no model for those here). The ally scan reads
//     the same shape: alive, not disabled, in-system.
//   - Politics.cpp:77-103 (IsEnemy) — the hostility question; the ally scan
//     complements it with the attitude matrix's positive entries (IsEnemy
//     reads the negatives).
//   - Ship.cpp:1612-1615, :1065-1074 (Ship::Cost) — the tribute base; this
//     port's TrafficShip.cost carries the same aggregate.
//   - CargoHold.cpp:431-476, :523-537 (Transfer/Add's capacity clamp) — the
//     goods landing clamps to the player's free space the same way (the
//     view runs it through PlayerInfo.addHarvestedOutfit, the flotsam
//     pickup's path).
//
// Labeled reductions (SPEC-0020's Deviations):
//   - "Allies on the map" reduces to the current system's traffic — the
//     reference's own strength tally is per-system.
//   - Neutral bystanders (no positive attitude either way) are not allies:
//     the reference's broader "enemy of my enemy" ally reading
//     (AI.cpp:5216-5224) is not carried — it would make almost every
//     system carry the target's allies, against the owner's "a lone
//     disabled ship acquiesces".
//   - The crew arm reports a count (the hull's required crew) but lands
//     nowhere: this build models no crew (docs/LIMITS.md).
//   - The goods arm's empty-hold fallback: a traffic ship's hold only ever
//     carries harvested flotsam (TrafficHold's reduction, src/game/
//     Harvest.ts), so an empty hold is common; the arm pays the credits
//     amount instead of reporting nothing.

import type { Politics } from './Politics';
import type { Rand } from './Phrase';

// The tribute kinds the demand can resolve to (issue #31: "a random be paid
// in either credits, or crew handed over, or goods given to us").
export type TributeKind = 'credits' | 'crew' | 'goods';

// --- the ally-presence assessment (REQ-0020.3) -----------------------------

// What the ally scan reads off a candidate ship: the flight view's
// TrafficShip satisfies this structurally.
export interface ParleyAllyCandidate {
  government: string;
  dead: boolean;
  disabled: boolean;
}

// Whether the target has allies alive and well in the system (REQ-0020.3):
// an ally is another in-system traffic ship that is alive (not dead), well
// (not disabled — the reference's able-ship gate, AI.cpp:5204), and flies
// for the target's government or for a government holding a positive
// attitude toward the target's government (or the reverse — the attitude
// matrix's friend signal; IsEnemy reads its negatives, Politics.cpp:100-
// 102). A lone target (no ally) acquiesces; a target with allies refuses
// (REQ-0020.4, the owner's rule from issue #31).
//
// A null politics reads the same-government arm only (the fleet tick has
// not resolved — unreachable together with a rendered parley, the enemy
// board gate itself reads politics).
export function alliesPresent(
  target: { government: string },
  candidates: readonly ParleyAllyCandidate[],
  politics: Politics | null,
): boolean {
  for (const candidate of candidates) {
    if (candidate.dead || candidate.disabled) continue;
    if (candidate.government === target.government) return true;
    if (!politics) continue;
    if (politics.attitudeToward(target.government, candidate.government) > 0) return true;
    if (politics.attitudeToward(candidate.government, target.government) > 0) return true;
  }
  return false;
}

// --- the demand's randomisation (REQ-0020.5) --------------------------------

// The reputation multiplier: the player's reputation with the target's
// government — the closer to zero, the fuller the payment; floored at one
// half at reputation −100 and below. A parley target is always an enemy
// (reputation < 0 — the enemy board gate reads Politics::IsEnemy), so the
// multiplier reads its hostile band; the clamps keep the formula defined
// for any reputation. The band and the floor are conservative picks,
// flagged for the owner (SPEC-0020's Deviations).
export const TRIBUTE_REP_DIVISOR = 200;
export const TRIBUTE_REP_FLOOR = 0.5;

export function reputationMultiplier(reputation: number): number {
  return Math.min(1, Math.max(TRIBUTE_REP_FLOOR, 1 + reputation / TRIBUTE_REP_DIVISOR));
}

// The tribute amount: the target's cost (Ship::Cost's aggregate — the
// TrafficShip.cost) times a random band times the reputation multiplier,
// rounded. The band (5-15% of the ship's value) is a conservative pick,
// flagged for the owner; no NPC credit model exists — the tribute
// materialises the way the reference's mission payments do.
export const TRIBUTE_BAND_MIN = 0.05;
export const TRIBUTE_BAND_MAX = 0.15;

export function tributeAmount(rand: Rand, cost: number, reputation: number): number {
  const band = TRIBUTE_BAND_MIN + (TRIBUTE_BAND_MAX - TRIBUTE_BAND_MIN) * rand();
  return Math.round(cost * band * reputationMultiplier(reputation));
}

// The kind roll: uniform among the three — the issue's "a random be paid
// in either credits, or crew handed over, or goods given to us". The
// reputation weighting lands on the amount, not the mix (flagged for the
// owner — SPEC-0020's Deviations).
export function tributeKind(rand: Rand): TributeKind {
  const roll = rand();
  return roll < 1 / 3 ? 'credits' : roll < 2 / 3 ? 'crew' : 'goods';
}

// --- the resolution (REQ-0020.3-5, REQ-0020.8) -----------------------------

// The resolved demand: the kind and the credit amount (the goods arm's
// fallback amount when the target's hold is empty), plus the crew count
// for the crew arm (the hull's required crew — reported, not landed: this
// build models no crew, SPEC-0020's Deviations).
export interface ParleyDemand {
  kind: TributeKind;
  amount: number;
  crewCount: number;
}

export type ParleyResolution =
  | { resolved: 'refused'; demand: null }
  | { resolved: 'acquiesced'; demand: ParleyDemand };

// The parley's resolution (REQ-0020.3-5): refusal when allies are alive
// and well present; otherwise acquiescence with the randomised tribute.
// The rand reads in order — the kind roll first, then the amount roll (the
// tests pin the sequence). The goods arm's empty-hold fallback (REQ-0020.7)
// resolves here: the effective kind becomes credits when the target's hold
// is empty.
export interface ResolveParleyInput {
  alliesPresent: boolean;
  // The target's hold carries nothing (its only contents are harvested
  // flotsam — TrafficHold's reduction).
  holdEmpty: boolean;
  rand: Rand;
  cost: number;
  reputation: number;
  crewCount: number;
}

export function resolveParley(input: ResolveParleyInput): ParleyResolution {
  if (input.alliesPresent) return { resolved: 'refused', demand: null };
  let kind = tributeKind(input.rand);
  if (kind === 'goods' && input.holdEmpty) kind = 'credits';
  return {
    resolved: 'acquiesced',
    demand: {
      kind,
      amount: tributeAmount(input.rand, input.cost, input.reputation),
      crewCount: input.crewCount,
    },
  };
}