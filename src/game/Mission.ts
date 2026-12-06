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
//   - CanOffer  (Mission.cpp:999): the location dispatch on the source
//     match (:1001-1021 — boarding/assisting read the boarded ship,
//     entering/transition the player's system, every other endpoint the
//     player's planet), toOffer, toFail not tested, the repeat cap
//     (": offered" < repeat, default 1 — every unique mission can only
//     ever be taken once), not failed.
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
  type TimerFire,
} from './MissionTimer.ts';
import { LocationFilter, parseLocationFilter, type LocationContext } from './LocationFilter.ts';
import { polya, randomInt } from './Random.ts';
import { Date as GameDate } from '../util/Date.ts';

// The reference's full location enum (Mission.h:108 — SPACEPORT, LANDING,
// JOB, ASSISTING, BOARDING, SHIPYARD, OUTFITTER, JOB_BOARD, ENTERING,
// TRANSITION; parsed at Mission.cpp:240-264): the offer-surface endpoint a
// mission is offered from. The routing (this wave's offer-surface parity):
//   - spaceport/landing — the planet menu (this build stands the one menu
//     in for the reference's two panels: PlanetPanel.cpp:186-198 offers
//     LANDING, SpaceportPanel.cpp:74-88 SPACEPORT with a LANDING fallback);
//   - shipyard/outfitter — their own panels (ShipyardPanel.cpp:73,
//     OutfitterPanel.cpp:137 → ShopPanel::CheckForMissions,
//     ShopPanel.cpp:314-324);
//   - job — the availableJobs lifecycle (PlayerInfo.createJobs), not the
//     offer pick, with the planet's JobBoard service gate (PlayerInfo.cpp:
//     4846, :4854-4855);
//   - job board — the mission panel's step (MissionPanel.cpp:213-235); zero
//     data missions carry the location at this pin (measured), and the
//     mission screen's offer step is not wired this wave — the missions ride
//     the built list (CreateMissions routes them into availableMissions,
//     PlayerInfo.cpp:4859-4860) without a surface;
//   - entering/transition — the in-flight lists, built at system entry and
//     offered over the flight view (PlayerInfo.cpp:2604-2684, MainPanel.cpp:
//     109-121);
//   - boarding/assisting — the boarding flow's own path (PlayerInfo.cpp:
//     2574-2600, at boarding an NPC ship): no surface of this build carries
//     a boarding ship, so CanOffer's no-ship reading (:1003-1004) stands.
export type MissionLocation =
  | 'spaceport' | 'landing' | 'job' | 'assisting' | 'boarding'
  | 'shipyard' | 'outfitter' | 'job board' | 'entering' | 'transition';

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
// NPC.cpp:556-559). credits / planetName / locationContext feed the action
// gates the gap-#8 port adds (MissionAction.cpp:223-302 — the credits rule
// and the system/planet filters) and the LocationFilter matching of the
// source/destination filters (Mission.cpp:1016-1020); a caller without them
// reads the reference's null readings — no credits, a filter cannot match.
export interface MissionPlayer {
  conditions: ConditionsStore;
  hasSpace(mission: Mission): boolean;
  meetsRequirements(required: Map<string, number>): boolean;
  systemName?: string;
  credits?: number;
  planetName?: string;
  locationContext?: LocationContext | null;
}

// The serialized progress of an accepted mission — what Mission::Save writes
// inside the mission node beyond the parse-derived data: the waypoint and
// stopover sets with their visited forms (Mission.cpp:561-569), the mark sets
// (:571-574) and the performed on-enter/on-land markers (:585-597). The
// tracked systems are NOT here — the reference recalculates them on load
// (CacheMissionInformation, PlayerInfo.cpp:542-550 → RecalculateTracked-
// Systems, Mission.cpp:848-866) instead of persisting them.
//
// The performed-action markers are this build's reduction of the reference's
// tail block: the reference saves only the UNPERFORMED on-enter/on-land
// actions (a performed one is absent from the save, so the loaded mission
// cannot fire it again — Mission.cpp:585-597), while this build re-parses
// every action from data and rides the performed markers instead — the
// re-attached enter/land gates skip them exactly like the reference's
// absence (the missionTimers completion-marker pattern, SaveLoad.ts).
export interface MissionProgress {
  // The six sets, always written together when the entry exists (an empty
  // set is state — "every waypoint entered" must not re-require them): the
  // reference writes every entry of every set unconditionally (Mission.cpp:
  // 561-574), and the loaded mission is the save itself.
  waypoints: string[];
  visitedWaypoints: string[];
  stopovers: string[];
  visitedStopovers: string[];
  markedSystems: string[];
  unmarkedSystems: string[];
  // The performed actions: the named ones by their key (the system the
  // `on enter` block names, the planet the `on land` block names — the
  // onEnter/onLand map keys), the generic ones by their index in the
  // re-parsed list (the reference's save holds them in list order,
  // Mission.cpp:589-597).
  didEnter: string[];
  didEnterGeneric: number[];
  didLand: string[];
  didLandGeneric: number[];
}

export class Mission {
  // The mission's trueName (e.g. "Intro [0]") — also used as the condition
  // prefix for "offered"/"active"/"declined"/"done"/"failed" tracking.
  name = '';
  displayName = '';
  description = '';
  // Where the mission is offered — the endpoint the offer surfaces route on
  // (MissionLocation above; the reference's enum, Mission.h:108). The
  // default is the reference's (Mission.h:227 — `Location location =
  // SPACEPORT`).
  location: MissionLocation = 'spaceport';
  landing = false;
  // The boarding block's `override capture` child key (Mission.cpp:246-254
  // → OverridesCapture, read by PlayerInfo::CaptureOverriden,
  // PlayerInfo.cpp:2688-2703 — a declined boarding mission grants one-time
  // capture access to its ship). Carried; the capture mechanic has no
  // counterpart in this build (zero uses in the data at this pin —
  // measured).
  overridesCapture = false;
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
  // The `source` / `destination` LocationFilter forms (Mission.cpp:296-297,
  // 303-304) — the constraint language the job gates ride on (the measured
  // 700/748 source and 523/748 destination filter forms). The reference's
  // CanOffer matches the source filter against the player's planet
  // (:1019-1020); the destination filter picks the mission's destination at
  // instantiate when no explicit one is given (:1564-1568 — instantiate-
  // Location). A key carries one form or the other (ParseMixedSpecificity
  // warns on a mixture, Mission.cpp:75-81).
  sourceFilter = new LocationFilter();
  destinationFilter = new LocationFilter();
  // The waypoint/stopover LocationFilter forms (Mission.cpp:327-328,
  // 336-337): at instantiate each filter picks one system/planet at random
  // (PickSystem/PickPlanet, :1529-1557); a filter that picks nothing fails
  // the instantiation (:1533, :1555).
  waypointFilters: LocationFilter[] = [];
  stopoverFilters: LocationFilter[] = [];
  // The `complete at` filter (Mission.cpp:305-319): when present, completion
  // matches the player's planet against it instead of the destination
  // (CanComplete, :1093-1101). One use in the data at this pin
  // (successor 2 ghosts myurej).
  completionFilter: LocationFilter | null = null;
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
  // The conversation the mission offers — by name (a stock conversation,
  // resolved tree-wide against the registry) or inline in the mission node
  // (MissionAction.cpp:94-97). The offer trigger's whole action lives in
  // onOffer; the two fields below are derived from it (the display surfaces
  // read them).
  onOffer: GameAction | null = null;
  onOfferConversation: string | null = null;
  onOfferConversationNode: DataNode | null = null;
  // The on-complete conversation, same two forms (onComplete's fields).
  onCompleteConversation: string | null = null;
  onCompleteConversationNode: DataNode | null = null;
  // The on-defer action (the DEFER trigger, Mission.cpp:383): the reference
  // runs it when the player defers (PlayerInfo::MissionCallback, :2835-2839 —
  // no condition is written; the mission stays offerable).
  onDefer: GameAction | null = null;
  // The on-visit action (the VISIT trigger): the reference's Visit MissionAction
  // carries dialog/conversation/action children. The display path reads the
  // two fields below (PlayerInfo.checkLanded fires the visit event; the app
  // layer renders them); the action itself carries the rest (and any
  // conversation — three inline ones in the data at this pin, all campaign
  // content; displaying a visit conversation needs the visit-dialog
  // aggregation reworked — documented partial).
  onVisit: GameAction | null = null;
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
  // The parsed BASE waypoint/stopover sets (the explicit `waypoint <system>`
  // / `stopover <planet>` lines) — instantiateLocation resets the live sets
  // to these before its filter picks, so a shared pool entry re-instantiated
  // at a later landing carries the same observable state the reference's
  // fresh per-visit Instantiate copy would (the instantiateRandom pattern).
  baseWaypoints: string[] = [];
  baseStopovers: string[] = [];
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
  // `disable mission "<name>"` (UniverseObjects.cpp:122-124 → NeverOffer(),
  // Mission.cpp:604-607 — the to-offer set becomes never-true). The registry
  // applies it at pool build (buildMissionPool); the flag reads as a never
  // passing toOffer. Zero uses in the data at this pin (measured) — the
  // semantics are carried for the plugins-style use the reference reserves
  // them for.
  neverOffer = false;
  // The validation result (Mission::IsValid, Mission.cpp:677-738, reduced to
  // the action part the gap-#8 port carries — MissionAction.cpp:181-210): a
  // dangling stock-conversation name makes the mission invalid, and an
  // invalid mission is never offered (the reference's own philosophy —
  // Instantiate's "If anything goes wrong below, this mission should not be
  // offered", Mission.cpp:1508-1509 — and its load path drops invalid
  // available missions, PlayerInfo.cpp:3966-3970). Set at pool build by
  // validate(); null when valid.
  invalidReason: string | null = null;
  // --- the carried mission-level keys (Mission.cpp:168-416) ----------------
  // The reference reads them; this build's mechanics for them are absent and
  // documented where they live. `color` (unavailable/unselected/selected —
  // Mission.cpp:396-413) colors the mission-list entry (display-only; this
  // build's mission panel draws one color). `illegal` (fine + fineMessage —
  // :1898-1914) and `stealth` (failIfDiscovered) are the contraband flags
  // the police scan reads (Politics.cpp:273-304 — no scan mechanic here).
  // `infiltrating` (:274-275) clears hasFullClearance. `clearance`
  // (:267-271) + its filter and `ignore clearance` (:272-273) gate landing
  // at the destination (HasClearance, :968-984 — no clearance mechanic here;
  // the filter still feeds the stopover/destination picks' clearance
  // argument, :1553, :1566). `uuid` (:174-175) identifies the mission across
  // saves. `distance calculation settings` (:191-194) tune the reference's
  // DistanceMap (wormhole strategies, jump-drive assumption) — this build's
  // distance is the hyperlane BFS alone.
  colorUnavailable = '';
  colorUnselected = '';
  colorSelected = '';
  illegal = false;
  fine = 0;
  fineMessage = '';
  failIfDiscovered = false;
  hasFullClearance = true;
  clearance = '';
  clearanceFilter = new LocationFilter();
  ignoreClearance = false;
  uuid = '';
  distanceCalcSettings: DataNode | null = null;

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
  // reference's CanOffer (Mission.cpp:999-1051). The location dispatch on
  // the source match (:1001-1021) reads the player's actual state per
  // endpoint:
  //   - boarding/assisting (:1001-1008): the ship being boarded is required
  //     and the source filter matches the SHIP (LocationFilter's ship forms
  //     — category/outfits/attributes on a Ship, LocationFilter.cpp:396-
  //     447). No offer surface of this build carries a boarding ship (the
  //     boarding flow — BoardingMission, PlayerInfo.cpp:2574-2600 — is the
  //     flight view's), so the reference's own no-ship reading (:1003-1004)
  //     stands: these never pass here. The ship-attribute match has no
  //     counterpart — LocationFilter.ts carries the category form but has
  //     no Matches(ship); wiring it belongs to the boarding flow.
  //   - entering/transition (:1009-1013): the source filter matches the
  //     player's SYSTEM (the in-flight lists are built at system entry,
  //     PlayerInfo.cpp:2604-2648); the explicit `source` planet check does
  //     not run for these (measured: 0 of the 61 in-flight data missions
  //     carry one — the rule is faithful but unreachable at this pin).
  //   - everything else (:1014-1021): source == the player's planet and the
  //     source filter matches it.
  // The action gates the reference runs here (:1032-1049 — the offer/accept/
  // decline/defer actions' CanBeDone: the failed-mission rule, the credits
  // rule and the required outfits) ride on the offer action's require gates
  // (the 18 measured offer actions that carry one). The reference's
  // `executeWhenLanded` argument (:1035 — !LocationInFlight, Mission.cpp:
  // 116-131) shapes only the outfit-count resolution, which this build's
  // meetsRequirements carries fleet-wide in both readings (PlayerInfo.ts —
  // the pool is the fleet hold landed and in flight).
  canOfferAt(planet: string, player: MissionPlayer): boolean {
    if (this.neverOffer) return false;
    // An invalid mission is never offered. The reference's CanOffer does not
    // check IsValid itself — it removes invalid missions from the available
    // lists at load (PlayerInfo.cpp:3966-3970), so CanOffer never sees one.
    // This build's canOfferAt is the mission-level offer gate the surfaces and
    // questState read, so it carries the same guarantee here (the offer step's
    // explicit invalidReason filter is the defense in depth).
    if (this.invalidReason !== null) return false;
    if (this.failed) return false;
    if (this.location === 'boarding' || this.location === 'assisting') {
      // The boarding ship is required and this build's surfaces never carry
      // one (see above) — the reference's :1003-1004 reading.
      return false;
    }
    if (this.location === 'entering' || this.location === 'transition') {
      // :1009-1013 — the system match, no origin (CanOffer's Matches call
      // passes none — LocationFilter.h:57).
      if (!this.sourceFilter.isEmpty) {
        const context = player.locationContext ?? null;
        const system = player.systemName ?? '';
        if (!context || !system) return false;
        if (!this.sourceFilter.matchesSystem(system, null, context)) return false;
      }
    } else {
      if (this.source && this.source !== planet) return false;
      // The source LocationFilter form (Mission.cpp:1019-1020): the filter
      // matches the player's planet. CanOffer passes no origin (the
      // reference's Matches default, LocationFilter.h:57). A filter without
      // a location world cannot match (LocationFilter.cpp:346).
      if (!this.sourceFilter.isEmpty) {
        const context = player.locationContext ?? null;
        if (!context || !planet) return false;
        if (!this.sourceFilter.matchesPlanet(planet, null, context)) return false;
      }
    }
    if (!this.toOffer.test()) return false;
    if (this.hasToFail && this.toFail.test()) return false;
    // The repeat cap: ": offered" counts the offers that ended in accept or
    // decline (Mission.cpp:1319-1330), so a unique mission (repeat 1, the
    // default) is offered at most once per pilot — ever.
    if (this.repeatCount > 0 && player.conditions.get(`${this.name}: offered`) >= this.repeatCount) return false;
    // The offer-surface action gates (Mission.cpp:1032-1049).
    const isFailed = this.isFailedNow(player);
    const gate = (action: GameAction | null): boolean => {
      if (!action) return true;
      return action.canBeDone(
        {
          conditions: player.conditions,
          credits: player.credits ?? 0,
          meetsRequirements: required => player.meetsRequirements(required),
          planetName: player.planetName,
          systemName: player.systemName,
        },
        isFailed,
        false,
        player.locationContext ?? null,
      );
    };
    if (!gate(this.onOffer)) return false;
    if (!gate(this.onAccept)) return false;
    if (!gate(this.onDecline)) return false;
    if (!gate(this.onDefer)) return false;
    return true;
  }

  // Whether the player may accept the mission right now — the reference's
  // CanAccept (Mission.cpp:1055-1070): toAccept, the offer/accept actions'
  // CanBeDone gates (:1060-1068) and HasSpace (the cargo tons and passenger
  // bunks the mission reserves must fit the fleet's free space,
  // :1074-1089). A mission that passes its conditions but not the space check
  // is the blocked pick — its blocked message carries the "<capacity>" text.
  canAccept(player: MissionPlayer): boolean {
    if (!this.toAccept.test()) return false;
    const isFailed = this.isFailedNow(player);
    const gate = (action: GameAction | null): boolean => {
      if (!action) return true;
      return action.canBeDone(
        {
          conditions: player.conditions,
          credits: player.credits ?? 0,
          meetsRequirements: required => player.meetsRequirements(required),
          planetName: player.planetName,
          systemName: player.systemName,
        },
        isFailed,
        false,
        player.locationContext ?? null,
      );
    };
    if (!gate(this.onOffer)) return false;
    if (!gate(this.onAccept)) return false;
    return player.hasSpace(this);
  }

  // Whether the mission is complete when landed on the given planet — the
  // reference's CanComplete (Mission.cpp:1093-1101) + IsSatisfied
  // (:1105-1149): the destination — or the `complete at` LocationFilter when
  // the mission carries one (:1095-1098) — then the waypoints/stopovers
  // emptiness gate (:1109-1110 — every waypoint entered and every stopover
  // landed first), the to-complete conditions, the COMPLETE action's
  // CanBeDone (:1117-1119), the NPC objectives, the non-optional timers.
  canCompleteAt(planet: string, player: MissionPlayer): boolean {
    if (this.failed) return false;
    if (this.completionFilter) {
      const context = player.locationContext ?? null;
      if (!context || !planet) return false;
      if (!this.completionFilter.matchesPlanet(planet, player.systemName ?? null, context)) return false;
    } else if (this.destination && this.destination !== planet) {
      return false;
    }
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
    // The COMPLETE action's CanBeDone (Mission.cpp:1117-1119): the fines and
    // outfit transfers it must be able to perform — the credits rule, the
    // required outfits (Intro [2.1 Interceptor]'s five tons of silicon) and
    // the action's own filters.
    return this.onComplete.canBeDone(
      {
        conditions: player.conditions,
        credits: player.credits ?? 0,
        meetsRequirements: required => player.meetsRequirements(required),
        planetName: player.planetName,
        systemName: player.systemName,
      },
      this.isFailedNow(player),
      false,
      player.locationContext ?? null,
    );
  }

  // Advance the mission's timers one engine step — the reference's
  // Mission::StepTimers (Mission.cpp:1402-1406), called per active mission
  // by PlayerInfo::StepMissionTimers (PlayerInfo.cpp:4989-4993) once per UI
  // frame while the flight panel is active and the engine unpaused
  // (MainPanel.cpp:129-130). The flight state the requirements read arrives
  // as ctx (built by FlightScreen.stepMissionTimers); the player applies
  // fired actions. Returns what the timers fired — the display path shows
  // each fire's conversation/dialog (TimerFire, MissionTimer.ts).
  stepTimers(ctx: TimerActivationContext, player: TimerActionPlayer): TimerFire[] {
    const fires: TimerFire[] = [];
    for (const timer of this.timers) {
      const fire = timer.step(ctx, player);
      if (fire) fires.push(fire);
    }
    return fires;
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

  // The reference's Instantiate location half (Mission.cpp:1527-1568), run
  // at the mission's instantiate moment (createJobs for the job list, the
  // offer step's pick for the offer surface — the same moment instantiateRandom
  // runs):
  //   - every waypoint filter picks one system at random (PickSystem,
  //     :1529-1535); a waypoint that is the player's system is already
  //     visited (:1536-1538); a filter that picks nothing fails the
  //     instantiation (:1533 — "If anything goes wrong below, this mission
  //     should not be offered", :1508-1509);
  //   - every stopover filter picks one planet (:1550-1557 — stopovers may
  //     land on planets without a spaceport, :1552-1553, so requireSpaceport
  //     is false and the clearance argument is the mission's);
  //   - a mission with no explicit destination but a destination filter picks
  //     one planet at random (:1564-1568 — requireSpaceport true, the
  //     reference's default); a null pick fails the instantiation.
  // The destination fallback (resolveDestinationFallback) runs after, at the
  // offer step, on the raw name — the picked destination is effective.
  //
  // Returns whether the instantiation succeeded. The reference fails the
  // INSTANCE (hasFailed = true, :1509) and CreateMissions drops it
  // (PlayerInfo.cpp:4858-4859) — the template is never mutated, so the next
  // visit retries. This model's shared pool entries mirror that: a failed
  // pick returns false WITHOUT setting the sticky `failed` flag (the caller
  // drops the mission for this visit; the next instantiateLocation resets to
  // the parsed base and retries). A mission that genuinely failed (a passed
  // deadline, Fail()) keeps its `failed` flag through the separate paths.
  instantiateLocation(origin: string | null, context: LocationContext | null): boolean {
    const hasClearance = this.ignoreClearance || this.clearance !== '';
    // The reference instantiates a fresh copy per visit, so the template is
    // never mutated; this model's shared pool entries reset the filter-driven
    // sets to their parsed base first, so re-instantiating at a later landing
    // carries the same observable state a fresh copy would (the
    // instantiateRandom pattern — the picks re-roll from the parsed base).
    if (this.waypointFilters.length > 0) this.waypoints = new Set(this.baseWaypoints);
    if (this.stopoverFilters.length > 0) this.stopovers = new Set(this.baseStopovers);
    if (!this.rawDestination && !this.destinationFilter.isEmpty) this.destination = '';
    for (const filter of this.waypointFilters) {
      if (!context) return false;
      const system = filter.pickSystem(origin, context);
      if (!system) return false;
      this.waypoints.add(system);
    }
    // A waypoint that is the player's system is already visited (the
    // reference's erase-into-visited, Mission.cpp:1536-1538).
    if (origin && this.waypoints.delete(origin)) this.visitedWaypoints.add(origin);
    for (const filter of this.stopoverFilters) {
      if (!context) return false;
      const planet = filter.pickPlanet(origin, hasClearance, false, context);
      if (!planet) return false;
      this.stopovers.add(planet);
    }
    if (!this.rawDestination && !this.destinationFilter.isEmpty) {
      if (!context) return false;
      const planet = this.destinationFilter.pickPlanet(origin, hasClearance, true, context);
      if (!planet) return false;
      this.destination = planet;
    }
    return true;
  }

  // The reference's Mission::IsValid (Mission.cpp:677-738), reduced to the
  // part the gap-#8 port carries: every action's MissionAction::Validate
  // (:712-728 — the named on-enter/on-land actions, the trigger actions and
  // the generic ones), whose conversation half (MissionAction.cpp:192-202)
  // rejects a stock-conversation name the registry does not define —
  // "stock conversation". The reference's other validity checks need content
  // this build does not model (planet/system pointers resolve by name and
  // fall back at offer — resolveDestinationFallback; the NPC and required-
  // outfit checks resolve through registries the missions never dangling-
  // reference at this pin — measured: 0 dangling named refs tree-wide).
  // Returns the reason, or null when valid.
  validate(conversations: Map<string, DataNode>): string | null {
    const actions: (GameAction | null)[] = [
      this.onOffer, this.onAccept, this.onDecline, this.onAbort, this.onFail,
      this.onComplete, this.onDefer, this.onVisit, this.onWaypoint, this.onStopover,
      ...this.genericOnEnter, ...this.genericOnLand,
      ...this.onEnter.values(), ...this.onLand.values(),
    ];
    for (const action of actions) {
      if (!action) continue;
      const reason = validateAction(action, conversations);
      if (reason !== null) return reason;
    }
    return null;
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
  // this build calls it at accept, at those events, and at load: the
  // tracked systems are recalculated, not persisted (SaveLoad.ts's
  // applyMissionState runs it after the NPC state re-attaches, so the
  // restored ships' systems and destroys are what it reads).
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

  // The mission's progress (MissionProgress — the sets Mission::Save writes,
  // Mission.cpp:561-574, plus the performed on-enter/on-land markers it
  // leaves out, :585-597). Null when the mission carries none — every set
  // empty and nothing fired — so the blob writes no entry for it.
  serializeProgress(): MissionProgress | null {
    if (this.waypoints.size === 0 && this.visitedWaypoints.size === 0
      && this.stopovers.size === 0 && this.visitedStopovers.size === 0
      && this.markedSystems.size === 0 && this.unmarkedSystems.size === 0
      && this.didEnter.size === 0 && this.didLand.size === 0)
      return null;
    return {
      waypoints: [...this.waypoints],
      visitedWaypoints: [...this.visitedWaypoints],
      stopovers: [...this.stopovers],
      visitedStopovers: [...this.visitedStopovers],
      markedSystems: [...this.markedSystems],
      unmarkedSystems: [...this.unmarkedSystems],
      didEnter: [...this.onEnter.keys()].filter(
        system => this.didEnter.has(this.onEnter.get(system)!)),
      didEnterGeneric: this.genericOnEnter
        .map((action, i) => (this.didEnter.has(action) ? i : -1))
        .filter(i => i >= 0),
      didLand: [...this.onLand.keys()].filter(
        planet => this.didLand.has(this.onLand.get(planet)!)),
      didLandGeneric: this.genericOnLand
        .map((action, i) => (this.didLand.has(action) ? i : -1))
        .filter(i => i >= 0),
    };
  }

  // Re-attach the progress — the reference's Mission::Load side: the
  // `waypoint X visited` / `stopover P visited` forms land in the visited
  // sets (Mission.cpp:320-335), the `mark` forms in the mark sets (:338-
  // 343), and the performed markers re-attach to the re-parsed actions by
  // key/index (entries past the re-parsed count are ignored — a data change
  // between save and load, the missionTimers pattern). The sets REPLACE the
  // re-parsed ones: the saved sets are the mission's state at save time, the
  // way the reference's loaded mission is the save itself — a mission whose
  // waypoints were all entered must not re-require them.
  applyProgress(progress: MissionProgress): void {
    this.waypoints = new Set(progress.waypoints);
    this.visitedWaypoints = new Set(progress.visitedWaypoints);
    this.stopovers = new Set(progress.stopovers);
    this.visitedStopovers = new Set(progress.visitedStopovers);
    this.markedSystems = new Set(progress.markedSystems);
    this.unmarkedSystems = new Set(progress.unmarkedSystems);
    for (const system of progress.didEnter) {
      const action = this.onEnter.get(system);
      if (action) this.didEnter.add(action);
    }
    for (const index of progress.didEnterGeneric) {
      const action = this.genericOnEnter[index];
      if (action) this.didEnter.add(action);
    }
    for (const planet of progress.didLand) {
      const action = this.onLand.get(planet);
      if (action) this.didLand.add(action);
    }
    for (const index of progress.didLandGeneric) {
      const action = this.genericOnLand[index];
      if (action) this.didLand.add(action);
    }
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

// The reference's MissionAction::Validate (MissionAction.cpp:181-210), the
// conversation half the gap-#8 port carries: a stock conversation (a named
// reference, MissionAction.cpp:96-97) must be defined in the tree-wide
// registry — an undefined name leaves the registry's get-or-create holding an
// empty Conversation, and the action validates as "stock conversation"
// (:192-196), which makes the mission invalid (Mission.cpp:719-721). The
// reference's other Validate parts need content this build does not resolve
// by pointer (system/planet filter validity, dialog phrase validity, required
// outfit definition, the recursive conversation validation, GameAction's own
// Validate) — documented where they live.
function validateAction(action: GameAction, conversations: Map<string, DataNode>): string | null {
  if (action.conversationName !== null && !conversations.has(action.conversationName))
    return 'stock conversation';
  return null;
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
    } else if (key === 'job') {
      // Mission.cpp:240-241. An UNQUOTED `job board` line lands here too:
      // Token(0) is "job", and the reference's `key == "job board"` branch
      // (:259-260) only fires on the quoted single-token form (0 uses at
      // this pin — measured tree-wide).
      mission.location = 'job';
    } else if (key === 'job board') {
      // Mission.cpp:259-260 — the quoted `"job board"` form: the JOB_BOARD
      // location, offered from the mission panel's step (MissionPanel.cpp:
      // 213-235). Zero uses in the data at this pin (measured).
      mission.location = 'job board';
    } else if (key === 'landing') {
      // Mission.cpp:242-243.
      mission.landing = true;
      mission.location = 'landing';
    } else if (key === 'assisting') {
      // Mission.cpp:244-245 — offered at boarding a NON-enemy ship.
      mission.location = 'assisting';
    } else if (key === 'boarding') {
      // Mission.cpp:246-254 — offered at boarding an enemy ship; the
      // `override capture` child key carries the capture-override flag
      // (the capture mechanic itself has no counterpart — see the field).
      mission.location = 'boarding';
      for (const grand of child.children) {
        if (grand.tokenOr(0) === 'override capture') mission.overridesCapture = true;
        else onWarn?.(`mission "${mission.name}": Skipping unrecognized attribute "${grand.tokenOr(0)}" (line ${grand.lineNumber}).`);
      }
    } else if (key === 'shipyard') {
      // Mission.cpp:255-256.
      mission.location = 'shipyard';
    } else if (key === 'outfitter') {
      // Mission.cpp:257-258.
      mission.location = 'outfitter';
    } else if (key === 'entering') {
      // Mission.cpp:261-262 — offered when the player ENTERS the system
      // (the in-flight list, PlayerInfo.cpp:2604-2624).
      mission.location = 'entering';
    } else if (key === 'transition') {
      // Mission.cpp:263-264 — offered on the system TRANSITION (the
      // in-flight list, PlayerInfo.cpp:2628-2648).
      mission.location = 'transition';
    } else if (key === 'invisible') {
      mission.invisible = true;
    } else if (key === 'priority') {
      mission.priority = true;
    } else if (key === 'non-blocking') {
      mission.nonBlocking = true;
    } else if (key === 'minor') {
      mission.minor = true;
    } else if (key === 'offer precedence' && hasValue) {
      // Mission.cpp:236-237 — the whole two-word token is the key; the data
      // writes it quoted (`"offer precedence" 5`, culture conversations.txt).
      mission.offerPrecedence = child.value(1);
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
      // Mission.cpp:291-295 — the explicit planet name; a line that mixes an
      // explicit choice with extra tokens or filter children traces like the
      // reference's ParseMixedSpecificity (:75-81).
      mission.source = child.token(1);
      if (child.getSize() >= 3)
        onWarn?.(`mission "${mission.name}": Use a location filter to choose from multiple planets (line ${child.lineNumber}).`);
      if (child.hasChildren())
        onWarn?.(`mission "${mission.name}": Location filter ignored due to use of explicit planet (line ${child.lineNumber}).`);
    } else if (key === 'source') {
      // Mission.cpp:296-297 — the LocationFilter form (the measured 700/748
      // job blocks' source gates).
      mission.sourceFilter = parseLocationFilter(child, onWarn);
    } else if (key === 'destination' && child.getSize() === 2) {
      mission.destination = child.token(1);
      // The template name the fallback keys on (Mission.cpp:298-302 resolves
      // the name against the planet table; the offer step may re-resolve the
      // effective destination — resolveDestinationFallback).
      mission.rawDestination = child.token(1);
      if (child.hasChildren())
        onWarn?.(`mission "${mission.name}": Location filter ignored due to use of explicit planet (line ${child.lineNumber}).`);
    } else if (key === 'destination') {
      // Mission.cpp:303-304 — the LocationFilter form: at instantiate it
      // picks the mission's destination when no explicit one is given
      // (:1564-1568 — instantiateLocation).
      mission.destinationFilter = parseLocationFilter(child, onWarn);
    } else if (key === 'complete' && hasValue && child.token(1) === 'at') {
      // Mission.cpp:305-319 — the `complete at` LocationFilter: completion
      // matches the player's planet against it instead of the destination
      // (CanComplete, :1095-1098). An empty filter traces and is ignored
      // (:312-313).
      const filter = parseLocationFilter(child, onWarn);
      if (filter.isEmpty)
        onWarn?.(`mission "${mission.name}": The "complete at" filter must not be empty. Ignoring this filter (line ${child.lineNumber}).`);
      else
        mission.completionFilter = filter;
    } else if (key === 'complete' && !hasValue) {
      // Mission.cpp:307-308.
      onWarn?.(`mission "${mission.name}": Incomplete "complete" option. Follow "complete" with "at" (line ${child.lineNumber}).`);
    } else if (key === 'uuid' && hasValue) {
      // Mission.cpp:174-175 — the mission's identifier across saves. Carried;
      // this build's save schema keys missions by name.
      mission.uuid = child.token(1);
    } else if (key === 'distance calculation settings' && child.hasChildren()) {
      // Mission.cpp:191-194 — the DistanceMap tuning (wormhole strategies,
      // jump-drive assumption). Carried as the raw node: this build's
      // distance is the hyperlane BFS alone (LocationFilter.ts).
      mission.distanceCalcSettings = child;
    } else if (key === 'color' && child.getSize() >= 3) {
      // Mission.cpp:396-413 — the mission-list colors (unavailable/
      // unselected/selected). Carried by name; this build's mission panel
      // draws one color (display-only mechanic, documented).
      const value = child.token(1);
      const color = child.getSize() >= 5
        ? `${child.value(2)} ${child.value(3)} ${child.value(4)}`
        : child.token(2);
      if (value === 'unavailable') mission.colorUnavailable = color;
      else if (value === 'unselected') mission.colorUnselected = color;
      else if (value === 'selected') mission.colorSelected = color;
      else onWarn?.(`mission "${mission.name}": Skipping unrecognized color (line ${child.lineNumber}).`);
    } else if (parseContraband(mission, child, onWarn)) {
      // Mission.cpp:223-227, :1898-1914 — `illegal [fine] [message]` and
      // `stealth` (the mission-level contraband properties; a `cargo` child
      // carries the deprecated forms, :204-211).
    } else if (key === 'infiltrating') {
      // Mission.cpp:274-275 — the mission is landed on without full
      // clearance. Carried; no clearance mechanic here.
      mission.hasFullClearance = false;
    } else if (key === 'clearance') {
      // Mission.cpp:267-271 — `clearance <name>` (bare: "auto") + its
      // LocationFilter. Carried; the clearance landing gate (HasClearance,
      // :968-984) has no counterpart here — the filter still feeds the
      // picks' clearance argument (:1553, :1566).
      mission.clearance = child.getSize() === 1 ? 'auto' : child.token(1);
      mission.clearanceFilter = parseLocationFilter(child, onWarn);
    } else if (key === 'ignore' && child.getSize() === 2 && child.token(1) === 'clearance') {
      // Mission.cpp:272-273.
      mission.ignoreClearance = true;
    } else if (key === 'failed') {
      // Mission.cpp:276-277 — the mission starts failed. Zero uses at this
      // pin (measured); the grammar is carried.
      mission.failed = true;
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
      else {
        mission.waypoints.add(child.token(1));
        mission.baseWaypoints.push(child.token(1));
      }
    } else if (key === 'waypoint' && child.hasChildren()) {
      // The LocationFilter form (Mission.cpp:327-328): at instantiate each
      // filter picks one system at random (instantiateLocation,
      // PickSystem :1529-1535).
      mission.waypointFilters.push(parseLocationFilter(child, onWarn));
    } else if (key === 'stopover' && hasValue) {
      // `stopover <planet>` (Mission.cpp:329-335) — a planet the mission
      // requires the player to land on; the `visited` form starts it
      // pre-visited.
      const visited = child.getSize() >= 3 && child.token(2) === 'visited';
      if (visited) mission.visitedStopovers.add(child.token(1));
      else {
        mission.stopovers.add(child.token(1));
        mission.baseStopovers.push(child.token(1));
      }
    } else if (key === 'stopover' && child.hasChildren()) {
      // The LocationFilter form (Mission.cpp:336-337): at instantiate each
      // filter picks one planet (:1550-1557 — stopovers may lack a
      // spaceport, so the pick requires none).
      mission.stopoverFilters.push(parseLocationFilter(child, onWarn));
    } else if (key === 'mark' && hasValue) {
      // `mark <system>` (Mission.cpp:338-343) — a highlight-only system;
      // the `unmarked` form (token 2) starts the system unmarked.
      const unmarked = child.getSize() >= 3 && child.token(2) === 'unmarked';
      if (unmarked) mission.unmarkedSystems.add(child.token(1));
      else mission.markedSystems.add(child.token(1));
    } else if (key === 'on' && hasValue && child.token(1) === 'enter') {
      // `on enter "<system>"` (Mission.cpp:350-361) — the action that runs
      // when the flagship enters the named system; a bare `on enter` is
      // generic — its `system`/`planet` LocationFilter children are the
      // action's trigger filters (MissionAction.cpp:112-125), parsed by
      // GameAction and matched in canBeDone (:295-300).
      if (child.getSize() >= 3) {
        mission.onEnter.set(child.token(2), GameAction.parse(child, conditions, onWarn));
      } else {
        mission.genericOnEnter.push(GameAction.parse(child, conditions, onWarn));
      }
    } else if (key === 'on' && hasValue && child.token(1) === 'land') {
      // `on land "<planet>"` (Mission.cpp:362-373) — 0 uses at this pin,
      // parsed per the grammar.
      if (child.getSize() >= 3) {
        mission.onLand.set(child.token(2), GameAction.parse(child, conditions, onWarn));
      } else {
        mission.genericOnLand.push(GameAction.parse(child, conditions, onWarn));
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
      // The OFFER trigger's MissionAction (Mission.cpp:374-395): its
      // conversation is the mission's offer conversation (the two derived
      // fields the display surfaces read); its other children (log,
      // conditions) run when the offer is shown (MissionAction.cpp:356).
      mission.onOffer = GameAction.parse(child, conditions, onWarn);
      mission.onOfferConversation = mission.onOffer.conversationName;
      mission.onOfferConversationNode = mission.onOffer.conversationNode;
    } else if (key === 'on' && hasValue && child.token(1) === 'accept') {
      mission.onAccept = GameAction.parse(child, conditions, onWarn);
    } else if (key === 'on' && hasValue && child.token(1) === 'decline') {
      mission.onDecline = GameAction.parse(child, conditions, onWarn);
    } else if (key === 'on' && hasValue && child.token(1) === 'abort') {
      mission.onAbort = GameAction.parse(child, conditions, onWarn);
    } else if (key === 'on' && hasValue && child.token(1) === 'fail') {
      mission.onFail = GameAction.parse(child, conditions, onWarn);
    } else if (key === 'on' && hasValue && child.token(1) === 'defer') {
      // The DEFER trigger (Mission.cpp:383) — runs when the player defers;
      // no condition is written (PlayerInfo.cpp:2835-2839).
      mission.onDefer = GameAction.parse(child, conditions, onWarn);
    } else if (key === 'on' && hasValue && child.token(1) === 'complete') {
      // The COMPLETE trigger's MissionAction: the on-complete conversation
      // (derived fields) plus the payment/logs/conditions.
      mission.onComplete = GameAction.parse(child, conditions, onWarn);
      mission.onCompleteConversation = mission.onComplete.conversationName;
      mission.onCompleteConversationNode = mission.onComplete.conversationNode;
    } else if (key === 'on' && hasValue && child.token(1) === 'visit') {
      // The VISIT trigger (Mission.cpp:384): the dialog lines feed the
      // visit display (the two fields below — PlayerInfo.checkLanded fires
      // the visit event, the app layer renders them); the action carries the
      // rest (including any conversation — three inline ones in the data at
      // this pin, campaign content; the visit-dialog aggregation shows text
      // only — documented partial).
      mission.onVisit = GameAction.parse(child, conditions, onWarn);
      const first = mission.onVisit.dialog.lines[0];
      if (first) {
        if (first.phrase !== null) mission.onVisitPhrase = first.phrase;
        else if (first.text) mission.onVisitText = first.text;
      }
      if (mission.onVisit.dialog.lines.length > 1) {
        // Multi-line visit dialogs render whole (the reference's Text(),
        // DialogSettings.cpp:92-116); the phrase hook draws named phrases
        // through the registry at display time — here the raw name stands in
        // (the display path resolves onVisitPhrase).
        mission.onVisitText = mission.onVisit.dialog.text(name => name);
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

// The mission-level contraband keys (Mission.cpp:223-227, the ParseContraband
// helper :1898-1914): `illegal [fine] ["message"]` sets the illegal flag plus
// the optional fine and its message; `stealth` sets failIfDiscovered. Both
// feed the police scan (Politics.cpp:273-304), which this build does not have
// — the fields are carried and the MissionPanel reads them for the display.
function parseContraband(mission: Mission, child: DataNode, onWarn?: (message: string) => void): boolean {
  const key = child.tokenOr(0);
  if (key === 'illegal') {
    mission.illegal = true;
    for (const token of child.tokens.slice(1)) {
      if (/^-?\d+$/.test(token)) {
        mission.fine = parseInt(token);
        continue;
      }
      mission.fineMessage = token;
    }
    return true;
  }
  if (key === 'stealth') {
    mission.failIfDiscovered = true;
    return true;
  }
  return false;
}