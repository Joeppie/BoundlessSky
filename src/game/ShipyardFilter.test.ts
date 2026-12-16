// The shipyard's buy-list filter (SPEC-0048) — the pure pieces: the
// flyability gate (the departure check over the default outfits — the same
// check Game.departureFlightCheck rides), the name/description search, and
// the confirmation message. The real data is the fixture (the repo's oracle
// idiom): the served catalog and the Basic Ships stock — the ships the
// shipyard e2e drives.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Ship, parseShip } from './Ship.ts';
import { parseData } from '../data/DataParser.ts';
import { parseOutfit, type Outfit } from './Outfit.ts';
import {
  buyConfirmMessage,
  filterShipyardStock,
  matchesShipQuery,
  shipIsFlyable,
} from './ShipyardFilter.ts';

// The served outfit catalog — the four human outfit files (FlightCheck.test
// .ts's shape).
const catalog = new Map<string, Outfit>();
for (const file of ['outfits.txt', 'weapons.txt', 'engines.txt', 'power.txt']) {
  const root = parseData(readFileSync(`endless-sky/data/human/${file}`, 'utf8'));
  for (const node of root.children) {
    if (node.tokenOr(0) !== 'outfit') continue;
    const outfit = parseOutfit(node);
    if (outfit.name && !catalog.has(outfit.name)) catalog.set(outfit.name, outfit);
  }
}

// The Basic Ships stock — the sales.txt entry the shipyard e2e drives.
function stockShip(name: string): Ship {
  const root = parseData(readFileSync('endless-sky/data/human/ships.txt', 'utf8'));
  const node = root.children.find(n => n.tokenOr(0) === 'ship' && n.tokenOr(1) === name);
  if (!node) throw new Error(`ship "${name}" not found in ships.txt`);
  return parseShip(node);
}

const BASIC_SHIPS = ['Shuttle', 'Sparrow', 'Star Barge'].map(stockShip);

// A hand-built flying ship: the attributes map is the whole aggregate (the
// FlightCheck.test.ts fixture shape) — thrust, turn, a battery, bunks,
// mass and dissipation.
function flyingShip(name: string): Ship {
  const ship = new Ship();
  ship.name = name;
  ship.attributes = {
    thrust: 10,
    turn: 10,
    'energy capacity': 10,
    bunks: 1,
    mass: 100,
    'heat dissipation': 0.5,
  };
  return ship;
}

describe('shipIsFlyable (the departure check over the default outfits)', () => {
  it('a ship whose default outfits fail the check is unflyable', () => {
    // A bare hull: no bunks, no thruster, nothing — the check leads with
    // 'no bunks!' (FlightCheck.ts's order).
    const bare = new Ship();
    bare.name = 'Unflyable';
    expect(shipIsFlyable(bare, catalog)).toBe(false);
  });

  it('a ship that passes the check is flyable', () => {
    expect(shipIsFlyable(flyingShip('Flyable'), catalog)).toBe(true);
  });

  it('every Basic Ships stock ship is flyable on the served data', () => {
    // The FlightCheck.test.ts sweep proves all served default outfits pass;
    // the e2e card counts ride this — the filter hides nothing here.
    for (const ship of BASIC_SHIPS) {
      expect(shipIsFlyable(ship, catalog), ship.name).toBe(true);
    }
  });
});

describe('matchesShipQuery (name/description, plain case-insensitive substring)', () => {
  it('an empty (or blank) query matches every ship', () => {
    for (const ship of BASIC_SHIPS) {
      expect(matchesShipQuery(ship, '')).toBe(true);
      expect(matchesShipQuery(ship, '   ')).toBe(true);
    }
  });

  it('matches the name, case-insensitively', () => {
    expect(BASIC_SHIPS.filter(s => matchesShipQuery(s, 'shuttle')).map(s => s.name)).toEqual(['Shuttle']);
    expect(BASIC_SHIPS.filter(s => matchesShipQuery(s, 'SPARROW')).map(s => s.name)).toEqual(['Sparrow']);
  });

  it('matches the description — the served ships carry one (Ship.ts parses it)', () => {
    // The Shuttle's description names Betelgeuse Shipyards; the Sparrow's
    // opens "Classified as an interceptor"; the Star Barge's opens "a
    // cluster of cargo containers".
    expect(BASIC_SHIPS.filter(s => matchesShipQuery(s, 'betelgeuse')).map(s => s.name)).toEqual(['Shuttle']);
    expect(BASIC_SHIPS.filter(s => matchesShipQuery(s, 'interceptor')).map(s => s.name)).toEqual(['Sparrow']);
    expect(BASIC_SHIPS.filter(s => matchesShipQuery(s, 'cargo containers')).map(s => s.name)).toEqual(['Star Barge']);
  });

  it('a query no ship carries matches none', () => {
    expect(BASIC_SHIPS.filter(s => matchesShipQuery(s, 'zzz'))).toEqual([]);
  });
});

describe('filterShipyardStock (flyable, then the query, in stock order)', () => {
  it('the served Basic Ships stock survives whole — order kept', () => {
    const ships = filterShipyardStock(BASIC_SHIPS, catalog, '');
    expect(ships.map(s => s.name)).toEqual(['Shuttle', 'Sparrow', 'Star Barge']);
  });

  it('an unflyable stock ship is omitted whatever the query', () => {
    const bare = new Ship();
    bare.name = 'Unflyable';
    expect(filterShipyardStock([bare, ...BASIC_SHIPS], catalog, '')).toHaveLength(3);
    expect(filterShipyardStock([bare], catalog, '')).toEqual([]);
  });

  it('the query narrows the flyable list', () => {
    expect(filterShipyardStock(BASIC_SHIPS, catalog, 'barge').map(s => s.name)).toEqual(['Star Barge']);
  });
});

describe('buyConfirmMessage (the reference\'s sell-dialog shape, on the buy)', () => {
  it('reads "Buy the {name} for {credits} credits?"', () => {
    const shuttle = BASIC_SHIPS[0];
    expect(buyConfirmMessage(shuttle, 338000)).toBe('Buy the Shuttle for 338,000 credits?');
  });
});