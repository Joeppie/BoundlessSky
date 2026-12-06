// The mission screen — this model's MissionPanel (endless-sky/source/
// MissionPanel.cpp): the list of the player's accepted missions ("Your current
// missions:", DrawPanel :302), the selected mission's details (DrawMissionInfo
// :the description text + today's date), and the abort flow (KeyDown 'A' →
// DialogPanel::CallFunctionIfOk "Abort mission \"<name>\"?" — the confirm
// lives in the app, Game.confirmAbortMission).
//
// Deviations from the reference (docs/LIMITS.md): the reference draws the
// lists over the star map with destination rings and pointers — this screen
// is a list + detail panel, the destination carried as text; the reference's
// "Missions available here:" jobs list has nothing to show (no job-board
// missions are modeled), so only the accepted list renders; the list dims the
// entries whose completion conditions are not satisfied (IsSatisfied) and
// marks deadlines, as DrawList does.

import { createScreen, type Panel } from './Panel';
import type { Audio } from '../audio/Audio';
import type { PlayerInfo } from '../game/PlayerInfo';
import type { Mission } from '../game/Mission';
import { MassString } from '../util/Format';

export interface MissionScreenOptions {
  audio: Audio;
  player: PlayerInfo;
  // The text substitution for titles and descriptions — the game layers the
  // player's reserved keys, the mission's substitutions and the pool's.
  renderText: (mission: Mission, text: string) => string;
  // The abort request for the given mission — the app shows the confirm
  // dialog and aborts (the reference's CallFunctionIfOk path).
  onAbort: (mission: Mission) => void;
  onBack: () => void;
}

export class MissionScreen implements Panel {
  readonly element: HTMLElement;
  private audio: Audio;
  private player: PlayerInfo;
  private renderText: (mission: Mission, text: string) => string;
  private onAbort: (mission: Mission) => void;
  private onBack: () => void;

  private selectedIndex = 0;
  private destroyed = false;

  // DOM
  private headerEl: HTMLElement;
  private listEl: HTMLElement;
  private detailEl: HTMLElement;
  private abortButton: HTMLButtonElement;

  constructor(options: MissionScreenOptions) {
    this.audio = options.audio;
    this.player = options.player;
    this.renderText = options.renderText;
    this.onAbort = options.onAbort;
    this.onBack = options.onBack;

    this.element = createScreen('mission-screen');

    const inner = document.createElement('div');
    inner.className = 'mission-inner';

    this.headerEl = document.createElement('div');
    this.headerEl.className = 'mission-header';

    const body = document.createElement('div');
    body.className = 'mission-body';

    const listCol = document.createElement('div');
    listCol.className = 'mission-list-col';
    this.listEl = document.createElement('div');
    this.listEl.className = 'mission-list';
    listCol.append(this.listEl);

    this.detailEl = document.createElement('div');
    this.detailEl.className = 'mission-detail';

    body.append(listCol, this.detailEl);

    const footer = document.createElement('div');
    footer.className = 'mission-footer';
    this.abortButton = document.createElement('button');
    this.abortButton.type = 'button';
    this.abortButton.className = 'mission-button mission-button--abort';
    this.abortButton.innerHTML = '<span class="menu-key">A</span> Abort';
    this.abortButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    this.abortButton.addEventListener('click', () => this.abortSelected());
    const backButton = document.createElement('button');
    backButton.type = 'button';
    backButton.className = 'mission-button mission-button--back';
    backButton.innerHTML = '<span class="menu-key">Esc</span> Back';
    backButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    backButton.addEventListener('click', () => { this.audio.play('normal'); this.onBack(); });
    footer.append(this.abortButton, backButton);

    inner.append(this.headerEl, body, footer);
    this.element.append(inner);
    this.render();
  }

  private missions(): Mission[] {
    // The reference lists the player's missions (MissionPanel constructor:
    // player.Missions()), skipping the invisible ones (DrawList :IsVisible).
    return this.player.acceptedMissions.filter(m => !m.invisible);
  }

  private render(): void {
    if (this.destroyed) return;
    const missions = this.missions();
    if (this.selectedIndex >= missions.length) this.selectedIndex = Math.max(0, missions.length - 1);

    // Header: the reference's info pane carries today's date.
    this.headerEl.innerHTML = '';
    const kicker = document.createElement('div');
    kicker.className = 'mission-kicker';
    kicker.textContent = 'Missions';
    const title = document.createElement('h1');
    title.className = 'mission-title';
    title.textContent = this.player.planetName || 'Missions';
    const meta = document.createElement('div');
    meta.className = 'mission-meta';
    meta.textContent = this.player.date?.toString() ?? '';
    this.headerEl.append(kicker, title, meta);

    // The list — "Your current missions:" (DrawPanel :302).
    this.listEl.innerHTML = '';
    const label = document.createElement('div');
    label.className = 'mission-list-label';
    label.textContent = 'Your current missions:';
    this.listEl.append(label);

    if (missions.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'mission-empty';
      empty.textContent = 'No accepted missions.';
      const hint = document.createElement('div');
      hint.className = 'mission-empty-hint';
      hint.textContent = 'Missions are offered from the planet menu.';
      this.listEl.append(empty, hint);
    }
    missions.forEach((mission, index) => {
      const entry = document.createElement('button');
      entry.type = 'button';
      entry.className = 'mission-entry';
      if (index === this.selectedIndex) entry.classList.add('is-selected');
      // DrawList: the entry dims when the mission is not satisfiable yet, and
      // carries the deadline marker.
      if (!mission.isSatisfiedNow(this.player)) entry.classList.add('is-dim');
      const name = document.createElement('span');
      name.className = 'mission-entry-name';
      name.textContent = this.renderText(mission, mission.title);
      entry.append(name);
      if (mission.deadline) {
        const badge = document.createElement('span');
        badge.className = 'mission-entry-deadline';
        badge.textContent = 'deadline';
        badge.title = mission.deadline.toString();
        entry.append(badge);
      }
      entry.addEventListener('mouseenter', () => this.audio.play('soft'));
      entry.addEventListener('click', () => {
        this.audio.play('normal');
        this.selectedIndex = index;
        this.render();
      });
      this.listEl.append(entry);
    });

    // The detail pane — the selected mission's description (DrawMissionInfo)
    // plus its route, deadline and today.
    this.detailEl.innerHTML = '';
    const selected = missions[this.selectedIndex];
    if (!selected) {
      const note = document.createElement('p');
      note.className = 'mission-detail-empty';
      note.textContent = 'Select a mission to see its details.';
      this.detailEl.append(note);
    } else {
      const h2 = document.createElement('h2');
      h2.className = 'mission-detail-title';
      h2.textContent = this.renderText(selected, selected.title);
      this.detailEl.append(h2);

      const description = document.createElement('p');
      description.className = 'mission-detail-text';
      description.textContent = this.renderText(selected, selected.description);
      this.detailEl.append(description);

      const info = document.createElement('div');
      info.className = 'mission-info';
      const addLine = (text: string): void => {
        const line = document.createElement('div');
        line.className = 'mission-info-line';
        line.textContent = text;
        info.append(line);
      };
      if (selected.source || selected.destination) {
        addLine(`${selected.source || '—'} → ${selected.destination || '—'}`);
      }
      if (selected.deadline) {
        addLine(`Deadline: ${selected.deadline.toString()}`);
      }
      // What the mission carries — the accepted mission's reservation in the
      // player's hold (CargoHold); an unaccepted one shows what it needs.
      const carriedPax = this.player.missionPassengers.get(selected.name);
      const carriedCargo = this.player.missionCargo.get(selected.name);
      if (carriedPax !== undefined) {
        addLine(carriedPax === 1 ? 'Carrying: 1 passenger' : `Carrying: ${carriedPax} passengers`);
      } else if (selected.passengers > 0) {
        addLine(selected.passengers === 1 ? '1 passenger' : `${selected.passengers} passengers`);
      }
      if (carriedCargo) {
        addLine(`Carrying: ${MassString(carriedCargo.size)} of ${carriedCargo.commodity}`);
      } else if (selected.cargoName) {
        addLine(`${MassString(selected.cargoSize)} of ${selected.cargoName}`);
      }
      this.detailEl.append(info);

      const status = document.createElement('div');
      status.className = 'mission-status';
      status.textContent = selected.isSatisfiedNow(this.player)
        ? 'Accepted — deliver to complete.'
        : 'Accepted — completion conditions not met.';
      this.detailEl.append(status);
    }

    this.abortButton.disabled = !selected;
    this.abortButton.classList.toggle('is-disabled', !selected);
  }

  private abortSelected(): void {
    const missions = this.missions();
    const selected = missions[this.selectedIndex];
    if (!selected) return;
    this.audio.play('normal');
    this.onAbort(selected);
  }

  // --- keyboard + lifecycle ────────────────────────────────────────────────

  handleKey(event: KeyboardEvent): boolean {
    const missions = this.missions();
    // The reference's mission-panel keys (MissionPanel.cpp KeyDown): up/down
    // select, 'A' (or Shift+a) aborts the selected mission behind the confirm
    // dialog. The reference's lowercase 'a' accepts an available job — no job
    // list exists here, so it does nothing (docs/LIMITS.md).
    if (event.key === 'ArrowDown' && missions.length > 0) {
      this.selectedIndex = (this.selectedIndex + 1) % missions.length;
      this.audio.play('soft');
      this.render();
      return true;
    }
    if (event.key === 'ArrowUp' && missions.length > 0) {
      this.selectedIndex = (this.selectedIndex - 1 + missions.length) % missions.length;
      this.audio.play('soft');
      this.render();
      return true;
    }
    if ((event.key === 'A' || (event.key === 'a' && event.shiftKey)) && missions.length > 0) {
      this.abortSelected();
      return true;
    }
    if (event.key === 'Escape' || event.key === 'ArrowLeft') {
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