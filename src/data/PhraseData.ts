// The phrase registry loader — the data behind src/game/Phrase.ts.
//
// The reference loads every `phrase "name"` node of its whole data tree into
// one registry at boot (UniverseObjects.cpp:525-530: Get-or-create, then
// Load — so 868 entries over 44 files yield 657 distinct names, redefinitions
// appending sentences, Phrase.cpp:75-80). This build loads a MEASURED
// subset: the files whose phrases the surfaces it renders reference.
//
// The measurement (2026-12-06, gap #7):
//   - data/dialog phrases.txt — the on-visit dialog phrases the intro line's
//     missions carry (`dialog phrase "generic arrived-without-npc dialog"` at
//     intro missions.txt:838/1337/2157; the phrase itself at :14-16), plus
//     the generic payment/visit dialogs the same surface would reach.
//   - The per-government name files — every `names` / `fighters` value the
//     23 fleet files FleetData.ts loads reference (Fleet.cpp:89-98 keys,
//     applied at spawn by Fleet.cpp:526-528). Extracting those values from
//     the fleet files yields 50 distinct keys; every one is defined in the
//     17 files below except one reference — "shakespearean insults", used by
//     a coalition HAIL phrase (coalition.txt:1190/1199), not by any name
//     phrase, and defined in human/hails.txt, which belongs to the whole-tree
//     registry of coverage #8, not to this reduction. A cross-file reference
//     sweep over the 18 files (every `phrase` child and every `${...}` inside
//     `word` text) confirms: nothing else is unresolved.
//
// The reduction, documented: the reference's whole-tree registry never
// misses — GameData::Phrases().Get creates an empty phrase for an unknown
// name, so a sub-phrase reference renders empty (Phrase.cpp:158/172). This
// loader's registry only knows the files above, so:
//   - internal references (a `phrase` child, a `${...}` inside `word` text)
//     resolve through get() — the same get-or-create as the reference, so an
//     unloaded name renders empty exactly like the reference's undefined one;
//   - ExpandPhrases uses find() — an unknown name falls back to the bare name
//     (Phrase.cpp:43-44), the reference's own rule for top-level text;
//   - the consumers that ask for a phrase by name outside that flow
//     (fleet ship names, the shipyard default, an on-visit dialog phrase)
//     document their own fallback where they live: hull / model name, or
//     skip-with-warning for a dialog.
//
// Loading is memoized like the other data loaders (a failed fetch can be
// retried; the boot path stays light), and the file order is our own — the
// reference scans its data directory alphabetically. Order only matters for
// the load-time cycle guard's view of the world; the guard itself terminates
// on any order (a cycle is caught whichever side loads second, because both
// sides hold pointers to the same registry objects).

import { parseData } from './DataParser';
import type { DataNode } from './DataNode';
import { fetchText } from './fetchText';
import { Phrase, type PhraseRegistry } from '../game/Phrase';

// The files whose `phrase` nodes this build loads, and why (header above).
export const PHRASE_FILES = [
  // The on-visit dialogs the intro missions carry (38 phrases).
  'data/dialog phrases.txt',
  // The fleet name phrases: every `names`/`fighters` value the fleet files
  // reference (Fleet.cpp:89-98), per government.
  'data/human/names.txt',
  'data/hai/hai.txt',
  'data/korath/korath.txt',
  'data/wanderer/wanderers.txt',
  'data/quarg/quarg.txt',
  'data/avgi/avgi.txt',
  'data/successors/successors.txt',
  'data/gegno/gegno.txt',
  'data/remnant/remnant.txt',
  'data/bunrodea/bunrodea.txt',
  'data/pug/pug.txt',
  'data/coalition/coalition.txt',
  'data/kahet/kahet.txt',
  'data/kahet/aberrant.txt',
  'data/kahet/beyond patir assets.txt',
  'data/incipias/incipias.txt',
  'data/drak/indigenous.txt',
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