// Ship speed anchors — the measurement issue #7 proposes (SPEC-0008):
// pin the production movement derivations to the reference's formulas on
// the real data files, so the parity claim is executable and a regression
// fails a test instead of reading faster in play.
//
// What the anchors pin:
//   - the derivation chain (aggregateShipAttributes → physicsInputs →
//     makeShipPhysics) equals the reference formulas (Ship.cpp
//     InertialMass/Drag/DragForce/Acceleration/TurnRate/MaxVelocity) on
//     the aggregated attributes — for the fixed PARITY-INVENTORY #10 set
//     and for every human ship model;
//   - the aggregation equals the numbers recorded in the 2026-12-06 A/B
//     (docs/PARITY-INVENTORY.md #10);
//   - the dynamics' closed forms: the first step from rest changes the
//     velocity by Acceleration(), sustained thrust follows the exact
//     geometric approach to thrust/Drag() without overshooting it, and a
//     full turn rotates by a constant llround-quantized delta per step;
//   - the ship info movement display (computeShipInfo) equals the
//     ShipInfoDisplay.cpp formulas, and the displayed max speed equals
//     60 × the simulated MaxVelocity (u/s = u/step × 60).
//
// What the anchors do NOT measure (docs/integrity.md — gate honesty):
//   - the in-play perception comparison (which ship, which situation —
//     issue #7's repro question stays open with the owner);
//   - the reference's energy throttling / drift-stop, crew scaling,
//     afterburner and slowness damage (Ship.cpp DoMovement :5544-5580 —
//     recorded reductions, docs/LIMITS.md). The sweep asserts thrust > 0
//     on every model, where the afterburner fallbacks are inert;
//   - outfits outside the human catalog — the only catalog the production
//     outfitter loads (src/data/OutfitterData.ts:91-94);
//   - player-modified ships: the reference display reads the ship's live
//     aggregated attributes (ShipInfoDisplay.cpp:156), so a player ship
//     carrying a "cargo space" outfit (Cargo Expansion +15, Outfits
//     Expansion −20 — human/outfits.txt:327-353) would show the
//     aggregated cargo space, while computeShipInfo's fullMass reads the
//     base cargoSpace field (ShipInfo.ts:260). No default outfit list in
//     the shipped data carries those outfits (the sweep asserts the
//     aggregate equals the base field for every model), so the swept
//     models are unaffected; the modified-ship gap is recorded here, not
//     fixed — it is outside this measurement's scope.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import type { DataNode } from '../data/DataNode.ts';
import { parseShip, inheritFromBase, type Ship } from './Ship.ts';
import { parseOutfit, type Outfit } from './Outfit.ts';
import {
  resolveInstalledOutfits, aggregateShipAttributes, physicsInputs, computeShipInfo,
  type InstalledOutfit,
} from './ShipInfo.ts';
import {
  makeShipPhysics, createFlightState, stepFlight, speedOf, llround, NO_INPUT,
} from './FlightSim.ts';

// The reference's angle arithmetic (Angle.h:74-78, Angle.cpp:33-35).
const ANGLE_STEPS = 0x10000;
const DEG_TO_STEP = ANGLE_STEPS / 360;

// The four outfit catalogs the production outfitter loads
// (src/data/OutfitterData.ts:91-94).
function loadCatalog(): Map<string, Outfit> {
  const catalog = new Map<string, Outfit>();
  for (const file of ['outfits.txt', 'weapons.txt', 'engines.txt', 'power.txt']) {
    const root = parseData(readFileSync(`endless-sky/data/human/${file}`, 'utf8'));
    for (const node of root.children) {
      if (node.tokenOr(0) !== 'outfit') continue;
      const outfit = parseOutfit(node);
      if (outfit.name && !catalog.has(outfit.name)) catalog.set(outfit.name, outfit);
    }
  }
  return catalog;
}

// One base model from the real ships.txt (a node of exactly two tokens —
// the variant nodes carry a variant name as the third token).
function loadShip(name: string): Ship {
  const root = parseData(readFileSync('endless-sky/data/human/ships.txt', 'utf8'));
  for (const node of root.children) {
    if (node.tokenOr(0) === 'ship' && node.tokenOr(1) === name && node.getSize() === 2) {
      return parseShip(node);
    }
  }
  throw new Error(`ship "${name}" not found in data/human/ships.txt`);
}

// Every ship node in the real ships.txt, variants merged onto their bases
// the way production loads them (src/data/FleetData.ts:255-277: the base
// models first, then each variant parsed and inheritFromBase'd onto its
// base, keyed by its variant name).
function loadHumanShips(): { name: string; ship: Ship }[] {
  const root = parseData(readFileSync('endless-sky/data/human/ships.txt', 'utf8'));
  const bases = new Map<string, Ship>();
  const ships: { name: string; ship: Ship }[] = [];
  const variants: { name: string; baseName: string; node: DataNode }[] = [];
  for (const node of root.children) {
    if (node.tokenOr(0) !== 'ship') continue;
    if (node.getSize() >= 3) {
      variants.push({ name: node.tokenOr(2) || node.tokenOr(1), baseName: node.tokenOr(1), node });
      continue;
    }
    const ship = parseShip(node);
    if (!ship.isValid) continue;
    bases.set(ship.name, ship);
    ships.push({ name: ship.name, ship });
  }
  for (const { name, baseName, node } of variants) {
    const ship = parseShip(node);
    if (!ship.isValid) continue;
    const base = bases.get(baseName);
    if (base) inheritFromBase(ship, base);
    ships.push({ name, ship });
  }
  return ships;
}

// The reference's values on the aggregated attributes — transcriptions of
// the reference formulas with their citations. The independence of the
// anchor: the formulas are transcribed from the reference source (the A/B
// in docs/PARITY-INVENTORY.md #10 transcribed them line-by-line too), the
// aggregation is pinned to the recorded numbers (REQ-0008.2), and the
// dynamics anchors use closed forms (the terminal velocity's
// "v × drag == thrust", Ship.cpp:3786-3790).
function referenceMovement(ship: Ship, installed: InstalledOutfit[]) {
  const ag = aggregateShipAttributes(ship, installed);
  const get = (key: string) => ag.get(key) ?? 0;

  // Ship::Mass()'s attribute term (Ship.cpp:3726-3729): the base mass plus
  // every outfit's mass × count (Outfit.cpp:689). The `|| ship.mass`
  // fallback mirrors physicsInputs (ShipInfo.ts:80).
  const baseMass = get('mass') || ship.mass;
  // ShipAttributeCache.cpp:309-312 — the reductions and multipliers are
  // 1 + the summed attribute.
  const dragReduction = 1 + get('drag reduction');
  const accelerationMult = 1 + get('acceleration multiplier');
  const inertiaReduction = 1 + get('inertia reduction');
  const turnMult = 1 + get('turn multiplier');
  // Ship::InertialMass (Ship.cpp:3734-3737).
  const inertialMass = baseMass / inertiaReduction;
  const rawDrag = get('drag') || ship.drag;
  const unclampedDrag = rawDrag / dragReduction;
  // Ship::Drag (Ship.cpp:3643-3648) — the drag can be no greater than the
  // (inertial) mass.
  const drag = unclampedDrag >= inertialMass ? inertialMass : unclampedDrag;
  // Ship::DragForce (Ship.cpp:3679-3684) — the drag over the mass, up to 1.
  const dragForce = unclampedDrag >= inertialMass ? 1 : unclampedDrag / inertialMass;
  const thrust = get('thrust');
  const turn = get('turn');
  // Ship::Acceleration (Ship.cpp:3763-3767) and Ship::TurnRate
  // (Ship.cpp:3741-3744). (The afterburner fallbacks — the reference uses
  // them when thrust is 0 — are inert on this catalog: the sweep asserts
  // thrust > 0 on every model.)
  const acceleration = thrust / inertialMass * accelerationMult;
  const turnRate = turn / inertialMass * turnMult;
  // Ship::MaxVelocity (Ship.cpp:3786-3794) — thrust / Drag.
  const maxVelocity = drag > 0 && thrust > 0 ? thrust / drag : 0;

  // ShipInfoDisplay.cpp — the movement display.
  const emptyMass = baseMass / inertiaReduction; // :235, :294
  const fullMass = (baseMass + get('cargo space')) / inertiaReduction; // :259, :296
  const mainThrust = thrust || get('afterburner thrust'); // :261-263
  const maxSpeed = drag > 0 && mainThrust > 0 ? 60 * mainThrust / drag : 0; // :273-274
  const accelerationFull = fullMass > 0 && mainThrust > 0
    ? 3600 * mainThrust * accelerationMult / fullMass : 0; // :306-308
  const accelerationEmpty = emptyMass > 0 && mainThrust > 0
    ? 3600 * mainThrust * accelerationMult / emptyMass : 0;
  const turnFull = fullMass > 0 ? 60 * turn * turnMult / fullMass : 0; // :326-328
  const turnEmpty = emptyMass > 0 ? 60 * turn * turnMult / emptyMass : 0;

  return {
    inertialMass, dragForce, acceleration, turnRate, maxVelocity,
    display: { emptyMass, fullMass, maxSpeed, accelerationFull, accelerationEmpty, turnFull, turnEmpty },
  };
}

const CATALOG = loadCatalog();

// The A/B set of docs/PARITY-INVENTORY.md #10 (2026-12-06), from the real
// data files. The recorded aggregates are (mass, drag, thrust, turn,
// reverse thrust).
const FIXED_SHIPS = ['Shuttle', 'Blackbird', 'Hauler'] as const;
const RECORDED_AGGREGATES: Record<string, [number, number, number, number, number]> = {
  Shuttle: [192, 1.8, 24.075, 552, 0],
  Blackbird: [734, 6.2, 69.9, 1699.5, 0],
  Hauler: [822.8, 9.8, 38.85, 1699.5, 21.75],
};

describe('ship speed anchors — the fixed A/B set (SPEC-0008)', () => {
  it('aggregates to the recorded A/B numbers (REQ-0008.2)', () => {
    for (const name of FIXED_SHIPS) {
      const ship = loadShip(name);
      const installed = resolveInstalledOutfits(ship, CATALOG);
      const ag = aggregateShipAttributes(ship, installed);
      const [mass, drag, thrust, turn, reverseThrust] = RECORDED_AGGREGATES[name];
      expect(ag.get('mass') ?? 0, name).toBeCloseTo(mass, 6);
      expect(ag.get('drag') ?? 0, name).toBeCloseTo(drag, 6);
      expect(ag.get('thrust') ?? 0, name).toBeCloseTo(thrust, 6);
      expect(ag.get('turn') ?? 0, name).toBeCloseTo(turn, 6);
      expect(ag.get('reverse thrust') ?? 0, name).toBeCloseTo(reverseThrust, 6);
    }
  });

  it('derives the reference formulas through the production chain (REQ-0008.1)', () => {
    for (const name of FIXED_SHIPS) {
      const ship = loadShip(name);
      const installed = resolveInstalledOutfits(ship, CATALOG);
      const phys = makeShipPhysics(physicsInputs(ship, installed));
      const ref = referenceMovement(ship, installed);
      expect(phys.mass, name).toBeCloseTo(ref.inertialMass, 9);
      expect(phys.dragForce, name).toBeCloseTo(ref.dragForce, 9);
      expect(phys.acceleration, name).toBeCloseTo(ref.acceleration, 9);
      expect(phys.turnRate, name).toBeCloseTo(ref.turnRate, 9);
      expect(phys.maxVelocity, name).toBeCloseTo(ref.maxVelocity, 9);
    }
    // The Shuttle's recorded derived values (PARITY-INVENTORY #10):
    // acceleration 0.12539 u/step², turn rate 2.875 °/step.
    const shuttle = loadShip('Shuttle');
    const phys = makeShipPhysics(physicsInputs(shuttle, resolveInstalledOutfits(shuttle, CATALOG)));
    expect(phys.acceleration).toBeCloseTo(0.12539, 4);
    expect(phys.turnRate).toBeCloseTo(2.875, 6);
  });

  it('displays the reference movement formulas (REQ-0008.5)', () => {
    for (const name of FIXED_SHIPS) {
      const ship = loadShip(name);
      const installed = resolveInstalledOutfits(ship, CATALOG);
      const info = computeShipInfo(ship, installed);
      const ref = referenceMovement(ship, installed);
      expect(info.emptyMass, name).toBeCloseTo(ref.display.emptyMass, 6);
      expect(info.fullMass, name).toBeCloseTo(ref.display.fullMass, 6);
      expect(info.maxSpeed, name).toBeCloseTo(ref.display.maxSpeed, 6);
      expect(info.accelerationFull, name).toBeCloseTo(ref.display.accelerationFull, 6);
      expect(info.accelerationEmpty, name).toBeCloseTo(ref.display.accelerationEmpty, 6);
      expect(info.turnFull, name).toBeCloseTo(ref.display.turnFull, 6);
      expect(info.turnEmpty, name).toBeCloseTo(ref.display.turnEmpty, 6);
      // The speedometer agrees with the simulation: u/s = u/step × 60.
      const phys = makeShipPhysics(physicsInputs(ship, installed));
      expect(info.maxSpeed, name).toBeCloseTo(60 * phys.maxVelocity, 6);
    }
  });
});

describe('ship speed anchors — the dynamics closed forms (SPEC-0008)', () => {
  it('the first step from rest changes the velocity by Acceleration() (REQ-0008.3)', () => {
    for (const name of FIXED_SHIPS) {
      const ship = loadShip(name);
      const phys = makeShipPhysics(physicsInputs(ship, resolveInstalledOutfits(ship, CATALOG)));
      // Facing 0 is up — the unit table reads (0, −1) (clock orientation).
      const state = createFlightState(0, 0, 0);
      stepFlight(state, { ...NO_INPUT, thrust: true }, phys);
      // The first drag term is zero (v = 0) and the fudge is 1 (the drag
      // vector is collinear with the thrust), so Δv = Acceleration() along
      // the facing (Ship.cpp:5611-5621).
      expect(state.vx, name).toBeCloseTo(0, 10);
      expect(state.vy, name).toBeCloseTo(-phys.acceleration, 10);
      expect(state.speed, name).toBeCloseTo(phys.acceleration, 10);
    }
  });

  it('sustained full thrust follows the geometric approach to thrust/Drag() (REQ-0008.3)', () => {
    for (const name of FIXED_SHIPS) {
      const ship = loadShip(name);
      const phys = makeShipPhysics(physicsInputs(ship, resolveInstalledOutfits(ship, CATALOG)));
      // Collinear thrust with no turn input: the fudge stays 1 and the
      // velocity follows the exact linear recurrence v' = v(1 − r) + a,
      // r = dragForce × accelerationMult — so the speed is
      // terminal × (1 − (1 − r)^n), monotone, and never passes the
      // terminal velocity thrust/Drag() (Ship.cpp:3786-3794, :5611-5642).
      const r = phys.dragForce * phys.accelerationMult;
      const steps = 600;
      const state = createFlightState(0, 0, 0);
      let prev = 0;
      let monotone = true;
      let overshoot = 0;
      for (let i = 0; i < steps; i += 1) {
        stepFlight(state, { ...NO_INPUT, thrust: true }, phys);
        const v = speedOf(state);
        if (v < prev - 1e-12) monotone = false;
        if (v > phys.maxVelocity + 1e-9) overshoot += 1;
        prev = v;
      }
      expect(monotone, name).toBe(true);
      expect(overshoot, name).toBe(0);
      expect(prev, name).toBeCloseTo(phys.maxVelocity * (1 - Math.pow(1 - r, steps)), 6);
      // The recorded gap check: even the slowest-converging ship of the set
      // keeps over 99% of its terminal velocity after 600 steps.
      expect(prev / phys.maxVelocity, name).toBeGreaterThan(0.99);
    }
  });

  it('a full turn rotates by a constant quantized delta per step (REQ-0008.4)', () => {
    for (const name of FIXED_SHIPS) {
      const ship = loadShip(name);
      const phys = makeShipPhysics(physicsInputs(ship, resolveInstalledOutfits(ship, CATALOG)));
      // Body::Turn adds the delta through the quantizing Angle(double)
      // (Body.cpp:166-168 → Angle.cpp:79-86): every step's delta is
      // llround(turnRate × 65536/360) whole angle steps — constant across
      // steps, and within half a step of the unquantized rate.
      const expectedDelta = llround(phys.turnRate * DEG_TO_STEP);
      const halfStepDegrees = 0.5 * 360 / ANGLE_STEPS;
      expect(Math.abs(expectedDelta / DEG_TO_STEP - phys.turnRate), name)
        .toBeLessThanOrEqual(halfStepDegrees);
      const state = createFlightState(0, 0, 0);
      let prevFacing = state.facing;
      for (let i = 0; i < 100; i += 1) {
        stepFlight(state, { ...NO_INPUT, turn: 1 }, phys);
        let delta = state.facing - prevFacing;
        if (delta < 0) delta += ANGLE_STEPS;
        expect(delta, `${name} step ${i}`).toBe(expectedDelta);
        prevFacing = state.facing;
      }
    }
  });
});

describe('ship speed anchors — the whole human catalog (SPEC-0008)', () => {
  it('sweeps every human ship model — zero divergence vs the reference formulas (REQ-0008.6)', () => {
    const ships = loadHumanShips();
    // The ship nodes in data/human/ships.txt at the pinned submodule
    // (0.11.4), variants merged onto their bases. A pin bump updates this
    // count deliberately.
    expect(ships.length).toBe(74);
    const mismatches: string[] = [];
    for (const { name, ship } of ships) {
      const warnings: string[] = [];
      const installed = resolveInstalledOutfits(ship, CATALOG, (m) => warnings.push(m));
      if (warnings.length) {
        mismatches.push(`${name}: ${warnings.length} outfit resolution warnings`);
        continue;
      }
      const ref = referenceMovement(ship, installed);
      const phys = makeShipPhysics(physicsInputs(ship, installed));
      const info = computeShipInfo(ship, installed);
      const check = (label: string, ours: number, expected: number, tol: number): void => {
        if (!(Math.abs(ours - expected) <= tol)) {
          mismatches.push(`${name}: ${label} ours=${ours} ref=${expected}`);
        }
      };
      check('inertialMass', phys.mass, ref.inertialMass, 1e-9);
      check('dragForce', phys.dragForce, ref.dragForce, 1e-9);
      check('acceleration', phys.acceleration, ref.acceleration, 1e-9);
      check('turnRate', phys.turnRate, ref.turnRate, 1e-9);
      check('maxVelocity', phys.maxVelocity, ref.maxVelocity, 1e-9);
      check('display maxSpeed', info.maxSpeed, ref.display.maxSpeed, 1e-6);
      check('display accelerationFull', info.accelerationFull, ref.display.accelerationFull, 1e-6);
      check('display accelerationEmpty', info.accelerationEmpty, ref.display.accelerationEmpty, 1e-6);
      check('display turnFull', info.turnFull, ref.display.turnFull, 1e-6);
      check('display turnEmpty', info.turnEmpty, ref.display.turnEmpty, 1e-6);
      check('speedometer = 60 × maxVelocity', info.maxSpeed, 60 * phys.maxVelocity, 1e-6);
      // The afterburner fallbacks are inert where thrust > 0 (Ship.cpp:3765,
      // :3792); every human model states thrust.
      const ag = aggregateShipAttributes(ship, installed);
      if (!((ag.get('thrust') ?? 0) > 0)) mismatches.push(`${name}: no thrust attribute`);
      // The display's full-mass reading assumes no cargo-space outfit is
      // installed by default (the header records the modified-ship gap).
      const cargoDelta = Math.abs((ag.get('cargo space') ?? 0) - ship.cargoSpace);
      if (cargoDelta > 1e-9) {
        mismatches.push(`${name}: aggregated cargo space ${ag.get('cargo space')} ≠ base ${ship.cargoSpace}`);
      }
    }
    expect(mismatches).toEqual([]);
  });

  it('degenerate inputs stay finite — the reference divides without a guard', () => {
    // Ship.cpp:3734-3737 divides Mass by the inertia reduction without a
    // guard, so a zero-mass input gives NaN/inf downstream; makeShipPhysics
    // keeps both denominators positive (FlightSim.ts:203-213 — the recorded
    // guard). No swept model hits this path (the sweep's mass check above).
    const phys = makeShipPhysics({
      emptyMass: 0, drag: 0, thrust: 10, reverseThrust: 0, turn: 0,
      accelerationMult: 1, turnMult: 1, inertiaReduction: 0, dragReduction: 0,
    });
    for (const value of [phys.mass, phys.dragForce, phys.acceleration, phys.turnRate, phys.maxVelocity]) {
      expect(Number.isFinite(value)).toBe(true);
    }
  });
});