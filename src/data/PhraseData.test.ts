// The phrase registry loader (src/data/PhraseData.ts) — the WHOLE tree's
// `phrase` nodes, checked against the real files (the Cargo.test.ts pattern:
// read the reference's data, run the game's parser).
//
// The contract these tests hold:
//   - the manifest is exactly the set of files the tree carries phrase nodes
//     in, RE-DERIVED at test time by walking endless-sky/data and counting
//     every top-level `phrase` node — a pin bump that changes the data fails
//     here, not silently in flight;
//   - the whole-tree counts (44 files / 868 entries / 642 distinct names,
//     measured 2026-12-06 — the #7 follow-up) are pinned AND re-derived;
//   - every `names`/`fighters` phrase key the fleet files reference
//     (Fleet.cpp:89-105 — the keys the traffic ships' given names draw,
//     Fleet.cpp:526-528) is defined: the key list is extracted from the real
//     fleet files at test time, so the fleet-key coverage survives the wider
//     registry by construction;
//   - the on-visit dialog phrases the intro missions carry resolve (the
//     display path's warn-and-skip, Game.ts, only fires for a name the tree
//     does not define — measured: none);
//   - the registry's get-or-create semantics (the reference's
//     GameData::Phrases().Get never misses — Phrase.cpp:158/172) and the
//     redefinition-append rule (UniverseObjects.cpp:527-530, Phrase.cpp:75-80),
//     on real data (the 3x "hostile disabled heliarch" of coalition.txt) and
//     synthetic data (a name defined in two files yields both — measured: no
//     real cross-file name exists at this pin, so the cross-file case is
//     synthetic only).

import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseData } from './DataParser.ts';
import { FLEET_FILES, parseFleetNode } from './FleetData.ts';
import { LoadedPhraseRegistry, parsePhraseFile, PHRASE_FILES } from './PhraseData.ts';
import { shipyardDefaultName } from '../ui/ShipyardScreen.ts';

const DATA_ROOT = 'endless-sky/data';
const DIALOG_PHRASES_FILE = 'endless-sky/data/dialog phrases.txt';
const INTRO_MISSIONS_FILE = 'endless-sky/data/human/intro missions.txt';
const COALITION_FILE = 'endless-sky/data/coalition/coalition.txt';

// The whole-tree measurement, re-derived at test time: walk the reference's
// data tree, count every top-level `phrase` node, collect the file manifest
// and the distinct names. The pins below are checked against this.
function measureWholeTree(): {
  txtFiles: number;
  entries: number;
  names: Set<string>;
  manifest: string[];
} {
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      const st = statSync(p);
      if (st.isDirectory()) walk(p);
      else if (name.endsWith('.txt')) files.push(p);
    }
  };
  walk(DATA_ROOT);
  let entries = 0;
  const names = new Set<string>();
  const manifest: string[] = [];
  for (const f of files) {
    const root = parseData(readFileSync(f, 'utf8'));
    let hasPhrase = false;
    for (const node of root.children) {
      if (node.tokenOr(0) !== 'phrase' || node.getSize() < 2) continue;
      hasPhrase = true;
      ++entries;
      names.add(node.token(1));
    }
    if (hasPhrase) manifest.push(`data/${f.slice(DATA_ROOT.length + 1)}`);
  }
  manifest.sort();
  return { txtFiles: files.length, entries, names, manifest };
}

const measured = measureWholeTree();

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

describe('The whole-tree phrase registry', () => {
  const { registry, warnings } = loadAll();

  it('loads exactly the files the tree carries phrase nodes in (re-derived)', () => {
    expect(PHRASE_FILES).toEqual(measured.manifest);
  });

  it('holds every phrase node the tree defines (re-derived counts)', () => {
    // The measurement behind the manifest (2026-12-06, the #7 follow-up):
    // the tree's 204 .txt files carry 868 top-level `phrase` nodes over 44
    // of them; the redefinitions append (Phrase.cpp:75-80), so 642 distinct
    // names. (The inventory's earlier "657" counted distinct raw
    // `phrase "..."` LINES — 15 of them comment- or weight-variants of an
    // already-counted name, e.g. the nine `phrase "successor friendly hail"
    // # ...` lines.)
    expect(measured.txtFiles).toBe(204);
    expect(measured.manifest.length).toBe(44);
    expect(measured.entries).toBe(868);
    expect(measured.names.size).toBe(642);
    expect(registry.size).toBe(642);
  });

  it('parses the whole tree without warnings', () => {
    expect(warnings).toEqual([]);
  });

  it('leaves no dangling get-or-create entry — every reference resolves', () => {
    // The 18-file subset this replaced held one dangling name — coalition
    // .txt's hail phrases reference "shakespearean insults"
    // (coalition.txt:1190/1199), defined in human/hails.txt; the subset's
    // get-or-create held it as an empty phrase. Whole-tree, every defined
    // name carries at least one sentence, and the reference's registry never
    // misses: a sweep of every `phrase` child and every `${...}` inside
    // `word` text over the 44 files finds 0 references the tree does not
    // define (measured 2026-12-06).
    const empty: string[] = [];
    for (const name of measured.names) {
      const phrase = registry.find(name);
      if (!phrase || phrase.isEmpty()) empty.push(name);
    }
    expect(empty).toEqual([]);
    // The formerly dangling name now renders a real phrase:
    const insults = registry.find('shakespearean insults');
    expect(insults).toBeDefined();
    expect(insults!.isEmpty()).toBe(false);
    for (let i = 0; i < 20; i++) expect(insults!.get().length).toBeGreaterThan(0);
  });

  it('loads the unquoted-name nodes under their token names', () => {
    // avgi/windjammers.txt:15/19/23 — `phrase tree` / `tree2` / `empty`:
    // the reference's hasValue is Size >= 2 (UniverseObjects.cpp:150,
    // :525-527), so an unquoted name loads like a quoted one.
    expect(registry.find('tree')).toBeDefined();
    expect(registry.find('tree2')).toBeDefined();
    expect(registry.find('empty')).toBeDefined();
    expect(registry.find('tree')!.get()).toBe('Gentle Titan');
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

describe('On-visit phrase draws (the intro line)', () => {
  const { registry } = loadAll();

  it('every dialog phrase name the intro missions carry resolves', () => {
    // Re-derived from the real file: the loaded intro pool's `dialog phrase`
    // names are all defined tree-wide. The three escort missions carry
    // "generic arrived-without-npc dialog" (intro missions.txt:838/1337/
    // 2157 — dialog phrases.txt:14-16); the whole-tree registry keeps the
    // display path's warn-and-skip (Game.ts:1577-1580) unreachable for any
    // pool the #8 coverage loads.
    const text = readFileSync(INTRO_MISSIONS_FILE, 'utf8');
    const names = new Set<string>();
    const re = /dialog phrase "([^"]+)"/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) names.add(m[1]);
    expect(names.size).toBeGreaterThan(0);
    for (const name of names) {
      const phrase = registry.find(name);
      expect(phrase, name).toBeDefined();
      expect(phrase!.isEmpty(), name).toBe(false);
    }
    const dialog = registry.find('generic arrived-without-npc dialog')!;
    expect(dialog.get()).toContain('You have reached <planet>');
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
    // Synthetic: a name defined in two files yields both. Measured
    // 2026-12-06: no real name is defined in two distinct files at this
    // pin — every redefinition (65 names, 226 extra definitions) is
    // within one file — so the cross-file case is synthetic only.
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

  it('the 3x "hostile disabled heliarch" of coalition.txt appends all three definitions', () => {
    // The real append case the #7 report measured: coalition.txt:1178/
    // 1195/1209 define "hostile disabled heliarch" three times — three
    // sentences, and a draw must reach each definition's family. The draws
    // are fixed generators (the codebase's deterministic-injection pattern,
    // JobBoard.test.ts): Phrase::Get draws the sentence first, then the
    // weighted choices (Phrase.cpp:102-122), so a generator returning the
    // sentence pick first and 0.5 after it renders one deterministic
    // sentence per call. 0.1/0.5/0.9 map to sentences 0/1/2.
    const registry = new LoadedPhraseRegistry();
    parsePhraseFile(parseData(readFileSync(COALITION_FILE, 'utf8')), registry);
    const phrase = registry.find('hostile disabled heliarch')!;
    const gen = (sentence: number) => {
      let first = true;
      return () => {
        if (first) { first = false; return sentence; }
        return 0.5;
      };
    };
    const def1 = phrase.get(gen(0.1));
    const def2 = phrase.get(gen(0.5));
    const def3 = phrase.get(gen(0.9));
    // Definition 1 (:1178): the "You / Alone, you must leave me, you / ..."
    // family — its tail is the "shakespearean insults" sub-phrase, empty in
    // this single-file registry (the get-or-create renders "", Phrase.cpp
    // :158/172 — the reference does the same for a name no file defines).
    expect(
      def1.includes('Cross me') || def1.includes('Board me, I dare the')
      || def1.includes('Avenge me') || def1.startsWith('You'),
    ).toBe(true);
    // Definition 2 (:1195): "A <insult>, you are / at the mercy of ..."
    expect(def2.includes('you are') || def2.includes('at the mercy of')).toBe(true);
    // Definition 3 (:1209): the alien-language parenthetical.
    expect(def3.includes('alien language') || def3.includes('do not understand')).toBe(true);
    // The three definitions are distinct sentences — the append, not an
    // overwrite (Phrase.cpp:75-80).
    expect(new Set([def1, def2, def3]).size).toBe(3);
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
