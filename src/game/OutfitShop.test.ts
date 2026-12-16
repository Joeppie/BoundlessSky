import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import { parseShip } from './Ship.ts';
import { parseOutfit, canAddAttributes, type Outfit } from './Outfit.ts';
import { resolveOwnedOutfits } from './ShipInfo.ts';
import { checkCanBuyAndInstall, checkCanSell, creditString, massString } from './OutfitShop.ts';

// Tests mirror the reference's OutfitterPanel::CanMoveOutfit checks against
// the real data (v0.11.4): the uniform lower-bound install check
// (Outfit::CanAdd), the money check, and the reference's messages.

function loadCatalog(): Map<string, Outfit> {
  const catalog = new Map<string, Outfit>();
  for (const file of ['outfits.txt', 'weapons.txt', 'engines.txt', 'power.txt']) {
    const root = parseData(readFileSync(`endless-sky/data/human/${file}`, 'utf8'));
    for (const node of root.children) {
      if (node.tokenOr(0) !== 'outfit') continue;
      const outfit = parseOutfit(node);
      if (outfit.name && !catalog.has(outfit.name)) catalog.set(outfit.name, outfit);
    }
  }
  return catalog;
}

function loadShip(name: string) {
  const root = parseData(readFileSync('endless-sky/data/human/ships.txt', 'utf8'));
  for (const node of root.children) {
    if (node.tokenOr(0) === 'ship' && node.tokenOr(1) === name) return parseShip(node);
  }
  throw new Error(`ship "${name}" not found`);
}

const CATALOG = loadCatalog();
const SHUTTLE = loadShip('Shuttle');
const SHUTTLE_INSTALLED = resolveOwnedOutfits(SHUTTLE.outfits, 'Shuttle', CATALOG);
const BLASTER = CATALOG.get('Energy Blaster')!;

describe('checkCanBuyAndInstall (real data)', () => {
  it('installs a gun on a ship with a free gun port and the money', () => {
    const check = checkCanBuyAndInstall(SHUTTLE, SHUTTLE_INSTALLED, BLASTER, BLASTER.cost, 480000);
    expect(check.ok).toBe(true);
    expect(check.errors).toEqual([]);
  });

  it('reports the money first', () => {
    const check = checkCanBuyAndInstall(SHUTTLE, SHUTTLE_INSTALLED, BLASTER, BLASTER.cost, 100);
    expect(check.ok).toBe(false);
    expect(check.errors[0]).toContain("You don't have enough money to buy this outfit.");
    expect(check.errors[0]).toContain(creditString(BLASTER.cost - 100));
  });

  it('blocks a gun on a ship without gun ports', () => {
    // The Star Barge has turret mounts but no gun ports, and its weapon
    // capacity is nearly full (the Anti-Missile Turret).
    const barge = loadShip('Star Barge');
    const installed = resolveOwnedOutfits(barge.outfits, 'Star Barge', CATALOG);
    const check = checkCanBuyAndInstall(barge, installed, BLASTER, BLASTER.cost, 480000);
    expect(check.ok).toBe(false);
    const joined = check.errors.join('\n');
    expect(joined).toContain('gun port');
  });

  it('blocks ammunition without the weapon', () => {
    const missile = CATALOG.get('Meteor Missile')!;
    const check = checkCanBuyAndInstall(SHUTTLE, SHUTTLE_INSTALLED, missile, missile.cost, 480000);
    expect(check.ok).toBe(false);
    expect(check.errors.join('\n')).toContain('ammunition for a weapon');
  });
});

describe('checkCanSell (real data)', () => {
  it('sells an installed outfit', () => {
    const thruster = CATALOG.get('X2700 Ion Thruster')!;
    const check = checkCanSell(SHUTTLE, SHUTTLE_INSTALLED, thruster);
    expect(check.ok).toBe(true);
  });

  it('reports outfits the ship does not have', () => {
    const check = checkCanSell(SHUTTLE, SHUTTLE_INSTALLED, BLASTER);
    expect(check.ok).toBe(false);
    expect(check.errors[0]).toBe("You don't have any Energy Blasters to sell.");
  });
});

describe('canAddAttributes (the reference Outfit::CanAdd)', () => {
  const gun: Outfit = {
    name: 'Test Gun', category: 'Guns', cost: 0, thumbnail: '', description: '',
    attributes: { 'gun ports': -1, 'outfit space': -5 }, weapon: {}, licenses: [],
    flareSprites: [], reverseFlareSprites: [], steeringFlareSprites: [],
  };
  const base = (): Map<string, number> => new Map([['gun ports', 0], ['outfit space', 100]]);

  it('blocks an addition that would push a bounded attribute below zero', () => {
    expect(canAddAttributes(base(), gun, 1)).toBe(0);
  });

  it('allows an addition that fits', () => {
    const aggregated = base();
    aggregated.set('gun ports', 2);
    expect(canAddAttributes(aggregated, gun, 1)).toBe(1);
  });

  it('caps the count at what fits', () => {
    const aggregated = base();
    aggregated.set('gun ports', 2);
    expect(canAddAttributes(aggregated, gun, 10)).toBe(2);
  });

  it('blocks a removal that would drop a bounded attribute below its limit', () => {
    // "required crew" has a minimum of 1 (the reference's automaton
    // special case — every ship here is crewed).
    const crew: Outfit = {
      name: 'Test Crew Quarters', category: 'Systems', cost: 0, thumbnail: '',
      description: '', attributes: { 'required crew': 1 }, weapon: {}, licenses: [],
      flareSprites: [], reverseFlareSprites: [], steeringFlareSprites: [],
    };
    expect(canAddAttributes(new Map([['required crew', 1]]), crew, -1)).toBe(0);
    expect(canAddAttributes(new Map([['required crew', 2]]), crew, -1)).toBe(-1);
  });

  it('never checks attributes with no lower bound', () => {
    // "shield energy" has no lower bound (the reference's MINIMUM_OVERRIDES).
    const provider: Outfit = {
      name: 'Test Shield', category: 'Systems', cost: 0, thumbnail: '',
      description: '', attributes: { 'shield energy': 5 }, weapon: {}, licenses: [],
      flareSprites: [], reverseFlareSprites: [], steeringFlareSprites: [],
    };
    // Removing it would take shield energy to 0 — allowed, no bound.
    expect(canAddAttributes(new Map([['shield energy', 5]]), provider, -1)).toBe(-1);
  });
});

describe('message formatting', () => {
  it('formats credits like the reference (CreditString)', () => {
    expect(creditString(1)).toBe('1 credit');
    expect(creditString(16000)).toBe('16,000 credits');
  });

  it('formats mass like the reference (MassString)', () => {
    expect(massString(1)).toBe('1 ton');
    expect(massString(5)).toBe('5 tons');
    expect(massString(12.5)).toBe('12.5 tons');
  });
});