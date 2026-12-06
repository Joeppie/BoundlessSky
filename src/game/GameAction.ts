// The game action performed by a mission trigger — a port of the reference's
// MissionAction + GameAction pair (endless-sky/source/MissionAction.h/.cpp,
// GameAction.h/.cpp) merged the way this build models it: MissionAction
// wraps GameAction (MissionAction.cpp:86-130 — the dialog/conversation/
// require/system/planet keys are MissionAction's; the rest fall through to
// GameAction.LoadSingle).
//
// Supported (the forms the data uses):
// - `log "<message>"` — a plain log entry
// - `log <category> <heading> "<message>"` — a special log entry, with
//   continuation children (one paragraph each)
// - condition assignments (`set`/`clear`/`++`/`--`/`name <op> <expr>`)
// - `mark <system>` / `unmark <system>` — the mission-highlight keys
//   (GameAction.cpp:226-235; applied by Mission.mark/unmark, Mission.cpp:
//   870-886, through applyMarks)
// - `require <name> <count>` (MissionAction.cpp:98-105) — the on-complete
//   gate, resolved by PlayerInfo.meetsRequirements
// - `payment` forms (GameAction.cpp:182-190)
// - `fail "<mission>"` / a bare `fail` (GameAction.cpp:236-239) — the named
//   form fails the accepted mission carrying that name; the bare form fails
//   the mission owning the action (failCaller)
// - `conversation` (inline or stock name, MissionAction.cpp:94-97) and
//   `dialog` (DialogSettings.ts) — the MissionAction-level keys the gap-#8
//   port adds: every trigger's action carries them, resolved tree-wide
//   against the stock-conversation registry (GameData::Conversations().Get)
// - `system` / `planet` LocationFilter children (MissionAction.cpp:112-125)
//   — the generic "on enter" / "on land" action's trigger filters, matched
//   in canBeDone (MissionAction.cpp:295-300)
// - `can trigger after failure` (MissionAction.cpp:126-127)
//
// Carried but not honored (the mechanic is absent in this build — the
// parse recognizes the grammar so the drift detector stays quiet about it,
// and apply() warns once when the action fires, the #3 on-trigger pattern):
// `event` (events are Milestone 4), `message`, `outfit` (the give/take flow;
// the inventory exists — the action's application does not), `fine`,
// `give ship` / `take ship` (ship granting), `remove log`.
//
// Any other key is treated as a condition assignment, like the reference's
// else branch.

import { type DataNode } from '../data/DataNode.ts';
import type { ConditionsStore } from './ConditionsStore.ts';
import { ConditionAssignments } from './ConditionAssignments.ts';
import type { Mission } from './Mission.ts';
import { DialogSettings } from './DialogSettings.ts';
import { LocationFilter, type LocationContext } from './LocationFilter.ts';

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
  // The conversation the action carries (MissionAction.cpp:94-97): inline
  // (a node with children) or by stock name (resolved tree-wide against the
  // conversation registry at display time). The offer/complete surfaces read
  // the mission's two fields (onOfferConversation/onCompleteConversation) —
  // Mission.ts derives them from here.
  conversationName: string | null = null;
  conversationNode: DataNode | null = null;
  // The dialog text the action carries (MissionAction.cpp:92-93), parsed as
  // DialogSettings. Displayed when the trigger fires and the action carries
  // no conversation (MissionAction.cpp:322-351 — conversation first, dialog
  // second, auto-accept last on an offer).
  dialog = new DialogSettings();
  // The `fail` forms (GameAction.cpp:236-239): `fail "<mission>"` names an
  // accepted mission to fail (the applied half iterates the player's
  // accepted missions, GameAction.cpp:482-490); a bare `fail` sets
  // failCaller, failing the mission that owns the action
  // (GameAction.cpp:503-504 — PlayerInfo::FailMission, :2878-2887). The
  // compatibility missions ride on it: the Archon patch fails itself on
  // offer (drak missions.txt:147-156), the Spaceport Reminder Resetter the
  // same (human missions.txt:4422-4432).
  failNames: string[] = [];
  failCaller = false;
  // The generic "on enter" / "on land" action's trigger filters
  // (MissionAction.cpp:112-125), matched in canBeDone (:295-300) and
  // converted from a "distance" form on the origin at instantiate
  // (SetOrigin, :368-370).
  systemFilter = new LocationFilter();
  planetFilter = new LocationFilter();
  // `can trigger after failure` (MissionAction.cpp:126-127): the action runs
  // even when the mission has failed (except the fail trigger, which always
  // runs — MissionAction.cpp:226).
  runsWhenFailed = false;
  // The carried-but-unhonored keys (header): the raw nodes, warned once at
  // apply when the action fires.
  carriedNodes: DataNode[] = [];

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

    // --- the MissionAction-level keys (MissionAction.cpp:86-130) -----------

    if (key === 'conversation') {
      // MissionAction.cpp:94-97: inline (a node with children) or by stock
      // name (resolved tree-wide at display time).
      if (child.hasChildren()) this.conversationNode = child;
      else if (child.getSize() >= 2) this.conversationName = child.token(1);
      return;
    }

    if (key === 'dialog') {
      this.dialog.load(child, conditions, onWarn);
      return;
    }

    if (key === 'system' || key === 'planet') {
      // MissionAction.cpp:112-125: the filter form is supported only on an
      // action whose location is empty (the generic on-enter/on-land case) —
      // the reference traces the unsupported use otherwise.
      const filter = key === 'system' ? this.systemFilter : this.planetFilter;
      if (filter.isEmpty && child.hasChildren()) filter.load(child, onWarn);
      else onWarn?.(`Unsupported use of "${key}" LocationFilter (line ${child.lineNumber}).`);
      return;
    }

    if (key === 'can trigger after failure') {
      this.runsWhenFailed = true;
      return;
    }

    if (key === 'fail') {
      // GameAction.cpp:236-239: `fail <mission>` names the accepted mission
      // to fail; a bare `fail` fails the mission owning the action.
      if (child.getSize() >= 2) this.failNames.push(child.token(1));
      else this.failCaller = true;
      return;
    }

    // The carried-but-unhonored keys (header): recognized grammar, no parse
    // warning — apply() warns once when the action fires.
    if (key === 'event' || key === 'message' || key === 'outfit' || key === 'fine'
      || key === 'give' || key === 'take' || key === 'remove') {
      this.carriedNodes.push(child);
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
      && this.marksOther.size === 0 && this.unmarkOther.size === 0
      && this.conversationName === null && this.conversationNode === null
      && this.dialog.isEmpty() && this.carriedNodes.length === 0
      && this.failNames.length === 0 && !this.failCaller;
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

  // The reference's MissionAction::CanBeDone (MissionAction.cpp:223-302),
  // reduced to the gates this build's model has: the failed-mission rule
  // (:226-227), the credits rule (:228-229 — the action must not take away
  // money the player does not have), the required outfits (the count
  // resolution the caller's meetsRequirements carries — #1's outfit-count
  // path) and the system/planet filters (:295-300 — the generic on-enter/
  // on-land action's trigger filters, matched against the player's current
  // location). The ship-gating rules (action.Ships(), :251-253) have no
  // counterpart (no ship granting).
  // `context` is the location world the filters match against; null when the
  // caller has no world (a filter then cannot match — the reference's Matches
  // on a null planet/system fails, LocationFilter.cpp:346, :636).
  canBeDone(
    player: {
      conditions: ConditionsStore;
      credits: number;
      meetsRequirements(required: Map<string, number>): boolean;
      planetName?: string;
      systemName?: string;
    },
    isFailed: boolean,
    triggerIsFail: boolean,
    context: LocationContext | null,
  ): boolean {
    if (isFailed && !this.runsWhenFailed && !triggerIsFail) return false;
    if (player.credits < -this.paid()) return false;
    if (this.required.size > 0 && !player.meetsRequirements(this.required)) return false;
    const planet = player.planetName || null;
    const origin = player.systemName || null;
    if (!this.systemFilter.isEmpty) {
      if (!context || !origin) return false;
      if (!this.systemFilter.setOrigin(origin).matchesSystem(origin, origin, context)) return false;
    }
    if (!this.planetFilter.isEmpty) {
      if (!context || !planet) return false;
      if (!this.planetFilter.setOrigin(origin).matchesPlanet(planet, origin, context)) return false;
    }
    return true;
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
  // The carried-but-unhonored keys warn once here — when the action fires
  // (the #3 on-trigger pattern): the mechanic is absent, the fire is visible.
  apply(
    addLogEntry: (entry: BookEntry) => void,
    addSpecialLog: (category: string, heading: string, entry: BookEntry) => void,
    store: ConditionsStore,
    onWarn?: (message: string) => void,
  ): void {
    for (const entry of this.logEntries) addLogEntry(entry);
    for (const [category, headings] of this.specialLogEntries) {
      for (const [heading, entry] of headings) addSpecialLog(category, heading, entry);
    }
    this.conditions.apply(store);
    if (this.carriedNodes.length > 0 && onWarn) {
      for (const node of this.carriedNodes)
        onWarn?.(`action key "${node.tokenOr(0)}" is not modeled in this build (line ${node.lineNumber}) — not performed`);
    }
  }
}