// The planet menu — the planet panel: it pops over the space view when the
// player lands or starts a pilot (the reference's PlanetPanel), and its step
// offers any offerable mission's conversation.
//
// Faithful to the reference's PlanetPanel (endless-sky/source/PlanetPanel.cpp +
// the "planet" interface): landscape image on top, the description in the
// center, a left column of service buttons and a right column of buttons —
// Trading, Job Board, Player Info, Spaceport, Shipyard, Outfitter, Hire Crew
// and Depart — with the same visibility rules (Depart active only when the
// player has a ship; Shipyard/Outfitter shown for the planet's named shops;
// Job Board shown for the planet's JobBoard port service; Trading shown for
// the planet's Trading port service AND a system that trades — PlanetPanel.
// cpp:222/:295, the interfaces.txt:1643-1650 "has trade" condition; Hire
// Crew on the port's HireCrew service, :220-221; the spaceport's dynamic
// "port name" button on Planet::HasNamedPort, Planet.cpp:352-355). Tabs, the
// outfit details and the shipyard remain honest: unimplemented panels (Bank)
// are omitted rather than faked; the mission panel opens from the Job Board
// button (the reference's job-board key, j); the spaceport and hire crew
// surfaces open from their buttons (SPEC-0043).

import { createScreen } from './Panel';
import type { Audio } from '../audio/Audio';
import type { PlayerInfo } from '../game/PlayerInfo';
import type { Planet } from '../game/Planet';
import { contentUrl } from '../util/content';

export interface PlanetMenuScreenOptions {
  audio: Audio;
  player: PlayerInfo;
  // A fresh promise each call — the screen loads lazily, like the shipyard.
  loadPlanet: () => Promise<Planet>;
  // Whether the player's system carries trade lines (the reference's
  // System::HasTrade, System.cpp:1291-1294 — the Trading button's second
  // gate). Resolved alongside the planet load.
  systemHasTrade: () => Promise<boolean>;
  // The shops of the planet that opened the button — never a hardcoded list.
  onShipyard: (planet: Planet) => void;
  onOutfitter: (planet: Planet) => void;
  onTrade: (planet: Planet) => void;
  onPlayerInfo: () => void;
  onMissions: () => void;
  // The spaceport and hire crew surfaces (SPEC-0043 — the reference's
  // SpaceportPanel / HiringPanel, opened from the planet panel).
  onSpaceport: (planet: Planet) => void;
  onHireCrew: (planet: Planet) => void;
  onDepart: () => void;
}

export class PlanetMenuScreen {
  readonly element: HTMLElement;
  private audio: Audio;
  private player: PlayerInfo;
  private loadPlanet: () => Promise<Planet>;
  private systemHasTrade: () => Promise<boolean>;
  private onShipyard: (planet: Planet) => void;
  private onOutfitter: (planet: Planet) => void;
  private onTrade: (planet: Planet) => void;
  private onPlayerInfo: () => void;
  private onMissions: () => void;
  private onSpaceport: (planet: Planet) => void;
  private onHireCrew: (planet: Planet) => void;
  private onDepart: () => void;

  private planet: Planet | null = null;
  // The system-has-trade half of the Trading gate, resolved with the planet.
  private systemTrades = false;
  private loading = true;
  private failure: string | null = null;
  private destroyed = false;

  // DOM
  private headerEl: HTMLElement;
  private landscapeEl: HTMLImageElement;
  private descriptionEl: HTMLElement;
  private tradeButton: HTMLButtonElement;
  private playerInfoButton: HTMLButtonElement;
  private missionsButton: HTMLButtonElement;
  private spaceportButton: HTMLButtonElement;
  private shipyardButton: HTMLButtonElement;
  private outfitterButton: HTMLButtonElement;
  private hireCrewButton: HTMLButtonElement;
  private departButton: HTMLButtonElement;

  constructor(options: PlanetMenuScreenOptions) {
    this.audio = options.audio;
    this.player = options.player;
    this.loadPlanet = options.loadPlanet;
    this.systemHasTrade = options.systemHasTrade;
    this.onShipyard = options.onShipyard;
    this.onOutfitter = options.onOutfitter;
    this.onTrade = options.onTrade;
    this.onPlayerInfo = options.onPlayerInfo;
    this.onMissions = options.onMissions;
    this.onSpaceport = options.onSpaceport;
    this.onHireCrew = options.onHireCrew;
    this.onDepart = options.onDepart;

    this.element = createScreen('planet-menu-screen');

    const inner = document.createElement('div');
    inner.className = 'planet-menu-inner';

    this.landscapeEl = document.createElement('img');
    this.landscapeEl.className = 'planet-menu-landscape';
    this.landscapeEl.alt = '';
    this.landscapeEl.addEventListener('error', () => { this.landscapeEl.style.display = 'none'; });

    this.headerEl = document.createElement('div');
    this.headerEl.className = 'planet-menu-header';

    // The Trading button — the reference's planet panel stacks it above the
    // Job Board (interfaces.txt:1643-1665 — Trading at y 90, Job Board at
    // 145), on the trading port service AND a trading system
    // (PlanetPanel.cpp:222, :295 — the "has trade" condition and the 't'
    // key). The reputation half of the gate (CanUseServices, PlanetPanel.cpp:
    // 266) is the app's service-access check, applied when the panel opens —
    // the same treatment the Job Board button gets.
    this.tradeButton = document.createElement('button');
    this.tradeButton.type = 'button';
    this.tradeButton.className = 'planet-menu-button planet-menu-button--left planet-menu-trade';
    this.tradeButton.innerHTML = '<span class="menu-key">T</span> Trading';
    this.tradeButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    this.tradeButton.addEventListener('click', () => {
      const planet = this.planet;
      if (!planet) return;
      this.audio.play('normal');
      this.onTrade(planet);
    });

    this.playerInfoButton = document.createElement('button');
    this.playerInfoButton.type = 'button';
    this.playerInfoButton.className = 'planet-menu-button planet-menu-button--left planet-menu-playerinfo';
    // The reference's "planet" interface accelerators (interfaces.txt:1629-1733):
    // Player _Info (i), _Shipyard (s), _Outfitter (o), _Depart (d).
    this.playerInfoButton.innerHTML = '<span class="menu-key">I</span> Player Info';
    this.playerInfoButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    this.playerInfoButton.addEventListener('click', () => { this.audio.play('normal'); this.onPlayerInfo(); });

    // The mission panel — the reference's planet-panel button is "_Job Board"
    // (j), visible when the planet's port has the JobBoard service
    // (interfaces.txt:1651 "visible if \"has job board\"", set at
    // PlanetPanel.cpp:218-219; the key at PlanetPanel.cpp:317). This build
    // labels it Job Board on the planet panel's job-board key and gates it
    // on the parsed service: a default spaceport carries every service
    // (Port.cpp:193-198), a custom `port` node only what its `services`
    // lines grant (Port.cpp:79-100). The reputation half of the reference's
    // gate (hasAccess, PlanetPanel.cpp:266) is the app's service-access
    // check, applied when the panel opens — the same treatment the shipyard
    // and outfitter buttons get.
    this.missionsButton = document.createElement('button');
    this.missionsButton.type = 'button';
    this.missionsButton.className = 'planet-menu-button planet-menu-button--left planet-menu-missions';
    this.missionsButton.innerHTML = '<span class="menu-key">J</span> Job Board';
    this.missionsButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    this.missionsButton.addEventListener('click', () => { this.audio.play('normal'); this.onMissions(); });

    // The spaceport button — the reference's planet panel's dynamic "port
    // name" button (interfaces.txt: planet, visible if "has port"; the key
    // at PlanetPanel.cpp:295-303), shown under the planet's port display
    // name (Planet::HasNamedPort, Planet.cpp:352-355 — SPEC-0043). The
    // reputation half of the gate (hasAccess) is the app's service-access
    // check, applied when the surface opens.
    this.spaceportButton = document.createElement('button');
    this.spaceportButton.type = 'button';
    this.spaceportButton.className = 'planet-menu-button planet-menu-button--left planet-menu-spaceport';
    this.spaceportButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    this.spaceportButton.addEventListener('click', () => {
      const planet = this.planet;
      if (!planet) return;
      this.audio.play('normal');
      this.onSpaceport(planet);
    });

    this.shipyardButton = document.createElement('button');
    this.shipyardButton.type = 'button';
    this.shipyardButton.className = 'planet-menu-button planet-menu-button--primary planet-menu-shipyard';
    this.shipyardButton.innerHTML = '<span class="menu-key">S</span> Shipyard';
    this.shipyardButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    this.shipyardButton.addEventListener('click', () => {
      const planet = this.planet;
      if (!planet) return;
      this.audio.play('normal');
      this.onShipyard(planet);
    });

    this.outfitterButton = document.createElement('button');
    this.outfitterButton.type = 'button';
    this.outfitterButton.className = 'planet-menu-button planet-menu-button--primary planet-menu-outfitter';
    this.outfitterButton.innerHTML = '<span class="menu-key">O</span> Outfitter';
    this.outfitterButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    this.outfitterButton.addEventListener('click', () => {
      const planet = this.planet;
      if (!planet) return;
      this.audio.play('normal');
      this.onOutfitter(planet);
    });

    // The hire crew button — the reference's planet panel's "_Hire Crew"
    // (interfaces.txt: planet, visible if "can hire crew" — the port's
    // HireCrew service, PlanetPanel.cpp:220-221; the key at :322, SPEC-
    // 0043). The reputation half of the gate is the app's service-access
    // check, applied when the surface opens.
    this.hireCrewButton = document.createElement('button');
    this.hireCrewButton.type = 'button';
    this.hireCrewButton.className = 'planet-menu-button planet-menu-button--depart planet-menu-hire';
    this.hireCrewButton.innerHTML = '<span class="menu-key">H</span> Hire Crew';
    this.hireCrewButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    this.hireCrewButton.addEventListener('click', () => {
      const planet = this.planet;
      if (!planet) return;
      this.audio.play('normal');
      this.onHireCrew(planet);
    });

    this.departButton = document.createElement('button');
    this.departButton.type = 'button';
    this.departButton.className = 'planet-menu-button planet-menu-button--depart planet-menu-depart';
    this.departButton.innerHTML = '<span class="menu-key">D</span> Depart';
    this.departButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    this.departButton.addEventListener('click', () => {
      this.audio.play('normal');
      this.onDepart();
    });

    const leftCol = document.createElement('div');
    leftCol.className = 'planet-menu-col planet-menu-col--left';
    // The reference's planet panel stacks the trade and job-board buttons
    // above Player Info (interfaces.txt:1643-1665 — the same x, Trading over
    // Job Board over Player Info), and the port-name button under it (the
    // reference stacks Bank between them — no bank here, SPEC-0043).
    leftCol.appendChild(this.tradeButton);
    leftCol.appendChild(this.missionsButton);
    leftCol.appendChild(this.playerInfoButton);
    leftCol.appendChild(this.spaceportButton);

    this.descriptionEl = document.createElement('div');
    this.descriptionEl.className = 'planet-menu-center';

    const rightCol = document.createElement('div');
    rightCol.className = 'planet-menu-col planet-menu-col--right';
    // The reference's right column: Shipyard (90), Outfitter (145), Hire
    // Crew (200), Depart (310 — interfaces.txt: planet).
    rightCol.append(this.shipyardButton, this.outfitterButton, this.hireCrewButton, this.departButton);

    const grid = document.createElement('div');
    grid.className = 'planet-menu-grid';
    grid.append(leftCol, this.descriptionEl, rightCol);

    inner.append(this.landscapeEl, this.headerEl, grid);
    this.element.appendChild(inner);

    this.load();
  }

  // (Re)load the planet from scratch. A failure renders an error state with a
  // Retry button — never a silent "Loading…" that never resolves. The
  // system-has-trade half of the Trading gate resolves alongside (the
  // reference reads both at panel draw, PlanetPanel.cpp:222).
  private load(): void {
    if (this.destroyed) return;
    this.loading = true;
    this.failure = null;
    this.planet = null;
    this.render();
    Promise.all([this.loadPlanet(), this.systemHasTrade()])
      .then(([planet, systemTrades]) => {
        if (this.destroyed) return;
        this.planet = planet;
        this.systemTrades = systemTrades;
        this.loading = false;
        this.render();
      })
      .catch((err) => {
        if (this.destroyed) return;
        console.warn('planet menu failed to load', err);
        this.failure = `Could not load ${this.player.planetName || 'the planet'} — ${err instanceof Error ? err.message : 'try again'}`;
        this.loading = false;
        this.render();
      });
  }

  private render(): void {
    const hasShip = this.player.ships.length > 0;

    if (this.loading || !this.planet) {
      this.landscapeEl.removeAttribute('src');
      this.landscapeEl.style.display = 'none';
      this.headerEl.innerHTML = '';
      const kicker = document.createElement('div');
      kicker.className = 'planet-menu-kicker';
      kicker.textContent = 'Landing';
      this.headerEl.appendChild(kicker);
      const status = document.createElement('div');
      status.className = this.failure ? 'planet-menu-error' : 'planet-menu-loading';
      status.textContent = this.failure ?? 'Loading the planet…';
      this.headerEl.appendChild(status);
      if (this.failure) {
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'planet-menu-retry';
        retry.innerHTML = '<span class="menu-key">R</span> Retry';
        retry.addEventListener('mouseenter', () => this.audio.play('soft'));
        retry.addEventListener('click', () => { this.audio.play('normal'); this.load(); });
        this.headerEl.appendChild(retry);
      }
      this.descriptionEl.innerHTML = '';
      this.tradeButton.style.display = 'none';
      this.playerInfoButton.style.display = 'none';
      this.missionsButton.style.display = 'none';
      this.spaceportButton.style.display = 'none';
      this.shipyardButton.style.display = 'none';
      this.outfitterButton.style.display = 'none';
      this.hireCrewButton.style.display = 'none';
      this.departButton.style.display = 'none';
      return;
    }

    const planet = this.planet;

    // Landscape.
    if (planet.landscape) {
      this.landscapeEl.src = contentUrl(`images/${planet.landscape}.jpg`);
      this.landscapeEl.alt = `${planet.name} landscape`;
      this.landscapeEl.style.display = '';
    } else {
      this.landscapeEl.removeAttribute('src');
      this.landscapeEl.style.display = 'none';
    }

    // Header.
    this.headerEl.innerHTML = '';
    const kicker = document.createElement('div');
    kicker.className = 'planet-menu-kicker';
    kicker.textContent = `Landed in ${this.player.systemName || planet.name}`;
    const title = document.createElement('h1');
    title.className = 'planet-menu-title';
    title.textContent = planet.name;
    const meta = document.createElement('div');
    meta.className = 'planet-menu-meta';
    meta.textContent = planet.attributes.join(' · ') || '—';
    this.headerEl.append(kicker, title, meta);

    // Description — only the paragraphs whose conditions match the live store.
    this.descriptionEl.innerHTML = '';
    const visible = planet.description.filter(p => p.conditions.test());
    if (visible.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'planet-menu-description-empty';
      empty.textContent = 'No description available for this planet.';
      this.descriptionEl.appendChild(empty);
    } else {
      for (const paragraph of visible) {
        const p = document.createElement('p');
        p.className = 'planet-menu-description-text';
        p.textContent = paragraph.text;
        this.descriptionEl.appendChild(p);
      }
    }

    // Buttons.
    // The trading button gates on the port's Trading service AND the system's
    // trade lines (PlanetPanel.cpp:222 — the "has trade" condition).
    this.tradeButton.style.display = planet.services.has('trading') && this.systemTrades ? '' : 'none';
    this.playerInfoButton.style.display = '';
    this.playerInfoButton.innerHTML = '<span class="menu-key">I</span> Player Info';
    // The job-board button gates on the planet's JobBoard service
    // (PlanetPanel.cpp:317 — the "has job board" condition, :218-219).
    this.missionsButton.style.display = planet.services.has('job board') ? '' : 'none';
    // The spaceport button gates on the planet's named port (the reference's
    // "has port" condition — Planet::HasNamedPort, Planet.cpp:352-355) and
    // carries the port's display name as its label (interfaces.txt: planet,
    // the dynamic "port name" button).
    this.spaceportButton.style.display = planet.portName ? '' : 'none';
    if (planet.portName) {
      this.spaceportButton.innerHTML = '';
      const key = document.createElement('span');
      key.className = 'menu-key';
      key.textContent = 'P';
      this.spaceportButton.append(key, document.createTextNode(` ${planet.portName}`));
    }
    this.shipyardButton.style.display = planet.shipyards.length > 0 ? '' : 'none';
    this.shipyardButton.disabled = false;
    this.outfitterButton.style.display = planet.outfitters.length > 0 ? '' : 'none';
    this.outfitterButton.disabled = false;
    // The hire crew button gates on the port's HireCrew service (the
    // reference's "can hire crew" condition, PlanetPanel.cpp:220-221).
    this.hireCrewButton.style.display = planet.services.has('hire crew') ? '' : 'none';
    this.departButton.style.display = '';
    this.departButton.disabled = !hasShip;
    this.departButton.classList.toggle('is-disabled', !hasShip);
  }

  // --- keyboard + lifecycle ──────────────────────────────────────────────

  handleKey(event: KeyboardEvent): boolean {
    const canonical = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    // The reference's planet-panel keys (PlanetPanel.cpp:284-288 and the
    // "planet" interface accelerators): d departs, i/s/o open the panels.
    if (canonical === 'd' && this.player.ships.length > 0 && !this.loading) {
      this.audio.play('normal');
      this.onDepart();
      return true;
    }
    if (event.key === 'Escape') {
      if (this.player.ships.length > 0) {
        this.audio.play('normal');
        this.onDepart();
        return true;
      }
      return false;
    }
    if (canonical === 'i' && !this.loading && !this.failure) {
      this.audio.play('normal');
      this.onPlayerInfo();
      return true;
    }
    // The reference's planet-panel mission-panel key (PlanetPanel.cpp:317-321:
    // 'j' opens the MissionPanel where the planet has a job board — hasAccess
    // and the port's JobBoard service; the service half gates here, the
    // reputation half is the app's service-access check on open).
    if (canonical === 'j' && !this.loading && !this.failure && this.planet?.services.has('job board')) {
      this.audio.play('normal');
      this.onMissions();
      return true;
    }
    // The reference's planet-panel trading key (PlanetPanel.cpp:293-295: 't'
    // opens the TradingPanel where hasAccess and the port's Trading service
    // and the system's trade lines hold; the halves gate as the button does).
    if (canonical === 't' && !this.loading && !this.failure
      && this.planet?.services.has('trading') && this.systemTrades) {
      this.audio.play('normal');
      this.onTrade(this.planet);
      return true;
    }
    // The reference's planet-panel spaceport key (PlanetPanel.cpp:295-303:
    // 'p' selects the SpaceportPanel where hasAccess and the planet has a
    // named port; the port-name gate is here, the reputation half is the
    // app's service-access check on open — SPEC-0043).
    if (canonical === 'p' && !this.loading && !this.failure && this.planet?.portName) {
      this.audio.play('normal');
      this.onSpaceport(this.planet);
      return true;
    }
    // The reference's planet-panel hire-crew key (PlanetPanel.cpp:320-322:
    // 'h' selects the HiringPanel where hasAccess and the port's HireCrew
    // service hold; the halves gate as the button does — SPEC-0043).
    if (canonical === 'h' && !this.loading && !this.failure && this.planet?.services.has('hire crew')) {
      this.audio.play('normal');
      this.onHireCrew(this.planet);
      return true;
    }
    if (canonical === 's' && this.planet && this.planet.shipyards.length > 0) {
      this.audio.play('normal');
      this.onShipyard(this.planet);
      return true;
    }
    if (canonical === 'o' && this.planet && this.planet.outfitters.length > 0) {
      this.audio.play('normal');
      this.onOutfitter(this.planet);
      return true;
    }
    if ((event.key === 'r' || event.key === 'R') && this.failure) {
      this.audio.play('normal');
      this.load();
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
