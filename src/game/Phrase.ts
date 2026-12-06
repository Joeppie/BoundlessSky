// The phrase system — a port of the reference's Phrase (endless-sky/source/
// Phrase.h/.cpp): multi-line `phrase "name"` definitions made of `word`
// (weighted text choices, Phrase.cpp:216-218), `phrase` (named sub-phrase
// references, :219-221) and `replace` (:222-224) parts. Get() (:102-122)
// picks a random sentence, then a weighted choice per part, recursing into
// sub-phrases; a cyclic reference renders empty — the load-time cycle guard
// (:228-236) replaces it with "" instead of recursing forever.
//
// Phrase::ExpandPhrases (:27-52) replaces every `${name}` in a text with the
// named phrase's rendering; an unknown name falls back to the bare name
// (:43-44 — Find, not Get). The algorithm is ported literally, including its
// edge cases: a `${` with no closing `}` drops the rest of the text (the
// reference breaks out with next = npos, which skips both the identity
// return and the tail append).
//
// The registry the phrases resolve against is the reference's
// GameData::Phrases() — a whole-tree map whose Get() creates an empty
// phrase for an unknown name, so a sub-phrase reference never misses (it
// renders empty). src/data/PhraseData.ts loads the measured subset of files
// this build's surfaces reference; see its header for the reduction and the
// fallback each consumption point documents.

import type { DataNode } from '../data/DataNode.ts';

// A random source in [0, 1) — the reference draws from the global Random
// (Random::Int, WeightedList.h:126-137); this build injects one per call so
// the draws are testable.
export type Rand = () => number;

// One `${name}`-split piece of a choice: literal text, or a reference to
// another phrase (exactly one of the two is meaningful — the reference's
// Choice pairs a string with a Phrase pointer, Phrase.h:44-58).
export interface PhraseElement {
  text: string;
  phrase: Phrase | null;
}

// One entry of a part's weighted choice list (the reference's
// WeightedList<Choice>, WeightedList.h).
interface WeightedChoice {
  weight: number;
  elements: PhraseElement[];
}

// A part: `word`/`phrase` choices, or `replace` pairs (Phrase.h:61-73).
interface PhrasePart {
  choices: WeightedChoice[];
  replacements: [string, string][];
}

// One definition's sentences: each `phrase "name"` node appends one
// (Phrase.cpp:75-80 — redefinitions append, they never overwrite).
type PhraseSentence = PhrasePart[];

// What a Phrase needs from its registry: the loader resolves sub-phrase
// references with get() (the reference's GameData::Phrases().Get — creates
// an empty phrase for an unknown name, Phrase.cpp:158/172); ExpandPhrases
// and the consumers use find() (Phrase.cpp:41).
export interface PhraseRegistry {
  get(name: string): Phrase;
  find(name: string): Phrase | undefined;
}

export class Phrase {
  // The name associated with the node this phrase was instantiated from
  // (Phrase.cpp:66 — "Unnamed Phrase" when anonymous).
  name = 'Unnamed Phrase';
  private sentences: PhraseSentence[] = [];

  constructor(name?: string) {
    if (name !== undefined) this.name = name;
  }

  // Parse one `phrase "name"` node into this phrase (Phrase.cpp:63-81). The
  // registry has already keyed this phrase under its name; redefinitions
  // append a sentence to whatever is here.
  load(node: DataNode, resolve: (name: string) => Phrase, onWarn?: (message: string) => void): void {
    const name = node.getSize() >= 2 ? node.token(1) : 'Unnamed Phrase';
    // To avoid a possible parsing ambiguity, the interpolation delimiters
    // may not be used in a Phrase's name (Phrase.cpp:69-73).
    if (name.includes('${') || name.includes('}')) {
      onWarn?.(`phrase name "${name}" may not contain '\${' or '}' — skipped`);
      return;
    }
    this.name = name;
    const sentence = this.parseSentence(node, resolve, onWarn);
    if (sentence.length === 0) {
      onWarn?.(`phrase "${name}": unable to parse node — no parts`);
      return;
    }
    this.sentences.push(sentence);
  }

  // The sentence a phrase node parses to (Phrase.cpp:200-240,
  // Sentence::Load): one part per child node, in document order.
  private parseSentence(node: DataNode, resolve: (name: string) => Phrase, onWarn?: (message: string) => void): PhraseSentence {
    const sentence: PhraseSentence = [];
    for (const child of node.children) {
      if (!child.hasChildren()) {
        onWarn?.(`phrase "${this.name}": skipping node with no children (line ${child.lineNumber})`);
        continue;
      }
      const part: PhrasePart = { choices: [], replacements: [] };
      const key = child.tokenOr(0);
      if (key === 'word') {
        for (const grand of child.children) {
          const weight = grand.getSize() >= 2 ? Math.max(1, grand.value(1)) : 1;
          part.choices.push({ weight, elements: parseChoiceText(grand, resolve, onWarn) });
        }
      } else if (key === 'phrase') {
        for (const grand of child.children) {
          // The reference's Choice traces an unrecognized child node here
          // too (Phrase.cpp:150-153) and still reads the name token.
          if (grand.hasChildren())
            onWarn?.(`phrase "${this.name}": skipping unrecognized child node (line ${grand.children[0].lineNumber}) — name kept`);
          const weight = grand.getSize() >= 2 ? Math.max(1, grand.value(1)) : 1;
          part.choices.push({ weight, elements: [{ text: '', phrase: resolve(grand.tokenOr(0)) }] });
        }
      } else if (key === 'replace') {
        for (const grand of child.children) {
          part.replacements.push([grand.tokenOr(0), grand.getSize() >= 2 ? grand.tokenOr(1) : '']);
        }
      } else {
        onWarn?.(`phrase "${this.name}": skipping unrecognized attribute "${key}" (line ${child.lineNumber})`);
        continue;
      }
      // Require any newly added phrases have no recursive references. Any
      // recursions will instead yield an empty string, rather than possibly
      // infinite text (Phrase.cpp:228-236): a reference whose phrase already
      // (transitively) references this one renders "".
      for (const choice of part.choices) {
        for (const element of choice.elements) {
          if (element.phrase && element.phrase.referencesPhrase(this)) {
            onWarn?.(`phrase "${this.name}": replaced recursive '${element.phrase.name}' phrase reference with "":`);
            element.phrase = null;
          }
        }
      }
      // If no words, phrases, or replaces were given, discard this part.
      if (part.choices.length > 0 || part.replacements.length > 0) sentence.push(part);
    }
    return sentence;
  }

  isEmpty(): boolean {
    return this.sentences.length === 0;
  }

  // Get a random sentence's text (Phrase.cpp:102-122): a random sentence,
  // then per part a weighted choice whose elements concatenate (a reference
  // element renders through its phrase), or the part's replacements applied
  // to the running text.
  get(rand: Rand = Math.random): string {
    if (this.sentences.length === 0) return '';
    const sentence = this.sentences[Math.floor(rand() * this.sentences.length)];
    let result = '';
    for (const part of sentence) {
      if (part.choices.length > 0) {
        const choice = weightedChoice(part.choices, rand);
        for (const element of choice.elements)
          result += element.phrase ? element.phrase.get(rand) : element.text;
      } else if (part.replacements.length > 0) {
        for (const [from, to] of part.replacements)
          result = replaceAll(result, from, to);
      }
    }
    return result;
  }

  // Whether this phrase and the other one reference each other cyclically
  // (Phrase.cpp:125-138) — walking the sentences as they stand, exactly as
  // the load-time guard does.
  referencesPhrase(other: Phrase): boolean {
    if (other === this) return true;
    for (const sentence of this.sentences) {
      for (const part of sentence) {
        for (const choice of part.choices) {
          for (const element of choice.elements) {
            if (element.phrase && element.phrase.referencesPhrase(other)) return true;
          }
        }
      }
    }
    return false;
  }

  // Replace all occurrences ${phrase name} with the expanded phrase from
  // the registry (Phrase.cpp:27-52). Unknown names fall back to the bare
  // name (:43-44). A null registry behaves as an empty one — every name
  // unknown, every `${name}` rendered as its bare name.
  static expandPhrases(source: string, registry: PhraseRegistry | null, rand: Rand = Math.random): string {
    let result = '';
    // The reference's `next`, with npos modelled as +Infinity: an
    // unterminated `${` breaks out with it, and both the identity return
    // (next == 0) and the tail append (next < length) then skip — the rest
    // of the text is dropped, as in the reference.
    let next = 0;
    while (next < source.length) {
      const at = source.indexOf('${', next);
      if (at === -1) break;
      if (at > next) result += source.slice(next, at);
      const close = source.indexOf('}', at);
      if (close === -1) {
        next = Number.POSITIVE_INFINITY;
        break;
      }
      next = close + 1;
      const phraseName = source.slice(at + 2, close);
      const phrase = registry?.find(phraseName);
      result += phrase ? phrase.get(rand) : phraseName;
    }
    // Optimization for the most common case: no phrase in the string.
    if (next === 0) return source;
    if (next < source.length) result += source.slice(next);
    return result;
  }
}

// One `word`/`phrase` choice's content from its grandchild node. A `word`
// grandchild is text that may contain interpolation requests (Phrase.cpp
// :146-188): it splits into literal pieces and `${name}` references, each
// reference resolved through the registry (Get — an unknown name creates an
// empty phrase, rendering empty). A `phrase` grandchild is a bare name.
function parseChoiceText(node: DataNode, resolve: (name: string) => Phrase, onWarn?: (message: string) => void): PhraseElement[] {
  if (node.hasChildren())
    onWarn?.(`phrase choice has unrecognized children (line ${node.children[0].lineNumber}) — text kept`);
  const entry = node.tokenOr(0);
  // A blank choice was desired (Phrase.cpp:160-164).
  if (entry === '') return [];
  const elements: PhraseElement[] = [];
  let start = 0;
  while (start < entry.length) {
    const left = entry.indexOf('${', start);
    if (left === -1) break;
    const right = entry.indexOf('}', left);
    if (right === -1) break;
    // The text up to the ${, then the contained phrase name (:167-181).
    elements.push({ text: entry.slice(start, left), phrase: null });
    elements.push({ text: '', phrase: resolve(entry.slice(left + 2, right)) });
    start = right + 1;
  }
  if (entry.length - start > 0)
    elements.push({ text: entry.slice(start), phrase: null });
  return elements;
}

// The reference's WeightedList<Choice>::Get (WeightedList.h:126-137): draw
// in [0, total), walk off weights until the draw lands.
function weightedChoice(choices: WeightedChoice[], rand: Rand): WeightedChoice {
  let total = 0;
  for (const choice of choices) total += choice.weight;
  let draw = Math.floor(rand() * total);
  let index = 0;
  while (index < choices.length && draw >= choices[index].weight) {
    draw -= choices[index].weight;
    ++index;
  }
  return choices[Math.min(index, choices.length - 1)];
}

// Format::ReplaceAll (Format.cpp:827-855): replace every occurrence of
// target; an empty target is a no-op.
function replaceAll(text: string, target: string, replacement: string): string {
  if (target === '') return text;
  let result = '';
  let start = 0;
  let found = text.indexOf(target, start);
  while (found !== -1) {
    result += text.slice(start, found) + replacement;
    start = found + target.length;
    found = text.indexOf(target, start);
  }
  return result + text.slice(start);
}