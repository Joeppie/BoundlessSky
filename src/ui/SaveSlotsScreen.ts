// The save-slot screen — the load/save slot list the menu's LOAD GAME opens.
//
// The reference's LoadPanel is the content model (one row per save, load /
// delete per row, the pilot's named file the new flow copies — LoadPanel.cpp:
// 597); this project's panel aesthetic is the look (the startconditions
// screen's list idiom: indexed rows, the selected-row glow, the pinned
// controls). Per row: Load / Download / Delete (delete confirms inline — a
// destructive action never fires on the first tap), plus an Upload button
// for a save file from outside (src/game/SaveLoad.ts importSlot). The empty
// registry says what to do first: start a new pilot.
//
// The rows read the registry live (getSlots) — a delete or an upload
// re-renders the list in place; the most recently saved slot rides first
// (savedAt, descending — the registry order stays creation-deterministic in
// src/game/SaveLoad.ts).

import { createScreen } from './Panel';
import type { Audio } from '../audio/Audio';
import { SLOT_LIMIT, type SaveSlotInfo } from '../game/SaveLoad';
import { Date as GameDate } from '../util/Date';

export interface SaveSlotsScreenOptions {
  audio: Audio;
  // The live slot list — re-read after a delete or an upload so the screen
  // never renders a stale row.
  getSlots: () => SaveSlotInfo[];
  // Load a slot: null when the game resumed (the screen is replaced by the
  // app), the status message when it did not (the screen stays, shows it).
  onLoad: (slotId: string) => Promise<string | null>;
  onDownload: (slotId: string) => void;
  onDelete: (slotId: string) => void;
  // Upload a file: null on success (the re-rendered list shows the new row),
  // the failure message otherwise (nothing was imported).
  onUpload: (file: File) => Promise<string | null>;
  onBack: () => void;
}

export class SaveSlotsScreen {
  readonly element: HTMLElement;
  private audio: Audio;
  private getSlots: () => SaveSlotInfo[];
  private onLoad: (slotId: string) => Promise<string | null>;
  private onDownload: (slotId: string) => void;
  private onDelete: (slotId: string) => void;
  private onUpload: (file: File) => Promise<string | null>;
  private onBack: () => void;

  private listEl: HTMLElement;
  private statusEl: HTMLElement;
  private countEl: HTMLElement;
  private uploadInput: HTMLInputElement;
  private uploadButton: HTMLButtonElement;
  private rows: SaveSlotInfo[] = [];
  private selected = 0;
  // The row awaiting its delete confirmation — a destructive action never
  // fires on the first tap (the button turns into "Confirm?" for one more).
  private confirmId: string | null = null;
  private busy = false;

  constructor(opts: SaveSlotsScreenOptions) {
    this.audio = opts.audio;
    this.getSlots = opts.getSlots;
    this.onLoad = opts.onLoad;
    this.onDownload = opts.onDownload;
    this.onDelete = opts.onDelete;
    this.onUpload = opts.onUpload;
    this.onBack = opts.onBack;

    this.element = createScreen('saveslots-screen');

    const col = document.createElement('div');
    col.className = 'saveslots-col';

    const kicker = document.createElement('div');
    kicker.className = 'saveslots-kicker';
    kicker.textContent = 'Save slots';

    const title = document.createElement('h1');
    title.className = 'saveslots-title';
    title.textContent = 'SAVED GAMES';

    this.listEl = document.createElement('div');
    this.listEl.className = 'saveslots-list';

    this.statusEl = document.createElement('div');
    this.statusEl.className = 'saveslots-status';

    col.append(kicker, title, this.listEl, this.statusEl);

    // The controls — Upload (left) and Back (right), pinned like the
    // startconditions screen's, with the slot counter between them.
    const controls = document.createElement('div');
    controls.className = 'saveslots-controls';

    this.uploadInput = document.createElement('input');
    this.uploadInput.type = 'file';
    this.uploadInput.accept = '.json,application/json';
    this.uploadInput.className = 'saveslots-file-input';
    this.uploadInput.tabIndex = -1;
    this.uploadInput.addEventListener('change', () => void this.takeFile());

    this.uploadButton = document.createElement('button');
    this.uploadButton.type = 'button';
    this.uploadButton.className = 'saveslots-button saveslots-button--upload';
    this.uploadButton.innerHTML = '<span class="saveslots-button-label">Upload</span><span class="saveslots-button-key">U</span>';
    this.uploadButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    this.uploadButton.addEventListener('click', () => {
      this.audio.play('normal');
      this.uploadInput.click();
    });

    this.countEl = document.createElement('div');
    this.countEl.className = 'saveslots-count';

    const backButton = document.createElement('button');
    backButton.type = 'button';
    backButton.className = 'saveslots-button saveslots-button--back';
    backButton.innerHTML = '<span class="saveslots-button-label">Back to Menu</span><span class="saveslots-button-key">B</span>';
    backButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    backButton.addEventListener('click', () => { this.audio.play('soft'); this.onBack(); });

    controls.append(this.uploadButton, this.countEl, backButton);
    this.element.append(col, controls, this.uploadInput);

    this.render();
  }

  // The list — newest save first (savedAt descending; ties read the registry
  // order), the selected row glowing, the delete confirmation inline.
  private render(): void {
    this.rows = [...this.getSlots()].sort((a, b) => b.savedAt - a.savedAt);
    if (this.selected >= this.rows.length) this.selected = Math.max(0, this.rows.length - 1);
    if (this.confirmId && !this.rows.some(r => r.id === this.confirmId)) this.confirmId = null;

    this.listEl.innerHTML = '';
    if (!this.rows.length) {
      const empty = document.createElement('div');
      empty.className = 'saveslots-empty';
      empty.textContent = 'No saved games yet — start a new pilot.';
      this.listEl.appendChild(empty);
    }
    this.rows.forEach((slot, i) => {
      this.listEl.appendChild(this.renderRow(slot, i));
    });

    this.countEl.textContent = this.rows.length
      ? `${this.rows.length} / ${SLOT_LIMIT} slots`
      : '';
    this.uploadButton.disabled = this.busy;
  }

  private renderRow(slot: SaveSlotInfo, index: number): HTMLElement {
    const row = document.createElement('div');
    row.className = 'saveslots-row';
    if (index === this.selected) row.classList.add('is-selected');
    if (slot.id === this.confirmId) row.classList.add('is-confirming');

    const idx = document.createElement('span');
    idx.className = 'saveslots-row-index';
    idx.textContent = String(index + 1).padStart(2, '0');

    const text = document.createElement('span');
    text.className = 'saveslots-row-text';
    const name = document.createElement('span');
    name.className = 'saveslots-row-name';
    name.textContent = slot.name;
    const sub = document.createElement('span');
    sub.className = 'saveslots-row-sub';
    const when = slot.date ? new GameDate(slot.date.day, slot.date.month, slot.date.year).toString() : 'No date';
    const scene = slot.scene === 'planet'
      ? (slot.planet ? `on ${slot.planet}` : 'on planet')
      : 'in space';
    sub.textContent = `${when} · ${slot.system || '—'} · ${scene}`;
    const meta = document.createElement('span');
    meta.className = 'saveslots-row-meta';
    meta.textContent = `${slot.credits.toLocaleString('en-US')} credits · ${slot.shipCount} ${slot.shipCount === 1 ? 'ship' : 'ships'} · saved ${this.formatSavedAt(slot.savedAt)}`;
    text.append(name, sub, meta);

    const actions = document.createElement('span');
    actions.className = 'saveslots-row-actions';
    actions.append(
      this.rowButton('Load', 'load', () => void this.loadRow(slot.id)),
      this.rowButton('Download', 'download', () => {
        this.audio.play('soft');
        this.confirmId = null;
        this.onDownload(slot.id);
      }),
    );
    const deleteButton = this.rowButton(
      slot.id === this.confirmId ? 'Confirm?' : 'Delete',
      'delete',
      () => this.clickDelete(slot.id),
    );
    actions.appendChild(deleteButton);

    row.append(idx, text, actions);
    row.addEventListener('click', () => {
      if (this.selected !== index) {
        this.selected = index;
        this.audio.play('soft');
        this.render();
      }
    });
    return row;
  }

  private rowButton(label: string, variant: 'load' | 'download' | 'delete', onClick: () => void): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `saveslots-row-button saveslots-row-button--${variant}`;
    button.textContent = label;
    button.addEventListener('mouseenter', () => this.audio.play('soft'));
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      onClick();
    });
    return button;
  }

  private clickDelete(slotId: string): void {
    if (this.confirmId !== slotId) {
      // First tap — arm the confirmation (the button reads "Confirm?").
      this.audio.play('soft');
      this.confirmId = slotId;
      this.render();
      return;
    }
    // Second tap — the delete lands. The current slot re-creates its record
    // on the next save (the reference re-creates the file the same way), so
    // a running game is never stranded by deleting its own slot.
    this.audio.play('normal');
    this.confirmId = null;
    this.onDelete(slotId);
    this.setStatus('Slot deleted.');
    this.render();
  }

  private async loadRow(slotId: string): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.audio.play('normal');
    this.confirmId = null;
    const message = await this.onLoad(slotId);
    this.busy = false;
    // A resumed game replaces this screen; the status only shows on failure.
    if (message) {
      this.audio.play('failure');
      this.setStatus(message);
      this.render();
    }
  }

  private async takeFile(): Promise<void> {
    const file = this.uploadInput.files?.[0];
    // Reset first — the same file can be offered again after a refusal.
    this.uploadInput.value = '';
    if (!file) return;
    if (this.busy) return;
    this.busy = true;
    this.render();
    const message = await this.onUpload(file);
    this.busy = false;
    if (message) {
      this.audio.play('failure');
      this.setStatus(message);
    } else {
      this.setStatus('');
    }
    this.render();
  }

  private setStatus(message: string): void {
    this.statusEl.textContent = message;
  }

  // The wall-clock save time — display only (the blob's savedAt), never
  // gameplay. Local time, zero-padded, no locale surprises.
  private formatSavedAt(savedAt: number): string {
    const d = new Date(savedAt);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  mount(): void {
    requestAnimationFrame(() => this.element.classList.add('is-visible'));
  }

  unmount(): void {
    this.element.classList.remove('is-visible');
  }

  handleKey(event: KeyboardEvent): boolean {
    const len = this.rows.length;
    switch (event.key) {
      case 'ArrowUp':
        if (len) {
          this.selected = (this.selected - 1 + len) % len;
          this.audio.play('soft');
          this.render();
        }
        return true;
      case 'ArrowDown':
        if (len) {
          this.selected = (this.selected + 1) % len;
          this.audio.play('soft');
          this.render();
        }
        return true;
      case 'Enter':
        if (len && !this.busy) {
          const slot = this.rows[this.selected];
          if (slot) void this.loadRow(slot.id);
        }
        return true;
      case 'u':
      case 'U':
        if (!this.busy) {
          this.audio.play('normal');
          this.uploadInput.click();
        }
        return true;
      case 'b':
      case 'B':
      case 'Escape':
        this.audio.play('soft');
        this.onBack();
        return true;
    }
    return false;
  }
}