// CargoHold — the reference's CargoHold outfit store (CargoHold.cpp:84-91,
// 217-230, 508-560): the outfits map, the OutfitsSize ceil math against the
// real outfit masses, and add/remove/get/transfer. Like OutfitShop.test.ts,
// walked headless against the real data files.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import { parseOutfit, type Outfit } from './Outfit.ts';
import { CargoHold } from './CargoHold.ts';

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

const CATALOG = loadCatalog();
// The mass lookup the hold's OutfitsSize reads (the reference reads
// Outfit::Mass() off the stored outfit pointer, CargoHold.cpp:224-229).
const massOf = (name: string) => CATALOG.get(name)?.attributes['mass'] ?? 0;

describe('OutfitsSize (CargoHold.cpp:217-230)', () => {
  it('sums count × mass over the real outfit masses', () => {
    const hold = new CargoHold();
    hold.add('X1700 Ion Thruster', 2, 5); // mass 16 each
    expect(massOf('X1700 Ion Thruster')).toBe(16);
    expect(hold.outfitsSizePrecise(massOf)).toBe(32);
    expect(hold.outfitsSize(massOf)).toBe(32);
  });

  it('rounds the total up to the nearest ton (the real missile masses are fractional)', () => {
    const hold = new CargoHold();
    // Meteor Missile: mass .2 — three of them are 0.6 tons, one ton rounded up.
    expect(massOf('Meteor Missile')).toBe(0.2);
    hold.add('Meteor Missile', 3, 5);
    expect(hold.outfitsSize(massOf)).toBe(1);
    // Typhoon Torpedo: mass .5 — two are exactly one ton.
    expect(massOf('Typhoon Torpedo')).toBe(0.5);
    hold.add('Typhoon Torpedo', 2, 5);
    expect(hold.outfitsSize(massOf)).toBe(2);
    // The mixed total (0.5 + 0.6 = 1.1) rounds to 2 — the ceil is over the
    // total, not per entry (CargoHold.cpp:217-221).
    const mixed = new CargoHold();
    mixed.add('Typhoon Torpedo', 1, 5);
    mixed.add('Meteor Missile', 3, 5);
    expect(mixed.outfitsSize(massOf)).toBe(2);
  });

  it('used() is the outfit tonnage plus the mission cargo', () => {
    const hold = new CargoHold();
    hold.add('X1700 Ion Thruster', 3, 5);
    expect(hold.used(massOf)).toBe(hold.outfitsSize(massOf));
    expect(hold.used(massOf)).toBe(48);
    // The mission cargo joins the Used() total (CargoHold.cpp:191-194) — the
    // ship holds carry it (Ship::Mass reads the term, Ship.cpp:3726-3729);
    // commodities stay fleet-level in this build.
    hold.addMissionCargo('Test Mission', 7);
    expect(hold.used(massOf)).toBe(55);
    expect(hold.missionCargoSize()).toBe(7);
  });
});

describe('add / get (CargoHold.cpp:523-537, 334-340)', () => {
  it('merges same name and day, keeps different days separate', () => {
    const hold = new CargoHold();
    hold.add('Meteor Missile', 2, 5);
    hold.add('Meteor Missile', 3, 5);
    expect(hold.get('Meteor Missile')).toBe(5);
    hold.add('Meteor Missile', 1, 9);
    expect(hold.get('Meteor Missile')).toBe(6);
    expect(hold.serialize()).toEqual([
      ['Meteor Missile', [
        { count: 5, boughtDay: 5 },
        { count: 1, boughtDay: 9 },
      ]],
    ]);
  });

  it('adds nothing for a non-positive count', () => {
    const hold = new CargoHold();
    expect(hold.add('Meteor Missile', 0, 5)).toBe(0);
    expect(hold.get('Meteor Missile')).toBe(0);
  });

  it('an unknown name weighs nothing (the skip-and-warn resolution)', () => {
    const hold = new CargoHold();
    hold.add('Not In The Catalog', 3, 5);
    expect(hold.outfitsSize(massOf)).toBe(0);
  });
});

describe('remove / transfer (CargoHold.cpp:552-560, 411-428)', () => {
  it('removes the newest units first and reports what moved', () => {
    const hold = new CargoHold();
    hold.add('Meteor Missile', 2, 5);
    hold.add('Meteor Missile', 3, 9);
    const removed = hold.remove('Meteor Missile', 3);
    expect(removed).toEqual([{ count: 3, boughtDay: 9 }]);
    expect(hold.get('Meteor Missile')).toBe(2);
  });

  it('clamps to the held amount', () => {
    const hold = new CargoHold();
    hold.add('Meteor Missile', 2, 5);
    const removed = hold.remove('Meteor Missile', 5);
    expect(removed).toEqual([{ count: 2, boughtDay: 5 }]);
    expect(hold.get('Meteor Missile')).toBe(0);
    expect(hold.remove('Meteor Missile', 1)).toEqual([]);
  });

  it('transfers units to another hold and reports the amount', () => {
    const from = new CargoHold();
    const to = new CargoHold();
    from.add('X1700 Ion Thruster', 3, 5);
    expect(from.transfer('X1700 Ion Thruster', 2, to)).toBe(2);
    expect(from.get('X1700 Ion Thruster')).toBe(1);
    expect(to.get('X1700 Ion Thruster')).toBe(2);
    // Transferring more than held moves what is there.
    expect(from.transfer('X1700 Ion Thruster', 5, to)).toBe(1);
    expect(to.get('X1700 Ion Thruster')).toBe(3);
    expect(from.isEmpty()).toBe(true);
  });
});

describe('isEmpty / serialize / deserialize (CargoHold.cpp:288-294, 69-93)', () => {
  it('a fresh hold is empty; contents survive the manifest round-trip', () => {
    const hold = new CargoHold();
    expect(hold.isEmpty()).toBe(true);
    expect(hold.serialize()).toEqual([]);
    hold.add('X1700 Ion Thruster', 2, 5);
    hold.add('Meteor Missile', 1, 9);
    expect(hold.isEmpty()).toBe(false);
    const restored = CargoHold.deserialize(hold.serialize());
    expect(restored.get('X1700 Ion Thruster')).toBe(2);
    expect(restored.get('Meteor Missile')).toBe(1);
    expect(restored.outfitsSize(massOf)).toBe(hold.outfitsSize(massOf));
    expect(restored.serialize()).toEqual(hold.serialize());
  });

  it('emptying a hold leaves it empty (zero entries are pruned)', () => {
    const hold = new CargoHold();
    hold.add('Meteor Missile', 2, 5);
    hold.remove('Meteor Missile', 2);
    expect(hold.isEmpty()).toBe(true);
    expect(hold.serialize()).toEqual([]);
  });
});