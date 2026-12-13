// The departure flight check (SPEC-0042, issue #90) — the reference's
// Ship::FlightCheck error conditions (Ship.cpp:1650-1690): the six blocking
// checks in the reference's order, the quantities the reference's
// ShipAttributeCache derives, and the served data's own ships.
//
// Two fixture sources, the repo's idiom: hand-built attribute maps for each
// condition (the check reads the aggregate — base attributes plus installed
// outfits × count, so a map-only ship is the whole input), and the real
// human/ships.txt + the four outfit files for the stock sweep and the
// owner's repro (ShipInfo.test.ts's catalog shape, ShipSpeedAnchors.test.ts's
// variant-merge loader).

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Ship, parseShip, inheritFromBase } from './Ship.ts';
import { parseData } from '../data/DataParser.ts';
import type { DataNode } from '../data/DataNode.ts';
import { parseOutfit, type Outfit } from './Outfit.ts';
import { resolveOwnedOutfits } from './ShipInfo.ts';
import { shipFlightCheck } from './FlightCheck.ts';

// A hand-built ship: the attributes map is the whole aggregate (no installed
// outfits), the named fields stay at the Ship's zeros.
function fixture(attributes: Record<string, number>): Ship {
  const ship = new Ship();
  ship.name = 'Fixture';
  ship.attributes = attributes;
  return ship;
}

const check = (attributes: Record<string, number>, cargoUsed = 0): string | null =>
  shipFlightCheck(fixture(attributes), [], cargoUsed);

// A ship that can fly: thrust, turn, a battery, bunks, mass and dissipation.
const FLYING = {
  thrust: 10,
  turn: 10,
  'energy capacity': 10,
  bunks: 1,
  mass: 100,
  'heat dissipation': 0.5,
};

describe('shipFlightCheck (hand-built fixtures)', () => {
  it('an outfitted ship flies — no error', () => {
    expect(check({ ...FLYING })).toBeNull();
  });

  it('no thruster! — and the reverse/afterburner exemptions', () => {
    const { thrust: _thrust, ...noThrust } = FLYING;
    expect(check(noThrust)).toBe('no thruster!');
    // The reference counts reverse thrust and afterburner thrust too
    // (Ship.cpp:1681-1682) — either exempts the ship.
    expect(check({ ...noThrust, 'reverse thrust': 5 })).toBeNull();
    expect(check({ ...noThrust, 'afterburner thrust': 5 })).toBeNull();
  });

  it('no steering! — turn alone gates it', () => {
    const { turn: _turn, ...noTurn } = FLYING;
    expect(check(noTurn)).toBe('no steering!');
  });

  it('no energy! — and the solar/generation exemptions', () => {
    const { 'energy capacity': _battery, ...noBattery } = FLYING;
    expect(check(noBattery)).toBe('no energy!');
    expect(check({ ...noBattery, 'solar collection': 5 })).toBeNull();
    expect(check({ ...noBattery, 'energy generation': 5 })).toBeNull();
    // Generation less consumption (Ship.cpp:1655): a consumption past the
    // generation zeroes the budget back out.
    expect(check({ ...noBattery, 'energy generation': 5, 'energy consumption': 5 })).toBe('no energy!');
  });

  it("no fuel! — no energy beyond the fuel's own and an empty tank", () => {
    // Fuel energy alone carries the budget above zero, but energy − fuelEnergy
    // is 0 and the tank is 0 (Ship.cpp:1679-1680) — the battery out, so the
    // fuel is the whole budget.
    const { 'energy capacity': _battery, ...noBattery } = FLYING;
    expect(check({ ...noBattery, 'fuel energy': 10 })).toBe('no fuel!');
    // A tank with fuel in it passes.
    expect(check({ ...noBattery, 'fuel energy': 10, 'fuel capacity': 5 })).toBeNull();
    // Fuel generation fills the tank the same way.
    expect(check({ ...noBattery, 'fuel energy': 10, 'fuel generation': 5 })).toBeNull();
  });

  it('no bunks! — and the automaton exemption', () => {
    expect(check({ ...FLYING, bunks: 0, 'required crew': 2 })).toBe('no bunks!');
    // An automaton needs only its mandatory crew (Ship.cpp:3688-3697).
    expect(check({ ...FLYING, bunks: 0, 'required crew': 2, automaton: 1 })).toBeNull();
    expect(check({ ...FLYING, bunks: 0, 'required crew': 2, automaton: 1, 'mandatory crew': 1 })).toBe('no bunks!');
  });

  it('overheating! — the idle equilibrium against MaxHeat', () => {
    // Heat production over dissipation: 1000 / (0.001 × 0.0001) is far past
    // MaxHeat = 100 × (0 cargo + 100 mass + 0 heat capacity).
    expect(check({ ...FLYING, 'heat generation': 1000, 'heat dissipation': 0.0001 })).toBe('overheating!');
    // Cooling cancels the production.
    expect(check({ ...FLYING, 'heat generation': 1000, 'heat dissipation': 0.0001, cooling: 1000 })).toBeNull();
    // The cargo term of MaxHeat (Ship.cpp:3570-3573) — 5000 tons in the hold
    // lifts the capacity past the equilibrium (100/0.0005 = 200000).
    expect(check({ ...FLYING, 'heat generation': 100, mass: 1 }, 5000)).toBeNull();
    expect(check({ ...FLYING, 'heat generation': 100, mass: 1 }, 0)).toBe('overheating!');
  });

  it('the cooling-inefficiency S-curve scales the cooling (ShipAttributeCache.cpp)', () => {
    // At x = 100 the S-curve reads 2 + 2/(1+e^-50) − 4/(1+e^-25) ≈ 0 — the
    // cooling is gone, the heat generation stands alone and overheats.
    const cooled = { ...FLYING, 'heat generation': 1000, cooling: 1000 };
    expect(check(cooled)).toBeNull();
    expect(check({ ...cooled, 'cooling inefficiency': 100 })).toBe('overheating!');
  });

  it("the reference's order — the first hit wins", () => {
    // Bunks ahead of heat ahead of energy ahead of fuel ahead of thruster
    // ahead of steering: a ship failing everything reports no bunks!.
    expect(check({ 'required crew': 2, 'heat generation': 1e9, mass: 100, 'heat dissipation': 0 })).toBe('no bunks!');
    // With bunks in order, heat reports ahead of energy.
    expect(check({ bunks: 1, 'heat generation': 1e9, mass: 100, 'heat dissipation': 0 })).toBe('overheating!');
    // With bunks and heat in order, energy reports ahead of the missing
    // thruster.
    const { thrust: _thrust, 'energy capacity': _battery, ...noEnergyNoThrust } = FLYING;
    expect(check(noEnergyNoThrust)).toBe('no energy!');
    // Energy passes; the missing thruster reports ahead of the missing
    // steering.
    const { thrust: _t2, turn: _u2, ...bare } = FLYING;
    expect(check(bare)).toBe('no thruster!');
  });
});

describe('shipFlightCheck (the served data)', () => {
  const catalog = new Map<string, Outfit>();
  for (const file of ['outfits.txt', 'weapons.txt', 'engines.txt', 'power.txt']) {
    const root = parseData(readFileSync(`endless-sky/data/human/${file}`, 'utf8'));
    for (const node of root.children) {
      if (node.tokenOr(0) !== 'outfit') continue;
      const outfit = parseOutfit(node);
      if (outfit.name && !catalog.has(outfit.name)) catalog.set(outfit.name, outfit);
    }
  }

  // Every ship node in the real ships.txt, variants merged onto their bases
  // the way production loads them (ShipSpeedAnchors.test.ts's loader —
  // FleetData.ts:255-277's shape).
  const root = parseData(readFileSync('endless-sky/data/human/ships.txt', 'utf8'));
  const bases = new Map<string, Ship>();
  const ships: Ship[] = [];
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
    ships.push(ship);
  }
  for (const { name, baseName, node } of variants) {
    const ship = parseShip(node);
    if (!ship.isValid) continue;
    const base = bases.get(baseName);
    if (base) inheritFromBase(ship, base);
    ships.push(ship);
  }

  const installedOf = (ship: Ship) => resolveOwnedOutfits(ship.outfits, ship.name, catalog);

  it('the Scout flies with its default outfits', () => {
    const scout = ships.find(s => s.name === 'Scout')!;
    expect(shipFlightCheck(scout, installedOf(scout))).toBeNull();
  });

  it("the owner's repro: the sold engines block the departure", () => {
    const scout = ships.find(s => s.name === 'Scout')!;
    // The X3700 Ion Thruster is the only source of thrust, the X3200 Ion
    // Steering the only source of turn (human/engines.txt).
    const noThrusters = installedOf(scout).filter(i => i.outfit.attributes['thrust'] === undefined);
    expect(shipFlightCheck(scout, noThrusters)).toBe('no thruster!');
    const noSteering = installedOf(scout).filter(i => i.outfit.attributes['turn'] === undefined);
    expect(shipFlightCheck(scout, noSteering)).toBe('no steering!');
    // Both sold: the reference reports the thruster first (Ship.cpp:1681-1684).
    const bare = installedOf(scout)
      .filter(i => i.outfit.attributes['thrust'] === undefined && i.outfit.attributes['turn'] === undefined);
    expect(shipFlightCheck(scout, bare)).toBe('no thruster!');
  });

  it('every served ship flies with its default outfits (the sweep)', () => {
    // The gate must never fire on stock data: every hull of the served
    // ships.txt (variants merged), default outfits resolved against the
    // served catalog (measured: all default outfits resolve — the skip would
    // hide a real block).
    const failures: string[] = [];
    for (const ship of ships) {
      const result = shipFlightCheck(ship, installedOf(ship));
      if (result) failures.push(`${ship.name}: ${result}`);
    }
    expect(failures).toEqual([]);
  });
});