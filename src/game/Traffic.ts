// Friendly in-system traffic — the reference's fleets (data/human/fleets.txt)
// flown by AI::MoveIndependent (AI.cpp:1999): ships appear near an inhabited
// planet with a random velocity, then each independently flies to a planet
// (and is removed, as the reference removes a ship that lands, Ship.cpp:5440)
// or flies out of the system. Movement reuses the same physics and MoveTo
// steering as the player (FlightSim), so traffic obeys normal physics — it
// steers, accelerates and brakes like everything else.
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

// A planet traffic can fly to and "land" on (removed, like the reference's
// landed ships).
export interface TrafficPlanet {
  x: number;
  y: number;
  radius: number;
}

export interface TrafficShip {
  name: string;
  sprite: string;
  state: FlightState;
  physics: ShipPhysics;
  // Null while the ship has not chosen yet; a planet to fly to, or (with
  // exiting) a point beyond the system edge to leave by.
  target: TrafficPlanet | null;
  exiting: boolean;
  // Seconds alive — traffic that never settles is removed so a system does
  // not accumulate ghosts.
  age: number;
  dead: boolean;
}

const STEP_SECONDS = 1 / 60;
const MAX_AGE = 90;

// How many friendly ships a system carries, and the soft boundary beyond
// which a leaving ship is removed (the reference stops drawing ships once
// they leave the system, Engine.cpp:1698).
export const TRAFFIC_COUNT = 4;
export const TRAFFIC_EXIT_RADIUS = 3000;

// Place `count` traffic ships near random planets (the reference's Fleet::Place
// anchors at an inhabited planet and offsets 400-800 units, Fleet.cpp:385),
// each with a random velocity up to its max (Fleet.cpp:409).
export function spawnTraffic(
  planets: TrafficPlanet[],
  count: number,
  rand: () => number = Math.random,
): TrafficShip[] {
  const ships: TrafficShip[] = [];
  for (let i = 0; i < count; ++i) {
    const hull = TRAFFIC_HULLS[Math.floor(rand() * TRAFFIC_HULLS.length) % TRAFFIC_HULLS.length];
    const physics = makeShipPhysics(hull.inputs);
    const anchor = planets.length > 0 ? planets[Math.floor(rand() * planets.length) % planets.length] : { x: 0, y: 0, radius: 0 };
    const offsetAngle = rand() * Math.PI * 2;
    const offsetDist = 400 + rand() * 400;
    const x = anchor.x + Math.cos(offsetAngle) * offsetDist;
    const y = anchor.y + Math.sin(offsetAngle) * offsetDist;
    const velAngle = rand() * Math.PI * 2;
    const speed = rand() * physics.maxVelocity;
    const vx = Math.cos(velAngle) * speed;
    const vy = Math.sin(velAngle) * speed;
    const state = createFlightState(x, y, (180 / Math.PI) * Math.atan2(vx, -vy));
    state.vx = vx;
    state.vy = vy;
    state.speed = Math.hypot(vx, vy);
    ships.push({ name: hull.name, sprite: hull.sprite, state, physics, target: null, exiting: false, age: 0, dead: false });
  }
  return ships;
}

// One step of traffic AI + physics. `center` is the system origin and
// `exitRadius` the soft boundary beyond which a leaving ship is removed (the
// reference's invisible fence stops drawing ships once they leave the system).
export function stepTraffic(
  ships: TrafficShip[],
  planets: TrafficPlanet[],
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
    // Choose a destination if it has none: mostly a planet (fly and land),
    // sometimes out of the system (the reference's MoveIndependent picks
    // between a neighboring system and a planet, AI.cpp:2102).
    if (!ship.target && !ship.exiting) {
      if (planets.length > 0 && Math.random() < 0.6) {
        ship.target = planets[Math.floor(Math.random() * planets.length) % planets.length];
      } else {
        ship.exiting = true;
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
    } else {
      // Fly straight out along the current offset from the centre.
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
    // Removed on arrival (landed) or on leaving the boundary.
    if (ship.target) {
      const dist = Math.hypot(ship.state.x - ship.target.x, ship.state.y - ship.target.y);
      if (dist <= ship.target.radius && ship.state.speed < 1.0) ship.dead = true;
    } else if (Math.hypot(ship.state.x - center.x, ship.state.y - center.y) > exitRadius) {
      ship.dead = true;
    }
  }
}
