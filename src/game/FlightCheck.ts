// The departure flight check — the reference's Ship::FlightCheck error
// conditions (Ship.cpp:1650-1690). Departure gates on them:
// PlanetPanel::TakeOffIfReady (PlanetPanel.cpp:358-436) runs
// PlayerInfo::FlightCheck (PlayerInfo.cpp:1245-1290) over the fleet, and a
// ship whose check list leads with an error (an entry ending in "!") blocks
// the takeoff — the reference's TakeOff save (PlanetPanel.cpp:601-604) sits
// behind the gate, so a blocked departure saves nothing.
//
// The reference reports at most one error per ship (an else-if chain), in
// this order: `no bunks!`, `overheating!`, `no energy!`, `no fuel!`,
// `no thruster!`, `no steering!`. The non-blocking warning conditions after
// them ride the shop sidebar's tooltips (ShopPanel.cpp:830-860) and are not
// ported (SPEC-0042's Deviations).
//
// Every quantity reads the ship's AGGREGATED attributes (base attributes +
// installed outfits × count — ShipInfo.ts's aggregateShipAttributes) the way
// the reference's ShipAttributeCache does (ship/ShipAttributeCache.cpp):
// energy generation/consumption, fuel generation/consumption/energy, solar
// collection, heat generation/cooling/active cooling/cooling inefficiency,
// thrust/reverse thrust/afterburner thrust/turn, bunks/required crew/
// mandatory crew/automaton. The capacities are Entity::MaxEnergy/MaxFuel
// (Entity.cpp:167-179 — the energy/fuel capacity attributes, Ship.cpp:
// 4654-4657); HeatDissipation is Entity::HeatDissipation (Entity.cpp:
// 181-186 — .001 × the attribute); MaxHeat is Ship::MaxHeat (Ship.cpp:
// 3570-3573 — MAXIMUM_TEMPERATURE × (cargo used + mass + the heat capacity
// attribute)); IdleHeat is Ship::IdleHeat (Ship.cpp:3549-3568, with the
// cooling-inefficiency S-curve of ShipAttributeCache.cpp's HeatAndCooling);
// RequiredCrew is Ship::RequiredCrew (Ship.cpp:3688-3697).
//
// `cargoUsed` is the ship's hold tonnage in use (the reference's
// cargo.Used() term of MaxHeat — OwnedShip.hold.used at the call site).
//
// SPEC-0042 (issue #90): the owner's 2026-12-13 report — sold engines,
// launched anyway.

import type { Ship } from './Ship.ts';
import { aggregateShipAttributes, type InstalledOutfit } from './ShipInfo.ts';

// Entity.h:146 — MAXIMUM_TEMPERATURE.
const MAXIMUM_TEMPERATURE = 100;

// The first blocking error condition the ship reports, in the reference's
// order — null when the ship can fly. `installed` is the ship's live outfit
// list resolved against the catalog; `cargoUsed` the hold's used tonnage.
export function shipFlightCheck(
  model: Ship,
  installed: InstalledOutfit[],
  cargoUsed = 0,
): string | null {
  const aggregated = aggregateShipAttributes(model, installed);
  const ag = (key: string) => aggregated.get(key) ?? 0;
  // The named-field fallbacks follow physicsInputs' pattern (ShipInfo.ts:
  // 80-90): a parsed ship carries the same numbers in its attributes map and
  // its named fields, so the fallback only serves hand-built ships.
  const mass = ag('mass') || model.mass;

  // (1) no bunks! — a ship that needs crew needs bunks for them. The
  // reference's RequiredCrew (Ship.cpp:3688-3697): an automaton needs only
  // its mandatory crew; every other ship at least one.
  const automaton = ag('automaton');
  const mandatoryCrew = ag('mandatory crew');
  const requiredCrew = automaton
    ? mandatoryCrew
    : Math.max(1, ag('required crew') || model.requiredCrew) + mandatoryCrew;
  const bunks = ag('bunks') || model.bunks;
  if (!bunks && requiredCrew) return 'no bunks!';

  // (2) overheating! — the idle heat equilibrium reaches the ship's heat
  // capacity. Ship::IdleHeat (Ship.cpp:3549-3568): heat production over
  // dissipation, the cooling scaled by the cooling-inefficiency S-curve
  // (ShipAttributeCache.cpp's HeatAndCooling). The reference returns
  // numeric_limits::max on production without dissipation — JS division
  // gives Infinity there, which gates the same way (and NaN when both are
  // zero compares false, as the reference's 0 does).
  const inefficiency = ag('cooling inefficiency');
  const coolingEfficiency = inefficiency
    ? 2 + 2 / (1 + Math.exp(inefficiency / -2)) - 4 / (1 + Math.exp(inefficiency / -4))
    : 1;
  const cooling = coolingEfficiency * ag('cooling');
  const activeCooling = coolingEfficiency * ag('active cooling');
  const production = Math.max(0, ag('heat generation') - cooling);
  const maxHeat = MAXIMUM_TEMPERATURE * (cargoUsed + mass + ag('heat capacity'));
  const dissipation =
    0.001 * (ag('heat dissipation') || model.heatDissipation) + activeCooling / maxHeat;
  const idleHeat = production / dissipation;
  if (idleHeat >= maxHeat) return 'overheating!';

  // (3) no energy! — the total energy budget: generation less consumption,
  // plus the fuel's energy contribution, solar collection and the battery
  // (Ship.cpp:1655-1659).
  const fuelEnergy = ag('fuel energy');
  const energy = ag('energy generation') - ag('energy consumption')
    + fuelEnergy + ag('solar collection') + ag('energy capacity');
  if (energy <= 0) return 'no energy!';

  // (4) no fuel! — no energy left beyond the fuel's own contribution and an
  // empty tank (Ship.cpp:1661-1663, :1679-1680): the tank is the capacity
  // plus the generation-consumption change.
  const fuelChange = ag('fuel generation') - ag('fuel consumption');
  const fuel = (ag('fuel capacity') || model.fuelCapacity) + fuelChange;
  if (energy - fuelEnergy <= 0 && fuel <= 0) return 'no fuel!';

  // (5) no thruster! — no forward, reverse or afterburner thrust at all
  // (Ship.cpp:1681-1682). The afterburner physics stay unmodeled
  // (docs/LIMITS.md); its thrust attribute still counts here, as it does in
  // the reference's check.
  if (!ag('thrust') && !ag('reverse thrust') && !ag('afterburner thrust'))
    return 'no thruster!';

  // (6) no steering! — no turn rate at all (Ship.cpp:1683-1684).
  if (!ag('turn')) return 'no steering!';

  return null;
}