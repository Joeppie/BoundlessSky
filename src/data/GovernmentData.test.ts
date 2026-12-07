// The governments — parsed from the real reference file
// (endless-sky/data/governments.txt): the player's initial reputation, the
// attitude matrix, the raid fleets and the hail keys.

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
    expect(pirate.raidFleets).toEqual([{ name: 'pirate raid', minAttraction: 2, maxAttraction: 0 }]);
  });

  it('reads the one-number raid line: the number is the minimum (Hai Unfettered)', () => {
    const unfettered = parseGovernmentNode(find('Hai (Unfettered)'));
    // `raid "Large Plundering Unfettered" 8` (governments.txt:850): the
    // first number is the minimum attraction; the maximum keeps its
    // absent-token default 0 — no ceiling (RaidFleet.cpp:45-47).
    expect(unfettered.raidFleets).toContainEqual(
      { name: 'Large Plundering Unfettered', minAttraction: 8, maxAttraction: 0 },
    );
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

  it('reads the four hail phrase keys (Government.cpp:505-512)', () => {
    // The Republic (the government the human fleets fly for) states all four
    // pools, pointing at the phrase names human/hails.txt defines.
    const republic = parseGovernmentNode(find('Republic'));
    expect(republic.friendlyHail).toBe('friendly navy');
    expect(republic.friendlyDisabledHail).toBe('friendly disabled');
    expect(republic.hostileHail).toBe('hostile navy');
    expect(republic.hostileDisabledHail).toBe('hostile disabled');
    // A government stating only some pools leaves the rest unset —
    // "Merchant (Hostile)" states the hostile hail alone (governments.txt
    // :1517-1523), and GetHail returns "" for the pools it does not state
    // (Government.cpp:714).
    const hostileMerchant = parseGovernmentNode(find('Merchant (Hostile)'));
    expect(hostileMerchant.hostileHail).toBe('hostile pirate');
    expect(hostileMerchant.friendlyHail).toBeUndefined();
    expect(hostileMerchant.hostileDisabledHail).toBeUndefined();
  });

  it('reads the language and untranslated-hail keys (Government.cpp:521-524)', () => {
    // The Korath speak Korath and send their hails untranslated (the two
    // gates HailPanel.cpp:63 and CanSendHail, Ship.cpp:2020-2021, consult).
    const korath = parseGovernmentNode(find('Korath'));
    expect(korath.language).toBe('Korath');
    expect(korath.sendUntranslatedHails).toBe(true);
    // The Merchant speak no language of their own and state no hail gate.
    const merchant = parseGovernmentNode(find('Merchant'));
    expect(merchant.language).toBeUndefined();
    expect(merchant.sendUntranslatedHails).toBeUndefined();
  });

  it('counts the whole file: every government, its languages and gates', () => {
    // The measurement (2026-12-06): 127 government nodes; 56 state a
    // language (Successor 13, Gegno 9, Korath/Ka'het/Avgi 6 each, ...); 4
    // state `send untranslated hails` (Kor Efret, Korath, Korath (Civilian),
    // Wanderer — governments.txt :1327/:1386/:1407/:2336). The parse walks
    // the real file, so a pin bump that changes any of this fails here.
    let governments = 0;
    let withLanguage = 0;
    let untranslated = 0;
    const languages = new Set<string>();
    for (const node of root.children) {
      if (node.tokenOr(0) !== 'government') continue;
      const gov = parseGovernmentNode(node);
      governments++;
      if (gov.language) { withLanguage++; languages.add(gov.language); }
      if (gov.sendUntranslatedHails) untranslated++;
    }
    expect(governments).toBe(127);
    expect(withLanguage).toBe(56);
    expect(languages.size).toBe(12);
    expect(untranslated).toBe(4);
  });
});

describe('parseGovernmentNode (malformed raid lines)', () => {
  const parse = (text: string, onWarn?: (m: string) => void) =>
    parseGovernmentNode(
      parseData(text).children.find(n => n.tokenOr(0) === 'government')!,
      onWarn,
    );

  it('warns and skips a raid line with no fleet name', () => {
    const warnings: string[] = [];
    const gov = parse('government "Test"\n\traid\n', (m) => warnings.push(m));
    expect(gov.raidFleets).toHaveLength(0);
    expect(warnings.some(w => w.includes('raid line with no fleet'))).toBe(true);
    // No collector wired: the malformed line is still skipped, not thrown.
    expect(() => parse('government "Test"\n\traid\n')).not.toThrow();
  });

  it('reads a non-numeric attraction as 0 and warns (DataNode.cpp:121-131)', () => {
    const warnings: string[] = [];
    const gov = parse('government "Test"\n\traid "Broken" abc\n', (m) => warnings.push(m));
    expect(gov.raidFleets).toEqual([{ name: 'Broken', minAttraction: 0, maxAttraction: 0 }]);
    expect(warnings.some(w => w.includes('is not a number'))).toBe(true);
    expect(() => parse('government "Test"\n\traid "Broken" abc\n')).not.toThrow();
  });
});