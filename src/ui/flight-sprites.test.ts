// Can the flight view's sprites render at all? — a non-playwright proof.
//
// The owner reported most ships invisible on the deployed build. The render
// path builds one URL per sprite element and points an SVG <image> at it; a
// URL that 404s draws nothing, so the whole question reduces to: does every
// sprite URL the view can build resolve to a real file in the pinned content
// tree? This test answers it without a browser: it parses the reference data
// with the game's own parsers, runs every sprite value through the same
// frame-0 candidate builders FlightScreen uses (src/util/content.ts), and
// checks the files exist under endless-sky/images/ — the tree the dev
// middleware serves and jsDelivr serves at the same pinned tag (v0.11.4).
//
// The naming convention it verifies against is the reference loader's
// (source/image/ImageFileData.cpp): a family's files are "<name>.<ext>" for
// a still or "<name><marker><frame>.<ext>" for an animation, the marker being
// a blending-mode character ('-', '=', '+'). The flight view draws frame 0.

import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseData } from '../data/DataParser.ts';
import { parseShip } from '../game/Ship.ts';
import { asteroidSpriteFrame0, flareSpriteFrame0, planetSpriteFrame0, shipSpriteFrame0, starSpriteFrame0 } from '../util/content.ts';

// Vitest runs from the repo root (the other data tests read these paths the
// same way).
const DATA_DIR = 'endless-sky/data';
const IMAGES_DIR = 'endless-sky/images';

// A candidate content-relative path ('images/ship/scout.png') exists in the
// pinned tree.
function exists(rel: string): boolean {
  return existsSync(join(IMAGES_DIR, rel.replace(/^images\//, '')));
}

// The first candidate that exists — what setSpriteFrame0 would land on.
function firstExisting(candidates: string[]): string | null {
  return candidates.find(exists) ?? null;
}

// Every data file the game can read (the reference skips _deprecated).
function dataFiles(dir = DATA_DIR): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) {
      if (entry !== '_deprecated') out.push(...dataFiles(p));
    } else if (entry.endsWith('.txt')) out.push(p);
  }
  return out;
}

// The sprite values of one category ('star/', 'planet/', 'asteroid/') across
// the whole data tree, quoted or bare, first value token of each "sprite"
// line (a bare value stops at whitespace or a comment).
function spriteValues(prefix: string): { value: string; file: string }[] {
  const found: { value: string; file: string }[] = [];
  const re = new RegExp(`^\\s*sprite\\s+(?:"(${prefix}[^"]+)"|(${prefix}[^\\s"#]+))`);
  for (const file of dataFiles()) {
    const text = readFileSync(file, 'utf8');
    for (const line of text.split('\n')) {
      const m = re.exec(line);
      if (m) found.push({ value: (m[1] ?? m[2]).trim(), file: file.slice(DATA_DIR.length + 1) });
    }
  }
  return found;
}

describe('flight-view ship sprites (the owner report: most ships invisible)', () => {
  // The game's ship-model registry: data/human/ships.txt, parsed exactly the
  // way loadShipModels does. These are the hulls traffic and the flagship use.
  const models = (() => {
    const root = parseData(readFileSync(join(DATA_DIR, 'human/ships.txt'), 'utf8'));
    const map = new Map<string, { name: string; sprite: string | null }>();
    for (const node of root.children) {
      if (node.tokenOr(0) !== 'ship') continue;
      const ship = parseShip(node);
      if (ship.name && !map.has(ship.name))
        map.set(ship.name, { name: ship.name, sprite: ship.sprite });
    }
    return map;
  })();

  it('the registry has the hulls the data defines', () => {
    // Guard against the registry silently emptying (a parser rename would
    // make every other assertion here vacuous).
    expect(models.size).toBeGreaterThanOrEqual(70);
  });

  it('every ship model has a sprite that resolves to a real file', () => {
    const broken: string[] = [];
    for (const { name, sprite } of models.values()) {
      if (!sprite || !firstExisting(shipSpriteFrame0(sprite))) broken.push(`${name} (${sprite})`);
    }
    expect(broken).toEqual([]);
  });

  it('the data value is the path relative to images/ — no extra prefix', () => {
    // The invisibility bug: traffic built "images/ship/" + "ship/scout", and
    // the flagship built "ship/scout=0.png" for still families. The data
    // value already carries its directory; the still candidate must be the
    // value verbatim.
    expect(shipSpriteFrame0('ship/scout')[0]).toBe('images/ship/scout.png');
    expect(shipSpriteFrame0('ship/heavy shuttle')[0]).toBe('images/ship/heavy shuttle.png');
  });

  it('each animated ship family lands on its real frame-0 spelling', () => {
    // Observed in the pinned tree: shuttle (a registry hull) uses '=',
    // archon b uses '-0', the ayym family (subdirectory) uses '-00'.
    expect(firstExisting(shipSpriteFrame0('ship/shuttle'))).toBe('images/ship/shuttle=0.png');
    expect(firstExisting(shipSpriteFrame0('ship/archon b'))).toBe('images/ship/archon b-0.png');
    expect(firstExisting(shipSpriteFrame0('ship/ayym/ayym'))).toBe('images/ship/ayym/ayym-00.png');
  });
});

describe('flight-view star sprites', () => {
  it('every star sprite value in the data resolves', () => {
    const values = spriteValues('star/');
    expect(values.length).toBeGreaterThan(50);
    const broken = values
      .filter(({ value }) => !firstExisting(starSpriteFrame0(value)))
      .map(({ value, file }) => `${value} (${file})`);
    expect(broken).toEqual([]);
  });

  it('the animated and jpg star families land on their real spellings', () => {
    // Smoke ring and magnetar animate as '+0.jpg'; the black-hole families
    // are '+.png' or '+.jpg' with no frame digit.
    expect(firstExisting(starSpriteFrame0('star/smoke ring'))).toBe('images/star/smoke ring+0.jpg');
    expect(firstExisting(starSpriteFrame0('star/magnetar'))).toBe('images/star/magnetar+0.jpg');
    expect(firstExisting(starSpriteFrame0('star/black hole 3'))).toBe('images/star/black hole 3+.jpg');
    expect(firstExisting(starSpriteFrame0('star/coal-black-hole'))).toBe('images/star/coal-black-hole+.png');
  });
});

describe('flight-view planet, moon and asteroid sprites', () => {
  it('every planet sprite value in the data resolves', () => {
    const values = spriteValues('planet/');
    expect(values.length).toBeGreaterThan(100);
    const broken = values
      .filter(({ value }) => !firstExisting(planetSpriteFrame0(value)))
      .map(({ value, file }) => `${value} (${file})`);
    expect(broken).toEqual([]);
  });

  it('the animated planet families land on their real spellings', () => {
    expect(firstExisting(planetSpriteFrame0('planet/gateway-active'))).toBe('images/planet/gateway-active-0.png');
    expect(firstExisting(planetSpriteFrame0('planet/beryl/beryl'))).toBe('images/planet/beryl/beryl-00.png');
  });

  it('every asteroid sprite value resolves with the view\'s frame-0 chain', () => {
    // The view draws asteroid frame 0 through asteroidSpriteFrame0: '-00'
    // for the spin fields (AsteroidField.cpp:63 — all regular asteroids are
    // "spin"), a still or '^00'/^0' for the minable flora.
    const values = spriteValues('asteroid/');
    expect(values.length).toBeGreaterThan(10);
    const broken = values
      .filter(({ value }) => !firstExisting(asteroidSpriteFrame0(value)))
      .map(({ value, file }) => `${value} (${file})`);
    expect(broken).toEqual([]);
  });
});

describe('flight-view fixed assets', () => {
  it('the effect box and radar sprites exist', () => {
    expect(exists('images/effect/box-0.png')).toBe(true);
    expect(exists('images/ui/radar@1x.png')).toBe(true);
  });
});
describe('flight-view flare sprites (SPEC-0050)', () => {
  // The engine outfits' own flare families — the effects each race's engines
  // draw at the hull's engine points (Outfit.cpp:316-330; the flight view's
  // flareSpriteFrame0 candidates). Every stated family must resolve: an
  // engine whose flare 404s draws no effect for its hull.
  it('every stated flare sprite family resolves to a real file', () => {
    const re = /^\s*"(?:reverse |steering )?flare sprite"\s+"([^"]+)"/;
    const broken: string[] = [];
    let seen = 0;
    for (const file of dataFiles()) {
      for (const line of readFileSync(file, 'utf8').split('\n')) {
        const m = re.exec(line);
        if (!m) continue;
        seen += 1;
        if (!firstExisting(flareSpriteFrame0(m[1]))) broken.push(`${m[1]} (${file})`);
      }
    }
    expect(seen).toBeGreaterThan(50);
    expect(broken).toEqual([]);
  });

  it('the animated flare families land on their frame-0 spelling', () => {
    // Observed in the pinned tree: '+' with one digit (ion), '+' with two
    // (incipias), '^' (coalition) — the markers are per family.
    expect(firstExisting(flareSpriteFrame0('effect/ion flare/tiny'))).toBe('images/effect/ion flare/tiny+0.png');
    expect(firstExisting(flareSpriteFrame0('effect/avgi flare/antimatter'))).toBe('images/effect/avgi flare/antimatter+0.png');
    expect(firstExisting(flareSpriteFrame0('effect/coalition flare/small'))).toBe('images/effect/coalition flare/small^0.png');
    expect(firstExisting(flareSpriteFrame0('effect/incipias flare/metallic hydrogen large'))).toBe('images/effect/incipias flare/metallic hydrogen large+00.png');
  });
});
