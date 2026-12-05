// Friendly in-system traffic — the reference's fleets (data/human/fleets.txt)
// flown by AI::MoveIndependent (AI.cpp:1999): ships appear (taking off from a
// planet), fly to a planet and land (removed, as the reference removes a ship
// that lands, Ship.cpp:5440), fly out of the system, or — for the miner hulls
// — hold at a minable asteroid and harvest. Ships arrive in convoys (a fleet
// spawns a group together, Fleet.cpp:385). Movement reuses the same physics
// and MoveTo steering as the player (FlightSim), so traffic obeys normal
// physics — it steers, accelerates and brakes like everything else.
//
// The hull stats below are approximate aggregations of the reference hulls
// (data/human/ships.txt); traffic only needs to fly plausibly, not fight.

import {
  FlightState,
  ShipPhysics,
  PhysicsInputs,
  createFlightState,
  makeShipPhysics,
  flyTo,
  stepFlight,
} from './FlightSim';

export interface TrafficHull {
  name: string;
  // The reference ship sprite under images/ship/ (served at /content/images/).
  sprite: string;
  inputs: PhysicsInputs;
}

const mults = { accelerationMult: 1, turnMult: 1, inertiaReduction: 1, dragReduction: 1 };

export const TRAFFIC_HULLS: TrafficHull[] = [
  { name: 'Freighter', sprite: 'freighter', inputs: { emptyMass: 120, drag: 60, thrust: 150, reverseThrust: 60, turn: 220, ...mults } },
  { name: 'Bounder', sprite: 'bounder', inputs: { emptyMass: 90, drag: 50, thrust: 200, reverseThrust: 80, turn: 300, ...mults } },
  { name: 'Clipper', sprite: 'clipper', inputs: { emptyMass: 80, drag: 45, thrust: 220, reverseThrust: 90, turn: 320, ...mults } },
  { name: 'Star Barge', sprite: 'star barge', inputs: { emptyMass: 160, drag: 80, thrust: 130, reverseThrust: 50, turn: 180, ...mults } },
];

// A planet traffic can fly to and land on.
export interface TrafficPlanet {
  x: number;
  y: number;
  radius: number;
}

// A minable asteroid's current position (miners fly to and hold at these).
export interface TrafficMinable {
  x: number;
  y: number;
}

export interface TrafficShip {
  name: string;
  sprite: string;
  // Miner hulls hold at an asteroid and harvest instead of trading runs.
  miner: boolean;
  state: FlightState;
  physics: ShipPhysics;
  // Null while the ship has not chosen yet; a planet to fly to and land on.
  target: TrafficPlanet | null;
  exiting: boolean;
  // 'cruise' flying on a course, 'landing' easing into a planet, 'mining'
  // holding at an asteroid and harvesting.
  phase: 'cruise' | 'landing' | 'mining';
  phaseCount: number;
  phaseTotal: number;
  // Index into the scene's minables while mining-targeting; -1 otherwise.
  mineIndex: number;
  // Ships sharing a convoy id arrived together and head to the same place.
  convoy: number;
  age: number;
  dead: boolean;
}

const STEP_SECONDS = 1 / 60;
const MAX_AGE = 90;
// Seconds a landed ship takes to settle into the planet (removed after).
const LAND_SECONDS = 1.2;
// Seconds a miner holds at an asteroid harvesting.
const HARVEST_SECONDS = 4;

// How many friendly ships a system carries, and the soft boundary beyond
// which a leaving ship is removed (the reference stops drawing ships once
// they leave the system, Engine.cpp:1698).
export const TRAFFIC_COUNT = 4;
export const TRAFFIC_EXIT_RADIUS = 3000;

const facingFrom = (vx: number, vy: number): number => (180 / Math.PI) * Math.atan2(vx, -vy);

// Spawn traffic in convoys. Each convoy takes off from a planet (the ship
// appears at the planet's surface moving outward, the reference's takeoff)
// and its members share a destination so they arrive together.
export function spawnTraffic(
  planets: TrafficPlanet[],
  count: number,
  rand: () => number = Math.random,
): TrafficShip[] {
  const ships: TrafficShip[] = [];
  let convoyId = 0;
  let placed = 0;
  while (placed < count) {
    const groupSize = 1 + (rand() < 0.45 ? 1 + Math.floor(rand() * 2) : 0);
    const size = Math.min(groupSize, count - placed);
    const anchor = planets.length > 0 ? planets[Math.floor(rand() * planets.length) % planets.length] : { x: 0, y: 0, radius: 0 };
    // A convoy shares a destination: a planet (land together) or out of the
    // system (leave together). Never the planet they take off from — that
    // would have them land back almost immediately.
    const reachable = planets.filter(
      (p) => Math.hypot(p.x - anchor.x, p.y - anchor.y) > p.radius + 200,
    );
    const sharedTarget = reachable.length > 0 && rand() < 0.7
      ? reachable[Math.floor(rand() * reachable.length) % reachable.length]
      : null;
    const sharedExiting = sharedTarget === null;
    for (let g = 0; g < size; ++g) {
      const hull = TRAFFIC_HULLS[Math.floor(rand() * TRAFFIC_HULLS.length) % TRAFFIC_HULLS.length];
      const physics = makeShipPhysics(hull.inputs);
      // Take off from the planet: start at its surface, fly outward.
      const angle = rand() * Math.PI * 2;
      const jitter = (rand() - 0.5) * 120;
      const x = anchor.x + Math.cos(angle) * (anchor.radius + 20) + Math.cos(angle + Math.PI / 2) * jitter;
      const y = anchor.y + Math.sin(angle) * (anchor.radius + 20) + Math.sin(angle + Math.PI / 2) * jitter;
      const outward = Math.atan2(y - anchor.y, x - anchor.x);
      const speed = physics.maxVelocity * (0.5 + rand() * 0.5);
      const vx = Math.cos(outward) * speed;
      const vy = Math.sin(outward) * speed;
      const state = createFlightState(x, y, facingFrom(vx, vy));
      state.vx = vx;
      state.vy = vy;
      state.speed = Math.hypot(vx, vy);
      ships.push({
        name: hull.name,
        sprite: hull.sprite,
        miner: rand() < 0.3,
        state,
        physics,
        target: sharedTarget,
        exiting: sharedExiting,
        phase: 'cruise',
        phaseCount: 0,
        phaseTotal: 0,
        mineIndex: -1,
        convoy: convoyId,
        age: 0,
        dead: false,
      });
      placed += 1;
    }
    convoyId += 1;
  }
  return ships;
}

// One step of traffic AI + physics. `minables` are the current minable
// asteroid positions; `center` the system origin and `exitRadius` the soft
// boundary beyond which a leaving ship is removed.
export function stepTraffic(
  ships: TrafficShip[],
  planets: TrafficPlanet[],
  minables: TrafficMinable[],
  center: { x: number; y: number },
  exitRadius: number,
): void {
  for (const ship of ships) {
    if (ship.dead) continue;
    ship.age += STEP_SECONDS;
    if (ship.age > MAX_AGE) {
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
      if (ship.phaseCount >= ship.phaseTotal) ship.dead = true;
      continue;
    }

    if (ship.phase === 'mining') {
      // Hold station and harvest.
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
        ship.exiting = Math.random() < 0.5;
      }
      continue;
    }

    // Cruise: choose a destination if it has none — miners head to an
    // asteroid, others to a planet or out of the system (the reference's
    // MoveIndependent picks between a neighboring system and a planet,
    // AI.cpp:2102).
    if (!ship.target && !ship.exiting && ship.mineIndex < 0) {
      // Only planets the ship is not already sitting on — otherwise it would
      // "land" back at the planet it took off from.
      const reachable = planets.filter(
        (p) => Math.hypot(p.x - ship.state.x, p.y - ship.state.y) > p.radius + 200,
      );
      if (ship.miner && minables.length > 0 && Math.random() < 0.7) {
        ship.mineIndex = Math.floor(Math.random() * minables.length) % minables.length;
      } else if (reachable.length > 0 && Math.random() < 0.6) {
        ship.target = reachable[Math.floor(Math.random() * reachable.length) % reachable.length];
      } else {
        ship.exiting = true;
      }
    }

    let destX: number;
    let destY: number;
    let radius: number;
    let slow: number;
    if (ship.mineIndex >= 0) {
      const m = minables[ship.mineIndex % Math.max(minables.length, 1)];
      destX = m ? m.x : center.x;
      destY = m ? m.y : center.y;
      radius = 30;
      slow = 0.5;
    } else if (ship.target) {
      destX = ship.target.x;
      destY = ship.target.y;
      radius = ship.target.radius;
      slow = 1.0;
    } else {
      const ox = ship.state.x - center.x;
      const oy = ship.state.y - center.y;
      const len = Math.hypot(ox, oy) || 1;
      destX = center.x + (ox / len) * (exitRadius + 400);
      destY = center.y + (oy / len) * (exitRadius + 400);
      radius = 0;
      slow = 0;
    }

    const { input } = flyTo(ship.state, ship.physics, destX, destY, radius, slow);
    stepFlight(ship.state, input, ship.physics);

    if (ship.mineIndex >= 0) {
      const m = minables[ship.mineIndex % Math.max(minables.length, 1)];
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
    } else if (Math.hypot(ship.state.x - center.x, ship.state.y - center.y) > exitRadius) {
      ship.dead = true;
    }
  }
}
