// The governments — parsed from the real reference file
// (endless-sky/data/governments.txt): the player's initial reputation, the
// attitude matrix and the raid fleets.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from './DataParser.ts';
import { parseGovernmentNode } from './GovernmentData.ts';

describe('parseGovernmentNode (the real governments.txt)', () => {
  const root = parseData(readFileSync('endless-sky/data/governments.txt', 'utf8'));
  const find = (name: string) =>
    root.children.find(n => n.tokenOr(0) === 'government' && n.tokenOr(1) === name)!;

  it('reads the pirate government: hostile reputation, attitude matrix, raid fleet', () => {
    const pirate = parseGovernmentNode(find('Pirate'));
    expect(pirate.name).toBe('Pirate');
    expect(pirate.displayName).toBe('Pirate');
    // A fresh pilot is the pirate government's enemy from day one.
    expect(pirate.initialPlayerReputation).toBe(-10);
    expect(pirate.attitudeToward.get('Merchant')).toBe(-0.1);
    expect(pirate.raidFleets).toEqual([{ name: 'pirate raid', maxAttraction: 2, minAttraction: 0 }]);
  });

  it('reads the player government with its defaults', () => {
    const escort = parseGovernmentNode(find('Escort'));
    expect(escort.initialPlayerReputation).toBe(0);
    expect(escort.defaultAttitude).toBe(0);
    expect(escort.attitudeToward.size).toBe(0);
    expect(escort.raidFleets).toHaveLength(0);
  });

  it('reads a display-name override', () => {
    const gov = parseGovernmentNode(find('Hai (Unfettered Challenger)'));
    expect(gov.name).toBe('Hai (Unfettered Challenger)');
    expect(gov.displayName).toBe('Hai (Unfettered)');
  });
});