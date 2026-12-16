// The system — a milestone-scoped subset of the reference's System (endless-sky/
// source/System.h/.cpp): the name, government, the stars, the map position,
// the jump neighbors, the departure distances, the belt radius, the trade
// lines, the asteroid/minable definitions, and the objects the system
// contains (the planets and their moons). Planet specs themselves come from
// map planets.txt via the existing Planet parser — this module only maps what
// the system carries.
//
// The object model follows the reference's StellarObject rules
// (System::LoadObjectHelper):
//   - an object is a STAR when its sprite name starts with "star/" — stars
//     carry no distance of their own when they sit at the system center, and
//     multi-star systems place their stars at their distances;
//   - every object carries an optional "offset" (the reference's binary-orbit
//     offset, added to the orbital angle) and an optional explicit "period"
//     (which overrides the mass-derived period);
//   - objects at distance 0 stay at the system center (the reference keeps
//     them; it does not skip them).

import type { DataNode } from '../data/DataNode';

export interface MoonObject {
  // The sprite name, e.g. "planet/ice7-b".
  sprite: string;
  // Orbital distance from the parent (unscaled, as in the file).
  distance: number;
  // The reference's offset (degrees) and explicit period (0 = unset).
  offset: number;
  period: number;
}

// The reference's neighbor distance (System.cpp:50 DEFAULT_NEIGHBOR_DISTANCE):
// PlayerInfo::Visit marks everything within it seen when a system is visited.
export const NEIGHBOR_DISTANCE = 100;

export interface SystemPlanet {
  // The name from the system file (null = scenery — not a landable planet).
  name: string | null;
  sprite: string;
  // Orbital distance from the system center (unscaled, as in the file).
  // 0 = the object sits at the system center.
  distance: number;
  // The reference's offset (degrees) and explicit period (0 = unset).
  offset: number;
  period: number;
  // Nested moon objects (scenery, never landable — the reference does not treat
  // them as landable either).
  moons: MoonObject[];
  // Debug-only wormhole marker (SPEC-0046): the wormhole's name and the system
  // this end links to. Only the synthetic Eden system and the Holeb
  // destination-end injection set it; the file parser never does (the
  // reference's own wormhole objects parse as plain named objects here).
  wormhole?: { name: string; destination: string };
}

export interface SystemStar {
  // The star's sprite name, e.g. "star/g5".
  sprite: string;
  // Orbital distance from the system center (0 = at the center — the normal
  // single-star case; multi-star systems orbit their stars).
  distance: number;
  // The reference's offset (degrees) and explicit period (0 = unset).
  offset: number;
  period: number;
}

export interface SystemAsteroid {
  // The full sprite name, e.g. "asteroid/small rock/spin".
  sprite: string;
  count: number;
  // The energy level — in the reference it drives spin rate, velocity and
  // explosion energy.
  energy: number;
  // The file's own name: "small rock" for a regular asteroid, "copper" for a
  // minable.
  name: string;
  // True when this is a minable (placed on the belt ellipse) — false = a
  // regular asteroid of the tiled field.
  minable: boolean;
  // Debug-only ring radius (SPEC-0045): the belt radius this ring is placed
  // at, overriding the system's single belt. Only the synthetic Eden system
  // sets it; the file parser never does, and buildScene falls back to
  // system.belt when it is unset.
  ringRadius?: number;
}

// One fleet-arrival event the system carries (the `fleet "<name>" <period>`
// lines of map systems.txt): the reference rolls every event EVERY step by
// its period — 60 rolls per simulated second (Engine::SpawnFleets, Engine.cpp:
// 1871/:2057-2058) — and places five seconds' worth on system entry
// (Engine::Set).
export interface FleetEvent {
  // The fleet definition's name (resolved against the fleet data files).
  name: string;
  // The arrival period — the reference's period counts steps (one roll per
  // step, so a period of 600 is ≈ one arrival per 10 seconds).
  period: number;
}

// One raid fleet the system sends when the player is the raiding government's
// enemy (the `raid` lines of map systems.txt — System.cpp:311, which override
// the government's own raid fleets, System.cpp:1181-1186).
export interface SystemRaidFleet {
  name: string;
  minAttraction: number;
  maxAttraction: number;
}

// One `trade "<commodity>" <base>` line (System.cpp:421-422: the line sets the
// commodity's base price, Price::SetBase, System.cpp:1297-1301 — the live
// price is base + int(-100·erf(supply/LIMIT)), System.cpp:1305-1308, read
// through the economy layer, src/game/Economy.ts). The system's trade map is
// what System::HasTrade tests (System.cpp:1291-1294 — the trading button's
// second gate, PlanetPanel.cpp:222/:295).
export interface SystemTradeEntry {
  commodity: string;
  base: number;
}

export interface System {
  name: string;
  government: string;
  attributes: string[];
  // The system's fleet-arrival events, in file order.
  fleetEvents: FleetEvent[];
  // The system's own raid fleets, in file order (empty = the system uses its
  // government's raid fleets).
  raidFleets: SystemRaidFleet[];
  // The system's stars, in file order (the reference's isStar rule: the sprite
  // starts with "star/").
  stars: SystemStar[];
  // The primary star's sprite (stars[0], '' when the system has none) — kept
  // for the single-star systems and the star-mass lookup.
  sprite: string;
  // The system's map position (the systems.txt "pos" line) — the reference's
  // jump directions and departure calculations work in this plane.
  pos: { x: number; y: number };
  // The departure distances (the "departure" line): the ship must be outside
  // the hyperspace departure distance to jump (Ship::IsReadyToJump).
  hyperDepartureDistance: number;
  jumpDepartureDistance: number;
  // The extra arrival distances (the "arrival" line, SPEC-0005): added to the
  // hyperspace exit distance (Ship::DoHyperspaceLogic). null = the system
  // carries no "arrival" line, so the habitable-based gamerule distance
  // applies (System::ExtraHyperArrivalDistance).
  extraHyperArrivalDistance: number | null;
  extraJumpArrivalDistance: number | null;
  // The system's explicit "habitable" line (null = absent, so the habitable
  // distance sums the star sprites' — System.cpp:410-413, :579-597).
  explicitHabitable: number | null;
  // Jump-neighbor system names (the system's `link` lines).
  links: string[];
  // The planets in the system, in file order. The stars are not planets.
  planets: SystemPlanet[];
  // The asteroid belt radius — the reference defaults to 1500.
  belt: number;
  // Regular and minable asteroids, in file order.
  asteroids: SystemAsteroid[];
  // The system's trade lines, in file order (the reference's trade map —
  // System.cpp:421-422). Empty when the system carries none: 480 of the 685
  // systems do (measured 2026-12-06), each with its 10 ranged commodities.
  // HasTrade() is the reference's System::HasTrade (System.cpp:1291-1294).
  trade: SystemTradeEntry[];
}

export interface ParseSystemOptions {
  onWarn?: (message: string) => void;
  // Resolves a minable name (e.g. "copper") to its full sprite name
  // (e.g. "asteroid/gold/spin"). Return null for an unknown name. Only the
  // `minables` lines need it — regular asteroids derive their sprite from the
  // file name.
  resolveMinable?: (name: string) => string | null;
}

const DEFAULT_BELT = 1500;

function numericChild(node: DataNode, key: string): number {
  for (const child of node.children) {
    if (child.tokenOr(0) === key) {
      const n = Number(child.tokenOr(1));
      return Number.isFinite(n) ? n : 0;
    }
  }
  return 0;
}

// Pure parse: read a `system` node into a System.
export function parseSystem(node: DataNode, options: ParseSystemOptions = {}): System {
  const onWarn = options.onWarn;
  if (node.tokenOr(0) !== 'system') {
    throw new Error(`node is not a system (line ${node.lineNumber})`);
  }
  const system: System = {
    name: node.tokenOr(1),
    government: '',
    attributes: [],
    fleetEvents: [],
    raidFleets: [],
    stars: [],
    sprite: '',
    pos: { x: 0, y: 0 },
    hyperDepartureDistance: 0,
    jumpDepartureDistance: 0,
    extraHyperArrivalDistance: null,
    extraJumpArrivalDistance: null,
    explicitHabitable: null,
    links: [],
    planets: [],
    belt: DEFAULT_BELT,
    asteroids: [],
    trade: [],
  };

  for (const child of node.children) {
    const key = child.tokenOr(0);
    if (key === 'government') {
      system.government = child.tokenOr(1);
    } else if (key === 'attributes') {
      for (let i = 1; i < child.getSize(); ++i) system.attributes.push(child.token(i));
    } else if (key === 'link') {
      const name = child.tokenOr(1);
      if (name && !system.links.includes(name)) system.links.push(name);
    } else if (key === 'fleet') {
      // `fleet "Small Southern Merchants" 600` — name and arrival period.
      const name = child.tokenOr(1);
      const period = Number(child.tokenOr(2));
      if (!name) {
        onWarn?.(`system "${system.name}": fleet line with no name (line ${child.lineNumber})`);
      } else if (!Number.isFinite(period) || period <= 0) {
        onWarn?.(`system "${system.name}": fleet "${name}" has no valid period (line ${child.lineNumber})`);
      } else {
        system.fleetEvents.push({ name, period: Math.round(period) });
      }
    } else if (key === 'raid') {
      // `raid "pirate raid" 8 2` — fleet, min attraction, max attraction
      // (RaidFleet.cpp:45-47: the first number is the minimum, the second
      // the maximum; the defaults — min 2, max 0 — apply only to an absent
      // token. A maximum of 0 means no ceiling (PlayerInfo.cpp:1569); a
      // stated value is used as-is, and a non-numeric token reads as 0
      // (DataNode.cpp:121-131).
      const name = child.tokenOr(1);
      if (!name) {
        onWarn?.(`system "${system.name}": raid line with no fleet (line ${child.lineNumber})`);
        continue;
      }
      const attraction = (index: number, fallback: number): number => {
        if (child.getSize() <= index) return fallback;
        const token = child.tokenOr(index);
        const value = Number(token);
        if (!Number.isFinite(value)) {
          onWarn?.(`system "${system.name}": raid "${name}" attraction "${token}" is not a number (line ${child.lineNumber}); reading 0`);
          return 0;
        }
        return value;
      };
      system.raidFleets.push({
        name,
        minAttraction: attraction(2, 2),
        maxAttraction: attraction(3, 0),
      });
    } else if (key === 'pos' && child.getSize() >= 3) {
      const x = Number(child.tokenOr(1));
      const y = Number(child.tokenOr(2));
      if (Number.isFinite(x) && Number.isFinite(y)) system.pos = { x, y };
    } else if (key === 'departure') {
      // `departure 1000` sets both distances (the hyper value is the absolute
      // value); the children override per type: `link <v>` for hyperspace,
      // `jump <v>` for jump drives (System::Load).
      if (child.getSize() >= 2) {
        const n = Number(child.tokenOr(1));
        if (Number.isFinite(n)) {
          system.jumpDepartureDistance = n;
          system.hyperDepartureDistance = Math.abs(n);
        }
      }
      for (const grand of child.children) {
        const type = grand.tokenOr(0);
        if (grand.getSize() < 2) continue;
        const n = Number(grand.tokenOr(1));
        if (!Number.isFinite(n)) continue;
        if (type === 'link') system.hyperDepartureDistance = n;
        else if (type === 'jump') system.jumpDepartureDistance = Math.abs(n);
      }
    } else if (key === 'arrival') {
      // `arrival 1313.28` sets both extra arrival distances (the jump value is
      // the absolute value); the children override per drive: `link <v>` for
      // hyperspace, `jump <v>` for jump drives (System::Load, SPEC-0005). These
      // add to the hyperspace exit distance (Ship::DoHyperspaceLogic).
      if (child.getSize() >= 2) {
        const n = Number(child.tokenOr(1));
        if (Number.isFinite(n)) {
          system.extraHyperArrivalDistance = n;
          system.extraJumpArrivalDistance = Math.abs(n);
        }
      }
      for (const grand of child.children) {
        const type = grand.tokenOr(0);
        if (grand.getSize() < 2) continue;
        const n = Number(grand.tokenOr(1));
        if (!Number.isFinite(n)) continue;
        if (type === 'link') system.extraHyperArrivalDistance = n;
        else if (type === 'jump') system.extraJumpArrivalDistance = Math.abs(n);
      }
    } else if (key === 'habitable') {
      // An explicit habitable distance for the system (System::Load); when
      // absent the habitable distance sums the star sprites' (SPEC-0005).
      // The reference skips valueless keys (the hasValue guard, System.cpp:
      // 234-238), so the size guard matches its effective behavior:
      // Number('') is 0, and a stated 0 would short-circuit the sum.
      if (child.getSize() >= 2) {
        const n = Number(child.tokenOr(1));
        if (Number.isFinite(n)) system.explicitHabitable = n;
      }
    } else if (key === 'belt') {
      const n = Number(child.tokenOr(1));
      if (Number.isFinite(n) && n > 0) system.belt = n;
    } else if (key === 'asteroids' || key === 'minables') {
      // `asteroids "small rock" 1 1.9188` — name, count, energy.
      // `minables copper 7 2.11726` — minable name, count, energy.
      const name = child.tokenOr(1);
      const count = Math.max(0, Number(child.tokenOr(2)) || 0);
      const energy = Number(child.tokenOr(3)) || 0;
      if (!name) {
        onWarn?.(`system "${system.name}": asteroid line with no name (line ${child.lineNumber})`);
        continue;
      }
      if (key === 'minables') {
        const sprite = options.resolveMinable?.(name) ?? null;
        if (!sprite) {
          // An unknown minable — skip it rather than invent a sprite.
          onWarn?.(`system "${system.name}": unknown minable "${name}" (line ${child.lineNumber})`);
          continue;
        }
        system.asteroids.push({ sprite, count, energy, name, minable: true });
      } else {
        system.asteroids.push({ sprite: `asteroid/${name}/spin`, count, energy, name, minable: false });
      }
    } else if (key === 'object') {
      // An object is a node with an optional name and children for the
      // sprite/distance/offset/period lines — e.g. `object "New Boston"`
      // carrying `sprite planet/cloud6` and `distance 513.86`. Nested
      // `object` children are its moons (scenery).
      const objectName = child.tokenOr(1) || null;
      const sprite = numericString(child, 'sprite');
      const distance = numericChild(child, 'distance');
      const offset = numericChild(child, 'offset');
      const period = numericChild(child, 'period');
      const moons: MoonObject[] = [];
      for (const grand of child.children) {
        if (grand.tokenOr(0) !== 'object') continue;
        const moonSprite = numericString(grand, 'sprite');
        if (!moonSprite) continue;
        moons.push({
          sprite: moonSprite,
          distance: numericChild(grand, 'distance'),
          offset: numericChild(grand, 'offset'),
          period: numericChild(grand, 'period'),
        });
      }
      if (sprite === '') continue;
      // The reference's star rule (System::LoadObjectHelper): an object is a
      // star when its sprite name starts with "star/".
      if (sprite.startsWith('star/')) {
        system.stars.push({ sprite, distance: Math.max(distance, 0), offset, period });
        if (!system.sprite) system.sprite = sprite;
        continue;
      }
      if (distance < 0) {
        onWarn?.(`system "${system.name}": object "${objectName ?? sprite}" has a negative distance (line ${child.lineNumber})`);
        continue;
      }
      // Distance-0 objects stay at the system center (the reference keeps
      // them); so do the named and scenery planets alike.
      system.planets.push({ name: objectName, sprite, distance, offset, period, moons });
    } else if (key === 'trade') {
      // `trade "Food" 231` — the commodity and its base price
      // (System.cpp:421-422, Size >= 3; a shorter line is skipped silently,
      // as the reference's condition does). A repeated commodity resets its
      // base like the reference's map assignment (trade[value].SetBase —
      // System.cpp:1297-1301).
      if (child.getSize() >= 3) {
        const commodity = child.tokenOr(1);
        const base = child.value(2);
        const existing = system.trade.find(entry => entry.commodity === commodity);
        if (existing) existing.base = base;
        else system.trade.push({ commodity, base });
      }
    } else if (key === 'hazard' || key === 'haze'
      || key === 'ramscop' || key === 'jump range' || key === 'shrouded' || key === 'hidden'
      || key === 'starfield density' || key === 'music' || key === 'speed') {
      // System-level facts the flight view does not show — skipped deliberately.
      // (`arrival` and `habitable` are parsed above — they feed the hyperspace
      // exit distance, SPEC-0005.)
      continue;
    } else {
      onWarn?.(`system "${system.name}": unrecognized key "${key}" (line ${child.lineNumber})`);
    }
  }

  return system;
}

function numericString(node: DataNode, key: string): string {
  for (const child of node.children) {
    if (child.tokenOr(0) === key) return child.tokenOr(1);
  }
  return '';
}

// The system's habitable distance (SPEC-0005): the explicit `habitable` line
// when the system carries one, else the sum of its star sprites' habitable
// distances. The reference sums every stellar object's sprite habitable
// distance (System.cpp:579-597) and only the star nodes of stars.txt carry
// one (a planet sprite's is 0), so summing the system's stars is the same. A
// star sprite with no habitable value contributes 0. `starHabitable` is the
// stars.txt habitable map (StarMasses.habitable).
export function systemHabitableDistance(system: System, starHabitable: Map<string, number>): number {
  if (system.explicitHabitable !== null) return system.explicitHabitable;
  let habitable = 0;
  for (const star of system.stars) habitable += starHabitable.get(star.sprite) ?? 0;
  return habitable;
}