// The phrase model (src/game/Phrase.ts, ported from the reference's
// Phrase.h/.cpp) — walked headless against the real data files, the
// Cargo.test.ts pattern: `dialog phrases.txt` for the on-visit dialogs,
// `human/names.txt` and `coalition/coalition.txt` for the name phrases.
//
// What the reference guarantees these tests mirror:
//   - Get() draws a random sentence and a weighted choice per part
//     (Phrase.cpp:102-122, WeightedList.h:126-137) — the draws stay within
//     the weighted ranges (a choice of weight w over total t is drawn with
//     probability w/t);
//   - sub-phrase references recurse (Phrase.cpp:158/172 — the registry's
//     get-or-create means an unknown sub-phrase renders empty);
//   - cyclic references render empty (the load-time guard, Phrase.cpp
//     :228-236), so Get() always terminates;
//   - redefinitions append sentences (UniverseObjects.cpp:527-530 →
//     Phrase.cpp:75-80) — "hostile disabled heliarch" is defined three
//     times in coalition.txt and every definition draws;
//   - ExpandPhrases replaces ${name} with the phrase's rendering, unknown
//     names fall back to the bare name (Phrase.cpp:27-52).

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import { LoadedPhraseRegistry, parsePhraseFile } from '../data/PhraseData.ts';
import { Phrase } from './Phrase.ts';
import { parseMission } from './Mission.ts';
import { ConditionsStore } from './ConditionsStore.ts';
import { PlayerInfo } from './PlayerInfo.ts';
import { PilotProfile } from './PilotProfile.ts';
import { StartConditions } from './StartConditions.ts';

const DIALOG_PHRASES_FILE = 'endless-sky/data/dialog phrases.txt';
const HUMAN_NAMES_FILE = 'endless-sky/data/human/names.txt';
const COALITION_FILE = 'endless-sky/data/coalition/coalition.txt';

function registryFrom(...files: string[]): { registry: LoadedPhraseRegistry; warnings: string[] } {
  const registry = new LoadedPhraseRegistry();
  const warnings: string[] = [];
  for (const file of files) {
    const root = parseData(readFileSync(file, 'utf8'));
    parsePhraseFile(root, registry, (m) => warnings.push(m));
  }
  return { registry, warnings };
}

describe('The on-visit phrase (dialog phrases.txt, the real file)', () => {
  const { registry } = registryFrom(DIALOG_PHRASES_FILE);

  it('parses "generic arrived-without-npc dialog" with its parts', () => {
    const phrase = registry.find('generic arrived-without-npc dialog');
    expect(phrase).toBeDefined();
    // The definition (dialog phrases.txt:14-16): one sentence, one `word`
    // part, one choice, one text element — the <planet>/<npc> tokens are
    // substitutions, not phrase parts, and survive the draw raw.
    const text = phrase!.get();
    expect(text).toContain('You have reached <planet>, but you left the <npc> behind!');
    expect(text).toContain('Better depart and wait for them to arrive in this star system.');
  });

  it('loads the file\'s phrase nodes without warnings', () => {
    const { warnings } = registryFrom(DIALOG_PHRASES_FILE);
    expect(warnings).toEqual([]);
  });
});

describe('Get() draws (Phrase.cpp:102-122)', () => {
  it('stays within the weighted ranges over many draws', () => {
    // One part with choices of weight 3 ("heavy") and 1 ("light") — the
    // weight sits on the choice line (Phrase.cpp:216-218): the heavy
    // choice draws with probability 3/4 (WeightedList.h:126-137).
    const registry = new LoadedPhraseRegistry();
    const root = parseData(`
phrase "weighted"
	word
		"heavy" 3
		"light" 1
`, { onWarn: (m) => { throw new Error(m); } });
    parsePhraseFile(root, registry);
    const phrase = registry.find('weighted')!;
    // Every draw is one of the two choices...
    const seen = new Set<string>();
    let heavy = 0;
    const draws = 4000;
    for (let i = 0; i < draws; i++) {
      const text = phrase.get();
      seen.add(text);
      if (text === 'heavy') heavy++;
    }
    expect(seen.size).toBe(2);
    // ...with the heavy choice at ~3/4 (the sweep rand is fine enough that
    // the deviation stays small; the bound is generous on purpose).
    expect(heavy / draws).toBeGreaterThan(0.7);
    expect(heavy / draws).toBeLessThan(0.8);
  });

  it('draws non-empty names from the real "civilian" phrase', () => {
    const { registry } = registryFrom(HUMAN_NAMES_FILE);
    const civilian = registry.find('civilian')!;
    const seen = new Set<string>();
    for (let i = 0; i < 500; i++) {
      const name = civilian.get();
      expect(name.length).toBeGreaterThan(0);
      seen.add(name);
    }
    // The phrase is 15 weighted sub-phrases over hundreds of words — the
    // draws must diversify, not collapse onto one word.
    expect(seen.size).toBeGreaterThan(50);
  });
});

describe('Sub-phrase recursion and the cycle guard (Phrase.cpp:125-138, 228-236)', () => {
  it('renders a sub-phrase reference through the registry', () => {
    const registry = new LoadedPhraseRegistry();
    parsePhraseFile(parseData(`
phrase "greeting"
	word
		"Ahoy"
		"Welcome"
phrase "formal greeting"
	word
		"\${greeting}, captain."
`), registry);
    const formal = registry.find('formal greeting')!;
    const seen = new Set<string>();
    for (let i = 0; i < 20; i++) seen.add(formal.get());
    expect(seen.size).toBe(2);
    for (const text of seen) {
      expect(text).toMatch(/^(Ahoy|Welcome), captain\.$/);
    }
  });

  it('renders an unknown sub-phrase empty (the registry never misses)', () => {
    const registry = new LoadedPhraseRegistry();
    parsePhraseFile(parseData(`
phrase "dangling"
	word
		"before \${nowhere} after"
`), registry);
    // The reference's GameData::Phrases().Get creates an empty phrase for
    // an unknown name (Phrase.cpp:158/172) — the reference renders empty.
    expect(registry.find('dangling')!.get()).toBe('before  after');
  });

  it('breaks a cyclic reference — it renders empty instead of recursing', () => {
    const registry = new LoadedPhraseRegistry();
    const warnings: string[] = [];
    // "a" references "b"; "b" references "a". Whichever loads second has
    // its reference caught by the guard (Phrase.cpp:228-236).
    parsePhraseFile(parseData(`
phrase "cycle a"
	word
		"a sees \${cycle b}"
phrase "cycle b"
	word
		"b sees \${cycle a}"
`), registry, (m) => warnings.push(m));
    const a = registry.find('cycle a')!;
    const b = registry.find('cycle b')!;
    // Both terminate, and the cyclic side renders empty:
    expect(a.get()).toMatch(/^a sees b sees $/);
    expect(b.get()).toMatch(/^b sees $/);
    expect(warnings.some(w => w.includes('recursive'))).toBe(true);
  });

  it('breaks a self-reference', () => {
    const registry = new LoadedPhraseRegistry();
    parsePhraseFile(parseData(`
phrase "self"
	word
		"start \${self} end"
`), registry);
    expect(registry.find('self')!.get()).toBe('start  end');
  });
});

describe('Redefinitions append sentences (UniverseObjects.cpp:527-530)', () => {
  it('keeps both definitions of a name defined twice', () => {
    const registry = new LoadedPhraseRegistry();
    parsePhraseFile(parseData(`
phrase "double"
	word
		"first definition"
`), registry);
    parsePhraseFile(parseData(`
phrase "double"
	word
		"second definition"
`), registry);
    const phrase = registry.find('double')!;
    const seen = new Set<string>();
    for (let i = 0; i < 50; i++) seen.add(phrase.get());
    expect(seen).toEqual(new Set(['first definition', 'second definition']));
  });

  it('keeps all three definitions of the real "hostile disabled heliarch"', () => {
    const { registry } = registryFrom(COALITION_FILE);
    const phrase = registry.find('hostile disabled heliarch')!;
    expect(phrase).toBeDefined();
    // coalition.txt defines it three times (:1178 and two more blocks);
    // the draws must span more than one definition's shapes.
    const seen = new Set<string>();
    for (let i = 0; i < 300; i++) seen.add(phrase.get());
    expect(seen.size).toBeGreaterThanOrEqual(2);
    for (const text of seen) expect(text.length).toBeGreaterThan(0);
  });
});

describe('ExpandPhrases (Phrase.cpp:27-52)', () => {
  it('expands a known ${name} and falls back to the bare name for an unknown one', () => {
    const registry = new LoadedPhraseRegistry();
    parsePhraseFile(parseData(`
phrase "pirate"
	word
		"scurvy"
		"bloody"
`), registry);
    expect(Phrase.expandPhrases('Yo ${pirate}!', registry)).toMatch(/^Yo (scurvy|bloody)!$/);
    // Unknown: the bare name (Phrase.cpp:43-44 — Find, not Get).
    expect(Phrase.expandPhrases('the ${unknown} fleet', registry)).toBe('the unknown fleet');
    // A null registry behaves as an empty one.
    expect(Phrase.expandPhrases('the ${pirate} fleet', null)).toBe('the pirate fleet');
  });

  it('passes a text without ${} through unchanged', () => {
    const { registry } = registryFrom(HUMAN_NAMES_FILE);
    const text = 'No interpolation here, but <planet> tokens stay.';
    expect(Phrase.expandPhrases(text, registry)).toBe(text);
  });

  it('drops the rest of the text at an unterminated ${ (the reference\'s edge)', () => {
    const registry = new LoadedPhraseRegistry();
    // The reference breaks out of the loop with next = npos, which skips
    // both the identity return and the tail append (Phrase.cpp:38-51).
    expect(Phrase.expandPhrases('Hello ${world', registry)).toBe('Hello ');
  });
});

describe('The word part\'s ${...} interpolation and the replace part', () => {
  it('splits word text into literals and phrase references (Phrase.cpp:146-188)', () => {
    const registry = new LoadedPhraseRegistry();
    parsePhraseFile(parseData(`
phrase "noun"
	word
		"ship"
		"crew"
phrase "mixed"
	word
		"The \${noun} is \${noun}."
`), registry);
    const seen = new Set<string>();
    for (let i = 0; i < 30; i++) seen.add(registry.find('mixed')!.get());
    expect(seen.size).toBe(4);
    for (const text of seen) expect(text).toMatch(/^The (ship|crew) is (ship|crew)\.$/);
  });

  it('applies the replace pairs over the accumulated text (Phrase.cpp:222-224)', () => {
    const registry = new LoadedPhraseRegistry();
    parsePhraseFile(parseData(`
phrase "hello"
	word
		"Hello hello"
	replace
		"llo" "y"
`), registry);
    // The reference's own example shape: "Hello hello" → "Hey hey".
    expect(registry.find('hello')!.get()).toBe('Hey hey');
  });

  it('skips a phrase node that parses to no sentences', () => {
    const registry = new LoadedPhraseRegistry();
    const warnings: string[] = [];
    parsePhraseFile(parseData(`
phrase "empty"
	word
phrase
	word
		"orphan"
`), registry, (m) => warnings.push(m));
    // A `word` with no children parses to no choices (Phrase.cpp:205-208);
    // the sentence ends up empty and is dropped (Phrase.cpp:76-80). The
    // nameless node warns at the loader (the reference's Token(1) would
    // throw on one). Both render empty / are skipped.
    expect(registry.find('empty')!.get()).toBe('');
    expect(warnings.some(w => w.includes('without a name'))).toBe(true);
    expect(warnings.some(w => w.includes('no children'))).toBe(true);
  });

  it('rejects a name containing the interpolation delimiters (Phrase.cpp:69-73)', () => {
    const registry = new LoadedPhraseRegistry();
    const warnings: string[] = [];
    parsePhraseFile(parseData(`
phrase "bad \${name}"
	word
		"text"
`), registry, (m) => warnings.push(m));
    expect(warnings.some(w => w.includes('may not contain'))).toBe(true);
    expect(registry.find('bad ${name}')?.get()).toBe('');
  });
});

describe('The on-visit display path (synthetic mission, real phrase)', () => {
  // The reference's visit dialog (PlayerInfo.cpp:4936-4947 →
  // DialogSettings.cpp:132-136): a mission visited at its destination shows
  // its on-visit dialog — inline text or a phrase name. This build's path:
  // parseMission carries the phrase name (Mission.ts), PlayerInfo.checkLanded
  // fires the visit event for it, and the app layer (Game.runLandingMissions)
  // draws the phrase through the registry. The three escort on-visits of the
  // intro line (intro missions.txt:838/1337/2157) only become reachable once
  // the NPC layer gates their completion (#3) — the path is proven here with
  // a synthetic mission carrying the real phrase name.

  const PHRASE_NAME = 'generic arrived-without-npc dialog';

  function pilot(): PlayerInfo {
    const root = parseData(readFileSync('endless-sky/data/starts.txt', 'utf8'));
    const node = root.children.find(n => n.tokens[0] === 'start' && n.tokens[1] === 'default');
    if (!node) throw new Error('default start not found');
    const conditions = new ConditionsStore();
    const start = StartConditions.load(node, new ConditionsStore(), conditions);
    start.setState();
    const player = new PlayerInfo();
    player.new(start, new PilotProfile());
    return player;
  }

  it('fires the visit event for a mission carrying a phrase name', () => {
    const conditions = new ConditionsStore();
    const warnings: string[] = [];
    const root = parseData(`
mission "Synthetic Escort"
	destination "Earth"
	to complete
		has "escort never done"
	on visit
		dialog phrase "${PHRASE_NAME}"
`, { onWarn: (m) => warnings.push(m) });
    const mission = parseMission(root.children[0], conditions);
    expect(mission.onVisitPhrase).toBe(PHRASE_NAME);
    // The parse carries the key silently — the "no phrase loader" warning
    // is gone with the loader (the display path warns on an unknown name).
    expect(warnings.filter(w => w.includes(PHRASE_NAME))).toEqual([]);

    const player = pilot();
    player.acceptMission(mission);
    // Landing somewhere else: no event. Landing on the destination: the
    // mission is not completable (its to-complete condition never sets), so
    // the visit branch fires — with the empty inline text and the phrase
    // name carried for the app layer to draw.
    expect(player.checkLanded('New Boston')).toEqual([]);
    const events = player.checkLanded('Earth');
    expect(events.length).toBe(1);
    expect(events[0].kind).toBe('visited');
    if (events[0].kind !== 'visited') throw new Error('unreachable');
    expect(events[0].text).toBe('');
    expect(events[0].mission.onVisitPhrase).toBe(PHRASE_NAME);
  });

  it('the phrase the event carries draws through the registry', () => {
    const { registry } = registryFrom(DIALOG_PHRASES_FILE);
    const phrase = registry.find(PHRASE_NAME);
    expect(phrase).toBeDefined();
    // The draw is the dialog text the reference shows (the <planet>/<npc>
    // tokens are substitutions — <npc> rides on the NPC layer, #3).
    const text = phrase!.get();
    expect(text).toContain('You have reached <planet>, but you left the <npc> behind!');
  });

  it('the real escort missions of the intro line carry the same phrase name', () => {
    // Intro [1 Interceptor] (intro missions.txt:792, on-visit at :838) — the
    // parse carries the name; showing it waits on the NPC layer's gating.
    const root = parseData(readFileSync('endless-sky/data/human/intro missions.txt', 'utf8'));
    const node = root.children.find(n => n.tokenOr(0) === 'mission' && n.tokenOr(1) === 'Intro [1 Interceptor]');
    expect(node).toBeDefined();
    const mission = parseMission(node!, new ConditionsStore());
    expect(mission.onVisitPhrase).toBe(PHRASE_NAME);
    expect(mission.onVisitText).toBeNull();
  });
});