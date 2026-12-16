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
import { SaveSlotsScreen } from '../ui/SaveSlotsScreen';
import { OptionsScreen } from '../ui/OptionsScreen';
import { loadGameData, type LoadedGameData } from '../data/GameData';
import { loadShipyards } from '../data/ShipyardData';
import { loadPlanet, loadPlanetSpecNames, loadPlanetFacts } from '../data/PlanetData';
import { loadSystem } from '../data/SystemData';
import { estimateTripJumps, loadUniverse, planRoute, type UniverseEntry } from '../data/UniverseData';
import type { LocationContext, PlanetFacts, SystemFacts } from '../game/LocationFilter';
import { NEIGHBOR_DISTANCE } from '../game/System';
import { loadStarMasses } from '../data/StarsData';
import { loadMinables } from '../data/MinablesData';
import { buildScene } from '../game/SystemScene';
import { computeShipInfo, resolveOwnedOutfits, type ShipInfo } from '../game/ShipInfo';
import { shipFlightCheck } from '../game/FlightCheck';
import { makeShipPhysics } from '../game/FlightSim';
import type { Planet } from '../game/Planet';
import type { SystemPlanet } from '../game/System';
import { loadOutfitterStock, loadOutfitCatalog } from '../data/OutfitterData';
import { loadShipCatalog } from '../data/FleetData';
import { loadGovernments } from '../data/GovernmentData';
import type { GovernmentInfo } from '../data/GovernmentData';
import { Politics } from '../game/Politics';
import { cheatMenuAllowed, type CheatResult } from '../game/Cheats';
import { buildEdenTestScenario, isEdenTestScenario } from '../game/Eden';
import { setDebugCheatsEnabled } from '../game/DebugCheats';
import { loadMissionPool, type MissionPool } from '../data/MissionData';
import { loadFlightCheckConversations } from '../data/FlightCheckData';
import { loadPhrases } from '../data/PhraseData';
import { type PhraseRegistry } from '../game/Phrase';
import {
  pickMissionOffer, buildOfferList, buildInFlightOfferList, pickInFlightOffer,
  PLANET_MENU_SURFACE, type OfferSurface,
} from '../game/MissionPool';
import { buildMissionMarkers, type MapMissionMarker } from '../game/MissionMap';
import { loadPlanetSystemIndex } from '../data/UniverseData';
import { loadCommodities } from '../data/CommoditiesData';
import { loadHarvestOutfits, type HarvestOutfit } from '../data/MinablesData';
import { Economy, type EconomySnapshot } from '../game/Economy';
import type { OutfitMassLookup } from '../game/CargoHold';
import { TradingScreen } from '../ui/TradingScreen';
import { CargoScreen } from '../ui/CargoScreen';
import { HiringScreen } from '../ui/HiringScreen';
import { SpaceportScreen } from '../ui/SpaceportScreen';
import { planetHasOutfitter } from '../game/Planet';
import { ConditionsStore } from '../game/ConditionsStore';
import { PlayerInfo, createShipHold, type MissionLandingEvent, type OwnedShip, type TimerMissionFire } from '../game/PlayerInfo';
import { PilotProfile, DEFAULT_GAMERULES } from '../game/PilotProfile';
import {
  allocateSlot, canAutoSave, deleteSlot, importSlot, listSlots, readSlot,
  slotFileName, writeSlot, recentSlotId, encodeSave, applySaveBlob,
  applyMissionState, loadShipModels, SLOT_LIMIT,
  type SaveScene,
} from '../game/SaveLoad';
import type { StartConditions } from '../game/StartConditions';
import type { Mission, MissionLocation } from '../game/Mission';
import type { DataNode } from '../data/DataNode';
import { Date as GameDate } from '../util/Date';
import type { Ship } from '../game/Ship';
import { playEnter, playExit } from '../ui/Panel';
import { DialogScreen } from '../ui/DialogScreen';
import { MapScreen } from '../ui/MapScreen';
import { MissionScreen } from '../ui/MissionScreen';
import { renderMissionText, resolveTimerFireDisplay, type TimerFireDisplay } from '../game/MissionText';
import { CreditString } from '../util/Format';

interface Screen {
  element: HTMLElement;
  mount: () => void;
  unmount: () => void;
  handleKey: (event: KeyboardEvent) => boolean;
  // Set by screens that render their own full-screen view (the flight map):
  // the WebGL backdrop pauses during those so it does not render underneath.
  pausesBackground?: boolean;
}

// One step of the landing's mission dialogs (runLandingMissions): an info
// dialog, a mission's on-complete conversation, or the completion feedback
// toast (owner ask 2026-12-06 — the line that makes a completion visible:
// the mission's name and the payment it carried).
type LandingStep =
  | { kind: 'dialog'; title: string; text: string | string[] }
  | { kind: 'conversation'; mission: Mission; conversationNode: DataNode }
  | { kind: 'toast'; lines: string[] };

// The completion feedback line — the mission's name and the payment the
// on-complete action carried (completeMission credits onComplete.paid() to
// the account, PlayerInfo.ts:1918; the note shows the same amount). The
// reference completes silently for a payment-only mission (RemoveMission just
// runs the actions, PlayerInfo.cpp:2857) and shows the conversation for a
// story mission; this line is the owner-requested feedback on top of both —
// plain, one line per completion. Exported for tests.
export function missionCompletionNote(title: string, payment: number): string {
  const base = `Mission complete: "${title}".`;
  if (payment > 0) return `${base} You received ${CreditString(payment)}.`;
  if (payment < 0) return `${base} You paid ${CreditString(-payment)}.`;
  return base;
}

// The quest-state debug hook's shapes (Game.questState): one entry per
// mission of the pool, its lifecycle state read from the conditions.
export interface QuestMissionState {
  name: string;
  title: string;
  state: 'done' | 'aborted' | 'failed' | 'active' | 'declined' | 'offered' | 'offerable' | 'blocked' | 'unofferable';
  source: string | null;
  destination: string;
  payment: number;
  deadline: string | null;
  invisible: boolean;
}

export interface QuestState {
  planet: string;
  credits: number;
  date: string | null;
  missions: QuestMissionState[];
}

export class Game {
  private app: HTMLElement;
  private background: Background | null = null;
  private audio: Audio;
  private screen: Screen | null = null;
  // The current flight view, for the swarm/performance hooks; stale between
  // flights (the spawner guards on the view's own destroyed flag).
  private flightView: FlightScreen | null = null;
  // Whether the game is in warp (issue #30 / SPEC-0026 REQ-0026.7): the
  // flight view reports its hyperspace sequence through onWarpStateChange —
  // true from the jump entry (and across the onWarp handover, which the
  // arrival view's exit phase carries on), false when the exit completes.
  // The save gate reads it to refuse a save in warp with a clear message; it
  // clears at the planet menu (landing / continue) and when a fresh flight
  // view is built. The flag deliberately survives the flight view's unmount
  // while the menu stands over an interrupted jump: the save is refused in
  // that limbo too, and the warp message is the honest reason.
  private inWarp = false;
  private data: LoadedGameData | null = null;
  private player = new PlayerInfo();
  private starting = false;
  private cornerHud: CornerHud;
  // The player's politics — lazily loaded (governments.txt) and memoized; the
  // service gate and the cheats menu share the one instance.
  private politicsPromise: Promise<Politics> | null = null;
  // The universe economy (the reference's GameData economy state — every
  // system's trade lines stepped once per date advance, Engine.cpp:1510-1511):
  // built from the commodity registry and the universe index, memoized; a
  // failed build yields null (the trading gate and the day step degrade to
  // no-ops, warned) and never poisons later attempts.
  private economy: Economy | null = null;
  private economyPromise: Promise<Economy | null> | null = null;
  // The phrase registry (the reference's GameData::Phrases()) — lazily
  // loaded from the measured phrase files (src/data/PhraseData.ts) and
  // memoized; every ${...} expansion and phrase draw reads it. Null until
  // it loads — then the expansions fall back to the reference's
  // unknown-phrase rules (bare name in text; hull name for a ship).
  private phrases: PhraseRegistry | null = null;
  private phrasesPromise: Promise<PhraseRegistry> | null = null;
  // The cheats menu (F2 — a testing tool, docs/LIMITS.md): created on first
  // open, lives on the body beside the corner HUD, never replaces a screen.
  private cheatMenu: CheatMenuScreen | null = null;
  // Where the player was — the menu's Save writes this into the blob and Load
  // resumes the game there (the reference resumes the saved game in the state
  // it was saved in). Updated at the two places the player can be: the planet
  // menu and the flight view.
  private resumeScene: SaveScene = 'planet';
  // The slot this game plays in (src/game/SaveLoad.ts) — bound when a pilot
  // starts (the new-pilot flow allocates one) and when a slot is loaded. The
  // takeoff auto-save, the mission `autosave` action and the menu's manual
  // Save all write here. Null when no slot is bound (a full registry refused
  // the new pilot; the menu says why).
  private currentSlot: string | null = null;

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
    // A new pilot plays in its own slot (the reference's pilot flow gives the
    // new pilot a named file — LoadPanel::WriteSnapshot copies the autosave
    // to the named file, LoadPanel.cpp:597). A full registry refuses the flow
    // up front, before the scenario picker — the menu says why.
    if (listSlots().length >= SLOT_LIMIT) {
      const menu = this.menuScreen();
      menu.noteStatus(this.slotsFullMessage());
      this.showScreen(menu);
      return;
    }
    this.starting = true;
    this.ensureData().then(async data => {
      // The Eden test scenario (SPEC-0046/0047) rides the picker as one more
      // unlocked scenario — clearly labelled a test. The file scenarios stay
      // untouched; the spread copy keeps the memoized LoadedGameData clean.
      // The outfit catalog (memoized) feeds the scenario's license grant:
      // every license in the catalog is set at start (SPEC-0047).
      const catalog = await loadOutfitCatalog((m) => console.warn(m));
      const starts = [...data.starts, buildEdenTestScenario(data.globalConditions, new ConditionsStore(), catalog)];
      this.showScreen(new StartConditionsScreen(
        this.audio,
        { ...data, starts },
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
      // The phrase registry loads alongside the game data, so it is ready
      // by the time the intro conversation and the planet menu run.
      void this.ensurePhrases();
      // The economy and the outfit-mass lookup load alongside too — the
      // first date advance steps the economy, and the hold's tonnage reads
      // the mass lookup.
      void this.ensureEconomy();
      void this.ensureOutfitMassLookup();
      return data;
    });
  }

  // The universe economy — the reference's GameData loads every system's
  // trade lines at startup (System.cpp:421-422); this build's universe
  // index carries them (src/data/UniverseData.ts) and the Economy builds
  // the per-system supply state from them. Memoized; a failed attempt does
  // not poison later ones.
  private async ensureEconomy(): Promise<Economy | null> {
    if (this.economy) return this.economy;
    if (!this.economyPromise) {
      const promise = (async () => {
        try {
          const [commodities, universe] = await Promise.all([
            loadCommodities((m) => console.warn(m)),
            loadUniverse((m) => console.warn(m)),
          ]);
          this.economy = new Economy(commodities, universe);
          return this.economy;
        } catch (err) {
          console.warn('the economy failed to load', err);
          return null;
        }
      })();
      // A failed attempt must not poison later ones.
      promise.then((economy) => { if (!economy) this.economyPromise = null; });
      this.economyPromise = promise;
    }
    return this.economyPromise;
  }

  // The fleet hold's mass lookup (PlayerInfo.outfitMassOf) and the owned
  // ships' attribute resolver (PlayerInfo.outfitAttributesOf): the harvest
  // outfits first for the mass (the minerals are not in the human catalog —
  // they are defined in harvesting.txt), then the catalog. The reference
  // reads Outfit::Mass off the stored outfit pointer (CargoHold.cpp:224-229)
  // and Ship::AddOutfit resolves the installed Outfit* against GameData
  // (Ship.cpp:4107-4140) — the attribute resolver serves the owned-ship
  // aggregate; the harvest minerals carry no attributes (MinablesData.ts's
  // HarvestOutfit is mass/cost only) and are never installed, so the
  // resolver reads the catalog alone.
  private async ensureOutfitMassLookup(): Promise<void> {
    try {
      const [catalog, harvest] = await Promise.all([
        loadOutfitCatalog((m) => console.warn(m)),
        loadHarvestOutfits((m) => console.warn(m)),
      ]);
      this.injectOutfitMassLookup(catalog, harvest);
    } catch (err) {
      console.warn('the outfit mass lookup failed to load', err);
    }
  }

  injectOutfitMassLookup(catalog: Map<string, { attributes: Record<string, number> }>, harvest: Map<string, HarvestOutfit>): void {
    const lookup: OutfitMassLookup = (name) =>
      harvest.get(name)?.mass ?? catalog.get(name)?.attributes['mass'] ?? 0;
    this.player.outfitMassOf = lookup;
    this.player.outfitAttributesOf = (name) => catalog.get(name)?.attributes;
  }

  // One day of the universe economy — the reference's Engine::EnterSystem
  // runs GameData::StepEconomy() right after GameData::SetDate(today)
  // (Engine.cpp:1510-1511); this build's date advance rides the same hook.
  // The reference's draws come from the global Random; this uses Math.random
  // (the economy is universe state, not the player's injected generator).
  private async stepEconomy(): Promise<void> {
    try {
      const economy = await this.ensureEconomy();
      economy?.step(Math.random);
    } catch (err) {
      console.warn('the economy step failed', err);
    }
  }

  // The phrase registry, loaded once (loadPhrases memoizes the fetches).
  // A failed load warns and yields null — the expansions then take the
  // reference's unknown-phrase fallbacks (Phrase.expandPhrases: the bare
  // name), never blocking a screen.
  private async ensurePhrases(): Promise<PhraseRegistry | null> {
    if (this.phrases) return this.phrases;
    if (!this.phrasesPromise) {
      const promise = loadPhrases((m) => console.warn(m)).then(registry => {
        this.phrases = registry;
        return registry;
      });
      // A failed attempt must not poison later ones.
      promise.catch(() => { if (this.phrasesPromise === promise) this.phrasesPromise = null; });
      this.phrasesPromise = promise;
    }
    try {
      return await this.phrasesPromise;
    } catch (err) {
      console.warn('phrase registry failed to load', err);
      return null;
    }
  }

  private startConversation(start: StartConditions): void {
    // The Eden test scenario turns the cheats flag on at start (SPEC-0046
    // REQ-0046.1 — the ask wants the wormhole and the debug options there
    // from the beginning). Every other scenario leaves the flag as it is.
    if (isEdenTestScenario(start)) setDebugCheatsEnabled(true);
    const pilot = new PilotProfile(DEFAULT_GAMERULES);
    pilot.new(DEFAULT_GAMERULES);
    this.player.new(start, pilot);
    // The reference advances the date when the game places the player
    // (Engine::Place → EnterSystem → AdvanceDate) — but EnterSystem's first
    // act is the flagship gate (Engine.cpp:1472-1478: `if(!flagship) return;`
    // before the AdvanceDate at :1478), so a start scenario without a ship
    // never advances at placement: its "days since start" reads 0 on the
    // first day — which is what the Intro [0 Fighter/Drone/Jackal] invalid-
    // start guards (human/intro missions.txt:490,504,519 — `"days since
    // start" == 0`) gate on. The advance rides the first system entry instead
    // (onWarp). The politics wire alongside: the "reputation: " condition
    // provider reads PlayerInfo.politics (PlayerInfo.ts registerGap8Conditions).
    this.wirePolitics();
    if (this.player.flagship()) this.advanceDateWithDeadlineCheck();
    const data = this.data!;
    const conversation = start.conversationNode
      ?? data.conversationsByName.get(start.getConversationByName() ?? '');

    this.showScreen(new ConversationScreen(
      this.audio,
      this.player,
      {
        mode: 'start',
        conversationNode: conversation ?? null,
        // The intro conversation carries no ${...} (measured: gap #7), and
        // the registry may still be loading — expansion degrades to the
        // reference's unknown-phrase rule until it is.
        phrases: this.phrases,
        onDone: () => {
          this.starting = false;
          // The new pilot binds its slot — the pilot-start snapshot rides it
          // (the first real save is the takeoff auto-save; the reference
          // copies its autosave to the pilot's named file the same way,
          // LoadPanel.cpp:597). A full registry here is defensive only (the
          // picker checked): the half-started pilot is dropped and the menu
          // says why.
          const slot = allocateSlot(this.player, 'planet');
          if (slot === null) {
            this.player.clear();
            const menu = this.menuScreen();
            // The two refusals — a full registry (the usual one; the picker
            // checked) or an unreachable storage.
            menu.noteStatus(listSlots().length >= SLOT_LIMIT
              ? this.slotsFullMessage()
              : 'The browser\'s storage is unavailable — the game could not be saved.');
            this.showScreen(menu);
            return;
          }
          this.currentSlot = slot;
          // The reference: MainPanel opens and the planet panel pops up over
          // it; with no ships the shipyard opens on top
          // (StartConditionsPanel::OnConversationEnd). PlayerInfo::New →
          // SetSystem → Visit charts the start system and its neighborhood,
          // and CreateMissions generates the first day's available missions
          // (PlayerInfo.cpp:287-288) — the job-board step runs with it.
          void this.visitCurrentSystem();
          void this.runJobBoardStep();
          this.enterPlanetMenu();
          if (!this.player.ships.length) this.openShipyardOverPlanet();
        },
      },
    ));
  }

  private continuePilot(): void {
    if (!this.player.isLoaded()) return;
    void this.visitCurrentSystem();
    // The job-board step (CreateMissions, PlayerInfo.cpp:287-288) — the
    // available list is rebuilt for the planet the pilot stands on.
    void this.runJobBoardStep();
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
    // Landing ends the warp (issue #30 / SPEC-0026 REQ-0026.7): the save gate
    // reads inWarp, and a landed player is no longer in warp.
    this.inWarp = false;
    // The planet menu is a surface change: a panel's or the flight view's
    // pending offer return does not ride along, and the in-flight lists
    // (the reference's, cleared by CreateMissions at the landing,
    // PlayerInfo.cpp:4841-4843) do not survive it.
    this.panelOffers = null;
    this.offerReturn = null;
    this.invalidateInFlight();
    this.showScreen(this.planetMenuScreen());
    this.offerMissionStep();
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
      // The Trading button's system half (the reference's System::HasTrade,
      // System.cpp:1291-1294): the economy carries every system's trade
      // lines; a failed economy build reads "no trade" (the button hides).
      systemHasTrade: async () => {
        const economy = await this.ensureEconomy();
        return economy?.hasTrade(this.player.systemName) ?? false;
      },
      // The shops open through the reference's service gate
      // (Politics::CanUseServices — docs/LIMITS.md): a planet whose government
      // does not allow the player's reputation to use its services opens the
      // shop on a labeled refusal status instead of the stock.
      onShipyard: (planet) => { void this.openShipyard(planet); },
      onOutfitter: (planet) => { void this.openOutfitter(planet); },
      onTrade: (planet) => { void this.openTrading(planet); },
      onPlayerInfo: () => this.showScreen(this.playerInfoScreen()),
      onMissions: () => this.openMissionScreen(),
      // The spaceport and hire crew surfaces (SPEC-0043 — the reference's
      // planet-panel buttons at PlanetPanel.cpp:295-303 / :320-322), behind
      // the same service gate as the shops.
      onSpaceport: (planet) => { void this.openSpaceport(planet); },
      onHireCrew: (planet) => { void this.openHiring(planet); },
      // Depart runs the reference's TakeOffIfReady gate (PlanetPanel.cpp:
      // 358-436) — the flight check of SPEC-0042 — and only a fleet that can
      // fly reaches the takeoff itself (handleDepart below).
      onDepart: () => { void this.handleDepart(); },
    });
  }

  // The spaceport surface (SPEC-0043 — the reference's SpaceportPanel, a
  // panel of the planet menu opened by the port-name button / 'p' key):
  // the same service gate as the shops — a refusal reads as a dialog back to
  // the planet menu.
  private async openSpaceport(planet: Planet): Promise<void> {
    const denied = await this.serviceAccessDenied(planet);
    if (denied) {
      this.showScreen(new DialogScreen({
        title: 'Spaceport',
        text: denied,
        onOk: () => this.enterPlanetMenu(),
      }));
      return;
    }
    this.showScreen(new SpaceportScreen({
      audio: this.audio,
      player: this.player,
      planet,
      onBack: () => this.enterPlanetMenu(),
    }));
  }

  // The hiring surface (SPEC-0043 — the reference's HiringPanel, an overlay
  // on the planet panel opened by the Hire Crew button / 'h' key): the same
  // service gate as the shops.
  private async openHiring(planet: Planet): Promise<void> {
    const denied = await this.serviceAccessDenied(planet);
    if (denied) {
      this.showScreen(new DialogScreen({
        title: 'Hire Crew',
        text: denied,
        onOk: () => this.enterPlanetMenu(),
      }));
      return;
    }
    this.showScreen(new HiringScreen({
      audio: this.audio,
      player: this.player,
      onBack: () => this.enterPlanetMenu(),
    }));
  }

  // Depart — the reference's TakeOffIfReady (PlanetPanel.cpp:358-436): the
  // flight check gates the takeoff (SPEC-0042, issue #90 — the owner's
  // 2026-12-13 report: sold the engines, launched anyway). A ship that
  // cannot fly blocks the departure — its flight check conversation pops,
  // and the reference's TakeOff (with its save, PlanetPanel.cpp:601-604) is
  // never reached.
  private async handleDepart(): Promise<void> {
    const blocked = await this.departureFlightCheck();
    if (blocked) {
      await this.showFlightCheckConversation(blocked.ship, blocked.check);
      return;
    }
    // The reference saves at TAKEOFF, not landing: PlanetPanel::TakeOff
    // calls player.Save() as its first act (PlanetPanel.cpp:601-604),
    // gated by CanBeSaved (PlayerInfo.cpp:5621-5624). The takeoff save
    // captures the whole visit — the trades, the purchases, the missions
    // accepted — which a landing-only save would miss. Silent, per the
    // reference (no toast on a departure).
    this.autoSave();
    const report = this.player.takeOff();
    this.audio.play('takeoff');
    if (report.messages.length) {
      // The abort lines ride the info dialog — the reference shows them on
      // the flight view's message log (Messages::Add, high category); this
      // build's transient flight surface is out of this run's scope, so the
      // dialog stands in (the same stand-in the deadline failures use).
      this.showScreen(new DialogScreen({
        text: report.messages.map(m => m.text),
        onOk: () => this.showScreen(this.flightScreen()),
      }));
      return;
    }
    this.showScreen(this.flightScreen());
  }

  // The fleet's flight check — the reference's PlayerInfo::FlightCheck
  // (PlayerInfo.cpp:1245-1290) iterates the present, non-parked ships; no
  // parking model exists here (SPEC-0042's Deviations), so every owned ship
  // is checked, in fleet order, and the first blocking error wins. The
  // reference's bay-availability counts ride the same function and stay
  // unported (the carried-ship model does not exist — SPEC-0021).
  private async departureFlightCheck(): Promise<{ ship: OwnedShip; check: string } | null> {
    const catalog = await loadOutfitCatalog((m) => console.warn(m));
    for (const ship of this.player.ships) {
      const installed = resolveOwnedOutfits(ship.outfits, ship.model.name, catalog, (m) => console.warn(m));
      const cargoUsed = ship.hold.used(this.player.outfitMassOf ?? (() => 0));
      const check = shipFlightCheck(ship.model, installed, cargoUsed);
      if (check) return { ship, check };
    }
    return null;
  }

  // The blocked ship's conversation — the reference pops
  // ConversationPanel("flight check: " + check) with the checked ship
  // (PlanetPanel.cpp:404-412; ConversationPanel.cpp:84-87's <ship>/<model>
  // substitutions). The ship stays landed: the conversation's done returns
  // to the planet menu, the panel the reference's pop lands back on. A
  // failed data load still blocks the departure — the gate is the check,
  // the conversation is its presentation.
  private async showFlightCheckConversation(ship: OwnedShip, check: string): Promise<void> {
    let node: DataNode | null = null;
    try {
      const conversations = await loadFlightCheckConversations((m) => console.warn(m));
      node = conversations.get(`flight check: ${check}`) ?? null;
    } catch (err) {
      console.warn('the flight check conversations failed to load', err);
    }
    this.showScreen(new ConversationScreen(this.audio, this.player, {
      mode: 'mission',
      conversationNode: node,
      phrases: this.phrases,
      kicker: '',
      shipOverride: { givenName: ship.givenName, modelName: ship.model.name },
      onDone: () => { this.showScreen(this.planetMenuScreen()); },
    }));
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

  // Hand the player's live politics to the PlayerInfo — the reference's
  // "reputation: " condition provider reads and writes the GameData politics
  // (PlayerInfo.cpp:4724-4739); this build's provider reads
  // PlayerInfo.politics. The wire is idempotent and survives player.clear()
  // (the field is app-injected, like locationContext): a new pilot or a save
  // load re-wires the same memoized instance. Until the governments load
  // resolves, the provider reads the reference's unknown-government 0.
  private wirePolitics(): void {
    void this.ensurePolitics()
      .then((politics) => { this.player.politics = politics; })
      .catch((err) => console.warn('the politics failed to load', err));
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
    // The reference's shipyard panel would not be open when the services are
    // closed (PlanetPanel.cpp:212-235 hides the button) — its step, and the
    // offers it runs, are not either.
    if (denied) return;
    this.runPanelOfferStep('shipyard', () => {
      this.showScreen(this.shipyardScreen(planet, denied));
    });
  }

  private async openOutfitter(planet: Planet): Promise<void> {
    const denied = await this.serviceAccessDenied(planet);
    this.showScreen(this.outfitterScreen(planet, denied));
    if (denied) return;
    this.runPanelOfferStep('outfitter', () => {
      this.showScreen(this.outfitterScreen(planet, denied));
    });
  }

  // The trading panel (the reference's TradingPanel, opened from the planet
  // panel's 't' key / Trading button, PlanetPanel.cpp:293-295): the same
  // service gate as the shops — a refusal reads as a dialog back to the
  // planet menu (the reference hides the button when CanUseServices fails,
  // :212-235; this UI shows the refusal the way the shop refusals do).
  private async openTrading(planet: Planet): Promise<void> {
    const denied = await this.serviceAccessDenied(planet);
    if (denied) {
      this.showScreen(new DialogScreen({
        title: 'Trading',
        text: denied,
        onOk: () => this.enterPlanetMenu(),
      }));
      return;
    }
    const economy = await this.ensureEconomy();
    if (!economy) return;
    try {
      const [commodities, harvestOutfits] = await Promise.all([
        loadCommodities((m) => console.warn(m)),
        loadHarvestOutfits((m) => console.warn(m)),
      ]);
      this.showScreen(new TradingScreen({
        audio: this.audio,
        player: this.player,
        systemName: this.player.systemName,
        economy,
        commodities,
        planetHasOutfitter: planetHasOutfitter(planet),
        harvestOutfits,
        onBack: () => this.enterPlanetMenu(),
      }));
    } catch (err) {
      console.warn('the trading panel failed to load', err);
    }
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
    // A fresh flight view starts out of warp (issue #30 / SPEC-0026): the
    // arrival view's exit phase reports the carried warp through
    // onWarpStateChange once its scene loads (spawnShip).
    this.inWarp = false;
    const screen = new FlightScreen({
      audio: this.audio,
      player: this.player,
      // The one politics instance — the flight view's traffic hostility
      // checks read the same Politics the mission reputation writes land in
      // (wirePolitics hands it to the player; the reference's politics is
      // the GameData singleton every reader consults, Government.cpp:948-980).
      politics: this.ensurePolitics(),
      systemName: this.player.systemName || 'Rutilicus',
      planetName: this.player.planetName || 'New Boston',
      launchedFromPlanet,
      arrival: arrival ?? null,
      loadFlight: () => this.loadFlightScene(),
      plotRoute: (name) => this.plotRoute(name),
      checkDrive: () => this.hasDrive(),
      getMissionMarkers: () => this.mapMissionMarkers(),
      // A fired timer action's display — the reference's MissionAction::Do
      // panel push (MissionAction.cpp:319-351): the conversation panel, else
      // the dialog info panel. The resolver runs the same phrase +
      // substitution layer the mission text uses (MissionText.ts), so the
      // fire's <planet> and the other keys fill as they do at landing.
      resolveTimerFire: (fire) => this.resolveTimerFireDisplay(fire),
      onLand: (spec, system) => {
        // The reference's Land records the planet move (previousPlanet,
        // PlayerInfo.cpp:2106) and Visit(planet) marks it visited
        // (:3159-3164); SetSystem keeps the current system in step.
        this.player.setSystem(system.name);
        this.player.landOn(spec.name);
        // The reference's landing step: StepMissions runs the mission
        // fail/complete/visit dialogs, then the PlanetPanel opens and its
        // step offers the next mission (PlayerInfo.cpp:1823-1829).
        void this.runLandingMissions();
      },
      onWarp: (system, planetName, facingDeg, speed) => {
        // The reference advances the date on every system entry
        // (Engine::EnterSystem → AdvanceDate) — the arrival re-places the
        // planets on the new date.
        this.advanceDateWithDeadlineCheck();
        // SetSystem moves previousSystem (PlayerInfo.cpp:986-991); the
        // hyperspace exit sets the system entry (Engine.cpp:1835-1837). The
        // reduction: this warp path does not distinguish the jump drive from
        // the hyperdrive (the reference reads flagship->IsUsingJumpDrive()),
        // so the entry records "hyperdrive". planetName is the arrival view's
        // target, not a landing — the reference marks the planet visited only
        // at Land (onLand → landOn).
        this.player.setSystem(system.name);
        this.player.recordWarpEntry();
        this.player.planetName = planetName ?? '';
        // The reference's system-entry mission routing: the flagship's
        // JUMP event (Engine.cpp:491-495 → PlayerInfo.cpp:2903-2904 →
        // Mission.cpp:1462-1477) — waypoint clears, `on waypoint` and
        // "on enter" actions.
        this.player.enterSystem(system.name);
        // The reference's Engine.cpp:594-596: entering the system that is the
        // travel plan's back pops it (and visits it); the plan is then dropped
        // when the next hop is no longer seen (Engine.cpp:598-627).
        if (this.player.travelPlanNext() === system.name) this.player.popTravel();
        void this.visitCurrentSystem().then(() => {
          const next = this.player.travelPlanNext();
          if (next && !this.player.hasSeen(next)) this.player.clearTravelPlan();
        });
        // The arrival view spawns the ship where the reference's
        // DoHyperspaceLogic exits it: 11000 + the system's extra arrival
        // distance from the exit target (the system center when that extra is
        // non-zero, SPEC-0005), decelerating from the jump's speed to the
        // exit velocity, facing the jump's heading.
        this.showScreen(this.flightScreen(false, {
          facingDeg,
          targetPlanetName: planetName,
          speed,
        }));
        // The reference's in-flight offer triggers: the transition list is
        // built when the new system is set up (Engine.cpp:488-489) and the
        // entering list on the flagship's JUMP event (MainPanel.cpp:697-
        // 700) — this build's single warp-arrival hook stands in for both
        // (documented reduction). The MainPanel's per-frame offer loop
        // (MainPanel.cpp:109-121: transition first, then entering) runs
        // from the lists built here.
        void this.runInFlightOffers({ facingDeg, targetPlanetName: planetName, speed });
      },
      // The warp-state report (issue #30 / SPEC-0026 REQ-0026.7): the save
      // gate reads this.inWarp to refuse a save in warp with a clear message.
      onWarpStateChange: (inWarp) => {
        this.inWarp = inWarp;
      },
      // The Eden wormhole's approach trigger (SPEC-0046 REQ-0046.5): the
      // flight view reports the contact with the ship's facing and speed at
      // the trigger; the travel runs below, on the debug warp's system-entry
      // mechanism.
      onWormhole: (planet, facingDeg, speed) => { void this.wormholeTravel(planet, facingDeg, speed); },
      // Esc in flight has no Game-level destination: FlightScreen opens the
      // paused ships-menu overlay itself (issue #28 / SPEC-0015).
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

  // The ship-order debug hooks (e2e ship-orders.spec.ts, issue #26): spawn an
  // order target, target it by name, read the active order and its last
  // ending (FlightScreen's debug surface — no game-facing feature).
  debugSpawnOrderTarget(
    government: string,
    opts?: { disabled?: boolean; hullFraction?: number; shields?: number },
  ): string | null {
    return this.flightView?.debugSpawnOrderTarget(government, opts) ?? null;
  }

  debugTargetShipByName(name: string): boolean {
    return this.flightView?.debugTargetShipByName(name) ?? false;
  }

  // The missed-click snap's e2e click point (SPEC-0036 — FlightScreen's
  // debug surface, no game-facing feature).
  debugShipScreenPosition(name: string): { x: number; y: number } | null {
    return this.flightView?.debugShipScreenPosition(name) ?? null;
  }

  // The click inversion probe (SPEC-0039 / issue #86 — FlightScreen's debug
  // surface, no game-facing feature).
  debugClickWorldPoint(clientX: number, clientY: number): { x: number; y: number } | null {
    return this.flightView?.debugClickWorldPoint(clientX, clientY) ?? null;
  }

  orderState(): ReturnType<import('../ui/FlightScreen').FlightScreen['orderState']> | null {
    return this.flightView?.orderState() ?? null;
  }

  debugLastOrderOutcome(): ReturnType<import('../ui/FlightScreen').FlightScreen['debugLastOrderOutcome']> | null {
    return this.flightView?.debugLastOrderOutcome() ?? null;
  }

  debugShipState(name: string): ReturnType<import('../ui/FlightScreen').FlightScreen['debugShipState']> | null {
    return this.flightView?.debugShipState(name) ?? null;
  }

  // The target lock's live state (e2e target-lock.spec.ts, issue #61): the
  // Approach autopilot's engagement and the lock's name/range state
  // (FlightScreen's debug surface — no game-facing feature).
  debugTargetLock(): ReturnType<import('../ui/FlightScreen').FlightScreen['debugTargetLock']> | null {
    return this.flightView?.debugTargetLock() ?? null;
  }

  // The parley debug hooks (e2e boarding-parley.spec.ts, issue #31): the
  // parley's live state and the player's credits (FlightScreen's debug
  // surface — no game-facing feature).
  debugParley(): ReturnType<import('../ui/FlightScreen').FlightScreen['debugParley']> | null {
    return this.flightView?.debugParley() ?? null;
  }

  debugCredits(): number | null {
    return this.flightView?.debugCredits() ?? null;
  }

  // The cheats flag's debug setter (SPEC-0046): the e2e specs that open the
  // cheat menu turn the flag on through the same window.__boundlessSky
  // surface as the other debug hooks — F2 itself stays gated by the flag (the
  // owner's checkbox ask). The setter is the flag's only writer outside the
  // Player Info checkbox and the Eden test scenario's start.
  debugSetCheats(on: boolean): void {
    setDebugCheatsEnabled(on);
  }

  // The self-repair debug hook (e2e self-repair.spec.ts, issue #33 /
  // SPEC-0023): latch the player's disabled state the way the damage path
  // produces it (FlightScreen's debug surface — no game-facing feature).
  debugDisablePlayer(): boolean {
    return this.flightView?.debugDisablePlayer() ?? false;
  }

  // The warp cheat's jump (SPEC-0044) — the debug menu validates the name
  // against the loaded universe (Cheats.resolveWarpTarget); this performs the
  // jump through the SAME system-entry path the flight view's warp arrival
  // uses: setSystem (player.systemName moves), recordWarpEntry (the
  // 'hyperdrive' entry, the onWarp reduction), enterSystem (the entry mission
  // routing), the travel-plan pop when the plan's back is the target, and
  // visitCurrentSystem (the visit marking). Then a fresh flight view over the
  // system. The reductions (SPEC-0044 Deviations): no date advance (the
  // tester sets the date explicitly), no economy step, no in-flight offer
  // loop (that belongs to the hyperspace arrival flow).
  async debugWarpToSystem(systemName: string): Promise<CheatResult> {
    if (!this.player.isLoaded()) {
      return { ok: false, message: 'Start a pilot first — there is no one to warp.' };
    }
    if (!this.player.flagship()) {
      return { ok: false, message: 'You do not have a flagship to fly — buy a ship first.' };
    }
    this.player.setSystem(systemName);
    this.player.recordWarpEntry();
    // The arrival view spawns at the system's first named planet (no target
    // planet picked — the warp cheat jumps to the system, not to a planet).
    this.player.planetName = '';
    this.player.enterSystem(systemName);
    if (this.player.travelPlanNext() === systemName) this.player.popTravel();
    await this.visitCurrentSystem();
    this.showScreen(this.flightScreen(false, null));
    return { ok: true, message: `Warped to ${systemName}.` };
  }

  // The Eden wormhole's travel (SPEC-0046 REQ-0046.5) — the debug warp's
  // system-entry mechanism (setSystem, the entry record, enterSystem, the
  // travel-plan pop, visitCurrentSystem, a fresh flight view), plus the
  // reference's wormhole records: the entry is 'wormhole' and the wormhole
  // planet the player left through is marked visited (Engine.cpp:1824-1837).
  // The arrival view spawns from the wormhole's position in the destination
  // system (Engine.cpp:1523-1526), reduced to the standard hyperspace exit
  // distance from that position, carrying the speed and facing at the trigger
  // (SPEC-0046 Deviations). The date advances like every system entry
  // (onWarp; Engine::EnterSystem → AdvanceDate) — unlike the debug warp's
  // recorded no-advance reduction.
  async wormholeTravel(planet: SystemPlanet, facingDeg: number, speed: number): Promise<void> {
    const destination = planet.wormhole?.destination;
    if (!destination) return;
    this.advanceDateWithDeadlineCheck();
    this.player.setSystem(destination);
    this.player.recordWormholeEntry(planet.name);
    // The wormhole is not a landing: the flagship arrives in space, not on the
    // planet (the reference's wormhole travel lands nowhere).
    this.player.planetName = '';
    this.player.enterSystem(destination);
    if (this.player.travelPlanNext() === destination) this.player.popTravel();
    void this.visitCurrentSystem().then(() => {
      const next = this.player.travelPlanNext();
      if (next && !this.player.hasSeen(next)) this.player.clearTravelPlan();
    });
    // The arrival spawns at the wormhole's position in the destination system:
    // the destination end carries the same name, and the arrival view reads
    // its target planet by name.
    this.showScreen(this.flightScreen(false, {
      facingDeg,
      targetPlanetName: planet.name,
      speed,
    }));
  }

  // --- quest-line debug hooks (window.__boundlessSky; the e2e and the
  // scripts/perf harness read these — the quest line is testable beyond the
  // UI without adding game-facing features) ---

  // The quest state: every mission of the pool with its lifecycle state, read
  // from the conditions (the reference's mission panel reads the same flags),
  // plus the planet, credits and date the states were read at.
  async questState(): Promise<QuestState> {
    const pool = await this.ensureMissionPool();
    const missions = pool.missions.map((mission): QuestMissionState => {
      const c = this.player.conditions;
      const done = c.get(`${mission.name}: done`) > 0;
      const aborted = c.get(`${mission.name}: aborted`) > 0;
      const failed = c.get(`${mission.name}: failed`) > 0;
      const active = c.get(`${mission.name}: active`) > 0;
      const declined = c.get(`${mission.name}: declined`) > 0;
      const offered = c.get(`${mission.name}: offered`) > 0;
      let state: QuestMissionState['state'];
      if (done) state = 'done';
      // An abort writes ": aborted" and the legacy ": failed" together
      // (Mission.cpp:1306-1310) — the abort reading wins.
      else if (aborted) state = 'aborted';
      else if (failed) state = 'failed';
      else if (active) state = 'active';
      else if (declined) state = 'declined';
      else if (offered) state = 'offered';
      else if (mission.canOfferAt(this.player.planetName, this.player)) {
        state = mission.canAccept(this.player) ? 'offerable' : 'blocked';
      } else {
        state = 'unofferable';
      }
      return {
        name: mission.name,
        title: mission.title,
        state,
        source: mission.source || null,
        destination: mission.destination,
        payment: mission.onComplete.paid() !== 0 ? mission.onComplete.paid() : mission.paymentApparent,
        deadline: mission.deadline?.toString() ?? null,
        invisible: mission.invisible,
      };
    });
    return {
      planet: this.player.planetName,
      credits: this.player.account.credits,
      date: this.player.date?.toString() ?? null,
      missions,
    };
  }

  // Land at a planet without flying there — the landing's mission step runs
  // (the e2e walks the quest line's completion path through this).
  landAt(planetName: string): boolean {
    if (!this.player.isLoaded()) return false;
    // landOn records the planet move (previousPlanet) and the visit
    // (visitedPlanets) the way the reference's Land does (PlayerInfo.cpp:
    // 2106, :3159-3164). The debug surface does not move the system (the
    // e2e walks the line planet-by-planet; the missions resolve by planet
    // name through the planet→system index).
    this.player.landOn(planetName);
    this.resumeScene = 'planet';
    void this.runLandingMissions();
    return true;
  }

  // Run the offer step now — the planet menu runs it on entry; this forces it
  // (the e2e checks what the planet would offer without waiting for a menu).
  offerMissionsNow(): void {
    this.offerMissionStep();
  }

  // Advance the day and check deadlines — the debug surface for the deadline
  // path (advanceDateWithDeadlineCheck).
  advanceDay(): void {
    this.advanceDateWithDeadlineCheck();
  }

  // The star map's mission markers (the reference's MapPanel::DrawMissions):
  // one per accepted mission's destination system, colored by satisfiability.
  // The flight view feeds them to the map; the hook is also the e2e's surface.
  async mapMissionMarkers(): Promise<MapMissionMarker[]> {
    try {
      const index = await loadPlanetSystemIndex((m) => console.warn(m));
      return buildMissionMarkers(this.player, index, (mission) => this.missionText(mission, mission.title));
    } catch (err) {
      console.warn('mission markers failed to resolve', err);
      return [];
    }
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
    // The harvest outfits ride with the scene — the flotsam/cargo path reads
    // their mass, sprite and "minable" flag (src/game/Harvest.ts).
    const harvestOutfits = await loadHarvestOutfits((m) => console.warn(m));
    // The flagship's own outfit list — bought outfits are installed on the
    // owned ship, not on the shared model (the reference's Ship::outfits).
    const installed = resolveOwnedOutfits(flagship.outfits, flagship.model.name, catalog, (m) => console.warn(m));
    // The cargo term of Ship::Mass() (Ship.cpp:3726-3729): the flagship's
    // hold contents weigh on the flight physics — the mission cargo placed
    // at accept (cargo.Used() over the hold; this build's holds carry no
    // commodities or spare outfits, so the term is the mission tonnage).
    const cargoMass = flagship.hold.used(this.player.outfitMassOf ?? (() => 0));
    const info = computeShipInfo(flagship.model, installed, cargoMass);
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
      minableDefs: minables,
      harvestOutfits,
    };
  }

  // --- star map knowledge and routing --------------------------------------

  // The reference's PlayerInfo::Visit (PlayerInfo.cpp:3149-3156): mark the
  // current system visited and seen, plus everything within the neighbor
  // distance seen (links included — VisibleNeighbors), under the hidden rule
  // (`if(!neighbor->Hidden() || system.Links().contains(neighbor))`). Called
  // on game start and on every system entry.
  private async visitCurrentSystem(): Promise<void> {
    const name = this.player.systemName;
    if (!name) return;
    // The knowledge resolver the Visit rule's hidden check reads.
    await this.injectPlayerLocation();
    let universe: Map<string, UniverseEntry>;
    try {
      universe = await loadUniverse((m) => console.warn(m));
    } catch {
      return;
    }
    this.player.visitSystem(name);
    const here = universe.get(name);
    if (!here) return;
    for (const link of here.links) this.player.markSeenNeighbor(name, link);
    for (const entry of universe.values()) {
      if (entry.name === name) continue;
      const dx = entry.pos.x - here.pos.x;
      const dy = entry.pos.y - here.pos.y;
      if (Math.hypot(dx, dy) <= NEIGHBOR_DISTANCE) this.player.markSeenNeighbor(name, entry.name);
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
      // Leaving the panel without resolving its offer: the pending return
      // does not ride along (the reference's panel simply closes).
      onBack: () => {
        this.panelOffers = null;
        this.offerReturn = null;
        this.showScreen(this.planetMenuScreen());
      },
    });
  }

  private playerInfoScreen(): PlayerInfoScreen {
    return new PlayerInfoScreen({
      audio: this.audio,
      player: this.player,
      loadCatalog: () => loadOutfitCatalog((m) => console.warn(m)),
      // The fleet cargo screen's door (owner ask 2026-12-06): the reference
      // has no dedicated cargo panel, so the info panel carries the entry.
      onOpenCargo: () => { void this.openCargoScreen(); },
      onDone: () => this.showScreen(this.planetMenuScreen()),
    });
  }

  // The fleet cargo screen (owner ask 2026-12-06 — the reference has no
  // dedicated panel; its cargo surfaces are the TradingPanel's hold column
  // and the OutfitterPanel's fleet-space checks). The harvest registry rides
  // in for the minable tag; the mission titles resolve through the live lists
  // first (the pool may not carry a name the data dropped).
  private async openCargoScreen(): Promise<void> {
    let harvestOutfits: Map<string, HarvestOutfit>;
    try {
      harvestOutfits = await loadHarvestOutfits((m) => console.warn(m));
    } catch (err) {
      console.warn('the cargo screen failed to load the harvest outfits', err);
      harvestOutfits = new Map();
    }
    this.showScreen(new CargoScreen({
      audio: this.audio,
      player: this.player,
      harvestOutfits,
      missionTitle: (name) => this.missionTitleByName(name),
      onBack: () => this.showScreen(this.playerInfoScreen()),
    }));
  }

  // The mission name → title resolver the cargo screen's rows read: the live
  // lists first (the reservation keys are accepted missions' names), then the
  // pool; the fallback is the raw name.
  private missionTitleByName(name: string): string {
    const live = this.player.acceptedMissions.find(m => m.name === name)
      ?? this.player.availableJobs.find(m => m.name === name);
    if (live) return live.title;
    return this.missionPool?.missions.find(m => m.name === name)?.title ?? name;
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
      // The default ship name draws the "civilian" phrase (the reference's
      // ShipyardPanel.cpp:487-491); the registry is memoized app-wide.
      loadPhrases: () => this.ensurePhrases(),
      accessDenied: accessDenied,
      onBuy: (model, givenName) => this.afterBuy(model, givenName),
      // A fleet change re-runs the panel's offer step — the reference's
      // per-frame Step (ShipyardPanel.cpp:73) re-evaluates every frame, and
      // the purchase is what makes the shipyard-endpoint guards offerable.
      onFleetChanged: () => {
        this.refreshHud();
        this.recheckPanelOffers();
      },
      onLeave: () => this.enterPlanetMenu(),
    });
  }

  // Shared buy handling: the reference's purchase is silent — the shipyard
  // stays open (its own state refreshes), and the intro conversation is
  // offered from the planet panel once the pilot owns a ship
  // (PlanetPanel.cpp:186-198). The corner HUD follows the fleet via
  // onFleetChanged.
  private afterBuy(_model: Ship, _givenName: string): void {}

  // Advance the day and check the mission deadlines — the reference's
  // AdvanceDate → CheckDeadline (PlayerInfo.cpp:940-949, Mission.cpp:956).
  // The reference toasts each expired mission as the date crosses it; this
  // model has no toast layer, so the expiry is warned here and surfaced at
  // the next landing (checkLanded fails the mission there) and in questState
  // (docs/LIMITS.md).
  private advanceDateWithDeadlineCheck(): void {
    this.player.advanceDate();
    for (const mission of this.player.checkDeadlines()) {
      console.warn(`You failed to meet the deadline for the mission "${mission.title}".`);
    }
    // The reference's EnterSystem steps the economy on every date advance
    // (Engine.cpp:1510-1511 — SetDate then StepEconomy). The step awaits
    // the memoized economy build, so the first advance (game start, before
    // the systems fetch has necessarily completed) steps as soon as it is
    // ready — once per advance, in order.
    void this.stepEconomy();
  }

  // The mission pool for the running pilot — loaded once per conditions
  // store: a new pilot or a loaded save gets a fresh pool, because the
  // missions' condition sets bind to the player's live store.
  private missionPool: MissionPool | null = null;
  private missionPoolConditions: ConditionsStore | null = null;

  private async ensureMissionPool(): Promise<MissionPool> {
    if (this.missionPool && this.missionPoolConditions === this.player.conditions) return this.missionPool;
    // The phrase registry rides along: the mission display text expands
    // ${...} through it (Mission.cpp:1783-1786), and the on-visit dialogs
    // draw their phrase (DialogSettings.cpp:132-136).
    await this.ensurePhrases();
    const pool = await loadMissionPool(this.player.conditions, (m) => console.warn(m));
    this.missionPool = pool;
    this.missionPoolConditions = this.player.conditions;
    return pool;
  }

  // The location world the mission filters match against (LocationFilter.ts):
  // the galaxy index (systems, links, attributes, hidden/shrouded, planet
  // names) and the planet-facts index (attributes, government, system,
  // spaceport). Memoized over the fetches — the indexes are global; the
  // per-player context (which references the player's live visited sets) is
  // wired by injectPlayerLocation.
  private locationWorld: Promise<{
    universe: Map<string, UniverseEntry>;
    planetFacts: Map<string, PlanetFacts>;
  }> | null = null;

  private ensureLocationWorld(): Promise<{
    universe: Map<string, UniverseEntry>;
    planetFacts: Map<string, PlanetFacts>;
  }> {
    if (!this.locationWorld) {
      this.locationWorld = Promise.all([
        loadUniverse((m) => console.warn(m)),
        loadPlanetFacts((m) => console.warn(m)),
      ]).then(([universe, planetFacts]) => ({ universe, planetFacts }));
      // A failed attempt must not poison later attempts.
      this.locationWorld.catch(() => { this.locationWorld = null; });
    }
    return this.locationWorld;
  }

  // Wire the player's location context, knowledge resolver and hyperjump
  // distance. The context references the player's live visited sets, so it is
  // (re)built per player — the offer step, the job-board step and the visit
  // marking all call it before they read the world. The distance is the
  // reference's DistanceMap::Days reduced to the hyperlane BFS under the
  // knowledge gate (the same gate planRoute applies: a hop is takeable when
  // the far end is seen and one end is visited); -1 when there is no route.
  async injectPlayerLocation(): Promise<void> {
    let world: { universe: Map<string, UniverseEntry>; planetFacts: Map<string, PlanetFacts> };
    try {
      world = await this.ensureLocationWorld();
    } catch {
      return;
    }
    const { universe, planetFacts } = world;
    // The planet facts with the reference's government fallback: a planet
    // without an explicit government follows its system's (Planet.cpp:631-634).
    const planets = new Map<string, PlanetFacts>();
    for (const [name, facts] of planetFacts) {
      const system = facts.system ? universe.get(facts.system) : undefined;
      planets.set(name, {
        attributes: facts.attributes,
        government: facts.government || system?.government || '',
        system: facts.system,
        hasSpaceport: facts.hasSpaceport,
      });
    }
    const systems = new Map<string, SystemFacts>();
    for (const [name, entry] of universe) {
      systems.set(name, {
        government: entry.government,
        attributes: entry.attributes ?? [],
        links: entry.links,
        planetNames: entry.planetNames ?? [],
      });
    }
    const player = this.player;
    const distance = (from: string, to: string): number => {
      if (!universe.has(from) || !universe.has(to)) return -1;
      if (from === to) return 0;
      const reached = new Set<string>([from]);
      const queue: Array<[string, number]> = [[from, 0]];
      while (queue.length > 0) {
        const [cur, d] = queue.shift()!;
        const entry = universe.get(cur);
        if (!entry) continue;
        for (const link of entry.links) {
          if (reached.has(link)) continue;
          // The knowledge gate (DistanceMap::CheckLink, reduced to the
          // hyperlane graph): the far end must be seen and one end visited.
          if (!player.seenSystems.has(link)) continue;
          if (!player.visitedSystems.has(cur) && !player.visitedSystems.has(link)) continue;
          if (link === to) return d + 1;
          reached.add(link);
          queue.push([link, d + 1]);
        }
      }
      return -1;
    };
    player.locationContext = {
      planets,
      systems,
      distance,
      visitedSystems: player.visitedSystems,
      visitedPlanets: player.visitedPlanets,
      rand: () => player.rand(),
    };
    player.systemKnowledge = (name) => {
      const entry = universe.get(name);
      return entry
        ? { hidden: entry.hidden ?? false, shrouded: entry.shrouded ?? false, links: entry.links }
        : undefined;
    };
    player.hyperjumpDistance = distance;
  }

  // Missions offered during the current planet visit, and missions whose
  // blocked message was shown during it. The reference rebuilds its offer list
  // on every landing (CreateMissions in Land, PlayerInfo.cpp:1827) — these two
  // sets stand in for the within-visit half: a deferred mission (which writes
  // no condition, PlayerInfo.cpp:2835-2839) is not re-offered until the next
  // landing, and a blocked mission's message shows once per visit.
  private offeredThisVisit = new Set<string>();
  private blockedShown = new Set<string>();
  // The panel an offer step runs from (the reference's shop panels re-run
  // CheckForMissions every frame the panel is top — ShipyardPanel.cpp:73,
  // OutfitterPanel.cpp:137 → ShopPanel.cpp:314-324): the surface scopes the
  // pick to that panel's endpoint (MissionToOffer's IsAtLocation filter,
  // :2562) and reopen re-shows the panel after an offer resolves (the
  // reference's panel stays open under the offer UI). Null when the planet
  // menu's own step runs.
  private panelOffers: { surface: OfferSurface; reopen: () => void } | null = null;
  // Where a resolved offer returns — null: the planet menu (the established
  // path). Set by the panel offer step (reopen the panel and re-run its step)
  // and by the in-flight offer step (rebuild the flight view the offer UI
  // replaced and re-run the loop — MainPanel.cpp:109-121). finishMission
  // consumes it; leaving a surface clears it (enterPlanetMenu, the panel's
  // own leave callbacks).
  private offerReturn: (() => void) | null = null;
  // The in-flight offer lists held for the current system entry — the
  // reference's availableEnteringMissions / availableTransitionMissions
  // (PlayerInfo.h:534-538): built at the entry (this build's warp-arrival
  // hook stands in for the reference's two triggers — Engine.cpp:488-489
  // transition, MainPanel.cpp:697-700 entering), re-picked from after each
  // resolved offer (the MainPanel loop's per-frame step), cleared at the
  // next landing or planet-menu entry (CreateMissions clears them,
  // PlayerInfo.cpp:4841-4843). The arrival spec rebuilds the flight view
  // the offer UI replaced.
  private inFlightLists: {
    transition: Mission[];
    entering: Mission[];
    arrival: { facingDeg: number; targetPlanetName: string | null; speed: number };
  } | null = null;
  // One offer step at a time; a re-run request that arrives under a running
  // step rides the pending flag (runOfferStep's finally re-runs the open
  // panel's step — the reference's per-frame Step re-evaluates every frame).
  private offerStepRunning = false;
  private offerStepPending = false;
  // The offerable list for the current visit — the reference's availableMissions
  // after CreateMissions (PlayerInfo.cpp:4839-4876). Built once per landing
  // (runLandingMissions at the visit boundary; lazily by runOfferStep for the
  // start flow, where no landing step ran) and read by every step-loop pick:
  // the CanOffer evaluation (and any `random` gate it carries) runs at the
  // build, not per pick. null = not built for this visit; [] = built and
  // empty. A mission consumed during the visit (offered and accepted/declined/
  // deferred, or silently auto-accepted) is lifted from it by the caller — the
  // reference's MissionCallback splices/pops it (PlayerInfo.cpp:2803-2839).
  private offerCache: Mission[] | null = null;

  // The reference's planet-panel step: offer the mission the planet offers
  // (PlanetPanel.cpp:186-198 → MissionToOffer, falling back to
  // HandleBlockedMissions, PlayerInfo.cpp:2718). The menu stands in for the
  // reference's spaceport and landing panels as one — the surface is the
  // pair (MissionToOffer's IsAtLocation filter, :2562).
  private offerMissionStep(): void {
    void this.runOfferStep(PLANET_MENU_SURFACE);
  }

  // One offer step for a surface. `surface` scopes the pick to the
  // endpoints that surface routes; `panel` is the panel entry whose step
  // this is — the loop stops when the player left the panel (the
  // reference's IsTop check, ShopPanel.cpp:316-317). One step runs at a
  // time; a re-run request that arrives under a running step (a fleet
  // change inside the start flow's pool load) rides the pending flag and
  // re-runs when the step ends — the reference's per-frame Step
  // re-evaluates every frame anyway.
  private async runOfferStep(
    surface: OfferSurface = PLANET_MENU_SURFACE,
    panel?: { surface: OfferSurface; reopen: () => void },
  ): Promise<void> {
    if (this.offerStepRunning) {
      this.offerStepPending = true;
      return;
    }
    this.offerStepRunning = true;
    try {
      await this.runOfferStepBody(surface, panel);
    } finally {
      this.offerStepRunning = false;
      if (this.offerStepPending) {
        this.offerStepPending = false;
        const entry = this.panelOffers;
        if (entry) void this.runOfferStep(entry.surface, entry);
      }
    }
  }

  private async runOfferStepBody(
    surface: OfferSurface,
    panel?: { surface: OfferSurface; reopen: () => void },
  ): Promise<void> {
    if (!this.player.isLoaded()) return;
    let pool: MissionPool;
    try {
      pool = await this.ensureMissionPool();
      // The location world the pick's filter instantiation reads (the
      // reference's DistanceMap + planet table are always present).
      await this.injectPlayerLocation();
    } catch (err) {
      console.warn('mission pool failed to load', err);
      return;
    }
    if (!this.player.isLoaded()) return;
    // The offerable list is the reference's availableMissions after
    // CreateMissions (PlayerInfo.cpp:4839-4876) — built ONCE per landing.
    // runLandingMissions builds it at the visit boundary; the start flow
    // (shipyard leave → first menu entry) has no landing step, so the build
    // runs lazily here. Either way the CanOffer evaluation — and any `random`
    // gate it carries — rolls once per visit, not once per step (the
    // reference's CreateMissions runs on Land, :1827-1829; MissionToOffer
    // scans the fixed list, :2554-2568).
    if (this.offerCache === null)
      this.offerCache = buildOfferList(pool, this.player.planetName, this.player);
    // The reference's planet-panel step (PlanetPanel::Step, PlanetPanel.cpp:
    // 96, :190-198) offers one mission per step: an offer that carries no
    // conversation and no dialog is accepted with no UI (Mission.cpp:
    // 1352-1356 — the auto-accept; MissionAction.cpp:344-346 — the no-
    // conversation/no-dialog branch), MissionCallback lifts it out of the
    // available list, its on-offer action runs, and the next step offers the
    // next mission. The loop runs until a mission produces UI — its
    // conversation or dialog — or none is offerable. The compatibility
    // missions ride the silent path: at New Boston the whole tree's first
    // step picks the Archon patch (byte-order first, every gate passing),
    // which fails itself on offer (GameAction.cpp:503-504), so the step
    // after it offers Intro [0] — the first mission that produces UI, which
    // is what the player (and the e2e) sees.
    for (;;) {
      if (!this.player.isLoaded()) return;
      // The panel's step stops when the player left the panel (the
      // reference's IsTop check, ShopPanel.cpp:316-317).
      if (panel && this.panelOffers !== panel) return;
      const pick = pickMissionOffer(this.offerCache, this.player, surface);
      if (!pick) return;

      // The reference instantiates every offerable mission at every landing
      // (CreateMissions, PlayerInfo.cpp:4862); the instantiation's destination
      // fallback (Mission.cpp:1570-1578) replaces a destination that is not a
      // valid planet with the player's planet. This build's validity rule and
      // the fallback itself: Mission.resolveDestinationFallback. The pick's
      // mission carries the resolved destination into its offer text, its
      // acceptance (the deadline resolves from it) and its completion.
      await this.applyDestinationFallback(pick.mission, this.player.planetName);

      if (pick.blocked) {
        // Can be offered but not accepted: the reference shows the mission's
        // blocked message (HandleBlockedMissions). A mission without one stays
        // silent — the reference's BlockedMessage is empty for those
        // (Mission.cpp:1187-1189), the intro mission among them.
        if (this.blockedShown.has(pick.mission.name)) return;
        // The reference's BlockedMessage: "<conditions>" from the mission
        // (Mission.cpp:1216), "<capacity>" from the player's free space
        // (:1186-1236 — PlayerInfo.capacityText).
        const blocked = pick.mission.blockedText(this.player)
          .replace('<capacity>', this.player.capacityText(pick.mission));
        const text = this.missionText(pick.mission, blocked);
        if (!text) return;
        this.blockedShown.add(pick.mission.name);
        // The reference pushes the info dialog over the offering panel
        // (HandleBlockedMissions, PlayerInfo.cpp:2718-2734) — closing it
        // returns to that panel; the planet menu's own step has the menu
        // home. The once-per-visit set above carries the reference's
        // per-frame re-scan's net effect (the message shows once).
        const stayOnPanel = panel && this.panelOffers === panel ? panel.reopen : null;
        this.showScreen(new DialogScreen({
          title: 'Missions',
          text,
          onOk: () => {
            if (stayOnPanel) stayOnPanel();
            else this.enterPlanetMenu();
          },
        }));
        return;
      }

      if (this.offeredThisVisit.has(pick.mission.name)) return;
      this.offeredThisVisit.add(pick.mission.name);
      const showedUi = await this.offerMission(pool, pick.mission);
      if (showedUi) return;
      // Silent: the mission was accepted with no UI (and its on-offer action
      // ran — the compatibility missions' fails fail them). Lift it from the
      // cached list — the reference's MissionCallback splices the accepted
      // mission out of availableMissions (PlayerInfo.cpp:2803-2820) — and the
      // next step offers the next mission.
      this.liftFromOfferCache(pick.mission);
    }
  }

  // Lift a mission from the cached offerable list — the reference's
  // MissionCallback splice (accept, PlayerInfo.cpp:2803-2820) and pop_front
  // (decline / defer, :2831-2839) lifting it out of availableMissions. A
  // mission offered and resolved during the visit never re-rides the list.
  private liftFromOfferCache(mission: Mission): void {
    if (!this.offerCache) return;
    const index = this.offerCache.indexOf(mission);
    if (index >= 0) this.offerCache.splice(index, 1);
  }

  // The panel offer step — the reference's shop-panel Step (ShipyardPanel.cpp:
  // 73, OutfitterPanel.cpp:137 → ShopPanel::CheckForMissions, ShopPanel.cpp:
  // 314-324): offer the missions whose endpoint is this panel's, from the
  // landing-built list (the reference scans the same availableMissions every
  // frame the panel is top). The panel stays open under the offer: a
  // resolved offer's return re-shows it and re-runs the step (the reference's
  // per-frame Step offers the next mission of the surface). Leaving the
  // panel clears the pending return (enterPlanetMenu / the back callback).
  private runPanelOfferStep(surface: MissionLocation, reopen: () => void): void {
    const entry = { surface: [surface] as readonly MissionLocation[], reopen };
    this.panelOffers = entry;
    this.offerReturn = () => {
      if (this.panelOffers !== entry) return;
      entry.reopen();
      void this.runOfferStep(entry.surface, entry);
    };
    void this.runOfferStep(entry.surface, entry);
  }

  // A fleet change re-runs the open panel's offer step — the reference's
  // per-frame Step re-evaluates every frame (ShipyardPanel.cpp:73), and a
  // purchase is what makes the shipyard-endpoint guards offerable (their
  // to-accept reads the flagship: Intro [0 Fighter]'s "ships: Fighter" ==
  // "total ships"). A step already running takes the request through the
  // pending flag (runOfferStep).
  private recheckPanelOffers(): void {
    const entry = this.panelOffers;
    if (!entry) return;
    void this.runOfferStep(entry.surface, entry);
  }

  // --- the in-flight offers (the entering / transition endpoints) ---------

  // The generation of the in-flight offer state: bumped by every system
  // entry (a new run supersedes a pending one) and by every landing /
  // planet-menu entry (the lists do not survive the visit boundary).
  private inFlightGeneration = 0;

  // Drop the held in-flight lists and supersede any pending run — the
  // reference's CreateMissions clears availableEnteringMissions /
  // availableTransitionMissions at every landing (PlayerInfo.cpp:4841-
  // 4843).
  private invalidateInFlight(): void {
    this.inFlightGeneration++;
    this.inFlightLists = null;
  }

  // The in-flight offer step for one system entry — the reference builds
  // both lists at the entry (the transition list when the system is set up,
  // Engine.cpp:488-489; the entering list on the flagship's JUMP event,
  // MainPanel.cpp:697-700) and the MainPanel's loop offers from them
  // (MainPanel.cpp:109-121). This build's warp-arrival hook stands in for
  // the two triggers; the lists are held for the entry and re-picked after
  // each resolved offer.
  private async runInFlightOffers(
    arrival: { facingDeg: number; targetPlanetName: string | null; speed: number },
  ): Promise<void> {
    const gen = ++this.inFlightGeneration;
    // The loop's flagship gate (MainPanel.cpp:110; EnteringMission /
    // TransitionMission, PlayerInfo.cpp:2654, :2672).
    if (!this.player.isLoaded() || !this.player.flagship()) return;
    let pool: MissionPool;
    try {
      pool = await this.ensureMissionPool();
      await this.injectPlayerLocation();
    } catch (err) {
      console.warn('in-flight offer lists failed to load', err);
      return;
    }
    if (gen !== this.inFlightGeneration) return;
    if (!this.player.isLoaded() || !this.player.flagship()) return;
    const system = this.player.systemName;
    const lists = {
      transition: buildInFlightOfferList(pool, system, this.player, 'transition'),
      entering: buildInFlightOfferList(pool, system, this.player, 'entering'),
      arrival,
    };
    this.inFlightLists = lists;
    this.offerInFlightStep();
  }

  private offerInFlightStep(): void {
    void this.runInFlightOfferStep();
  }

  private async runInFlightOfferStep(): Promise<void> {
    const lists = this.inFlightLists;
    if (!lists || !this.player.isLoaded() || !this.player.flagship()) return;
    // Transition first, then entering (MainPanel.cpp:112-114); the first
    // entry with space for the flagship — HasSpace only: the in-flight path
    // never checks CanAccept/toAccept (PlayerInfo.cpp:2660, :2678).
    const mission = pickInFlightOffer(lists.transition, this.player)
      ?? pickInFlightOffer(lists.entering, this.player);
    if (!mission) {
      this.handleBlockedInFlightMissions(lists);
      return;
    }
    // Lift it from the held lists — the reference's MissionCallback splices
    // (accept, PlayerInfo.cpp:2820) or pops (decline / defer, :2834, :2839)
    // the resolved mission out of the offered list; the held lists mirror
    // that, so the loop never re-picks it.
    const held = lists.transition.includes(mission) ? lists.transition : lists.entering;
    held.splice(held.indexOf(mission), 1);
    let pool: MissionPool;
    try {
      pool = await this.ensureMissionPool();
    } catch (err) {
      console.warn('in-flight offer failed to load the pool', err);
      return;
    }
    // A newer entry or the landing replaced the lists — this offer is stale.
    if (this.inFlightLists !== lists) return;
    // The destination fallback also carries the other half of the
    // reference's in-flight rule (Mission.cpp:1570-1577 — an explicit
    // destination that is not a valid planet fails the instantiation in
    // flight, where the player stands on no planet; this build's
    // landability table is an async fetch, so an invalid name falls back to
    // the arrival planet instead of dropping — documented reduction).
    await this.applyDestinationFallback(mission, this.player.planetName);
    if (this.inFlightLists !== lists) return;
    // The offer UI replaces the arrival view — the reference pushes it over
    // the still-simulating flight view (MainPanel.cpp:116; the overlay host
    // belongs to the flight view itself, out of this wave's scope): the
    // return rebuilds the arrival view and re-runs the loop. The simulation
    // pauses while the offer UI is up — the documented reduction.
    this.offerReturn = () => {
      this.showScreen(this.flightScreen(false, lists.arrival));
      this.offerInFlightStep();
    };
    const showedUi = await this.offerMission(pool, mission);
    if (!showedUi) {
      // Silent auto-accept: the flight view is still up; the reference's
      // loop offers the next mission on the next frame.
      this.offerReturn = null;
      this.offerInFlightStep();
    }
  }

  // The reference's HandleBlockedInflightMissions (PlayerInfo.cpp:2738-
  // 2777): every entry the flagship has no space for is erased from its
  // list (the MainPanel loop stops trying to offer it) and the first
  // non-empty blocked message shows. The reference scans ENTERING first
  // (:2743), then TRANSITION (:2760) — the other way round from the offer
  // loop's order (:112-114); mirrored as written. The reference's scan runs
  // a frame at a time; this build's one-shot arrival erases every space-less
  // entry (the pick just found none) and shows the first message.
  private handleBlockedInFlightMissions(
    lists: { entering: Mission[]; transition: Mission[]; arrival: { facingDeg: number; targetPlanetName: string | null; speed: number } },
  ): void {
    if (!this.player.flagship()) return;
    let message: string | null = null;
    for (const held of [lists.entering, lists.transition]) {
      for (let i = held.length - 1; i >= 0; --i) {
        const mission = held[i];
        held.splice(i, 1);
        if (message) continue;
        const blocked = mission.blockedText(this.player)
          .replace('<capacity>', this.player.capacityText(mission));
        const text = this.missionText(mission, blocked);
        if (text) message = text;
      }
    }
    if (!message) return;
    this.showScreen(new DialogScreen({
      title: 'Missions',
      text: message,
      onOk: () => {
        this.showScreen(this.flightScreen(false, lists.arrival));
      },
    }));
  }

  // The reference's CreateMissions offer half (PlayerInfo.cpp:4839-4876) for
  // the current planet: build the offerable list once and cache it. The build
  // reads the location world (the reference's DistanceMap + planet table are
  // always present at CreateMissions), so it injects it first. A failed load
  // leaves the cache null — runOfferStep retries the build lazily on the next
  // pick.
  private async buildOfferCache(): Promise<void> {
    let pool: MissionPool;
    try {
      pool = await this.ensureMissionPool();
      await this.injectPlayerLocation();
    } catch (err) {
      console.warn('mission pool failed to load', err);
      return;
    }
    if (!this.player.isLoaded()) return;
    this.offerCache = buildOfferList(pool, this.player.planetName, this.player);
  }

  // Show one mission's offer — the reference's Mission::Do(OFFER) with the UI
  // (PlanetPanel.cpp:193-195 → MissionAction.cpp:316-357): the on-offer
  // conversation when the action carries one, else its dialog text (the
  // MissionOfferDialog's Accept/Decline pair, DialogPanel.cpp:159-172, :305,
  // :311), else the automatic accept (Mission.cpp:1352-1356). The action's
  // GameAction half (logs, conditions, marks, fails) runs when the offer
  // shows (MissionAction.cpp:356 — action.Do follows the panel push).
  // Returns whether the offer produced UI — a silent auto-accept returns
  // false and the caller's step loop offers the next mission.
  private async offerMission(pool: MissionPool, mission: Mission): Promise<boolean> {
    if (!this.player.isLoaded()) return false;
    // A relative deadline resolves before the offer shows: the offer text
    // fills <day>/<date> from it (the reference resolves at Instantiate,
    // Mission.cpp:1639-1640).
    await this.resolveMissionDeadline(mission);
    if (!this.player.isLoaded()) return false;
    // The reference's Instantiate list substitutions bake before the offer
    // shows (Mission.cpp:1672-1690), after the origin system's waypoints are
    // resolved (:1528-1538) — the offer text never rides a raw placeholder
    // (SPEC-0040.3).
    if (this.player.systemName) mission.takeWaypoint(this.player.systemName);
    try {
      const index = await loadPlanetSystemIndex((m) => console.warn(m));
      mission.fillTextSubstitutions((planet) => index.get(planet) ?? planet);
    } catch (err) {
      console.warn(`mission "${mission.name}": list substitutions skipped`, err);
    }

    const conversationNode = mission.onOfferConversationNode
      ?? (mission.onOfferConversation
        ? pool.conversationNodes.get(mission.onOfferConversation) ?? null
        : null);
    const runOfferAction = (): void => {
      if (mission.onOffer) this.player.applyMissionAction(mission, mission.onOffer);
    };
    if (conversationNode) {
      runOfferAction();
      this.showScreen(new ConversationScreen(
        this.audio,
        this.player,
        {
          mode: 'mission',
          mission,
          conversationNode,
          substitutions: pool.substitutions,
          phrases: this.phrases,
          title: this.missionText(mission, mission.title),
          onDone: (endpoint) => this.finishMission(mission, endpoint),
        },
      ));
      return true;
    }
    // No conversation: the action's dialog, when it carries one (the
    // reference's MissionOfferDialog), renders through the same phrase +
    // substitution layer the mission text uses. Named phrase lines draw
    // through the registry; an anonymous phrase falls back to its node text
    // (the phrase hook receives the empty name — documented partial).
    const dialog = mission.onOffer?.dialog;
    if (dialog && !dialog.isEmpty()) {
      const raw = dialog.text(name => {
        if (!name) return '';
        const phrase = this.phrases?.find(name);
        return phrase ? phrase.get() : name;
      });
      const text = this.missionText(mission, raw);
      runOfferAction();
      this.showScreen(new DialogScreen({
        title: this.missionText(mission, mission.title),
        text,
        okLabel: '[ Accept ]',
        cancelLabel: '[ Decline ]',
        onOk: () => {
          void this.finishMission(mission, -1);
        },
        onCancel: () => {
          void this.finishMission(mission, -2);
        },
      }));
      return true;
    }
    // No conversation, no dialog: the reference auto-accepts the offer
    // (Mission.cpp:1352-1356 — MissionCallback(ACCEPT)), then runs the
    // action's GameAction half (MissionAction.cpp:356). The accept carries
    // no UI, so the caller's step loop offers the next mission — the planet
    // menu is already on screen. The compatibility missions fail themselves
    // here (GameAction.cpp:503-504 — the bare fail), lifting them out of
    // the offerable set for the rest of the visit.
    await this.acceptOfferedMission(mission);
    runOfferAction();
    return false;
  }

  // Resolve a mission's relative deadline from the star map (the reference's
  // CacheMissionInformation, Mission.cpp:1323, 1639-1640): the jump count
  // from the source planet's system to the destination planet's system,
  // under the player's charted space (computeMissionJumps). When the route
  // is unknown the mission carries no deadline (docs/LIMITS.md).
  private async resolveMissionDeadline(mission: Mission): Promise<void> {
    if (!mission.needsDeadlineResolution()) return;
    const jumps = await this.computeMissionJumps(mission);
    if (jumps === null) {
      console.warn(`mission "${mission.name}": deadline unresolved — no charted route from ${mission.source} to ${mission.destination}`);
    }
    mission.resolveRelativeDeadline(this.player.date, jumps);
  }

  // The reference's Instantiate destination fallback (Mission.cpp:1570-1578),
  // applied at offer time: a destination this build cannot land on — an
  // undefined planet, or a nested moon it treats as scenery (System.ts:46-48) —
  // is replaced by the offering planet, so the mission stays completable
  // instead of dead-ending. Landability is the two facts the landing targets
  // and the mission markers already use: a spec in map planets.txt and a
  // top-level named object in map systems.txt. See
  // Mission.resolveDestinationFallback for the full reduction and citations.
  private async applyDestinationFallback(mission: Mission, planet: string): Promise<void> {
    try {
      const [specNames, planetToSystem] = await Promise.all([
        loadPlanetSpecNames((m) => console.warn(m)),
        loadPlanetSystemIndex((m) => console.warn(m)),
      ]);
      const isLandable = (name: string) => specNames.has(name) && planetToSystem.has(name);
      mission.resolveDestinationFallback(planet, isLandable);
    } catch (err) {
      console.warn(`mission "${mission.name}": destination fallback skipped — planet data unavailable`, err);
    }
  }

  // The mission's display text — the substitutions + phrase expansion the
  // reference bakes at Instantiate (Mission.cpp:1652-1690, :1783-1786);
  // the layer lives in MissionText.ts so the headless tests resolve a
  // fired timer action's content against it (U12).
  private missionText(mission: Mission, text: string): string {
    const flag = this.player.flagship();
    return renderMissionText(text, mission, {
      firstName: this.player.firstName,
      lastName: this.player.lastName,
      origin: this.player.planetName ?? '',
      phrases: this.phrases,
      flagship: flag ? { givenName: flag.givenName, modelName: flag.model.name } : null,
    });
  }

  // Resolve a fired timer action's display content (the reference's
  // MissionAction::Do panel push, MissionAction.cpp:319-351) — the
  // headless resolver in MissionText.ts runs the same phrase +
  // substitution layer the mission text uses. The conversation variant
  // carries the pool's file-level substitutions and the loaded phrase
  // registry for the ConversationScreen the flight view hosts.
  private resolveTimerFireDisplay(fire: TimerMissionFire): TimerFireDisplay | null {
    const flag = this.player.flagship();
    const display = resolveTimerFireDisplay(fire.action, fire.mission, {
      firstName: this.player.firstName,
      lastName: this.player.lastName,
      phrases: this.phrases,
      flagship: flag ? { givenName: flag.givenName, modelName: flag.model.name } : null,
      lookupConversation: (name) => this.missionPool?.conversationNodes.get(name) ?? null,
      onWarn: (m) => console.warn(m),
    });
    if (display && display.kind === 'conversation') {
      display.substitutions = this.missionPool?.substitutions;
      display.phrases = this.phrases;
    }
    return display;
  }

  // The mission panel (the reference's MissionPanel): the jobs available
  // here, the accepted missions, their details and the accept/abort flows.
  // The lists are the player's live ones — the screen is rebuilt after an
  // accept or an abort, as the reference's panel updates. The panel re-sorts
  // the job list on open (MissionPanel.cpp:136 — "something could have
  // changed").
  private openMissionScreen(): void {
    this.player.sortAvailableJobs(this.player.planetSystemResolver ?? undefined);
    this.showScreen(new MissionScreen({
      audio: this.audio,
      player: this.player,
      renderText: (mission, text) => this.missionText(mission, text),
      onAcceptAvailable: (mission) => this.acceptAvailableJob(mission),
      onAbort: (mission) => this.confirmAbortMission(mission),
      // The "view on map" jump (owner ask 2026-12-06): the star map opens
      // over the panel, focused on the mission's destination system.
      onViewOnMap: (mission) => { void this.viewMissionOnMap(mission); },
      onBack: () => this.showScreen(this.planetMenuScreen()),
    }));
  }

  // --- the star map over a planet-side surface (the "view on map" jump) -----

  // The map overlay opened from the mission screen — the reference pushes
  // MapDetailPanel over the mission panel, which stays open underneath
  // (MapPanel.cpp's panel stack); this build overlays the map on the current
  // screen and routes every key to it while it is open (handleGlobalKey).
  private mapOverlay: MapScreen | null = null;

  // The mission's destination to the map: the destination planet resolves
  // through the planet→system index, and the map opens centered on that
  // system, where the mission's pointer already marks it (the markers'
  // destination ring, MapPanel::DrawMissions). A destination the index does
  // not resolve opens the plain map. The jump is pinned to the mission
  // screen it came from: if the player left it while the universe loaded,
  // the map does not open over the new surface.
  private async viewMissionOnMap(mission: Mission): Promise<void> {
    if (this.mapOverlay) return;
    const from = this.screen;
    let focusSystem: string | null = null;
    if (mission.destination) {
      try {
        const index = await loadPlanetSystemIndex((m) => console.warn(m));
        focusSystem = index.get(mission.destination) ?? null;
      } catch (err) {
        console.warn(`mission "${mission.name}": the destination system did not resolve`, err);
      }
    }
    if (this.mapOverlay || this.screen !== from) return;
    this.openMapOverlay(focusSystem);
  }

  private openMapOverlay(focusSystem: string | null): void {
    if (this.mapOverlay) return;
    loadUniverse((m) => console.warn(m)).then((universe) => {
      // The player may have left the surface while the universe loaded.
      if (this.mapOverlay || !this.player.isLoaded()) return;
      const map = new MapScreen({
        audio: this.audio,
        player: this.player,
        universe,
        onPlot: (name) => this.plotRoute(name),
        checkDrive: () => this.hasDrive(),
        missionMarkers: () => this.mapMissionMarkers(),
        focusSystem,
        onClose: () => this.closeMapOverlay(),
      });
      this.mapOverlay = map;
      this.app.appendChild(map.element);
      map.mount();
    }).catch((err) => console.warn('the star map failed to load', err));
  }

  private closeMapOverlay(): void {
    if (!this.mapOverlay) return;
    this.mapOverlay.unmount();
    this.mapOverlay = null;
  }

  // The available job's accept — the reference's MissionPanel 'a' → Accept
  // (MissionPanel.cpp:335-338, 1017-1046): the 'a' key is gated on
  // CanAccept (the to-accept conditions plus the cargo and bunk space,
  // Mission.cpp:1055-1071); a space-short accept opens the reference's
  // capacity dialog (sell cargo, fire crew, :1023-1046). This build's hold
  // machinery has neither commodities to sell nor crew to fire, so the
  // shortfall is carried by the blocked message's "<capacity>" text — the
  // same PlayerInfo.capacityText the offer step's blocked pick shows. A
  // mission whose to-accept conditions fail does not accept: the
  // reference's 'a' does nothing there either.
  private acceptAvailableJob(mission: Mission): void {
    if (!mission.toAccept.test()) return;
    if (!this.player.hasSpace(mission)) {
      const blocked = mission.blockedText(this.player)
        .replace('<capacity>', this.player.capacityText(mission));
      const text = this.missionText(mission, blocked);
      this.showScreen(new DialogScreen({
        title: 'Missions',
        text: text || `You do not have the space for this mission.`,
        onOk: () => this.openMissionScreen(),
      }));
      return;
    }
    this.player.acceptJob(mission);
    this.openMissionScreen();
  }

  // The abort confirm — the reference's DialogPanel::CallFunctionIfOk
  // (MissionPanel.cpp KeyDown 'A'): "Abort mission \"<name>\"?".
  private confirmAbortMission(mission: Mission): void {
    this.showScreen(new DialogScreen({
      title: 'Missions',
      text: `Abort mission "${this.missionText(mission, mission.title)}"?`,
      onOk: () => {
        this.player.abortMission(mission);
        this.openMissionScreen();
      },
      onCancel: () => this.openMissionScreen(),
    }));
  }

  // The conversation's endpoint, mapped the way the reference maps it
  // (PlayerInfo::MissionCallback, PlayerInfo.cpp:2784-2841): accept/launch
  // accept, decline/flee decline, defer/depart write nothing (the mission
  // stays offerable — the visit set keeps it from re-popping now). The audit's
  // item 5: defer used to fall into the decline branch.
  private async finishMission(mission: Mission, endpoint: number): Promise<void> {
    if (endpoint === -1 || endpoint === -4) {
      await this.acceptOfferedMission(mission);
    } else if (endpoint === -2 || endpoint === -5) {
      this.player.declineMission(mission);
    } else if (endpoint === -3 || endpoint === -6) {
      // Defer: no condition is written (the mission stays offerable —
      // Mission::Do(DEFER) writes none, PlayerInfo.cpp:2835-2839), the visit
      // set keeps it from re-popping now, and the on-defer action runs
      // (Mission.cpp:383, the DEFER trigger).
      this.offeredThisVisit.add(mission.name);
      if (mission.onDefer) this.player.applyMissionAction(mission, mission.onDefer);
    }
    // Every endpoint lifts the mission out of the available list — the
    // reference's MissionCallback splices it into the accepted list (accept,
    // PlayerInfo.cpp:2803-2820) or pops it (decline / defer, :2831-2839); the
    // cached list mirrors that, so the mission never re-rides this visit's
    // picks. (A deferred mission writes no condition and re-offers at the next
    // landing — the visit boundary rebuilds the list.)
    this.liftFromOfferCache(mission);
    // The conversation pops and the player is back on the surface the offer
    // ran from: the panel that set a return re-opens and re-runs its step
    // (the reference's panel stays open under the offer, ShopPanel.cpp:314-
    // 324; the in-flight loop re-runs over the flight view, MainPanel.cpp:
    // 109-121); with no return set, the planet menu is home — the player
    // never left the planet.
    const ret = this.offerReturn;
    this.offerReturn = null;
    if (ret) {
      ret();
      return;
    }
    this.enterPlanetMenu();
  }

  private async acceptOfferedMission(mission: Mission): Promise<void> {
    await this.resolveMissionDeadline(mission);
    this.player.acceptMission(mission);
    // The mission's `autosave` action (Mission.cpp:238-239 — the parsed
    // mission key this build's Mission.ts reads at :1232-1233): the reference
    // saves right at the conversation accept of a mission that recommends it
    // (PlayerInfo.cpp:2805, 2822-2823 → Autosave(), :5006-5013) — story
    // missions with a high fail chance carry it. The job-board accept path
    // (AcceptJob, PlayerInfo.cpp:2531-2547) does not autosave in the
    // reference, and neither does this one.
    if (mission.autosave) this.autoSave();
    // The reference's Instantiate text substitutions for the waypoint/
    // stopover/mark sets (Mission.cpp:1672-1690) — baked at Instantiate;
    // this model's primary capture rides the offer/instantiate moments
    // (offerMission, instantiateAvailableJobs — SPEC-0040.3), and this
    // accept-time re-capture is idempotent over the same sets: it covers
    // the job-board accept (no offer surface of its own) and any waypoint
    // the accept's resolution cleared since. The planet→system resolver
    // fills the "<name> in the <system name> system" form; a planet the
    // index does not resolve keeps its bare name.
    try {
      const index = await loadPlanetSystemIndex((m) => console.warn(m));
      mission.fillTextSubstitutions((planet) => index.get(planet) ?? planet);
    } catch (err) {
      console.warn(`mission "${mission.name}": waypoint/stopover text substitutions skipped`, err);
    }
  }

  // The job board step — the reference's CreateMissions run at landing
  // (PlayerInfo.cpp:1827-1829 → :4839-4876) and once at game start (New,
  // :287-288): rebuild the planet's available job list. The registry read
  // is the seam below; the planet's JobBoard service gates it; the
  // instantiation's async halves (the destination fallback, the deadline
  // and the jump-scaled payments) run right after, and the sort re-runs
  // once the jump counts land (the SPEED rung reads expectedJumps).
  private async runJobBoardStep(): Promise<void> {
    if (!this.player.isLoaded()) return;
    try {
      const [planet, index] = await Promise.all([
        loadPlanet(this.player.planetName || 'New Boston', this.player.conditions, (m) => console.warn(m)),
        loadPlanetSystemIndex((m) => console.warn(m)),
      ]);
      if (!this.player.isLoaded()) return;
      // The KnowsName mission half (PlayerInfo.cpp:3131-3143) reads the
      // planet→system index through the resolver.
      this.player.planetSystemResolver = (name) => index.get(name);
      // The location world the job list's filter instantiation and the
      // source/destination filters match against (the reference's DistanceMap
      // + planet table are always present at CreateMissions).
      await this.injectPlayerLocation();
      const registry = await this.ensureJobRegistry();
      if (!this.player.isLoaded()) return;
      this.player.createJobs(this.player.planetName, planet.services.has('job board'), registry);
      await this.instantiateAvailableJobs();
    } catch (err) {
      console.warn('job board step failed', err);
    }
  }

  // The job mission registry the availableJobs lifecycle reads — the
  // reference's GameData::Missions() registry (PlayerInfo.cpp:4851). This is
  // coverage #8's whole-tree registry: the mission pool (every mission of the
  // 83-file registry, parsed per run against the live conditions store) IS
  // the reference's GameData::Missions() here. The job files' gates that #6
  // measured as unfaithful now parse and evaluate: the 700 `source` and 523
  // `destination` LocationFilters (LocationFilter.ts), the derived conditions
  // they read (registerGap8Conditions — day/month, cargo/passenger space,
  // credits, salary:, outfit:, combat rating, landing access:, visited,
  // hyperjumps, ...), and the offer-action `require` gates (CanOffer's action
  // check, Mission.cpp:1032-1049, via Mission.canOfferAt). The documented
  // partials remain: the boarding/assisting endpoints parse and gate (a
  // surface would have to carry the boarded ship — the boarding flow is out
  // of this wave), the mission panel's job-board scan (MissionPanel.cpp:213-
  // 235) is unwired (0 data missions carry the location at this pin), and
  // the combat-rating write path (the enemy-DISABLE event) has no counterpart
  // in the traffic model.
  private async ensureJobRegistry(): Promise<Mission[]> {
    return (await this.ensureMissionPool()).missions;
  }

  // The reference's Instantiate tail for the available jobs (Mission.cpp:
  // 1570-1578 destination fallback, :1528-1538 waypoint resolution,
  // :1634 jumps, :1639-1640 deadline, :1672-1690 list substitutions,
  // :1717-1731 action instantiation): the async halves of the reference's
  // synchronous Instantiate — the planet-validity table and the chart are
  // fetches here. The jump estimate is the reference's full-chart greedy
  // walk (CalculateJumps :1796-1842 — SPEC-0040.1), and the list
  // substitutions bake here too (:1672-1690 — SPEC-0040.3): the job list
  // displays before any accept, so the placeholder text must already be
  // filled. The sort re-runs once the counts land.
  private async instantiateAvailableJobs(): Promise<void> {
    const jobs = [...this.player.availableJobs];
    let planetSystem: (planet: string) => string | undefined = (planet) => planet;
    try {
      const index = await loadPlanetSystemIndex((m) => console.warn(m));
      planetSystem = (planet) => index.get(planet) ?? planet;
    } catch (err) {
      console.warn('the planet→system index failed to load — job list substitutions keep bare planet names', err);
    }
    for (const job of jobs) {
      if (!this.player.availableJobs.includes(job)) continue;
      await this.applyDestinationFallback(job, this.player.planetName);
      // The reference's Instantiate waypoint resolution (:1528-1538): a
      // waypoint on the player's system is already visited — the job's
      // list text must not carry it.
      if (this.player.systemName) job.takeWaypoint(this.player.systemName);
      job.fillTextSubstitutions(planetSystem);
      const jumps = await this.computeMissionJumps(job);
      const jumpCount = jumps ?? -1;
      job.expectedJumps = jumpCount;
      job.resolveRelativeDeadline(this.player.date, jumps);
      job.instantiatePayments(jumpCount, job.payload());
    }
    this.player.sortAvailableJobs(this.player.planetSystemResolver ?? undefined);
  }

  // The trip estimate from the player's system to the mission's destination —
  // the input the deadline resolution and the payment formula share (the
  // reference computes both from CalculateJumps, Mission.cpp:1634 — its
  // sourceSystem is player.GetSystem(), :1528/:1634, NOT the mission's source
  // planet: a filter-source job carries no fixed source name). The reference's
  // greedy nearest-first walk over the waypoints, stopover systems and
  // destination, across the WHOLE chart (no knowledge gate — CalculateJumps,
  // Mission.cpp:1796-1842): an uncharted destination estimates like a charted
  // one, so every relative deadline and payload-scaled payment instantiates
  // (SPEC-0040.1/.2). Null only when the player has no system or the
  // destination does not resolve to one.
  private async computeMissionJumps(mission: Mission): Promise<number | null> {
    const from = this.player.systemName || null;
    if (!from || !mission.destination) return null;
    try {
      const [index, universe] = await Promise.all([
        loadPlanetSystemIndex((m) => console.warn(m)),
        loadUniverse((m) => console.warn(m)),
      ]);
      const to = index.get(mission.destination);
      if (!to) return null;
      // The stopovers' systems through the same index — an entry the index
      // does not resolve carries no leg (the marker builder's skip).
      const stopovers: string[] = [];
      for (const planet of mission.stopovers) {
        const system = index.get(planet);
        if (system) stopovers.push(system);
      }
      return estimateTripJumps(universe, from, to, mission.waypoints, stopovers);
    } catch (err) {
      console.warn(`mission "${mission.name}": jump count failed`, err);
      return null;
    }
  }

  // The landing's mission step — the reference's StepMissions on Land
  // (PlayerInfo.cpp:4890-4968): failed missions fail, completable ones
  // complete (payment + the on-complete conversation), visited destinations
  // run their on-visit action and show their dialog — the unique missions'
  // individually, the non-unique ones aggregated with the count note. The
  // job-board step runs where the reference runs CreateMissions — after
  // StepMissions, before the planet panel and its dialogs (PlayerInfo.cpp:
  // 1827-1829). The dialogs run in order, then the planet menu opens —
  // which offers the next mission of the line.
  private async runLandingMissions(): Promise<void> {
    this.offeredThisVisit.clear();
    this.blockedShown.clear();
    // The visit boundary: the offerable list is rebuilt at this landing —
    // the null makes the next pick's step build it for the new planet (the
    // build below runs it now, at landing time).
    this.offerCache = null;
    // The in-flight lists do not survive the landing either (the
    // reference's CreateMissions clears them, PlayerInfo.cpp:4841-4843),
    // and a pending in-flight run is superseded.
    this.invalidateInFlight();
    const events = this.player.checkLanded(this.player.planetName);
    await this.runJobBoardStep();
    // The offer half of CreateMissions runs here too (PlayerInfo.cpp:
    // 4839-4876) — after StepMissions (checkLanded above wrote the completion
    // conditions the build's CanOffer gates read) and before the planet panel
    // opens. Building at landing time puts the visit's `random` rolls at the
    // landing itself — the reference evaluates CanOffer once per Land, not
    // once per offer step.
    await this.buildOfferCache();
    if (events.length === 0) {
      this.enterPlanetMenu();
      return;
    }
    let pool: MissionPool | null = null;
    try {
      pool = await this.ensureMissionPool();
    } catch (err) {
      console.warn('mission pool failed to load', err);
    }

    const steps: LandingStep[] = [];
    // Resolve a visit dialog's text the way the display path has: the
    // inline text or the phrase drawn through the registry, then the
    // mission's substitutions layered (missionText).
    const visitDialog = (event: { mission: Mission; text: string }): string | null => {
      let text = event.text;
      if (!text && event.mission.onVisitPhrase) {
        const phrase = this.phrases?.find(event.mission.onVisitPhrase);
        if (phrase) text = phrase.get();
        else console.warn(`mission "${event.mission.name}": on-visit dialog phrase "${event.mission.onVisitPhrase}" is not in the loaded phrase files — not shown`);
      }
      return text ? this.missionText(event.mission, text) : null;
    };
    for (const event of events) {
      if (event.kind === 'visited') {
        // A unique mission's own visit dialog — the reference pushes it
        // inside Do(VISIT) (MissionAction.cpp:342-351, the isUnique
        // branch; the non-unique dialogs are the aggregated panel below,
        // PlayerInfo.cpp:4936-4954). The substitutions ride on missionText;
        // its ExpandPhrases pass is a no-op over a drawn phrase — Phrase.Get
        // already interpolated the ${...} inside word text.
        const text = visitDialog(event);
        if (text) steps.push({ kind: 'dialog', title: 'Missions', text: [text] });
        continue;
      }
      if (event.kind === 'visit-summary') {
        // The aggregated visit dialog (PlayerInfo.cpp:4948-4954): the
        // winning text of the non-unique missions at this destination,
        // with the count note when more than one stands here.
        const text = visitDialog(event);
        if (text) {
          const others = event.missions - 1;
          steps.push({
            kind: 'dialog',
            title: 'Missions',
            text: [others > 0
              ? `${text}\n\n(You have ${others} other unfinished mission${others > 1 ? 's' : ''} at this location.)`
              : text],
          });
        }
        continue;
      }
      if (event.kind === 'left-behind') {
        // The reference pushes the stopover left-behind dialog during
        // StepMissions (Mission.cpp:1272-1277 — Do(STOPOVER)'s IsLeftBehind
        // gate; the stopover stays, the landing completes nothing).
        steps.push({
          kind: 'dialog',
          title: 'Missions',
          text: 'This is a stop for one of your missions, but you have left a ship behind.',
        });
        continue;
      }
      if (event.kind === 'failed') {
        steps.push({
          kind: 'dialog',
          title: 'Missions',
          text: event.mission.deadline
            ? `You failed to meet the deadline for the mission "${event.mission.title}".`
            : `The mission "${event.mission.title}" failed.`,
        });
        continue;
      }
      // Completed: the on-complete conversation, by name or inline.
      const node = event.conversationNode
        ?? (event.conversationName && pool
          ? pool.conversationNodes.get(event.conversationName) ?? null
          : null);
      if (node) {
        steps.push({ kind: 'conversation', mission: event.mission, conversationNode: node });
      } else if (event.conversationName) {
        console.warn(`mission "${event.mission.name}": on-complete conversation "${event.conversationName}" not found`);
      }
    }
    // The completion feedback (owner ask 2026-12-06): every completion gets
    // a line — the mission's name and the payment it carried — as the last
    // step, over the planet menu. A story mission keeps its conversation AND
    // the line; a payment-only job (the reference completes it silently —
    // RemoveMission just runs the actions, PlayerInfo.cpp:2857) no longer
    // feels silent. The line is the feedback on top of the reference's
    // dialogs, not a replacement for them.
    const completed = events.filter(
      (e): e is Extract<MissionLandingEvent, { kind: 'completed' }> => e.kind === 'completed');
    if (completed.length) {
      steps.push({
        kind: 'toast',
        lines: completed.map(c => missionCompletionNote(
          this.missionText(c.mission, c.mission.title),
          c.mission.onComplete?.paid() ?? 0,
        )),
      });
    }
    this.runDialogQueue(steps, pool);
  }

  // Walk the landing's dialogs one at a time; the planet menu opens after the
  // last one (the reference's dialog panels pop over the PlanetPanel, and the
  // mission offer step runs from the panel). The completion toast is not a
  // dialog: it shows and the walk moves on, the toast fading over whatever
  // surface the walk lands on (the planet menu).
  private runDialogQueue(steps: LandingStep[], pool: MissionPool | null): void {
    const next = (): void => {
      const step = steps.shift();
      if (!step) {
        this.enterPlanetMenu();
        return;
      }
      if (step.kind === 'toast') {
        this.showMissionToast(step.lines);
        next();
        return;
      }
      if (step.kind === 'dialog') {
        this.showScreen(new DialogScreen({ title: step.title, text: step.text, onOk: next }));
        return;
      }
      this.showScreen(new ConversationScreen(
        this.audio,
        this.player,
        {
          mode: 'mission',
          mission: step.mission,
          conversationNode: step.conversationNode,
          substitutions: pool?.substitutions,
          phrases: this.phrases,
          title: this.missionText(step.mission, step.mission.title),
          onDone: next,
        },
      ));
    };
    next();
  }

  // --- the completion feedback toast ────────────────────────────────────────

  // The toast element and its fade timer — the landing's completion lines
  // (missionCompletionNote). The element lives on the body beside the corner
  // HUD: it is not a screen, so the planet menu opening underneath does not
  // replace it, and it never takes the keyboard.
  private missionToastEl: HTMLElement | null = null;
  private missionToastTimer = 0;

  private showMissionToast(lines: string[]): void {
    if (!this.missionToastEl) {
      this.missionToastEl = document.createElement('div');
      this.missionToastEl.className = 'mission-toast';
      document.body.appendChild(this.missionToastEl);
    }
    const el = this.missionToastEl;
    el.innerHTML = '';
    for (const line of lines) {
      const row = document.createElement('div');
      row.className = 'mission-toast-line';
      row.textContent = line;
      el.appendChild(row);
    }
    window.clearTimeout(this.missionToastTimer);
    el.classList.remove('is-shown');
    // The conversation toast's restart trick: a reflow between the classes
    // restarts the fade for a second completion.
    void el.offsetWidth;
    el.classList.add('is-shown');
    this.missionToastTimer = window.setTimeout(() => {
      el.classList.remove('is-shown');
    }, 5000);
  }

  private menuScreen(): MenuScreen {
    const menu = new MenuScreen(this.audio,
      () => this.startNewPilot(),
      () => this.continuePilot(),
      () => this.quit(),
      () => this.saveGame(),
      () => this.openSaveSlots(),
      () => this.continueRecent(),
      () => this.showScreen(this.optionsScreen()),
    );
    menu.setPlayer(this.player.isLoaded() ? this.player : null);
    return menu;
  }

  // The options screen (issue #27, SPEC-0012) — the main menu's Options
  // action opens it; Back (Esc) returns to the menu. The bindings it edits
  // live in src/game/KeyBindings.ts and persist in localStorage; the flight
  // view and the star map read them live, and every new flight screen is
  // built with the bindings in force when it opens.
  private optionsScreen(): OptionsScreen {
    return new OptionsScreen({
      audio: this.audio,
      onClose: () => this.showScreen(this.menuScreen()),
    });
  }

  // The full-registry line — the new-pilot flow's refusal (the slot screen's
  // Delete frees a slot).
  private slotsFullMessage(): string {
    return `All ${SLOT_LIMIT} save slots are full — delete one in Load Game first.`;
  }

  // The silent save — the takeoff auto-save and the mission `autosave`
  // action's save. Gated like the reference's CanBeSaved through canAutoSave
  // (a slot bound, the pilot loaded, in a system, landed); silent per the
  // reference (PlanetPanel::TakeOff just calls player.Save() — no toast on a
  // departure). The scene is where the player is (the takeoff rides the
  // planet menu: 'planet' — the save resumes landed, like the reference's;
  // an in-flight accept reads 'space', and the gate refuses it — issue #29).
  private autoSave(): void {
    if (!canAutoSave(this.player, this.currentSlot, this.resumeScene)) return;
    writeSlot(this.currentSlot!, this.player, this.resumeScene, undefined, this.economy?.snapshot());
  }

  // Save the running game into the CURRENT slot (the reference's
  // PlayerInfo::Save writes the same substance to the pilot's file). Returns
  // null when the save landed, else the refusal message for the menu to
  // report (no pilot, no slot, not landed, storage unavailable — and, in
  // warp, the warp refusal of issue #30 / SPEC-0026 REQ-0026.7).
  private saveGame(): string | null {
    // The warp refusal (issue #30, owner decision 2026-12-10: refuse with a
    // clear message — not the corrupted-save alternative). A save in warp
    // would write a resume-in-space blob with no precise state (SPEC-0013.5),
    // and the owner's rule is that the break is for the fleet view, not the
    // save file.
    if (this.inWarp) return 'You cannot save while in warp — land at a planet first.';
    // The manual save rides the same gate as the silent one — the reference's
    // CanBeSaved gates both (PlayerInfo.cpp:5621-5624): no save while not
    // landed (issue #29).
    if (!canAutoSave(this.player, this.currentSlot, this.resumeScene))
      return 'Could not save — the storage or the slot is unavailable.';
    // The economy snapshot rides the blob (the reference's GameData::Save
    // writes the supplies and the purchases into the same save file,
    // GameData.cpp:384-415).
    return writeSlot(this.currentSlot!, this.player, this.resumeScene, undefined, this.economy?.snapshot())
      ? null
      : 'Could not save — the storage or the slot is unavailable.';
  }

  // --- the save-slot screen (the reference's LoadPanel is the content model) ---

  // Load Game opens the slot screen: one row per slot (Load / Download /
  // Delete), plus Upload. The screen re-reads the registry after a delete or
  // an upload; a successful load swaps it for the resumed game.
  private openSaveSlots(): void {
    this.showScreen(new SaveSlotsScreen({
      audio: this.audio,
      getSlots: () => listSlots(),
      onLoad: (slotId) => this.loadSlot(slotId),
      onDownload: (slotId) => this.downloadSlot(slotId),
      onDelete: (slotId) => { deleteSlot(slotId); },
      onUpload: (file) => this.uploadSlot(file),
      onBack: () => this.showScreen(this.menuScreen()),
    }));
  }

  // Continue with no pilot in memory — the most recently saved slot (the
  // reference's recent.txt, PlayerInfo.cpp:624, :649).
  private async continueRecent(): Promise<string | null> {
    const slotId = recentSlotId();
    if (!slotId) return 'No saved game found.';
    return this.loadSlot(slotId);
  }

  // Download a slot as a JSON file — the blob as-is, the file name sanitized
  // from the pilot name and the in-game date (the reference names its save
  // files after the pilot, PlayerInfo.cpp:641).
  private downloadSlot(slotId: string): void {
    const blob = readSlot(slotId);
    if (!blob) return;
    const info = listSlots().find(s => s.id === slotId);
    const name = info?.name ?? [blob.pilot.firstName, blob.pilot.lastName].filter(Boolean).join(' ');
    const fileName = slotFileName(name, blob.date);
    const url = URL.createObjectURL(new Blob([encodeSave(blob)], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    // The revoke rides a beat — a synchronous revoke can cancel the download
    // in some browsers.
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // Upload — a save file read, parsed and validated (the version + the shape,
  // through importSlot), imported as a NEW slot (a colliding display name
  // takes a numeric suffix). A malformed or foreign-version file reports
  // clearly and imports nothing.
  private async uploadSlot(file: File): Promise<string | null> {
    let text: string;
    try {
      text = await file.text();
    } catch {
      return 'The file could not be read.';
    }
    const result = importSlot(text);
    if (result.ok) return null;
    switch (result.reason) {
      case 'version':
        return 'That save was written by a different version of the game.';
      case 'full':
        return this.slotsFullMessage();
      case 'unavailable':
        return 'The browser\'s storage is unavailable.';
      default:
        return 'That file is not a valid Boundless Sky save.';
    }
  }

  // Load a slot: resolve the blob against the game data (the ship models,
  // the start scenario and the accepted missions — the reference's
  // PlayerInfo::Load reads the same nodes against GameData), apply it, bind
  // the slot as the current one, and resume the game at the saved system.
  // Returns a status message on failure, null when the game resumed (the
  // calling screen is replaced either way).
  private async loadSlot(slotId: string): Promise<string | null> {
    const blob = readSlot(slotId);
    if (!blob) return 'That save slot could not be read.';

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
        // The ship hold's mission allocations re-attach (the reference
        // distributes the off-world ships' saved allocations at load,
        // PlayerInfo.cpp:587-588); the reservation maps are rebuilt from the
        // restored mission list right after (syncMissionCargo, below), which
        // prunes any allocation the restored missions do not carry.
        hold: createShipHold(model, entry.hold),
        // The hired crew count; a blob without it loads the required-crew
        // default (SPEC-0043's starting state).
        crew: entry.crew ?? Math.max(1, model.requiredCrew),
      });
    }

    const start = data.starts.find(s => s.getIdentifier() === blob.startIdentifier) ?? null;
    // The blob's reputations apply into the live politics (applySaveBlob —
    // the reference's ApplyChanges writes the saved reputations to the
    // governments after Load, PlayerInfo.cpp:3817-3819): resolve the
    // memoized politics first so the write has its model in hand. The
    // restored player's "reputation: " provider reads the same instance
    // (the reference's Load re-registers the derived conditions against the
    // same GameData politics — PlayerInfo.cpp:330); the field survives the
    // apply's clear() the way wirePolitics leaves it.
    try {
      this.player.politics = await this.ensurePolitics();
    } catch (err) {
      console.warn('save load: the politics failed to load', err);
    }
    applySaveBlob(this.player, blob, { ships, start });

    // The accepted missions re-parse against the restored conditions (the
    // reference's Load reads mission nodes the same way): the pool resolves
    // them by name. A mission the data no longer defines drops — its
    // conditions still restored.
    let pool: MissionPool | null = null;
    try {
      pool = await this.ensureMissionPool();
    } catch (err) {
      console.warn('mission pool failed to load', err);
    }
    for (const name of blob.missions) {
      const mission = pool?.missions.find(m => m.name === name) ?? null;
      if (!mission) {
        console.warn(`save load: accepted mission "${name}" is not in the data — dropped`);
        continue;
      }
      // The reference pauses an active-but-invalid mission on load
      // (PlayerInfo.cpp:3960-3964 — "effectively pausing them until necessary
      // data is restored"); this build has no inactive list, so it drops the
      // mission with a warning (its conditions still restored above). An
      // invalid mission is one whose stock-conversation reference dangles
      // (Mission.invalidReason) — a data change since the save.
      if (mission.invalidReason !== null) {
        console.warn(`save load: accepted mission "${name}" is invalid (${mission.invalidReason}) — dropped`);
        continue;
      }
      if (!this.player.acceptedMissions.some(m => m.name === mission.name)) {
        this.player.acceptedMissions.push(mission);
      }
      // The NPCs re-instantiate like the timers: the home system and the
      // "<npc>"/"<npc model>" substitutions are deterministic from the data
      // (the reference persists them through NPC::Save). The reference keys
      // the home on the accept-time origin system; this re-derives it from
      // the loaded position.
      mission.instantiateNPCs(this.player.systemName);
      // The runtime state re-attaches to the re-parsed mission (the
      // reference writes it inside the mission node, Mission::Save — the
      // npc nodes and the waypoint/stopover/mark sets, Mission.cpp:561-
      // 597): the spawn latches and the ships' scars first, then the
      // progress and the performed on-enter/on-land markers, then the
      // tracked-system recalculation (the reference recalculates rather than
      // persists, PlayerInfo.cpp:542-550) — all before the restored game's
      // first step or offer.
      applyMissionState(mission, blob.missionProgress?.[name], blob.missionNpcs?.[name]);
      // The resolved deadline comes back with the mission (the reference
      // writes it into the save file, Mission::Save). An accepted mission is
      // not offered again — its ": offered" condition already says so.
      const saved = blob.missionDeadlines?.[name];
      if (saved && !mission.deadline) {
        mission.deadline = new GameDate(saved.day, saved.month, saved.year);
      }
      // The timers' elapsed frames and completion come back with the mission
      // (the reference writes them inside the mission node, Mission::Save →
      // MissionTimer::Save — see SaveLoad's missionTimers note for the
      // completed-timer reduction). The entries align with the re-parsed
      // mission's timer order; entries past the re-parsed count are ignored
      // (a data change between save and load).
      const savedTimers = blob.missionTimers?.[name];
      if (savedTimers) {
        for (let i = 0; i < Math.min(savedTimers.length, mission.timers.length); i += 1) {
          mission.timers[i].elapsed = savedTimers[i].elapsed;
          if (savedTimers[i].complete) mission.timers[i].complete = true;
        }
      }
    }
    // The available job list resumes as it was saved (the reference's Load
    // reads the "available job" nodes, PlayerInfo.cpp:476-477, :5246-5247 —
    // a freshly loaded player does not run CreateMissions, :1829, so the
    // saved list stands until the next landing). The rolled counts and the
    // resolved deadline come back with the jobs (Mission::Save writes the
    // instantiated values); a job the data no longer defines drops, like an
    // unknown accepted mission above.
    for (const entry of blob.availableJobs ?? []) {
      const mission = pool?.missions.find(m => m.name === entry.name) ?? null;
      if (!mission) {
        console.warn(`save load: available job "${entry.name}" is not in the data — dropped`);
        continue;
      }
      if (entry.passengers !== undefined) mission.passengers = entry.passengers;
      if (entry.cargoSize !== undefined) mission.cargoSize = entry.cargoSize;
      if (entry.deadline && !mission.deadline) {
        mission.deadline = new GameDate(entry.deadline.day, entry.deadline.month, entry.deadline.year);
      }
      if (!this.player.availableJobs.some(m => m.name === mission.name))
        this.player.availableJobs.push(mission);
    }
    // The cargo/passenger reservations are a pure function of the accepted
    // missions — rebuilt from the restored list (the reference persists
    // off-world mission cargo directly, PlayerInfo.cpp:5209-5244).
    this.player.syncMissionCargo();

    // The universe economy resumes as it was saved (the reference's GameData
    // Load reads the supplies and the "purchases" block back, GameData.cpp:
    // 352-370) — the saved supplies overwrite the fresh state, the deferred
    // purchases re-arm.
    if (blob.economy) {
      const economy = await this.ensureEconomy();
      economy?.applySnapshot(blob.economy);
    }

    // The slot is bound from here on — the resumed game's takeoff auto-
    // saves, the menu's Save and the mission `autosave` action all write it.
    this.currentSlot = slotId;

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
  // screen's keys (FlightScreen: m/Escape/j/l/t/h/x/z/+/-/wasd/arrows;
  // MenuScreen: Enter/s/l/q; the planet menu: i/s/o/d/r; the shops:
  // b/s/arrows/Enter/Escape/L). The overlay lives on the body beside the
  // corner HUD, so the game keeps running behind it.
  //
  // The gate (SPEC-0046 REQ-0046.3): the menu exists only while the cheats
  // flag is on — the Player Info panel's checkbox. Flag off, F2 is inert: no
  // open, no creation.
  private toggleCheatMenu(): void {
    if (!cheatMenuAllowed()) return;
    if (!this.cheatMenu) {
      this.cheatMenu = new CheatMenuScreen({
        audio: this.audio,
        player: this.player,
        ensurePolitics: () => this.ensurePolitics(),
        ensureGovernments: () => this.ensureGovernments(),
        loadShips: () => loadShipCatalog((m) => console.warn(m)),
        // The warp action's jump (SPEC-0044) — the existing system-entry
        // path below, not a second entry mechanism.
        onWarp: (name) => this.debugWarpToSystem(name),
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
    // The star map overlay (the "view on map" jump) is modal over the
    // planet-side surface: every key is the map's while it is open — the
    // surface underneath hears nothing.
    if (this.mapOverlay) {
      this.mapOverlay.handleKey(event);
      return;
    }
    if (this.screen && this.screen.handleKey(event)) return;
  }
}
