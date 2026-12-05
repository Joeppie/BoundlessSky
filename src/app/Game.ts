// The composition root — wires loading, screens and the game state machine
// together.
//
// The milestone flow — the reference's (StartConditionsPanel.cpp:255-277,
// PlanetPanel.cpp:186-198):
//   loading → menu → NEW PILOT → scenario picker → intro conversation
//     → planet menu (the player lands there; the panel pops over the space
//       view) → the shipyard opens on top when the pilot owns no ship → buy
//       (silent; the shipyard stays open) → Leave → planet menu, where the
//       intro mission conversation is offered → Depart → flight view

import { Background } from '../render/Background';
import { Audio } from '../audio/Audio';
import { LoadingScreen } from '../ui/LoadingScreen';
import { MenuScreen } from '../ui/MenuScreen';
import { StartConditionsScreen } from '../ui/StartConditionsScreen';
import { ConversationScreen } from '../ui/ConversationScreen';
import { ShipyardScreen } from '../ui/ShipyardScreen';
import { PlanetMenuScreen } from '../ui/PlanetMenuScreen';
import { FlightScreen, type LandableTarget } from '../ui/FlightScreen';
import { CornerHud } from '../ui/CornerHud';
import { PlayerInfoScreen } from '../ui/PlayerInfoScreen';
import { OutfitterScreen } from '../ui/OutfitterScreen';
import { CheatMenuScreen } from '../ui/CheatMenuScreen';
import { loadGameData, type LoadedGameData } from '../data/GameData';
import { loadShipyards } from '../data/ShipyardData';
import { loadPlanet } from '../data/PlanetData';
import { loadSystem } from '../data/SystemData';
import { loadUniverse, planRoute, type UniverseEntry } from '../data/UniverseData';
import { NEIGHBOR_DISTANCE } from '../game/System';
import { loadStarMasses } from '../data/StarsData';
import { loadMinables } from '../data/MinablesData';
import { buildScene } from '../game/SystemScene';
import { computeShipInfo, resolveOwnedOutfits, type ShipInfo } from '../game/ShipInfo';
import { makeShipPhysics } from '../game/FlightSim';
import type { Planet } from '../game/Planet';
import type { SystemPlanet } from '../game/System';
import { loadOutfitterStock, loadOutfitCatalog } from '../data/OutfitterData';
import { loadShipCatalog } from '../data/FleetData';
import { loadGovernments } from '../data/GovernmentData';
import type { GovernmentInfo } from '../data/GovernmentData';
import { Politics } from '../game/Politics';
import { loadIntroMission, INTRO_MISSION_NAME } from '../data/MissionData';
import { PlayerInfo, type OwnedShip } from '../game/PlayerInfo';
import { PilotProfile, DEFAULT_GAMERULES } from '../game/PilotProfile';
import {
  writeSave, readSave, applySaveBlob, loadShipModels,
  type SaveScene,
} from '../game/SaveLoad';
import type { StartConditions } from '../game/StartConditions';
import type { Mission } from '../game/Mission';
import type { Ship } from '../game/Ship';
import { playEnter, playExit } from '../ui/Panel';
import { replace } from '../util/Format';

interface Screen {
  element: HTMLElement;
  mount: () => void;
  unmount: () => void;
  handleKey: (event: KeyboardEvent) => boolean;
  // Set by screens that render their own full-screen view (the flight map):
  // the WebGL backdrop pauses during those so it does not render underneath.
  pausesBackground?: boolean;
}

export class Game {
  private app: HTMLElement;
  private background: Background | null = null;
  private audio: Audio;
  private screen: Screen | null = null;
  // The current flight view, for the swarm/performance hooks; stale between
  // flights (the spawner guards on the view's own destroyed flag).
  private flightView: FlightScreen | null = null;
  private data: LoadedGameData | null = null;
  private player = new PlayerInfo();
  private starting = false;
  private cornerHud: CornerHud;
  // The player's politics — lazily loaded (governments.txt) and memoized; the
  // service gate and the cheats menu share the one instance.
  private politicsPromise: Promise<Politics> | null = null;
  // The cheats menu (F2 — a testing tool, docs/LIMITS.md): created on first
  // open, lives on the body beside the corner HUD, never replaces a screen.
  private cheatMenu: CheatMenuScreen | null = null;
  // Where the player was — the menu's Save writes this into the blob and Load
  // resumes the game there (the reference resumes the saved game in the state
  // it was saved in). Updated at the two places the player can be: the planet
  // menu and the flight view.
  private resumeScene: SaveScene = 'planet';

  constructor(appElement: HTMLElement) {
    this.app = appElement;
    this.audio = new Audio();
    this.cornerHud = new CornerHud();
  }

  // --- lifecycle ───────────────────────────────────────────────────────────

  async start(): Promise<void> {
    this.background = new Background();
    const backdrop = document.getElementById('backdrop');
    if (backdrop) {
      this.background.start(backdrop);
    }
    document.body.appendChild(this.cornerHud.element);
    this.refreshHud();

    const audio = this.audio;
    const loading = new LoadingScreen(audio, () => {
      this.showScreen(this.menuScreen());
    });
    this.showScreen(loading);
  }

  private startNewPilot(): void {
    if (this.starting) return;
    this.starting = true;
    this.ensureData().then(data => {
      this.showScreen(new StartConditionsScreen(
        this.audio,
        data,
        (start) => this.startConversation(start),
        () => {
          this.starting = false;
          this.showScreen(this.menuScreen());
        },
      ));
    });
  }

  private ensureData(): Promise<LoadedGameData> {
    if (this.data) return Promise.resolve(this.data);
    return loadGameData(() => {}).then(data => {
      this.data = data;
      return data;
    });
  }

  private startConversation(start: StartConditions): void {
    const pilot = new PilotProfile(DEFAULT_GAMERULES);
    pilot.new(DEFAULT_GAMERULES);
    this.player.new(start, pilot);
    // The reference advances the date when the game places the player
    // (Engine::Place → EnterSystem → AdvanceDate) — the first day of the
    // pilot's life.
    this.player.advanceDate();
    const data = this.data!;
    const conversation = start.conversationNode
      ?? data.conversationsByName.get(start.getConversationByName() ?? '');

    this.showScreen(new ConversationScreen(
      this.audio,
      this.player,
      {
        mode: 'start',
        conversationNode: conversation ?? null,
        onDone: () => {
          this.starting = false;
          // The reference: MainPanel opens and the planet panel pops up over
          // it; with no ships the shipyard opens on top
          // (StartConditionsPanel::OnConversationEnd). PlayerInfo::New →
          // SetSystem → Visit charts the start system and its neighborhood.
          void this.visitCurrentSystem();
          this.enterPlanetMenu();
          if (!this.player.ships.length) this.openShipyardOverPlanet();
        },
      },
    ));
  }

  private continuePilot(): void {
    if (!this.player.isLoaded()) return;
    void this.visitCurrentSystem();
    this.enterPlanetMenu();
    if (!this.player.ships.length) this.openShipyardOverPlanet();
  }

  // The shipyard over the planet menu for a pilot with no ships — the
  // reference pushes the ShipyardPanel on top of the planet panel at game
  // start (StartConditionsPanel.cpp:266-273). It opens through the same
  // service gate as every other shipyard opening.
  private openShipyardOverPlanet(): void {
    loadPlanet(this.player.planetName || 'New Boston', this.player.conditions, (m) => console.warn(m))
      .then((planet) => {
        if (!this.player.isLoaded()) return;
        void this.openShipyard(planet);
      })
      .catch((err) => console.warn('shipyard stock failed to load', err));
  }

  // The player is on a planet: the planet menu opens (the reference auto-pops
  // the PlanetPanel when the player lands), and the planet panel's step offers
  // any offerable mission's conversation (PlanetPanel.cpp:186-198).
  private enterPlanetMenu(): void {
    this.resumeScene = 'planet';
    this.showScreen(this.planetMenuScreen());
    this.maybeOfferIntroMission();
  }

  private planetMenuScreen(): PlanetMenuScreen {
    return new PlanetMenuScreen({
      audio: this.audio,
      player: this.player,
      loadPlanet: () => loadPlanet(
        this.player.planetName || 'New Boston',
        this.player.conditions,
        (m) => console.warn(m),
      ),
      // The shops open through the reference's service gate
      // (Politics::CanUseServices — docs/LIMITS.md): a planet whose government
      // does not allow the player's reputation to use its services opens the
      // shop on a labeled refusal status instead of the stock.
      onShipyard: (planet) => { void this.openShipyard(planet); },
      onOutfitter: (planet) => { void this.openOutfitter(planet); },
      onPlayerInfo: () => this.showScreen(this.playerInfoScreen()),
      // Depart launches from the planet — the reference's TakeOff plays
      // sounds/takeoff.wav (PlayerInfo.cpp:1889) and pops the panel back to
      // the space view.
      onDepart: () => {
        this.audio.play('takeoff');
        this.showScreen(this.flightScreen());
      },
    });
  }

  // --- purchase / service availability ---------------------------------------

  // The player's politics — the reference's GameData politics (the player's
  // government and every reputation seeded from governments.txt,
  // GameData.cpp:193 area). Loaded lazily and memoized; a failed attempt does
  // not poison later ones.
  private ensurePolitics(): Promise<Politics> {
    if (!this.politicsPromise) {
      const promise = loadGovernments((m) => console.warn(m))
        .then(governments => new Politics(governments));
      promise.catch(() => { if (this.politicsPromise === promise) this.politicsPromise = null; });
      this.politicsPromise = promise;
    }
    return this.politicsPromise;
  }

  private ensureGovernments(): Promise<Map<string, GovernmentInfo>> {
    // loadGovernments is itself memoized — the same map the politics seeds
    // from, so a reputation cheat's seed write lands in the one source.
    return loadGovernments((m) => console.warn(m));
  }

  // The planet's government: its own override, else its system's (the
  // reference's Planet::GetGovernment, Planet.cpp:632-635).
  private async planetGovernment(planet: Planet): Promise<string> {
    if (planet.government) return planet.government;
    try {
      const universe = await loadUniverse((m) => console.warn(m));
      return universe.get(this.player.systemName)?.government ?? '';
    } catch {
      return '';
    }
  }

  // The reference's service gate (PlanetPanel.cpp:212-235, 305-316): the
  // shipyard and outfitter are available only when the player's reputation
  // with the planet's government meets the planet's required reputation
  // (Politics::CanUseServices, Politics.cpp:205-217 — bribery and domination
  // not modeled, docs/LIMITS.md). The reference hides the buttons when the
  // check fails and shows no message; this UI has no dialog for it, so the
  // shop opens on a labeled status line instead (docs/LIMITS.md). Returns the
  // status text, or null when the services are available. A data failure fails
  // open — a fetch problem must not lock the player out of a shop.
  private async serviceAccessDenied(planet: Planet): Promise<string | null> {
    try {
      const politics = await this.ensurePolitics();
      const government = await this.planetGovernment(planet);
      if (politics.canUseServices(government, planet.requiredReputation)) return null;
      const rep = politics.reputation(government);
      const govName = government ? politics.displayName(government) : 'the local government';
      return `The ${govName} does not allow you to use this planet's services. `
        + `You need a reputation of ${planet.requiredReputation} or better with them; yours is ${rep}.`;
    } catch (err) {
      console.warn('service access check failed — opening the shop', err);
      return null;
    }
  }

  private async openShipyard(planet: Planet): Promise<void> {
    const denied = await this.serviceAccessDenied(planet);
    this.showScreen(this.shipyardScreen(planet, denied));
  }

  private async openOutfitter(planet: Planet): Promise<void> {
    const denied = await this.serviceAccessDenied(planet);
    this.showScreen(this.outfitterScreen(planet, denied));
  }

  // The flight view — the system the player is in, with the reference's
  // movement model (FlightSim) and the reference's placement of the system
  // (SystemScene). Depart launches the ship from the planet (the reference's
  // Engine::Place takeoff); landing and warp follow the reference's command
  // model (target stellar + LAND / target system + JUMP).
  private flightScreen(
    launchedFromPlanet = true,
    arrival?: { facingDeg: number; targetPlanetName: string | null; speed: number } | null,
  ): FlightScreen {
    this.resumeScene = 'space';
    const screen = new FlightScreen({
      audio: this.audio,
      player: this.player,
      systemName: this.player.systemName || 'Rutilicus',
      planetName: this.player.planetName || 'New Boston',
      launchedFromPlanet,
      arrival: arrival ?? null,
      loadFlight: () => this.loadFlightScene(),
      plotRoute: (name) => this.plotRoute(name),
      checkDrive: () => this.hasDrive(),
      onLand: (spec, system) => {
        this.player.systemName = system.name;
        this.player.planetName = spec.name;
        this.enterPlanetMenu();
      },
      onWarp: (system, planetName, facingDeg, speed) => {
        // The reference advances the date on every system entry
        // (Engine::EnterSystem → AdvanceDate) — the arrival re-places the
        // planets on the new date.
        this.player.advanceDate();
        this.player.systemName = system.name;
        this.player.planetName = planetName ?? '';
        // The reference's Engine.cpp:594-596: entering the system that is the
        // travel plan's back pops it (and visits it); the plan is then dropped
        // when the next hop is no longer seen (Engine.cpp:598-627).
        if (this.player.travelPlanNext() === system.name) this.player.popTravel();
        void this.visitCurrentSystem().then(() => {
          const next = this.player.travelPlanNext();
          if (next && !this.player.hasSeen(next)) this.player.clearTravelPlan();
        });
        // The arrival view spawns the ship where the reference's
        // DoHyperspaceLogic exits it: HYPERSPACE_EXIT_DISTANCE from the
        // target planet, decelerating from the jump's speed to the exit
        // velocity, facing the jump's heading.
        this.showScreen(this.flightScreen(false, {
          facingDeg,
          targetPlanetName: planetName,
          speed,
        }));
      },
      onAbort: () => this.enterPlanetMenu(),
      onMenu: () => this.showScreen(this.menuScreen()),
    });
    this.flightView = screen;
    return screen;
  }

  // The test swarm and performance hooks (scripts/perf-swarm.mjs, e2e): the
  // current flight view's swarm spawner and stats window.
  spawnSwarm(count: number, government: string, armedOnly = true): boolean {
    if (!this.flightView) return false;
    return this.flightView.spawnSwarm(count, government, armedOnly) > 0;
  }

  debugStats(): ReturnType<import('../ui/FlightScreen').FlightScreen['debugStats']> | null {
    return this.flightView?.debugStats() ?? null;
  }

  setPerfTiming(on: boolean): void {
    this.flightView?.setPerfTiming(on);
  }

  private async loadFlightScene(): Promise<import('../ui/FlightScreen').FlightScene> {
    const systemName = this.player.systemName || 'Rutilicus';
    const planetName = this.player.planetName || 'New Boston';
    // Minables first — the system parse needs the minable sprite resolver.
    const minables = await loadMinables((m) => console.warn(m));
    const system = await loadSystem(systemName, (m) => console.warn(m), (name) => minables.get(name)?.sprite ?? null);
    // The spawn planet. A star-map course arrives without a picked destination
    // planet, and some systems have no named planets at all — so the spawn
    // falls back: the picked planet, else the first named one, else the first
    // planet of any kind, else a synthetic object at the system center. The
    // reference exits hyperspace at the target planet, else the first planet
    // with services, else the system center (Ship.cpp DoHyperspaceLogic);
    // services are not modeled.
    const named = system.planets.filter(p => p.name);
    const spawnSystemPlanet: SystemPlanet = system.planets.find(p => p.name === planetName)
      ?? named[0]
      ?? system.planets[0]
      ?? { name: null, sprite: '', distance: 0, offset: 0, period: 0, moons: [] };
    // The reference places every object on the player's date (SetDate):
    // planets by the (summed) star mass, moons by the parent mass, asteroids
    // seeded with the reference's velocity/spin dynamics.
    const starMasses = await loadStarMasses((m) => console.warn(m));
    const scene = buildScene(system, starMasses, this.player.date, 1337);
    // The spawn's spec loads for the chosen planet's name when it has one; a
    // scenery or synthetic spawn carries none (landing targets always do).
    let spec: Planet | null = null;
    if (spawnSystemPlanet.name) {
      try {
        spec = await loadPlanet(spawnSystemPlanet.name, this.player.conditions, (m) => console.warn(m));
      } catch {
        spec = null;
      }
    }
    const spawnPlanet: LandableTarget = { planet: spawnSystemPlanet, spec };

    // Every named planet in the system is landable (with its spec from the real file).
    const landable: LandableTarget[] = [];
    for (const planet of system.planets) {
      if (!planet.name) continue;
      try {
        const planetSpec = await loadPlanet(planet.name, this.player.conditions, (m) => console.warn(m));
        landable.push({ planet, spec: planetSpec });
      } catch {
        // A named world the real file can't define — not landable here.
      }
    }

    const flagship = this.player.flagship();
    if (!flagship) throw new Error('no flagship to fly');
    const catalog = await loadOutfitCatalog((m) => console.warn(m));
    // The flagship's own outfit list — bought outfits are installed on the
    // owned ship, not on the shared model (the reference's Ship::outfits).
    const installed = resolveOwnedOutfits(flagship.outfits, flagship.model.name, catalog, (m) => console.warn(m));
    const info = computeShipInfo(flagship.model, installed);
    // The physics model derives from the ship's aggregated attributes the way
    // the reference's ShipAttributeCache does (inertia reduction, drag
    // reduction, acceleration/turn multipliers included).
    const physics = makeShipPhysics(info.physics);
    // The jump gates — the reference's IsReadyToJump inputs: the installed
    // drive's "jump speed" and "scram drive" threshold. (Jump fuel cost is
    // not modeled — no fuel model; docs/LIMITS.md.)
    const drive = installed.find(i => (i.outfit.attributes['hyperdrive'] ?? 0) > 0);
    const hasHyperdrive = !!drive;
    const jumpSpeed = drive ? (drive.outfit.attributes['jump speed'] ?? 0) : 0;
    const scramThreshold = drive ? (drive.outfit.attributes['scram drive'] ?? 0) : 0;

    return {
      system,
      scene,
      spawnPlanet,
      landable,
      physics,
      shipInfo: info,
      hasHyperdrive,
      jumpSpeed,
      scramThreshold,
    };
  }

  // --- star map knowledge and routing --------------------------------------

  // The reference's PlayerInfo::Visit: mark the current system visited and
  // seen, plus everything within the neighbor distance seen (links included —
  // VisibleNeighbors). Called on game start and on every system entry.
  private async visitCurrentSystem(): Promise<void> {
    const name = this.player.systemName;
    if (!name) return;
    let universe: Map<string, UniverseEntry>;
    try {
      universe = await loadUniverse((m) => console.warn(m));
    } catch {
      return;
    }
    this.player.visitSystem(name);
    const here = universe.get(name);
    if (!here) return;
    for (const link of here.links) this.player.markSeen(link);
    for (const entry of universe.values()) {
      if (entry.name === name) continue;
      const dx = entry.pos.x - here.pos.x;
      const dy = entry.pos.y - here.pos.y;
      if (Math.hypot(dx, dy) <= NEIGHBOR_DISTANCE) this.player.markSeen(entry.name);
    }
  }

  // The reference's MapPanel::Select: a plain click on a reachable system
  // replaces the travel plan; a click on the current system clears it. Returns
  // the route-error string the map shows, or null when the course is plotted.
  async plotRoute(name: string): Promise<{ error: string | null }> {
    const from = this.player.systemName;
    if (name === from) {
      this.player.clearTravelPlan();
      return { error: null };
    }
    if (!this.player.flagship()) return { error: 'You do not have a flagship to jump with!' };
    let universe: Map<string, UniverseEntry>;
    try {
      universe = await loadUniverse((m) => console.warn(m));
    } catch {
      return { error: 'You have not yet mapped a route to this system.' };
    }
    if (!(await this.hasDrive())) return { error: 'You do not have a drive installed to be able to jump!' };
    const route = planRoute(universe, this.player.visitedSystems, this.player.seenSystems, from, name);
    if (!route) {
      return {
        error: this.player.canView(name)
          ? 'You have no available route to this system.'
          : 'You have not yet mapped a route to this system.',
      };
    }
    // The reference's plan order: front = the final destination, back = the
    // next hop (AI.cpp:4487) — and the plan excludes the current system
    // (distance.Plan returns the chain [target … first-step-from-center]).
    this.player.setTravelPlan(route.slice(1).reverse());
    return { error: null };
  }

  // Whether the flagship has any drive — the star map's route-error precedence
  // (MapPanel.cpp:733-746). The outfit catalog is memoized, so this is cheap.
  private async hasDrive(): Promise<boolean> {
    const flagship = this.player.flagship();
    if (!flagship) return false;
    const catalog = await loadOutfitCatalog((m) => console.warn(m));
    const installed = resolveOwnedOutfits(flagship.outfits, flagship.model.name, catalog, (m) => console.warn(m));
    return installed.some(i =>
      (i.outfit.attributes['hyperdrive'] ?? 0) > 0 || (i.outfit.attributes['jump drive'] ?? 0) > 0);
  }

  private outfitterScreen(planet: Planet, accessDenied: string | null = null): OutfitterScreen {
    return new OutfitterScreen({
      audio: this.audio,
      player: this.player,
      planet: planet,
      loadStock: () => loadOutfitterStock(planet.outfitters, (m) => console.warn(m)),
      loadCatalog: () => loadOutfitCatalog((m) => console.warn(m)),
      accessDenied: accessDenied,
      onPurchase: () => this.refreshHud(),
      onBack: () => this.showScreen(this.planetMenuScreen()),
    });
  }

  private playerInfoScreen(): PlayerInfoScreen {
    return new PlayerInfoScreen({
      audio: this.audio,
      player: this.player,
      loadCatalog: () => loadOutfitCatalog((m) => console.warn(m)),
      onDone: () => this.showScreen(this.planetMenuScreen()),
    });
  }

  private shipyardScreen(planet: Planet, accessDenied: string | null = null): ShipyardScreen {
    // The stock loads lazily; the screen renders it when the promise resolves.
    // Every call fetches fresh so the screen's Retry button re-runs a real load.
    // The outfitter stock rides along for the LicenseCost availability test
    // (ShopPanel.cpp:749-757): a required license is buyable only when its
    // "<name> License" outfit is in the planet's outfitters.
    return new ShipyardScreen({
      audio: this.audio,
      player: this.player,
      planet: planet,
      loadStock: () => loadShipyards(planet.shipyards, (m) => console.warn(m)),
      loadCatalog: () => loadOutfitCatalog((m) => console.warn(m)),
      loadOutfitterStock: () => loadOutfitterStock(planet.outfitters, (m) => console.warn(m)),
      accessDenied: accessDenied,
      onBuy: (model, givenName) => this.afterBuy(model, givenName),
      onFleetChanged: () => this.refreshHud(),
      onLeave: () => this.enterPlanetMenu(),
    });
  }

  // Shared buy handling: the reference's purchase is silent — the shipyard
  // stays open (its own state refreshes), and the intro conversation is
  // offered from the planet panel once the pilot owns a ship
  // (PlanetPanel.cpp:186-198). The corner HUD follows the fleet via
  // onFleetChanged.
  private afterBuy(_model: Ship, _givenName: string): void {}

  // Missions offered once per pilot — the reference's offered-condition
  // tracking, kept here so the planet menu's step offers each mission a single
  // time.
  private offeredIntroMissions = new Set<string>();

  // The reference's planet-panel step: offer any offerable mission's
  // conversation from the planet menu (PlanetPanel.cpp:186-198).
  private maybeOfferIntroMission(): void {
    const missionPromise = loadIntroMission(this.player.conditions, (m) => console.warn(m));
    missionPromise.then(({ conversationNode, mission }) => {
      if (this.offeredIntroMissions.has(mission.name)) return;
      if (!mission.isOfferable()) return;
      this.offeredIntroMissions.add(mission.name);
      this.showScreen(new ConversationScreen(
        this.audio,
        this.player,
        {
          mode: 'mission',
          mission,
          conversationNode: conversationNode ?? null,
          title: this.missionText(mission, mission.title),
          onDone: (endpoint) => this.finishMission(mission, endpoint),
        },
      ));
    }).catch(err => {
      console.warn('intro mission failed to load', err);
    });
  }

  // Substitute a mission's title/description with the same substitutions the
  // mission conversation uses (<planet>, <destination>, <origin>, <trade>,
  // <while>, plus the player's reserved keys).
  private missionText(mission: Mission, text: string): string {
    const subs = new Map<string, string>();
    subs.set('<first>', this.player.firstName);
    subs.set('<last>', this.player.lastName);
    subs.set('<planet>', mission.destination);
    subs.set('<destination>', mission.destination);
    subs.set('<origin>', mission.source);
    for (const [key, value] of mission.substitutions) subs.set(key, value);
    const flag = this.player.flagship();
    if (flag) {
      subs.set('<ship>', flag.givenName);
      subs.set('<model>', flag.model.name);
    }
    return replace(text, subs);
  }

  private finishMission(mission: Mission, endpoint: number): void {
    if (endpoint === -1 || endpoint === -4) {
      // Accept / launch: the reference applies the on-accept conditions + logs.
      this.player.acceptMission(mission);
    } else {
      // Decline / defer: the reference applies the decline conditions.
      this.player.declineMission(mission);
    }
    // The conversation pops and the player is back on the planet either way —
    // the planet menu, here. No splash: the player never left the planet.
    this.enterPlanetMenu();
  }

  private menuScreen(): MenuScreen {
    const menu = new MenuScreen(this.audio,
      () => this.startNewPilot(),
      () => this.continuePilot(),
      () => this.quit(),
      () => this.saveGame(),
      () => this.loadGame(),
    );
    menu.setPlayer(this.player.isLoaded() ? this.player : null);
    return menu;
  }

  // Save the running game into the single localStorage slot (the reference's
  // PlayerInfo::Save writes the same substance to a save file). Returns
  // whether the save landed — the menu reports a refusal (no pilot, storage
  // unavailable).
  private saveGame(): boolean {
    if (!this.player.isLoaded()) return false;
    return writeSave(this.player, this.resumeScene);
  }

  // Load the saved game: resolve the blob against the game data (the ship
  // models, the start scenario and the accepted missions — the reference's
  // PlayerInfo::Load reads the same nodes against GameData), apply it, and
  // resume the game at the saved system. Returns a status message on failure,
  // null when the game resumed (the menu is replaced either way).
  private async loadGame(): Promise<string | null> {
    const blob = readSave();
    if (!blob) return 'No saved game found.';

    let data: LoadedGameData;
    let shipModels: Map<string, Ship>;
    try {
      [data, shipModels] = await Promise.all([
        this.ensureData(),
        loadShipModels((m) => console.warn(m)),
      ]);
    } catch (err) {
      console.warn('save load: the game data failed to load', err);
      return 'The saved game could not be loaded — the game data failed to load.';
    }

    // The fleet, with the models resolved by name. A model the data no longer
    // defines drops its ship (the reference warns and skips it on load).
    const ships: OwnedShip[] = [];
    for (const entry of blob.ships) {
      const model = shipModels.get(entry.model);
      if (!model) {
        console.warn(`save load: ship model "${entry.model}" is not in ships.txt — dropped`);
        continue;
      }
      ships.push({
        model,
        givenName: entry.givenName,
        outfits: entry.outfits.map(o => ({ name: o.name, count: o.count, boughtDay: o.boughtDay })),
        boughtDay: entry.boughtDay,
      });
    }

    const start = data.starts.find(s => s.getIdentifier() === blob.startIdentifier) ?? null;
    applySaveBlob(this.player, blob, { ships, start });

    // The accepted missions re-parse against the restored conditions (the
    // reference's Load reads mission nodes the same way). A mission the data
    // no longer defines drops — its conditions still restored.
    for (const name of blob.missions) {
      if (name !== INTRO_MISSION_NAME) {
        console.warn(`save load: accepted mission "${name}" is not in the data — dropped`);
        continue;
      }
      try {
        const { mission } = await loadIntroMission(this.player.conditions, (m) => console.warn(m));
        if (!this.player.acceptedMissions.some(m => m.name === mission.name)) {
          this.player.acceptedMissions.push(mission);
        }
        // An accepted mission is not offered again when the planet menu opens.
        this.offeredIntroMissions.add(mission.name);
      } catch (err) {
        console.warn(`save load: mission "${name}" failed to load`, err);
      }
    }

    // Resume at the saved system: the flight view when the player was in
    // space with a ship to fly, else the planet menu (the reference places
    // the player in the saved system and pops the panel they left). A space
    // save without a flagship falls back to the planet menu — the flight view
    // has no ship to fly.
    if (blob.scene === 'space' && this.player.flagship()) {
      this.showScreen(this.flightScreen(false, null));
    } else {
      this.enterPlanetMenu();
    }
    return null;
  }

  private quit(): void {
    // No save/quit machinery for this milestone — the menu reloads the app.
    window.location.reload();
  }

  // --- shared helpers ──────────────────────────────────────────────────────

  private refreshHud(): void {
    this.cornerHud.setPlayer(this.player.isLoaded() ? this.player : null);
  }

  private showScreen(screen: Screen): void {
    const current = this.screen;
    this.screen = screen;
    // Pause the animated backdrop while a screen that covers the whole view
    // (the flight map) is active — it would render underneath pixels nobody
    // sees, at full cost. It resumes when that screen leaves.
    this.background?.setPaused(screen.pausesBackground === true);
    this.refreshHud();

    // Drop stale screens that were left mid-exit by a previous, even later
    // transition — fast chained screens would otherwise pile up in the DOM.
    for (const el of this.app.querySelectorAll('.screen.is-leaving')) el.remove();

    if (current) {
      current.unmount();
      playExit(current.element, () => {
        current.element.remove();
      });
    }

    this.app.appendChild(screen.element);
    screen.mount();
    playEnter(screen.element);
  }

  // --- global keyboard routing ─────────────────────────────────────────────

  // The cheats menu — a testing overlay (docs/LIMITS.md: a testing tool, not
  // reference behavior), toggled with F2 from any screen. F2 collides with no
  // screen's keys (FlightScreen: m/Escape/j/l/t/h/r/x/z/+/-/wasd/arrows;
  // MenuScreen: Enter/s/l/q; the planet menu: i/s/o/d/r; the shops:
  // b/s/arrows/Enter/Escape/L). The overlay lives on the body beside the
  // corner HUD, so the game keeps running behind it.
  private toggleCheatMenu(): void {
    if (!this.cheatMenu) {
      this.cheatMenu = new CheatMenuScreen({
        audio: this.audio,
        player: this.player,
        ensurePolitics: () => this.ensurePolitics(),
        ensureGovernments: () => this.ensureGovernments(),
        loadShips: () => loadShipCatalog((m) => console.warn(m)),
      });
      document.body.appendChild(this.cheatMenu.element);
    }
    if (this.cheatMenu.isOpen()) this.cheatMenu.close();
    else this.cheatMenu.open();
    this.audio.play('normal');
  }

  handleGlobalKey(event: KeyboardEvent): void {
    // The cheats menu takes the keyboard while it is open, over every screen:
    // no screen underneath hears a key typed into one of its fields.
    if (event.key === 'F2') {
      event.preventDefault();
      this.toggleCheatMenu();
      return;
    }
    if (this.cheatMenu?.isOpen() && this.cheatMenu.handleKey(event)) return;
    if (this.screen && this.screen.handleKey(event)) return;
  }
}
