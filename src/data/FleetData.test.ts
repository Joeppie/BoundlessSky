// The fleet definitions — parsed from the real faction fleet file
// (endless-sky/data/human/fleets.txt), the same file the reference's GameData
// loads fleets from.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from './DataParser.ts';
import { parseFleetNode } from './FleetData.ts';

describe('parseFleetNode (the real human/fleets.txt)', () => {
  const root = parseData(readFileSync('endless-sky/data/human/fleets.txt', 'utf8'));
  const find = (name: string) =>
    root.children.find(n => n.tokenOr(0) === 'fleet' && n.tokenOr(1) === name)!;

  it('reads a merchant fleet: government, personality and weighted variants', () => {
    const def = parseFleetNode(find('Small Southern Merchants'));
    expect(def.name).toBe('Small Southern Merchants');
    expect(def.government).toBe('Merchant');
    expect(def.personality).toEqual(expect.arrayContaining(['timid', 'frugal', 'appeasing']));
    expect(def.variants.length).toBeGreaterThan(0);
    for (const variant of def.variants) {
      expect(variant.weight).toBeGreaterThanOrEqual(1);
      expect(variant.ships.length).toBeGreaterThan(0);
    }
  });

  it('reads a surveillance personality alongside a fighters block', () => {
    const def = parseFleetNode(find('Navy Surveillance'));
    expect(def.government).toBe('Republic');
    expect(def.personality).toContain('surveillance');
    // The fighters block's children are not read as traits.
    expect(def.personality).not.toContain('names');
  });

  it('reads pirate fleets', () => {
    const def = parseFleetNode(find('Small Southern Pirates'));
    expect(def.government).toBe('Pirate');
    expect(def.variants.length).toBeGreaterThan(0);
  });
});