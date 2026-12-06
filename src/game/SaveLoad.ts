// Save and load — the running game in a single localStorage slot.
//
// The reference persists a pilot's game through PlayerInfo::Save /
// PlayerInfo::Load (endless-sky/source/PlayerInfo.cpp:5031, 303): the pilot
// name, the date, the current system and planet, the travel plan, the
// flagship (by fleet index), every owned ship with its outfits and the
// purchase days the depreciation reads, the planetary storage and the
// buy-back stock, the licenses and the primary conditions (the "combat
// rating" the disable events write is one of them), the reputations with
// every government but the player's (the reference's "reputation with"
// block, PlayerInfo.cpp:5098-5104), the harvested record, the missions, the
// logbook and the visited systems. This module mirrors that substance in a
// versioned JSON blob under one localStorage key — no file I/O, one slot
// (`boundless-sky:save`).
//
// The reputations' load path mirrors the reference's: Load reads them into
// reputationChanges (PlayerInfo.cpp:385-392) and ApplyChanges writes them to
// the governments' politics (:3817-3819 — Government::SetReputation
// delegates to the GameData politics, Government.cpp:948-980); applySaveBlob
// writes them into the politics the app injects. The accepted missions'
// runtime state DOES ride along — the
// waypoint/stopover/mark progress, the performed on-enter/on-land markers
// (missionProgress) and the NPCs' spawn latches and ship scars
// (missionNpcs) — the reference's Mission::Save + NPC::Save substance
// (Mission.cpp:561-597, NPC.cpp:268-338). The hold's commodities, the
// fleet's spare-outfit hold and the cost basis DO persist (the reference's
// CargoHold::Save + "basis" block, CargoHold.cpp:99-150, PlayerInfo.cpp:
// 5163-5176), and so does the universe economy's supply state and the
// deferred purchases (the reference's GameData save blocks, GameData.cpp:
// 384-415 — the caller applies them). Planetary storage and the buy-back
// stock persist too (the reference saves them: "storage" and "stock"
// blocks, PlayerInfo.cpp:5135-5150, :5179-5185).
//
// The ship models, the accepted missions and the start scenario are NOT
// serialized — they are resolved back from the game data at load, the way the
// reference's Load reads its nodes against GameData (ships by name, missions
// by name, the start by identifier). Resolution is the caller's job (the
// src/app/Game.ts loadGame); this module owns the blob shape, the storage
// access and the apply step — including the mission runtime re-attach
// (applyMissionState).

import type { PlayerInfo, OwnedShip } from './PlayerInfo.ts';
import type { ConditionsStore } from './ConditionsStore.ts';
import { BookEntry } from './GameAction.ts';
import { Date as GameDate } from '../util/Date.ts';
import { PilotProfile, DEFAULT_GAMERULES } from './PilotProfile.ts';
import { Mortgage } from './Account.ts';
import type { StartConditions } from './StartConditions.ts';
import type { Ship } from './Ship.ts';
import { parseShip } from './Ship.ts';
import type { CargoHoldManifest } from './CargoHold.ts';
import { CargoHold } from './CargoHold.ts';
import type { EconomySnapshot } from './Economy.ts';
import type { Mission, MissionProgress } from './Mission.ts';
import type { NpcState } from './NPC.ts';
import { parseData } from '../data/DataParser.ts';
import { fetchText } from '../data/fetchText.ts';

// The single save slot and the blob version. A blob from another version is
// rejected rather than misread (decodeSave) — the reference rejects saves it
// cannot parse the same way.
export const SAVE_KEY = 'boundless-sky:save';
export const SAVE_VERSION = 1;

// Where the player was when the game was saved — the reference resumes the
// saved game in the state it was saved in (Engine::Load places the player in
// the saved system; the planet panel is up when the player is landed).
export type SaveScene = 'planet' | 'space';

// One owned ship in the blob: the model by name (resolved against ships.txt
// at load) and the depreciation records (the purchase days).
export interface SaveShip {
  model: string;
  givenName: string;
  boughtDay: number;
  outfits: { name: string; count: number; boughtDay: number }[];
  // The ship hold's mission allocations (mission name → tons / passengers).
  // The reference never saves a hold's mission cargo directly (CargoHold.cpp:
  // 152-154 — it is repopulated from the missions); it persists the OFF-WORLD
  // ships' allocations in the "mission cargo"/"mission passengers" blocks
  // (PlayerInfo.cpp:5209-5244), on-planet ships' being re-derived at load
  // (:461). This build's ships carry their allocations at all times (placed
  // at accept), so the blob carries them per ship. Optional: a blob without
  // it loads empty holds (the missionDeadlines pattern).
  hold?: { missionCargo: [string, number][]; passengers: [string, number][] };
}

// One available job in the blob — the name plus the instantiated values
// Mission::Save would write for it (the rolled cargo/passenger counts and
// the resolved deadline; the reference's Mission::Save writes them only when
// non-zero, Mission.cpp:438-443). The mission itself is resolved
// back from the data at load, like the accepted missions.
export interface SaveAvailableJob {
  name: string;
  passengers?: number;
  cargoSize?: number;
  deadline?: { day: number; month: number; year: number };
}

// The serialized shape — {v: 1, ...}. Field order mirrors the reference's
// Save: basic player information, then "what you own", then "what you've
// done", then "what you know".
export interface SaveBlob {
  v: number;
  // Wall-clock time of the save (Date.now()) — display only, never gameplay.
  savedAt: number;
  pilot: { firstName: string; lastName: string };
  date: { day: number; month: number; year: number } | null;
  system: string;
  planet: string;
  scene: SaveScene;
  account: {
    credits: number;
    creditScore: number;
    mortgages: { type: string; principal: number; interest: number; term: number }[];
  };
  // Fleet order is the flagship order (flagship() = ships[0], the reference's
  // flagship index).
  ships: SaveShip[];
  // The primary condition entries (the reference's ConditionsStore::Save).
  conditions: [string, number][];
  // The reputations — the reference's "reputation with" block
  // (PlayerInfo.cpp:5098-5104: every government but the player's, with its
  // live Reputation()). Load reads them into reputationChanges (:385-392)
  // and ApplyChanges writes them to the governments' politics (:3817-3819);
  // this build's politics is the instance the app injects (Game.wirePolitics,
  // which clear() keeps) and Game.loadGame resolves before applying.
  // Optional: a blob without it keeps the seeded reputations (as before this
  // field).
  reputations?: [string, number][];
  logbook: string[][];
  specialLogs: [string, [string, string[]][]][];
  // The accepted missions, by name — re-parsed against the restored
  // conditions at load. The reference's Mission::Save writes the mission's
  // runtime state inside the mission node (the waypoint/stopover progress,
  // the mark sets, the npc nodes, Mission.cpp:561-577); this blob carries it
  // in the two records below, keyed by the same name — the re-parsed
  // mission re-attaches it (applyMissionState).
  missions: string[];
  // The resolved deadlines of the accepted missions (day/month/year of the
  // Date) — a relative deadline is resolved once, when the mission is offered
  // or accepted (Mission.cpp:1639-1640), and the reference writes it back with
  // the mission (Mission::Save). Optional: a blob without it loads the
  // missions deadline-free (as before this field).
  missionDeadlines?: Record<string, { day: number; month: number; year: number }>;
  // The accepted missions' mission timers, keyed by mission name — one entry
  // per timer in the mission's parse order: the elapsed frames of a running
  // or paused timer, plus a completion marker for one that already ran to
  // timeup. The reference writes each INCOMPLETE timer inside the mission
  // node and omits the completed ones entirely (Mission::Save →
  // MissionTimer::Save, MissionTimer.cpp:162-218), so a loaded mission no
  // longer carries them; this model re-parses missions from data at load, so
  // completion rides along as a marker — the outcome is the same (a completed
  // timer stops gating, Mission.cpp:1126-1129). The reference also round-
  // trips the fired-trigger set (:201-213); no mission in the data tree uses
  // `triggered actions` (measured 2026-12-06), so this blob carries elapsed/
  // completion only. Optional: a blob without it loads the missions' timers
  // fresh (as before this field).
  missionTimers?: Record<string, { elapsed: number; complete?: boolean }[]>;
  // The accepted missions' progress — mission name → the sets Mission::Save
  // writes inside the mission node: the waypoints and their visited forms,
  // the stopovers and their visited forms, the mark sets (Mission.cpp:561-
  // 574), plus the performed on-enter/on-land markers (the reference's tail
  // block saves only the UNPERFORMED actions, :585-597 — this build re-
  // parses every action from data, so the performed markers ride instead,
  // Mission.MissionProgress). The tracked systems are not here: the
  // reference recalculates them on load (PlayerInfo.cpp:542-550) rather than
  // persisting them. A mission with nothing in any set and nothing fired
  // writes no entry; a blob without the field loads the missions' sets
  // fresh (as before this field). Optional, as above.
  missionProgress?: Record<string, MissionProgress>;
  // The accepted missions' NPC runtime state — mission name → one entry per
  // npc block in the mission's order: the spawn/despawn latches (the
  // reference derives them from the saved conditions, NPC.cpp:248-252, :287-
  // 298) and each ship's event bits, destroy and system (NPC.cpp:318-335 —
  // the "scars"; the hull itself is data, re-parsed). A mission without npc
  // blocks writes no entry; a blob without the field loads the NPCs fresh
  // (as before this field). Optional, as above.
  missionNpcs?: Record<string, NpcState[]>;
  // The available job list — the reference's "available job" save nodes
  // (PlayerInfo.cpp:476-477 load, :5246-5247 save): the jobs on the board
  // when the game was saved, with the rolled cargo/passenger counts and the
  // resolved deadlines (Mission::Save writes the instantiated values). The
  // reference re-rolls at every landing (CreateMissions); a loaded player
  // does not (:1829), so the saved list stands until the next landing —
  // this build's loadGame applies the saved counts the same way. Optional: a
  // blob without it loads no jobs (as before this field).
  availableJobs?: SaveAvailableJob[];
  // Planetary storage — the reference's "storage" block: one "planet" entry
  // per planet with a non-empty hold, each carrying a "cargo" manifest
  // (PlayerInfo.cpp:5135-5150 save, :420-429 load). Planet name → the hold's
  // manifest (outfit name → entries). Our CargoHold entries carry the
  // acquisition day alongside the count — the reference stores name → count
  // and keeps the days in its persistent depreciation record. Optional: a
  // blob without it loads no storage (as before this field).
  storage?: [string, CargoHoldManifest][];
  // The buy-back stock — the reference's "stock" block: name → count
  // (PlayerInfo.cpp:5179-5185 save, :446-451 load); the purchase days live
  // in the reference's separate "stock depreciation" record. Our reduction
  // stores one record day per unit alongside the count. Optional, as above.
  stock?: [string, number[]][];
  // The hold's commodities — the reference's CargoHold::Save "commodities"
  // block (CargoHold.cpp:102-116: name → tons, non-zero only). Optional: a
  // blob without it loads an empty hold (as before this field).
  commodities?: [string, number][];
  // The fleet's spare-outfit hold (harvested flotsam, src/game/Harvest.ts) —
  // the reference's CargoHold::Save "outfits" block (CargoHold.cpp:121-148),
  // the same manifest shape as the planetary storage above. Optional, as
  // above.
  cargoOutfits?: CargoHoldManifest;
  // The commodity cost-basis record — the reference's "basis" block
  // (PlayerInfo.cpp:5167-5176 save, :440-444 load): name → the total spent
  // on the tons still held (non-zero only). Optional, as above.
  costBasis?: [string, number][];
  // The universe economy — the reference's GameData save blocks: the
  // per-system supplies ("system" header + rows, GameData.cpp:400-415) and
  // the deferred purchases ("purchases", :384-398). The economy is
  // universe-wide state (GameData), not player state, so the caller applies
  // it (src/app/Game.ts loadGame) — the blob carries it like the reference
  // carries it in the same save file. Optional, as above.
  economy?: EconomySnapshot;
  // The harvested record — the reference's "harvested" block (PlayerInfo.cpp:
  // 5330-5349 save: the (system, outfit) pairs sorted by name; :512-519 load):
  // system name → outfit names harvested there. Optional: a blob without it
  // loads an empty record (the field landed with wave 2's harvest work).
  harvested?: [string, string[]][];
  visitedSystems: string[];
  seenSystems: string[];
  // The planets landed on (PlayerInfo::visitedPlanets, PlayerInfo.h:514) —
  // the "visited planet: " condition reads them (PlayerInfo.cpp:4654-4660).
  // Optional: saves written before the whole-tree registry landed lack it and
  // load with an empty set (the pilot re-lands to refill it).
  visitedPlanets?: string[];
  travelPlan: string[];
  // The start scenario's identifier — the scenario is resolved back from
  // starts.txt at load (the conversations' <start …> substitutions read it).
  startIdentifier: string | null;
}

// --- storage ----------------------------------------------------------------

// The storage this module reads and writes — localStorage by default. The
// browser can refuse access entirely (privacy modes throw on the property
// itself), so every access goes through a null-checked wrapper; the tests
// inject a Map-backed storage.
export interface SaveStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function defaultStorage(): SaveStorage | null {
  try {
    const ls = (globalThis as { localStorage?: SaveStorage }).localStorage;
    return ls ?? null;
  } catch {
    return null;
  }
}

function storageOf(storage?: SaveStorage): SaveStorage | null {
  return storage ?? defaultStorage();
}

// Whether a save blob is stored (the menu's Load Game availability).
export function hasSave(storage?: SaveStorage): boolean {
  try {
    return storageOf(storage)?.getItem(SAVE_KEY) != null;
  } catch {
    return false;
  }
}

// Read the stored blob, or null when there is none, the JSON is malformed or
// the version is not this build's.
export function readSave(storage?: SaveStorage): SaveBlob | null {
  try {
    const raw = storageOf(storage)?.getItem(SAVE_KEY);
    if (raw == null) return null;
    return decodeSave(raw);
  } catch {
    return null;
  }
}

// Drop the stored blob (a future "new game over a save" would call this).
export function clearSave(storage?: SaveStorage): void {
  try {
    storageOf(storage)?.removeItem(SAVE_KEY);
  } catch {
    // Nothing to clear when the storage is unreachable.
  }
}

// Write the running game into the single slot. Returns false — and changes
// nothing — when no pilot is loaded or the storage refuses the write (quota,
// private mode); the caller reports it. The economy snapshot (the universe
// state the reference's GameData::Save writes into the same file) rides
// along when the caller has one.
export function writeSave(player: PlayerInfo, scene: SaveScene, storage?: SaveStorage, economy?: EconomySnapshot): boolean {
  if (!player.isLoaded()) return false;
  try {
    const store = storageOf(storage);
    if (!store) return false;
    store.setItem(SAVE_KEY, encodeSave(serializePlayer(player, scene, economy)));
    return true;
  } catch {
    return false;
  }
}

// --- serialize ----------------------------------------------------------------

// The primary condition entries — ConditionsStore keeps them behind a private
// field and exposes no iteration, and the save needs every one (the
// reference's ConditionsStore::Save writes each primary entry). The store is
// a plain map wrapper here, so the snapshot reaches through the cast. The
// round-trip test (SaveLoad.test.ts) is the guard: a ConditionsStore change
// that moves the field fails the test, not the player's save.
function conditionEntries(store: ConditionsStore): Map<string, number> {
  return (store as unknown as { entries: Map<string, number> }).entries;
}

export function serializePlayer(player: PlayerInfo, scene: SaveScene, economy?: EconomySnapshot): SaveBlob {
  return {
    v: SAVE_VERSION,
    savedAt: Date.now(),
    pilot: { firstName: player.firstName, lastName: player.lastName },
    date: player.date
      ? { day: player.date.day, month: player.date.month, year: player.date.year }
      : null,
    system: player.systemName,
    planet: player.planetName,
    scene,
    account: {
      credits: player.account.credits,
      creditScore: player.account.creditScore,
      mortgages: player.account.mortgages.map(m => ({
        type: m.type,
        principal: m.principal,
        interest: m.interest,
        term: m.term,
      })),
    },
    ships: player.ships.map(s => ({
      model: s.model.name,
      givenName: s.givenName,
      boughtDay: s.boughtDay,
      outfits: s.outfits.map(o => ({ name: o.name, count: o.count, boughtDay: o.boughtDay })),
      // The ship hold's mission allocations — see SaveShip.hold. Omitted for
      // an empty hold (the reference skips the empty blocks, :5241-5244).
      hold: (() => {
        const missionCargo = s.hold.missionCargoEntries();
        const passengers = s.hold.passengerEntries();
        return (missionCargo.length || passengers.length)
          ? { missionCargo, passengers }
          : undefined;
      })(),
    })),
    // Planetary storage — only the planets with a non-empty hold (the
    // reference's Save skips empty holds, PlayerInfo.cpp:5138-5139).
    storage: (() => {
      const entries: [string, CargoHoldManifest][] = [];
      for (const [planet, hold] of player.planetaryStorage) {
        const manifest = hold.serialize();
        if (manifest.length) entries.push([planet, manifest]);
      }
      return entries.length ? entries : undefined;
    })(),
    conditions: [...conditionEntries(player.conditions)],
    // The reputations (the reference's "reputation with" block,
    // PlayerInfo.cpp:5098-5104 — every government but the player's). The app
    // injects the politics (Game.wirePolitics); without one there is nothing
    // to write — the provider reads the reference's unknown-government 0.
    reputations: player.politics?.saveReputations(),
    logbook: player.logbook.map(e => [...e.paragraphs]),
    specialLogs: [...player.specialLogs].map(([category, entries]): [string, [string, string[]][]] => [
      category,
      [...entries].map(([heading, entry]): [string, string[]] => [heading, [...entry.paragraphs]]),
    ]),
    missions: player.acceptedMissions.map(m => m.name),
    missionDeadlines: (() => {
      const deadlines: Record<string, { day: number; month: number; year: number }> = {};
      for (const mission of player.acceptedMissions) {
        if (mission.deadline?.valid()) {
          deadlines[mission.name] = { day: mission.deadline.day, month: mission.deadline.month, year: mission.deadline.year };
        }
      }
      return Object.keys(deadlines).length ? deadlines : undefined;
    })(),
    // The mission timers — only the accepted missions that carry one (the
    // reference writes the timer nodes inside the mission; completed timers
    // are omitted there, see the SaveBlob note).
    missionTimers: (() => {
      const timers: Record<string, { elapsed: number; complete?: boolean }[]> = {};
      for (const mission of player.acceptedMissions) {
        if (!mission.timers.length) continue;
        timers[mission.name] = mission.timers.map(t =>
          t.complete ? { elapsed: t.elapsed, complete: true } : { elapsed: t.elapsed },
        );
      }
      return Object.keys(timers).length ? timers : undefined;
    })(),
    // The mission progress and the NPC runtime state — only the missions
    // that carry any (the reference writes the sets and the npc nodes inside
    // every mission node, Mission.cpp:561-577; an entry-less mission is one
    // with nothing to write).
    missionProgress: (() => {
      const progress: Record<string, MissionProgress> = {};
      for (const mission of player.acceptedMissions) {
        const entry = mission.serializeProgress();
        if (entry) progress[mission.name] = entry;
      }
      return Object.keys(progress).length ? progress : undefined;
    })(),
    missionNpcs: (() => {
      const npcs: Record<string, NpcState[]> = {};
      for (const mission of player.acceptedMissions) {
        if (!mission.npcs.length) continue;
        npcs[mission.name] = mission.npcs.map(npc => npc.serializeState());
      }
      return Object.keys(npcs).length ? npcs : undefined;
    })(),
    // The available job list — the reference's "available job" nodes, one
    // per job (PlayerInfo.cpp:5246-5247), carrying the rolled counts and
    // the resolved deadline (Mission::Save writes them only when nonzero,
    // Mission.cpp:438-443). An empty list writes no field.
    availableJobs: (() => {
      const jobs: SaveAvailableJob[] = player.availableJobs.map(mission => {
        const entry: SaveAvailableJob = { name: mission.name };
        if (mission.passengers) entry.passengers = mission.passengers;
        if (mission.cargoSize) entry.cargoSize = mission.cargoSize;
        if (mission.deadline?.valid()) {
          entry.deadline = {
            day: mission.deadline.day,
            month: mission.deadline.month,
            year: mission.deadline.year,
          };
        }
        return entry;
      });
      return jobs.length ? jobs : undefined;
    })(),
    // The buy-back stock — only the names holding units (the reference's
    // Save writes a name only when its count is nonzero, PlayerInfo.cpp:
    // 5187-5194).
    stock: (() => {
      const entries: [string, number[]][] = [];
      for (const [name, days] of player.stock)
        if (days.length) entries.push([name, [...days]]);
      return entries.length ? entries : undefined;
    })(),
    // The hold's commodities (CargoHold.cpp:102-116 — non-zero tons only).
    commodities: (() => {
      const entries: [string, number][] = [];
      for (const [name, tons] of player.commodities)
        if (tons) entries.push([name, tons]);
      return entries.length ? entries : undefined;
    })(),
    // The fleet's spare-outfit hold (CargoHold.cpp:121-148) — only when it
    // carries anything.
    cargoOutfits: (() => {
      const manifest = player.cargo.serialize();
      return manifest.length ? manifest : undefined;
    })(),
    // The cost-basis record (PlayerInfo.cpp:5167-5176 — non-zero entries).
    costBasis: (() => {
      const entries: [string, number][] = [];
      for (const [name, basis] of player.costBasis)
        if (basis) entries.push([name, basis]);
      return entries.length ? entries : undefined;
    })(),
    // The universe economy — undefined when the caller has none (the field
    // is optional; a blob without it loads the economy fresh).
    economy,
    // The harvested record (the reference's "harvested" block, PlayerInfo.cpp:
    // 5330-5349 — sorted by system name then outfit name; the player's
    // record is system → outfits, flattened to sorted pairs). Empty writes
    // no field.
    harvested: (() => {
      const entries: [string, string[]][] = [];
      for (const [system, outfits] of player.harvested)
        if (outfits.size)
          entries.push([system, [...outfits].sort()]);
      entries.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
      return entries.length ? entries : undefined;
    })(),
    visitedSystems: [...player.visitedSystems],
    seenSystems: [...player.seenSystems],
    visitedPlanets: [...player.visitedPlanets],
    travelPlan: [...player.travelPlan],
    startIdentifier: player.startData?.getIdentifier() ?? null,
  };
}

export function encodeSave(blob: SaveBlob): string {
  return JSON.stringify(blob);
}

// --- deserialize ----------------------------------------------------------------

// Parse a stored blob. Returns null when the JSON is malformed, the shape is
// not one this build writes, or the version is not this build's — a save from
// a future build is not silently misread.
export function decodeSave(json: string): SaveBlob | null {
  try {
    const blob = JSON.parse(json) as SaveBlob;
    if (!blob || typeof blob !== 'object') return null;
    if (blob.v !== SAVE_VERSION) return null;
    if (!blob.pilot || typeof blob.pilot.firstName !== 'string' || typeof blob.pilot.lastName !== 'string') return null;
    if (!Array.isArray(blob.ships) || !Array.isArray(blob.conditions)) return null;
    if (!Array.isArray(blob.logbook) || !Array.isArray(blob.specialLogs) || !Array.isArray(blob.missions)) return null;
    if (!Array.isArray(blob.visitedSystems) || !Array.isArray(blob.seenSystems) || !Array.isArray(blob.travelPlan)) return null;
    if (blob.scene !== 'planet' && blob.scene !== 'space') return null;
    if (!blob.account || typeof blob.account.credits !== 'number') return null;
    // The optional stores: a present-but-malformed field is rejected like any
    // other shape error (absent fields load as empty, the missionDeadlines
    // pattern).
    if (blob.storage !== undefined && !Array.isArray(blob.storage)) return null;
    if (blob.stock !== undefined && !Array.isArray(blob.stock)) return null;
    if (blob.commodities !== undefined && !Array.isArray(blob.commodities)) return null;
    if (blob.cargoOutfits !== undefined && !Array.isArray(blob.cargoOutfits)) return null;
    if (blob.costBasis !== undefined && !Array.isArray(blob.costBasis)) return null;
    if (blob.harvested !== undefined
      && (!Array.isArray(blob.harvested)
        || blob.harvested.some(e => !Array.isArray(e) || e.length !== 2
          || typeof e[0] !== 'string' || !Array.isArray(e[1])
          || e[1].some(n => typeof n !== 'string')))) return null;
    if (blob.economy !== undefined
      && (blob.economy === null || !Array.isArray(blob.economy.supplies)
        || !Array.isArray(blob.economy.purchases))) return null;
    if (blob.missionTimers !== undefined
      && (blob.missionTimers === null || typeof blob.missionTimers !== 'object')) return null;
    if (blob.missionProgress !== undefined
      && (blob.missionProgress === null || typeof blob.missionProgress !== 'object')) return null;
    if (blob.missionNpcs !== undefined
      && (blob.missionNpcs === null || typeof blob.missionNpcs !== 'object')) return null;
    if (blob.availableJobs !== undefined && !Array.isArray(blob.availableJobs)) return null;
    return blob;
  } catch {
    return null;
  }
}

// What the caller resolves from the game data before applying a blob — the
// reference's PlayerInfo::Load reads the same nodes against GameData (ship
// models by name, missions by name, the start scenario by identifier).
export interface ResolvedSaveData {
  // The fleet with models resolved, in the blob's order (ships[0] is the
  // flagship). Entries whose model the data no longer defines are the
  // caller's to drop (warned) before applying.
  ships: OwnedShip[];
  // The start scenario the pilot began from (the conversations' <start …>
  // substitutions read it); null when the scenario is gone from starts.txt.
  start: StartConditions | null;
}

// Restore a decoded blob into a player. Mirrors the reference's Load order:
// clear, pilot, basic information, then "what you own", "what you've done"
// and "what you know". The accepted-mission objects are NOT applied here —
// they re-parse against the restored conditions, so the caller (the
// src/app/Game.ts loadGame) appends them after this returns.
export function applySaveBlob(player: PlayerInfo, blob: SaveBlob, resolved: ResolvedSaveData): void {
  player.clear();

  const pilot = new PilotProfile(DEFAULT_GAMERULES);
  pilot.new(DEFAULT_GAMERULES);
  pilot.firstName = blob.pilot.firstName;
  pilot.lastName = blob.pilot.lastName;
  player.pilot = pilot;
  player.firstName = blob.pilot.firstName;
  player.lastName = blob.pilot.lastName;

  player.date = blob.date ? new GameDate(blob.date.day, blob.date.month, blob.date.year) : null;
  player.systemName = blob.system;
  player.planetName = blob.planet;

  player.account.credits = blob.account.credits;
  player.account.creditScore = blob.account.creditScore;
  player.account.mortgages = blob.account.mortgages.map(m => {
    const mortgage = new Mortgage();
    mortgage.type = m.type;
    mortgage.principal = m.principal;
    mortgage.interest = m.interest;
    mortgage.term = m.term;
    return mortgage;
  });

  // "What you own" — the fleet (order preserved: ships[0] is the flagship).
  player.ships = resolved.ships;

  // Planetary storage and the buy-back stock (the reference's Load reads
  // "storage" and "stock", PlayerInfo.cpp:420-429, :446-451). A blob without
  // the fields loads empty holds — clear() dropped them.
  player.planetaryStorage = new Map();
  for (const [planet, manifest] of blob.storage ?? [])
    player.planetaryStorage.set(planet, CargoHold.deserialize(manifest));
  player.stock = new Map();
  for (const [name, days] of blob.stock ?? [])
    if (days.length) player.stock.set(name, [...days].sort((a, b) => a - b));

  // The hold's commodities, the fleet's spare-outfit hold and the cost-basis
  // record (the reference's CargoHold::Load reads the "cargo" block,
  // CargoHold.cpp:69-93, and the "basis" entries, PlayerInfo.cpp:440-444).
  // A blob without the fields loads them empty.
  player.commodities = new Map();
  for (const [name, tons] of blob.commodities ?? [])
    if (tons) player.commodities.set(name, tons);
  player.cargo = blob.cargoOutfits ? CargoHold.deserialize(blob.cargoOutfits) : new CargoHold();
  player.costBasis = new Map();
  for (const [name, basis] of blob.costBasis ?? [])
    if (basis) player.costBasis.set(name, basis);
  // The harvested record (the reference's Load reads the "harvested" block,
  // PlayerInfo.cpp:512-519). A blob without the field loads it empty.
  player.harvested = new Map();
  for (const [system, outfits] of blob.harvested ?? [])
    player.harvested.set(system, new Set(outfits));

  // The primary conditions, then the derived registrations — the same order
  // as new() (a primary write on a derived name fails silently, and
  // provideNamed clears a same-name primary entry).
  for (const [name, value] of blob.conditions) player.conditions.set(name, value);

  // "What you've done" — the logbook and the special logs.
  player.logbook = blob.logbook.map(paragraphs => {
    const entry = new BookEntry();
    entry.paragraphs = [...paragraphs];
    return entry;
  });
  player.specialLogs = new Map();
  for (const [category, entries] of blob.specialLogs) {
    const byHeading = new Map<string, BookEntry>();
    for (const [heading, paragraphs] of entries) {
      const entry = new BookEntry();
      entry.paragraphs = [...paragraphs];
      byHeading.set(heading, entry);
    }
    player.specialLogs.set(category, byHeading);
  }

  // "What you know" — the chart knowledge, the landed planets and the travel
  // plan. visitedPlanets is optional (older saves lack it — an empty set).
  player.visitedSystems = new Set(blob.visitedSystems);
  player.seenSystems = new Set(blob.seenSystems);
  player.visitedPlanets = new Set(blob.visitedPlanets ?? []);
  player.travelPlan = [...blob.travelPlan];

  // The start scenario (for the conversations' <start …> substitutions) and
  // the derived conditions, like new().
  player.startData = resolved.start;
  player.registerDerivedConditions();

  // The reputations (the reference's "reputation with" block — Load reads
  // them into reputationChanges, PlayerInfo.cpp:385-392, and ApplyChanges
  // writes them to the governments' politics, :3817-3819). This build's
  // politics is the instance the app injects (wirePolitics, which clear()
  // keeps) and resolves before applying (Game.loadGame); a blob without the
  // field — or a player without the injected politics — keeps the seeded
  // reputations.
  if (blob.reputations && player.politics)
    for (const [name, value] of blob.reputations)
      player.politics.setReputation(name, value);

  // The reference's freshlyLoaded (PlayerInfo.h:607): a resumed game's first
  // landing skips the visit dialogs the save already showed (StepMissions'
  // `!freshlyLoaded` guard, PlayerInfo.cpp:4930 — cleared at the end of the
  // landing, :1870; the field's note on PlayerInfo carries the divergence:
  // the reference spends the flag on its load-placement Land, this build's
  // resume path does not land).
  player.freshlyLoaded = true;
}

// Re-attach one restored mission's runtime state — the substance the
// reference persists inside the mission node (Mission::Save, Mission.cpp:
// 561-597) and its NPC nodes (NPC::Save, NPC.cpp:268-338), reduced to what
// this build's re-parse model cannot restore from data. The caller runs it
// after the mission's NPCs re-instantiate (the home systems and the
// "<npc>" substitutions, Game.loadGame) and before the restored game's
// first step or offer.
//
// The order inside is the reference's load order: the NPC state first — the
// tracked-system recalculation at the end reads the ships' systems and
// destroys — then the progress and the performed markers (independent of
// the NPCs), then the recalculation itself. The reference recalculates the
// tracked systems on load rather than persisting them (CacheMission-
// Information, PlayerInfo.cpp:542-550 → RecalculateTrackedSystems,
// Mission.cpp:848-866); the recalculation early-outs when the mission
// carries no tracked NPC (Mission.recalculateTrackedSystems).
export function applyMissionState(
  mission: Mission,
  progress?: MissionProgress,
  npcStates?: NpcState[],
): void {
  if (npcStates) {
    for (let i = 0; i < Math.min(npcStates.length, mission.npcs.length); i += 1)
      mission.npcs[i].applyState(npcStates[i]);
  }
  if (progress) mission.applyProgress(progress);
  mission.recalculateTrackedSystems();
}

// --- ship model resolution -----------------------------------------------------

// Resolve ship models by name — the save stores model NAMES (the reference
// stores each ship's definition and resolves it against GameData on load); a
// restored fleet needs the real Ship objects back. The shipyard's loader
// (src/data/ShipyardData.ts) is stock-driven (sales.txt → shipyard names), so
// the save system reads ships.txt directly — the same file the shipyard
// resolves from. Memoized like the other parsed-once files; a failed attempt
// does not poison later ones.
const SHIPS_URL = 'data/human/ships.txt';

let shipModelsPromise: Promise<Map<string, Ship>> | null = null;

export function loadShipModels(onWarn?: (message: string) => void): Promise<Map<string, Ship>> {
  if (!shipModelsPromise) {
    const promise = (async () => {
      const text = await fetchText(SHIPS_URL);
      const root = parseData(text, { onWarn });
      const models = new Map<string, Ship>();
      for (const node of root.children) {
        if (node.tokenOr(0) !== 'ship') continue;
        const ship = parseShip(node, onWarn);
        if (ship.name && !models.has(ship.name)) models.set(ship.name, ship);
      }
      return models;
    })();
    promise.catch(() => {
      if (shipModelsPromise === promise) shipModelsPromise = null;
    });
    shipModelsPromise = promise;
  }
  return shipModelsPromise;
}