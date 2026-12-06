// The phrase registry loader — the data behind src/game/Phrase.ts.
//
// The reference loads every `phrase "name"` node of its whole data tree into
// one registry at boot (UniverseObjects.cpp:525-530: Get-or-create, then
// Load — redefinitions append sentences, Phrase.cpp:75-80). This loader now
// does the same: the manifest below is the measured set of files carrying at
// least one top-level `phrase` node — the whole tree (2026-12-06, the gap-#7
// follow-up):
//   - 44 files of the tree's 204 .txt files carry phrase nodes;
//   - 868 phrase nodes over them (the top: human/hails.txt 205, korath hails
//     121, human/names.txt 81, successor hails 46, coalition 45);
//   - 642 distinct names — the 226 redefinitions append (Phrase.cpp:75-80).
//     (The inventory's earlier "657 distinct" counted distinct raw
//     `phrase "..."` LINES: 15 of them are comment- or weight-variants of an
//     already-counted name — e.g. the nine `phrase "successor friendly hail"
//     # ...` lines — so the parsed registry holds 642. The test re-derives
//     every count from the real files at test time.)
//   - Zero references resolve to nothing: a sweep of every `phrase` child and
//     every `${...}` inside `word` text over the 44 files finds 0 names not
//     defined tree-wide — the reference's registry never misses, and neither
//     does this one. (The 18-file subset this replaced left one reference —
//     coalition.txt's "shakespearean insults" (coalition.txt:1190/1199),
//     defined in human/hails.txt — dangling as an empty get-or-create.)
//   - Three phrase nodes carry an unquoted name (`phrase tree` / `tree2` /
//     `empty`, avgi/windjammers.txt:15/19/23); the reference's hasValue is
//     Size >= 2 (UniverseObjects.cpp:150, :525-527), so they load under those
//     names, as here.
//
// The semantics the reference keeps, kept here:
//   - internal references (a `phrase` child, a `${...}` inside `word` text)
//     resolve through get() — get-or-create, Phrase.cpp:158/172;
//   - ExpandPhrases uses find() — an unknown name falls back to the bare name
//     (Phrase.cpp:43-44), the reference's own rule for top-level text;
//   - the consumers that ask for a phrase by name outside that flow
//     (fleet ship names, the shipyard default, an on-visit dialog phrase, the
//     hail pools) document their own fallback where they live: hull / model
//     name, skip-with-warning for a dialog, or the empty render.
//
// Loading is memoized like the other data loaders (a failed fetch can be
// retried; the boot path stays light), and the file order is our own — the
// reference scans its data directory alphabetically; this manifest is sorted,
// the order that listing yields. Order only matters for the load-time cycle
// guard's view of the world; the guard itself terminates on any order (a
// cycle is caught whichever side loads second, because both sides hold
// pointers to the same registry objects).

import { parseData } from './DataParser';
import type { DataNode } from './DataNode';
import { fetchText } from './fetchText';
import { Phrase, type PhraseRegistry } from '../game/Phrase';

// The files whose `phrase` nodes this build loads: every one the tree carries
// (measured 2026-12-06 — header above; re-derived by the test at test time).
// Sorted, the order the reference's recursive listing yields.
export const PHRASE_FILES = [
  'data/avgi/avgi 0 first contact.txt',
  'data/avgi/avgi hails.txt',
  'data/avgi/avgi jobs.txt',
  'data/avgi/avgi.txt',
  'data/avgi/windjammers.txt',
  'data/bunrodea/bunrodea.txt',
  'data/coalition/coalition jobs.txt',
  'data/coalition/coalition.txt',
  'data/dialog phrases.txt',
  'data/drak/indigenous.txt',
  'data/gegno/gegno.txt',
  'data/hai/hai jobs.txt',
  'data/hai/hai.txt',
  'data/hai/unfettered jobs.txt',
  'data/human/boarding missions.txt',
  'data/human/deep jobs.txt',
  'data/human/free worlds war jobs.txt',
  'data/human/hails.txt',
  'data/human/human missions.txt',
  'data/human/message buoys.txt',
  'data/human/names.txt',
  'data/human/news.txt',
  'data/human/paradise world jobs.txt',
  'data/incipias/incipias.txt',
  'data/kahet/aberrant.txt',
  'data/kahet/beyond patir assets.txt',
  'data/kahet/kahet.txt',
  'data/korath/korath hails.txt',
  'data/korath/korath missions.txt',
  'data/korath/korath.txt',
  'data/persons.txt',
  'data/pug/pug.txt',
  'data/quarg/quarg news.txt',
  'data/quarg/quarg.txt',
  'data/remnant/remnant 1 introduction.txt',
  'data/remnant/remnant news.txt',
  'data/remnant/remnant.txt',
  'data/rulei/rulei.txt',
  'data/successors/successor 2 ghosts.txt',
  'data/successors/successor hails.txt',
  'data/successors/successor jobs.txt',
  'data/successors/successors.txt',
  'data/wanderer/wanderer jobs.txt',
  'data/wanderer/wanderers.txt',
];

// The registry: name → Phrase, get-or-create on get() (the reference's
// GameData::Phrases().Get, Phrase.cpp:158/172), plain lookup on find().
export class LoadedPhraseRegistry implements PhraseRegistry {
  private phrases = new Map<string, Phrase>();

  get(name: string): Phrase {
    let phrase = this.phrases.get(name);
    if (!phrase) {
      phrase = new Phrase(name);
      this.phrases.set(name, phrase);
    }
    return phrase;
  }

  find(name: string): Phrase | undefined {
    return this.phrases.get(name);
  }

  has(name: string): boolean {
    return this.phrases.has(name);
  }

  get size(): number {
    return this.phrases.size;
  }
}

// Pure parse: every top-level `phrase` node of a parsed file into the
// registry. A name the registry already holds appends a sentence (the
// reference's redefinition rule, UniverseObjects.cpp:527-530); a nameless
// phrase node warns and is skipped (the reference's Token(1) would throw on
// one — none exists in the data). Returns the number of nodes loaded.
export function parsePhraseFile(root: DataNode, registry: PhraseRegistry, onWarn?: (message: string) => void): number {
  let loaded = 0;
  for (const node of root.children) {
    if (node.tokenOr(0) !== 'phrase') continue;
    if (node.getSize() < 2) {
      onWarn?.(`phrase node without a name (line ${node.lineNumber}) — skipped`);
      continue;
    }
    const phrase = registry.get(node.token(1));
    phrase.load(node, (name) => registry.get(name), onWarn);
    ++loaded;
  }
  return loaded;
}

let phrasesPromise: Promise<PhraseRegistry> | null = null;

// Load every phrase file, memoized; a failed attempt does not poison later
// ones (the pattern the other data loaders use).
export function loadPhrases(onWarn?: (message: string) => void): Promise<PhraseRegistry> {
  if (!phrasesPromise) {
    const promise = (async () => {
      const registry = new LoadedPhraseRegistry();
      const texts = await Promise.all(PHRASE_FILES.map((url) => fetchText(url).catch(() => '')));
      for (const text of texts) {
        if (!text) continue;
        const root = parseData(text, { onWarn });
        parsePhraseFile(root, registry, onWarn);
      }
      return registry;
    })();
    promise.catch(() => { if (phrasesPromise === promise) phrasesPromise = null; });
    phrasesPromise = promise;
  }
  return phrasesPromise;
}