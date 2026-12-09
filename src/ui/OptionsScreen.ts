// The options screen — the main menu's Options action opens it (the
// reference reaches its Preferences panel the same way). Today it carries
// one page: Controls — every bindable command the port models, one row per
// command with its current key(s) (SPEC-0012).
//
// The interaction model is the reference's controls page
// (PreferencesPanel.cpp:246-252, :322-337): click a row → the "press a
// key" capture state → the next keypress becomes the binding; Escape
// cancels the capture. The menu command ("Show main menu") asks for
// confirmation before it can be rebound — the reference's dialog, verbatim
// — and carries no clear control (PreferencesPanel.cpp:313-318). Every
// other row clears with its × control (the reference's x/Delete, in the
// port's click-driven idiom — SPEC-0012 decision 4).
//
// Touch (SPEC-0012 REQ-0012.11): the screen stays viewable and every row
// stays tappable; the capture waits for the next physical keypress — there
// is no on-screen keyboard capture.
//
// The bindings themselves live in src/game/KeyBindings.ts; this screen is
// the only place that mutates them.

import { createScreen } from './Panel';
import type { Audio } from '../audio/Audio';
import {
  COMMANDS,
  type CommandId,
  type KeyBinding,
  clearKeyBinding,
  hasConflict,
  keyLabels,
  normalizeKey,
  resetKeyBindings,
  setKeyBinding,
} from '../game/KeyBindings';

// The reference's confirmation, verbatim (PreferencesPanel.cpp:330-333).
const MENU_REBIND_WARNING =
  'Rebinding this key will change the keypress you need to access this menu. ' +
  "You really shouldn't rebind this unless needed.";

// Modifier-only presses never become a binding — the capture waits for a
// real key (SPEC-0012 decision 8). Shifted combos (Shift+S) capture as
// Shift+key.
const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta']);

export interface OptionsScreenOptions {
  audio: Audio;
  // Close the screen — the app swaps it for the main menu.
  onClose: () => void;
}

export class OptionsScreen {
  readonly element: HTMLElement;
  private audio: Audio;
  private onClose: () => void;

  private listEl: HTMLElement;
  private statusEl: HTMLElement;
  // The row in its "press a key" capture state (the reference's `editing`).
  private capturing: CommandId | null = null;
  // The row awaiting the menu-key confirmation (the reference's DialogPanel
  // push, PreferencesPanel.cpp:322-337).
  private confirming: CommandId | null = null;
  private confirmOverlay: HTMLElement | null = null;

  constructor(options: OptionsScreenOptions) {
    this.audio = options.audio;
    this.onClose = options.onClose;

    this.element = createScreen('options-screen');

    const col = document.createElement('div');
    col.className = 'options-col';

    const kicker = document.createElement('div');
    kicker.className = 'options-kicker';
    kicker.textContent = 'Options';

    const title = document.createElement('h1');
    title.className = 'options-title';
    title.textContent = 'CONTROLS';

    const note = document.createElement('div');
    note.className = 'options-note';
    note.textContent =
      'Click a row, then press the key you want. Esc cancels the capture.';

    this.listEl = document.createElement('div');
    this.listEl.className = 'options-list';

    this.statusEl = document.createElement('div');
    this.statusEl.className = 'options-status';

    col.append(kicker, title, note, this.listEl);

    // The footer — Reset to defaults (left) and Back (right), pinned like
    // the save-slot screen's controls.
    const footer = document.createElement('div');
    footer.className = 'options-footer';

    const reset = document.createElement('button');
    reset.type = 'button';
    reset.className = 'options-reset';
    reset.textContent = 'Reset to defaults';
    reset.addEventListener('mouseenter', () => this.audio.play('soft'));
    reset.addEventListener('click', () => {
      this.audio.play('normal');
      this.capturing = null;
      resetKeyBindings();
      this.setStatus('Bindings reset to defaults.');
      this.renderList();
    });

    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'options-back';
    back.innerHTML = '<span class="menu-key">Esc</span> Back';
    back.addEventListener('mouseenter', () => this.audio.play('soft'));
    back.addEventListener('click', () => {
      this.audio.play('normal');
      this.onClose();
    });

    footer.append(reset, this.statusEl, back);
    col.append(footer);
    this.element.append(col);

    this.renderList();
  }

  // --- the list ─────────────────────────────────────────────────────────────

  private renderList(): void {
    this.listEl.textContent = '';
    for (const def of COMMANDS) {
      const row = document.createElement('div');
      row.className = 'options-row';
      row.dataset.command = def.id;
      if (this.capturing === def.id) row.classList.add('is-capturing');

      const main = document.createElement('button');
      main.type = 'button';
      main.className = 'options-row-main';

      const name = document.createElement('span');
      name.className = 'options-row-name';
      name.textContent = def.name;
      main.appendChild(name);

      const keys = document.createElement('span');
      keys.className = 'options-row-keys';
      if (this.capturing === def.id) {
        keys.textContent = 'Press a key… (Esc cancels)';
        keys.classList.add('options-row-capture');
      } else {
        const labels = keyLabels(def.id);
        if (labels.length === 0) {
          keys.textContent = 'Unbound';
          keys.classList.add('options-row-unbound');
        } else {
          for (const label of labels) {
            const cap = document.createElement('span');
            cap.className = 'menu-key';
            cap.textContent = label;
            keys.appendChild(cap);
          }
          if (hasConflict(def.id)) {
            const badge = document.createElement('span');
            badge.className = 'options-conflict';
            badge.textContent = 'shared key';
            badge.title = 'Another command is bound to the same key.';
            keys.appendChild(badge);
          }
        }
      }
      main.appendChild(keys);
      main.addEventListener('mouseenter', () => this.audio.play('soft'));
      main.addEventListener('click', () => this.clickRow(def.id));
      row.appendChild(main);

      // The clear control — every row except the menu (the reference's
      // guard, PreferencesPanel.cpp:313-318). An unbound row has nothing
      // to clear.
      if (def.id !== 'menu') {
        const clear = document.createElement('button');
        clear.type = 'button';
        clear.className = 'options-row-clear';
        clear.textContent = '×';
        clear.title = 'Clear this binding';
        clear.setAttribute('aria-label', `Clear the ${def.name} binding`);
        clear.disabled = keyLabels(def.id).length === 0;
        clear.addEventListener('mouseenter', () => this.audio.play('soft'));
        clear.addEventListener('click', () => {
          this.audio.play('normal');
          this.capturing = null;
          clearKeyBinding(def.id);
          this.renderList();
        });
        row.appendChild(clear);
      }

      this.listEl.appendChild(row);
    }
  }

  private clickRow(commandId: CommandId): void {
    this.audio.play('normal');
    if (this.capturing === commandId) return;
    if (commandId === 'menu') {
      // The reference asks before the menu key can be rebound — the screen
      // must never lock itself out of its own way back (SPEC-0012
      // REQ-0012.5).
      this.showConfirm(commandId);
      return;
    }
    this.startCapture(commandId);
  }

  private startCapture(commandId: CommandId): void {
    this.capturing = commandId;
    this.renderList();
  }

  private cancelCapture(): void {
    this.capturing = null;
    this.renderList();
  }

  // --- the menu-key confirmation (PreferencesPanel.cpp:322-337) ─────────────

  private showConfirm(commandId: CommandId): void {
    this.cancelConfirm();
    this.confirming = commandId;

    const overlay = document.createElement('div');
    overlay.className = 'options-confirm';
    overlay.setAttribute('role', 'alertdialog');

    const card = document.createElement('div');
    card.className = 'options-confirm-card';

    const text = document.createElement('p');
    text.className = 'options-confirm-text';
    text.textContent = MENU_REBIND_WARNING;

    const buttons = document.createElement('div');
    buttons.className = 'options-confirm-buttons';

    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'options-confirm-cancel';
    cancel.textContent = 'Cancel';
    cancel.addEventListener('click', () => {
      this.audio.play('soft');
      this.cancelConfirm();
    });

    const ok = document.createElement('button');
    ok.type = 'button';
    ok.className = 'options-confirm-ok';
    ok.textContent = 'Rebind';
    ok.addEventListener('click', () => {
      this.audio.play('normal');
      this.confirming = null;
      overlay.remove();
      this.confirmOverlay = null;
      this.startCapture(commandId);
    });

    buttons.append(cancel, ok);
    card.append(text, buttons);
    overlay.appendChild(card);
    this.element.appendChild(overlay);
    this.confirmOverlay = overlay;
  }

  private cancelConfirm(): void {
    this.confirming = null;
    this.confirmOverlay?.remove();
    this.confirmOverlay = null;
  }

  private setStatus(message: string): void {
    this.statusEl.textContent = message;
  }

  // --- the screen contract ──────────────────────────────────────────────────

  mount(): void {
    requestAnimationFrame(() => this.element.classList.add('is-visible'));
  }

  unmount(): void {
    this.element.classList.remove('is-visible');
    this.capturing = null;
    this.cancelConfirm();
  }

  handleKey(event: KeyboardEvent): boolean {
    // The confirmation is modal — every key waits for the buttons, Escape
    // cancels (the reference's confirm dialogs bind Escape to cancel,
    // DialogScreen.ts:108-112).
    if (this.confirming !== null) {
      if (event.key === 'Escape') {
        event.preventDefault();
        this.cancelConfirm();
      }
      return true;
    }
    // The capture state: the next keypress becomes the binding; Escape
    // cancels (the reference, PreferencesPanel.cpp:246-252).
    if (this.capturing !== null) {
      if (event.key === 'Escape') {
        event.preventDefault();
        this.audio.play('soft');
        this.cancelCapture();
        return true;
      }
      if (MODIFIER_KEYS.has(event.key)) return true;
      event.preventDefault();
      const key = normalizeKey(event.key);
      const binding: KeyBinding = event.shiftKey ? { key, shift: true } : { key };
      const commandId = this.capturing;
      this.capturing = null;
      setKeyBinding(commandId, binding);
      this.audio.play('normal');
      this.renderList();
      return true;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      this.audio.play('normal');
      this.onClose();
      return true;
    }
    return false;
  }
}