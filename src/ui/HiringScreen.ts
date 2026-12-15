// The hiring surface — this model's HiringPanel (endless-sky/source/
// HiringPanel.cpp + the "hiring" interface, data/_ui/interfaces.txt), opened
// from the planet panel's Hire Crew button / 'h' key (PlanetPanel.cpp:220-
// 221, :322 — the port's HireCrew service). It is an overlay on the planet
// panel in the reference (HiringPanel.h:25-27); this build's screens swap
// wholesale, so it stands as its own screen over the planet menu's return.
//
// The stats are the reference's (HiringPanel.cpp:54-100 — src/game/Hiring.
// ts): the flagship's and the fleet's bunks / required / extra / unused, the
// passengers, and the two salary terms (DAILY_SALARY 100 — :89-92). The
// hire/fire keys are the reference's (:106-137): 'h'/'='/'+ '/Enter/Space
// hires, 'f'/'-'/'Backspace'/'Delete' fires, each amount scaled by
// Panel::Modifier and capped by maxHire/maxFire, through the flagship's
// AddCrew (Ship.cpp:3711-3714 — clamped to the bunks). The layout is the
// "hiring" interface's table (flagship / entire fleet / salary columns over
// the bunks / required crew / extra crew / passenger space / passengers
// rows), reduced to this build's row markup; the panel's two note lines are
// carried verbatim.

import { createScreen, type Panel } from './Panel';
import type { Audio } from '../audio/Audio';
import type { PlayerInfo } from '../game/PlayerInfo';
import { hiringStats, addShipCrew, type HiringStats } from '../game/Hiring';

export interface HiringScreenOptions {
  audio: Audio;
  player: PlayerInfo;
  onBack: () => void;
}

// Panel::Modifier (Panel.cpp:282-294): alt ×500, ctrl/gui ×20, shift ×5.
function modifierOf(event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean }): number {
  let modifier = 1;
  if (event.altKey) modifier *= 500;
  if (event.ctrlKey || event.metaKey) modifier *= 20;
  if (event.shiftKey) modifier *= 5;
  return modifier;
}

export class HiringScreen implements Panel {
  readonly element: HTMLElement;
  private audio: Audio;
  private player: PlayerInfo;
  private onBack: () => void;
  private destroyed = false;

  private headerEl: HTMLElement;
  private tableEl: HTMLElement;
  private footerEl: HTMLElement;

  constructor(options: HiringScreenOptions) {
    this.audio = options.audio;
    this.player = options.player;
    this.onBack = options.onBack;

    this.element = createScreen('hiring-screen');
    const inner = document.createElement('div');
    inner.className = 'hiring-inner';

    this.headerEl = document.createElement('div');
    this.headerEl.className = 'hiring-header';
    this.tableEl = document.createElement('div');
    this.tableEl.className = 'hiring-table';
    this.footerEl = document.createElement('div');
    this.footerEl.className = 'hiring-footer';

    inner.append(this.headerEl, this.tableEl, this.footerEl);
    this.element.appendChild(inner);
    this.render();
  }

  // The reference's hire/fire (HiringPanel.cpp:113-135): the amount scales
  // by the modifier, capped by the bounds; no flagship, nothing moves.
  private hire(modifier: number): void {
    const stats = hiringStats(this.player);
    if (!stats || !stats.canHire) return;
    const flagship = this.player.flagship()!;
    addShipCrew(flagship, Math.min(stats.maxHire, modifier));
    this.audio.play('normal');
    this.render();
  }

  private fire(modifier: number): void {
    const stats = hiringStats(this.player);
    if (!stats || !stats.canFire) return;
    const flagship = this.player.flagship()!;
    addShipCrew(flagship, -Math.min(stats.maxFire, modifier));
    this.audio.play('normal');
    this.render();
  }

  private render(): void {
    const stats = hiringStats(this.player);

    this.headerEl.innerHTML = '';
    const kicker = document.createElement('div');
    kicker.className = 'planet-menu-kicker';
    kicker.textContent = `Landed in ${this.player.planetName || 'the planet'}`;
    const title = document.createElement('h1');
    title.className = 'planet-menu-title';
    title.textContent = 'Hire Crew';
    this.headerEl.append(kicker, title);

    this.tableEl.innerHTML = '';
    if (!stats) {
      // The reference's panel reads the flagship's stats unconditionally; a
      // fleet without one simply has nothing to hire (the KeyDown refuses,
      // :106-108).
      const empty = document.createElement('div');
      empty.className = 'hiring-empty';
      empty.textContent = 'You have no ship to crew.';
      this.tableEl.appendChild(empty);
    } else {
      this.tableEl.appendChild(this.buildRow(['', 'Flagship', 'Entire fleet', 'Salary'], true));
      this.tableEl.appendChild(this.buildRow(['Bunks', String(stats.flagshipBunks), String(stats.fleetBunks), ''], false));
      this.tableEl.appendChild(this.buildRow(['Required crew', String(stats.flagshipRequired), String(stats.fleetRequired), String(stats.salaryRequired)], false));
      this.tableEl.appendChild(this.buildRow(['Extra crew', String(stats.flagshipExtra), '', String(stats.salaryExtra)], false));
      this.tableEl.appendChild(this.buildRow(['Passenger space', String(stats.flagshipUnused), String(stats.fleetUnused), ''], false));
      this.tableEl.appendChild(this.buildRow(['Passengers', '', String(stats.passengers), ''], false));

      const note = document.createElement('div');
      note.className = 'hiring-note';
      note.textContent = '(Extra crew for your flagship increases your odds of capturing ships, '
        + 'and once you capture a ship you need crew members to serve on it.)';
      this.tableEl.appendChild(note);
    }

    this.footerEl.innerHTML = '';
    const buttons = document.createElement('div');
    buttons.className = 'hiring-buttons';
    const addButton = (label: string, key: string, enabled: boolean, run: () => void): void => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'hiring-button' + (enabled ? '' : ' is-disabled');
      button.innerHTML = `<span class="menu-key">${key}</span> ${label}`;
      button.disabled = !enabled;
      button.addEventListener('mouseenter', () => this.audio.play('soft'));
      button.addEventListener('click', () => {
        if (!enabled) return;
        run();
      });
      buttons.appendChild(button);
    };
    addButton('Hire', 'H', stats?.canHire ?? false, () => this.hire(1));
    addButton('Fire', 'F', stats?.canFire ?? false, () => this.fire(1));
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'hiring-button hiring-button--back';
    back.innerHTML = '<span class="menu-key">Esc</span> Back';
    back.addEventListener('mouseenter', () => this.audio.play('soft'));
    back.addEventListener('click', () => { this.audio.play('normal'); this.onBack(); });
    buttons.appendChild(back);
    this.footerEl.appendChild(buttons);
  }

  private buildRow(cells: string[], head: boolean): HTMLElement {
    const row = document.createElement('div');
    row.className = 'hiring-row' + (head ? ' hiring-row--head' : '');
    for (const text of cells) {
      const cell = document.createElement('div');
      cell.className = 'hiring-cell';
      cell.textContent = text;
      row.appendChild(cell);
    }
    return row;
  }

  handleKey(event: KeyboardEvent): boolean {
    const canonical = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    const modifier = modifierOf(event);
    // The reference's hiring keys (HiringPanel.cpp:113-135) — the panel
    // refuses without a flagship.
    if (canonical === 'h' || event.key === '=' || event.key === '+' || event.key === 'Enter' || event.key === ' ') {
      this.hire(modifier);
      return true;
    }
    if (canonical === 'f' || event.key === '-' || event.key === 'Backspace' || event.key === 'Delete') {
      this.fire(modifier);
      return true;
    }
    if (event.key === 'Escape') {
      this.audio.play('normal');
      this.onBack();
      return true;
    }
    return false;
  }

  mount(): void {
    requestAnimationFrame(() => this.element.classList.add('is-visible'));
  }

  unmount(): void {
    this.destroyed = true;
    this.element.classList.remove('is-visible');
  }
}