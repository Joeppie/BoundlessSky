// The flight view — the ship flies through the system with the reference's
// models: fixed 60 Hz steps, momentum, drag only while thrusting, the
// reference's turn/thrust derivation (FlightSim), the reference's placement of
// the system (SystemScene, animated asteroids), and the reference's command
// model for the player:
//   - click a planet → target it (the reference's orbit-view click:
//     Engine.cpp sets the flagship's target stellar);
//   - click the targeted planet again, or press L → the LAND autopilot:
//     MoveToPlanet to the target + land once CanLand() (AI.cpp's autopilot
//     LAND branch);
//   - Shift+S → the STOP command: the reference's Stop order runs until the
//     ship is stopped (AI.cpp's autopilot STOP branch);
//   - click a warp destination, or press J / Space → the JUMP command: the
//     reference's PrepareForHyperspace maneuvers (out of the departure
//     distance, slow below the jump speed, facing the target system) and the
//     jump starts when IsReadyToJump() (Ship.cpp DoInitializeMovement);
//   - any manual thrust/turn key cancels the autopilot (the reference's
//     ShouldCancelAutopilot) — the target stays.
// The hyperspace effects are the reference's (Engine.cpp:1165-1176 +
// shader/StarField.cpp:186-231): while the ship is in hyperspace the starfield
// stretches into streaks along the direction of travel, intensity ramping with
// the hyperspace percentage (0→1 over the 100 entry frames, 1→0 over the exit
// deceleration), and the departure sound (sounds/hyperdrive.wav) plays the
// moment the ship begins entering hyperspace.
// Not modeled (docs/LIMITS.md): jump fuel cost, landing accessibility/politics
// checks, NPC ships and combat.

import { createScreen } from './Panel';
import { MapScreen } from './MapScreen';
import { loadUniverse, type UniverseEntry } from '../data/UniverseData';
import { loadSystem } from '../data/SystemData';
import type { Audio } from '../audio/Audio';
import type { PlayerInfo } from '../game/PlayerInfo';
import type { Planet } from '../game/Planet';
import type { System, SystemPlanet } from '../game/System';
import {
  stepScene,
  type ScenePlacement,
  type AsteroidInstance,
  type PlanetPlacement,
  type MoonPlacement,
} from '../game/SystemScene';
import {
  stepTraffic,
  TRAFFIC_EXIT_RADIUS,
  type TrafficShip,
  type TrafficMinable,
  type TrafficFleetTick,
  type TrafficVisual,
  type TrafficStepContext,
} from '../game/Traffic';
import { loadFleetDefinitions, loadShipCatalog } from '../data/FleetData';
import { loadOutfitCatalog } from '../data/OutfitterData';
import { loadGovernments } from '../data/GovernmentData';
import { raidFleetsFor, type FleetLinkDir, type FleetPlanetInfo } from '../game/Fleets';
import { Politics } from '../game/Politics';
import type { ShipInfo } from '../game/ShipInfo';
import {
  createFlightState,
  stepFlight,
  canLand,
  flyTo,
  stopCommand,
  isReadyToJump,
  prepareForHyperspace,
  directionUnit,
  hyperspaceExitPosition,
  hyperspaceExitVelocity,
  HYPERSPACE_ENTRY_STEPS,
  HYPERSPACE_ACCEL,
  type FlightState,
  type FlightInput,
  type JumpContext,
  NO_INPUT,
} from '../game/FlightSim';

// A landable planet — a named world in the current system, with its spec. The
// spec is null only for the synthetic center spawn of a system with no planets
// at all (never landable; landing targets always carry a spec).
export interface LandableTarget {
  planet: SystemPlanet;
  spec: Planet | null;
}

// The resolved flight scene — everything the view needs for one system visit.
export interface FlightScene {
  system: System;
  scene: ScenePlacement;
  spawnPlanet: LandableTarget;
  landable: LandableTarget[];
  physics: import('../game/FlightSim').ShipPhysics;
  // The ship's computed stats (the landing zoom rate comes from here).
  shipInfo: ShipInfo;
  hasHyperdrive: boolean;
  // The installed drive's "jump speed" and "scram drive" threshold — the
  // reference's IsReadyToJump inputs.
  jumpSpeed: number;
  scramThreshold: number;
}

export interface FlightScreenOptions {
  audio: Audio;
  player: PlayerInfo;
  // Synchronous strings for the header — the system and the planet the ship
  // is departing from.
  systemName: string;
  planetName: string;
  // Resolve the whole flight scene (system, spawn planet, physics). The
  // scene carries the reference's SetDate placement of the planets, moons,
  // stars and the asteroids' dynamics.
  loadFlight: () => Promise<FlightScene>;
  // Plot a course on the star map (the reference's MapPanel::Select): resolves
  // with the route-error string to show on the map, or null.
  plotRoute: (systemName: string) => Promise<{ error: string | null }>;
  // Whether the flagship has any drive — the star map's route-error precedence.
  checkDrive: () => Promise<boolean>;
  onLand: (spec: Planet, system: System) => void;
  // The jump: (destination system, destination planet — null when the course
  // was plotted on the star map and no travel destination was picked, the
  // ship's facing and speed at the moment of the jump).
  onWarp: (system: System, planetName: string | null, facingDeg: number, speed: number) => void;
  onAbort: () => void;
  onMenu: () => void;
  // Whether the ship is launching from a planet (the reference's takeoff:
  // velocity 1 u/step in a random heading).
  launchedFromPlanet?: boolean;
  // A hyperspace arrival (set after a jump): the ship exits hyperspace
  // HYPERSPACE_EXIT_DISTANCE from the target planet, facing `facingDeg`,
  // decelerating from `speed` to the exit velocity.
  arrival?: {
    facingDeg: number;
    targetPlanetName: string | null;
    speed: number;
  } | null;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

// The reference's zoom ladder and default (Preferences: zoomIndex = 4).
const ZOOM_LEVELS = [0.25, 0.35, 0.5, 0.7, 1.0, 1.4, 2.0];
const DEFAULT_ZOOM_INDEX = 4;
// The reference draws every sprite at half its natural pixel size at the
// default view zoom (Drawable.h: "A zoom of 1 means the sprite should be
// drawn at half size. For objects whose sprites should be full size, use
// zoom = 2." — the default ViewZoom is zooms[4] = 1., Preferences.cpp). So
// one sprite pixel is two world units: every body's world size is its
// sprite's natural dimensions halved (the drawn disc then matches the
// reference's landing radius, StellarObject::Radius).
const SPRITE_WORLD_SCALE = 0.5;
const STEP_SECONDS = 1 / 60;
const MAX_STEPS_PER_FRAME = 8;

// Friendly ambient hail lines, in the spirit of the reference's government
// "friendly hail" phrases (data/human/hails.txt).
const FRIENDLY_HAILS = [
  'I just got back from seeing the latest at the club.',
  'Keep your transponder clear and we won\'t have problems.',
  'A fine day to be out of the system, isn\'t it?',
  'We\'re just trading runs — nothing to worry about.',
];

// The player's autopilot modes — the reference's autoPilot commands
// (AI.cpp: STOP / LAND / JUMP). Any manual maneuver key cancels them.
type Autopilot = 'stop' | 'land' | 'jump' | null;

// The hyperspace phases — the reference's DoHyperspaceLogic: 100 steps of
// entry (the ship accelerates along its heading, HYPER_A/step), the system
// switch (handled by the caller via onWarp), then the exit deceleration.
type HyperspacePhase = 'entering' | 'exiting';

export class FlightScreen {
  readonly element: HTMLElement;
  // The flight map covers the whole viewport — the WebGL backdrop pauses here.
  readonly pausesBackground = true;
  private audio: Audio;
  private player: PlayerInfo;
  private systemName: string;
  private planetName: string;
  private loadFlight: () => Promise<FlightScene>;
  private plotRoute: (systemName: string) => Promise<{ error: string | null }>;
  private checkDrive: () => Promise<boolean>;
  private onLand: (spec: Planet, system: System) => void;
  private onWarp: (system: System, planetName: string | null, facingDeg: number, speed: number) => void;
  private onAbort: () => void;
  private onMenu: () => void;
  private launchedFromPlanet: boolean;
  private arrival: { facingDeg: number; targetPlanetName: string | null; speed: number } | null;

  private destroyed = false;
  private system: System | null = null;
  private scene: ScenePlacement | null = null;
  private spawnPlanet: LandableTarget | null = null;
  private landable: LandableTarget[] = [];
  private physics: FlightScene['physics'] | null = null;
  private shipInfo: ShipInfo | null = null;
  private hasHyperdrive = false;
  private jumpSpeed = 0;
  private scramThreshold = 0;
  private state: FlightState = createFlightState(0, 0, 0);
  private input: FlightInput = { ...NO_INPUT };
  private keyupHandler: (event: KeyboardEvent) => void;
  private animationFrame: number | null = null;
  private lastTimestamp = 0;
  private accumulator = 0;
  private zoomIndex = DEFAULT_ZOOM_INDEX;
  // The planet the ship is targeted at (the reference's target stellar —
  // set by clicking a planet in the orbit view).
  private targetPlanet: LandableTarget | null = null;
  // The jump target (the reference's target system — set by plotting a course
  // on the star map, or by the jump command's facing-nearest fallback) with
  // the planet to arrive at, if one was picked.
  private warpTarget: { system: System; planetName: string | null } | null = null;
  // The star map overlay (the reference's MapDetailPanel pushed over the
  // space view) — open with 'm'.
  private mapScreen: MapScreen | null = null;
  private mapOpen = false;
  // The active autopilot mode (STOP / LAND / JUMP), or null.
  private autopilot: Autopilot = null;
  // The landing sequence (DoLandingLogic): the ship eases toward the planet
  // center while the view "zooms" (the ship sprite scales down).
  private landing: { target: LandableTarget; x: number; y: number; count: number; total: number } | null = null;
  // The hyperspace sequence (DoHyperspaceLogic).
  private hyperspace: { phase: HyperspacePhase; count: number; exitV: number } | null = null;
  // Planet radii in world units, from the rendered sprite dimensions.
  private planetRadii = new Map<SystemPlanet, number>();

  // The marker shown where the ship is targeted.
  private targetMarker: SVGGElement | null = null;
  // The SVG's size in CSS pixels, cached on build/resize — reading
  // getBoundingClientRect() every frame forces a synchronous layout, so it is
  // only read here.
  private mapRect = { width: 0, height: 0 };
  private resizeHandler = () => this.cacheMapRect();
  private shipsGroup: SVGGElement | null = null;
  private worldGroup: SVGGElement | null = null;
  // The asteroid elements, paired with their scene instances so the step loop
  // can update their transforms (the reference animates the whole field).
  private asteroidEls: { el: SVGImageElement; instance: AsteroidInstance; last: string }[] = [];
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
  // The hyperspace streaks (the reference's motion-blur starfield,
  // shader/StarField.cpp): a screen-space group of stretched star lines shown
  // while the ship is in hyperspace, replacing the decorative starfield.
  private starfieldGroup: SVGGElement | null = null;
  private warpGroup: SVGGElement | null = null;
  private warpLines: SVGLineElement[] = [];
  private warpSeeds: { x: number; y: number; jit: number }[] = [];
  // The HUD navigation line — the reference's "navigation mode"/"destination"
  // strings (Engine.cpp:778-813).
  private navText: HTMLElement | null = null;
  private lastNavText = '';
  // The transient message line (reference game messages, AI.cpp:4934+).
  private messageText: HTMLElement | null = null;
  private messageTimer: number | null = null;

  constructor(options: FlightScreenOptions) {
    this.audio = options.audio;
    this.player = options.player;
    this.systemName = options.systemName;
    this.planetName = options.planetName;
    this.loadFlight = options.loadFlight;
    this.plotRoute = options.plotRoute;
    this.checkDrive = options.checkDrive;
    this.onLand = options.onLand;
    this.onWarp = options.onWarp;
    this.onAbort = options.onAbort;
    this.onMenu = options.onMenu;
    this.launchedFromPlanet = options.launchedFromPlanet !== false;
    this.arrival = options.arrival ?? null;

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
    this.mapSvg.setAttribute('aria-label', 'System map — click a planet to target it, click it again or press L to land, Shift+S to stop, Space to jump');
    this.mapSvg.addEventListener('click', (event) => this.handleClick(event));
    // Touch steering (phone): press-and-hold the map (off a planet) turns the
    // ship toward the held point — the touch substitute for the A/D turn keys.
    this.mapSvg.addEventListener('pointerdown', (event) => this.handleSteerDown(event));
    this.mapSvg.addEventListener('pointermove', (event) => this.handleSteerMove(event));
    this.mapSvg.addEventListener('pointerup', () => this.endSteer());
    this.mapSvg.addEventListener('pointercancel', () => this.endSteer());

    const mapWrap = document.createElement('div');
    mapWrap.className = 'flight-map-wrap';
    mapWrap.append(this.loadingEl, this.mapSvg);

    const hud = document.createElement('div');
    hud.className = 'flight-hud';

    // The navigation line — the reference's HUD block (Engine.cpp:778-813):
    // "Hyperspace:" / "Landing on:" / "Can land on:" / "Cannot land on:" /
    // "Navigation:" plus the destination.
    const nav = document.createElement('div');
    nav.className = 'flight-nav';
    this.navText = nav;
    hud.appendChild(nav);

    // The transient message line — the reference posts command failures and
    // the jump-autopilot engagement as game messages (AI.cpp:4934, 5081-5099)
    // with a FAILURE sound; this is where they show in the flight view.
    const message = document.createElement('div');
    message.className = 'flight-message';
    this.messageText = message;
    hud.appendChild(message);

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
    speedValue.className = 'flight-speed-value flight-speed-current';
    speedValue.textContent = '—';
    this.speedText = speedValue;
    speedBox.append(speedLabel, speedValue);
    const maxBox = document.createElement('div');
    maxBox.className = 'flight-speed-box';
    const maxLabel = document.createElement('div');
    maxLabel.className = 'flight-speed-label';
    maxLabel.textContent = 'max speed';
    const maxValue = document.createElement('div');
    maxValue.className = 'flight-speed-value flight-speed-max';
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
    hint.textContent = 'Click a planet to target it. Click it again, or press L, to fly there and land. W/Up thrust, S/Down reverse, A/D turn, Shift+S stop, J or Space jump, M star map, Z/X zoom. T targets a ship, H hails it. On touch: hold the map to steer toward your finger.';
    hud.appendChild(hint);

    const inner = document.createElement('div');
    inner.className = 'flight-inner';
    inner.append(header, mapWrap, hud);
    this.element.appendChild(inner);

    this.loadFlight()
      .then((scene) => {
        if (this.destroyed) return;
        this.system = scene.system;
        this.scene = scene.scene;
        this.spawnPlanet = scene.spawnPlanet;
        this.landable = scene.landable;
        this.physics = scene.physics;
        this.shipInfo = scene.shipInfo;
        this.hasHyperdrive = scene.hasHyperdrive;
        this.jumpSpeed = scene.jumpSpeed;
        this.scramThreshold = scene.scramThreshold;
        this.spawnShip();
        this.buildView();
        this.updateMaxSpeed();
        this.refreshControls();
        // A plotted course chains through arrivals: the reference's MovePlayer
        // targets the plan's back every frame, so after exiting hyperspace at
        // a plan hop the jump autopilot simply continues to the next one. A
        // plan alone never triggers the autopilot (the JUMP command does).
        if (this.arrival && this.player.hasTravelPlan()) this.targetPlanHop(false);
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

  // --- the spawn ───────────────────────────────────────────────────────────

  private spawnShip(): void {
    if (!this.spawnPlanet || !this.physics) return;
    if (this.arrival) {
      // The hyperspace arrival (DoHyperspaceLogic): the ship exits
      // hyperspace HYPERSPACE_EXIT_DISTANCE from the target planet, on the
      // side opposite its facing, with its velocity along the facing — the
      // exit deceleration then brings it to the exit velocity.
      const target = this.arrivalTargetPoint();
      const exit = hyperspaceExitPosition(target.x, target.y, this.arrival.facingDeg);
      const facing = directionUnit(this.arrival.facingDeg);
      this.state = createFlightState(exit.x, exit.y, this.arrival.facingDeg);
      this.state.vx = facing.x * this.arrival.speed;
      this.state.vy = facing.y * this.arrival.speed;
      this.state.speed = this.arrival.speed;
      // The exit phase counts the hyperspace percentage back down from its
      // peak (the reference's hyperspaceCount runs 100→0 while the ship
      // decelerates), which drives the streak fade-out.
      this.hyperspace = {
        phase: 'exiting',
        count: HYPERSPACE_ENTRY_STEPS,
        exitV: hyperspaceExitVelocity(this.physics),
      };
      return;
    }
    // The reference's takeoff (Engine::Place): the ship launches from the
    // planet at 1 unit/step in a random heading, at a random offset within
    // the planet's radius — and the player takes over from there.
    const start = this.planetSystemPosition(this.spawnPlanet.planet);
    if (this.launchedFromPlanet) {
      const takeoffHeading = Math.floor(Math.random() * 360);
      const takeoffHeadingRad = (takeoffHeading * Math.PI) / 180;
      const takeoffRadius = this.planetRadius(this.spawnPlanet.planet);
      const offset = Math.random() * takeoffRadius;
      const startX = start.x + Math.sin(takeoffHeadingRad) * offset;
      const startY = start.y - Math.cos(takeoffHeadingRad) * offset;
      this.state = createFlightState(startX, startY, takeoffHeading);
      this.state.vx = Math.sin(takeoffHeadingRad);
      this.state.vy = -Math.cos(takeoffHeadingRad);
      this.state.speed = 1;
    } else {
      this.state = createFlightState(start.x, start.y, 0);
    }
  }

  // The arrival target: the destination planet's position when it is in this
  // system, else the system center. (The reference falls back to the first
  // planet with a spaceport; services are not modeled — docs/LIMITS.md.)
  private arrivalTargetPoint(): { x: number; y: number } {
    const name = this.arrival?.targetPlanetName;
    if (name && this.scene) {
      for (const placement of this.scene.planets) {
        if (placement.planet.name === name) return { x: placement.x, y: placement.y };
      }
    }
    // No destination planet picked (a star-map course): the reference exits at
    // the first planet with services; services are not modeled, so the first
    // landable named planet stands in, else the system center.
    if (this.scene && this.landable.length > 0) {
      const first = this.landable[0];
      for (const placement of this.scene.planets) {
        if (placement.planet === first.planet) return { x: placement.x, y: placement.y };
      }
    }
    return { x: 0, y: 0 };
  }

  // --- geometry ──────────────────────────────────────────────────────────

  private scenePlanet(planet: SystemPlanet) {
    if (!this.scene) return null;
    for (const placement of this.scene.planets) {
      if (placement.planet === planet) return placement;
    }
    return null;
  }

  private planetSystemPosition(planet: SystemPlanet): { x: number; y: number } {
    const placement = this.scenePlanet(planet);
    if (placement) return { x: placement.x, y: placement.y };
    // Fallback — unreachable in a properly loaded scene; keeps numeric
    // callers safe instead of crashing.
    return { x: 0, y: planet.distance };
  }

  private zoom(): number {
    return ZOOM_LEVELS[this.zoomIndex];
  }

  private planetRadius(planet: SystemPlanet): number {
    return this.planetRadii.get(planet) ?? 45;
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
    // The reference's LAND command key is 'l' (keys.txt "Land on planet /
    // station").
    this.landButton.innerHTML = '<span class="menu-key">L</span> Land';
    this.landButton.disabled = true;
    this.landButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    this.landButton.addEventListener('click', () => this.engageLand());

    this.warpButton = document.createElement('button');
    this.warpButton.type = 'button';
    this.warpButton.className = 'flight-button flight-button--warp';
    // The reference's jump key is 'j' (keys.txt "Initiate hyperspace jump").
    this.warpButton.innerHTML = '<span class="menu-key">J</span> Jump';
    this.warpButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    this.warpButton.addEventListener('click', () => this.engageJump());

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
    // A seeded pseudo-random starfield — decoration, not data (the system
    // has no background starfield in the reference either).
    let seed = 1337;
    const next = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const radius = this.scene
      ? Math.max(300, ...this.scene.planets.map(p => Math.hypot(p.x, p.y))) * 1.9
      : 300;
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
    if (!this.mapSvg || !this.spawnPlanet || !this.system || !this.scene) return;
    const svg = this.mapSvg;
    const scene = this.scene;
    svg.innerHTML = '';
    this.asteroidEls = [];

    this.worldGroup = document.createElementNS(SVG_NS, 'g');
    this.worldGroup.setAttribute('class', 'flight-world');

    // Starfield — static decorative dots (no data behind it). While the ship
    // is in hyperspace this group is replaced by the streak layer.
    const starfield = document.createElementNS(SVG_NS, 'g');
    starfield.setAttribute('class', 'flight-starfield');
    this.drawStarfield(starfield);
    this.worldGroup.appendChild(starfield);
    this.starfieldGroup = starfield;

    // Orbit rings — faint reference for the real orbital distances, centered
    // on the star (the belt is its own faint ring).
    const rings = document.createElementNS(SVG_NS, 'g');
    rings.setAttribute('class', 'flight-rings');
    for (const target of this.landable) {
      const orbitRing = document.createElementNS(SVG_NS, 'circle');
      orbitRing.setAttribute('cx', '0');
      orbitRing.setAttribute('cy', '0');
      orbitRing.setAttribute('r', String(target.planet.distance));
      orbitRing.setAttribute('class', 'flight-orbit');
      rings.appendChild(orbitRing);
    }
    const beltRing = document.createElementNS(SVG_NS, 'circle');
    beltRing.setAttribute('cx', '0');
    beltRing.setAttribute('cy', '0');
    beltRing.setAttribute('r', String(scene.belt));
    beltRing.setAttribute('class', 'flight-belt');
    rings.appendChild(beltRing);
    this.worldGroup.appendChild(rings);

    // The stars — every "star/" object of the system at its SetDate position
    // (a single-star system has one at the center; multi-star systems orbit).
    for (const placement of scene.stars) {
      const star = document.createElementNS(SVG_NS, 'image');
      star.setAttribute('href', this.starSpriteUrl(placement.star.sprite));
      star.setAttribute('x', '-110');
      star.setAttribute('y', '-110');
      star.setAttribute('width', '220');
      star.setAttribute('height', '220');
      star.setAttribute('class', 'flight-star');
      star.setAttribute('transform', `translate(${placement.x}, ${placement.y})`);
      star.addEventListener('load', () => {
        const w = (star as unknown as { naturalWidth?: number }).naturalWidth ?? 0;
        const h = (star as unknown as { naturalHeight?: number }).naturalHeight ?? 0;
        if (w > 0 && h > 0) {
          const sw = w * SPRITE_WORLD_SCALE;
          const sh = h * SPRITE_WORLD_SCALE;
          star.setAttribute('x', String(-sw / 2));
          star.setAttribute('y', String(-sh / 2));
          star.setAttribute('width', String(sw));
          star.setAttribute('height', String(sh));
        }
      });
      this.worldGroup.appendChild(star);
    }

    // Regular asteroids and minables — the system's real counts and energies,
    // placed with the reference's math and animated every step (stepScene).
    const asteroids = document.createElementNS(SVG_NS, 'g');
    asteroids.setAttribute('class', 'flight-asteroids');
    for (const instance of scene.asteroids) {
      const img = this.asteroidImage(instance);
      asteroids.appendChild(img.el);
      this.asteroidEls.push({ el: img.el, instance, last: '' });
    }
    this.worldGroup.appendChild(asteroids);

    // Friendly in-system traffic — ships flying the system on the player's
    // physics (the reference's fleets, AI::MoveIndependent).
    this.buildTraffic();

    // Planets — named and scenery — at their SetDate positions, orbiting from
    // here on (stepScene advances them; updatePlanetTransforms follows).
    this.planetEls = [];
    this.moonEls = [];
    for (const placement of scene.planets) {
      const planet = placement.planet;
      const pos = { x: placement.x, y: placement.y };
      // Only named planets get a label — scenery worlds stay unlabeled.
      let label: SVGTextElement | null = null;
      if (planet.name) {
        label = document.createElementNS(SVG_NS, 'text');
        label.setAttribute('x', String(pos.x));
        label.setAttribute('y', String(pos.y - 55));
        label.setAttribute('class', 'flight-planet-label');
        label.setAttribute('text-anchor', 'middle');
        label.setAttribute('data-planet-name', planet.name);
        label.textContent = planet.name;
        this.worldGroup.appendChild(label);
      }
      const spriteEl = document.createElementNS(SVG_NS, 'image');
      spriteEl.setAttribute('href', this.planetSpriteUrl(planet));
      spriteEl.setAttribute('x', String(pos.x - 45));
      spriteEl.setAttribute('y', String(pos.y - 45));
      spriteEl.setAttribute('width', '90');
      spriteEl.setAttribute('height', '90');
      spriteEl.setAttribute('class', 'flight-planet');
      spriteEl.setAttribute('data-planet-name', planet.name ?? '');
      // The sprite follows its orbiting placement (updatePlanetTransforms);
      // sw/sh are filled in once the sprite has loaded.
      const entry: { el: SVGImageElement; label: SVGTextElement | null; placement: PlanetPlacement; sw: number; sh: number; last: string } =
        { el: spriteEl, label, placement, sw: 0, sh: 0, last: '' };
      this.planetEls.push(entry);
      spriteEl.addEventListener('load', () => {
        const w = (spriteEl as unknown as { naturalWidth?: number }).naturalWidth ?? 180;
        const h = (spriteEl as unknown as { naturalHeight?: number }).naturalHeight ?? 180;
        entry.sw = w * SPRITE_WORLD_SCALE;
        entry.sh = h * SPRITE_WORLD_SCALE;
        // Named planets are landable — record the radius for the landing gate
        // (the reference's StellarObject::Radius: half the sprite's smaller
        // dimension, in world units — one sprite pixel is two world units).
        if (planet.name) {
          const radius = (Math.min(w, h) / 2) * SPRITE_WORLD_SCALE;
          if (radius > 0) {
            this.planetRadii.set(planet, radius);
            this.refreshControls();
          }
        }
      });
      spriteEl.addEventListener('error', () => {
        if (planet.name) this.planetRadii.set(planet, 45);
      });
      this.worldGroup.appendChild(spriteEl);
    }

    // Moons — scenery on their planets, never landable.
    for (const placement of scene.moons) {
      const moon = document.createElementNS(SVG_NS, 'image');
      moon.setAttribute('href', `/content/images/${placement.moon.sprite}.png`);
      moon.setAttribute('x', String(placement.x - 50));
      moon.setAttribute('y', String(placement.y - 50));
      moon.setAttribute('width', '100');
      moon.setAttribute('height', '100');
      moon.setAttribute('class', 'flight-moon');
      const moonEntry: { el: SVGImageElement; placement: MoonPlacement; sw: number; sh: number; last: string } =
        { el: moon, placement, sw: 0, sh: 0, last: '' };
      this.moonEls.push(moonEntry);
      moon.addEventListener('load', () => {
        const w = (moon as unknown as { naturalWidth?: number }).naturalWidth ?? 100;
        const h = (moon as unknown as { naturalHeight?: number }).naturalHeight ?? 100;
        moonEntry.sw = w * SPRITE_WORLD_SCALE;
        moonEntry.sh = h * SPRITE_WORLD_SCALE;
      });
      this.worldGroup.appendChild(moon);
    }

    // The ship.
    this.shipsGroup = document.createElementNS(SVG_NS, 'g');
    this.shipsGroup.setAttribute('class', 'flight-ship');
    const shipImg = document.createElementNS(SVG_NS, 'image');
    shipImg.setAttribute('href', this.shipSpriteUrl());
    shipImg.setAttribute('x', '-12.5');
    shipImg.setAttribute('y', '-17.5');
    shipImg.setAttribute('width', '25');
    shipImg.setAttribute('height', '35');
    shipImg.addEventListener('load', () => {
      // The reference draws ship sprites at half their natural size at the
      // default view zoom (Drawable.h) — one sprite pixel is two world units.
      const w = (shipImg as unknown as { naturalWidth?: number }).naturalWidth ?? 0;
      const h = (shipImg as unknown as { naturalHeight?: number }).naturalHeight ?? 0;
      if (w > 0 && h > 0) {
        const sw = w * SPRITE_WORLD_SCALE;
        const sh = h * SPRITE_WORLD_SCALE;
        shipImg.setAttribute('x', String(-sw / 2));
        shipImg.setAttribute('y', String(-sh / 2));
        shipImg.setAttribute('width', String(sw));
        shipImg.setAttribute('height', String(sh));
      }
    });
    this.shipsGroup.appendChild(shipImg);
    this.worldGroup.appendChild(this.shipsGroup);

    svg.appendChild(this.worldGroup);
    this.loadingEl!.style.display = 'none';
    this.cacheMapRect();
    this.buildWarpStreaks();
    window.addEventListener('resize', this.resizeHandler);
    this.updateCamera();
    this.refreshShipTransform();
  }

  // The hyperspace streak layer: screen-space lines over the map, stretched
  // along the direction of travel while the ship is in hyperspace (the
  // reference's motion-blur starfield, shader/StarField.cpp:215-230).
  private buildWarpStreaks(): void {
    if (!this.mapSvg) return;
    const warp = document.createElementNS(SVG_NS, 'g');
    warp.setAttribute('class', 'flight-warp');
    warp.style.display = 'none';
    this.warpGroup = warp;
    this.warpLines = [];
    this.warpSeeds = [];
    let seed = 4242;
    const next = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const width = this.mapRect.width || 1200;
    const height = this.mapRect.height || 800;
    for (let i = 0; i < 130; i += 1) {
      const line = document.createElementNS(SVG_NS, 'line');
      line.setAttribute('class', 'flight-warp-streak');
      line.setAttribute('stroke-width', (0.6 + next() * 1.2).toFixed(2));
      warp.appendChild(line);
      this.warpLines.push(line);
      this.warpSeeds.push({ x: next() * width, y: next() * height, jit: next() });
    }
    this.mapSvg.appendChild(warp);
  }

  // The hyperspace percentage (the reference's GetHyperspacePercentage / 100,
  // Engine.cpp:1667): ramps 0→1 over the 100 entry frames, then 1→0 over the
  // exit deceleration.
  private hyperspacePct(): number {
    if (!this.hyperspace) return 0;
    return Math.max(0, Math.min(1, this.hyperspace.count / HYPERSPACE_ENTRY_STEPS));
  }

  // One frame of the streak layer. The reference stretches the starfield along
  // the blur vector — the direction of travel, not the facing
  // (shader/StarField.cpp:215-230) — with the length proportional to the blur
  // and the alpha dimming as stars stretch (shaders/starfield.vert:29-32). The
  // blur here is the ship's velocity in screen pixels, amplified by the
  // hyperspace percentage the way the reference amplifies its motion blur
  // (Engine.cpp:1170: motionBlur *= base + pow(pct * k, 2)).
  private updateWarpStreaks(): void {
    if (!this.warpGroup) return;
    const pct = this.hyperspacePct();
    if (pct <= 0) {
      if (this.warpGroup.style.display !== 'none') this.warpGroup.style.display = 'none';
      if (this.starfieldGroup) this.starfieldGroup.style.display = '';
      return;
    }
    if (this.warpGroup.style.display === 'none') this.warpGroup.style.display = '';
    if (this.starfieldGroup) this.starfieldGroup.style.display = 'none';

    const speed = this.state.speed;
    let ux = 1;
    let uy = 0;
    if (speed > 0.0001) {
      ux = this.state.vx / speed;
      uy = this.state.vy / speed;
    }
    const width = this.mapRect.width || 1200;
    const height = this.mapRect.height || 800;
    // px per frame: the ship's own motion at the view zoom plus the
    // percentage-squared flow the reference's blur amplification gives.
    const flow = pct * pct * 30 + pct * 2;
    const baseElong = pct * speed * this.zoom() * 0.9 + pct * pct * 140;
    for (let i = 0; i < this.warpSeeds.length; i += 1) {
      const s = this.warpSeeds[i];
      s.x -= ux * flow;
      s.y -= uy * flow;
      if (s.x < -60) s.x += width + 120;
      if (s.x > width + 60) s.x -= width + 120;
      if (s.y < -60) s.y += height + 120;
      if (s.y > height + 60) s.y -= height + 120;
      const elong = baseElong * (0.5 + s.jit);
      const alpha = (0.05 + 0.55 * pct) * (4 / (4 + elong / 6));
      const line = this.warpLines[i];
      line.setAttribute('x1', s.x.toFixed(1));
      line.setAttribute('y1', s.y.toFixed(1));
      line.setAttribute('x2', (s.x - ux * elong).toFixed(1));
      line.setAttribute('y2', (s.y - uy * elong).toFixed(1));
      line.setAttribute('opacity', alpha.toFixed(3));
    }
  }

  // A regular or minable asteroid <image>, centered on its instance position
  // at the reference's drawn size (half the sprite's natural pixels). The
  // step loop updates its transform.
  private asteroidImage(instance: AsteroidInstance): { el: SVGImageElement } {
    const img = document.createElementNS(SVG_NS, 'image');
    // "asteroid/small rock/spin" → "asteroid/small rock/spin-00.png"
    img.setAttribute('href', `/content/images/${instance.sprite}-00.png`);
    img.setAttribute('x', '-17.5');
    img.setAttribute('y', '-17.5');
    img.setAttribute('width', '35');
    img.setAttribute('height', '35');
    img.setAttribute('class', instance.minable ? 'flight-minable' : 'flight-asteroid');
    img.addEventListener('load', () => {
      const w = (img as unknown as { naturalWidth?: number }).naturalWidth ?? 70;
      const h = (img as unknown as { naturalHeight?: number }).naturalHeight ?? 70;
      const sw = w * SPRITE_WORLD_SCALE;
      const sh = h * SPRITE_WORLD_SCALE;
      img.setAttribute('x', String(-sw / 2));
      img.setAttribute('y', String(-sh / 2));
      img.setAttribute('width', String(sw));
      img.setAttribute('height', String(sh));
    });
    return { el: img };
  }

  // Push every asteroid's new position/rotation into the DOM — change
  // detected, so a still object costs nothing.
  // --- friendly traffic ------------------------------------------------------
  // The live traffic ships and their sprite elements. Ships are removed on
  // landing or when they leave the boundary (the reference removes a landed
  // ship and stops drawing ships that leave the system).
  private traffic: TrafficShip[] = [];
  private trafficEls: { el: SVGImageElement; ship: TrafficShip; last: string }[] = [];
  // The ship targeted with T / by clicking it, and its ring marker.
  private targetShip: TrafficShip | null = null;
  private shipTargetMarker: SVGCircleElement | null = null;

  // The system's planets as the fleet logic sees them: position and radius for
  // flight, and inhabited/government for entry and landing choice (the
  // reference's Fleet::ChooseCenter and landing choice key off both).
  private trafficPlanets(): FleetPlanetInfo[] {
    if (!this.scene) return [];
    return this.landable.map((l) => {
      const pos = this.planetSystemPosition(l.planet);
      return {
        name: l.planet.name ?? '',
        x: pos.x,
        y: pos.y,
        radius: this.planetRadius(l.planet),
        inhabited: l.spec?.inhabited ?? false,
        government: l.spec?.government || this.system?.government || '',
      };
    });
  }

  // The fleet state for this system: its fleet-arrival events, the loaded
  // definitions and catalog, and the link directions for the facing-weighted
  // roam choice. Loaded lazily — until it resolves, no ships arrive (the sky
  // is empty, never wrong).
  private trafficFleet: TrafficFleetTick | null = null;
  private trafficVisuals: TrafficVisual[] = [];

  private initTrafficFleet(): void {
    this.trafficFleet = null;
    const system = this.system;
    if (!system) return;
    void Promise.all([
      loadFleetDefinitions((m) => console.warn(m)),
      loadShipCatalog((m) => console.warn(m)),
      loadOutfitCatalog((m) => console.warn(m)),
      loadUniverse((m) => console.warn(m)),
      loadGovernments((m) => console.warn(m)),
    ]).then(([defs, catalog, outfitCatalog, universe, governments]) => {
      const links: FleetLinkDir[] = [];
      for (const name of system.links) {
        const entry = universe.get(name);
        if (!entry) continue;
        const dx = entry.pos.x - system.pos.x;
        const dy = entry.pos.y - system.pos.y;
        const len = Math.hypot(dx, dy) || 1;
        links.push({ name, dx: dx / len, dy: dy / len, government: entry.government });
      }
      const periods = system.fleetEvents.map((e) => e.period);
      const politics = new Politics(governments);
      this.trafficFleet = {
        events: system.fleetEvents,
        defs,
        catalog,
        outfitCatalog,
        links,
        minFleetPeriod: periods.length > 0 ? Math.min(...periods) : 600,
        elapsed: 0,
        seeded: false,
        politics,
        governments,
        systemGovernment: system.government,
        raidFleets: raidFleetsFor(system.raidFleets, governments, system.government),
        // The player's fleet attraction to raiding parties: the cargo-space
        // sum of their ships (Ship.cpp:5822-5825).
        playerAttraction: () => this.player.ships.reduce(
          (sum, owned) => sum + Math.max(0, 0.4 * Math.sqrt(owned.model.cargoSpace) - 1.8),
          0,
        ),
        onRaid: (displayName) => this.setStatusMessage(
          `Your fleet has attracted the interest of a ${displayName} raiding party.`,
        ),
      };
    }).catch((err) => console.warn('fleet data failed to load', err));
  }

  // The minable asteroids' current positions — miners fly to and hold at these.
  private trafficMinables(): TrafficMinable[] {
    if (!this.scene) return [];
    return this.scene.asteroids.filter((a) => a.minable).map((a) => ({ x: a.x, y: a.y }));
  }

  // T — target the nearest ship in the system.
  private targetNearestShip(): void {
    if (this.traffic.length === 0) {
      this.setStatusText('No ships in this system to target.');
      return;
    }
    let best: TrafficShip | null = null;
    let bestDist = Infinity;
    for (const ship of this.traffic) {
      const dist = Math.hypot(ship.state.x - this.state.x, ship.state.y - this.state.y);
      if (dist < bestDist) {
        bestDist = dist;
        best = ship;
      }
    }
    this.targetShip = best;
    if (best) {
      this.audio.play('target');
      // A message, not the per-frame status line (which would overwrite it).
      this.setStatusMessage(`Targeted: ${best.name}. H to hail.`);
    }
    this.refreshShipTargetMarker();
  }

  // H — hail the targeted ship with a friendly line (the reference's ambient
  // hails come from the government's friendly phrase, hails.txt).
  private hailTarget(): void {
    if (!this.targetShip || this.targetShip.dead) {
      this.setStatusText('Target a ship first (T), then hail it.');
      return;
    }
    const line = FRIENDLY_HAILS[Math.floor(Math.random() * FRIENDLY_HAILS.length)];
    this.audio.play('normal');
    this.setStatusMessage(`${this.targetShip.name}: "${line}"`);
  }

  private refreshShipTargetMarker(): void {
    if (!this.worldGroup) return;
    if (!this.targetShip || this.targetShip.dead) {
      if (this.shipTargetMarker) {
        this.shipTargetMarker.remove();
        this.shipTargetMarker = null;
      }
      return;
    }
    if (!this.shipTargetMarker) {
      this.shipTargetMarker = document.createElementNS(SVG_NS, 'circle');
      this.shipTargetMarker.setAttribute('class', 'flight-target-ring');
      this.worldGroup.appendChild(this.shipTargetMarker);
    }
    this.shipTargetMarker.setAttribute('cx', String(this.targetShip.state.x));
    this.shipTargetMarker.setAttribute('cy', String(this.targetShip.state.y));
    this.shipTargetMarker.setAttribute('r', '40');
  }

  // The traffic group. Ships arrive over time (the fleet rolls seed and
  // per-second entries), so their sprites are created as they arrive.
  private trafficGroup: SVGGElement | null = null;

  private buildTraffic(): void {
    if (!this.worldGroup) return;
    this.traffic = [];
    this.trafficEls = [];
    this.trafficVisuals = [];
    const group = document.createElementNS(SVG_NS, 'g');
    group.setAttribute('class', 'flight-traffic');
    this.trafficGroup = group;
    this.worldGroup.appendChild(group);
    this.initTrafficFleet();
  }

  // The sprite element for one traffic ship.
  private createTrafficEl(ship: TrafficShip): SVGImageElement {
    const img = document.createElementNS(SVG_NS, 'image');
    img.setAttribute('href', `/content/images/ship/${ship.sprite}.png`);
    img.setAttribute('data-ship', ship.name);
    img.setAttribute('x', '-12.5');
    img.setAttribute('y', '-17.5');
    img.setAttribute('width', '25');
    img.setAttribute('height', '35');
    img.addEventListener('click', () => {
      this.targetShip = ship;
      this.audio.play('soft');
      this.setStatusMessage(`Targeted: ${ship.name}. H to hail.`);
      this.refreshShipTargetMarker();
    });
    img.addEventListener('load', () => {
      // The reference draws ship sprites at half their natural size at the
      // default view zoom (Drawable.h) — one sprite pixel is two world
      // units, the same as the player's ship.
      const w = (img as unknown as { naturalWidth?: number }).naturalWidth ?? 0;
      const h = (img as unknown as { naturalHeight?: number }).naturalHeight ?? 0;
      if (w > 0 && h > 0) {
        const sw = w * SPRITE_WORLD_SCALE;
        const sh = h * SPRITE_WORLD_SCALE;
        img.setAttribute('x', String(-sw / 2));
        img.setAttribute('y', String(-sh / 2));
        img.setAttribute('width', String(sw));
        img.setAttribute('height', String(sh));
      }
    });
    this.trafficGroup?.appendChild(img);
    return img;
  }

  // The flashes the traffic step produced: a hyperspace entry or exit, a
  // takeoff, or a landing — each with the reference's sound.
  private drainTrafficVisuals(): void {
    for (const v of this.trafficVisuals) {
      this.addWarpFlash(v.x, v.y);
      if (v.kind === 'warp-in' || v.kind === 'warp-out') this.audio.play('hyperdrive');
      else if (v.kind === 'takeoff') this.audio.play('takeoff');
      else if (v.kind === 'land') this.audio.play('landing');
    }
    this.trafficVisuals = [];
  }

  // A brief expanding ring at a world position — the flash of a ship arriving
  // or leaving through hyperspace.
  private addWarpFlash(x: number, y: number): void {
    if (!this.worldGroup) return;
    const circle = document.createElementNS(SVG_NS, 'circle');
    circle.setAttribute('class', 'flight-warp-flash');
    circle.setAttribute('cx', String(x));
    circle.setAttribute('cy', String(y));
    circle.setAttribute('r', '60');
    this.worldGroup.appendChild(circle);
    const remove = () => circle.remove();
    circle.addEventListener('animationend', remove, { once: true });
    window.setTimeout(remove, 1500);
  }

  private updateTrafficTransforms(): void {
    // Ships that arrived since the last frame get their sprite now.
    for (const ship of this.traffic) {
      if (!this.trafficEls.some((entry) => entry.ship === ship)) {
        this.trafficEls.push({ el: this.createTrafficEl(ship), ship, last: '' });
      }
    }
    for (let i = this.trafficEls.length - 1; i >= 0; --i) {
      const entry = this.trafficEls[i];
      if (entry.ship.dead) {
        entry.el.remove();
        this.trafficEls.splice(i, 1);
        continue;
      }
      let transform = `translate(${entry.ship.state.x.toFixed(1)}, ${entry.ship.state.y.toFixed(1)}) rotate(${entry.ship.state.facing.toFixed(1)})`;
      if (entry.ship.phase === 'landing') {
        // Shrink into the planet as the ship settles (the landing ease).
        const p = Math.min(1, entry.ship.phaseCount / Math.max(entry.ship.phaseTotal, 0.001));
        transform += ` scale(${(1 - p).toFixed(3)})`;
      }
      if (transform === entry.last) continue;
      entry.el.setAttribute('transform', transform);
      entry.last = transform;
    }
    this.traffic = this.traffic.filter((s) => !s.dead);
    if (this.targetShip?.dead) this.targetShip = null;
    this.refreshShipTargetMarker();
  }

  // Planet and moon sprites follow their orbiting placements (stepScene
  // advances the orbits). sw/sh are the drawn world size once the sprite has
  // loaded; until then the update skips them.
  private planetEls: { el: SVGImageElement; label: SVGTextElement | null; placement: PlanetPlacement; sw: number; sh: number; last: string }[] = [];
  private moonEls: { el: SVGImageElement; placement: MoonPlacement; sw: number; sh: number; last: string }[] = [];

  private updatePlanetTransforms(): void {
    for (const entry of this.planetEls) {
      if (entry.sw <= 0) continue;
      const key = `${entry.placement.x.toFixed(1)},${entry.placement.y.toFixed(1)},${entry.sw}`;
      if (key === entry.last) continue;
      entry.last = key;
      entry.el.setAttribute('x', String(entry.placement.x - entry.sw / 2));
      entry.el.setAttribute('y', String(entry.placement.y - entry.sh / 2));
      entry.el.setAttribute('width', String(entry.sw));
      entry.el.setAttribute('height', String(entry.sh));
      if (entry.label) {
        entry.label.setAttribute('x', String(entry.placement.x));
        entry.label.setAttribute('y', String(entry.placement.y - entry.sh / 2 - 10));
      }
    }
    for (const entry of this.moonEls) {
      if (entry.sw <= 0) continue;
      const key = `${entry.placement.x.toFixed(1)},${entry.placement.y.toFixed(1)},${entry.sw}`;
      if (key === entry.last) continue;
      entry.last = key;
      entry.el.setAttribute('x', String(entry.placement.x - entry.sw / 2));
      entry.el.setAttribute('y', String(entry.placement.y - entry.sh / 2));
      entry.el.setAttribute('width', String(entry.sw));
      entry.el.setAttribute('height', String(entry.sh));
    }
  }

  private updateAsteroidTransforms(): void {
    for (const entry of this.asteroidEls) {
      const transform = `translate(${entry.instance.x.toFixed(1)}, ${entry.instance.y.toFixed(1)}) rotate(${entry.instance.angle.toFixed(1)})`;
      if (transform === entry.last) continue;
      entry.el.setAttribute('transform', transform);
      entry.last = transform;
    }
  }

  private cacheMapRect(): void {
    if (!this.mapSvg) return;
    const rect = this.mapSvg.getBoundingClientRect();
    this.mapRect = { width: rect.width, height: rect.height };
    this.lastCameraTransform = '';
  }

  private starSpriteUrl(sprite?: string): string {
    const value = sprite ?? this.system?.sprite ?? '';
    // "star/g5" → /content/images/star/g5.png
    return `/content/images/${value}.png`;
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
        // A step can end this screen (a jump or a landing hands over to the
        // next screen, which unmounts this one) — never step past that.
        if (this.destroyed) break;
        if (this.physics) this.advanceOneStep();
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

  // One engine step (1/60 s) — the reference's frame order: hyperspace logic
  // first (a ship in hyperspace does nothing else), then the landing logic,
  // then the command phase (DoInitializeMovement + DoMovement), then the
  // asteroid field steps after the ships moved (Engine::Advance).
  private advanceOneStep(): void {
    if (this.hyperspace) {
      this.stepHyperspace();
      return;
    }
    if (this.landing) {
      this.stepLanding();
      return;
    }
    const input = this.commandInput();
    stepFlight(this.state, input, this.physics!);
    if (this.scene) stepScene(this.scene);
    // Traffic flies on the same physics every step (the reference advances
    // every ship in Engine::Advance) — and the fleet rolls even with an empty
    // sky, because that is how ships arrive.
    const ctx: TrafficStepContext = {
      planets: this.trafficPlanets(),
      minables: this.trafficMinables(),
      center: { x: 0, y: 0 },
      exitRadius: TRAFFIC_EXIT_RADIUS,
      tick: this.trafficFleet,
      visuals: this.trafficVisuals,
      rand: Math.random,
    };
    stepTraffic(this.traffic, ctx);
    this.drainTrafficVisuals();
  }

  // --- the hyperspace sequence (DoHyperspaceLogic) --------------------------

  private beginJump(): void {
    if (!this.physics || !this.warpTarget) return;
    this.hyperspace = {
      phase: 'entering',
      count: 0,
      exitV: hyperspaceExitVelocity(this.physics),
    };
    this.autopilot = null;
    // The reference's departure sound the moment the flagship begins entering
    // hyperspace (Engine.cpp:1801-1820): "hyperdrive" for a hyperdrive ship.
    // The flagship plays no arrival sound — the reference's "hyperdrive in" is
    // for other ships entering the player's system.
    this.audio.play('hyperdrive');
  }

  private stepHyperspace(): void {
    if (!this.hyperspace || !this.physics) return;
    if (this.hyperspace.phase === 'entering') {
      // The entry frames: the reference accelerates the flagship along its
      // heading (Ship.cpp DoHyperspaceLogic: velocity += HYPER_A * angle per
      // step) while the hyperspace count runs 0→HYPER_C, then the system
      // switches. This acceleration is the warp motion — the camera tracks
      // the speeding ship, so the current system's planets and suns stream
      // past, and the ship reaches the next system fast enough that the exit
      // deceleration sweeps the new system past too.
      this.hyperspace.count += 1;
      const travel = directionUnit(this.state.facing);
      this.state.vx += HYPERSPACE_ACCEL * travel.x;
      this.state.vy += HYPERSPACE_ACCEL * travel.y;
      this.state.speed = Math.hypot(this.state.vx, this.state.vy);
      this.state.x += this.state.vx;
      this.state.y += this.state.vy;
      if (this.hyperspace.count >= HYPERSPACE_ENTRY_STEPS) {
        const target = this.warpTarget!;
        const speed = this.state.speed;
        const shipFacing = this.state.facing;
        // Clear the phase first: the handover replaces this screen (and
        // unmounts it), and no further step may run the jump again.
        this.hyperspace = null;
        // The system switch is the caller's: it advances the date and builds
        // the destination's flight view with the arrival parameters.
        this.onWarp(target.system, target.planetName, shipFacing, speed);
      }
      return;
    }
    // The exit frames: the velocity decelerates along the facing (HYPER_A per
    // step) until it is at or below the exit velocity, then it is set to the
    // exit velocity along the facing. The percentage counts down with it.
    this.hyperspace.count = Math.max(0, this.hyperspace.count - 1);
    const facing = directionUnit(this.state.facing);
    this.state.vx -= HYPERSPACE_ACCEL * facing.x;
    this.state.vy -= HYPERSPACE_ACCEL * facing.y;
    this.state.speed = Math.hypot(this.state.vx, this.state.vy);
    const alongFacing = this.state.vx * facing.x + this.state.vy * facing.y;
    if (alongFacing <= this.hyperspace.exitV) {
      this.state.vx = facing.x * this.hyperspace.exitV;
      this.state.vy = facing.y * this.hyperspace.exitV;
      this.state.speed = this.hyperspace.exitV;
      this.hyperspace = null;
    }
    this.state.x += this.state.vx;
    this.state.y += this.state.vy;
  }

  // --- the landing sequence (DoLandingLogic) ---------------------------------

  private beginLanding(): void {
    if (!this.targetPlanet || !this.physics || !this.shipInfo) return;
    const pos = this.planetSystemPosition(this.targetPlanet.planet);
    const total = Math.max(1, Math.round(1 / this.shipInfo.landingSpeed));
    this.landing = {
      target: this.targetPlanet,
      x: pos.x,
      y: pos.y,
      count: 0,
      total,
    };
    this.autopilot = null;
  }

  private stepLanding(): void {
    if (!this.landing) return;
    // The reference: while landing, the ship eases toward the planet center
    // (position = .97 × position + .03 × target) and the view zooms in by
    // landingSpeed per step; at zoom 0 the ship has landed. Bleed off speed
    // as it eases so an arrival that was not yet slow still settles.
    this.state.x = 0.97 * this.state.x + 0.03 * this.landing.x;
    this.state.y = 0.97 * this.state.y + 0.03 * this.landing.y;
    this.state.vx *= 0.85;
    this.state.vy *= 0.85;
    this.state.speed = Math.hypot(this.state.vx, this.state.vy);
    this.landing.count += 1;
    if (this.landing.count >= this.landing.total) {
      const target = this.landing.target;
      this.landing = null;
      if (!target.spec) return; // unreachable: landing targets carry a spec
      // The reference's landing sound (PlayerInfo::Land, PlayerInfo.cpp:1730).
      this.audio.play('landing');
      this.onLand(target.spec, this.system!);
    }
  }

  // The ship's visual scale during the landing zoom (1 = in flight).
  private landingScale(): number {
    if (!this.landing) return 1;
    const progress = this.landing.count / this.landing.total;
    return Math.max(0, 1 - progress);
  }

  // --- commands and the autopilot --------------------------------------------

  // The command for one step: manual keys, or the active autopilot. Any
  // manual maneuver key cancels the autopilot (the reference's
  // ShouldCancelAutopilot) — the target stays selected.
  private commandInput(): FlightInput {
    // Touch steering folds into the turn axis: holding the map turns the ship
    // toward the held point (a held keyboard turn key wins when both are set).
    let turn = this.input.turn;
    if (this.touchSteer && turn === 0) turn = this.touchTurnValue();
    const keyboard: FlightInput = {
      thrust: this.input.thrust,
      reverse: this.input.reverse,
      stop: this.input.stop,
      turn,
    };
    const manual = keyboard.thrust || keyboard.reverse || keyboard.turn !== 0;
    if (manual) {
      // Manual maneuver keys cancel the autopilot (the reference's
      // ShouldCancelAutopilot). The target stays selected — only the
      // autopilot disengages.
      this.autopilot = null;
      return keyboard;
    }
    if (!this.autopilot) return keyboard;

    if (this.autopilot === 'stop') {
      // The reference's Stop order runs until the ship is stopped.
      const result = stopCommand(this.state, this.physics!);
      if (result.done) {
        this.autopilot = null;
        return { ...NO_INPUT };
      }
      return result.input;
    }
    if (this.autopilot === 'land' && this.targetPlanet) {
      const target = this.targetPlanet;
      const pos = this.planetSystemPosition(target.planet);
      const radius = this.planetRadius(target.planet);
      // The reference's LAND autopilot: MoveToPlanet to the target, and the
      // landing engages the moment CanLand() is true.
      if (canLand(this.state, this.physics!, pos.x, pos.y, radius)) {
        this.beginLanding();
        return { ...NO_INPUT };
      }
      return flyTo(this.state, this.physics!, pos.x, pos.y, radius, 1.0).input;
    }
    if (this.autopilot === 'jump' && this.warpTarget) {
      const ctx = this.jumpContext(this.warpTarget.system.pos);
      const readiness = isReadyToJump(ctx);
      if (readiness.ready) {
        this.beginJump();
        return { ...NO_INPUT };
      }
      // Not ready — the reference's PrepareForHyperspace maneuvers.
      return prepareForHyperspace(ctx);
    }
    return { ...NO_INPUT };
  }

  // The jump context for the reference's IsReadyToJump / PrepareForHyperspace.
  private jumpContext(targetPosition: { x: number; y: number } | null): JumpContext {
    return {
      state: this.state,
      physics: this.physics!,
      hasHyperdrive: this.hasHyperdrive,
      jumpSpeed: this.jumpSpeed,
      scramThreshold: this.scramThreshold,
      systemPosition: this.system?.pos ?? { x: 0, y: 0 },
      targetPosition,
      departureDistance: this.system?.hyperDepartureDistance ?? 0,
    };
  }

  // The nearest landable planet to the ship, or null when the system has none.
  private nearestLandable(): LandableTarget | null {
    if (!this.scene || this.landable.length === 0) return null;
    let best: LandableTarget | null = null;
    let bestDist = Infinity;
    for (const candidate of this.landable) {
      const pos = this.planetSystemPosition(candidate.planet);
      const dist = Math.hypot(pos.x - this.state.x, pos.y - this.state.y);
      if (dist < bestDist) {
        bestDist = dist;
        best = candidate;
      }
    }
    return best;
  }

  // The LAND command: engage the landing autopilot on the targeted planet.
  private engageLand(): void {
    if (!this.physics || this.landing || this.hyperspace) return;
    if (!this.targetPlanet) {
      // A bare L with nothing targeted lands on the nearest planet instead of
      // only posting a hint.
      const nearest = this.nearestLandable();
      if (!nearest) {
        this.setStatusText('No planet to land on in this system.');
        return;
      }
      this.targetPlanet = nearest;
      this.refreshTargetMarker();
      this.refreshControls();
    }
    this.audio.play('soft');
    const pos = this.planetSystemPosition(this.targetPlanet.planet);
    const radius = this.planetRadius(this.targetPlanet.planet);
    const dist = Math.hypot(this.state.x - pos.x, this.state.y - pos.y);
    if (dist <= radius) {
      // Over the planet: the descent brakes and eases in — landing does not
      // require arriving already slow.
      this.beginLanding();
      return;
    }
    this.autopilot = 'land';
  }

  // The JUMP command: with a target, engage the jump autopilot (the
  // reference's PrepareForHyperspace + IsReadyToJump); without one, open the
  // destination picker. Failures post the reference's messages (AI.cpp:5081-5099)
  // with the FAILURE sound.
  private engageJump(): void {
    if (!this.physics || this.hyperspace) return;
    if (this.landing) {
      this.setStatusMessage('You cannot jump while landing.');
      this.audio.play('failure');
      return;
    }
    if (this.warpTarget) {
      if (!this.hasHyperdrive) {
        this.setStatusMessage('You do not have a hyperdrive installed.');
        this.audio.play('failure');
        return;
      }
      this.audio.play('soft');
      this.autopilot = 'jump';
      return;
    }
    // A plotted course on the star map: target the plan's back (AI.cpp:4487).
    if (this.player.hasTravelPlan()) {
      this.targetPlanHop(true);
      return;
    }
    // Nothing plotted: the facing-nearest neighbor, else the star map.
    void this.engageFacingNearestOrMap();
  }

  // The STOP command (Shift+S): the reference's Stop order runs until stopped.
  private engageStop(): void {
    if (!this.physics || this.landing || this.hyperspace) return;
    this.autopilot = 'stop';
  }

  private lastShipTransform = '';

  private refreshShipTransform(): void {
    if (!this.shipsGroup) return;
    const scale = this.landingScale();
    const transform = `translate(${this.state.x}, ${this.state.y}) rotate(${this.state.facing})`
      + (scale < 1 ? ` scale(${scale.toFixed(3)})` : '');
    if (transform === this.lastShipTransform) return;
    this.shipsGroup.setAttribute('transform', transform);
    this.lastShipTransform = transform;
  }

  // The marker shown where the ship is targeted.
  private refreshTargetMarker(): void {
    if (!this.worldGroup) return;
    if (this.targetMarker) {
      this.worldGroup.removeChild(this.targetMarker);
      this.targetMarker = null;
    }

    if (!this.targetPlanet) return;

    const marker = document.createElementNS(SVG_NS, 'g');
    marker.setAttribute('class', 'flight-target-marker');
    const pos = this.planetSystemPosition(this.targetPlanet.planet);
    const radius = this.planetRadius(this.targetPlanet.planet);
    const ring = document.createElementNS(SVG_NS, 'circle');
    ring.setAttribute('cx', String(pos.x));
    ring.setAttribute('cy', String(pos.y));
    ring.setAttribute('r', String(radius));
    ring.setAttribute('class', 'flight-target-ring flight-target-ring--landing');
    marker.appendChild(ring);

    this.worldGroup.appendChild(marker);
    this.targetMarker = marker;
  }

  private lastCameraTransform = '';

  private updateCamera(): void {
    if (!this.mapSvg || !this.worldGroup || !this.physics) return;
    // The camera follows the flagship (the reference's Camera tracks the
    // ship). On a system entry the reference snaps the camera to the flagship
    // (Engine::Place → Camera::SnapTo); the arrival motion then comes from
    // the ship decelerating from its jump speed while the camera tracks it —
    // the new system's planets and suns sweep past.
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
    this.updateAsteroidTransforms();
    this.updatePlanetTransforms();
    this.updateTrafficTransforms();
    if (this.speedText && this.physics) {
      const text = `${(this.state.speed * 60).toFixed(0)} u/s`;
      if (text !== this.lastSpeedText) {
        this.speedText.textContent = text;
        this.lastSpeedText = text;
      }
    }
    this.refreshStatus();
    this.refreshNav();
    this.refreshControls();
    this.updateWarpStreaks();
  }

  // The HUD navigation line — the reference's "navigation mode" +
  // "destination" strings (Engine.cpp:778-813): while jumping it reads
  // "Hyperspace: <destination system>"; over a targeted planet it reads
  // "Landing on:" / "Can land on:" / "Cannot land on:"; otherwise
  // "Navigation: no destination".
  private refreshNav(): void {
    if (!this.navText) return;
    const isJumping = !!this.hyperspace || this.autopilot === 'jump';
    let mode: string;
    let dest: string;
    if (!isJumping && this.targetPlanet && this.physics) {
      const pos = this.planetSystemPosition(this.targetPlanet.planet);
      const radius = this.planetRadius(this.targetPlanet.planet);
      mode = this.autopilot === 'land'
        ? 'Landing on:'
        : (canLand(this.state, this.physics, pos.x, pos.y, radius) ? 'Can land on:' : 'Cannot land on:');
      dest = this.targetPlanet.planet.name ?? '';
    } else if (this.warpTarget) {
      mode = 'Hyperspace:';
      dest = this.warpTarget.system.name;
    } else {
      mode = 'Navigation:';
      dest = 'no destination';
    }
    const text = `${mode} ${dest}`;
    if (text === this.lastNavText) return;
    this.navText.textContent = text;
    this.lastNavText = text;
  }

  private refreshStatus(): void {
    if (!this.statusText) return;
    let text: string;
    if (this.hyperspace) {
      text = this.hyperspace.phase === 'entering' ? 'entering hyperspace…' : 'exiting hyperspace…';
    } else if (this.landing) {
      text = 'landing…';
    } else if (this.autopilot === 'stop') {
      text = 'stopping…';
    } else if (this.autopilot === 'land' && this.targetPlanet) {
      text = `flying to ${this.targetPlanet.planet.name}`;
    } else if (this.autopilot === 'jump' && this.warpTarget) {
      const readiness = isReadyToJump(this.jumpContext(this.warpTarget.system.pos));
      text = readiness.ready ? 'jumping…' : `jump: ${readiness.reason}`;
    } else if (this.state.speed < 0.001) {
      text = 'stopped';
    } else {
      text = 'coasting';
    }
    this.setStatusText(text);
  }

  private setStatusText(text: string): void {
    if (!this.statusText || text === this.lastStatusText) return;
    this.statusText.textContent = text;
    this.statusText.className = 'flight-status';
    if (text === 'stopped') this.statusText.classList.add('is-loading');
    this.lastStatusText = text;
  }

  // The transient message line: shows a reference message for a few seconds
  // (the reference's Messages::Add log lines), then clears itself.
  private setStatusMessage(text: string): void {
    if (!this.messageText) return;
    this.messageText.textContent = text;
    if (this.messageTimer !== null) window.clearTimeout(this.messageTimer);
    this.messageTimer = window.setTimeout(() => {
      this.messageTimer = null;
      if (this.messageText) this.messageText.textContent = '';
    }, 4000);
  }

  private refreshControls(): void {
    if (!this.physics || !this.system) return;

    if (this.warpButton) {
      let title: string;
      let disabled = false;
      if (!this.hasHyperdrive) {
        title = 'No hyperdrive installed';
        disabled = true;
      } else if (!this.warpTarget) {
        title = 'Plot a course on the star map (M)';
      } else {
        const readiness = isReadyToJump(this.jumpContext(this.warpTarget.system.pos));
        title = readiness.ready
          ? `Jump to ${this.warpTarget.system.name}`
          : readiness.reason;
      }
      if (disabled !== this.lastWarpDisabled || title !== this.lastWarpTitle) {
        this.warpButton.disabled = disabled;
        this.warpButton.title = title;
        this.lastWarpDisabled = disabled;
        this.lastWarpTitle = title;
      }
    }

    if (this.landButton) {
      let ready = false;
      let hint = '';
      if (this.targetPlanet) {
        const pos = this.planetSystemPosition(this.targetPlanet.planet);
        const radius = this.planetRadius(this.targetPlanet.planet);
        ready = canLand(this.state, this.physics, pos.x, pos.y, radius);
        const dist = Math.hypot(this.state.x - pos.x, this.state.y - pos.y);
        if (!ready) {
          if (dist > radius) hint = 'Not over the planet';
          else hint = 'Too fast — slow to land';
        }
      } else {
        hint = 'Click a planet to target it';
      }
      // The button commands the LAND autopilot, which flies to the planet and
      // lands when it can — so it is enabled whenever a planet is targeted,
      // not only when already close and slow. Gating it on canLand made it
      // dead from any distance (and on touch there is no L key at all).
      const engageable = !!this.targetPlanet && !this.landing && !this.hyperspace;
      const title = this.targetPlanet
        ? (ready ? 'Land' : hint || 'Land')
        : 'Pick a planet to land on';
      if (engageable !== this.lastLandDisabled || title !== this.lastLandTitle) {
        this.landButton.disabled = !engageable;
        this.landButton.title = title;
        this.lastLandDisabled = engageable;
        this.lastLandTitle = title;
      }
    }
  }

  // --- the star map (the reference's MapPanel) ─────────────────────────────

  // Open the star map over the flight view — the reference pushes
  // MapDetailPanel over the space view, which keeps simulating underneath.
  private openMap(): void {
    if (this.mapOpen || !this.system) return;
    this.mapOpen = true;
    this.audio.play('normal');
    loadUniverse((m) => console.warn(m)).then((universe) => {
      if (this.destroyed) return;
      this.mapScreen = new MapScreen({
        audio: this.audio,
        player: this.player,
        universe,
        onPlot: (name) => this.plotRoute(name),
        checkDrive: () => this.checkDrive(),
        onClose: () => this.closeMap(),
      });
      this.mapScreen.setJumpingTo(this.isJumpingTarget());
      this.element.appendChild(this.mapScreen.element);
      this.mapScreen.mount();
    });
  }

  private closeMap(): void {
    if (!this.mapOpen) return;
    this.mapOpen = false;
    this.mapScreen?.unmount();
    this.mapScreen = null;
  }

  // The system the flagship is jumping to right now — the map's blue
  // jump-in-progress segment (MapPanel.cpp:1457).
  private isJumpingTarget(): string | null {
    if (!this.warpTarget) return null;
    if (!this.hyperspace && this.autopilot !== 'jump') return null;
    return this.warpTarget.system.name;
  }

  // Target a system with the jump autopilot. With `announce`, post the
  // reference's engage message (AI.cpp:4934).
  private setWarpTarget(system: System, planetName: string | null, announce: boolean): void {
    this.warpTarget = { system, planetName };
    if (!this.hasHyperdrive) {
      this.setStatusMessage('You do not have a hyperdrive installed.');
      this.audio.play('failure');
      return;
    }
    this.autopilot = 'jump';
    if (announce) this.setStatusMessage(`Engaging autopilot to jump to the ${system.name} system.`);
  }

  // Target the plan's back hop — the reference's AI.cpp:4487: the flagship's
  // target is always the travel plan's back, which is what chains multi-jump
  // courses through arrivals.
  private targetPlanHop(announce: boolean): void {
    const next = this.player.travelPlanNext();
    if (!next) return;
    loadSystem(next, (m) => console.warn(m)).then((system) => {
      if (this.destroyed) return;
      this.setWarpTarget(system, null, announce);
    }).catch((err) => console.warn('flight: plan hop failed to load', err));
  }

  // The jump command with no target and no course: the reference's fallback is
  // the link neighbor most aligned with the ship's facing (AI.cpp:4889-4911);
  // with none, open the star map to plot a course.
  private async engageFacingNearestOrMap(): Promise<void> {
    if (this.destroyed) return;
    let universe: Map<string, UniverseEntry> | null = null;
    try {
      universe = await loadUniverse((m) => console.warn(m));
    } catch {
      universe = null;
    }
    if (this.destroyed) return;
    const name = universe ? this.nearestFacingNeighborName(universe) : null;
    if (name) {
      try {
        const system = await loadSystem(name, (m) => console.warn(m));
        if (this.destroyed) return;
        this.setWarpTarget(system, null, true);
      } catch (err) {
        console.warn('flight: facing-nearest neighbor failed to load', err);
      }
      return;
    }
    this.openMap();
  }

  // The seen link neighbor whose direction from here best matches the facing
  // (max facing·direction, the reference's dot product over Links()).
  private nearestFacingNeighborName(universe: Map<string, UniverseEntry>): string | null {
    if (!this.system) return null;
    const here = universe.get(this.system.name);
    if (!here) return null;
    const facing = directionUnit(this.state.facing);
    let best: string | null = null;
    let bestDot = -Infinity;
    for (const link of here.links) {
      if (!this.player.hasSeen(link)) continue;
      const entry = universe.get(link);
      if (!entry) continue;
      const dx = entry.pos.x - here.pos.x;
      const dy = entry.pos.y - here.pos.y;
      const len = Math.hypot(dx, dy);
      if (len <= 0) continue;
      const dot = (dx / len) * facing.x + (dy / len) * facing.y;
      if (dot > bestDot) {
        bestDot = dot;
        best = link;
      }
    }
    return best;
  }

  // --- input + lifecycle ───────────────────────────────────────────────────

  // --- touch steering (phone) ------------------------------------------------
  // Press-and-hold the map (off a planet) to turn the ship toward the held
  // point; release to stop. The phone's substitute for the A/D turn keys,
  // which have no touch equivalent.
  private touchSteer: { x: number; y: number } | null = null;
  private steerRect: { left: number; top: number; width: number; height: number } | null = null;

  private handleSteerDown(event: PointerEvent): void {
    if (!this.system || !this.physics || !this.mapSvg) return;
    if (this.hyperspace || this.landing || this.mapOpen) return;
    const target = event.target as Element;
    // A tap on a planet targets it (the click handler) — don't steer on it.
    if (target.getAttribute && target.getAttribute('data-planet-name')) return;
    // A tap on a ship targets it — don't steer on it.
    if (target.getAttribute && target.getAttribute('data-ship')) return;
    const rect = this.mapSvg.getBoundingClientRect();
    this.steerRect = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
    this.touchSteer = { x: event.clientX, y: event.clientY };
    try {
      this.mapSvg.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is best-effort.
    }
  }

  private handleSteerMove(event: PointerEvent): void {
    if (!this.touchSteer) return;
    this.touchSteer = { x: event.clientX, y: event.clientY };
  }

  private endSteer(): void {
    this.touchSteer = null;
    this.steerRect = null;
  }

  // The turn axis toward the held point: the angle from the ship to the held
  // world point, eased to zero as the ship aligns, so a hold settles at the
  // target heading instead of spinning past it.
  private touchTurnValue(): number {
    if (!this.touchSteer || !this.steerRect || !this.physics) return 0;
    const { left, top, width, height } = this.steerRect;
    const zoom = this.zoom();
    const wx = (this.touchSteer.x - left - width / 2) / zoom + this.state.x;
    const wy = (this.touchSteer.y - top - height / 2) / zoom + this.state.y;
    const dx = wx - this.state.x;
    const dy = wy - this.state.y;
    if (Math.hypot(dx, dy) < 1) return 0;
    const targetDeg = (180 / Math.PI) * Math.atan2(dx, -dy);
    let diff = (targetDeg - this.state.facing) % 360;
    if (diff > 180) diff -= 360;
    if (diff < -180) diff += 360;
    return Math.max(-1, Math.min(1, diff / 45));
  }

  private handleClick(event: MouseEvent): void {
    // Ignore clicks until the scene is loaded.
    if (!this.system || !this.physics) return;
    if (this.hyperspace || this.landing) return;
    const target = event.target as Element;
    const planetName = target.getAttribute('data-planet-name');
    if (!planetName) return;
    const planet = this.landable.find(l => l.planet.name === planetName);
    if (!planet) return;
    if (this.targetPlanet && this.targetPlanet.planet.name === planetName) {
      // Clicking the already-targeted planet — the reference issues the LAND
      // command (Engine.cpp: the click on the current target stellar), which
      // engages the landing autopilot.
      this.engageLand();
      return;
    }
    // Clicking another planet targets it (the reference's orbit-view click:
    // SetTargetStellar + the TARGET sound).
    this.audio.play('soft');
    this.targetPlanet = planet;
    this.refreshTargetMarker();
    this.refreshControls();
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
  }

  handleKey(event: KeyboardEvent): boolean {
    const canonical = event.key.length === 1 ? event.key.toLowerCase() : event.key;

    // The star map takes the keyboard while it is open (the reference's map
    // panel is non-interruptible): 'm' / Escape / 'd' close it, +/- zoom.
    if (this.mapOpen) {
      return this.mapScreen ? this.mapScreen.handleKey(event) : true;
    }
    if (canonical === 'm') {
      this.openMap();
      return true;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      this.audio.play('normal');
      this.onAbort();
      return true;
    }
    // Shift+S / Shift+Down — the reference's STOP command (shift+BACK): the
    // Stop order runs until the ship is stopped.
    if (event.shiftKey && (canonical === 's' || canonical === 'ArrowDown')) {
      event.preventDefault();
      this.engageStop();
      return true;
    }
    // The reference's jump key is 'j' (keys.txt "Initiate hyperspace jump");
    // Space and R stay as alternates.
    if (event.key === ' ' || canonical === 'j' || event.key === 'r' || event.key === 'R') {
      event.preventDefault();
      this.engageJump();
      return true;
    }
    if (canonical === 'l') {
      event.preventDefault();
      this.engageLand();
      return true;
    }
    // T — target the nearest ship; H — hail the targeted ship.
    if (canonical === 't') {
      event.preventDefault();
      this.targetNearestShip();
      return true;
    }
    if (canonical === 'h') {
      event.preventDefault();
      this.hailTarget();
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
    // Control keys — hold-to-drive. Any of these cancels the autopilot
    // (commandInput), exactly like the reference's maneuver keys.
    const controlKeys = ['w', 'ArrowUp', 's', 'ArrowDown', 'a', 'ArrowLeft', 'd', 'ArrowRight'];
    if (controlKeys.includes(canonical) && !event.shiftKey) {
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
    if (this.messageTimer !== null) window.clearTimeout(this.messageTimer);
    this.element.classList.remove('is-visible');
  }
}