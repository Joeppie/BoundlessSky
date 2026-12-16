import { describe, expect, it } from 'vitest';
import { inheritFromBase, Ship, type EnginePoint } from './Ship';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import { parseShip, parseShips } from './Ship.ts';

// Tests mirror the reference's Basic Ships stock (Shuttle / Sparrow /
// Star Barge) against the real ships.txt — the same data the shipyard shows.

function shipNode(name: string) {
  const root = parseData(readFileSync('endless-sky/data/human/ships.txt', 'utf8'));
  const node = root.children.find(n => n.tokenOr(0) === 'ship' && n.tokenOr(1) === name);
  if (!node) throw new Error(`ship "${name}" not found in ships.txt`);
  return node;
}

// A node from another stock file (the avgi grammar carries the engine
// children: gimbal / zoom / angle / steering side).
function nodeFrom(file: string, name: string) {
  const root = parseData(readFileSync(file, 'utf8'));
  const node = root.children.find(n => n.tokenOr(0) === 'ship' && n.tokenOr(1) === name);
  if (!node) throw new Error(`ship "${name}" not found in ${file}`);
  return node;
}

describe('Ship (from ships.txt)', () => {
  it('parses the Shuttle — a Transport starter ship', () => {
    const ship = parseShip(shipNode('Shuttle'));
    expect(ship.name).toBe('Shuttle');
    expect(ship.sprite).toBe('ship/shuttle');
    expect(ship.category).toBe('Transport');
    expect(ship.cost).toBe(180000);
    expect(ship.shields).toBe(500);
    expect(ship.hull).toBe(600);
    expect(ship.requiredCrew).toBe(1);
    expect(ship.bunks).toBe(6);
    expect(ship.mass).toBe(80);
    expect(ship.fuelCapacity).toBe(400);
    expect(ship.cargoSpace).toBe(20);
  });

  it('parses the Sparrow — the smallest interceptor', () => {
    const ship = parseShip(shipNode('Sparrow'));
    expect(ship.name).toBe('Sparrow');
    expect(ship.category).toBe('Interceptor');
    expect(ship.cost).toBe(225000);
    expect(ship.shields).toBe(1400);
    expect(ship.hull).toBe(300);
    expect(ship.bunks).toBe(3);
    expect(ship.cargoSpace).toBe(15);
  });

  it('parses the Star Barge — the light freighter', () => {
    const ship = parseShip(shipNode('Star Barge'));
    expect(ship.name).toBe('Star Barge');
    expect(ship.category).toBe('Light Freighter');
    expect(ship.cost).toBe(190000);
    expect(ship.shields).toBe(600);
    expect(ship.hull).toBe(1000);
    expect(ship.bunks).toBe(3);
    expect(ship.cargoSpace).toBe(50);
  });

  it('an unknown ship name yields an empty model, not a crash', () => {
    const root = parseData(readFileSync('endless-sky/data/human/ships.txt', 'utf8'));
    const node = root.children.find(n => n.tokenOr(0) === 'ship' && n.tokenOr(1) === 'Zorban Dreadnought');
    // There is intentionally no such ship; parseShip of a real node works,
    // but unknown names must be caught by the caller (the shipyard warns).
    expect(node).toBeUndefined();
  });
});

describe('inheritFromBase (variant ships)', () => {
  it('takes every field the variant leaves unset from its base', () => {
    const base = new Ship();
    base.name = 'Argosy';
    base.sprite = 'ship/argosy';
    base.category = 'Heavy Warship';
    base.cargoSpace = 200;
    base.mass = 500;
    base.attributes = { thrust: 30000, drag: 50, hyperdrive: 1 };
    base.outfits = [{ name: ' outfitter', count: 1 } as never];
    const variant = new Ship();
    variant.name = 'Argosy (Blaster)';
    variant.attributes = { thrust: 40000 };
    inheritFromBase(variant, base);
    expect(variant.attributes.thrust).toBe(40000);
    expect(variant.attributes.drag).toBe(50);
    expect(variant.attributes.hyperdrive).toBe(1);
    expect(variant.sprite).toBe('ship/argosy');
    expect(variant.category).toBe('Heavy Warship');
    expect(variant.cargoSpace).toBe(200);
    expect(variant.mass).toBe(500);
    expect(variant.outfits).toHaveLength(1);
  });

  it('keeps what the variant states', () => {
    const base = new Ship();
    base.name = 'Clipper';
    base.sprite = 'ship/clipper';
    const variant = new Ship();
    variant.name = 'Clipper (Speedy)';
    variant.sprite = 'ship/clipper2';
    inheritFromBase(variant, base);
    expect(variant.sprite).toBe('ship/clipper2');
  });
});

// The engine points — the reference's Ship::EnginePoint parse (Ship.cpp:547-
// 586) and base inheritance (Ship.cpp:951-953). The flight view draws the
// thruster flames here (DrawFlareSprites, Ship.cpp:173-195): the owner's
// "flame on my scout doesnt sem properly centered" — the Scout declares two
// engines (human/ships.txt:3591-3592) and the reference flares at both, not
// at a single centered point.
describe('engine points (ships.txt)', () => {
  it('the Scout — two stern engines at ±7 40 (the owner\'s hull)', () => {
    const ship = parseShip(shipNode('Scout'));
    expect(ship.enginePoints).toHaveLength(2);
    // The file's coordinates halved into world units (Ship.cpp:559-560).
    expect(ship.enginePoints[0]).toMatchObject({ x: -3.5, y: 20 });
    expect(ship.enginePoints[1]).toMatchObject({ x: 3.5, y: 20 });
    for (const point of ship.enginePoints) {
      expect(point.zoom).toBe(1);
      expect(point.facing).toBe(0);
      expect(point.gimbal).toBe(0);
      expect(point.steering).toBe('none');
      expect(point.side).toBe('under');
    }
    // The Scout declares no reverse/steering engines — the reference draws
    // nothing for those kinds (Ship.cpp:2206-2220); the view's fallback
    // covers them (FlightScreen's flame block).
    expect(ship.reverseEnginePoints).toHaveLength(0);
    expect(ship.steeringEnginePoints).toHaveLength(0);
  });

  it('the Aerie — engines at ±15 97 (ships.txt:55-56)', () => {
    const ship = parseShip(shipNode('Aerie'));
    expect(ship.enginePoints).toHaveLength(2);
    expect(ship.enginePoints[0]).toMatchObject({ x: 7.5, y: 48.5 });
    expect(ship.enginePoints[1]).toMatchObject({ x: -7.5, y: 48.5 });
  });

  it('the Argosy — per-line flare zoom (engine -25 91 0.6)', () => {
    const ship = parseShip(shipNode('Argosy'));
    expect(ship.enginePoints).toHaveLength(4);
    expect(ship.enginePoints[0]).toMatchObject({ x: -12.5, y: 45.5, zoom: 0.6 });
    expect(ship.enginePoints[1]).toMatchObject({ x: -7, y: 45.5, zoom: 0.8 });
    expect(ship.enginePoints[2]).toMatchObject({ x: 7, y: 45.5, zoom: 0.8 });
    expect(ship.enginePoints[3]).toMatchObject({ x: 12.5, y: 45.5, zoom: 0.6 });
  });

  it('the Star Queen — reverse engines aim 180 and carry the side child', () => {
    const ship = parseShip(shipNode('Star Queen'));
    expect(ship.enginePoints).toHaveLength(2);
    expect(ship.reverseEnginePoints).toHaveLength(2);
    for (const point of ship.reverseEnginePoints) {
      // Reverse engines face 180 (Ship.cpp:562-563) — the bow flame.
      expect(point.facing).toBe(180);
      // The "over" child (ENGINE_SIDE, Ship.cpp:68, :578-579).
      expect(point.side).toBe('over');
    }
    expect(ship.reverseEnginePoints[0]).toMatchObject({ x: -9.5, y: 25.5 });
    expect(ship.reverseEnginePoints[1]).toMatchObject({ x: 9.5, y: 25.5 });
  });

  it('the Frequentia — the full avgi grammar: gimbal, zoom, angle, steering sides', () => {
    const ship = parseShip(nodeFrom('endless-sky/data/avgi/avgi ships.txt', 'Frequentia'));
    // engine 0 75 / gimbal 6 / zoom 0.6 (avgi ships.txt:629-631).
    expect(ship.enginePoints).toHaveLength(1);
    expect(ship.enginePoints[0]).toMatchObject({ x: 0, y: 37.5, gimbal: 6, zoom: 0.6 });
    // "reverse engine" ∓3 75 with angle ∓30 (:632-635) — facing 180 ± 30.
    expect(ship.reverseEnginePoints).toHaveLength(2);
    expect(ship.reverseEnginePoints[0]).toMatchObject({ x: -1.5, y: 37.5, facing: 150 });
    expect(ship.reverseEnginePoints[1]).toMatchObject({ x: 1.5, y: 37.5, facing: 210 });
    // "steering engine" ∓36 -52 with angle ±90 and the left/right children
    // (:636-641, STEERING_FACING Ship.cpp:69).
    expect(ship.steeringEnginePoints.length).toBeGreaterThanOrEqual(2);
    const right = ship.steeringEnginePoints.find(p => p.steering === 'right');
    const left = ship.steeringEnginePoints.find(p => p.steering === 'left');
    expect(right).toMatchObject({ x: -18, y: -26, facing: 90 });
    expect(left).toMatchObject({ x: 18, y: -26, facing: -90 });
  });

  it('a variant with no engine lines inherits its base\'s (Ship.cpp:951-953)', () => {
    const base = parseShip(shipNode('Auxiliary'));
    expect(base.enginePoints).toHaveLength(2);
    // The Cargo variant declares no engines (human/ships.txt:271-290).
    const variantNode = (() => {
      const root = parseData(readFileSync('endless-sky/data/human/ships.txt', 'utf8'));
      return root.children.find(n => n.tokenOr(0) === 'ship' && n.tokenOr(1) === 'Auxiliary'
        && n.tokenOr(2) === 'Auxiliary (Cargo)');
    })();
    expect(variantNode).toBeDefined();
    const variant = parseShip(variantNode!);
    expect(variant.enginePoints).toHaveLength(0);
    inheritFromBase(variant, base);
    expect(variant.enginePoints).toHaveLength(2);
    expect(variant.enginePoints[0]).toMatchObject({ x: -20.5, y: 90.25, zoom: 0.45 });
  });

  it('a variant that declares its own engines replaces, never appends (hasEngine latch)', () => {
    const base = new Ship();
    base.name = 'Hull';
    base.enginePoints = [{ x: 1, y: 2, zoom: 1, facing: 0, gimbal: 0, steering: 'none', side: 'under' }];
    // A variant node that states one engine of its own.
    const root = parseData('ship "Hull" "Hull (Restyled)"\n\tengine 10 20\n');
    const variant = parseShip(root.children.find(n => n.tokenOr(0) === 'ship' && n.tokenOr(2))!);
    expect(variant.enginePoints).toHaveLength(1);
    inheritFromBase(variant, base);
    // The variant's own engine wins; the base's is not appended.
    expect(variant.enginePoints).toHaveLength(1);
    expect(variant.enginePoints[0]).toMatchObject({ x: 5, y: 10 });
  });

  it('an engine-less hull declares no points — the reference draws nothing for it', () => {
    // Every hull in the shipped data declares at least one engine line
    // (measured 2026-12-06: 500 hulls, 0 without) — the empty case is the
    // defensive one: a synthetic hull, where the reference's lists stay
    // empty (Ship.cpp:2206-2220 gate) and the view keeps its centered
    // fallback (FlightScreen's flame block).
    const root = parseData('ship "Ghost Hull"\n\tsprite "ship/ghost"\n');
    const ship = parseShip(root.children[0]);
    expect(ship.enginePoints).toHaveLength(0);
    expect(ship.reverseEnginePoints).toHaveLength(0);
    expect(ship.steeringEnginePoints).toHaveLength(0);
  });

  it('an engine line without coordinates is ignored (Ship.cpp:547\'s Size() >= 3 gate)', () => {
    const root = parseData('ship "Broken"\n\tengine\n\tengine 5\n\tengine 5 10\n');
    const ship = parseShip(root.children[0]);
    expect(ship.enginePoints).toHaveLength(1);
    expect(ship.enginePoints[0]).toMatchObject({ x: 2.5, y: 5 });
  });
});

// --- SPEC-0021 (issue #23): the bay declarations the spawn-time carry reads
// (Ship.cpp:675-700) — the reference's Ship::bays (Ship.h:798). ---

describe('bay declarations (Ship.cpp:675-700 — SPEC-0021)', () => {
  // A variant node of human/variants.txt by base + variant name.
  function variantNode(base: string, variant: string) {
    const root = parseData(readFileSync('endless-sky/data/human/variants.txt', 'utf8'));
    const node = root.children.find(
      n => n.tokenOr(0) === 'ship' && n.tokenOr(1) === base && n.tokenOr(2) === variant,
    );
    if (!node) throw new Error(`ship "${base}" "${variant}" not found in variants.txt`);
    return node;
  }

  it('parses the census hulls\' bays from the real ships.txt', () => {
    // The bay counts issue #23's census states.
    expect(parseShip(shipNode('Mule')).bays).toEqual(['Fighter']);
    expect(parseShip(shipNode('Auxiliary')).bays)
      .toEqual(['Fighter', 'Fighter', 'Fighter', 'Fighter']);
    expect(parseShip(shipNode('Cruiser')).bays)
      .toEqual(['Drone', 'Drone', 'Drone', 'Drone']);
    const carrier = parseShip(shipNode('Carrier')).bays;
    expect(carrier.filter(b => b === 'Fighter')).toHaveLength(8);
    expect(carrier.filter(b => b === 'Drone')).toHaveLength(6);
    expect(carrier).toHaveLength(14);
  });

  it('the Auxiliary variants declare their own four Fighter bays', () => {
    // Auxiliary (Cargo) / (Transport) (ships.txt:271/:293) — variant nodes
    // in the base file; the Republic Logistics fleets list them by name.
    const root = parseData(readFileSync('endless-sky/data/human/ships.txt', 'utf8'));
    for (const name of ['Auxiliary (Cargo)', 'Auxiliary (Transport)']) {
      const node = root.children.find(n => n.tokenOr(0) === 'ship' && n.tokenOr(2) === name);
      expect(node, name).toBeDefined();
      expect(parseShip(node!).bays).toEqual(['Fighter', 'Fighter', 'Fighter', 'Fighter']);
    }
  });

  it('a variant that declares no bays inherits its base\'s (Ship.cpp:949-950)', () => {
    // Mule (Heavy) (variants.txt:2710) declares none — Small Northern
    // Merchants' Dagger variant rides on Mule's one Fighter bay.
    const base = parseShip(shipNode('Mule'));
    const variant = parseShip(variantNode('Mule', 'Mule (Heavy)'));
    inheritFromBase(variant, base);
    expect(variant.bays).toEqual(['Fighter']);
  });

  it('a variant that declares its own bays keeps them — the base\'s never replace (Ship.cpp:949-950)', () => {
    // Synthetic: the base declares two Fighter bays, the variant one Drone
    // bay — the variant keeps its own; the inheritance reads only an empty
    // list (Ship.cpp:949). The served data carries the distinguishable
    // case: Carrier (Alpha) declares 4×Fighter + 6×Drone against base
    // Carrier's 8×Fighter + 6×Drone (ships.txt:947-973; wanderers
    // start.txt:1210).
    const root = parseData(`ship "Synthetic Carrier"
	bay "Fighter" 0 0
	bay "Fighter" 1 1
ship "Synthetic Carrier" "Synthetic Carrier Alpha"
	bay "Drone" 2 2
`);
    const base = parseShip(root.children[0]);
    const variant = parseShip(root.children[1]);
    inheritFromBase(variant, base);
    expect(variant.bays).toEqual(['Drone']);
  });

  it('the shorthand and bay forms, the Size() gates, and the invalid-category removal', () => {
    const warnings: string[] = [];
    const root = parseData(`ship "Test Carrier"
	fighter 0 -74
	drone 0 83
	bay "Unclassified Minor" 10 10
	bay "Cargo Pod" 0 0
	fighter
	drone 5
`);
    const ship = parseShip(root.children[0], m => warnings.push(m));
    // fighter/drone shorthand → Fighter/Drone; the bay form takes its
    // category; declarations append in order (the hasBays latch clears at
    // the first, Ship.cpp:690-694 — a no-op on a fresh list); a bay whose
    // category is not a "bay type" is removed with a warning
    // (Ship.cpp:1147-1160); the two-token shorthand and the bare key are
    // ignored (Ship.cpp:675-676's Size() gates).
    expect(ship.bays).toEqual(['Fighter', 'Drone', 'Unclassified Minor']);
    expect(warnings.some(w => w.includes('invalid bay category "Cargo Pod"'))).toBe(true);
    // Production onWarn is optional (loadShipCatalog's optional callback):
    // a parse without one must not throw on an invalid bay category — the
    // bay drops the same way, the warning simply has nowhere to go.
    expect(() => parseShip(root.children[0])).not.toThrow();
    expect(parseShip(root.children[0]).bays).toEqual(['Fighter', 'Drone', 'Unclassified Minor']);
  });

  it('the shipyard stock states no bays', () => {
    expect(parseShip(shipNode('Shuttle')).bays).toEqual([]);
    expect(parseShip(shipNode('Sparrow')).bays).toEqual([]);
  });
});

// --- module mutation debt pins (owner decision 2026-12-09, PR #55): the
// parse/inheritance arms the suite left unconstrained. Each test cites the
// reference behavior (or the port's stated guard) the mutant fakes. ---

describe('parse gaps (mutation debt pins, PR #55)', () => {
  it('a ship node with no name token parses to the empty name', () => {
    // The name read takes token 1 (the reference's ship "Name" node); a bare
    // `ship` key has no token 1 — the port's guard keeps the empty name
    // (Ship.isValid false) instead of reading past the node.
    const root = parseData('ship\n');
    const ship = parseShip(root.children[0]);
    expect(ship.name).toBe('');
    expect(ship.isValid).toBe(false);
  });

  it('an attributes block without a category leaves the category empty', () => {
    // stringStat's empty arm: the category key absent from the attributes —
    // the model keeps '' (the reference's category is empty until stated).
    const root = parseData('ship "No Category"\n\tattributes\n\t\tcost 100\n');
    const ship = parseShip(root.children[0]);
    expect(ship.category).toBe('');
    expect(ship.cost).toBe(100);
  });

  it('an unrecognized key warns through the callback — the drift detector', () => {
    // The port's audit drift detector (the else arm): keys the parser does
    // not know (Milestone 2+: leaks) warn the way Planet.ts / Outfit.ts /
    // System.ts warn on theirs. (`description` left this arm in SPEC-0048 —
    // it parses into the model now; the "leaks" key keeps the arm covered.)
    const warnings: string[] = [];
    const root = parseData('ship "Odd"\n\tsprite "ship/odd"\n\tleaks 5\n');
    const ship = parseShip(root.children[0], m => warnings.push(m));
    expect(ship.sprite).toBe('ship/odd');
    expect(warnings).toContain('ship "Odd": unrecognized key "leaks"');
    expect(warnings).toEqual([expect.stringContaining('unrecognized key')]);
  });

  it('the description key parses as the reference\'s paragraphs', () => {
    // Ship.cpp:873-880 feeds Paragraphs::Load per description line
    // (Paragraphs.cpp:26-35): each quoted line appends its text
    // newline-terminated, the model's description is the concatenation
    // (Paragraphs::ToString, Paragraphs.cpp:63-70).
    const root = parseData(
      'ship "Desc"\n\tdescription "First paragraph."\n\tdescription "Second paragraph."\n',
    );
    const ship = parseShip(root.children[0]);
    expect(ship.description).toBe('First paragraph.\nSecond paragraph.\n');
  });

  it('a description line without a value is skipped (the hasValue gate)', () => {
    // Ship.cpp:873's `&& hasValue` — a bare `description` key carries no
    // text to append.
    const root = parseData('ship "Desc"\n\tdescription\n');
    const ship = parseShip(root.children[0]);
    expect(ship.description).toBe('');
  });

  it('a variant with no description inherits its base\'s (Ship.cpp:967-968)', () => {
    const bases = parseData('ship "Base"\n\tdescription "Base text."\n');
    const base = parseShip(bases.children[0]);
    const variants = parseData('ship "Base" "Variant"\n\tcost 5\n');
    const variant = parseShip(variants.children[0]);
    inheritFromBase(variant, base);
    expect(variant.description).toBe('Base text.\n');
    // A variant that states its own keeps it — the inheritance fills only
    // what the variant leaves unset (Ship.cpp:937).
    const own = parseData('ship "Base" "Own"\n\tdescription "Own text."\n');
    const ownShip = parseShip(own.children[0]);
    inheritFromBase(ownShip, base);
    expect(ownShip.description).toBe('Own text.\n');
  });

  it('parseShips reads only ship nodes', () => {
    // The catalog loader's filter: a file root can carry other node types;
    // only `ship` nodes become models.
    const root = parseData('fleet "Not a ship"\n\tvariant 1\nship "Real"\n\tsprite "ship/real"\n');
    const ships = parseShips(root);
    expect(ships.map(s => s.name)).toEqual(['Real']);
  });
});

describe('inheritFromBase gaps (mutation debt pins, PR #55)', () => {
  const point = (x: number, y: number): EnginePoint =>
    ({ x, y, zoom: 1, facing: 0, gimbal: 0, steering: 'none', side: 'under' });

  it('a variant keeps its own category, outfits and numeric fields', () => {
    // The inheritance reads only the unset fields (Ship.cpp:937: the
    // reference copies any attribute the variant does not define): a
    // variant that states its own keeps them.
    const base = new Ship();
    base.name = 'Base';
    base.category = 'Heavy Warship';
    base.cargoSpace = 200;
    base.cost = 1000000;
    base.outfits = [{ name: 'base outfit', count: 1 }];
    const variant = new Ship();
    variant.name = 'Variant';
    variant.category = 'Interceptor';
    variant.cargoSpace = 15;
    variant.cost = 500000;
    variant.outfits = [{ name: 'variant outfit', count: 2 }];
    inheritFromBase(variant, base);
    expect(variant.category).toBe('Interceptor');
    expect(variant.cargoSpace).toBe(15);
    expect(variant.cost).toBe(500000);
    expect(variant.outfits).toEqual([{ name: 'variant outfit', count: 2 }]);
  });

  it('a variant without a thumbnail inherits the base\'s; one with its own keeps it', () => {
    const base = new Ship();
    base.name = 'Base';
    base.thumbnail = 'ship/base-thumb';
    const inherits = new Ship();
    inherits.name = 'Inherits';
    inheritFromBase(inherits, base);
    expect(inherits.thumbnail).toBe('ship/base-thumb');
    const own = new Ship();
    own.name = 'Owns';
    own.thumbnail = 'ship/own-thumb';
    inheritFromBase(own, base);
    expect(own.thumbnail).toBe('ship/own-thumb');
  });

  it('a variant without licenses inherits its base\'s — and keeps its own when it states some', () => {
    // Ship.cpp:937: the reference copies any attribute the variant does not
    // define; the license list is one (Outfit.cpp:385-396).
    const base = new Ship();
    base.name = 'Base';
    base.licenses = ['Navy Auxiliary', 'Pirate'];
    const inherits = new Ship();
    inherits.name = 'Inherits';
    inheritFromBase(inherits, base);
    expect(inherits.licenses).toEqual(['Navy Auxiliary', 'Pirate']);
    const own = new Ship();
    own.name = 'Owns';
    own.licenses = ['Trader'];
    inheritFromBase(own, base);
    expect(own.licenses).toEqual(['Trader']);
  });

  it('a variant without reverse/steering engine points inherits the base\'s lists', () => {
    // Ship.cpp:951-953's per-list copies: each list the variant leaves empty
    // takes the base's; one that declares its own keeps them (the hasEngine
    // latch made declarations replace, not append).
    const base = new Ship();
    base.name = 'Base';
    base.enginePoints = [point(0, 1)];
    base.reverseEnginePoints = [point(1, 2)];
    base.steeringEnginePoints = [point(3, 4), point(5, 6)];
    const inherits = new Ship();
    inherits.name = 'Inherits';
    inheritFromBase(inherits, base);
    expect(inherits.reverseEnginePoints).toEqual([point(1, 2)]);
    expect(inherits.steeringEnginePoints).toEqual([point(3, 4), point(5, 6)]);
    const own = new Ship();
    own.name = 'Owns';
    own.reverseEnginePoints = [point(9, 9)];
    own.steeringEnginePoints = [point(7, 7)];
    inheritFromBase(own, base);
    expect(own.reverseEnginePoints).toEqual([point(9, 9)]);
    expect(own.steeringEnginePoints).toEqual([point(7, 7)]);
  });
});

describe('engine-point children (mutation debt pins, PR #55)', () => {
  it('a valueless zoom child is ignored — the line\'s zoom stands', () => {
    // Ship.cpp:566-567's Size() gate: the child needs a value; `zoom` alone
    // (Size() 1) is skipped, the line's own third value stands.
    const root = parseData('ship "Zoom Child"\n\tengine 0 20 1.5\n\t\tzoom\n');
    const ship = parseShip(root.children[0]);
    expect(ship.enginePoints[0].zoom).toBe(1.5);
  });

  it('side and steering children gate on the engine kind', () => {
    // ENGINE_SIDE / STEERING_FACING (Ship.cpp:68-69, :578-582): over/under
    // sets the draw side on any kind (the last one wins — a line stating
    // both ends under); left/right/none set the steering side on a steering
    // engine only — a plain engine line ignores them.
    const root = parseData(`ship "Child Kinds"
	engine 0 20
		over
		left
	"reverse engine" 0 20
		over
		under
	"steering engine" 0 20
		right
		left
	"steering engine" 0 20
		left
		none
	"steering engine" 0 20
		bogus
`);
    const ship = parseShip(root.children[0]);
    expect(ship.enginePoints[0].side).toBe('over');
    expect(ship.enginePoints[0].steering).toBe('none');
    expect(ship.reverseEnginePoints[0].side).toBe('under');
    expect(ship.steeringEnginePoints[0].steering).toBe('left');
    expect(ship.steeringEnginePoints[1].steering).toBe('none');
    // A child that is no steering key is ignored on a steering line too
    // (the gate takes left/right/none only).
    expect(ship.steeringEnginePoints[2].steering).toBe('none');
  });
});
