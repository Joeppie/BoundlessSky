// The spaceport surface — this model's SpaceportPanel (endless-sky/source/
// SpaceportPanel.cpp), entered from the planet panel's port-name button /
// 'p' key (PlanetPanel.cpp:295-303 — the planet interface's dynamic "port
// name" button, visible if "has port" = Planet::HasNamedPort, Planet.cpp:
// 352-355). It is a panel of the planet menu in the reference (Spaceport-
// Panel.h:25 — "shown when you are in a spaceport"); this build's screens
// swap wholesale, so it stands as its own screen over the planet menu's
// return.
//
// What it shows is the reference's Draw (:94-118) at this milestone's scope:
// the port's description paragraphs (Port::Description — parsed into
// Planet.portDescription, SPEC-0043), under their "to display" conditions.
// The port landscape (Port.cpp:106-107) has no served data at the pin and
// the news surface has no News model (SPEC-0043's Deviations). Its Step's
// mission offering is not duplicated — this build's planet-menu offer step
// already routes the spaceport/landing endpoints (Mission.ts's location
// mapping).

import { createScreen, type Panel } from './Panel';
import type { Audio } from '../audio/Audio';
import type { PlayerInfo } from '../game/PlayerInfo';
import type { Planet } from '../game/Planet';

export interface SpaceportScreenOptions {
  audio: Audio;
  player: PlayerInfo;
  planet: Planet;
  onBack: () => void;
}

export class SpaceportScreen implements Panel {
  readonly element: HTMLElement;
  private audio: Audio;
  private player: PlayerInfo;
  private planet: Planet;
  private onBack: () => void;
  private destroyed = false;

  private headerEl: HTMLElement;
  private descriptionEl: HTMLElement;
  private footerEl: HTMLElement;

  constructor(options: SpaceportScreenOptions) {
    this.audio = options.audio;
    this.player = options.player;
    this.planet = options.planet;
    this.onBack = options.onBack;

    this.element = createScreen('spaceport-screen');
    const inner = document.createElement('div');
    inner.className = 'spaceport-inner';

    this.headerEl = document.createElement('div');
    this.headerEl.className = 'spaceport-header';
    this.descriptionEl = document.createElement('div');
    this.descriptionEl.className = 'spaceport-description';
    this.footerEl = document.createElement('div');
    this.footerEl.className = 'spaceport-footer';

    inner.append(this.headerEl, this.descriptionEl, this.footerEl);
    this.element.appendChild(inner);
    this.render();
  }

  private render(): void {
    this.headerEl.innerHTML = '';
    const kicker = document.createElement('div');
    kicker.className = 'planet-menu-kicker';
    kicker.textContent = `${this.player.planetName || this.planet.name}`;
    const title = document.createElement('h1');
    title.className = 'planet-menu-title';
    title.textContent = this.planet.portName || 'Spaceport';
    this.headerEl.append(kicker, title);

    // The port's description paragraphs — only the ones whose conditions
    // match the live store (the reference's Description().ToString, the same
    // filtering the planet menu's own description takes).
    this.descriptionEl.innerHTML = '';
    const visible = this.planet.portDescription.filter(p => p.conditions.test());
    if (visible.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'planet-menu-description-empty';
      empty.textContent = 'No description available for this spaceport.';
      this.descriptionEl.appendChild(empty);
    } else {
      for (const paragraph of visible) {
        const p = document.createElement('p');
        p.className = 'planet-menu-description-text';
        p.textContent = paragraph.text;
        this.descriptionEl.appendChild(p);
      }
    }

    this.footerEl.innerHTML = '';
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'hiring-button spaceport-back';
    back.innerHTML = '<span class="menu-key">Esc</span> Back';
    back.addEventListener('mouseenter', () => this.audio.play('soft'));
    back.addEventListener('click', () => { this.audio.play('normal'); this.onBack(); });
    this.footerEl.appendChild(back);
  }

  handleKey(event: KeyboardEvent): boolean {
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