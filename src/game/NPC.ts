// The NPC — a mission's ship group with success/failure objectives, ported
// from the reference's NPC (endless-sky/source/NPC.h/.cpp, pinned v0.11.4)
// at the intro line's scale.
//
// An `npc` block is a mission-level key (Mission.cpp:346-347) carrying:
//   - objective tokens after `npc` (NPC.cpp:87-113): `kill`/`board`/`assist`/
//     `disable`/"scan cargo"/"scan outfits"/`capture`/`provoke` set succeedIf
//     bits; `evade`/`accompany` set mustEvade/mustAccompany; `save` sets
//     failIf |= DESTROY — "keep this ship alive". Conflicting combinations
//     warn (NPC.cpp:116-121).
//   - body keys (NPC.cpp:123-246): government, personality, ship (model +
//     given name, ShipFactory.cpp:29-45), fleet, system/planet location,
//     toSpawn/toDespawn conditions, dialog/conversation and `on <trigger>`
//     NPCActions.
//
// The gates the mission folds in:
//   - IsSatisfied requires every NPC HasSucceeded (Mission.cpp:1123-1125);
//     HasSucceeded (NPC.cpp:522-578): an unspawned NPC (or one that will
//     despawn) ignores its objectives — it has succeeded; a failed NPC has
//     not; then the accompany/evade presence check and the per-ship succeedIf
//     bits.
//   - IsFailed requires an NPC HasFailed (Mission.cpp:1158-1160 — ANY, the
//     loop returns true on the first); HasFailed (NPC.cpp:599-618): a
//     failIf bit on record, or a ship destroyed while it still owes a
//     succeedIf bit.
//   - ShipEvents route through Mission::Do (Mission.cpp:1479-1487) into
//     NPC::Do (NPC.cpp:445-518): per-ship event bits, the non-player filter
//     on scan/assist/board/capture/provoke, the ASSIST-clears-DISABLE rule,
//     and the "Mission failed"/success transitions.
//
// Reductions at the intro line's scale (the 8 intro blocks carry government,
// personality, `ship "model" "given name"` and `system` keys only — the
// parse carries the rest of the grammar, the runtime the rest of the data):
//   - Fleets are held as specs, not instantiated (no intro npc block uses
//     `fleet`); the spawn warns when one is present.
//   - `on <trigger>` NPCActions are held; a fired trigger warns instead of
//     running the action (no intro npc block carries one).
//   - The captured-ship copy swap (NPC.cpp:455-467) reduces to counting a
//     CAPTURE as DESTROY too — this build has no capture mechanic.
//   - Carried-ship event propagation (NPC.cpp:494-496) has no bay model.
//   - The dialog/conversation Instantiate expansion (NPC.cpp:710-712) is
//     skipped — the held text renders as-is.
//   - `uuid` (save-file identity) and `cargo settings` are not modeled;
//     they warn at parse. The runtime state the save carries (the spawn
//     latches, the ships' event bits and destroys) has its own boundary —
//     serializeState/applyState below (NpcState).
//   - Given names are taken as the data states them; the reference expands
//     phrases and substitutions over them (ShipFactory.h:87-89) — no intro
//     given name carries a phrase or a substitution.

import type { DataNode } from '../data/DataNode.ts';
import type { ConditionsStore } from './ConditionsStore.ts';
import { ConditionSet, parseConditionSet } from './ConditionSet.ts';
import type { TrafficShip } from './Traffic.ts';

// The ShipEvent bits (ShipEvent.h:34-68).
export const SHIP_EVENT = {
  ASSIST: 1 << 0,
  SCAN_CARGO: 1 << 1,
  SCAN_OUTFITS: 1 << 2,
  PROVOKE: 1 << 3,
  DISABLE: 1 << 4,
  BOARD: 1 << 5,
  CAPTURE: 1 << 6,
  DESTROY: 1 << 7,
  JUMP: 1 << 9,
} as const;

// The bits only a player-originated event counts for (NPC.cpp:481-484).
const PLAYER_ONLY_BITS =
  SHIP_EVENT.SCAN_CARGO | SHIP_EVENT.SCAN_OUTFITS | SHIP_EVENT.ASSIST
  | SHIP_EVENT.BOARD | SHIP_EVENT.CAPTURE | SHIP_EVENT.PROVOKE;

// The `on <trigger>` trigger names (NPC.cpp:176-187). `kill` is not a
// ShipEvent — it fires on either CAPTURE or DESTROY (NPC.h:52-54);
// `encounter` fires on proximity, which this build has no model for.
const TRIGGERS = [
  'assist', 'scan cargo', 'scan outfits', 'provoke', 'disable', 'board',
  'capture', 'destroy', 'kill', 'encounter',
];

// One ship of an NPC block: the hull + given name from the data
// (`ship "model" "given name"`, ShipFactory.cpp:29-45), the events recorded
// for it (the reference's shipEvents map value, NPC.h:216) and its runtime
// state.
export class NpcShip {
  // The hull's model name (ships.txt).
  model: string;
  // The given name the block states; empty when the block gives none — the
  // reference then draws the model's display name (ShipFactory.h:84,
  // NPC.cpp:694 nameFunc).
  givenName: string;
  // The recorded event bits. hasEvents distinguishes "no event recorded
  // yet" (absent from the reference's map) from "recorded zero bits" —
  // an ASSIST clearing the only DISABLE bit can leave a zero entry
  // (NPC.cpp:474-475), and the two read differently in HasSucceeded
  // (NPC.cpp:549-561, :566-570).
  events = 0;
  hasEvents = false;
  // The system the ship is in at runtime; null while unplaced or in transit
  // (the reference's Ship::GetSystem — a ship with no system counts as
  // present, NPC.cpp:556-559).
  system: string | null = null;
  // True once the ship is destroyed (the reference's Ship::IsDestroyed).
  destroyed = false;
  // The flight view's ship flying this hull (null headless / before spawn /
  // between flights).
  ship: TrafficShip | null = null;

  constructor(model: string, givenName: string) {
    this.model = model;
    this.givenName = givenName;
  }

  get isDisabled(): boolean {
    return (this.events & SHIP_EVENT.DISABLE) !== 0;
  }
}

// One event routed into an NPC (the reference's ShipEvent, reduced to the
// fields NPC::Do reads: the target ship, the bit set, and whether the
// player originated it — the ActorGovernment check, NPC.cpp:481-484).
export interface NpcShipEvent {
  ship: NpcShip;
  type: number;
  actorIsPlayer: boolean;
}

// What NPC::Do reports back: whether this NPC owns the event's target, and
// the two status transitions the reference messages on (NPC.cpp:502-517).
export interface NpcDoResult {
  handled: boolean;
  failedNow: boolean;
  succeededNow: boolean;
}

// The serialized runtime state of one NPC ship — the scar NPC::Save persists
// per ship (NPC.cpp:322-335: the ship node plus its "actions" child carrying
// the shipEvents bits). The hull is data (the re-parse restores it); what the
// re-parse cannot restore is what happened to the ship in play.
export interface NpcShipState {
  // The recorded event bits — PRESENT when an event has been recorded at all
  // (the reference's shipEvents map entry, keyed by ship pointer). The
  // reference's Save writes the entry only when non-zero (NPC.cpp:325-326),
  // so a zero-bit entry (an ASSIST clearing the only DISABLE bit,
  // NPC.cpp:474-475) reads as "no entry" at its load; the gates read the
  // same either way (the hasEvents distinction, NpcShip.events above).
  events?: number;
  // True once the ship is destroyed (the reference's Ship::IsDestroyed — the
  // hull drops below zero, Ship.cpp:3222-3225, and the ship node saves the
  // hull, Ship.cpp:1359).
  destroyed?: boolean;
  // The system the ship is in (the reference's Ship::Save "system" key,
  // Ship.cpp:1501-1508 — omitted when the ship has none).
  system?: string;
}

// The serialized runtime state of one NPC block — the latches and the ships'
// scars. The parse-derived fields (objectives, government, personality, the
// hulls, the toSpawn/toDespawn conditions, dialog, npcActions) the re-parse
// restores stay out; NPC::Save writes them because its load reads the save
// node instead of the data.
export interface NpcState {
  // Written only when it differs from the parse default (toSpawn.isEmpty()).
  // The reference omits toSpawn once the NPC has spawned (NPC.cpp:287-298 —
  // "so that if a player quits the game and returns, NPCs that were spawned
  // do not then become despawned") and its Load derives the latch from the
  // empty condition (NPC.cpp:248-250): a spawned NPC stays spawned because
  // the condition it would re-test is gone. This build re-parses toSpawn
  // from data, so the derived latch rides instead — the updateSpawning
  // guard then skips the re-test exactly like the reference's.
  // (checkedSpawnConditions stays out too, like the reference's load: the
  // flag reads false after a reload until the next UpdateSpawning —
  // NPC.h:157-159.)
  passedSpawnConditions?: boolean;
  // Written only when true. The reference never serializes a despawned NPC
  // at all (NPC.cpp:270-272 — passedDespawnConditions returns before the
  // node), so its load always reads false (NPC.cpp:251-252). This build's
  // npc list is fixed by the data, so the latched record stands in for the
  // omission — the gates read the same (a despawned NPC is not failed,
  // NPC.cpp:603-604, and ignores its objectives, :527-529).
  passedDespawnConditions?: boolean;
  // One entry per ship, in the block's ship order (the reference's ship
  // nodes are the ships in order; the "actions" child rides each).
  ships?: NpcShipState[];
}

const NO_RESULT: NpcDoResult = { handled: false, failedNow: false, succeededNow: false };

export class NPC {
  // The bits every ship must collect to succeed / that fail the NPC
  // (NPC.h:207-208).
  succeedIf = 0;
  failIf = 0;
  mustEvade = false;
  mustAccompany = false;
  // The ships' government (NPC.h:178).
  government = '';
  // The personality tokens (the reference's Personality — AI.cpp:80-110):
  // the intro blocks carry "timid escort", "plunders", "entering",
  // "nemesis" and their combinations.
  personality: string[] = [];
  // The block's `system` key ("" = none) and its `system destination` form
  // (NPC.cpp:127-135).
  system = '';
  isAtDestination = false;
  // The block's `planet` key (NPC.cpp:141-142) — held; the runtime placement
  // does not read it at this scale.
  planet = '';
  // The spawning/despawning conditions and their latched states
  // (NPC.h:192-199).
  toSpawn: ConditionSet;
  toDespawn: ConditionSet;
  passedSpawnConditions = false;
  passedDespawnConditions = false;
  checkedSpawnConditions = false;
  // The instantiated ships (NPC.h:203-204) and the held fleet specs
  // (`fleet "<name>" [count]`, NPC.cpp:227-241 — not instantiated at this
  // scale; the spawn warns when one is present).
  ships: NpcShip[] = [];
  fleets: { name: string; count: number }[] = [];
  // The on-success dialog, in DialogSettings' two line forms
  // (DialogSettings.cpp:132-136): inline text or a phrase name. The
  // reference expands phrases/substitutions at Instantiate (NPC.cpp:710) —
  // skipped; the intro blocks carry neither.
  dialogText: string | null = null;
  dialogPhrase: string | null = null;
  // The on-success conversation, by name or as an inline node
  // (NPC.cpp:157-160). Held; the success transition messages in the
  // reference (NPC.cpp:508-516) — no intro npc block carries one.
  conversationName: string | null = null;
  conversationNode: DataNode | null = null;
  // The held `on <trigger>` actions (NPC.h:219) — a fired trigger warns.
  actions: { trigger: string; node: DataNode }[] = [];
  // The home system picked at instantiate (NPC.cpp:653-658): the block's
  // `system`, else the destination when `system destination`, else the
  // mission's origin system. Empty until instantiateNPCs runs.
  homeSystem = '';

  // The warn sink the parse captured, for the runtime warnings (a fired
  // unmodeled action). Set by parseNPC.
  onWarn: ((message: string) => void) | null = null;
  private warnedActions = new Set<string>();

  constructor(conditions: ConditionsStore) {
    this.toSpawn = emptyConditionSet(conditions);
    this.toDespawn = emptyConditionSet(conditions);
  }

  hasPersonality(trait: string): boolean {
    return this.personality.includes(trait);
  }

  // Whether this block is an escort — the reference's Personality::IsEscort
  // (the "timid escort" convoys). The "uninterested" trait (an escort that
  // broke off) cancels it; the flight view's re-place filter reads this.
  isEscort(): boolean {
    return this.hasPersonality('escort') && !this.hasPersonality('uninterested');
  }

  // Whether this block places into the given system — the home-system filter
  // the flight view runs (FlightScreen.spawnMissionNpcs): a block ships in its
  // home system (the block's `system`, else the instantiate pick), and a block
  // with no home roams. Escort-personality ships are the exception — the
  // reference routes them to the player ACROSS systems (AI.cpp:2277-2298) with
  // the flagship's jump gated on their readiness (EscortsReadyToJump,
  // AI.cpp:126-143, :2200); this build has no cross-system escort jumping, so
  // it re-places them at the player on system entry instead — they place in
  // every system (the documented reduction, FlightScreen's escort comment).
  spawnsInSystem(systemName: string): boolean {
    const home = this.system || this.homeSystem;
    if (!home || home === systemName) return true;
    return this.isEscort();
  }

  // The reference's IsDerelict (Personality.cpp:70, :300-310 area) — a
  // derelict ship is immobile until assisted (NPC.cpp:545-553). No intro
  // block carries it; the check is here for the gates' completeness.
  private get derelict(): boolean {
    return this.hasPersonality('derelict');
  }

  // The reference's NPC::UpdateSpawning (NPC.cpp:399-415): the spawn
  // conditions are re-tested until they pass (a later condition change never
  // un-spawns), and the despawn conditions are only checked once the NPC has
  // spawned.
  updateSpawning(): void {
    this.checkedSpawnConditions = true;
    if (!this.passedSpawnConditions) this.passedSpawnConditions = this.toSpawn.test();
    if (this.passedSpawnConditions && !this.toDespawn.isEmpty() && !this.passedDespawnConditions)
      this.passedDespawnConditions = this.toDespawn.test();
  }

  // The reference's NPC::ShouldSpawn (NPC.cpp:419-422).
  shouldSpawn(): boolean {
    return this.passedSpawnConditions && !this.passedDespawnConditions;
  }

  // The reference's NPC::Do (NPC.cpp:445-518), reduced per the header:
  // applies the event's bits to the target ship, runs the held on-trigger
  // actions as warnings, and reports the two status transitions the
  // reference messages on. Returns handled:false when the event's target is
  // not one of this NPC's ships (the Mission::Do scan, Mission.cpp:1479-
  // 1487).
  do(event: NpcShipEvent, playerSystem: string): NpcDoResult {
    const ship = this.ships.find(s => s === event.ship);
    if (!ship) return NO_RESULT;
    let type = event.type;
    // A captured ship counts as destroyed too (NPC.cpp:455-467 — the
    // reference swaps in a destroyed copy so the live ship lives on under
    // new ownership; this build has no capture, so the bit fold is the
    // whole of it).
    if (type & SHIP_EVENT.CAPTURE) type |= SHIP_EVENT.DESTROY;

    // The status before the event, regardless of despawning
    // (NPC.cpp:470-472 — ignoreIfDespawnable false).
    const alreadySucceeded = this.hasSucceeded(playerSystem, false);
    const alreadyFailed = this.hasFailed();

    // An ASSIST clears the ship's DISABLE (NPC.cpp:474-475).
    if (type === SHIP_EVENT.ASSIST) ship.events &= ~SHIP_EVENT.DISABLE;

    // Only player-originated events count for the social bits
    // (NPC.cpp:481-484).
    if (!event.actorIsPlayer) type &= ~PLAYER_ONLY_BITS;

    // Apply the event to the ship (NPC.cpp:487-488; the carried-ship
    // propagation at :494-496 has no bay model).
    ship.hasEvents = true;
    ship.events |= type;

    // The held on-trigger actions (NPC::DoActions, NPC.cpp:520-520 area —
    // the actions themselves are not run at this scale): a trigger matching
    // the event fires once, as a warning.
    this.runActions(type);

    const failedNow = !alreadyFailed && this.hasFailed();
    const succeededNow = !alreadySucceeded && this.hasSucceeded(playerSystem, false);
    return { handled: true, failedNow, succeededNow };
  }

  // The on-trigger actions this build holds but does not run: each trigger
  // the event fires warns once (the reference runs NPCActions —
  // NPCAction.cpp — spawn/dialog/payment/conversation actions).
  private runActions(type: number): void {
    if (this.actions.length === 0) return;
    const fired = new Set<string>();
    if (type & SHIP_EVENT.DESTROY) fired.add('destroy');
    if (type & (SHIP_EVENT.DESTROY | SHIP_EVENT.CAPTURE)) fired.add('kill');
    if (type & SHIP_EVENT.ASSIST) fired.add('assist');
    if (type & SHIP_EVENT.SCAN_CARGO) fired.add('scan cargo');
    if (type & SHIP_EVENT.SCAN_OUTFITS) fired.add('scan outfits');
    if (type & SHIP_EVENT.PROVOKE) fired.add('provoke');
    if (type & SHIP_EVENT.DISABLE) fired.add('disable');
    if (type & SHIP_EVENT.BOARD) fired.add('board');
    if (type & SHIP_EVENT.CAPTURE) fired.add('capture');
    for (const action of this.actions) {
      if (!fired.has(action.trigger) || this.warnedActions.has(action.trigger)) continue;
      this.warnedActions.add(action.trigger);
      this.onWarn?.(`on-${action.trigger} action held, not run — NPCActions are not modeled at intro scale`);
    }
  }

  // The reference's NPC::HasSucceeded (NPC.cpp:522-578): an unspawned NPC
  // (or one that will despawn on landing, by default) ignores its objectives
  // — it has succeeded. A failed NPC has not. Then: with `evade`/`accompany`,
  // each surviving ship must be absent (evade) or present and mobile
  // (accompany); then every ship must carry every succeedIf bit.
  hasSucceeded(playerSystem: string, ignoreIfDespawnable = true): boolean {
    if (this.checkedSpawnConditions
      && (!this.passedSpawnConditions || (ignoreIfDespawnable && this.passedDespawnConditions)))
      return true;

    if (this.hasFailed()) return false;

    if (this.mustEvade || this.mustAccompany) {
      for (const ship of this.ships) {
        // A derelict ship with no events recorded is immobile; a recorded
        // DISABLE makes any ship immobile; a derelict without ASSIST stays
        // immobile (NPC.cpp:543-553).
        let isImmobile = this.derelict;
        if (ship.hasEvents) {
          // Captured or destroyed ships have either succeeded or no longer
          // count (NPC.cpp:546-548).
          if (ship.events & (SHIP_EVENT.DESTROY | SHIP_EVENT.CAPTURE)) continue;
          isImmobile = ship.isDisabled;
          isImmobile ||= this.derelict && (ship.events & SHIP_EVENT.ASSIST) === 0;
        }
        // A carried ship reads its parent's system (NPC.cpp:555-559) — no
        // bay model, so the ship's own system stands; a ship with no system
        // counts as present.
        const isHere = !ship.system || ship.system === playerSystem;
        // (isHere && !isImmobile) ^ mustAccompany (NPC.cpp:561-562).
        if ((isHere && !isImmobile) !== this.mustAccompany) return false;
      }
    }

    if (!this.succeedIf) return true;

    for (const ship of this.ships) {
      if (!ship.hasEvents || (ship.events & this.succeedIf) !== this.succeedIf) return false;
    }

    return true;
  }

  // The reference's NPC::HasFailed (NPC.cpp:599-618): an unspawned NPC, one
  // that will despawn, or one that has despawned is not failed; otherwise a
  // failIf bit on record fails it, and so does a ship destroyed while it
  // still owes a succeedIf bit.
  hasFailed(): boolean {
    if (!this.passedSpawnConditions || this.passedDespawnConditions) return false;

    for (const ship of this.ships) {
      if (!ship.hasEvents) continue;
      if (ship.events & this.failIf) return true;
      // A ship that still owes an action and is destroyed fails the NPC
      // (NPC.cpp:610-613).
      if ((~ship.events & this.succeedIf) && (ship.events & SHIP_EVENT.DESTROY)) return true;
    }

    return false;
  }

  // The reference's NPC::IsLeftBehind (the stopover gate, Mission.cpp:
  // 1272-1276 + NPC.cpp:583-596): a failed NPC, or an accompanied ship
  // disabled or elsewhere. Stopovers are gap #4 — the predicate is here for
  // completeness; nothing routes it yet.
  isLeftBehind(playerSystem: string): boolean {
    if (this.hasFailed()) return true;
    if (!this.mustAccompany) return false;
    for (const ship of this.ships)
      if (ship.isDisabled || ship.system !== playerSystem) return true;
    return false;
  }

  // The home system the reference's NPC::Instantiate picks (NPC.cpp:648-
  // 653): the block's `system`, else the destination when the block said
  // `system destination`, else the mission's origin system. (The LocationFilter
  // form — `system` with location children — is not modeled; the parse warns.)
  pickSystem(originSystem: string, destinationSystem: string): string {
    if (this.system) return this.system;
    if (this.isAtDestination && destinationSystem) return destinationSystem;
    return originSystem;
  }

  // The reference's `<npc>` / `<npc model>` substitutions (NPC.cpp:704-
  // 708): the first ship's given name and model. The reference fills a
  // substitution map shared by every block's Instantiate (Mission.cpp:
  // 1701-1707), so the LAST block with ships wins — Mission.instantiateNPCs
  // calls this per block in order over one map.
  fillSubstitutions(subs: Map<string, string>): void {
    if (this.ships.length === 0) return;
    subs.set('<npc>', this.ships[0].givenName || this.ships[0].model);
    subs.set('<npc model>', this.ships[0].model);
  }

  // The runtime state the save carries (NpcState — the latches NPC::Save
  // derives at load and the ships' scars it writes, NPC.cpp:268-338). The
  // parse-derived fields stay out: the load re-parses this block from data.
  serializeState(): NpcState {
    const state: NpcState = {};
    if (this.passedSpawnConditions !== this.toSpawn.isEmpty())
      state.passedSpawnConditions = this.passedSpawnConditions;
    if (this.passedDespawnConditions) state.passedDespawnConditions = true;
    state.ships = this.ships.map(ship => {
      const entry: NpcShipState = {};
      if (ship.hasEvents) entry.events = ship.events;
      if (ship.destroyed) entry.destroyed = true;
      if (ship.system !== null) entry.system = ship.system;
      return entry;
    });
    return state;
  }

  // Re-attach a serialized state — the reference's NPC::Load side (the
  // latches derive from the saved conditions, NPC.cpp:248-252; the shipEvents
  // entry comes back with the ship node's "actions" child, :196-206).
  // Alignment is by position: the reference keys ships by pointer and both
  // its save and its data hold the blocks' ships in parse order; entries
  // past the re-parsed count are ignored (a data change between save and
  // load — the missionTimers pattern, SaveLoad.ts).
  applyState(state: NpcState): void {
    if (state.passedSpawnConditions !== undefined)
      this.passedSpawnConditions = state.passedSpawnConditions;
    if (state.passedDespawnConditions !== undefined)
      this.passedDespawnConditions = state.passedDespawnConditions;
    const ships = state.ships ?? [];
    for (let i = 0; i < Math.min(ships.length, this.ships.length); i += 1) {
      const saved = ships[i];
      const ship = this.ships[i];
      if (saved.events !== undefined) {
        ship.hasEvents = true;
        ship.events = saved.events;
      }
      if (saved.destroyed) ship.destroyed = true;
      if (saved.system !== undefined) ship.system = saved.system;
    }
  }
}

// The "no condition restriction" set, like Mission.ts's emptyConditionSet.
function emptyConditionSet(conditions: ConditionsStore): ConditionSet {
  const set = new ConditionSet(conditions);
  set.operator = 'AND';
  set.children = [];
  return set;
}

// Parse one `npc` block (NPC.cpp:85-246). The objective tokens and the
// conflict checks are the reference's; the body keys the intro line's data
// does not use are carried per the header's reduction list. `onWarn` receives
// the reference's own message texts; the caller layers its mission context.
export function parseNPC(node: DataNode, conditions: ConditionsStore, onWarn?: (message: string) => void): NPC {
  const npc = new NPC(conditions);
  npc.onWarn = onWarn ?? null;

  // Any tokens after the "npc" tag list the things that must happen for this
  // mission to succeed (NPC.cpp:87-113). "scan cargo"/"scan outfits" are
  // single tokens — the parser strips the quotes.
  for (let i = 1; i < node.getSize(); ++i) {
    const token = node.token(i);
    if (token === 'save')
      npc.failIf |= SHIP_EVENT.DESTROY;
    else if (token === 'kill')
      npc.succeedIf |= SHIP_EVENT.DESTROY;
    else if (token === 'board')
      npc.succeedIf |= SHIP_EVENT.BOARD;
    else if (token === 'assist')
      npc.succeedIf |= SHIP_EVENT.ASSIST;
    else if (token === 'disable')
      npc.succeedIf |= SHIP_EVENT.DISABLE;
    else if (token === 'scan cargo')
      npc.succeedIf |= SHIP_EVENT.SCAN_CARGO;
    else if (token === 'scan outfits')
      npc.succeedIf |= SHIP_EVENT.SCAN_OUTFITS;
    else if (token === 'capture')
      npc.succeedIf |= SHIP_EVENT.CAPTURE;
    else if (token === 'provoke')
      npc.succeedIf |= SHIP_EVENT.PROVOKE;
    else if (token === 'evade')
      npc.mustEvade = true;
    else if (token === 'accompany')
      npc.mustAccompany = true;
    else
      onWarn?.(`Skipping unrecognized NPC completion condition "${token}"`);
  }

  // Check for incorrect objective combinations (NPC.cpp:116-121).
  if (npc.failIf & SHIP_EVENT.DESTROY
    && (npc.succeedIf & SHIP_EVENT.DESTROY || npc.succeedIf & SHIP_EVENT.CAPTURE))
    onWarn?.('Conflicting NPC mission objective to save and destroy or capture.');
  if (npc.mustEvade && npc.mustAccompany)
    onWarn?.('NPC mission objective to accompany and evade is synonymous with kill.');
  if (npc.mustEvade && (npc.succeedIf & SHIP_EVENT.DESTROY || npc.succeedIf & SHIP_EVENT.CAPTURE))
    onWarn?.('Redundant NPC mission objective to evade and destroy or capture.');

  for (const child of node.children) {
    const key = child.tokenOr(0);
    const hasValue = child.getSize() >= 2;

    if (key === 'system' && hasValue) {
      if (child.token(1) === 'destination')
        npc.isAtDestination = true;
      else
        npc.system = child.token(1);
    } else if (key === 'system') {
      // The LocationFilter form (`system` with location children,
      // NPC.cpp:136-138) — not modeled.
      onWarn?.('Skipping "system" location filter — not modeled at intro scale');
    } else if (key === 'planet' && hasValue) {
      npc.planet = child.token(1);
    } else if (key === 'uuid') {
      onWarn?.('Skipping "uuid" — save-file identity, not modeled');
    } else if (key === 'succeed' && hasValue) {
      npc.succeedIf = eventBits(child.token(1), onWarn);
    } else if (key === 'fail' && hasValue) {
      npc.failIf = eventBits(child.token(1), onWarn);
    } else if (key === 'evade') {
      npc.mustEvade = true;
    } else if (key === 'accompany') {
      npc.mustAccompany = true;
    } else if (key === 'government' && hasValue) {
      npc.government = child.token(1);
    } else if (key === 'personality') {
      for (let i = 1; i < child.getSize(); ++i) npc.personality.push(child.token(i));
    } else if (key === 'cargo settings') {
      onWarn?.('Skipping "cargo settings" — not modeled at intro scale');
    } else if (key === 'dialog') {
      // DialogSettings' two line forms (DialogSettings.cpp:132-136), the
      // same pair Mission's on-visit dialog carries.
      if (child.tokenOr(1) === 'phrase' && child.getSize() >= 3)
        npc.dialogPhrase = child.token(2);
      else if (hasValue)
        npc.dialogText = child.tokens.slice(1).join('\n\t');
      else if (child.hasChildren())
        npc.dialogText = child.children.map(c => c.tokens.join(' ')).join('\n\t');
    } else if (key === 'conversation' && child.hasChildren()) {
      npc.conversationNode = child;
    } else if (key === 'conversation' && hasValue) {
      npc.conversationName = child.token(1);
    } else if (key === 'to' && hasValue && child.token(1) === 'spawn') {
      npc.toSpawn = parseConditionSet(child, conditions, onWarn);
    } else if (key === 'to' && hasValue && child.token(1) === 'despawn') {
      npc.toDespawn = parseConditionSet(child, conditions, onWarn);
    } else if (key === 'to' && hasValue) {
      onWarn?.('Skipping unrecognized attribute:');
    } else if (key === 'on' && hasValue && TRIGGERS.includes(child.token(1))) {
      npc.actions.push({ trigger: child.token(1), node: child });
    } else if (key === 'on' && hasValue) {
      onWarn?.('Skipping unrecognized attribute:');
    } else if (key === 'ship') {
      if (child.hasChildren()) {
        // A full ship specification with customizations (NPC.cpp:199-206) —
        // the hull model is what this build can fly; the customizations warn.
        onWarn?.('Skipping ship customizations — the model name is used as-is');
        if (hasValue) npc.ships.push(new NpcShip(child.token(1), child.tokenOr(2)));
      } else if (hasValue) {
        // `ship "<model>" ["<given name>"]` (ShipFactory.cpp:29-45): the
        // second token is the model, an optional third the given name.
        npc.ships.push(new NpcShip(child.token(1), child.tokenOr(2)));
      } else {
        onWarn?.('the \'ship\' token must be followed by the name of a ship');
      }
    } else if (key === 'fleet') {
      if (child.hasChildren()) {
        // A custom fleet definition (NPC.cpp:229-236) — not modeled.
        onWarn?.('Skipping custom fleet definition — not modeled at intro scale');
      } else if (hasValue) {
        const count = child.getSize() >= 3 ? child.value(2) : 1;
        npc.fleets.push({ name: child.token(1), count });
      }
    } else {
      onWarn?.('Skipping unrecognized attribute:');
    }
  }

  // Empty spawning conditions imply that an instantiated NPC has spawned
  // (NPC.cpp:242-243 — toSpawn.IsEmpty()).
  npc.passedSpawnConditions = npc.toSpawn.isEmpty();

  return npc;
}

// The `succeed`/`fail` body keys (NPC.cpp:147-150): the reference parses a
// number (DataNode::Value — a name token logs "cannot convert" and yields
// 0). This build reads the event names too — no data file uses either form;
// the name map is the labeled superset.
function eventBits(token: string, onWarn?: (message: string) => void): number {
  const numeric = Number(token);
  if (Number.isFinite(numeric) && token.trim() !== '') return numeric;
  const map: Record<string, number> = {
    assist: SHIP_EVENT.ASSIST,
    'scan cargo': SHIP_EVENT.SCAN_CARGO,
    'scan outfits': SHIP_EVENT.SCAN_OUTFITS,
    provoke: SHIP_EVENT.PROVOKE,
    disable: SHIP_EVENT.DISABLE,
    board: SHIP_EVENT.BOARD,
    capture: SHIP_EVENT.CAPTURE,
    destroy: SHIP_EVENT.DESTROY,
  };
  const bits = map[token];
  if (bits === undefined)
    onWarn?.(`Skipping unrecognized ship event "${token}"`);
  return bits ?? 0;
}