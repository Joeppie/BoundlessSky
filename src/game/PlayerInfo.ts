// The player — the pilot, their start data, finances, conditions, logbook
// and fleet.
//
// Faithful-enough subset of the reference's PlayerInfo (endless-sky/source/
// PlayerInfo.h/.cpp): the start flow (New()), the logbook + conditions that
// the dialogue and missions write to, the fleet (ships) the shipyard buys
// and the mission conditions read, the planetary storage and the buy-back
// stock the outfitter moves outfits through, and the mission cargo
// reservations. Escorts and event machinery remain Milestone 2+.

import { ConditionsStore } from './ConditionsStore.ts';
import type { StartConditions } from './StartConditions.ts';
import type { PilotProfile } from './PilotProfile.ts';
import type { BookEntry, GameAction } from './GameAction.ts';
import type { TimerActivationContext, TimerFire } from './MissionTimer.ts';
import { Account } from './Account.ts';
import { Date } from '../util/Date.ts';
import type { Ship } from './Ship.ts';
import type { Outfit } from './Outfit.ts';
import type { Mission } from './Mission.ts';
import type { DataNode } from '../data/DataNode.ts';
import { sellValue } from './Depreciation.ts';
import { CargoHold, type OutfitMassLookup } from './CargoHold.ts';
import type { Economy } from './Economy.ts';
import type { Politics } from './Politics.ts';
import { SHIP_EVENT } from './NPC.ts';
import { randomInt } from './Random.ts';
import { isNumber } from './ConditionSet.ts';

// The reference's OutfitterPanel::IsLicense / LicenseRoot
// (OutfitterPanel.cpp:87-95): a license outfit is one whose name ends with
// " License"; the root is the name without the suffix (the condition key is
// "license: <root>"). Returns null when the name is not a license.
export function licenseRoot(name: string): string | null {
  const suffix = ' License';
  return name.endsWith(suffix) ? name.slice(0, name.length - suffix.length) : null;
}

// What a completed mission leaves for the caller to display: the on-complete
// conversation, by name (a stock conversation) or as an inline node.
export interface MissionCompletion {
  conversationName: string | null;
  conversationNode: DataNode | null;
}

// What the landing's mission step produced, in the order the reference's
// StepMissions produces it (PlayerInfo.cpp:4890-4968): a mission failed, one
// completed (with its on-complete conversation), one visited at its
// destination, the aggregated visit dialog of the non-unique missions at
// this destination, or one whose stopover landing was blocked by a
// left-behind escort (the reference's info dialog, Mission.cpp:1272-1277).
export type MissionLandingEvent =
  | { kind: 'failed'; mission: Mission }
  | (MissionCompletion & { kind: 'completed'; mission: Mission })
  // A unique mission's own visit dialog (the reference pushes it inside
  // Do(VISIT), MissionAction.cpp:342-351 — the isUnique branch).
  | { kind: 'visited'; mission: Mission; text: string }
  // The aggregated visit dialog (PlayerInfo.cpp:4936-4954): the first
  // non-empty dialog text among the NON-UNIQUE visible missions at this
  // destination, with the count of every such mission — the anti-spam the
  // reference appends the "(You have N other unfinished missions…)" note
  // with. Emitted only when a text was collected (the reference pushes the
  // panel only on a non-empty visitText, :4948); `mission` is the one whose
  // text won (null never emitted).
  | { kind: 'visit-summary'; mission: Mission; text: string; missions: number }
  | { kind: 'left-behind'; mission: Mission };

// A fired timer action with its owning mission — the display path resolves
// the action's conversation/dialog content against the mission (the
// reference's timer fire pushes the panels with the mission as the caller,
// MissionTimer.cpp:306-308 → MissionAction::Do's caller pointer; the
// <planet> substitution reads the mission's destination, Mission.cpp:1665).
export interface TimerMissionFire {
  mission: Mission;
  trigger: TimerFire['trigger'];
  action: TimerFire['action'];
}

// One line of the reference's Messages::Add (the in-flight message log) —
// the takeoff overflow's abort lines carry the "high" category
// (PlayerInfo.cpp:2009-2020), the excess-cargo report the "normal" one
// (:2100).
export interface TakeOffMessage {
  text: string;
  category: 'normal' | 'high';
}

// What the takeoff's cargo distribution and leftover block produced
// (PlayerInfo.cpp:1927, :2001-2100): the missions aborted because their
// cargo or passengers could not be placed on any ship, and the message
// lines the reference pushes with them. The commodity-sale and
// outfit-store report lines (:2027-2100) have no counterpart in this build:
// commodities and the spare-outfit hold stay fleet-level (the #2 reduction —
// the pool is never split onto the ships), so nothing is ever left behind
// to sell or store there.
export interface TakeOffReport {
  // The aborted missions, in the reference's order: the mission-cargo pass
  // first (:2005-2013), then the passenger pass (:2014-2023); a mission
  // short of both aborts once (the reference's RemoveMission second pass is
  // a no-op — the mission already left the list).
  aborted: { mission: Mission; reason: 'cargo' | 'passengers' }[];
  messages: TakeOffMessage[];
}

export interface OwnedOutfit {
  // The outfit name as it appears in the outfit files, e.g. "X1700 Ion
  // Thruster". One entry per acquisition — the reference's Depreciation
  // records bin purchases by day, so entries with the same name are kept
  // separate (selling takes the newest acquisition first).
  name: string;
  count: number;
  // The day the outfit was acquired (Date::DaysSinceEpoch) — the depreciation
  // record: the ship's purchase day for the model's default outfits
  // (PlayerInfo::BuyShip → Depreciation::Buy), the purchase day for an outfit
  // bought at an outfitter (PlayerInfo::AddStock's negative count).
  boughtDay: number;
}

export interface OwnedShip {
  // The ship's model (from ships.txt).
  model: Ship;
  // The given name the player chose (or the model name when the name was left blank).
  givenName: string;
  // The ship's live outfit list — the reference's Ship::outfits, per owned
  // ship (never the shared model: the same model can be owned more than
  // once). Starts as a copy of the model's default outfits; an outfit bought
  // at an outfitter is added, a sold one removed. The list is the single
  // source of the ship's derived attributes: the reference's live aggregate
  // (Ship::attributes — base plus every installed outfit, recomputed by
  // Ship::AddOutfit, Ship.cpp:4131-4136) is derived from the CURRENT list
  // wherever a reader asks (ownedShipAttributes), so a purchase/sale/store
  // move is visible at the next read; the cargo-space arm of the same
  // reference site (Ship.cpp:4144-4149) resizes the hold below.
  outfits: OwnedOutfit[];
  // The day (DaysSinceEpoch) the ship was bought — the depreciation record
  // for the chassis and its default outfits.
  boughtDay: number;
  // The ship's hold (the reference's Ship::cargo — every Ship has one,
  // Ship.h): sized to the ship's "cargo space" (Ship.cpp:1136) with bunks −
  // required crew (DistributeCargo's SetBunks, PlayerInfo.cpp:2133/:2147).
  // Carries the mission cargo and passengers placed at accept (takeOff's
  // distribution retries the unplaced shares); commodities and spare outfits
  // stay fleet-level (PlayerInfo's maps and cargo hold — the #2 reduction).
  hold: CargoHold;
  // The hired crew count (the reference's Ship::crew, Ship.h:820 — Ship::
  // AddCrew, Ship.cpp:3711-3714, clamps it to the bunks). The reduction:
  // the crew starts at the required crew — the reference's Ship::Recharge
  // tops it up to RequiredCrew on every landing (Ship.cpp:3264-3266) and the
  // hiring panel only opens landed, so the landed state IS the starting
  // state (SPEC-0043). No in-flight crew loss to rehire.
  crew: number;
}

// The per-ship hold factory: the size is the ship's "cargo space" (the
// reference reads the aggregated attribute, Ship.cpp:1136 — the named field
// is the same number for parsed models) and the bunks are bunks − required
// crew. The creation size reads the chassis block; the reference would size
// from the live aggregate — measured at this pin: no ship's default-outfit
// list carries a "cargo space" outfit (human/ships.txt), so the two are the
// same number at creation, and the outfit-change flows carry the resize
// (resizeHoldForCargoSpace, Ship.cpp:4144-4149). `saved` re-attaches a blob's
// mission allocations (a save's ship entry carries them; the reference
// persists off-world ships' allocations in the "mission cargo"/"mission
// passengers" blocks, PlayerInfo.cpp:5209-5244).
export function createShipHold(
  model: Ship,
  saved?: { missionCargo?: [string, number][]; passengers?: [string, number][] },
): CargoHold {
  const hold = new CargoHold();
  hold.setSize(model.attributes['cargo space'] ?? model.cargoSpace);
  hold.setBunks(model.bunks - model.requiredCrew);
  for (const [name, tons] of saved?.missionCargo ?? []) hold.addMissionCargo(name, tons);
  for (const [name, count] of saved?.passengers ?? []) hold.addPassengers(name, count);
  return hold;
}

export class PlayerInfo {
  pilot: PilotProfile | null = null;
  firstName = '';
  lastName = '';
  date: Date | null = null;
  systemName = '';
  planetName = '';
  account: Account = new Account();
  conditions = new ConditionsStore();
  logbook: BookEntry[] = [];
  specialLogs = new Map<string, Map<string, BookEntry>>();
  startData: StartConditions | null = null;
  // The player's politics — the reference's GameData politics (GameData::
  // GetPolitics()), which the "reputation: " condition provider reads and
  // writes (PlayerInfo.cpp:4724-4739) and every government-reputation site
  // consults. The reference's politics is global game state (shared across
  // pilots); this build's is injected by the app (Game.wirePolitics, over the
  // memoized governments load) and survives clear() the way the other
  // injected fields below do. Null (before the governments load resolves, or
  // in a headless test without one): the provider reads 0 and writes are
  // no-ops — the reference's unknown-government readings.
  politics: Politics | null = null;
  ships: OwnedShip[] = [];
  acceptedMissions: Mission[] = [];
  // The reference's freshlyLoaded (PlayerInfo.h:607 — true from construction
  // until the first Land completes, PlayerInfo.cpp:1870): the landing's
  // visit branch is skipped while it holds (:4930 — `!freshlyLoaded`), so a
  // game resumed from a save does not re-fire the visit dialogs the save
  // already showed. checkLanded clears it at its end, the way Land clears
  // its own. The divergence from the reference's construction-time true: its
  // Land doubles as the load-placement step (the guards at :1811/:1820/
  // :1828 — fines, NPC updates, CreateMissions — all skip while it holds),
  // so the flag is spent by the load itself; this build's resume path does
  // not land (Game.loadGame opens the saved scene directly), so the flag is
  // set by the save-load step (SaveLoad.applySaveBlob) and a new game starts
  // unguarded.
  freshlyLoaded = false;
  // The job list — the reference's PlayerInfo::availableJobs
  // (PlayerInfo.h:566): every JOB mission of the registry that passes
  // CanOffer at the planet the player stands on, rebuilt at every landing
  // (CreateMissions, PlayerInfo.cpp:4839-4876) and cleared at takeoff
  // (:1891-1892 — "Jobs are only available when you are landed"). The
  // planet-menu offer step never picks from this list: the reference's
  // MissionToOffer iterates availableMissions only (:2554-2568), jobs open
  // from the job-board panel.
  availableJobs: Mission[] = [];
  // The job-list sort state (PlayerInfo.h:562-565): the sort type
  // (PlayerInfo.h:70-75 — ABC, PAY, SPEED, CONVENIENT; the reference's
  // default is uninitialized, this model takes the enum's first value), the
  // ascending flag (default true) and the two separation toggles (default
  // false). The reference exposes toggles for all four as panel buttons
  // (MissionPanel.cpp:441-450); this build carries the state and the sort,
  // not the toggle UI.
  availableSortType: 'ABC' | 'PAY' | 'SPEED' | 'CONVENIENT' = 'ABC';
  availableSortAsc = true;
  sortSeparateDeadline = false;
  sortSeparatePossible = false;
  // The random source every roll reads — the reference's global Random
  // generator. The codebase's injection pattern (MissionTimer.ts:196,
  // Phrase.ts:153): tests swap in a deterministic generator.
  rand: () => number = Math.random;
  // Cargo and passengers — the reference's CargoHold, reduced (docs/LIMITS.md).
  // Accepting a mission reserves its cargo and passengers here (CargoHold::
  // AddMissionCargo, CargoHold.cpp:565-576): the reservation occupies the
  // fleet's free cargo space and bunks, so the next mission's HasSpace
  // (Mission.cpp:1074-1089) and the blocked message's "<capacity>" see it.
  // These maps are the FULL fleet-level reservation — the gating and listing
  // record. The physical placement rides the ships' holds (OwnedShip.hold):
  // accept places the mission's share through DistributeCargo's sequence
  // (PlayerInfo.cpp:2130-2155), takeoff retries the unplaced shares and
  // aborts the missions they cannot (distributeCargoAtTakeOff).
  // Completing, failing or aborting releases it (RemoveMissionCargo, :579-584
  // — the fleet hold AND every ship's hold, PlayerInfo.cpp:2868-2872).
  // The reservations are re-derived from the accepted list by
  // syncMissionCargo — a save restore rebuilds them the same way (the
  // reference persists off-world mission cargo, PlayerInfo.cpp:5209-5244;
  // this build's ship blob carries the per-ship allocations).
  missionCargo = new Map<string, { commodity: string; size: number }>();
  missionPassengers = new Map<string, number>();
  // The commodities in the hold — the reference's CargoHold commodities map
  // (CargoHold.h:125). Populated by the trading panel's buys (the reference's
  // TradingPanel::Buy, TradingPanel.cpp:311-340: Cargo().Add + the account +
  // the deferred purchase) and drained by its sells. The require gates do
  // NOT read it — `require <name>` resolves through the outfit registry
  // (MissionAction.cpp:98-105; measured 2026-12-06: Silicon/Lead are outfits
  // defined in harvesting.txt, not commodities) — see meetsRequirements.
  // Commodity space never blocks mission cargo (Mission.cpp:1074-1089: the
  // HasSpace formula adds CommoditiesSize back to Free()).
  commodities = new Map<string, number>();
  // The cost-basis record behind the trading panel's profit column (the
  // reference's PlayerInfo::costBasis, PlayerInfo.cpp:1667-1688): the total
  // credits spent on each commodity still held, per ton averaged by
  // getBasis. Saved with the cargo (the reference's "basis" block,
  // PlayerInfo.cpp:440).
  costBasis = new Map<string, number>();
  // The harvested record (the reference's PlayerInfo::harvested,
  // PlayerInfo.h:581): the (system, outfit) pairs the pilot has learned to
  // harvest — PlayerInfo::Harvest (PlayerInfo.cpp:3655-3659) records the
  // pair when one of the player's ships collects minable-tagged flotsam
  // (Engine.cpp:2775-2780); the reference persists it ("harvested" block,
  // PlayerInfo.cpp:5330-5349, load :512-519). This build's shape: system
  // name → the outfit names harvested there. Its readers in the reference —
  // the map outfitter panel's known-minable catalog (MapOutfitterPanel.cpp:
  // 131-132, :306-311) and the HasMapped/Map minable gates
  // (PlayerInfo.cpp:3200-3231, reached from the "map" GameAction,
  // GameAction.cpp:43-48) — are surfaces this build does not carry, so the
  // record has no reader here (documented, not faked; src/game/Harvest.ts
  // header).
  harvested = new Map<string, Set<string>>();
  // Repair components (SPEC-0030, issue #71): the count the asteroid
  // panel's crafting job fabricates — one per minute, one crew member
  // assigned (AsteroidOps' assignCrew reads the ship's required crew,
  // minimum one; issue #32's crew vision stays research) — and the
  // flight HUD's repair action spends: one component restores 25% of the
  // flagship's maximum hull (applyRepairPart). The reference has no
  // counterpart repair path for the player (docs/LIMITS.md). Saved as an
  // optional count: a blob without the field reads 0.
  repairParts = 0;
  // The fleet's spare-outfit hold — the reference's PlayerInfo::Cargo()
  // (CargoHold::Save/Load persist it, PlayerInfo.cpp:5166, :439): the
  // destination of harvested flotsam (src/game/Harvest.ts), of an uninstall
  // with room for it (uninstallOutfit, OutfitterPanel.cpp:864-875) and of a
  // shop purchase into cargo; the pooled cargo the require gates'
  // CountInCargo reads when landed (MissionAction.cpp:38-44). The reference
  // keeps one hold per ship and pools them at the player's planet; this
  // model keeps every ship with the player (docs/LIMITS.md), so the one hold
  // IS the pool — the per-ship split of OUTFITS has no counterpart (the
  // ships' holds carry the mission cargo and passengers only). Capacity is
  // the fleet's (cargoSpace minus what commodities, mission cargo and the
  // hold's own outfits occupy — the reference's CargoHold::Free(),
  // CargoHold.cpp:175-178); the holds this module clamps against are the
  // PlayerInfo methods, the CargoHold itself stays unlimited (src/game/
  // CargoHold.ts header).
  cargo = new CargoHold();
  // The mass lookup the fleet hold's tonnage reads (the reference reads
  // Outfit::Mass off the stored outfit pointer, CargoHold.cpp:224-229). The
  // app injects the catalog's lookup once it loads (src/app/Game.ts); null
  // reads 0 — the same skip-and-warn the outfit resolution does.
  outfitMassOf: OutfitMassLookup | null = null;
  // The outfit-attribute lookup the owned ships' live attribute aggregate
  // reads (ownedShipAttributes): name → the outfit's flat attributes, the way
  // the reference's Ship::AddOutfit resolves the installed Outfit* against
  // GameData (Ship.cpp:4107-4140 — the outfit object carries its own
  // attributes). The app injects the catalog's lookup once it loads
  // (src/app/Game.ts); null skips the outfit terms — the aggregate then reads
  // the chassis alone, the same skip-and-warn the mass lookup does.
  outfitAttributesOf: ((name: string) => Record<string, number> | undefined) | null = null;
  // Planetary storage (the reference's PlayerInfo::planetaryStorage,
  // PlayerInfo.h:516 — one CargoHold per planet, keyed by the planet pointer;
  // here by the planet name). Storage() hands out the current planet's hold
  // (PlayerInfo.cpp:1651-1656). The destination of an uninstall when the
  // fleet hold has run out of room or the outfit is heavier than every hold
  // (OutfitterPanel.cpp:864-875, :680-700), of the sell-hull flow, and of
  // the reference's takeoff outfit overflow (:2067-2075 — that branch has no
  // counterpart here: the fleet hold is never split onto the ships, so no
  // outfit is ever left behind at takeoff).
  planetaryStorage = new Map<string, CargoHold>();
  // The player-level buy-back stock (the reference's PlayerInfo::stock,
  // PlayerInfo.h:578): outfits sold to the shop since landing, buyable back
  // until takeoff — TakeOff clears it (PlayerInfo.cpp:1895, stock.clear()).
  // The reference's map is name → count with the purchase days in the
  // stockDepreciation record (Depreciation::Buy, Depreciation.cpp:202-227);
  // this reduction keeps one record day per unit in stock, ascending (the
  // oldest unit is the reference's stock Sell's pick, Depreciation.cpp:302-317
  // isStock branch).
  // A negative count — the reference drives stock below zero by buying
  // general shop stock (PlayerInfo.cpp:3612-3637: AddStock's negative path
  // adds to the count without a unit behind it) — has no observable reader
  // here (measured 2026-12-06: every stockCount reader is a "> 0" buyability
  // or label test, OutfitterScreen.ts:429-430/:508/:890/:945, and the
  // buy-back price walks the unit days — a negative count has no unit to
  // price), and this build never drives it: buyOutfit takes a stock unit's
  // day when one exists and today otherwise (takeStockDay), so the count
  // only ever holds real units. Units exist only while in stock.
  stock = new Map<string, number[]>();
  // The systems the pilot has visited (PlayerInfo::visitedSystems): contents
  // known — planets, government, names (the reference's CanView).
  visitedSystems = new Set<string>();
  // The systems the pilot has seen (PlayerInfo::seen): on the star map, but
  // contents unknown. PlayerInfo::Visit marks a system visited and everything
  // within the neighbor distance seen.
  seenSystems = new Set<string>();
  // The planets the pilot has landed on (PlayerInfo::visitedPlanets,
  // PlayerInfo.h:514): Visit(planet) marks them (PlayerInfo.cpp:3159-3164);
  // the "visited planet: " condition reads them (:3065-3068).
  visitedPlanets = new Set<string>();
  // The system / planet the flagship left last (PlayerInfo.h:487-488):
  // SetSystem moves previousSystem (PlayerInfo.cpp:986-991), Land moves
  // previousPlanet (:2106). The "previous system: " / "previous planet: "
  // conditions read them (:4595-4625).
  previousSystem = '';
  previousPlanet = '';
  // How the flagship entered the current system (PlayerInfo.h:489, default
  // SystemEntry::TAKE_OFF): Engine::Place sets TAKE_OFF at takeoff
  // (Engine.cpp:270), the hyperspace exit sets WORMHOLE / JUMP / HYPERDRIVE
  // (Engine.cpp:1835-1837). The "entered system by: " condition reads it
  // (:4592-4594). This build's warp path does not distinguish the jump drive
  // from the hyperdrive at the entry record (documented reduction — the
  // reference reads flagship->IsUsingJumpDrive() there).
  entry = 'takeoff';
  // The location world the mission filters match against (LocationFilter.ts):
  // the app injects it once it holds the universe and planet-facts indexes
  // (Game.ts). Null reads the reference's no-world readings — a filter cannot
  // match (LocationFilter.cpp:346, :636), a pick picks nothing.
  locationContext: import('./LocationFilter').LocationContext | null = null;
  // The system-knowledge resolver the star map's hidden/shrouded gating reads
  // (the app injects it over the universe index — UniverseEntry carries the
  // flags and the links): Visit's neighbor rule (PlayerInfo.cpp:3149-3156 —
  // a hidden neighbor is marked seen only when directly linked), HasSeen's
  // shrouded rules (:3051-3096) and CanView's (:3101-3106). Null keeps the
  // pre-gating readings (every system known and unshrouded).
  systemKnowledge: ((name: string) => { hidden: boolean; shrouded: boolean; links: string[] } | undefined) | null = null;
  // The hop count between two systems over the charted space (the reference's
  // DistanceMap::Days, knowledge-gated): the "hyperjumps to system: " /
  // "hyperjumps to planet: " conditions read it (:4688-4717). The app injects
  // it over the universe index; null reads the reference's no-route -1.
  hyperjumpDistance: ((from: string, to: string) => number) | null = null;
  // The travel plan — the reference's PlayerInfo::TravelPlan, in the
  // reference's order: front() = the final destination, back() = the next
  // system to jump to (AI.cpp:4487 targets the back; PopTravel pops it on
  // arrival, which is what makes multi-jump autopilot chain).
  travelPlan: string[] = [];

  // Create a new player from a start scenario and a pilot.
  new(start: StartConditions, pilot: PilotProfile): void {
    // Clear any previous player.
    this.clear();
    this.pilot = pilot;

    this.startData = start;
    // The reference copies the scenario's date into the player's own Date
    // member (PlayerInfo.cpp:271 `date = start.GetDate()` — `Date date` is a
    // value member, PlayerInfo.h:488, so the assignment copies; the scenario's
    // StartConditions::date is a value member too, StartConditions.h:62). This
    // build's Date is a mutable class, so the copy has to be explicit: binding
    // the scenario's object would let advanceDate move it, and the derived
    // "days since start" provider below would read 0 forever.
    const scenarioDate = start.core.getDate();
    this.date = new Date(scenarioDate.day, scenarioDate.month, scenarioDate.year);
    this.systemName = start.core.getSystem();
    this.planetName = start.core.getPlanet();
    this.account = start.core.getAccounts();

    // Apply the scenario's condition assignments ("set license: Pilot's", ...).
    start.conditions.apply(this.conditions);
    this.pilot.isLoaded = true;
    this.registerDerivedConditions();
  }

  // Derived conditions that missions read ("total ships", "ships: <category>",
  // "ship model: <model>") — resolved from the live fleet, like the reference.
  // The reference registers these in RegisterDerivedConditions, called from
  // both New() and Load() (PlayerInfo.cpp:315) — a save restore registers
  // them the same way (src/game/SaveLoad.ts applySaveBlob).
  registerDerivedConditions(): void {
    this.conditions.provideNamed('total ships', () => this.ships.length);
    this.conditions.providePrefixed('ships: ', (category) =>
      this.ships.filter(s => s.model.category === category).length);
    this.conditions.providePrefixed('ship model: ', (model) =>
      this.ships.filter(s => s.model.name === model).length);
    // The reference's derived "days since start" (PlayerInfo.cpp:4016):
    // `date.DaysSinceEpoch() - StartData().GetDate().DaysSinceEpoch()` — the
    // invalid-start guards read it ("days since start" == 0, the Intro [0
    // Fighter/Drone/Jackal] lines of human/intro missions.txt). The reading is
    // only honest because new() copies the scenario's date (PlayerInfo.cpp:271):
    // advanceDate moves the player's copy, the scenario's date stays put.
    this.conditions.provideNamed('days since start', () => {
      if (!this.date) return 0;
      const startDay = this.startData?.core.getDate()?.daysSinceEpoch() ?? 0;
      return this.date.daysSinceEpoch() - startDay;
    });
    // The reference's "random" condition (PlayerInfo.cpp:4742-4743): a
    // named provider returning Random::Int(100) — a FRESH roll at every
    // evaluation, so a job's `random < 40` gate offers 40% of the time per
    // visit, not always (the unset-name-as-0 reading an unregistered
    // provider would give). Registered in RegisterDerivedConditions like
    // the reference (called from New, PlayerInfo.cpp:280, and Load, :330 —
    // this build's new() and the save restore call it the same way).
    this.conditions.provideNamed('random', () => randomInt(this.rand, 100));
    // The reference's "roll: " prefix provider (PlayerInfo.cpp:4751-4760):
    // "roll: N" returns a fresh Random::Int(N); "roll: <name>" rolls over
    // the named condition's value; a value <= 1 returns 0.
    this.conditions.providePrefixed('roll: ', (name) => {
      const value = isNumber(name) ? Number(name) : this.conditions.get(name);
      if (value <= 1) return 0;
      return randomInt(this.rand, value);
    });
    this.registerGap8Conditions();
  }

  // The derived conditions the gap-#8 whole-tree load needs — the date
  // readers, the account readers/writers, the fleet-space readers, the
  // knowledge readers and the name readers (the reference registers them in
  // the same RegisterDerivedConditions, PlayerInfo.cpp:3985-4794; this build
  // splits them out because the intro scale needed only the fleet trio above).
  // The reference's providers this build does NOT register, and why:
  //   - "combat rating" is a PLAIN condition in the reference too —
  //     HandleEvent writes it on an enemy DISABLE (PlayerInfo.cpp:2894-2901:
  //     rating += (cost + 250000) / 500000, capped at 2e9); the store reads
  //     and writes plain entries, so the read side works (0 until written).
  //     The write path landed with wave 2's disabled state (addCombatRating
  //     below — the flight view calls it on a player-originated DISABLE).
  //   - "event: " / "language: " are plain conditions in the reference (no
  //     provider — verified): campaign events and conversations write them.
  //     The store's plain readings serve; nothing to register.
  //   - "reputation: " is registered below (the wave-4B write side): the
  //     reference's provider (PlayerInfo.cpp:4724-4739) reads and writes the
  //     government's reputation over the injected Politics.
  //   - the flagship/ship attribute families beyond "ship attribute: " (the
  //     reference's ~40 providers, :4092-4650) ride ship mechanics this build
  //     does not model (per-ship holds, bays, parked/destroyed states,
  //     strength); the data's measured readers are covered below or listed
  //     as documented partials in the #8 report.
  private registerGap8Conditions(): void {
    // The date readers (PlayerInfo.cpp:3987-4015) — the "month" / "day"
    // gates of the job files read them.
    this.conditions.provideNamed('day', () => this.date?.day ?? 0);
    this.conditions.provideNamed('month', () => this.date?.month ?? 0);
    this.conditions.provideNamed('year', () => this.date?.year ?? 0);
    this.conditions.providePrefixed('weekday: ', (day) => {
      if (!this.date) return 0;
      const number = this.date.weekdayNumber();
      const names = ['saturday', 'sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday'];
      const index = names.indexOf(day.toLowerCase());
      return index < 0 ? 0 : number === index ? 1 : 0;
    });
    this.conditions.provideNamed('days since year start', () => this.date?.daysSinceYearStart() ?? 0);
    this.conditions.provideNamed('days until year end', () => this.date?.daysUntilYearEnd() ?? 0);
    this.conditions.provideNamed('days since epoch', () => this.date?.daysSinceEpoch() ?? 0);
    // The account readers/writers (PlayerInfo.cpp:4019-4060). The reference
    // clamps to +/- 2^62; the credits setter clamps at 0 like its
    // SetCredits(clamp(value, 0, limit)).
    this.conditions.provideNamed('credits', () => this.account.credits, (value) => {
      this.account.credits = Math.max(0, value);
    });
    this.conditions.provideNamed('credit score', () => this.account.creditScore);
    this.conditions.provideNamed('unpaid mortgages', () => this.account.totalDebt());
    // The salary income map (PlayerInfo.cpp:4049-4059): "salary: <name>"
    // reads the entry, writes set it (the reference's SetSalaryIncome).
    this.conditions.providePrefixed('salary: ',
      (name) => this.account.salaries.get(name) ?? 0,
      (name, value) => this.account.salaries.set(name, value));
    // The read/write government-reputation conditions (PlayerInfo.cpp:
    // 4724-4739): the reference's provider resolves the name against
    // GameData::Governments() — an unknown government reads 0 and its writes
    // are no-ops — and reads/writes the government's reputation through
    // Government::Reputation()/SetReputation(), which delegate to the global
    // politics (Government.cpp:948-980 → Politics::Reputation/SetReputation,
    // Politics.cpp:409-429). The writes in the data are mission trigger
    // blocks and conversation action nodes ("reputation: Avgi" += 10 — the
    // avgi first contact's on-complete; "reputation: Bunrodea" = 0 — the
    // bunrodea mission's on-accept), applied through the condition store's
    // provider setter (ConditionAssignments::Apply, ConditionAssignments.
    // cpp:96-127 → ConditionEntry::operator=, ConditionEntry.cpp:65-93).
    // This build's model is the injected Politics, seeded from each
    // government's `player reputation` (Politics::Reset, Politics.cpp:60-67 —
    // the Politics constructor). Three measured differences from the
    // reference's provider, documented:
    //   - the reference truncates the double reputation to int64 on the read
    //     (the lambda's `-> int64_t` return, PlayerInfo.cpp:4726) — mirrored
    //     with Math.trunc;
    //   - the reference gates on the government's existence (an unknown name
    //     reads 0, writes no-op); Politics carries no existence accessor —
    //     measured: every reputation write in the data tree names a
    //     government governments.txt defines, and the cheats menu's
    //     reputation action already writes arbitrary names to the live
    //     Politics (Cheats.ts:63-75), so the gate has no observable reader
    //     at this pin;
    //   - the reference clamps writes to the government's [min, max]
    //     (Politics::SetReputation, Politics.cpp:424-429); measured: no
    //     government in governments.txt states a reputation max/min (the
    //     defaults are ±the double limits, Government.cpp:213-214), so the
    //     clamp never fires at this pin.
    // The save round-trip ("reputation with" block, PlayerInfo.cpp:5098-5104,
    // loaded into reputationChanges and applied by ApplyChanges, :385-392,
    // :3817-3819) rides in the save blob — SaveLoad's "reputations" field;
    // applySaveBlob writes them back into this politics.
    this.conditions.providePrefixed('reputation: ',
      (name) => (this.politics ? Math.trunc(this.politics.reputation(name)) : 0),
      (name, value) => this.politics?.setReputation(name, value));
    // The fleet-space readers (PlayerInfo.cpp:4294-4318). The reference sums
    // the in-system ships' attributes and holds; this build keeps every ship
    // with the player and pools the holds (docs/LIMITS.md), so the fleet sum
    // is the whole fleet's and the free forms read the pooled hold. The
    // reference's "cargo space" reads each ship's LIVE aggregate
    // (ship->Attributes().Get("cargo space") — :4295-4299), so an installed
    // cargo-space outfit (a Cargo Expansion, +15) moves the reading; this
    // build reads the same aggregate through ownedShipAttributes. The
    // "passenger space" reduction stands: the reference reads the aggregate's
    // "bunks" minus RequiredCrew() (the aggregated "required crew", Ship.cpp:
    // 3688-3696); this build keeps the parsed chassis fields — the crew model
    // the reference's reading rides is not this build's (docs/LIMITS.md).
    this.conditions.provideNamed('cargo space', () =>
      this.ships.reduce((sum, ship) => sum + this.ownedShipAttribute(ship, 'cargo space'), 0));
    this.conditions.provideNamed('passenger space', () =>
      this.ships.reduce((sum, ship) => sum + ship.model.bunks - ship.model.requiredCrew, 0));
    this.conditions.provideNamed('cargo space free', () => this.freeSpace());
    this.conditions.provideNamed('passenger space free', () =>
      this.bunkSpace() - this.missionPassengerCount());
    // The outfit holdings (PlayerInfo.cpp:4388-4417 — the "outfit: " family):
    // the player's cargo, the current planet's storage and every ship's
    // installed list, counted by name. Two reductions, documented: the
    // reference validates the name against GameData::Outfits() first (an
    // undefined outfit reads 0 — no gate in the tree names one, measured),
    // and the per-ship holds carry no outfits in this build (mission cargo
    // and passengers only), so the pooled cargo is the whole spare hold.
    this.conditions.providePrefixed('outfit: ', (name) => {
      let total = this.cargo.get(name);
      const storage = this.planetName ? this.planetaryStorage.get(this.planetName) : undefined;
      if (storage) total += storage.get(name);
      for (const ship of this.ships) total += this.outfitCount(ship, name);
      return total;
    });
    // "ship attribute: " (PlayerInfo.cpp:4196-4207): the sum over owned ships
    // of the ship's LIVE attribute aggregate — the reference's
    // shipAttributeHelper reads ship->Attributes() (the chassis plus every
    // installed outfit, recomputed on every install/uninstall by Ship::
    // AddOutfit, Ship.cpp:4131-4136), × 1000 and rounded for the int64
    // condition (:4106-4116). This build reads the same aggregate through
    // ownedShipAttributes at read time — an outfit bought, sold, uninstalled
    // or installed moves the reading at once (the wave-4B recompute). The
    // × 1000 scaling is the reference's int64 precision artifact; this store
    // carries numbers, so the raw aggregate value is what reads (the data's
    // gates compare signs and relative values — measured: no gate compares a
    // raw attribute literal).
    this.conditions.providePrefixed('ship attribute: ', (attribute) =>
      this.ships.reduce((sum, ship) => sum + this.ownedShipAttribute(ship, attribute), 0));
    // "landing access: " (PlayerInfo.cpp:4669-4672): planet->CanLand(flagship).
    // This build gates no landability (every spec planet is landable,
    // docs/LIMITS.md), so the reading reduces to "the planet is known and the
    // pilot has a flagship" — the location index answers the first half when
    // the app injected it.
    this.conditions.providePrefixed('landing access: ', (planet) => {
      if (!this.flagship()) return 0;
      if (this.locationContext) return this.locationContext.planets.has(planet) ? 1 : 0;
      return 1;
    });
    // The knowledge readers (PlayerInfo.cpp:4654-4672): the visited sets.
    this.conditions.providePrefixed('visited planet: ', (planet) =>
      this.visitedPlanets.has(planet) ? 1 : 0);
    this.conditions.providePrefixed('visited system: ', (system) =>
      this.visitedSystems.has(system) ? 1 : 0);
    // The navigation readers (PlayerInfo.cpp:4673-4717): the charted hop
    // count from the current system. An unknown system or no route reads the
    // reference's -1 (with the no-resolver case reading -1 too — the
    // app injects the resolver over the universe index).
    const hyperspaceTravelDays = (system: string): number => {
      if (!this.hyperjumpDistance || !this.systemName) return -1;
      return this.hyperjumpDistance(this.systemName, system);
    };
    this.conditions.providePrefixed('hyperjumps to system: ', hyperspaceTravelDays);
    this.conditions.providePrefixed('hyperjumps to planet: ', (planet) => {
      const system = this.planetSystemResolver?.(planet);
      if (!system) return -1;
      return hyperspaceTravelDays(system);
    });
    // The entry/previous readers (PlayerInfo.cpp:4592-4625).
    this.conditions.providePrefixed('entered system by: ', (entry) =>
      entry.toLowerCase() === this.entry ? 1 : 0);
    this.conditions.providePrefixed('previous system: ', (system) =>
      system === this.previousSystem ? 1 : 0);
    this.conditions.providePrefixed('previous planet: ', (planet) =>
      planet === this.previousPlanet ? 1 : 0);
    // The name readers (PlayerInfo.cpp:4224-4231): the pilot's name, as the
    // intro's dialog conditions read it ("name: Michael Zahniser").
    this.conditions.providePrefixed('name: ', (name) =>
      name === `${this.firstName} ${this.lastName}`.trim() ? 1 : 0);
    this.conditions.providePrefixed('first name: ', (name) => name === this.firstName ? 1 : 0);
    this.conditions.providePrefixed('last name: ', (name) => name === this.lastName ? 1 : 0);
  }

  clear(): void {
    this.pilot = null;
    this.firstName = '';
    this.lastName = '';
    this.date = null;
    this.systemName = '';
    this.planetName = '';
    this.account = new Account();
    this.conditions = new ConditionsStore();
    this.logbook = [];
    this.specialLogs = new Map();
    this.startData = null;
    this.ships = [];
    this.acceptedMissions = [];
    this.availableJobs = [];
    this.availableSortType = 'ABC';
    this.availableSortAsc = true;
    this.sortSeparateDeadline = false;
    this.sortSeparatePossible = false;
    this.missionCargo = new Map();
    this.missionPassengers = new Map();
    this.commodities = new Map();
    this.costBasis = new Map();
    this.harvested = new Map();
    this.repairParts = 0;
    this.cargo = new CargoHold();
    this.planetaryStorage = new Map();
    this.stock = new Map();
    this.visitedSystems = new Set();
    this.seenSystems = new Set();
    this.visitedPlanets = new Set();
    this.previousSystem = '';
    this.previousPlanet = '';
    this.entry = 'takeoff';
    this.travelPlan = [];
  }

  // --- takeoff ---------------------------------------------------------------

  // The reference's TakeOff clears the buy-back stock (PlayerInfo.cpp:1895,
  // stock.clear()): outfits sold since landing are buyable back only while
  // landed — once the ship leaves, the shop forgets what it bought back. It
  // also clears the available job list (:1891-1892 — "Jobs are only
  // available when you are landed"; the reference clears availableMissions
  // and doneMissions in the same lines — this build's offer list is rebuilt
  // per landing by the offer step, so only the job list needs the clear).
  //
  // The cargo half of TakeOff runs here too: DistributeCargo (:1927) retries
  // the placement of every reservation's unplaced share on the ships' holds,
  // and the leftover block (:2001-2100) aborts the missions whose cargo or
  // passengers still do not fit anywhere — the reference's exact messages,
  // in its order (see distributeCargoAtTakeOff). The rest of TakeOff has no
  // counterpart: the recharge loop rides fuel (docs/LIMITS.md), the
  // crew-firing passes (:1930-1957) ride hired crew (no crew model here —
  // crew is the required crew, so the extra-crew term is always 0), and the
  // carrier logic (:1960-1999) rides bays (Milestone 2+). Planetary storage
  // persists — it is keyed by planet, not by the visit.
  //
  // The NPC spawn conditions are re-evaluated here too: the reference
  // updates them on every flight frame before placing the NPCs' ships
  // (Engine.cpp:284-286), and the escort convoys take off behind the player
  // at this moment — the flight view's spawnMissionNpcs places them.
  takeOff(): TakeOffReport {
    this.stock = new Map();
    this.availableJobs = [];
    const report = this.distributeCargoAtTakeOff();
    // The reference's Engine::Place sets the system entry to TAKE_OFF
    // (Engine.cpp:270) — the flight view's placement after a takeoff. The
    // "entered system by: " condition reads it (:4592-4594).
    this.entry = 'takeoff';
    this.updateMissionNpcs();
    return report;
  }

  // The takeoff's cargo distribution and the leftover block
  // (PlayerInfo.cpp:1927, :2001-2100). Step 1 retries the placement of
  // every reservation's unplaced share — the reservation maps hold the FULL
  // fleet-level reservation (the gating and listing record); the ships'
  // holds carry the placed shares, so the unplaced share is
  // reservation − placed. Step 2 is the reference's leftover block: a
  // mission whose cargo or passengers still cannot be placed aborts, with
  // the reference's messages (visibility-gated, high category); the abort
  // releases the reservation and every ship's allocation of it (the
  // reference's RemoveMission, :2868-2872).
  //
  // The commodity-sale (:2027-2055) and outfit-store/sell (:2056-2076)
  // branches have no counterpart: commodities and the spare-outfit hold stay
  // fleet-level in this build (the #2 reduction — the pool is never split
  // onto the ships), so there is no leftover of either to sell or store, and
  // the report line (:2081-2100) never fires. The crew-firing pass between
  // the distribution and the block (:1930-1957) is inert for the same
  // reason the reference's is often silent: no hired-crew model — the
  // extra-crew term (flagship crew − required crew) is always 0.
  private distributeCargoAtTakeOff(): TakeOffReport {
    const report: TakeOffReport = { aborted: [], messages: [] };
    if (!this.ships.length) return report;

    // (1) The retry pass — DistributeCargo (:2130-2155) over every
    // reservation's unplaced share, in the maps' insertion order (the
    // accept order, the reference's pool iteration order).
    const passengerShares: [string, number][] = [];
    for (const [name, count] of this.missionPassengers) {
      const unplaced = count - this.placedMissionPassengers(name);
      if (unplaced > 0) passengerShares.push([name, unplaced]);
    }
    const cargoShares: [string, number][] = [];
    for (const [name, entry] of this.missionCargo) {
      const unplaced = entry.size - this.placedMissionCargo(name);
      if (unplaced > 0) cargoShares.push([name, unplaced]);
    }
    this.runDistribution(passengerShares, cargoShares);

    // (2) The leftover block (:2001-2025): the missions that still cannot
    // carry their share abort — the cargo pass first, then the passenger
    // pass, each message visibility-gated (IsVisible, :2008/:2017).
    const toRemove: Mission[] = [];
    for (const [name, entry] of this.missionCargo) {
      if (entry.size - this.placedMissionCargo(name) <= 0) continue;
      const mission = this.acceptedMissions.find(m => m.name === name);
      if (!mission) continue;
      if (!mission.invisible)
        report.messages.push({
          text: `Mission "${mission.title}" aborted because you do not have space for the cargo.`,
          category: 'high',
        });
      report.aborted.push({ mission, reason: 'cargo' });
      toRemove.push(mission);
    }
    for (const [name, count] of this.missionPassengers) {
      if (count - this.placedMissionPassengers(name) <= 0) continue;
      const mission = this.acceptedMissions.find(m => m.name === name);
      if (!mission) continue;
      if (!mission.invisible)
        report.messages.push({
          text: `Mission "${mission.title}" aborted because you do not have enough passenger bunks free.`,
          category: 'high',
        });
      report.aborted.push({ mission, reason: 'passengers' });
      toRemove.push(mission);
    }
    for (const mission of new Set(toRemove)) this.removeMissionAtTakeOff(mission);
    return report;
  }

  // The reference's RemoveMission (PlayerInfo.cpp:2857-2874) for the takeoff
  // aborts: the mission leaves the accepted list and its cargo reservations
  // are released — the fleet maps (syncMissionCargo rebuilds them) and every
  // ship's hold (pruneMissionCargo). An already-failed mission takes the
  // reference's Do(ABORT) early return (Mission.cpp:1284-1285 — no ABORT
  // conditions or action) but still leaves the list, so the abort path lifts
  // it directly.
  private removeMissionAtTakeOff(mission: Mission): void {
    this.abortMission(mission);
    if (!this.acceptedMissions.includes(mission)) return;
    const index = this.acceptedMissions.indexOf(mission);
    this.acceptedMissions.splice(index, 1);
    this.syncMissionCargo();
  }

  // DistributeCargo's sequence (PlayerInfo.cpp:2130-2155) over the given
  // shares — mission name → unplaced passengers / tons, in the reference's
  // pass order. The default flagship-space priority is "passengers"
  // (Preferences.cpp:185-186, index 1): passengers go to the flagship first
  // (:2135-2138), then each escort takes what fits — TransferAll's order is
  // passengers, then mission cargo (CargoHold.cpp:481-503) — and the rest
  // goes to the flagship regardless of the priority (:2151-2153). Every
  // placement clamps to the destination (Transfer's clamp, :443-444;
  // TransferPassengers', :466-467), and the source shrinks as placements
  // land (Transfer moves FROM the source hold, :449-450) — each pass
  // carries only what the previous ones could not place.
  //
  // The reduction the reference's filter carries: it skips parked, disabled
  // and off-planet ships (:2144) — this build keeps every owned ship with
  // the player (no parking, docs/LIMITS.md), so the fleet order stands.
  private runDistribution(
    passengerShares: [string, number][],
    cargoShares: [string, number][],
  ): void {
    const ships = this.ships;
    if (!ships.length || (!passengerShares.length && !cargoShares.length)) return;
    const flagship = ships[0];
    // The SetBunks calls (:2133 flagship, :2147 escorts): bunks − crew; no
    // hired-crew model, so the crew is the required crew on every ship.
    flagship.hold.setBunks(flagship.model.bunks - flagship.model.requiredCrew);
    const paxLeft = new Map(passengerShares);
    const cargoLeft = new Map(cargoShares);
    const pass = (hold: CargoHold, withCargo: boolean): void => {
      for (const [name, amount] of paxLeft) {
        const left = this.transferPassengersTo(hold, name, amount);
        if (left > 0) paxLeft.set(name, left);
        else paxLeft.delete(name);
      }
      if (!withCargo) return;
      for (const [name, amount] of cargoLeft) {
        const left = this.transferCargoTo(hold, name, amount);
        if (left > 0) cargoLeft.set(name, left);
        else cargoLeft.delete(name);
      }
    };
    // (a) The priority step: the passengers to the flagship first — the
    // cargo waits for the escorts' pass (:2135-2138).
    pass(flagship.hold, false);
    // (b) The escorts in fleet order: TransferAll — passengers, then cargo.
    for (const ship of ships.slice(1)) {
      ship.hold.setBunks(ship.model.bunks - ship.model.requiredCrew);
      pass(ship.hold, true);
    }
    // (c) The rest to the flagship, regardless of the priority (:2151-2153).
    pass(flagship.hold, true);
  }

  // TransferPassengers' clamp (CargoHold.cpp:458-476): at most the asked
  // amount, at most the destination's free bunks (`to.bunks >= 0` — a ship
  // hold's bunks are set at creation). Places what fits, returns what did
  // not (the share the next destination gets).
  private transferPassengersTo(hold: CargoHold, name: string, amount: number): number {
    if (amount <= 0) return amount;
    const placed = Math.max(0, Math.min(amount, hold.bunksFree()));
    if (placed > 0) hold.addPassengers(name, placed);
    return amount - placed;
  }

  // Transfer's mission-cargo clamp (CargoHold.cpp:431-454): at most the
  // asked tons, at most the destination's Free() (`to.size >= 0` — a ship
  // hold's size is its cargo space). "Don't transfer 0 tons unless that's
  // all that exists" (:445-447): a zero placement leaves no entry.
  private transferCargoTo(hold: CargoHold, name: string, amount: number): number {
    if (amount <= 0) return amount;
    const room = hold.free(this.outfitMassOf ?? (() => 0));
    const placed = Math.max(0, Math.min(amount, room));
    if (placed > 0) hold.addMissionCargo(name, placed);
    return amount - placed;
  }

  // How much of a mission's cargo the ships' holds carry (the placed share —
  // the reservation maps hold the full fleet-level reservation).
  private placedMissionCargo(name: string): number {
    let placed = 0;
    for (const ship of this.ships) placed += ship.hold.getMissionCargo(name);
    return placed;
  }

  // How much of a mission's passengers the ships' holds carry.
  private placedMissionPassengers(name: string): number {
    let placed = 0;
    for (const ship of this.ships) placed += ship.hold.getPassengers(name);
    return placed;
  }

  // The warp arrival's entry record — the reference's EnterSystem reads the
  // flagship's drive at system entry (Engine.cpp:1835-1837: wormhole →
  // WORMHOLE, jump drive → JUMP, else HYPERDRIVE) and stores it
  // (SetSystemEntry, :972-975). This build's warp path carries no per-ship
  // drive model (a jump drive and a hyperdrive both warp here — the
  // documented reduction, Game.onWarp), so every warp arrival records
  // 'hyperdrive'. Headless so the reduction is testable.
  recordWarpEntry(): void {
    this.entry = 'hyperdrive';
  }

  // The wormhole entry's records (SPEC-0046 REQ-0046.5, Engine.cpp:1824-1837):
  // the system entry is recorded WORMHOLE — this build's entry strings carry
  // the reference's names ('wormhole' reads under the "entered system by: "
  // condition) — and the wormhole "planet" the player left through is marked
  // visited, the reference's player.Visit(*it.GetPlanet()) on the wormhole in
  // the system being left. `planetName` is the wormhole's name (the same in
  // both systems — the reference's one named object appears in every linked
  // system).
  recordWormholeEntry(planetName: string | null): void {
    this.entry = 'wormhole';
    if (planetName) this.visitedPlanets.add(planetName);
  }

  // The reference's PlayerInfo::UpdateMissionNPCs (PlayerInfo.cpp:2522-
  // 2526): every accepted mission re-evaluates its NPCs' spawning
  // conditions. Called at takeoff (above), at landing (checkLanded — the
  // reference's Land, PlayerInfo.cpp:1819-1821) and before the flight view
  // places the NPCs (Engine.cpp:284-285).
  updateMissionNpcs(): void {
    for (const mission of this.acceptedMissions) mission.updateNPCs();
  }

  // --- travel ----------------------------------------------------------------

  // Mark a system visited and seen (the reference's PlayerInfo::Visit marks
  // the system and its neighbors seen; the neighbors are the caller's job —
  // the universe layer supplies them).
  visitSystem(name: string): void {
    if (name) {
      this.visitedSystems.add(name);
      this.seenSystems.add(name);
    }
  }

  // The reference's SetSystem (PlayerInfo.cpp:986-991): the current system
  // moves — previousSystem records the old one — and the new one becomes
  // current. The visit marking rides visitCurrentSystem (Game), the way the
  // reference's EnterSystem → Visit chain runs here.
  setSystem(name: string): void {
    if (name && this.systemName && this.systemName !== name) this.previousSystem = this.systemName;
    if (name) this.systemName = name;
  }

  // The planet move: Land records the planet it leaves (PlayerInfo.cpp:2106 —
  // previousPlanet) and Visit(planet) marks the new one visited
  // (:3159-3164). planetName is set here so the two records and the move stay
  // one step.
  landOn(planet: string): void {
    if (!planet) return;
    if (this.planetName && this.planetName !== planet) this.previousPlanet = this.planetName;
    this.planetName = planet;
    this.visitedPlanets.add(planet);
  }

  // Mark a system seen without visiting it (Visit's neighbor marking), under
  // the Visit rule (PlayerInfo.cpp:3149-3156): a hidden neighbor is marked
  // seen only when the visited system links it directly —
  // `if(!neighbor->Hidden() || system.Links().contains(neighbor))`.
  markSeen(name: string): void {
    if (name) this.seenSystems.add(name);
  }

  // The Visit rule's neighbor marking: the rule needs the visited system's
  // links and the neighbor's hidden flag — the knowledge resolver the app
  // injects over the universe index. Without the resolver every neighbor is
  // marked (the pre-gating reading).
  markSeenNeighbor(from: string, neighbor: string): void {
    if (!neighbor) return;
    const knowledge = this.systemKnowledge?.(neighbor);
    if (knowledge && knowledge.hidden) {
      const links = this.systemKnowledge?.(from)?.links ?? [];
      if (!links.includes(neighbor)) return;
    }
    this.seenSystems.add(neighbor);
  }

  // The reference's HasSeen (PlayerInfo.cpp:3051-3096): the current system
  // always; a non-shrouded seen system; a system charted by a visible job or
  // accepted mission (waypoints, marks, stopovers, destination); then the
  // shrouded rules — linked to a viewable system, or within the current
  // system's view range and not hidden; finally KnowsName for the rest. The
  // view-range reduction: this build has no view-range model, so the current
  // system's direct links stand in for VisibleNeighbors (:3088-3094).
  hasSeen(name: string, excludeMissions = false): boolean {
    if (!name) return false;
    if (name === this.systemName) return true;
    const knowledge = this.systemKnowledge?.(name);
    const shrouded = knowledge?.shrouded ?? false;
    if (!shrouded && this.seenSystems.has(name)) return true;
    if (!excludeMissions) {
      const usesSystem = (mission: Mission): boolean => {
        if (mission.invisible) return false;
        if (mission.waypoints.has(name)) return true;
        if (mission.markedSystems.has(name)) return true;
        const systemOf = (planet: string): boolean =>
          this.planetSystemResolver?.(planet) === name;
        for (const stopover of mission.stopovers)
          if (systemOf(stopover)) return true;
        return mission.destination !== '' && systemOf(mission.destination);
      };
      if (this.availableJobs.some(usesSystem)) return true;
      if (this.acceptedMissions.some(usesSystem)) return true;
    }
    if (shrouded) {
      // All systems linked to a system the player can view are visible.
      if (knowledge && knowledge.links.some(link => this.canView(link))) return true;
      // A shrouded system not linked to a viewable system must be visible
      // from the current system (the direct-links reduction above).
      const currentLinks = this.systemKnowledge?.(this.systemName)?.links ?? [];
      if (!currentLinks.includes(name)) return false;
      return !knowledge?.hidden;
    }
    return this.knowsName(name);
  }

  hasVisited(name: string): boolean {
    return this.visitedSystems.has(name);
  }

  // The reference's CanView (PlayerInfo.cpp:3101-3106): a system the player
  // has visited and that is not shrouded shows its contents; the current one
  // always does.
  canView(name: string): boolean {
    if (name === this.systemName) return true;
    const shrouded = this.systemKnowledge?.(name)?.shrouded ?? false;
    return this.visitedSystems.has(name) && !shrouded;
  }

  // The reference's KnowsName (PlayerInfo.cpp:3128-3143): a system counts as
  // known when the pilot can view it, OR when an available job or a visible
  // accepted mission has its destination in it — jobs chart their
  // destinations (:3135-3137). This build has no shroud/hidden gating (every
  // system is indexed), so the only reader is the star map's name rendering;
  // the planet→system resolver is a fetch the app injects once it has the
  // index (Game sets planetSystemResolver after it loads). Without a
  // resolver, knowsName stays canView.
  knowsName(name: string): boolean {
    if (this.canView(name)) return true;
    const resolver = this.planetSystemResolver;
    if (!resolver) return false;
    const charts = (mission: Mission): boolean =>
      mission.destination !== '' && resolver(mission.destination) === name;
    for (const mission of this.availableJobs)
      if (charts(mission)) return true;
    for (const mission of this.acceptedMissions)
      if (!mission.invisible && charts(mission)) return true;
    return false;
  }

  // The planet→system resolver the KnowsName mission half reads (set by the
  // app layer once the index loads; null keeps knowsName at canView).
  planetSystemResolver: ((planet: string) => string | undefined) | null = null;

  // Plot / clear the travel plan (reference order: front = destination,
  // back = next hop).
  setTravelPlan(plan: string[]): void {
    this.travelPlan = [...plan];
  }

  clearTravelPlan(): void {
    this.travelPlan = [];
  }

  hasTravelPlan(): boolean {
    return this.travelPlan.length > 0;
  }

  // The next system to jump to — the plan's back (AI.cpp:4487).
  travelPlanNext(): string | null {
    return this.travelPlan.length > 0 ? this.travelPlan[this.travelPlan.length - 1] : null;
  }

  // The reference's PopTravel, called when the player enters the system that
  // is their current hyperspace target: pops the back hop.
  popTravel(): string | null {
    return this.travelPlan.pop() ?? null;
  }

  isLoaded(): boolean {
    return this.pilot !== null;
  }

  // --- date -----------------------------------------------------------------

  // Advance the in-game date — the reference's PlayerInfo::AdvanceDate,
  // called by Engine::EnterSystem() every time the player enters a system
  // (game start and every hyperspace arrival). The reference also runs the
  // daily events/economy on each advance; those are Milestone 4 (LIMITS.md).
  advanceDate(amount = 1): void {
    this.date?.advance(amount);
  }

  // --- logbook ------------------------------------------------------------

  addLogEntry(entry: BookEntry): void {
    this.logbook.push(entry);
  }

  addSpecialLog(category: string, heading: string, entry: BookEntry): void {
    if (!this.specialLogs.has(category)) this.specialLogs.set(category, new Map());
    this.specialLogs.get(category)!.set(heading, entry);
  }

  // --- fleet and economy ----------------------------------------------------

  // Today, in the reference's day numbering (Date::DaysSinceEpoch) — the day
  // every purchase is recorded under. Without a date (an unloaded player),
  // day 0: purchases and sales stay consistent with each other.
  today(): number {
    return this.date?.daysSinceEpoch() ?? 0;
  }

  // The price of a ship model — the reference's purchase price: the chassis
  // (the listed cost) plus every default outfit at its cost. The reference
  // charges exactly this (PlayerInfo::BuyShip: stockDepreciation.Value(*model)
  // — the reference overload, hull + outfits; a planet's stock sells at full
  // value with no purchase record) and shows it as the ship's "cost"
  // (ShipInfoDisplay: ship.Cost() = base + outfits). Outfits the catalog does
  // not define cannot be priced and are left out (the same skip-and-warn the
  // outfit resolution does).
  shipCost(model: Ship, catalog: Map<string, Outfit>): number {
    let cost = model.cost;
    for (const entry of model.outfits) {
      const outfit = catalog.get(entry.name);
      if (outfit) cost += outfit.cost * entry.count;
    }
    return cost;
  }

  // Whether the given model can be afforded with the current credits.
  canAffordShip(model: Ship, catalog: Map<string, Outfit>): boolean {
    return this.account.credits >= this.shipCost(model, catalog);
  }

  // Buy a ship: deduct its cost (chassis + default outfits) and add it to the
  // fleet. Returns false (and changes nothing) when the player cannot pay.
  // The reference's PlayerInfo::BuyShip also records the purchase day for the
  // chassis and every default outfit (Depreciation::Buy), so a later sale
  // depreciates from that day — recorded here too.
  buyShip(model: Ship, givenName: string, catalog: Map<string, Outfit>): boolean {
    const cost = this.shipCost(model, catalog);
    if (this.account.credits < cost) return false;
    this.account.credits -= cost;
    const day = this.today();
    this.ships.push({
      model,
      givenName,
      outfits: model.outfits.map(o => ({ name: o.name, count: o.count, boughtDay: day })),
      boughtDay: day,
      hold: createShipHold(model),
      // The crew starts at the required crew — the reference's Recharge
      // state at landing (Ship.cpp:3264-3266; SPEC-0043).
      crew: Math.max(1, model.requiredCrew),
    });
    return true;
  }

  // The sale value of an owned ship — the reference's
  // FleetDepreciation().Value(ship, day): the chassis plus every installed
  // outfit, each at its depreciated value. This is the plain "Sell" price
  // (the reference's storeOutfits = false); the "Sell Hull" price is the
  // chassis alone (shipHullSellValue). Outfits the catalog does not define
  // cannot be priced and are left out (the same skip-and-warn the outfit
  // resolution does).
  shipSellValue(owned: OwnedShip, catalog: Map<string, Outfit>): number {
    const day = this.today();
    let value = sellValue(owned.model.cost, owned.boughtDay, day);
    for (const entry of owned.outfits) {
      const outfit = catalog.get(entry.name);
      if (!outfit) continue;
      value += sellValue(outfit.cost, entry.boughtDay, day) * entry.count;
    }
    return value;
  }

  // Sell a ship: pay its depreciated value (chassis + outfits) and remove it
  // from the fleet. The reference's PlayerInfo::SellShip resets the flagship
  // and FlagshipPtr picks the first available ship — here the flagship is
  // ships[0], so removing the flagship promotes the next ship the same way.
  // Returns the proceeds, or null when the ship is not in the fleet.
  //
  // The reference's SellShip(storeOutfits = false) also puts the ship's
  // outfits in the buy-back stock (PlayerInfo.cpp:1404-1408: stock[outfit] +=
  // count, with the stockDepreciation record taking the fleet days,
  // :1393) — so a sold ship's outfits are buyable back until takeoff, the
  // same as an individually sold outfit. The chassis record also moves to
  // stock depreciation (:1393); measured 2026-12-06 (the audit's XS minor):
  // the reference's only reader is the shipyard's buy-back pricing
  // (ShipyardPanel.cpp:338, CanDoBuyButton values the selected ship from
  // StockDepreciation) — this build's shipyard has no buy-back list (buy
  // mode is the planet's stock, sell mode the fleet), so the chassis record
  // has no reader here and is not kept (documented rather than dead code).
  //
  // The reference has no guard against selling the flagship or the last ship
  // (ShipyardPanel::Sell → SellShip checks nothing) — the confirmation dialog
  // is the only thing between the player and a stranded fleet, and it is
  // kept.
  sellShip(owned: OwnedShip, catalog: Map<string, Outfit>): number | null {
    const index = this.ships.indexOf(owned);
    if (index < 0) return null;
    const proceeds = this.shipSellValue(owned, catalog);
    for (const entry of owned.outfits)
      this.addStock(entry.name, entry.count, entry.boughtDay);
    this.account.credits += proceeds;
    this.ships.splice(index, 1);
    return proceeds;
  }

  // The hull-only sale value of an owned ship — the reference's
  // FleetDepreciation().Value(toSell, day, chassisOnly) for the Sell-Hull
  // flow (ShipyardPanel.cpp:459: the pointer overload values the chassis
  // alone, Depreciation.h:58).
  shipHullSellValue(owned: OwnedShip): number {
    return sellValue(owned.model.cost, owned.boughtDay, this.today());
  }

  // Sell the hull of a ship, placing its outfits in the current planet's
  // storage — the reference's ShipyardPanel "Sell Hull" (ShipyardPanel.cpp:
  // 404-469, keys 'r'/'u') → PlayerInfo::SellShip(storeOutfits = true)
  // (PlayerInfo.cpp:1379-1416): the hull alone sells, and the ship's outfits
  // move to Storage() with their entries (:1398-1402). The reference gates
  // the flow on the planet having an outfitter — without one the outfits
  // could not be retrieved, so it downgrades to the plain sale with a warning
  // (ShipyardPanel.cpp:412-417); that gate is the screen's job (it holds the
  // planet). Returns the hull proceeds, or null when the ship is not in the
  // fleet.
  sellShipHull(owned: OwnedShip): number | null {
    const index = this.ships.indexOf(owned);
    if (index < 0) return null;
    const proceeds = this.shipHullSellValue(owned);
    const storage = this.storage();
    for (const entry of owned.outfits)
      storage.add(entry.name, entry.count, entry.boughtDay);
    this.account.credits += proceeds;
    this.ships.splice(index, 1);
    return proceeds;
  }

  // Grant a ship to the fleet without payment — the cheats menu's testing
  // action (docs/LIMITS.md: a testing tool, not reference behavior; the
  // reference's only way in is the money-backed BuyShip). The fleet record
  // mirrors buyShip's: the model's default outfits, bought today.
  grantShip(model: Ship, givenName: string): OwnedShip {
    const day = this.today();
    const owned: OwnedShip = {
      model,
      givenName: givenName || model.name,
      outfits: model.outfits.map(o => ({ name: o.name, count: o.count, boughtDay: day })),
      boughtDay: day,
      hold: createShipHold(model),
      // The crew starts at the required crew — the reference's Recharge
      // state at landing (Ship.cpp:3264-3266; SPEC-0043).
      crew: Math.max(1, model.requiredCrew),
    };
    this.ships.push(owned);
    return owned;
  }

  // How many of an outfit the ship has installed (the reference's
  // Ship::OutfitCount).
  outfitCount(owned: OwnedShip, name: string): number {
    return owned.outfits
      .filter(e => e.name === name)
      .reduce((sum, e) => sum + e.count, 0);
  }

  // The owned ship's live attribute aggregate — the reference's Ship::
  // attributes: the chassis (baseAttributes) plus every installed outfit's
  // attributes × count (the constructor seeds `attributes = baseAttributes`
  // and runs `attributes.Add(*outfit, count)` over the outfit list, Ship.cpp:
  // 1065-1074; Outfit::Add sums each numeric attribute, Outfit.cpp:687-692).
  // The reference maintains the aggregate incrementally — Ship::AddOutfit
  // runs `attributes.Add(*outfit, count)` on every install/uninstall and
  // re-runs CacheAttributes (Ship.cpp:4131-4136); this build derives it from
  // the ship's CURRENT outfit list wherever a reader asks, so an outfit change
  // (the buy/sell/store flows below move owned.outfits) is visible at the next
  // read with no stale aggregate to maintain. Two reference details ride
  // along: the chassis base carries the hardpoint counts the reference seeds
  // into baseAttributes (Ship.cpp:1053-1054 — "gun ports"/"turret mounts"
  // come from the gun/turret lines, not the attributes block), and outfits
  // the catalog does not define are skipped (the reference collects them in
  // undefinedOutfits and warns, Ship.cpp:1076-1081 — this build's lookup
  // simply has no entry for them). Without the injected lookup the aggregate
  // reads the chassis alone.
  ownedShipAttributes(owned: OwnedShip): Map<string, number> {
    const model = owned.model;
    const aggregated = new Map<string, number>(Object.entries(model.attributes ?? {}));
    if (!aggregated.has('gun ports')) aggregated.set('gun ports', model.gunPorts);
    if (!aggregated.has('turret mounts')) aggregated.set('turret mounts', model.turretMounts);
    const resolve = this.outfitAttributesOf;
    if (resolve) {
      for (const entry of owned.outfits) {
        const attributes = resolve(entry.name);
        if (!attributes) continue;
        for (const [key, value] of Object.entries(attributes))
          aggregated.set(key, (aggregated.get(key) ?? 0) + value * entry.count);
      }
    }
    return aggregated;
  }

  // One attribute of the owned ship's live aggregate (the condition providers
  // and the hold resize read it; the reference reads Ship::Attributes().Get /
  // BaseAttributes().Get through the same aggregated Outfit, Ship.cpp:4106-
  // 4116).
  ownedShipAttribute(owned: OwnedShip, key: string): number {
    return this.ownedShipAttributes(owned).get(key) ?? 0;
  }

  // The reference's Ship::AddOutfit cargo-space arm (Ship.cpp:4144-4149): an
  // outfit that carries "cargo space" resizes the ship's hold to the new
  // aggregated value (cargo.SetSize(cache.cargoSpace) — the cache's aggregate,
  // ShipAttributeCache.cpp:58). The hold's setter is the reference's plain
  // assignment (CargoHold::SetSize, CargoHold.cpp:159-163) — contents are not
  // clamped. The outfit-change flows call it after moving the outfit list.
  private resizeHoldForCargoSpace(owned: OwnedShip, outfit: Outfit): void {
    if (!outfit.attributes['cargo space']) return;
    owned.hold.setSize(this.ownedShipAttribute(owned, 'cargo space'));
  }

  // The sale value of one installed outfit — the reference's
  // FleetDepreciation().Value(outfit, day): the depreciated value of the
  // newest acquisition of the name (the reference's fleet record sells the
  // least depreciated items first — Depreciation::Depreciate walks the bins
  // from the newest). Null when the ship has none.
  outfitSellValue(owned: OwnedShip, outfit: Outfit): number | null {
    const entry = this.newestOutfitEntry(owned, outfit.name);
    if (!entry) return null;
    return sellValue(outfit.cost, entry.boughtDay, this.today());
  }

  private newestOutfitEntry(owned: OwnedShip, name: string): OwnedOutfit | null {
    let newest: OwnedOutfit | null = null;
    for (const entry of owned.outfits) {
      if (entry.name !== name) continue;
      if (!newest || entry.boughtDay > newest.boughtDay) newest = entry;
    }
    return newest;
  }

  // Buy and install one outfit on one of the player's ships — the reference's
  // MoveOutfit(Shop → Ship) at quantity 1. The price is the reference's
  // StockDepreciation().Value (OutfitterPanel.cpp:513, 786): an outfit in the
  // buy-back stock prices at its record day; general shop stock (no unit sold
  // here) sells at full price — the stock record's default is full value
  // (Depreciation::DefaultDepreciation, Depreciation.cpp:381-385). The
  // reference's AddStock(-1) moves the stock unit's record day into the fleet
  // record (PlayerInfo.cpp:3630-3635); a general-stock buy has no unit, and
  // the fleet record takes today (Depreciation::Buy's empty-source path with
  // a non-stock destination, Depreciation.cpp:202-227). The install-
  // feasibility check (checkCanBuyAndInstall) is the caller's job — it owns
  // the error messages. Returns false (and changes nothing) when the player
  // cannot pay.
  buyOutfit(owned: OwnedShip, outfit: Outfit): boolean {
    const price = this.stockPrice(outfit);
    if (this.account.credits < price) return false;
    this.account.credits -= price;
    const day = this.takeStockDay(outfit.name) ?? this.today();
    owned.outfits.push({ name: outfit.name, count: 1, boughtDay: day });
    this.resizeHoldForCargoSpace(owned, outfit);
    return true;
  }

  // Sell one installed outfit back to the shop — the reference's
  // MoveOutfit(Ship → Shop) at quantity 1 (OutfitterPanel.cpp:850-862):
  // remove one from the newest acquisition of the name (the fleet record
  // walks newest-first, Depreciation.cpp:320-357), pay its depreciated
  // value, and put it in the buy-back stock carrying that acquisition's day
  // (AddStock(+1) → stockDepreciation.Buy takes the fleet record's newest
  // bin, PlayerInfo.cpp:3621-3626). Returns the refund, or null when the
  // ship has none installed.
  sellOutfit(owned: OwnedShip, outfit: Outfit): number | null {
    const entry = this.newestOutfitEntry(owned, outfit.name);
    if (!entry) return null;
    const refund = sellValue(outfit.cost, entry.boughtDay, this.today());
    entry.count -= 1;
    if (entry.count <= 0) {
      const index = owned.outfits.indexOf(entry);
      if (index >= 0) owned.outfits.splice(index, 1);
    }
    this.resizeHoldForCargoSpace(owned, outfit);
    this.addStock(outfit.name, 1, entry.boughtDay);
    this.account.credits += refund;
    return refund;
  }

  // --- buy-back stock and planetary storage -----------------------------------

  // How many of an outfit the buy-back stock holds (the reference's
  // PlayerInfo::Stock, PlayerInfo.cpp:3603-3608).
  stockCount(name: string): number {
    return this.stock.get(name)?.length ?? 0;
  }

  // The price of buying one outfit — the reference's
  // StockDepreciation().Value(selectedOutfit, day) (OutfitterPanel.cpp:513,
  // 786): the oldest unit in stock prices at its record day (the stock
  // record walks oldest-first, Depreciation::Depreciate isStock branch,
  // Depreciation.cpp:320-357); no unit in stock → full price (the stock
  // default, Depreciation.cpp:381-385).
  stockPrice(outfit: Outfit): number {
    const days = this.stock.get(outfit.name);
    if (!days || days.length === 0) return outfit.cost;
    return sellValue(outfit.cost, days[0], this.today());
  }

  // Transfer outfits into or out of the buy-back stock — the reference's
  // PlayerInfo::AddStock (PlayerInfo.cpp:3612-3637). A positive count puts
  // units in, each carrying the purchase day its transfer is recorded under
  // (the reference's stockDepreciation.Buy); a negative count takes the
  // oldest units out (use takeStockDay to consume their days). The reference
  // resets a negative stock count to zero before adding (the "change your
  // mind about selling it" case, :3617-3618) — with no negative state here
  // there is nothing to reset.
  addStock(name: string, count: number, boughtDay: number): void {
    if (count <= 0) return;
    let days = this.stock.get(name);
    if (!days) {
      days = [];
      this.stock.set(name, days);
    }
    for (let i = 0; i < count; ++i) days.push(boughtDay);
    // The reference's bins are day-ordered (Depreciation's map<int, int>);
    // keep the unit list in the same order so the oldest is first.
    days.sort((a, b) => a - b);
  }

  // Consume the oldest unit in stock and return its record day — the
  // reference's AddStock(-1) → depreciation.Buy(outfit, day,
  // &stockDepreciation) takes the stock record's oldest bin (Depreciation::
  // Sell, Depreciation.cpp:302-317, isStock branch) and hands the day to the
  // fleet record. Null when the stock holds no unit (a general-stock buy —
  // the fleet record then takes today, Depreciation.cpp:202-227).
  takeStockDay(name: string): number | null {
    const days = this.stock.get(name);
    if (!days || days.length === 0) return null;
    const day = days.shift()!;
    if (days.length === 0) this.stock.delete(name);
    return day;
  }

  // The current planet's planetary storage — the reference's PlayerInfo::
  // Storage (PlayerInfo.cpp:1651-1656): one hold per planet, created on
  // first use. The reference asserts a planet is set ("can't get planetary
  // storage in-flight"); every flow here runs landed.
  storage(): CargoHold {
    let hold = this.planetaryStorage.get(this.planetName);
    if (!hold) {
      hold = new CargoHold();
      this.planetaryStorage.set(this.planetName, hold);
    }
    return hold;
  }

  // Uninstall one outfit from a ship — the reference's MoveOutfit(Ship →
  // Cargo) at quantity 1 (OutfitterPanel.cpp:864-875): the fleet hold takes
  // the unit while it has room for its mass (`FreePrecise() > Mass()`,
  // :866-867); when it runs out of room the unit goes to the current
  // planet's storage — the reference switches toLocation to Storage there
  // and every further unit follows (:870-873). The 'u' gate's largest-hold
  // condition rides the same method: CanMoveOutfit's Cargo placement refuses
  // an outfit heavier than every hold (:680-700 — "your fleet's largest
  // cargo hold only has X"), and HandleShortcuts' 'u' falls back to the
  // storage move (:1480-1488), so an over-heavy unit never reaches the
  // cargo attempt. The ship's bound check (ShipCanRemove) is the caller's
  // job (the screen owns the error messages). The acquisition day travels
  // with the entry (see CargoHold.ts). Returns false when the ship has none.
  uninstallOutfit(owned: OwnedShip, outfit: Outfit): boolean {
    const entry = this.newestOutfitEntry(owned, outfit.name);
    if (!entry) return false;
    const day = entry.boughtDay;
    entry.count -= 1;
    if (entry.count <= 0) {
      const index = owned.outfits.indexOf(entry);
      if (index >= 0) owned.outfits.splice(index, 1);
    }
    this.resizeHoldForCargoSpace(owned, outfit);
    const mass = this.outfitMassOf?.(outfit.name) ?? 0;
    const room = this.freeSpacePrecise();
    const fitsAnyHold = mass <= 0 || mass <= this.largestCargoHold();
    if (fitsAnyHold && room > mass) this.cargo.add(outfit.name, 1, day);
    else this.storage().add(outfit.name, 1, day);
    return true;
  }

  // Install one outfit from the fleet cargo hold onto a ship — the
  // reference's MoveOutfit(Cargo → Ship) at quantity 1
  // (OutfitterPanel.cpp:960-981): the hold gives up the unit (hold.Remove
  // clamps to the held amount, :970-972) and the ship installs it; no money
  // moves (the reference's money check lives in the Shop source case). The
  // entry carries the stored acquisition day. The install-feasibility check
  // (checkCanInstall) is the caller's job. Returns false when the fleet hold
  // holds none.
  installFromCargo(owned: OwnedShip, outfit: Outfit): boolean {
    if (this.cargo.get(outfit.name) <= 0) return false;
    const [entry] = this.cargo.remove(outfit.name, 1);
    owned.outfits.push({ name: outfit.name, count: 1, boughtDay: entry.boughtDay });
    this.resizeHoldForCargoSpace(owned, outfit);
    return true;
  }

  // Install one outfit from the current planet's storage onto a ship — the
  // reference's MoveOutfit(Storage → Ship) at quantity 1
  // (OutfitterPanel.cpp:958-980): no money moves (the reference's money check
  // lives in the Shop source case), and the entry carries the stored
  // acquisition day. The install-feasibility check (checkCanInstall) is the
  // caller's job. Returns false when the storage holds none.
  installFromStorage(owned: OwnedShip, outfit: Outfit): boolean {
    const hold = this.storage();
    if (hold.get(outfit.name) <= 0) return false;
    const [entry] = hold.remove(outfit.name, 1);
    owned.outfits.push({ name: outfit.name, count: 1, boughtDay: entry.boughtDay });
    this.resizeHoldForCargoSpace(owned, outfit);
    return true;
  }

  // Sell outfits from the current planet's storage back to the shop — the
  // reference's MoveOutfit(Storage → Shop) (OutfitterPanel.cpp:946-953):
  // remove up to the count, pay FleetDepreciation().Value(outfit, day, count)
  // — the fleet record walks newest-first (Depreciation.cpp:320-357) — and
  // AddStock the removed units. Our storage entries carry the days, so each
  // unit prices at its own day and moves into stock with it. Returns the
  // refund, or null when the storage holds none.
  sellFromStorage(outfit: Outfit, count = 1): number | null {
    const hold = this.storage();
    if (hold.get(outfit.name) <= 0) return null;
    const removed = hold.remove(outfit.name, count);
    let refund = 0;
    for (const entry of removed) {
      refund += sellValue(outfit.cost, entry.boughtDay, this.today()) * entry.count;
      this.addStock(outfit.name, entry.count, entry.boughtDay);
    }
    this.account.credits += refund;
    return refund;
  }

  // Sell outfits from the fleet cargo hold back to the shop — the reference's
  // MoveOutfit(Cargo → Shop) (OutfitterPanel.cpp:951-958): remove up to the
  // count (hold.Remove), pay FleetDepreciation().Value(outfit, day, count)
  // and AddStock the removed units. The 's' shortcut tries cargo first, then
  // storage, then the ships (HandleShortcuts, :1449-1456). Our hold entries
  // carry the days, so each unit prices at its own day and moves into stock
  // with it (the sellFromStorage pattern). Returns the refund, or null when
  // the fleet hold holds none.
  sellFromCargo(outfit: Outfit, count = 1): number | null {
    if (this.cargo.get(outfit.name) <= 0) return null;
    const removed = this.cargo.remove(outfit.name, count);
    let refund = 0;
    for (const entry of removed) {
      refund += sellValue(outfit.cost, entry.boughtDay, this.today()) * entry.count;
      this.addStock(outfit.name, entry.count, entry.boughtDay);
    }
    this.account.credits += refund;
    return refund;
  }

  // Buy a license — the reference's special license case (OutfitterPanel::
  // MoveOutfit): a license is never installed on a ship; buying one pays the
  // cost and records the "license: <root>" condition (the reference's
  // PlayerInfo::AddLicense). The root is the name without the " License"
  // suffix (OutfitterPanel::LicenseRoot). Returns false when the player
  // cannot pay.
  buyLicense(outfit: Outfit): boolean {
    if (this.account.credits < outfit.cost) return false;
    this.account.credits -= outfit.cost;
    const root = licenseRoot(outfit.name);
    if (root !== null) this.conditions.add(`license: ${root}`, 1);
    return true;
  }

  // Add harvested outfits to the fleet hold — the reference's
  // CargoHold::Add(const Outfit*, amount) clamp (CargoHold.cpp:523-537): at
  // most floor(FreePrecise / mass) fit; a mass-0 outfit fits anything. The
  // units carry today as their acquisition day (the reference's
  // Depreciation::Buy records the purchase day; the hold itself is
  // unlimited — the clamp lives here, src/game/CargoHold.ts header).
  addHarvestedOutfit(outfit: string, count: number): number {
    const mass = this.outfitMassOf?.(outfit) ?? 0;
    let amount = count;
    if (mass > 0)
      amount = Math.max(0, Math.min(count, Math.floor(this.freeSpacePrecise() / mass)));
    return this.cargo.add(outfit, amount, this.today());
  }

  // The reference's PlayerInfo::Harvest (PlayerInfo.cpp:3655-3659): record
  // that the pilot knows this outfit is harvestable in the current system —
  // the (system, outfit) pair the reference's harvested set carries. The
  // reference gates on `type && system` (a known outfit and a known system);
  // this build's callers pass a real outfit name and the view's system. The
  // record's readers are the surfaces this build does not carry (the field
  // note above); the write side and the save round-trip are the deliverable.
  recordHarvest(outfit: string): void {
    if (!outfit || !this.systemName) return;
    let set = this.harvested.get(this.systemName);
    if (!set) {
      set = new Set();
      this.harvested.set(this.systemName, set);
    }
    set.add(outfit);
  }

  // --- combat rating ----------------------------------------------------------

  // The reference's PlayerInfo::HandleEvent combat-rating arm
  // (PlayerInfo.cpp:2891-2901): disabling a ship that is not the player's own
  // writes the rating —
  //   rating = min(2e9, rating + (target.Cost() + 250000) / 500000)
  // with the integer division the reference's int64 arithmetic performs. The
  // gates the reference reads there: the event's actor government is the
  // player's (the caller's actorIsPlayer — the flight view passes it) and the
  // target is not the player's own ship (!event.Target()->IsYours() — traffic
  // ships never are). "Cost" is Ship::Cost() (Ship.cpp:1612-1615): the
  // aggregated attributes' cost (Ship.cpp:1065-1074 — the chassis plus every
  // default outfit's cost × count); the flight view sums it at spawn
  // (Traffic.ts totalCostFor) and passes the total. The rating is a plain
  // condition entry — the reference persists it through the conditions store
  // (PlayerInfo::Save), and so does this build's blob (SaveLoad.ts
  // conditions).
  addCombatRating(cost: number): void {
    const maxRating = 2_000_000_000;
    const gain = Math.trunc((cost + 250000) / 500000);
    const rating = this.conditions.get('combat rating');
    this.conditions.set('combat rating', Math.min(maxRating, rating + gain));
  }

  // --- licenses ---------------------------------------------------------------

  // The reference's PlayerInfo::HasLicense (PlayerInfo.cpp:1173): the license
  // set. Licenses are recorded as the "license: <root>" condition — the same
  // store the reference's "license: " condition prefix reads through
  // (PlayerInfo.cpp:4067) and the start scenario sets ("license: Pilot's").
  hasLicense(name: string): boolean {
    return this.conditions.has(`license: ${name}`);
  }

  // The reference's PlayerInfo::AddLicense (PlayerInfo.cpp:1159) — a set
  // insert; the condition store's value 1 is that membership.
  addLicense(name: string): void {
    this.conditions.set(`license: ${name}`, 1);
  }

  // The reference's PlayerInfo::RemoveLicense (PlayerInfo.cpp:1166) — value 0
  // deletes the condition entry (ConditionsStore.set).
  removeLicense(name: string): void {
    this.conditions.set(`license: ${name}`, 0);
  }

  // Pay for and acquire licenses — the license step of the reference's
  // ShipyardPanel::BuyShip (ShipyardPanel.cpp:476-483) and
  // OutfitterPanel::DoMoveOutfit (OutfitterPanel.cpp:737-743): deduct the
  // license cost and record every license the player does not hold. Returns
  // false (and changes nothing) when the player cannot pay.
  buyLicenses(licenses: string[], cost: number): boolean {
    if (this.account.credits < cost) return false;
    this.account.credits -= cost;
    for (const name of licenses) {
      if (!this.hasLicense(name)) this.addLicense(name);
    }
    return true;
  }

  flagship(): OwnedShip | null {
    return this.ships[0] ?? null;
  }

  // --- missions ────────────────────────────────────────────────────────────

  // The reference's system-entry mission routing: the flagship's hyperspace
  // arrival pushes ShipEvent::JUMP (Engine.cpp:491-495); PlayerInfo::
  // HandleEvent routes it to every accepted mission (PlayerInfo.cpp:
  // 2903-2904); Mission::Do erases the waypoint and inserts into
  // visitedWaypoints, runs `on waypoint` when the set empties, then runs
  // the "on enter" action (Mission.cpp:1462-1477). The flight view calls
  // this at the warp arrival (Game.ts onWarp), after the player's system
  // is set.
  enterSystem(system: string): void {
    for (const mission of [...this.acceptedMissions]) {
      if (mission.takeWaypoint(system)) {
        // Do(WAYPOINT): the action runs only when the entered waypoint was
        // the mission's last (Mission.cpp:1286-1287); the trigger writes
        // no conditions.
        if (mission.waypoints.size === 0 && mission.onWaypoint
          && this.actionCanRun(mission.onWaypoint, mission.isFailedNow(this)))
          this.applyMissionAction(mission, mission.onWaypoint);
      }
      // "on enter" — once per action (Mission::Enter, Mission.cpp:1848-
      // 1869); when an action performed, the NPC spawn states
      // re-evaluate (Mission.cpp:1475-1476).
      if (mission.enter(system,
        (action) => this.applyMissionAction(mission, action),
        (action) => this.actionCanRun(action, mission.isFailedNow(this))))
        mission.updateNPCs();
    }
  }

  // Accept a mission: apply the on-accept conditions (": offered" +1, ": active"
  // +1) and the on-accept action's logs. Mirrors the reference's Mission::Do
  // (ACCEPT) + MissionCallback(ACCEPT). The mission is tracked as accepted.
  // `jumps` — when the mission carries a relative deadline, the jump count
  // from source to destination resolves it (the reference's CacheMissionInformation
  // at accept, Mission.cpp:1323, 1639-1640); the caller (the app) computes it
  // from the star map, the tests pass it directly.
  acceptMission(mission: Mission, jumps: number | null = null): void {
    this.conditions.add(`${mission.name}: offered`, 1);
    this.conditions.add(`${mission.name}: active`, 1);
    mission.resolveRelativeDeadline(this.date, jumps);
    // Instantiate the mission's timers — the random wait-time variance
    // rolls here (the reference's Mission::Instantiate, Mission.cpp:1713-
    // 1715 → MissionTimer::Instantiate, MissionTimer.cpp:239-242; the
    // reference rolls it at offer time — see Mission.instantiateTimers for
    // this model's reduction).
    mission.instantiateTimers();
    // Instantiate the mission's NPCs — the reference's Mission::Instantiate
    // NPC loop (Mission.cpp:1697-1707): each block picks its home system
    // (the block's `system`, else this origin) and fills "<npc>"/
    // "<npc model>" (NPC.cpp:704-708). The reference instantiates at offer
    // time; offer and accept share one planet visit, so the origin system
    // is the player's current one.
    mission.instantiateNPCs(this.systemName);
    // The reference's Instantiate waypoint resolution (Mission.cpp:1528-
    // 1538): a waypoint that is the player's system is already visited.
    // (The filter forms resolve there too — not modeled, the parse warns.)
    mission.takeWaypoint(this.systemName);
    // The tracked-NPC recalculation (CacheMissionInformation at ACCEPT,
    // Mission.cpp:1323-1325 → PlayerInfo.cpp:2273-2275): instantiateNPCs
    // placed the ships into their home systems, so a "tracked" NPC's
    // system is on the map from here on.
    mission.recalculateTrackedSystems();
    mission.onAccept.apply(
      (entry) => this.addLogEntry(entry),
      (cat, heading, entry) => this.addSpecialLog(cat, heading, entry),
      this.conditions,
    );
    const alreadyAccepted = this.acceptedMissions.some(m => m.name === mission.name);
    if (!alreadyAccepted) {
      this.acceptedMissions.push(mission);
    }
    // The reference reserves the mission's cargo and passengers right here
    // (PlayerInfo::MissionCallback ACCEPT → cargo.AddMissionCargo, :2806-2814
    // — the fleet hold, landed; the flagship's hold when accepted in flight,
    // :2810-2812). This build keeps the reservation in the fleet-level maps
    // (the gating and listing record) AND places the mission's share on the
    // ships' holds right here, through DistributeCargo's sequence — the
    // reference places per-ship at takeoff (:1927); this build's ships carry
    // their allocation from the moment of accept (takeoff retries whatever
    // did not fit and aborts the missions it cannot).
    this.syncMissionCargo();
    if (!alreadyAccepted) this.placeAcceptedMission(mission);
  }

  // Place a just-accepted mission's share on the ships' holds — the
  // DistributeCargo sequence (runDistribution) over the mission's own
  // passengers and cargo tons. AddMissionCargo's order: the cargo tons and
  // the passengers, an entry existing even at zero tons when the mission
  // defines a cargo string (CargoHold.cpp:565-576) — the zero-ton entry
  // rides the reservation map (the listing reads it); the placement itself
  // transfers nothing at zero (Transfer's "don't transfer 0 tons" rule,
  // :445-447).
  private placeAcceptedMission(mission: Mission): void {
    const passengerShares: [string, number][] =
      mission.passengers > 0 ? [[mission.name, mission.passengers]] : [];
    const cargoShares: [string, number][] =
      mission.cargoName ? [[mission.name, mission.cargoSize]] : [];
    this.runDistribution(passengerShares, cargoShares);
  }

  // Decline a mission: apply the on-decline conditions (": offered" +1,
  // ": declined" +1) and the on-decline action. Mirrors the reference's
  // Mission::Do(DECLINE) + MissionCallback(DECLINE).
  declineMission(mission: Mission): void {
    this.conditions.add(`${mission.name}: offered`, 1);
    this.conditions.add(`${mission.name}: declined`, 1);
    if (mission.onDecline) {
      mission.onDecline.apply(
        (entry) => this.addLogEntry(entry),
        (cat, heading, entry) => this.addSpecialLog(cat, heading, entry),
        this.conditions,
      );
    }
  }

  // --- the job board (the reference's availableJobs lifecycle) -------------

  // The reference's CreateMissions job half (PlayerInfo.cpp:4839-4876), run
  // at every landing (Land :1827-1829) and once at game start (New :287-
  // 288): the available job list is rebuilt from the mission registry. A
  // planet whose port lacks the JobBoard service skips every JOB mission
  // (:4846-4850, skipJobs); every registry mission that passes CanOffer is
  // instantiated into the list (:4852-4860) — so a `random <` gate re-throws
  // its roll at every visit, and the passenger/cargo counts re-roll from
  // their parsed bases (Mission.instantiateRandom). The reference instantiates
  // a fresh copy per visit; this model's missions are shared pool entries, so
  // the instantiation recomputes from the parsed base — the observable
  // outcome (fresh roll and counts per visit) is the same. The in-flight
  // locations (boarding/assisting/entering/transition) never reach this list
  // in the reference either (:4847-4849); they are not offer surfaces here.
  createJobs(planet: string, hasJobBoard: boolean, registry: Mission[]): void {
    this.availableJobs = [];
    if (hasJobBoard) {
      const origin = this.planetSystemResolver?.(planet) ?? null;
      for (const mission of registry) {
        if (mission.location !== 'job') continue;
        if (mission.invalidReason !== null) continue;
        if (!mission.canOfferAt(planet, this)) continue;
        mission.instantiateRandom(this.rand);
        // The reference's Instantiate location half runs here too (Mission.
        // cpp:1527-1568 — CreateMissions instantiates every passer): the
        // waypoint/stopover/destination filters pick at random. A pick that
        // fails fails the instantiation and the reference drops it
        // (:4858-4859 — IsFailed check); the template keeps its non-failed
        // state, so the next visit retries.
        if (!mission.instantiateLocation(origin, this.locationContext)) continue;
        // The reference recalculates the tracked systems and drops an
        // instantiation that failed (:4858-4859): a mission that just
        // passed canOfferAt is not failed, and no job block carries a
        // "tracked" personality NPC (measured 2026-12-06), so the recalc
        // is a no-op here.
        this.availableJobs.push(mission);
      }
    }
    this.sortAvailableJobs();
  }

  // The reference's SortAvailable (PlayerInfo.cpp:2392-2512): the job list's
  // ordering. The deadline and can-accept separations run first (when
  // toggled, :2417-2430 — the comparator's `availableSortAsc` returns are
  // mirrored as written, including the interaction with the final reverse),
  // then the sort type's rung with its tiebreakers falling through:
  // CONVENIENT (:2435-2451 — destinations the accepted missions already
  // reach; the CONVENIENT pre-pass counts destination and system pointers
  // over the accepted visible missions, :2396-2413) → SPEED (:2453-2477 —
  // fewer jumps; the comparator's '>' carries the reference's own comment,
  // "Lower values are better, so this '>' is not '<' as expected", :2459)
  // → PAY (:2479-2487 — DisplayedPayment) → ABC (:2489-2494 — display
  // name). The final UUID tiebreak (:2496-2497) has no counterpart: JS's
  // sort is stable, so equal missions keep the list order. The
  // planet→system resolver feeds the CONVENIENT pre-pass; it is injected
  // the way knowsName's is.
  sortAvailableJobs(planetSystem?: (planet: string) => string | undefined): void {
    const destinations = new Set<string>();
    if (this.availableSortType === 'CONVENIENT') {
      const add = (planet: string): void => {
        if (!planet) return;
        destinations.add(planet);
        const system = planetSystem?.(planet);
        if (system) destinations.add(system);
      };
      for (const mission of this.acceptedMissions) {
        if (mission.invisible) continue;
        add(mission.destination);
        for (const stopover of mission.stopovers) add(stopover);
        for (const waypoint of mission.waypoints) destinations.add(waypoint);
      }
    }
    const asc = this.availableSortAsc;
    const separateDeadline = this.sortSeparateDeadline;
    const separatePossible = this.sortSeparatePossible;
    const sortType = this.availableSortType;
    this.availableJobs.sort((lhs, rhs) => {
      if (separateDeadline) {
        if (!lhs.deadline && rhs.deadline) return asc ? -1 : 1;
        if (lhs.deadline && !rhs.deadline) return asc ? 1 : -1;
      }
      if (separatePossible) {
        const lhsAccepts = lhs.canAccept(this);
        const rhsAccepts = rhs.canAccept(this);
        if (lhsAccepts && !rhsAccepts) return asc ? -1 : 1;
        if (!lhsAccepts && rhsAccepts) return asc ? 1 : -1;
      }
      if (sortType === 'CONVENIENT') {
        const lSystem = planetSystem?.(lhs.destination);
        const rSystem = planetSystem?.(rhs.destination);
        const lConvenient = (destinations.has(lhs.destination) ? 1 : 0)
          + (lSystem && destinations.has(lSystem) ? 1 : 0);
        const rConvenient = (destinations.has(rhs.destination) ? 1 : 0)
          + (rSystem && destinations.has(rSystem) ? 1 : 0);
        if (lConvenient < rConvenient) return -1;
        if (lConvenient > rConvenient) return 1;
        // Equal: fall through to the SPEED rung.
      }
      if (sortType === 'CONVENIENT' || sortType === 'SPEED') {
        // A null expectedJumps (the app has not computed a charted route
        // yet) reads as the reference's -1: an indeterminable path.
        const lJumps = lhs.expectedJumps ?? -1;
        const rJumps = rhs.expectedJumps ?? -1;
        if (lJumps !== rJumps) {
          if (lJumps > 0 && rJumps > 0) return lJumps > rJumps ? -1 : 1;
          return lJumps < rJumps ? -1 : 1;
        }
        // Equal: fall through to the PAY rung.
      }
      if (sortType !== 'ABC') {
        const lPay = lhs.displayedPayment();
        const rPay = rhs.displayedPayment();
        if (lPay < rPay) return -1;
        if (lPay > rPay) return 1;
        // Equal: fall through to the ABC rung.
      }
      const lName = lhs.title;
      const rName = rhs.title;
      if (lName < rName) return -1;
      if (lName > rName) return 1;
      return 0;
    });
    if (!asc) this.availableJobs.reverse();
  }

  // Accept a job from the available list — the reference's AcceptJob
  // (PlayerInfo.cpp:2531-2547): the mission leaves availableJobs for the
  // accepted list, its cargo and passengers are reserved (AddMissionCargo),
  // the OFFER and ACCEPT triggers run (a JOB's OFFER shows no dialog,
  // Mission.cpp:1340-1341 — the on-offer conversation never opens for a
  // job), a mission that failed at acceptance is removed at once, and the
  // list re-sorts ("might not have cargo anymore", :2544). The reference
  // splices a unique mission (repeat == 1, Mission.cpp:1252-1255) to the
  // front of the accepted list and the rest to the back; 733 of the 734
  // job blocks carry the unlimited `repeat` (measured 2026-12-06), so
  // acceptMission's push-to-back is the placement for the shapes that
  // exist. A second acceptance of an unlimited job re-runs the triggers
  // but cannot double the list entry — this model's shared pool objects
  // have no instance split (the reference would hold two copies).
  acceptJob(mission: Mission): void {
    const index = this.availableJobs.indexOf(mission);
    if (index < 0) return;
    this.availableJobs.splice(index, 1);
    this.acceptMission(mission);
    if (mission.isFailedNow(this)) this.failMission(mission);
    this.sortAvailableJobs();
  }

  // Complete a mission: apply the on-complete conditions (": active" −1,
  // ": done" +1) and the on-complete action — the payment lands in the
  // account, the logs in the logbook, the condition assignments in the store
  // (Mission::Do(COMPLETE) + RemoveMission, Mission.cpp:1334-1335, 2857).
  // Returns the on-complete conversation (by name or inline node) for the
  // caller to display — the reference shows it through the mission action's
  // conversation (MissionAction.cpp:322-334).
  completeMission(mission: Mission): MissionCompletion {
    this.conditions.add(`${mission.name}: active`, -1);
    this.conditions.add(`${mission.name}: done`, 1);
    const onComplete = mission.onComplete;
    if (onComplete) {
      // The reference clamps the balance at zero for a negative payment
      // (GameAction.cpp:451-466); the payment is the instantiated amount
      // (GameAction.paid — the payload-scaled form of GameAction.cpp:547).
      if (onComplete.paid() !== 0) this.account.credits += onComplete.paid();
      onComplete.apply(
        (entry) => this.addLogEntry(entry),
        (cat, heading, entry) => this.addSpecialLog(cat, heading, entry),
        this.conditions,
      );
    }
    mission.completed = true;
    const index = this.acceptedMissions.findIndex(m => m === mission || m.name === mission.name);
    if (index >= 0) this.acceptedMissions.splice(index, 1);
    // RemoveMission releases the mission's cargo and passengers
    // (CargoHold::RemoveMissionCargo, CargoHold.cpp:579-584).
    this.syncMissionCargo();
    return {
      conversationName: mission.onCompleteConversation,
      conversationNode: mission.onCompleteConversationNode,
    };
  }

  // Fail a mission: apply the on-fail conditions (": active" −1, ": failed" +1)
  // and the on-fail action (Mission::Do(FAIL), Mission.cpp:1301-1302). The
  // failed flag (a passed deadline, a fail action) is already on the mission.
  failMission(mission: Mission): void {
    mission.failed = true;
    this.conditions.add(`${mission.name}: active`, -1);
    this.conditions.add(`${mission.name}: failed`, 1);
    if (mission.onFail) {
      mission.onFail.apply(
        (entry) => this.addLogEntry(entry),
        (cat, heading, entry) => this.addSpecialLog(cat, heading, entry),
        this.conditions,
      );
    }
    const index = this.acceptedMissions.findIndex(m => m === mission || m.name === mission.name);
    if (index >= 0) this.acceptedMissions.splice(index, 1);
    // RemoveMission releases the mission's cargo and passengers
    // (CargoHold::RemoveMissionCargo, CargoHold.cpp:579-584).
    this.syncMissionCargo();
  }

  // Abort a mission — the reference's Mission::Do(ABORT) + RemoveMission
  // (Mission.cpp:1284-1310, 2857): an already-failed mission is a no-op;
  // otherwise --active, ++aborted and ++failed (the legacy-compat flag the
  // reference keeps setting, :1306-1310), and the on-abort action — falling
  // back to the on-fail action when the mission carries no on-abort
  // (:1289-1294, the backwards-compat path). The mission leaves the accepted
  // list; the failed flag goes on it too, so a re-offer is closed like the
  // reference's repeat cap closes it.
  abortMission(mission: Mission): void {
    if (mission.isFailedNow(this)) return;
    this.conditions.add(`${mission.name}: active`, -1);
    this.conditions.add(`${mission.name}: aborted`, 1);
    this.conditions.add(`${mission.name}: failed`, 1);
    const action = mission.onAbort ?? mission.onFail;
    if (action) {
      action.apply(
        (entry) => this.addLogEntry(entry),
        (cat, heading, entry) => this.addSpecialLog(cat, heading, entry),
        this.conditions,
      );
    }
    mission.failed = true;
    const index = this.acceptedMissions.findIndex(m => m === mission || m.name === mission.name);
    if (index >= 0) this.acceptedMissions.splice(index, 1);
    // RemoveMission releases the mission's cargo and passengers
    // (CargoHold::RemoveMissionCargo, CargoHold.cpp:579-584).
    this.syncMissionCargo();
  }

  // The landing step — the reference's PlayerInfo::StepMissions mission loop
  // (PlayerInfo.cpp:4890-4968), reduced to this model's triggers: per accepted
  // mission, a failed mission fails (": failed"), a completable one completes
  // (": done" + payment + conversation), and one that stands at its
  // destination runs its on-visit action (the GameAction half — payment,
  // logs, conditions; Do(VISIT), :4930-4932) and shows its dialog under the
  // reference's two paths. One mission's actions may affect another, so the
  // fail/complete passes run twice (the reference's second pass, :4955-4968).
  //
  // Before the loop, the reference's Land re-evaluates the NPC spawn
  // conditions (PlayerInfo.cpp:1819-1821) and StepMissions sweeps the NPCs
  // whose ships were destroyed without the destruction being registered
  // (:4884-4890) — both ride here.
  checkLanded(planet: string): MissionLandingEvent[] {
    this.updateMissionNpcs();
    this.sweepUnregisteredDestroys();
    const events: MissionLandingEvent[] = [];
    // The visit-dialog aggregation (PlayerInfo.cpp:4893-4954): the first
    // non-empty dialog text among the NON-UNIQUE visible missions at this
    // destination wins, and every such mission counts — the reference adds
    // the "(You have N other unfinished missions…)" note when more than one
    // stands here (:4950-4952). Unique and invisible missions never join
    // (:4933-4934).
    const visitCandidates: { mission: Mission; text: string }[] = [];
    let missionVisits = 0;
    const pass = (collectVisits: boolean, firstPass: boolean): void => {
      for (const mission of [...this.acceptedMissions]) {
        // The reference's STOPOVER step runs first per mission, and only
        // on the first pass (the second pass, PlayerInfo.cpp:4955-4968,
        // re-checks fail/complete only).
        if (firstPass) this.doStopoverStep(mission, planet, events);
        if (mission.isFailedNow(this) || mission.checkDeadlinePassed(this.date)) {
          this.failMission(mission);
          if (collectVisits) events.push({ kind: 'failed', mission });
          continue;
        }
        if (mission.canCompleteAt(planet, this)) {
          const completion = this.completeMission(mission);
          if (collectVisits) events.push({ kind: 'completed', mission, ...completion });
          continue;
        }
        // The visit branch (PlayerInfo.cpp:4930-4946): the mission stands
        // at its destination and the game was not just loaded. Do(VISIT)
        // runs the action's GameAction half — VISIT writes no conditions
        // (the ACCEPT/DECLINE/COMPLETE/FAIL/ABORT list, Mission.cpp:1317-
        // 1336, is all of them), gated on CanBeDone (:1313-1315 — this
        // build's actionCanRun, the gate the other endpoints ride). The
        // reference's Do also pushes a conversation panel there
        // (MissionAction.cpp:319-334); that half stays the documented
        // partial (Mission.ts's on visit note), the dialog rides the events.
        if (!collectVisits || mission.destination !== planet || this.freshlyLoaded) continue;
        const canRun = mission.onVisit !== null
          && this.actionCanRun(mission.onVisit, mission.isFailedNow(this));
        if (mission.onVisit && canRun) this.applyMissionAction(mission, mission.onVisit);
        if (mission.repeatCount === 1) {
          // Unique (IsUnique, Mission.cpp:1252-1254 — repeat == 1): the
          // mission's own dialog — the reference pushes it inside Do
          // (MissionAction.cpp:342-351, the isUnique branch; the CanBeDone
          // early return at Mission.cpp:1314-1315 is why the gate below
          // holds). Visibility does not gate the push — it gates only the
          // collection (:4933-4934). Never counted. The phrase form rides
          // as the empty text — the app layer draws it (the app's landing
          // step resolves it).
          if (canRun && (mission.onVisitText || mission.onVisitPhrase))
            events.push({ kind: 'visited', mission, text: mission.onVisitText ?? '' });
        } else if (!mission.invisible) {
          // Non-unique + visible: the anti-spam collection — the FIRST
          // non-empty text wins whatever the CanBeDone gate did to the
          // action (the reference reads DialogText ungated, PlayerInfo.cpp:
          // 4939-4944), and every such mission counts (:4945). An
          // invisible non-unique mission joins neither path: Do does not
          // push it (the non-unique visit exception, MissionAction.cpp:
          // 342-350) and the collection skips it (:4933-4934).
          missionVisits += 1;
          if (mission.onVisitText || mission.onVisitPhrase)
            visitCandidates.push({ mission, text: mission.onVisitText ?? '' });
        }
      }
    };
    pass(true, true);
    // The aggregated panel (PlayerInfo.cpp:4948-4954) — after the loop,
    // before the second pass (:4958-4968); the count note is the app's
    // display concern. The first candidate is the first mission with a
    // dialog — the reference's first-non-empty-text-wins (:4939-4944).
    const visitText: { mission: Mission; text: string } | null = visitCandidates[0] ?? null;
    if (visitText)
      events.push({ kind: 'visit-summary', mission: visitText.mission, text: visitText.text, missions: missionVisits });
    pass(false, false);
    // The reference clears freshlyLoaded at the end of Land (PlayerInfo.cpp:
    // 1870) — this landing has been processed.
    this.freshlyLoaded = false;
    return events;
  }

  // The reference's Do(STOPOVER) (Mission.cpp:1264-1283), invoked per
  // mission by StepMissions at every landing (PlayerInfo.cpp:4924): a
  // landing on one of the mission's stopovers clears it — and fires the
  // `on stopover` action on the last one; a landing that is not a stopover
  // tries the mission's on-land actions instead (Mission::Land, Mission.cpp:
  // 1873-1892 — each once, didLand). A left-behind escorted ship blocks
  // the clear (Mission.cpp:1272-1277 + NPC::IsLeftBehind, NPC.cpp:583-596):
  // the reference pushes the "you have left a ship behind" info dialog and
  // the stopover stays — the event carries it for the caller to display.
  private doStopoverStep(mission: Mission, planet: string, events: MissionLandingEvent[]): void {
    const run = (action: GameAction): void => this.applyMissionAction(mission, action);
    const canRun = (action: GameAction): boolean => this.actionCanRun(action, mission.isFailedNow(this));
    if (!mission.stopovers.has(planet)) {
      mission.land(planet, run, canRun);
      return;
    }
    for (const npc of mission.npcs) {
      if (npc.isLeftBehind(this.systemName)) {
        events.push({ kind: 'left-behind', mission });
        return;
      }
    }
    mission.visitedStopovers.add(planet);
    mission.stopovers.delete(planet);
    // Not the last stopover: no action (Mission.cpp:1281-1282).
    if (mission.stopovers.size > 0) return;
    if (mission.onStopover && canRun(mission.onStopover)) run(mission.onStopover);
  }

  // Apply one of a mission's trigger actions the way the reference's
  // MissionAction::Do does: the payment (clamped), the logs, the condition
  // assignments, and the mark/unmark sets (GameAction.cpp:476-499 — the
  // caller's marks land on the owning mission, the named forms on the
  // accepted missions), then the fail half (:481-504). Public: the app's
  // offer step runs the on-offer action's GameAction half when the offer
  // shows (MissionAction.cpp:356 — action.Do follows the panel push).
  applyMissionAction(mission: Mission, action: GameAction): void {
    this.applyGameAction(action);
    action.applyMarks(mission, this.acceptedMissions);
    this.applyFails(mission, action);
  }

  // The reference's GameAction::Do fail half (GameAction.cpp:481-504): the
  // named `fail <mission>` entries fail the accepted missions carrying those
  // names, then a bare `fail` (failCaller) fails the mission owning the
  // action — PlayerInfo::FailMission (:2878-2887) marks the mission failed;
  // this model's failMission applies the fail conditions and the on-fail
  // action at once and lifts it from the accepted list (the reference lifts
  // it "when safe" — the observable end state is the same). The reference
  // applies the action's conditions after the fails (:519); this model
  // applies them with the rest of the action — no action in the data at this
  // pin reads its own fail outcome through a condition.
  private applyFails(owner: Mission, action: GameAction): void {
    if (action.failNames.length > 0) {
      for (const mission of [...this.acceptedMissions])
        if (action.failNames.includes(mission.name)) this.failMission(mission);
    }
    if (action.failCaller && this.acceptedMissions.includes(owner))
      this.failMission(owner);
  }

  // The reference's MissionAction::CanBeDone gate this model can mirror
  // (MissionAction.cpp:255-330): a failed mission runs no action ("can
  // trigger after failure" is not modeled), the requirements must be met
  // and the payment must not drive the account below zero. The outfit/ship
  // gates have no counterpart (no action at intro scale carries one).
  private actionCanRun(action: GameAction, missionFailed: boolean): boolean {
    if (missionFailed) return false;
    if (!this.meetsRequirements(action.required)) return false;
    if (this.account.credits < -action.paid()) return false;
    return true;
  }

  // The reference's RemainingDeadline (PlayerInfo.cpp:2324-2328) over the
  // cached remainingDeadlines (CacheMissionInformation, PlayerInfo.cpp:
  // 2272-2315): the days left until the deadline — deadline − today + 1.
  // The reference caches on date advance / accept / landing; the
  // subtraction is trivial, so this computes on read — the same value at
  // any point in time. The distance adjustment the reference applies with
  // "Deadline blink by distance" (default on, Preferences.cpp:244 —
  // PlayerInfo.cpp:2283-2315, subtracting the estimated travel days to the
  // waypoints/stopovers/destination) is not modeled: this is the raw date
  // difference. Null when the mission carries no deadline.
  remainingDeadlineDays(mission: Mission): number | null {
    if (!mission.deadline || !this.date) return null;
    return mission.deadline.daysSinceEpoch() - this.date.daysSinceEpoch() + 1;
  }

  // The reference's landing sweep (PlayerInfo.cpp:4884-4890): NPCs whose
  // ships were destroyed without their destruction being registered (e.g.
  // by self-destruct) are routed a DESTROY event here, at landing — the
  // mission then fails through its NPC gate like any registered destroy.
  // The flight view registers destroys as they happen (FlightScreen's
  // weapon-event routing); this is the landing-time net for the rest.
  private sweepUnregisteredDestroys(): void {
    for (const mission of this.acceptedMissions) {
      for (const npc of mission.npcs) {
        for (const ship of npc.ships) {
          if (!ship.destroyed || (ship.events & SHIP_EVENT.DESTROY) !== 0) continue;
          // The reference routes ShipEvent(nullptr, ship, DESTROY) — no
          // actor government, so the player-only bits would not count
          // anyway (NPC.cpp:481-484).
          mission.doShipEvent({ ship, type: SHIP_EVENT.DESTROY, actorIsPlayer: false }, this.systemName);
        }
      }
    }
  }

  // The date step's deadline check — the reference's AdvanceDate →
  // CheckDeadline (PlayerInfo.cpp:940-949, Mission.cpp:956): a resolved
  // deadline before today marks the mission failed. The ": failed" condition
  // is written at the next landing (the reference removes failed missions in
  // StepMissions, not here). Returns the missions whose deadline just passed.
  checkDeadlines(): Mission[] {
    const failed: Mission[] = [];
    for (const mission of this.acceptedMissions) {
      if (mission.checkDeadlinePassed(this.date)) failed.push(mission);
    }
    return failed;
  }

  // Apply a game action the way the mission lifecycle actions are applied —
  // the payment lands in the account, the logs in the logbook, the condition
  // assignments in the store (GameAction.apply). Timer actions fire through
  // this (MissionTimer.step / deactivate → the caller's applyGameAction);
  // the reference's GameAction::Do clamps a negative payment the account
  // cannot cover at zero rather than dropping the balance below it
  // (GameAction.cpp:451-466).
  applyGameAction(action: GameAction): void {
    if (action.paid() !== 0) {
      const account = this.account.credits;
      if (account + action.paid() >= 0) this.account.credits = account + action.paid();
      else if (account > 0) this.account.credits = 0;
    }
    action.apply(
      (entry) => this.addLogEntry(entry),
      (category, heading, entry) => this.addSpecialLog(category, heading, entry),
      this.conditions,
    );
  }

  // Step the accepted missions' timers one engine step — the reference's
  // PlayerInfo::StepMissionTimers (PlayerInfo.cpp:4989-4993): the active
  // missions only (the accepted list), called once per UI frame while the
  // flight panel is active and the engine unpaused (MainPanel.cpp:129-130).
  // The flight-state context the activation requirements read is built by
  // the caller (FlightScreen.stepMissionTimers). Returns what fired, with
  // the owning mission — the display path shows each fire's conversation/
  // dialog (TimerFire, MissionTimer.ts).
  stepMissionTimers(ctx: TimerActivationContext): TimerMissionFire[] {
    const fires: TimerMissionFire[] = [];
    for (const mission of this.acceptedMissions)
      for (const fire of mission.stepTimers(ctx, this))
        fires.push({ mission, trigger: fire.trigger, action: fire.action });
    return fires;
  }

  // --- cargo and passengers (the reference's CargoHold, reduced) -----------

  // The fleet's cargo space and bunks — the reference's UpdateCargoCapacities
  // (PlayerInfo.cpp:1696-1712) sums the ships AT THE PLAYER'S PLANET, not
  // parked: each contributes its "cargo space" attribute, and its bunks
  // minus its crew (the flagship's current crew, the escorts' required
  // crew). This build keeps every owned ship with the player — no parking,
  // no in-system split (the #2 reduction, docs/LIMITS.md) — so the sum is
  // the whole fleet's, read off the per-ship holds: each hold's size is the
  // model's "cargo space" (Ship.cpp:1136) and its bunks are bunks − required
  // crew (DistributeCargo's SetBunks, :2133/:2147 — no hired-crew model, so
  // the flagship's current-crew reading reduces to the required crew too).
  cargoSpace(): number {
    let space = 0;
    for (const ship of this.ships) space += ship.hold.size;
    return space;
  }

  bunkSpace(): number {
    let bunks = 0;
    for (const ship of this.ships) bunks += ship.hold.bunks;
    return bunks;
  }

  // The biggest ship hold — the reference's LargestCargoHold
  // (PlayerInfo.cpp:1643-1646), tracked by UpdateCargoCapacities
  // (:1701/:1706). The CanMoveOutfit cargo-placement gate reads it: an
  // outfit heavier than every hold cannot be loaded into cargo at all
  // (OutfitterPanel.cpp:683-700), so the uninstall flow routes it straight
  // to storage (uninstallOutfit).
  largestCargoHold(): number {
    let largest = 0;
    for (const ship of this.ships) largest = Math.max(largest, ship.hold.size);
    return largest;
  }

  // The space the accepted missions' reservations occupy.
  missionCargoSize(): number {
    let size = 0;
    for (const entry of this.missionCargo.values()) size += entry.size;
    return size;
  }

  missionPassengerCount(): number {
    let count = 0;
    for (const n of this.missionPassengers.values()) count += n;
    return count;
  }

  // The cargo room a mission's tons compete for — the reference's
  // Free() + CommoditiesSize() (Mission.cpp:1074-1089 over CargoHold.cpp:
  // 175-196): Free() subtracts commodities, outfit cargo and the mission
  // reservations from the fleet's space, and the HasSpace formula adds the
  // commodity space back — so commodities NEVER block mission cargo, while
  // the hold's spare outfits (harvested flotsam, src/game/Harvest.ts) and
  // the reservations do. The mass lookup reads 0 while the app has not
  // injected one (the skip-and-warn the outfit resolution does).
  missionCargoRoom(): number {
    const outfitTonnage = this.outfitMassOf ? this.cargo.outfitsSize(this.outfitMassOf) : 0;
    return this.cargoSpace() - this.missionCargoSize() - outfitTonnage;
  }

  // Whether the mission's cargo and passengers fit the free space — the
  // reference's HasSpace (Mission.cpp:1074-1089): the cargo tons fit
  // Free() + CommoditiesSize() (the commodity space the mission cargo may
  // occupy — CargoHold.cpp:175-196: Free subtracts commodities, the formula
  // adds them back, so commodities never block mission cargo), and the
  // passengers fit BunksFree() + excess crew (no crew model → none).
  hasSpace(mission: Mission): boolean {
    const cargoRoom = this.missionCargoRoom();
    const bunkRoom = this.bunkSpace() - this.missionPassengerCount();
    return mission.cargoSize <= cargoRoom && mission.passengers <= bunkRoom;
  }

  // Whether the player meets a GameAction's requirements — the reference's
  // CanBeDone require gates (MissionAction.cpp:255-292). The gates are
  // OUTFIT checks, not commodity categories (measured 2026-12-06):
  // `require <name> <count>` resolves the name through GameData::Outfits()
  // (MissionAction.cpp:98-105), and the data's gates name outfits — the
  // intro's "Silicon"/"Lead" are the harvest outfits defined in
  // harvesting.txt:112/:178. This model's holds are keyed by name, so the
  // resolution is the name itself; the registry lookup only matters for
  // outfits the data does not define (none of the 28 gates in the tree are
  // one — measured).
  //
  //   - A positive count: the reference counts the flagship's installed
  //     outfits plus the pooled cargo — boardingShip || !executeWhenLanded
  //     reads the flagship's hold, otherwise CountInCargo (MissionAction.cpp:
  //     283-292; CountInCargo :38-53 reads the player's pooled cargo when
  //     landed, the in-system ships' holds in flight). This model keeps
  //     every ship with the player, and the ships' holds carry no outfits
  //     (mission cargo and passengers only), so the pool is the fleet hold
  //     in both cases.
  //   - A count of 0 ("must NOT have"): every non-destroyed ship's outfits
  //     AND cargo holds are checked, plus the player's cargo when landed
  //     (MissionAction.cpp:269-281). Same reduction: the fleet hold plus
  //     every ship's installed list (nothing here is ever destroyed or
  //     parked behind the player's back).
  //   - Negative counts never reach the gate: the reference's parse skips
  //     them with a trace (MissionAction.cpp:100-104) and src/game/
  //     GameAction.ts mirrors that.
  //   - The "map" special case (MissionAction.cpp:257-266: an outfit with a
  //     "map" attribute represents spatial awareness, not a countable item)
  //     is documented-and-skipped: the only "map" outfit in the data tree
  //     is "Local Map" (human/outfits.txt:548-556) and no `require` gate in
  //     any data file names it (measured 2026-12-06 — the 28 gates name
  //     Research Laboratory, Jump Drive (Broken), Silicon, Lead, Enforcer
  //     Confrontation Gear, Enforcer Riot Staff, Jump Drive, Brig,
  //     Asteroid Weapon Small, Asteroid Jump Drive (Patir 18)).
  meetsRequirements(required: Map<string, number>): boolean {
    for (const [name, count] of required) {
      if (count === 0) {
        if (this.cargo.get(name) > 0) return false;
        for (const ship of this.ships)
          if (this.outfitCount(ship, name) > 0) return false;
        continue;
      }
      const flagship = this.flagship();
      const installed = flagship ? this.outfitCount(flagship, name) : 0;
      const available = installed + this.cargo.get(name);
      if (available < count) return false;
    }
    return true;
  }

  // The "<capacity>" text of the blocked message — the reference's
  // BlockedMessage (Mission.cpp:1186-1236): what the player is short of, in
  // the reference's words ("another bunk", "3 more bunks", "another ton of
  // cargo space", "no additional space").
  capacityText(mission: Mission): string {
    const cargoNeeded = mission.cargoSize - this.missionCargoRoom();
    const bunksNeeded = mission.passengers - (this.bunkSpace() - this.missionPassengerCount());
    let out = '';
    if (bunksNeeded > 0) out += bunksNeeded === 1 ? 'another bunk' : `${bunksNeeded} more bunks`;
    if (bunksNeeded > 0 && cargoNeeded > 0) out += ' and ';
    if (cargoNeeded > 0) out += (cargoNeeded === 1 ? 'another ton' : `${cargoNeeded} more tons`) + ' of cargo space';
    if (bunksNeeded <= 0 && cargoNeeded <= 0) out = 'no additional space';
    return out;
  }

  // --- commodity inventory and trading (the reference's CargoHold commodity
  // store + TradingPanel::Buy, TradingPanel.cpp:311-340) ----------------------

  // How many tons of a commodity the hold carries (the reference's
  // CargoHold::Get(const string&), CargoHold.cpp:328-333).
  getCommodity(name: string): number {
    return this.commodities.get(name) ?? 0;
  }

  // The total commodity tons (the reference's CommoditiesSize,
  // CargoHold.cpp:203-210).
  commoditiesSize(): number {
    let size = 0;
    for (const tons of this.commodities.values()) size += tons;
    return size;
  }

  // The hold's free space — the reference's CargoHold::Free()
  // (CargoHold.cpp:175-178): the fleet's space minus commodities, the hold's
  // outfit tonnage and the mission reservations. Buying commodities is
  // bounded by it (CargoHold::Add's clamp, CargoHold.cpp:508-520); the
  // precise variant keeps the unrounded outfit mass for the flotsam pickup
  // bound (Flotsam::UnitSize vs FreePrecise, CargoHold.cpp:180-185).
  freeSpace(): number {
    const outfitTonnage = this.outfitMassOf ? this.cargo.outfitsSize(this.outfitMassOf) : 0;
    return this.cargoSpace() - this.commoditiesSize() - outfitTonnage - this.missionCargoSize();
  }

  freeSpacePrecise(): number {
    const outfitTonnage = this.outfitMassOf ? this.cargo.outfitsSizePrecise(this.outfitMassOf) : 0;
    return this.cargoSpace() - this.commoditiesSize() - outfitTonnage - this.missionCargoSize();
  }

  // Add or remove commodity tons — the reference's CargoHold::Add/Remove
  // (const string&) (CargoHold.cpp:508-550): a positive amount clamps to the
  // hold's free space, a negative one to what is held, and the return is
  // what actually moved (signed). The zero-count entries stay in the map
  // like the reference's (IsEmpty/Get account for them — CargoHold.cpp:
  // 288-294).
  addCommodity(name: string, amount: number): number {
    if (amount < 0) return -this.removeCommodity(name, -amount);
    const clamped = Math.max(0, Math.min(amount, this.freeSpace()));
    this.commodities.set(name, this.getCommodity(name) + clamped);
    return clamped;
  }

  removeCommodity(name: string, amount: number): number {
    if (amount < 0) return this.addCommodity(name, -amount);
    const removed = Math.min(amount, this.getCommodity(name));
    this.commodities.set(name, this.getCommodity(name) - removed);
    return removed;
  }

  // The cost-basis record (the reference's PlayerInfo::AdjustBasis /
  // GetBasis, PlayerInfo.cpp:1667-1688): the total spent on the commodity
  // still held; getBasis averages it per ton over the tons held (the
  // reference's total sums the fleet hold AND every ship's hold — this
  // model's ships carry no commodity holds, docs/LIMITS.md, so the fleet
  // hold is the whole). The C++ integer division truncates toward zero —
  // Math.trunc mirrors it.
  adjustBasis(name: string, adjustment: number): void {
    this.costBasis.set(name, (this.costBasis.get(name) ?? 0) + adjustment);
  }

  getBasis(name: string, tons = 1): number {
    const total = this.getCommodity(name);
    if (!total) return 0;
    const basis = this.costBasis.get(name) ?? 0;
    return Math.trunc((basis * tons) / total);
  }

  // Buy commodity tons at the system's current price — the reference's
  // TradingPanel::Buy positive branch (TradingPanel.cpp:322-330): the amount
  // clamps to the free space AND the credits (integer division), the basis
  // record takes amount × price, Cargo().Add clamps once more and reports
  // what moved, the account pays for it, and GameData::AddPurchase takes the
  // signed amount — a BUY records nothing (AddPurchase ignores non-negative
  // tons, GameData.cpp:461-466), so buying never moves the price mid-day.
  // A system that does not trade the commodity (price 0) refuses (the
  // panel's `if(!price) return;`, TradingPanel.cpp:319). Returns the tons
  // moved and the price, or null when the system does not trade it.
  buyCommodity(economy: Economy, system: string, commodity: string, amount: number): { tons: number; price: number } | null {
    const price = economy.trade(system, commodity);
    if (!price) return null;
    const affordable = Math.trunc(this.account.credits / price);
    const wanted = Math.min(amount, Math.min(this.freeSpace(), affordable));
    if (wanted > 0) this.adjustBasis(commodity, wanted * price);
    const moved = this.addCommodity(commodity, wanted);
    this.account.credits -= moved * price;
    economy.addPurchase(system, commodity, moved);
    return { tons: moved, price };
  }

  // Sell commodity tons — the reference's TradingPanel::Buy negative branch
  // (TradingPanel.cpp:331-339): the amount never exceeds what is held
  // (max(amount, -Get)), the cost basis of the sold tons leaves the record
  // (a negative adjustment), Cargo().Add removes and reports, the account
  // is credited, and AddPurchase records the negative tons — the deferred
  // supply RAISE that lands at the next day step (Economy.step's phase 1).
  // Returns the tons moved (negative) and the price, or null when the
  // system does not trade it.
  sellCommodity(economy: Economy, system: string, commodity: string, amount: number): { tons: number; price: number } | null {
    const price = economy.trade(system, commodity);
    if (!price) return null;
    const wanted = Math.max(amount, -this.getCommodity(commodity));
    if (wanted < 0) {
      const basis = this.getBasis(commodity, wanted);
      this.adjustBasis(commodity, basis);
    }
    const moved = this.addCommodity(commodity, wanted);
    this.account.credits -= moved * price;
    economy.addPurchase(system, commodity, moved);
    return { tons: moved, price };
  }

  // Re-derive the mission cargo/passenger reservations from the accepted list
  // — the state is a pure function of the missions, so a save restore (which
  // stores missions by name) rebuilds the reservations by calling this once
  // the missions are resolved (the reference persists off-world mission cargo
  // directly, PlayerInfo.cpp:5209-5244). The ships' holds are pruned in the
  // same sweep: a mission that left the accepted list loses its allocation
  // on every ship (the reference's RemoveMission runs RemoveMissionCargo on
  // the fleet hold and every ship's hold, PlayerInfo.cpp:2868-2872) —
  // complete, fail and abort all ride through here.
  syncMissionCargo(): void {
    this.missionCargo = new Map();
    this.missionPassengers = new Map();
    for (const mission of this.acceptedMissions) {
      // AddMissionCargo: an entry even at zero size when the mission defines a
      // cargo string (so a listing can show "important documents"), and the
      // passengers when the mission has any (CargoHold.cpp:565-576).
      if (mission.cargoName) {
        this.missionCargo.set(mission.name, { commodity: mission.cargoName, size: mission.cargoSize });
      }
      if (mission.passengers > 0) {
        this.missionPassengers.set(mission.name, mission.passengers);
      }
    }
    const accepted = new Set(this.acceptedMissions.map(m => m.name));
    for (const ship of this.ships) ship.hold.pruneMissionCargo(accepted);
  }

  // --- accessors ----------------------------------------------------------

  getSystem(): string {
    return this.systemName;
  }

  getPlanet(): string {
    return this.planetName;
  }

  getDate(): Date | null {
    return this.date;
  }

  getAccounts(): Account {
    return this.account;
  }

  // Set the pilot's name (called by the conversation).
  setName(first: string, last: string): void {
    this.firstName = first;
    this.lastName = last;
    if (this.pilot) {
      this.pilot.firstName = first;
      this.pilot.lastName = last;
    }
  }

  firstNameValue(): string {
    return this.firstName;
  }

  lastNameValue(): string {
    return this.lastName;
  }
}
