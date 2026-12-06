// The ship info display — a faithful, milestone-scoped computation of the
// reference's ShipInfoDisplay (endless-sky/source/ShipInfoDisplay.cpp):
// movement stats, the energy/heat table, capacity free space and the
// installed outfits, all derived from the ship's base attributes plus the
// attributes of its installed outfits. Nothing is fabricated: any stat the
// milestone model does not track (combat) is omitted; the hold contents ride
// the cargo term of Mass() into the physics inputs (computeShipInfo's
// cargoMass parameter — the display fields stay the no-cargo readings).

import type { Ship } from './Ship.ts';
import type { Outfit } from './Outfit.ts';
import type { PhysicsInputs } from './FlightSim.ts';

export interface InstalledOutfit {
  outfit: Outfit;
  count: number;
}

// The ship's aggregated attributes — the reference's model (Ship.cpp: the
// ship's base attributes plus every installed outfit's attributes × count,
// Outfit::Add). Every numeric attribute sums: "thrust", "drag", "turn",
// "reverse thrust", and the movement modifiers "inertia reduction",
// "drag reduction", "acceleration multiplier", "turn multiplier".
//
// The base carries the hardpoint counts the reference seeds into the ship's
// base attributes (Ship.cpp:1053-1054: baseAttributes.Set("gun ports",
// armament.GunCount()), and the turret count the same way) — the outfitter's
// install checks (canAddAttributes) read "gun ports" / "turret mounts" from
// the aggregated attributes, and the ships.txt attributes block does not
// declare them; the `gun` / `turret` lines do (parsed into gunPorts /
// turretMounts).
export function shipBaseAttributes(ship: Ship): Map<string, number> {
  const base = new Map<string, number>(Object.entries(ship.attributes ?? {}));
  if (!base.has('gun ports')) base.set('gun ports', ship.gunPorts);
  if (!base.has('turret mounts')) base.set('turret mounts', ship.turretMounts);
  return base;
}

export function aggregateShipAttributes(ship: Ship, installed: InstalledOutfit[]): Map<string, number> {
  const aggregated = new Map<string, number>(shipBaseAttributes(ship));
  for (const { outfit, count } of installed) {
    for (const [key, value] of Object.entries(outfit.attributes)) {
      aggregated.set(key, (aggregated.get(key) ?? 0) + value * count);
    }
  }
  return aggregated;
}

// The model's default-outfit aggregate — the chassis plus the model's default
// outfits' attributes × count: what a ship built from the model carries. The
// reference aggregates the model's outfit list into the ship's live attributes
// at construction (Ship.cpp:1065-1074 — `attributes = baseAttributes` then
// `attributes.Add(*outfit, count)` per outfit), so a reader that consults a
// MODEL for a value its default outfits can state — the drive behind the jump
// navigation (Fleet.cpp:220-233's hasJump/hasHyper read each instantiated
// ship's aggregate) — must read this, not the parsed attributes block (the
// chassis alone, Ship.ts). Measured at this pin: 61 of 74 human ships state
// their hyperdrive/scram drive only in a default outfit. Outfits the catalog
// does not define are skipped silently (the traffic spawn resolves them the
// same way — Traffic.ts instantiate).
export function modelDefaultAttributes(ship: Ship, catalog: Map<string, Outfit>): Map<string, number> {
  return aggregateShipAttributes(ship, resolveOwnedOutfits(ship.outfits, ship.name, catalog));
}

// The movement inputs for FlightSim's makeShipPhysics, derived from the
// aggregated attributes the same way the reference's ShipAttributeCache
// (ship/ShipAttributeCache.cpp Misc) derives them: the reductions and
// multipliers are 1 + the summed attribute. `cargoMass` is the cargo term of
// Ship::Mass() (Ship.cpp:3726-3729: carriedMass + cargo.Used() +
// attributes.Mass()) — the ship's hold contents; 0 for an empty hold (the
// NPC traffic ships and the fleet displays).
export function physicsInputs(ship: Ship, installed: InstalledOutfit[], cargoMass = 0): PhysicsInputs {
  const aggregated = aggregateShipAttributes(ship, installed);
  const get = (key: string) => aggregated.get(key) ?? 0;
  return {
    // The reference's Mass() is carriedMass + cargo + the aggregated "mass"
    // attribute; the installed outfits' mass rides the aggregated attribute
    // (Outfit::Add sums each numeric attribute), the hold contents ride the
    // cargo term (falling back to the named field for hand-built ships).
    emptyMass: get('mass') || ship.mass,
    cargoMass,
    drag: get('drag') || ship.drag,
    thrust: get('thrust'),
    reverseThrust: get('reverse thrust'),
    turn: get('turn'),
    accelerationMult: 1 + get('acceleration multiplier'),
    turnMult: 1 + get('turn multiplier'),
    inertiaReduction: 1 + get('inertia reduction'),
    dragReduction: 1 + get('drag reduction'),
  };
}

export interface ShipInfo {
  ship: Ship;
  // Installed outfits resolved from the catalog (name → outfit entry).
  outfits: InstalledOutfit[];
  // The display name of the ship (given name or model name).
  name: string;
  // Header.
  category: string;
  cost: number;
  // Capacities.
  shields: number;
  hull: number;
  shieldsPerSecond: number;         // 60 × shield generation
  shieldsChargeLabel: string;       // e.g. "600 (12/s)" or "600"
  // Mass.
  emptyMass: number;                // base mass + installed outfit masses (no cargo)
  fullMass: number;                 // empty mass + base cargo space
  hasCargoSpace: boolean;
  // Movement (full − no cargo). All values are derived from the aggregated
  // attributes; the display applies the reference's inertia reduction and
  // acceleration/turn multipliers.
  thrust: number;
  reverseThrust: number;
  turn: number;
  drag: number;
  heatDissipation: number;
  maxSpeed: number;
  accelerationFull: number;         // 3600 × thrust × accelMult / fullMass
  accelerationEmpty: number;        // 3600 × thrust × accelMult / emptyMass
  turnFull: number;                 // 60 × turn × turnMult / fullMass
  turnEmpty: number;                // 60 × turn × turnMult / emptyMass
  accelerationMult: number;
  turnMult: number;
  inertiaReduction: number;
  dragReduction: number;
  // The landing zoom rate (DoLandingLogic: "landing speed" or 0.02).
  landingSpeed: number;
  // The physics inputs for FlightSim.makeShipPhysics (the same aggregated
  // derivation, unreduced — the reduction is applied inside the physics).
  physics: PhysicsInputs;
  // Space free.
  outfitSpace: number;              // base − used (negative = consumed)
  weaponCapacity: number;
  engineCapacity: number;
  gunPorts: number;                 // base
  turretMounts: number;             // base
  gunPortsFree: number;
  turretMountsFree: number;
  // Crew.
  requiredCrew: number;
  bunks: number;
  fuelCapacity: number;
  cargoSpace: number;
  // Energy/heat table.
  energyIdle: number;
  heatIdle: number;
  energyMoving: number;
  heatMoving: number;
  energyFiring: number;
  heatFiring: number;
  energyCharging: number;
  heatCharging: number;
  energyCapacity: number;
  heatCapacity: number;
  // Installed outfit names for the right column, grouped by category in
  // display order, with counts.
  outfitGroups: { category: string; entries: InstalledOutfit[] }[];
}

function sum(outfits: InstalledOutfit[], key: string): number {
  let total = 0;
  for (const { outfit, count } of outfits) {
    total += (outfit.attributes[key] ?? 0) * count;
  }
  return total;
}

function sumWeapon(outfits: InstalledOutfit[], key: string): number {
  let total = 0;
  for (const { outfit, count } of outfits) {
    total += (outfit.weapon[key] ?? 0) * count;
  }
  return total;
}

// Resolve outfit entries against the catalog. Entries with the same name are
// merged (the reference's Ship::outfits is a name → count map), summing
// counts and keeping the first position. Outfits the catalog does not define
// are reported via onWarn and skipped — the screen never shows a row for an
// outfit we cannot measure.
export function resolveOwnedOutfits(
  entries: readonly { name: string; count: number }[],
  label: string,
  catalog: Map<string, Outfit>,
  onWarn?: (message: string) => void,
): InstalledOutfit[] {
  const merged = new Map<string, InstalledOutfit>();
  const order: string[] = [];
  for (const entry of entries) {
    const outfit = catalog.get(entry.name);
    if (!outfit) {
      onWarn?.(`ship "${label}": outfit "${entry.name}" not in the catalog — skipped`);
      continue;
    }
    const existing = merged.get(entry.name);
    if (existing) {
      existing.count += entry.count;
    } else {
      merged.set(entry.name, { outfit, count: entry.count });
      order.push(entry.name);
    }
  }
  return order.map(name => merged.get(name)!);
}

// Resolve the ship model's outfit names against the catalog. Outfits the
// catalog does not define are reported via onWarn and skipped — the screen
// never shows a row for an outfit we cannot measure.
export function resolveInstalledOutfits(
  ship: Ship,
  catalog: Map<string, Outfit>,
  onWarn?: (message: string) => void,
): InstalledOutfit[] {
  return resolveOwnedOutfits(ship.outfits, ship.name, catalog, onWarn);
}

// The display order for the outfits column (same order as the outfitter).
const OUTFIT_DISPLAY_ORDER = ['Guns', 'Turrets', 'Secondary Weapons', 'Ammunition', 'Systems', 'Power', 'Engines', 'Hand to Hand', 'Unique', 'Minerals', 'Special', 'Licenses'];

function groupOutfits(outfits: InstalledOutfit[]): { category: string; entries: InstalledOutfit[] }[] {
  const grouped = new Map<string, InstalledOutfit[]>();
  for (const installed of outfits) {
    const category = installed.outfit.category || 'Other';
    if (!grouped.has(category)) grouped.set(category, []);
    grouped.get(category)!.push(installed);
  }
  const ordered: { category: string; entries: InstalledOutfit[] }[] = [];
  for (const category of OUTFIT_DISPLAY_ORDER) {
    if (grouped.has(category)) ordered.push({ category, entries: grouped.get(category)! });
  }
  for (const [category, entries] of grouped) {
    if (!ordered.some(g => g.category === category)) ordered.push({ category, entries });
  }
  return ordered;
}

// Build the full ship stats. `ship` is the ship model; `installed` is the
// resolved outfit list (from resolveInstalledOutfits). Every movement and
// capacity number is derived from the ship's AGGREGATED attributes (base +
// installed outfits × count), and the movement display applies the reference's
// inertia reduction, acceleration multiplier and turn multiplier
// (ShipInfoDisplay.cpp). `cargoMass` is the hold contents' tonnage — the
// cargo term of Mass() (Ship.cpp:3726-3729) — feeding the physics inputs
// only; the display fields below stay the no-cargo readings (the reference's
// movement range display divides by the full/empty mass pair,
// ShipInfoDisplay.cpp:299-303 — its generic "mass:" label reads the current
// mass including cargo, :236-238, a display reading this build's screens do
// not carry).
export function computeShipInfo(ship: Ship, installed: InstalledOutfit[], cargoMass = 0): ShipInfo {
  const aggregated = aggregateShipAttributes(ship, installed);
  const ag = (key: string) => aggregated.get(key) ?? 0;

  // Mass — the reference divides every mass by the inertia reduction before
  // displaying it (ShipInfoDisplay.cpp: "Movement stats are influenced by
  // inertia reduction").
  const inertiaReduction = 1 + ag('inertia reduction');
  const emptyMass = (ag('mass') || ship.mass) / inertiaReduction;
  const fullMass = emptyMass + ship.cargoSpace / inertiaReduction;

  const thrust = ag('thrust');
  const turn = ag('turn');
  const reverseThrust = ag('reverse thrust');
  const drag = ag('drag') || ship.drag;
  const accelerationMult = 1 + ag('acceleration multiplier');
  const turnMult = 1 + ag('turn multiplier');
  const shieldGeneration = sum(installed, 'shield generation');
  const shieldEnergy = sum(installed, 'shield energy');
  const hullRepair = sum(installed, 'hull repair rate');
  const shieldEnergyPerSec = 60 * shieldEnergy;

  // Movement — the reference's full vs empty range, with the acceleration
  // multiplier and turn multiplier applied (ShipInfoDisplay.cpp).
  const maxSpeed = thrust > 0 ? (60 * thrust) / drag : 0;
  const accelerationFull = thrust > 0 && fullMass > 0 ? (3600 * thrust * accelerationMult) / fullMass : 0;
  const accelerationEmpty = thrust > 0 && emptyMass > 0 ? (3600 * thrust * accelerationMult) / emptyMass : 0;
  const turnFull = turn > 0 && fullMass > 0 ? (60 * turn * turnMult) / fullMass : 0;
  const turnEmpty = turn > 0 && emptyMass > 0 ? (60 * turn * turnMult) / emptyMass : 0;

  // The landing zoom rate — the reference's DoLandingLogic: the "landing
  // speed" attribute when positive, otherwise 0.02.
  const landingSpeedValue = ag('landing speed');
  const landingSpeed = landingSpeedValue > 0 ? landingSpeedValue : 0.02;

  // Capacities — base attributes plus installed outfit values (the outfit's
  // own values are negative and subtract from the base).
  const outfitSpace = ship.outfitSpace + sum(installed, 'outfit space');
  const weaponCapacity = ship.weaponCapacity + sum(installed, 'weapon capacity');
  const engineCapacity = ship.engineCapacity + sum(installed, 'engine capacity');
  const gunPortsFree = ship.gunPorts + sum(installed, 'gun ports');
  const turretMountsFree = ship.turretMounts + sum(installed, 'turret mounts');

  // Energy/heat — the reference's formulas, scoped to the outfits the milestone
  // models (energy generation, heat generation, thrusting/turning energy &
  // heat, shield energy, firing energy/heat).
  const energyGeneration = sum(installed, 'energy generation');
  const heatGeneration = sum(installed, 'heat generation');
  const turningEnergy = sum(installed, 'turning energy');
  const turningHeat = sum(installed, 'turning heat');
  const thrustingEnergy = sum(installed, 'thrusting energy');
  const thrustingHeat = sum(installed, 'thrusting heat');
  const shieldEnergyTable = sum(installed, 'shield energy');
  const energyCapacity = sum(installed, 'energy capacity');

  const energyIdle = 60 * energyGeneration;
  const heatIdle = 60 * heatGeneration;
  const energyMoving = 60 * (turningEnergy + thrustingEnergy);
  const heatMoving = 60 * (turningHeat + thrustingHeat);

  // Firing: weapons contribute count × firing energy / reload (per second).
  let firingEnergyPerFrame = 0;
  let firingHeatPerFrame = 0;
  for (const { outfit, count } of installed) {
    const reload = outfit.weapon['reload'];
    const firingEnergy = outfit.weapon['firing energy'];
    const firingHeat = outfit.weapon['firing heat'];
    if (!reload || !reload) continue;
    firingEnergyPerFrame += count * (firingEnergy ?? 0) / reload;
    firingHeatPerFrame += count * (firingHeat ?? 0) / reload;
  }
  const energyFiring = 60 * firingEnergyPerFrame;
  const heatFiring = 60 * firingHeatPerFrame;

  const energyCharging = 60 * shieldEnergyTable;
  const heatCharging = 0;

  // Heat capacity — the reference's formula (60 × dissipation × MaxHeat),
  // where MaxHeat = 100 × (mass with no cargo). No cargo is tracked, so the
  // cargo term is 0.
  const heatCapacity = ship.heatDissipation > 0 && emptyMass > 0
    ? 60 * ship.heatDissipation * (100 * emptyMass)
    : 0;

  const shieldsChargeLabel = shieldGeneration > 0
    ? `${ship.shields.toLocaleString('en-US')} (${Math.round(60 * shieldGeneration)}/s)`
    : `${ship.shields.toLocaleString('en-US')}`;

  return {
    ship,
    outfits: installed,
    name: '', // caller sets the given name — this is the model name used as fallback
    category: ship.category,
    cost: ship.cost,
    shields: ship.shields,
    hull: ship.hull,
    shieldsPerSecond: 60 * shieldGeneration,
    shieldsChargeLabel,
    emptyMass,
    fullMass,
    hasCargoSpace: ship.cargoSpace > 0,
    thrust,
    reverseThrust,
    turn,
    drag,
    heatDissipation: ship.heatDissipation,
    maxSpeed,
    accelerationFull,
    accelerationEmpty,
    turnFull,
    turnEmpty,
    accelerationMult,
    turnMult,
    inertiaReduction,
    dragReduction: 1 + ag('drag reduction'),
    landingSpeed,
    physics: physicsInputs(ship, installed, cargoMass),
    outfitSpace,
    weaponCapacity,
    engineCapacity,
    gunPorts: ship.gunPorts,
    turretMounts: ship.turretMounts,
    gunPortsFree,
    turretMountsFree,
    requiredCrew: ship.requiredCrew,
    bunks: ship.bunks,
    fuelCapacity: ship.fuelCapacity,
    cargoSpace: ship.cargoSpace,
    energyIdle,
    heatIdle,
    energyMoving,
    heatMoving,
    energyFiring,
    heatFiring,
    energyCharging,
    heatCharging,
    energyCapacity,
    heatCapacity,
    outfitGroups: groupOutfits(installed),
  };
}

// The installed outfits grouped by category, in the outfitter's display order.
export function groupInstalledOutfits(installed: InstalledOutfit[]): { category: string; entries: InstalledOutfit[] }[] {
  return groupOutfits(installed);
}
