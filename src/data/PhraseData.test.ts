// The phrase registry loader (src/data/PhraseData.ts) — the measured subset
// of the reference's data tree this build loads, checked against the real
// files (the Cargo.test.ts pattern: read the reference's data, run the
// game's parser).
//
// The contract these tests hold:
//   - every `names`/`fighters` phrase key the fleet files reference
//     (Fleet.cpp:89-105 — the keys the traffic ships' given names draw,
//     Fleet.cpp:526-528) is defined in PHRASE_FILES. The key list is
//     extracted from the real fleet files at test time, so a pin bump that
//     adds a key no loaded file defines fails here, not silently in flight;
//   - the on-visit dialog phrase the intro missions carry
//     (`dialog phrase "generic arrived-without-npc dialog"`, intro
//     missions.txt:838/1337/2157) is loaded from dialog phrases.txt;
//   - the registry's get-or-create semantics (the reference's
//     GameData::Phrases().Get never misses — Phrase.cpp:158/172) and the
//     redefinition-append rule (UniverseObjects.cpp:527-530).

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from './DataParser.ts';
import { FLEET_FILES, parseFleetNode } from './FleetData.ts';
import { LoadedPhraseRegistry, parsePhraseFile, PHRASE_FILES } from './PhraseData.ts';
import { shipyardDefaultName } from '../ui/ShipyardScreen.ts';

const DIALOG_PHRASES_FILE = 'endless-sky/data/dialog phrases.txt';

// The registry every loaded phrase file feeds, once per test file run.
function loadAll(): { registry: LoadedPhraseRegistry; warnings: string[] } {
  const registry = new LoadedPhraseRegistry();
  const warnings: string[] = [];
  for (const url of PHRASE_FILES) {
    const text = readFileSync(`endless-sky/${url}`, 'utf8');
    parsePhraseFile(parseData(text), registry, (m) => warnings.push(`${url}: ${m}`));
  }
  return { registry, warnings };
}

describe('The loaded phrase files', () => {
  const { registry, warnings } = loadAll();

  it('loads every file in the list', () => {
    expect(PHRASE_FILES.length).toBe(18);
    // The measurement behind the list (gap #7, 2026-12-06): 868 phrase
    // nodes data-wide over 44 files; this reduction loads the dialog
    // phrases plus the 17 per-government name files the fleet keys
    // resolve against — 284 distinct names defined.
    expect(registry.size).toBe(285);
    // The 285th entry is the one referenced-but-unloaded name: coalition
    // .txt's hail phrase references "shakespearean insults" (defined in
    // human/hails.txt — coverage #8's whole-tree registry, not this
    // reduction). The reference's get-or-create (Phrase.cpp:158/172) holds
    // it as an empty phrase, exactly as here.
    const dangling = registry.find('shakespearean insults');
    expect(dangling).toBeDefined();
    expect(dangling!.isEmpty()).toBe(true);
  });

  it('parses without warnings', () => {
    expect(warnings).toEqual([]);
  });

  it('loads the on-visit dialog phrase the intro missions carry', () => {
    const phrase = registry.find('generic arrived-without-npc dialog');
    expect(phrase).toBeDefined();
    expect(phrase!.get()).toContain('You have reached <planet>');
  });
});

describe('Fleet name-key coverage (the measurement, as a test)', () => {
  const { registry } = loadAll();

  // Every `names`/`fighters` value the fleet files reference — extracted
  // from the real files with the game's own fleet parser, so the list
  // tracks the data, not a hardcoded snapshot.
  const fleetKeys = new Map<string, string[]>();
  for (const url of FLEET_FILES) {
    const text = readFileSync(`endless-sky/${url}`, 'utf8');
    const root = parseData(text);
    for (const node of root.children) {
      if (node.tokenOr(0) !== 'fleet') continue;
      const def = parseFleetNode(node);
      const keys: string[] = [];
      if (def.namesPhrase) keys.push(def.namesPhrase);
      if (def.fighterNames) keys.push(def.fighterNames);
      if (keys.length > 0) fleetKeys.set(def.name, keys);
    }
  }

  it('finds a substantial set of keyed fleets (201 of 223 data-wide)', () => {
    // The #7 measurement: 223 fleet nodes, 201 carry `names`, 41 `fighters`
    // — over the files this build loads the keyed set is smaller (the
    // campaign/derelict files among them carry few), but it must be large.
    let keyed = 0;
    let totalKeys = 0;
    for (const keys of fleetKeys.values()) {
      keyed++;
      totalKeys += keys.length;
    }
    expect(keyed).toBeGreaterThan(100);
    expect(totalKeys).toBeGreaterThan(150);
  });

  it('every referenced key is defined in the loaded files', () => {
    const missing: string[] = [];
    for (const [fleet, keys] of fleetKeys) {
      for (const key of keys) {
        if (!registry.has(key)) missing.push(`fleet "${fleet}": "${key}"`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('the keyed fleets draw non-empty given names', () => {
    // A sample across governments: the key's phrase must render a name
    // (the fleet-spawn path folds an empty draw back to the hull name —
    // these are the keys that must not).
    const samples = ['civilian', 'pirate', 'heliarch', 'avgi civilian names', 'korath', 'quarg'];
    for (const key of samples) {
      const phrase = registry.find(key);
      expect(phrase, key).toBeDefined();
      for (let i = 0; i < 20; i++) {
        expect(phrase!.get().length, key).toBeGreaterThan(0);
      }
    }
  });
});

describe('Registry semantics', () => {
  it('get() creates an empty phrase for an unknown name; find() does not (Phrase.cpp:158/172)', () => {
    const registry = new LoadedPhraseRegistry();
    expect(registry.find('nowhere')).toBeUndefined();
    const created = registry.get('nowhere');
    expect(created.isEmpty()).toBe(true);
    expect(created.get()).toBe('');
    // The created entry is findable afterwards — the reference's registry
    // holds the empty phrase like any other.
    expect(registry.find('nowhere')).toBe(created);
  });

  it('redefinitions across files append sentences (UniverseObjects.cpp:527-530)', () => {
    const registry = new LoadedPhraseRegistry();
    parsePhraseFile(parseData(`
phrase "shared"
	word
		"from the first file"
`), registry);
    parsePhraseFile(parseData(`
phrase "shared"
	word
		"from the second file"
`), registry);
    const phrase = registry.find('shared')!;
    const seen = new Set<string>();
    for (let i = 0; i < 50; i++) seen.add(phrase.get());
    expect(seen).toEqual(new Set(['from the first file', 'from the second file']));
  });

  it('the dialog phrases file parses its 38 phrase nodes', () => {
    const registry = new LoadedPhraseRegistry();
    const loaded = parsePhraseFile(parseData(readFileSync(DIALOG_PHRASES_FILE, 'utf8')), registry);
    expect(loaded).toBe(38);
    expect(registry.size).toBe(38);
  });
});

describe('The shipyard default name (ShipyardScreen.ts, ShipyardPanel.cpp:487-491)', () => {
  it('draws the "civilian" phrase from the loaded registry', () => {
    const { registry } = loadAll();
    for (let i = 0; i < 20; i++) {
      const name = shipyardDefaultName(registry, 'Arrow');
      expect(name.length).toBeGreaterThan(0);
    }
  });

  it('falls back to the given name — no registry, or an empty "civilian"', () => {
    expect(shipyardDefaultName(null, 'Arrow')).toBe('Arrow');
    // A registry that knows "civilian" but renders it empty (the reference's
    // get-or-create semantics) falls back the same way — Engine.cpp:126-131.
    const empty = new LoadedPhraseRegistry();
    empty.get('civilian');
    expect(shipyardDefaultName(empty, 'Arrow')).toBe('Arrow');
  });
});