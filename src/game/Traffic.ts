// In-system traffic — the reference's fleets (Fleet.h/.cpp, Engine::
// SpawnFleets) flown by the reference's independent-ship AI (AI.cpp:1999+,
// the roam choice at AI.cpp:2102-2186).
//
// Ships arrive three ways, exactly as the reference does:
//   - placed around an inhabited planet when the system is entered (the
//     five-seconds-worth seeding, Engine.cpp:1552-1580);
//   - taking off from an inhabited planet when a fleet event fires
//     (Fleet::Enter's planetary departure);
//   - hyperspace entry from a linked neighbor system when a fleet event fires
//     and the fleet's hulls can reach another system (Fleet::Enter's jump
//     entry) — a flash marks the entry point.
//
// Once in the system a ship picks its next move the reference's way
// (chooseRoam in src/game/Fleets.ts): fly to a planet and land (easing in and
// settling, then removed, as the reference removes a landed ship), work the
// system's departure ring and jump out (the reference's PrepareForHyperspace
// + JUMP + DoHyperspaceLogic entry — slow to the jump speed facing the
// linked system, then the 100-frame acceleration away; a flash marks the
// exit, and this is how the reference's pirates and patrols roam between
// systems, so a ship you lose sight of reappears in a linked system), or
// hold station. "Lingering" personalities stay put for a while first.
//
// Personality wiring beyond the intro scale (wave 4A — src/game/
// Personality.ts is the catalog): a "staying" ship never roams — it holds
// station (StayOrLinger, AI.cpp:373-377, :2100-2104); a fleeing ship (the
// combat AI's retreat decision, AI.cpp:918-957) does not hold station to
// linger (AI.cpp:384); and a mining ship that should flee stops mining
// (AI.cpp:1066's !shouldFlee gate, through miningView.shouldFlee).
//
// Traffic harvesting (wave 2, item 3 — src/game/Harvest.ts header): a ship
// whose fleet personality carries "mining" mines minables the reference's way
// (AI.cpp:1067-1098's gates + AI::DoMining, AI.cpp:3316-3362 — acquire a
// minable within 800 and 45° of the heading, close in, fire), and a "harvests"
// ship chases the flotsam the destroyed minable drops and collects it into
// its own hold (AI::DoHarvesting, AI.cpp:3368-3429). The hold, the mining
// budget and the chase live here; the firing rides the view's traffic weapon
// step (FlightScreen.stepTrafficCombat).
//
// The disabled state (wave 2, item 1): a ship whose hull drops below its
// minimum-hull threshold (Ship::CacheAttributes, Ship.cpp:4660-4677) is
// DISABLED, not destroyed (Ship::IsDisabled, Ship.cpp:2914-2921) — it drifts
// to a stop under drag (Ship::DoMovement, Ship.cpp:5547-5548), can no longer
// act (CannotAct, Ship.cpp:2973-2981) and answers hails from its government's
// disabled pools (Government::GetHail, Government.cpp:709-714). The flight
// view routes the DISABLE event (src/ui/FlightScreen.ts handleWeaponEvents).
//
// Ship given names are the reference's (Fleet.cpp:526-528): each spawned
// ship draws one from its fleet's `names`/`fighters` phrase
// (trafficGivenName below). Formations and cargo are not read (separate
// flight-model work / docs/LIMITS.md).
//
// Movement reuses the same physics and MoveTo steering as the player
// (FlightSim), so traffic obeys normal physics — it steers, accelerates and
// brakes like everything else.

import {
  FlightState,
  ShipPhysics,
  createFlightState,
  angleOf,
  facingUnit,
  makeShipPhysics,
  flyTo,
  speedOf,
  stepFlight,
  stepsToDegrees,
  degreesToSteps,
  prepareForHyperspace,
  isReadyToJump,
  hyperspaceExitPosition,
  hyperspaceExitVelocity,
  HYPERSPACE_ACCEL,
  HYPERSPACE_ENTRY_STEPS,
  HYPERSPACE_EXIT_DISTANCE,
  type JumpContext,
  type PhysicsInputs,
} from './FlightSim';
import { physicsInputs, aggregateShipAttributes, type InstalledOutfit } from './ShipInfo';
import { BAY_CATEGORIES, type Ship } from './Ship';
import type { Outfit } from './Outfit';
import type { FleetDefinition } from '../data/FleetData';
import {
  chooseRoam,
  fleetStrengthCap,
  isLingering,
  lingerSeconds,
  placeIntent,
  raidAttraction,
  rollArrivalFleets,
  rollSeededFleets,
  shouldStay,
  type FleetLinkDir,
  type FleetPlanetInfo,
  type FleetSpawnIntent,
  type FleetWorld,
} from './Fleets';
import type { Politics } from './Politics';
import type { GovernmentInfo } from '../data/GovernmentData';
import type { FleetEvent, SystemRaidFleet } from './System';
import type { PhraseRegistry, Rand } from './Phrase';
import type { TrafficCombatState } from './TrafficCombat';
import { attackMoveInput, facingToward, turnToward } from './TrafficCombat';
import {
  canPickUp,
  createTrafficHold,
  trafficHoldAdd,
  trafficHoldFree,
  transferFlotsam,
  type FlotsamItem,
  type TrafficHold,
} from './Harvest';

// A minable asteroid's current position (miners fly to and fire at these).
// `index` is the scene's asteroid index — the identity the mining target and
// the weapon step's minable hits carry (the view's damageMinable reads it).
export interface TrafficMinable {
  x: number;
  y: number;
  index: number;
}

// Where a ship is and what it is doing.
export type TrafficPhase = 'cruise' | 'landing';

export interface TrafficShip {
  // The hull's model name (as in ships.txt).
  name: string;
  // The ship's given name (the reference's Ship::givenName, Ship.h:740): the
  // fleet's `names`/`fighters` phrase draw at spawn (Fleet.cpp:526-528), or
  // the hull name when the fleet states no phrase or the phrase renders
  // empty — the reference's display falls back to the model name then
  // (Engine.cpp:126-131), folded in here at spawn.
  givenName: string;
  // The reference ship sprite under images/ship/ (content-relative: the dev
  // middleware serves it at /content/, the Pages build at <site>/content/).
  sprite: string;
  // The government the ship flies for (the fleet's).
  government: string;
  // The fleet's personality traits (the movement-relevant ones and the
  // "mining"/"harvests" pair the traffic harvesting gates read —
  // AI.cpp:1057-1098).
  personality: string[];
  // The ship's jump budget: 0 for a hull with no drive, 1 otherwise (no jump
  // fuel is modeled — docs/LIMITS.md).
  jumps: number;
  // The drive reads the departure logic needs (the reference's
  // JumpNavigation, ShipJumpNavigation.cpp:37-38): jumpSpeed = the aggregated
  // "jump speed", scramThreshold = the aggregated "scram drive" — 0 for a
  // hull with no drive.
  jumpSpeed: number;
  scramThreshold: number;
  state: FlightState;
  physics: ShipPhysics;
  // Null while the ship has not chosen yet; a planet to fly to and land on.
  target: FleetPlanetInfo | null;
  // The linked system the ship flies out to and jumps to (its roam choice).
  targetSystem: string | null;
  // Seconds of holding station left (a lingering ship after entry — the
  // reference's StayOrLinger, AI.cpp:384-406); 0 = free to roam. The hover
  // no longer lingers: the reference keeps the hovering ship flying
  // (AI.cpp:2222-2223's clear-and-re-choose cycle).
  linger: number;
  // True while flying to the hover point — the system's first object (the
  // reference's Objects().front(), AI.cpp:2157-2163).
  hover: boolean;
  // 'cruise' flying on a course, 'landing' easing into a planet. Mining is a
  // behavior block, not a phase (a mining ship still "cruises" while it flies
  // to and fires at its asteroid).
  phase: TrafficPhase;
  phaseCount: number;
  phaseTotal: number;
  // The hyperspace counter (the reference's single DoHyperspaceLogic
  // counter, Ship.cpp:5247-5400 — it runs both directions): 0 = not in
  // hyperspace; > 0 counts UP to HYPERSPACE_ENTRY_STEPS while a ship
  // jumping out accelerates away along its facing (HYPER_A per step), then
  // it leaves the system; or counts DOWN from HYPERSPACE_ENTRY_STEPS while
  // a ship entering decelerates (exitingHyperspace). A ship in hyperspace
  // does nothing else (the reference's Update returns early).
  hyperspaceCount: number;
  // True while the counter above counts down: the ship entered this system
  // through hyperspace and is running the exit deceleration (REQ-0011.1,
  // Ship.cpp:5356-5385) instead of the jump-out ramp.
  exitingHyperspace: boolean;
  // The departure charge's per-target latch (SPEC-0033 REQ-0033.4): the
  // target system the loading charge already posted, so a ship sounds it
  // once per jump target, where the loading begins. Null = none yet.
  jumpChargeTarget: string | null;
  // The takeoff ramp (the reference's DoLandingLogic takeoff arm,
  // Ship.cpp:5466-5472): the ship rises from a planet at the landing speed
  // (zoom 0→1) while its position advances at velocity × zoom; 1 = in
  // flight. Nothing else runs while the ramp is going.
  takeoffZoom: number;
  // The hull's "landing speed" attribute (default 0.02 — Ship.cpp:5416):
  // the takeoff ramp's rate (the landing ease above carries its own settle).
  landingSpeed: number;
  // The scene asteroid index the ship is mining (-1 when it holds no
  // asteroid target — AI.cpp:3330-3351's acquire/drop gates).
  mineId: number;
  // Seconds of mining the ship has spent (the npcMaxMiningTime budget,
  // AI.cpp:781/:1071 — Gamerules.h:160 defaults it to 3600 frames = 60 s).
  miningFrames: number;
  // The flotsam box the ship is chasing (AI::DoHarvesting's target —
  // AI.cpp:3368-3429); null while it holds none.
  flotsamTarget: FlotsamItem | null;
  // The ship's hold (src/game/Harvest.ts TrafficHold) — what it harvests.
  hold: TrafficHold;
  // The reference's Ship::IsDisabled boundary values (wave 2, item 1):
  //   - minimumHull: the hull level below which the ship is disabled
  //     (Ship::CacheAttributes, Ship.cpp:4660-4677 — minimumHullFor below);
  //   - disabled: the latch — true once the hull crossed the threshold. A
  //     disabled ship drifts to a stop and cannot act (Ship.cpp:5547-5548,
  //     :2973-2981); hull below zero destroys it instead (Entity.cpp:237-
  //     240), a different event.
  //   - cost: Ship::Cost() (Ship.cpp:1612-1615 — the aggregated attributes'
  //     cost, Ship.cpp:1065-1074: the chassis plus every default outfit's
  //     cost × count) — the combat rating formula reads it
  //     (PlayerInfo.cpp:2894-2901).
  minimumHull: number;
  disabled: boolean;
  // The reference's fleeing flag (Ship::IsFleeing, Ship.cpp:2939-2942),
  // wave 4A: the step the combat AI dropped an enemy target to head for the
  // system exit (AI.cpp:918-957) sets it; the flight view mirrors the AI
  // state's flag here. A fleeing ship does not hold station to linger
  // (StayOrLinger, AI.cpp:384).
  fleeing: boolean;
  cost: number;
  age: number;
  dead: boolean;
  // True for a mission NPC's ship (src/game/NPC.ts, spawned by the flight
  // view): the expiry net below does not cull it — a convoy escort flies
  // for as long as the mission lives, not for MAX_AGE seconds.
  npc: boolean;
  // The combat AI's state for this ship (src/game/TrafficCombat.ts), built by
  // the flight view when it has the weapon specs; null while the ship has no
  // combat state (unarmed hulls never fight).
  combat: TrafficCombatState | null;
  // The formation slot behind the player (ours — the reference's traffic
  // never follows the player, docs/LIMITS.md); null for ordinary traffic.
  // Mission escort NPCs use it too (the reference's escorts follow the
  // flagship — AI.cpp:133, :2267 area).
  follow: { radius: number; lateral: number } | null;
}

// A visual the flight view should draw at a ship's position: the flash of a
// hyperspace entry or exit, the loading charge before a jump-out (SPEC-0033
// REQ-0033.4 — sound only, no flash), a takeoff, or a landing.
export interface TrafficVisual {
  kind: 'warp-in' | 'warp-out' | 'warp-charge' | 'takeoff' | 'land';
  x: number;
  y: number;
}

// The fleet state the traffic tick works against: the system's fleet events,
// the loaded definitions and catalog, the link directions for the facing-
// weighted roam choice, and the raiding-party layer.
export interface TrafficFleetTick {
  events: FleetEvent[];
  defs: Map<string, FleetDefinition>;
  catalog: Map<string, Ship>;
  // The outfit catalog: a hull's thrust and drag live in its default outfits
  // (the engines ships.txt lists), so physics reads them through this catalog
  // exactly like the ship info display does.
  outfitCatalog: Map<string, Outfit>;
  links: FleetLinkDir[];
  minFleetPeriod: number;
  // True once the system-entry seeding has run.
  seeded: boolean;
  // The politics layer and the governments, for the raiding parties and the
  // entry preference. Null until they load — then no raids, friendly entry.
  politics: Politics | null;
  governments: Map<string, GovernmentInfo> | null;
  systemGovernment: string;
  // The player's fleet strength per government, for the arrival roll's
  // anti-mobbing cap (the reference counts the player's non-parked, in-system
  // ships among the strength sums — Engine.cpp:273-277, AI.cpp:5195-5205).
  // Absent headless — then the player's ships do not count toward it.
  playerStrength?: () => Map<string, number>;
  // The phrase registry the traffic ships' given names draw from
  // (Fleet.cpp:526-528). Null until it loads — then ships spawn with the
  // hull name as their given name (the reference's empty-given-name display
  // fallback, Engine.cpp:126-131).
  phrases: PhraseRegistry | null;
  // The raid fleets this system sends (its own lines, else its government's).
  raidFleets: SystemRaidFleet[];
  // The player's fleet attraction to raiding parties (the cargo-space sum of
  // their ships, Ship.cpp:5822-5825).
  playerAttraction: () => number;
  // Called when a raiding party enters, so the flight view can tell the
  // player their fleet drew it in (Engine.cpp:1591-1593).
  onRaid?: (governmentDisplayName: string) => void;
}

export interface TrafficStepContext {
  planets: FleetPlanetInfo[];
  minables: TrafficMinable[];
  center: { x: number; y: number };
  // The soft boundary beyond which a leaving ship is removed (the reference
  // stops drawing ships once they leave the system, Engine.cpp:1698). Kept as
  // the fallback boundary for a ship whose target link vanished; the normal
  // departure is the reference's departure ring + hyperspace entry (below).
  exitRadius: number;
  // The system's hyperspace departure distance (the "departure" line of the
  // system file, System.cpp:442-447 — most systems state 1000): a ship may
  // only jump out from beyond it (Ship.cpp:3113-3118). Absent → 0 (the
  // headless tests' systems state none).
  departureDistance?: number;
  // The hyperspace entry distance from the system centre for a fleet entering
  // from a linked neighbour (SPEC-0011): the base HYPERSPACE_EXIT_DISTANCE
  // (11000) plus the system's extra arrival distance (SPEC-0005's
  // extraHyperArrivalDistance). The entering ship leaves hyperspace at this
  // distance on the neighbour's side, facing the centre, as the reference's
  // DoHyperspaceLogic exit does. Absent (the headless contexts) → the base
  // HYPERSPACE_EXIT_DISTANCE.
  entryDistance?: number;
  // The system's first object — the reference's Objects().front(), the
  // primary star in most shipped systems (AI.cpp:2157-2163's hover target:
  // "go to the star and hover over it rather than drifting far away"). The
  // flight view carries the scene's first star, else its first planet — a
  // handful of shipped systems lead with a brown dwarf or other non-star
  // object, parsed as a planet — at its live position (the stars orbit).
  // Absent (the headless contexts) → the hover falls back to the system
  // centre.
  starPoint?: { x: number; y: number } | null;
  // Null until the fleet data has loaded — then no ships arrive (the sky is
  // empty, never wrong).
  tick: TrafficFleetTick | null;
  // The visuals the step produced, drained by the flight view each frame.
  visuals: TrafficVisual[];
  rand: () => number;
  // The player's pose, for the test swarm's formation slots; null outside the
  // flight view.
  player?: { x: number; y: number; facing: number } | null;
  // The harvest context (wave 2, item 3): the live flotsam boxes, the unit
  // tonnage of a harvested outfit and the pickup bound. Absent headless —
  // then no ship chases flotsam (the reference's traffic always has the
  // flotsam list).
  harvest?: TrafficHarvestContext;
  // The view's combat knowledge the mining gates read (AI.cpp:1067-1073):
  // whether the hull carries weapon mounts (IsArmed) and whether the ship
  // holds a combat target (the gate's !target). Absent headless — then no
  // ship mines.
  miningView?: {
    armed: (ship: TrafficShip) => boolean;
    engaged: (ship: TrafficShip) => boolean;
    // The retreat gate (AI.cpp:1066's !shouldFlee, wave 4A): the ship's raw
    // ShouldFlee reads (AI.cpp:350-370) — a badly damaged mining ship stops
    // to run even before it holds a target. Absent headless — then only the
    // engaged gate reads.
    shouldFlee?: (ship: TrafficShip) => boolean;
  };
}

// What the traffic harvest chase reads (src/game/Harvest.ts header): the
// flotsam list, the unit tonnage lookup and the pickup bound the view's
// collection pass uses (flotsamPickupRadius).
export interface TrafficHarvestContext {
  flotsam: readonly FlotsamItem[];
  unitSizeOf: (outfit: string) => number;
  pickupRadius: number;
}

const STEP_SECONDS = 1 / 60;
// A safety net, not a reference behavior: the reference's ships leave by
// landing or jumping, never by expiring. This catches a ship that gets stuck.
const MAX_AGE = 240;
// Seconds a landed ship takes to settle into the planet (removed after) —
// the follower's settle; the ordinary traffic's is the unhurried window.
export const LAND_SECONDS = 1.2;
// The settle's per-step ease toward the planet centre.
const LAND_EASE = 0.06;
// The unhurried traffic pacing (SPEC-0038 — the owner's 2026-12-13 ask:
// traffic "should not be in a hurry to get to their destination as quickly
// as possible unless they are your followers"). Ordinary traffic — ships
// without the follow field — cruises at a fraction of top speed and settles
// over a longer, slower landing; the follower's flight keeps the rush. The
// reference's traffic never follows the player (docs/LIMITS.md), so the
// split is ours — recorded in the spec's Deviations.
export const TRAFFIC_CRUISE_FRACTION = 0.45;
export const LAND_SECONDS_UNHURRIED = 3.6;
const LAND_EASE_UNHURRIED = 0.03;

// --- the traffic mining gates (AI.cpp:1067-1098, AI::DoMining :3316-3362) ---
// The mining gate's free-cargo bound: Cargo().Free() >= 5 (AI.cpp:1069).
export const MINING_FREE_CARGO = 5;
// The acquire window: a minable within 800 and within ~45° of the heading
// (offset.Unit().Dot(facing.Unit()) > .7, AI.cpp:3336-3340).
export const MINING_ACQUIRE_RANGE = 800;
export const MINING_ACQUIRE_CONE_DOT = 0.7;
// A target further than 1600 is dropped (AI.cpp:3349-3351).
export const MINING_DROP_RANGE = 1600;
// The concurrent-miner cap: maxMinerCount = minables.empty() ? 0 : 9
// (AI.cpp:778).
export const MAX_MINERS = 9;
// The per-ship mining budget: npcMaxMiningTime — the gamerule defaults to
// 3600 frames (Gamerules.h:160), 60 seconds at this build's 60 fps step.
export const NPC_MAX_MINING_SECONDS = 60;
// --- the flotsam chase gates (AI::DoHarvesting, AI.cpp:3368-3429) ---
// A new target is only searched for 1 in 10 frames (Random::Int(10),
// AI.cpp:3383-3384); candidates must be within 800, and past 100 must be
// roughly faced (dot > .9 — the non-player facing gate, AI.cpp:3395-3397).
export const FLOTSAM_CHECK_CHANCE = 0.1;
export const FLOTSAM_ACQUIRE_RANGE = 800;
export const FLOTSAM_FACING_RANGE = 100;
export const FLOTSAM_FACING_DOT = 0.9;
// The interception budget: RendezvousTime + the turn time must stay under
// 600 frames (bestTime's seed, AI.cpp:3389).
export const FLOTSAM_MAX_INTERCEPT_STEPS = 600;

export const TRAFFIC_EXIT_RADIUS = 3000;

// --- the hull-derived combat values (wave 2, items 1 + 2) -------------------

// The reference's Ship::Cost() (Ship.cpp:1612-1615): the aggregated
// attributes' cost — Ship.cpp:1065-1074 (FinishLoading: attributes =
// baseAttributes, then every installed outfit's attributes × count summed in,
// Outfit::Add's `cost += other.cost * count`, Outfit.cpp:687-692). For a
// traffic ship that is the chassis cost plus its default outfits' costs.
export function totalCostFor(model: Ship, installed: InstalledOutfit[]): number {
  let total = model.cost;
  for (const { outfit, count } of installed) total += outfit.cost * count;
  return total;
}

// The reference's minimum-hull computation (Ship::CacheAttributes,
// Ship.cpp:4660-4677): the hull level below which the ship is disabled.
//   - "never disabled" → 0. NOT carried here: the flag is a token-only ship
//     key (Ship.cpp:671-672) that src/game/Ship.ts's parse drops (it warns on
//     unrecognized keys instead) — the hulls that state it (measured 2026-
//     12-06: Pollen, the drak indigenous hulls, iije, the successor/ka'het/
//     remnant specials) are story hulls outside ordinary traffic fleets;
//     against them this build computes a threshold and can disable what the
//     reference never disables (documented divergence, reported).
//   - "absolute threshold" > 0 → that value.
//   - otherwise: threshold percentage when stated (> 0), else the default
//     0.1 × (1 − transition) + 0.5 × transition with transition =
//     1 / (1 + 0.0005 × hull capacity); floored, plus the "hull threshold"
//     attribute, clamped at 0.
// The hull capacity is the AGGREGATED "hull" attribute (Ship.cpp:4652) — for
// the served outfit files no outfit states "hull" or "hull multiplier"
// (measured 2026-12-06), so the base attribute is the aggregate.
export function minimumHullFor(model: Ship, installed: InstalledOutfit[]): number {
  const aggregated = aggregateShipAttributes(model, installed);
  const hullCapacity = aggregated.get('hull') ?? model.hull;
  const absolute = aggregated.get('absolute threshold') ?? 0;
  if (absolute > 0) return absolute;
  const thresholdPercent = aggregated.get('threshold percentage') ?? 0;
  const transition = 1 / (1 + 0.0005 * hullCapacity);
  const fraction = thresholdPercent > 0
    ? Math.min(thresholdPercent, 1)
    : 0.1 * (1 - transition) + 0.5 * transition;
  return Math.max(0, Math.floor(hullCapacity * fraction + (aggregated.get('hull threshold') ?? 0)));
}

// The disabled boundary the flight view runs on a traffic ship after damage
// (wave 2, item 1): the reference's Ship::IsDisabled (Ship.cpp:2914-2921) —
// hull below the minimum-hull threshold disables the ship; hull below zero
// destroys it (Entity.cpp:237-240), a different event (Ship.cpp:4713-4728
// posts DISABLE and DESTROY off the same hit). Returns whether this hull
// value crosses the boundary from the ship's current state: the DISABLE
// event fires on the TRANSITION only (the reference's wasDisabled gate,
// Ship.cpp:4713 — !wasDisabled && isDisabled), so an already-disabled ship
// taking more hull damage does not re-fire.
export function crossesDisabledBoundary(
  ship: { disabled: boolean; minimumHull: number },
  hull: number,
): boolean {
  return !ship.disabled && hull >= 0 && hull < ship.minimumHull;
}

// The reference's AI::RendezvousTime (AI.cpp:4379-4410): the steps until a
// ship at max speed vp can intercept a body at relative position p and
// relative velocity v — the quadratic (v·v − vp²)t² + 2(p·v)t + p·p = 0,
// smallest non-negative root; NaN when no root exists. The flotsam chase's
// interception budget reads it (AI.cpp:3402-3409).
export function rendezvousTime(
  px: number,
  py: number,
  vx: number,
  vy: number,
  vp: number,
): number {
  const a = vx * vx + vy * vy - vp * vp;
  const b = 2 * (px * vx + py * vy);
  const c = px * px + py * py;
  const discriminant = b * b - 4 * a * c;
  if (discriminant < 0) return NaN;
  const root = Math.sqrt(discriminant);
  const r1 = (-b + root) / (2 * a);
  const r2 = (-b - root) / (2 * a);
  if (r1 >= 0 && r2 >= 0) return Math.min(r1, r2);
  if (r1 >= 0 || r2 >= 0) return Math.max(r1, r2);
  return NaN;
}

// The entry facing for a hull of a fleet entering from a linked neighbour
// (REQ-0011.3): the reference faces every hull at the entered system from
// the neighbour — `angle = Angle(system.Position() - source->Position())`
// (Fleet.cpp:366) — so the fleet leaves hyperspace together at one point on
// the neighbour's side ("Have all ships exit hyperspace at the same
// distance so that your escorts always stay with you", Ship.cpp:5345-5346).
// In the entered system's frame that is the direction from the neighbour
// toward the centre: the link's direction negated. A missing source or link
// direction falls back to a per-ship random facing — defensive: the
// production entry always resolves its source against the context's links.
export function jumpEntryFacing(
  source: string | null,
  links: FleetLinkDir[],
  rand: () => number,
): number {
  const link = source ? links.find((l) => l.name === source) : undefined;
  if (!link) return rand() * 360;
  return angleOf({ x: -link.dx, y: -link.dy });
}

// Instantiate the ships of one spawn intent (Fleet::Instantiate + the
// placement of Fleet::Enter / Fleet::Place): every hull entry of the variant,
// each `count` times.
function instantiate(
  intent: FleetSpawnIntent,
  ctx: TrafficStepContext,
  hullName: string,
): TrafficShip | null {
  const def = intent.def;
  const model = ctx.tick?.catalog.get(hullName);
  if (!model) return null;
  // The hull's default outfits (engines, thrusters) are where its thrust and
  // drag live — resolve them through the outfit catalog, as the ship info
  // display does for the player's ship.
  const installed: InstalledOutfit[] = [];
  if (ctx.tick) {
    for (const entry of model.outfits) {
      const outfit = ctx.tick.outfitCatalog.get(entry.name);
      if (outfit) installed.push({ outfit, count: entry.count });
    }
  }
  const inputs: PhysicsInputs = physicsInputs(model, installed);
  const physics = makeShipPhysics(inputs);
  const rand = ctx.rand;
  // The reference's Instantiate (Fleet.cpp:524-533): a hull that can be
  // carried flies by the fighters block's personality when it states one,
  // the fleet's otherwise.
  const carried = isCarriableHull(model);
  const personality = carried && def.fighterPersonality ? def.fighterPersonality : def.personality;
  let x: number;
  let y: number;
  let vx = 0;
  let vy = 0;
  let facing: number;
  if (intent.mode === 'takeoff' && intent.planet) {
    // Take off from the planet (Fleet.cpp:355-362): a random point inside
    // the planet's disc, the velocity 1 unit/step along the same random
    // heading (Place(pos, angle.Unit(), angle)), and the takeoff ramp
    // (zoom 0→1 at the landing speed, set below) eases the ship out. The
    // old burst off the surface at a fraction of max speed was ours — the
    // reference's departing ships leave at a crawl and rise into view.
    const planet = intent.planet;
    const angleDeg = rand() * 360;
    const a = (angleDeg * Math.PI) / 180;
    const ux = Math.sin(a);
    const uy = -Math.cos(a);
    const r = rand() * planet.radius;
    x = planet.x + ux * r;
    y = planet.y + uy * r;
    vx = ux;
    vy = uy;
    facing = angleDeg;
    ctx.visuals.push({ kind: 'takeoff', x, y });
  } else if (intent.mode === 'jump') {
    // Hyperspace entry: the ship leaves hyperspace at the reference's exit
    // distance — the base 11000 plus the system's extra arrival distance
    // (SPEC-0011 / SPEC-0005, Ship::DoHyperspaceLogic) — from the system
    // centre, on the side opposite its facing, facing the centre. The
    // reference stages this ship in the linked neighbour (Fleet.cpp:359-367:
    // SetSystem(source), Place(pos, Point(), angle)) and it crosses here
    // through hyperspace; the entered system sees the exit, not a stationary
    // pop-in inside an entry ring. The facing is the fleet's: every hull
    // faces the entered system from the neighbour (Fleet.cpp:366), so the
    // fleet exits together (REQ-0011.3).
    const facingDeg = jumpEntryFacing(intent.source, ctx.tick?.links ?? [], rand);
    const facingSteps = degreesToSteps(facingDeg);
    const distance = ctx.entryDistance ?? HYPERSPACE_EXIT_DISTANCE;
    const exit = hyperspaceExitPosition(ctx.center.x, ctx.center.y, facingSteps, distance);
    x = exit.x;
    y = exit.y;
    facing = facingDeg;
    // The reference's exit velocity: the entry-ramp velocity — the ship was
    // staged at rest and the ramp added HYPER_A per step over HYPER_C steps
    // (Ship.cpp:5255-5257, :5357), so 200 at the exit, kept along the
    // facing (`velocity = velocity.Length() * angle.Unit()`, Ship.cpp:5354).
    // The exit deceleration (stepHyperspaceExit) brings it down to the exit
    // velocity as the ship closes (REQ-0011.1).
    const fu = facingUnit(facingSteps);
    const ramp = HYPERSPACE_ACCEL * HYPERSPACE_ENTRY_STEPS;
    vx = fu.x * ramp;
    vy = fu.y * ramp;
    ctx.visuals.push({ kind: 'warp-in', x, y });
  } else {
    // Placed already in action around a planet (Fleet::Place): an annulus
    // offset from the center's radius, velocity a fraction of max (Fleet.cpp
    // OffsetFrom + Place).
    const center = intent.planet ?? { x: ctx.center.x, y: ctx.center.y, radius: 0 };
    const angle = rand() * Math.PI * 2;
    const minimumOffset = center.radius ? 1 : 0;
    const offset = (rand() + minimumOffset) * 400 + 2 * center.radius;
    x = center.x + Math.cos(angle) * offset;
    y = center.y + Math.sin(angle) * offset;
    const speed = rand() * physics.maxVelocity;
    vx = Math.cos(angle) * speed;
    vy = Math.sin(angle) * speed;
    facing = rand() * 360;
  }
  const ship = assembleTrafficShip(
    model,
    installed,
    def.government,
    personality,
    x,
    y,
    vx,
    vy,
    facing,
    isLingering(personality) ? lingerSeconds(ctx.tick?.minFleetPeriod ?? 600) : 0,
    null,
  );
  // The takeoff ramp (the reference's Place sets zoom 0 for a ship that was
  // landed on the planet): the ship rises into view over the ramp's steps.
  if (intent.mode === 'takeoff') ship.takeoffZoom = 0;
  // The exit deceleration phase (the reference's DoHyperspaceLogic exit
  // arm, Ship.cpp:5356-5385): the counter counts down from HYPER_C while
  // the velocity decelerates along the facing (stepHyperspaceExit).
  if (intent.mode === 'jump') {
    ship.hyperspaceCount = HYPERSPACE_ENTRY_STEPS;
    ship.exitingHyperspace = true;
  }
  // The given name (Fleet.cpp:526-528): the fleet's names/fighters phrase.
  ship.givenName = trafficGivenName(def, model, ctx.tick?.phrases ?? null, rand);
  return ship;
}

// Spawn one intent's ships the reference's way (Fleet::Enter's PlaceFighter
// pass + the placement skip, Fleet.cpp:296-298/:351; Fleet::Place's carry
// arm, :404-405): the carriable hulls with an open matching bay ride in the
// parent's bay and are not spawned (resolveCarriedHulls); the rest
// instantiate as independent ships. The three traffic spawn paths (the
// system-entry seeding, the raiding parties, the arrival rolls) all route
// through here — every one is a Fleet::Place / Fleet::Enter call in the
// reference, and the reference's raid spawns ride Fleet::Place with
// `carried` defaulting true (Engine.cpp:1582-1595, Fleet.h:65-68).
function spawnIntentShips(
  intent: FleetSpawnIntent,
  ctx: TrafficStepContext,
  ships: TrafficShip[],
): void {
  // Without the tick there is no catalog — instantiate spawns nothing for
  // any hull, and no carry resolves either.
  const carried = ctx.tick ? resolveCarriedHulls(intent.hulls, ctx.tick.catalog) : [];
  let index = 0;
  for (const hull of intent.hulls) {
    for (let c = 0; c < hull.count; c += 1) {
      const rides = carried[index] ?? false;
      index += 1;
      if (rides) continue;
      const ship = instantiate(intent, ctx, hull.name);
      if (ship) ships.push(ship);
    }
  }
}

// The reference's carry resolution over one fleet's instantiated hull list
// (Fleet.cpp:296-298's PlaceFighter pass; Ship::Carry, Ship.cpp:3924-3944):
// a carriable hull (its category a "bay type", Ship.cpp:1166) that finds an
// open bay of its category on a placed parent rides in that bay and is not
// spawned as an in-system ship; a hull whose carry fails spawns as an
// ordinary ship (PlaceFighter's false, Fleet.cpp:543-553 — a drive-less one
// keeps the star hover's fly-on behaviour, SPEC-0011, AI.cpp:2157-2163).
// The parent scan is the whole placed list in order — a hull listed later is
// a valid parent (Fleet.cpp:546-550) — and bay occupancy carries over as the
// list is walked, as Carry fills the bay before the next fighter asks.
// Returns one flag per expanded hull instance, in the order the spawn loops
// expand them (hull order × count).
//
// Reductions (SPEC-0021's deviations): Carry's IsDisabled gate has no model
// (nothing is disabled at spawn — Fleet::Place disables derelicts after the
// carry pass, Fleet.cpp:404-413; Enter refuses derelict fleets, :193), and
// Carry's cargo/fuel/ammo side effects (:3938-3960) are not ported. The
// parent scan includes the hull itself (Carry has no self-guard); no
// carriable hull in the served data declares a bay (measured 2026-12-09),
// so that arm never fires.
export function resolveCarriedHulls(
  hulls: { name: string; count: number }[],
  catalog: Map<string, Ship>,
): boolean[] {
  const mask: boolean[] = [];
  // The placed instances (the reference's Instantiate filters models the
  // catalog does not know out of the placed list, Fleet.cpp:513-518 — an
  // unknown hull is neither parent nor carried; its mask slot stays false
  // and instantiate spawns nothing for it either).
  const placed: { category: string; free: Map<string, number> }[] = [];
  const maskOf: number[] = [];
  for (const hull of hulls) {
    for (let c = 0; c < hull.count; c += 1) {
      const model = catalog.get(hull.name);
      const at = mask.length;
      mask.push(false);
      if (!model) continue;
      maskOf.push(at);
      const free = new Map<string, number>();
      for (const bay of model.bays) free.set(bay, (free.get(bay) ?? 0) + 1);
      placed.push({ category: model.category, free });
    }
  }
  // The PlaceFighter pass: every hull in list order tries to ride, the
  // first parent with an open matching bay taking it.
  for (let i = 0; i < placed.length; i += 1) {
    const candidate = placed[i];
    if (!BAY_CATEGORIES.has(candidate.category)) continue;
    for (let j = 0; j < placed.length; j += 1) {
      const open = placed[j].free.get(candidate.category) ?? 0;
      if (open <= 0) continue;
      placed[j].free.set(candidate.category, open - 1);
      mask[maskOf[i]] = true;
      break;
    }
  }
  return mask;
}

// The hull categories that can be carried — Ship::CanBeCarried (Ship.cpp
// :1166, :3917): the ship's category is a "bay type" (categories.txt; the
// set lives with the bay parse in src/game/Ship.ts — SPEC-0021).
export function isCarriableHull(model: Ship): boolean {
  return BAY_CATEGORIES.has(model.category);
}

// The reference's Fleet::Instantiate given name (Fleet.cpp:524-528): the
// fighters phrase for a hull that can be carried, else the fleet's names
// phrase — SetGivenName(phrase->Get()). A fleet that states neither leaves
// the given name empty and the display falls back to the model name
// (Engine.cpp:126-131); the same fallback covers a phrase that renders empty
// (the registry loads the whole tree — src/data/PhraseData.ts header — but a
// name phrase can still draw "" from its weighted choices).
export function trafficGivenName(
  def: FleetDefinition,
  model: Ship,
  phrases: PhraseRegistry | null,
  rand: Rand,
): string {
  const key = isCarriableHull(model) && def.fighterNames ? def.fighterNames : def.namesPhrase;
  const phrase = key && phrases ? phrases.find(key) : null;
  const given = phrase ? phrase.get(rand) : '';
  return given || model.name;
}

// Assemble one traffic ship from a resolved hull: physics from the hull's
// default outfits, the flight state at the given pose, and the hull-derived
// combat values (minimumHull / cost / hold — the fields' notes above). The
// spawn intents and the test swarm both build through here.
export function assembleTrafficShip(
  model: Ship,
  installed: InstalledOutfit[],
  government: string,
  personality: readonly string[],
  x: number,
  y: number,
  vx: number,
  vy: number,
  facing: number,
  linger: number,
  follow: { radius: number; lateral: number } | null,
): TrafficShip {
  const physics = makeShipPhysics(physicsInputs(model, installed));
  const state = createFlightState(x, y, facing);
  state.vx = vx;
  state.vy = vy;
  state.speed = Math.hypot(vx, vy);
  // The ship's live attribute aggregate — the chassis plus the resolved
  // outfit list (the spawn paths resolve the model's default outfits, so
  // this is the model-default aggregate the reference's constructor builds,
  // Ship.cpp:1065-1074). The hold and the jump capability read it.
  const aggregated = aggregateShipAttributes(model, installed);
  const cargoSpace = aggregated.get('cargo space') ?? model.cargoSpace;
  return {
    name: model.name,
    // The spawn intents overwrite this with the fleet's phrase draw
    // (trafficGivenName); the test swarm and any un-phrased fleet keep the
    // hull name (the reference's empty-given-name display fallback).
    givenName: model.name,
    sprite: model.sprite || model.name,
    government,
    personality: [...personality],
    jumps: canJumpHull(aggregated) ? 1 : 0,
    // The drive reads (ShipJumpNavigation.cpp:37-38): the aggregated "jump
    // speed" and "scram drive" — a hull with no drive states neither.
    jumpSpeed: aggregated.get('jump speed') ?? 0,
    scramThreshold: aggregated.get('scram drive') ?? 0,
    state,
    physics,
    target: null,
    targetSystem: null,
    linger,
    hover: false,
    phase: 'cruise',
    phaseCount: 0,
    phaseTotal: 0,
    hyperspaceCount: 0,
    exitingHyperspace: false,
    jumpChargeTarget: null,
    takeoffZoom: 1,
    landingSpeed: aggregated.get('landing speed') ?? 0.02,
    mineId: -1,
    miningFrames: 0,
    flotsamTarget: null,
    hold: createTrafficHold(Math.max(0, cargoSpace)),
    minimumHull: minimumHullFor(model, installed),
    disabled: false,
    fleeing: false,
    cost: totalCostFor(model, installed),
    age: 0,
    dead: false,
    npc: false,
    combat: null,
    follow,
  };
}

// The test swarm's ship: a hull in a formation slot behind the player, flying
// at the player's speed (ours — the reference's traffic never follows the
// player, docs/LIMITS.md). The swarm is a performance harness, not a game
// behavior; the slot is where the ship keeps station.
export function makeSwarmShip(
  model: Ship,
  outfitCatalog: Map<string, Outfit>,
  government: string,
  index: number,
  player: { x: number; y: number; facing: number; vx: number; vy: number },
): TrafficShip {
  const installed: InstalledOutfit[] = [];
  for (const entry of model.outfits) {
    const outfit = outfitCatalog.get(entry.name);
    if (outfit) installed.push({ outfit, count: entry.count });
  }
  const facingRad = (player.facing * Math.PI) / 180;
  // Behind the player (the facing unit is (sin a, -cos a)), in columns of
  // seven; each row sits a ring further back.
  const column = index % 7;
  const row = Math.floor(index / 7);
  const radius = 140 + row * 90;
  const lateral = (column - 3) * 80;
  const backX = -Math.sin(facingRad);
  const backY = Math.cos(facingRad);
  const sideX = backY;
  const sideY = -backX;
  return assembleTrafficShip(
    model,
    installed,
    government,
    [],
    player.x + backX * radius + sideX * lateral,
    player.y + backY * radius + sideY * lateral,
    player.vx,
    player.vy,
    player.facing,
    0,
    { radius, lateral },
  );
}

// Whether the ship can jump at all — the drive read through the ship's LIVE
// attribute aggregate, not the parsed chassis block (the reference's
// JumpNavigation calibrates off the aggregate, and the constructor aggregates
// the model's default outfit list into it, Ship.cpp:1065-1074, :4163-4166):
// 61 of 74 human ships state their hyperdrive/scram drive only in a default
// outfit (measured at this pin), so a chassis-only read is false for every
// one of them.
function canJumpHull(aggregated: Map<string, number>): boolean {
  return (aggregated.get('hyperdrive') ?? 0) > 0 || (aggregated.get('jump drive') ?? 0) > 0;
}

// One step of traffic: the fleet rolls, the spawn intents become ships, and
// every ship flies its reference-determined move.
export function stepTraffic(ships: TrafficShip[], ctx: TrafficStepContext): void {
  const rand = ctx.rand;
  const tick = ctx.tick;
  const world: FleetWorld = {
    links: tick?.links ?? [],
    planets: ctx.planets,
    center: ctx.center,
    minFleetPeriod: tick?.minFleetPeriod ?? 600,
    politics: tick?.politics ?? null,
    governments: tick?.governments ?? null,
    systemGovernment: tick?.systemGovernment ?? '',
  };

  if (tick) {
    // The system-entry seeding: five seconds' worth of fleets placed around
    // inhabited planets (Engine.cpp:1552-1580).
    if (!tick.seeded) {
      tick.seeded = true;
      for (const intent of rollSeededFleets(tick.events, tick.defs, tick.catalog, world, rand))
        spawnIntentShips(intent, ctx, ships);
      // Raiding parties on entry (Engine.cpp:1582-1595): each raid fleet
      // rolls ten times at its attraction; a fired roll places the party
      // around a planet and the engine tells the player their fleet drew it
      // in.
      if (tick.politics) {
        const playerAttraction = tick.playerAttraction();
        for (const raid of tick.raidFleets) {
          const attraction = raidAttraction(tick.politics, raid, tick.defs, playerAttraction);
          if (attraction <= 0) continue;
          for (let i = 0; i < 10; i += 1) {
            if (rand() >= attraction) continue;
            const def = tick.defs.get(raid.name);
            if (!def) continue;
            const intent = placeIntent(def, tick.catalog, world, rand);
            if (!intent) continue;
            spawnIntentShips(intent, ctx, ships);
            const displayName = tick.governments?.get(def.government)?.displayName ?? def.government;
            tick.onRaid?.(displayName);
          }
        }
      }
    }
    // The arrival roll (Engine::SpawnFleets): the reference rolls every
    // event EVERY step — 60 rolls per simulated second (SpawnFleets rides
    // the step loop, Engine.cpp:1871; the roll at :2057-2058) — so this
    // rolls once per stepTraffic call (one call = one engine step). The
    // anti-mobbing cap reads the in-system strengths (AI::UpdateStrengths,
    // AI.cpp:5195-5227); the reference rebuilds them in AI::Step before
    // SpawnFleets runs (Engine.cpp:1759/:1871), so they are computed from
    // the ships this step starts with.
    const cap = fleetStrengthCap(ships, tick.playerStrength?.() ?? null, tick.politics);
    for (const intent of rollArrivalFleets(tick.events, tick.defs, tick.catalog, tick.outfitCatalog, world, rand, cap))
      spawnIntentShips(intent, ctx, ships);
  }

  // The concurrent-miner count for this step (the reference's minerCount,
  // AI.cpp:778/:1071 — reset every AI pass, capped at maxMinerCount). A
  // mutable holder: stepMining increments it as candidates pass the gates.
  const miningCounter = { count: 0 };

  for (const ship of ships) {
    if (ship.dead) continue;
    ship.age += STEP_SECONDS;
    // The safety net spares mission NPC ships — an escort convoy flies for
    // as long as the mission lives.
    if (ship.age > MAX_AGE && !ship.npc) {
      ship.dead = true;
      continue;
    }

    // The reference's Ship::Update order: DoHyperspaceLogic runs before
    // everything else (a ship entering hyperspace does nothing else), then
    // DoLandingLogic (the takeoff ramp) — both ahead of the AI's commands,
    // and neither gated on the disabled state (only the initiation of a
    // jump or landing is — DoInitializeMovement, Ship.cpp:5488-5491): a
    // ship disabled mid-jump still completes its entry, and one disabled
    // mid-takeoff still finishes rising.
    if (ship.hyperspaceCount > 0) {
      // The reference's single counter runs both directions (Ship.cpp:
      // 5255-5257): up while the ship jumps out (it leaves the system at
      // the count), down while it enters (the exit deceleration).
      if (ship.exitingHyperspace) stepHyperspaceExit(ship);
      else stepHyperspaceEntry(ship);
      continue;
    }

    if (ship.takeoffZoom < 1) {
      // The takeoff ramp (the reference's DoLandingLogic else arm,
      // Ship.cpp:5466-5472): the ship rises from the planet — zoom 0→1 at
      // the landing speed while its position advances at velocity × zoom —
      // and does nothing else while ramping.
      ship.takeoffZoom = Math.min(1, ship.takeoffZoom + ship.landingSpeed);
      ship.state.x += ship.state.vx * ship.takeoffZoom;
      ship.state.y += ship.state.vy * ship.takeoffZoom;
      continue;
    }

    if (ship.disabled) {
      // A disabled ship does nothing but drift to a stop: the reference's
      // DoMovement decays the velocity by the drag force and integrates it
      // (Ship.cpp:5547-5548 + the position step), no turning, no thrust —
      // and it cannot initiate landing or jumping (DoInitializeMovement,
      // Ship.cpp:5488-5491) or take any action (CannotAct, Ship.cpp:2973-
      // 2981), so the landing/mining/combat branches below are all skipped.
      // Recovery needs the "disabled recovery time" attribute (Ship.cpp:
      // 5071-5084 — the Avgi windjammers' 720 frames, windjammers.txt:172/
      // :329) and the energy/fuel it spends; no traffic hull in the served
      // fleets carries it (measured 2026-12-06), and this build models no
      // per-ship resources, so a disabled ship stays disabled — the honest
      // half (a recovering ship would need the resource model).
      stepDisabledDrift(ship);
      continue;
    }

    if (ship.phase === 'landing') {
      // Ease into the planet and settle (removed once settled), the way the
      // player's landing eases to the planet centre. The unhurried ships
      // (SPEC-0038) take the ease slower over a longer settle.
      ship.phaseCount += STEP_SECONDS;
      const t = ship.target;
      const ease = ship.follow ? LAND_EASE : LAND_EASE_UNHURRIED;
      if (t) {
        ship.state.x += (t.x - ship.state.x) * ease;
        ship.state.y += (t.y - ship.state.y) * ease;
      }
      ship.state.vx = 0;
      ship.state.vy = 0;
      ship.state.speed = 0;
      if (ship.phaseCount >= ship.phaseTotal) {
        ship.dead = true;
        if (t) ctx.visuals.push({ kind: 'land', x: t.x, y: t.y });
      }
      continue;
    }

    // The harvest chase (AI::DoHarvesting, AI.cpp:3368-3429) runs first — the
    // reference checks it before mining and refuelling (AI.cpp:1057-1063).
    if (ctx.harvest && ship.personality.includes('harvests')
      && stepHarvestChase(ship, ctx)) continue;

    // The mining behavior (AI.cpp:1067-1098's gates + AI::DoMining,
    // AI.cpp:3316-3362): acquire a minable, close in, and let the view's
    // traffic weapon step fire (the aim gate rides mineId here). It runs
    // before the roam choices — a mining ship that passes the gates mines
    // instead of roaming.
    if (ctx.miningView && ship.personality.includes('mining')
      && stepMining(ship, ctx, miningCounter)) continue;

    if (ship.linger > 0 && !ship.fleeing) {
      // Holding station — a lingering ship after entry, or one that has just
      // reached its hover point (AI.cpp:389-406). A fleeing ship does not
      // linger (StayOrLinger, AI.cpp:384): it heads for the exit instead.
      ship.linger -= STEP_SECONDS;
      ship.state.vx *= 0.9;
      ship.state.vy *= 0.9;
      ship.state.speed = Math.hypot(ship.state.vx, ship.state.vy);
      ship.state.x += ship.state.vx;
      ship.state.y += ship.state.vy;
      continue;
    }

    if (ship.combat && ship.combat.targetId) {
      // In combat: the AI's attack command replaces cruise steering for this
      // step (the reference's AI::Attack overrides the roam choices).
      //
      // Pre-existing dead branch (found 2026-12-06, wave 2 — not fixed):
      // the flight view never assigns ship.combat; it drives the combat AI
      // through its own trafficAI map (FlightScreen.stepTrafficCombat) and
      // the reference's AI::Attack override has no counterpart here. Left
      // as-is: removing it would change the step order for no observable
      // effect today (balance risk), and the field is part of the ship's
      // declared shape.
      stepFlight(ship.state, ship.combat.input, ship.physics);
      continue;
    }

    if (ship.follow && ctx.player && !shouldStay(ship.personality)) {
      // The formation slot behind the player — the test swarm's, and the
      // mission escort NPCs' (the reference's escorts keep station with
      // their parent, AI.cpp:2267 area; the slot geometry is ours). A
      // "staying" ship does not follow: the reference routes staying
      // escorts independent of their parent (AI.cpp:1244-1245), and the
      // stay gate below holds them where they are.
      const facingRad = (ctx.player.facing * Math.PI) / 180;
      const backX = -Math.sin(facingRad);
      const backY = Math.cos(facingRad);
      const sideX = backY;
      const sideY = -backX;
      const slotX = ctx.player.x + backX * ship.follow.radius + sideX * ship.follow.lateral;
      const slotY = ctx.player.y + backY * ship.follow.radius + sideY * ship.follow.lateral;
      const { input } = flyTo(ship.state, ship.physics, slotX, slotY, 60, 1.0);
      stepFlight(ship.state, input, ship.physics);
      continue;
    }

    if (ship.targetSystem) {
      // The reference's departure (AI.cpp:2190-2196: PrepareForHyperspace +
      // the JUMP command; Ship.cpp DoHyperspaceLogic): fly out of the
      // system's departure distance, slow to the jump speed facing the
      // linked system, then enter hyperspace — the 100-frame acceleration
      // away along the facing — and leave the system. The old flow cruised
      // straight past a soft boundary at full speed; the reference's ships
      // slow to a crawl first and then rocket away.
      const link = tick?.links.find((l) => l.name === ship.targetSystem);
      if (!link) {
        // The link vanished (the views' links are fixed per system —
        // unreachable in play): drop the target; the next step re-chooses.
        ship.targetSystem = null;
        // The charge latch drops with the target: a re-chosen target posts
        // its own charge (SPEC-0033 REQ-0033.4).
        ship.jumpChargeTarget = null;
        continue;
      }
      const jumpCtx: JumpContext = {
        state: ship.state,
        physics: ship.physics,
        hasHyperdrive: ship.jumps > 0,
        jumpSpeed: ship.jumpSpeed,
        scramThreshold: ship.scramThreshold,
        systemPosition: ctx.center,
        // The link direction is the unit map-plane direction from this
        // system to the linked one (the view builds it from the two
        // systems' map positions) — the reference's
        // targetSystem->Position() - currentSystem->Position().
        targetPosition: { x: ctx.center.x + link.dx, y: ctx.center.y + link.dy },
        departureDistance: ctx.departureDistance ?? 0,
      };
      // The departure charge (SPEC-0033 REQ-0033.4 — the owner: "a bit
      // earlier, like loading the warp"): it posts where the loading begins
      // — the first maneuver step for the target — not at the ramp's start,
      // the reference's moment (Engine.cpp:1962-1978). Once per target: the
      // latch reads the target name, so a vanished link's re-choice posts
      // again. A ship ready at its target choice (no maneuver step ran)
      // posts the charge together with the warp-out below, at the jump
      // moment — no jump is silent.
      if (ship.jumpChargeTarget !== ship.targetSystem) {
        ctx.visuals.push({ kind: 'warp-charge', x: ship.state.x, y: ship.state.y });
        ship.jumpChargeTarget = ship.targetSystem;
      }
      if (isReadyToJump(jumpCtx).ready) {
        // The jump-out cue at the moment the ship begins entering: the
        // flash only — the charge sounded with the loading, or posted just
        // above when no maneuver step ran. The reference marks the jump here
        // (DoInitializeMovement) and runs the first entry step on the next
        // Update — the entry branch above takes over from the next step.
        ctx.visuals.push({ kind: 'warp-out', x: ship.state.x, y: ship.state.y });
        ship.hyperspaceCount = 1;
        continue;
      }
      stepFlight(ship.state, prepareForHyperspace(jumpCtx), ship.physics);
      continue;
    }

    // Cruise: choose a destination if it has none — a planet to land on, a
    // linked system to jump to, or hover (AI.cpp:2102).
    if (!ship.target && !ship.targetSystem && !ship.hover) {
      // The stay gate (StayOrLinger, AI.cpp:373-377, gating the destination
      // choice at :2100-2104): a "staying" ship never roams — it holds
      // station. It still fights (the combat branch above runs first). A
      // ship carrying both fleeing and staying flees the fight (ShouldFlee
      // reads the fleeing token first, AI.cpp:354-356) and then holds here
      // (StayOrLinger reads staying first, AI.cpp:376-377) — both gates
      // above mirror that pair.
      if (shouldStay(ship.personality)) {
        ship.state.vx *= 0.9;
        ship.state.vy *= 0.9;
        ship.state.speed = Math.hypot(ship.state.vx, ship.state.vy);
        ship.state.x += ship.state.vx;
        ship.state.y += ship.state.vy;
        continue;
      }
      const choice = chooseRoam(
        {
          x: ship.state.x,
          y: ship.state.y,
          // chooseRoam works in degrees (the fleet-steering convention).
          facingDeg: stepsToDegrees(ship.state.facing),
          jumps: ship.jumps,
        },
        world,
        rand,
      );
      if (choice.kind === 'planet') {
        ship.target = choice.planet;
      } else if (choice.kind === 'system') {
        ship.targetSystem = choice.name;
      } else {
        ship.hover = true;
      }
    }

    let destX: number;
    let destY: number;
    let radius: number;
    let slow: number;
    if (ship.target) {
      destX = ship.target.x;
      destY = ship.target.y;
      radius = ship.target.radius;
      slow = 1.0;
    } else if (ship.hover) {
      // The reference's fallback (AI.cpp:2157-2163): nothing to land on and
      // nowhere to jump — go to the star (the system's first object,
      // Objects().front()) and hover over it rather than drift away. The
      // ship keeps flying: within 100 of it the target clears
      // (AI.cpp:2222-2223) and the next step re-chooses (the star again).
      // The fly-to radius is the 100 clear threshold, not the star's sprite
      // radius (the reference's MoveToPlanet uses the object's radius for
      // MoveTo's isClose, AI.cpp:2611 — recorded in SPEC-0011's deviations;
      // the observable cycle is unchanged).
      const star = ctx.starPoint ?? ctx.center;
      destX = star.x;
      destY = star.y;
      radius = 100;
      slow = 1.0;
    } else {
      continue;
    }

    // The unhurried cruise (SPEC-0038): ordinary traffic approaches at a
    // fraction of top speed; the follower's flight keeps the rush.
    const cruiseFraction = ship.follow ? 1 : TRAFFIC_CRUISE_FRACTION;
    const { input } = flyTo(ship.state, ship.physics, destX, destY, radius, slow, cruiseFraction);
    stepFlight(ship.state, input, ship.physics);

    if (ship.target) {
      const dist = Math.hypot(ship.state.x - ship.target.x, ship.state.y - ship.target.y);
      if (dist <= ship.target.radius && ship.state.speed < 1.0) {
        ship.phase = 'landing';
        ship.phaseCount = 0;
        ship.phaseTotal = ship.follow ? LAND_SECONDS : LAND_SECONDS_UNHURRIED;
      }
    } else if (ship.hover) {
      // The reference's clear (AI.cpp:2222-2223): within 100 of the star
      // the target clears; the next step re-chooses (the star again, for a
      // ship with nowhere else to go) and the ship flies again — it never
      // holds station. (The parked standstill this replaced is what the
      // owner's Menkalinan screenshot showed, 2026-12-08.)
      const star = ctx.starPoint ?? ctx.center;
      if (Math.hypot(ship.state.x - star.x, ship.state.y - star.y) < 100) {
        ship.hover = false;
      }
    }
  }
}

// --- the disabled drift, the harvest chase and the mining behavior ----------

// One step of the hyperspace exit deceleration (the reference's
// DoHyperspaceLogic exit arm, Ship.cpp:5356-5385; the player's exiting
// phase runs the same math, FlightScreen.stepHyperspace): the velocity
// decelerates along the facing at HYPER_A per step; once its projection on
// the facing is at or below the exit velocity, the velocity is set to the
// exit velocity along the facing and the phase ends (the counter clears).
// The ship does nothing else while the phase runs — no steering, no AI.
function stepHyperspaceExit(ship: TrafficShip): void {
  const exitV = hyperspaceExitVelocity(ship.physics);
  ship.hyperspaceCount = Math.max(0, ship.hyperspaceCount - 1);
  const facing = facingUnit(ship.state.facing);
  ship.state.vx -= HYPERSPACE_ACCEL * facing.x;
  ship.state.vy -= HYPERSPACE_ACCEL * facing.y;
  ship.state.speed = speedOf(ship.state);
  // The reference's completion check (Ship.cpp:5378-5384): at or below the
  // exit velocity, the velocity is set to it and the hyperspace ends.
  const alongFacing = ship.state.vx * facing.x + ship.state.vy * facing.y;
  if (alongFacing <= exitV) {
    ship.state.vx = facing.x * exitV;
    ship.state.vy = facing.y * exitV;
    ship.state.speed = exitV;
    ship.hyperspaceCount = 0;
  }
  ship.exitingHyperspace = ship.hyperspaceCount > 0;
  ship.state.x += ship.state.vx;
  ship.state.y += ship.state.vy;
}

// One step of the hyperspace entry (the reference's DoHyperspaceLogic entry
// arm, Ship.cpp:5255-5262 + :5355-5358): the ship accelerates along its
// facing at HYPER_A per step — no drag, no thrust, no other action — and
// after HYPERSPACE_ENTRY_STEPS steps it has left the system (the reference
// switches its system at the count; the view removes it with the jump-out
// cue already posted where the entry began).
function stepHyperspaceEntry(ship: TrafficShip): void {
  ship.hyperspaceCount += 1;
  const travel = facingUnit(ship.state.facing);
  ship.state.vx += HYPERSPACE_ACCEL * travel.x;
  ship.state.vy += HYPERSPACE_ACCEL * travel.y;
  ship.state.speed = Math.hypot(ship.state.vx, ship.state.vy);
  ship.state.x += ship.state.vx;
  ship.state.y += ship.state.vy;
  if (ship.hyperspaceCount >= HYPERSPACE_ENTRY_STEPS) {
    ship.dead = true;
    ship.targetSystem = null;
  }
}

// One step of a disabled ship's movement — Ship::DoMovement's disabled arm
// (Ship.cpp:5547-5548: "Ships that can't move due to being disabled or a
// lack of energy should drift to a stop": velocity *= 1 − dragForce) plus the
// position integration (Ship::Update). No turning, no thrust: the ship keeps
// its facing and bleeds speed under drag.
function stepDisabledDrift(ship: TrafficShip): void {
  const decay = 1 - ship.physics.dragForce;
  ship.state.vx *= decay;
  ship.state.vy *= decay;
  ship.state.speed = Math.hypot(ship.state.vx, ship.state.vy);
  ship.state.x += ship.state.vx;
  ship.state.y += ship.state.vy;
}

// The flotsam chase — AI::DoHarvesting (AI.cpp:3368-3429) + AI::PickUp
// (:3058-3085) at this build's scale. Returns true when the ship spent this
// step chasing (or collecting) flotsam, so the caller skips its other
// behaviors.
//
// Reductions (documented):
//   - The tractor-beam exclusion (AI.cpp:3372-3376) has no counterpart — no
//     tractor beams exist in this build.
//   - The interception budget (RendezvousTime + the turn time < 600 steps,
//     AI.cpp:3389/:3402-3409) is ported whole; the chase steering is
//     PickUp's turn-and-thrust rule (:3069-3077).
//   - Collection rides this step for the chased box (the reference's
//     DoCollection pass, Engine.cpp:2683-2758, runs unconditionally for every
//     ship; the 1-in-10 acquisition roll below makes the difference
//     unobservable at traffic scale — a box a harvest ship drifts past is
//     acquired within a few steps).
function stepHarvestChase(ship: TrafficShip, ctx: TrafficStepContext): boolean {
  const harvest = ctx.harvest!;
  const hold = ship.hold;
  // The current target's validity (AI.cpp:3371-3378): a dead box or one the
  // hold can no longer take (CanPickUp, Ship.cpp:4424-4431) is dropped.
  let target = ship.flotsamTarget;
  if (target && (target.dead || !canPickUp(trafficHoldFree(hold), harvest.unitSizeOf(target.outfit)))) {
    target = null;
    ship.flotsamTarget = null;
  }
  if (!target) {
    // New targets are searched for 1 in 10 frames on average (the
    // Random::Int(10) gate, AI.cpp:3383-3384).
    if (ctx.rand() >= FLOTSAM_CHECK_CHANCE) return false;
    target = pickFlotsamTarget(ship, harvest);
    if (!target) return false;
    ship.flotsamTarget = target;
  }
  // The chase — AI::PickUp (AI.cpp:3058-3085): estimate where the box will
  // be by the time the ship reaches it (RendezvousTime, else the straight-
  // line estimate), add the turn time, and steer at the intercept point:
  // turn toward it, thrust when roughly facing it (dp > .7, :3074-3076).
  const pX = target.x - ship.state.x;
  const pY = target.y - ship.state.y;
  const vX = target.vx - ship.state.vx;
  const vY = target.vy - ship.state.vy;
  const maxV = Math.max(1, ship.physics.maxVelocity);
  let time = rendezvousTime(pX, pY, vX, vY, maxV);
  if (Number.isNaN(time)) time = Math.hypot(pX, pY) / maxV;
  const facing = facingUnit(ship.state.facing);
  const pLen = Math.hypot(pX, pY) || 1;
  const degreesToTurn = Math.abs(Math.acos(
    Math.min(1, Math.max(-1, (pX / pLen) * facing.x + (pY / pLen) * facing.y)),
  )) * (180 / Math.PI);
  time += ship.physics.turnRate > 0 ? degreesToTurn / ship.physics.turnRate : 0;
  const ix = pX + vX * time;
  const iy = pY + vY * time;
  const aimDeg = facingToward(ship.state.x, ship.state.y, ship.state.x + ix, ship.state.y + iy);
  const turn = turnToward(stepsToDegrees(ship.state.facing), aimDeg);
  const iLen = Math.hypot(ix, iy) || 1;
  const dp = (ix / iLen) * facing.x + (iy / iLen) * facing.y;
  stepFlight(ship.state, { thrust: dp > 0.7, reverse: false, stop: false, turn }, ship.physics);
  // Collection — the reference's DoCollection pass runs after the movement
  // and the collisions (Engine.cpp:1845-1914): the box within the pickup
  // bound and the hold's free space covering one unit's size transfers into
  // the hold (Flotsam::TransferTo, Flotsam.cpp:196-212 — the same transfer
  // the player's pass runs).
  const dist = Math.hypot(target.x - ship.state.x, target.y - ship.state.y);
  if (dist <= harvest.pickupRadius
    && canPickUp(trafficHoldFree(hold), harvest.unitSizeOf(target.outfit))) {
    transferFlotsam(
      target,
      (outfit, count) => trafficHoldAdd(hold, outfit, count, harvest.unitSizeOf(outfit)),
      ship.state.vx,
      ship.state.vy,
    );
    ship.flotsamTarget = null;
  }
  return true;
}

// The best flotsam candidate — AI.cpp:3386-3416: within 800, and past 100
// roughly faced (the non-player facing gate, :3395-3397); the lowest
// interception time (RendezvousTime + the turn time) under 600 steps wins.
function pickFlotsamTarget(
  ship: TrafficShip,
  harvest: TrafficHarvestContext,
): FlotsamItem | null {
  const free = trafficHoldFree(ship.hold);
  const facing = facingUnit(ship.state.facing);
  let best: FlotsamItem | null = null;
  let bestTime = FLOTSAM_MAX_INTERCEPT_STEPS;
  for (const box of harvest.flotsam) {
    if (box.dead) continue;
    if (!canPickUp(free, harvest.unitSizeOf(box.outfit))) continue;
    const pX = box.x - ship.state.x;
    const pY = box.y - ship.state.y;
    const range = Math.hypot(pX, pY);
    if (range > FLOTSAM_ACQUIRE_RANGE) continue;
    if (range > FLOTSAM_FACING_RANGE) {
      const dot = range > 0
        ? (pX / range) * facing.x + (pY / range) * facing.y
        : 1;
      if (dot < FLOTSAM_FACING_DOT) continue;
    }
    const time = rendezvousTime(pX, pY, box.vx - ship.state.vx, box.vy - ship.state.vy,
      Math.max(1, ship.physics.maxVelocity));
    if (Number.isNaN(time)) continue;
    const degreesToTurn = Math.abs(Math.acos(
      Math.min(1, Math.max(-1, range > 0
        ? (pX / range) * facing.x + (pY / range) * facing.y
        : 1)),
    )) * (180 / Math.PI);
    const total = time + (ship.physics.turnRate > 0 ? degreesToTurn / ship.physics.turnRate : 0);
    if (total < bestTime) {
      bestTime = total;
      best = box;
    }
  }
  return best;
}

// The mining behavior — AI.cpp:1067-1098's gate + AI::DoMining
// (AI.cpp:3316-3362). Returns true when the ship spent this step mining
// (acquiring a target, flying at it, or holding it), so the caller skips its
// other behaviors. The firing rides the view's traffic weapon step, which
// reads ship.mineId (FlightScreen.stepTrafficCombat).
//
// Reductions (documented):
//   - The catchability gate (the minable's velocity dot the offset under the
//     ship's max velocity, AI.cpp:3339) is always true: the scene's minables
//     re-place along their ellipses without a velocity vector (the existing
//     note at FlightScreen's damageMinable), and their orbital drift is far
//     below any mining hull's max velocity.
//   - The wander-search movement for a ship with no target in its cone
//     (miningAngle/miningRadius, AI.cpp:3320-3329 — a random walk over the
//     belt at the system's AsteroidBeltRadius) is not modeled: the system's
//     belt radius is not in the traffic step's world, and a miner with no
//     target simply roams (the cone gate catches minables as it flies).
//   - IsSpecial bypasses the budget (AI.cpp:1071): no traffic hull is
//     special. strandedWithHelper (AI.cpp:1067): no stranding or helper
//     model exists here. The !shouldFlee gate (AI.cpp:1066) is wired (wave
//     4A) through miningView.shouldFlee — the view's ShouldFlee reads.
function stepMining(
  ship: TrafficShip,
  ctx: TrafficStepContext,
  counter: { count: number },
): boolean {
  // The outer gate (AI.cpp:1067): an engaged ship (holding a combat target)
  // or a ship that should flee does not mine — and does not spend its budget
  // either (the gate fails before the counters run). maxMinerCount is 0 when
  // the system holds no minables (AI.cpp:778).
  if (ctx.miningView!.engaged(ship)) return false;
  if (ctx.miningView!.shouldFlee?.(ship)) return false;
  if (ctx.minables.length === 0) {
    ship.mineId = -1;
    return false;
  }
  // The inner gate (AI.cpp:1069-1071): free cargo space >= 5, armed, and the
  // budget — the per-ship mining time (npcMaxMiningTime, AI.cpp:781/:1071)
  // and the concurrent-miner cap (maxMinerCount). The reference's
  // short-circuit order: the time counter increments for every candidate
  // past the cargo/armed gates, the miner count only for those past the time
  // gate; a ship whose gates fail drops its asteroid target (:1097).
  if (trafficHoldFree(ship.hold) < MINING_FREE_CARGO || !ctx.miningView!.armed(ship)) {
    ship.mineId = -1;
    return false;
  }
  ship.miningFrames += STEP_SECONDS;
  if (ship.miningFrames >= NPC_MAX_MINING_SECONDS) {
    ship.mineId = -1;
    return false;
  }
  counter.count += 1;
  if (counter.count > MAX_MINERS) return false;

  // The target (AI.cpp:3330-3351): keep the current one while it is within
  // 1600, else acquire the first minable in the list within 800 and ~45° of
  // the heading (the reference's list-order break, AI.cpp:3333-3347).
  let target: TrafficMinable | null = null;
  if (ship.mineId >= 0) {
    target = ctx.minables.find((m) => m.index === ship.mineId) ?? null;
    if (target && Math.hypot(target.x - ship.state.x, target.y - ship.state.y) > MINING_DROP_RANGE)
      target = null;
  }
  if (!target) {
    const facing = facingUnit(ship.state.facing);
    for (const m of ctx.minables) {
      const dx = m.x - ship.state.x;
      const dy = m.y - ship.state.y;
      const range = Math.hypot(dx, dy);
      if (range >= MINING_ACQUIRE_RANGE) continue;
      const dot = range > 0 ? (dx / range) * facing.x + (dy / range) * facing.y : 1;
      if (dot <= MINING_ACQUIRE_CONE_DOT) continue;
      target = m;
      break;
    }
  }
  if (!target) return false;
  ship.mineId = target.index;

  // The approach — MoveToAttack on the asteroid target (AI.cpp:3355): the
  // same attack command the combat AI runs (TrafficCombat.attackMoveInput,
  // a port of AI.cpp:3014-3044), aimed at the minable. The aim reads the
  // position subset the command takes.
  const aimDeg = facingToward(ship.state.x, ship.state.y, target.x, target.y);
  const input = attackMoveInput(
    ship.state,
    ship.physics,
    { x: target.x, y: target.y },
    aimDeg,
  );
  stepFlight(ship.state, input, ship.physics);
  return true;
}

