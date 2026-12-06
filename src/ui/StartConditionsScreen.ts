// The scenario picker — the "start conditions" list, with the selected
// scenario's details on the right and a START button at the bottom.
//
// States (faithful to the reference): scenarios that are DISPLAYED are shown,
// but cannot be started (they're locked); UNLOCKED scenarios start the game.
//
// Selection is DELIBERATE (owner, 2026-12-06: "I dont need to click the
// scenario.. that is wrong, that should be necessary"): nothing is
// preselected and hovering is visual only — a click (or an arrow key, the
// reference's own navigation, StartConditionsPanel.cpp:155-176) must pick
// the scenario before Start arms. The reference preselects the first
// scenario (StartConditionsPanel.cpp:97) and lets Enter confirm it at once;
// this build deliberately deviates so the choice is always made.

import { createScreen } from './Panel';
import type { Audio } from '../audio/Audio';
import type { LoadedGameData } from '../data/GameData';
import { StartState } from '../game/StartConditions';
import type { StartConditions } from '../game/StartConditions';
import { contentUrl } from '../util/content';

const LOCKED_HINT = 'Complete this start’s conditions to unlock it.';

export class StartConditionsScreen {
  readonly element: HTMLElement;
  private listEl: HTMLElement;
  private thumbnailEl: HTMLImageElement;
  private infoName: HTMLElement;
  private infoDate: HTMLElement;
  private infoPlanet: HTMLElement;
  private infoSystem: HTMLElement;
  private infoCredits: HTMLElement;
  private infoDebt: HTMLElement;
  private infoDescription: HTMLElement;
  private startButton: HTMLButtonElement;
  private backButton: HTMLButtonElement;
  private infoStatusEl: HTMLElement;
  private audio: Audio;
  private starts: StartConditions[];
  // No preselection — the owner requires a deliberate pick (see the header).
  private selected = -1;
  private onStart: (start: StartConditions) => void;
  private onBack: () => void;

  constructor(audio: Audio, data: LoadedGameData, onStart: (start: StartConditions) => void, onBack: () => void) {
    this.audio = audio;
    this.starts = data.starts;
    this.onStart = onStart;
    this.onBack = onBack;

    this.element = createScreen('startconditions-screen');

    // Left: the scenario list.
    const listCol = document.createElement('div');
    listCol.className = 'startconditions-list-col';
    listCol.innerHTML = '<div class="startconditions-kicker">Start scenario</div>';
    this.listEl = document.createElement('div');
    this.listEl.className = 'startconditions-list';
    listCol.appendChild(this.listEl);

    // Right: the scenario details.
    const infoCol = document.createElement('div');
    infoCol.className = 'startconditions-info-col';

    const infoCard = document.createElement('div');
    infoCard.className = 'startconditions-card';

    this.thumbnailEl = document.createElement('img');
    this.thumbnailEl.className = 'startconditions-thumb';
    this.thumbnailEl.alt = 'scenario thumbnail';

    const infoKicker = document.createElement('div');
    infoKicker.className = 'startconditions-info-kicker';
    infoKicker.textContent = 'Scenario';

    this.infoName = document.createElement('h2');
    this.infoName.className = 'startconditions-info-name';

    this.infoStatusEl = document.createElement('div');
    this.infoStatusEl.className = 'startconditions-status';

    const detailRow = document.createElement('div');
    detailRow.className = 'startconditions-detail-grid';
    this.infoDate = this.detailRow('date', 'Date');
    this.infoPlanet = this.detailRow('planet', 'Planet');
    this.infoSystem = this.detailRow('system', 'System');
    this.infoCredits = this.detailRow('credits', 'Credits');
    this.infoDebt = this.detailRow('debt', 'Debt');
    detailRow.append(this.infoDate, this.infoPlanet, this.infoSystem, this.infoCredits, this.infoDebt);

    this.infoDescription = document.createElement('div');
    this.infoDescription.className = 'startconditions-description';

    const controls = document.createElement('div');
    controls.className = 'startconditions-controls';

    this.backButton = document.createElement('button');
    this.backButton.className = 'startconditions-button startconditions-button--back';
    this.backButton.innerHTML = '<span class="startconditions-button-label">Back to Menu</span><span class="startconditions-button-key">B</span>';
    this.backButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    this.backButton.addEventListener('click', () => { this.audio.play('soft'); this.onBack(); });

    this.startButton = document.createElement('button');
    this.startButton.className = 'startconditions-button startconditions-button--start';
    this.startButton.innerHTML = '<span class="startconditions-button-label">Start Game</span><span class="startconditions-button-key">S</span>';
    this.startButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    this.startButton.addEventListener('click', () => this.start());

    controls.append(this.backButton, this.startButton);

    infoCard.append(this.thumbnailEl, infoKicker, this.infoName, this.infoStatusEl, detailRow, this.infoDescription);
    infoCol.appendChild(infoCard);
    // The controls are a direct child of the screen (not of the info card) so
    // they can stay pinned to the viewport's bottom edge — the Start button
    // must never be buried below the fold on a phone.
    this.element.append(listCol, infoCol, controls);

    this.renderList();
    this.renderInfo();
  }

  private detailRow(_label: string, _value: string): HTMLElement {
    const cell = document.createElement('div');
    cell.className = 'startconditions-detail-cell';
    const label = document.createElement('div');
    label.className = 'startconditions-detail-label';
    label.textContent = _value;
    const value = document.createElement('div');
    value.className = 'startconditions-detail-value';
    value.textContent = '…';
    cell.append(label, value);
    cell.dataset.role = _label;
    return cell;
  }

  private detailValue(role: string): HTMLElement {
    return this.element.querySelector<HTMLElement>(`[data-role="${role}"] .startconditions-detail-value`)!;
  }

  private renderList(): void {
    this.listEl.innerHTML = '';
    this.starts.forEach((start, i) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'startconditions-row';
      if (i === this.selected) row.classList.add('is-selected');
      if (start.state === StartState.UNLOCKED) row.classList.add('is-unlocked');
      else row.classList.add('is-locked');

      const index = document.createElement('span');
      index.className = 'startconditions-row-index';
      index.textContent = String(i + 1).padStart(2, '0');

      const text = document.createElement('span');
      text.className = 'startconditions-row-text';
      const name = document.createElement('span');
      name.className = 'startconditions-row-name';
      name.textContent = start.getDisplayName();
      const sub = document.createElement('span');
      sub.className = 'startconditions-row-sub';
      sub.textContent = start.state === StartState.UNLOCKED
        ? `${start.getSystemName()} · ${start.getPlanetName()}`
        : 'Locked';
      text.append(name, sub);

      const lock = document.createElement('span');
      lock.className = 'startconditions-row-lock';
      lock.textContent = start.state === StartState.UNLOCKED ? 'UNLOCKED' : 'LOCKED';

      row.append(index, text, lock);
      // Click selects; hover is visual only (the reference: StartConditionsPanel.cpp
      // :224-231 hover vs :210-217 click selection — no hover-select there).
      row.addEventListener('click', () => this.select(i));

      this.listEl.appendChild(row);
    });
  }

  private renderInfo(): void {
    const start = this.selected >= 0 ? this.starts[this.selected] : null;
    if (!start) {
      // Nothing deliberately picked yet: prompt, empty details, Start disarmed.
      this.thumbnailEl.style.display = 'none';
      this.infoName.textContent = 'Choose your start';
      this.infoStatusEl.textContent = '';
      this.infoStatusEl.classList.remove('is-unlocked', 'is-locked');
      for (const role of ['date', 'planet', 'system', 'credits', 'debt']) {
        this.detailValue(role).textContent = '—';
      }
      this.infoDescription.textContent =
        'Click a scenario to read its story, then start — or move with the arrow keys.';
      this.infoDescription.classList.remove('is-locked');
      this.startButton.disabled = true;
      this.startButton.classList.add('is-disabled');
      return;
    }

    const unlocked = start.state === StartState.UNLOCKED;
    const thumbnail = start.getThumbnail();
    if (thumbnail) {
      this.thumbnailEl.src = contentUrl(`images/${thumbnail}.jpg`);
      this.thumbnailEl.style.display = '';
    } else {
      this.thumbnailEl.style.display = 'none';
    }

    this.infoName.textContent = start.getDisplayName();
    this.infoStatusEl.textContent = unlocked ? 'UNLOCKED' : 'LOCKED';
    this.infoStatusEl.classList.toggle('is-unlocked', unlocked);
    this.infoStatusEl.classList.toggle('is-locked', !unlocked);

    this.detailValue('date').textContent = start.getDateString();
    this.detailValue('planet').textContent = start.getPlanetName();
    this.detailValue('system').textContent = start.getSystemName();
    this.detailValue('credits').textContent = start.getCredits();
    this.detailValue('debt').textContent = start.getDebt();

    const description = start.getDescription().trim();
    this.infoDescription.textContent = unlocked ? description : description;
    this.infoDescription.classList.toggle('is-locked', !unlocked);

    this.startButton.disabled = !unlocked;
    this.startButton.classList.toggle('is-disabled', !unlocked);
  }

  private select(i: number): void {
    this.selected = i;
    this.renderList();
    this.renderInfo();
  }

  private start(): void {
    // No deliberate pick yet (selected < 0), or a locked scenario: nothing
    // starts (the reference gates confirm on "unlocked start" —
    // StartConditionsPanel.cpp:179-181).
    const start = this.selected >= 0 ? this.starts[this.selected] : null;
    if (!start) return;
    if (start.state !== StartState.UNLOCKED) {
      this.audio.play('failure');
      return;
    }
    this.audio.play('target');
    this.onStart(start);
  }

  mount(): void {
    requestAnimationFrame(() => this.element.classList.add('is-visible'));
  }

  unmount(): void {
    this.element.classList.remove('is-visible');
  }

  handleKey(event: KeyboardEvent): boolean {
    const len = this.starts.length;
    switch (event.key) {
      case 'ArrowUp':
        // From no selection, wrap to the last (the reference wraps too —
        // StartConditionsPanel.cpp:161-166).
        this.select(this.selected < 0 ? len - 1 : (this.selected - 1 + len) % len);
        this.audio.play('soft');
        return true;
      case 'ArrowDown':
        this.select(this.selected < 0 ? 0 : (this.selected + 1) % len);
        this.audio.play('soft');
        return true;
      case 'PageUp':
        this.select(this.selected < 0 ? len - 1 : Math.max(0, this.selected - Math.max(1, len - 1)));
        this.audio.play('soft');
        return true;
      case 'PageDown':
        this.select(this.selected < 0 ? 0 : Math.min(len - 1, this.selected + Math.max(1, len - 1)));
        this.audio.play('soft');
        return true;
      case 'Enter':
      case 's':
      case 'S':
        this.start();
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
