// SPEC-0044 — the debug menu's pure actions and the map flag's charted set.
// The date cheat (applyCheat's 'date'), the warp validation
// (resolveWarpTarget over an injected universe loader) and the session-scoped
// reveal flag (isDebugMapRevealed / setDebugMapRevealed) run without a DOM;
// the charted set rides MapScreen's pure chartedSystems helper. The warp
// jump itself is the app wiring (Game.debugWarpToSystem) — exercised by the
// app, not by a unit test.

import { describe, expect, it, beforeEach } from 'vitest';
import {
  applyCheat, resolveWarpTarget, isDebugMapRevealed, setDebugMapRevealed,
} from './Cheats.ts';
import { chartedSystems } from '../ui/MapScreen.ts';
import { Politics } from './Politics.ts';
import { PlayerInfo } from './PlayerInfo.ts';
import { Date as GameDate } from '../util/Date.ts';
import type { UniverseEntry } from '../data/UniverseData.ts';

function entry(name: string, links: string[]): UniverseEntry {
  return { name, pos: { x: 0, y: 0 }, links, government: '', trade: [] };
}

// The same fixture shape the universe index tests use.
function galaxy(): Map<string, UniverseEntry> {
  return new Map([
    ['Rutilicus', entry('Rutilicus', ['Menkent', 'Sol'])],
    ['Menkent', entry('Menkent', ['Rutilicus', 'Arcturus'])],
    ['Arcturus', entry('Arcturus', ['Menkent'])],
    ['Sol', entry('Sol', ['Rutilicus'])],
  ]);
}

// The date action does not touch the politics; an empty one satisfies the
// signature (the same pattern the credits tests use).
const freshPolitics = (): Politics => new Politics(new Map());

describe('the date cheat (SPEC-0044 REQ-0044.1/.2)', () => {
  const loadedPlayer = (day = 1, month = 1, year = 3025): PlayerInfo => {
    const player = new PlayerInfo();
    player.date = new GameDate(day, month, year);
    return player;
  };

  it('sets the date and reports it', () => {
    const player = loadedPlayer();
    const result = applyCheat(player, freshPolitics(),
      { kind: 'date', day: 16, month: 11, year: 3024 });
    expect(result.ok).toBe(true);
    expect(result.message).toContain('16 Nov 3024');
    expect([player.date!.day, player.date!.month, player.date!.year])
      .toEqual([16, 11, 3024]);
  });

  it('refuses an invalid month, day or non-whole number, changing nothing', () => {
    const player = loadedPlayer();
    expect(applyCheat(player, freshPolitics(),
      { kind: 'date', day: 1, month: 13, year: 3025 }).ok).toBe(false);
    expect(applyCheat(player, freshPolitics(),
      { kind: 'date', day: 0, month: 1, year: 3025 }).ok).toBe(false);
    // 3025 is not a leap year: February ends at 28.
    expect(applyCheat(player, freshPolitics(),
      { kind: 'date', day: 30, month: 2, year: 3025 }).ok).toBe(false);
    expect(applyCheat(player, freshPolitics(),
      { kind: 'date', day: 1.5, month: 1, year: 3025 }).ok).toBe(false);
    expect([player.date!.day, player.date!.month, player.date!.year])
      .toEqual([1, 1, 3025]);
  });

  it('follows the leap rule of util/Date\'s advance', () => {
    // The rule the date cheat validates against (Date.ts advance):
    // !(year % 4) - !(year % 100) + !(year % 400). 3024 is a leap year;
    // 1900 is not (a century year outside 400); 2000 is.
    expect(applyCheat(loadedPlayer(), freshPolitics(),
      { kind: 'date', day: 29, month: 2, year: 3024 }).ok).toBe(true);
    expect(applyCheat(loadedPlayer(), freshPolitics(),
      { kind: 'date', day: 29, month: 2, year: 1900 }).ok).toBe(false);
    expect(applyCheat(loadedPlayer(), freshPolitics(),
      { kind: 'date', day: 29, month: 2, year: 2000 }).ok).toBe(true);
  });

  it('sets a date on a player without one', () => {
    const player = new PlayerInfo();
    player.date = null;
    const result = applyCheat(player, freshPolitics(),
      { kind: 'date', day: 3, month: 6, year: 3025 });
    expect(result.ok).toBe(true);
    expect([player.date!.day, player.date!.month, player.date!.year])
      .toEqual([3, 6, 3025]);
  });
});

describe('the warp validation (SPEC-0044 REQ-0044.3/.5)', () => {
  const load = async (): Promise<Map<string, UniverseEntry>> => galaxy();

  it('validates any name the loaded universe resolves', async () => {
    expect((await resolveWarpTarget('Menkent', load)).ok).toBe(true);
    // The name is trimmed before the lookup.
    expect((await resolveWarpTarget('  Sol  ', load)).ok).toBe(true);
  });

  it('accepts a system the world layer registers — Eden works once it is in the index', async () => {
    // The parallel branch's hidden test system: the validation carries no
    // hardcoded list, so any name the universe index carries passes.
    const withEden = galaxy();
    withEden.set('Eden', entry('Eden', []));
    expect((await resolveWarpTarget('Eden', async () => withEden)).ok).toBe(true);
  });

  it('refuses a name the universe does not carry', async () => {
    const result = await resolveWarpTarget('Not A System', load);
    expect(result.ok).toBe(false);
    expect(result.message).toContain('Not A System');
  });

  it('refuses an empty field and a failed load', async () => {
    expect((await resolveWarpTarget('', load)).ok).toBe(false);
    expect((await resolveWarpTarget('   ', load)).ok).toBe(false);
    const failed = await resolveWarpTarget('Sol', async () => { throw new Error('down'); });
    expect(failed.ok).toBe(false);
    expect(failed.message).toContain('failed to load');
  });
});

describe('the map-reveal flag and the charted set (SPEC-0044 REQ-0044.6/.7/.8)', () => {
  beforeEach(() => { setDebugMapRevealed(false); });

  it('the flag is session-scoped module state: off by default, settable, resettable', () => {
    expect(isDebugMapRevealed()).toBe(false);
    setDebugMapRevealed(true);
    expect(isDebugMapRevealed()).toBe(true);
    setDebugMapRevealed(false);
    expect(isDebugMapRevealed()).toBe(false);
  });

  it('with the flag off the charted set is the seen set', () => {
    const universe = galaxy();
    // An unknown seen name drops out, the way the normal chart's seen rule
    // carries it.
    const seen = new Set(['Rutilicus', 'Menkent', 'Not A System']);
    expect([...chartedSystems(universe, seen, isDebugMapRevealed())].sort())
      .toEqual(['Menkent', 'Rutilicus']);
  });

  it('with the flag holding the charted set is the whole universe', () => {
    const universe = galaxy();
    setDebugMapRevealed(true);
    const charted = chartedSystems(universe, new Set(['Rutilicus']),
      isDebugMapRevealed());
    expect([...charted].sort())
      .toEqual(['Arcturus', 'Menkent', 'Rutilicus', 'Sol']);
  });

  it('the flag off again returns the seen set', () => {
    const universe = galaxy();
    setDebugMapRevealed(true);
    setDebugMapRevealed(false);
    expect([...chartedSystems(universe, new Set(['Sol']),
      isDebugMapRevealed())]).toEqual(['Sol']);
  });
});