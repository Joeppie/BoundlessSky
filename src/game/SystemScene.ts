// The scene placement — the reference's SetDate math, ported to the milestone.
// Given a system (parsed, with moons/asteroids), the star and planet masses
// (from stars.txt) and the player's date, compute where every object sits on
// that date, in the reference's clock orientation (0 degrees = up).
//
// References (endless-sky/source/System.cpp, Body.cpp, AsteroidField.cpp,
// Minable.cpp):
//   System::CalculatePeriods — the orbital speed of every object:
//     explicit "period" line → speed = 360 / period
//     distance 0            → the reference leaves period 10 (speed 36)
//     star, single-star     → period 10 (speed 36)
//     star, multi-star      → period = sqrt(starDistance^3 / starMass), where
//                             starMass and starDistance are summed over ALL
//                             the system's stars
//     planet                → period = sqrt(distance^3 / starMass) (summed mass)
//     moon                  → period = sqrt(distance^3 / parentSpriteMass)
//     missing mass/distance → period 10 (the reference's fallback)
//   System::SetDate — the position on the player's date:
//     now = date.DaysSinceEpoch()
//     angle = now * speed + offset        // offset: the binary-orbit offset
//     position = angle.Unit() * distance  // (sin, -cos)
//     moons: position += parentPosition
//   AsteroidField::Asteroid — regular asteroids: random position in the wrap
//     square, velocity = random heading × Random × energy, spin =
//     Random(energy) − Random(energy) degrees/step; Step() advances angle and
//     position and wraps at WRAP.
//   Minable::Place / Minable::Move — minables on their belt ellipses:
//     Step() advances theta by angularMomentum / radius², recomputes the
//     radius from the ellipse equation, re-places the object, and carries the
//     step's displacement as its velocity (Minable.cpp:299-302).
//
// Everything here is deterministic per date and seed: the same (system, date,
// masses, seed) always places the same objects. The reference's own RNG stream
// differs from ours (we use a seeded LCG), so the exact scatter differs while
// the distribution and the math are the reference's.
//
// The milestone places regular asteroids in a centered square instead of the
// reference's wrapped, tiled field (docs/LIMITS.md); the wrap below keeps the
// same 4096-unit periodicity inside that square.

import type { System, SystemPlanet, MoonObject, SystemStar } from './System';
import { systemHabitableDistance } from './System';
import type { StarMasses } from '../data/StarsData';
import type { Date } from '../util/Date';

// The reference wraps the regular asteroid field in a 4096 x 4096 square.
export const WRAP = 4096;
// The milestone places regular asteroids in a centered square instead of
// wrapping the field — the ship flies in a bounded region, and a centered
// scatter shows the same field without every tile re-drawn on screen.
export const FIELD_HALF = WRAP / 2;

// The owner asked for calmer-than-reference asteroid motion: regular drift
// and tumble are slowed so the field reads as stately debris instead of
// zipping and spinning frantically. (The reference uses the full asteroid
// energy for both; this is a deliberate, labeled deviation.)
const CALM_DRIFT = 0.35;
const CALM_SPIN = 0.3;

// Good enough for a static milestone render.
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export interface StarPlacement {
  star: SystemStar;
  // World-space center (clock orientation: 0 degrees = up).
  x: number;
  y: number;
}

export interface PlanetPlacement {
  planet: SystemPlanet;
  // World-space center (clock orientation: 0 degrees = up).
  x: number;
  y: number;
  // The orbital speed (degrees per day) and the object's angle today.
  speed: number;
  angle: number;
  // The orbital radius, so stepScene can re-place the planet as it turns.
  distance: number;
}

export interface MoonPlacement {
  planet: SystemPlanet;
  moon: MoonObject;
  x: number;
  y: number;
  // The moon's orbital parameters around its parent, for stepScene.
  distance: number;
  speed: number;
  angle: number;
}

export interface AsteroidInstance {
  // The full sprite name, e.g. "asteroid/small rock/spin".
  sprite: string;
  // The system file's own name: "small rock" for a regular asteroid, the
  // minable's name ("copper") for a minable — the harvest layer resolves the
  // minable's hull/payload definitions through it (src/game/Harvest.ts).
  name: string;
  // Placement in world units (clock orientation).
  x: number;
  y: number;
  // True when this instance is a minable (placed on the belt ellipse).
  minable: boolean;
  // Regular-asteroid dynamics (AsteroidField::Asteroid::Step): velocity in
  // units per step, and the screen rotation + spin in degrees.
  vx: number;
  vy: number;
  angle: number;
  spin: number;
  // Minable dynamics (Minable::Place / Minable::Move): the ellipse parameters
  // and the current true anomaly. Unused for regular asteroids.
  eccentricity: number;
  theta: number;
  orbitScale: number;
  rotation: number;
  angularMomentum: number;
  radius: number;
}

export interface ScenePlacement {
  // The stars (the system's "star/" objects) and their placements — a
  // single-star system has one at the center; multi-star systems orbit.
  stars: StarPlacement[];
  // The primary star's mass (the sum over all the system's stars — the
  // reference's CalculatePeriods sums every star's mass). 0 = unknown.
  starMass: number;
  // The system's habitable distance (the explicit `habitable` line, else the
  // sum of the star sprites' — SPEC-0005). Feeds the hyperspace extra arrival
  // distance (FlightSim.extraHyperArrivalDistance); 0 = unknown.
  habitable: number;
  // The planets, in file order, each with its moons in a parallel array.
  planets: PlanetPlacement[];
  moons: MoonPlacement[];
  // The asteroid belt radius.
  belt: number;
  // Regular + minable asteroid instances — the reference moves them every
  // step (stepScene); the milestone steps them too.
  asteroids: AsteroidInstance[];
  // The seed used to place the asteroids (so a re-render is stable).
  seed: number;
}

// The reference's period calculation. Returns a fallback of 10 days — exactly
// what the reference does when a mass is missing — and reports whether the
// fallback was used.
export function objectPeriod(distance: number, mass: number): { period: number; fallback: boolean } {
  if (distance <= 0) return { period: 10, fallback: true };
  if (mass <= 0) return { period: 10, fallback: true };
  return { period: Math.sqrt(distance * distance * distance / mass), fallback: false };
}

// The orbital speed (degrees per day) of one object — the reference's
// System::CalculatePeriods rules. `explicitPeriod` wins over everything; the
// star cases use the summed multi-star values; moons use the parent's mass.
function objectSpeed(
  distance: number,
  explicitPeriod: number,
  isStar: boolean,
  mass: number,
  numStars: number,
  starMass: number,
  starDistance: number,
): number {
  if (explicitPeriod > 0) return 360 / explicitPeriod;
  if (distance <= 0) return 36; // the reference leaves period 10 at distance 0
  if (isStar) {
    // A single-star system's star has period 10; multi-star stars orbit their
    // summed mass at the summed star distance.
    if (numStars > 1 && starMass > 0 && starDistance > 0) {
      return 360 / Math.sqrt(Math.pow(starDistance, 3) / starMass);
    }
    return 36;
  }
  const { period } = objectPeriod(distance, mass);
  return 360 / period;
}

// Place one object at its date angle — the reference's System::SetDate.
function placeAt(distance: number, speed: number, offset: number, now: number): { x: number; y: number; angle: number } {
  const angle = now * speed + offset;
  const a = (angle * Math.PI) / 180;
  return {
    x: Math.sin(a) * distance,
    y: -Math.cos(a) * distance,
    angle,
  };
}

// Compute every object's position on the given date.
export function buildScene(
  system: System,
  masses: StarMasses,
  date: Date | null,
  seed = 1337,
): ScenePlacement {
  const now = date ? date.daysSinceEpoch() : 0;

  // The reference sums the mass and distance of every star in the system
  // (CalculatePeriods) — multi-star systems orbit their summed mass.
  let starMass = 0;
  let starDistance = 0;
  for (const star of system.stars) {
    starMass += masses.masses.get(star.sprite) ?? 0;
    starDistance += star.distance;
  }
  const numStars = system.stars.length;

  const stars: StarPlacement[] = [];
  for (const star of system.stars) {
    const speed = objectSpeed(star.distance, star.period, true, 0, numStars, starMass, starDistance);
    const placed = placeAt(star.distance, speed, star.offset, now);
    stars.push({ star, x: placed.x, y: placed.y });
  }

  const planets: PlanetPlacement[] = [];
  const moons: MoonPlacement[] = [];

  for (const planet of system.planets) {
    // Planets orbit the summed star mass.
    const speed = objectSpeed(planet.distance, planet.period, false, starMass, numStars, starMass, starDistance);
    const placed = placeAt(planet.distance, speed, planet.offset, now);
    planets.push({ planet, x: placed.x, y: placed.y, speed, angle: placed.angle, distance: planet.distance });

    // Moons — positioned relative to the parent planet, at the parent's mass.
    const parentMass = masses.masses.get(planet.sprite) ?? 0;
    for (const moon of planet.moons) {
      const moonSpeed = objectSpeed(moon.distance, moon.period, false, parentMass, numStars, starMass, starDistance);
      const moonPlaced = placeAt(moon.distance, moonSpeed, moon.offset, now);
      moons.push({
        planet,
        moon,
        x: placed.x + moonPlaced.x,
        y: placed.y + moonPlaced.y,
        distance: moon.distance,
        speed: moonSpeed,
        angle: moonPlaced.angle,
      });
    }
  }

  // Asteroids — regular ones placed in the wrap square (so tiling covers the
  // visible range), minables placed on a random ellipse at the belt radius.
  // Both carry the reference's dynamics fields so stepScene can move them.
  const rand = seededRandom(seed);
  const asteroids: AsteroidInstance[] = [];
  for (const asteroid of system.asteroids) {
    if (asteroid.minable) {
      // Minable::Place — a deterministic ellipse at the belt radius. The
      // debug-only ringRadius overrides the system belt (SPEC-0045): the
      // Eden system carries one ring per mineral, each at its own radius.
      const belt = asteroid.ringRadius ?? system.belt;
      for (let i = 0; i < asteroid.count; ++i) {
        const e = rand() * 0.6;
        let theta = rand();
        const curved = (Math.pow(Math.asin(theta * 2 - 1) / (0.5 * Math.PI), 3) + 1) * 0.5;
        theta = (e * curved + (1 - e) * theta) * 2 * Math.PI;
        const sMin = Math.max(0.4 * (1 + e), 0.8 * (1 - e));
        const sMax = Math.min(4 * (1 - e), 1.3 * (1 + e));
        const orbitScale = (sMin + rand() * (sMax - sMin)) * belt;
        // At periapsis, the object should have this velocity — its angular
        // momentum is velocity × scale / (1 + e) (Minable::Place).
        const maximumVelocity = (rand() + 2 * e) * 0.5 * asteroid.energy;
        const angularMomentum = (maximumVelocity * orbitScale) / (1 + e);
        // A random facing angle and spin rate.
        const angle = rand() * 360;
        const spin = (rand() * asteroid.energy - rand() * asteroid.energy) * CALM_SPIN;
        // A random direction for the angle of periapsis.
        const rotation = rand() * 2 * Math.PI;
        const radius = orbitScale / (1 + e * Math.cos(theta));
        asteroids.push({
          sprite: asteroid.sprite,
          name: asteroid.name,
          x: radius * Math.cos(theta + rotation),
          y: radius * Math.sin(theta + rotation),
          minable: true,
          vx: 0,
          vy: 0,
          angle,
          spin,
          eccentricity: e,
          theta,
          orbitScale,
          rotation,
          angularMomentum,
          radius,
        });
      }
    } else {
      // Regular asteroid — a random position in a square centered on the
      // origin, the reference's velocity and spin (AsteroidField::Asteroid).
      for (let i = 0; i < asteroid.count; ++i) {
        const x = rand() * WRAP - FIELD_HALF;
        const y = rand() * WRAP - FIELD_HALF;
        const angle = rand() * 360;
        const spin = (rand() * asteroid.energy - rand() * asteroid.energy) * CALM_SPIN;
        const a = (angle * Math.PI) / 180;
        const speed = rand() * asteroid.energy * CALM_DRIFT;
        asteroids.push({
          sprite: asteroid.sprite,
          name: asteroid.name,
          x,
          y,
          minable: false,
          vx: Math.sin(a) * speed,
          vy: -Math.cos(a) * speed,
          angle,
          spin,
          eccentricity: 0,
          theta: 0,
          orbitScale: 0,
          rotation: 0,
          angularMomentum: 0,
          radius: 0,
        });
      }
    }
  }

  return {
    stars,
    starMass,
    habitable: systemHabitableDistance(system, masses.habitable),
    planets,
    moons,
    belt: system.belt,
    asteroids,
    seed,
  };
}

// Advance one engine step of the scene — the reference's AsteroidField::Step
// (Asteroid::Step for the regular field, Minable::Move for the minables).
// The planets and moons do NOT move in flight: the reference re-places them
// from the date only when a system is entered (Engine::EnterSystem →
// GameData::SetDate; the date advances one day per jump), so mid-flight they
// stand at their entry-date positions (System.cpp:914-936). The buildScene
// placement is the whole of it; the date advance on system entry re-places
// them there.
export function stepScene(scene: ScenePlacement): void {
  for (const asteroid of scene.asteroids) {
    // Spin the object.
    asteroid.angle += asteroid.spin;
    if (asteroid.minable) {
      // Advance the object forward one step along its ellipse.
      asteroid.theta += asteroid.angularMomentum / (asteroid.radius * asteroid.radius);
      asteroid.radius = asteroid.orbitScale
        / (1 + asteroid.eccentricity * Math.cos(asteroid.theta));
      // The velocity this step's motion implies — the reference computes it
      // the same way (Minable::Move, Minable.cpp:299-302: velocity =
      // newPosition - position, "so that its motion blur will be rendered
      // correctly"). The target lock reads it (FlightScreen's asteroidLock),
      // so the fire assist leads an orbiting minable instead of chasing its
      // current position. Position stays ellipse-driven; vx/vy are derived
      // here for readers, never used to move the rock.
      const newX = asteroid.radius * Math.cos(asteroid.theta + asteroid.rotation);
      const newY = asteroid.radius * Math.sin(asteroid.theta + asteroid.rotation);
      asteroid.vx = newX - asteroid.x;
      asteroid.vy = newY - asteroid.y;
      asteroid.x = newX;
      asteroid.y = newY;
    } else {
      asteroid.x += asteroid.vx;
      asteroid.y += asteroid.vy;
      // Keep the position within the (centered) wrap square — the reference
      // wraps at [0, WRAP); the centered square has the same periodicity.
      if (asteroid.x < -FIELD_HALF) asteroid.x += WRAP;
      else if (asteroid.x >= FIELD_HALF) asteroid.x -= WRAP;
      if (asteroid.y < -FIELD_HALF) asteroid.y += WRAP;
      else if (asteroid.y >= FIELD_HALF) asteroid.y -= WRAP;
    }
  }
}