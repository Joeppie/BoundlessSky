// The flight view — the ship flies through the system with the reference's
// movement model: fixed 60 Hz steps, momentum, drag only while thrusting,
// turn rates in degrees/step, autopilot move-to with reverse-to-stop, and
// the camera centered on the ship. Not modeled: fuel costs, cloaking,
// hyperspace animation — warp is a jump to the next system, as in the
// milestone (real jump neighbors, honest limits in docs/LIMITS.md).

import { createScreen } from './Panel';
import type { Audio } from '../audio/Audio';
import type { PlayerInfo } from '../game/PlayerInfo';
import type { Planet } from '../game/Planet';
import type { System, SystemPlanet } from '../game/System';
import type { ShipPhysics } from '../game/FlightSim';
import {
  createFlightState,
  stepFlight,
  canWarp,
  canLand,
  flyTo,
  stopCommand,
  type FlightState,
  type FlightInput,
  NO_INPUT,
} from '../game/FlightSim';

// A landable planet — a named world in the current system, with its spec.
export interface LandableTarget {
  planet: SystemPlanet;
  spec: Planet;
}

// A jump-neighbor system — either a warp destination (named planet with a
// spec) or a disabled row (no landable named planet in this milestone).
export interface WarpRow {
  system: System;
  planet: SystemPlanet | null;
  spec: Planet | null;
  disabledReason: string | null;
}

export interface FlightScreenOptions {
  audio: Audio;
  player: PlayerInfo;
  // Synchronous strings for the header — the system and the planet the ship
  // is departing from.
  systemName: string;
  planetName: string;
  // Resolve the whole flight scene (system, spawn planet, physics).
  loadFlight: () => Promise<{
    system: System;
    spawnPlanet: LandableTarget;
    landable: LandableTarget[];
    physics: ShipPhysics;
    hasHyperdrive: boolean;
    jumpSpeed: number;
  }>;
  // Lazy warp options — only loaded when the warp picker opens.
  loadDestinations: (system: System) => Promise<WarpRow[]>;
  onLand: (spec: Planet, system: System) => void;
  onWarp: (system: System, planetName: string) => void;
  onAbort: () => void;
  onMenu: () => void;
  // Whether the ship is launching from a planet (the reference's takeoff:
  // velocity 1 u/step in a random heading). Warp arrivals spawn stopped.
  launchedFromPlanet?: boolean;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

// The reference's zoom ladder and default (Preferences: zoomIndex = 4).
const ZOOM_LEVELS = [0.25, 0.35, 0.5, 0.7, 1.0, 1.4, 2.0];
const DEFAULT_ZOOM_INDEX = 4;
const STEP_SECONDS = 1 / 60;
const MAX_STEPS_PER_FRAME = 8;

export class FlightScreen {
  readonly element: HTMLElement;
  private audio: Audio;
  private player: PlayerInfo;
  private systemName: string;
  private planetName: string;
  private loadFlight: () => Promise<{
    system: System;
    spawnPlanet: LandableTarget;
    landable: LandableTarget[];
    physics: ShipPhysics;
    hasHyperdrive: boolean;
    jumpSpeed: number;
  }>;
  private loadDestinations: (system: System) => Promise<WarpRow[]>;
  private onLand: (spec: Planet, system: System) => void;
  private onWarp: (system: System, planetName: string) => void;
  private onAbort: () => void;
  private onMenu: () => void;
  private launchedFromPlanet: boolean;

  private destroyed = false;
  private system: System | null = null;
  private spawnPlanet: LandableTarget | null = null;
  private landable: LandableTarget[] = [];
  private physics: ShipPhysics | null = null;
  private hasHyperdrive = false;
  private jumpSpeed = 0;
  private destinationsLoaded = false;
  private destinations: WarpRow[] = [];
  private warpPickerOpen = false;
  private warpAnimation = false;
  private state: FlightState = createFlightState(0, 0, 0);
  private input: FlightInput = { ...NO_INPUT };
  private keyupHandler: (event: KeyboardEvent) => void;
  private animationFrame: number | null = null;
  private lastTimestamp = 0;
  private accumulator = 0;
  private zoomIndex = DEFAULT_ZOOM_INDEX;
  // The world position the autopilot is driving to (set by a right-click).
  private moveTarget: { x: number; y: number } | null = null;
  // The planet the ship is being flown toward (set by clicking a planet).
  private targetPlanet: LandableTarget | null = null;
  // Planet radii in world units, from the rendered sprite dimensions.
  private planetRadii = new Map<SystemPlanet, number>();
  private starRadius = 80;

  // The marker shown where the autopilot is driving to.
  private targetMarker: SVGGElement | null = null;
  // The SVG's size in CSS pixels, cached on build/resize — reading
  // getBoundingClientRect() every frame forces a synchronous layout, so it is
  // only read here.
  private mapRect = { width: 0, height: 0 };
  private resizeHandler = () => this.cacheMapRect();
  private shipsGroup: SVGGElement | null = null;
  private worldGroup: SVGGElement | null = null;
  private speedText: HTMLElement | null = null;
  private maxSpeedText: HTMLElement | null = null;
  private warpButton: HTMLButtonElement | null = null;
  private landButton: HTMLButtonElement | null = null;
  private statusText: HTMLElement | null = null;
  private zoomOutButton: HTMLButtonElement | null = null;
  private zoomInButton: HTMLButtonElement | null = null;
  private zoomReadout: HTMLElement | null = null;
  private mapSvg: SVGSVGElement | null = null;
  private loadingEl: HTMLElement | null = null;
  private overlayEl: HTMLElement | null = null;

  constructor(options: FlightScreenOptions) {
    this.audio = options.audio;
    this.player = options.player;
    this.systemName = options.systemName;
    this.planetName = options.planetName;
    this.loadFlight = options.loadFlight;
    this.loadDestinations = options.loadDestinations;
    this.onLand = options.onLand;
    this.onWarp = options.onWarp;
    this.onAbort = options.onAbort;
    this.onMenu = options.onMenu;
    this.launchedFromPlanet = options.launchedFromPlanet !== false;

    this.keyupHandler = (event) => this.handleKeyUp(event);
    window.addEventListener('keyup', this.keyupHandler);

    this.element = createScreen('flight-screen');

    const header = document.createElement('div');
    header.className = 'flight-header';
    const kicker = document.createElement('div');
    kicker.className = 'flight-kicker';
    kicker.textContent = `${this.systemName} — flight`;
    const menuBtn = document.createElement('button');
    menuBtn.type = 'button';
    menuBtn.className = 'flight-menu-button';
    menuBtn.textContent = 'Menu';
    menuBtn.addEventListener('mouseenter', () => this.audio.play('soft'));
    menuBtn.addEventListener('click', () => { this.audio.play('normal'); this.onMenu(); });
    header.append(kicker, menuBtn);

    this.loadingEl = document.createElement('div');
    this.loadingEl.className = 'flight-loading';
    this.loadingEl.textContent = 'Loading the system…';

    this.mapSvg = document.createElementNS(SVG_NS, 'svg');
    this.mapSvg.setAttribute('class', 'flight-map');
    this.mapSvg.setAttribute('tabindex', '0');
    this.mapSvg.setAttribute('aria-label', 'System map — click a planet to fly to it, right-click to set a move target');
    this.mapSvg.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.handleContextMenu(event);
    });
    this.mapSvg.addEventListener('click', (event) => this.handleClick(event));

    const mapWrap = document.createElement('div');
    mapWrap.className = 'flight-map-wrap';
    mapWrap.append(this.loadingEl, this.mapSvg);

    const hud = document.createElement('div');
    hud.className = 'flight-hud';

    const status = document.createElement('div');
    status.className = 'flight-status is-loading';
    status.textContent = 'Loading ship…';
    this.statusText = status;
    hud.appendChild(status);

    const readout = document.createElement('div');
    readout.className = 'flight-readout';
    const speedBox = document.createElement('div');
    speedBox.className = 'flight-speed-box';
    const speedLabel = document.createElement('div');
    speedLabel.className = 'flight-speed-label';
    speedLabel.textContent = 'speed';
    const speedValue = document.createElement('div');
    speedValue.className = 'flight-speed-value';
    speedValue.textContent = '—';
    this.speedText = speedValue;
    speedBox.append(speedLabel, speedValue);
    const maxBox = document.createElement('div');
    maxBox.className = 'flight-speed-box';
    const maxLabel = document.createElement('div');
    maxLabel.className = 'flight-speed-label';
    maxLabel.textContent = 'max speed';
    const maxValue = document.createElement('div');
    maxValue.className = 'flight-speed-value';
    maxValue.textContent = '—';
    this.maxSpeedText = maxValue;
    maxBox.append(maxLabel, maxValue);
    readout.append(speedBox, maxBox);
    hud.appendChild(readout);

    const controls = document.createElement('div');
    controls.className = 'flight-controls';
    this.buildControls(controls);
    hud.appendChild(controls);

    const hint = document.createElement('div');
    hint.className = 'flight-hint';
    hint.textContent = 'Click a planet to fly to it. Right-click to set a move target. W/Arrow-up thrust, S/Arrow-down reverse, A/D turn. Space warps, L lands when over a planet.';
    hud.appendChild(hint);

    const inner = document.createElement('div');
    inner.className = 'flight-inner';
    inner.append(header, mapWrap, hud);
    this.element.appendChild(inner);

    this.loadFlight()
      .then(({ system, spawnPlanet, landable, physics, hasHyperdrive, jumpSpeed }) => {
        if (this.destroyed) return;
        this.system = system;
        this.spawnPlanet = spawnPlanet;
        this.landable = landable;
        this.physics = physics;
        this.hasHyperdrive = hasHyperdrive;
        this.jumpSpeed = jumpSpeed;
        // The reference's takeoff (Engine::Place): the ship launches from the
        // planet at 1 unit/step in a random heading. The milestone launches
        // the flagship the same way — velocity 1 u/step in a random heading —
        // and the player takes over from there.
        const start = this.planetSystemPosition(spawnPlanet.planet);
        if (this.launchedFromPlanet) {
          const takeoffHeading = Math.floor(Math.random() * 360);
          const takeoffHeadingRad = (takeoffHeading * Math.PI) / 180;
          // Random offset within the planet's radius — like the reference's
          // takeoff (planet + angle.Unit() * Random::Real() * radius).
          const takeoffRadius = this.planetRadius(spawnPlanet.planet);
          const offset = Math.random() * takeoffRadius;
          const startX = start.x + Math.sin(takeoffHeadingRad) * offset;
          const startY = start.y - Math.cos(takeoffHeadingRad) * offset;
          this.state = createFlightState(startX, startY, takeoffHeading);
          this.state.vx = Math.sin(takeoffHeadingRad);
          this.state.vy = -Math.cos(takeoffHeadingRad);
          this.state.speed = 1;
        } else {
          // Warp arrival — the milestone does not model the hyperspace
          // animation, so the ship arrives stopped at the destination planet.
          this.state = createFlightState(start.x, start.y, 0);
        }
        this.buildView();
        this.updateMaxSpeed();
        this.refreshControls();
        this.startLoop();
      })
      .catch((err) => {
        if (this.destroyed) return;
        console.warn('flight: scene failed to load', err);
        const message = `Could not load the flight scene — ${err instanceof Error ? err.message : 'try again'}`;
        this.loadingEl!.textContent = message;
        this.loadingEl!.style.color = 'var(--danger)';
        this.statusText!.textContent = message;
      });
  }

  // --- geometry ──────────────────────────────────────────────────────────

  private planetAngle(planet: SystemPlanet): number {
    // Planets are not modelled as orbiting in this milestone — they sit at
    // their file's distance, at angle 0 (straight down the map, like the
    // reference's static arrangement). Documented in the code, not faked.
    void planet;
    return 0;
  }

  private planetSystemPosition(planet: SystemPlanet): { x: number; y: number } {
    const angle = this.planetAngle(planet);
    // Clock orientation, y down — 0 degrees = up (0, -d).
    return {
      x: Math.sin((angle * Math.PI) / 180) * planet.distance,
      y: -Math.cos((angle * Math.PI) / 180) * planet.distance,
    };
  }

  private zoom(): number {
    return ZOOM_LEVELS[this.zoomIndex];
  }

  private planetRadius(planet: SystemPlanet): number {
    return this.planetRadii.get(planet) ?? 80;
  }

  // --- controls ─────────────────────────────────────────────────────────

  private buildControls(controls: HTMLElement): void {
    const zoomRow = document.createElement('div');
    zoomRow.className = 'flight-zoom-row';
    this.zoomOutButton = document.createElement('button');
    this.zoomOutButton.type = 'button';
    this.zoomOutButton.className = 'flight-button flight-button--zoom';
    this.zoomOutButton.textContent = '−';
    this.zoomOutButton.title = 'Zoom out (Z)';
    this.zoomOutButton.addEventListener('click', () => this.zoomOut());
    this.zoomReadout = document.createElement('div');
    this.zoomReadout.className = 'flight-zoom-readout';
    this.zoomReadout.textContent = `${Math.round(this.zoom() * 100)}%`;
    this.zoomInButton = document.createElement('button');
    this.zoomInButton.type = 'button';
    this.zoomInButton.className = 'flight-button flight-button--zoom';
    this.zoomInButton.textContent = '+';
    this.zoomInButton.title = 'Zoom in (X)';
    this.zoomInButton.addEventListener('click', () => this.zoomIn());
    zoomRow.append(this.zoomOutButton, this.zoomReadout, this.zoomInButton);

    this.landButton = document.createElement('button');
    this.landButton.type = 'button';
    this.landButton.className = 'flight-button flight-button--land';
    this.landButton.textContent = 'Land';
    this.landButton.disabled = true;
    this.landButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    this.landButton.addEventListener('click', () => this.tryLand());

    this.warpButton = document.createElement('button');
    this.warpButton.type = 'button';
    this.warpButton.className = 'flight-button flight-button--warp';
    this.warpButton.textContent = 'Warp';
    this.warpButton.disabled = true;
    this.warpButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    this.warpButton.addEventListener('click', () => {
      if (!this.physics || !this.hasHyperdrive || !canWarp(this.state, this.physics, this.jumpSpeed)) return;
      this.audio.play('normal');
      this.openWarpPicker();
    });

    const abort = document.createElement('button');
    abort.type = 'button';
    abort.className = 'flight-button flight-button--abort';
    abort.innerHTML = '<span class="menu-key">Esc</span> Abort';
    abort.addEventListener('mouseenter', () => this.audio.play('soft'));
    abort.addEventListener('click', () => { this.audio.play('normal'); this.onAbort(); });

    controls.append(zoomRow, this.landButton, this.warpButton, abort);
  }

  private zoomIn(): void {
    if (this.zoomIndex < ZOOM_LEVELS.length - 1) {
      this.zoomIndex += 1;
      this.applyZoom();
    }
  }

  private zoomOut(): void {
    if (this.zoomIndex > 0) {
      this.zoomIndex -= 1;
      this.applyZoom();
    }
  }

  private applyZoom(): void {
    this.updateZoomReadout();
    this.lastCameraTransform = '';
    this.updateCamera();
  }

  private updateZoomReadout(): void {
    if (this.zoomReadout) this.zoomReadout.textContent = `${Math.round(this.zoom() * 100)}%`;
  }

  // --- the map ─────────────────────────────────────────────────────────────

  private drawStarfield(group: SVGGElement): void {
    // A seeded pseudo-random starfield — deterministic so the view is stable.
    let seed = 1337;
    const next = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const radius = Math.max(...this.landable.map(l => l.planet.distance), 300) * 2.2;
    for (let i = 0; i < 90; i += 1) {
      const angle = next() * Math.PI * 2;
      const distance = radius * (0.15 + next() * 0.85);
      const cx = Math.cos(angle) * distance;
      const cy = Math.sin(angle) * distance;
      const dot = document.createElementNS(SVG_NS, 'circle');
      dot.setAttribute('cx', String(cx.toFixed(1)));
      dot.setAttribute('cy', String(cy.toFixed(1)));
      dot.setAttribute('r', (next() * 1.1 + 0.4).toFixed(2));
      dot.setAttribute('class', 'flight-starfield-dot');
      dot.setAttribute('opacity', String((0.25 + next() * 0.5).toFixed(2)));
      group.appendChild(dot);
    }
  }

  private buildView(): void {
    if (!this.mapSvg || !this.spawnPlanet || !this.system) return;
    const svg = this.mapSvg;
    svg.innerHTML = '';

    this.worldGroup = document.createElementNS(SVG_NS, 'g');
    this.worldGroup.setAttribute('class', 'flight-world');

    // Starfield — static seeded dots behind the world (no fiction beyond
    // the sprite positions themselves).
    const starfield = document.createElementNS(SVG_NS, 'g');
    starfield.setAttribute('class', 'flight-starfield');
    this.drawStarfield(starfield);
    this.worldGroup.appendChild(starfield);

    // Orbit rings — faint reference for the real orbital distances.
    for (const target of this.landable) {
      const orbitRing = document.createElementNS(SVG_NS, 'circle');
      orbitRing.setAttribute('cx', '0');
      orbitRing.setAttribute('cy', '0');
      orbitRing.setAttribute('r', String(target.planet.distance));
      orbitRing.setAttribute('class', 'flight-orbit');
      this.worldGroup.appendChild(orbitRing);
    }

    // The star at the system center — drawn at its natural sprite size.
    const star = document.createElementNS(SVG_NS, 'image');
    star.setAttribute('href', this.starSpriteUrl());
    star.setAttribute('x', '-110');
    star.setAttribute('y', '-110');
    star.setAttribute('width', '220');
    star.setAttribute('height', '220');
    star.setAttribute('class', 'flight-star');
    star.addEventListener('load', () => {
      const w = (star as unknown as { naturalWidth?: number }).naturalWidth ?? 0;
      const h = (star as unknown as { naturalHeight?: number }).naturalHeight ?? 0;
      if (w > 0 && h > 0) {
        star.setAttribute('x', String(-w / 2));
        star.setAttribute('y', String(-h / 2));
        star.setAttribute('width', String(w));
        star.setAttribute('height', String(h));
      }
    });
    this.worldGroup.appendChild(star);

    // Planets.
    for (const target of this.landable) {
      const planet = target.planet;
      const pos = this.planetSystemPosition(planet);
      const spriteUrl = this.planetSpriteUrl(planet);
      const spriteEl = document.createElementNS(SVG_NS, 'image');
      spriteEl.setAttribute('href', spriteUrl);
      spriteEl.setAttribute('x', String(pos.x));
      spriteEl.setAttribute('y', String(pos.y));
      spriteEl.setAttribute('width', '180');
      spriteEl.setAttribute('height', '180');
      spriteEl.setAttribute('class', 'flight-planet');
      spriteEl.setAttribute('data-planet-name', planet.name ?? '');
      // Center the sprite on the planet's position.
      spriteEl.setAttribute('x', String(pos.x - 90));
      spriteEl.setAttribute('y', String(pos.y - 90));
      spriteEl.addEventListener('load', () => {
        // Centre the label over the actual sprite (which may differ from 180px).
        const w = (spriteEl as unknown as { naturalWidth?: number }).naturalWidth ?? 180;
        const h = (spriteEl as unknown as { naturalHeight?: number }).naturalHeight ?? 180;
        spriteEl.setAttribute('x', String(pos.x - w / 2));
        spriteEl.setAttribute('y', String(pos.y - h / 2));
        spriteEl.setAttribute('width', String(w));
        spriteEl.setAttribute('height', String(h));
        const radius = Math.min(w, h) / 2;
        if (radius > 0) {
          this.planetRadii.set(planet, radius);
          this.refreshControls();
        }
      });
      spriteEl.addEventListener('error', () => this.planetRadii.set(planet, 80));
      this.worldGroup.appendChild(spriteEl);

      const label = document.createElementNS(SVG_NS, 'text');
      label.setAttribute('x', String(pos.x));
      label.setAttribute('y', String(pos.y - 96));
      label.setAttribute('class', 'flight-planet-label');
      label.setAttribute('text-anchor', 'middle');
      label.setAttribute('data-planet-name', planet.name ?? '');
      label.textContent = planet.name ?? '';
      this.worldGroup.appendChild(label);
    }

    // The ship.
    this.shipsGroup = document.createElementNS(SVG_NS, 'g');
    this.shipsGroup.setAttribute('class', 'flight-ship');
    const shipImg = document.createElementNS(SVG_NS, 'image');
    shipImg.setAttribute('href', this.shipSpriteUrl());
    shipImg.setAttribute('x', '-25');
    shipImg.setAttribute('y', '-35');
    shipImg.setAttribute('width', '50');
    shipImg.setAttribute('height', '70');
    this.shipsGroup.appendChild(shipImg);
    this.worldGroup.appendChild(this.shipsGroup);

    svg.appendChild(this.worldGroup);
    this.loadingEl!.style.display = 'none';
    this.cacheMapRect();
    window.addEventListener('resize', this.resizeHandler);
    this.updateCamera();
    this.refreshShipTransform();
  }

  private cacheMapRect(): void {
    if (!this.mapSvg) return;
    const rect = this.mapSvg.getBoundingClientRect();
    this.mapRect = { width: rect.width, height: rect.height };
    this.lastCameraTransform = '';
  }

  private starSpriteUrl(): string {
    const sprite = this.system?.sprite || '';
    // "star/g5" → /content/images/star/g5.png
    return `/content/images/${sprite}.png`;
  }

  private planetSpriteUrl(planet: SystemPlanet): string {
    return `/content/images/${planet.sprite}.png`;
  }

  private shipSpriteUrl(): string {
    const flagship = this.player.flagship();
    if (flagship?.model.sprite) {
      // The ship sprite is a framed sprite — frame 0 is the canonical view.
      return `/content/images/${flagship.model.sprite}=0.png`;
    }
    return '';
  }

  private updateMaxSpeed(): void {
    if (this.maxSpeedText && this.physics) {
      this.maxSpeedText.textContent = `${(this.physics.maxVelocity * 60).toFixed(0)} u/s`;
    }
  }

  // --- the flight loop ──────────────────────────────────────────────────────

  private startLoop(): void {
    if (this.animationFrame !== null) return;
    this.lastTimestamp = performance.now();
    this.accumulator = 0;
    const tick = (timestamp: number) => {
      if (this.destroyed) return;
      const dt = Math.min(0.1, Math.max(0, (timestamp - this.lastTimestamp) / 1000));
      this.lastTimestamp = timestamp;
      this.accumulator += dt;

      let steps = 0;
      while (this.accumulator >= STEP_SECONDS && steps < MAX_STEPS_PER_FRAME) {
        if (this.physics && !this.warpAnimation) {
          this.advanceOneStep();
        }
        this.accumulator -= STEP_SECONDS;
        steps += 1;
      }
      if (steps === MAX_STEPS_PER_FRAME) {
        // Dropped time — don't spiral.
        this.accumulator = 0;
      }

      if (this.physics) this.updateHud();
      this.animationFrame = requestAnimationFrame(tick);
    };
    this.animationFrame = requestAnimationFrame(tick);
  }

  private advanceOneStep(): void {
    const input = this.commandInput();
    stepFlight(this.state, input, this.physics!);

    // The reference auto-engages LAND once the ship can land on the target
    // planet — the ship slows over the planet and the landing flow engages.
    const target = this.targetPlanet;
    if (target && this.physics) {
      const pos = this.planetSystemPosition(target.planet);
      const radius = this.planetRadius(target.planet);
      if (canLand(this.state, this.physics, pos.x, pos.y, radius)) {
        this.onLand(target.spec, this.system!);
        return;
      }
    }
  }

  // The command for one step: keyboard input, or the autopilot.
  private commandInput(): FlightInput {
    const keyboard: FlightInput = {
      thrust: this.input.thrust,
      reverse: this.input.reverse,
      stop: this.input.stop,
      turn: this.input.turn,
    };
    // Keyboard overrides the autopilot.
    if (this.input.thrust || this.input.reverse || this.input.turn !== 0) {
      if (this.moveTarget || this.targetPlanet) {
        this.moveTarget = null;
        this.targetPlanet = null;
        this.refreshTargetMarker();
      }
      return keyboard;
    }
    if (this.targetPlanet) {
      const target = this.targetPlanet;
      const pos = this.planetSystemPosition(target.planet);
      const radius = this.planetRadius(target.planet);
      const result = flyTo(this.state, this.physics!, pos.x, pos.y, radius, 1.0);
      if (result.done) {
        return stopCommand(this.state, this.physics!);
      }
      return result.input;
    }
    if (this.moveTarget) {
      const result = flyTo(this.state, this.physics!, this.moveTarget.x, this.moveTarget.y, 10, 0.1);
      if (result.done) {
        // The order is complete — the ship parks; clear the marker.
        this.moveTarget = null;
        this.refreshTargetMarker();
        return stopCommand(this.state, this.physics!);
      }
      return result.input;
    }
    // No order — the ship coasts (momentum) with whatever the keyboard says.
    return keyboard;
  }

  private lastShipTransform = '';

  private refreshShipTransform(): void {
    if (!this.shipsGroup) return;
    const transform = `translate(${this.state.x}, ${this.state.y}) rotate(${this.state.facing})`;
    if (transform === this.lastShipTransform) return;
    this.shipsGroup.setAttribute('transform', transform);
    this.lastShipTransform = transform;
  }

  // The marker shown where the autopilot is driving to.
  private refreshTargetMarker(): void {
    if (!this.worldGroup) return;
    if (this.targetMarker) {
      this.worldGroup.removeChild(this.targetMarker);
      this.targetMarker = null;
    }

    const marker = document.createElementNS(SVG_NS, 'g');
    marker.setAttribute('class', 'flight-target-marker');

    if (this.moveTarget) {
      const cross = document.createElementNS(SVG_NS, 'circle');
      cross.setAttribute('cx', String(this.moveTarget.x));
      cross.setAttribute('cy', String(this.moveTarget.y));
      cross.setAttribute('r', '12');
      cross.setAttribute('class', 'flight-target-ring');
      marker.appendChild(cross);
    } else if (this.targetPlanet) {
      const pos = this.planetSystemPosition(this.targetPlanet.planet);
      const radius = this.planetRadius(this.targetPlanet.planet);
      const ring = document.createElementNS(SVG_NS, 'circle');
      ring.setAttribute('cx', String(pos.x));
      ring.setAttribute('cy', String(pos.y));
      ring.setAttribute('r', String(radius));
      ring.setAttribute('class', 'flight-target-ring flight-target-ring--landing');
      marker.appendChild(ring);
    } else {
      if (!this.moveTarget && !this.targetPlanet) return;
    }

    this.worldGroup.appendChild(marker);
    this.targetMarker = marker;
  }

  private lastCameraTransform = '';

  private updateCamera(): void {
    if (!this.mapSvg || !this.worldGroup || !this.physics) return;
    // Camera follows the ship; the zoomed world is centered on the ship.
    const cx = this.mapRect.width / 2;
    const cy = this.mapRect.height / 2;
    const transform = `translate(${cx}, ${cy}) scale(${this.zoom()}) translate(${-this.state.x}, ${-this.state.y})`;
    if (transform === this.lastCameraTransform) return;
    this.worldGroup.setAttribute('transform', transform);
    this.lastCameraTransform = transform;
  }

  // Change-detected DOM writes — the loop runs 60×/sec, but most of these
  // values do not change every frame. Writing them unconditionally every
  // frame is wasted layout/style work.
  private lastSpeedText = '';
  private lastStatusText = '';
  private lastWarpDisabled: boolean | null = null;
  private lastWarpTitle = '';
  private lastLandDisabled: boolean | null = null;
  private lastLandTitle = '';

  private updateHud(): void {
    this.refreshShipTransform();
    this.updateCamera();
    if (this.speedText && this.physics) {
      const text = `${(this.state.speed * 60).toFixed(0)} u/s`;
      if (text !== this.lastSpeedText) {
        this.speedText.textContent = text;
        this.lastSpeedText = text;
      }
    }
    this.refreshControls();
  }

  private refreshControls(): void {
    if (!this.physics || !this.system) return;
    const speed = this.state.speed;

    if (this.warpButton) {
      const stopped = canWarp(this.state, this.physics, this.jumpSpeed);
      const ready = stopped && this.hasHyperdrive;
      const title = !this.hasHyperdrive
        ? 'No hyperdrive installed'
        : !stopped
          ? 'Slow below the hyperdrive jump speed to warp'
          : 'Warp to another system';
      if (!ready !== this.lastWarpDisabled || title !== this.lastWarpTitle) {
        this.warpButton.disabled = !ready;
        this.warpButton.title = title;
        this.lastWarpDisabled = !ready;
        this.lastWarpTitle = title;
      }
    }

    const landTarget = this.targetPlanet ?? this.landingTarget();
    if (this.landButton) {
      let ready = false;
      let hint = '';
      if (landTarget) {
        const pos = this.planetSystemPosition(landTarget.planet);
        const radius = this.planetRadius(landTarget.planet);
        ready = canLand(this.state, this.physics, pos.x, pos.y, radius);
        const dist = Math.hypot(this.state.x - pos.x, this.state.y - pos.y);
        if (!ready) {
          if (dist > radius) hint = 'Not over the planet';
          else hint = 'Too fast — slow to land';
        }
      }
      const title = landTarget ? (ready ? 'Land' : hint || 'Land') : 'Pick a planet to land on';
      if (ready !== this.lastLandDisabled || title !== this.lastLandTitle) {
        this.landButton.disabled = !ready;
        this.landButton.title = title;
        this.lastLandDisabled = ready;
        this.lastLandTitle = title;
      }
    }

    if (this.statusText) {
      let text = 'coasting';
      if (this.warpAnimation) text = 'jumping…';
      else if (this.state.speed < 0.001) text = 'stopped';
      else if (this.targetPlanet || this.moveTarget) text = 'flying';
      if (text !== this.lastStatusText) {
        this.statusText.textContent = text;
        this.statusText.className = 'flight-status';
        if (text === 'stopped') this.statusText.classList.add('is-loading');
        this.lastStatusText = text;
      }
    }
  }

  private landingTarget(): LandableTarget | null {
    if (this.landable.length === 0) return null;
    return this.landable[0];
  }

  private tryLand(): void {
    const target = this.targetPlanet ?? this.landingTarget();
    if (!target || !this.physics) return;
    const pos = this.planetSystemPosition(target.planet);
    const radius = this.planetRadius(target.planet);
    if (!canLand(this.state, this.physics, pos.x, pos.y, radius)) return;
    this.audio.play('normal');
    this.onLand(target.spec, this.system!);
  }

  // --- warp picker ────────────────────────────────────────────────────────

  private openWarpPicker(): void {
    if (this.warpPickerOpen || !this.system) return;
    this.warpPickerOpen = true;
    this.audio.play('soft');
    const system = this.system;
    this.loadDestinations(system)
      .then((rows) => {
        if (this.destroyed) return;
        this.destinations = rows;
        this.destinationsLoaded = true;
        this.renderWarpPicker();
      })
      .catch((err) => {
        console.warn('flight: destinations failed to load', err);
        this.destinations = [];
        this.destinationsLoaded = true;
        this.renderWarpPicker();
      });
    this.renderWarpPicker();
  }

  private renderWarpPicker(): void {
    if (!this.overlayEl) {
      this.overlayEl = document.createElement('div');
      this.overlayEl.className = 'flight-overlay';
      this.element.appendChild(this.overlayEl);
    }
    const overlay = this.overlayEl!;
    overlay.innerHTML = '';
    overlay.style.display = 'grid';

    const card = document.createElement('div');
    card.className = 'flight-warp-card';

    const title = document.createElement('h2');
    title.className = 'flight-warp-title';
    title.textContent = 'Warp to…';
    const sub = document.createElement('div');
    sub.className = 'flight-warp-sub';
    sub.textContent = `Real jump neighbors of ${this.systemName} — jump-range and fuel costs are not modeled (Milestone 3).`;
    card.append(title, sub);

    if (!this.destinationsLoaded) {
      const loading = document.createElement('div');
      loading.className = 'flight-warp-loading';
      loading.textContent = 'Loading jump destinations…';
      card.appendChild(loading);
      overlay.appendChild(card);
      return;
    }

    if (this.destinations.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'flight-warp-sub';
      empty.textContent = 'No jump destination here has a landable named planet in this milestone.';
      card.appendChild(empty);
      overlay.appendChild(card);
      return;
    }

    const list = document.createElement('div');
    list.className = 'flight-warp-list';
    for (const row of this.destinations) {
      const rowEl = document.createElement('div');
      rowEl.className = 'flight-warp-row';
      if (row.planet && row.spec) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'flight-warp-button';
        const planetLabel = document.createElement('span');
        planetLabel.className = 'flight-warp-planet';
        planetLabel.textContent = row.planet.name ?? '';
        const systemLabel = document.createElement('span');
        systemLabel.className = 'flight-warp-system';
        systemLabel.textContent = `${row.system.name} — jump neighbor`;
        btn.append(planetLabel, systemLabel);
        btn.addEventListener('mouseenter', () => this.audio.play('soft'));
        btn.addEventListener('click', () => {
          this.audio.play('normal');
          this.confirmWarp(row);
        });
        rowEl.appendChild(btn);
      } else {
        const disabled = document.createElement('div');
        disabled.className = 'flight-warp-disabled';
        const planetLabel = document.createElement('span');
        planetLabel.className = 'flight-warp-planet';
        planetLabel.textContent = row.system.name;
        const systemLabel = document.createElement('span');
        systemLabel.className = 'flight-warp-system';
        systemLabel.textContent = row.disabledReason ?? 'no landable named planet here';
        disabled.append(planetLabel, systemLabel);
        rowEl.appendChild(disabled);
      }
      list.appendChild(rowEl);
    }
    card.appendChild(list);

    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'flight-warp-close';
    close.textContent = 'Cancel';
    close.addEventListener('mouseenter', () => this.audio.play('soft'));
    close.addEventListener('click', () => { this.audio.play('soft'); this.closeWarpPicker(); });
    card.appendChild(close);

    overlay.appendChild(card);
  }

  private closeWarpPicker(): void {
    this.warpPickerOpen = false;
    if (this.overlayEl) this.overlayEl.style.display = 'none';
  }

  private confirmWarp(row: WarpRow): void {
    if (!this.physics || !row.planet || !row.spec) return;
    if (!canWarp(this.state, this.physics, this.jumpSpeed)) return;
    if (!this.hasHyperdrive) return;
    this.closeWarpPicker();
    this.warpAnimation = true;
    this.heldControlKeys.clear();
    this.input = { ...NO_INPUT };
    this.moveTarget = null;
    this.targetPlanet = null;
    const overlay = this.overlayEl;
    if (overlay) {
      overlay.innerHTML = '';
      overlay.style.display = 'grid';
      overlay.className = 'flight-overlay flight-overlay--jump';
      const card = document.createElement('div');
      card.className = 'flight-warp-card';
      const jump = document.createElement('div');
      jump.className = 'flight-jump-title';
      jump.textContent = `Jumping to ${row.system.name}…`;
      const note = document.createElement('div');
      note.className = 'flight-warp-sub';
      note.textContent = row.planet.name ?? '';
      card.append(jump, note);
      overlay.appendChild(card);
    }
    window.setTimeout(() => {
      if (this.destroyed) return;
      this.onWarp(row.system, row.planet!.name!);
    }, 1000);
  }

  // --- input + lifecycle ───────────────────────────────────────────────────

  private handleClick(event: MouseEvent): void {
    // Ignore clicks until the scene is loaded — the loading overlay covers
    // the map and the state is still at the default spawn point.
    if (!this.system || !this.physics) return;
    const target = event.target as Element;
    const planetName = target.getAttribute('data-planet-name');
    if (planetName) {
      const targetPlanet = this.landable.find(l => l.planet.name === planetName);
      if (!targetPlanet) return;
      this.audio.play('soft');
      if (this.targetPlanet && this.targetPlanet.planet.name === planetName) {
        // Second click on the targeted planet — LAND (the reference's
        // click-on-target-planet-again command).
        this.tryLand();
        return;
      }
      this.targetPlanet = targetPlanet;
      this.moveTarget = null;
      this.refreshTargetMarker();
      this.refreshControls();
      return;
    }
    // Click on empty space — set a move target (fly-to).
    const view = this.viewPoint(event);
    if (view) {
      this.targetPlanet = null;
      this.moveTarget = view;
      this.audio.play('soft');
      this.refreshTargetMarker();
      this.refreshControls();
    }
  }

  private handleContextMenu(event: MouseEvent): void {
    if (!this.system || !this.physics) return;
    const view = this.viewPoint(event);
    if (!view) return;
    // Right-click — set a move target.
    this.targetPlanet = null;
    this.moveTarget = view;
    this.audio.play('soft');
    this.refreshTargetMarker();
    this.refreshControls();
  }

  // Convert a mouse event on the SVG into world coordinates. Called only on
  // clicks (not per frame), so the live layout read is fine here.
  private viewPoint(event: MouseEvent): { x: number; y: number } | null {
    if (!this.mapSvg) return null;
    const rect = this.mapSvg.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    const px = event.clientX - rect.left - cx;
    const py = event.clientY - rect.top - cy;
    const z = this.zoom();
    return {
      x: this.state.x + px / z,
      y: this.state.y + py / z,
    };
  }

  // The set of currently-held control keys — the authority for thrust/reverse/turn.
  private heldControlKeys = new Set<string>();

  private refreshInputFromKeys(): void {
    const keys = this.heldControlKeys;
    this.input.thrust = keys.has('w') || keys.has('ArrowUp');
    this.input.reverse = keys.has('s') || keys.has('ArrowDown');
    const left = keys.has('a') || keys.has('ArrowLeft');
    const right = keys.has('d') || keys.has('ArrowRight');
    this.input.turn = (right ? 1 : 0) - (left ? 1 : 0);
  }

  private handleKeyUp(event: KeyboardEvent): void {
    const canonical = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    if (this.heldControlKeys.delete(canonical)) {
      this.refreshInputFromKeys();
    }
    // Releasing the last turn key clears the turn — handled via refreshInputFromKeys.
  }

  handleKey(event: KeyboardEvent): boolean {
    const canonical = event.key.length === 1 ? event.key.toLowerCase() : event.key;

    if (event.key === 'Escape') {
      event.preventDefault();
      if (this.warpPickerOpen) {
        this.closeWarpPicker();
        return true;
      }
      this.audio.play('normal');
      this.onAbort();
      return true;
    }
    if (event.key === ' ' || event.key === 'r' || event.key === 'R') {
      if (this.physics && this.hasHyperdrive && canWarp(this.state, this.physics, this.jumpSpeed) && !this.warpPickerOpen) {
        event.preventDefault();
        this.audio.play('normal');
        this.openWarpPicker();
        return true;
      }
      return false;
    }
    if (event.key === 'l' || event.key === 'L') {
      this.tryLand();
      return true;
    }
    if (event.key === '+' || event.key === '=' || event.key === 'x' || event.key === 'X') {
      this.zoomIn();
      return true;
    }
    if (event.key === '-' || event.key === 'z' || event.key === 'Z') {
      this.zoomOut();
      return true;
    }
    // Control keys — hold-to-drive.
    const controlKeys = ['w', 'ArrowUp', 's', 'ArrowDown', 'a', 'ArrowLeft', 'd', 'ArrowRight'];
    if (controlKeys.includes(canonical)) {
      event.preventDefault();
      this.heldControlKeys.add(canonical);
      this.refreshInputFromKeys();
      return true;
    }
    return false;
  }

  mount(): void {
    requestAnimationFrame(() => this.element.classList.add('is-visible'));
  }

  unmount(): void {
    this.destroyed = true;
    this.heldControlKeys.clear();
    window.removeEventListener('keyup', this.keyupHandler);
    window.removeEventListener('resize', this.resizeHandler);
    if (this.animationFrame !== null) cancelAnimationFrame(this.animationFrame);
    this.animationFrame = null;
    this.element.classList.remove('is-visible');
  }
}
