// The LocationFilter port (gap #8) — the constraint language the mission
// source/destination/waypoint/stopover/clearance keys and the generic
// on-enter/on-land actions use (LocationFilter.cpp:173-199, 525-630).
//
// The synthetic universe pins each filter form against the reference's
// matching rules (LocationFilter.cpp:344-390, 634-688): government,
// attributes (one line = one OR-set, several lines ANDed), system, planet,
// not, neighbor, near, distance, category, visited, outfits. The picks
// (PickSystem/PickPlanet, :481-520) and the distance→near conversion
// (SetOrigin, :452-476) ride the same context.
//
// The real-data tail pins the starter planets' facts (the four starts of
// starts.txt) and the attribute tails the job files' filters key on.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser';
import { buildPlanetFacts } from '../data/PlanetData';
import { indexPlanetsToSystems } from '../data/UniverseData';
import {
  LocationFilter, parseLocationFilter,
  type LocationContext, type PlanetFacts, type SystemFacts,
} from './LocationFilter';

// --- the synthetic universe -------------------------------------------------
// Three systems in a line: Alpha —(1)— Beta, Alpha —(1)— Gamma, Beta —(2)— Gamma.
const DIST: Record<string, number> = {
  'Alpha|Alpha': 0, 'Beta|Beta': 0, 'Gamma|Gamma': 0,
  'Alpha|Beta': 1, 'Beta|Alpha': 1,
  'Alpha|Gamma': 1, 'Gamma|Alpha': 1,
  'Beta|Gamma': 2, 'Gamma|Beta': 2,
};

function syntheticContext(overrides: Partial<LocationContext> = {}): LocationContext {
  const planets = new Map<string, PlanetFacts>([
    ['Alpha Prime', { attributes: ['farming'], government: 'Republic', system: 'Alpha', hasSpaceport: true }],
    ['Beta Prime', { attributes: ['mining', 'hot'], government: 'Empire', system: 'Beta', hasSpaceport: true }],
    ['Gamma Prime', { attributes: ['deep'], government: 'Republic', system: 'Gamma', hasSpaceport: false }],
  ]);
  const systems = new Map<string, SystemFacts>([
    ['Alpha', { government: 'Republic', attributes: ['nice'], links: ['Beta', 'Gamma'], planetNames: ['Alpha Prime'] }],
    ['Beta', { government: 'Empire', attributes: ['hot'], links: ['Alpha'], planetNames: ['Beta Prime'] }],
    ['Gamma', { government: 'Republic', attributes: ['deep'], links: ['Alpha'], planetNames: ['Gamma Prime'] }],
  ]);
  return {
    planets,
    systems,
    distance: (from, to) => DIST[`${from}|${to}`] ?? -1,
    visitedSystems: new Set(['Alpha']),
    visitedPlanets: new Set(['Alpha Prime']),
    rand: () => 0,
    ...overrides,
  };
}

// Parse a LocationFilter from indented filter lines (the children a mission's
// source/destination/waypoint/stopover key carries).
function filterOf(body: string): LocationFilter {
  const root = parseData(`filter\n${body}\n`);
  return parseLocationFilter(root.children[0]);
}

describe('LocationFilter — the planet forms', () => {
  const ctx = syntheticContext();

  it('matches an empty filter against everything', () => {
    // An empty filter node has no children → isEmpty, matches any planet.
    const f = filterOf('');
    expect(f.isEmpty).toBe(true);
    expect(f.matchesPlanet('Alpha Prime', null, ctx)).toBe(true);
    expect(f.matchesPlanet('Beta Prime', null, ctx)).toBe(true);
  });

  it('government matches the planet\'s government', () => {
    const f = filterOf('\tgovernment "Republic"\n');
    expect(f.isEmpty).toBe(false);
    expect(f.matchesPlanet('Alpha Prime', null, ctx)).toBe(true);
    expect(f.matchesPlanet('Gamma Prime', null, ctx)).toBe(true);
    expect(f.matchesPlanet('Beta Prime', null, ctx)).toBe(false);
  });

  it('attributes: one line is one OR-set, several lines are ANDed', () => {
    // Beta Prime carries {mining, hot}; one line ORs its tokens.
    const or = filterOf('\tattributes "mining" "hot"\n');
    expect(or.matchesPlanet('Beta Prime', null, ctx)).toBe(true);
    const and = filterOf('\tattributes "mining"\n\tattributes "hot"\n');
    expect(and.matchesPlanet('Beta Prime', null, ctx)).toBe(true);
    // Alpha Prime has neither → the AND fails on the first set.
    expect(and.matchesPlanet('Alpha Prime', null, ctx)).toBe(false);
    // An empty attribute set is dropped (a likely typo, LocationFilter.cpp:571-573).
    const empty = filterOf('\tattributes\n');
    expect(empty.attributes.length).toBe(0);
  });

  it('system matches the planet\'s system', () => {
    const f = filterOf('\tsystem "Beta"\n');
    expect(f.matchesPlanet('Beta Prime', null, ctx)).toBe(true);
    expect(f.matchesPlanet('Alpha Prime', null, ctx)).toBe(false);
  });

  it('planet matches an explicit planet name', () => {
    const f = filterOf('\tplanet "Beta Prime"\n');
    expect(f.matchesPlanet('Beta Prime', null, ctx)).toBe(true);
    expect(f.matchesPlanet('Alpha Prime', null, ctx)).toBe(false);
  });

  it('not inverts the inner filter', () => {
    const f = filterOf('\tnot\n\t\tgovernment "Republic"\n');
    expect(f.matchesPlanet('Beta Prime', null, ctx)).toBe(true);
    expect(f.matchesPlanet('Alpha Prime', null, ctx)).toBe(false);
    // The one-line form.
    const oneLine = filterOf('\tnot government "Republic"\n');
    expect(oneLine.matchesPlanet('Beta Prime', null, ctx)).toBe(true);
  });

  it('an unknown planet never matches', () => {
    const f = filterOf('\tgovernment "Republic"\n');
    expect(f.matchesPlanet('Nowhere', null, ctx)).toBe(false);
  });
});

describe('LocationFilter — the system forms', () => {
  const ctx = syntheticContext();

  it('government matches the system\'s government', () => {
    const f = filterOf('\tgovernment "Empire"\n');
    expect(f.matchesSystem('Beta', null, ctx)).toBe(true);
    expect(f.matchesSystem('Alpha', null, ctx)).toBe(false);
  });

  it('attributes union the system\'s own with its planets\'', () => {
    // Beta system carries "hot"; Beta Prime carries {mining, hot}. A filter
    // for "mining" (only on the planet) matches the system (LocationFilter.
    // cpp:655-670 — the union with the planet objects inside).
    const f = filterOf('\tattributes "mining"\n');
    expect(f.matchesSystem('Beta', null, ctx)).toBe(true);
    // A system with neither its own nor a planet\'s attribute fails.
    const g = filterOf('\tattributes "farming"\n');
    expect(g.matchesSystem('Beta', null, ctx)).toBe(false);
    expect(g.matchesSystem('Alpha', null, ctx)).toBe(true); // Alpha Prime has farming
  });

  it('neighbor matches when a link satisfies the inner filter', () => {
    // Alpha\'s links are Beta (Empire) and Gamma (Republic).
    const f = filterOf('\tneighbor\n\t\tgovernment "Empire"\n');
    expect(f.matchesSystem('Alpha', null, ctx)).toBe(true);
    // Gamma links only Alpha (Republic) → no Empire neighbor.
    expect(f.matchesSystem('Gamma', null, ctx)).toBe(false);
  });

  it('near matches within [min, max] jumps of the center', () => {
    // near "Alpha" 1 → Alpha (0), Beta (1), Gamma (1).
    const f = filterOf('\tnear "Alpha" 1\n');
    expect(f.matchesSystem('Alpha', null, ctx)).toBe(true);
    expect(f.matchesSystem('Beta', null, ctx)).toBe(true);
    expect(f.matchesSystem('Gamma', null, ctx)).toBe(true);
    // near "Beta" 1 → Beta (0), Alpha (1), not Gamma (2).
    const g = filterOf('\tnear "Beta" 1\n');
    expect(g.matchesSystem('Gamma', null, ctx)).toBe(false);
    // The bare form keeps the reference\'s default max of 1 (LocationFilter.h:104).
    const bare = filterOf('\tnear "Alpha"\n');
    expect(bare.centerMaxDistance).toBe(1);
  });

  it('distance is measured from the origin once setOrigin runs', () => {
    // distance 1 1 from Alpha → Beta (1), Gamma (1), not Alpha (0).
    const f = filterOf('\tdistance 1 1\n');
    // Before SetOrigin the origin is unknown → the distance half is inert.
    expect(f.originMaxDistance).toBe(1);
    const withOrigin = f.setOrigin('Alpha');
    expect(withOrigin.matchesSystem('Beta', 'Alpha', ctx)).toBe(true);
    expect(withOrigin.matchesSystem('Gamma', 'Alpha', ctx)).toBe(true);
    expect(withOrigin.matchesSystem('Alpha', 'Alpha', ctx)).toBe(false); // 0 < min 1
  });

  it('setOrigin converts a distance filter into a near-on-origin one', () => {
    const f = filterOf('\tdistance 1 2\n');
    const converted = f.setOrigin('Alpha');
    // The conversion (LocationFilter.cpp:452-476): center = origin, the
    // distance limits become the near limits.
    expect(converted.center).toBe('Alpha');
    expect(converted.centerMinDistance).toBe(1);
    expect(converted.centerMaxDistance).toBe(2);
    expect(converted.originMaxDistance).toBe(-1);
  });

  it('visited gates on the visited set', () => {
    const f = filterOf('\tvisited\n');
    expect(f.systemIsVisited).toBe(true);
    expect(f.matchesSystem('Alpha', null, ctx)).toBe(true);  // visited
    expect(f.matchesSystem('Beta', null, ctx)).toBe(false);  // not visited
    const pf = filterOf('\tvisited planet\n');
    expect(pf.planetIsVisited).toBe(true);
    expect(pf.matchesPlanet('Alpha Prime', null, ctx)).toBe(true);
    expect(pf.matchesPlanet('Beta Prime', null, ctx)).toBe(false);
  });

  it('a ship category never matches a system or planet here', () => {
    // The ship-matching forms have no counterpart in this build\'s flight model
    // (documented): a category filter matches nothing.
    const f = filterOf('\tcategory "Heavy Warship"\n');
    expect(f.shipCategory.size).toBe(1);
    expect(f.matchesSystem('Alpha', null, ctx)).toBe(false);
    expect(f.matchesPlanet('Alpha Prime', null, ctx)).toBe(false);
  });

  it('outfits match against the planet stock hook', () => {
    const ctx2 = syntheticContext({
      planetOutfitStock: (planet) => planet === 'Alpha Prime' ? ['Outfit A', 'Outfit B'] : [],
    });
    const f = filterOf('\toutfits "Outfit A"\n');
    expect(f.matchesPlanet('Alpha Prime', null, ctx2)).toBe(true);
    expect(f.matchesPlanet('Beta Prime', null, ctx2)).toBe(false);
  });
});

describe('LocationFilter — the picks', () => {
  const ctx = syntheticContext();

  it('pickSystem returns a random matching system', () => {
    const f = filterOf('\tgovernment "Republic"\n');
    // rand() = 0 → the first matching system in iteration order (Alpha).
    const pick = f.pickSystem(null, ctx);
    expect(pick).toBe('Alpha');
    // A filter nothing matches picks null.
    const none = filterOf('\tgovernment "Zerg"\n');
    expect(none.pickSystem(null, ctx)).toBeNull();
  });

  it('pickPlanet honours the spaceport requirement and the explicit-planet exception', () => {
    // requireSpaceport: Gamma Prime has no spaceport → excluded.
    const gov = filterOf('\tgovernment "Republic"\n');
    const pick = gov.pickPlanet(null, false, true, ctx);
    expect(pick).toBe('Alpha Prime'); // Gamma Prime excluded (no spaceport)
    // Without the requirement, Gamma Prime is a candidate.
    const any = filterOf('\tgovernment "Republic"\n');
    const picks = new Set<string>();
    // rand() sweeps: collect both Republic planets over several draws.
    for (let i = 0; i < 10; ++i) {
      const c = syntheticContext({ rand: () => (i % 2 === 0 ? 0 : 0.99) });
      const p = any.pickPlanet(null, false, false, c);
      if (p) picks.add(p);
    }
    expect(picks.has('Alpha Prime')).toBe(true);
    expect(picks.has('Gamma Prime')).toBe(true);
  });

  it('pickPlanet with an explicit planets set drops the spaceport rule for those', () => {
    // LocationFilter.cpp:514-515 — the explicit planets-set exception: a
    // planet named in the filter is a candidate even without a spaceport.
    const f = filterOf('\tplanet "Gamma Prime"\n');
    const pick = f.pickPlanet(null, false, true, ctx);
    expect(pick).toBe('Gamma Prime');
  });
});

describe('LocationFilter — the real starter planets', () => {
  // The planet-facts index built from the read-only submodule, the way the
  // app builds it (buildPlanetFacts + the government fallback to the system).
  function realFacts(): { planets: Map<string, PlanetFacts>; systems: Map<string, SystemFacts> } {
    const planetsRoot = parseData(readFileSync('endless-sky/data/map planets.txt', 'utf8'));
    const systemsRoot = parseData(readFileSync('endless-sky/data/map systems.txt', 'utf8'));
    const planetSystem = indexPlanetsToSystems(systemsRoot);
    const raw = buildPlanetFacts(planetsRoot, planetSystem);
    // The system governments for the fallback (Planet.cpp:631-634).
    const sysGov = new Map<string, string>();
    const sysAttr = new Map<string, string[]>();
    const sysLinks = new Map<string, string[]>();
    const sysPlanets = new Map<string, string[]>();
    for (const node of systemsRoot.children) {
      if (node.tokenOr(0) !== 'system') continue;
      const name = node.tokenOr(1);
      let gov = '';
      const attrs: string[] = [];
      const links: string[] = [];
      const planetNames: string[] = [];
      for (const child of node.children) {
        if (child.tokenOr(0) === 'government') gov = child.tokenOr(1);
        else if (child.tokenOr(0) === 'attributes') for (let i = 1; i < child.getSize(); ++i) attrs.push(child.token(i));
        else if (child.tokenOr(0) === 'link') { const l = child.tokenOr(1); if (l) links.push(l); }
        else if (child.tokenOr(0) === 'object') { const p = child.tokenOr(1); if (p) planetNames.push(p); }
      }
      sysGov.set(name, gov);
      sysAttr.set(name, attrs);
      sysLinks.set(name, links);
      sysPlanets.set(name, planetNames);
    }
    const planets = new Map<string, PlanetFacts>();
    for (const [name, f] of raw) {
      const sys = f.system ? sysGov.get(f.system) ?? '' : '';
      planets.set(name, { ...f, government: f.government || sys });
    }
    const systems = new Map<string, SystemFacts>();
    for (const name of sysGov.keys()) {
      systems.set(name, {
        government: sysGov.get(name) ?? '',
        attributes: sysAttr.get(name) ?? [],
        links: sysLinks.get(name) ?? [],
        planetNames: sysPlanets.get(name) ?? [],
      });
    }
    return { planets, systems };
  }

  const { planets, systems } = realFacts();
  const ctx: LocationContext = {
    planets,
    systems,
    distance: () => -1, // the tail tests do not read distance
    visitedSystems: new Set(),
    visitedPlanets: new Set(),
    rand: () => 0,
  };

  it('the four starter planets carry their starts.txt facts', () => {
    // starts.txt: default Rutilicus/New Boston, deep Aludra/Midgard,
    // paradise Alhena/Mainsail, syndicate Scheat/Delve.
    const nb = planets.get('New Boston')!;
    expect(nb.government).toBe('Republic');
    expect(nb.system).toBe('Rutilicus');
    expect(nb.attributes).toEqual(['dirt belt', 'farming', 'textiles']);
    expect(nb.hasSpaceport).toBe(true);
    const midgard = planets.get('Midgard')!;
    expect(midgard.government).toBe('Republic');
    expect(midgard.system).toBe('Aludra');
    expect(midgard.attributes).toEqual(['deep', 'factory', 'mining', 'urban']);
    const mainsail = planets.get('Mainsail')!;
    expect(mainsail.government).toBe('Republic');
    expect(mainsail.system).toBe('Alhena');
    expect(mainsail.attributes).toEqual(['paradise', 'wealthy']);
    const delve = planets.get('Delve')!;
    expect(delve.government).toBe('Syndicate');
    expect(delve.system).toBe('Scheat');
    expect(delve.attributes).toEqual(['core', 'mining']);
  });

  it('the starter planet\'s attribute matches its own filter', () => {
    // The job files key source filters on the starter system\'s attribute (the
    // "tail"): a dirt-belt job reaches New Boston, a deep job reaches Midgard.
    const dirtBelt = filterOf('\tattributes "dirt belt"\n');
    expect(dirtBelt.matchesPlanet('New Boston', null, ctx)).toBe(true);
    expect(dirtBelt.matchesPlanet('Midgard', null, ctx)).toBe(false);
    const deep = filterOf('\tattributes "deep"\n');
    expect(deep.matchesPlanet('Midgard', null, ctx)).toBe(true);
    expect(deep.matchesPlanet('New Boston', null, ctx)).toBe(false);
    const core = filterOf('\tattributes "core"\n');
    expect(core.matchesPlanet('Delve', null, ctx)).toBe(true);
  });

  it('the attribute tails the job filters key on, counted', () => {
    // The measured tails (2026-12-06): the planets carrying each starter
    // attribute — the population a starter-attribute job gate reaches.
    const countPlanets = (attr: string) =>
      [...planets.values()].filter(f => f.attributes.includes(attr)).length;
    expect(countPlanets('dirt belt')).toBe(28);
    expect(countPlanets('deep')).toBe(19);
    expect(countPlanets('paradise')).toBe(15);
    expect(countPlanets('core')).toBe(32);
  });
});