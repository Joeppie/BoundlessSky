// The mission screen — this model's MissionPanel (endless-sky/source/
// MissionPanel.cpp): the list of missions available at the planet the player
// stands on ("Missions available here:", DrawPanel :294-299 — the reference's
// availableJobs list, drawn over the map's left side), the list of the
// player's accepted missions ("Your current missions:", DrawPanel :302), the
// selected mission's details (DrawMissionInfo :915-960 — the available
// selection when the list is non-empty, else the accepted one, the
// reference's :938-952), and the two flows: the available job's accept
// (lowercase 'a', MissionPanel.cpp:335-338 → Accept :1017-1046) and the
// accepted mission's abort ('A' → DialogPanel::CallFunctionIfOk "Abort
// mission \"<name>\"?" — the confirm lives in the app,
// Game.confirmAbortMission).
//
// Deviations from the reference (docs/LIMITS.md): the reference draws the
// lists over the star map with destination rings and pointers — this screen
// is a list + detail panel; each entry carries its destination as a line
// (owner ask 2026-12-06) and the detail pane carries a "view on map" jump
// that opens the star map focused on the destination's system, the lists are
// stacked in one column rather than side by side. The available list's
// keyboard navigation is reduced: up/down arrows walk the accepted list (as
// before), available jobs are selected by click and accepted with 'a' (the
// reference moves two selection iterators, :348-400). The reference's accept
// capacity dialog (MissionPanel.cpp:1023-1046 — sell cargo, fire crew) has
// no counterpart in this build's hold machinery: the app shows the blocked
// message's "<capacity>" text instead (PlayerInfo.capacityText). The list
// dims the entries whose completion conditions are not satisfied (accepted:
// IsSatisfied; available: CanAccept — DrawList :882) and marks deadlines, as
// DrawList does.

import { createScreen, type Panel } from './Panel';
import type { Audio } from '../audio/Audio';
import type { PlayerInfo } from '../game/PlayerInfo';
import type { Mission } from '../game/Mission';
import { MassString } from '../util/Format';

// The destination line under a list entry: "→ <destination planet>". Null
// when the mission carries no destination — the entry then shows the title
// alone. The destination is the planet name itself (the mission's text
// substitutions apply to titles and descriptions, not to locations).
// Exported for tests.
export function destinationLine(mission: Mission): string | null {
  return mission.destination ? `→ ${mission.destination}` : null;
}

export interface MissionScreenOptions {
  audio: Audio;
  player: PlayerInfo;
  // The text substitution for titles and descriptions — the game layers the
  // player's reserved keys, the mission's substitutions and the pool's.
  renderText: (mission: Mission, text: string) => string;
  // The accept request for the selected available job — the app checks the
  // capacity (the reference's Accept capacity dialog) and accepts
  // (PlayerInfo.acceptJob), then the screen is rebuilt.
  onAcceptAvailable: (mission: Mission) => void;
  // The abort request for the given mission — the app shows the confirm
  // dialog and aborts (the reference's CallFunctionIfOk path).
  onAbort: (mission: Mission) => void;
  // The "view on map" request (owner ask 2026-12-06): the app opens the star
  // map focused on the mission's destination system. The reference's mission
  // panel draws over the map itself (the destination rings and pointers are
  // the map's, MapPanel.cpp:1713-1788); this screen is a standalone panel, so
  // the destination rides each entry as a line and the detail pane carries the
  // map jump.
  onViewOnMap?: (mission: Mission) => void;
  onBack: () => void;
}

export class MissionScreen implements Panel {
  readonly element: HTMLElement;
  private audio: Audio;
  private player: PlayerInfo;
  private renderText: (mission: Mission, text: string) => string;
  private onAcceptAvailable: (mission: Mission) => void;
  private onAbort: (mission: Mission) => void;
  private onViewOnMap?: (mission: Mission) => void;
  private onBack: () => void;

  private selectedIndex = 0;
  private availableIndex = 0;
  private destroyed = false;

  // DOM
  private headerEl: HTMLElement;
  private listEl: HTMLElement;
  private detailEl: HTMLElement;
  private acceptButton: HTMLButtonElement;
  private abortButton: HTMLButtonElement;

  constructor(options: MissionScreenOptions) {
    this.audio = options.audio;
    this.player = options.player;
    this.renderText = options.renderText;
    this.onAcceptAvailable = options.onAcceptAvailable;
    this.onAbort = options.onAbort;
    this.onViewOnMap = options.onViewOnMap;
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
    this.acceptButton = document.createElement('button');
    this.acceptButton.type = 'button';
    this.acceptButton.className = 'mission-button mission-button--accept';
    // The reference's key case split: lowercase 'a' accepts an available
    // job, 'A' (Shift+a) aborts an accepted mission (MissionPanel.cpp:335-
    // 346) — the button hints carry the same case.
    this.acceptButton.innerHTML = '<span class="menu-key">a</span> Accept';
    this.acceptButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    this.acceptButton.addEventListener('click', () => this.acceptSelectedAvailable());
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
    footer.append(this.acceptButton, this.abortButton, backButton);

    inner.append(this.headerEl, body, footer);
    this.element.append(inner);
    this.render();
  }

  // The accepted list — the reference lists the player's missions (MissionPanel
  // constructor: player.Missions()), skipping the invisible ones (DrawList
  // :IsVisible).
  private missions(): Mission[] {
    return this.player.acceptedMissions.filter(m => !m.invisible);
  }

  // The available list — the reference's availableJobs (MissionPanel
  // constructor: player.AvailableJobs()), skipping the invisible ones
  // (DrawList :IsVisible).
  private available(): Mission[] {
    return this.player.availableJobs.filter(m => !m.invisible);
  }

  private render(): void {
    if (this.destroyed) return;
    const missions = this.missions();
    const available = this.available();
    if (this.selectedIndex >= missions.length) this.selectedIndex = Math.max(0, missions.length - 1);
    if (this.availableIndex >= available.length) this.availableIndex = Math.max(0, available.length - 1);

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

    // The available list — "Missions available here:" (DrawPanel :294-299).
    // The reference draws the panel whenever the player is landed, empty
    // list included; this screen omits the label when there are no jobs, so
    // the panel does not carry a header with nothing under it.
    this.listEl.innerHTML = '';
    if (available.length > 0) {
      const availableLabel = document.createElement('div');
      availableLabel.className = 'mission-available-label';
      availableLabel.textContent = 'Missions available here:';
      this.listEl.append(availableLabel);
      available.forEach((mission, index) => {
        const entry = document.createElement('button');
        entry.type = 'button';
        entry.className = 'mission-entry mission-job-entry';
        if (index === this.availableIndex) entry.classList.add('is-selected');
        // DrawList: an available entry dims when the job cannot be accepted
        // (CanAccept — the conditions plus the cargo and bunk space).
        if (!mission.canAccept(this.player)) entry.classList.add('is-dim');
        const main = document.createElement('span');
        main.className = 'mission-entry-main';
        const name = document.createElement('span');
        name.className = 'mission-entry-name';
        name.textContent = this.renderText(mission, mission.title);
        main.append(name);
        if (mission.deadline) {
          const badge = document.createElement('span');
          badge.className = 'mission-entry-deadline';
          badge.textContent = 'deadline';
          badge.title = mission.deadline.toString();
          main.append(badge);
        }
        entry.append(main);
        const destination = destinationLine(mission);
        if (destination) {
          const dest = document.createElement('span');
          dest.className = 'mission-entry-destination';
          dest.textContent = destination;
          entry.append(dest);
        }
        entry.addEventListener('mouseenter', () => this.audio.play('soft'));
        entry.addEventListener('click', () => {
          this.audio.play('normal');
          this.availableIndex = index;
          this.render();
        });
        this.listEl.append(entry);
      });
    }

    // The accepted list — "Your current missions:" (DrawPanel :302).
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
      const main = document.createElement('span');
      main.className = 'mission-entry-main';
      const name = document.createElement('span');
      name.className = 'mission-entry-name';
      name.textContent = this.renderText(mission, mission.title);
      main.append(name);
      if (mission.deadline) {
        const badge = document.createElement('span');
        badge.className = 'mission-entry-deadline';
        badge.textContent = 'deadline';
        badge.title = mission.deadline.toString();
        main.append(badge);
      }
      entry.append(main);
      const destination = destinationLine(mission);
      if (destination) {
        const dest = document.createElement('span');
        dest.className = 'mission-entry-destination';
        dest.textContent = destination;
        entry.append(dest);
      }
      entry.addEventListener('mouseenter', () => this.audio.play('soft'));
      entry.addEventListener('click', () => {
        this.audio.play('normal');
        this.selectedIndex = index;
        this.render();
      });
      this.listEl.append(entry);
    });

    // The detail pane — the available selection when the list is non-empty
    // (the reference's :938-945), else the accepted selection.
    this.detailEl.innerHTML = '';
    const selectedAvailable = available[this.availableIndex];
    const selected = selectedAvailable ?? missions[this.selectedIndex];
    const availableSelected = selected !== undefined && selectedAvailable !== undefined && selected === selectedAvailable;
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
      if (availableSelected) {
        status.textContent = selected.canAccept(this.player)
          ? 'Available — press A to accept.'
          : 'Available — you lack the space this mission needs.';
      } else {
        status.textContent = selected.isSatisfiedNow(this.player)
          ? 'Accepted — deliver to complete.'
          : 'Accepted — completion conditions not met.';
      }
      this.detailEl.append(status);

      // The map jump (owner ask 2026-12-06): the reference's mission panel
      // reads the destination off the map drawn under it; this panel carries
      // the jump — the app opens the star map focused on the destination's
      // system, where the mission's pointer already marks it
      // (MapPanel::DrawMissions).
      if (this.onViewOnMap && selected.destination) {
        const mapButton = document.createElement('button');
        mapButton.type = 'button';
        mapButton.className = 'mission-map-button';
        mapButton.innerHTML = '<span class="menu-key">m</span> View on map';
        mapButton.addEventListener('mouseenter', () => this.audio.play('soft'));
        mapButton.addEventListener('click', () => {
          this.audio.play('normal');
          this.onViewOnMap?.(selected);
        });
        this.detailEl.append(mapButton);
      }
    }

    this.acceptButton.disabled = !selectedAvailable;
    this.acceptButton.classList.toggle('is-disabled', !selectedAvailable);
    this.abortButton.disabled = !missions[this.selectedIndex];
    this.abortButton.classList.toggle('is-disabled', !missions[this.selectedIndex]);
  }

  private acceptSelectedAvailable(): void {
    const mission = this.available()[this.availableIndex];
    if (!mission) return;
    this.audio.play('normal');
    this.onAcceptAvailable(mission);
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
    const available = this.available();
    // The reference's mission-panel keys (MissionPanel.cpp KeyDown): up/down
    // select, lowercase 'a' accepts the selected available job (CanAccept
    // gates it, :335-338), 'A' (or Shift+a) aborts the selected accepted
    // mission behind the confirm dialog (:340-346). This build's reduction:
    // up/down walk the accepted list; available jobs are selected by click.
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
    if (event.key === 'a' && !event.shiftKey && available.length > 0) {
      this.acceptSelectedAvailable();
      return true;
    }
    if ((event.key === 'A' || (event.key === 'a' && event.shiftKey)) && missions.length > 0) {
      this.abortSelected();
      return true;
    }
    // The map jump (owner ask 2026-12-06): 'm' takes the selected mission's
    // destination to the star map — the same request the detail pane's button
    // makes. No key in this panel used 'm' before (the screen's case
    // discipline: lowercase 'm', as lowercase 'a' accepts).
    if (event.key === 'm' && this.onViewOnMap) {
      const selected = available[this.availableIndex] ?? missions[this.selectedIndex];
      if (selected?.destination) {
        this.audio.play('normal');
        this.onViewOnMap(selected);
        return true;
      }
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