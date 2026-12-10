// The key bindings model (SPEC-0012) — the reference's Command keymap
// (Command.cpp:152-217) over localStorage: the defaults pin, the SetKey
// semantics (one command's change never touches another's binding), the
// clear guard on the menu command, the storage fallbacks, the shift-aware
// conflict check and the display labels.
//
// The tests inject a Map-backed storage (the SaveLoad.test.ts idiom) — the
// module runs headless, no DOM.

import { describe, expect, it, beforeEach } from 'vitest';
import {
  BINDINGS_KEY,
  COMMANDS,
  DEFAULT_BINDINGS,
  type BindingsStorage,
  type CommandId,
  bindingMatches,
  clearKeyBinding,
  hasConflict,
  keyBindings,
  keyLabel,
  keyLabels,
  loadKeyBindings,
  normalizeKey,
  resetKeyBindings,
  setKeyBinding,
} from '../game/KeyBindings';

// A Map-backed storage — the same shape the browser's localStorage carries
// (SaveLoad.test.ts injects the same idiom).
class FakeStorage implements BindingsStorage {
  readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

// A fresh module state per test: the defaults, no stored config.
function freshStore(): FakeStorage {
  const store = new FakeStorage();
  loadKeyBindings(store);
  return store;
}

const ev = (key: string, shiftKey = false) => ({ key, shiftKey });

beforeEach(() => {
  freshStore();
});

describe('the command table (REQ-0012.2)', () => {
  it('lists exactly the commands the port models, each named', () => {
    const ids = COMMANDS.map(c => c.id);
    expect(ids).toEqual([
      'menu', 'forward', 'left', 'right', 'reverse', 'stop', 'primary',
      'land', 'board', 'hail', 'jump', 'target', 'map', 'zoomIn', 'zoomOut',
      'abort', 'approach',
    ]);
    for (const def of COMMANDS) {
      expect(def.name.length).toBeGreaterThan(0);
    }
    // The reference's description strings (Command.cpp:46-88) where the
    // command exists there.
    const names = Object.fromEntries(COMMANDS.map(c => [c.id, c.name]));
    expect(names.menu).toBe('Show main menu');
    expect(names.forward).toBe('Forward thrust');
    expect(names.jump).toBe('Initiate hyperspace jump');
    expect(names.land).toBe('Land on planet / station');
    // keys.txt:11 / Command.cpp:62 — "Board selected ship" (issue #70 /
    // SPEC-0012 REQ-0012.12: board joins the modeled commands).
    expect(names.board).toBe('Board selected ship');
    expect(names.hail).toBe('Talk to selected ship');
    expect(names.target).toBe('Select next ship');
    expect(names.map).toBe('View star map');
    expect(names.primary).toBe('Fire primary weapon');
    expect(names.stop).toBe('Stop your ship');
  });

  it('every command has a default entry', () => {
    for (const def of COMMANDS) {
      expect(Array.isArray(DEFAULT_BINDINGS[def.id])).toBe(true);
    }
  });
});

describe('the defaults pin the reference\'s keys.txt set (REQ-0012.10, SPEC-0029)', () => {
  // The table is the reference's keys.txt letters for the commands the port
  // models (issue #25 / SPEC-0029): hail T (keys.txt:12), select next ship
  // N (keys.txt:15), the shared letters (land L, jump J, map M, fire Tab,
  // stop Shift+S) and the arrows — with the port's WASD aliases kept
  // alongside the movement keys as the recorded deviation (DESIGN.md §10,
  // issue #25 fork 1). H is unbound now that hail moved to T (the
  // reference's H is a fleet order the port does not model — a recorded
  // gap, docs/LIMITS.md); R stays inert (SPEC-0006).
  it('the flight keys match the keys.txt parity set', () => {
    expect(DEFAULT_BINDINGS.menu).toEqual([]);
    expect(DEFAULT_BINDINGS.forward).toEqual([
      { key: 'w', shift: false }, { key: 'ArrowUp', shift: false },
    ]);
    expect(DEFAULT_BINDINGS.reverse).toEqual([
      { key: 's', shift: false }, { key: 'ArrowDown', shift: false },
    ]);
    expect(DEFAULT_BINDINGS.left).toEqual([
      { key: 'a', shift: false }, { key: 'ArrowLeft', shift: false },
    ]);
    expect(DEFAULT_BINDINGS.right).toEqual([
      { key: 'd', shift: false }, { key: 'ArrowRight', shift: false },
    ]);
    expect(DEFAULT_BINDINGS.stop).toEqual([
      { key: 's', shift: true }, { key: 'ArrowDown', shift: true },
    ]);
    expect(DEFAULT_BINDINGS.primary).toEqual([{ key: 'Tab' }]);
    expect(DEFAULT_BINDINGS.land).toEqual([{ key: 'l' }]);
    // keys.txt:11 — "Board selected ship" 98 (SDLK_b); issue #70 /
    // SPEC-0012 REQ-0012.12 — board joins the modeled commands.
    expect(DEFAULT_BINDINGS.board).toEqual([{ key: 'b' }]);
    expect(DEFAULT_BINDINGS.jump).toEqual([{ key: 'j' }]);
    // keys.txt:15 — "Select next ship" 110; keys.txt:12 — "Talk to
    // selected ship" 116 (issue #25 fork 2: target T → N, hail H → T).
    expect(DEFAULT_BINDINGS.target).toEqual([{ key: 'n' }]);
    expect(DEFAULT_BINDINGS.hail).toEqual([{ key: 't' }]);
    expect(DEFAULT_BINDINGS.map).toEqual([{ key: 'm' }]);
    expect(DEFAULT_BINDINGS.zoomIn).toEqual([{ key: 'x' }, { key: '+' }, { key: '=' }]);
    expect(DEFAULT_BINDINGS.zoomOut).toEqual([{ key: 'z' }, { key: '-' }]);
    expect(DEFAULT_BINDINGS.abort).toEqual([{ key: 'Escape' }]);
    // SPEC-0027: the port's own approach command — Space, which the
    // reference binds to nothing (keys.txt carries no SDLK_SPACE entry).
    expect(DEFAULT_BINDINGS.approach).toEqual([{ key: ' ' }]);
  });

  it('the defaults match the dispatch key for key', () => {
    // The same events match the same commands the screens dispatch on —
    // the reference's letters (SPEC-0029) with the port's aliases and
    // port-only commands around them.
    expect(bindingMatches('map', ev('m'))).toBe(true);
    expect(bindingMatches('primary', ev('Tab'))).toBe(true);
    expect(bindingMatches('abort', ev('Escape'))).toBe(true);
    expect(bindingMatches('approach', ev(' '))).toBe(true);
    expect(bindingMatches('stop', ev('S', true))).toBe(true);
    expect(bindingMatches('stop', ev('ArrowDown', true))).toBe(true);
    expect(bindingMatches('jump', ev('j'))).toBe(true);
    expect(bindingMatches('land', ev('l'))).toBe(true);
    expect(bindingMatches('board', ev('b'))).toBe(true);
    expect(bindingMatches('target', ev('n'))).toBe(true);
    expect(bindingMatches('hail', ev('t'))).toBe(true);
    expect(bindingMatches('zoomIn', ev('+'))).toBe(true);
    expect(bindingMatches('zoomIn', ev('='))).toBe(true);
    expect(bindingMatches('zoomIn', ev('x'))).toBe(true);
    expect(bindingMatches('zoomIn', ev('X'))).toBe(true);
    expect(bindingMatches('zoomOut', ev('-'))).toBe(true);
    expect(bindingMatches('zoomOut', ev('z'))).toBe(true);
    expect(bindingMatches('forward', ev('w'))).toBe(true);
    expect(bindingMatches('forward', ev('ArrowUp'))).toBe(true);
    expect(bindingMatches('reverse', ev('s'))).toBe(true);
    expect(bindingMatches('left', ev('a'))).toBe(true);
    expect(bindingMatches('right', ev('d'))).toBe(true);
    // The old keys the parity moved stay negative (issue #25 fork 2):
    // hail no longer answers H (freed — a recorded gap), target no longer
    // answers T (T is hail now).
    expect(bindingMatches('hail', ev('h'))).toBe(false);
    expect(bindingMatches('target', ev('t'))).toBe(false);
    // The other negative cases stay negative.
    expect(bindingMatches('stop', ev('s'))).toBe(false);
    expect(bindingMatches('forward', ev('w', true))).toBe(false);
    expect(bindingMatches('zoomIn', ev('q'))).toBe(false);
    expect(bindingMatches('jump', ev('r'))).toBe(false);
    expect(bindingMatches('menu', ev('Escape'))).toBe(false);
  });
});

describe('normalizeKey', () => {
  it('lowercases single characters, passes the rest through', () => {
    expect(normalizeKey('W')).toBe('w');
    expect(normalizeKey('ArrowUp')).toBe('ArrowUp');
    expect(normalizeKey('+')).toBe('+');
  });
});

describe('setKeyBinding — the reference\'s SetKey semantics (REQ-0012.3, REQ-0012.4)', () => {
  it('rebinds the command and persists', () => {
    const store = freshStore();
    setKeyBinding('jump', { key: 'k' });
    expect(bindingMatches('jump', ev('k'))).toBe(true);
    expect(bindingMatches('jump', ev('j'))).toBe(false);
    expect(keyBindings().jump).toEqual([{ key: 'k' }]);
    // The write landed in the storage (the web analogue of keys.txt).
    const stored = JSON.parse(store.map.get(BINDINGS_KEY) ?? '{}') as Record<string, unknown>;
    expect(stored.jump).toEqual([{ key: 'k' }]);
  });

  it('replaces the whole key set — the default aliases go with it', () => {
    setKeyBinding('forward', { key: 'k' });
    expect(bindingMatches('forward', ev('k'))).toBe(true);
    expect(bindingMatches('forward', ev('ArrowUp'))).toBe(false);
  });

  it('a shared key stays mapped to the other command (Command.cpp:159-162)', () => {
    // Jump on J; bind Target to J as well — changing Target's mapping does
    // not touch Jump's, and both commands keep J (the reference's model:
    // one keycode can be assigned to multiple commands).
    setKeyBinding('target', { key: 'j' });
    expect(bindingMatches('jump', ev('j'))).toBe(true);
    expect(bindingMatches('target', ev('j'))).toBe(true);
    // Changing Target again leaves Jump alone.
    setKeyBinding('target', { key: 'n' });
    expect(bindingMatches('jump', ev('j'))).toBe(true);
    expect(bindingMatches('target', ev('j'))).toBe(false);
    expect(bindingMatches('target', ev('n'))).toBe(true);
  });

  it('records the shift state of a captured combo', () => {
    setKeyBinding('stop', { key: 'p', shift: true });
    expect(bindingMatches('stop', ev('P', true))).toBe(true);
    expect(bindingMatches('stop', ev('p'))).toBe(false);
  });
});

describe('clearKeyBinding (REQ-0012.6)', () => {
  it('empties the command\'s key set and persists', () => {
    const store = freshStore();
    expect(clearKeyBinding('land')).toBe(true);
    expect(bindingMatches('land', ev('l'))).toBe(false);
    expect(keyBindings().land).toEqual([]);
    const stored = JSON.parse(store.map.get(BINDINGS_KEY) ?? '{}') as Record<string, unknown>;
    expect(stored.land).toEqual([]);
  });

  it('refuses the menu command — the reference\'s clear guard', () => {
    // PreferencesPanel.cpp:313-318: x/Delete never clears the MENU binding.
    setKeyBinding('menu', { key: 'p' });
    expect(clearKeyBinding('menu')).toBe(false);
    expect(bindingMatches('menu', ev('p'))).toBe(true);
  });
});

describe('resetKeyBindings (REQ-0012.8)', () => {
  it('discards the stored config and restores the defaults', () => {
    const store = freshStore();
    setKeyBinding('jump', { key: 'k' });
    clearKeyBinding('land');
    resetKeyBindings();
    expect(bindingMatches('jump', ev('j'))).toBe(true);
    expect(bindingMatches('land', ev('l'))).toBe(true);
    expect(store.map.has(BINDINGS_KEY)).toBe(false);
  });
});

describe('loadKeyBindings — defaults first, the user config over them (REQ-0012.7)', () => {
  it('the stored config overrides per command (GameData.cpp:211-212)', () => {
    const store = new FakeStorage();
    store.map.set(BINDINGS_KEY, JSON.stringify({
      jump: [{ key: 'k' }],
      land: [],
    }));
    loadKeyBindings(store);
    expect(bindingMatches('jump', ev('k'))).toBe(true);
    expect(bindingMatches('land', ev('l'))).toBe(false);
    // The commands the config does not carry keep their defaults.
    expect(bindingMatches('map', ev('m'))).toBe(true);
  });

  it('a cleared command stays cleared across a reload', () => {
    // freshStore binds the module to this store, so the edits below persist
    // into it — the reload re-reads the same storage.
    const store = freshStore();
    setKeyBinding('jump', { key: 'k' });
    clearKeyBinding('land');
    // A reload: the module re-reads the storage.
    loadKeyBindings(store);
    expect(bindingMatches('jump', ev('k'))).toBe(true);
    expect(bindingMatches('land', ev('l'))).toBe(false);
  });

  it('unknown command names are ignored (the reference skips them too)', () => {
    // The example is scan — board was this test's example until issue #70
    // made it a command (SPEC-0012 REQ-0012.12); scan stays unmodeled.
    const store = new FakeStorage();
    store.map.set(BINDINGS_KEY, JSON.stringify({
      scan: [{ key: 'b' }],
      jump: [{ key: 'k' }],
    }));
    loadKeyBindings(store);
    expect(bindingMatches('jump', ev('k'))).toBe(true);
    // The unknown name engaged nothing — board keeps its own default.
    expect(bindingMatches('board', ev('b'))).toBe(true);
    expect(keyBindings().map).toEqual(DEFAULT_BINDINGS.map);
  });

  it('malformed storage falls back to the defaults', () => {
    const broken = new FakeStorage();
    broken.map.set(BINDINGS_KEY, 'not json');
    loadKeyBindings(broken);
    expect(bindingMatches('jump', ev('j'))).toBe(true);

    const wrongShape = new FakeStorage();
    wrongShape.map.set(BINDINGS_KEY, JSON.stringify([1, 2, 3]));
    loadKeyBindings(wrongShape);
    expect(bindingMatches('jump', ev('j'))).toBe(true);

    const badBinding = new FakeStorage();
    badBinding.map.set(BINDINGS_KEY, JSON.stringify({ jump: [{ nope: true }] }));
    loadKeyBindings(badBinding);
    expect(bindingMatches('jump', ev('j'))).toBe(true);
  });

  it('a command whose stored set is malformed keeps its default', () => {
    const store = new FakeStorage();
    store.map.set(BINDINGS_KEY, JSON.stringify({
      jump: [{ key: 'k' }, { shift: 7 }],
      land: [{ key: 'l' }],
    }));
    loadKeyBindings(store);
    expect(bindingMatches('jump', ev('j'))).toBe(true);
    expect(bindingMatches('land', ev('l'))).toBe(true);
  });

  it('no storage at all leaves the defaults', () => {
    const empty = new FakeStorage();
    loadKeyBindings(empty);
    expect(bindingMatches('jump', ev('j'))).toBe(true);
  });
});

describe('hasConflict — shift-aware (REQ-0012.4, SPEC-0012 decision 5)', () => {
  it('the defaults carry no conflict — Stop and Reverse share \'s\' but no press matches both', () => {
    for (const def of COMMANDS) {
      expect(hasConflict(def.id)).toBe(false);
    }
  });

  it('a shared key marks both commands', () => {
    setKeyBinding('target', { key: 'j' });
    expect(hasConflict('jump')).toBe(true);
    expect(hasConflict('target')).toBe(true);
    // An unrelated command stays clean.
    expect(hasConflict('land')).toBe(false);
  });

  it('shift-ruled-out sharing is not a conflict', () => {
    // Stop on 's' shifted, Reverse on 's' unshifted — no single press
    // matches both, so neither row is marked.
    expect(hasConflict('stop')).toBe(false);
    expect(hasConflict('reverse')).toBe(false);
    // Bind jump to 's' without a shift rule: an unshifted press matches
    // jump and reverse, a shifted one matches jump and stop — conflict.
    setKeyBinding('jump', { key: 's' });
    expect(hasConflict('jump')).toBe(true);
    expect(hasConflict('reverse')).toBe(true);
    expect(hasConflict('stop')).toBe(true);
  });

  it('an unbound command never conflicts', () => {
    clearKeyBinding('land');
    expect(hasConflict('land')).toBe(false);
  });
});

describe('the display labels (REQ-0012.9)', () => {
  it('formats a binding for the keycap', () => {
    expect(keyLabel({ key: 'w' })).toBe('W');
    expect(keyLabel({ key: 'ArrowUp' })).toBe('↑');
    expect(keyLabel({ key: 'ArrowDown' })).toBe('↓');
    expect(keyLabel({ key: 'ArrowLeft' })).toBe('←');
    expect(keyLabel({ key: 'ArrowRight' })).toBe('→');
    expect(keyLabel({ key: 'Escape' })).toBe('Esc');
    expect(keyLabel({ key: 'Tab' })).toBe('Tab');
    expect(keyLabel({ key: ' ' })).toBe('Space');
    expect(keyLabel({ key: '+', shift: true })).toBe('Shift++');
    expect(keyLabel({ key: 's', shift: true })).toBe('Shift+S');
  });

  it('lists the command\'s labels live', () => {
    expect(keyLabels('forward')).toEqual(['W', '↑']);
    expect(keyLabels('menu')).toEqual([]);
    setKeyBinding('jump', { key: 'k' });
    expect(keyLabels('jump')).toEqual(['K']);
  });
});

describe('the command ids the screens dispatch (REQ-0012.10)', () => {
  it('every command id is dispatchable through bindingMatches', () => {
    const ids: CommandId[] = COMMANDS.map(c => c.id);
    // A fresh binding per command engages on its own key alone.
    for (const id of ids) {
      setKeyBinding(id, { key: 'F9' });
      expect(bindingMatches(id, ev('F9'))).toBe(true);
    }
  });
});