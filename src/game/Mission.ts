// A mission — a port of the reference's Mission (endless-sky/source/Mission.h/.cpp)
// limited to the lifecycle the intro quest line exercises: identity, the
// offer/accept/complete/fail condition sets, the deadline, the mission timers
// (MissionTimer.ts — a frame-based countdown the intro pool never carries),
// and the actions each trigger runs (the on-offer conversation, the
// on-accept/on-complete game actions, the waypoint/stopover/enter/land
// triggers).
//
// The job-board mechanics the gap-#6 port adds: the random passenger/cargo
// counts (Mission.cpp:1608-1626 — instantiateRandom), the payload the
// payment scales by (:1636 — payload()), the instantiated payment
// (GameAction.instantiatePayment) and the displayed payment (:932-935 —
// displayedPayment()). The `job` location itself routes through the
// availableJobs lifecycle (PlayerInfo.createJobs), not the offer pick.
//
// The lifecycle predicates here are the reference's, in miniature:
//   - CanOffer  (Mission.cpp:999): source == the player's planet, toOffer,
//     toFail not tested, the repeat cap (": offered" < repeat, default 1 —
//     every unique mission can only ever be taken once), not failed.
//   - CanAccept (Mission.cpp:1055): toAccept. The reference also checks
//     HasSpace (cargo bunks); cargo and bunks are not modeled
//     (docs/LIMITS.md), so space is always available here.
//   - CanComplete (Mission.cpp:1093): landed on the destination and
//     IsSatisfied — here: the waypoints/stopovers emptiness gate
//     (:1109-1110), toComplete tests, the NPC objectives (NPC.ts — every
//     NPC HasSucceeded), the timers and the on-complete requirements.
//   - IsFailed  (Mission.cpp:1153): toFail tests, any NPC HasFailed, or the
//     failed flag (a passed deadline sets it — CheckDeadline, Mission.cpp:956).
//
// The condition assignments each trigger makes are the reference's exact
// strings (Mission::Do, Mission.cpp:1289-1336), applied by PlayerInfo:
//   ACCEPT: ++"<name>: offered", ++"<name>: active"
//   DECLINE: ++"<name>: offered", ++"<name>: declined"
//   COMPLETE: --"<name>: active", ++"<name>: done"
//   FAIL: --"<name>: active", ++"<name>: failed"

import { DataNode } from '../data/DataNode.ts';
import type { ConditionsStore } from './ConditionsStore.ts';
import { ConditionSet, parseConditionSet } from './ConditionSet.ts';
import { GameAction } from './GameAction.ts';
import {
  NPC,
  parseNPC,
  SHIP_EVENT,
  type NpcDoResult,
  type NpcShipEvent,
} from './NPC.ts';
import {
  MissionTimer,
  parseMissionTimer,
  type TimerActivationContext,
  type TimerActionPlayer,
} from './MissionTimer.ts';
import { polya, randomInt } from './Random.ts';
import { Date as GameDate } from '../util/Date.ts';

// The player view the lifecycle predicates read — PlayerInfo satisfies it
// structurally. hasSpace is the reference's CanAccept space check
// (Mission.cpp:1074-1089: the mission's cargo tons fit the free cargo space,
// its passengers the free bunks); meetsRequirements is the on-complete
// action's requirement gate (MissionAction.cpp:255-292 — the outfit-count
// resolution: flagship installed + pooled cargo for a positive count, every
// ship and hold for a count of 0).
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
  // The `passengers N L P` forms (Mission.cpp:213-219): N the base, L the
  // upper limit, P the Polya probability. The reference instantiates the
  // random count at offer time (Instantiate, Mission.cpp:1618-1626); this
  // model rolls it at the mission's instantiate moment (createJobs for the
  // job list, accept for the accepted line) from the parsed base — the
  // basePassengers/baseCargoSize fields below — so a re-instantiation at the
  // next landing rolls fresh instead of compounding.
  basePassengers = 0;
  passengerLimit = 0;
  passengerProb = 0;
  // The mission cargo (`cargo <name> <size> [limit] [prob]`, Mission.cpp:
  // 195-201): what the "<commodity>"/"<cargo>" substitutions fill from. The
  // cargo itself is not modeled (docs/LIMITS.md) — a `cargo random` name is
  // carried as-is; the reference's PickCommodity resolution needs the
  // commodity model (coverage #1).
  cargoName = '';
  cargoSize = 0;
  baseCargoSize = 0;
  cargoLimit = 0;
  cargoProb = 0;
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
  // Systems the mission requires the player to ENTER (Mission.h:286-292):
  // the flagship's hyperspace arrival clears a waypoint — the JUMP event
  // (Engine.cpp:491-495 → Mission.cpp:1463-1471). The `visited` form
  // (Mission.cpp:322-323) starts a system in visitedWaypoints. The
  // reference's sets iterate in pointer order; ours keep insertion order —
  // the <waypoints> list (fillTextSubstitutions) reads them.
  waypoints = new Set<string>();
  visitedWaypoints = new Set<string>();
  // Planets the mission requires the player to LAND ON (Mission.h:289-291) —
  // the landing step clears one (Do(STOPOVER), Mission.cpp:1264-1282). A
  // stopover may name a planet without a spaceport (Mission.cpp:1552-1556).
  stopovers = new Set<string>();
  visitedStopovers = new Set<string>();
  // Systems the mission highlights without requiring a visit (Mission.h:
  // 293-296 — "systems that don't need to be visited, but which the mission
  // still wants to highlight"): markedSystems draws a waypoint-colored
  // pointer (MapPanel.cpp:1773-1774); unmarkedSystems records what was
  // unmarked (the mission panel's "already visited" ring, MissionPanel.cpp:
  // 740). They gate NOTHING — Delve Intro [2.1]'s Procyon hint is the
  // intro line's case.
  markedSystems = new Set<string>();
  unmarkedSystems = new Set<string>();
  // Systems tracked because a "tracked" personality NPC is in them (Mission.h:
  // 297-299; the Personality token, Personality.cpp:106). hasTrackedNpcs
  // latches off when every tracked ship is gone (RecalculateTrackedSystems,
  // Mission.cpp:862-865).
  hasTrackedNpcs = false;
  trackedSystems = new Set<string>();
  // The "on enter" / "on land" actions (Mission.h:311-317): a specific
  // system/planet, or generic — the generic form's `system`/`planet`
  // LocationFilter children are not modeled (the parse warns). Each action
  // fires ONCE per mission — the didEnter/didLand sets (Mission.h:318-320;
  // Mission::Enter/Land, Mission.cpp:1848-1892).
  onEnter = new Map<string, GameAction>();
  genericOnEnter: GameAction[] = [];
  onLand = new Map<string, GameAction>();
  genericOnLand: GameAction[] = [];
  didEnter = new Set<GameAction>();
  didLand = new Set<GameAction>();
  // The `on waypoint` / `on stopover` actions — the reference's WAYPOINT /
  // STOPOVER triggers (Mission.cpp:385-386). They fire when the mission's
  // LAST waypoint is entered / LAST stopover is landed (Do, Mission.cpp:
  // 1281-1287); the triggers write no conditions.
  onWaypoint: GameAction | null = null;
  onStopover: GameAction | null = null;
  // The Instantiate-time text substitutions the waypoint/stopover/mark sets
  // fill (Mission.cpp:1672-1690 — <waypoints>/<stopovers>/<planet stopovers>/
  // <marks>): the reference bakes them into the display text at Instantiate;
  // this model captures them at accept (its Instantiate moment) — see
  // fillTextSubstitutions — and Game.missionText layers them.
  textSubs = new Map<string, string>();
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
  // The mission's estimated jump count — the reference's CalculateJumps
  // result (Mission.cpp:1634, 1796-1842), computed at Instantiate and read
  // by the job list's SPEED sort rung (PlayerInfo.cpp:2462-2480). The
  // reference computes it over its full DistanceMap; this build computes it
  // over the charted route at the same async moment the deadline resolves
  // (Game.resolveMissionDeadline), and the job list's sort re-runs once it
  // lands. Null until computed.
  expectedJumps: number | null = null;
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
  // reference's CanComplete (Mission.cpp:1093) + IsSatisfied (:1105-1149):
  // the destination, the waypoints/stopovers emptiness gate (:1109-1110 —
  // every waypoint entered and every stopover landed first), the to-complete
  // conditions, the NPC objectives, the non-optional timers and the
  // on-complete action's requirements (Intro [2.1 Interceptor]'s five tons
  // of silicon).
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
  // reference's IsSatisfied (Mission.cpp:1105-1149): the waypoints and
  // stopovers emptiness gate (:1109-1110 — a mission with any remaining is
  // NOT satisfied, whatever else passes), the to-complete conditions, the
  // NPC objectives (:1123-1125 — every NPC HasSucceeded; an unspawned NPC
  // has succeeded, NPC.cpp:522-527), the non-optional timers (:1126-1129 —
  // every non-optional timer must be complete; an optional timer gates
  // nothing) and the on-complete action's requirements. The mission panel
  // dims the entries this returns false for, and the star map colours their
  // pointers (MapPanel.cpp:1713-1760: the active vs blocked mission colors).
  isSatisfiedNow(player: MissionPlayer): boolean {
    if (this.waypoints.size > 0 || this.stopovers.size > 0) return false;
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

  // Instantiate the mission's random cargo and passenger counts — the
  // reference's Mission::Instantiate rolls (Mission.cpp:1608-1626): a
  // probability turns the limit into a Random::Polya count added to the base
  // (Polya: the failures before `limit` successes at probability p,
  // Random.ts), no probability but a larger limit a uniform pick in
  // [base, limit]. The rolls recompute from the parsed base (basePassengers/
  // baseCargoSize) every call, so the per-landing re-instantiation of the
  // job list rolls fresh counts instead of compounding the previous visit's
  // roll. A `cargo random` name is not resolved to a commodity here — that
  // needs the commodity model (coverage #1).
  instantiateRandom(rand: () => number = Math.random): void {
    if (this.baseCargoSize || this.cargoLimit) {
      if (this.cargoProb)
        this.cargoSize = polya(rand, this.cargoLimit, this.cargoProb) + this.baseCargoSize;
      else if (this.cargoLimit > this.baseCargoSize)
        this.cargoSize = this.baseCargoSize + randomInt(rand, this.cargoLimit - this.baseCargoSize + 1);
      else
        this.cargoSize = this.baseCargoSize;
    }
    if (this.basePassengers || this.passengerLimit) {
      if (this.passengerProb)
        this.passengers = polya(rand, this.passengerLimit, this.passengerProb) + this.basePassengers;
      else if (this.passengerLimit > this.basePassengers)
        this.passengers = this.basePassengers + randomInt(rand, this.passengerLimit - this.basePassengers + 1);
      else
        this.passengers = this.basePassengers;
    }
  }

  // The mission's payload — cargoSize + 10 × passengers (Mission.cpp:1636),
  // the weight the payment formula scales by (GameAction.cpp:547).
  payload(): number {
    return this.cargoSize + 10 * this.passengers;
  }

  // The payment the job list displays — the reference's DisplayedPayment
  // (Mission.cpp:932-935): the apparent payment when the mission carries
  // one, else the on-complete action's instantiated payment.
  displayedPayment(): number {
    return this.paymentApparent !== 0 ? this.paymentApparent : this.onComplete.paid();
  }

  // Instantiate every action's payment — the reference's GameAction::
  // Instantiate loop at Mission::Instantiate (Mission.cpp:1717-1731: every
  // trigger's action, the on-enter/on-land actions and the timer actions
  // receive jumps and payload). Idempotent: each action recomputes from its
  // parsed sums (GameAction.instantiatePayment).
  instantiatePayments(jumps: number, payload: number): void {
    const actions: GameAction[] = [this.onAccept, this.onComplete];
    for (const action of [this.onDecline, this.onAbort, this.onFail, this.onWaypoint, this.onStopover])
      if (action) actions.push(action);
    actions.push(...this.genericOnEnter, ...this.genericOnLand);
    for (const action of this.onEnter.values()) actions.push(action);
    for (const action of this.onLand.values()) actions.push(action);
    for (const timer of this.timers) {
      if (timer.onTimeup) actions.push(timer.onTimeup);
      if (timer.onDeactivation) actions.push(timer.onDeactivation);
    }
    for (const action of actions) action.instantiatePayment(jumps, payload);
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
  // whether the event's target is its ship; a DESTROY or JUMP event for
  // one of them recalculates the tracked systems (the "tracked"
  // personality — no intro block carries it).
  doShipEvent(event: NpcShipEvent, playerSystem: string): NpcDoResult {
    for (const npc of this.npcs) {
      const result = npc.do(event, playerSystem);
      if (!result.handled) continue;
      if (event.type & (SHIP_EVENT.JUMP | SHIP_EVENT.DESTROY))
        this.recalculateTrackedSystems();
      return result;
    }
    return { handled: false, failedNow: false, succeededNow: false };
  }

  // --- waypoints, stopovers, marks, tracked systems ------------------------

  // Take a waypoint on entering its system — the reference's JUMP-event
  // clear (Mission.cpp:1465-1471): erase the system from waypoints and
  // insert into visitedWaypoints. Returns whether the system was a
  // waypoint; the caller gates the `on waypoint` action on the set having
  // emptied (Do(WAYPOINT), Mission.cpp:1286-1287).
  takeWaypoint(system: string): boolean {
    if (!this.waypoints.delete(system)) return false;
    this.visitedWaypoints.add(system);
    return true;
  }

  // The reference's Mission::Mark / Mission::Unmark (Mission.cpp:870-886),
  // driven by the mark/unmark GameAction keys (GameAction.cpp:226-235,
  // applied in GameAction.applyMarks). Mark inserts and erases from
  // unmarked; Unmark records the system in unmarkedSystems only when it
  // was actually marked.
  mark(systems: Iterable<string>): void {
    for (const system of systems) {
      this.markedSystems.add(system);
      this.unmarkedSystems.delete(system);
    }
  }

  unmark(systems: Iterable<string>): void {
    for (const system of systems)
      if (this.markedSystems.delete(system)) this.unmarkedSystems.add(system);
  }

  // The reference's Mission::RecalculateTrackedSystems (Mission.cpp:848-
  // 866): every tracked NPC's live ships report their system; when every
  // tracked ship is gone (destroyed or unplaced), the tracking latches
  // off. The reference calls it on load (PlayerInfo.cpp:548-550), at
  // accept (CacheMissionInformation, :2273-2275) and on a DESTROY/JUMP
  // event targeting one of the mission's NPCs (Mission.cpp:1479-1486) —
  // this build calls it at accept and at those events; a restored mission
  // re-parses fresh (the save carries no NPC runtime state — #3's
  // reduction), so the load-time recalculation has nothing to read.
  //
  // A ship's system here is set at instantiate (homeSystem — NPC.cpp:674-
  // 693) and at flight-view spawn; the reference's tracked NPCs MOVE with
  // AI routing, and their JUMP events drive the recalculation — no intro
  // block carries the token, so the movement rides on coverage (#8).
  recalculateTrackedSystems(): void {
    if (!this.hasTrackedNpcs) return;
    this.trackedSystems = new Set();
    for (const npc of this.npcs) {
      if (!npc.hasPersonality('tracked')) continue;
      for (const ship of npc.ships) {
        if (ship.destroyed || !ship.system) continue;
        this.trackedSystems.add(ship.system);
      }
    }
    if (this.trackedSystems.size === 0) this.hasTrackedNpcs = false;
  }

  // The reference's Mission::Enter (Mission.cpp:1848-1869): the specific
  // "on enter" action for the entered system, else the first generic one —
  // each fires ONCE per mission (didEnter), gated on the action's
  // requirements (CanBeDone). Returns whether an action performed — the
  // reference re-evaluates the NPC spawn states when one did
  // (Mission.cpp:1475-1476).
  enter(
    system: string,
    run: (action: GameAction) => void,
    canRun: (action: GameAction) => boolean,
  ): boolean {
    const before = this.didEnter.size;
    const specific = this.onEnter.get(system);
    if (specific && !this.didEnter.has(specific) && canRun(specific)) {
      run(specific);
      this.didEnter.add(specific);
    } else {
      for (const action of this.genericOnEnter) {
        if (this.didEnter.has(action) || !canRun(action)) continue;
        run(action);
        this.didEnter.add(action);
        break;
      }
    }
    return this.didEnter.size > before;
  }

  // The reference's Mission::Land (Mission.cpp:1873-1892) — the same shape
  // for the landing: the specific "on land" action for the landed planet,
  // else the first generic one, each once (didLand).
  land(
    planet: string,
    run: (action: GameAction) => void,
    canRun: (action: GameAction) => boolean,
  ): boolean {
    const before = this.didLand.size;
    const specific = this.onLand.get(planet);
    if (specific && !this.didLand.has(specific) && canRun(specific)) {
      run(specific);
      this.didLand.add(specific);
    } else {
      for (const action of this.genericOnLand) {
        if (this.didLand.has(action) || !canRun(action)) continue;
        run(action);
        this.didLand.add(action);
        break;
      }
    }
    return this.didLand.size > before;
  }

  // The reference's Instantiate text substitutions for the waypoint/
  // stopover/mark sets (Mission.cpp:1672-1690), with Format::List's
  // joining (text/Format.h:133-149): "<stopovers>" is "<planet> in the
  // <system name> system" per entry, "<planet stopovers>" the bare planet
  // names, "<waypoints>"/"<marks>" the system names. The reference bakes
  // them into the display name/description at Instantiate; this model
  // substitutes at display time, so the sets are captured HERE — at accept,
  // this model's Instantiate moment (PlayerInfo.acceptMission) — into
  // textSubs, which Game.missionText layers over the mission text. The
  // lists are the ones at accept: a waypoint cleared in flight does not
  // rewrite the mission's text, like the reference's baked text.
  fillTextSubstitutions(planetSystem: (planet: string) => string | undefined): void {
    if (this.stopovers.size > 0) {
      const planets = [...this.stopovers];
      this.textSubs.set('<stopovers>', formatList(planets.map((planet) => {
        const system = planetSystem(planet);
        return system ? `${planet} in the ${system} system` : planet;
      })));
      this.textSubs.set('<planet stopovers>', formatList(planets));
    }
    if (this.waypoints.size > 0)
      this.textSubs.set('<waypoints>', formatList([...this.waypoints]));
    if (this.markedSystems.size > 0)
      this.textSubs.set('<marks>', formatList([...this.markedSystems]));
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
      // The reference's NPC::Instantiate places every ship into the NPC's
      // home system — "Ships should either enter the system or start out
      // there" (NPC.cpp:674-693; the "entering" personality's Fleet::Enter
      // edge has no counterpart — the placement is the same system). The
      // tracked-system recalculation reads ship systems from here; the
      // flight view re-places them at spawn (FlightScreen).
      for (const ship of npc.ships) ship.system = npc.homeSystem;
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
// this model does not carry (clearance, ...) warn through onWarn — the
// audit's drift detector.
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
      // `passengers N [L [P]]` (Mission.cpp:213-219): base, limit, Polya
      // probability.
      mission.passengers = child.value(1);
      mission.basePassengers = mission.passengers;
      if (child.getSize() >= 3) mission.passengerLimit = child.value(2);
      if (child.getSize() >= 4) mission.passengerProb = child.value(3);
    } else if (key === 'cargo' && child.getSize() >= 3) {
      // `cargo <name> <size> [limit] [prob]` (Mission.cpp:195-201).
      mission.cargoName = child.token(1);
      mission.cargoSize = child.value(2);
      mission.baseCargoSize = mission.cargoSize;
      if (child.getSize() >= 4) mission.cargoLimit = child.value(3);
      if (child.getSize() >= 5) mission.cargoProb = child.value(4);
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
    } else if (key === 'waypoint' && hasValue) {
      // `waypoint <system>` (Mission.cpp:320-326) — a system the mission
      // requires the player to enter; the `visited` form (token 2) starts
      // the system pre-visited.
      const visited = child.getSize() >= 3 && child.token(2) === 'visited';
      if (visited) mission.visitedWaypoints.add(child.token(1));
      else mission.waypoints.add(child.token(1));
    } else if (key === 'waypoint') {
      // The LocationFilter form (Mission.cpp:327-328) — the filter language
      // is not the condition model and is not modeled (the same reduction
      // as NPC's system filter, NPC.ts:449-452).
      onWarn?.('Skipping "waypoint" location filter — not modeled at intro scale');
    } else if (key === 'stopover' && hasValue) {
      // `stopover <planet>` (Mission.cpp:329-335) — a planet the mission
      // requires the player to land on; the `visited` form starts it
      // pre-visited.
      const visited = child.getSize() >= 3 && child.token(2) === 'visited';
      if (visited) mission.visitedStopovers.add(child.token(1));
      else mission.stopovers.add(child.token(1));
    } else if (key === 'stopover') {
      // The LocationFilter form (Mission.cpp:336-337) — not modeled, as
      // above.
      onWarn?.('Skipping "stopover" location filter — not modeled at intro scale');
    } else if (key === 'mark' && hasValue) {
      // `mark <system>` (Mission.cpp:338-343) — a highlight-only system;
      // the `unmarked` form (token 2) starts the system unmarked.
      const unmarked = child.getSize() >= 3 && child.token(2) === 'unmarked';
      if (unmarked) mission.unmarkedSystems.add(child.token(1));
      else mission.markedSystems.add(child.token(1));
    } else if (key === 'on' && hasValue && child.token(1) === 'enter') {
      // `on enter "<system>"` (Mission.cpp:350-361) — the action that runs
      // when the flagship enters the named system; a bare `on enter` is
      // generic (its LocationFilter children are not modeled).
      if (child.getSize() >= 3) {
        mission.onEnter.set(child.token(2), GameAction.parse(child, conditions, onWarn));
      } else {
        mission.genericOnEnter.push(parseGenericOnAction(child, 'on-enter', conditions, onWarn));
      }
    } else if (key === 'on' && hasValue && child.token(1) === 'land') {
      // `on land "<planet>"` (Mission.cpp:362-373) — 0 uses at this pin,
      // parsed per the grammar.
      if (child.getSize() >= 3) {
        mission.onLand.set(child.token(2), GameAction.parse(child, conditions, onWarn));
      } else {
        mission.genericOnLand.push(parseGenericOnAction(child, 'on-land', conditions, onWarn));
      }
    } else if (key === 'on' && hasValue && child.token(1) === 'waypoint') {
      // The WAYPOINT trigger (Mission.cpp:374-395) — runs when the
      // mission's last waypoint is entered (Do, Mission.cpp:1286-1287).
      mission.onWaypoint = GameAction.parse(child, conditions, onWarn);
    } else if (key === 'on' && hasValue && child.token(1) === 'stopover') {
      // The STOPOVER trigger — runs when the mission's last stopover is
      // landed (Do, Mission.cpp:1281-1282).
      mission.onStopover = GameAction.parse(child, conditions, onWarn);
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
      // Unrecognized keys warn instead of dropping silently — clearance
      // and the rest are Milestone 3+, and a pin bump adding mission keys
      // should show up here (the audit's drift detector).
      const extra = child.getSize() >= 2 ? ` "${child.tokenOr(1)}"` : '';
      onWarn?.(`mission "${mission.name}": unrecognized key "${key}"${extra}`);
    }
  }

  // The reference's hasTrackedNpcs (Mission.cpp:420): any NPC block whose
  // personality carries the "tracked" token (Personality.cpp:106).
  mission.hasTrackedNpcs = mission.npcs.some(npc => npc.hasPersonality('tracked'));

  if (mission.displayName.length === 0) mission.displayName = mission.name;
  return mission;
}

// Format::List (text/Format.h:133-149): one element as it stands; two
// joined with " and "; three or more with ", " and a final ", and ".
export function formatList(items: string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

// The generic "on enter"/"on land" nodes may carry `system`/`planet`
// LocationFilter children governing which systems/planets trigger them
// (MissionAction.cpp:112-125, matched in CanBeDone, MissionAction.cpp:
// 297-299). The filter language is not the condition model and is not
// modeled (the same reduction as NPC's system filter): the children are
// dropped with a warning, the rest of the action parses.
function parseGenericOnAction(
  child: DataNode,
  kind: string,
  conditions: ConditionsStore,
  onWarn?: (message: string) => void,
): GameAction {
  const filtered = child.children.filter(
    c => c.tokenOr(0) !== 'system' && c.tokenOr(0) !== 'planet');
  if (filtered.length === child.children.length)
    return GameAction.parse(child, conditions, onWarn);
  onWarn?.(`Skipping ${kind} system/planet location filter — not modeled at intro scale`);
  const node = new DataNode(child.parent, child.lineNumber);
  node.tokens = child.tokens;
  node.children = filtered;
  return GameAction.parse(node, conditions, onWarn);
}