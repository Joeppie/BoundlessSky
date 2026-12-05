// Politics — the reference's hostility rules (Politics.cpp:77-103) over the
// governments' data: reputation against the player, attitudes between
// governments.

import { describe, expect, it } from 'vitest';
import { Politics, PLAYER_GOVERNMENT } from './Politics';
import type { GovernmentInfo } from '../data/GovernmentData';

function gov(name: string, overrides: Partial<GovernmentInfo> = {}): GovernmentInfo {
  return {
    name,
    displayName: name,
    initialPlayerReputation: 0,
    defaultAttitude: 0,
    attitudeToward: new Map(),
    raidFleets: [],
    ...overrides,
  };
}

function politics(): Politics {
  return new Politics(new Map([
    [PLAYER_GOVERNMENT, gov(PLAYER_GOVERNMENT)],
    ['Pirate', gov('Pirate', { initialPlayerReputation: -10 })],
    ['Merchant', gov('Merchant')],
    ['Republic', gov('Republic')],
    // Piracy against merchants: the attitude matrix, no reputation involved.
    ['Syndicate', gov('Syndicate', {
      attitudeToward: new Map([['Merchant', -0.1]]),
    })],
  ]));
}

describe('Politics.isEnemy', () => {
  it('the player is enemy of a government whose reputation is below zero', () => {
    const p = politics();
    expect(p.isEnemy('Pirate', PLAYER_GOVERNMENT)).toBe(true);
    expect(p.isEnemy(PLAYER_GOVERNMENT, 'Pirate')).toBe(true);
    expect(p.isEnemy('Merchant', PLAYER_GOVERNMENT)).toBe(false);
  });

  it('reputation moves with AddReputation / SetReputation', () => {
    const p = politics();
    expect(p.reputation('Merchant')).toBe(0);
    p.addReputation('Merchant', -5);
    expect(p.isEnemy('Merchant', PLAYER_GOVERNMENT)).toBe(true);
    p.setReputation('Merchant', 5);
    expect(p.isEnemy('Merchant', PLAYER_GOVERNMENT)).toBe(false);
  });

  it('two governments are enemies when either holds a negative attitude', () => {
    const p = politics();
    expect(p.isEnemy('Syndicate', 'Merchant')).toBe(true);
    expect(p.isEnemy('Merchant', 'Syndicate')).toBe(true);
    expect(p.isEnemy('Merchant', 'Republic')).toBe(false);
  });

  it('a government is never its own enemy', () => {
    const p = politics();
    expect(p.isEnemy('Pirate', 'Pirate')).toBe(false);
  });

  it('attitude falls back to the government default attitude', () => {
    const p = new Politics(new Map([
      [PLAYER_GOVERNMENT, gov(PLAYER_GOVERNMENT)],
      ['Sour', gov('Sour', { defaultAttitude: -1 })],
      ['Sweet', gov('Sweet')],
    ]));
    expect(p.attitudeToward('Sour', 'Sweet')).toBe(-1);
    expect(p.attitudeToward('Sweet', 'Sour')).toBe(0);
  });
});