// A ship model — a faithful, milestone-scoped subset of the reference's Ship
// (endless-sky/source/Ship.h/.cpp): identity, category, the base attributes
// the shipyard shows, the mission conditions read, and the engine points the
// flight view draws the thruster flares from. Economy mechanics are
// Milestone 2+.

import type { DataNode } from '../data/DataNode.ts';

export interface ShipOutfitEntry {
  // The outfit name as it appears in ships.txt, e.g. "X1700 Ion Thruster".
  name: string;
  // How many of this outfit are installed (ships.txt writes "Name" or "Name" <count>).
  count: number;
}

// One thruster's flare point — the reference's Ship::EnginePoint (Ship.h:
// 103-119), parsed from the ship file's "engine" / "reverse engine" /
// "steering engine" lines (Ship.cpp:547-586). The flight view draws the
// thruster flames here (DrawFlareSprites, Ship.cpp:173-195): the reference
// draws nothing for a kind whose list is empty (Ship.cpp:2206-2220).
export interface EnginePoint {
  // The world-unit position — the file's coordinates halved (Ship.cpp:559-
  // 560: Point(child.Value(1), child.Value(2)) * 0.5; one sprite pixel is two
  // world units, Drawable.h). +y is the stern side: the Scout's engines at
  // (±7, 40) sit at its tail (human/ships.txt:3591-3592).
  x: number;
  y: number;
  // The flare scale multiplier — the line's third value or the "zoom" child
  // (Ship.cpp:560-561, :566-567); 1 when unset (the avgi hulls dim theirs to
  // 0.6, avgi ships.txt:631).
  zoom: number;
  // The flare's aim in degrees relative to the hull: reverse engines default
  // to 180 (Ship.cpp:562-563 — the bow flame) and an "angle" child adds to
  // it (:568-569).
  facing: number;
  // The "gimbal" child's degrees (:570-571): the thrust flares swing by
  // gimbalDirection × this while turning (DrawFlareSprites, Ship.cpp:180-184).
  gimbal: number;
  // The steering side — a "steering engine" line's "left"/"right"/"none"
  // child (STEERING_FACING, Ship.cpp:69, :580-582); "none" for every other
  // kind. LEFT/RIGHT pick which turn's held frames scale the flare
  // (Ship.cpp:200-207).
  steering: 'none' | 'left' | 'right';
  // The flare's draw side — an "over"/"under" child (ENGINE_SIDE, Ship.cpp
  // :68, :578-579). Kept for parse parity; the view draws both sides.
  side: 'under' | 'over';
}

// The categories that can be carried — the reference's CanBeCarried test
// (Ship.cpp:1166: the ship's category is one of the "bay type" categories,
// categories.txt:34-37 — Drone, Fighter, Unclassified Minor), which also
// validates a declared bay's category at FinishLoading (Ship.cpp:1147-1160).
export const BAY_CATEGORIES = new Set(['Drone', 'Fighter', 'Unclassified Minor']);

export class Ship {
  // The model name as it appears in ships.txt, e.g. "Shuttle".
  name = '';
  sprite: string | null = null;
  thumbnail: string | null = null;
  // The ship's description — the "description" key of ships.txt, each quoted
  // line one paragraph newline-terminated, the paragraphs concatenated (the
  // reference's Paragraphs::Load/ToString, Paragraphs.cpp:26-35,63-70, as
  // Ship.cpp:873-880 feeds it; Ship::Description reads it at Ship.cpp:
  // 1595-1598). A variant that states none inherits its base's (Ship.cpp:
  // 967-968). The shipyard's detail pane shows it and its search filters
  // over it (SPEC-0048).
  description = '';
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
  // The thruster points the reference draws the engine flares from (the
  // "engine" / "reverse engine" / "steering engine" lines, Ship.cpp:547-586;
  // the flares themselves, DrawFlareSprites Ship.cpp:173-195, drawn over
  // EnginePoints()/ReverseEnginePoints()/SteeringEnginePoints() at
  // Ship.cpp:2206-2220). A hull that declares none draws no flares in the
  // reference — the flight view keeps a centered fallback for those (see
  // FlightScreen's flame block).
  enginePoints: EnginePoint[] = [];
  reverseEnginePoints: EnginePoint[] = [];
  steeringEnginePoints: EnginePoint[] = [];
  // The outfits installed in the ship's definition ("outfits" block).
  outfits: ShipOutfitEntry[] = [];
  // The declared bay categories, in parse order (the reference's Ship::bays
  // vector, Ship.h:798 — `fighter`/`drone`/`bay` lines, Ship.cpp:675-700).
  // The bay/launch model itself (points, sides, launch effects, the carried
  // ship) is not ported: the spawn-time carry reads the category counts only
  // (SPEC-0021, issue #23).
  bays: string[] = [];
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
  // The description inheritance (Ship.cpp:967-968): a variant that states
  // no description of its own takes its base's.
  if (ship.description === '') ship.description = base.description;
  if (ship.category === '') ship.category = base.category;
  if (ship.outfits.length === 0) ship.outfits = base.outfits;
  // The reference's variant bay inheritance (Ship.cpp:949-950): a variant
  // that declares no bays takes its base's. (`remove "bays"` — the
  // reference's inheritance breaker, Ship.cpp:884-889 — is not parsed: no
  // variant in the served data states it, measured 2026-12-09; SPEC-0021.)
  if (ship.bays.length === 0) ship.bays = [...base.bays];
  // A variant that states no licenses of its own inherits its base's (the
  // reference copies any attribute the variant does not define, Ship.cpp:937).
  if (ship.licenses.length === 0) ship.licenses = [...base.licenses];
  // The engine points: each list the variant leaves empty takes the base's —
  // the reference's per-list copies (Ship.cpp:951-953). A variant that
  // declares its own engine lines keeps them: parseShip's hasEngine latch
  // (Ship.cpp:549-555) already made the declarations replace, not append.
  if (ship.enginePoints.length === 0) ship.enginePoints = [...base.enginePoints];
  if (ship.reverseEnginePoints.length === 0) ship.reverseEnginePoints = [...base.reverseEnginePoints];
  if (ship.steeringEnginePoints.length === 0) ship.steeringEnginePoints = [...base.steeringEnginePoints];
  for (const field of INHERITED_NUMERIC_FIELDS) {
    if ((ship[field] as number) === 0) ship[field] = base[field] as number;
  }
  return ship;
}

// Parse one `ship "<name>"` node from a ships.txt file.
export function parseShip(node: DataNode, onWarn?: (message: string) => void): Ship {
  const ship = new Ship();
  ship.name = node.getSize() >= 2 ? node.token(1) : '';
  // The reference's hasEngine latch (Ship.cpp:549-555): the first engine-ish
  // line of a node clears every engine list — a re-declared engine set
  // replaces rather than appends.
  let hasEngine = false;
  // The reference's hasBays latch (Ship.cpp:690-694): the first bay-ish line
  // clears the bay list the same way.
  let hasBay = false;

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
    } else if (key === 'engine' || key === 'reverse engine' || key === 'steering engine') {
      // The reference's engine-point parse (Ship.cpp:547-586): the line needs
      // x and y (:547's Size() >= 3 gate — a bare "engine" key is ignored),
      // the point is the coordinates halved (:559-560), an optional third
      // value is the flare zoom (:560-561), reverse engines aim 180 (:562-
      // 563), and the indented children carry "zoom"/"angle"/"gimbal" plus
      // the side ("over"/"under", ENGINE_SIDE :68) and steering-side
      // ("left"/"right"/"none", STEERING_FACING :69) keys (:564-585).
      if (child.getSize() < 3) continue;
      if (!hasEngine) {
        ship.enginePoints = [];
        ship.reverseEnginePoints = [];
        ship.steeringEnginePoints = [];
        hasEngine = true;
      }
      const reverse = key === 'reverse engine';
      const steering = key === 'steering engine';
      const point: EnginePoint = {
        x: child.value(1) * 0.5,
        y: child.value(2) * 0.5,
        zoom: child.getSize() > 3 ? child.value(3) : 1,
        facing: reverse ? 180 : 0,
        gimbal: 0,
        steering: 'none',
        side: 'under',
      };
      for (const grand of child.children) {
        const grandKey = grand.tokenOr(0);
        if (grandKey === 'zoom' && grand.getSize() >= 2) point.zoom = grand.value(1);
        else if (grandKey === 'angle' && grand.getSize() >= 2) point.facing += grand.value(1);
        else if (grandKey === 'gimbal' && grand.getSize() >= 2) point.gimbal += grand.value(1);
        else if (grandKey === 'over' || grandKey === 'under') point.side = grandKey;
        else if (steering && (grandKey === 'left' || grandKey === 'right' || grandKey === 'none'))
          point.steering = grandKey;
      }
      // The list selection (:557-558): plain engines forward, the other two
      // keys their own list.
      if (!reverse && !steering) ship.enginePoints.push(point);
      else if (reverse) ship.reverseEnginePoints.push(point);
      else ship.steeringEnginePoints.push(point);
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
    } else if (key === 'fighter' || key === 'drone' || key === 'bay') {
      // The reference's bay declarations (Ship.cpp:675-700): the
      // backwards-compatible `fighter <x> <y>` / `drone <x> <y>` shorthand
      // (category Fighter / Drone) and the standard form
      // `bay "<category>" <x> <y>`; the shorthand needs three tokens, the
      // bay form four (:675-676's Size() gates — a bare key is ignored).
      // The first declaration clears the list (the hasBays latch above);
      // the coordinates, side, facing and launch effects are the bay/launch
      // model, not ported (SPEC-0021's deviation) — the spawn-time carry
      // reads the category only.
      const size = child.getSize();
      const isBay = key === 'bay';
      if (size < (isBay ? 4 : 3)) continue;
      const category = isBay ? child.token(1) : key === 'fighter' ? 'Fighter' : 'Drone';
      if (!hasBay) {
        ship.bays = [];
        hasBay = true;
      }
      // The reference removes a bay whose category is not a "bay type"
      // (categories.txt:34-37) at FinishLoading (Ship.cpp:1147-1160); the
      // served data declares none (measured 2026-12-09), so the removal
      // guards a pin bump rather than firing in play.
      if (!BAY_CATEGORIES.has(category)) {
        onWarn?.(`ship "${ship.name}": invalid bay category "${category}"`);
        continue;
      }
      ship.bays.push(category);
    } else if (key === 'description') {
      // The reference's description parse (Ship.cpp:873-880): each
      // `description` line feeds Paragraphs::Load (Paragraphs.cpp:26-35),
      // which appends the line's quoted text newline-terminated; the model's
      // description is the paragraphs concatenated (Paragraphs::ToString,
      // Paragraphs.cpp:63-70). A line without a value is skipped (the
      // reference's hasValue gate, Ship.cpp:873).
      if (child.getSize() >= 2) ship.description += `${child.token(1)}\n`;
    } else {
      // Unrecognized keys warn instead of dropping silently — a pin bump
      // adding ship keys shows up here the way Planet.ts / Outfit.ts /
      // System.ts warn on theirs (the audit's drift detector). The key below
      // is a Milestone 2+ leak.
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
