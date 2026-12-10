// Key bindings — the port's key map, modelled on the reference's Command.
//
// The reference keeps one keycode per command (keycodeForCommand), rebuilds
// the reverse lookup on every change (commandForKeycode + keycodeCount,
// Command.cpp:152-217), and on boot loads the data defaults first and the
// user config over them (GameData.cpp:211-212). This module carries the same
// model over the web:
//
//   - the command table is the commands the port models, in the reference's
//     enumeration order (Command.cpp:46-88) plus the port's own zoom and
//     abort commands at the end;
//   - a command holds a set of key bindings — one captured key after a
//     rebind (the reference's one-keycode-per-command model), the port's
//     default aliases (W + ArrowUp) until then;
//   - the defaults are the reference's keys.txt letters for the commands the
//     port models (issue #25 / SPEC-0029 — hail T, target N), with the
//     port's WASD aliases kept alongside the arrows as a recorded deviation
//     (DESIGN.md §10); the reset control restores this table (SPEC-0012
//     decision 6);
//   - storage is localStorage under 'boundless-sky:keys' — the web analogue
//     of the config keys.txt (PreferencesPanel.cpp:1382).
//
// Changing one command never touches another: setKeyBinding replaces the
// command's own set only (the reference's SetKey, Command.cpp:199-217 —
// "if two commands are mapped to the same key and you change one of them,
// the other stays mapped"). One key may be bound to several commands;
// hasConflict marks the sharing for the UI (the reference's HasConflict,
// Command.cpp:258-269), shift-aware: two bindings conflict only when one
// press can match both (SPEC-0012 decision 5).

// --- the command table ------------------------------------------------------

// The commands the port models. The reference enumerates more (scan,
// the fleet orders, …) — those get rows here when the port models them
// (issue #26); unmodeled commands are not listed (SPEC-0012 decision 3).
// Board joined the table with its issue #70 binding (SPEC-0030
// REQ-0030.3; SPEC-0012 decision 12) — the asteroid half of that command
// is SPEC-0030's recorded deviation.
export type CommandId =
  | 'menu'
  | 'forward'
  | 'left'
  | 'right'
  | 'reverse'
  | 'stop'
  | 'primary'
  | 'land'
  | 'board'
  | 'hail'
  | 'jump'
  | 'target'
  | 'map'
  | 'zoomIn'
  | 'zoomOut'
  | 'abort'
  | 'approach';

export interface CommandDef {
  id: CommandId;
  // The reference's description string (Command.cpp:46-88) — the name the
  // options screen shows and the saved settings would cite.
  name: string;
}

// The display order. The reference enumerates STOP near the end
// (Command.cpp:87); the port groups it with the movement keys, and the
// port's own commands (zoom, abort, approach) close the list.
export const COMMANDS: CommandDef[] = [
  { id: 'menu', name: 'Show main menu' },
  { id: 'forward', name: 'Forward thrust' },
  { id: 'left', name: 'Turn left' },
  { id: 'right', name: 'Turn right' },
  { id: 'reverse', name: 'Reverse' },
  { id: 'stop', name: 'Stop your ship' },
  { id: 'primary', name: 'Fire primary weapon' },
  { id: 'land', name: 'Land on planet / station' },
  // keys.txt:11 — "Board selected ship" 98 ('b'). The reference's
  // enumeration order: BOARD right after LAND (Command.cpp:61-62). The
  // ship path is the Board button's board order (the CanBoard gate —
  // SPEC-0018); the key's asteroid extension is SPEC-0030 REQ-0030.3/.4
  // (issue #70, the owner's "I want the board key to work for ships").
  { id: 'board', name: 'Board selected ship' },
  { id: 'hail', name: 'Talk to selected ship' },
  { id: 'jump', name: 'Initiate hyperspace jump' },
  { id: 'target', name: 'Select next ship' },
  { id: 'map', name: 'View star map' },
  { id: 'zoomIn', name: 'Zoom in' },
  { id: 'zoomOut', name: 'Zoom out' },
  { id: 'abort', name: 'Abort flight' },
  // The port's own (SPEC-0027): the reference has no approach command —
  // keys.txt binds nothing to Space, so the default costs no parity.
  { id: 'approach', name: 'Approach target' },
];

// --- the binding model ------------------------------------------------------

export interface KeyBinding {
  // The normalized key: single characters lowercased, everything else as
  // event.key (the normalization FlightScreen has always used).
  key: string;
  // undefined: the shift state does not matter. false: shift must NOT be
  // held. true: shift must be held (the Stop bindings).
  shift?: boolean;
}

// The defaults — the reference's keys.txt letters for the commands the port
// models (issue #25 / SPEC-0029): hail on T (keys.txt:12 "Talk to selected
// ship" 116), select next ship on N (keys.txt:15 "Select next ship" 110),
// the letters the port already shared (land L, jump J, map M, fire Tab,
// reverse S, stop Shift+S/Shift+Down) and the movement arrows with the
// port's WASD aliases kept alongside them (the recorded deviation,
// DESIGN.md §10 — the reference binds the arrows alone, keys.txt:2-4/:6).
// The menu command has no default key: the port opens the main menu by the
// Menu-button click only (SPEC-0012 decision 11), and Esc in flight stays
// the abort command — the paused ships menu, SPEC-0015 (issue #25 fork 3).
// H is unbound now that hail moved to T: the reference's H is "Fleet: Hold
// position" (keys.txt:32), a command the port does not model (no escorts) —
// a recorded gap (docs/LIMITS.md, issue #25 fork 4), as is R (nearest
// hostile, inert since SPEC-0006).
export const DEFAULT_BINDINGS: Record<CommandId, KeyBinding[]> = {
  menu: [],
  forward: [{ key: 'w', shift: false }, { key: 'ArrowUp', shift: false }],
  left: [{ key: 'a', shift: false }, { key: 'ArrowLeft', shift: false }],
  right: [{ key: 'd', shift: false }, { key: 'ArrowRight', shift: false }],
  reverse: [{ key: 's', shift: false }, { key: 'ArrowDown', shift: false }],
  stop: [{ key: 's', shift: true }, { key: 'ArrowDown', shift: true }],
  primary: [{ key: 'Tab' }],
  land: [{ key: 'l' }],
  // keys.txt:11 — "Board selected ship" 98 ('b'). The reference's b is
  // ship-only; the port's board command also boards a locked asteroid
  // inside the board radius (SPEC-0030 REQ-0030.3/.4 — the recorded
  // deviation, DESIGN.md §10).
  board: [{ key: 'b' }],
  // keys.txt:12 — "Talk to selected ship" 116 (T). The port's old H moved
  // here (issue #25 fork 2); H itself is a recorded gap (above).
  hail: [{ key: 't' }],
  jump: [{ key: 'j' }],
  // keys.txt:15 — "Select next ship" 110 (N). The port's old T moved here
  // (issue #25 fork 2): the command targets the nearest/cycling ship.
  target: [{ key: 'n' }],
  map: [{ key: 'm' }],
  zoomIn: [{ key: 'x' }, { key: '+' }, { key: '=' }],
  zoomOut: [{ key: 'z' }, { key: '-' }],
  abort: [{ key: 'Escape' }],
  // Space — inert in the reference (keys.txt carries no SDLK_SPACE entry),
  // so the binding costs no parity (SPEC-0027).
  approach: [{ key: ' ' }],
};

// The storage key — the web analogue of the config keys.txt. The prefix
// follows the save slots' ('boundless-sky:save-slots', SaveLoad.ts:295).
export const BINDINGS_KEY = 'boundless-sky:keys';

// --- the key normalization ---------------------------------------------------

// The normalization every key check in the port uses: single characters are
// lowercased (Shift+W is the 'w' key), everything else passes through
// (ArrowUp, Tab, Escape, …).
export function normalizeKey(key: string): string {
  return key.length === 1 ? key.toLowerCase() : key;
}

// A minimal event shape — a real KeyboardEvent satisfies it, and the unit
// tests synthesize one.
export interface KeyEventLike {
  key: string;
  shiftKey?: boolean;
}

function bindingMatchesOne(binding: KeyBinding, event: KeyEventLike): boolean {
  if (normalizeKey(event.key) !== binding.key) return false;
  if (binding.shift === undefined) return true;
  return binding.shift === (event.shiftKey === true);
}

// Whether this event matches any of the command's bindings.
export function bindingMatches(commandId: CommandId, event: KeyEventLike): boolean {
  return (keyBindings()[commandId] ?? []).some(b => bindingMatchesOne(b, event));
}

// --- the conflict check (the reference's HasConflict, shift-aware) -----------

// Two bindings conflict when one press can match both: the same key, and
// shift states that do not rule each other out (one undefined matches
// either; both defined must be equal).
function overlaps(a: KeyBinding, b: KeyBinding): boolean {
  if (a.key !== b.key) return false;
  if (a.shift === undefined || b.shift === undefined) return true;
  return a.shift === b.shift;
}

// Whether the command's key is also bound to another command — the UI marks
// the row (the reference's conflict warning, PreferencesPanel.cpp:694).
export function hasConflict(commandId: CommandId): boolean {
  const mine = keyBindings()[commandId] ?? [];
  if (mine.length === 0) return false;
  for (const def of COMMANDS) {
    if (def.id === commandId) continue;
    const theirs = keyBindings()[def.id] ?? [];
    if (mine.some(a => theirs.some(b => overlaps(a, b)))) return true;
  }
  return false;
}

// --- the display labels ------------------------------------------------------

const LABEL_OVERRIDES: Record<string, string> = {
  ' ': 'Space',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Escape: 'Esc',
};

// The keycap text for one binding: single characters uppercased, the
// reference's arrow glyphs, Escape as Esc, a held Shift prefixed.
export function keyLabel(binding: KeyBinding): string {
  let base: string;
  if (Object.prototype.hasOwnProperty.call(LABEL_OVERRIDES, binding.key)) {
    base = LABEL_OVERRIDES[binding.key];
  } else {
    base = binding.key.length === 1 ? binding.key.toUpperCase() : binding.key;
  }
  return binding.shift ? `Shift+${base}` : base;
}

// The command's bindings as label strings, in order.
export function keyLabels(commandId: CommandId): string[] {
  return (keyBindings()[commandId] ?? []).map(keyLabel);
}

// --- the storage -------------------------------------------------------------

// The storage this module reads and writes — localStorage by default, the
// same shape and the same guarded access as the save slots' (SaveLoad.ts
// :255-277: the browser can refuse access entirely, privacy modes throw on
// the property itself). The tests inject a Map-backed storage.
export interface BindingsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function defaultStorage(): BindingsStorage | null {
  try {
    const ls = (globalThis as { localStorage?: BindingsStorage }).localStorage;
    return ls ?? null;
  } catch {
    return null;
  }
}

function cloneDefaults(): Record<CommandId, KeyBinding[]> {
  const copy = {} as Record<CommandId, KeyBinding[]>;
  for (const def of COMMANDS) copy[def.id] = DEFAULT_BINDINGS[def.id].map(b => ({ ...b }));
  return copy;
}

// One stored binding — the shape validated on read.
function parseBinding(value: unknown): KeyBinding | null {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as { key?: unknown; shift?: unknown };
  if (typeof raw.key !== 'string' || raw.key.length === 0) return null;
  if (raw.shift !== undefined && typeof raw.shift !== 'boolean') return null;
  const key = normalizeKey(raw.key);
  if (key.length === 0) return null;
  return raw.shift === undefined ? { key } : { key, shift: raw.shift };
}

// The stored user config, validated per command (the reference's
// LoadSettings: unknown command names are skipped, Command.cpp:152-183). A
// command whose stored set does not validate keeps its default — the data
// defaults load first, the user config overrides what it validly carries
// (GameData.cpp:211-212).
function readStored(storage: BindingsStorage | null): Partial<Record<CommandId, KeyBinding[]>> {
  if (!storage) return {};
  let raw: string | null;
  try {
    raw = storage.getItem(BINDINGS_KEY);
  } catch {
    return {};
  }
  if (!raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (typeof parsed !== 'object' || parsed === null) return {};
  const record = parsed as Record<string, unknown>;
  const out: Partial<Record<CommandId, KeyBinding[]>> = {};
  for (const def of COMMANDS) {
    const value = record[def.id];
    if (!Array.isArray(value)) continue;
    const bindings: KeyBinding[] = [];
    let valid = true;
    for (const item of value) {
      const binding = parseBinding(item);
      if (!binding) {
        valid = false;
        break;
      }
      bindings.push(binding);
    }
    if (valid) out[def.id] = bindings;
  }
  return out;
}

let active: BindingsStorage | null = null;
let loaded = false;
let current: Record<CommandId, KeyBinding[]> = cloneDefaults();

// (Re)load the bindings: the defaults first, the stored user config over
// them. Called lazily on first use; the tests call it directly with an
// injected storage.
export function loadKeyBindings(storage?: BindingsStorage | null): void {
  active = storage ?? defaultStorage();
  const stored = readStored(active);
  current = cloneDefaults();
  for (const def of COMMANDS) {
    const value = stored[def.id];
    if (value) current[def.id] = value;
  }
  loaded = true;
}

function ensureLoaded(): void {
  if (!loaded) loadKeyBindings();
}

// The live table — what the screens read.
export function keyBindings(): Record<CommandId, KeyBinding[]> {
  ensureLoaded();
  return current;
}

function save(): void {
  ensureLoaded();
  try {
    active?.setItem(BINDINGS_KEY, JSON.stringify(current));
  } catch {
    // The storage refused the write (quota, privacy mode) — the bindings
    // stay live for this session; the next boot falls back to the defaults.
  }
}

// Bind this key to the command, replacing every key the command held — the
// reference's SetKey (Command.cpp:199-217): the other commands keep their
// mappings, shared key included.
export function setKeyBinding(commandId: CommandId, binding: KeyBinding): void {
  ensureLoaded();
  current[commandId] = [{ ...binding }];
  save();
}

// Remove every key of the command. The reference refuses to clear the menu
// key (PreferencesPanel.cpp:313-318) — so does this; the UI does not offer
// the control on that row either (SPEC-0012 REQ-0012.5). Returns whether
// the clear landed.
export function clearKeyBinding(commandId: CommandId): boolean {
  ensureLoaded();
  if (commandId === 'menu') return false;
  current[commandId] = [];
  save();
  return true;
}

// Discard the stored user config and restore the defaults (the reset
// control — the reference has none; its config file is edited by hand).
export function resetKeyBindings(): void {
  ensureLoaded();
  current = cloneDefaults();
  try {
    active?.removeItem(BINDINGS_KEY);
  } catch {
    // Same guarded access as save().
  }
}