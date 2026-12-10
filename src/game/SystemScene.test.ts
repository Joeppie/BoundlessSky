import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import { parseSystem } from './System.ts';
import { parseStarMasses } from '../data/StarsData.ts';
import { parseMinables } from '../data/MinablesData.ts';
import { buildScene, objectPeriod, stepScene } from './SystemScene.ts';
import { createFlightState, makeShipPhysics, stepFlight } from './FlightSim.ts';
import { ASTEROID_BOARD_RADIUS, boardApproachSteer, boardClosingSpeed, stepTethered, STEPS_PER_SECOND } from './AsteroidOps.ts';
import { Date } from '../util/Date.ts';

function loadRutilicus() {
  const root = parseData(readFileSync('endless-sky/data/map systems.txt', 'utf8'));
  const node = root.children.find(n => n.tokenOr(0) === 'system' && n.tokenOr(1) === 'Rutilicus');
  if (!node) throw new Error('Rutilicus not found');
  const starRoot = parseData(readFileSync('endless-sky/data/stars.txt', 'utf8'));
  const starMasses = parseStarMasses(starRoot);
  const harvestRoot = parseData(readFileSync('endless-sky/data/harvesting.txt', 'utf8'));
  const minables = parseMinables(harvestRoot);
  const system = parseSystem(node, {
    resolveMinable: (name) => minables.get(name)?.sprite ?? null,
  });
  return { system, starMasses };
}

describe('SystemScene (the real Rutilicus system)', () => {
  const { system, starMasses } = loadRutilicus();
  // The start date from the start scenario (starts.txt: "date 16 11 3013").
  const date = new Date(16, 11, 3013);
  const scene = buildScene(system, starMasses, date, 1337);

  it('computes the star mass from the real file', () => {
    expect(scene.starMass).toBeCloseTo(3906.25, 2);
  });

  it('sums the system habitable distance from the star sprites (SPEC-0005)', () => {
    // Rutilicus is a single star/g5 system; star/g5's habitable distance in
    // stars.txt is 625. This feeds the hyperspace extra arrival distance.
    expect(scene.habitable).toBeCloseTo(625, 6);
  });

  it('places every planet at the reference SetDate position', () => {
    // Planets are placed by date + star mass, in the reference's clock
    // orientation. The New Boston anchor is pinned exactly (the reference
    // formula: angle = daysSinceEpoch * 360 / sqrt(distance^3 / starMass)).
    const newBoston = scene.planets.find(p => p.planet.name === 'New Boston')!;
    const dist = Math.hypot(newBoston.x, newBoston.y);
    expect(dist).toBeCloseTo(513.86, 1);

    // The moon distance and parent tracking.
    const gas14 = scene.planets.find(p => p.planet.sprite === 'planet/gas14')!;
    const ice7b = scene.moons.find(m => m.moon.sprite === 'planet/ice7-b')!;
    expect(ice7b.planet).toBe(gas14.planet);
    const mDist = Math.hypot(ice7b.x - gas14.x, ice7b.y - gas14.y);
    expect(mDist).toBeCloseTo(249, 1);

    const gas16b = scene.planets.find(p => p.planet.sprite === 'planet/gas16-b')!;
    const ganymede = scene.moons.find(m => m.moon.sprite === 'planet/ganymede')!;
    const rock0 = scene.moons.find(m => m.moon.sprite === 'planet/rock0')!;
    expect(Math.hypot(ganymede.x - gas16b.x, ganymede.y - gas16b.y)).toBeCloseTo(237, 1);
    expect(Math.hypot(rock0.x - gas16b.x, rock0.y - gas16b.y)).toBeCloseTo(356, 1);
  });

  it('reads the asteroids and minables — 76 regular, 30 minables', () => {
    const regular = scene.asteroids.filter(a => !a.minable);
    const minables = scene.asteroids.filter(a => a.minable);
    expect(regular.length).toBe(76);
    expect(minables.length).toBe(30);
    // Sprites match the real files.
    expect(regular[0].sprite).toBe('asteroid/small rock/spin');
    expect(minables.some(a => a.sprite === 'asteroid/gold/spin')).toBe(true);
  });

  it('is deterministic per seed and date', () => {
    const again = buildScene(system, starMasses, date, 1337);
    expect(again.planets.map(p => [p.x, p.y])).toEqual(scene.planets.map(p => [p.x, p.y]));
    expect(again.asteroids.map(a => [a.x, a.y])).toEqual(scene.asteroids.map(a => [a.x, a.y]));
  });

  it('holds the planets and moons static in flight — the reference re-places them only on system entry', () => {
    // Engine::EnterSystem advances the date and GameData::SetDate re-places
    // every system's objects (Engine.cpp:1478, :1510; System.cpp:914-936);
    // nothing re-places them mid-flight — the bodies stand at their
    // entry-date positions while the ship flies. The asteroids keep moving
    // (AsteroidField::Step runs every frame).
    const planetsBefore = scene.planets.map(p => ({ x: p.x, y: p.y, angle: p.angle }));
    const moonsBefore = scene.moons.map(m => ({ x: m.x, y: m.y, angle: m.angle }));
    const regular = scene.asteroids.filter(a => !a.minable);
    const asteroidBefore = { x: regular[0].x, y: regular[0].y };
    for (let i = 0; i < 600; i++) stepScene(scene);
    scene.planets.forEach((p, i) => {
      expect(p.x, `planet ${i} x`).toBeCloseTo(planetsBefore[i].x, 9);
      expect(p.y, `planet ${i} y`).toBeCloseTo(planetsBefore[i].y, 9);
      expect(p.angle, `planet ${i} angle`).toBe(planetsBefore[i].angle);
    });
    scene.moons.forEach((m, i) => {
      expect(m.x, `moon ${i} x`).toBeCloseTo(moonsBefore[i].x, 9);
      expect(m.y, `moon ${i} y`).toBeCloseTo(moonsBefore[i].y, 9);
      expect(m.angle, `moon ${i} angle`).toBe(moonsBefore[i].angle);
    });
    // The field still steps.
    expect(regular[0].x === asteroidBefore.x && regular[0].y === asteroidBefore.y).toBe(false);
  });

  it('places regular asteroids in a square centered on the origin', () => {
    const regular = scene.asteroids.filter(a => !a.minable);
    for (const a of regular) {
      expect(Math.abs(a.x)).toBeLessThanOrEqual(2048);
      expect(Math.abs(a.y)).toBeLessThanOrEqual(2048);
    }
  });

  it('places minables near the belt radius (the reference ellipse)', () => {
    for (const minable of scene.asteroids.filter(a => a.minable)) {
      const d = Math.hypot(minable.x, minable.y);
      // Reference allows 0.4..4x the belt radius depending on eccentricity.
      expect(d).toBeGreaterThan(0.3 * scene.belt);
      expect(d).toBeLessThan(4.2 * scene.belt);
    }
  });
});

describe('objectPeriod', () => {
  it('falls back to 10 days when the mass is unknown (the reference)', () => {
    expect(objectPeriod(513.86, 0).fallback).toBe(true);
    expect(objectPeriod(513.86, 3906.25).fallback).toBe(false);
  });
});

describe('the reference placement rules (System::CalculatePeriods / SetDate)', () => {
  // A synthetic system exercising the rules the real files rarely show:
  // two stars (multi-star mass summing), an offset, an explicit period and
  // a distance-0 object (the reference keeps it at the center).
  const text = [
    'system Test',
    '\tpos 0 0',
    '\tgovernment Test',
    '\tobject',
    '\t\tsprite star/g5',
    '\tobject',
    '\t\tsprite star/o0',
    '\t\tdistance 100',
    '\t\toffset 180',
    '\tobject "Center"',
    '\t\tsprite planet/rock0',
    '\t\tdistance 0',
    '\tobject "P"',
    '\t\tsprite planet/cloud6',
    '\t\tdistance 513.86',
    '\t\tperiod 100',
    '\t\toffset 90',
    '\tasteroids "small rock" 2 2.0',
    '\tminables copper 1 2.0',
  ].join('\n');

  const starRoot = parseData(readFileSync('endless-sky/data/stars.txt', 'utf8'));
  const starMasses = parseStarMasses(starRoot);
  const harvestRoot = parseData(readFileSync('endless-sky/data/harvesting.txt', 'utf8'));
  const minables = parseMinables(harvestRoot);
  const system = parseSystem(parseData(text).children[0], {
    resolveMinable: (name) => minables.get(name)?.sprite ?? null,
  });

  it('reads both stars and the map position', () => {
    expect(system.stars.map(s => s.sprite)).toEqual(['star/g5', 'star/o0']);
    expect(system.stars[1].offset).toBe(180);
    expect(system.sprite).toBe('star/g5');
    expect(system.pos).toEqual({ x: 0, y: 0 });
  });

  it('sums the star masses for the orbital periods (the reference)', () => {
    const scene = buildScene(system, starMasses, new Date(16, 11, 3013), 1337);
    // g5 = 3906.25, o0 = 85750 — the summed mass drives every planet period.
    expect(scene.starMass).toBeCloseTo(3906.25 + 85750, 2);
    // Two stars: they orbit their summed mass at the summed star distance.
    expect(scene.stars.length).toBe(2);
    const second = scene.stars[1];
    expect(Math.hypot(second.x, second.y)).toBeCloseTo(100, 6);
  });

  it('keeps distance-0 objects at the system center', () => {
    const scene = buildScene(system, starMasses, new Date(16, 11, 3013), 1337);
    const center = scene.planets.find(p => p.planet.name === 'Center')!;
    expect(center).toBeDefined();
    expect(center.x).toBeCloseTo(0, 6);
    expect(center.y).toBeCloseTo(0, 6);
  });

  it('honors the explicit period and the offset', () => {
    const date = new Date(1, 1, 1);
    const scene = buildScene(system, starMasses, date, 1337);
    const p = scene.planets.find(pl => pl.planet.name === 'P')!;
    // Explicit period 100 → speed 3.6°/day.
    expect(p.speed).toBeCloseTo(3.6, 6);
    // The offset shifts the angle: angle = daysSinceEpoch × speed + offset,
    // position = angle.Unit() × distance (clock orientation).
    const now = date.daysSinceEpoch();
    const expectedAngle = (now * 3.6 + 90) * Math.PI / 180;
    expect(p.x).toBeCloseTo(Math.sin(expectedAngle) * 513.86, 6);
    expect(p.y).toBeCloseTo(-Math.cos(expectedAngle) * 513.86, 6);
    // One full period later, the object is back at the same place.
    const d = new Date(1, 1, 1);
    d.advance(100);
    const after = buildScene(system, starMasses, d, 1337);
    const p2 = after.planets.find(pl => pl.planet.name === 'P')!;
    expect(p2.x).toBeCloseTo(p.x, 6);
    expect(p2.y).toBeCloseTo(p.y, 6);
  });
});

describe('stepScene (the reference AsteroidField::Step / Minable::Move)', () => {
  const text = [
    'system Test',
    '\tobject',
    '\t\tsprite star/g5',
    '\tasteroids "small rock" 3 2.0',
    '\tminables copper 2 2.0',
  ].join('\n');
  const starRoot = parseData(readFileSync('endless-sky/data/stars.txt', 'utf8'));
  const starMasses = parseStarMasses(starRoot);
  const harvestRoot = parseData(readFileSync('endless-sky/data/harvesting.txt', 'utf8'));
  const minables = parseMinables(harvestRoot);
  const system = parseSystem(parseData(text).children[0], {
    resolveMinable: (name) => minables.get(name)?.sprite ?? null,
  });
  const scene = buildScene(system, starMasses, new Date(16, 11, 3013), 1337);

  it('moves the regular asteroids on their velocity and spin', () => {
    const regular = scene.asteroids.filter(a => !a.minable);
    expect(regular.length).toBe(3);
    const before = regular.map(a => ({ x: a.x, y: a.y, angle: a.angle }));
    stepScene(scene);
    regular.forEach((a, i) => {
      // The reference: position += velocity, angle += spin (one step).
      expect(a.x).toBeCloseTo(before[i].x + a.vx, 6);
      expect(a.y).toBeCloseTo(before[i].y + a.vy, 6);
      expect(a.angle).toBeCloseTo(before[i].angle + a.spin, 6);
      // The velocity magnitude is bounded by the energy level.
      expect(Math.hypot(a.vx, a.vy)).toBeLessThanOrEqual(2.0 + 1e-9);
    });
  });

  it('advances the minables along their ellipses', () => {
    const mine = scene.asteroids.filter(a => a.minable);
    expect(mine.length).toBe(2);
    const beforeTheta = mine.map(a => a.theta);
    // The theta increment uses the radius from BEFORE the step (the reference
    // advances theta first, then recomputes the radius from the ellipse).
    const beforeRadius = mine.map(a => a.radius);
    stepScene(scene);
    mine.forEach((a, i) => {
      // The reference: theta += angularMomentum / radius², then the radius is
      // recomputed from the ellipse equation.
      expect(a.theta).toBeCloseTo(beforeTheta[i] + a.angularMomentum / (beforeRadius[i] * beforeRadius[i]), 9);
      const expectedRadius = a.orbitScale / (1 + a.eccentricity * Math.cos(a.theta));
      expect(a.radius).toBeCloseTo(expectedRadius, 9);
      expect(a.x).toBeCloseTo(a.radius * Math.cos(a.theta + a.rotation), 9);
      expect(a.y).toBeCloseTo(a.radius * Math.sin(a.theta + a.rotation), 9);
    });
  });

  it('carries the per-step orbital velocity of a minable (the reference Minable::Move)', () => {
    const mine = scene.asteroids.filter(a => a.minable);
    const before = mine.map(a => ({ x: a.x, y: a.y }));
    stepScene(scene);
    mine.forEach((a, i) => {
      // Minable.cpp:301 — velocity = newPosition - position: the step's
      // displacement along the ellipse. The target lock reads it, so the
      // assist leads an orbiting minable. Before this the minable's vx/vy
      // read zero and the lead fell back to the current position.
      expect(a.vx).toBeCloseTo(a.x - before[i].x, 9);
      expect(a.vy).toBeCloseTo(a.y - before[i].y, 9);
      // The rock is actually moving along its orbit (not a stale zero).
      expect(Math.hypot(a.vx, a.vy)).toBeGreaterThan(0);
    });
  });

  it('wraps the regular asteroids inside the field square', () => {
    const regular = scene.asteroids.filter(a => !a.minable);
    // Put one asteroid at the edge of the field moving outward.
    const edge = regular[0];
    edge.x = 2047;
    edge.y = 0;
    edge.vx = 5;
    edge.vy = 0;
    stepScene(scene);
    expect(edge.x).toBeCloseTo(-2044, 6);
  });
});

describe('the boarding approach on the real field (SPEC-0030 REQ-0030.4)', () => {
  // The owner's complaint, 2026-12-10: the asteroids themselves orbit — the
  // minables ride their belt ellipses — and the weapon-lock-style pursuit
  // could never land on them. The approach's steering matches the rock's
  // motion instead; this pin runs it against the real field: a real
  // minable's real ellipse motion, stepped by the real stepScene.
  it('lands on a real minable\'s orbit — the owner\'s orbiting asteroids', () => {
    const { system, starMasses } = loadRutilicus();
    const scene = buildScene(system, starMasses, new Date(16, 11, 3013), 1337);
    // One step first: a minable carries its step displacement as velocity
    // from its first step (Minable::Move) — a build-time rock reads zero.
    stepScene(scene);
    const minables = scene.asteroids.filter(a => a.minable);
    const speed = (a: { vx: number; vy: number }) => Math.hypot(a.vx, a.vy);
    // The fastest minable — the owner's "quickly moving asteroids".
    const target = minables.reduce((best, a) => (speed(a) > speed(best) ? a : best));
    // The Shuttle's real values (FlightSim.test.ts's fixture) — the physics
    // the approach's pins run on.
    const physics = makeShipPhysics({
      emptyMass: 192, drag: 1.8, thrust: 24.075, reverseThrust: 0, turn: 552,
      accelerationMult: 1, turnMult: 1, inertiaReduction: 1, dragReduction: 1,
    });
    // The ship 800u out, at rest, facing the rock (the rock at -y from it).
    const state = createFlightState(target.x, target.y + 800, 0);
    const startClosing = boardClosingSpeed(800);
    let steps = 0;
    let landed = false;
    let maxRel = 0;
    for (; steps < 60 * 60; steps += 1) {
      stepScene(scene);
      const dist = Math.hypot(target.x - state.x, target.y - state.y);
      // The view reads the closing from the distance each step (REQ-0030.4).
      stepFlight(state, boardApproachSteer(state, physics, target, boardClosingSpeed(dist)), physics);
      maxRel = Math.max(maxRel, Math.hypot(state.vx - target.vx, state.vy - target.vy));
      const newDist = Math.hypot(target.x - state.x, target.y - state.y);
      if (newDist <= ASTEROID_BOARD_RADIUS) {
        landed = true;
        break;
      }
    }
    expect(landed,
      `the approach lands on the real minable orbit within the 60 s budget (${steps} steps)`).toBe(true);
    // Gentle: the relative speed never exceeds the opening closing (the
    // distance-read ceiling) plus the tracking slack — a ram reads above it.
    expect(maxRel).toBeLessThanOrEqual(startClosing / STEPS_PER_SECOND + 2);
  });
});
