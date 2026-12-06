// A mission — a port of the reference's Mission (endless-sky/source/Mission.h/.cpp)
// limited to the lifecycle the intro quest line exercises: identity, the
// offer/accept/complete/fail condition sets, the deadline, the mission timers
// (MissionTimer.ts — a frame-based countdown the intro pool never carries),
// and the actions each trigger runs (the on-offer conversation, the
// on-accept/on-complete game actions).
//
// The lifecycle predicates here are the reference's, in miniature:
//   - CanOffer  (Mission.cpp:999): source == the player's planet, toOffer,
//     toFail not tested, the repeat cap (": offered" < repeat, default 1 —
//     every unique mission can only ever be taken once), not failed.
//   - CanAccept (Mission.cpp:1055): toAccept. The reference also checks
//     HasSpace (cargo bunks); cargo and bunks are not modeled
//     (docs/LIMITS.md), so space is always available here.
//   - CanComplete (Mission.cpp:1093): landed on the destination and
//     IsSatisfied — here: toComplete tests, the NPC objectives (NPC.ts —
//     every NPC HasSucceeded), the timers and the on-complete requirements.
//     Waypoints and stopovers do not exist in this model.
//   - IsFailed  (Mission.cpp:1153): toFail tests, any NPC HasFailed, or the
//     failed flag (a passed deadline sets it — CheckDeadline, Mission.cpp:956).
//
// The condition assignments each trigger makes are the reference's exact
// strings (Mission::Do, Mission.cpp:1289-1336), applied by PlayerInfo:
//   ACCEPT: ++"<name>: offered", ++"<name>: active"
//   DECLINE: ++"<name>: offered", ++"<name>: declined"
//   COMPLETE: --"<name>: active", ++"<name>: done"
//   FAIL: --"<name>: active", ++"<name>: failed"

import type { DataNode } from '../data/DataNode.ts';
import type { ConditionsStore } from './ConditionsStore.ts';
import { ConditionSet, parseConditionSet } from './ConditionSet.ts';
import { GameAction } from './GameAction.ts';
import {
  NPC,
  parseNPC,
  type NpcDoResult,
  type NpcShipEvent,
} from './NPC.ts';
import {
  MissionTimer,
  parseMissionTimer,
  type TimerActivationContext,
  type TimerActionPlayer,
} from './MissionTimer.ts';
import { Date as GameDate } from '../util/Date.ts';

// The player view the lifecycle predicates read — PlayerInfo satisfies it
// structurally. hasSpace is the reference's CanAccept space check
// (Mission.cpp:1074-1089: the mission's cargo tons fit the free cargo space,
// its passengers the free bunks); meetsRequirements is the on-complete
// action's requirement gate (MissionAction.cpp:255-292, reduced to the
// commodity requirements — outfit requirements need the inventory model).
// systemName is the player's current system (the reference's
// PlayerInfo::GetSystem) — the NPC presence gates read it; empty when the
// caller has no system (a ship with no system counts as present,
// NPC.cpp:556-559).
export interface MissionPlayer {
  conditions: ConditionsStore;
  hasSpace(mission: Mission): boolean;
  meetsRequirements(required: Map<string, number>): boolean;
  systemName?: string;
}

export class Mission {
  // The mission's trueName (e.g. "Intro [0]") — also used as the condition
  // prefix for "offered"/"active"/"declined"/"done"/"failed" tracking.
  name = '';
  displayName = '';
  description = '';
  // Where the mission is offered. The reference's full location enum
  // (spaceport, landing, shipyard, outfitter, job board, boarding, assisting,
  // entering, transition — Mission.cpp:240-264); this model offers every
  // location from the planet menu, so the key is carried but not routed on.
  location = 'spaceport';
  landing = false;
  passengers = 0;
  // The mission cargo (`cargo <name> <size>`): what the "<commodity>"/"<cargo>"
  // substitutions fill from. The cargo itself is not modeled (docs/LIMITS.md).
  cargoName = '';
  cargoSize = 0;
  source = '';
  destination = '';
  // The destination name exactly as the file defines it (the reference's
  // template Mission::destination, Mission.cpp:298-302) — `destination` is the
  // effective value, which the offer step may re-resolve (see
  // resolveDestinationFallback). Empty when the mission carries no
  // `destination` key.
  rawDestination = '';
  // The displayed payment (`apparent payment`); the real payment is the
  // on-complete action's `payment` (Mission.cpp:932-935, MissionAction.cpp:374).
  paymentApparent = 0;
  // Offer contention (Mission.cpp:230-237): priority missions squeeze out
  // non-priority ones; offer precedence orders the rest.
  priority = false;
  nonBlocking = false;
  minor = false;
  offerPrecedence = 0;
  // Hidden from the mission list (Mission.cpp:228-229).
  invisible = false;
  autosave = false;
  // The "you'll need <capacity>" message shown when the mission can be
  // offered but not accepted (Mission.cpp:178-179, BlockedMessage :1186).
  blocked = '';
  // How many times the mission may be offered: 1 (the default — unique),
  // n, or 0 for unlimited (`repeat` bare, Mission.cpp:265-266).
  repeatCount = 1;
  toOffer: ConditionSet;
  toAccept: ConditionSet;
  toComplete: ConditionSet;
  toFail: ConditionSet;
  hasToFail = false;
  hasToComplete = false;
  // Unconditional substitutions (e.g. "<trade>" → "stock up on medical goods").
  substitutions = new Map<string, string>();
  // The conversation the mission offers — by name (a stock conversation) or
  // inline in the mission node (MissionAction.cpp:94-97).
  onOfferConversation: string | null = null;
  onOfferConversationNode: DataNode | null = null;
  // The on-complete conversation, same two forms.
  onCompleteConversation: string | null = null;
  onCompleteConversationNode: DataNode | null = null;
  // The on-visit dialog, in the reference's two DialogSettings line forms
  // (DialogSettings.cpp:132-136 — text or phrase): inline text, or the name
  // of a phrase. The phrase form is rendered through the registry when the
  // mission is visited (PlayerInfo.checkLanded fires the visit event; the
  // app layer resolves the phrase name and shows it — a name the loaded
  // phrase files do not define is warned there, not here: the parse only
  // carries the key).
  onVisitText: string | null = null;
  onVisitPhrase: string | null = null;
  // The actions each trigger runs.
  onAccept: GameAction;
  onComplete: GameAction;
  onDecline: GameAction | null = null;
  onAbort: GameAction | null = null;
  onFail: GameAction | null = null;
  // The mission's timers (`timer <frames> [randomFrames]`, Mission.cpp:
  // 348-349 → MissionTimer) — frame-based state-gated countdowns, stepped
  // once per flight step while the mission is active (Mission::StepTimers,
  // Mission.cpp:1402-1406). Independent of the deadline below: the deadline
  // is date-based, the timer is a frame countdown.
  timers: MissionTimer[] = [];
  // The mission's NPC blocks (`npc` keys, Mission.cpp:346-347 → NPC.ts):
  // the escort convoys to keep alive and the adversary spawners of the
  // intro line. Their gates fold into isSatisfiedNow / isFailedNow (the
  // reference's IsSatisfied / IsFailed, Mission.cpp:1123-1125 / 1158-1160).
  npcs: NPC[] = [];
  // The substitutions the NPC instantiation fills (Mission.cpp:1697-1707):
  // "<npc>" — the last NPC block's first ship's given name — and
  // "<npc model>" (NPC.cpp:704-708). The visit/complete text layers read
  // them (Game.missionText, ConversationScreen.missionSubstitutions).
  npcSubs = new Map<string, string>();
  // The deadline: a fixed date (`deadline <day> <month> <year>`, resolved at
  // parse) or a relative one (`deadline [base] [multiplier]`, resolved when
  // the mission is instantiated — the reference resolves it at Instantiate
  // from the player's date plus multiplier × jumps, Mission.cpp:1639-1640).
  deadline: GameDate | null = null;
  deadlineBase = 0;
  deadlineMultiplier = 0;
  // The failed flag (Mission.h:253): set by a passed deadline (CheckDeadline)
  // or a fail action; the ": failed" condition is written when the mission is
  // next processed (PlayerInfo.failMission).
  failed = false;
  // The completed flag — set by PlayerInfo.completeMission.
  completed = false;

  constructor(conditions: ConditionsStore) {
    this.toOffer = emptyConditionSet(conditions);
    this.toAccept = emptyConditionSet(conditions);
    this.toComplete = emptyConditionSet(conditions);
    this.toFail = emptyConditionSet(conditions);
    this.onAccept = new GameAction(conditions);
    this.onComplete = new GameAction(conditions);
  }

  get title(): string {
    return this.displayName || this.name;
  }

  // Whether the mission may be offered at the given planet right now — the
  // reference's CanOffer (Mission.cpp:999), minus the in-flight locations.
  canOfferAt(planet: string, player: { conditions: ConditionsStore }): boolean {
    if (this.failed) return false;
    if (this.source && this.source !== planet) return false;
    if (!this.toOffer.test()) return false;
    if (this.hasToFail && this.toFail.test()) return false;
    // The repeat cap: ": offered" counts the offers that ended in accept or
    // decline (Mission.cpp:1319-1330), so a unique mission (repeat 1, the
    // default) is offered at most once per pilot — ever.
    if (this.repeatCount > 0 && player.conditions.get(`${this.name}: offered`) >= this.repeatCount) return false;
    return true;
  }

  // Whether the player may accept the mission right now — the reference's
  // CanAccept (Mission.cpp:1055): toAccept and HasSpace (the cargo tons and
  // passenger bunks the mission reserves must fit the fleet's free space,
  // :1074-1089). A mission that passes its conditions but not the space check
  // is the blocked pick — its blocked message carries the "<capacity>" text.
  canAccept(player: MissionPlayer): boolean {
    return this.toAccept.test() && player.hasSpace(this);
  }

  // Whether the mission is complete when landed on the given planet — the
  // reference's CanComplete (Mission.cpp:1093) + IsSatisfied (:1105-1149),
  // minus waypoints/stopovers (which this model does not have): the
  // destination, the to-complete conditions, the NPC objectives, the
  // non-optional timers and the on-complete action's requirements (Intro
  // [2.1 Interceptor]'s five tons of silicon).
  canCompleteAt(planet: string, player: MissionPlayer): boolean {
    if (this.failed) return false;
    if (this.destination && this.destination !== planet) return false;
    return this.isSatisfiedNow(player);
  }

  // The reference's Instantiate destination fallback (Mission.cpp:1570-1578):
  // "If no destination is specified, it is the same as the source planet. Also
  // use the source planet if the given destination is not a valid planet." A
  // destination that is not a valid planet is replaced by the player's planet
  // at instantiate (offer) time; when the player stands on no planet the
  // mission fails and is never offered (:1574-1577). Validity is
  // Planet::IsValid (Planet.cpp:441-445): the planet carries a spec
  // (isDefined, set at Planet.cpp:65) and is bound to a system (System.cpp:
  // 1202-1204 binds every named object at any depth to its planet).
  //
  // This build's reduction of "valid": a planet the build can land on, which
  // needs both halves of the reference's rule here — a spec in map planets.txt
  // and a top-level named object in map systems.txt (the landing targets and
  // the mission markers' planet-to-system index use exactly these two facts).
  // A destination naming an undefined planet, or a nested moon (the intro
  // pool's Norn and Ingot: both defined in the reference, where moons are
  // landable, but scenery in this build — System.ts:46-48), would otherwise
  // be a dead-end mission the reference never produces, so the fallback
  // applies: the destination takes the offering planet. The reference
  // re-instantiates at every landing (PlayerInfo.cpp:4862), so the check keys
  // on the RAW parsed name: a deferred-then-re-offered mission re-resolves at
  // the new planet. A mission with no destination key keeps this model's
  // milestone-1 semantics (canCompleteAt completes it anywhere its conditions
  // pass); the pool's only destination-less missions are the shipyard
  // invalid-start guards. Returns true when the destination was replaced.
  resolveDestinationFallback(planet: string, isLandable: (name: string) => boolean): boolean {
    // The template name: the parsed one; a hand-built mission carries its
    // template in `destination` itself.
    const template = this.rawDestination || this.destination;
    if (!template || isLandable(template)) return false;
    if (this.destination === planet) return false;
    this.destination = planet;
    return true;
  }

  // Whether the mission has failed — the reference's IsFailed
  // (Mission.cpp:1153-1165): the failed flag, the to-fail conditions, or
  // ANY NPC having failed (:1158-1160 — the loop returns true on the first;
  // a `save` convoy ship destroyed is the intro line's case).
  isFailedNow(player: { conditions: ConditionsStore }): boolean {
    if (this.failed) return true;
    if (this.hasToFail && this.toFail.test()) return true;
    for (const npc of this.npcs)
      if (npc.hasFailed()) return true;
    return false;
  }

  // The offerable-but-unacceptable message, with the reference's "<conditions>"
  // substitution filled from toAccept (Mission.cpp:1216: "meet" / "do not
  // meet" — the space check does not feed it: a mission blocked by capacity
  // meets its conditions). The caller fills "<capacity>" from
  // PlayerInfo.capacityText (BlockedMessage, Mission.cpp:1186-1236) and layers
  // the mission's other substitutions.
  blockedText(player: { conditions: ConditionsStore }): string {
    if (!this.blocked) return '';
    return this.blocked.replace('<conditions>', this.toAccept.test() ? 'meet' : 'do not meet');
  }

  // Whether this mission's deadline is relative and not yet resolved — the
  // caller resolves it (PlayerInfo.acceptMission / the offer step) once the
  // jump count from source to destination is known.
  needsDeadlineResolution(): boolean {
    return this.deadline === null && (this.deadlineBase !== 0 || this.deadlineMultiplier !== 0);
  }

  // Resolve a relative deadline: today + base + multiplier × jumps
  // (Mission.cpp:1639-1640). A no-op when the deadline is fixed, already
  // resolved, or the inputs are missing.
  resolveRelativeDeadline(today: GameDate | null, jumps: number | null): void {
    if (this.deadline || !today || jumps === null) return;
    if (this.deadlineBase === 0 && this.deadlineMultiplier === 0) return;
    const resolved = new GameDate(today.day, today.month, today.year);
    resolved.advance(this.deadlineBase + this.deadlineMultiplier * jumps);
    this.deadline = resolved;
  }

  // Whether the resolved deadline is before the given date — the reference's
  // CheckDeadline (Mission.cpp:956): marks the mission failed, once.
  checkDeadlinePassed(today: GameDate | null): boolean {
    if (this.failed || !this.deadline || !today) return false;
    if (this.deadline.daysSinceEpoch() < today.daysSinceEpoch()) {
      this.failed = true;
      return true;
    }
    return false;
  }

  // Whether the mission's completion is satisfiable right now — the
  // reference's IsSatisfied (Mission.cpp:1105-1149) minus the waypoints and
  // stopovers this model does not have: the to-complete conditions, the NPC
  // objectives (:1123-1125 — every NPC HasSucceeded; an unspawned NPC has
  // succeeded, NPC.cpp:522-527), the non-optional timers (:1126-1129 —
  // every non-optional timer must be complete; an optional timer gates
  // nothing) and the on-complete action's requirements. The mission panel
  // dims the entries this returns false for, and the star map colours their
  // pointers (MapPanel.cpp:1713-1760: the active vs blocked mission colors).
  isSatisfiedNow(player: MissionPlayer): boolean {
    if (!this.toComplete.test()) return false;
    // NPCs which must be accompanied or evaded must be present (or not),
    // and any needed scans, boarding, or assisting must also be completed
    // (Mission.cpp:1122-1125).
    for (const npc of this.npcs)
      if (!npc.hasSucceeded(player.systemName ?? '')) return false;
    // All non-optional timers must be complete (Mission.cpp:1126-1129).
    for (const timer of this.timers)
      if (timer.gatesCompletion() && !timer.complete) return false;
    return player.meetsRequirements(this.onComplete.required);
  }

  // Advance the mission's timers one engine step — the reference's
  // Mission::StepTimers (Mission.cpp:1402-1406), called per active mission
  // by PlayerInfo::StepMissionTimers (PlayerInfo.cpp:4989-4993) once per UI
  // frame while the flight panel is active and the engine unpaused
  // (MainPanel.cpp:129-130). The flight state the requirements read arrives
  // as ctx (built by FlightScreen.stepMissionTimers); the player applies
  // fired actions.
  stepTimers(ctx: TimerActivationContext, player: TimerActionPlayer): void {
    for (const timer of this.timers)
      timer.step(ctx, player);
  }

  // Instantiate the mission's timers — the reference's Mission::Instantiate
  // (Mission.cpp:1713-1715): each timer is replaced by its instantiated
  // copy, which rolls the random wait-time variance (MissionTimer.cpp:
  // 239-242). The reference instantiates at offer time (CreateMissions);
  // this model has no template/instance split for missions — the pool
  // object is the accepted mission — so the roll happens at accept
  // (PlayerInfo.acceptMission), the moment the mission becomes the player's.
  instantiateTimers(rand: () => number = Math.random): void {
    this.timers = this.timers.map(timer => timer.instantiate(rand));
  }

  // The reference's Mission::UpdateNPCs (Mission.cpp:1393-1397): every NPC
  // re-evaluates its spawning conditions. The reference calls it on landing
  // (PlayerInfo.cpp:1819-1821), on every flight frame (Engine.cpp:284-285)
  // and after an on-enter action (Mission.cpp:1476); this build calls it at
  // takeoff, at landing and at flight-view spawn (PlayerInfo).
  updateNPCs(): void {
    for (const npc of this.npcs) npc.updateSpawning();
  }

  // Route one ship event into the mission's NPCs — the reference's
  // Mission::Do event routing (Mission.cpp:1479-1487): each NPC checks
  // whether the event's target is its ship. The DESTROY/JUMP tracked-system
  // recalculation (:1485-1487) is for the "tracked" personality, which no
  // intro block carries (RecalculateTrackedSystems, Mission.cpp:848-866).
  doShipEvent(event: NpcShipEvent, playerSystem: string): NpcDoResult {
    for (const npc of this.npcs) {
      const result = npc.do(event, playerSystem);
      if (result.handled) return result;
    }
    return { handled: false, failedNow: false, succeededNow: false };
  }

  // Instantiate the mission's NPCs — the reference's Mission::Instantiate
  // NPC loop (Mission.cpp:1697-1707): each block picks its home system
  // (NPC::Instantiate, NPC.cpp:653-658 — the block's `system`, else the
  // destination for `system destination`, else the origin) and fills the
  // shared substitution map, so the last block with ships wins "<npc>".
  // The reference instantiates at offer time; this build has no
  // template/instance split (see instantiateTimers), so it runs at accept —
  // offer and accept share one planet visit, so the origin system is the
  // same. The fleet-to-ship conversion and the dialog/conversation
  // substitution expansion (NPC.cpp:683-712) are not modeled (NPC.ts
  // header).
  instantiateNPCs(originSystem: string, destinationSystem = ''): void {
    for (const npc of this.npcs) {
      npc.homeSystem = npc.pickSystem(originSystem, destinationSystem);
      npc.fillSubstitutions(this.npcSubs);
    }
  }

  // Whether the mission may be offered right now at the player's planet —
  // the milestone-1 shape (toOffer + toAccept), kept for the tests that
  // predate the location-aware predicates.
  isOfferable(): boolean {
    return this.toOffer.test() && this.toAccept.test();
  }
}

// The "no condition restriction" set (an AND with no children evaluates as
// true), like the reference's default ConditionSet.
function emptyConditionSet(conditions: ConditionsStore): ConditionSet {
  const set = new ConditionSet(conditions);
  set.operator = 'AND';
  set.children = [];
  return set;
}

// Parse a `mission "<name>"` node. The keys covered are the ones the intro
// missions file uses plus the grammar's core (Mission.cpp:146-421); the keys
// this model does not carry (npc, waypoint, stopover, clearance, ...)
// warn through onWarn — the audit's drift detector.
export function parseMission(node: DataNode, conditions: ConditionsStore, onWarn?: (message: string) => void): Mission {
  const mission = new Mission(conditions);
  mission.name = node.getSize() >= 2 ? node.token(1) : 'Unidentified Mission';

  for (const child of node.children) {
    const key = child.tokenOr(0);
    const hasValue = child.getSize() >= 2;

    if (key === 'name' && hasValue) {
      mission.displayName = child.token(1);
    } else if (key === 'description' && hasValue) {
      mission.description = child.token(1);
    } else if (key === 'landing') {
      mission.landing = true;
      mission.location = 'landing';
    } else if (key === 'shipyard') {
      mission.location = 'shipyard';
    } else if (key === 'job') {
      // `job` and `job board` both land here (the second token is `board`).
      mission.location = 'job';
    } else if (key === 'invisible') {
      mission.invisible = true;
    } else if (key === 'priority') {
      mission.priority = true;
    } else if (key === 'non-blocking') {
      mission.nonBlocking = true;
    } else if (key === 'minor') {
      mission.minor = true;
    } else if (key === 'offer' && hasValue && child.token(1) === 'precedence' && child.getSize() >= 3) {
      mission.offerPrecedence = child.value(2);
    } else if (key === 'autosave') {
      mission.autosave = true;
    } else if (key === 'blocked' && hasValue) {
      mission.blocked = child.token(1);
    } else if (key === 'passengers' && hasValue) {
      mission.passengers = child.value(1);
    } else if (key === 'cargo' && child.getSize() >= 3) {
      mission.cargoName = child.token(1);
      mission.cargoSize = child.value(2);
    } else if (key === 'apparent' && child.tokenOr(1) === 'payment' && child.getSize() >= 3) {
      mission.paymentApparent = child.value(2);
    } else if (key === 'repeat') {
      // `repeat` bare: unlimited (0). `repeat n`: offered while < n (:265).
      mission.repeatCount = child.getSize() >= 2 ? child.value(1) : 0;
    } else if (key === 'source' && hasValue) {
      mission.source = child.token(1);
    } else if (key === 'destination' && hasValue) {
      mission.destination = child.token(1);
      // The template name the fallback keys on (Mission.cpp:298-302 resolves
      // the name against the planet table; the offer step may re-resolve the
      // effective destination — resolveDestinationFallback).
      mission.rawDestination = child.token(1);
    } else if (key === 'deadline') {
      // Fixed: `deadline <day> <month> <year>` (Mission.cpp:180-181).
      // Relative: base/multiplier accumulators (:182-190) — a bare `deadline`
      // is multiplier += 2.
      if (child.getSize() >= 4) {
        mission.deadline = new GameDate(child.value(1), child.value(2), child.value(3));
      } else if (child.getSize() === 1) {
        mission.deadlineMultiplier += 2;
      } else if (child.getSize() >= 2) {
        mission.deadlineBase += child.value(1);
      }
      if (child.getSize() >= 3) mission.deadlineMultiplier += child.value(2);
    } else if (key === 'to' && hasValue && child.token(1) === 'offer') {
      mission.toOffer = parseConditionSet(child, conditions, onWarn);
    } else if (key === 'to' && hasValue && child.token(1) === 'accept') {
      mission.toAccept = parseConditionSet(child, conditions, onWarn);
    } else if (key === 'to' && hasValue && child.token(1) === 'complete') {
      mission.toComplete = parseConditionSet(child, conditions, onWarn);
      mission.hasToComplete = true;
    } else if (key === 'to' && hasValue && child.token(1) === 'fail') {
      mission.toFail = parseConditionSet(child, conditions, onWarn);
      mission.hasToFail = true;
    } else if (key === 'substitutions' && child.hasChildren()) {
      for (const grand of child.children) {
        if (grand.getSize() >= 2) mission.substitutions.set(grand.token(0), grand.token(1));
        else if (grand.getSize() >= 1) onWarn?.(`mission "${mission.name}": substitution "${grand.token(0)}" has no replacement`);
      }
    } else if (key === 'timer' && hasValue) {
      // The mission timer (Mission.cpp:348-349) — the frame-based countdown
      // with its activation requirements and trigger actions.
      const timer = parseMissionTimer(child, conditions, onWarn);
      if (timer) mission.timers.push(timer);
    } else if (key === 'npc') {
      // The npc block (Mission.cpp:346-347) — the mission's ship group with
      // its success/failure objectives (NPC.ts). The warnings carry the
      // mission's name, the way the reference's PrintTrace carries the node
      // path.
      const npc = parseNPC(child, conditions, (m) => onWarn?.(`mission "${mission.name}": ${m}`));
      mission.npcs.push(npc);
    } else if (key === 'on' && hasValue && child.token(1) === 'offer') {
      for (const grand of child.children) {
        if (grand.tokenOr(0) !== 'conversation') continue;
        if (grand.getSize() >= 2) mission.onOfferConversation = grand.token(1);
        else if (grand.hasChildren()) mission.onOfferConversationNode = grand;
      }
    } else if (key === 'on' && hasValue && child.token(1) === 'accept') {
      mission.onAccept = GameAction.parse(child, conditions, onWarn);
    } else if (key === 'on' && hasValue && child.token(1) === 'decline') {
      mission.onDecline = GameAction.parse(child, conditions, onWarn);
    } else if (key === 'on' && hasValue && child.token(1) === 'abort') {
      mission.onAbort = GameAction.parse(child, conditions, onWarn);
    } else if (key === 'on' && hasValue && child.token(1) === 'fail') {
      mission.onFail = GameAction.parse(child, conditions, onWarn);
    } else if (key === 'on' && hasValue && child.token(1) === 'complete') {
      mission.onComplete = GameAction.parse(child, conditions, onWarn);
      for (const grand of child.children) {
        if (grand.tokenOr(0) !== 'conversation') continue;
        if (grand.getSize() >= 2) mission.onCompleteConversation = grand.token(1);
        else if (grand.hasChildren()) mission.onCompleteConversationNode = grand;
      }
    } else if (key === 'on' && hasValue && child.token(1) === 'visit') {
      for (const grand of child.children) {
        if (grand.tokenOr(0) !== 'dialog') continue;
        if (grand.tokenOr(1) === 'phrase' && grand.getSize() >= 3) {
          // The phrase form (MissionAction.cpp:92-93 dialog): carried by
          // name; the display path resolves it through the phrase registry.
          mission.onVisitPhrase = grand.token(2);
        } else if (grand.getSize() >= 2) {
          mission.onVisitText = grand.tokens.slice(1).join('\n\t');
        }
      }
    } else {
      // Unrecognized keys warn instead of dropping silently — waypoint,
      // stopover, clearance and the rest are Milestone 3+, and a pin
      // bump adding mission keys should show up here (the audit's drift
      // detector).
      const extra = child.getSize() >= 2 ? ` "${child.tokenOr(1)}"` : '';
      onWarn?.(`mission "${mission.name}": unrecognized key "${key}"${extra}`);
    }
  }

  if (mission.displayName.length === 0) mission.displayName = mission.name;
  return mission;
}