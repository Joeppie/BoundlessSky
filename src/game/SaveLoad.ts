// Save and load — the running game in named localStorage slots.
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
// versioned JSON blob — one blob key per slot, an ordered slot registry
// (the metadata the slot list shows) under its own key, and a "most
// recently saved slot" pointer for Continue (the reference's recent.txt,
// PlayerInfo.cpp:624, :649 — every Save writes the file path there). No
// file I/O; the owner's ask is multiple slots in localStorage, upload and
// download included.
//
// Documented reductions against the reference:
//   - The backup rotation (the "~~previous-N" files, PlayerInfo.cpp:652-
//     660, Preferences::GetPreviousSaveCount at Preferences.cpp:978) is NOT
//     implemented — the owner asked for slots, not save history; one blob
//     per slot, overwritten in place.
//   - The reference's ~autosave side file (PlayerInfo::Autosave, :5006-
//     5013 — a "~autosave.txt" next to the pilot's file) has no counterpart:
//     an autosave here writes the bound slot itself, silently (the owner's
//     ask: the game saves automatically at takeoff).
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
// src/app/Game.ts loadSlot); this module owns the blob shape, the storage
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

// The blob version. A blob from another version is rejected rather than
// misread (decodeSave) — the reference rejects saves it cannot parse the same
// way, and an uploaded file from a foreign version says so (importSlot).
export const SAVE_VERSION = 1;

// The legacy single-slot key — the pre-slot build wrote the whole game under
// it. It survives as the migration source (migrateLegacySave): an owner's
// existing save becomes the first slot on the first read after the upgrade.
export const SAVE_KEY = 'boundless-sky:save';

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
  // The hired crew count (the reference's Ship::Save writes "crew",
  // Ship.cpp:1356). Optional: a blob without it loads the required-crew
  // default (SPEC-0043's starting state — the same pattern as hold).
  crew?: number;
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
  // which clear() keeps) and Game.loadSlot resolves before applying.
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
  // this build's loadSlot applies the saved counts the same way. Optional: a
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
  // it (src/app/Game.ts loadSlot) — the blob carries it like the reference
  // carries it in the same save file. Optional, as above.
  economy?: EconomySnapshot;
  // The harvested record — the reference's "harvested" block (PlayerInfo.cpp:
  // 5330-5349 save: the (system, outfit) pairs sorted by name; :512-519 load):
  // system name → outfit names harvested there. Optional: a blob without it
  // loads an empty record (the field landed with wave 2's harvest work).
  harvested?: [string, string[]][];
  // Repair components (SPEC-0030, issue #71) — the asteroid panel's
  // crafting count, spent at +25% of the max hull each. Optional: a blob
  // without it loads 0 (the harvested pattern — the field landed with
  // SPEC-0030).
  repairParts?: number;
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

// --- the storage access ----------------------------------------------------------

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

// --- storage: the slot registry -------------------------------------------------

// How many slots the registry holds — the owner asked for "multiple slots";
// eight is the cap (localStorage's quota is the real ceiling — a blob is tens
// of KB — and eight named pilots is more than a playthrough cycle reaches).
// The reference has no count cap (it rotates files instead — the reduction
// above), so the cap is this build's, and the UI reports it.
export const SLOT_LIMIT = 8;

// The registry key and the per-slot blob key prefix. The legacy key
// ('boundless-sky:save') and the prefix ('boundless-sky:save:') are distinct
// strings — a slot key never collides with the migration source.
export const SLOT_REGISTRY_KEY = 'boundless-sky:save-slots';
export const SLOT_KEY_PREFIX = 'boundless-sky:save:';

export function slotKey(id: string): string {
  return SLOT_KEY_PREFIX + id;
}

// One slot's list metadata — the registry record, denormalized so the slot
// list never reads the blobs. The name is the slot's display name: the
// registry's label override when one is set (the upload collision suffix),
// else the pilot name the blob carried at the last save.
export interface SaveSlotInfo {
  id: string;
  name: string;
  date: { day: number; month: number; year: number } | null;
  system: string;
  planet: string;
  scene: SaveScene;
  credits: number;
  shipCount: number;
  // Wall-clock time of the save (the blob's savedAt) — display only.
  savedAt: number;
}

// The stored record — the metadata plus the label override. The label is the
// slot's, not the blob's: it survives a later save's metadata refresh (an
// imported pilot named "Elena Voss" keeps its "Elena Voss 2" display name
// through every takeoff save).
interface SlotRecord {
  id: string;
  label?: string;
  pilotName: string;
  date: { day: number; month: number; year: number } | null;
  system: string;
  planet: string;
  scene: SaveScene;
  credits: number;
  shipCount: number;
  savedAt: number;
}

// The registry — an ordered list of slot records (creation order), the
// allocator counter (ids are never reused) and the recent pointer.
interface SlotRegistry {
  v: 1;
  seq: number;
  slots: SlotRecord[];
  // The most recently saved slot's id (the reference's recent.txt —
  // PlayerInfo.cpp:649 writes it at every Save; :624 reads it). Null when no
  // save has moved it since the last delete.
  recent: string | null;
}

function emptyRegistry(): SlotRegistry {
  return { v: 1, seq: 0, slots: [], recent: null };
}

function pilotDisplayName(blob: SaveBlob): string {
  return [blob.pilot.firstName, blob.pilot.lastName].filter(Boolean).join(' ') || '(Unnamed pilot)';
}

function recordFromBlob(id: string, blob: SaveBlob, label?: string): SlotRecord {
  return {
    id,
    label,
    pilotName: pilotDisplayName(blob),
    date: blob.date,
    system: blob.system,
    planet: blob.planet,
    scene: blob.scene,
    credits: blob.account.credits,
    shipCount: blob.ships.length,
    savedAt: blob.savedAt,
  };
}

// Refresh a record's metadata from a freshly written blob. The label (the
// display-name override) is the slot's — it does not ride the blob.
function refreshRecord(rec: SlotRecord, blob: SaveBlob): void {
  rec.pilotName = pilotDisplayName(blob);
  rec.date = blob.date;
  rec.system = blob.system;
  rec.planet = blob.planet;
  rec.scene = blob.scene;
  rec.credits = blob.account.credits;
  rec.shipCount = blob.ships.length;
  rec.savedAt = blob.savedAt;
}

function readRegistry(store: SaveStorage): SlotRegistry | null {
  const raw = store.getItem(SLOT_REGISTRY_KEY);
  if (raw == null) return null;
  try {
    const reg = JSON.parse(raw) as SlotRegistry;
    if (!reg || reg.v !== 1 || !Array.isArray(reg.slots)) return null;
    return reg;
  } catch {
    return null;
  }
}

function writeRegistry(store: SaveStorage, reg: SlotRegistry): boolean {
  try {
    store.setItem(SLOT_REGISTRY_KEY, JSON.stringify(reg));
    return true;
  } catch {
    return false;
  }
}

// The single-key migration — the pre-slot build wrote the whole game under
// SAVE_KEY ('boundless-sky:save'); the owner may have a save in there. The
// first read after the upgrade moves that blob into the first slot (the bytes
// move as-is — no re-encode), drops the legacy key and points the recent
// pointer at it. A refused write keeps the legacy key (the move did not
// land — the next read retries); a malformed legacy blob is left untouched
// (never destroyed) and the migration retries on the next read too. An
// existing registry ends the migration for good — the legacy key, if one
// somehow coexists, is left alone.
function migrateLegacySave(store: SaveStorage): void {
  if (readRegistry(store)) return;
  const legacy = store.getItem(SAVE_KEY);
  if (legacy == null) return;
  if (!decodeSave(legacy)) return;
  const id = 'slot-1';
  try {
    store.setItem(slotKey(id), legacy);
    const blob = decodeSave(legacy)!;
    writeRegistry(store, { v: 1, seq: 1, slots: [recordFromBlob(id, blob)], recent: id });
    store.removeItem(SAVE_KEY);
  } catch {
    // The move did not land — the legacy key stays for the next read.
  }
}

// The slot list in registry (creation) order — the migration runs first. The
// slot screen sorts by savedAt for display; this stays deterministic.
export function listSlots(storage?: SaveStorage): SaveSlotInfo[] {
  try {
    const store = storageOf(storage);
    if (!store) return [];
    migrateLegacySave(store);
    const reg = readRegistry(store);
    if (!reg) return [];
    return reg.slots.map(rec => ({
      id: rec.id,
      name: rec.label ?? rec.pilotName,
      date: rec.date,
      system: rec.system,
      planet: rec.planet,
      scene: rec.scene,
      credits: rec.credits,
      shipCount: rec.shipCount,
      savedAt: rec.savedAt,
    }));
  } catch {
    return [];
  }
}

// Read one slot's blob — null when the slot is gone, the JSON is malformed or
// the version is not this build's.
export function readSlot(slotId: string, storage?: SaveStorage): SaveBlob | null {
  try {
    const store = storageOf(storage);
    if (!store) return null;
    const raw = store.getItem(slotKey(slotId));
    if (raw == null) return null;
    return decodeSave(raw);
  } catch {
    return null;
  }
}

// Write the running game into a slot — the blob under the slot key, the
// registry record refreshed (the metadata + savedAt), the recent pointer
// moved (the reference's recent.txt semantics). A record for the slot is
// (re-)created when it is gone — the reference re-creates the save file on
// the next Save after a delete — but only while the registry is under the
// cap. Returns false — and changes nothing — when no pilot is loaded or the
// storage refuses the write; the caller reports it. The economy snapshot
// (the universe state the reference's GameData::Save writes into the same
// file) rides along when the caller has one.
export function writeSlot(slotId: string, player: PlayerInfo, scene: SaveScene, storage?: SaveStorage, economy?: EconomySnapshot): boolean {
  if (!player.isLoaded()) return false;
  try {
    const store = storageOf(storage);
    if (!store) return false;
    const blob = serializePlayer(player, scene, economy);
    const reg = readRegistry(store) ?? emptyRegistry();
    const rec = reg.slots.find(s => s.id === slotId);
    if (!rec) {
      // The self-healing re-create — only under the cap (a delete freed the
      // room; an id that was never allocated does not sneak past the cap).
      if (reg.slots.length >= SLOT_LIMIT) return false;
      reg.slots.push(recordFromBlob(slotId, blob));
    } else {
      refreshRecord(rec, blob);
    }
    reg.recent = slotId;
    const blobJson = encodeSave(blob);
    const regJson = JSON.stringify(reg);
    store.setItem(slotKey(slotId), blobJson);
    store.setItem(SLOT_REGISTRY_KEY, regJson);
    return true;
  } catch {
    return false;
  }
}

// A new slot for a new pilot — the reference's pilot flow gives the new
// pilot its own named file (LoadPanel::WriteSnapshot copies the autosave to
// the named file, LoadPanel.cpp:597); this build's new pilot plays in a new
// slot. Returns the new slot's id, or null when the registry is at the cap
// (the caller reports it — the slot screen's Delete frees one), the pilot is
// unloaded, or the storage refuses the write.
export function allocateSlot(player: PlayerInfo, scene: SaveScene, storage?: SaveStorage, economy?: EconomySnapshot): string | null {
  if (!player.isLoaded()) return null;
  try {
    const store = storageOf(storage);
    if (!store) return null;
    const reg = readRegistry(store) ?? emptyRegistry();
    if (reg.slots.length >= SLOT_LIMIT) return null;
    reg.seq += 1;
    const id = `slot-${reg.seq}`;
    const blob = serializePlayer(player, scene, economy);
    reg.slots.push(recordFromBlob(id, blob));
    reg.recent = id;
    store.setItem(slotKey(id), encodeSave(blob));
    if (!writeRegistry(store, reg)) return null;
    return id;
  } catch {
    return null;
  }
}

// Drop a slot — its record and its blob. The recent pointer falls back to
// the newest savedAt when it pointed at the deleted slot (recentSlotId).
export function deleteSlot(slotId: string, storage?: SaveStorage): boolean {
  try {
    const store = storageOf(storage);
    if (!store) return false;
    migrateLegacySave(store);
    const reg = readRegistry(store);
    if (!reg) return false;
    const idx = reg.slots.findIndex(s => s.id === slotId);
    if (idx < 0) return false;
    reg.slots.splice(idx, 1);
    if (reg.recent === slotId) reg.recent = null;
    store.removeItem(slotKey(slotId));
    return writeRegistry(store, reg);
  } catch {
    return false;
  }
}

// The most recently saved slot (the reference's recent.txt — PlayerInfo.cpp:
// 624 reads it, :649 writes it at every Save). Null when the registry holds
// no slot; a pointer to a deleted slot falls back to the newest savedAt (the
// pointer is a hint, never a hard link — ties read the registry order).
export function recentSlotId(storage?: SaveStorage): string | null {
  try {
    const store = storageOf(storage);
    if (!store) return null;
    migrateLegacySave(store);
    const reg = readRegistry(store);
    if (!reg || !reg.slots.length) return null;
    if (reg.recent && reg.slots.some(s => s.id === reg.recent)) return reg.recent;
    let best = reg.slots[0];
    for (const s of reg.slots) if (s.savedAt > best.savedAt) best = s;
    return best.id;
  } catch {
    return null;
  }
}

// --- upload / download ------------------------------------------------------------

// What an upload did — the slot it landed in (and its display name), or the
// reason nothing landed: the file is not a save this build reads
// ('malformed'), it was written by another version ('version'), the registry
// is at the cap ('full'), or the storage is unreachable ('unavailable').
export type ImportResult =
  | { ok: true; slotId: string; name: string }
  | { ok: false; reason: 'malformed' | 'version' | 'full' | 'unavailable' };

// Upload — a save file from outside (downloaded from another machine, shared
// around). The file is parsed and validated exactly like a stored blob: the
// version check first (a foreign-version file says so, not "junk"), then the
// full shape check (decodeSave). A file that fails imports nothing. The
// imported game lands as a NEW slot — an upload never overwrites a slot —
// and a colliding display name takes a numeric suffix ("Elena Voss 2", then
// "Elena Voss 3", ...): the registry's label, so the suffix survives the
// slot's later saves. The recent pointer does NOT move — an import is not a
// save; recentSlotId's newest-savedAt fallback covers an imported-only
// registry.
export function importSlot(json: string, storage?: SaveStorage): ImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, reason: 'malformed' };
  if ((parsed as SaveBlob).v !== SAVE_VERSION) return { ok: false, reason: 'version' };
  const blob = decodeSave(json);
  if (!blob) return { ok: false, reason: 'malformed' };
  try {
    const store = storageOf(storage);
    if (!store) return { ok: false, reason: 'unavailable' };
    const reg = readRegistry(store) ?? emptyRegistry();
    if (reg.slots.length >= SLOT_LIMIT) return { ok: false, reason: 'full' };
    const pilotName = pilotDisplayName(blob);
    const taken = new Set(reg.slots.map(s => s.label ?? s.pilotName));
    let name = pilotName;
    let n = 2;
    while (taken.has(name)) {
      name = `${pilotName} ${n}`;
      n += 1;
    }
    reg.seq += 1;
    const id = `slot-${reg.seq}`;
    reg.slots.push(recordFromBlob(id, blob, name === pilotName ? undefined : name));
    store.setItem(slotKey(id), encodeSave(blob));
    if (!writeRegistry(store, reg)) return { ok: false, reason: 'unavailable' };
    return { ok: true, slotId: id, name };
  } catch {
    return { ok: false, reason: 'unavailable' };
  }
}

// The download file name — the pilot name and the in-game date, sanitized
// for a file system (the reference names its save files after the pilot,
// PlayerInfo.cpp:641). Letters, numbers, spaces, underscores, dots and dashes
// survive; whitespace collapses to underscores; the rest drops.
export function slotFileName(name: string, date: { day: number; month: number; year: number } | null): string {
  const cleaned = [...name
    .replace(/[^\p{L}\p{N} _.-]/gu, '')
    .replace(/\s+/g, '_')]
    .slice(0, 60)
    .join('')
    .replace(/^_+|_+$/g, '') || 'pilot';
  const when = date ? `_${date.day}-${date.month}-${date.year}` : '';
  return `${cleaned}${when}.json`;
}

// --- the autosave gate -------------------------------------------------------------

// The silent-save gate — this build's reading of the reference's CanBeSaved
// (PlayerInfo.cpp:5621-5624: !isDead && planet && system && !filePath.empty()
// && !pilot->IsLocked()). The bound slot stands in for the file path; the
// dead-player and locked-pilot terms have no faithful counterpart here (no
// death model, no locked pilot). The reference's `planet` term — no save while
// not at a planet — is read from the resume scene: planetName persists past
// takeoff and cannot mark "landed", but resumeScene does ('planet' landed,
// 'space' flight). What the gate reads: a slot is bound, the pilot is loaded,
// the player is in a system, and the player is landed.
export function canAutoSave(player: PlayerInfo, slotId: string | null, scene: SaveScene): boolean {
  if (!slotId) return false;
  if (!player.isLoaded()) return false;
  if (player.systemName === '') return false;
  return scene === 'planet';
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
      // The hired crew count — the reference's Ship::Save writes it
      // (Ship.cpp:1356).
      crew: s.crew,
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
    // Repair components (SPEC-0030) — zero writes no field, the
    // empty-block pattern above.
    repairParts: player.repairParts > 0 ? player.repairParts : undefined,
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
    if (blob.repairParts !== undefined
      && (!Number.isFinite(blob.repairParts) || blob.repairParts < 0)) return null;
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
// src/app/Game.ts loadSlot) appends them after this returns.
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
  // Repair components (SPEC-0030). A blob without the field reads 0.
  player.repairParts = Math.max(0, Math.floor(blob.repairParts ?? 0));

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
  // keeps) and resolves before applying (Game.loadSlot); a blob without the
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
// "<npc>" substitutions, Game.loadSlot) and before the restored game's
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