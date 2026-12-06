// The dialog settings — a port of the reference's DialogSettings
// (endless-sky/source/DialogSettings.h/.cpp): the text block a mission
// trigger's action carries (`dialog` under on offer/on complete/on visit/...).
//
// The grammar (DialogSettings.cpp:34-47, 169-200):
//   - `dialog <text>` — the first line, one token of text (the data carries
//     the whole paragraph in one backtick string);
//   - `dialog phrase "<name>"` — the first line is a stock phrase (size 3,
//     token 1 == "phrase");
//   - a bare `dialog` with child lines — each child is a line: `phrase
//     "<name>"` (named), bare `phrase` with children (anonymous — a phrase
//     built from the node, Phrase.cpp), or plain text (token 0, extra tokens
//     traced and ignored) with an optional `to display` condition child.
//
// Text() (DialogSettings.cpp:92-116): the lines joined, phrase lines drawn,
// lines whose condition does not test skipped; the reference expands phrases
// and substitutions at Instantiate (:127-144) — this build renders at display
// time through the same ExpandPhrases + substitution layer the mission text
// uses (the conditions are evaluated when the text is shown, as the reference
// notes at :139).

import type { DataNode } from '../data/DataNode.ts';
import type { ConditionsStore } from './ConditionsStore.ts';
import { ConditionSet, parseConditionSet } from './ConditionSet.ts';

export interface DialogLine {
  // The line's text (empty for a phrase line).
  text: string;
  // The named stock phrase the line draws (null for text lines).
  phrase: string | null;
  // An anonymous phrase's node (a bare `phrase` child with children).
  anonymous: DataNode | null;
  // The line's `to display` condition (null = always).
  condition: ConditionSet | null;
}

export class DialogSettings {
  lines: DialogLine[] = [];

  // The reference's Load (DialogSettings.cpp:34-47).
  load(node: DataNode, conditions: ConditionsStore, onWarn?: (message: string) => void): void {
    if (node.getSize() >= 2) {
      const value = node.token(1);
      if (node.getSize() === 3 && value === 'phrase') {
        this.lines.push({ text: '', phrase: node.token(2), anonymous: null, condition: null });
      } else {
        this.lines.push({ text: value, phrase: null, anonymous: null, condition: null });
      }
    }
    for (const child of node.children) this.loadLine(child, conditions, onWarn);
  }

  // One child line (DialogSettings.cpp:169-200).
  private loadLine(node: DataNode, conditions: ConditionsStore, onWarn?: (message: string) => void): void {
    const key = node.tokenOr(0);
    if (key === 'phrase') {
      if (node.getSize() >= 2) {
        this.lines.push({ text: '', phrase: node.token(1), anonymous: null, condition: null });
        return;
      }
      // Anonymous phrases do not support "to display" (:183-187).
      this.lines.push({ text: '', phrase: null, anonymous: node, condition: null });
      return;
    }
    // Regular dialog text: the line is token 0; extra tokens are traced and
    // ignored (:190-193). The `to display` child carries the condition.
    let condition: ConditionSet | null = null;
    for (const child of node.children) {
      if (child.getSize() === 2 && child.tokenOr(0) === 'to' && child.tokenOr(1) === 'display')
        condition = parseConditionSet(child, conditions, onWarn);
    }
    this.lines.push({ text: node.tokenOr(0), phrase: null, anonymous: null, condition });
  }

  isEmpty(): boolean {
    return this.lines.length === 0;
  }

  // The reference's Text() (DialogSettings.cpp:92-116): the joining rule —
  // paragraphs join with a line break, a continuation line keeps its leading
  // tab. The phrase drawing is the caller's (it needs the phrase registry);
  // `renderPhrases` maps each line to its text with the phrase hook.
  text(renderPhrase: (name: string, anonymous: DataNode | null) => string): string {
    let result = '';
    for (const line of this.lines) {
      if (line.condition && !line.condition.test()) continue;
      const text = line.phrase !== null || line.anonymous !== null
        ? renderPhrase(line.phrase ?? '', line.anonymous)
        : line.text;
      if (result) {
        result += '\n';
        if (text && !text.startsWith('\t')) result += '\t';
      }
      result += text;
    }
    return result;
  }
}