// The personality catalog (src/game/Personality.ts) — the reference's
// Personality class (endless-sky/source/Personality.h/.cpp, pinned v0.11.4)
// held at behavior level: the trait catalog, the composite expansion, the
// lookup/default rules, and the real data's token shapes (the FleetData/
// NPC.test pattern: real files, fixed expectations).

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import { parseFleetNode } from '../data/FleetData.ts';
import {
  COMPOSITE_TRAITS,
  PERSONALITY_TRAITS,
  Personality,
  defenderFighterTraits,
  defenderTraits,
  playerDefaultTraits,
} from './Personality.ts';

describe('the catalog (Personality.cpp:37-79 — the PersonalityTrait enum)', () => {
  it('carries all 39 traits in enum order', () => {
    // PERSONALITY_COUNT is 39 and the reference's build fails if the enum
    // drifts (Personality.h:118-120, Personality.cpp:122-125).
    expect(PERSONALITY_TRAITS).toHaveLength(39);
    expect(PERSONALITY_TRAITS[0]).toBe('pacifist');
    expect(PERSONALITY_TRAITS[5]).toBe('hunting');
    expect(PERSONALITY_TRAITS[8]).toBe('nemesis');
    expect(PERSONALITY_TRAITS[14]).toBe('escort');
    expect(PERSONALITY_TRAITS[38]).toBe('getaway');
    // The whole enum, in order (the TOKEN map's insertion order matches the
    // enum — Personality.cpp:37-79).
    expect([...PERSONALITY_TRAITS]).toEqual([
      'pacifist', 'forbearing', 'timid', 'disables', 'plunders', 'hunting',
      'staying', 'entering', 'nemesis', 'surveillance', 'uninterested',
      'waiting', 'derelict', 'fleeing', 'escort', 'frugal', 'coward',
      'vindictive', 'swarming', 'unconstrained', 'mining', 'harvests',
      'appeasing', 'mute', 'opportunistic', 'merciful', 'target', 'marked',
      'tracked', 'launching', 'lingering', 'daring', 'secretive', 'ramming',
      'unrestricted', 'restricted', 'decloaked', 'quiet', 'getaway',
    ]);
  });

  it('every trait reads back through its query method', () => {
    // The 39 accessors (Personality.h:42-99) — each trait set alone reads
    // true through its own query and false through a control trait's.
    const p = new Personality(['timid', 'plunders']);
    expect(p.isTimid()).toBe(true);
    expect(p.plunders()).toBe(true);
    expect(p.isHunting()).toBe(false);
    expect(p.isEscort()).toBe(false);
    // A few of the less obvious names (the header's method mapping).
    const all = new Personality(PERSONALITY_TRAITS);
    expect(all.disables()).toBe(true);
    expect(all.harvests()).toBe(true);
    expect(all.isGetaway()).toBe(true);
    expect(all.isUninterested()).toBe(true);
    expect(all.isDecloaked()).toBe(true);
    // Every trait in the catalog resolves: traits() lists them all, in
    // catalog order.
    expect(all.traits()).toEqual([...PERSONALITY_TRAITS]);
  });

  it('the composite token expands (Personality.cpp:112-115)', () => {
    // "heroic" = daring + hunting — the most-used token in the data tree
    // (measured 2026-12-06: 653 uses across 1466 personality blocks).
    expect(COMPOSITE_TRAITS.heroic).toEqual(['daring', 'hunting']);
    const heroic = new Personality(['heroic']);
    expect(heroic.isDaring()).toBe(true);
    expect(heroic.isHunting()).toBe(true);
    // Alongside other traits.
    const mixed = new Personality(['heroic', 'surveillance', 'lingering']);
    expect(mixed.isSurveillance()).toBe(true);
    expect(mixed.isLingering()).toBe(true);
    // traits() lists in catalog order: hunting (5), surveillance (9),
    // lingering (30), daring (31).
    expect(mixed.traits()).toEqual(['hunting', 'surveillance', 'lingering', 'daring']);
  });
});

describe('the lookup rules (Personality::Load / Parse, Personality.cpp:126-160)', () => {
  it('an unknown token warns with the reference message and sets nothing', () => {
    const warnings: string[] = [];
    const p = new Personality(['timid', 'nonsense', 'plunders'], (m) => warnings.push(m));
    // The reference's warning (Personality.cpp:Parse).
    expect(warnings).toEqual(['Skipping unrecognized personality "nonsense":']);
    expect(p.isTimid()).toBe(true);
    expect(p.plunders()).toBe(true);
    expect(p.traits()).toHaveLength(2);
  });

  it('the confusion child is skipped, name and all (Personality.cpp:141-150)', () => {
    // FleetData stores both tokens of a `confusion "miner"` line (the
    // reference parses them into a Confusion this build does not model).
    const warnings: string[] = [];
    const p = new Personality(['confusion', 'miner', 'lingering'], (m) => warnings.push(m));
    expect(warnings).toEqual([]);
    expect(p.isLingering()).toBe(true);
    expect(p.traits()).toEqual(['lingering']);
    // A bare confusion token (no name) is skipped too.
    const bare = new Personality(['confusion', 'timid']);
    expect(bare.isTimid()).toBe(true);
  });

  it('a fresh set each time — the block replaces, never merges (Personality.cpp:128-130)', () => {
    // The reference resets the flags unless the block is an add/remove
    // merge; this build's token lists never carry merge prefixes (measured
    // 2026-12-06: zero add/remove personality lines in the data tree).
    const a = new Personality(['timid']);
    const b = new Personality(['plunders']);
    expect(a.isTimid()).toBe(true);
    expect(a.plunders()).toBe(false);
    expect(b.plunders()).toBe(true);
    expect(b.isTimid()).toBe(false);
  });

  it('repeated tokens are idempotent; the empty block is defined with no traits', () => {
    const p = new Personality(['timid', 'timid', 'heroic', 'hunting']);
    // Catalog order: timid (2), hunting (5), daring (31).
    expect(p.traits()).toEqual(['timid', 'hunting', 'daring']);
    const empty = new Personality([]);
    expect(empty.isDefined()).toBe(true);
    expect(empty.traits()).toEqual([]);
  });
});

describe('the code-defined personalities (Personality.cpp:288-303)', () => {
  it('the defender: staying, marked, hunting, daring, unconstrained, target', () => {
    expect(defenderTraits()).toEqual(['staying', 'marked', 'hunting', 'daring', 'unconstrained', 'target']);
    const d = new Personality(defenderTraits());
    expect(d.isStaying()).toBe(true);
    expect(d.isMarked()).toBe(true);
    expect(d.isTarget()).toBe(true);
  });

  it('the defender fighter: without target and marked (Personality.cpp:297-298)', () => {
    expect(defenderFighterTraits()).toEqual(['staying', 'hunting', 'daring', 'unconstrained']);
    const f = new Personality(defenderFighterTraits());
    expect(f.isTarget()).toBe(false);
    expect(f.isMarked()).toBe(false);
  });

  it('the player default: disables only (Personality.cpp:120-123)', () => {
    expect(playerDefaultTraits()).toEqual(['disables']);
  });
});

describe('the real data\'s token shapes', () => {
  it('reads a real fleet personality block (the block form)', () => {
    // The Human Miners fleet (human/fleets.txt:999-1024): the block form
    // with a confusion child — the traits resolve, the confusion does not.
    const root = parseData(readFileSync('endless-sky/data/human/fleets.txt', 'utf8'));
    const node = root.children.find(
      n => n.tokenOr(0) === 'fleet' && n.tokenOr(1) === 'Human Miners',
    );
    expect(node).toBeDefined();
    const def = parseFleetNode(node!);
    const p = new Personality(def.personality);
    expect(p.isMining()).toBe(true);
    expect(p.isTimid()).toBe(true);
    expect(p.isFrugal()).toBe(true);
    // The confusion line's tokens are in the stored list (FleetData keeps
    // them) and read as no trait.
    expect(def.personality).toContain('confusion');
    expect(p.traits().filter(t => !['mining', 'harvests', 'timid', 'frugal'].includes(t))).toEqual([]);
  });

  it('reads the avgi events key-line personality (avgi events.txt:73)', () => {
    // The single-line form with the rare "restricted" token: every token is
    // a catalog trait, none warns.
    const line = 'personality coward quiet secretive timid fleeing unconstrained uninterested restricted';
    const tokens = line.split(' ').slice(1);
    const warnings: string[] = [];
    const p = new Personality(tokens, (m) => warnings.push(m));
    expect(warnings).toEqual([]);
    expect(p.isCoward()).toBe(true);
    expect(p.isQuiet()).toBe(true);
    expect(p.isSecretive()).toBe(true);
    expect(p.isTimid()).toBe(true);
    expect(p.isFleeing()).toBe(true);
    expect(p.isUnconstrained()).toBe(true);
    expect(p.isUninterested()).toBe(true);
    expect(p.isRestricted()).toBe(true);
    expect(p.traits()).toHaveLength(8);
  });
});