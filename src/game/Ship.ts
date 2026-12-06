// A ship model — a faithful, milestone-scoped subset of the reference's Ship
// (endless-sky/source/Ship.h/.cpp): identity, category, and the base attributes
// the shipyard shows and the mission conditions read. Outfits, sprites beyond
// a name and economy mechanics are Milestone 2+.

import type { DataNode } from '../data/DataNode.ts';

export interface ShipOutfitEntry {
  // The outfit name as it appears in ships.txt, e.g. "X1700 Ion Thruster".
  name: string;
  // How many of this outfit are installed (ships.txt writes "Name" or "Name" <count>).
  count: number;
}

export class Ship {
  // The model name as it appears in ships.txt, e.g. "Shuttle".
  name = '';
  sprite: string | null = null;
  thumbnail: string | null = null;
  category = '';
  cost = 0;
  shields = 0;
  hull = 0;
  requiredCrew = 0;
  bunks = 0;
  mass = 0;
  drag = 0;
  heatDissipation = 0;
  fuelCapacity = 0;
  cargoSpace = 0;
  outfitSpace = 0;
  weaponCapacity = 0;
  engineCapacity = 0;
  // The gun/turret hardpoint declarations (without an outfit installed yet —
  // the reference counts these from the ship's "gun"/"turret" lines).
  gunPorts = 0;
  turretMounts = 0;
  // The outfits installed in the ship's definition ("outfits" block).
  outfits: ShipOutfitEntry[] = [];
  // The licenses required to buy/operate this ship — the "licenses" key inside
  // the attributes block (the reference parses a ship's attributes as an
  // Outfit, Ship.cpp:537-540 → Outfit.cpp:385-396: inline values after the key
  // and/or an indented list). ShopPanel::LicenseCost (ShopPanel.cpp:738-761)
  // gates the shipyard's buy on them; e.g. "Auxiliary" requires "Navy
  // Auxiliary" (human/ships.txt:205-206).
  licenses: string[] = [];
  // The ship's own attributes block as a flat name → number map — the
  // reference's chassis attributes (baseAttributes, Ship.h:790: "Get the
  // attributes of this ship chassis before any outfits were added", Ship.cpp:
  // 4086-4089). The reference's live aggregate — base plus every installed
  // outfit's attributes × count (Outfit::Add, Outfit.cpp:687-692) — is a
  // per-instance value (Ship::attributes, maintained by Ship::AddOutfit,
  // Ship.cpp:4131-4136): this build derives it per owned ship from the ship's
  // CURRENT outfit list (PlayerInfo.ownedShipAttributes). Movement reads the
  // aggregate (thrust, drag, turn, and the reduction/multiplier attributes),
  // not the named fields above — the named fields are for display.
  attributes: Record<string, number> = {};

  get isValid(): boolean {
    return this.name.length > 0;
  }
}

function numericStat(node: DataNode, key: string): number {
  const child = node.children.find(n => n.tokenOr(0) === key);
  if (!child) return 0;
  const n = Number(child.tokenOr(1));
  return Number.isFinite(n) ? n : 0;
}

function stringStat(node: DataNode, key: string): string {
  const child = node.children.find(n => n.tokenOr(0) === key);
  if (!child || child.getSize() < 2) return '';
  return child.token(1);
}

// One license name onto the list, deduped — the reference's Outfit::
// AddLicense (Outfit.cpp:887-893).
function addLicenseName(list: string[], name: string): void {
  if (name && !list.includes(name)) list.push(name);
}

// A variant node (`ship "Base" "Variant name"`) carries only what it changes:
// the reference copies any attribute the variant does not define from its base
// model (Ship.cpp:937, and the outfits/hardpoints inheritance at Ship.cpp
// :964-975). Merge a freshly parsed variant onto its base the same way: every
// field the variant leaves unset takes the base's.
const INHERITED_NUMERIC_FIELDS = [
  'cost',
  'shields',
  'hull',
  'requiredCrew',
  'bunks',
  'mass',
  'drag',
  'heatDissipation',
  'fuelCapacity',
  'cargoSpace',
  'outfitSpace',
  'weaponCapacity',
  'engineCapacity',
  'gunPorts',
  'turretMounts',
] as const;

export function inheritFromBase(ship: Ship, base: Ship): Ship {
  for (const key of Object.keys(base.attributes)) {
    if (!(key in ship.attributes)) ship.attributes[key] = base.attributes[key];
  }
  if (ship.sprite === null) ship.sprite = base.sprite;
  if (ship.thumbnail === null) ship.thumbnail = base.thumbnail;
  if (ship.category === '') ship.category = base.category;
  if (ship.outfits.length === 0) ship.outfits = base.outfits;
  // A variant that states no licenses of its own inherits its base's (the
  // reference copies any attribute the variant does not define, Ship.cpp:937).
  if (ship.licenses.length === 0) ship.licenses = [...base.licenses];
  for (const field of INHERITED_NUMERIC_FIELDS) {
    if ((ship[field] as number) === 0) ship[field] = base[field] as number;
  }
  return ship;
}

// Parse one `ship "<name>"` node from a ships.txt file.
export function parseShip(node: DataNode, onWarn?: (message: string) => void): Ship {
  const ship = new Ship();
  ship.name = node.getSize() >= 2 ? node.token(1) : '';

  for (const child of node.children) {
    const key = child.tokenOr(0);
    if (key === 'sprite' && child.getSize() >= 2) {
      ship.sprite = child.token(1);
    } else if (key === 'thumbnail' && child.getSize() >= 2) {
      ship.thumbnail = child.token(1);
    } else if (key === 'attributes') {
      // The full attributes block as a map — the reference's aggregation base.
      for (const attr of child.children) {
        const attrKey = attr.tokenOr(0);
        if (attrKey === 'licenses') {
          // Inline values after the key, then the indented list — the
          // reference's Outfit license parsing (Outfit.cpp:385-396), which the
          // ship's attributes block goes through (Ship.cpp:537-540). Dedupe,
          // like Outfit::AddLicense (Outfit.cpp:887-893).
          for (let i = 1; i < attr.getSize(); ++i) addLicenseName(ship.licenses, attr.token(i));
          for (const grand of attr.children) addLicenseName(ship.licenses, grand.tokenOr(0));
          continue;
        }
        if (attr.getSize() < 2) continue;
        const n = Number(attr.tokenOr(1));
        if (Number.isFinite(n)) ship.attributes[attrKey] = n;
      }
      ship.category = stringStat(child, 'category');
      ship.cost = numericStat(child, 'cost');
      ship.shields = numericStat(child, 'shields');
      ship.hull = numericStat(child, 'hull');
      ship.requiredCrew = numericStat(child, 'required crew');
      ship.bunks = numericStat(child, 'bunks');
      ship.mass = numericStat(child, 'mass');
      ship.drag = numericStat(child, 'drag');
      ship.heatDissipation = numericStat(child, 'heat dissipation');
      ship.fuelCapacity = numericStat(child, 'fuel capacity');
      ship.cargoSpace = numericStat(child, 'cargo space');
      ship.outfitSpace = numericStat(child, 'outfit space');
      ship.weaponCapacity = numericStat(child, 'weapon capacity');
      ship.engineCapacity = numericStat(child, 'engine capacity');
    } else if (key === 'gun') {
      ship.gunPorts += 1;
    } else if (key === 'turret') {
      ship.turretMounts += 1;
    } else if (key === 'outfits') {
      for (const outfitNode of child.children) {
        const outfitName = outfitNode.tokenOr(0);
        if (!outfitName) continue;
        const count = outfitNode.getSize() >= 2
          ? Number(outfitNode.tokenOr(1))
          : 1;
        ship.outfits.push({
          name: outfitName,
          count: Number.isFinite(count) && count > 0 ? count : 1,
        });
      }
    } else {
      // Unrecognized keys warn instead of dropping silently — a pin bump
      // adding ship keys shows up here the way Planet.ts / Outfit.ts /
      // System.ts warn on theirs (the audit's drift detector). The keys below
      // are Milestone 2+: engines, leaks, descriptions.
      onWarn?.(`ship "${ship.name}": unrecognized key "${key}"`);
    }
  }
  return ship;
}

// Read a fresh copy of the ships a shipyard sells. The caller owns the file.
export function parseShips(root: DataNode, onWarn?: (message: string) => void): Ship[] {
  const ships: Ship[] = [];
  for (const node of root.children) {
    if (node.tokenOr(0) === 'ship') ships.push(parseShip(node, onWarn));
  }
  return ships;
}
