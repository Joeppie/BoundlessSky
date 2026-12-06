// The harvest chain — what a mining laser hit on a minable produces, and how
// the flotsam it drops is collected. The reference path:
//
//   - Weapon.cpp:333-337 parses the weapon's "minable damage"; Mining Laser
//     carries 1.9 and "prospecting" 1 (data/human/weapons.txt:383-405).
//   - DamageProfile.cpp:117-121: a minable's hull damage is the weapon's
//     MINABLE damage (minables have no shields — shieldFraction 0 — and the
//     default protection 1, Entity.cpp:536, so the hit lands whole at
//     scaling 1 for a direct hit, the same simplification the ship path here
//     makes). Minable.cpp:322-326 (DoTakeDamage) accumulates the weapon's
//     prospecting on the instance.
//   - Minable.cpp:251-283 (Move): hull below 0 destroys the minable — each
//     payload rolls dropRate (default .25, Minable.h:52; boosted by
//     prospecting: dropRate += (1 - dropRate) / (1 + toughness / prospecting)
//     while prospecting > 0 and dropRate < 1), the amount is
//     minDrops + Random::Binomial(maxDrops - minDrops, dropRate), and the
//     amount splits into flotsam boxes of TONS_PER_BOX = 5 (Flotsam.h:83).
//   - Flotsam.cpp:75-95 (Place from a non-ship body): the flotsam starts at
//     the minable's position with the minable's velocity plus a random drift
//     up to .5, and lives Random::Int(3600) + 7200 frames.
//   - Flotsam.cpp:98-118 (Move): position += velocity, velocity *= .999
//     (drag), lifetime--; at zero the box dies ("flotsam death").
//   - Engine.cpp:1845-1914 (Advance): the flotsam moves after the ships, new
//     boxes are spliced on WITHOUT moving this step, and collection runs
//     after the collision pass.
//   - Engine.cpp:2683-2758 (DoCollection): a ship within a radius-5 circle
//     of the flotsam (its collision mask swept against the circle) that
//     CanPickUp (Ship.cpp:4424-4431: not the source, and the hold's free
//     space covers one unit's size — Outfit::Mass, Flotsam::UnitSize
//     :180-183) collects it: TransferTo (:196-212) adds what fits (the
//     hold's clamp, CargoHold.cpp:523-537) and stabilizes the box's velocity
//     in proportion to the amount moved.
//
// This build's reductions (documented):
//   - The pickup bound is circular: the reference sweeps the ship's sprite
//     mask against the radius-5 circle; this build's collision model is the
//     SHIP_RADIUS circle (FlightScreen.ts), so the bound is the sum of the
//     ship radius, the box's world radius and the reference's 5.
//   - The box's spin/frame-rate and the "flotsam death" visual are view
//     fodder the module does not carry; the sprite choice lives in the view
//     (the outfit's "flotsam sprite", Flotsam.cpp:88-93).
//
// Traffic harvesting (wave 2, item 3): the traffic ships' side of the loop is
// implemented — a mining-personality ship mines a minable with its own
// weapons (the same drop chain above), and a harvests-personality ship chases
// the flotsam and collects it into ITS OWN hold (the TrafficHold below — the
// reference's CargoHold at traffic scale: AI.cpp:1057-1098's gates read
// Cargo().Free(), Ship.cpp:4424-4431 CanPickUp reads the hold's free space).
// The chase itself (AI::DoHarvesting, AI.cpp:3368-3429) lives in
// src/game/Traffic.ts; what the traffic hold does NOT get is the loop's
// last stage: the reference's traffic ships keep their ore when they fill up
// and simply roam until they land — and a landed non-special ship ceases to
// exist (Ship.cpp:5427-5430, :5442-5456), ore and all. There is no
// landing-to-sell flow for traffic ships in the reference, so none is built
// here (the expressible half ends at the hold).
//
// PlayerInfo::Harvest's harvested-record (PlayerInfo.cpp:3655-3659) IS kept
// now (src/game/PlayerInfo.ts): the (system, outfit) pairs the reference
// records when one of the player's ships collects minable-tagged flotsam
// (Engine.cpp:2775-2780) and persists ("harvested" block, PlayerInfo.cpp:
// 5330-5349). Its readers in the reference — the map outfitter panel's
// known-minable catalog (MapOutfitterPanel.cpp:131-132, :306-311) and the
// HasMapped/Map minable gates (PlayerInfo.cpp:3200-3231, reached from the
// "map" GameAction, GameAction.cpp:43-48) — are surfaces this build does not
// carry, so the record has no reader here (documented, not faked).

import { randomBinomial, randomInt } from './Random';
import type { MinableInfo, MinablePayload } from '../data/MinablesData';

// The reference's Flotsam::TONS_PER_BOX (Flotsam.h:83): one box carries up
// to 5 outfits (tons, for the mass-1 minerals).
export const FLOTSAM_TONS_PER_BOX = 5;

// One placed minable's runtime state — the reference's Minable instance's
// damageable parts (Minable.h's levels.hull + the prospecting accumulator,
// Minable.cpp:322-326).
export interface MinableInstance {
  // The minable's name as the system file lists it (harvesting.txt's key).
  type: string;
  x: number;
  y: number;
  // The current hull (double — the reference's levels.hull).
  hull: number;
  // The accumulated prospecting from the hits so far.
  prospecting: number;
  // True once the hull went below 0 (Minable.cpp:251): the instance is out
  // of the field and its payload has dropped.
  depleted: boolean;
}

// Create the placed minables' states — the reference's placement init
// (Minable.cpp:225-229): the hull attribute (default 1000 when unset) plus
// Random::Real() × the random hull. Positions come from the scene's
// placements (the belt ellipse the scene builder already computed).
export function createMinableStates(
  placements: { type: string; x: number; y: number }[],
  defs: Map<string, MinableInfo>,
  rand: () => number,
): MinableInstance[] {
  return placements.map((placement) => {
    const def = defs.get(placement.type);
    const hull = (def?.hull || 1000) + rand() * (def?.randomHull ?? 0);
    return {
      type: placement.type,
      x: placement.x,
      y: placement.y,
      hull,
      prospecting: 0,
      depleted: false,
    };
  });
}

// Apply one weapon hit's mining damage — returns true when the hull went
// below 0 (the destruction check Minable::Move runs, Minable.cpp:251). The
// prospecting accumulates first (DoTakeDamage's order, Minable.cpp:322-326),
// so the destroying hit's prospecting feeds its own drop rolls.
export function applyMinableHit(
  instance: MinableInstance,
  minableDamage: number,
  prospecting: number,
): boolean {
  if (instance.depleted) return false;
  instance.prospecting += prospecting;
  instance.hull -= minableDamage;
  if (instance.hull < 0) {
    instance.depleted = true;
    return true;
  }
  return false;
}

// Roll a destroyed minable's payload drops — Minable::Move's drop loop
// (Minable.cpp:265-283), box-split at TONS_PER_BOX. Returns one entry per
// payload's total drop (the caller box-splits when placing flotsam); the
// binomial is Random::Binomial (Random.cpp:112-119).
export function rollPayloadDrops(
  payloads: MinablePayload[],
  prospecting: number,
  rand: () => number,
): { outfit: string; count: number }[] {
  const drops: { outfit: string; count: number }[] = [];
  for (const payload of payloads) {
    let dropRate = payload.dropRate;
    // Special weapons increase the drop rate through prospecting
    // (Minable.cpp:268-271).
    if (prospecting > 0 && dropRate < 1)
      dropRate += (1 - dropRate) / (1 + payload.toughness / prospecting);
    if (dropRate <= 0) continue;
    const amount = payload.minDrops + randomBinomial(rand, payload.maxDrops - payload.minDrops, dropRate);
    if (amount > 0) drops.push({ outfit: payload.outfit, count: amount });
  }
  return drops;
}

// One drifting flotsam box — the reference's Flotsam (Flotsam.h), reduced to
// what the drift and the collection read.
export interface FlotsamItem {
  // The harvested outfit the box carries (the payload's outfit name).
  outfit: string;
  // The outfits left in the box (<= TONS_PER_BOX at spawn).
  count: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  // Frames of life left (Flotsam.cpp:36-37: Random::Int(3600) + 7200).
  lifetime: number;
  // True on the step the box spawned: the reference splices new boxes on
  // without moving them (Engine.cpp:1880-1884), so a fresh box drifts only
  // from the next step.
  fresh: boolean;
  dead: boolean;
}

// Spawn the flotsam a destroyed minable drops — the drop loop's box-split
// (Minable.cpp:275-281: `for( ; amount > 0; amount -= TONS_PER_BOX)` with
// min(amount, TONS_PER_BOX) per box) over Place(Body)'s placement
// (Flotsam.cpp:75-86: the source's position and velocity plus a random
// drift of up to maxVelocity .5). The minable's own velocity carries in.
export function spawnFlotsam(
  drops: { outfit: string; count: number }[],
  x: number,
  y: number,
  vx: number,
  vy: number,
  rand: () => number,
): FlotsamItem[] {
  const items: FlotsamItem[] = [];
  for (const drop of drops) {
    let amount = drop.count;
    for (; amount > 0; amount -= FLOTSAM_TONS_PER_BOX) {
      // Place(Body, maxVelocity = .5): a random unit direction scaled by
      // .5 × Random::Real(), added to the source's velocity.
      const angle = rand() * Math.PI * 2;
      const speed = 0.5 * rand();
      items.push({
        outfit: drop.outfit,
        count: Math.min(amount, FLOTSAM_TONS_PER_BOX),
        x,
        y,
        vx: vx + Math.cos(angle) * speed,
        vy: vy + Math.sin(angle) * speed,
        lifetime: randomInt(rand, 3600) + 7200,
        fresh: true,
        dead: false,
      });
    }
  }
  return items;
}

// One step of drift — Flotsam::Move (Flotsam.cpp:98-118): position +=
// velocity, velocity *= drag (.999, Flotsam.h:66), lifetime--; a box whose
// lifetime reached zero dies (its "flotsam death" puff is view fodder).
// Fresh boxes do not move this step (the spawn-step exemption above).
const FLOTSAM_DRAG = 0.999;

export function stepFlotsam(items: FlotsamItem[]): void {
  for (const item of items) {
    if (item.dead) continue;
    if (item.fresh) {
      item.fresh = false;
      continue;
    }
    item.x += item.vx;
    item.y += item.vy;
    item.vx *= FLOTSAM_DRAG;
    item.vy *= FLOTSAM_DRAG;
    item.lifetime -= 1;
    if (item.lifetime <= 0) item.dead = true;
  }
}

// The reference's collection circle (Engine.cpp:2689): a ship collects a box
// when its collision mask is swept against a radius-5 circle at the flotsam's
// position.
export const FLOTSAM_PICKUP_MARGIN = 5;

// The pickup bound — this build's circular stand-in for the reference's
// sprite-mask sweep (Engine.cpp:2683-2758): the sum of the ship's radius, the
// box's world radius and the reference's 5-unit collection circle. The view
// supplies the two radii (the sprite dimensions — FlightScreen's collision
// circles); the bound is the circular center-to-center distance within which a
// collector picks the box up.
export function flotsamPickupRadius(shipRadius: number, boxRadius: number): number {
  return shipRadius + boxRadius + FLOTSAM_PICKUP_MARGIN;
}

// Whether a collector can take the box at all — Ship::CanPickUp's cargo half
// (Ship.cpp:4430: cargo.Free() >= flotsam.UnitSize(); the source and
// government halves have no counterpart here — the boxes spawn from the
// system's rocks, not from a ship).
export function canPickUp(freeSpace: number, unitSize: number): boolean {
  return freeSpace >= unitSize;
}

// Transfer one box into a collector's hold — Flotsam::TransferTo
// (Flotsam.cpp:196-212): the hold's Add reports what fit (its capacity
// clamp, CargoHold.cpp:523-537), the box's velocity stabilizes in proportion
// to the amount moved toward the collector's, and an emptied box is removed.
// Returns the amount transferred.
export function transferFlotsam(
  item: FlotsamItem,
  add: (outfit: string, count: number) => number,
  collectorVx: number,
  collectorVy: number,
): number {
  const amount = add(item.outfit, item.count);
  if (item.count > 0) {
    const proportion = amount / item.count;
    item.vx += (collectorVx - item.vx) * proportion;
    item.vy += (collectorVy - item.vy) * proportion;
  }
  item.count -= amount;
  if (item.count <= 0) item.dead = true;
  return amount;
}

// --- the traffic ship's hold (wave 2, item 3) --------------------------------

// A traffic ship's cargo hold — the reference's CargoHold at traffic scale.
// Every traffic ship carries one (the reference's ships all have a CargoHold;
// the mining gates read its free space, AI.cpp:1069 Cargo().Free() >= 5, and
// Ship.cpp:4424-4431 CanPickUp reads it per flotsam unit). The reduction:
// the reference's hold also carries mission cargo and commodities; a traffic
// ship's hold only ever holds what it harvests.
export interface TrafficHold {
  // outfit name → units held.
  cargo: Map<string, number>;
  // Tons occupied (Σ units × the outfit's mass — the reference's CargoHold
  // tracks used tonnage, CargoHold.cpp's Add/Free).
  used: number;
  // The hull's cargo space in tons (the aggregated "cargo space" attribute —
  // CargoHold::SetSize(cache.cargoSpace), Ship.cpp:4145-4147).
  capacity: number;
}

export function createTrafficHold(capacity: number): TrafficHold {
  return { cargo: new Map(), used: 0, capacity };
}

// The reference's CargoHold::Free() (CargoHold.cpp:175-178): the capacity
// minus the tonnage occupied. The mining gate reads it against 5 (AI.cpp:
// 1069); CanPickUp reads it against one unit's size (Ship.cpp:4430).
export function trafficHoldFree(hold: TrafficHold): number {
  return hold.capacity - hold.used;
}

// Add units to the hold — the reference's CargoHold::Add(const Outfit*,
// amount) clamp (CargoHold.cpp:523-537): with a positive mass the amount is
// capped at the integer-truncated free tonnage over the mass; a mass-0 outfit
// is unclamped. Returns how many units fit (what went in).
export function trafficHoldAdd(
  hold: TrafficHold,
  outfit: string,
  count: number,
  mass: number,
): number {
  let amount = count;
  if (mass > 0)
    amount = Math.max(0, Math.min(count, Math.trunc(trafficHoldFree(hold) / mass)));
  hold.cargo.set(outfit, (hold.cargo.get(outfit) ?? 0) + amount);
  hold.used += amount * mass;
  return amount;
}