// The game action performed by a conversation's `action` node — a faithful
// subset of the reference's GameAction (endless-sky/source/GameAction.h/.cpp).
//
// Supported (the forms the start conversation uses):
// - `log "<message>"` — a plain log entry
// - `log <category> <heading> "<message>"` — a special log entry, with
//   continuation children (one paragraph each)
// - condition assignments (`set`/`clear`/`++`/`--`/`name <op> <expr>`)
// - `mark <system>` / `unmark <system>` — the mission-highlight keys
//   (GameAction.cpp:226-235; applied by Mission.mark/unmark, Mission.cpp:
//   870-886, through applyMarks)
//
// Any other key is treated as a condition assignment, like the reference's
// else branch — unsupported action kinds (ships, events, music, messages)
// land in the conditions parser and simply do nothing harmful.

import { type DataNode } from '../data/DataNode.ts';
import type { ConditionsStore } from './ConditionsStore.ts';
import { ConditionAssignments } from './ConditionAssignments.ts';
import type { Mission } from './Mission.ts';

export class BookEntry {
  // Paragraphs of text, in document order.
  paragraphs: string[] = [];

  static fromNode(node: DataNode, startAt: number): BookEntry {
    const entry = new BookEntry();
    for (const child of node.children) {
      if (child.tokens[0] === 'scene') continue; // scene items are the UI's job
      entry.paragraphs.push(child.tokens.join('\n\t'));
    }
    if (node.getSize() - startAt >= 1) {
      const text = node.tokens.slice(startAt).join('\n\t');
      if (text) entry.paragraphs.push(text);
    }
    return entry;
  }
}

export class GameAction {
  logEntries: BookEntry[] = [];
  specialLogEntries = new Map<string, Map<string, BookEntry>>();
  // The requirements the action puts on the player (`require <name> <count>`,
  // MissionAction.cpp:98-105): the on-complete gate of Intro [2.1 Interceptor]
  // ("require Silicon 5" — five of the Silicon OUTFIT, the harvest item
  // harvesting.txt:178 defines; the name resolves through the outfit
  // registry, and the holds are name-keyed here). A count of 0 is the
  // reference's "must NOT have" (the all-ships path, MissionAction.cpp:
  // 269-281); a negative count is skipped at parse (MissionAction.cpp:
  // 100-104). PlayerInfo.meetsRequirements reads these.
  required = new Map<string, number>();
  // The payment the action makes (a mission's `on complete: payment <n>`).
  // The parsed forms (GameAction.cpp:182-190): `payment` bare adds 150 to the
  // multiplier, `payment N` adds N to the base, `payment N M` adds N to the
  // base and M to the multiplier. The fields below are the parsed sums — they
  // never change after the parse.
  payment = 0;
  paymentMultiplier = 0;
  // The instantiated payment — `payment + (jumps + 1) × payload ×
  // paymentMultiplier` (GameAction.cpp:547), the reference's GameAction::
  // Instantiate. Null until instantiatePayment runs; paid() falls back to the
  // parsed base, which is the computed value for every fixed-sum action
  // (multiplier 0). The reference computes it once, at Instantiate; this
  // model recomputes it from the parsed sums at every instantiation, because
  // its mission objects are shared pool entries re-instantiated per landing
  // (a cumulative mutation would multiply the base every visit).
  computedPayment: number | null = null;
  // The systems the action marks / unmarks (GameAction.cpp:226-235): the
  // bare form applies to the mission that owns the action; the named form
  // (`mark <system> "<mission>"`) applies to the mission with that name
  // (markOther/unmarkOther — GameAction.cpp:481-499).
  marks: string[] = [];
  unmarks: string[] = [];
  marksOther = new Map<string, string[]>();
  unmarkOther = new Map<string, string[]>();
  conditions: ConditionAssignments;

  constructor(conditions: ConditionsStore) {
    this.conditions = new ConditionAssignments(conditions);
  }

  static parse(node: DataNode, conditions: ConditionsStore, onWarn?: (message: string) => void): GameAction {
    const action = new GameAction(conditions);
    action.load(node, conditions, onWarn);
    return action;
  }

  private load(node: DataNode, conditions: ConditionsStore, onWarn?: (message: string) => void): void {
    for (const child of node.children) {
      this.loadSingle(child, conditions, onWarn);
    }
  }

  private loadSingle(child: DataNode, conditions: ConditionsStore, onWarn?: (message: string) => void): void {
    const key = child.tokens[0];

    if (key === 'log') {
      if (child.getSize() >= 3 && child.token(1) !== 'scene') {
        // Special log: log <category> <heading> [<message>]
        const category = child.token(1);
        const heading = child.token(2);
        if (!this.specialLogEntries.has(category)) this.specialLogEntries.set(category, new Map());
        const entry = new BookEntry();
        const message = child.tokens.slice(3).join('\n\t');
        if (message) entry.paragraphs.push(message);
        for (const grand of child.children) {
          if (grand.tokens[0] === 'scene') continue;
          entry.paragraphs.push(grand.tokens.join('\n\t'));
        }
        this.specialLogEntries.get(category)!.set(heading, entry);
      } else {
        // Plain log: log [<message>]
        const entry = new BookEntry();
        const message = child.tokens.slice(1).join('\n\t');
        if (message) entry.paragraphs.push(message);
        for (const grand of child.children) {
          if (grand.tokens[0] === 'scene') continue;
          entry.paragraphs.push(grand.tokens.join('\n\t'));
        }
        this.logEntries.push(entry);
      }
      return;
    }

    if (key === 'require' && child.getSize() >= 2) {
      // `require <name> [count]` — count defaults to 1; 0 = must not have.
      // The reference skips a negative count with a trace (MissionAction.cpp:
      // 100-104: `if(count >= 0) ... else PrintTrace`), so none ever reaches
      // the gate; the same here.
      const count = child.getSize() >= 3 ? child.value(2) : 1;
      if (count < 0) {
        onWarn?.(`skipping invalid "require" count (line ${child.lineNumber})`);
        return;
      }
      this.required.set(child.token(1), count);
      return;
    }

    if (key === 'payment') {
      // GameAction.cpp:182-190: `payment` bare adds 150 to the multiplier;
      // `payment N` adds N to the base; `payment N M` adds N to the base and
      // M to the multiplier (the forms accumulate — a mission can carry both
      // a bare `payment` and a valued one, the job files' canonical shape:
      // `payment` + `payment 10000`, coalition jobs.txt:35-36). The
      // payload-scaled math runs at instantiate (instantiatePayment).
      if (child.getSize() === 1) this.paymentMultiplier += 150;
      if (child.getSize() >= 2) this.payment += child.value(1);
      if (child.getSize() >= 3) this.paymentMultiplier += child.value(2);
      return;
    }

    if ((key === 'mark' || key === 'unmark') && child.getSize() >= 2) {
      // GameAction.cpp:226-235 — `mark <system>` marks the mission that
      // owns the action; `mark <system> "<mission>"` marks the named
      // mission (the reference keys on Token(2) alone — extra tokens are
      // ignored, not warned).
      const systems = key === 'mark' ? this.marks : this.unmarks;
      const other = key === 'mark' ? this.marksOther : this.unmarkOther;
      if (child.getSize() === 2) {
        systems.push(child.token(1));
      } else {
        const name = child.token(2);
        const list = other.get(name);
        if (list) list.push(child.token(1));
        else other.set(name, [child.token(1)]);
      }
      return;
    }

    // Everything else is a condition assignment (per the reference's else branch).
    this.conditions.add(child, onWarn);
  }

  isEmpty(): boolean {
    return this.payment === 0 && this.paymentMultiplier === 0 && this.computedPayment === null
      && this.required.size === 0 && this.logEntries.length === 0
      && this.specialLogEntries.size === 0 && this.conditions.assignments.length === 0
      && this.marks.length === 0 && this.unmarks.length === 0
      && this.marksOther.size === 0 && this.unmarkOther.size === 0;
  }

  // The reference's GameAction::Instantiate payment line (GameAction.cpp:
  // 547): the final payment is the base plus (jumps + 1) × payload × the
  // multiplier. Idempotent — it recomputes from the parsed sums, so a shared
  // mission object re-instantiated at every landing pays the same amount for
  // the same inputs (the reference's template/instance split makes this a
  // non-issue there; here it is the point).
  instantiatePayment(jumps: number, payload: number): void {
    this.computedPayment = this.payment + (jumps + 1) * payload * this.paymentMultiplier;
  }

  // The payment the action pays once instantiated — the reference's Payment()
  // reader. Before any instantiation the computed value is the parsed base
  // (a fixed-sum action's multiplier is 0, so the formula returns the base
  // anyway).
  paid(): number {
    return this.computedPayment ?? this.payment;
  }

  // The reference's GameAction::Do mark/unmark portion (GameAction.cpp:
  // 476-499): the caller's marks land on the mission that owns the action;
  // the named-mission forms land on the accepted mission with that name.
  // owner is null for a conversation action (no owning mission — the
  // reference's caller pointer).
  applyMarks(owner: Mission | null, accepted: readonly Mission[]): void {
    if (owner) {
      owner.mark(this.marks);
      owner.unmark(this.unmarks);
    }
    if (this.marksOther.size === 0 && this.unmarkOther.size === 0) return;
    for (const mission of accepted) {
      const marks = this.marksOther.get(mission.name);
      if (marks) mission.mark(marks);
      const unmarks = this.unmarkOther.get(mission.name);
      if (unmarks) mission.unmark(unmarks);
    }
  }

  // Apply the action's effects to the player, mirroring the reference's Do().
  apply(
    addLogEntry: (entry: BookEntry) => void,
    addSpecialLog: (category: string, heading: string, entry: BookEntry) => void,
    store: ConditionsStore,
  ): void {
    for (const entry of this.logEntries) addLogEntry(entry);
    for (const [category, headings] of this.specialLogEntries) {
      for (const [heading, entry] of headings) addSpecialLog(category, heading, entry);
    }
    this.conditions.apply(store);
  }
}
