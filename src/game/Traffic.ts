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
// settling, then removed, as the reference removes a landed ship), fly to the
// system boundary and jump out (a flash marks the exit — this is how the
// reference's pirates and patrols roam between systems, so a ship you lose
// sight of reappears in a linked system), or hold station. "Lingering"
// personalities stay put for a while first.
//
// The miner hulls holding at a minable asteroid are a documented partial
// (docs/LIMITS.md, src/game/Harvest.ts header): the reference's harvest
// personality runs AI::DoHarvesting (AI.cpp:3366-3420 — mine a minable,
// chase the flotsam it drops, collect within cargo bounds), while our
// traffic miners only hold at the rock (HARVEST_SECONDS) and produce
// nothing — the harvest chain's flotsam is the player's to collect.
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
  makeShipPhysics,
  flyTo,
  stepFlight,
  stepsToDegrees,
  type PhysicsInputs,
} from './FlightSim';
import { physicsInputs, type InstalledOutfit } from './ShipInfo';
import type { Ship } from './Ship';
import type { Outfit } from './Outfit';
import type { FleetDefinition } from '../data/FleetData';
import {
  chooseRoam,
  isLingering,
  lingerSeconds,
  placeIntent,
  raidAttraction,
  rollArrivalFleets,
  rollSeededFleets,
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

// A minable asteroid's current position (miners fly to and hold at these).
export interface TrafficMinable {
  x: number;
  y: number;
}

// Where a ship is and what it is doing.
export type TrafficPhase = 'cruise' | 'landing' | 'mining';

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
  // The fleet's personality traits (movement-relevant ones only).
  personality: string[];
  // True when the hull's default outfits include mining equipment — the
  // flight view tags these to hold at minable asteroids (ours; the reference
  // has no mining AI).
  miner: boolean;
  // The ship's jump budget: 0 for a hull with no drive, 1 otherwise (no jump
  // fuel is modeled — docs/LIMITS.md).
  jumps: number;
  state: FlightState;
  physics: ShipPhysics;
  // Null while the ship has not chosen yet; a planet to fly to and land on.
  target: FleetPlanetInfo | null;
  // The linked system the ship flies out to and jumps to (its roam choice).
  targetSystem: string | null;
  // Seconds of holding station left (a lingering ship after entry, or a ship
  // that has just arrived at its hover point); 0 = free to roam.
  linger: number;
  // True while flying to the hover point over the star.
  hover: boolean;
  // 'cruise' flying on a course, 'landing' easing into a planet, 'mining'
  // holding at an asteroid (the visual half of the harvest partial — the
  // ship produces nothing; see the header).
  phase: TrafficPhase;
  phaseCount: number;
  phaseTotal: number;
  // Index into the scene's minables while mining-targeting; -1 otherwise.
  mineIndex: number;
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
// hyperspace entry or exit, a takeoff, or a landing.
export interface TrafficVisual {
  kind: 'warp-in' | 'warp-out' | 'takeoff' | 'land';
  x: number;
  y: number;
}

// The fleet state the traffic tick works against: the system's fleet events,
// the loaded definitions and catalog, the link directions for the facing-
// weighted roam choice, and the per-second roll clock.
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
  // Seconds accumulated toward the next per-second roll.
  elapsed: number;
  // True once the system-entry seeding has run.
  seeded: boolean;
  // The politics layer and the governments, for the raiding parties and the
  // entry preference. Null until they load — then no raids, friendly entry.
  politics: Politics | null;
  governments: Map<string, GovernmentInfo> | null;
  systemGovernment: string;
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
  // stops drawing ships once they leave the system, Engine.cpp:1698).
  exitRadius: number;
  // Null until the fleet data has loaded — then no ships arrive (the sky is
  // empty, never wrong).
  tick: TrafficFleetTick | null;
  // The visuals the step produced, drained by the flight view each frame.
  visuals: TrafficVisual[];
  rand: () => number;
  // The player's pose, for the test swarm's formation slots; null outside the
  // flight view.
  player?: { x: number; y: number; facing: number } | null;
}

const STEP_SECONDS = 1 / 60;
// A safety net, not a reference behavior: the reference's ships leave by
// landing or jumping, never by expiring. This catches a ship that gets stuck.
const MAX_AGE = 240;
// Seconds a landed ship takes to settle into the planet (removed after).
const LAND_SECONDS = 1.2;
// Seconds a miner holds at an asteroid harvesting.
const HARVEST_SECONDS = 4;
// Seconds a ship holds station at its hover point before roaming again.
const HOVER_SECONDS = 15;
// The reference's hyperspace entry ring (Fleet.cpp:460: a random point within
// 1000 of the system center).
const ENTRY_RADIUS = 1000;

export const TRAFFIC_EXIT_RADIUS = 3000;

const facingFrom = (vx: number, vy: number): number => (180 / Math.PI) * Math.atan2(vx, -vy);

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
    // Take off from the planet: start at its surface, fly outward.
    const planet = intent.planet;
    const angle = rand() * Math.PI * 2;
    const jitter = (rand() - 0.5) * 120;
    x = planet.x + Math.cos(angle) * (planet.radius + 20) + Math.cos(angle + Math.PI / 2) * jitter;
    y = planet.y + Math.sin(angle) * (planet.radius + 20) + Math.sin(angle + Math.PI / 2) * jitter;
    const outward = Math.atan2(y - planet.y, x - planet.x);
    const speed = physics.maxVelocity * (0.5 + rand() * 0.5);
    vx = Math.cos(outward) * speed;
    vy = Math.sin(outward) * speed;
    facing = facingFrom(vx, vy);
    ctx.visuals.push({ kind: 'takeoff', x, y });
  } else if (intent.mode === 'jump') {
    // Hyperspace entry: appear stationary at a random point within the
    // reference's entry ring (Fleet.cpp:459-462).
    const angle = rand() * Math.PI * 2;
    const r = rand() * ENTRY_RADIUS;
    x = ctx.center.x + Math.cos(angle) * r;
    y = ctx.center.y + Math.sin(angle) * r;
    facing = rand() * 360;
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
  // The given name (Fleet.cpp:526-528): the fleet's names/fighters phrase.
  ship.givenName = trafficGivenName(def, model, ctx.tick?.phrases ?? null, rand);
  return ship;
}

// The hull categories that can be carried — Ship::CanBeCarried (Ship.cpp
// :1166, :3917): the ship's category is a "bay type" (categories.txt).
const BAY_CATEGORIES = new Set(['Drone', 'Fighter', 'Unclassified Minor']);

export function isCarriableHull(model: Ship): boolean {
  return BAY_CATEGORIES.has(model.category);
}

// The reference's Fleet::Instantiate given name (Fleet.cpp:524-528): the
// fighters phrase for a hull that can be carried, else the fleet's names
// phrase — SetGivenName(phrase->Get()). A fleet that states neither leaves
// the given name empty and the display falls back to the model name
// (Engine.cpp:126-131); the same fallback covers our reduction of the
// reference's whole-tree registry (src/data/PhraseData.ts header): a key the
// loaded phrase files do not define renders the hull name here, where the
// reference would have found the phrase in a file we did not load.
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
// default outfits, the flight state at the given pose. The spawn intents and
// the test swarm both build through here.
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
  return {
    name: model.name,
    // The spawn intents overwrite this with the fleet's phrase draw
    // (trafficGivenName); the test swarm and any un-phrased fleet keep the
    // hull name (the reference's empty-given-name display fallback).
    givenName: model.name,
    sprite: model.sprite || model.name,
    government,
    personality: [...personality],
    miner: model.outfits.some((o) => /mining/i.test(o.name)),
    jumps: canJumpHull(model) ? 1 : 0,
    state,
    physics,
    target: null,
    targetSystem: null,
    linger,
    hover: false,
    phase: 'cruise',
    phaseCount: 0,
    phaseTotal: 0,
    mineIndex: -1,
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

function canJumpHull(model: Ship): boolean {
  return (model.attributes['hyperdrive'] ?? 0) > 0 || (model.attributes['jump drive'] ?? 0) > 0;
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
      for (const intent of rollSeededFleets(tick.events, tick.defs, tick.catalog, world, rand)) {
        for (const hull of intent.hulls) {
          for (let c = 0; c < hull.count; c += 1) {
            const ship = instantiate(intent, ctx, hull.name);
            if (ship) ships.push(ship);
          }
        }
      }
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
            for (const hull of intent.hulls) {
              for (let c = 0; c < hull.count; c += 1) {
                const ship = instantiate(intent, ctx, hull.name);
                if (ship) ships.push(ship);
              }
            }
            const displayName = tick.governments?.get(def.government)?.displayName ?? def.government;
            tick.onRaid?.(displayName);
          }
        }
      }
    }
    // The per-second arrival roll (Engine::SpawnFleets).
    tick.elapsed += STEP_SECONDS;
    while (tick.elapsed >= 1) {
      tick.elapsed -= 1;
      for (const intent of rollArrivalFleets(tick.events, tick.defs, tick.catalog, world, rand)) {
        for (const hull of intent.hulls) {
          for (let c = 0; c < hull.count; c += 1) {
            const ship = instantiate(intent, ctx, hull.name);
            if (ship) ships.push(ship);
          }
        }
      }
    }
  }

  for (const ship of ships) {
    if (ship.dead) continue;
    ship.age += STEP_SECONDS;
    // The safety net spares mission NPC ships — an escort convoy flies for
    // as long as the mission lives.
    if (ship.age > MAX_AGE && !ship.npc) {
      ship.dead = true;
      continue;
    }

    if (ship.phase === 'landing') {
      // Ease into the planet and settle (removed once settled), the way the
      // player's landing eases to the planet centre.
      ship.phaseCount += STEP_SECONDS;
      const t = ship.target;
      if (t) {
        ship.state.x += (t.x - ship.state.x) * 0.06;
        ship.state.y += (t.y - ship.state.y) * 0.06;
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

    if (ship.phase === 'mining') {
      // Hold station over the rock (the visual half of the harvest partial —
      // no flotsam is produced; AI::DoHarvesting is not modeled).
      ship.phaseCount += STEP_SECONDS;
      ship.state.vx *= 0.9;
      ship.state.vy *= 0.9;
      ship.state.speed = Math.hypot(ship.state.vx, ship.state.vy);
      ship.state.x += ship.state.vx;
      ship.state.y += ship.state.vy;
      if (ship.phaseCount >= ship.phaseTotal) {
        ship.mineIndex = -1;
        ship.phase = 'cruise';
        ship.target = null;
      }
      continue;
    }

    if (ship.linger > 0) {
      // Holding station — a lingering ship after entry, or one that has just
      // reached its hover point (AI.cpp:389-406).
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
      stepFlight(ship.state, ship.combat.input, ship.physics);
      continue;
    }

    if (ship.follow && ctx.player) {
      // The formation slot behind the player — the test swarm's, and the
      // mission escort NPCs' (the reference's escorts keep station with
      // their parent, AI.cpp:2267 area; the slot geometry is ours).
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

    // Cruise: choose a destination if it has none. Miners head to an asteroid
    // (ours, not the reference's); everyone else picks the reference's way —
    // a planet to land on, a linked system to jump to, or hover (AI.cpp:2102).
    if (!ship.target && !ship.targetSystem && ship.mineIndex < 0 && !ship.hover) {
      if (ship.miner && ctx.minables.length > 0 && rand() < 0.7) {
        ship.mineIndex = Math.floor(rand() * ctx.minables.length) % ctx.minables.length;
      } else {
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
    }

    let destX: number;
    let destY: number;
    let radius: number;
    let slow: number;
    if (ship.mineIndex >= 0) {
      const m = ctx.minables[ship.mineIndex % Math.max(ctx.minables.length, 1)];
      destX = m ? m.x : ctx.center.x;
      destY = m ? m.y : ctx.center.y;
      radius = 30;
      slow = 0.5;
    } else if (ship.target) {
      destX = ship.target.x;
      destY = ship.target.y;
      radius = ship.target.radius;
      slow = 1.0;
    } else if (ship.targetSystem) {
      // Fly out through the boundary in the direction of the jump.
      const ox = ship.state.x - ctx.center.x;
      const oy = ship.state.y - ctx.center.y;
      const len = Math.hypot(ox, oy) || 1;
      destX = ctx.center.x + (ox / len) * (ctx.exitRadius + 400);
      destY = ctx.center.y + (oy / len) * (ctx.exitRadius + 400);
      radius = 0;
      slow = 0;
    } else if (ship.hover) {
      // Hold over the star rather than drifting away (AI.cpp:2157-2165).
      destX = ctx.center.x;
      destY = ctx.center.y;
      radius = 80;
      slow = 0.5;
    } else {
      continue;
    }

    const { input } = flyTo(ship.state, ship.physics, destX, destY, radius, slow);
    stepFlight(ship.state, input, ship.physics);

    if (ship.mineIndex >= 0) {
      const m = ctx.minables[ship.mineIndex % Math.max(ctx.minables.length, 1)];
      if (m && Math.hypot(ship.state.x - m.x, ship.state.y - m.y) < 40) {
        ship.phase = 'mining';
        ship.phaseCount = 0;
        ship.phaseTotal = HARVEST_SECONDS;
      }
    } else if (ship.target) {
      const dist = Math.hypot(ship.state.x - ship.target.x, ship.state.y - ship.target.y);
      if (dist <= ship.target.radius && ship.state.speed < 1.0) {
        ship.phase = 'landing';
        ship.phaseCount = 0;
        ship.phaseTotal = LAND_SECONDS;
      }
    } else if (ship.targetSystem) {
      // At the boundary with a system in mind: jump out (the reference's
      // PrepareForHyperspace + JUMP — the ship leaves the system and will
      // reappear in a linked one, which is how you track roaming pirates).
      if (Math.hypot(ship.state.x - ctx.center.x, ship.state.y - ctx.center.y) > ctx.exitRadius) {
        ship.dead = true;
        ctx.visuals.push({ kind: 'warp-out', x: ship.state.x, y: ship.state.y });
      }
    } else if (ship.hover) {
      if (Math.hypot(ship.state.x - ctx.center.x, ship.state.y - ctx.center.y) < 120) {
        ship.hover = false;
        ship.linger = HOVER_SECONDS;
      }
    }
  }
}

