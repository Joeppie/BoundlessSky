// The LocationFilter — a port of the reference's LocationFilter
// (endless-sky/source/LocationFilter.h/.cpp): the constraint language the
// mission `source` / `destination` / `waypoint` / `stopover` / `clearance`
// keys and the generic "on enter" / "on land" actions use (Mission.cpp:291-337,
// MissionAction.cpp:112-125). The measured load (gap #8): 700/748 job blocks
// carry a source filter (government 517, attributes 342, not 157, near 74,
// neighbor 12, distance 6) and 523/748 a destination one (distance 482,
// government 372, attributes 271, not 155, neighbor 11) — the language the
// 748 job missions' gates ride on, plus the starter planets' attribute tails.
//
// The grammar (LocationFilter.cpp:173-199, 525-630):
//   - `planet <name>...` / `system <name>...` / `government <name>...` —
//     value tokens and child-node tokens alike (the nested form).
//   - `attributes <name>...` — one line is one OR-set; several lines are ANDed
//     (each set must match at least one attribute).
//   - `not <filter>` / `neighbor <filter>` — the negation and the
//     "borders the player's location" forms; a bare `not`/`neighbor` line
//     introduces nested lines, `not attributes "x"` is the one-line form.
//   - `near <system> [min] [max]` — the candidate must be within [min, max]
//     jumps of the center (a bare `near` keeps the reference's default max of
//     1, LocationFilter.h:104).
//   - `distance [min] max` — measured from the origin (the player's system);
//     converted to a `near` on the origin at instantiate (SetOrigin,
//     :452-476).
//   - `outfits <name>...` / `category <name>...` / `visited` / `visited planet`
//     — carried; the ship-matching forms (category/outfits on a ship) have no
//     counterpart in this build's flight model (documented at the call sites).
//
// Matching (LocationFilter.cpp:344-390, 634-688): a planet matches its
// government, its attribute sets, its not-filters, its outfit stock and its
// system (the system-level parts run once — the didPlanet flag); a system
// matches its government, its attribute sets (unioned with the attributes of
// the planet objects inside it, :660-669), its not-filters, the neighbor
// filters (at least one link matches each), and the near/distance limits
// (BFS hop counts over the jump links — the reference's DistanceMap::Days
// reduced to the hyperlane graph; the wormhole strategies and the
// `distance calculation settings` have no counterpart, documented).
//
// The picks (PickSystem :481-495, PickPlanet :500-520): a random candidate
// that matches — the destination filter of a mission with no explicit
// destination resolves here at instantiate (Mission.cpp:1564-1568), the
// waypoint/stopover filter forms at :1529-1557.

import type { DataNode } from '../data/DataNode.ts';

// The facts a planet must carry for the filters (LocationFilter.cpp:344-379):
// its government, its attributes, its system, and whether it offers missions
// (the reference's OffersMissions service — the spaceport's mission-offering
// port; a default spaceport grants it, Port.cpp:193-198).
export interface PlanetFacts {
  attributes: string[];
  government: string;
  // The system the planet sits in (undefined when the index does not know it).
  system: string | undefined;
  // Whether the planet's port offers missions (the default spaceport and an
  // explicit "offers missions" service both do).
  hasSpaceport: boolean;
}

// The facts a system must carry (LocationFilter.cpp:634-688): its government,
// its own attributes, its jump links, and the names of the planet objects
// inside it (the system match unions their attributes, :660-669).
export interface SystemFacts {
  government: string;
  attributes: string[];
  links: string[];
  planetNames: string[];
}

// The world the filters match against — injected by the layer that holds the
// universe and planet-facts indexes (Game), synthetic in tests.
export interface LocationContext {
  planets: Map<string, PlanetFacts>;
  systems: Map<string, SystemFacts>;
  // The hop count from one system to another over the jump links (the
  // reference's DistanceMap::Days reduced to the hyperlane graph); -1 when
  // there is no route.
  distance(from: string, to: string): number;
  visitedSystems: Set<string>;
  visitedPlanets: Set<string>;
  // The outfits buyable at a planet (the `outfits` form, :374-376) — empty
  // when the caller does not track stock.
  planetOutfitStock?(planet: string): string[];
  // The random source the picks draw from (the reference's Random::Int).
  rand: () => number;
}

export class LocationFilter {
  // The reference's isEmpty (LocationFilter.h:83): no specification at all.
  isEmpty = true;

  planets = new Set<string>();
  // One OR-set per `attributes` line; the sets are ANDed (:563-574).
  attributes: string[][] = [];
  systems = new Set<string>();
  governments = new Set<string>();
  // The "near <system>" center and its [min, max] jump limits — the bare
  // form's max is the reference's default 1 (LocationFilter.h:104).
  center: string | null = null;
  centerMinDistance = 0;
  centerMaxDistance = 1;
  // The "distance [min] max" limits, measured from the origin.
  originMinDistance = 0;
  originMaxDistance = -1;
  // At least one outfit from each set must be available (:610-621).
  outfits: string[][] = [];
  // A ship must belong to one of these categories (:602-609) — carried; the
  // ship matching has no counterpart in this build's flight model.
  shipCategory = new Set<string>();
  systemIsVisited = false;
  planetIsVisited = false;
  notFilters: LocationFilter[] = [];
  neighborFilters: LocationFilter[] = [];

  // The reference's Load (LocationFilter.cpp:173-199): every child is a
  // filter line; `not`/`neighbor` build a nested filter (the bare form loads
  // the line's children into it, the one-line form loads the line itself).
  load(node: DataNode, onWarn?: (message: string) => void): void {
    for (const child of node.children) {
      const key = child.tokenOr(0);
      if (key === 'not' || key === 'neighbor') {
        const filter = new LocationFilter();
        if (key === 'not') this.notFilters.push(filter);
        else this.neighborFilters.push(filter);
        if (child.getSize() === 1) filter.load(child, onWarn);
        else filter.loadChild(child, onWarn);
      } else {
        this.loadChild(child, onWarn);
      }
    }
    this.recomputeEmpty();
  }

  // One line of conditions (LocationFilter.cpp:525-630).
  private loadChild(child: DataNode, onWarn?: (message: string) => void): void {
    const isNot = child.tokenOr(0) === 'not' || child.tokenOr(0) === 'neighbor';
    const valueIndex = 1 + (isNot ? 1 : 0);
    const key = child.tokenOr(isNot ? 1 : 0);
    if (key === 'not' || key === 'neighbor') {
      // A nested not/neighbor on one line — the reference traces and skips
      // (LocationFilter.cpp:536-538: "must be nested if used together").
      onWarn?.(`Skipping unsupported use of "not" and "neighbor" (line ${child.lineNumber}): these keywords must be nested if used together.`);
    } else if (key === 'planet') {
      for (let i = valueIndex; i < child.getSize(); ++i) this.planets.add(child.token(i));
      for (const grand of child.children)
        for (let i = 0; i < grand.getSize(); ++i) this.planets.add(grand.token(i));
    } else if (key === 'system') {
      for (let i = valueIndex; i < child.getSize(); ++i) this.systems.add(child.token(i));
      for (const grand of child.children)
        for (let i = 0; i < grand.getSize(); ++i) this.systems.add(grand.token(i));
    } else if (key === 'government') {
      for (let i = valueIndex; i < child.getSize(); ++i) this.governments.add(child.token(i));
      for (const grand of child.children)
        for (let i = 0; i < grand.getSize(); ++i) this.governments.add(grand.token(i));
    } else if (key === 'attributes') {
      const set: string[] = [];
      for (let i = valueIndex; i < child.getSize(); ++i) set.push(child.token(i));
      for (const grand of child.children)
        for (let i = 0; i < grand.getSize(); ++i) set.push(grand.token(i));
      // Don't allow empty attribute sets; that's probably a typo (:571-573).
      if (set.length) this.attributes.push(set);
    } else if (key === 'near' && child.getSize() >= 1 + valueIndex) {
      this.center = child.token(valueIndex);
      if (child.getSize() === 2 + valueIndex) {
        this.centerMaxDistance = child.value(1 + valueIndex);
      } else if (child.getSize() >= 3 + valueIndex) {
        this.centerMinDistance = child.value(1 + valueIndex);
        this.centerMaxDistance = child.value(2 + valueIndex);
      }
      // The child's `distance calculation settings` (if any) have no
      // counterpart — the BFS distance is the hyperlane graph alone.
    } else if (key === 'distance' && child.getSize() >= 1 + valueIndex) {
      if (child.getSize() === 1 + valueIndex) {
        this.originMaxDistance = child.value(valueIndex);
      } else if (child.getSize() >= 2 + valueIndex) {
        this.originMinDistance = child.value(valueIndex);
        this.originMaxDistance = child.value(1 + valueIndex);
      }
    } else if (key === 'category' && child.getSize() >= 2 + (isNot ? 1 : 0)) {
      for (let i = valueIndex; i < child.getSize(); ++i) this.shipCategory.add(child.token(i));
      for (const grand of child.children)
        for (const token of grand.tokens) this.shipCategory.add(token);
    } else if (key === 'outfits' && child.getSize() >= 2 + (isNot ? 1 : 0)) {
      const set: string[] = [];
      for (let i = valueIndex; i < child.getSize(); ++i) set.push(child.token(i));
      for (const grand of child.children)
        for (let i = 0; i < grand.getSize(); ++i) set.push(grand.token(i));
      if (set.length) this.outfits.push(set);
    } else if (key === 'visited') {
      this.systemIsVisited = true;
      if (child.getSize() >= 2 + (isNot ? 1 : 0) && child.token(valueIndex) === 'planet')
        this.planetIsVisited = true;
    } else {
      onWarn?.(`Skipping unrecognized LocationFilter attribute "${key}" (line ${child.lineNumber}).`);
    }
  }

  private recomputeEmpty(): void {
    this.isEmpty = this.planets.size === 0 && this.attributes.length === 0
      && this.systems.size === 0 && this.governments.size === 0
      && this.center === null && this.originMaxDistance < 0
      && this.notFilters.length === 0 && this.neighborFilters.length === 0
      && this.outfits.length === 0 && this.shipCategory.size === 0
      && !this.systemIsVisited && !this.planetIsVisited;
  }

  // The reference's SetsIntersect (LocationFilter.cpp:38-55): at least one
  // common element.
  private static intersects(a: Iterable<string>, b: Iterable<string>): boolean {
    const setB = b instanceof Set ? b : new Set(b);
    for (const x of a) if (setB.has(x)) return true;
    return false;
  }

  // The reference's Matches(planet, origin) (LocationFilter.cpp:344-379).
  matchesPlanet(planet: string, origin: string | null, ctx: LocationContext): boolean {
    const facts = ctx.planets.get(planet);
    if (!facts) return false;
    if (this.planetIsVisited && !ctx.visitedPlanets.has(planet)) return false;
    // If a ship class was given, do not match planets (:356-358).
    if (this.shipCategory.size > 0) return false;
    if (this.governments.size > 0 && !this.governments.has(facts.government)) return false;
    if (this.planets.size > 0 && !this.planets.has(planet)) return false;
    for (const attr of this.attributes)
      if (!LocationFilter.intersects(attr, facts.attributes)) return false;
    for (const filter of this.notFilters)
      if (filter.matchesPlanet(planet, origin, ctx)) return false;
    for (const outfitSet of this.outfits) {
      const stock = ctx.planetOutfitStock?.(planet) ?? [];
      if (!LocationFilter.intersects(outfitSet, stock)) return false;
    }
    // The system-level parts run once, with didPlanet (LocationFilter.cpp:378).
    if (!facts.system) return false;
    return this.matchesSystemParts(facts.system, origin, ctx, true);
  }

  // The reference's Matches(system, origin) (LocationFilter.cpp:383-390).
  matchesSystem(system: string, origin: string | null, ctx: LocationContext): boolean {
    // If a ship class was given, do not match systems (:385-387).
    if (this.shipCategory.size > 0) return false;
    return this.matchesSystemParts(system, origin, ctx, false);
  }

  // The system-level match (LocationFilter.cpp:634-688). didPlanet: the
  // planet-level checks (government/attributes/not) already ran on the planet.
  private matchesSystemParts(system: string, origin: string | null, ctx: LocationContext, didPlanet: boolean): boolean {
    const facts = ctx.systems.get(system);
    if (!facts) return false;
    if (this.systems.size > 0 && !this.systems.has(system)) return false;
    if (this.systemIsVisited && !ctx.visitedSystems.has(system)) return false;

    if (!didPlanet) {
      if (this.governments.size > 0 && !this.governments.has(facts.government)) return false;
      // This filter is being applied to a system, not a planet: check whether
      // the system, or any planet within it, has one of the required
      // attributes from each set (:655-670).
      if (this.attributes.length > 0) {
        for (const attr of this.attributes) {
          let matches = LocationFilter.intersects(attr, facts.attributes);
          if (!matches) {
            for (const planetName of facts.planetNames) {
              const planetFacts = ctx.planets.get(planetName);
              if (planetFacts && LocationFilter.intersects(attr, planetFacts.attributes)) {
                matches = true;
                break;
              }
            }
          }
          if (!matches) return false;
        }
      }
      for (const filter of this.notFilters)
        if (filter.matchesSystem(system, origin, ctx)) return false;
    }

    // At least one neighbor of the system matches each neighbor filter
    // (MatchesNeighborFilters, :111-128).
    if (!this.matchesNeighborFilters(facts.links, system, origin, ctx)) return false;

    // The near/distance limits: the reference's Distance(center, system,
    // maximum) returns -1 past the maximum, and -1 < min fails the match
    // (:680-685).
    if (this.center) {
      const d = ctx.distance(this.center, system);
      const limited = d > this.centerMaxDistance ? -1 : d;
      if (limited < this.centerMinDistance) return false;
    }
    if (origin && this.originMaxDistance >= 0) {
      const d = ctx.distance(origin, system);
      const limited = d > this.originMaxDistance ? -1 : d;
      if (limited < this.originMinDistance) return false;
    }
    return true;
  }

  private matchesNeighborFilters(links: string[], hub: string, origin: string | null, ctx: LocationContext): boolean {
    for (const filter of this.neighborFilters) {
      let hasMatch = false;
      for (const neighbor of links) {
        if (filter.matchesSystem(neighbor, origin, ctx)) {
          hasMatch = true;
          break;
        }
      }
      if (!hasMatch) return false;
    }
    return true;
  }

  // The reference's SetOrigin (LocationFilter.cpp:452-476): convert a
  // "distance" filter into a "near <origin>" one.
  setOrigin(origin: string | null): LocationFilter {
    if (this.isEmpty || this.originMaxDistance < 0) return this;
    if (!origin || this.center) return this;
    const result = this.clone();
    result.center = origin;
    result.centerMinDistance = this.originMinDistance;
    result.centerMaxDistance = this.originMaxDistance;
    result.originMinDistance = 0;
    result.originMaxDistance = -1;
    return result;
  }

  private clone(): LocationFilter {
    const copy = new LocationFilter();
    copy.isEmpty = this.isEmpty;
    copy.planets = new Set(this.planets);
    copy.attributes = this.attributes.map(a => [...a]);
    copy.systems = new Set(this.systems);
    copy.governments = new Set(this.governments);
    copy.center = this.center;
    copy.centerMinDistance = this.centerMinDistance;
    copy.centerMaxDistance = this.centerMaxDistance;
    copy.originMinDistance = this.originMinDistance;
    copy.originMaxDistance = this.originMaxDistance;
    copy.outfits = this.outfits.map(o => [...o]);
    copy.shipCategory = new Set(this.shipCategory);
    copy.systemIsVisited = this.systemIsVisited;
    copy.planetIsVisited = this.planetIsVisited;
    copy.notFilters = this.notFilters.map(f => f.clone());
    copy.neighborFilters = this.neighborFilters.map(f => f.clone());
    return copy;
  }

  // The reference's PickSystem (LocationFilter.cpp:481-495): a random system
  // that matches (the waypoint filter form's pick, Mission.cpp:1529-1535).
  pickSystem(origin: string | null, ctx: LocationContext): string | null {
    const options: string[] = [];
    for (const name of ctx.systems.keys()) {
      if (this.matchesSystem(name, origin, ctx)) options.push(name);
    }
    if (options.length === 0) return null;
    return options[randomIndex(ctx.rand, options.length)];
  }

  // The reference's PickPlanet (LocationFilter.cpp:500-520): a random planet
  // that matches. The reductions this build forces, documented:
  //   - the candidate list is the planet-facts index (every named planet with
  //     a loadable spec); the reference also binds nested moons to planets
  //     (System.cpp:1190-1206) — this build treats them as scenery, so they
  //     are not candidates;
  //   - the CanLand gate (:513) has no counterpart — every spec planet is
  //     landable here (no accessibility/politics gating, docs/LIMITS.md);
  //   - wormholes (:511) do not exist here.
  // The spaceport requirement (:512, requireSpaceport) and the explicit
  // planets-set exception (:514-515) carry over.
  pickPlanet(origin: string | null, hasClearance: boolean, requireSpaceport: boolean, ctx: LocationContext): string | null {
    const options: string[] = [];
    for (const [name, facts] of ctx.planets) {
      if (requireSpaceport && !facts.hasSpaceport && (this.planets.size === 0 || !this.planets.has(name)))
        continue;
      if (this.matchesPlanet(name, origin, ctx)) options.push(name);
    }
    if (options.length === 0) return null;
    return options[randomIndex(ctx.rand, options.length)];
  }
}

// Random::Int(n) (Random.cpp:77-84) over the injected generator.
function randomIndex(rand: () => number, n: number): number {
  return Math.min(n - 1, Math.floor(rand() * n));
}

// Pure parse: the LocationFilter carried by a mission key's children
// (Mission.cpp:296-297, :303-304, :327-328, :336-337).
export function parseLocationFilter(node: DataNode, onWarn?: (message: string) => void): LocationFilter {
  const filter = new LocationFilter();
  filter.load(node, onWarn);
  return filter;
}