// The flight view — the ship flies through the system with the reference's
// models: fixed 60 Hz steps, momentum, drag only while thrusting, the
// reference's turn/thrust derivation (FlightSim), the reference's placement of
// the system (SystemScene, animated asteroids), and the reference's command
// model for the player:
//   - click a planet → target it (the reference's orbit-view click:
//     Engine.cpp sets the flagship's target stellar); click it again, or
//     double-click it, or press L → the LAND autopilot: MoveToPlanet to the
//     target + land once CanLand() (AI.cpp's autopilot LAND branch). The
//     click-again/double-click/L descent over the planet carries CanLand's
//     speed gate (speed < 1 u/step, Ship.cpp:2947-2963) — the owner-reported
//     "ships taking off instantly land" — plus the takeoff grace: the
//     departure planet cannot be landed on until the ship has left its
//     radius (a deliberate deviation from the reference's zoom-window takeoff
//     gate, Ship.cpp:1758-1761/:2968-2975 — see takeoffGraceActive);
//   - Shift+S → the STOP command: the reference's Stop order runs until the
//     ship is stopped (AI.cpp's autopilot STOP branch);
//   - the held S/Down reverse key runs the reference's AI::Stop orientation
//     while the ship moves (stopCommand) — the fastest stopping path, the
//     reverse thrusters included when they are quicker — and latches into
//     pure reverse thrust (backing up) once stopped (reverseKeyCommand);
//   - click a warp destination, or press J → the JUMP command: the
//     reference's PrepareForHyperspace maneuvers (out of the departure
//     distance, slow below the jump speed, facing the target system) and the
//     jump starts when IsReadyToJump() (Ship.cpp DoInitializeMovement);
//   - any manual thrust/turn key cancels the autopilot (the reference's
//     ShouldCancelAutopilot) — the target stays.
// The ship orders (issue #26 / SPEC-0018): with a ship targeted, the HUD's
// orders cluster offers Destroy / Incapacitate / Board — the ship's AI flies
// the order (the owner: "make my current ship behave like an AI"; the
// reference never auto-flies the player's ship in combat). Destroy pursues
// and fires until the target is destroyed (the FIGHT order's finish-off
// semantics, AI.cpp:608-612); Incapacitate fires until the target is
// disabled, then holds; Board carries CanBoard's gate (AI.cpp:95-105) and
// the reference's docking maneuver (Ship.cpp:5662-5700) — the friendly arm
// repairs (Ship.cpp:2424-2430), the enemy arm's outcome is stubbed (issue
// #31 sequences the parley after this lands). Any manual maneuver input
// cancels the order, as it cancels the autopilot.
// The pointer scheme (the owner-reported defects 3+4): a press on the map
// (off a planet, ship or asteroid) is a pending tap until the hold threshold
// (~220 ms) passes or the pointer drags — a tap is a click (target/select),
// never steering judder; an activated hold turns the ship toward the held
// point ONLY (never thrust — thrust stays W/Up; on touch a second finger adds
// thrust, the owner's two-finger gesture). Planets, ships and asteroids are
// click surfaces, never steering. Asteroid clicks select the rock (the
// reference's NEAREST_ASTEROID command has no player-side consumer in this
// build — no mining).
// The thruster flames (defect 5 — the owner: "no thruster flame behind my
// ship", then "the flame on my scout doesnt sem properly centered"): the
// reference's engine flares (DrawFlareSprites, Ship.cpp:174-195, scaled by
// ScaledFlareCurve's ThrustHeldFraction) at the hull's ENGINE POINTS — the
// ship files' "engine"/"reverse engine"/"steering engine" lines (Ship.cpp:
// 547-586, parsed in src/game/Ship.ts). The Scout declares two stern engines
// (human/ships.txt:3591-3592) and the reference flares at both; a hull that
// declares no engine points draws nothing in the reference (Ship.cpp:2206-
// 2220), so this build keeps the old generic per-kind flame as a fallback
// for the kinds a hull does not declare (documented at the flame block).
// The HUD's new pieces (the owner's UI batch): the bottom bar is restyled
// into game-HUD segments with the status as bars (shields/hull meters, the
// armament chips) and the long hint collapsed behind a help toggle; the
// reference's MiniMap (MiniMap.cpp, drawn at the hud's "mini-map" point,
// interfaces.txt:1475) rides the top center; the reference's radar (Radar.cpp
// + Engine.cpp's FillRadar, drawn at the hud's "radar" point — ships as
// status-coloured dots, stellar objects as rings, the seen neighbours as rim
// pointers) rides the top left; planet labels carry the reference's
// PlanetLabel richness (font 18 name, font 14 government, ring + leader
// line + distance fade, PlanetLabel.cpp:93-132).
// The hyperspace effects are the reference's (Engine.cpp:1165-1176 +
// shader/StarField.cpp:186-231): while the ship is in hyperspace the starfield
// stretches into streaks along the direction of travel, intensity ramping with
// the hyperspace percentage (0→1 over the 100 entry frames, 1→0 over the exit
// deceleration), and the departure sound (sounds/hyperdrive.wav) plays the
// moment the ship begins entering hyperspace. The flagship's own sprite
// distortion in those phases — the skew/stretch along the heading, fade and
// glow (warpStretch) — is beyond the reference: a deliberate deviation the
// owner asked for (issue #5, DESIGN.md §10, SPEC-0010), driven by the same
// hyperspace percentage.
// Not modeled (docs/LIMITS.md): jump fuel cost, landing accessibility/politics
// checks. Mission NPC ships are placed here (spawnMissionNpcs — the reference's
// Engine::Place, Engine.cpp:368-443): the intro line's escort convoys follow
// the player and the pirate blocks engage through the traffic combat AI;
// destroys and disables route into the mission's NPC gates (src/game/NPC.ts).
// Weapons are implemented (src/game/Weapons.ts — the reference's firing/
// projectile/damage models; Tab fires, the reference's primary-weapon key):
// the player's installed weapon outfits fire, projectiles and beams hit
// traffic ships and asteroids, and destroyed ships explode. A traffic ship
// whose hull drops below its minimum-hull threshold (Ship.cpp:4660-4677) is
// DISABLED, not destroyed (wave 2): it drifts to a stop, stops fighting and
// mining, answers hails from its government's disabled pools, and the
// player's disable writes the combat rating (PlayerInfo.cpp:2891-2901) and
// routes the NPC gates. Traffic harvesting is live (wave 2, item 3 —
// src/game/Harvest.ts + src/game/Traffic.ts stepMining/stepHarvestChase):
// mining-personality ships mine minables with their weapons, harvests-
// personality ships chase the flotsam into their own holds. The effects are
// shader-drawn on a WebGL layer over the map (src/render/EffectsLayer.ts).
// Recorded gaps: no ammunition consumption (no cargo model), and no
// game-over flow beyond the reference's destroyed message. Turrets aim at
// the current target and fire along the aim (src/game/Weapons.ts's aimTurrets
// — the reference's AI::AimTurrets, reduced as its header records).
// Traffic return fire is implemented (src/game/TrafficCombat.ts — the
// reference's attack AI): hostile traffic turns, approaches and shoots, so
// the player's damage pipeline is live. The personality catalog is wired
// beyond the intro scale (wave 4A — src/game/Personality.ts): the combat
// AI's target choice runs the reference's FindTarget modifiers (nemesis,
// merciful, disables, plunders, hunting, vindictive — AI.cpp:1554-1727),
// the retreat decision runs ShouldFlee (AI.cpp:350-370, :918-957), and the
// stay / launch / mining gates read the catalog (AI.cpp:373-377,
// Engine.cpp:308-320, AI.cpp:1066).

import { createScreen, playEnter, type Panel } from './Panel';
import { MapScreen } from './MapScreen';
import { PlayerInfoScreen } from './PlayerInfoScreen';
import {
  type CommandId,
  bindingMatches,
  keyBindings,
  keyLabels,
  normalizeKey,
} from '../game/KeyBindings';
import { DialogScreen } from './DialogScreen';
import { ConversationScreen } from './ConversationScreen';
import { TouchControls } from './TouchControls';
import { showTouchControls } from '../util/device';
import { loadUniverse, type UniverseEntry } from '../data/UniverseData';
import { loadSystem } from '../data/SystemData';
import { explosionSoundKey, weaponSoundKey, type Audio } from '../audio/Audio';
import type { PlayerInfo } from '../game/PlayerInfo';
import {
  blinkMissionIndicator,
  MAX_MISSION_POINTERS_DRAWN,
  type MapMissionMarker,
} from '../game/MissionMap';
import type { Planet } from '../game/Planet';
import type { System, SystemPlanet } from '../game/System';
import type { EnginePoint } from '../game/Ship';
import { PLAYER_GOVERNMENT } from '../game/Politics';
import {
  WeaponSystem,
  createWeaponMounts,
  loadWeaponInfos,
  regenerateShields,
  isSpecialWeapon,
  type Combatant,
  type OutfitWeaponInfo,
  type WeaponEvent,
} from '../game/Weapons';
import { EffectsLayer, weaponGlowColor, type ProjectileView } from '../render/EffectsLayer';
import {
  stepScene,
  type ScenePlacement,
  type AsteroidInstance,
  type PlanetPlacement,
  type MoonPlacement,
} from '../game/SystemScene';
import {
  stepTraffic,
  makeSwarmShip,
  assembleTrafficShip,
  trafficGivenName,
  crossesDisabledBoundary,
  minimumHullFor,
  isCarriableHull,
  TRAFFIC_EXIT_RADIUS,
  type TrafficShip,
  type TrafficMinable,
  type TrafficFleetTick,
  type TrafficVisual,
  type TrafficStepContext,
} from '../game/Traffic';
import { stepCaptainRepair } from '../game/CaptainRepair';
import {
  applyRepairPart,
  asteroidFamily,
  boardApproachSteer,
  boardDecision,
  ASTEROID_BOARD_RADIUS,
  boardClosingSpeed,
  canBoardAsteroid,
  depletedRockDeparts,
  inSystemMinerals,
  initMineState,
  jobShouldCancel,
  mineRoll,
  pickMineableMineral,
  pickScavengeMineral,
  rollScavenge,
  SCAVENGE_AMOUNT,
  spawnDebrisFragments,
  startAsteroidJob,
  stepAsteroidJob,
  stepMineShieldDecay,
  stepDebrisFragments,
  STEPS_PER_SECOND,
  similarInSystemMinerals,
  stepTethered,
  type AsteroidJob,
  type AsteroidJobKind,
  type CrewAssignment,
  type DebrisFragment,
  type MineState,
} from '../game/AsteroidOps';
import { SHIP_EVENT, type NPC, type NpcShip } from '../game/NPC';
import type { Mission } from '../game/Mission';
import type { GameAction } from '../game/GameAction';
import type { InstalledOutfit } from '../game/ShipInfo';
import {
  AIM_TOLERANCE_DEG,
  angleDelta,
  facingToward,
  healthFraction,
  noCombatState,
  shouldFlee,
  stepTrafficCombatAI,
  type CombatantView,
  type TrafficCombatState,
} from '../game/TrafficCombat';
import {
  BOARD_APPROACH_RADIUS,
  BOARD_APPROACH_SLOW,
  type ShipOrder,
  type ShipOrderKind,
  type ShipOrderPhase,
  attackOrderAim,
  attackOrderStep,
  boardDockStep,
  boardGate,
  canBoardTarget,
  initialOrderPhase,
  orderFireGate,
  orderStatusText,
  repairFriendlyTarget,
} from '../game/ShipOrders';
import {
  type LockRangeState,
  type TargetLockView,
  approachLockInput,
  lockStatus,
  targetLockAssistInput,
} from '../game/TargetLock';
import { Personality } from '../game/Personality';
import {
  alliesPresent,
  resolveParley,
  type ParleyDemand,
} from '../game/Parley';
import { loadFleetDefinitions, loadShipCatalog } from '../data/FleetData';
import { loadPhrases } from '../data/PhraseData';
import { loadOutfitCatalog } from '../data/OutfitterData';
import { loadGovernments, type GovernmentInfo } from '../data/GovernmentData';
import { raidFleetsFor, npcLaunchesWithPlayer, type FleetLinkDir, type FleetPlanetInfo } from '../game/Fleets';
import { Politics } from '../game/Politics';
import { hail, playerHailSubstitutions } from '../game/Hails';
import type { ShipInfo } from '../game/ShipInfo';
import type { TimerActivationContext } from '../game/MissionTimer';
import type { TimerMissionFire } from '../game/PlayerInfo';
import type { TimerFireDisplay } from '../game/MissionText';
import { resolveTimerFireDisplay } from '../game/MissionText';
import {
  createFlightState,
  stepFlight,
  canLand,
  flyTo,
  stopCommand,
  reverseKeyCommand,
  isReadyToJump,
  prepareForHyperspace,
  facingUnit,
  stepsToDegrees,
  degreesToSteps,
  speedOf,
  hyperspaceExit,
  hyperspaceExitVelocity,
  extraHyperArrivalDistance,
  HYPERSPACE_ENTRY_STEPS,
  HYPERSPACE_ACCEL,
  HYPERSPACE_EXIT_DISTANCE,
  type FlightState,
  type FlightInput,
  type JumpContext,
  NO_INPUT,
} from '../game/FlightSim';
import {
  createMinableStates,
  applyMinableHit,
  rollPayloadDrops,
  spawnFlotsam,
  stepFlotsam,
  canPickUp,
  transferFlotsam,
  flotsamPickupRadius,
  trafficHoldFree,
  type MinableInstance,
  type FlotsamItem,
} from '../game/Harvest';
import type { MinableInfo, HarvestOutfit } from '../data/MinablesData';
import { asteroidSpriteFrame0, contentUrl, planetSpriteFrame0, shipSpriteFrame0, starSpriteFrame0 } from '../util/content';
import { MassString } from '../util/Format';

// A fired mission action awaiting its display panel — a timer fire (the
// app's resolver hosts it) or an NPC on-trigger fire (the view resolves it
// itself; the two share the overlay queue).
type QueuedMissionFire = TimerMissionFire | { mission: Mission; action: GameAction };

// A landable planet — a named world in the current system, with its spec. The
// spec is null only for the synthetic center spawn of a system with no planets
// at all (never landable; landing targets always carry a spec).
export interface LandableTarget {
  planet: SystemPlanet;
  spec: Planet | null;
}

// One thruster flame slot — an engine point's outer (+ core, for the thrust
// kinds) path pair, or the generic fallback anchor for a kind the hull
// declares no points for (buildFlames).
interface FlameSlot {
  kind: 'forward' | 'reverse' | 'steering';
  steeringSide: 'left' | 'right' | 'none';
  outer: SVGPathElement;
  core: SVGPathElement | null;
  // The parsed engine point (world units — halved at parse, Ship.cpp:559-
  // 560), or null for the generic fallback.
  point: EnginePoint | null;
  fallback: 'stern' | 'bow' | 'side-left' | 'side-right';
  fallbackFacing: number;
  fallbackGimbal: number;
  // The flare's max length/half-width in world units (the reference's flare
  // sprite sizes; the per-point zoom multiplies them). The core rides a
  // smaller pair (the old generic sizes, kept).
  maxLen: number;
  maxWid: number;
  coreMaxLen: number | null;
  coreMaxWid: number | null;
}

// One planet's label — the reference's PlanetLabel layer (PlanetLabel.cpp):
// the ring arcs around the planet, the leader line out to the text, the name
// (font 18) and the government line (font 14) below it. Screen-space: the
// ring scales with the view zoom, the text does not.
interface PlanetLabelView {
  group: SVGGElement;
  arcs: SVGPathElement[];
  leader: SVGLineElement;
  name: SVGTextElement;
  government: SVGTextElement;
  // The label direction (degrees, 0 = up, clockwise — the reference's Angle
  // convention, Angle.cpp:49) from LINE_ANGLES.
  angle: number;
  // The government string the label last printed (change detection — the
  // geometry itself rides every frame: the planets orbit).
  lastGovernment: string;
}

// One planet's sprite + its label view (null for scenery worlds).
interface PlanetElEntry {
  el: SVGImageElement;
  label: PlanetLabelView | null;
  placement: PlanetPlacement;
  sw: number;
  sh: number;
  last: string;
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
  // The harvesting definitions (harvesting.txt): the minables' hull/payload
  // state the mining hits read (src/game/Harvest.ts) and the harvest outfits
  // the flotsam carries (mass, sprite, the "minable" sell filter).
  minableDefs: Map<string, import('../data/MinablesData').MinableInfo>;
  harvestOutfits: Map<string, import('../data/MinablesData').HarvestOutfit>;
}

export interface FlightScreenOptions {
  audio: Audio;
  player: PlayerInfo;
  // The player's live politics — the app's memoized instance (Game's
  // ensurePolitics: the one Politics the service gate, the cheats menu and
  // the mission reputation writes share). The traffic hostility checks read
  // it, so a mission's reputation write is visible in the sky — the
  // reference's politics is the GameData singleton every reader consults
  // (GameData.cpp:193 area, Government.cpp:948-980).
  politics: Promise<Politics>;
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
  // The star map's mission markers (the reference's MapPanel::DrawMissions):
  // one per accepted mission's destination system.
  getMissionMarkers?: () => Promise<MapMissionMarker[]> | MapMissionMarker[];
  // Resolve a fired timer action's display content (the reference's
  // MissionAction::Do pushes the conversation panel or the dialog,
  // MissionAction.cpp:319-351). Null/absent: the fire's GameAction half
  // still ran (the player stepped it) — only the display is skipped. The
  // returned descriptor is hosted as an overlay over the flight view, the
  // way the star map is (the engine keeps simulating underneath).
  resolveTimerFire?: (fire: TimerMissionFire) => TimerFireDisplay | null;
  onLand: (spec: Planet, system: System) => void;
  // The jump: (destination system, destination planet — null when the course
  // was plotted on the star map and no travel destination was picked, the
  // ship's facing and speed at the moment of the jump).
  onWarp: (system: System, planetName: string | null, facingDeg: number, speed: number) => void;
  // The warp-state report (issue #30 / SPEC-0026 REQ-0026.7): the app's
  // save gate reads it to refuse a save in warp with a clear message. True
  // when the hyperspace sequence begins (the jump entry, or an arrival
  // screen's exit phase — the warp carries across the onWarp handover),
  // false when the exit completes. The handover itself does not clear it.
  onWarpStateChange?: (inWarp: boolean) => void;
  // The Eden wormhole's approach trigger (SPEC-0046 REQ-0046.5): fires when
  // the flagship comes within the wormhole object's radius — (the wormhole
  // planet, the ship's facing and speed at the trigger). The app runs the
  // travel. Absent: a system's wormhole object is scenery.
  onWormhole?: (planet: SystemPlanet, facingDeg: number, speed: number) => void;
  onMenu: () => void;
  // Whether the ship is launching from a planet (the reference's takeoff:
  // velocity 1 u/step in a random heading).
  launchedFromPlanet?: boolean;
  // A hyperspace arrival (set after a jump): the ship exits hyperspace
  // 11000 + the system's extra arrival distance from the exit target — the
  // system center when that extra is non-zero, else the target planet
  // (SPEC-0005) — facing `facingDeg`, decelerating from `speed` to the exit
  // velocity.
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

// The nominal world boxes the flight view's <image> elements carry until
// each sprite's natural size replaces them on load (issue #6 / SPEC-0009):
// the placeholder stand-ins ride the same boxes, so a stand-in is the
// right size from the first frame. The boxes are shared with the drawing
// code (buildView / createTrafficEl) so the two cannot drift. Each box is
// the reference's drawn size for a typical sprite of its kind — the
// reference draws every stellar object at half its natural pixels
// (Drawable.h: zoom 1 = half size) — so a stand-in never lies about scale:
// the star box was 220 against a ~44u drawn sun, and at Alhena's 92.4u
// binary separation the two pre-load suns overlapped past their centers
// (the owner's 2026-12-10 report). The bench the owner set: the binary
// suns keep at least one solar span — one sun's width — of edge-to-edge
// clearance (pinned in FlightScreen.test.ts).
export const PLANET_BOX = 90;
export const MOON_BOX = 50;
export const STAR_BOX = 44;
const SHIP_BOX_W = 25;
const SHIP_BOX_H = 35;

// Collision radii in world units. The reference sweeps a projectile against
// the ship's sprite mask (CollisionSet.cpp:188-190) and the asteroid field's
// own masks (AsteroidField.cpp:127-155); one circle per hull and one per rock
// is the labeled stand-in — a ship sprite draws ~25×35 world units at the
// default zoom, an asteroid sprite ~35×35.
const SHIP_RADIUS = 16;
const ASTEROID_RADIUS = 17.5;
// The boarding approach's landing distance (REQ-0030.4, the owner's
// "once we are 'attached' to the asteroid or 'landed on' it, then the menu
// should open"): the rock's radius plus the ship's — the ship's hull at the
// rock's surface, visibly landed, not parked at the board band's edge.
const LAND_HOLD = ASTEROID_RADIUS + SHIP_RADIUS;
// The flotsam box's world radius — the 30px box sprite at the reference's
// half-size draw (SPRITE_WORLD_SCALE). The pickup bound adds the reference's
// radius-5 collection circle around the box (Engine.cpp:2689) — the bound
// itself is Harvest's flotsamPickupRadius (the circular stand-in for the
// reference's sprite-mask sweep).
const FLOTSAM_BOX_RADIUS = 7.5;
// Distant traffic fire fades with distance — the reference's positional
// audio (Audio.ts playAt: inverse-distance gain + pan). This far cap only
// bounds the node count of a swarm; beyond it the gain is under 0.09 —
// inaudible in practice (docs/LIMITS.md). The reference attenuates by
// distance and plays everything.
const TRAFFIC_FIRE_SOUND_CAP = 6000;
// The radius of the ring "entering" NPC ships appear in (the reference's
// Fleet::Enter entry point, Fleet.cpp:459-462: a random point within 1000
// of the system center).
const NPC_ENTRY_RADIUS = 1000;
// The pointer gesture thresholds (defects 3+4): a press on the map is a tap
// until it is held this long or drags this far — the tap-vs-hold window the
// owner's scheme asks for ("a tap = a click (target/select), no steering
// judder; a hold = steer").
const TAP_HOLD_MS = 220;
const TAP_DRAG_PX = 8;
// The pinch threshold (SPEC-0032 REQ-0032.3): a pair of fingers whose
// separation moves past this pinches (zooms); below it the pair keeps the
// two-finger thrust gesture. Thumb-held pairs drift far less than this.
const PINCH_MOVE_PX = 24;
// The target readout's distance is rewritten every frame and flickers while
// the ship or target moves; the readout refreshes at this interval instead
// (display only — the assist and the ring fly on the live state).
const READOUT_THROTTLE_MS = 150;
// The reference's MAX_THRUST_HELD_FRAMES (Ship.cpp:99) — the thruster-held
// frame cap the flame scale reads (ThrustHeldFraction = held / 12, Ship.cpp:
// 3812-3816).
const MAX_THRUST_HELD = 12;

// The mini-map's metrics — the reference's MapPanel constants (MapPanel.cpp:
// 195-200) and the draw point (the hud's "mini-map" point: anchor top,
// center 0 100 — interfaces.txt:1474-1475). The ring radii/widths reduce
// RingShader's annulus (RingShader.cpp:98-101: width = .5 × (1 + out − in),
// radius = out − width): the system ring (6, 3.5) → r 4.25, w 1.75; the
// current system's bright ring (11, 9 — MiniMap.cpp:194) → r 9.5, w 1.5.
const MINI_MAP_LERP_DURATION = 150;
const MINI_MAP_ANCHOR_Y = 100;
const MINI_MAP_OUTER = 6;
const MINI_MAP_INNER = 3.5;
const MINI_MAP_LINK_WIDTH = 1.2;
const MINI_MAP_LINK_OFFSET = 7;
const MINI_MAP_RING_RADIUS = MINI_MAP_OUTER - 0.5 * (1 + MINI_MAP_OUTER - MINI_MAP_INNER);
const MINI_MAP_RING_WIDTH = 0.5 * (1 + MINI_MAP_OUTER - MINI_MAP_INNER);
const MINI_MAP_CURRENT_RING_RADIUS = 11 - 0.5 * (1 + 11 - 9);
const MINI_MAP_CURRENT_RING_WIDTH = 0.5 * (1 + 11 - 9);
// The pointer cap (MAX_MISSION_POINTERS_DRAWN — MissionMap.ts) and the
// pointer's angular step (MISSION_POINTERS_ANGLE_DELTA, MapPanel.cpp:74).
const MINI_MAP_POINTER_ANGLE_DELTA = 30;

// --- the mini-map (the reference's MiniMap.cpp) ------------------------------
// The reference's display gate: Preferences::MinimapDisplay (Preferences.h:
// 119-123, Preferences.cpp:182-183) — off / when jumping / always on, with
// the shipped default "when jumping" (minimapDisplayIndex = 1). This build
// has no preferences screen, so the gate defaults to "always on" — the owner
// asked to SEE the minimap; the other two modes stay one constant away.
export type MinimapDisplayMode = 'off' | 'when-jumping' | 'always';
export const MINIMAP_DISPLAY_MODE: MinimapDisplayMode = 'always';

// MiniMap.cpp:158-164: the base alpha (.5) and the WHEN_JUMPING fade — the
// minimap lingers 300 frames after the jump stops (MiniMap.cpp:72-77) and
// fades over the last 30 (fadeMinimap). 0 = do not draw.
export function minimapDisplayAlpha(
  mode: MinimapDisplayMode, displayMinimap: number, fadeMinimap: number,
): number {
  if (mode === 'off') return 0;
  let alpha = 0.5;
  if (mode === 'when-jumping') {
    if (!displayMinimap) return 0;
    alpha *= Math.min(1, fadeMinimap / 30);
  }
  return alpha;
}

// The linger/fade tick (MiniMap.cpp:104-114): the countdown runs only while
// displayMinimap is up; the fade ramps up once the countdown dips under 30
// and back down while it runs out.
export function miniMapDisplayTick(
  displayMinimap: number, fadeMinimap: number,
): { display: number; fade: number } {
  if (!displayMinimap) return { display: 0, fade: 0 };
  const display = displayMinimap - 1;
  let fade = fadeMinimap;
  if (display < 30 && fadeMinimap) fade -= 1;
  else if (fade < 30) fade += 1;
  return { display, fade };
}

// The target selection (MiniMap.cpp:69-102): jumping or preparing to jump →
// the jump target; otherwise the travel plan's back; a target the flagship
// has reached clears. The linger rule: a new target always replaces, and a
// cleared one only when the minimap is no longer lingering (displayMinimap
// 0) — so a cancelled jump's target lingers a moment.
export function miniMapNextTarget(
  next: string | null,
  currentTarget: string | null,
  currentSystemName: string | null,
  displayMinimap: number,
): string | null {
  if (next !== currentTarget && (next || !displayMinimap)) return next;
  if (currentTarget !== null && currentTarget === currentSystemName) return null;
  return currentTarget;
}

// One mission pointer the minimap draws around a system ring.
export interface MiniMapPointerSlot {
  // The angle slot — 30° × angleIndex, the reference's post-increment
  // counter (MISSION_POINTERS_ANGLE_DELTA, MapPanel.cpp:74; DrawPointer's
  // ++systemCount before the angle, :204-208). The first pointer sits at
  // 30°.
  angleIndex: number;
  // The reference's three pointer colours (interfaces.txt:94-99): the
  // destination's satisfiability rung ("active mission" .2 .7 1. vs
  // "blocked mission" 0. .4 .6), the waypoint kinds' "waypoint" (.1 .2 .9).
  color: 'active' | 'blocked' | 'waypoint';
  // The destination pointer's blink input — the deadline days left
  // (blinkMissionIndicator, MapPanel.cpp:216-230): a blinking pointer keeps
  // its slot (MiniMap.cpp:236-237 — the counter increments, nothing draws)
  // but shows nothing this frame. Null = never blinks (waypoint kinds, or
  // no deadline / a failed mission — the daysLeft 1 default).
  blinkDaysLeft: number | null;
}

// The minimap's pointer selection (MiniMap.cpp:219-268): the accepted
// missions' pointers on one system — the destination (active/blocked by
// satisfiability, the deadline blink), then the four waypoint-coloured kinds
// (waypoint, stopover, marked, tracked), one counter across all of them,
// capped at MAX_MISSION_POINTERS_DRAWN (12). The job pointers the star map
// draws are NOT here — the reference's minimap iterates player.Missions()
// (accepted) only. The markers arrive pre-resolved through the app's
// getMissionMarkers hook (the same MapMissionMarker[] the star map reads);
// the job kinds are filtered out, the order kept.
export function selectMiniMapPointers(
  markers: MapMissionMarker[],
  systemName: string,
): MiniMapPointerSlot[] {
  const slots: MiniMapPointerSlot[] = [];
  let counter = 0;
  for (const marker of markers) {
    if (counter >= MAX_MISSION_POINTERS_DRAWN) break;
    if (marker.system !== systemName) continue;
    if (marker.kind === 'available job' || marker.kind === 'unavailable job') continue;
    if (marker.kind === 'destination') {
      // MiniMap.cpp:230-237: the blink gates the draw, not the slot; the
      // satisfied rung folds in blink.second (daysLeft > 0).
      const ok = marker.daysLeft === null || marker.daysLeft > 0;
      slots.push({
        angleIndex: counter + 1,
        color: marker.satisfied && ok ? 'active' : 'blocked',
        blinkDaysLeft: marker.daysLeft,
      });
    } else {
      slots.push({ angleIndex: counter + 1, color: 'waypoint', blinkDaysLeft: null });
    }
    counter += 1;
  }
  return slots;
}

// The blink phase for a slot (the reference's step — the frame counter the
// minimap steps run on): true while the pointer hides.
export function miniMapPointerHidden(slot: MiniMapPointerSlot, step: number): boolean {
  return blinkMissionIndicator(slot.blinkDaysLeft, step).blink;
}

// --- planet labels (the reference's PlanetLabel.cpp) -------------------------
// The label geometry constants (PlanetLabel.cpp:41-47) and the name/government
// font sizes (:127-129 — FontSet 18 / FontSet 14). The angles are the
// reference's preference order (LINE_ANGLES, :41); this build assigns them
// per-planet by index instead of the reference's overlap search (:174-195) —
// a deterministic spread that keeps neighbouring labels apart.
export const PLANET_LABEL_LINE_ANGLES = [60, 120, 300, 240, 30, 150, 330, 210, 90, 270, 0, 180];
export const PLANET_LABEL_LINE_LENGTH = 60;
export const PLANET_LABEL_INNER_SPACE = 10;
export const PLANET_LABEL_LINE_GAP = 1.7;
export const PLANET_LABEL_GAP = 6;
export const PLANET_LABEL_NAME_FONT = 18;
export const PLANET_LABEL_GOVERNMENT_FONT = 14;
// The distance fade (PlanetLabel.cpp:93-102): the label hides once its ring
// sits 600 px past the screen centre, and its alpha eases from .6 down to
// the .5 cap as it moves out.
export const PLANET_LABEL_MAX_OFFSET = 600;
export function planetLabelAlpha(offset: number): number {
  if (offset >= PLANET_LABEL_MAX_OFFSET) return 0;
  return Math.min(0.5, 0.6 - offset * 0.001);
}

// --- the radar (the reference's Radar.cpp + Engine.cpp's FillRadar) ----------
// The reference DOES draw an in-flight radar — the hud's "radar" element
// (interfaces.txt:1272-1288): the ui/radar scope sprite top-left, the point
// at (128, 128), radius 110, scale .025, pointer radius 130. Stellar objects
// ride as rings (Engine.cpp:2836-2843 over StellarObject::RadarType,
// StellarObject.cpp:118-133), the system's ships as status-coloured dots
// (FillRadar, Engine.cpp:2868-2888, over RadarType, Engine.cpp:85-103), and
// the seen jump neighbours as rim pointers (:2846-2858). The plot is
// camera-relative and world-fixed — north up, not heading-oriented
// (Radar::Draw, Radar.cpp:114-126) — clamped to the rim, so an off-scope
// contact still reads its bearing. The colours are the data's
// (interfaces.txt:139-149).
export const RADAR_SCALE = 0.025;
export const RADAR_RADIUS = 110;
export const RADAR_POINTER_RADIUS = 130;
// The hud point's centre, from the map's top-left corner (the reference's
// sprite "ui/radar" aligns top-left at 0 0; the point centres at 128 128).
export const RADAR_CENTER = 128;
// The target status cluster's centre (SPEC-0035 REQ-0035.2): the reference's
// "target" point centres at 75,315 — below and left of the radar, the same
// hud space (interfaces.txt:1307-1308).
export const TARGET_STATUS_X = 75;
export const TARGET_STATUS_Y = 315;
// The two rings' radii, the reference's proportions (shields 120 across, hull
// 110 — interfaces.txt:1321-1330), in the cluster's local units.
export const TARGET_STATUS_SHIELDS_R = 60;
export const TARGET_STATUS_HULL_R = 53;

// One target-status ring's stroke-dasharray: the filled arc covers the
// fraction of the circumference, the gap the rest, so the ring reads as a
// proportional gauge. Clamped to [0, 1]; a non-finite fraction reads empty.
// Pure, so the gauge math is testable headless (SPEC-0035 REQ-0035.2).
export function targetStatusRingDash(radius: number, fraction: number): string {
  const circ = 2 * Math.PI * radius;
  const f = Number.isFinite(fraction) ? Math.max(0, Math.min(1, fraction)) : 0;
  return `${(f * circ).toFixed(2)} ${circ.toFixed(2)}`;
}

// The radar's scale on small viewports. The reference draws the radar at
// fixed pixels (interfaces.txt:1284-1288: the 256 px sprite centred at
// 128,128, radius 110) — desktop windows are always large enough for that
// to read as a corner instrument, and the reference has no phone layout.
// A phone viewport is not: 256 px is two thirds of a 390 px-wide screen
// (the owner's "the radar covers more than half the screen"). So below a
// 720 px smallest dimension the whole radar group scales down about its
// corner anchor — the sprite still touches the top-left corner and every
// ring, contact and pointer shrinks with it. A documented deviation
// (docs/LIMITS.md); at 720 px and above the factor is 1 and the radar is
// pixel-identical to the reference.
export function radarScaleFactor(width: number, height: number): number {
  const smallest = Math.min(width, height);
  if (!Number.isFinite(smallest) || smallest <= 0) return 1;
  return Math.min(1, Math.max(0.45, smallest / 720));
}

// The radar status colours' kinds (Radar.h:28-37). This build draws the
// ones its data can reach: player/friendly/unfriendly/hostile for ships,
// star/friendly/inactive for stellar objects, special/inactive for the
// neighbour pointers.
export type RadarType =
  | 'player' | 'friendly' | 'unfriendly' | 'hostile' | 'inactive'
  | 'special' | 'anomalous' | 'blink' | 'star';

// The reference's RadarType for a ship (Engine.cpp:85-103), reduced: this
// build's traffic models no energy/heat state (the NeedsEnergy/IsOverheated
// INACTIVE arm beyond the disabled latch) and no "target" personality (the
// BLINK arm). The player's mission NPCs read PLAYER — the reference's
// IsYours/escort arm (Ship::IsYours || (IsEscort && !IsEnemy)): our NPCs fly
// for the player's government.
export function shipRadarType(input: {
  disabled: boolean;
  isYours: boolean;
  governmentIsEnemy: boolean;
  targetsPlayer: boolean;
}): RadarType {
  if (input.disabled) return 'inactive';
  if (input.isYours) return 'player';
  if (!input.governmentIsEnemy) return 'friendly';
  if (input.targetsPlayer) return 'hostile';
  return 'unfriendly';
}

// The nearest-targetable search (SPEC-0036 REQ-0036.1): a missed click picks
// the nearest ship or asteroid within the reach — the two kinds compete on
// distance, the reference's two nearest-target commands' pick rule (keys.txt:16
// "Select nearest hostile ship", :17 "Select nearest asteroid"). Pure so the
// pick is pinned headless; the click's screen→world conversion rides the
// camera in handleClick.
export const NEAREST_CLICK_SNAP_PX = 100;

export function nearestTargetable<T extends { kind: 'ship' | 'asteroid'; x: number; y: number }>(
  candidates: readonly T[],
  point: { x: number; y: number },
  radius: number,
): T | null {
  let best: T | null = null;
  let bestDist = Infinity;
  for (const candidate of candidates) {
    const dist = Math.hypot(candidate.x - point.x, candidate.y - point.y);
    if (dist <= radius && dist < bestDist) {
      bestDist = dist;
      best = candidate;
    }
  }
  return best;
}

// The camera transform inverted (SPEC-0036 REQ-0036.2): the camera is
// translate(rect/2) scale(zoom) translate(-ship) (updateCamera), so a click's
// SVG-local position maps back to the world by subtracting the centre,
// dividing by the zoom and adding the ship. Pure so the inversion is pinned
// headless; the click's own position reads the event against the svg's rect.
export function cameraPointToWorld(
  click: { x: number; y: number },
  camera: { rectWidth: number; rectHeight: number; zoom: number; shipX: number; shipY: number },
): { x: number; y: number } {
  return {
    x: (click.x - camera.rectWidth / 2) / camera.zoom + camera.shipX,
    y: (click.y - camera.rectHeight / 2) / camera.zoom + camera.shipY,
  };
}

// The target's disposition (SPEC-0037 REQ-0037.2): the relation a shot at
// this ship would foul, read from the player's reputation with its
// government — the reference's hostility question (Politics::IsEnemy's
// reputation arm, Politics.cpp:96-97: below zero is the enemy) — with the
// reference's two overrides: an escort flies for the player (the IsYours
// arm, Engine.cpp:98-99), and a ship shooting the player reads hostile
// whatever the number says (the reference's targetsPlayer arm). Pure so the
// ladder is pinned headless. Unlike shipRadarType, a neutral government
// keeps its own rung — the radar ladder collapses it into friendly, and the
// owner's ask is the three-way read (docs: SPEC-0037's Deviations).
export type Disposition = 'hostile' | 'neutral' | 'friendly';

export function targetDisposition(input: {
  isEscort: boolean;
  reputation: number;
  targetingPlayer: boolean;
}): Disposition {
  if (input.isEscort) return 'friendly';
  if (input.targetingPlayer) return 'hostile';
  if (input.reputation < 0) return 'hostile';
  if (input.reputation > 0) return 'friendly';
  return 'neutral';
}

// StellarObject::RadarType (StellarObject.cpp:118-133), reduced to this
// build: the star reads STAR, the named planets are all landable here
// (FRIENDLY — the reference's CanLand arm; landing politics are not modeled,
// docs/LIMITS.md) and the scenery objects carry no planet (INACTIVE). The
// dominated/wormhole/hostile-government arms have no analogue here.
export function objectRadarType(isStar: boolean, named: boolean): RadarType {
  if (isStar) return 'star';
  return named ? 'friendly' : 'inactive';
}

// The ship dot's size (Engine.cpp:2880): sqrt(width + height) × .14 + .5 in
// world units — the sprite's drawn dimensions.
export function radarDotSize(widthWorld: number, heightWorld: number): number {
  return Math.sqrt(widthWorld + heightWorld) * 0.14 + 0.5;
}

// The stellar object's ring size (Engine.cpp:2839): max(2, radius × .03 +
// .5), the ring's inner edge one unit inside (r − 1, Engine.cpp:2837).
export function radarRingSize(radiusWorld: number): number {
  return Math.max(2, radiusWorld * 0.03 + 0.5);
}

// The plot math (Radar::Draw, Radar.cpp:114-126): (position − centre) ×
// scale, clamped to the radius — an off-scope contact rides the rim, keeping
// its bearing. Pure, so the math is testable headless.
export function radarPlot(
  x: number,
  y: number,
  centerX: number,
  centerY: number,
  scale: number = RADAR_SCALE,
  radius: number = RADAR_RADIUS,
): { x: number; y: number; clamped: boolean } {
  const px = (x - centerX) * scale;
  const py = (y - centerY) * scale;
  const length = Math.hypot(px, py);
  if (length > radius && length > 0) {
    const k = radius / length;
    return { x: px * k, y: py * k, clamped: true };
  }
  return { x: px, y: py, clamped: false };
}

// The drawn contact of a radar dot (the reference's ring shader:
// RingShader.cpp Draw/Add with the 4-arg dot form + ring.frag's alpha ramp
// `width - |len - radius|`). A dot is an annulus of radius (size−1)/2 and
// width (size+1)/2, so alpha is 1 out to size−1 and feathers to size: the
// drawn contact is an opaque core of radius size−1 with a halo to size.
// The old hard-edged circle at size/2 read as a speck on the dark scope
// (owner 2026-12-07: "trouble seeing them on radar").
export function radarDotDisc(size: number): { core: number; halo: number } {
  return { core: size - 1, halo: size };
}

// One radar contact's nodes: the group carrying the type's fill, the opaque
// core and the feather halo (radarDotDisc).
type RadarDotGroup = {
  g: SVGGElement;
  core: SVGCircleElement;
  halo: SVGCircleElement;
};

// The warp-in ping artifact (owner design 2026-12-07, beyond parity — the
// reference's radar is silent): a blip born on the rim at the bearing the
// contact arrives from, tweening with ease-out to the contact's plot as the
// ship settles in at its actual location. The fuzz while the tween runs is
// the caller's (random per frame); the tween itself is pure so it is
// testable headless.
export function radarPingPlot(
  t: number,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
): { x: number; y: number } {
  const k = 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
  return { x: fromX + (toX - fromX) * k, y: fromY + (toY - fromY) * k };
}

// The warp-in ping's tween length in frames, and the fade after it lands.
export const PING_TWEEN_FRAMES = 45;
export const PING_FADE_FRAMES = 15;

// The hostile-appearance latch (Engine.cpp:2889-2900): a hostile ship newly
// in the system and targeting the player fires the siren once; the latch
// holds for ALARM_FRAMES (5 s at 60 steps) so a wave of arrivals does not
// strobe it, and clears when no hostile targets the player anymore.
export const ALARM_FRAMES = 300;
export function alarmLatch(
  state: { alarmTime: number; hadHostiles: boolean },
  hasHostiles: boolean,
): { alarmTime: number; hadHostiles: boolean; fire: boolean } {
  if (state.alarmTime > 0)
    return { alarmTime: state.alarmTime - 1, hadHostiles: state.hadHostiles, fire: false };
  if (hasHostiles && !state.hadHostiles)
    return { alarmTime: ALARM_FRAMES, hadHostiles: true, fire: true };
  if (!hasHostiles)
    return { alarmTime: 0, hadHostiles: false, fire: false };
  return { alarmTime: 0, hadHostiles: state.hadHostiles, fire: false };
}

// The flight help panel's groups — keys first, one line per job: the same
// information, HUD register. The jump line states the no-course rule (the
// facing-nearest neighbor, AI.cpp:4889-4911): issue #9 — the choice read
// as random because nothing told the player (SPEC-0007). Exported so the
// unit test pins the line.
//
// The key names read the live bindings (SPEC-0012 REQ-0012.9) — the help
// shows the keys the game actually answers to, not a hardcoded set. An
// unbound command reads "(unbound)" rather than an empty hole in the line.
export function flightHelpGroups(): [string, string][] {
  const K = (command: CommandId): string => keyLabels(command).join(' / ') || '(unbound)';
  return [
    ['flying', `${K('forward')} thrust — ${K('reverse')} reverse (stops the fastest way, then backs up) — ${K('left')} / ${K('right')} turn — ${K('stop')} stop`],
    ['planets', `click a planet to target it — click it again, double-click it, or press ${K('land')} to fly there and land; landing needs you slow (under 60 u/s), and after takeoff you must fly clear of the departure planet first`],
    ['space', `hold off a planet to turn toward the cursor (thrust stays ${K('forward')}) — ${K('jump')} jumps — with no course plotted the jump picks the neighbor the ship points at; plot a course on the map (${K('map')}) to choose deliberately — ${K('zoomOut')} / ${K('zoomIn')} zoom`],
    ['weapons', `${K('primary')} fires your weapons — turrets track your target — ${K('target')} targets a ship, ${K('hail')} hails it, ${K('board')} boards it — the Destroy / Incapacitate / Board buttons hand the ship to its AI against your target — ${K('approach')} flies to the target and holds firing range, and holding ${K('primary')} with a target keeps the lock without manual input — click an asteroid to select it; the same key boards a locked rock, and a boarded rock's panel crafts repair components and scavenges its minerals`],
    ['touch', 'hold the map to turn toward your finger, add a second finger to thrust, pinch two fingers to zoom — the Thrust button (hold), the Fire button (press and hold), the Land, Approach and Board buttons, the Next/Nearest/Enemy targeting row and the header Map button are on screen'],
  ];
}

// The single key a status message cites for a command: the first live
// binding's label, or '(unbound)' while the command holds none — the help
// panel's live-binding rule (SPEC-0012 REQ-0012.9) in single-key form, so
// the target/hail status lines cite the keys the game actually answers to
// (issue #25 / SPEC-0029 REQ-0029.4 — hail moved H → T, target T → N).
export function statusKey(command: CommandId): string {
  return keyLabels(command)[0] ?? '(unbound)';
}

// The range state's words for the target readout (SPEC-0027 REQ-0027.13) —
// the HUD register: short, plain. 'none' reads empty: the cluster hides
// without a lock, so the state never surfaces.
function lockStateWords(state: LockRangeState): string {
  switch (state) {
    case 'in-range':
      return 'in range';
    case 'out-of-range':
      return 'out of range';
    case 'out-of-reach':
      return 'out of reach';
    default:
      return '';
  }
}

// The stand-in kinds for a sprite that has not loaded yet (issue #6 /
// SPEC-0009). The reference serves content from local disk, so its sprites
// appear effectively instantly and it has no placeholder state; this build
// delivers sprites over a CDN that can lag, and a sprite family whose every
// spelling fails draws nothing forever — the stand-in is this build's
// delivery mitigation (DESIGN.md §10).
export type SpritePlaceholderKind = 'planet' | 'moon' | 'star' | 'ship';

// The stand-in radius per kind: each placeholder rides the nominal world
// box its <image> element carries, so the stand-in is the right size from
// the first frame. Bodies get a disc at half the box's side; ships get a
// glow orb at half the hull box's longer side (it wraps the 25×35 hull at
// the default zoom). Pure so the geometry is pinned headless
// (FlightScreen.test.ts); the DOM wiring is buildView / createTrafficEl.
export function spritePlaceholderRadius(kind: SpritePlaceholderKind): number {
  switch (kind) {
    case 'planet': return PLANET_BOX / 2;
    case 'moon': return MOON_BOX / 2;
    case 'star': return STAR_BOX / 2;
    case 'ship': return SHIP_BOX_H / 2;
  }
}

// The flagship's warp distortion (issue #5 — a deliberate deviation from
// the reference, DESIGN.md §10, SPEC-0010): the reference never alters the
// ship sprite on jump entry or exit, but the owner asked for a
// Star-Trek-style warp look on the ship itself. While the hyperspace
// phases run the sprite stretches along the direction of travel — the
// group's local −y after the heading rotate (facingUnit(0) = (0, −1)) —
// with a squeeze across, a shear and a fade, plus a glow; driven by the
// same hyperspace percentage that drives the streaks (hyperspacePct). The
// magnitudes are the owner's tuning (2026-12-11, SPEC-0033): after
// reviewing the shipped effect the owner asked that warping ships "elongate
// *FAR* more" — the peak along-travel scale rises from SPEC-0031's 1.6 to
// 2.6, with the squeeze, the shear and the fade scaled to match. Every
// magnitude is a named constant so the owner's by-eye retune is a one-liner
// and the unit pin follows it; the tuning question SPEC-0031 left open is
// answered by that feedback.
export const WARP_STRETCH_ALONG = 1.6;
export const WARP_SQUEEZE_ACROSS = 0.38;
export const WARP_SKEW_DEG = 10;
export const WARP_FADE = 0.32;

export interface WarpStretch {
  // Scale along the direction of travel (the group's local y after the
  // heading rotate).
  along: number;
  // Scale across the heading (the group's local x) — the squeeze.
  across: number;
  // The slight shear, in degrees (skewX).
  skewDeg: number;
  // The group's opacity (1 = no fade).
  opacity: number;
}

// The distortion at one hyperspace percentage: identity at 0, the peak
// constants at 1, clamped outside [0, 1]. The entry ramps 0→1 over the 100
// frames and the exit relaxes 1→0 — the same function drives both. The
// percentage is the envelope: the departure ramp and the arrival
// deceleration read the full peak (SPEC-0033's target shape — most
// pronounced at the two normal-space transitions); the interlude reads its
// own eased envelope instead (warpInterludeStretch below).
export function warpStretch(pct: number): WarpStretch {
  const p = Math.max(0, Math.min(1, pct));
  return {
    along: 1 + WARP_STRETCH_ALONG * p,
    across: 1 - WARP_SQUEEZE_ACROSS * p,
    skewDeg: WARP_SKEW_DEG * p,
    opacity: 1 - WARP_FADE * p,
  };
}

// The interlude's elongation (SPEC-0033 — the owner's target shape: the
// elongation is "less so when in warp"). The interlude holds the warp
// percentage at 1; the elongation instead eases from the entry ramp's full
// peak down to WARP_INTERLUDE_LEVEL of it over WARP_INTERLUDE_EASE_STEPS,
// then holds — the ship settling into its warp cruise. At elapsed 0 the
// read equals warpStretch(1), continuous with the ramp's end; the ease is
// linear. Traffic ships run no interlude (the ramp's end ends the ship), so
// they read the full peak at both transitions. The ease's length and level
// are named constants: the owner tunes them by eye.
export const WARP_INTERLUDE_LEVEL = 0.35;
export const WARP_INTERLUDE_EASE_STEPS = 60; // one second at the 1/60 s step

export function warpInterludeStretch(elapsedSteps: number): WarpStretch {
  const t = Math.max(0, Math.min(1, elapsedSteps / WARP_INTERLUDE_EASE_STEPS));
  // The eased envelope: 1 at the ramp's end, WARP_INTERLUDE_LEVEL after the
  // ease — warpStretch reads it as the distortion's envelope.
  return warpStretch(1 - (1 - WARP_INTERLUDE_LEVEL) * t);
}

// The warp effect on EVERY ship (issue #73 / SPEC-0031 — the owner's answer
// to SPEC-0010's open NPC-ship question: "ALL ships get the effect, not only
// the flagship"). The stretch above (warpStretch) and the fade/glow now ride
// the flagship's group AND every traffic ship's group while it is in a
// hyperspace phase, and a chromatic shift (the Star-Trek colour fringing)
// joins them — drawn as an SVG filter on the sprite (the view's defs,
// #warp-chromatic), because the WebGL effects layer cannot transform an SVG
// sprite (SPEC-0010's recorded constraint). The magnitudes stay the named
// constants above — retuned by the owner 2026-12-11 (SPEC-0033: "elongate
// *FAR* more"); the tuning question SPEC-0031 left open is answered.

// The chromatic shift's channel-split offset, in the ship group's local
// units (world units before the camera zoom). The colour channels split and
// offset along the direction of travel — the group's local y after the
// heading rotate, so the group's rotate carries the offset to any heading —
// read by the #warp-chromatic filter the CSS applies during the warp phase.
// Tuned by eye against a frozen-pose render of the filter (the owner's
// artistic-freedom green light): at 3 the split reads as a red/cyan
// anaglyph that loses the hull, at 0 there is no shift; 2 fringes the hull's
// edges and detail while the ship stays a ship. A named constant so the unit
// test pins it.
export const WARP_CHROMA_OFFSET = 2;

// A traffic ship's warp percentage (SPEC-0031): its hyperspace count over
// the entry steps — counting UP through the jump-out ramp (hyperspaceCount
// 1→100, Traffic.ts stepHyperspaceEntry) and DOWN through the exit
// deceleration (100→0, stepHyperspaceExit), clamped to [0, 1]. The same
// warpStretch magnitudes the flagship's read drive it, so a traffic ship's
// stretch, fade and glow track its own warp exactly as the flagship's track
// the hyperspace percentage. Traffic ships run no interlude, so both of
// their transitions read the full-peak envelope (SPEC-0033 REQ-0033.3).
export function trafficWarpPct(hyperspaceCount: number): number {
  return Math.max(0, Math.min(1, hyperspaceCount / HYPERSPACE_ENTRY_STEPS));
}

// The warp distortion's transform suffix — the shear along the heading and
// the scale (squeeze across, stretch along) on the ship group's local axes
// after the heading rotate. Shared by the flagship's refreshShipTransform
// and the traffic ships' updateTrafficTransforms so the two cannot drift
// (SPEC-0031).
export function warpTransformSuffix(warp: WarpStretch): string {
  return ` skewX(${warp.skewDeg.toFixed(2)})`
    + ` scale(${warp.across.toFixed(3)}, ${warp.along.toFixed(3)})`;
}

// Where the flagship's departure charge sounds for this step, or null for
// silence (SPEC-0033 REQ-0033.5): the owner wants the charge "a bit
// earlier, like loading the warp" (2026-12-11) — not at the ramp's start,
// the reference's moment, but where the loading begins. The first step of
// the engagement sounds it: 'maneuver' when the ship is not ready and must
// run the prepare-for-hyperspace maneuvers, 'jump' when it was ready on
// engagement and no maneuver ran (the fallback keeps every jump audible).
// An engagement that already charged sounds nowhere — once per engagement.
// Pure so the timing is pinned headless; the autopilot's jump branch reads
// it at its one cue site.
export type JumpChargeSite = 'maneuver' | 'jump';
export function jumpChargeCue(ready: boolean, charged: boolean): JumpChargeSite | null {
  if (charged) return null;
  return ready ? 'jump' : 'maneuver';
}

// The warp interlude (issue #30 / SPEC-0026 — beyond the reference: the
// reference's DoHyperspaceLogic runs entry → switch → exit straight
// through). The owner's ask (2026-12-08): "in the game a day passes
// between warps, so it feels entirely logical that we can take a break
// there, while warping, have a 5 second timer in the screen" — the
// interlude is that break: when the entry frames complete, the system
// switch waits while a 5-second countdown runs and the warp effect loops.
// The Linger semantics (owner-confirmed 2026-12-09): Space or a click
// during the interlude keeps the warp looping — the countdown restarts;
// the interlude ends only when the countdown expires with no Linger
// input. The engine steps at 1/60 s (STEP_SECONDS), so 5 s is 300 steps.
export const WARP_INTERLUDE_SECONDS = 5;
export const WARP_INTERLUDE_STEPS = Math.round(WARP_INTERLUDE_SECONDS / STEP_SECONDS);

// The interlude countdown's copy (REQ-0026.1): the seconds remaining at
// one decimal place — "5.0" at full, clamped at "0.0". Exported so the
// unit test pins the copy the overlay reads.
export function warpInterludeCountdown(stepsRemaining: number): string {
  const seconds = Math.max(0, stepsRemaining) * STEP_SECONDS;
  return seconds.toFixed(1);
}

// The interlude's streak pulse (REQ-0026.4): the wave the streak layer
// modulates its flow and alpha with while the interlude loops, so the
// stars flash by in waves. A sinusoid over the elapsed steps in [0, 1] —
// pure so the unit test pins it. The period is ~78 steps (~1.3 s): a few
// waves per interlude, not a strobe.
export const WARP_INTERLUDE_PULSE_PERIOD = 78;
export function warpInterludePulse(elapsedSteps: number): number {
  return 0.5 + 0.5 * Math.sin((elapsedSteps / WARP_INTERLUDE_PULSE_PERIOD) * Math.PI * 2);
}

// The player's autopilot modes — the reference's autoPilot commands
// (AI.cpp: STOP / LAND / JUMP). Any manual maneuver key cancels them.
type Autopilot = 'stop' | 'land' | 'jump' | 'approach' | 'board' | null;

// The active ship order (issue #26 / SPEC-0018), typed with the view's full
// TrafficShip target: the order logic reads the OrderTarget subset (state,
// dead, disabled), while the view reads the name, the government and the hull
// values the order's outcomes write.
type ActiveShipOrder = ShipOrder & { target: TrafficShip };

// The hyperspace phases — the reference's DoHyperspaceLogic: 100 steps of
// entry (the ship accelerates along its heading, HYPER_A/step), then the
// system switch (handled by the caller via onWarp), then the exit
// deceleration. The port's deviation (issue #30 / SPEC-0026): between the
// entry and the switch runs the warp interlude — the owner's 5-second
// break with the warp effect looping (the 'interlude' phase).
type HyperspacePhase = 'entering' | 'interlude' | 'exiting';

export class FlightScreen {
  readonly element: HTMLElement;
  // The flight map covers the whole viewport — the WebGL backdrop pauses here.
  readonly pausesBackground = true;
  private audio: Audio;
  private player: PlayerInfo;
  private politics: Promise<Politics>;
  private systemName: string;
  private planetName: string;
  private loadFlight: () => Promise<FlightScene>;
  private plotRoute: (systemName: string) => Promise<{ error: string | null }>;
  private checkDrive: () => Promise<boolean>;
  private getMissionMarkers: (() => Promise<MapMissionMarker[]> | MapMissionMarker[]) | undefined;
  private onLand: (spec: Planet, system: System) => void;
  private onWarp: (system: System, planetName: string | null, facingDeg: number, speed: number) => void;
  // The warp-state report (issue #30 / SPEC-0026) — optional; the app's save
  // gate reads it to refuse a save in warp.
  private onWarpStateChange: ((inWarp: boolean) => void) | undefined;
  private onWormhole: ((planet: SystemPlanet, facingDeg: number, speed: number) => void) | undefined;
  private onMenu: () => void;
  private launchedFromPlanet: boolean;
  private arrival: { facingDeg: number; targetPlanetName: string | null; speed: number } | null;

  private destroyed = false;
  // The Eden wormhole's one-shot trigger latch (SPEC-0046): the travel it
  // fires replaces this view, so it can run once per screen.
  private wormholeTriggered = false;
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
  // The reverse key's smart-deceleration latch (FlightSim.reverseKeyCommand):
  // true once the held S/Down has brought the ship to rest — the key then
  // reverses (pure BACK thrust, backing up along the facing) until it is
  // released or a thrust key joins.
  private reverseSmartStopped = false;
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
  // The ships menu overlay (issue #28 — the Esc destination): the
  // PlayerInfoScreen surface over the flight view, open with Escape or the
  // Esc button. Unlike the map, the game pauses while it is open (the tick
  // gate in startLoop) — the owner's "pressing escape pauses the game"
  // (issue #28) — and closing returns to this same instance: the flight
  // state is intact (REQ-0015.3).
  private shipsMenu: PlayerInfoScreen | null = null;
  private shipsMenuOpen = false;
  // The fired action's display overlay (the reference's ConversationPanel /
  // DialogPanel::Info pushed over the space view, MissionAction.cpp:
  // 319-351) — the panel takes the keyboard and the flight step while it is
  // open (the flight panel is no longer the top one, MainPanel.cpp:120,
  // :129-130); the engine keeps simulating underneath. Fires queue up (the
  // reference stacks the panels). Two kinds share the queue: a timer fire
  // (the app's resolver hosts it) and an NPC on-trigger fire (NPC.cpp:
  // 723-796 → NPCAction::Do → MissionAction::Do's panel push — the view
  // resolves it over the same MissionText layer, since the app's resolver
  // is keyed to TimerMissionFire).
  private resolveTimerFire: ((fire: TimerMissionFire) => TimerFireDisplay | null) | undefined;
  private timerFireQueue: QueuedMissionFire[] = [];
  private timerOverlay: Panel | null = null;
  // The active autopilot mode (STOP / LAND / JUMP), or null.
  private autopilot: Autopilot = null;
  // The active ship order (issue #26 / SPEC-0018) — Destroy / Incapacitate /
  // Board against the targeted ship, flown by the AI without manual input.
  // Mutually exclusive with the autopilot (REQ-0018.10); any manual maneuver
  // input cancels it (REQ-0018.8). Null while no order runs.
  private order: ActiveShipOrder | null = null;
  // The last order's ending, for the e2e's outcome reads
  // (debugLastOrderOutcome): the kind, the target's name and how it ended —
  // 'destroyed' / 'lost' / 'cancelled' (manual input or a replaced order),
  // 'repaired' (the friendly board) / 'boarded' (the enemy board, which
  // opens the parley below — issue #31 / SPEC-0020).
  private lastOrderOutcome: { kind: ShipOrderKind; targetName: string; detail: string } | null = null;
  // The boarding parley (issue #31 / SPEC-0020): open against a boarded
  // enemy when the board order initiates — the player demands tribute, the
  // target acquiesces (lone) or refuses (allies alive and well in the
  // system). Paused over the flight view (the tick gate, the ships-menu
  // pattern); one demand per parley; leaving closes without a demand. Null
  // while no parley is open.
  private parley: {
    target: TrafficShip;
    // The target government's display name (the situation line reads it).
    governmentName: string;
    alliesPresent: boolean;
    resolved: 'acquiesced' | 'refused' | null;
    demand: ParleyDemand | null;
  } | null = null;
  private parleyElement: HTMLElement | null = null;
  private parleyDemandButton: HTMLButtonElement | null = null;
  private parleyOutcome: HTMLElement | null = null;
  // The takeoff grace (the owner-reported "ships taking off instantly land",
  // part ii): false until the ship has left the departure planet's radius —
  // the departure planet cannot be landed on before that (takeoffGraceActive).
  private clearedSpawnRadius = false;
  // The landing sequence (DoLandingLogic): the ship eases toward the planet
  // center while the view "zooms" (the ship sprite scales down).
  private landing: { target: LandableTarget; x: number; y: number; count: number; total: number } | null = null;
  // The hyperspace sequence (DoHyperspaceLogic). The interlude (issue #30 /
  // SPEC-0026) rides the 'interlude' phase: `interludeSteps` counts the break
  // down (WARP_INTERLUDE_STEPS → 0), `interludeElapsed` counts up for the
  // streak pulse's wave position, and `interludeEaseElapsed` counts up for
  // the elongation ease (SPEC-0033). Both read 0 outside the interlude; the
  // ease's clock is the one Linger does not reset (lingerWarp): the pulse
  // wave restarts with the countdown, the elongation stays where its ease
  // left it — no snap on a Linger.
  private hyperspace: {
    phase: HyperspacePhase;
    count: number;
    exitV: number;
    interludeSteps: number;
    interludeElapsed: number;
    interludeEaseElapsed: number;
  } | null = null;
  // The departure charge's per-engagement latch (SPEC-0033 REQ-0033.5): the
  // charge ('hyperdrive') sounds once per jump engagement, at the first
  // step of it — the maneuver step or, a ship ready on engagement, the jump
  // step. setWarpTarget re-arms it with each engagement.
  private jumpChargePlayed = false;
  // The warp interlude overlay (issue #30 / SPEC-0026): the countdown, its
  // copy and the looping ring layer — built once with the view, shown while
  // the interlude runs. `lastInterludeText` caches the countdown copy so the
  // per-frame refresh writes the DOM only when the second changes.
  private warpInterludeEl: HTMLElement | null = null;
  private warpInterludeCountdownEl: HTMLElement | null = null;
  private lastInterludeText = '';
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
  // --- the harvest chain (src/game/Harvest.ts) --------------------------------
  // The placed minables' damageable state, keyed by their scene instance —
  // built when the scene arrives (the reference's Minable instances carry
  // their hull; Minable.cpp:225-229). A depleted minable leaves the field:
  // its element hides, it drops out of the collision list and the miners'
  // targets, and its payload has dropped as flotsam.
  private minableStates = new Map<AsteroidInstance, MinableInstance>();
  // The per-rock mining-economy state (REQ-0030.8, the owner's 2026-12-10
  // redesign): the chunks mined and the value left in a rock while you are
  // in-system. The rock carries it across re-boarding; a planet landing or
  // hyperspace (both advance time) clears it.
  private rockMineStates = new Map<AsteroidInstance, MineState>();
  // The harvesting definitions the scene carried (FlightScene): the minable
  // hull/payload state and the harvest outfits' mass/sprite/"minable" flag.
  private minableDefs: Map<string, MinableInfo> = new Map();
  private harvestOutfits: Map<string, HarvestOutfit> = new Map();
  // The drifting flotsam boxes and their sprite elements.
  private flotsamItems: FlotsamItem[] = [];
  private flotsamEls: { el: SVGImageElement; item: FlotsamItem; last: string }[] = [];
  private flotsamGroup: SVGGElement | null = null;
  // --- the asteroid panel (SPEC-0030, issue #71) -----------------------------
  // The boarded rock, its running job and the crew assignment. The panel
  // is the rock's operations surface — composition, the craft/mine jobs,
  // cancel and close (REQ-0030.5) — centered over the flight view and NOT
  // modal: the flight keys reach the ship (the spare-crew case keeps it
  // flyable while the panel works the rock).
  private asteroidPanel: {
    index: number;
    instance: AsteroidInstance;
    job: AsteroidJob | null;
    assignment: CrewAssignment | null;
  } | null = null;
  // The pulsing working mark (SPEC-0034 REQ-0034.4): the ring over the rock
  // a mine job is working — created on demand, removed when the job stops.
  private miningRingEl: SVGCircleElement | null = null;
  // The tether's bookkeeping (REQ-0030.12/.13): the rock's position at the
  // last step (the ship advances by the difference) and the deferral flag —
  // a minable depleted while boarded departs at the panel's close, not at
  // the depletion.
  private panelRockPrev: { x: number; y: number } | null = null;
  // The rock the boarding approach flies to (REQ-0030.4) — read only while
  // the autopilot's 'board' mode runs; engage replaces it, arrival and
  // every cancel clear it.
  private boardApproachRock: AsteroidInstance | null = null;
  private panelDepletedPending = false;
  private asteroidPanelEl: HTMLElement | null = null;
  private asteroidPanelCrew: HTMLElement | null = null;
  private asteroidPanelJob: HTMLElement | null = null;
  private asteroidPanelJobLabel: HTMLElement | null = null;
  private asteroidPanelJobFill: HTMLElement | null = null;
  private asteroidPanelCraft: HTMLButtonElement | null = null;
  private asteroidPanelMine: HTMLButtonElement | null = null;
  private asteroidPanelCancel: HTMLButtonElement | null = null;
  // The depletion fragments (REQ-0030.2) — the cosmetic rocks a depleted
  // minable sheds; their elements ride a layer over the asteroid field.
  private debrisFragments: DebrisFragment[] = [];
  private debrisEls: { el: SVGImageElement; frag: DebrisFragment; last: string }[] = [];
  private debrisGroup: SVGGElement | null = null;
  // The HUD repair action (REQ-0030.9) — visible while the ship carries a
  // repair component and its hull is below maximum.
  private repairButton: HTMLButtonElement | null = null;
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
  // The transient message (reference game messages, AI.cpp:4934+) — an
  // overlay above the bottom bar (SPEC-0025), shown only while a message
  // is up.
  private messageText: HTMLElement | null = null;
  private messageTimer: number | null = null;
  // The ship-orders cluster (issue #26 / SPEC-0018): the targeted ship's
  // readout and the three AI command buttons, inside the weapons group
  // (SPEC-0025). Hidden while no ship is targeted (refreshOrdersHud).
  // SPEC-0027 extends the readout to any lock — ship or asteroid — with
  // the distance and the range state; the order buttons stay ship-only.
  private ordersCluster: HTMLElement | null = null;
  private ordersTargetText: HTMLElement | null = null;
  private ordersRow: HTMLElement | null = null;
  private destroyOrderButton: HTMLButtonElement | null = null;
  private incapacitateOrderButton: HTMLButtonElement | null = null;
  private boardOrderButton: HTMLButtonElement | null = null;
  private lastOrdersHidden: boolean | null = null;
  private lastOrdersLabel = '';
  // The readout's distance is rewritten every frame and flickers while the
  // ship or target moves; the label is throttled to ~150ms (ordersLabelAt) and
  // refreshed at once when the target changes (ordersLockName), so re-targeting
  // never shows a stale readout. Display only — the assist and the ring fly on
  // the live state.
  private ordersLabelAt = 0;
  private ordersLockName = '';
  private lastOrdersRowVisible: boolean | null = null;
  private lastOrderButtonsKey = '';

  // --- weapons and effects (src/game/Weapons.ts, src/render/EffectsLayer.ts) ---
  // The shader-drawn effects layer over the map (beams, bolts, impacts).
  private effects: EffectsLayer | null = null;
  // The fire command held (the reference's Command::PRIMARY — Tab,
  // keys.txt:7 "Fire primary weapon" 9 = SDLK_TAB).
  private firingHeld = false;
  // Whether a non-special weapon fired on the latest engine step — the
  // peaceful mission-timer signal (the reference's Hardpoint::WasFiring
  // filter over the flagship's hardpoints, MissionTimer.cpp:352-362). Set
  // by stepWeapons from the step's fire events.
  private nonSpecialWeaponFired = false;
  // The on-screen touch controls (phone), built only when they show.
  private touchControls: TouchControls | null = null;
  private weaponSystem: WeaponSystem | null = null;
  private weaponInfoFailed = false;
  // The player's shields/hull — the reference's levels.shields/hull
  // (Entity.cpp). Traffic return fire lands on it (src/game/TrafficCombat.ts
  // — the shared damage pipeline, unit-tested in Weapons.test.ts); the
  // disabled latch and the captain's self-repair ride it (issue #33 /
  // SPEC-0023).
  private playerCombat: Combatant | null = null;
  // The player's disabled state (issue #33 / SPEC-0023): checkDisabledTransition
  // latches it when the hull crosses the minimum-hull threshold; the captain's
  // self-repair clears it at the repair target. While it holds, the ship
  // drifts, commands nothing and fires nothing (REQ-0023.2/.3).
  private playerDisabled = false;
  // The player ship's minimum-hull threshold (minimumHullFor — Ship.cpp:
  // 4660-4677), computed when the combatant is built.
  private playerMinimumHull = 0;
  private gameOver = false;
  // Traffic ships' combat adapters, built lazily from the hull catalog
  // (shields/hull come from the ship model's attributes).
  private trafficCombat = new Map<TrafficShip, { combat: Combatant; ship: TrafficShip }>();
  private trafficCombatById = new Map<string, { combat: Combatant; ship: TrafficShip }>();
  private nextCombatId = 1;
  // The weapon specs (src/game/Weapons.ts), kept once loaded so traffic hulls
  // can build their firing mounts; null until they resolve.
  private weaponInfos: Map<string, OutfitWeaponInfo> | null = null;
  // Per-ship combat AI and weapon systems for traffic (stepTrafficCombat).
  private trafficAI = new Map<TrafficShip, TrafficCombatState>();
  private trafficSystems = new Map<TrafficShip, WeaponSystem>();
  // The resolved personalities of the traffic ships (src/game/Personality.ts
  // — the reference's Personality class over the stored token lists), built
  // lazily once per ship (wave 4A: the combat AI's target choice and retreat
  // decision read them).
  private trafficPersona = new Map<TrafficShip, Personality>();
  // The armed flag per traffic ship (IsArmed — the mount resolution the
  // combat views read), cached once per ship.
  private trafficArmed = new Map<TrafficShip, boolean>();
  // Opt-in frame timing for the performance harness (scripts/perf-swarm.mjs):
  // engine steps split into traffic+sim and weapons, plus the render pass.
  private perfTiming = false;
  private perfSteps = 0;
  private perfSimMs = 0;
  private perfWeaponMs = 0;
  private perfRenderMs = 0;
  // The armament chips and the shields/hull readouts + their meter bars
  // (real values — the corner HUD's rings stay decorative, docs/LIMITS.md).
  private weaponRowEl: HTMLElement | null = null;
  private shieldsText: HTMLElement | null = null;
  private hullText: HTMLElement | null = null;
  private shieldsFill: HTMLElement | null = null;
  private hullFill: HTMLElement | null = null;
  private lastWeaponRowText = '';
  private lastIntegrityText = '';
  // A window that loses focus never sees the button's release — drop the
  // held thrust with the held fire (SPEC-0032 REQ-0032.1).
  private blurHandler = (): void => {
    this.firingHeld = false;
    this.touchButtonThrust = false;
  };

  // --- the thruster flames (defect 5 — the owner: "no thruster flame behind
  // my ship", then "the flame on my scout doesnt sem properly centered") ---
  // The reference draws engine flares at the ship's ENGINE POINTS (the ship
  // files' "engine"/"reverse engine"/"steering engine" lines, parsed in
  // src/game/Ship.ts), scaled by ScaledFlareCurve(ThrustHeldFraction(kind))
  // (DrawFlareSprites, Ship.cpp:159-195). The held-frame math: +2 per
  // commanded step up to MAX_THRUST_HELD_FRAMES = 12 (Ship.cpp:99,
  // :5882-5886), -1 per step of decay (:2094-2096), fraction = held / 12
  // (ThrustHeldFraction, Ship.cpp:3812-3816), and FlareCurve's (x², x³) pair
  // as (length, width) (Ship.cpp:159-163). Each flame slot is one engine
  // point's outer (+ core, for the thrust kinds) path pair; a kind the hull
  // declares no points for falls back to the generic centered flame — the
  // reference draws nothing there (Ship.cpp:2206-2220), but the owner's feel
  // requirement keeps every hull's thruster feedback (see buildFlames).
  private thrustHeld = { forward: 0, reverse: 0, left: 0, right: 0 };
  // The turn command of the step that last fed the flames — the gimbal's
  // input (DrawFlareSprites: gimbalDirection = (FORWARD || BACK) × -Turn,
  // Ship.cpp:180-181).
  private flameGimbalTurn = 0;
  // One flame path (or outer+core pair). `point` is the parsed engine point
  // (world units, halved at parse — Ship.cpp:559-560); null = the generic
  // fallback anchor, derived from the loaded sprite's half-height.
  private flameSlots: FlameSlot[] = [];
  // The ship sprite's drawn half-height in world units — the fallback flame
  // anchors ride the loaded sprite size (buildView's load listener).
  private shipHalfH = 17.5;

  // --- the mini-map (the reference's MiniMap.cpp) ----------------------------
  // The screen-space overlay group (the hud's "mini-map" point: anchor top,
  // center 0 100 — interfaces.txt:1474-1475), the galaxy index for the linked
  // systems' positions, the mission markers (the app's resolver — refreshed
  // once a second), and the Step state (MiniMap.cpp:48-144): the center the
  // view lerps between systems, the jump/plan target, and the
  // display/fade countdowns.
  private minimapGroup: SVGGElement | null = null;
  private universeIndex: Map<string, UniverseEntry> | null = null;
  private missionMarkers: MapMissionMarker[] = [];
  // The government display names the planet labels print (the reference's
  // PlanetLabel.cpp:147 — "(" + government->DisplayName() + ")").
  private governments: Map<string, GovernmentInfo> | null = null;
  private minimap = {
    center: { x: 0, y: 0 },
    oldCenter: { x: 0, y: 0 },
    targetCenter: { x: 0, y: 0 },
    // The reference's LERP_DURATION (MiniMap.cpp:43): 150 frames between
    // retargets.
    lerpCount: 150,
    target: null as string | null,
    displayMinimap: 0,
    fadeMinimap: 0,
    // The system the last step saw — a change retargets the center
    // (MiniMap.cpp:63-67). Null until the first step.
    lastSystem: null as string | null,
  };
  // The reference's `step` — the frame counter the minimap steps and the
  // deadline blink phase read (MapPanel.cpp:216-230).
  private minimapStep = 0;
  // The drawn structure's change signature + the positioned elements (world
  // position → screen via the lerped center).
  private minimapSignature = '';
  private minimapEls: { el: SVGElement; wx: number; wy: number }[] = [];
  // The pointer elements paired with their slots (the blink gates drawing).
  private minimapPointers: { el: SVGElement; slot: MiniMapPointerSlot }[] = [];

  // --- the radar (the reference's Radar.cpp + FillRadar — see the radar
  // constants block for the citations; the plot is camera-relative, north
  // up, rim-clamped) ----------------------------------------------------------
  private radarGroup: SVGGElement | null = null;
  private radarStructure: SVGGElement | null = null;
  private radarSignature = '';
  // The stellar-object rings (stars + planets), paired with their placement
  // (the planets orbit — the rings ride them, FillRadar re-adds per frame).
  private radarRings: {
    el: SVGCircleElement;
    placement: { x: number; y: number };
    last: string;
  }[] = [];
  // The neighbour pointers (the seen links' rim triangles).
  private radarPointers: { el: SVGPathElement; linkName: string }[] = [];
  // The ship-dot pool (grown on demand, hidden when unused): one group per
  // contact — the opaque core circle and the feather halo of the reference's
  // ring-shader dot (radarDotDisc), both riding the group's transform.
  private radarDots: RadarDotGroup[] = [];
  private lastRadarKey = '';
  // The flagship's drawn size (world units) — its PLAYER dot's size
  // (radarDotSize); the default stands until the sprite loads.
  private flagshipSpriteSize = { w: 25, h: 35 };
  private radarPlayerDot: RadarDotGroup | null = null;
  // The target status cluster (SPEC-0035 REQ-0035.2): the reference's target
  // readout below the radar — the locked ship's name, model and government,
  // with its shields and hull as proportional rings. Built once, shown only
  // while a ship is locked (refreshTargetStatus).
  private targetStatusGroup: SVGGElement | null = null;
  private targetStatusShieldsRing: SVGCircleElement | null = null;
  private targetStatusHullRing: SVGCircleElement | null = null;
  private targetStatusName: SVGTextElement | null = null;
  private targetStatusModel: SVGTextElement | null = null;
  private targetStatusGov: SVGTextElement | null = null;
  // The disposition line (SPEC-0037 REQ-0037.1): HOSTILE / NEUTRAL /
  // FRIENDLY below the government, coloured with the relation palette.
  private targetStatusDisposition: SVGTextElement | null = null;
  private lastTargetStatusKey = '';
  // The warp-in ping artifacts (owner design 2026-12-07): a blip tweening
  // from the rim bearing the contact arrives from to its plot, fuzzed while
  // it travels, faded once landed.
  private radarPings: {
    g: SVGGElement;
    born: number;
    fromX: number;
    fromY: number;
    toX: number;
    toY: number;
    fade: number;
  }[] = [];
  // The hostile-appearance siren (Engine.cpp:2889-2900) and its blinking
  // red-alert tag; hudStep counts the view's frames for the blink parity.
  private alarmTime = 0;
  private hadHostiles = false;
  private hudStep = 0;
  private redAlertEl: HTMLElement | null = null;
  // The shared politics instance (the traffic combat AI's) — the radar's
  // hostile/friendly split reads it once resolved.
  private politicsInstance: Politics | null = null;
  // The traffic ships' drawn sprite sizes (world units), recorded as their
  // sprites load — the dot size reads them (Engine.cpp:2880).
  private trafficSpriteSizes = new Map<TrafficShip, { w: number; h: number }>();

  // --- the planet labels (the reference's PlanetLabel.cpp) --------------------
  // The screen-space overlay group over the map; one label view per named
  // planet (PlanetLabelView — the ring arcs, the leader line, the name and
  // government texts), carried on the planet entries and updated per frame
  // by updatePlanetLabels.
  private planetLabelGroup: SVGGElement | null = null;

  constructor(options: FlightScreenOptions) {
    this.audio = options.audio;
    this.player = options.player;
    this.politics = options.politics;
    this.systemName = options.systemName;
    this.planetName = options.planetName;
    this.loadFlight = options.loadFlight;
    this.plotRoute = options.plotRoute;
    this.checkDrive = options.checkDrive;
    this.getMissionMarkers = options.getMissionMarkers;
    this.resolveTimerFire = options.resolveTimerFire;
    this.onLand = options.onLand;
    this.onWarp = options.onWarp;
    this.onWarpStateChange = options.onWarpStateChange;
    this.onWormhole = options.onWormhole;
    this.onMenu = options.onMenu;
    this.launchedFromPlanet = options.launchedFromPlanet !== false;
    this.arrival = options.arrival ?? null;

    this.keyupHandler = (event) => this.handleKeyUp(event);
    window.addEventListener('keyup', this.keyupHandler);
    // A window that loses focus never sees the Tab keyup — drop the held fire
    // command so the weapons do not stay welded on.
    window.addEventListener('blur', this.blurHandler);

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
    // The Map button — the M key's touch equivalent. Shown everywhere: a
    // thumb has no M key either.
    const mapBtn = document.createElement('button');
    mapBtn.type = 'button';
    mapBtn.className = 'flight-map-button';
    mapBtn.textContent = 'Map';
    mapBtn.addEventListener('mouseenter', () => this.audio.play('soft'));
    mapBtn.addEventListener('click', () => {
      this.audio.play('normal');
      if (this.mapOpen) this.closeMap();
      else this.openMap();
    });
    // The red-alert tag (the reference's "red alert" condition,
    // interfaces.txt:1273-1275 — the ui/red alert sprite at the top left):
    // shown blinking while the hostile-appearance siren's latch holds.
    const redAlert = document.createElement('img');
    redAlert.className = 'flight-red-alert';
    redAlert.src = contentUrl('images/ui/red alert@1x.png');
    redAlert.alt = '';
    redAlert.style.display = 'none';
    this.redAlertEl = redAlert;
    header.append(kicker, redAlert, mapBtn, menuBtn);

    this.loadingEl = document.createElement('div');
    this.loadingEl.className = 'flight-loading';
    this.loadingEl.textContent = 'Loading the system…';

    this.mapSvg = document.createElementNS(SVG_NS, 'svg');
    this.mapSvg.setAttribute('class', 'flight-map');
    this.mapSvg.setAttribute('tabindex', '0');
    this.mapSvg.setAttribute('aria-label', 'System map — click a planet to target it, click it again, double-click it or press L to land, hold off a planet to turn toward the pointer, Shift+S to stop, J to jump');
    this.mapSvg.addEventListener('click', (event) => this.handleClick(event));
    // The pointer gestures (the owner-reported defects 3+4): a press off a
    // planet/ship/asteroid is a pending tap until the hold threshold passes
    // or the pointer drags; an activated hold turns the ship toward the held
    // point (turn only — thrust stays W/Up; on touch a second finger adds
    // thrust). A tap is a click, never steering judder.
    this.mapSvg.addEventListener('pointerdown', (event) => this.handleSteerDown(event));
    this.mapSvg.addEventListener('pointermove', (event) => this.handleSteerMove(event));
    this.mapSvg.addEventListener('pointerup', (event) => this.endSteerPointer(event));
    this.mapSvg.addEventListener('pointercancel', (event) => this.endSteerPointer(event));

    const mapWrap = document.createElement('div');
    mapWrap.className = 'flight-map-wrap';
    mapWrap.append(this.loadingEl, this.mapSvg);
    // The shader-drawn effects layer, stacked over the SVG map (its own WebGL
    // canvas — the backdrop's context is behind the screens and paused here;
    // see src/render/EffectsLayer.ts).
    this.effects = new EffectsLayer(mapWrap);

    // The warp interlude overlay (issue #30 / SPEC-0026): the countdown and
    // its hint copy over the map, with a looping ring layer behind the digits.
    // Built once with the view, hidden until the interlude runs (shown/hidden
    // by showWarpInterlude/hideWarpInterlude). Pointer-transparent — the map
    // underneath keeps the click that is the Linger gesture (handleSteerDown).
    this.buildWarpInterlude();
    mapWrap.appendChild(this.warpInterludeEl!);

    // --- the bottom HUD — five logical groups, not a web page (the owner:
    // "the bottom parts of the interface feel very wrong, too html-y" →
    // "Cleaner game HUD"; SPEC-0025, issue #59: state · ship · weapons ·
    // navigation · view/menu, each group an unbreakable unit, so the bar
    // wraps only at group boundaries on narrow viewports). The groups keep
    // the reference-cited content inside them — the status/nav lines are the
    // reference's hud block (Engine.cpp:778-813), the shields/hull levels
    // its hud bars (interfaces.txt:1225-1246), the chips the per-hardpoint
    // reload counters (Hardpoint.cpp:499-503); the bar itself is port
    // chrome (DESIGN.md §10). The long controls paragraph collapses behind
    // the help toggle instead of riding the bar as web copy.
    const hud = document.createElement('div');
    hud.className = 'flight-hud';

    // Group 1 — state: the status line, then the navigation line. The
    // transient message moved out of the stack: it overlays above the bar
    // (the owner confirmed, PR #60 review) so it adds no height.
    const stateGroup = document.createElement('div');
    stateGroup.className = 'flight-hud-group flight-hud-group--state';

    // The navigation line — the reference's HUD block (Engine.cpp:778-813):
    // "Hyperspace:" / "Landing on:" / "Can land on:" / "Cannot land on:" /
    // "Navigation:" plus the destination.
    const nav = document.createElement('div');
    nav.className = 'flight-nav';
    this.navText = nav;

    const status = document.createElement('div');
    status.className = 'flight-status is-loading';
    status.textContent = 'Loading ship…';
    this.statusText = status;
    stateGroup.append(status, nav);

    // The transient message — the reference posts command failures and the
    // jump-autopilot engagement as game messages (AI.cpp:4934, 5081-5099)
    // with a FAILURE sound; this is where they show in the flight view (the
    // reference's hud "messages" box, interfaces.txt:1466-1468). It rides
    // above the bar as an overlay (SPEC-0025 REQ-0025.3) and adds no
    // height.
    const message = document.createElement('div');
    message.className = 'flight-message';
    this.messageText = message;

    // Group 2 — ship: speed and max speed as numbers, shields and hull as
    // the reference's levels.shields/hull with a bar under each (the
    // status-as-bars direction; the corner HUD's rings stay decorative 100%,
    // docs/LIMITS.md).
    const shipGroup = document.createElement('div');
    shipGroup.className = 'flight-hud-group flight-hud-group--ship';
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
    // The modifier the short-viewport bar compression drops (SPEC-0032
    // REQ-0032.5): the max-speed readout is the first width the landscape
    // bar gives back to the map.
    maxBox.className = 'flight-speed-box flight-speed-box--max';
    const maxLabel = document.createElement('div');
    maxLabel.className = 'flight-speed-label';
    maxLabel.textContent = 'max speed';
    const maxValue = document.createElement('div');
    maxValue.className = 'flight-speed-value flight-speed-max';
    maxValue.textContent = '—';
    this.maxSpeedText = maxValue;
    maxBox.append(maxLabel, maxValue);
    const shieldsBox = document.createElement('div');
    shieldsBox.className = 'flight-speed-box';
    const shieldsLabel = document.createElement('div');
    shieldsLabel.className = 'flight-speed-label';
    shieldsLabel.textContent = 'shields';
    const shieldsValue = document.createElement('div');
    shieldsValue.className = 'flight-speed-value flight-integrity';
    shieldsValue.textContent = '—';
    this.shieldsText = shieldsValue;
    const shieldsMeter = document.createElement('div');
    shieldsMeter.className = 'flight-meter';
    this.shieldsFill = document.createElement('div');
    this.shieldsFill.className = 'flight-meter-fill flight-meter-fill--shields';
    shieldsMeter.appendChild(this.shieldsFill);
    shieldsBox.append(shieldsLabel, shieldsValue, shieldsMeter);
    const hullBox = document.createElement('div');
    hullBox.className = 'flight-speed-box';
    const hullLabel = document.createElement('div');
    hullLabel.className = 'flight-speed-label';
    hullLabel.textContent = 'hull';
    const hullValue = document.createElement('div');
    hullValue.className = 'flight-speed-value flight-integrity';
    hullValue.textContent = '—';
    this.hullText = hullValue;
    const hullMeter = document.createElement('div');
    hullMeter.className = 'flight-meter';
    this.hullFill = document.createElement('div');
    this.hullFill.className = 'flight-meter-fill flight-meter-fill--hull';
    hullMeter.appendChild(this.hullFill);
    hullBox.append(hullLabel, hullValue, hullMeter);
    // The repair action (SPEC-0030 REQ-0030.9) — visible while the ship
    // carries a repair component and its hull is below maximum; hidden
    // otherwise (refreshRepairButton).
    const repairButton = document.createElement('button');
    repairButton.type = 'button';
    repairButton.className = 'flight-button flight-repair-button';
    repairButton.style.display = 'none';
    repairButton.title = 'Use a repair component — restores 25% of the hull';
    repairButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    repairButton.addEventListener('click', () => this.useRepairPart());
    this.repairButton = repairButton;
    shipGroup.append(speedBox, maxBox, shieldsBox, hullBox, repairButton);

    // Group 3 — weapons: the armament chips and, while a ship is targeted,
    // the target readout with the AI command buttons (issue #26 / SPEC-0018):
    // with a ship targeted, Destroy / Incapacitate / Board hand the ship to
    // its AI (the owner: "if I target a vessel and click destroy/
    // incapacitate/enter/board then I want this to work, without my
    // necessarily needing to make all the movements myself"). Hidden while
    // no ship is targeted (refreshOrdersHud); the orders cluster keeps its
    // class — the e2e contracts select it.
    const weaponsGroup = document.createElement('div');
    weaponsGroup.className = 'flight-hud-group flight-hud-group--weapons';
    // The armament chips — the installed weapon outfits and their cooldown
    // state (the reference's per-hardpoint reload counters, Hardpoint.cpp
    // :499-503; one chip per mount, rebuilt on change — refreshWeaponHud).
    const armament = document.createElement('div');
    armament.className = 'flight-armament';
    armament.textContent = 'armament…';
    this.weaponRowEl = armament;
    const orders = document.createElement('div');
    orders.className = 'flight-hud-cluster flight-hud-cluster--orders';
    orders.style.display = 'none';
    this.ordersCluster = orders;
    const ordersTarget = document.createElement('div');
    ordersTarget.className = 'flight-orders-target';
    this.ordersTargetText = ordersTarget;
    const ordersRow = document.createElement('div');
    ordersRow.className = 'flight-orders-row';
    this.ordersRow = ordersRow;
    this.destroyOrderButton = this.makeOrderButton('destroy', 'Destroy');
    this.incapacitateOrderButton = this.makeOrderButton('incapacitate', 'Incapacitate');
    this.boardOrderButton = this.makeOrderButton('board', 'Board', () => this.activateBoard());
    ordersRow.append(
      this.destroyOrderButton,
      this.incapacitateOrderButton,
      this.boardOrderButton,
    );
    orders.append(ordersTarget, ordersRow);
    weaponsGroup.append(armament, orders);

    // Group 4 — navigation: Land and Jump, the primary movement pair,
    // keeping their --land/--warp tints. Group 5 — view/menu: the zoom
    // ladder, the Ships button and the help toggle (buildControls keeps
    // every button's function — SPEC-0025 REQ-0025.2).
    const navigationGroup = document.createElement('div');
    navigationGroup.className = 'flight-hud-group flight-hud-group--navigation';
    const viewMenuGroup = document.createElement('div');
    viewMenuGroup.className = 'flight-hud-group flight-hud-group--viewmenu';
    this.buildControls(navigationGroup, viewMenuGroup);

    // The help toggle — the old paragraph's new home: a keycap "?" that
    // opens the controls panel over the map. Collapsed by default, so the
    // bar reads as a HUD, not as a help page.
    const helpPanel = document.createElement('div');
    helpPanel.className = 'flight-help-panel';
    helpPanel.id = 'flight-help-panel';
    const helpToggle = document.createElement('button');
    helpToggle.type = 'button';
    helpToggle.className = 'flight-help-toggle';
    helpToggle.textContent = '?';
    helpToggle.title = 'Controls';
    helpToggle.setAttribute('aria-expanded', 'false');
    helpToggle.setAttribute('aria-controls', 'flight-help-panel');
    helpToggle.addEventListener('mouseenter', () => this.audio.play('soft'));
    helpToggle.addEventListener('click', () => {
      const open = helpPanel.classList.toggle('is-open');
      helpToggle.classList.toggle('is-active', open);
      helpToggle.setAttribute('aria-expanded', String(open));
      this.audio.play('soft');
    });
    viewMenuGroup.appendChild(helpToggle);

    // The help content — the groups live at module level (flightHelpGroups)
    // so the unit test pins them, and the key names read the live bindings
    // (SPEC-0012): the same information, HUD register.
    const hint = document.createElement('div');
    hint.className = 'flight-hint';
    for (const [name, line] of flightHelpGroups()) {
      const group = document.createElement('div');
      group.className = 'flight-help-group';
      const groupName = document.createElement('span');
      groupName.className = 'flight-help-name';
      groupName.textContent = name;
      const groupLine = document.createElement('span');
      groupLine.className = 'flight-help-line';
      groupLine.textContent = line;
      group.append(groupName, groupLine);
      hint.appendChild(group);
    }
    helpPanel.appendChild(hint);

    hud.append(stateGroup, shipGroup, weaponsGroup, navigationGroup, viewMenuGroup, message, helpPanel);

    const inner = document.createElement('div');
    inner.className = 'flight-inner';
    inner.append(header, mapWrap, hud);
    // The touch controls (phone): hold-to-fire and the targeting row, over
    // the map you steer by holding. Coarse-pointer devices and ?touch=1.
    if (showTouchControls()) {
      this.touchControls = new TouchControls({
        onFireStart: () => { this.firingHeld = true; },
        onFireEnd: () => { this.firingHeld = false; },
        onTargetNext: () => this.targetNextShip(),
        onTargetNearest: () => this.targetNearestShip(),
        onTargetEnemy: () => this.targetEnemyShip(),
        // SPEC-0027: the touch path to the Approach action — the same
        // toggle Space runs.
        onApproach: () => this.toggleApproach(),
        onBoard: () => this.activateBoard(),
        // SPEC-0032: the thrust hold and the land command's touch paths.
        onThrustStart: () => { this.touchButtonThrust = true; },
        onThrustEnd: () => { this.touchButtonThrust = false; },
        onLand: () => this.engageLand(),
      });
      // Anchored to the map row, not the screen: the controls then sit above
      // the bottom bar in every orientation, however tall the bar wraps.
      mapWrap.appendChild(this.touchControls.element);
    }
    this.element.appendChild(inner);

    // The HUD's data loads — the galaxy index (the minimap's linked systems'
    // positions and governments), the government display names (the planet
    // labels' government line, PlanetLabel.cpp:147) and the mission markers
    // (the minimap's pointers, the app's resolver — refreshed once a second
    // from the step loop). All memoized fetches; a failure degrades the piece
    // it feeds (no minimap links, raw government names, no pointers), never
    // the flight.
    void loadUniverse((m) => console.warn(m))
      .then((u) => { if (!this.destroyed) this.universeIndex = u; })
      .catch((err) => console.warn('flight: universe index failed to load', err));
    void loadGovernments((m) => console.warn(m))
      .then((g) => { if (!this.destroyed) this.governments = g; })
      .catch((err) => console.warn('flight: governments failed to load', err));
    this.refreshMissionMarkers();
    // The radar's hostility colour reads the shared politics instance (the
    // traffic combat AI's — PoliticsWiring keeps one).
    void this.politics
      .then((p) => { if (!this.destroyed) this.politicsInstance = p; })
      .catch(() => { /* the radar falls back to neutral contacts */ });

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
        this.minableDefs = scene.minableDefs;
        this.harvestOutfits = scene.harvestOutfits;
        this.initMinableStates();
        // A new scene means new rocks (REQ-0030.8): any mined state from the
        // old system is spent — the rocks here are fresh.
        this.rockMineStates.clear();
        this.spawnShip();
        this.initPlayerCombat();
        // The weapon specs load alongside the scene (the outfit catalog's
        // numeric attributes carry no sprite/sound/ammo strings — Weapons.ts
        // parses the same files for the full weapon blocks). Until they
        // resolve the armament row reads "armament…", never a wrong list.
        loadWeaponInfos((m) => console.warn(m))
          .then((infos) => {
            if (this.destroyed) return;
            this.weaponInfos = infos;
            this.buildWeaponSystem(infos);
            // Traffic hulls build their mounts now too — a raiding party or a
            // test swarm needs them from the first frame.
            for (const ship of this.traffic) this.ensureTrafficCombat(ship);
          })
          .catch((err) => {
            if (this.destroyed) return;
            console.warn('flight: weapon infos failed to load', err);
            this.weaponInfoFailed = true;
          });
        this.buildView();
        this.updateMaxSpeed();
        this.refreshControls();
        // The minimap's pointers and the system change: refresh the markers
        // now (the step loop refreshes once a second) and let the next step
        // retarget the center to the new system (MiniMap.cpp:63-67).
        this.refreshMissionMarkers();
        this.minimap.lastSystem = null;
        // A plotted course chains through arrivals: the reference's MovePlayer
        // targets the plan's back every frame, so after exiting hyperspace at
        // a plan hop the jump autopilot simply continues to the next one. A
        // plan alone never triggers the autopilot (the JUMP command does).
        if (this.arrival && this.player.hasTravelPlan()) this.targetPlanHop(false);
        // The TNG-style one-shot arrival flash (issue #73 / SPEC-0031
        // REQ-0031.6): the flagship drops out of warp as this arrival view
        // opens in the exit phase — the reference's system-entry flash timing
        // (Engine.cpp:1838). One-shot, a flash and not an expanding ring (no
        // pop-ring — the owner).
        if (this.arrival) this.showArrivalFlash();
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
      // The hyperspace arrival (DoHyperspaceLogic, SPEC-0005): the ship exits
      // hyperspace `11000 + extra` units from the exit target, on the side
      // opposite its facing, with its velocity along the facing — the exit
      // deceleration then brings it to the exit velocity. The extra is the
      // system's extra arrival distance (its `arrival` line, else its habitable
      // distance clamped to the shipped gamerule bounds); when it is non-zero
      // the reference targets the system center, else the arrival planet.
      // The arrival facing crosses the screen handover in degrees (the onWarp
      // boundary); the sim wants the reference's angle steps, and
      // createFlightState re-quantizes the same degrees to the same steps.
      const arrivalFacing = degreesToSteps(this.arrival.facingDeg);
      const exit = hyperspaceExit(
        this.system,
        this.scene?.habitable ?? 0,
        this.arrivalTargetPoint(),
        arrivalFacing,
      );
      const facing = facingUnit(arrivalFacing);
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
        interludeSteps: 0,
        interludeElapsed: 0,
        interludeEaseElapsed: 0,
      };
      // The warp carries across the onWarp handover (issue #30 / SPEC-0026
      // REQ-0026.7): the arrival screen spawns mid-warp (the exit phase), so
      // the app's warp flag is (re)set true here — it clears when this exit
      // completes (stepHyperspace's onWarpStateChange(false)).
      this.onWarpStateChange?.(true);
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

  // The navigation group (Land, Jump) and the view/menu group (the zoom
  // ladder, Ships): buildControls keeps every button's function (SPEC-0025
  // REQ-0025.2) — each control keeps its click target, keycap and disabled
  // states; the regrouping only moves them between groups.
  private buildControls(navigation: HTMLElement, viewMenu: HTMLElement): void {
    const zoomRow = document.createElement('div');
    zoomRow.className = 'flight-zoom-row';
    this.zoomOutButton = document.createElement('button');
    this.zoomOutButton.type = 'button';
    this.zoomOutButton.className = 'flight-button flight-button--zoom';
    this.zoomOutButton.textContent = '−';
    this.zoomOutButton.title = this.zoomTitle('zoomOut', 'Zoom out');
    this.zoomOutButton.addEventListener('click', () => this.zoomOut());
    this.zoomReadout = document.createElement('div');
    this.zoomReadout.className = 'flight-zoom-readout';
    this.zoomReadout.textContent = `${Math.round(this.zoom() * 100)}%`;
    this.zoomInButton = document.createElement('button');
    this.zoomInButton.type = 'button';
    this.zoomInButton.className = 'flight-button flight-button--zoom';
    this.zoomInButton.textContent = '+';
    this.zoomInButton.title = this.zoomTitle('zoomIn', 'Zoom in');
    this.zoomInButton.addEventListener('click', () => this.zoomIn());
    zoomRow.append(this.zoomOutButton, this.zoomReadout, this.zoomInButton);

    // The command buttons' key hints read the live bindings (SPEC-0012
    // REQ-0012.9): the defaults are the reference's LAND 'l' and JUMP 'j'
    // (keys.txt) and the port's Abort 'Escape'. The labels come from
    // storage, so they are built as text nodes — never innerHTML.
    this.landButton = this.makeKeyButton('flight-button flight-button--land', 'land', 'Land');
    this.landButton.disabled = true;
    this.landButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    this.landButton.addEventListener('click', () => this.engageLand());

    this.warpButton = this.makeKeyButton('flight-button flight-button--warp', 'jump', 'Jump');
    this.warpButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    this.warpButton.addEventListener('click', () => this.engageJump());

    // The Esc button — the Escape key's on-screen mirror (issue #28): it
    // opens the ships menu the key opens, like the Land/Jump buttons
    // mirror their keys. The keycap reads the live 'abort' binding — the
    // command the key belongs to (SPEC-0012).
    const shipsButton = this.makeKeyButton('flight-button flight-button--ships', 'abort', 'Ships');
    shipsButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    shipsButton.addEventListener('click', () => { this.audio.play('normal'); this.openShipsMenu(); });

    navigation.append(this.landButton, this.warpButton);
    viewMenu.append(zoomRow, shipsButton);
  }

  // A command button whose keycap reads the live binding: "<keys> Label",
  // or just "Label" while the command is unbound.
  private makeKeyButton(className: string, command: CommandId, label: string): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    const keys = keyLabels(command);
    if (keys.length > 0) {
      const keycap = document.createElement('span');
      keycap.className = 'menu-key';
      keycap.textContent = keys.join(' / ');
      button.appendChild(keycap);
      button.appendChild(document.createTextNode(` ${label}`));
    } else {
      button.textContent = label;
    }
    return button;
  }

  // One ship-order button (issue #26 / SPEC-0018): the label carries no
  // keycap — the orders are buttons-only, and the reference's B ("Board
  // selected ship") rides with the key-bindings parity issue (issue #26's UI
  // note: "Keys optional").
  private makeOrderButton(kind: ShipOrderKind, label: string, onClick?: () => void): HTMLButtonElement {
    // One ship-order button (issue #26 / SPEC-0018). Board carries the
    // reference's B binding ("Board selected ship", keys.txt:11 — issue
    // #70 / SPEC-0012 REQ-0012.12): its keycap reads the live binding,
    // the makeKeyButton idiom (REQ-0012.9). Destroy and Incapacitate are
    // port-side orders with no reference command (issue #26's UI note:
    // "Keys optional") — buttons-only. The click routes through the board
    // command's dispatch (SPEC-0030 REQ-0030.3): the ship lock's board
    // order or a locked rock's panel; the key and the button share it.
    const className = `flight-button flight-button--${kind}`;
    const button = kind === 'board'
      ? this.makeKeyButton(className, 'board', label)
      : this.makePlainButton(className, label);
    button.addEventListener('mouseenter', () => this.audio.play('soft'));
    button.addEventListener('click', () => (onClick ? onClick() : this.engageShipOrder(kind)));
    return button;
  }

  private makePlainButton(className: string, label: string): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = label;
    return button;
  }

  // The zoom buttons' tooltip: the live keys, or the bare name while the
  // command is unbound.
  private zoomTitle(command: CommandId, label: string): string {
    const keys = keyLabels(command);
    return keys.length > 0 ? `${label} (${keys.join(' / ')})` : label;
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
    // The warp effect's defs (the chromatic-shift filter and the arrival
    // flash's gradient — SPEC-0031), rebuilt with the view.
    this.buildWarpDefs(svg);
    this.asteroidEls = [];
    // A system visit starts with a clean field (the reference's EnterSystem
    // clears the flotsam, Engine.cpp:1601).
    this.flotsamItems = [];
    // The depletion fragments start with the field too (SPEC-0030).
    this.debrisFragments = [];
    this.debrisEls = [];
    this.flotsamEls = [];
    this.flotsamGroup = null;
    this.debrisGroup = null;
    // The working mark rides the world group, which the rebuild replaces
    // (SPEC-0034 REQ-0034.4) — the stale reference drops with it.
    this.miningRingEl = null;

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
      this.setSpriteFrame0(star, this.starSpriteCandidates(placement.star.sprite));
      star.setAttribute('x', String(-STAR_BOX / 2));
      star.setAttribute('y', String(-STAR_BOX / 2));
      star.setAttribute('width', String(STAR_BOX));
      star.setAttribute('height', String(STAR_BOX));
      star.setAttribute('class', 'flight-star');
      star.setAttribute('transform', `translate(${placement.x}, ${placement.y})`);
      // The stand-in while the sprite loads (issue #6): a dark disc at the
      // star's nominal box, removed when the sprite arrives and kept when
      // it never does (REQ-0009.1/.2/.3).
      const disc = this.placeholderDisc(placement.x, placement.y, 'star');
      star.addEventListener('load', () => {
        disc.remove();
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
      this.worldGroup.append(disc, star);
    }

    // Regular asteroids and minables — the system's real counts and energies,
    // placed with the reference's math and animated every step (stepScene).
    // A click on a rock selects it (selectAsteroid) — the reference's
    // NEAREST_ASTEROID command has no player-side consumer in this build (no
    // mining); at minimum the click is the rock's surface instead of a
    // steering press (handleSteerDown excludes data-asteroid).
    const asteroids = document.createElementNS(SVG_NS, 'g');
    asteroids.setAttribute('class', 'flight-asteroids');
    scene.asteroids.forEach((instance, index) => {
      const img = this.asteroidImage(instance);
      img.el.setAttribute('data-asteroid', String(index));
      img.el.addEventListener('click', () => this.selectAsteroid(instance));
      asteroids.appendChild(img.el);
      this.asteroidEls.push({ el: img.el, instance, last: '' });
    });
    // The append rides below, after the planets: the reference draws the
    // stellar objects first, then the asteroids and minables, then the
    // flotsam, then every ship (Engine.cpp:1680-1726) — ships fly IN FRONT
    // of the planets, the flagship on top of all.

    // The flotsam layer — the drifting harvest boxes (src/game/Harvest.ts),
    // over the rocks and under the ships.
    const flotsam = document.createElementNS(SVG_NS, 'g');
    flotsam.setAttribute('class', 'flight-flotsam');
    this.flotsamGroup = flotsam;
    // The debris layer — the fragments a depleted minable sheds (SPEC-0030
    // REQ-0030.2), over the rocks and under the ships like the flotsam.
    const debris = document.createElementNS(SVG_NS, 'g');
    debris.setAttribute('class', 'flight-debris');
    this.debrisGroup = debris;

    // Planets — named and scenery — at their SetDate positions. They stand
    // there for the whole flight: the reference re-places them from the date
    // only when a system is entered (Engine::EnterSystem → GameData::SetDate;
    // the date advances one day per jump), so mid-flight they are static
    // (System.cpp:914-936). updatePlanetTransforms still follows the
    // placements (the entry date's re-placement moves them between visits).
    this.planetEls = [];
    this.moonEls = [];
    // The planet labels ride a screen-space group over the map (the
    // reference draws them in screen space at a fixed font size —
    // PlanetLabel.cpp:127-129 — so the ring scales with the view zoom while
    // the text does not). One label per NAMED planet (scenery worlds stay
    // unlabeled, as before); the label direction comes from the reference's
    // LINE_ANGLES preference order, assigned per planet by index (the
    // reference's overlap search, PlanetLabel.cpp:174-195, reduced to a
    // deterministic spread).
    this.planetLabelGroup = document.createElementNS(SVG_NS, 'g');
    this.planetLabelGroup.setAttribute('class', 'flight-planet-labels');
    let labelIndex = 0;
    for (const placement of scene.planets) {
      const planet = placement.planet;
      const pos = { x: placement.x, y: placement.y };
      let label: PlanetLabelView | null = null;
      if (planet.name) {
        label = this.createPlanetLabel(planet, labelIndex);
        labelIndex += 1;
      }
      const spriteEl = document.createElementNS(SVG_NS, 'image');
      this.setSpriteFrame0(spriteEl, planetSpriteFrame0(planet.sprite));
      spriteEl.setAttribute('x', String(pos.x - PLANET_BOX / 2));
      spriteEl.setAttribute('y', String(pos.y - PLANET_BOX / 2));
      spriteEl.setAttribute('width', String(PLANET_BOX));
      spriteEl.setAttribute('height', String(PLANET_BOX));
      spriteEl.setAttribute('class', 'flight-planet');
      spriteEl.setAttribute('data-planet-name', planet.name ?? '');
      // The sprite follows its orbiting placement (updatePlanetTransforms);
      // sw/sh are filled in once the sprite has loaded.
      const entry: PlanetElEntry =
        { el: spriteEl, label, placement, sw: 0, sh: 0, last: '' };
      this.planetEls.push(entry);
      // The stand-in while the sprite loads (issue #6): a dark disc at the
      // planet's nominal box, removed when the sprite arrives and kept when
      // it never does (REQ-0009.1/.2/.3).
      const disc = this.placeholderDisc(pos.x, pos.y, 'planet');
      spriteEl.addEventListener('load', () => {
        disc.remove();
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
        if (planet.name) this.planetRadii.set(planet, PLANET_BOX / 2);
      });
      this.worldGroup.append(disc, spriteEl);
    }

    // Moons — scenery on their planets, never landable.
    for (const placement of scene.moons) {
      const moon = document.createElementNS(SVG_NS, 'image');
      this.setSpriteFrame0(moon, planetSpriteFrame0(placement.moon.sprite));
      moon.setAttribute('x', String(placement.x - MOON_BOX / 2));
      moon.setAttribute('y', String(placement.y - MOON_BOX / 2));
      moon.setAttribute('width', String(MOON_BOX));
      moon.setAttribute('height', String(MOON_BOX));
      moon.setAttribute('class', 'flight-moon');
      const moonEntry: { el: SVGImageElement; placement: MoonPlacement; sw: number; sh: number; last: string } =
        { el: moon, placement, sw: 0, sh: 0, last: '' };
      this.moonEls.push(moonEntry);
      // The stand-in while the sprite loads (issue #6), as for the stars
      // and planets (REQ-0009.1/.2/.3).
      const disc = this.placeholderDisc(placement.x, placement.y, 'moon');
      moon.addEventListener('load', () => {
        disc.remove();
        const w = (moon as unknown as { naturalWidth?: number }).naturalWidth ?? 100;
        const h = (moon as unknown as { naturalHeight?: number }).naturalHeight ?? 100;
        moonEntry.sw = w * SPRITE_WORLD_SCALE;
        moonEntry.sh = h * SPRITE_WORLD_SCALE;
      });
      this.worldGroup.append(disc, moon);
    }

    // Over the planets, in the reference's draw order (Engine.cpp:1690-1694):
    // the asteroids and minables, then the flotsam.
    this.worldGroup.appendChild(asteroids);
    this.worldGroup.appendChild(flotsam);
    this.worldGroup.appendChild(debris);

    // Friendly in-system traffic — ships flying the system on the player's
    // physics (the reference's fleets, AI::MoveIndependent), drawn over the
    // planets and the rocks and under the flagship (Engine.cpp:1695-1726).
    this.buildTraffic();

    // The ship — the flagship, on top of all (Engine.cpp:1726).
    this.shipsGroup = document.createElementNS(SVG_NS, 'g');
    this.shipsGroup.setAttribute('class', 'flight-ship');
    const shipImg = document.createElementNS(SVG_NS, 'image');
    const flagshipSprite = this.player.flagship()?.model.sprite;
    if (flagshipSprite) this.setSpriteFrame0(shipImg, shipSpriteFrame0(flagshipSprite));
    shipImg.setAttribute('x', String(-SHIP_BOX_W / 2));
    shipImg.setAttribute('y', String(-SHIP_BOX_H / 2));
    shipImg.setAttribute('width', String(SHIP_BOX_W));
    shipImg.setAttribute('height', String(SHIP_BOX_H));
    // The stand-in while the sprite loads (issue #6): the flagship is the
    // player's own ship, so its glow reads the PLAYER relation (the same
    // shipRadarType arm the radar's own-ship dot takes, Engine.cpp:96-97);
    // it rides the ship group's per-frame transform (REQ-0009.4/.5).
    const flagshipGlow = this.shipGlow('player');
    shipImg.addEventListener('load', () => {
      flagshipGlow.remove();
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
        // The flame attachment points ride the loaded hull size.
        this.shipHalfH = sh / 2;
        // The radar's flagship dot reads the drawn dimensions
        // (Engine.cpp:2880).
        this.flagshipSpriteSize = { w: sw, h: sh };
        if (this.radarPlayerDot) {
          const disc = radarDotDisc(radarDotSize(sw, sh));
          this.radarPlayerDot.core.setAttribute('r', String(Math.max(0.4, disc.core)));
          this.radarPlayerDot.halo.setAttribute('r', String(Math.max(0.4, disc.halo)));
        }
      }
    });
    this.shipsGroup.append(flagshipGlow, shipImg);
    // The thruster flames — one slot per engine point, the generic fallback
    // for the kinds the hull declares none of (buildFlames).
    this.buildFlames();
    this.worldGroup.appendChild(this.shipsGroup);

    svg.appendChild(this.worldGroup);
    // The screen-space HUD overlays over the world, topmost: the planet
    // labels (the reference's PlanetLabel layer — screen space at a fixed
    // font size, PlanetLabel.cpp:127-129), then the warp streaks, then the
    // mini-map (the hud's "mini-map" point) and the radar (this build's
    // addition). All pointer-transparent.
    if (this.planetLabelGroup) svg.appendChild(this.planetLabelGroup);
    this.loadingEl!.style.display = 'none';
    this.cacheMapRect();
    this.buildWarpStreaks();
    this.buildMiniMapGroup();
    this.buildRadarGroup();
    this.buildTargetStatusGroup();
    window.addEventListener('resize', this.resizeHandler);
    this.updateCamera();
    this.refreshShipTransform();
  }

  // --- the load-time stand-ins (issue #6 / SPEC-0009) ------------------------
  // The reference serves content from local disk, so its sprites appear
  // effectively instantly and it has no placeholder state; this build
  // delivers sprites over a CDN that can lag, and a sprite family whose
  // every spelling fails draws nothing forever. Until a sprite loads, a
  // dark disc stands in for a stellar body and a relation-coloured glow
  // orb for ships; both persist when the sprite never arrives
  // (REQ-0009.1-.4). The stand-ins are decorative: pointer-events none,
  // and they ride the existing transforms (the body discs are static, the
  // traffic glow rides its ship group, the flagship glow rides the ship
  // group) — no new per-frame work (REQ-0009.5).

  // A stellar body's stand-in: a dark disc at the body's position, at half
  // the nominal world box its <image> element carries.
  private placeholderDisc(
    cx: number,
    cy: number,
    kind: SpritePlaceholderKind,
  ): SVGCircleElement {
    const disc = document.createElementNS(SVG_NS, 'circle');
    disc.setAttribute('cx', String(cx));
    disc.setAttribute('cy', String(cy));
    disc.setAttribute('r', String(spritePlaceholderRadius(kind)));
    disc.setAttribute('class', 'flight-placeholder');
    return disc;
  }

  // A ship's stand-in: a soft glow orb coloured by the ship's radar
  // relation — the same shipRadarType classification the radar dots use
  // (Engine.cpp:85-103), so the sky and the radar never disagree about
  // friend-or-foe. A halo + core pair, the radar dot's own visual language.
  private shipGlow(type: RadarType): SVGGElement {
    const glow = document.createElementNS(SVG_NS, 'g');
    glow.setAttribute('class', `flight-glow flight-glow--${type}`);
    const radius = spritePlaceholderRadius('ship');
    const halo = document.createElementNS(SVG_NS, 'circle');
    halo.setAttribute('class', 'flight-glow-halo');
    halo.setAttribute('r', String(radius));
    const core = document.createElementNS(SVG_NS, 'circle');
    core.setAttribute('class', 'flight-glow-core');
    core.setAttribute('r', String(radius / 2));
    glow.append(halo, core);
    return glow;
  }

  // --- the thruster flames (the reference's engine flares) -------------------
  // One flame slot per ENGINE POINT (Ship.cpp:173-195, :2206-2220): the hull
  // model's forward/reverse/steering points (src/game/Ship.ts's parse of the
  // ship files' engine lines) place the flames; a kind the hull declares no
  // points for draws nothing in the reference — this build keeps the generic
  // centered flame for those kinds instead (the owner's feel requirement:
  // every hull keeps its thruster feedback, the turn puffs included; the
  // Scout declares forward engines only, human/ships.txt:3591-3592). The unit
  // path is a teardrop with its base at y=0 (width 2) and tip at y=1; the
  // per-frame transform places, rotates and scales it (refreshFlames).
  private buildFlames(): void {
    if (!this.shipsGroup) return;
    this.flameSlots = [];
    const model = this.shipInfo?.ship ?? null;
    const flame = (className: string): SVGPathElement => {
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', 'M -1 0 Q -0.55 0.5 0 1 Q 0.55 0.5 1 0 Z');
      path.setAttribute('class', className);
      path.style.display = 'none';
      return path;
    };
    const addSlot = (slot: Omit<FlameSlot, 'outer' | 'core'>, withCore: boolean): void => {
      // The steering puffs keep their own class (the lighter puff colour);
      // the thrust flames share the forward pair.
      const outerClass = slot.kind === 'steering'
        ? 'flight-flame flight-flame-steering'
        : 'flight-flame flight-flame-forward';
      const outer = flame(outerClass);
      const core = withCore ? flame('flight-flame flight-flame-core') : null;
      this.shipsGroup!.append(outer, ...(core ? [core] : []));
      this.flameSlots.push({ ...slot, outer, core });
    };
    // The forward engines — the stern flames (the reference draws up to three
    // copies per flare when several engines share one, Ship.cpp:190-196; one
    // path per point here).
    const forwardPoints = model?.enginePoints ?? [];
    if (forwardPoints.length > 0) {
      for (const point of forwardPoints) {
        addSlot({
          kind: 'forward', steeringSide: 'none', point,
          fallback: 'stern', fallbackFacing: 0, fallbackGimbal: 0,
          maxLen: 14, maxWid: 3.5, coreMaxLen: 9, coreMaxWid: 2,
        }, true);
      }
    } else {
      // The generic fallback — the pre-engine-point placement.
      addSlot({
        kind: 'forward', steeringSide: 'none', point: null,
        fallback: 'stern', fallbackFacing: 0, fallbackGimbal: 14,
        maxLen: 14, maxWid: 3.5, coreMaxLen: 9, coreMaxWid: 2,
      }, true);
    }
    // The reverse engines — the bow flames (facing 180 at parse, Ship.cpp:
    // 562-563).
    const reversePoints = model?.reverseEnginePoints ?? [];
    if (reversePoints.length > 0) {
      for (const point of reversePoints) {
        addSlot({
          kind: 'reverse', steeringSide: 'none', point,
          fallback: 'bow', fallbackFacing: 180, fallbackGimbal: -14,
          maxLen: 10, maxWid: 3, coreMaxLen: 6.5, coreMaxWid: 1.7,
        }, true);
      }
    } else {
      addSlot({
        kind: 'reverse', steeringSide: 'none', point: null,
        fallback: 'bow', fallbackFacing: 180, fallbackGimbal: -14,
        maxLen: 10, maxWid: 3, coreMaxLen: 6.5, coreMaxWid: 1.7,
      }, true);
    }
    // The steering engines — the turn puffs, gated per side (Ship.cpp:200-
    // 207: LEFT scales by the left turn's held frames, RIGHT by the right's,
    // NONE by the forward thrust's).
    const steeringPoints = model?.steeringEnginePoints ?? [];
    if (steeringPoints.length > 0) {
      for (const point of steeringPoints) {
        addSlot({
          kind: 'steering',
          steeringSide: point.steering === 'left' || point.steering === 'right'
            ? point.steering : 'none',
          point,
          fallback: point.x < 0 ? 'side-left' : 'side-right',
          // The generic puffs' facing (the reference's data aims theirs).
          fallbackFacing: point.steering === 'right' ? -90 : 90,
          fallbackGimbal: 0,
          maxLen: 5, maxWid: 2, coreMaxLen: null, coreMaxWid: null,
        }, false);
      }
    } else {
      // The generic side puffs (the turn feedback the owner tested).
      addSlot({
        kind: 'steering', steeringSide: 'left', point: null,
        fallback: 'side-left', fallbackFacing: 90, fallbackGimbal: 0,
        maxLen: 5, maxWid: 2, coreMaxLen: null, coreMaxWid: null,
      }, false);
      addSlot({
        kind: 'steering', steeringSide: 'right', point: null,
        fallback: 'side-right', fallbackFacing: -90, fallbackGimbal: 0,
        maxLen: 5, maxWid: 2, coreMaxLen: null, coreMaxWid: null,
      }, false);
    }
  }

  // The warp effect's SVG defs (issue #73 / SPEC-0031): the chromatic-shift
  // filter the ship sprites read during their warp phase, and the arrival
  // flash's radial gradient. The filter splits the sprite's colour channels —
  // red and cyan (G+B) — offsets them along the heading and screens them back
  // together: where the two overlap the original colour recombines, and the
  // offset edges fringe red and cyan, the Star-Trek warp fringing. The offset
  // is in the ship group's local space (the sprite image's user space), so
  // the group's heading rotate carries it to the direction of travel at any
  // heading. The WebGL effects layer cannot transform an SVG sprite (SPEC-0010
  // 's recorded constraint), so the sprite-bound chromatic shift stays on the
  // SVG layer; a shader pass drawing the sprite per channel is the flagged
  // alternative (SPEC-0031 Deviations).
  private buildWarpDefs(svg: SVGSVGElement): void {
    const defs = document.createElementNS(SVG_NS, 'defs');

    const filter = document.createElementNS(SVG_NS, 'filter');
    filter.setAttribute('id', 'warp-chromatic');
    // A generous region so the offset channels never clip against the
    // sprite's bounding box.
    filter.setAttribute('x', '-50%');
    filter.setAttribute('y', '-50%');
    filter.setAttribute('width', '200%');
    filter.setAttribute('height', '200%');
    filter.setAttribute('color-interpolation-filters', 'sRGB');
    const channel = (
      id: string, matrix: string, dy: number,
    ): [SVGFEColorMatrixElement, SVGFEOffsetElement] => {
      const colorMatrix = document.createElementNS(SVG_NS, 'feColorMatrix');
      colorMatrix.setAttribute('in', 'SourceGraphic');
      colorMatrix.setAttribute('type', 'matrix');
      colorMatrix.setAttribute('values', matrix);
      colorMatrix.setAttribute('result', id);
      const offset = document.createElementNS(SVG_NS, 'feOffset');
      offset.setAttribute('in', id);
      offset.setAttribute('dx', '0');
      offset.setAttribute('dy', String(dy));
      offset.setAttribute('result', `${id}-shift`);
      return [colorMatrix, offset];
    };
    // The red channel, offset one way along the heading; the cyan (G+B)
    // channel, offset the other.
    const [redMatrix, redShift] = channel(
      'warp-red', '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0', WARP_CHROMA_OFFSET,
    );
    const [cyanMatrix, cyanShift] = channel(
      'warp-cyan', '0 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 1 0', -WARP_CHROMA_OFFSET,
    );
    const blend = document.createElementNS(SVG_NS, 'feBlend');
    blend.setAttribute('in', 'warp-red-shift');
    blend.setAttribute('in2', 'warp-cyan-shift');
    blend.setAttribute('mode', 'screen');
    filter.append(redMatrix, redShift, cyanMatrix, cyanShift, blend);
    defs.appendChild(filter);

    // The arrival flash's radial gradient (SPEC-0031 REQ-0031.6): a bright
    // white core falling off to transparent — the flash blooms at the ship
    // and relaxes, not an expanding ring (no pop-ring).
    const gradient = document.createElementNS(SVG_NS, 'radialGradient');
    gradient.setAttribute('id', 'arrival-flash-gradient');
    const stop = (offset: string, color: string, opacity: string): SVGStopElement => {
      const s = document.createElementNS(SVG_NS, 'stop');
      s.setAttribute('offset', offset);
      s.setAttribute('stop-color', color);
      s.setAttribute('stop-opacity', opacity);
      return s;
    };
    gradient.append(
      stop('0%', '#ffffff', '0.95'),
      stop('40%', '#cfe9ff', '0.5'),
      stop('100%', '#cfe9ff', '0'),
    );
    defs.appendChild(gradient);

    svg.appendChild(defs);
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

  // The warp interlude overlay (issue #30 / SPEC-0026): the countdown digits
  // and the hint copy over the map, with a looping ring layer behind them. The
  // rings are pure CSS (the `warp-interlude-ring` keyframes) — procedural, no
  // asset (REQ-0026.4); the streak layer underneath keeps streaming at full
  // hyperspace percentage (hyperspacePct reads 1 through the interlude), pulsed
  // by updateWarpStreaks so the stars flash by in waves.
  private buildWarpInterlude(): void {
    const overlay = document.createElement('div');
    overlay.className = 'warp-interlude';
    overlay.style.display = 'none';

    const rings = document.createElement('div');
    rings.className = 'warp-interlude-rings';
    // Three staggered rings so the loop reads as continuous expansion, not a
    // single pulse — the CSS animation-delay staggers them by a third.
    for (let i = 0; i < 3; i += 1) {
      const ring = document.createElement('div');
      ring.className = 'warp-interlude-ring';
      ring.style.animationDelay = `${(i / 3).toFixed(2)}s`;
      rings.appendChild(ring);
    }

    const countdown = document.createElement('div');
    countdown.className = 'warp-interlude-countdown';
    countdown.textContent = warpInterludeCountdown(WARP_INTERLUDE_STEPS);
    this.warpInterludeCountdownEl = countdown;

    const label = document.createElement('div');
    label.className = 'warp-interlude-label';
    label.textContent = 'warp interlude';

    const hint = document.createElement('div');
    hint.className = 'warp-interlude-hint';
    hint.textContent = 'Space or click to keep warping · Esc for the ships menu';

    overlay.append(rings, countdown, label, hint);
    this.warpInterludeEl = overlay;
  }

  // Show the interlude overlay and reset its countdown copy (the Linger reset
  // calls this too — the digits snap back to 5.0).
  private showWarpInterlude(): void {
    if (!this.warpInterludeEl) return;
    this.warpInterludeEl.style.display = '';
    this.lastInterludeText = '';
    this.updateWarpInterlude();
  }

  private hideWarpInterlude(): void {
    if (!this.warpInterludeEl) return;
    this.warpInterludeEl.style.display = 'none';
    this.lastInterludeText = '';
  }

  // The per-frame countdown refresh: the copy changes once a tenth of a
  // second, so the DOM is written only when the formatted string changes.
  private updateWarpInterlude(): void {
    if (!this.warpInterludeEl || this.warpInterludeEl.style.display === 'none') return;
    if (!this.hyperspace || this.hyperspace.phase !== 'interlude') return;
    const text = warpInterludeCountdown(this.hyperspace.interludeSteps);
    if (text !== this.lastInterludeText && this.warpInterludeCountdownEl) {
      this.warpInterludeCountdownEl.textContent = text;
      this.lastInterludeText = text;
    }
  }

  // The Linger gesture (REQ-0026.2): Space or a click during the interlude
  // keeps the warp looping — the countdown restarts from full. No-op outside
  // the interlude phase. The confirmation sound is the caller's: a held
  // Space repeats the key at the OS rate, and the sound rides the discrete
  // presses and clicks only.
  private lingerWarp(): void {
    if (!this.hyperspace || this.hyperspace.phase !== 'interlude') return;
    this.hyperspace.interludeSteps = WARP_INTERLUDE_STEPS;
    this.hyperspace.interludeElapsed = 0;
    // The elongation ease's clock (SPEC-0033) is deliberately NOT reset:
    // the pulse wave restarts with the countdown, the ship's elongation
    // stays where its ease left it — no snap on a Linger.
    this.showWarpInterlude();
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
    // The interlude's wave (issue #30 / SPEC-0026 REQ-0026.4): while the
    // interlude loops, the streak flow and alpha ride a sinusoid so the stars
    // flash by in waves. Outside the interlude the pulse is 1 — no change to
    // the reference's entry/exit look.
    const pulsing = this.hyperspace?.phase === 'interlude';
    const pulse = pulsing && this.hyperspace
      ? warpInterludePulse(this.hyperspace.interludeElapsed)
      : 1;
    const flowMod = pulsing ? 0.7 + 0.6 * pulse : 1;
    const alphaMod = pulsing ? 0.75 + 0.5 * pulse : 1;
    // px per frame: the ship's own motion at the view zoom plus the
    // percentage-squared flow the reference's blur amplification gives.
    const flow = (pct * pct * 30 + pct * 2) * flowMod;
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
      const alpha = (0.05 + 0.55 * pct) * (4 / (4 + elong / 6)) * alphaMod;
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
    // "asteroid/small rock/spin" → its frame-0 spelling ("spin-00.png" for
    // the spin fields, a still or '^00' for the minable flora).
    this.setSpriteFrame0(img, asteroidSpriteFrame0(instance.sprite));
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

  // --- the harvest chain (view side of src/game/Harvest.ts) -------------------

  // Build the placed minables' damageable states — the reference's Minable
  // instances initialize their hull at placement (Minable.cpp:225-229: the
  // hull attribute, default 1000, plus Random::Real() × the random hull).
  // The scene's live positions feed the drops; the states carry the hull and
  // the accumulated prospecting.
  private initMinableStates(): void {
    this.minableStates.clear();
    if (!this.scene) return;
    const instances = this.scene.asteroids.filter(a => a.minable);
    const states = createMinableStates(
      instances.map(a => ({ type: a.name, x: a.x, y: a.y })),
      this.minableDefs,
      Math.random,
    );
    instances.forEach((instance, i) => this.minableStates.set(instance, states[i]));
  }

  // One weapon hit on a minable — the reference's collision path
  // (Engine.cpp:2573-2578 routes the minable collision through a
  // DamageProfile; the minable's hull damage is the weapon's "minable
  // damage", DamageProfile.cpp:117-121, and the prospecting accumulates,
  // Minable.cpp:322-326). A destroyed minable (hull < 0, Minable.cpp:251)
  // drops its payload as flotsam at its live position and leaves the field.
  // The reference adds the minable's orbital velocity to the drift
  // (Flotsam.cpp:79-80); the scene's minables re-place along their ellipses
  // without a velocity vector, so the boxes start at rest here (documented).
  private damageMinable(index: number, spec: { minableDamage: number; prospecting: number }): void {
    if (!this.scene) return;
    const instance = this.scene.asteroids[index];
    if (!instance || !instance.minable) return;
    const state = this.minableStates.get(instance);
    if (!state || state.depleted) return;
    const destroyed = applyMinableHit(state, spec.minableDamage, spec.prospecting);
    if (!destroyed) return;
    const def = this.minableDefs.get(state.type);
    const drops = def
      ? rollPayloadDrops(def.payloads, state.prospecting, Math.random)
      : [];
    this.flotsamItems.push(...spawnFlotsam(drops, instance.x, instance.y, 0, 0, Math.random));
    // The minable leaves the field: its element hides (the collision list
    // and the miners' targets filter depleted instances) — unless it is the
    // boarded rock: REQ-0030.13 defers the departure to the panel's close,
    // the body staying inert and visible meanwhile.
    if (depletedRockDeparts(this.asteroidPanel?.instance === instance, true)) {
      for (const entry of this.asteroidEls)
        if (entry.instance === instance) entry.el.style.display = 'none';
    } else {
      this.panelDepletedPending = true;
    }
    // The reference's explosion effects (Minable.cpp:254-264 — the minable's
    // `explode` lines); one explosion stands in for them.
    this.effects?.addExplosion(instance.x, instance.y, 0.8);
    // The break-up fragments (SPEC-0030 REQ-0030.2) — the owner asked to
    // see the rocks break up; cosmetic only, beside the reference's
    // explosion and flotsam (the fragments collide with nothing and drop
    // nothing — AsteroidOps' bands).
    this.debrisFragments.push(
      ...spawnDebrisFragments(instance.sprite, instance.x, instance.y, Math.random),
    );
  }

  // One step of flotsam drift — the reference moves the flotsam after the
  // ships and before the collision pass (Engine.cpp:1849-1853).
  private stepFlotsamDrift(): void {
    if (!this.flotsamItems.length) return;
    stepFlotsam(this.flotsamItems);
  }

  // The collection pass — Engine::DoCollection (Engine.cpp:2683-2758): a box
  // within the pickup bound of the player's ship that CanPickUp (Ship.cpp:
  // 4424-4431 — the hold's free space covers one unit's size) transfers into
  // the hold (Flotsam::TransferTo, :196-212) and posts the pickup message.
  // Only the player's flagship collects; the traffic harvest personality's
  // flotsam-chasing AI runs in src/game/Traffic.ts (stepHarvestChase —
  // AI.cpp:3368-3429). A minable-tagged pickup records the (system, outfit)
  // pair (PlayerInfo::Harvest, PlayerInfo.cpp:3655-3659, via Engine.cpp:
  // 2775-2780).
  private collectFlotsam(): void {
    if (!this.flotsamItems.length) return;
    const pickupRadius = flotsamPickupRadius(SHIP_RADIUS, FLOTSAM_BOX_RADIUS);
    for (const item of this.flotsamItems) {
      if (item.dead) continue;
      const distance = Math.hypot(item.x - this.state.x, item.y - this.state.y);
      if (distance > pickupRadius) continue;
      const unitSize = this.harvestUnitSize(item.outfit);
      if (!canPickUp(this.player.freeSpace(), unitSize)) continue;
      const outfit = item.outfit;
      const amount = transferFlotsam(
        item,
        (o, count) => this.player.addHarvestedOutfit(o, count),
        this.state.vx,
        this.state.vy,
      );
      if (amount > 0) {
        this.reportPickup(outfit, amount, unitSize);
        // The harvested record: the reference records the pair when the
        // collected outfit carries the "minable" attribute (Engine.cpp:
        // 2777-2780).
        if (this.harvestOutfits.get(outfit)?.minable) this.player.recordHarvest(outfit);
      }
    }
    this.flotsamItems = this.flotsamItems.filter(it => !it.dead);
  }

  // One harvested unit's tonnage — Flotsam::UnitSize (Flotsam.cpp:180-183:
  // the outfit's mass).
  private harvestUnitSize(outfit: string): number {
    return this.harvestOutfits.get(outfit)?.mass
      ?? this.player.outfitMassOf?.(outfit)
      ?? 0;
  }

  // The pickup message — the reference's harvestable description
  // (Engine.cpp:2775-2795): "You picked up 5 tons of silicon. (15 tons of
  // free space remaining.)" — the tons form, the fleet-total clause dropped
  // when the free space IS the fleet's (this build keeps one pooled hold).
  private reportPickup(outfit: string, amount: number, unitSize: number): void {
    const name = this.harvestOutfits.get(outfit)?.name ?? outfit;
    const tons = amount * unitSize;
    this.setStatusMessage(
      `You picked up ${MassString(tons)} of ${name.toLowerCase()}. `
      + `(${MassString(this.player.freeSpace())} of free space remaining.)`,
    );
  }

  // Sync the flotsam elements: a box gains its sprite when it spawns, a dead
  // box's element leaves, and the live boxes follow their positions. The
  // sprite is the outfit's "flotsam sprite" (Flotsam.cpp:88-93) or the
  // effect/box default; the box's frame animation (Flotsam.cpp:94) draws
  // frame 0 here.
  private syncFlotsamElements(): void {
    if (!this.flotsamGroup) return;
    this.flotsamEls = this.flotsamEls.filter(entry => {
      if (entry.item.dead) {
        entry.el.remove();
        return false;
      }
      return true;
    });
    for (const item of this.flotsamItems) {
      if (this.flotsamEls.some(entry => entry.item === item)) continue;
      const el = document.createElementNS(SVG_NS, 'image');
      const sprite = this.harvestOutfits.get(item.outfit)?.flotsamSprite;
      el.setAttribute('href', contentUrl(sprite ? `images/${sprite}.png` : 'images/effect/box-0.png'));
      el.setAttribute('x', String(-FLOTSAM_BOX_RADIUS));
      el.setAttribute('y', String(-FLOTSAM_BOX_RADIUS));
      el.setAttribute('width', String(FLOTSAM_BOX_RADIUS * 2));
      el.setAttribute('height', String(FLOTSAM_BOX_RADIUS * 2));
      el.setAttribute('class', 'flight-flotsam-box');
      this.flotsamGroup.appendChild(el);
      this.flotsamEls.push({ el, item, last: '' });
    }
    for (const entry of this.flotsamEls) {
      const transform = `translate(${entry.item.x.toFixed(1)}, ${entry.item.y.toFixed(1)})`;
      if (transform === entry.last) continue;
      entry.el.setAttribute('transform', transform);
      entry.last = transform;
    }
  }

  // Push every asteroid's new position/rotation into the DOM — change
  // detected, so a still object costs nothing.
  // --- friendly traffic ------------------------------------------------------
  // The live traffic ships and their sprite elements. Ships are removed on
  // landing or when they leave the boundary (the reference removes a landed
  // ship and stops drawing ships that leave the system).
  private traffic: TrafficShip[] = [];
  // The warp state (the fade's opacity string and the glow/chromatic class)
  // is change-detected per ship like the flagship's, so the entries carry it
  // beside the transform cache (SPEC-0031).
  private trafficEls: {
    el: SVGGElement;
    ship: TrafficShip;
    last: string;
    lastOpacity: string;
    lastWarp: boolean;
  }[] = [];
  // The ship targeted with T / by clicking it, and its ring marker.
  private targetShip: TrafficShip | null = null;
  private shipTargetMarker: SVGCircleElement | null = null;
  // The selected asteroid (an asteroid click — the reference's
  // NEAREST_ASTEROID command has no player-side consumer in this build: no
  // mining, so the selection is visual only; see selectAsteroid).
  private targetAsteroid: AsteroidInstance | null = null;
  private asteroidTargetMarker: SVGCircleElement | null = null;
  // The mission NPCs this view spawned: the flight-view ship back to the
  // mission's NPC block and ship entry (src/game/NPC.ts), so a destroy event
  // routes into the mission (the reference's ShipEvent path, Mission.cpp:
  // 1479-1487 → NPC.cpp:445-518). Per-view: the registry dies with the
  // flight screen; the NpcShip entries live on the mission.
  private npcRegistry = new Map<TrafficShip, { mission: Mission; npc: NPC; ship: NpcShip }>();
  // Whether spawnMissionNpcs has run for this view (once per flight screen —
  // the reference re-places every frame, Engine.cpp:285-286; this build
  // places at view build: takeoff and system entry alike).
  private npcSpawned = false;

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
      // The phrase registry the traffic ships' given names draw from
      // (Fleet.cpp:526-528); a failed load degrades to hull-name given
      // names rather than emptying the sky.
      loadPhrases((m) => console.warn(m)).catch(() => null),
      // The app's one politics instance (Game.ensurePolitics) — the traffic
      // hostility checks and the mission reputation writes share it, so a
      // write lands where the sky reads it.
      this.politics,
    ]).then(([defs, catalog, outfitCatalog, universe, governments, phrases, politics]) => {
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
      this.trafficFleet = {
        events: system.fleetEvents,
        defs,
        catalog,
        outfitCatalog,
        links,
        minFleetPeriod: periods.length > 0 ? Math.min(...periods) : 600,
        seeded: false,
        politics,
        governments,
        systemGovernment: system.government,
        // The player's fleet strength for the traffic spawn cap (the
        // reference counts the player's non-parked, in-system ships among
        // the strength sums — Engine.cpp:273-277, AI.cpp:5195-5205): every
        // owned ship flies for the player's government in this system, and
        // its strength is Ship::Cost() — the chassis plus the LIVE outfit
        // list's cost (Ship.cpp:1612-1615; Outfit::Add's cost arm sums the
        // installed outfits, Outfit.cpp:687-692). No parked state is
        // modeled (docs/LIMITS.md), so every owned ship counts.
        playerStrength: () => {
          const strength = new Map<string, number>();
          if (this.player.ships.length === 0) return strength;
          let total = 0;
          for (const owned of this.player.ships) {
            let cost = owned.model.cost;
            for (const entry of owned.outfits) {
              const outfit = outfitCatalog.get(entry.name);
              if (outfit) cost += outfit.cost * entry.count;
            }
            total += cost;
          }
          strength.set(PLAYER_GOVERNMENT, total);
          return strength;
        },
        phrases,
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
      // The mission NPCs place now that the hull catalog is here (the
      // reference places them every flight frame, Engine.cpp:284-286 —
      // takeoff and system entry alike).
      this.spawnMissionNpcs();
    }).catch((err) => console.warn('fleet data failed to load', err));
  }

  // The minable asteroids' current positions — miners fly to and fire at
  // these. `index` is the scene asteroid's index (the mining target's
  // identity and the weapon step's minable-hit id). A depleted minable has
  // left the field (src/game/Harvest.ts).
  private trafficMinables(): TrafficMinable[] {
    if (!this.scene) return [];
    const out: TrafficMinable[] = [];
    this.scene.asteroids.forEach((a, index) => {
      if (!a.minable || this.minableStates.get(a)?.depleted) return;
      out.push({ x: a.x, y: a.y, index });
    });
    return out;
  }

  // --- mission NPCs (src/game/NPC.ts) ----------------------------------------

  // Place the accepted missions' NPC ships into the flight view — the
  // reference's Engine::Place (Engine.cpp:368-443), which every flight frame
  // runs after UpdateMissionNPCs (Engine.cpp:284-286); ships re-place on
  // system entry (Engine.cpp:2043-2048). This build places once per view
  // build — takeoff and system entry alike (the reduction below). The
  // personalities the 8 intro blocks declare reduce to two behaviors:
  //   - Escorts ("timid escort" — IsEscort): keep a formation slot behind
  //     the player (the reference's escorts follow their parent, AI.cpp:
  //     2264-2268, and route to the parent's system, AI.cpp:2277-2298).
  //     The timid flight-from-danger is the combat AI's retreat decision
  //     (wave 4A — AI.cpp:350-370, :918-957, via TrafficCombat.shouldFlee);
  //     the timid stay-near-parent arm (AI.cpp:1282-1284) is covered by the
  //     formation slot itself. Fleet-converted ships follow like the block's
  //     own — the reference chains them to the NPC flagship (Engine.cpp:
  //     426-437), whose flagship follows the player; this build has them
  //     follow the player directly.
  //   - Plunderers ("plunders" / "entering plunders"): fight via the
  //     traffic combat AI — the politics hostility test (Pirate and
  //     "Merchant (Hostile)" are the player's enemies), plus the reference's
  //     plunders target preferences and disabled-target fire gate (wave 4A —
  //     AI.cpp:1682-1694, :4151-4152, :4281-4283). The boarding itself —
  //     flying to a disabled target, taking its cargo (Ship::Board's
  //     autoPlunder, Ship.cpp:2395, :2494-2507) — has no model here (no
  //     Command::BOARD, no ship-to-ship cargo transfer). "Entering" places
  //     them at the hyperspace entry ring (Fleet::Enter via NPC.cpp:686-687).
  // Further reductions (the NPC.ts header plus these):
  //   - Home system: a block's ships live in the block's `system`, or in the
  //     mission's origin system when the block states none (the instantiate
  //     pick, NPC.cpp:653-658). Escort-personality ships are the exception —
  //     the reference routes them to the player across systems (AI.cpp:
  //     2277-2298) with the flagship's jump gated on their readiness
  //     (EscortsReadyToJump, AI.cpp:126-143, :2200); this build re-places
  //     them at the player on system entry instead of jumping them through
  //     hyperspace together.
  //   - Carrier/bay loading (Engine.cpp:388-420) and the crew-attrition
  //     top-up (:404-407) have no model here.
  //   - Fleet conversion timing: the reference converts the `fleet` specs at
  //     Instantiate (accept, NPC.cpp:675-676); this build converts at first
  //     placement (NPC.expandFleets), so the gates and the "<npc>"
  //     substitution count a fleet ship from the first placement on.
  private spawnMissionNpcs(): void {
    const tick = this.trafficFleet;
    if (!tick?.catalog || this.npcSpawned || this.destroyed) return;
    this.npcSpawned = true;
    // Update-then-place, the reference's frame order (Engine.cpp:284-286).
    // (takeOff/checkLanded also update; the update is monotonic.)
    this.player.updateMissionNpcs();
    for (const mission of this.player.acceptedMissions) {
      for (const npc of mission.npcs) {
        // The fleet specs convert into ships once (the reference's
        // Instantiate, NPC.cpp:675-676 — at accept there, at first
        // placement here), and this view becomes the sink for the block's
        // on-trigger actions (the dispatch runs in NPC.do, NPC.cpp:
        // 723-796; the view applies the fired action and hosts its panel).
        npc.expandFleets({
          defs: tick.defs,
          isKnownModel: (name) => tick.catalog.has(name),
          drawName: (def, modelName) => {
            const model = tick.catalog.get(modelName);
            return model ? trafficGivenName(def, model, tick.phrases ?? null, Math.random) : '';
          },
          rand: Math.random,
        });
        npc.onAction = (action) => this.runNpcAction(mission, action);
        if (!npc.shouldSpawn()) continue;
        const escorts = npc.isEscort();
        // The home-system filter, with the escort exception (NPC.spawnsInSystem
        // — the reference routes escorts to the player across systems,
        // AI.cpp:2277-2298; this build re-places them at the player instead).
        if (!npc.spawnsInSystem(this.systemName)) continue;
        npc.ships.forEach((ship, index) => this.spawnNpcShip(mission, npc, ship, index, escorts));
      }
      // The reference fills "<npc>" / "<npc model>" after the fleet
      // conversion (NPC.cpp:703-708 — the last block with ships wins):
      // re-run the fill so an expanded fleet ship can front it (the
      // accept-time fill could not see fleet ships).
      for (const npc of mission.npcs) npc.fillSubstitutions(mission.npcSubs);
    }
  }

  // One NPC ship into the traffic list. The entry mode follows the block's
  // personality and the view: "entering" ships arrive from hyperspace at the
  // entry ring (Fleet::Enter via NPC.cpp:686-687, the ring at Fleet.cpp:459-462);
  // a takeoff from a planet launches them at the planet's surface — gated on
  // the launch traits (Engine.cpp:308-320: staying and waiting blocks are
  // placed instead, launching blocks always launch; wave 4A); anything else
  // is placed around the player (the reference places around the system
  // center / an inhabited planet, Fleet::Place). Escorts keep a formation
  // slot behind the player (the reference's escorts follow their parent,
  // AI.cpp:2267 area; the slot geometry is ours, as in the test swarm).
  private spawnNpcShip(
    mission: Mission,
    npc: NPC,
    npcShip: NpcShip,
    index: number,
    escort: boolean,
  ): void {
    const tick = this.trafficFleet;
    if (!tick?.catalog) return;
    // Destroyed ships are not re-placed (Engine.cpp:381-383).
    if (npcShip.destroyed) return;
    const model = tick.catalog.get(npcShip.model);
    if (!model) {
      console.warn(
        `mission "${mission.name}": npc ship model "${npcShip.model}" is not in the ship catalog — skipped`,
      );
      return;
    }
    // The hull's default outfits (engines, thrusters) are where its thrust
    // and drag live — resolved through the outfit catalog, as the fleet
    // spawns do (Traffic.ts instantiate).
    const installed: InstalledOutfit[] = [];
    for (const entry of model.outfits) {
      const outfit = tick.outfitCatalog.get(entry.name);
      if (outfit) installed.push({ outfit, count: entry.count });
    }

    let x: number;
    let y: number;
    let vx = 0;
    let vy = 0;
    let facing: number;
    // The entry flash / takeoff puff — a placed ship arrives without one
    // (the fleet spawns' place mode, Traffic.ts instantiate).
    let visual: TrafficVisual['kind'] | null = null;
    // The takeoff branch eases the hull out of the planet on the ramp.
    let takeoff = false;
    if (npc.hasPersonality('entering')) {
      // Hyperspace entry: a random point within the entry ring around the
      // system center (Fleet.cpp:459-462), marked with the entry flash.
      const angle = Math.random() * Math.PI * 2;
      const r = Math.random() * NPC_ENTRY_RADIUS;
      x = Math.cos(angle) * r;
      y = Math.sin(angle) * r;
      facing = Math.random() * 360;
      visual = 'warp-in';
    } else if (this.launchedFromPlanet && this.spawnPlanet
      // The launch gate (Engine.cpp:308-320, wave 4A): the ship launches
      // with the player from the planet they left unless the block is
      // staying or waiting; a "launching" block launches regardless
      // (Fleets.npcLaunchesWithPlayer — the reference's CanLand and
      // hasOwnPlanet arms have no model here).
      && npcLaunchesWithPlayer(npc.personality, true)) {
      // Take off from the planet the player left (Engine.cpp:320-323 +
      // :345-347): a random point inside the planet's disc, the velocity
      // 1 unit/step along the same random heading (Place(pos,
      // angle.Unit(), angle)), and the takeoff ramp (zoom 0→1) eases it
      // out. The old burst off the surface at a fraction of max speed was
      // ours.
      const planet = this.spawnPlanet;
      const pos = this.planetSystemPosition(planet.planet);
      const angleDeg = Math.random() * 360;
      const a = (angleDeg * Math.PI) / 180;
      const ux = Math.sin(a);
      const uy = -Math.cos(a);
      const r = Math.random() * this.planetRadius(planet.planet);
      x = pos.x + ux * r;
      y = pos.y + uy * r;
      vx = ux;
      vy = uy;
      facing = angleDeg;
      visual = 'takeoff';
      takeoff = true;
    } else {
      // Placed already in action around the player (the roam-offset style of
      // Fleet::Place, at the player rather than the system center — ours).
      const angle = Math.random() * Math.PI * 2;
      const offset = 300 + Math.random() * 200;
      x = this.state.x + Math.cos(angle) * offset;
      y = this.state.y + Math.sin(angle) * offset;
      facing = Math.random() * 360;
    }

    const ship = assembleTrafficShip(
      model,
      installed,
      npc.government,
      npc.personality,
      x,
      y,
      vx,
      vy,
      facing,
      0,
      escort ? { radius: 140 + Math.floor(index / 3) * 90, lateral: ((index % 3) - 1) * 90 } : null,
    );
    if (takeoff) {
      // The takeoff ramp (the reference's Place sets zoom 0 for a ship
      // leaving a planet): the ship rises into view over the ramp's steps.
      ship.takeoffZoom = 0;
    }
    ship.npc = true;
    // The given name the block states; the model name when it states none
    // (ShipFactory.h:84 — the reference draws the display model name).
    ship.givenName = npcShip.givenName || model.name;
    npcShip.ship = ship;
    npcShip.system = this.systemName;
    this.traffic.push(ship);
    this.npcRegistry.set(ship, { mission, npc, ship: npcShip });
    if (visual) this.trafficVisuals.push({ kind: visual, x, y });
  }

  // The disabled check the view runs after every ship hit (wave 2, item 1):
  // a traffic ship whose hull crossed its minimum-hull threshold (Ship::
  // IsDisabled, Ship.cpp:2914-2921 — minimumHullFor computed it at spawn) is
  // DISABLED, not destroyed (hull below zero is the destruction event, the
  // 'destroyed' case below). The DISABLE event rides:
  //   - the combat rating — the player's government disabling a ship that is
  //     not its own (PlayerInfo::HandleEvent, PlayerInfo.cpp:2891-2901: the
  //     actor-government gate + !IsYours; traffic ships never are the
  //     player's), and
  //   - the mission/NPC routing (routeNpcEvent below) — NPC.cpp:481-484's
  //     player-only bits do NOT include DISABLE, so the bit counts whoever
  //     fired it: an escort disabled by pirates stands immobile for the
  //     convoy's accompany gate (NPC.cpp:543-553), and a "disable" objective
  //     succeeds on it (NPC.cpp:98).
  // The reference posts no message for a disable (HandleEvent's rating arm is
  // the whole of it) — the ship visibly stopping is the feedback, and the
  // disabled hail pools answer a hail (the hail site below).
  private checkDisabledTransition(targetId: string, actorIsPlayer: boolean): void {
    // The player's own combatant (issue #33 / SPEC-0023): the disabled latch
    // the captain's self-repair runs on, on the same boundary traffic runs
    // (crossesDisabledBoundary). No combat rating rides it — the reference's
    // rating arm is !IsYours (PlayerInfo.cpp:2891-2901), and the player's own
    // ship never is.
    const pc = this.playerCombat;
    if (pc && targetId === pc.id) {
      if (crossesDisabledBoundary(
        { disabled: this.playerDisabled, minimumHull: this.playerMinimumHull },
        pc.hull,
      )) this.playerDisabled = true;
      return;
    }
    const entry = this.trafficCombatById.get(targetId);
    if (!entry) return;
    const ship = entry.ship;
    if (ship.dead || !crossesDisabledBoundary(ship, entry.combat.hull)) return;
    ship.disabled = true;
    if (actorIsPlayer) this.player.addCombatRating(ship.cost);
    this.routeNpcEvent(ship, SHIP_EVENT.DISABLE, actorIsPlayer);
  }

  // Route one traffic ship's event into its mission's NPC — the reference's
  // ShipEvent path (Mission.cpp:1479-1487 → NPC.cpp:445-518): the NPC
  // records the event bits and messages the status transition.
  private routeNpcEvent(ship: TrafficShip, type: number, actorIsPlayer: boolean): void {
    const reg = this.npcRegistry.get(ship);
    if (!reg) return;
    if (type & SHIP_EVENT.DESTROY) reg.ship.destroyed = true;
    const result = reg.mission.doShipEvent(
      { ship: reg.ship, type, actorIsPlayer },
      this.player.systemName,
    );
    if (result.failedNow)
      // The reference posts the "Mission failed" game message the moment the
      // event lands (NPC.cpp:503-507); this view's vehicle is the status
      // line.
      this.setStatusMessage(`Mission failed: "${reg.mission.title}".`);
    // The success transition (NPC.cpp:508-516) would show the NPC's dialog
    // or conversation — no intro npc block carries one; the mission-level
    // on-complete conversation covers the reward.
  }

  // One step of a disabled player ship's movement — Ship::DoMovement's
  // disabled arm (Ship.cpp:5546-5548: "Ships that can't move due to being
  // disabled or a lack of energy should drift to a stop": velocity × (1 −
  // dragForce)) plus the position integration. No turning, no thrust: the
  // ship keeps its facing and bleeds speed under drag — the same drift
  // traffic's disabled ships run (Traffic.ts's stepDisabledDrift).
  private stepDisabledDrift(): void {
    const physics = this.physics;
    if (!physics) return;
    const decay = 1 - physics.dragForce;
    this.state.vx *= decay;
    this.state.vy *= decay;
    this.state.speed = speedOf(this.state);
    this.state.x += this.state.vx;
    this.state.y += this.state.vy;
  }

  // One step of the captain's self-repair (issue #33 / SPEC-0023): while
  // disabled the hull rises at the fixed slow rate toward the repair-to-
  // undisable target (src/game/CaptainRepair.ts); at the target the disabled
  // state clears and control returns on the next step.
  private stepCaptainRepair(): void {
    if (!this.playerDisabled || this.gameOver) return;
    const pc = this.playerCombat;
    if (!pc) return;
    const result = stepCaptainRepair(pc.hull, pc.maxHull, this.playerMinimumHull);
    pc.hull = result.hull;
    if (result.cleared) this.playerDisabled = false;
  }

  // N — target the nearest ship in the system (the reference's "Select next
  // ship", keys.txt:15 — issue #25 fork 2 moved the command from T to N).
  private targetNearestShip(): void {
    const best = this.nearestShip();
    if (!best) {
      this.setStatusText('No ships in this system to target.');
      return;
    }
    this.applyShipTarget(best, `Targeted: ${best.givenName}. ${statusKey('hail')} to hail.`);
  }

  // The targeting row's Next — cycle past the current target, nearest first.
  private targetNextShip(): void {
    const ordered = this.traffic
      .filter((ship) => !ship.dead)
      .map((ship) => ({ ship, dist: this.distanceTo(ship) }))
      .sort((a, b) => a.dist - b.dist);
    if (ordered.length === 0) {
      this.setStatusText('No ships in this system to target.');
      return;
    }
    const current = this.targetShip && !this.targetShip.dead ? this.targetShip : null;
    const idx = current ? ordered.findIndex((entry) => entry.ship === current) : -1;
    const next = ordered[(idx + 1) % ordered.length].ship;
    this.applyShipTarget(next, `Targeted: ${next.givenName}. ${statusKey('hail')} to hail.`);
  }

  // The targeting row's Enemy — the nearest ship whose government is at war
  // with ours: Politics.isEnemy, the same test combat uses for friendly fire.
  private targetEnemyShip(): void {
    const politics = this.trafficFleet?.politics ?? null;
    if (!politics) {
      this.setStatusText("Enemy targeting needs the system's politics data.");
      return;
    }
    let best: TrafficShip | null = null;
    let bestDist = Infinity;
    for (const ship of this.traffic) {
      if (ship.dead) continue;
      if (!politics.isEnemy(PLAYER_GOVERNMENT, ship.government)) continue;
      const dist = this.distanceTo(ship);
      if (dist < bestDist) {
        bestDist = dist;
        best = ship;
      }
    }
    if (!best) {
      this.setStatusText('No enemies in this system.');
      return;
    }
    this.applyShipTarget(best, `Targeted enemy: ${best.givenName}.`);
  }

  private distanceTo(ship: TrafficShip): number {
    return Math.hypot(ship.state.x - this.state.x, ship.state.y - this.state.y);
  }

  private nearestShip(): TrafficShip | null {
    let best: TrafficShip | null = null;
    let bestDist = Infinity;
    for (const ship of this.traffic) {
      const dist = this.distanceTo(ship);
      if (dist < bestDist) {
        bestDist = dist;
        best = ship;
      }
    }
    return best;
  }

  private applyShipTarget(ship: TrafficShip | null, message: string): void {
    this.targetShip = ship;
    if (ship) {
      this.audio.play('target');
      // A message, not the per-frame status line (which would overwrite it).
      this.setStatusMessage(message);
    }
    this.refreshShipTargetMarker();
  }

  // T — hail the targeted ship (keys.txt:12 "Talk to selected ship" —
  // issue #25 fork 2 moved hail from H to T; the port's old T is the
  // target command, now N). The reference opens its HailPanel
  // (MainPanel.cpp:430-467); this build's reduction carries the panel's
  // message selection — the government's hail pool (enemy or friendly,
  // Politics::IsEnemy), the mute and language gates, the substitutions —
  // through src/game/Hails.ts and shows the line in the status message. The
  // panel's bribe, fuel/energy/repair-assist and tribute actions are not
  // modeled (docs/LIMITS.md; the Hails.ts header lists them).
  private hailTarget(): void {
    const ship = this.targetShip;
    if (!ship || ship.dead) {
      // A message, not the per-frame status line (which would overwrite it
      // before it can be read — the applyShipTarget rule); the orders'
      // no-target hint rides the same surface.
      this.setStatusMessage(`Target a ship first (${statusKey('target')}), then hail it.`);
      return;
    }
    const fleet = this.trafficFleet;
    const flag = this.player.flagship();
    const outcome = hail({
      government: ship.government,
      givenName: ship.givenName,
      personality: ship.personality,
      // The reference reads the hull's category for the Drone gate
      // (HailPanel.cpp:61-62); the catalog carries it.
      category: fleet?.catalog.get(ship.name)?.category ?? '',
      // The reference's Ship::IsDisabled (Government::GetHail's pool arm,
      // Government.cpp:709-714): a disabled ship answers from its
      // government's disabled pool — the real disabled state (wave 2, item
      // 1) drives it; a dead ship cannot be targeted, so the hail site never
      // sees one.
      isDisabled: ship.disabled,
    }, {
      governments: fleet?.governments ?? null,
      politics: fleet?.politics ?? null,
      phrases: fleet?.phrases ?? null,
      substitutions: playerHailSubstitutions({
        firstName: this.player.firstName,
        lastName: this.player.lastName,
        systemName: this.systemName,
        previousSystem: this.player.previousSystem,
        previousPlanet: this.player.previousPlanet,
        date: this.player.date,
        flagship: flag ? { givenName: flag.givenName, modelName: flag.model.name } : null,
      }),
    });
    this.audio.play('normal');
    if (outcome.kind === 'fixed') {
      // The reference's two canned responses (HailPanel.cpp:66-69) — shown
      // as-is; they read as the ship's words.
      this.setStatusMessage(outcome.text);
    } else if (outcome.text) {
      this.setStatusMessage(`${ship.givenName}: "${outcome.text}"`);
    }
    // An empty ship hail renders nothing: the reference's GetHail "" leaves
    // the panel message empty and skips the log line (Ship.cpp:1969-1970,
    // HailPanel.cpp:432-434) — the status line stays untouched.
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
      this.worldGroup.appendChild(this.shipTargetMarker);
    }
    // The relation's outline colour — the reference's ship-target-outline
    // palette (interfaces.txt:151-157) — and the in-range mark (SPEC-0027
    // REQ-0027.15): the dashed ring goes solid once the lock is inside the
    // firing reach. Change-detected, like the position writes around it.
    const relation = this.trafficShipRadarType(this.targetShip);
    const inBand = this.currentLockStatus().state === 'in-range';
    const cls = `flight-target-ring flight-target-ring--${relation}`
      + (inBand ? ' flight-target-ring--in-range' : '');
    if (this.shipTargetMarker.getAttribute('class') !== cls) {
      this.shipTargetMarker.setAttribute('class', cls);
    }
    this.shipTargetMarker.setAttribute('cx', String(this.targetShip.state.x));
    this.shipTargetMarker.setAttribute('cy', String(this.targetShip.state.y));
    this.shipTargetMarker.setAttribute('r', '40');
  }

  // Click an asteroid — select it. The reference's asteroid target
  // ("Select nearest asteroid", NEAREST_ASTEROID, keys.txt 'v') feeds the
  // mining AI (PlayerTargetMinable, AI.cpp:4944-4945); this build has no
  // player-side mining, so there is no asteroid-target surface to feed —
  // the click selects the rock (a ring marker), and at minimum a press on
  // it never steers or thrusts (handleSteerDown excludes data-asteroid).
  private selectAsteroid(instance: AsteroidInstance): void {
    if (this.targetAsteroid === instance) return;
    this.targetAsteroid = instance;
    this.audio.play('soft');
    this.refreshAsteroidMarker();
  }

  // The selection ring follows the rock (the field animates every step —
  // updateAsteroidTransforms calls this). A depleted minable leaves the
  // field and the selection clears with it.
  private refreshAsteroidMarker(): void {
    if (!this.worldGroup) return;
    const instance = this.targetAsteroid;
    if (!instance || (instance.minable && this.minableStates.get(instance)?.depleted)) {
      this.targetAsteroid = null;
      if (this.asteroidTargetMarker) {
        this.asteroidTargetMarker.remove();
        this.asteroidTargetMarker = null;
      }
      return;
    }
    if (!this.asteroidTargetMarker) {
      this.asteroidTargetMarker = document.createElementNS(SVG_NS, 'circle');
      this.worldGroup.appendChild(this.asteroidTargetMarker);
    }
    // The in-range mark (SPEC-0027 REQ-0027.15) — the asteroid carries no
    // relation colour; the dashed ring goes solid inside the firing reach
    // like the ship's. Read off the rock's own distance: a ship lock takes
    // precedence for the assist, but this ring marks the rock itself.
    const rockView = this.asteroidLock(instance);
    const inBand = rockView !== null
      && lockStatus(this.state, rockView, this.playerWeaponReach().maxRange).state === 'in-range';
    const cls = 'flight-target-ring' + (inBand ? ' flight-target-ring--in-range' : '');
    if (this.asteroidTargetMarker.getAttribute('class') !== cls) {
      this.asteroidTargetMarker.setAttribute('class', cls);
    }
    this.asteroidTargetMarker.setAttribute('cx', String(instance.x));
    this.asteroidTargetMarker.setAttribute('cy', String(instance.y));
    this.asteroidTargetMarker.setAttribute('r', String(ASTEROID_RADIUS + 4));
  }

  // --- the asteroid panel and the board command (SPEC-0030, issue #71) --------

  // True while a captain-only job runs (REQ-0030.7): no crew is left to
  // fly — the controls, the fire command and the engagement commands are
  // withheld and the ship drifts (the disabled drift path) until the job
  // ends or is cancelled. A spare-crew job leaves the ship flyable.
  private get boardUnmanned(): boolean {
    return this.asteroidPanel?.job?.assignedCrew === 'captain';
  }

  // The unmanned refusal (REQ-0030.7): the engagement commands post it
  // until the job ends or is cancelled.
  private unmannedHint(): void {
    this.setStatusMessage('The ship is unmanned — the crew is working the rock.');
    this.audio.play('failure');
  }

  // The board command (B — keys.txt:11 "Board selected ship"; issue #70 /
  // SPEC-0030 REQ-0030.3, and the orders cluster's Board button shares
  // it): the ship lock takes the board order — the CanBoard gate and the
  // order path are the Board button's existing ones (SPEC-0018); a locked
  // asteroid inside the board radius opens its panel (REQ-0030.4); the
  // misses read hints. AsteroidOps' boardDecision carries the rule.
  private activateBoard(): void {
    if (!this.physics || this.landing || this.hyperspace || this.gameOver) return;
    const ship = this.targetShip && !this.targetShip.dead && this.traffic.includes(this.targetShip)
      ? this.targetShip
      : null;
    const rock = this.targetAsteroid;
    const rockLive = rock !== null
      && !(rock.minable && this.minableStates.get(rock)?.depleted === true);
    const index = rockLive && this.scene ? this.scene.asteroids.indexOf(rock) : -1;
    const distance = rockLive && index >= 0 && this.state
      ? Math.hypot(rock.x - this.state.x, rock.y - this.state.y)
      : Number.POSITIVE_INFINITY;
    const decision = boardDecision({
      shipLocked: ship !== null,
      asteroidLocked: rockLive && index >= 0,
      asteroidInRange: canBoardAsteroid(distance),
    });
    if (decision === 'ship-order') {
      this.engageShipOrder('board');
      return;
    }
    // Inside the radius the panel opens at once when the ship has already
    // landed on the rock; otherwise the command docks first — the owner's
    // "once we are 'attached' to the asteroid or 'landed on' it, then the
    // menu should open" (REQ-0030.4). Outside it, the command flies the
    // ship to the rock: the boarding approach matches the rock's velocity
    // and keeps a closing speed that reads the distance (REQ-0030.4, the
    // owner's 2026-12-10 direction); a re-press cancels with a report.
    // The approach refuses the unmanned ship like every engagement
    // (REQ-0030.7).
    if (decision === 'open-panel' && rockLive && index >= 0 && distance <= LAND_HOLD) {
      this.openAsteroidPanel(rock, index);
      return;
    }
    if ((decision === 'open-panel' || decision === 'hint-too-far') && rockLive && index >= 0) {
      if (this.boardUnmanned) {
        this.unmannedHint();
        return;
      }
      if (this.autopilot === 'board' && this.boardApproachRock === rock) {
        this.autopilot = null;
        this.boardApproachRock = null;
        this.setStatusMessage('Boarding approach cancelled.');
        this.audio.play('soft');
        return;
      }
      this.cancelShipOrder();
      this.autopilot = 'board';
      this.boardApproachRock = rock;
      this.setStatusMessage('Matching the rock\'s motion — closing in.');
      this.audio.play('soft');
      return;
    }
    this.setStatusMessage('Target a ship or click an asteroid, then board.');
    this.audio.play('failure');
  }

  // The in-system minerals (REQ-0030.8's pool): the payload outfits of the
  // minables the system file lists (AsteroidOps.inSystemMinerals).
  private systemMineralNames(): string[] {
    if (!this.scene) return [];
    const names = this.scene.asteroids.filter(a => a.minable).map(a => a.name);
    return inSystemMinerals(names, this.minableDefs);
  }

  // Open the boarded rock's panel (REQ-0030.5/.6): the name, the
  // composition and the actions. The panel is centered over the flight
  // view and not modal — the flight keys reach the ship.
  private openAsteroidPanel(instance: AsteroidInstance, index: number): void {
    if (this.asteroidPanel?.instance === instance) return;
    // The docking seat (REQ-0030.4, the owner's 2026-12-10 direction: "the
    // docking to occur by sitting straight on the comet, rather than on its
    // side"): the ship lands with its nose along the rock-ship radial —
    // pointing away from the rock, the tail to the surface, the ship sitting
    // on it — not at whatever angle the closing approach left it. The
    // velocity-matching steering faces the ship along the closing error,
    // which on an orbiting rock reads oblique to the surface; the landing
    // seats it radially. facing is in angle steps; facingToward reads degrees.
    if (this.state) {
      this.state.facing = degreesToSteps(
        facingToward(instance.x, instance.y, this.state.x, this.state.y),
      );
    }
    // Switching rocks mid-job ends the job — with a message, not silently
    // (the review's finding 4): the crew returns, no component is made.
    const prev = this.asteroidPanel;
    this.closeAsteroidPanel(
      prev?.job
        ? (prev.job.kind === 'repair'
          ? 'Crafting ended with the rock you left.'
          : 'Mining ended with the rock you left.')
        : undefined,
    );
    const lines: string[] = [];
    if (instance.minable) {
      const def = this.minableDefs.get(instance.name);
      const minerals = def?.payloads.map(p => p.outfit) ?? [];
      lines.push('Type: minable.');
      lines.push(minerals.length > 0
        ? `Composition: ${minerals.join(', ')}.`
        : 'Composition: none stated.');
    } else {
      const family = asteroidFamily(instance.name);
      lines.push(`Type: regular asteroid — ${family ?? 'unknown'} family.`);
      const systemMinerals = this.systemMineralNames();
      const similar = similarInSystemMinerals(family, systemMinerals);
      if (similar.length > 0) lines.push(`Resembles (in-system): ${similar.join(', ')}.`);
      else if (systemMinerals.length > 0) lines.push('No similar in-system minerals — a mine yields any at random.');
      else lines.push('This system carries no minable minerals.');
    }
    const panel = document.createElement('div');
    panel.className = 'flight-asteroid-panel';
    const title = document.createElement('div');
    title.className = 'flight-asteroid-title';
    title.textContent = instance.name;
    panel.appendChild(title);
    const linesEl = document.createElement('div');
    linesEl.className = 'flight-asteroid-lines';
    for (const line of lines) {
      const row = document.createElement('div');
      row.className = 'flight-asteroid-line';
      row.textContent = line;
      linesEl.appendChild(row);
    }
    panel.appendChild(linesEl);
    const crew = document.createElement('div');
    crew.className = 'flight-asteroid-crew';
    crew.style.display = 'none';
    this.asteroidPanelCrew = crew;
    panel.appendChild(crew);
    const job = document.createElement('div');
    job.className = 'flight-asteroid-job';
    job.style.display = 'none';
    const jobLabel = document.createElement('div');
    jobLabel.className = 'flight-asteroid-job-label';
    const jobMeter = document.createElement('div');
    jobMeter.className = 'flight-meter';
    const jobFill = document.createElement('div');
    jobFill.className = 'flight-meter-fill flight-meter-fill--hull';
    jobMeter.appendChild(jobFill);
    job.append(jobLabel, jobMeter);
    this.asteroidPanelJob = job;
    this.asteroidPanelJobLabel = jobLabel;
    this.asteroidPanelJobFill = jobFill;
    panel.appendChild(job);
    const actions = document.createElement('div');
    actions.className = 'flight-asteroid-actions';
    const mkButton = (label: string, onClick: () => void): HTMLButtonElement => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'flight-button flight-asteroid-action';
      button.textContent = label;
      button.addEventListener('mouseenter', () => this.audio.play('soft'));
      button.addEventListener('click', onClick);
      return button;
    };
    const craft = mkButton('Make repair component', () => this.startPanelJob('repair'));
    this.asteroidPanelCraft = craft;
    actions.appendChild(craft);
    // The mine action works on every rock (REQ-0030.8, the owner's
    // 2026-12-10 amendment): a regular asteroid scavenges its family's
    // minerals; a minable yields its own composition — the sustainable way
    // to work a minable (it never depletes the rock, shooting it does),
    // the job's time scaled to the rock's hardness.
    const mine = mkButton('Mine', () => this.startPanelJob('scavenge'));
    this.asteroidPanelMine = mine;
    actions.appendChild(mine);
    const cancel = mkButton('Cancel', () => this.cancelPanelJob());
    cancel.style.display = 'none';
    this.asteroidPanelCancel = cancel;
    actions.appendChild(cancel);
    actions.appendChild(mkButton('Close', () => this.closeAsteroidPanel()));
    panel.appendChild(actions);
    this.element.appendChild(panel);
    this.asteroidPanel = {
      index,
      instance,
      job: null,
      assignment: null,
    };
    // The rock's mining-economy state is readied at the landing (the climb
    // and the value left persist while you are in-system).
    this.rockMineState(instance);
    this.panelRockPrev = { x: instance.x, y: instance.y };
    this.panelDepletedPending = false;
    this.asteroidPanelEl = panel;
    this.audio.play('soft');
    this.refreshAsteroidPanel();
  }

  // Close the panel and cancel any running job (REQ-0030.5/.11). The
  // close is the leave: the job ends without its cancel message (the
  // panel going away is the feedback); the rock-gone interrupt posts one.
  private closeAsteroidPanel(message?: string): void {
    // The boarded rock's deferral (REQ-0030.13): a minable depleted while
    // boarded departs now — the close is when the ordinary departure takes
    // the body (the payload already dropped at the depletion).
    const panel = this.asteroidPanel;
    if (panel && this.panelDepletedPending) {
      for (const entry of this.asteroidEls)
        if (entry.instance === panel.instance) entry.el.style.display = 'none';
    }
    this.panelDepletedPending = false;
    this.panelRockPrev = null;
    if (this.asteroidPanel?.job) {
      this.asteroidPanel.job = null;
      this.asteroidPanel.assignment = null;
    }
    this.syncMiningMark(null);
    this.asteroidPanel = null;
    this.asteroidPanelEl?.remove();
    this.asteroidPanelEl = null;
    this.asteroidPanelCrew = null;
    this.asteroidPanelJob = null;
    this.asteroidPanelJobLabel = null;
    this.asteroidPanelJobFill = null;
    this.asteroidPanelCraft = null;
    this.asteroidPanelMine = null;
    this.asteroidPanelCancel = null;
    if (message) this.setStatusMessage(message);
  }

  // Cancel the running job, keeping the panel (REQ-0030.7): the crew
  // returns, no component is fabricated, the actions re-enable.
  private cancelPanelJob(): void {
    const panel = this.asteroidPanel;
    if (!panel?.job) return;
    const kind = panel.job.kind;
    panel.job = null;
    panel.assignment = null;
    this.syncMiningMark(null);
    this.setStatusMessage(kind === 'repair' ? 'Crafting cancelled.' : 'Mining cancelled.');
    this.refreshAsteroidPanel();
  }

  // The rock's mining-economy state, readied lazily at first touch (the
  // landing readies it too): the climb counts and the value left, carried
  // while the rock stays in-system.
  private rockMineState(instance: AsteroidInstance): MineState {
    let state = this.rockMineStates.get(instance);
    if (!state) {
      state = initMineState();
      this.rockMineStates.set(instance, state);
    }
    return state;
  }

  // The mined overflow past the hold's fit (REQ-0030.8, the owner's
  // 2026-12-10 rule: "anything mined beyond cargo capacity gets thrown into
  // space as jettison"): the excess spawns as drifting flotsam boxes at the
  // rock — recoverable, the same boxes a destroyed minable drops.
  private jettisonOverflow(mineral: string, count: number, rock: AsteroidInstance): void {
    if (count <= 0) return;
    this.flotsamItems.push(...spawnFlotsam(
      [{ outfit: mineral, count }],
      rock.x, rock.y, 0, 0, Math.random,
    ));
  }

  // Start the panel's job (REQ-0030.7/.8): the crew assignment decides
  // whether the ship stays flyable; the job takes the ship's attention —
  // an autopilot or an order in flight ends (the one-command-slot rule,
  // REQ-0018.10).
  private startPanelJob(kind: AsteroidJobKind): void {
    const panel = this.asteroidPanel;
    if (!panel || panel.job) return;
    // Landing on a rock is instantaneous (SPEC-0034 REQ-0034.1 — the
    // boarding lockout is withdrawn): the actions work the moment the
    // panel opens.
    if (this.landing || this.hyperspace || this.gameOver) return;
    // A minable's hull scales the mine job's time to the rock's hardness
    // (REQ-0030.8, the owner's 2026-12-10 amendment); a regular asteroid
    // and the repair job carry no hull (the fixed base). The climb reads
    // the chunks already mined from the rock — each makes the next job
    // dearer (×1.2 and +1 s, after the crew scaling).
    const hull = panel.instance.minable
      ? this.minableDefs.get(panel.instance.name)?.hull
      : undefined;
    const chunksMined = panel.instance.minable
      ? this.rockMineState(panel.instance).chunksMined
      : 0;
    const { job, assignment } = startAsteroidJob(
      kind, panel.index, this.shipInfo?.requiredCrew ?? 1, hull, chunksMined,
    );
    panel.job = job;
    panel.assignment = assignment;
    this.autopilot = null;
    this.cancelShipOrder();
    if (assignment.incapacitated) this.unmannedHint();
    this.refreshAsteroidPanel();
  }

  // The job's completion (REQ-0030.7/.8): the component count, or the
  // scavenge roll through the harvested-outfit path. The crew returns
  // with it (the job clears); the panel stays for the next action.
  private finishPanelJob(): void {
    const panel = this.asteroidPanel;
    if (!panel?.job) return;
    const kind = panel.job.kind;
    // The mine yield reads the job's crew (REQ-0030.15, the owner's
    // amendment: the yield multiplies by crew) — capture it before the
    // assignment clears.
    const crewCount = panel.assignment?.crewCount
      ?? this.shipInfo?.requiredCrew ?? 1;
    panel.job = null;
    panel.assignment = null;
    this.syncMiningMark(null);
    if (kind === 'repair') {
      this.player.repairParts += 1;
      this.setStatusMessage(`Repair component fabricated — ${this.player.repairParts} carried.`);
      this.audio.play('soft');
    } else {
      // The mine job (REQ-0030.8, .15, the owner's 2026-12-10 redesign +
      // live-test amendment): a minable is worked by the mining economy —
      // every job succeeds, the yield is the random (uniform per crew
      // member × the crew, capped by the rock's value), the climb
      // escalating the next job. A regular asteroid keeps the flat
      // scavenge roll. Anything mined past the hold's fit is jettisoned
      // into space as drifting flotsam — never left in the rock.
      if (panel.instance.minable) {
        const def = this.minableDefs.get(panel.instance.name);
        const state = this.rockMineState(panel.instance);
        const mineral = pickMineableMineral(def, Math.random);
        if (mineral === null) {
          this.setStatusMessage('This rock carries no minable minerals — the job yielded nothing.');
        } else {
          const value = this.harvestOutfits.get(mineral)?.cost ?? 0;
          const result = mineRoll(state, value, crewCount, Math.random);
          this.rockMineStates.set(panel.instance, result.state);
          if (result.units > 0) {
            this.deliverMineYield(mineral, result.units, panel.instance);
          } else if (result.depleted) {
            this.setStatusMessage('The rock is worked out — its value is spent.');
          } else {
            // The dice came up empty — the rock holds more; re-roll.
            this.setStatusMessage('The crew came away empty-handed — the rock holds more; try again.');
          }
        }
      } else {
        const family = asteroidFamily(panel.instance.name);
        if (!rollScavenge(Math.random)) {
          this.setStatusMessage('The rock yielded nothing workable.');
        } else {
          const mineral = pickScavengeMineral(
            family,
            this.systemMineralNames(),
            Math.random,
          );
          if (mineral === null) {
            this.setStatusMessage('This system carries no minable minerals — the rock yielded nothing.');
          } else {
            this.deliverMineYield(mineral, SCAVENGE_AMOUNT, panel.instance);
          }
        }
      }
    }
    this.refreshAsteroidPanel();
    this.refreshRepairButton();
  }

  // Deliver a mined yield: the hold takes what fits, the rest is thrown into
  // space as jettison (REQ-0030.8, the owner's 2026-12-10 rule) — drifting
  // flotsam boxes at the rock, recoverable like any other drop.
  private deliverMineYield(
    mineral: string,
    units: number,
    rock: AsteroidInstance,
  ): void {
    const added = this.player.addHarvestedOutfit(mineral, units);
    const overflow = units - added;
    if (added > 0) this.player.recordHarvest(mineral);
    this.jettisonOverflow(mineral, overflow, rock);
    if (added > 0 && overflow > 0) {
      this.setStatusMessage(
        `Mined ${added} ${mineral} — the hold is full; ${overflow} jettisoned into space.`,
      );
    } else if (added > 0) {
      this.setStatusMessage(`Mined ${added} ${mineral} from the rock.`);
    } else {
      this.setStatusMessage(
        `The hold has no space — ${units} ${mineral} jettisoned into space.`,
      );
    }
    this.audio.play('soft');
  }

  // The panel's engine step (REQ-0030.11): the interruption rules read
  // ahead of the phase gates, the job advances while the scene holds. The
  // job is anchored to its rock, not to distance — the rocks drift (the
  // minables ride their ellipses) and a distance rule would cancel jobs
  // within seconds on drift alone.
  private stepAsteroidPanel(): void {
    const panel = this.asteroidPanel;
    if (!panel) return;
    const instance = panel.instance;
    const rockGone = !this.scene
      || !this.scene.asteroids.includes(instance);
    if (jobShouldCancel({
      rockGone,
      systemChange: Boolean(this.landing) || Boolean(this.hyperspace),
      destroyed: this.gameOver,
    })) {
      const hadJob = panel.job !== null;
      this.closeAsteroidPanel(hadJob && rockGone ? 'The boarded rock is gone.' : undefined);
      return;
    }
    if (!panel.job) return;
    // The drill loop and the working mark ride the mine job (SPEC-0034
    // REQ-0034.3/.4): the loop re-triggers each step (the keep-alive keeps
    // it alive; the job's end lets the fade run) and the ring follows the
    // rock. The repair job is crafting, not mining — neither rides it.
    if (panel.job.kind === 'scavenge' && this.state) {
      this.audio.playAt('drill', instance.x - this.state.x, instance.y - this.state.y);
      this.syncMiningMark(instance);
    }
    if (stepAsteroidJob(panel.job)) this.finishPanelJob();
    else this.refreshAsteroidPanel();
  }

  // The pulsing working mark (SPEC-0034 REQ-0034.4): a status ring over the
  // rock a mine job is working — the owner's "easy and simple to implement
  // and more of a status indicator than anything else". Created on demand in
  // the world group, it follows the rock's live position each step; null
  // removes it (the job's end, the cancel, the close).
  private syncMiningMark(instance: AsteroidInstance | null): void {
    if (!instance) {
      this.miningRingEl?.remove();
      this.miningRingEl = null;
      return;
    }
    if (!this.miningRingEl) {
      if (!this.worldGroup) return;
      const ring = document.createElementNS(SVG_NS, 'circle');
      ring.setAttribute('class', 'flight-mining-ring');
      ring.setAttribute('r', String(ASTEROID_RADIUS + 5));
      this.worldGroup.appendChild(ring);
      this.miningRingEl = ring;
    }
    this.miningRingEl.setAttribute('cx', instance.x.toFixed(1));
    this.miningRingEl.setAttribute('cy', instance.y.toFixed(1));
  }

  // The panel's refresh: the crew line, the job's countdown and bar, the
  // buttons' states (REQ-0030.5/.7).
  private refreshAsteroidPanel(): void {
    const panel = this.asteroidPanel;
    if (!panel) return;
    const job = panel.job;
    if (this.asteroidPanelCrew) {
      this.asteroidPanelCrew.style.display = job ? '' : 'none';
      if (job) {
        this.asteroidPanelCrew.textContent = job.assignedCrew === 'captain'
          ? 'The captain is working the rock — the ship is adrift until the job ends.'
          : 'A spare crew member is working the rock — the ship stays under your control.';
      }
    }
    if (this.asteroidPanelJob) {
      this.asteroidPanelJob.style.display = job ? '' : 'none';
      if (job && this.asteroidPanelJobLabel && this.asteroidPanelJobFill) {
        const left = Math.max(
          0,
          Math.ceil((job.totalSteps - job.elapsedSteps) / STEPS_PER_SECOND),
        );
        this.asteroidPanelJobLabel.textContent =
          `${job.kind === 'repair' ? 'Repair component' : 'Mining'} — ${left}s`;
        const fraction = Math.min(100, (job.elapsedSteps / job.totalSteps) * 100);
        this.asteroidPanelJobFill.style.width = `${fraction.toFixed(1)}%`;
      }
    }
    if (this.asteroidPanelCraft) this.asteroidPanelCraft.disabled = Boolean(job);
    if (this.asteroidPanelMine) this.asteroidPanelMine.disabled = Boolean(job);
    if (this.asteroidPanelCancel) this.asteroidPanelCancel.style.display = job ? '' : 'none';
  }

  private stepTether(): void {
    const panel = this.asteroidPanel;
    if (!panel || !this.state) {
      this.panelRockPrev = null;
      return;
    }
    const rock = panel.instance;
    const next = { x: rock.x, y: rock.y };
    if (!this.panelRockPrev) {
      // The attach step (REQ-0030.12): the velocity matches from the first
      // step — the relative closing stops and the ship comes to rest on
      // the rock as the menu opens.
      this.panelRockPrev = next;
      this.state.vx = rock.vx;
      this.state.vy = rock.vy;
      this.state.speed = speedOf(this.state);
      return;
    }
    // The tie (REQ-0030.12, the owner's 2026-12-10 direction: the ship is
    // tied to the rock, not carried beside it): the rock's per-step
    // velocity carries the ship — stepFlight integrates it — and the wrap
    // jump's excess shifts the position, so the ship warps with the rock
    // and never drifts off it. Thrust stays free: the view applied it on
    // top this step; the match re-reads the rock's velocity each step.
    stepTethered(this.state, this.panelRockPrev, rock);
    this.state.speed = speedOf(this.state);
    this.panelRockPrev = next;
  }

  // One engine step of the depletion fragments (REQ-0030.2) — the drift
  // and the expiry; the elements sync with the living list.
  private stepDebris(): void {
    if (!this.debrisFragments.length) return;
    this.debrisFragments = stepDebrisFragments(this.debrisFragments);
  }

  // Sync the fragment elements: a fragment gains its element (the parent
  // minable's sprite, scaled and fading), a spent fragment's leaves, the
  // living ones follow their positions (the flotsam pattern).
  private syncDebrisElements(): void {
    if (!this.debrisGroup) return;
    this.debrisEls = this.debrisEls.filter(entry => {
      if (!this.debrisFragments.includes(entry.frag)) {
        entry.el.remove();
        return false;
      }
      return true;
    });
    for (const frag of this.debrisFragments) {
      if (this.debrisEls.some(entry => entry.frag === frag)) continue;
      const el = document.createElementNS(SVG_NS, 'image');
      this.setSpriteFrame0(el, asteroidSpriteFrame0(frag.sprite));
      const size = 35 * frag.scale;
      el.setAttribute('x', String(-size / 2));
      el.setAttribute('y', String(-size / 2));
      el.setAttribute('width', String(size));
      el.setAttribute('height', String(size));
      el.setAttribute('class', 'flight-debris-fragment');
      el.addEventListener('load', () => {
        const w = (el as unknown as { naturalWidth?: number }).naturalWidth ?? 70;
        const h = (el as unknown as { naturalHeight?: number }).naturalHeight ?? 70;
        const sw = w * SPRITE_WORLD_SCALE * frag.scale;
        const sh = h * SPRITE_WORLD_SCALE * frag.scale;
        el.setAttribute('x', String(-sw / 2));
        el.setAttribute('y', String(-sh / 2));
        el.setAttribute('width', String(sw));
        el.setAttribute('height', String(sh));
      });
      this.debrisGroup.appendChild(el);
      this.debrisEls.push({ el, frag, last: '' });
    }
    for (const entry of this.debrisEls) {
      const opacity = Math.max(0, 1 - entry.frag.ageSteps / entry.frag.lifetimeSteps);
      const transform = `translate(${entry.frag.x.toFixed(1)}, ${entry.frag.y.toFixed(1)})`;
      const key = `${transform}|${opacity.toFixed(2)}`;
      if (key === entry.last) continue;
      entry.el.setAttribute('transform', transform);
      entry.el.setAttribute('opacity', opacity.toFixed(2));
      entry.last = key;
    }
  }

  // The HUD repair action (REQ-0030.9): one component restores 25% of the
  // maximum hull, capped; the count drops. The disabled clear rides the
  // existing read — the captain's self-repair clears the disabled state
  // when the hull passes the repair target (CaptainRepair.ts).
  private useRepairPart(): void {
    const pc = this.playerCombat;
    if (!pc || this.gameOver || this.player.repairParts <= 0) return;
    const result = applyRepairPart(pc.hull, pc.maxHull);
    if (!result.consumed) return;
    pc.hull = result.hull;
    this.player.repairParts -= 1;
    this.setStatusMessage(`Repair component used — hull restored ${Math.round(result.repaired)}.`);
    this.audio.play('soft');
    this.refreshRepairButton();
  }

  // The repair button's visibility and count — refreshIntegrity's cache is
  // the hull text's, and the button reads the count too, so it refreshes
  // on its own each frame (updateHud).
  private refreshRepairButton(): void {
    if (!this.repairButton || !this.playerCombat) return;
    const pc = this.playerCombat;
    const show = this.player.repairParts > 0 && pc.hull < pc.maxHull && !this.gameOver;
    const display = show ? '' : 'none';
    if (this.repairButton.style.display !== display) this.repairButton.style.display = display;
    const text = `repair ×${this.player.repairParts}`;
    if (this.repairButton.textContent !== text) this.repairButton.textContent = text;
  }

  // The traffic group. Ships arrive over time (the fleet rolls the entry
  // seeding and the per-step arrival rolls), so their sprites are created as
  // they arrive.
  private trafficGroup: SVGGElement | null = null;

  private buildTraffic(): void {
    if (!this.worldGroup) return;
    this.traffic = [];
    this.trafficEls = [];
    this.trafficVisuals = [];
    this.trafficSpriteSizes = new Map();
    const group = document.createElementNS(SVG_NS, 'g');
    group.setAttribute('class', 'flight-traffic');
    this.trafficGroup = group;
    this.worldGroup.appendChild(group);
    this.initTrafficFleet();
  }

  // The traffic ship's radar relation (the reference's Ship::RadarType,
  // Engine.cpp:85-103, via shipRadarType): the radar dot's colour and the
  // load-time glow's colour (issue #6) read this one call, so the sky and
  // the radar never disagree about friend-or-foe.
  private trafficShipRadarType(ship: TrafficShip): RadarType {
    const isEnemyGov = this.politicsInstance
      ? this.politicsInstance.isEnemy(PLAYER_GOVERNMENT, ship.government)
      : false;
    return shipRadarType({
      disabled: ship.disabled,
      // The mission NPCs fly for the player — the reference's IsYours /
      // escort arm (Engine.cpp:98-99).
      isYours: ship.npc,
      governmentIsEnemy: isEnemyGov,
      targetsPlayer: this.trafficAI.get(ship)?.targetId === 'player',
    });
  }

  // The sprite element for one traffic ship. The ship rides a group: the
  // glow stand-in (issue #6) and the sprite share the group's per-frame
  // transform (updateTrafficTransforms), so the glow tracks the ship while
  // its sprite is pending and no new per-frame work is added (REQ-0009.5).
  private createTrafficEl(ship: TrafficShip): SVGGElement {
    const group = document.createElementNS(SVG_NS, 'g');
    const img = document.createElementNS(SVG_NS, 'image');
    this.setSpriteFrame0(img, shipSpriteFrame0(ship.sprite));
    img.setAttribute('data-ship', ship.name);
    img.setAttribute('x', String(-SHIP_BOX_W / 2));
    img.setAttribute('y', String(-SHIP_BOX_H / 2));
    img.setAttribute('width', String(SHIP_BOX_W));
    img.setAttribute('height', String(SHIP_BOX_H));
    img.addEventListener('click', () => {
      this.targetShip = ship;
      this.audio.play('soft');
      this.setStatusMessage(`Targeted: ${ship.givenName}. ${statusKey('hail')} to hail.`);
      this.refreshShipTargetMarker();
    });
    // The glow's relation is read once at creation: the glow lives only
    // until the sprite loads, and the radar dot re-reads the classification
    // on its own key changes (REQ-0009.4).
    const glow = this.shipGlow(this.trafficShipRadarType(ship));
    img.addEventListener('load', () => {
      glow.remove();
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
        // The radar's dot size reads the drawn dimensions (Engine.cpp:2880).
        this.trafficSpriteSizes.set(ship, { w: sw, h: sh });
      }
    });
    group.append(glow, img);
    this.trafficGroup?.appendChild(group);
    return group;
  }

  // The flashes the traffic step produced: a hyperspace charge, entry or
  // exit, a takeoff, or a landing. The jump sounds are the reference's
  // per-event ones (Engine.cpp:1962-1996), each played at the ship's
  // position (positional gain + pan, Audio.ts playAt) — with the departure
  // charge moved earlier by owner request (SPEC-0033 REQ-0033.4): 'hyperdrive
  // out' sounds where the ship begins LOADING for the jump (the 'warp-charge'
  // visual, the first prepare-for-hyperspace maneuver step), not at the
  // ramp's start (the reference's moment); the ramp-start 'warp-out' keeps
  // its flash and plays no sound. The flagship's own departure cue is
  // 'hyperdrive' at the listener (the autopilot's jump branch).
  private drainTrafficVisuals(): void {
    for (const v of this.trafficVisuals) {
      const dx = v.x - this.state.x;
      const dy = v.y - this.state.y;
      if (v.kind === 'warp-charge') {
        // The loading charge: sound only — the flash marks the warp itself,
        // and the ramp's warp-out posts it where the entry begins.
        this.audio.playAt('hyperdriveOut', dx, dy);
      } else {
        this.addWarpFlash(v.x, v.y);
        if (v.kind === 'warp-in') {
          this.audio.playAt('hyperdriveIn', dx, dy);
          // The radar ping artifact + blip for the warping-in contact
          // (owner design 2026-12-07): the ship is appearing at (x, y) right
          // now — the blip rides the radar from the arrival bearing.
          this.spawnRadarPing(v.x, v.y);
          this.audio.ping();
        }
        // warp-out plays no sound: the charge already sounded with the
        // loading (SPEC-0033). takeoff and land as before.
        else if (v.kind === 'takeoff') this.audio.playAt('takeoff', dx, dy);
        else if (v.kind === 'land') this.audio.playAt('landing', dx, dy);
      }
    }
    this.trafficVisuals = [];
  }

  // --- weapons (src/game/Weapons.ts) ------------------------------------------

  // The player's shields/hull combatant — the reference's levels.shields/hull,
  // from the ship's base attributes (the Ship Info tab's numbers; shield
  // generators add the regeneration rate, not the maximum — power.txt).
  private initPlayerCombat(): void {
    if (!this.shipInfo || this.playerCombat) return;
    // The disabled threshold the player's combatant latches on (issue #33 /
    // SPEC-0023) — the same computation traffic ships run at spawn
    // (Traffic.ts's assembleTrafficShip).
    this.playerMinimumHull = minimumHullFor(this.shipInfo.ship, this.shipInfo.outfits);
    this.playerCombat = {
      id: 'player',
      x: this.state.x,
      y: this.state.y,
      vx: this.state.vx,
      vy: this.state.vy,
      radius: SHIP_RADIUS,
      shields: this.shipInfo.shields,
      maxShields: this.shipInfo.shields,
      hull: this.shipInfo.hull,
      maxHull: this.shipInfo.hull,
      dead: false,
    };
  }

  // Build the firing mounts from the installed outfits (the owned ship's live
  // outfit list, resolved by the flight scene's ship info). An Ammunition
  // outfit with no launcher installed fires through its launcher's spec — the
  // labeled stand-in (Weapons.ts header; no cargo/ammo model).
  private buildWeaponSystem(infos: Map<string, OutfitWeaponInfo>): void {
    if (!this.shipInfo) return;
    const installed = this.shipInfo.outfits.map(i => ({ name: i.outfit.name, count: i.count }));
    this.weaponSystem = new WeaponSystem(createWeaponMounts(infos, installed));
  }

  // --- traffic combat (src/game/TrafficCombat.ts) -----------------------------

  // The resolved personality of one traffic ship (src/game/Personality.ts),
  // built once per ship from the stored token lists.
  private shipPersonality(ship: TrafficShip): Personality {
    let persona = this.trafficPersona.get(ship);
    if (!persona) {
      persona = new Personality(ship.personality);
      this.trafficPersona.set(ship, persona);
    }
    return persona;
  }

  // The combat state and weapon system for one traffic ship, built lazily
  // from the hull's default outfits once the weapon specs are loaded. A hull
  // with no weapon outfits gets nothing: unarmed ships never fight.
  private ensureTrafficCombat(
    ship: TrafficShip,
  ): { state: TrafficCombatState; system: WeaponSystem } | null {
    const existing = this.trafficAI.get(ship);
    const existingSystem = this.trafficSystems.get(ship);
    if (existing && existingSystem) return { state: existing, system: existingSystem };
    if (!this.weaponInfos) return null;
    const model = this.trafficFleet?.catalog.get(ship.name);
    if (!model) return null;
    const installed = model.outfits.map((o) => ({ name: o.name, count: o.count }));
    const mounts = createWeaponMounts(this.weaponInfos, installed);
    if (mounts.length === 0) return null;
    let range = 0;
    let minRange = Infinity;
    let speed = 0;
    for (const mount of mounts) {
      range = Math.max(range, mount.spec.range);
      minRange = Math.min(minRange, mount.spec.range);
      speed = Math.max(speed, mount.spec.velocity + mount.spec.randomVelocity / 2);
    }
    const state = noCombatState();
    state.maxRange = range;
    // The engagement band's long-weapon arm reads the shortest weapon range
    // (AI.cpp:1616-1618 — every weapon out-ranging 1000 engages 1.5× max).
    state.minRange = Number.isFinite(minRange) ? minRange : 0;
    state.projectileSpeed = speed;
    const system = new WeaponSystem(mounts);
    this.trafficAI.set(ship, state);
    this.trafficSystems.set(ship, system);
    return { state, system };
  }

  // One step of traffic combat, in the reference's frame order (Engine::Advance
  // fires every ship's weapons in the same pass): every armed ship re-picks
  // its target when due, steers by the AI's attack command (consumed by the
  // next stepTraffic) and fires when a mount is ready inside the aim gate.
  // Events ride the same handler as the player's — the fire sounds play at
  // each ship's position (positional gain + pan; the far cap
  // TRAFFIC_FIRE_SOUND_CAP only bounds a swarm's node count).
  //
  // Wave 4A — the personality wiring (src/game/Personality.ts catalog):
  //   - the views carry the FindTarget modifiers' reads (disabled / fleeing /
  //     armed / health / player / escort — AI.cpp:1554-1727);
  //   - the AI runs with the ship's resolved personality: the engagement
  //     band, the nemesis / merciful / disables / plunders / unarmed /
  //     nearly-dead modifiers, the old-target rules and the vindictive keep;
  //   - the flee context runs AI::ShouldFlee (AI.cpp:350-370) + the flee
  //     action (AI.cpp:918-957) — a ship that should flee drops its enemy
  //     target and heads for the exit; the flag mirrors onto the ship (a
  //     fleeing ship does not linger, AI.cpp:384);
  //   - the disabled-target fire gate (AI.cpp:4151-4152, :4249-4251,
  //     :4281-4283): disables and plunders ships hold fire on disabled
  //     targets — the plunders rationale is boarding them for their cargo
  //     (no boarding model here, documented); the reference's homing-weapon
  //     arm (:4249-4251) has no counterpart (no served homing weapons).
  private stepTrafficCombat(): void {
    const politics = this.trafficFleet?.politics ?? null;
    const weaponInfos = this.weaponInfos;
    if (!politics || !weaponInfos) return;
    // The combatants take damage (shields/hull); the AI sees the same bodies
    // as views carrying the government the hostility test reads, plus the
    // FindTarget modifiers' reads.
    const combatants: Combatant[] = [];
    const views: CombatantView[] = [];
    // The armed flag (IsArmed — the mount resolution miningView.armed runs),
    // cached per ship for the views (a hull's outfits never change during a
    // view's lifetime).
    const isArmed = (ship: TrafficShip): boolean => {
      let armed = this.trafficArmed.get(ship);
      if (armed === undefined) {
        const model = this.trafficFleet?.catalog.get(ship.name);
        armed = !!model
          && createWeaponMounts(
            weaponInfos,
            model.outfits.map((o) => ({ name: o.name, count: o.count })),
          ).length > 0;
        this.trafficArmed.set(ship, armed);
      }
      return armed;
    };
    // ShieldFraction + HullFraction (Entity.cpp:47-60, each clamped): the
    // "focus on nearly dead ships" read (AI.cpp:1698).
    const healthOf = (c: Combatant): number =>
      (c.maxShields ? Math.min(1, Math.max(0, c.shields) / c.maxShields) : 0)
      + (c.maxHull ? Math.min(1, Math.max(0, c.hull) / c.maxHull) : 1);
    const observe = (c: Combatant, government: string, flags: Partial<CombatantView>): void => {
      combatants.push(c);
      views.push({
        id: c.id,
        x: c.x,
        y: c.y,
        vx: c.vx,
        vy: c.vy,
        radius: c.radius,
        government,
        dead: c.dead,
        ...flags,
      });
    };
    const pc = this.playerCombat;
    if (pc) {
      // The nemesis filter's player arm (AI.cpp:1634-1637): the player's
      // owned ships. The player's disabled flag rides the view (issue #33 /
      // SPEC-0023) — the disables/plunders fire gate (AI.cpp:4249-4251) and
      // FindTarget's disabled reads (AI.cpp:1661-1665, :1682-1694) apply to
      // the player as they do to any ship. The player never flees: fleeing
      // is the AI's decision (ShouldFlee), and the player's is manual.
      observe(pc, PLAYER_GOVERNMENT, {
        player: true,
        armed: (this.weaponSystem?.mounts.length ?? 0) > 0,
        health: healthOf(pc),
        disabled: this.playerDisabled,
      });
    }
    for (const ship of this.traffic) {
      if (ship.dead) continue;
      const entry = this.trafficCombatant(ship);
      if (!entry) continue;
      observe(entry.combat, ship.government, {
        disabled: ship.disabled,
        fleeing: ship.fleeing,
        armed: isArmed(ship),
        health: healthOf(entry.combat),
        escort: this.shipPersonality(ship).isEscort(),
      });
    }
    const governmentOf = new Map(views.map((c) => [c.id, c.government]));
    const viewOf = new Map(views.map((c) => [c.id, c]));
    // The flee check's "somewhere to flee to" reads (AI.cpp:926-938): the
    // system's links (the traffic tick) and any inhabited planet. The
    // reference's CanLand travel-restriction arm (Ship.cpp:3057-3069) has
    // no model here — any inhabited planet counts (documented).
    const linksAvailable = (this.trafficFleet?.links.length ?? 0) > 0;
    const inhabitedPlanet = this.landable.some((l) => l.spec?.inhabited ?? false);
    for (const ship of this.traffic) {
      if (ship.dead) continue;
      // A disabled ship cannot fight (CannotAct, Ship.cpp:2973-2981): no
      // target pick, no fire — its AI state stands untouched (it does not
      // recover in this build — Traffic.ts's stepTraffic drift note).
      if (ship.disabled) continue;
      const pair = this.ensureTrafficCombat(ship);
      if (!pair) continue;
      const selfEntry = this.trafficCombat.get(ship);
      if (!selfEntry) continue;
      const persona = this.shipPersonality(ship);
      const model = this.trafficFleet?.catalog.get(ship.name);
      const target = stepTrafficCombatAI(
        {
          id: selfEntry.combat.id,
          government: ship.government,
          state: ship.state,
          physics: ship.physics,
          personality: persona,
          // Cargo().Free() — the getaway retreat arm (AI.cpp:367) and the
          // plunder capacity (AI.cpp:1620).
          holdFree: trafficHoldFree(ship.hold),
          // CanBeCarried (AI.cpp:1620): a carriable hull cannot plunder.
          carriable: model ? isCarriableHull(model) : false,
        },
        pair.state,
        {
          candidates: views,
          isEnemy: (a, b) => politics.isEnemy(a, b),
          // The parent gate (AI.cpp:930): an escort's parent is the player
          // (the follow slot), never its enemy — parentIsEnemy reads false.
          flee: {
            healthFraction: healthFraction(
              selfEntry.combat.hull,
              selfEntry.combat.maxHull,
              selfEntry.combat.shields,
              selfEntry.combat.maxShields,
              ship.minimumHull,
            ),
            holdFree: trafficHoldFree(ship.hold),
            hasParent: ship.follow != null,
            parentIsEnemy: false,
            jumps: ship.jumps,
            linksAvailable,
            hasJumpDrive: ship.jumps > 0,
            inhabitedPlanet,
          },
        },
      );
      // The fleeing flag mirrors onto the ship (the stepTraffic lingering
      // gate reads it — AI.cpp:384).
      ship.fleeing = pair.state.fleeing;
      // The fire gate: the combat aim, or — a ship mining with no combat
      // target (AI.cpp:1067's !target gate) — the aim at its asteroid (the
      // reference's AutoFire on the asteroid target, AI.cpp:3355-3356).
      const mining = !target && ship.mineId >= 0;
      if (!target && !mining) continue;
      // The disabled-target fire gate (AI.cpp:4249-4251/:4281-4283): the
      // ship holds fire on a disabled target when its personality disables
      // (keep the wreck disabled) or plunders (board it for the cargo — no
      // boarding model here, so the hold-fire stands; documented).
      const targetDisabled = target ? viewOf.get(target.id)?.disabled === true : false;
      const holdFireOnDisabled = targetDisabled && (persona.disables() || persona.plunders());
      const firing = !holdFireOnDisabled
        && (target
          ? pair.state.aimOk
          : this.miningAimOk(ship, pair.state.maxRange))
        && pair.system.mounts.some((m) => m.cooldown <= 0);
      // The turret aim target: the combat target, or — a ship mining with no
      // combat target — its asteroid (the reference's AimTurrets aims at the
      // ship's target asteroid while mining, AI.cpp:3868-3869; the scene's
      // rocks carry no velocity vector, so the aim rides their live
      // position). No target: the turrets swing back to facing forward.
      const mineInstance = mining && this.scene ? this.scene.asteroids[ship.mineId] : null;
      const turretTarget = target
        ? { x: target.x, y: target.y, vx: target.vx, vy: target.vy }
        : mineInstance && mineInstance.minable
          ? { x: mineInstance.x, y: mineInstance.y, vx: 0, vy: 0 }
          : null;
      const result = pair.system.step({
        shooter: {
          x: ship.state.x,
          y: ship.state.y,
          vx: ship.state.vx,
          vy: ship.state.vy,
          // The weapons struct works in degrees (the aiming convention).
          facing: stepsToDegrees(ship.state.facing),
        },
        firing,
        turretTarget,
        targets: combatants.filter((c) => c.id !== selfEntry.combat.id),
        // The minables as hittable bodies — the reference's CanCollideMinables
        // default (Weapon.cpp:55-61/:75-76: no served weapon turns minable
        // collisions off), so every ship's weapons can hit them: the mining
        // ships' lasers mine, and stray combat fire can deplete a rock too
        // (the hit's asteroidId routes the damage, handleWeaponEvents).
        //
        // The minable-damage default closed (SPEC-0030 REQ-0030.1,
        // Weapon.cpp:407-409): a weapon's "minable damage" defaults to its
        // hull damage when the file states none, so every ship's stray fire
        // chips a rock the reference's would — the mining lasers' stated
        // 1.9 stands as written.
        asteroids: this.minableAsteroids(),
        // The reference's government filter (CollisionSet.cpp:184-187): the
        // shooter's enemy governments, plus its current target.
        hittable: (c) => (target !== null && c.id === target.id)
          || politics.isEnemy(ship.government, governmentOf.get(c.id) ?? ''),
        rand: Math.random,
      });
      // The far cap only bounds a swarm's node count — the loudness rides
      // the positional gain handleWeaponEvents applies per event.
      const audible =
        Math.hypot(ship.state.x - this.state.x, ship.state.y - this.state.y) < TRAFFIC_FIRE_SOUND_CAP;
      this.handleWeaponEvents(result.events.map((e) => (e.kind === 'fire' ? { ...e, audible } : e)), false);
    }
  }

  // The minables as the traffic weapon world's asteroid bodies: the scene
  // asteroid's index rides as the id so a hit routes the mining damage
  // (handleWeaponEvents → damageMinable).
  private minableAsteroids(): { x: number; y: number; radius: number; id: string }[] {
    return this.trafficMinables().map((m) => ({
      x: m.x,
      y: m.y,
      radius: ASTEROID_RADIUS,
      id: String(m.index),
    }));
  }

  // The mining fire gate — the same aim stand-in the combat gate uses (the
  // facing-based firing model, TrafficCombat.ts header): the ship aimed at
  // its asteroid within AIM_TOLERANCE_DEG and inside the weapon reach. The
  // reference's AutoFire on an asteroid target fires when the projectile can
  // reach it (the RendezvousTime ≤ lifetime check, AI.cpp:4290-4293).
  private miningAimOk(ship: TrafficShip, maxRange: number): boolean {
    if (!this.scene) return false;
    const instance = this.scene.asteroids[ship.mineId];
    if (!instance || !instance.minable || this.minableStates.get(instance)?.depleted) return false;
    const dist = Math.hypot(instance.x - ship.state.x, instance.y - ship.state.y);
    if (dist > maxRange) return false;
    const aimDeg = facingToward(ship.state.x, ship.state.y, instance.x, instance.y);
    const aimErr = Math.abs(angleDelta(stepsToDegrees(ship.state.facing), aimDeg));
    return aimErr <= AIM_TOLERANCE_DEG;
  }

  // The test swarm (performance harness, docs/PERF.md): `count` hulls in
  // formation slots behind the player, flying `government`. Two swarms of
  // hostile governments fight each other (and the player when it is an enemy)
  // — the fleet-combat stress case. `armedOnly` keeps unarmed hulls out of
  // combat swarms; formation-only swarms want the whole catalog.
  spawnSwarm(count: number, government: string, armedOnly = true): number {
    if (this.destroyed) return 0;
    const tick = this.trafficFleet;
    if (!tick?.catalog) return 0;
    const pool = armedOnly
      ? [...tick.catalog.values()].filter((model) =>
          model.outfits.some((o) => this.weaponInfos?.get(o.name)?.spec),
        )
      : [...tick.catalog.values()];
    if (pool.length === 0) return 0;
    let spawned = 0;
    for (let i = 0; i < count; i += 1) {
      const ship = makeSwarmShip(pool[i % pool.length], tick.outfitCatalog, government, spawned, {
        x: this.state.x,
        y: this.state.y,
        // The traffic module works in degrees (the aiming convention).
        facing: stepsToDegrees(this.state.facing),
        vx: this.state.vx,
        vy: this.state.vy,
      });
      this.traffic.push(ship);
      spawned += 1;
    }
    return spawned;
  }

  // --- the ship-order debug surface (e2e ship-orders.spec.ts) -----------------
  // The order tests spawn their targets and read the order's state through
  // these hooks (the quest-line debug hooks' pattern — Game.ts passes them
  // through to window.__boundlessSky); they add no game-facing feature.

  // Spawn one armed hull of `government` 450 behind the player, with the
  // "staying" personality: it holds its ground instead of roaming, so the
  // test's target stays in-system for the test's window (an ordinary traffic
  // ship roams and may jump out mid-test). The options seed the combat
  // adapter: `disabled` latches the disabled state (the board tests' target),
  // `hullFraction` sets the hull to that fraction of the max with the shields
  // dropped (the destroy/incapacitate tests' time-to-kill), `shields` drops
  // them on their own. Returns the ship's unique given name, or null while
  // the catalog has not loaded or the view is gone.
  debugSpawnOrderTarget(
    government: string,
    opts: { disabled?: boolean; hullFraction?: number; shields?: number } = {},
  ): string | null {
    if (this.destroyed) return null;
    const tick = this.trafficFleet;
    if (!tick?.catalog) return null;
    // The first armed hull in the catalog — the swarm's pool rule, so the
    // spawn is deterministic per build.
    const pool = [...tick.catalog.values()].filter((model) =>
      model.outfits.some((o) => this.weaponInfos?.get(o.name)?.spec),
    );
    if (pool.length === 0) return null;
    const model = pool[0];
    const installed: InstalledOutfit[] = [];
    for (const entry of model.outfits) {
      const outfit = tick.outfitCatalog.get(entry.name);
      if (outfit) installed.push({ outfit, count: entry.count });
    }
    // 450 behind the player, facing AWAY from the player (the makeSwarmShip
    // geometry, single slot): a "staying" hull never turns (the hold branch
    // commands no rotation), so facing away keeps its combat AI's aim error
    // at ~180° — the target holds ground and never shoots, and the test
    // measures the player's order, not a gunfight.
    const facingRad = (stepsToDegrees(this.state.facing) * Math.PI) / 180;
    const backX = -Math.sin(facingRad);
    const backY = Math.cos(facingRad);
    const radius = 450;
    let givenName = model.name;
    let suffix = 2;
    while (this.traffic.some((s) => s.givenName === givenName)) {
      givenName = `${model.name} ${suffix}`;
      suffix += 1;
    }
    const ship = assembleTrafficShip(
      model,
      installed,
      government,
      ['staying'],
      this.state.x + backX * radius,
      this.state.y + backY * radius,
      this.state.vx,
      this.state.vy,
      stepsToDegrees(this.state.facing) + 180,
      0,
      null,
    );
    ship.givenName = givenName;
    if (opts.disabled) ship.disabled = true;
    this.traffic.push(ship);
    // The options read the combat adapter (built lazily from the catalog —
    // force it here so the seed lands before the first weapon step).
    const entry = this.trafficCombatant(ship);
    if (entry) {
      if (opts.shields !== undefined) entry.combat.shields = opts.shields;
      if (opts.hullFraction !== undefined) {
        entry.combat.shields = 0;
        entry.combat.hull = Math.max(
          1,
          Math.floor(entry.combat.maxHull * opts.hullFraction),
        );
      }
      if (opts.disabled) entry.combat.hull = Math.max(0, ship.minimumHull - 1);
    }
    return givenName;
  }

  // Latch the player's disabled state the way the damage path produces it
  // (issue #33 / SPEC-0023's e2e surface): the hull seeds below the
  // minimum-hull threshold and checkDisabledTransition runs the same latch a
  // hit's disable transition rides — the state a pirate volley leaves behind,
  // deterministically (the live-fire path is racy: one big hit can carry the
  // hull from above the threshold straight below zero). The debugSpawnOrderTarget
  // seeding's pattern — the quest-line debug hooks' kind, no game-facing feature.
  debugDisablePlayer(): boolean {
    if (this.destroyed) return false;
    const pc = this.playerCombat;
    if (!pc) return false;
    pc.hull = Math.max(0, this.playerMinimumHull - 1);
    this.checkDisabledTransition(pc.id, false);
    return this.playerDisabled;
  }

  // Target the ship by the given name debugSpawnOrderTarget returned (the
  // e2e's deterministic target pick — the nearest-ship paths depend on the
  // sky's contents).
  debugTargetShipByName(name: string): boolean {
    const ship = this.traffic.find((s) => s.givenName === name && !s.dead);
    if (!ship) return false;
    this.applyShipTarget(ship, `Targeted: ${ship.givenName}. ${statusKey('hail')} to hail.`);
    return true;
  }

  // One traffic ship's screen position (SVG-local CSS px) under the live
  // camera — the e2e's click point for the missed-click snap (SPEC-0036):
  // it offsets a click by a fixed px distance and asserts the snap, which
  // needs the ship's drawn position. No game-facing feature.
  debugShipScreenPosition(name: string): { x: number; y: number } | null {
    const ship = this.traffic.find((s) => s.givenName === name && !s.dead);
    if (!ship || !this.mapRect.width) return null;
    const zoom = this.zoom();
    return {
      x: this.mapRect.width / 2 + (ship.state.x - this.state.x) * zoom,
      y: this.mapRect.height / 2 + (ship.state.y - this.state.y) * zoom,
    };
  }

  // The snap's click inversion for a client point (issue #86 / SPEC-0039 —
  // the e2e's premise surface): the world point the click handler's
  // inversion computes — clickWorldPoint, the handler's own path, riding the
  // camera's cached rect. No game-facing feature.
  debugClickWorldPoint(clientX: number, clientY: number): { x: number; y: number } | null {
    if (!this.mapSvg || !this.mapRect.width) return null;
    return this.clickWorldPoint(clientX, clientY);
  }

  // The active order's state — the e2e's assertions read it (the order's
  // kind and phase, and the target's name, latches and hull).
  orderState(): {
    kind: ShipOrderKind;
    phase: ShipOrderPhase;
    targetName: string;
    targetDead: boolean;
    targetDisabled: boolean;
    targetHull: number;
    targetMaxHull: number;
  } | null {
    const order = this.order;
    if (!order) return null;
    const entry = this.trafficCombat.get(order.target);
    return {
      kind: order.kind,
      phase: order.phase,
      targetName: order.target.givenName,
      targetDead: order.target.dead,
      targetDisabled: order.target.disabled,
      targetHull: entry?.combat.hull ?? -1,
      targetMaxHull: entry?.combat.maxHull ?? -1,
    };
  }

  // The last order's ending (see lastOrderOutcome): the e2e reads the
  // detail — 'destroyed' / 'lost' / 'cancelled' / 'repaired' / 'boarded'.
  debugLastOrderOutcome(): { kind: ShipOrderKind; targetName: string; detail: string } | null {
    return this.lastOrderOutcome;
  }

  // One ship's live state by its given name — the e2e reads the repaired
  // friendly's hull and disabled flag after the board order ended (the
  // order's own state is gone by then).
  debugShipState(name: string): {
    disabled: boolean;
    dead: boolean;
    hull: number;
    maxHull: number;
    minimumHull: number;
  } | null {
    const ship = this.traffic.find((s) => s.givenName === name);
    if (!ship) return null;
    const entry = this.trafficCombat.get(ship);
    return {
      disabled: ship.disabled,
      dead: ship.dead,
      hull: entry?.combat.hull ?? -1,
      maxHull: entry?.combat.maxHull ?? -1,
      minimumHull: ship.minimumHull,
    };
  }

  // The parley's live state (issue #31 / SPEC-0020) — the e2e reads the
  // opening and the resolution; null while no parley is open.
  debugParley(): {
    targetName: string;
    governmentName: string;
    alliesPresent: boolean;
    resolved: 'acquiesced' | 'refused' | null;
    demand: { kind: string; amount: number; crewCount: number } | null;
  } | null {
    const parley = this.parley;
    if (!parley) return null;
    return {
      targetName: parley.target.givenName,
      governmentName: parley.governmentName,
      alliesPresent: parley.alliesPresent,
      resolved: parley.resolved,
      demand: parley.demand ? { ...parley.demand } : null,
    };
  }

  // The player's credits — the e2e reads the tribute landing (REQ-0020.6).
  debugCredits(): number {
    return this.player.account.credits;
  }

  // The performance harness's window into the view (scripts/perf-swarm.mjs).
  debugStats(): {
    traffic: number;
    projectiles: number;
    playerHull: number;
    playerShields: number;
    // The disabled state the captain's self-repair rides (issue #33 /
    // SPEC-0023's e2e surface): the latch, the ship's minimum-hull threshold
    // and the live speed (the no-thrust and control-returns reads).
    playerDisabled: boolean;
    playerMinimumHull: number;
    playerSpeed: number;
    gameOver: boolean;
    // The takeoff grace state (defect 1): true while the ship must still
    // clear the departure planet's radius before landing there. The e2e
    // reads it to assert the grace without racing the takeoff drift (the
    // spawn offset is random within the radius).
    takeoffGrace: boolean;
    steps: number;
    simMsAvg: number;
    weaponMsAvg: number;
    renderMsAvg: number;
  } {
    let projectiles = 0;
    if (this.weaponSystem) projectiles += this.weaponSystem.projectiles.length;
    for (const system of this.trafficSystems.values()) projectiles += system.projectiles.length;
    const steps = Math.max(1, this.perfSteps);
    return {
      traffic: this.traffic.filter((s) => !s.dead).length,
      projectiles,
      playerHull: this.playerCombat?.hull ?? 0,
      playerShields: this.playerCombat?.shields ?? 0,
      playerDisabled: this.playerDisabled,
      playerMinimumHull: this.playerMinimumHull,
      playerSpeed: this.state.speed,
      gameOver: this.gameOver,
      takeoffGrace: this.launchedFromPlanet && !this.clearedSpawnRadius,
      steps: this.perfSteps,
      simMsAvg: this.perfSimMs / steps,
      weaponMsAvg: this.perfWeaponMs / steps,
      renderMsAvg: this.perfRenderMs / steps,
    };
  }

  setPerfTiming(on: boolean): void {
    this.perfTiming = on;
  }

  // One step of the weapon system, in the reference's frame order: the ships
  // moved first (stepFlight/stepTraffic above), then Ship::Fire, then the
  // projectile move, then the collision sweep (Engine::Advance).
  private stepWeapons(): void {
    // The peaceful-timer signal describes THIS step; a step that does not
    // fire (no weapons, handing over, game over) fires nothing.
    this.nonSpecialWeaponFired = false;
    if (!this.weaponSystem || !this.physics || this.gameOver) return;
    // A ship in hyperspace or landing issues no fire commands and its
    // projectiles are not stepped (the view is handing over).
    if (this.hyperspace || this.landing) return;
    const pc = this.playerCombat;
    if (!pc) return;
    // Keep the player's combatant in sync with the flight state.
    pc.x = this.state.x;
    pc.y = this.state.y;
    pc.vx = this.state.vx;
    pc.vy = this.state.vy;
    // Shield regeneration — 60 × the aggregated "shield generation" per second
    // (Ship.cpp:5004-5067), immediate (the reference's "shield delay" is 0 by
    // default and is not parsed here — labeled in Weapons.ts). A disabled ship
    // regenerates nothing: the reference's DoGeneration gate (!isDisabled,
    // Ship.cpp:4983) closes the whole recharge block (issue #33 / SPEC-0023).
    // The unmaintained shields (SPEC-0034 REQ-0034.2): while a mine job runs
    // the shields are not maintained — regeneration stops and they decay
    // toward the floor (the owner's "as they are not maintained").
    if (this.asteroidPanel?.job?.kind === 'scavenge') {
      pc.shields = stepMineShieldDecay(pc.shields, pc.maxShields);
    } else if (!this.playerDisabled) {
      regenerateShields(pc, (this.shipInfo?.shieldsPerSecond ?? 0) / 60);
    }

    // The traffic combatants, synced from the traffic state.
    const targets: Combatant[] = [];
    for (const ship of this.traffic) {
      if (ship.dead) continue;
      const entry = this.trafficCombatant(ship);
      if (!entry) continue;
      entry.combat.x = ship.state.x;
      entry.combat.y = ship.state.y;
      entry.combat.vx = ship.state.vx;
      entry.combat.vy = ship.state.vy;
      entry.combat.dead = ship.dead;
      targets.push(entry.combat);
    }
    // Drop the adapters of ships that left the system.
    if (this.trafficCombat.size > 0) {
      for (const [ship, entry] of this.trafficCombat) {
        if (ship.dead || !this.traffic.includes(ship)) {
          this.trafficCombat.delete(ship);
          this.trafficCombatById.delete(entry.combat.id);
        }
      }
    }

    // The asteroid field's rocks and the system's minables — the minables
    // carry an id so the hit event reports which body was struck (the
    // reference's CollideMinables path, Engine.cpp:2501-2502); a depleted
    // minable has left the field and is not hittable.
    const asteroids: { x: number; y: number; radius: number; id?: string }[] = [];
    if (this.scene) {
      this.scene.asteroids.forEach((a, index) => {
        if (a.minable && this.minableStates.get(a)?.depleted) return;
        const entry: { x: number; y: number; radius: number; id?: string } =
          { x: a.x, y: a.y, radius: ASTEROID_RADIUS };
        if (a.minable) entry.id = String(index);
        asteroids.push(entry);
      });
    }

    const result = this.weaponSystem.step({
      shooter: {
        x: this.state.x,
        y: this.state.y,
        vx: this.state.vx,
        vy: this.state.vy,
        // The weapons struct works in degrees (the aiming convention).
        facing: stepsToDegrees(this.state.facing),
      },
      // The fire command: Tab held (keys.txt:7), blocked while the star map
      // or a fired action's panel takes the keyboard — or an attack order
      // (issue #26 / SPEC-0018) whose aim gate is open (REQ-0018.2/.3): the
      // orders fire the ship's weapons automatically. A disabled ship fires
      // nothing (CannotAct, Ship.cpp:2973-2981 — issue #33 / SPEC-0023),
      // and neither does an unmanned one (SPEC-0030 REQ-0030.7 — the
      // captain-only crafting job leaves no crew to fire).
      firing: (this.firingHeld || this.orderAutoFireReady())
        && !this.mapOpen && !this.timerOverlay && !this.playerDisabled
        && !this.boardUnmanned,
      // The turret aim target: the current target ship (T / the click / the
      // targeting row) — the reference's AimTurrets target (AI.cpp:3830-
      // 3864). While a ship order runs, the order's target leads: the ship
      // fires at what its order fires at. Null when no ship is targeted: the
      // turrets swing back to facing forward (the focused branch,
      // AI.cpp:3892-3903).
      turretTarget: (() => {
        const aimShip = this.order && !this.order.target.dead
          ? this.order.target
          : (this.targetShip && !this.targetShip.dead ? this.targetShip : null);
        return aimShip
          ? {
            x: aimShip.state.x,
            y: aimShip.state.y,
            vx: aimShip.state.vx,
            vy: aimShip.state.vy,
          }
          : null;
      })(),
      targets,
      asteroids,
      // The reference's government filter (CollisionSet.cpp:184-187): a
      // projectile hits a ship when that ship is an enemy of the shooter's
      // government or is the shooter's current target — friendly hulls let the
      // shot pass through unless targeted (N/click). An active ship order's
      // target reads as the current target: the order IS the targeting while
      // it runs (issue #26). Before the politics data loads, everything is
      // hittable (the reference always has governments).
      hittable: (c) => {
        const entry = this.trafficCombatById.get(c.id);
        if (!entry) return false;
        const politics = this.trafficFleet?.politics ?? null;
        if (!politics) return true;
        return politics.isEnemy(PLAYER_GOVERNMENT, entry.ship.government)
          || this.targetShip === entry.ship
          || (this.order !== null && this.order.target === entry.ship);
      },
      rand: Math.random,
    });
    // The peaceful mission-timer signal: a non-special weapon fired this
    // step (the reference's WasFiring filter over the flagship's hardpoints
    // — MissionTimer.cpp:352-362; special weapons are anti-missile /
    // tractor beam, Hardpoint.cpp:188-193).
    this.nonSpecialWeaponFired = result.events.some(
      e => e.kind === 'fire' && !isSpecialWeapon(e.spec),
    );
    this.handleWeaponEvents(result.events, true);

    // Traffic return fire rides the same engine step (the reference's
    // Engine::Advance fires every ship's weapons in the same pass).
    this.stepTrafficCombat();

    // The player's destruction check — hull below 0 (Entity.cpp:237-240).
    // Traffic return fire lands on the player (stepTrafficCombat above —
    // src/game/TrafficCombat.ts), so this check is live, not a safety net;
    // the pipeline itself is unit-tested (Weapons.test.ts). The disabled
    // latch — hull below the minimum-hull threshold — rides the hit events'
    // checkDisabledTransition (issue #33 / SPEC-0023).
    if (pc.hull < 0 && !this.gameOver) this.onPlayerDestroyed();
  }

  // The combat adapter for one traffic ship: shields/hull from the hull model
  // (the catalog the fleet tick already loaded), built lazily.
  private trafficCombatant(ship: TrafficShip): { combat: Combatant; ship: TrafficShip } | null {
    const existing = this.trafficCombat.get(ship);
    if (existing) return existing;
    const model = this.trafficFleet?.catalog.get(ship.name);
    if (!model) return null;
    const combat: Combatant = {
      id: `traffic-${this.nextCombatId++}`,
      x: ship.state.x,
      y: ship.state.y,
      vx: ship.state.vx,
      vy: ship.state.vy,
      radius: SHIP_RADIUS,
      shields: model.shields,
      maxShields: model.shields,
      hull: model.hull,
      maxHull: model.hull,
      dead: false,
    };
    const entry = { combat, ship };
    this.trafficCombat.set(ship, entry);
    this.trafficCombatById.set(combat.id, entry);
    return entry;
  }

  // The view-side consequences of one step's weapon events: the fire sound and
  // the beam quad, the impact flash, the destruction explosion + removal.
  // actorIsPlayer says whether the player's weapons fired the events — the
  // NPC gates count only player-originated scan/assist/board/capture/provoke
  // events (NPC.cpp:481-484); destroy counts either way. The sounds play at
  // their world position (playAt — the reference's positional audio: the
  // listener is the camera center, the flagship's position); the player's
  // own guns sit on the listener, so they read at full volume.
  private handleWeaponEvents(events: WeaponEvent[], actorIsPlayer: boolean): void {
    const listenerX = this.state.x;
    const listenerY = this.state.y;
    for (const event of events) {
      switch (event.kind) {
        case 'fire': {
          const soundKey = weaponSoundKey(event.spec.sound);
          if (soundKey && event.audible !== false)
            this.audio.playAt(soundKey, event.x - listenerX, event.y - listenerY);
          if (event.beamLength > 0) {
            // The pinned reference's "beam" weapons (velocity 300-400,
            // lifetime 1 — weapons.txt:254/:318): the reference draws the
            // stretched beam sprite for the one step the projectile lives;
            // the glowing shimmering quad is the labeled stand-in.
            const color = weaponGlowColor(event.spec.sprite, event.spec.category);
            this.effects?.addBeam(event.x, event.y, event.aimX, event.aimY, event.beamLength, 5, color, 300);
          }
          break;
        }
        case 'hit': {
          const color = weaponGlowColor(event.spec.sprite, event.spec.category);
          this.effects?.addImpact(event.x, event.y, color, 1);
          // The reference's missile hit plays its sound through the "missile
          // hit" effect (effects.txt:246-252); the blaster/laser impact
          // effects are sprite-only (weapons.txt:131, :308).
          if (event.spec.hitEffect === 'missile hit')
            this.audio.playAt('missileHit', event.x - listenerX, event.y - listenerY);
          // A minable struck: the mining damage and the prospecting land on
          // it (the reference's DamageProfile minable path, DamageProfile.cpp:
          // 117-121 + Minable.cpp:322-326); a destroyed one drops its
          // payload. The ids ride on the player's weapons and the traffic
          // mining fire (the traffic combat world passes the minables too —
          // the reference's CanCollideMinables default).
          if (event.asteroidId !== undefined)
            this.damageMinable(Number(event.asteroidId), event.spec);
          // The disabled transition (wave 2, item 1): the reference posts
          // the DISABLE event off the hit that crosses the minimum-hull
          // threshold (Ship::DoTakeDamage, Ship.cpp:4708-4717 —
          // !wasDisabled && isDisabled). The combatant's hull is already
          // updated — WeaponSystem.collide applies the damage before the
          // event list reaches this handler.
          if (event.targetId) this.checkDisabledTransition(event.targetId, actorIsPlayer);
          break;
        }
        case 'destroyed': {
          const entry = this.trafficCombatById.get(event.targetId);
          if (entry) {
            // Removal rides the traffic module's own dead-ship path (the
            // sprite is dropped and the list filtered on the next frame).
            entry.ship.dead = true;
            if (this.targetShip === entry.ship) {
              this.targetShip = null;
              this.refreshShipTargetMarker();
            }
            // The reference posts no message for an NPC kill; this status line
            // is the milestone's feedback, not a reference string.
            this.setStatusMessage(`${entry.ship.givenName} destroyed.`);
            // A mission NPC's ship routes the destroy into its mission
            // (Mission.cpp:1479-1487 → NPC.cpp:445-518) — the convoy gates
            // and the "Mission failed" message ride on it.
            this.routeNpcEvent(entry.ship, SHIP_EVENT.DESTROY, actorIsPlayer);
          }
          const mass = entry?.ship.physics.mass ?? 200;
          const strength = Math.max(0.6, Math.min(2, mass / 200));
          this.effects?.addExplosion(event.x, event.y, strength);
          this.audio.playAt(explosionSoundKey(mass, false), event.x - listenerX, event.y - listenerY);
          break;
        }
        case 'expire':
          // The projectile's die effect would appear here (Projectile.cpp
          // :152-163) — not drawn in this milestone.
          break;
      }
    }
  }

  // The player's ship destroyed — hull below 0. The reference's message is
  // posted verbatim (Ship.cpp:4724-4727: "Your <model> \"<name>\" has been
  // destroyed."). The reference's post-destruction flow (the ship written off,
  // a replacement arranged through the story) is not trivial and not modeled —
  // the game-over gap is the message plus the ship left drifting, recorded for
  // docs/LIMITS.md.
  private onPlayerDestroyed(): void {
    this.gameOver = true;
    this.autopilot = null;
    this.order = null;
    this.firingHeld = false;
    const pc = this.playerCombat;
    if (pc) this.effects?.addExplosion(pc.x, pc.y, 2);
    this.audio.play(explosionSoundKey(this.physics?.mass ?? 200, true));
    const flagship = this.player.flagship();
    const model = flagship?.model.name ?? 'ship';
    const givenName = flagship?.givenName ?? '';
    this.setStatusMessage(`Your ${model} "${givenName}" has been destroyed.`);
  }

  // Push the effects layer: the same camera numbers as the SVG world group,
  // the live projectiles as bolts (beam weapons were drawn as beam quads at
  // fire time), then one frame.
  private renderEffects(): void {
    const effects = this.effects;
    if (!effects || !effects.available) return;
    effects.setCamera(this.state.x, this.state.y, this.zoom(), this.mapRect.width / 2, this.mapRect.height / 2);
    const views: ProjectileView[] = [];
    if (this.weaponSystem) {
      for (const p of this.weaponSystem.projectiles) {
        if (p.spec.isBeam) continue;
        views.push({ x: p.x, y: p.y, vx: p.vx, vy: p.vy, color: weaponGlowColor(p.spec.sprite, p.spec.category) });
      }
    }
    effects.syncProjectiles(views);
    effects.render(performance.now());
  }

  // The armament chips — the installed weapons and their cooldown state,
  // rebuilt on change (the reference's per-hardpoint reload counters,
  // Hardpoint.cpp:499-503). One chip per mount: the outfit name, its count
  // and a state word — the same information the old readout line carried,
  // in HUD chips instead of a sentence (the "Tab fire" prompt lives in the
  // help panel now).
  private refreshWeaponHud(): void {
    if (!this.weaponRowEl) return;
    let text: string;
    if (this.weaponInfoFailed) {
      text = 'armament unavailable';
    } else if (!this.weaponSystem) {
      text = 'armament…';
    } else if (this.weaponSystem.mounts.length === 0) {
      text = 'no weapons installed';
    } else {
      // A turret mount's state reads its aim: tracking the current target,
      // idle (facing forward) with none.
      const hasTarget = !!(this.targetShip && !this.targetShip.dead);
      text = this.weaponSystem.mounts.map(
        m => `${m.outfitName}|${m.count}|${m.cooldown > 0
          ? 'reloading'
          : m.turret ? (hasTarget ? 'tracking' : 'idle') : 'ready'}`,
      ).join(';');
    }
    if (text === this.lastWeaponRowText) return;
    this.lastWeaponRowText = text;
    const row = this.weaponRowEl;
    row.textContent = '';
    if (text.includes('|')) {
      // One chip per mount: name ×count + the state word.
      for (const part of text.split(';')) {
        const [name, count, state] = part.split('|');
        const chip = document.createElement('span');
        chip.className = 'flight-armament-chip';
        const label = document.createElement('span');
        label.className = 'flight-armament-chip-name';
        label.textContent = count === '1' ? name! : `${name} ×${count}`;
        const stateEl = document.createElement('span');
        stateEl.className = `flight-armament-chip-state flight-armament-chip-state--${state}`;
        stateEl.textContent = state!;
        chip.append(label, stateEl);
        row.appendChild(chip);
      }
    } else {
      const chip = document.createElement('span');
      chip.className = 'flight-armament-chip flight-armament-chip--plain';
      chip.textContent = text;
      row.appendChild(chip);
    }
  }

  // The shields/hull readouts — real values with a bar under each (the
  // status-as-bars direction), updated on change.
  private refreshIntegrity(): void {
    if (!this.shieldsText || !this.hullText || !this.playerCombat) return;
    const pc = this.playerCombat;
    const shields = `${Math.ceil(Math.max(0, pc.shields))} / ${pc.maxShields}`;
    const hull = `${Math.ceil(Math.max(0, pc.hull))} / ${pc.maxHull}`;
    const pair = `${shields}|${hull}`;
    if (pair === this.lastIntegrityText) return;
    this.lastIntegrityText = pair;
    this.shieldsText.textContent = shields;
    this.hullText.textContent = hull;
    if (this.shieldsFill) {
      const fraction = pc.maxShields > 0 ? Math.max(0, Math.min(1, pc.shields / pc.maxShields)) : 0;
      this.shieldsFill.style.width = `${(fraction * 100).toFixed(1)}%`;
    }
    if (this.hullFill) {
      const fraction = pc.maxHull > 0 ? Math.max(0, Math.min(1, pc.hull / pc.maxHull)) : 0;
      this.hullFill.style.width = `${(fraction * 100).toFixed(1)}%`;
    }
  }

  // The target status cluster's refresh (SPEC-0035 REQ-0035.2): shown while a
  // ship is locked, carrying that ship's name, model and government and its
  // live shields and hull as proportional rings; hidden for any other lock or
  // none. The text and arcs are rewritten only when the readout changes (the
  // key), so the per-frame call is cheap.
  private refreshTargetStatus(): void {
    if (!this.targetStatusGroup) return;
    const lock = this.lockView();
    const ship = lock && lock.kind === 'ship' && this.targetShip && !this.targetShip.dead
      ? this.targetShip
      : null;
    const entry = ship ? this.trafficCombatant(ship) : null;
    if (!ship || !entry) {
      if (this.targetStatusGroup.style.display !== 'none')
        this.targetStatusGroup.style.display = 'none';
      this.lastTargetStatusKey = '';
      return;
    }
    const c = entry.combat;
    const name = ship.givenName || ship.name;
    // The disposition (SPEC-0037 REQ-0037.2): the escort flag, the player's
    // reputation with the ship's government (no politics data reads a
    // neutral 0), and the targeting flag the radar relation reads.
    const disposition = targetDisposition({
      isEscort: ship.npc,
      reputation: this.trafficFleet?.politics?.reputation(ship.government) ?? 0,
      targetingPlayer: this.trafficAI.get(ship)?.targetId === 'player',
    });
    const key = [
      name, ship.name, ship.government, disposition,
      Math.ceil(Math.max(0, c.shields)), c.maxShields,
      Math.ceil(Math.max(0, c.hull)), c.maxHull,
    ].join('\u0000');
    if (this.targetStatusGroup.style.display === 'none')
      this.targetStatusGroup.style.display = '';
    if (key === this.lastTargetStatusKey) return;
    this.lastTargetStatusKey = key;
    if (this.targetStatusName) this.targetStatusName.textContent = name;
    if (this.targetStatusModel) this.targetStatusModel.textContent = ship.name;
    if (this.targetStatusGov) this.targetStatusGov.textContent = ship.government;
    if (this.targetStatusDisposition) {
      this.targetStatusDisposition.textContent = disposition.toUpperCase();
      this.targetStatusDisposition.setAttribute(
        'class',
        `flight-target-status-disposition flight-target-status-disposition--${disposition}`,
      );
    }
    this.setRingFraction(
      this.targetStatusShieldsRing as SVGCircleElement, TARGET_STATUS_SHIELDS_R,
      c.maxShields > 0 ? c.shields / c.maxShields : 0,
    );
    this.setRingFraction(
      this.targetStatusHullRing as SVGCircleElement, TARGET_STATUS_HULL_R,
      c.maxHull > 0 ? c.hull / c.maxHull : 0,
    );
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

  // The TNG-style one-shot arrival flash (issue #73 / SPEC-0031 REQ-0031.6):
  // a brief bright bloom at the ship the moment the flagship drops out of
  // warp. A flash — a radial-gradient bloom that relaxes within its lifetime —
  // and not an expanding ring (the owner: "no pop-ring"; the ring above is
  // the traffic ships' separate warp-in/out cue, left as it was). The
  // reference's own arrival flash is a full-screen fill behind a default-off
  // preference (Engine.cpp:1250-1251, :1838); this change draws a
  // ship-localised flash per the owner's TNG-style ask — the full-screen
  // alternative and the preference gate are flagged for the owner (SPEC-0031
  // Deviations). One-shot: the CSS animation relaxes it and the animationend
  // listener removes it (the timeout is the belt-and-braces fallback).
  private showArrivalFlash(): void {
    if (!this.worldGroup) return;
    const flash = document.createElementNS(SVG_NS, 'circle');
    flash.setAttribute('class', 'flight-arrival-flash');
    flash.setAttribute('cx', String(this.state.x));
    flash.setAttribute('cy', String(this.state.y));
    // The bloom radius around the ship; the CSS animation scales it up as it
    // fades, so this is the resting size the keyframes start from.
    flash.setAttribute('r', '90');
    flash.setAttribute('fill', 'url(#arrival-flash-gradient)');
    this.worldGroup.appendChild(flash);
    const remove = () => flash.remove();
    flash.addEventListener('animationend', remove, { once: true });
    window.setTimeout(remove, 1500);
  }

  private updateTrafficTransforms(): void {
    // Ships that arrived since the last frame get their sprite now.
    for (const ship of this.traffic) {
      if (!this.trafficEls.some((entry) => entry.ship === ship)) {
        this.trafficEls.push({
          el: this.createTrafficEl(ship), ship, last: '', lastOpacity: '', lastWarp: false,
        });
      }
    }
    for (let i = this.trafficEls.length - 1; i >= 0; --i) {
      const entry = this.trafficEls[i];
      if (entry.ship.dead) {
        entry.el.remove();
        this.trafficEls.splice(i, 1);
        continue;
      }
      let transform = `translate(${entry.ship.state.x.toFixed(1)}, ${entry.ship.state.y.toFixed(1)}) rotate(${stepsToDegrees(entry.ship.state.facing).toFixed(1)})`;
      if (entry.ship.takeoffZoom < 1) {
        // Rising from a planet on the takeoff ramp (the reference's zoom
        // 0→1 — DoLandingLogic's takeoff arm): the sprite scales in.
        transform += ` scale(${entry.ship.takeoffZoom.toFixed(3)})`;
      }
      if (entry.ship.phase === 'landing') {
        // Shrink into the planet as the ship settles (the landing ease).
        const p = Math.min(1, entry.ship.phaseCount / Math.max(entry.ship.phaseTotal, 0.001));
        transform += ` scale(${(1 - p).toFixed(3)})`;
      }
      // The warp distortion (issue #73 / SPEC-0031 — every ship, not only the
      // flagship): while the ship is in a hyperspace phase — the jump-out
      // ramp or the exit deceleration — the sprite stretches along its
      // heading with the same warpStretch magnitudes and shared suffix the
      // flagship's read, plus the fade, the glow and the chromatic shift.
      // Traffic ships run no interlude, so both of their transitions read
      // the full-peak envelope (SPEC-0033 REQ-0033.3). The warp terms never
      // combine with the takeoff or landing scale: a ship in hyperspace runs
      // neither (stepTraffic's hyperspace arm runs first).
      const warpPct = entry.ship.hyperspaceCount > 0
        ? trafficWarpPct(entry.ship.hyperspaceCount)
        : 0;
      const warp = warpPct > 0 ? warpStretch(warpPct) : null;
      if (warp) transform += warpTransformSuffix(warp);
      // Each piece is change-detected on its own — the early-out on the
      // transform alone would skip the class release at the phase end.
      if (transform !== entry.last) {
        entry.el.setAttribute('transform', transform);
        entry.last = transform;
      }
      const opacity = warp ? warp.opacity.toFixed(3) : '';
      if (opacity !== entry.lastOpacity) {
        if (opacity) entry.el.setAttribute('opacity', opacity);
        else entry.el.removeAttribute('opacity');
        entry.lastOpacity = opacity;
      }
      // The glow and the chromatic shift ride the one warp class (the CSS
      // applies the drop-shadow to the group and the #warp-chromatic filter
      // to its sprite image), toggled once at the phase boundary — no
      // per-frame filter work.
      const glowing = warp !== null;
      if (glowing !== entry.lastWarp) {
        entry.el.classList.toggle('flight-ship--warp', glowing);
        entry.lastWarp = glowing;
      }
    }
    this.traffic = this.traffic.filter((s) => !s.dead);
    if (this.targetShip?.dead) this.targetShip = null;
    this.refreshShipTargetMarker();
  }

  // Planet and moon sprites follow their orbiting placements (stepScene
  // advances the orbits). sw/sh are the drawn world size once the sprite has
  // loaded; until then the update skips them. The labels ride a separate
  // screen-space pass (updatePlanetLabels).
  private planetEls: PlanetElEntry[] = [];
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

  // --- the planet labels (the reference's PlanetLabel.cpp) --------------------
  // One label per named planet, built at view build; the geometry updates per
  // frame in screen space. The reference (PlanetLabel::Draw :93-132): a ring
  // pair around the planet (RingShader at radius + INNER_SPACE, widths 2.3 /
  // 1.3, arc fractions .9 / .6 — :106-108), a leader line from the ring out
  // LINE_LENGTH px along the label angle (:121-124), the name at font 18 and
  // the government at font 14 below it (:127-130), and a distance fade — the
  // label hides 600 px past the screen centre and eases from .6 down to the
  // .5 cap as it moves out (:95-102). The hostility barbs (:110-116) are not
  // mirrored — this build models no planet politics on the flight screen.
  private createPlanetLabel(planet: SystemPlanet, index: number): PlanetLabelView {
    const group = document.createElementNS(SVG_NS, 'g');
    group.setAttribute('class', 'flight-planet-label-group');
    group.setAttribute('data-planet-name', planet.name ?? '');
    const arcs: SVGPathElement[] = [];
    for (let i = 0; i < 2; i += 1) {
      const arc = document.createElementNS(SVG_NS, 'path');
      arc.setAttribute('class', i === 0
        ? 'flight-planet-label-ring'
        : 'flight-planet-label-ring flight-planet-label-ring--outer');
      arcs.push(arc);
      group.appendChild(arc);
    }
    const leader = document.createElementNS(SVG_NS, 'line');
    leader.setAttribute('class', 'flight-planet-label-leader');
    group.appendChild(leader);
    const name = document.createElementNS(SVG_NS, 'text');
    name.setAttribute('class', 'flight-planet-label-name');
    name.textContent = planet.name ?? '';
    group.appendChild(name);
    const government = document.createElementNS(SVG_NS, 'text');
    government.setAttribute('class', 'flight-planet-label-government');
    group.appendChild(government);
    this.planetLabelGroup?.appendChild(group);
    return {
      group,
      arcs,
      leader,
      name,
      government,
      // The reference's preference order (LINE_ANGLES, PlanetLabel.cpp:41),
      // assigned per planet by index — the deterministic spread standing in
      // for the reference's overlap search (:174-195).
      angle: PLANET_LABEL_LINE_ANGLES[index % PLANET_LABEL_LINE_ANGLES.length],
      lastGovernment: '',
    };
  }

  // The per-frame label pass: project each planet to screen space, lay the
  // ring/leader/text out at the reference's sizes, and fade with distance.
  private updatePlanetLabels(): void {
    if (!this.planetLabelGroup || !this.mapRect.width) return;
    const zoom = this.zoom();
    const cx = this.mapRect.width / 2;
    const cy = this.mapRect.height / 2;
    for (const entry of this.planetEls) {
      const label = entry.label;
      if (!label || entry.sw <= 0) continue;
      const planet = entry.placement.planet;
      const sx = cx + (entry.placement.x - this.state.x) * zoom;
      const sy = cy + (entry.placement.y - this.state.y) * zoom;
      const radiusPx = this.planetRadius(planet) * zoom;
      // The distance fade (PlanetLabel.cpp:95-102): offset = the screen
      // distance from the centre minus the planet's radius.
      const offset = Math.hypot(sx - cx, sy - cy) - radiusPx;
      const alpha = planetLabelAlpha(offset);
      if (alpha <= 0) {
        if (label.group.style.display !== 'none') label.group.style.display = 'none';
        continue;
      }
      if (label.group.style.display === 'none') label.group.style.display = '';
      label.group.style.opacity = alpha.toFixed(3);
      const rad = (label.angle * Math.PI) / 180;
      const ux = Math.sin(rad);
      const uy = -Math.cos(rad);
      const ringR = radiusPx + PLANET_LABEL_INNER_SPACE;
      // The ring pair (:106-108): the inner arc at radius + INNER_SPACE
      // (width 2.3, fraction .9, starting at the label angle); the outer arc
      // GAP px further out (width 1.3, fraction .6), its start reduced so the
      // circumference loses GAP px — the reference's outerAngle.
      const outerAngle = label.angle - 360 * PLANET_LABEL_GAP / (2 * Math.PI * Math.max(radiusPx, 1));
      label.arcs[0].setAttribute('d', this.arcPath(sx, sy, ringR, label.angle, 0.9 * 360));
      label.arcs[1].setAttribute('d', this.arcPath(sx, sy, ringR + PLANET_LABEL_GAP, outerAngle, 0.6 * 360));
      // The leader line (:121-124): from the ring's edge out LINE_LENGTH px.
      const fromX = sx + ux * (ringR + PLANET_LABEL_LINE_GAP);
      const fromY = sy + uy * (ringR + PLANET_LABEL_LINE_GAP);
      const toX = fromX + ux * PLANET_LABEL_LINE_LENGTH;
      const toY = fromY + uy * PLANET_LABEL_LINE_LENGTH;
      label.leader.setAttribute('x1', fromX.toFixed(1));
      label.leader.setAttribute('y1', fromY.toFixed(1));
      label.leader.setAttribute('x2', toX.toFixed(1));
      label.leader.setAttribute('y2', toY.toFixed(1));
      // The texts at the leader's end, anchored away from the planet (the
      // reference centres them in the label box, :197-202).
      const anchor = ux > 0.25 ? 'start' : ux < -0.25 ? 'end' : 'middle';
      const textX = toX + (ux > 0.25 ? 4 : ux < -0.25 ? -4 : 0);
      label.name.setAttribute('x', textX.toFixed(1));
      label.name.setAttribute('y', (toY + 5).toFixed(1));
      label.name.setAttribute('text-anchor', anchor);
      label.government.setAttribute('x', textX.toFixed(1));
      label.government.setAttribute('y', (toY + 5 + PLANET_LABEL_GOVERNMENT_FONT + 2).toFixed(1));
      label.government.setAttribute('text-anchor', anchor);
      // The government line (:147, :157): "(DisplayName)", or "(No
      // government)" — the planet's override, else its system's.
      const spec = this.landable.find(l => l.planet === planet)?.spec ?? null;
      const govName = spec?.government || this.system?.government || '';
      const info = govName ? this.governments?.get(govName) : undefined;
      const government = govName ? `(${info?.displayName ?? govName})` : '(No government)';
      if (government !== label.lastGovernment) {
        label.lastGovernment = government;
        label.government.textContent = government;
      }
    }
  }

  // An SVG arc path: the point at (cx, cy, r, startDeg) sweeping sweepDeg
  // degrees clockwise-on-screen (this build's angle convention: 0 = up,
  // clockwise — the reference's, Angle.cpp:49).
  private arcPath(cx: number, cy: number, r: number, startDeg: number, sweepDeg: number): string {
    const toRad = (d: number) => (d * Math.PI) / 180;
    const x0 = cx + r * Math.sin(toRad(startDeg));
    const y0 = cy - r * Math.cos(toRad(startDeg));
    const x1 = cx + r * Math.sin(toRad(startDeg + sweepDeg));
    const y1 = cy - r * Math.cos(toRad(startDeg + sweepDeg));
    const large = Math.abs(sweepDeg) > 180 ? 1 : 0;
    const sweepFlag = sweepDeg >= 0 ? 1 : 0;
    return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r.toFixed(2)} ${r.toFixed(2)} 0 ${large} ${sweepFlag} ${x1.toFixed(2)} ${y1.toFixed(2)}`;
  }

  // --- the mini-map (the reference's MiniMap.cpp) ----------------------------
  // The translucent mini star-chart the reference draws at the hud's "mini-
  // map" point (MiniMap.cpp:148-292, drawn by Engine.cpp:1348-1349 after the
  // system's Step at :497): the current system and its links as rings in
  // their government colours, the jump links between them, the system names,
  // and the mission pointers (MapPanel::DrawPointer). The center lerps
  // between systems (MiniMap::Step :55-144); the display gate is the
  // reference's Preferences::MinimapDisplay (see MINIMAP_DISPLAY_MODE — this
  // build defaults to "always on").
  //
  // Two reductions, documented: the reference's ring colour is the system's
  // GOVERNMENT colour (this build's GovernmentInfo carries no colour field),
  // so a seen, inhabited system's ring rides the project's accent and an
  // unknown one stays dim; and the reference's IsInhabited gate reduces to
  // the player's knowledge (hasSeen) — the universe index carries no
  // inhabited flag.
  private buildMiniMapGroup(): void {
    if (!this.mapSvg) return;
    const group = document.createElementNS(SVG_NS, 'g');
    group.setAttribute('class', 'flight-minimap');
    group.style.display = 'none';
    this.minimapGroup = group;
    this.minimapEls = [];
    this.minimapPointers = [];
    this.minimapSignature = '';
    this.mapSvg.appendChild(group);
  }

  // One engine step of the reference's MiniMap::Step (:55-144): the target
  // (jump target while jumping/preparing, else the plan's back), the
  // linger/fade countdowns, and the center lerp.
  private stepMiniMap(): void {
    this.minimapStep += 1;
    // The markers refresh once a second — the reference reads the player's
    // mission list every frame; the app's resolver is async, and 1 Hz keeps
    // the pointers honest for the blink cadence without a resolve per step.
    if (this.minimapStep % 60 === 0) this.refreshMissionMarkers();
    const ms = this.minimap;
    if (!this.system || !this.universeIndex) return;
    const here = this.universeIndex.get(this.system.name);
    if (!here) return;

    // The target (:69-85): entering hyperspace or holding the jump command →
    // the jump target (the minimap lingers 300 frames); otherwise the travel
    // plan's back. The interlude (issue #30 / SPEC-0026) is part of the jump,
    // so it keeps the target up too — the ship is still committed to it.
    const entering = this.hyperspace?.phase === 'entering'
      || this.hyperspace?.phase === 'interlude';
    const preparing = this.autopilot === 'jump' && !!this.warpTarget;
    let next: string | null = null;
    if (entering || preparing) {
      next = this.warpTarget?.system.name ?? null;
      ms.displayMinimap = 300;
    } else if (!this.hyperspace) {
      next = this.player.travelPlanNext();
    }
    const prevTarget = ms.target;
    ms.target = miniMapNextTarget(next, prevTarget, this.system.name, ms.displayMinimap);
    const tick = miniMapDisplayTick(ms.displayMinimap, ms.fadeMinimap);
    ms.displayMinimap = tick.display;
    ms.fadeMinimap = tick.fade;

    // The center (:116-143): a system change or a new target retargets — the
    // center half-way between current and target (or on the current); while
    // entering hyperspace it recentres on the target once the previous lerp
    // finished; the lerp runs 150 frames.
    const targetPos = ms.target ? this.universeIndex.get(ms.target)?.pos ?? null : null;
    const firstPlacement = ms.lastSystem === null;
    const systemChanged = ms.lastSystem !== this.system.name;
    ms.lastSystem = this.system.name;
    if (firstPlacement || systemChanged || ms.target !== prevTarget) {
      ms.lerpCount = 0;
      ms.oldCenter = { ...ms.center };
      ms.targetCenter = targetPos
        ? { x: 0.5 * (here.pos.x + targetPos.x), y: 0.5 * (here.pos.y + targetPos.y) }
        : { ...here.pos };
    } else if (entering && targetPos
      && (ms.targetCenter.x !== targetPos.x || ms.targetCenter.y !== targetPos.y)
      && ms.lerpCount >= MINI_MAP_LERP_DURATION) {
      ms.lerpCount = 0;
      ms.oldCenter = { ...ms.center };
      ms.targetCenter = { ...targetPos };
    }
    if (firstPlacement) {
      // Snap — the reference's constructor centres on the player's system
      // (MiniMap.cpp:49); no lerp from the origin on the first placement.
      ms.center = { ...ms.targetCenter };
      ms.oldCenter = { ...ms.targetCenter };
      ms.lerpCount = MINI_MAP_LERP_DURATION;
    } else if (ms.lerpCount < MINI_MAP_LERP_DURATION) {
      const t = ms.lerpCount / MINI_MAP_LERP_DURATION;
      ms.center = {
        x: ms.oldCenter.x + (ms.targetCenter.x - ms.oldCenter.x) * t,
        y: ms.oldCenter.y + (ms.targetCenter.y - ms.oldCenter.y) * t,
      };
      ms.lerpCount += 1;
    }
  }

  // The mission markers the pointers read (the app's resolver — the same
  // hook the star map uses).
  private refreshMissionMarkers(): void {
    if (!this.getMissionMarkers) return;
    void Promise.resolve(this.getMissionMarkers())
      .then((markers) => { if (!this.destroyed) this.missionMarkers = markers; })
      .catch(() => { /* the pointers simply do not draw */ });
  }

  // One frame of the mini-map: the gate's alpha, the structure (rebuilt on
  // change), the positions (they ride the lerped center) and the deadline
  // blink (the hidden pointers keep their slot — MiniMap.cpp:236-237).
  private drawMiniMap(): void {
    const group = this.minimapGroup;
    if (!group) return;
    const ms = this.minimap;
    const alpha = minimapDisplayAlpha(MINIMAP_DISPLAY_MODE, ms.displayMinimap, ms.fadeMinimap);
    const here = this.system && this.universeIndex ? this.universeIndex.get(this.system.name) : null;
    if (alpha <= 0 || !here) {
      if (group.style.display !== 'none') group.style.display = 'none';
      return;
    }
    if (group.style.display === 'none') group.style.display = '';
    group.style.opacity = alpha.toFixed(3);

    const pointers = selectMiniMapPointers(this.missionMarkers, this.system!.name);
    const targetPointers = ms.target && ms.target !== this.system!.name
      ? selectMiniMapPointers(this.missionMarkers, ms.target)
      : [];
    const signature = [
      this.system!.name,
      ms.target ?? '',
      pointers.map(p => `${p.angleIndex}:${p.color}`).join(','),
      targetPointers.map(p => `${p.angleIndex}:${p.color}`).join(','),
      here.links.join(','),
    ].join('|');
    if (signature !== this.minimapSignature) {
      this.minimapSignature = signature;
      this.rebuildMiniMap(here, ms.target, pointers);
    }
    // The positions ride the center (the reference: position − center +
    // drawPos, MiniMap.cpp:181).
    const ox = (this.mapRect.width || 1200) / 2 - ms.center.x;
    const oy = MINI_MAP_ANCHOR_Y - ms.center.y;
    for (const item of this.minimapEls) {
      item.el.setAttribute('transform',
        `translate(${(item.wx + ox).toFixed(1)}, ${(item.wy + oy).toFixed(1)})`);
    }
    // The blink (MiniMap.cpp:230-237): a blinking destination pointer hides
    // but keeps its slot.
    for (const p of this.minimapPointers) {
      p.el.style.display = miniMapPointerHidden(p.slot, this.minimapStep) ? 'none' : '';
    }
  }

  // The mini-map's structure: the current system (ring, bright ring, name,
  // pointers), its links (lines + rings), then the target's when there is
  // one (the reference's drawSystemLinks, MiniMap.cpp:178-277), plus the
  // directional arrow to the target (:279-291).
  private rebuildMiniMap(
    here: UniverseEntry,
    targetName: string | null,
    pointers: MiniMapPointerSlot[],
  ): void {
    const group = this.minimapGroup;
    const universe = this.universeIndex;
    if (!group || !universe) return;
    group.innerHTML = '';
    this.minimapEls = [];
    this.minimapPointers = [];
    // The reference's drawnSystems set (:166, :271-276): a link's ring draws
    // once; the target is pre-seeded so the current pass skips it.
    const drawnRings = new Set<string>(targetName ? [targetName] : []);

    const svgEl = <T extends SVGElement>(name: string, className: string): T => {
      const el = document.createElementNS(SVG_NS, name) as T;
      el.setAttribute('class', className);
      return el;
    };
    const positioned = (el: SVGElement, wx: number, wy: number, parent: SVGGElement): void => {
      parent.appendChild(el);
      this.minimapEls.push({ el, wx, wy });
    };

    const drawSystemLinks = (
      sysName: string,
      sys: UniverseEntry,
      isCurrent: boolean,
      pointers: MiniMapPointerSlot[],
    ): void => {
      // The name (:181-183): right of the ring, vertically centred —
      // "Unexplored System" when the player does not know it.
      const name = this.player.hasSeen(sysName) ? sysName : 'Unexplored System';
      const sysGroup = svgEl<SVGGElement>('g', 'flight-minimap-system');
      const ring = svgEl<SVGCircleElement>('circle', 'flight-minimap-ring');
      ring.setAttribute('r', String(MINI_MAP_RING_RADIUS));
      ring.setAttribute('stroke-width', String(MINI_MAP_RING_WIDTH));
      // The ring colour (:187-190): the government's when the player can
      // view an inhabited system, dim otherwise — this build's reduction
      // (header comment): seen → accent, unknown → dim.
      if (!this.player.hasSeen(sysName)) ring.classList.add('flight-minimap-ring--dim');
      sysGroup.appendChild(ring);
      if (isCurrent) {
        // The bright ring around the system the player is in (:192-194).
        const bright = svgEl<SVGCircleElement>('circle', 'flight-minimap-current-ring');
        bright.setAttribute('r', String(MINI_MAP_CURRENT_RING_RADIUS));
        bright.setAttribute('stroke-width', String(MINI_MAP_CURRENT_RING_WIDTH));
        sysGroup.appendChild(bright);
      }
      const nameEl = svgEl<SVGTextElement>('text', 'flight-minimap-name');
      nameEl.setAttribute('x', String(MINI_MAP_OUTER + 2));
      nameEl.setAttribute('y', '4');
      nameEl.textContent = name;
      sysGroup.appendChild(nameEl);
      positioned(sysGroup, sys.pos.x, sys.pos.y, group);

      // The links (:196-217): the line, shortened LINK_OFFSET at each end,
      // then the far system's ring (once).
      for (const linkName of sys.links) {
        const link = universe.get(linkName);
        if (!link) continue;
        const dx = link.pos.x - sys.pos.x;
        const dy = link.pos.y - sys.pos.y;
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len;
        const uy = dy / len;
        const line = svgEl<SVGLineElement>('line', 'flight-minimap-link');
        line.setAttribute('x1', String(ux * MINI_MAP_LINK_OFFSET));
        line.setAttribute('y1', String(uy * MINI_MAP_LINK_OFFSET));
        line.setAttribute('x2', String(dx - ux * MINI_MAP_LINK_OFFSET));
        line.setAttribute('y2', String(dy - uy * MINI_MAP_LINK_OFFSET));
        line.setAttribute('stroke-width', String(MINI_MAP_LINK_WIDTH));
        sysGroup.appendChild(line);
        if (drawnRings.has(linkName)) continue;
        drawnRings.add(linkName);
        const linkGroup = svgEl<SVGGElement>('g', 'flight-minimap-system');
        const linkRing = svgEl<SVGCircleElement>('circle', 'flight-minimap-ring');
        linkRing.setAttribute('r', String(MINI_MAP_RING_RADIUS));
        linkRing.setAttribute('stroke-width', String(MINI_MAP_RING_WIDTH));
        if (!this.player.hasSeen(linkName)) linkRing.classList.add('flight-minimap-ring--dim');
        linkGroup.appendChild(linkRing);
        positioned(linkGroup, link.pos.x, link.pos.y, group);
      }

      // The mission pointers (:219-268) — the reference draws them per pass,
      // on the system being drawn (`from`): the current system's and the
      // target's alike. They ride the system's group, so they follow the
      // lerped center with it.
      for (const slot of pointers) {
        const angleRad = ((MINI_MAP_POINTER_ANGLE_DELTA * slot.angleIndex) * Math.PI) / 180;
        const ux = Math.sin(angleRad);
        const uy = -Math.cos(angleRad);
        // The pointer triangle (PointerShader's marker reduced): tip out
        // along the angle, base across it, just past the ring.
        const tipX = ux * (MINI_MAP_OUTER + 6);
        const tipY = uy * (MINI_MAP_OUTER + 6);
        const baseX = -uy;
        const baseY = ux;
        const b1X = ux * (MINI_MAP_OUTER - 1) + baseX * 3.5;
        const b1Y = uy * (MINI_MAP_OUTER - 1) + baseY * 3.5;
        const b2X = ux * (MINI_MAP_OUTER - 1) - baseX * 3.5;
        const b2Y = uy * (MINI_MAP_OUTER - 1) - baseY * 3.5;
        const pointer = svgEl<SVGPathElement>('path',
          `flight-minimap-pointer flight-minimap-pointer--${slot.color}`);
        pointer.setAttribute('d',
          `M ${tipX.toFixed(1)} ${tipY.toFixed(1)} L ${b1X.toFixed(1)} ${b1Y.toFixed(1)} L ${b2X.toFixed(1)} ${b2Y.toFixed(1)} Z`);
        sysGroup.appendChild(pointer);
        this.minimapPointers.push({ el: pointer, slot });
      }
    };

    drawSystemLinks(this.system!.name, here, true, pointers);
    const target = targetName ? universe.get(targetName) : null;
    if (targetName && target && targetName !== this.system!.name) {
      drawSystemLinks(targetName, target, false,
        selectMiniMapPointers(this.missionMarkers, targetName));
      // The directional arrow (:279-291): from the current ring's edge to the
      // target's — the stem draws dashed only when the jump is NOT a direct
      // link (a normal jump's stem already drew in the link loop above,
      // :287-289), the arrowhead two 10px strokes back at ±30° always.
      const dx = target.pos.x - here.pos.x;
      const dy = target.pos.y - here.pos.y;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      const fromX = ux * MINI_MAP_LINK_OFFSET;
      const fromY = uy * MINI_MAP_LINK_OFFSET;
      const toX = dx - ux * MINI_MAP_LINK_OFFSET;
      const toY = dy - uy * MINI_MAP_LINK_OFFSET;
      const arrowGroup = svgEl<SVGGElement>('g', 'flight-minimap-arrow');
      if (!here.links.includes(targetName)) {
        const line = svgEl<SVGLineElement>('line', 'flight-minimap-arrow-line');
        line.setAttribute('stroke-dasharray', '11 4');
        line.setAttribute('x1', fromX.toFixed(1));
        line.setAttribute('y1', fromY.toFixed(1));
        line.setAttribute('x2', toX.toFixed(1));
        line.setAttribute('y2', toY.toFixed(1));
        arrowGroup.appendChild(line);
      }
      // The heading's angle in this build's convention (0 = up, clockwise).
      const heading = Math.atan2(ux, -uy);
      for (const side of [-30, 30]) {
        const a = heading + (side * Math.PI) / 180;
        const head = svgEl<SVGLineElement>('line', 'flight-minimap-arrow-head');
        head.setAttribute('x1', toX.toFixed(1));
        head.setAttribute('y1', toY.toFixed(1));
        head.setAttribute('x2', (toX - Math.sin(a) * 10).toFixed(1));
        head.setAttribute('y2', (toY + Math.cos(a) * 10).toFixed(1));
        arrowGroup.appendChild(head);
      }
      // The arrow rides the current system's frame (its endpoints are local).
      positioned(arrowGroup, here.pos.x, here.pos.y, group);
    }
  }

  // The radar's static furniture: the reference's ui/radar scope sprite
  // (256×256, interfaces.txt:1281 — the image the reference draws top-left),
  // the rim circle the contacts clamp to (Radar::Draw :114-126), the
  // structure group the rings/pointers/dots ride, and the flagship's PLAYER
  // dot at the centre (the reference draws the flagship like any other
  // IsYours ship — Engine.cpp:2868-2888).
  private buildRadarGroup(): void {
    if (!this.mapSvg) return;
    const group = document.createElementNS(SVG_NS, 'g');
    group.setAttribute('class', 'flight-radar');
    this.applyRadarTransform(group);
    const sprite = document.createElementNS(SVG_NS, 'image');
    sprite.setAttribute('href', contentUrl('images/ui/radar@1x.png'));
    sprite.setAttribute('x', '-128');
    sprite.setAttribute('y', '-128');
    sprite.setAttribute('width', '256');
    sprite.setAttribute('height', '256');
    sprite.setAttribute('class', 'flight-radar-scope-sprite');
    group.appendChild(sprite);
    const rim = document.createElementNS(SVG_NS, 'circle');
    rim.setAttribute('r', String(RADAR_RADIUS));
    rim.setAttribute('class', 'flight-radar-rim');
    group.appendChild(rim);
    const structure = document.createElementNS(SVG_NS, 'g');
    structure.setAttribute('class', 'flight-radar-structure');
    group.appendChild(structure);
    // The flagship's dot — the PLAYER colour, at the centre (the camera
    // rides the ship, so the plot of the player's own position is 0, 0).
    const playerSize = radarDotSize(this.flagshipSpriteSize.w, this.flagshipSpriteSize.h);
    const playerDisc = radarDotDisc(playerSize);
    const playerDot = this.makeRadarDotGroup('player', playerDisc.core, playerDisc.halo);
    structure.appendChild(playerDot.g);
    this.radarPlayerDot = playerDot;
    this.radarGroup = group;
    this.radarStructure = structure;
    this.radarSignature = '';
    this.radarRings = [];
    this.radarPointers = [];
    this.radarDots = [];
    this.radarPings = [];
    this.mapSvg.appendChild(group);
  }

  // The target status cluster (SPEC-0035 REQ-0035.2) — the reference's target
  // readout below the radar (interfaces.txt:1304-1350): the locked ship's
  // name, model and government, with its shields and hull as proportional
  // rings. The reference draws those rings around the target's ship image;
  // this build omits the image (the traffic sprite is not re-drawn in the
  // HUD — a recorded deviation), so the rings stand alone. It rides the
  // radar's corner space and scales with the same factor.
  private buildTargetStatusGroup(): void {
    if (!this.mapSvg) return;
    const group = document.createElementNS(SVG_NS, 'g');
    group.setAttribute('class', 'flight-target-status');
    group.style.display = 'none';
    this.applyTargetStatusTransform(group);
    const mkRing = (cls: string, r: number): SVGCircleElement => {
      const c = document.createElementNS(SVG_NS, 'circle');
      c.setAttribute('class', cls);
      c.setAttribute('cx', '0');
      c.setAttribute('cy', '0');
      c.setAttribute('r', String(r));
      return c;
    };
    // A faint full track under each proportional fill; the fill's dash length
    // is set in refreshTargetStatus, rotated -90 so the arc starts at 12.
    group.append(
      mkRing('flight-target-status-track', TARGET_STATUS_SHIELDS_R),
      mkRing('flight-target-status-track', TARGET_STATUS_HULL_R),
    );
    this.targetStatusShieldsRing = mkRing('flight-target-status-ring flight-target-status-ring--shields', TARGET_STATUS_SHIELDS_R);
    this.targetStatusHullRing = mkRing('flight-target-status-ring flight-target-status-ring--hull', TARGET_STATUS_HULL_R);
    this.targetStatusShieldsRing.setAttribute('transform', 'rotate(-90)');
    this.targetStatusHullRing.setAttribute('transform', 'rotate(-90)');
    group.append(this.targetStatusShieldsRing, this.targetStatusHullRing);
    const mkText = (cls: string, y: number): SVGTextElement => {
      const t = document.createElementNS(SVG_NS, 'text');
      t.setAttribute('class', cls);
      t.setAttribute('x', '0');
      t.setAttribute('y', String(y));
      t.setAttribute('text-anchor', 'middle');
      return t;
    };
    this.targetStatusName = mkText('flight-target-status-name', 82);
    this.targetStatusModel = mkText('flight-target-status-model', 102);
    this.targetStatusGov = mkText('flight-target-status-gov', 122);
    // The disposition line (SPEC-0037 REQ-0037.1) — below the government,
    // the cluster's fourth string.
    this.targetStatusDisposition = mkText('flight-target-status-disposition', 142);
    group.append(
      this.targetStatusName,
      this.targetStatusModel,
      this.targetStatusGov,
      this.targetStatusDisposition,
    );
    this.targetStatusGroup = group;
    this.mapSvg.appendChild(group);
  }

  // The cluster's transform: centred where the reference's "target" point
  // sits (HUD 75,315 — below the radar's 128,128), scaled by the radar's
  // small-viewport factor so the two shrink together.
  private applyTargetStatusTransform(group: SVGGElement): void {
    const s = radarScaleFactor(this.mapRect.width, this.mapRect.height);
    group.setAttribute(
      'transform',
      `translate(${(TARGET_STATUS_X * s).toFixed(2)}, ${(TARGET_STATUS_Y * s).toFixed(2)}) scale(${s.toFixed(4)})`,
    );
  }

  // One ring's proportional fill (targetStatusRingDash).
  private setRingFraction(ring: SVGCircleElement, r: number, fraction: number): void {
    ring.setAttribute('stroke-dasharray', targetStatusRingDash(r, fraction));
  }

  // One radar contact: a group carrying the type's fill (inherited by both
  // circles), the opaque core at the reference's core radius and the feather
  // halo at its outer edge (radarDotDisc). The group's transform carries the
  // plot; the circles sit at its centre.
  private makeRadarDotGroup(
    type: RadarType,
    coreR: number,
    haloR: number,
  ): RadarDotGroup {
    const g = document.createElementNS(SVG_NS, 'g');
    g.setAttribute('class', `flight-radar-dot--${type}`);
    const halo = document.createElementNS(SVG_NS, 'circle');
    halo.setAttribute('class', 'flight-radar-halo');
    halo.setAttribute('r', String(Math.max(0.4, haloR)));
    const core = document.createElementNS(SVG_NS, 'circle');
    core.setAttribute('r', String(Math.max(0.4, coreR)));
    g.append(halo, core);
    return { g, core, halo };
  }

  // The radar's structure for the current system: the stellar-object rings
  // (FillRadar :2836-2843) and the seen neighbours' rim pointers (:2846-
  // 2858 — SPECIAL white on the jump target, INACTIVE grey on the rest).
  // The viewport brackets (:2859-2865) are not ported — decoration beyond
  // the view's scope. The hostile-appearance siren (:2889-2899) is ported:
  // the alarm step rides updateHud (refreshHostileAlarm).
  private rebuildRadar(here: UniverseEntry | null): void {
    const structure = this.radarStructure;
    const scene = this.scene;
    if (!structure || !scene) return;
    structure.innerHTML = '';
    // The flagship dot is part of the structure — re-add it. The dot pool
    // dies with the old structure (its nodes went with innerHTML).
    if (this.radarPlayerDot) structure.appendChild(this.radarPlayerDot.g);
    this.radarRings = [];
    this.radarPointers = [];
    this.radarDots = [];
    this.radarPings = [];
    this.lastRadarKey = '';

    const circle = (className: string, r: number): SVGCircleElement => {
      const el = document.createElementNS(SVG_NS, 'circle');
      el.setAttribute('class', className);
      el.setAttribute('r', String(r));
      return el;
    };
    // The stars (static placements) and the planets (orbiting — the rings
    // ride them per frame).
    for (const placement of scene.stars) {
      const radius = 110; // the star sprite's drawn radius (buildView: 220 world units)
      const el = circle(`flight-radar-object flight-radar-object--${objectRadarType(true, false)}`,
        radarRingSize(radius) - 0.5);
      structure.appendChild(el);
      this.radarRings.push({ el, placement, last: '' });
    }
    for (const placement of scene.planets) {
      const named = !!placement.planet.name;
      const el = circle(`flight-radar-object flight-radar-object--${objectRadarType(false, named)}`,
        radarRingSize(this.planetRadius(placement.planet)) - 0.5);
      structure.appendChild(el);
      this.radarRings.push({ el, placement, last: '' });
    }
    // The neighbour pointers — a 10px triangle at the rim radius, pointing
    // along the neighbour's direction (PointerShader::Add, Radar.cpp:128-132).
    const targetName = this.warpTarget?.system.name ?? null;
    for (const linkName of here?.links ?? []) {
      if (!this.player.hasSeen(linkName)) continue;
      const entry = this.universeIndex?.get(linkName);
      if (!entry || !here) continue;
      const dx = entry.pos.x - here.pos.x;
      const dy = entry.pos.y - here.pos.y;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      const px = ux * RADAR_POINTER_RADIUS;
      const py = uy * RADAR_POINTER_RADIUS;
      // The perpendicular — the triangle's base across the direction.
      const bx = -uy;
      const by = ux;
      const el = document.createElementNS(SVG_NS, 'path');
      el.setAttribute('class', linkName === targetName
        ? 'flight-radar-pointer flight-radar-pointer--special'
        : 'flight-radar-pointer flight-radar-pointer--inactive');
      el.setAttribute('d', [
        `M ${(px + ux * 5).toFixed(1)} ${(py + uy * 5).toFixed(1)}`,
        `L ${(px - ux * 5 + bx * 5).toFixed(1)} ${(py - uy * 5 + by * 5).toFixed(1)}`,
        `L ${(px - ux * 5 - bx * 5).toFixed(1)} ${(py - uy * 5 - by * 5).toFixed(1)}`,
        'Z',
      ].join(' '));
      structure.appendChild(el);
      this.radarPointers.push({ el, linkName });
    }
  }

  // One frame of the radar: the rings ride their placements (the planets
  // orbit), the ship dots plot the traffic (FillRadar :2868-2888 — the
  // status colours read the shared politics instance; the mission NPCs fly
  // for the player and read PLAYER), every plot camera-relative and clamped
  // to the rim.
  private drawRadar(): void {
    const structure = this.radarStructure;
    if (!structure || !this.scene || !this.system) return;
    const here = this.universeIndex?.get(this.system.name) ?? null;
    // The structure signature: the system, the jump target (the SPECIAL
    // pointer moves with it) and the neighbour set.
    const signature = [
      this.system.name,
      this.warpTarget?.system.name ?? '',
      (here?.links ?? []).join(','),
      this.scene.planets.length,
      this.scene.stars.length,
    ].join('|');
    if (signature !== this.radarSignature) {
      this.radarSignature = signature;
      this.rebuildRadar(here);
    }
    // The rings ride their placements.
    for (const ring of this.radarRings) {
      const key = `${ring.placement.x.toFixed(1)},${ring.placement.y.toFixed(1)}`;
      if (key === ring.last) continue;
      ring.last = key;
      const plot = radarPlot(ring.placement.x, ring.placement.y, this.state.x, this.state.y);
      ring.el.setAttribute('cx', plot.x.toFixed(1));
      ring.el.setAttribute('cy', plot.y.toFixed(1));
    }
    // The ship dots (FillRadar :2868-2888): one group per contact — the
    // reference's drawn disc, opaque core + feather halo (radarDotDisc).
    const ships = this.traffic.filter(s => !s.dead);
    const key = ships.map(s => `${s.state.x.toFixed(0)},${s.state.y.toFixed(0)},${s.disabled},${s.npc}`).join(';');
    if (key !== this.lastRadarKey) {
      this.lastRadarKey = key;
      while (this.radarDots.length < ships.length) {
        const dot = this.makeRadarDotGroup('friendly', 0.4, 0.4);
        structure.appendChild(dot.g);
        this.radarDots.push(dot);
      }
      for (let i = 0; i < this.radarDots.length; i += 1) {
        const dot = this.radarDots[i];
        const ship = ships[i];
        if (!ship) {
          dot.g.style.display = 'none';
          continue;
        }
        dot.g.style.display = '';
        const size = this.trafficSpriteSizes.get(ship) ?? { w: SHIP_BOX_W, h: SHIP_BOX_H };
        const disc = radarDotDisc(radarDotSize(size.w, size.h));
        dot.core.setAttribute('r', String(Math.max(0.4, disc.core)));
        dot.halo.setAttribute('r', String(Math.max(0.4, disc.halo)));
        const type = this.trafficShipRadarType(ship);
        const className = `flight-radar-dot--${type}`;
        if (dot.g.getAttribute('class') !== className) dot.g.setAttribute('class', className);
      }
    }
    // The dots' positions ride every frame (the ships move continuously;
    // the colour key above change-detects, the plots do not).
    for (let i = 0; i < this.radarDots.length; i += 1) {
      const dot = this.radarDots[i];
      const ship = ships[i];
      if (!ship || dot.g.style.display === 'none') continue;
      const plot = radarPlot(ship.state.x, ship.state.y, this.state.x, this.state.y);
      dot.g.setAttribute('transform', `translate(${plot.x.toFixed(1)}, ${plot.y.toFixed(1)})`);
    }
    // The warp-in pings ride the same frame (owner design 2026-12-07).
    this.refreshRadarPings();
  }

  // The warp-in ping artifacts (owner design 2026-12-07, beyond parity — the
  // reference's radar is silent and shows no pre-appearance contact): a blip
  // born on the rim at the bearing the contact arrives from, fuzzed while it
  // tweens (ease-out, radarPingPlot) to the contact's plot at its actual
  // location, then faded out. The fuzz is random per frame; the tween is the
  // pure plot above.
  private refreshRadarPings(): void {
    for (let i = this.radarPings.length - 1; i >= 0; i -= 1) {
      const ping = this.radarPings[i];
      const age = this.hudStep - ping.born;
      const t = age / PING_TWEEN_FRAMES;
      if (t < 1) {
        const plot = radarPingPlot(t, ping.fromX, ping.fromY, ping.toX, ping.toY);
        const fuzz = (1 - t) * 3;
        const jx = (Math.random() * 2 - 1) * fuzz;
        const jy = (Math.random() * 2 - 1) * fuzz;
        ping.g.setAttribute(
          'transform',
          `translate(${(plot.x + jx).toFixed(1)}, ${(plot.y + jy).toFixed(1)})`,
        );
        continue;
      }
      ping.fade += 1;
      if (ping.fade >= PING_FADE_FRAMES) {
        ping.g.remove();
        this.radarPings.splice(i, 1);
        continue;
      }
      ping.g.style.opacity = String(1 - ping.fade / PING_FADE_FRAMES);
    }
  }

  // A warp-in: the ping artifact at the arrival bearing + the ping blip
  // (owner design 2026-12-07 — "a radar bleep /artifact indicating a ship is
  // warping in ... feature something of a 'ping' on the minimap/radar").
  private spawnRadarPing(x: number, y: number): void {
    const structure = this.radarStructure;
    if (!structure) return;
    // The bearing the contact arrives from: radial from the system centre —
    // the warp-in entry point's direction (the traffic entry exits at the
    // arrival distance on the neighbour's side, SPEC-0011), out on the rim
    // the contacts clamp to.
    const length = Math.hypot(x, y);
    const ux = length > 0 ? x / length : 1;
    const uy = length > 0 ? y / length : 0;
    const disc = radarDotDisc(radarDotSize(25, 35));
    const ping = this.makeRadarDotGroup('blink', disc.core, disc.halo);
    ping.g.setAttribute('class', 'flight-radar-ping');
    structure.appendChild(ping.g);
    const plot = radarPlot(x, y, this.state.x, this.state.y);
    this.radarPings.push({
      g: ping.g,
      born: this.hudStep,
      fromX: ux * RADAR_RADIUS,
      fromY: uy * RADAR_RADIUS,
      toX: plot.x,
      toY: plot.y,
      fade: 0,
    });
  }

  // The hostile-appearance siren (Engine.cpp:2867-2900): a hostile ship
  // newly in the system and targeting the player fires the alarm once, the
  // latch holds it for ALARM_FRAMES, and the red-alert tag blinks on the
  // 20-frame parity while the latch holds (the reference's "red alert"
  // condition, interfaces.txt:1273-1275).
  private refreshHostileAlarm(): void {
    this.hudStep += 1;
    const hasHostiles = this.traffic.some(ship => {
      if (ship.dead || ship.disabled) return false;
      const isEnemyGov = this.politicsInstance
        ? this.politicsInstance.isEnemy(PLAYER_GOVERNMENT, ship.government)
        : false;
      return isEnemyGov && this.trafficAI.get(ship)?.targetId === 'player';
    });
    const next = alarmLatch(
      { alarmTime: this.alarmTime, hadHostiles: this.hadHostiles },
      hasHostiles,
    );
    if (next.fire) this.audio.play('alarm');
    this.alarmTime = next.alarmTime;
    this.hadHostiles = next.hadHostiles;
    if (this.redAlertEl) {
      const blink = this.alarmTime > 0 && Math.floor(this.hudStep / 20) % 2 === 1;
      const display = blink ? '' : 'none';
      if (this.redAlertEl.style.display !== display) this.redAlertEl.style.display = display;
    }
  }

  private updateAsteroidTransforms(): void {
    for (const entry of this.asteroidEls) {
      const transform = `translate(${entry.instance.x.toFixed(1)}, ${entry.instance.y.toFixed(1)}) rotate(${entry.instance.angle.toFixed(1)})`;
      if (transform === entry.last) continue;
      entry.el.setAttribute('transform', transform);
      entry.last = transform;
    }
    // The selected rock's ring rides its live position.
    this.refreshAsteroidMarker();
  }

  private cacheMapRect(): void {
    if (!this.mapSvg) return;
    const rect = this.mapSvg.getBoundingClientRect();
    this.mapRect = { width: rect.width, height: rect.height };
    this.lastCameraTransform = '';
    // The radar's small-viewport scale follows the rect (radarScaleFactor).
    if (this.radarGroup) this.applyRadarTransform(this.radarGroup);
    // The target status cluster rides the same corner space and scale.
    if (this.targetStatusGroup) this.applyTargetStatusTransform(this.targetStatusGroup);
  }

  // The radar group's transform: anchored at the corner the reference's
  // 128,128 centre puts the sprite against, scaled about that anchor on
  // small viewports (radarScaleFactor — the reference has no phone layout).
  private applyRadarTransform(group: SVGGElement): void {
    const s = radarScaleFactor(this.mapRect.width, this.mapRect.height);
    group.setAttribute(
      'transform',
      `translate(${(RADAR_CENTER * s).toFixed(2)}, ${(RADAR_CENTER * s).toFixed(2)}) scale(${s.toFixed(4)})`,
    );
  }

  // The frame-0 candidate chain for a star sprite ("star/g5" families); a
  // placement without its own sprite falls back to the system's.
  private starSpriteCandidates(sprite?: string): string[] {
    return starSpriteFrame0(sprite ?? this.system?.sprite ?? '');
  }

  // Point an <image> at the first existing frame-0 spelling of a sprite
  // family. Each failed candidate 404s once and advances the chain; a family
  // with no known spelling ends with no href — the element draws nothing,
  // matching the reference's empty-sprite behavior (SpriteSet::Get).
  private setSpriteFrame0(img: SVGImageElement, candidates: string[]): void {
    const tryAt = (i: number): void => {
      if (i >= candidates.length) {
        img.removeAttribute('href');
        return;
      }
      img.setAttribute('href', contentUrl(candidates[i]));
      if (i + 1 < candidates.length)
        img.addEventListener('error', () => tryAt(i + 1), { once: true });
    };
    tryAt(0);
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
      // The ships menu pauses the game (issue #28, REQ-0015.2), and so does
      // the boarding parley (issue #31 / SPEC-0020's deviation — the
      // surface is paused over the flight view, the ships-menu pattern):
      // nothing simulates or redraws while either is open, and the clock
      // stays aligned so the resume takes no catch-up steps.
      if (this.shipsMenuOpen || this.parley) {
        this.lastTimestamp = timestamp;
        this.animationFrame = requestAnimationFrame(tick);
        return;
      }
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

      if (this.physics) {
        const hudStart = this.perfTiming ? performance.now() : 0;
        this.updateHud();
        if (this.perfTiming) this.perfRenderMs += performance.now() - hudStart;
      }
      this.animationFrame = requestAnimationFrame(tick);
    };
    this.animationFrame = requestAnimationFrame(tick);
  }

  // One engine step (1/60 s) — the reference's frame order: hyperspace logic
  // first (a ship in hyperspace does nothing else), then the landing logic,
  // then the command phase (DoInitializeMovement + DoMovement), then the
  // asteroid field steps after the ships moved (Engine::Advance).
  private advanceOneStep(): void {
    // The mini-map steps every engine step regardless of phase (the
    // reference's Engine::Step runs MiniMap::Step unconditionally —
    // Engine.cpp:497).
    this.stepMiniMap();
    // The asteroid panel's job and its interruption rules ride every engine
    // step, ahead of the phase gates — a landing or a hyperspace entry ends
    // the job (SPEC-0030 REQ-0030.11).
    this.stepAsteroidPanel();
    if (this.hyperspace) {
      this.stepHyperspace();
      // The thrusters are not commanded in hyperspace or during the landing
      // ease — the held frames decay (Ship.cpp:2094-2096) so the flames fade.
      this.decayThrusterFlames();
      return;
    }
    if (this.landing) {
      this.stepLanding();
      this.decayThrusterFlames();
      return;
    }
    const input = this.commandInput();
    if ((this.playerDisabled || this.boardUnmanned) && !this.gameOver) {
      // A disabled ship does nothing but drift to a stop (issue #33 /
      // SPEC-0023 — Ship.cpp:5546-5548, the drift traffic's disabled ships
      // run): no thrust, no turning, velocity bled under drag. An unmanned
      // ship drifts the same way (SPEC-0030 REQ-0030.7 — the captain-only
      // crafting job leaves no one to fly).
      this.stepDisabledDrift();
    } else {
      stepFlight(this.state, input, this.physics!);
    }
    this.stepThrusterFlames(input);
    // The captain's self-repair (issue #33 / SPEC-0023): while disabled, the
    // hull rises slowly toward the repair-to-undisable target; at the target
    // the disabled state clears and control returns.
    this.stepCaptainRepair();
    this.trackTakeoffGrace();
    this.stepWormholeEntry();
    if (this.scene) stepScene(this.scene);
    // The tether (SPEC-0030 REQ-0030.12): the boarded ship advances with
    // its rock — the rock's per-step displacement, the wrap jump included —
    // right after the field moves.
    this.stepTether();
    // The traffic flies on the same physics every step (the reference advances
    // every ship in Engine::Advance) — and the fleet rolls even with an empty
    // sky, because that is how ships arrive.
    // The hover target — the system's first object (the reference's
    // Objects().front(), AI.cpp:2157-2163): the scene's first star, else its
    // first planet (a handful of shipped systems lead with a brown dwarf or
    // other non-star object, parsed as a planet), at its live position (the
    // stars orbit).
    const hoverObject = this.scene?.stars[0] ?? this.scene?.planets[0];
    const ctx: TrafficStepContext = {
      planets: this.trafficPlanets(),
      minables: this.trafficMinables(),
      center: { x: 0, y: 0 },
      exitRadius: TRAFFIC_EXIT_RADIUS,
      // The system's departure ring — the distance a ship must clear before
      // it may jump out (the "departure" line, System.cpp:442-447).
      departureDistance: this.system?.hyperDepartureDistance ?? 0,
      // The traffic hyperspace entry distance (SPEC-0011): the base plus the
      // system's extra arrival distance, exactly as the player's arrival uses
      // (SPEC-0005) — a fleet entering from a linked neighbour leaves
      // hyperspace this far out on the neighbour's side, not as a stationary
      // pop-in.
      entryDistance: this.system
        ? HYPERSPACE_EXIT_DISTANCE +
          extraHyperArrivalDistance(this.system, this.scene?.habitable ?? 0)
        : HYPERSPACE_EXIT_DISTANCE,
      starPoint: hoverObject ? { x: hoverObject.x, y: hoverObject.y } : null,
      tick: this.trafficFleet,
      visuals: this.trafficVisuals,
      rand: Math.random,
      player: { x: this.state.x, y: this.state.y, facing: stepsToDegrees(this.state.facing) },
      // The harvest context (wave 2, item 3): the live flotsam boxes, the
      // unit tonnage and the same pickup bound the player's pass uses.
      harvest: {
        flotsam: this.flotsamItems,
        unitSizeOf: (outfit) => this.harvestUnitSize(outfit),
        pickupRadius: flotsamPickupRadius(SHIP_RADIUS, FLOTSAM_BOX_RADIUS),
      },
      // The mining gates' view knowledge (AI.cpp:1067-1073): IsArmed — the
      // hull's default outfits carry a weapon (the same mount resolution
      // ensureTrafficCombat runs) — and the !target gate: the ship's combat
      // AI holds an enemy target (the state the previous step's
      // stepTrafficCombat wrote; the one-step lag is the frame order's).
      miningView: {
        armed: (ship) => {
          const model = this.trafficFleet?.catalog.get(ship.name);
          if (!model || !this.weaponInfos) return false;
          const installed = model.outfits.map((o) => ({ name: o.name, count: o.count }));
          return createWeaponMounts(this.weaponInfos, installed).length > 0;
        },
        engaged: (ship) => this.trafficAI.get(ship)?.targetId != null,
        // The !shouldFlee gate (AI.cpp:1066, wave 4A): the ship's raw
        // ShouldFlee reads (AI.cpp:350-370) — the health from its combat
        // adapter, the getaway hold arm, the parent gate. An unarmed ship
        // carries no combat adapter: its health reads full (it never holds a
        // combat target, and the flee block needs one anyway).
        shouldFlee: (ship) => {
          const entry = this.trafficCombat.get(ship);
          const health = entry
            ? healthFraction(
              entry.combat.hull,
              entry.combat.maxHull,
              entry.combat.shields,
              entry.combat.maxShields,
              ship.minimumHull,
            )
            : 1;
          return shouldFlee({
            personality: this.shipPersonality(ship),
            healthFraction: health,
            holdFree: trafficHoldFree(ship.hold),
            hasParent: ship.follow != null,
          });
        },
      },
    };
    const t0 = this.perfTiming ? performance.now() : 0;
    stepTraffic(this.traffic, ctx);
    this.drainTrafficVisuals();
    const t1 = this.perfTiming ? performance.now() : 0;
    // The flotsam drifts after the ships moved and before the collision pass
    // (Engine.cpp:1849-1853), and the collection pass runs after the
    // collisions (Engine.cpp:1912-1914).
    this.stepFlotsamDrift();
    // The depletion fragments drift on the same step (SPEC-0030
    // REQ-0030.2 — cosmetic; no collision pass reads them).
    this.stepDebris();
    // The weapons step rides the same engine step (the reference fires, moves
    // projectiles and resolves collisions in Engine::Advance).
    this.stepWeapons();
    this.collectFlotsam();
    // Mission timers step once per engine step, after the weapons — the
    // reference's frame order (MainPanel::Step: engine.Step() then
    // player.StepMissionTimers, MainPanel.cpp:127-130), so the peaceful
    // requirement reads this step's firing.
    this.stepMissionTimers(input);
    if (this.perfTiming) {
      const t2 = performance.now();
      this.perfSimMs += t1 - t0;
      this.perfWeaponMs += t2 - t1;
      this.perfSteps += 1;
    }
  }

  // One frame of mission timers — the reference's PlayerInfo::StepMissionTimers
  // (PlayerInfo.cpp:4989-4993): once per UI frame while the flight panel is
  // the active one and the engine unpaused (MainPanel.cpp:129-130 — isActive
  // is "this is the top panel", :120), stepping the active (accepted)
  // missions only. The reference's per-timer skips (MissionTimer.cpp:
  // 283-292) map onto this view's states:
  //   - no flagship (:286-288): the flight view always has one — guarded.
  //   - Zoom() != 1 / IsHyperspacing (:289-292): the reference's ship zoom
  //     reads the landing/takeoff phase (Ship::SetPlanet sets zoom = !planet,
  //     Ship.cpp:1831-1835). In this build that phase is the landing
  //     sequence, and advanceOneStep returns early through it and through
  //     hyperspace — this hook only runs on the normal flight path (the
  //     guard below is defensive). The camera zoom ladder (zoomIndex) is
  //     NOT part of the reference's check: the reference's camera zoom is
  //     engine-level (Engine.cpp:517-545) and never touches Ship::Zoom().
  //   - the star map overlay stands in for "not the top panel": the loop
  //     keeps flying the world while the map is open (the reference's
  //     engine.Step(false) keeps running) but the timers do not step.
  private stepMissionTimers(input: FlightInput): void {
    if (this.mapOpen || this.hyperspace || this.landing) return;
    // The reference's timer step runs only while the flight panel is the top
    // one (MainPanel.cpp:120, :129-130 — isActive): a fired action's panel
    // pops over the flight view and takes the keyboard, so the timers wait
    // for it to close. The engine keeps simulating underneath (the reference's
    // space view keeps stepping) — only the timer step pauses.
    if (this.timerOverlay) return;
    if (!this.player.flagship()) return;
    // The movement flags: the reference's isThrusting / isReversing /
    // isSteering (Ship.cpp:5563, 5584-5585 — raised from this step's
    // movement commands, cleared every step by StepFlags, Ship.cpp:
    // 4781-4787, so they describe the current step). thrustCommand =
    // FORWARD − BACK (Ship.cpp:5573); reversing counts only with the
    // reverse-thrust capability the reference checks (:5585).
    const thrustCommand = (input.thrust ? 1 : 0) - (input.reverse ? 1 : 0);
    const reverseThrust = this.physics?.reverseThrust ?? 0;
    const ctx: TimerActivationContext = {
      systemName: this.system?.name ?? null,
      thrusting: thrustCommand > 0,
      steering: input.turn !== 0,
      reversing: thrustCommand < 0 && reverseThrust > 0,
      // Ship::Velocity().LengthSquared() (MissionTimer.cpp:348), after this
      // step's movement — the reference steps the timers after Engine::Step.
      velocitySquared: this.state.vx * this.state.vx + this.state.vy * this.state.vy,
      nonSpecialWeaponFired: this.nonSpecialWeaponFired,
    };
    const fires = this.player.stepMissionTimers(ctx);
    for (const fire of fires) this.queueTimerFire(fire);
  }

  // A fired timer action: queue it and show the next displayable one. The
  // fire's GameAction half has already run (PlayerInfo.stepMissionTimers
  // applied it through the player — the reference's action.Do,
  // MissionAction.cpp:356); the display is the panel push that precedes it
  // (:319-354), hosted here over the flight view.
  private queueTimerFire(fire: TimerMissionFire): void {
    this.timerFireQueue.push(fire);
    this.showNextTimerFire();
  }

  // One fired on-trigger NPC action (the reference's NPC::DoActions →
  // NPCAction::Do → MissionAction::Do → GameAction::Do, NPC.cpp:793,
  // NPCAction.cpp:82-90, MissionAction.cpp:316-357): the action's half runs
  // through the player's mission-action applier — payment, logs, condition
  // assignments, marks, the fail forms — the same applier the lifecycle
  // triggers use; the panel push that precedes it in the reference
  // (MissionAction.cpp:319-354) queues like a timer fire.
  private runNpcAction(mission: Mission, action: GameAction): void {
    this.player.applyMissionAction(mission, action);
    this.timerFireQueue.push({ mission, action });
    this.showNextTimerFire();
  }

  private showNextTimerFire(): void {
    if (this.timerOverlay || this.destroyed) return;
    const fire = this.timerFireQueue.shift();
    if (!fire) return;
    const display = this.resolveFireDisplay(fire);
    if (this.destroyed) return;
    if (!display) {
      // The action carries no displayable content — the next fire's turn
      // (the reference pushes no panel for it either).
      this.showNextTimerFire();
      return;
    }
    const dismiss = (): void => this.closeTimerOverlay();
    this.audio.play('normal');
    if (display.kind === 'conversation') {
      this.timerOverlay = new ConversationScreen(this.audio, this.player, {
        mode: 'mission',
        mission: display.mission,
        conversationNode: display.node,
        substitutions: display.substitutions,
        phrases: display.phrases,
        title: display.title,
        onDone: dismiss,
      });
    } else {
      this.timerOverlay = new DialogScreen({
        title: display.title,
        text: display.text,
        onOk: dismiss,
      });
    }
    this.element.appendChild(this.timerOverlay.element);
    this.timerOverlay.mount();
    playEnter(this.timerOverlay.element);
  }

  // Resolve a queued fire's display content. A timer fire goes through the
  // app's resolver (absent: the fire's half ran, only the display is
  // skipped). An NPC on-trigger fire resolves over the same MissionText
  // layer with the view's loaded phrase registry — the pool's file-level
  // replacements are not here, so a conversation degrades to the mission's
  // own substitutions (ConversationScreen's empty-map default).
  private resolveFireDisplay(fire: QueuedMissionFire): TimerFireDisplay | null {
    if ('trigger' in fire)
      return this.resolveTimerFire ? this.resolveTimerFire(fire) : null;
    const flag = this.player.flagship();
    const phrases = this.trafficFleet?.phrases ?? null;
    const display = resolveTimerFireDisplay(fire.action, fire.mission, {
      firstName: this.player.firstName,
      lastName: this.player.lastName,
      phrases,
      flagship: flag ? { givenName: flag.givenName, modelName: flag.model.name } : null,
      onWarn: (m) => console.warn(m),
    });
    if (display && display.kind === 'conversation') display.phrases = phrases;
    return display;
  }

  private closeTimerOverlay(): void {
    if (!this.timerOverlay) return;
    this.timerOverlay.unmount();
    this.timerOverlay.element.remove();
    this.timerOverlay = null;
    // The queued fires of the same step show next (the reference's panel
    // stack pops one at a time).
    this.showNextTimerFire();
  }

  // --- the hyperspace sequence (DoHyperspaceLogic) --------------------------

  private beginJump(): void {
    if (!this.physics || !this.warpTarget) return;
    this.hyperspace = {
      phase: 'entering',
      count: 0,
      exitV: hyperspaceExitVelocity(this.physics),
      interludeSteps: 0,
      interludeElapsed: 0,
      interludeEaseElapsed: 0,
    };
    this.autopilot = null;
    // The handover ends any active ship order (REQ-0018.8's target-lost arm
    // would end it on arrival; the jump ends it now).
    this.order = null;
    // Hyperspace advances time (REQ-0030.8): the rocks' mined state resets.
    this.rockMineStates.clear();
    // The warp-state report (issue #30 / SPEC-0026 REQ-0026.7): the app's save
    // gate reads it — a save attempted in warp is refused with a clear message.
    this.onWarpStateChange?.(true);
    // The departure charge does NOT sound here (SPEC-0033 REQ-0033.5 — the
    // owner: "a bit earlier, like loading the warp"): it sounded at the
    // first step of the engagement, in the autopilot's jump branch.
    // The flagship plays no arrival sound — the reference's "hyperdrive in"
    // is for other ships entering the player's system.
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
      // angle.Unit() — the table lookup at the quantized facing
      // (Ship.cpp DoHyperspaceLogic: velocity += HYPER_A * angle.Unit()).
      const travel = facingUnit(this.state.facing);
      this.state.vx += HYPERSPACE_ACCEL * travel.x;
      this.state.vy += HYPERSPACE_ACCEL * travel.y;
      this.state.speed = speedOf(this.state);
      this.state.x += this.state.vx;
      this.state.y += this.state.vy;
      if (this.hyperspace.count >= HYPERSPACE_ENTRY_STEPS) {
        // The interlude (issue #30 / SPEC-0026 REQ-0026.1 — the port's
        // deviation): instead of the system switch right here, the break
        // opens — the 5-second countdown runs and the warp effect loops.
        // The switch waits for the interlude to expire (finishWarpInterlude).
        this.hyperspace.phase = 'interlude';
        this.hyperspace.interludeSteps = WARP_INTERLUDE_STEPS;
        this.hyperspace.interludeElapsed = 0;
        this.showWarpInterlude();
      }
      return;
    }
    if (this.hyperspace.phase === 'interlude') {
      // The break (REQ-0026.1/.2): the ship coasts at the speed the entry
      // frames reached — the streaks keep streaming at full percentage —
      // while the countdown steps down and the pulse waves the stars. The
      // Linger gesture (Space / click) restarts the countdown (lingerWarp);
      // expiry runs the system switch as before (REQ-0026.3).
      this.hyperspace.interludeSteps -= 1;
      this.hyperspace.interludeElapsed += 1;
      // The elongation ease's clock (SPEC-0033): counts up with the break;
      // Linger does not reset it (lingerWarp), so the ease runs once per
      // interlude and the ship's elongation holds through a Linger.
      this.hyperspace.interludeEaseElapsed += 1;
      this.state.x += this.state.vx;
      this.state.y += this.state.vy;
      if (this.hyperspace.interludeSteps <= 0) {
        this.hyperspace.interludeSteps = 0;
        this.finishWarpInterlude();
      }
      return;
    }
    // The exit frames: the velocity decelerates along the facing (HYPER_A per
    // step) until it is at or below the exit velocity, then it is set to the
    // exit velocity along the facing. The percentage counts down with it.
    this.hyperspace.count = Math.max(0, this.hyperspace.count - 1);
    const facing = facingUnit(this.state.facing);
    this.state.vx -= HYPERSPACE_ACCEL * facing.x;
    this.state.vy -= HYPERSPACE_ACCEL * facing.y;
    this.state.speed = speedOf(this.state);
    const alongFacing = this.state.vx * facing.x + this.state.vy * facing.y;
    if (alongFacing <= this.hyperspace.exitV) {
      this.state.vx = facing.x * this.hyperspace.exitV;
      this.state.vy = facing.y * this.hyperspace.exitV;
      this.state.speed = this.hyperspace.exitV;
      this.hyperspace = null;
      // The warp is over (REQ-0026.7): the app's save gate reads the flag
      // again — saves are refused only while the ship is in warp.
      this.onWarpStateChange?.(false);
    }
    this.state.x += this.state.vx;
    this.state.y += this.state.vy;
  }

  // The interlude's expiry (REQ-0026.3): the system switch the entry phase
  // used to run straight into — the same onWarp handover, carrying the speed
  // the ship reached (the interlude coasts, it does not change the speed).
  // The warp carries across the handover: the app's warp flag stays set until
  // the arrival screen's exit completes (onWarpStateChange).
  private finishWarpInterlude(): void {
    const target = this.warpTarget!;
    const speed = this.state.speed;
    // The onWarp handover carries facing in degrees (the screen
    // boundary); the arrival side converts back to angle steps.
    const shipFacing = stepsToDegrees(this.state.facing);
    this.hideWarpInterlude();
    // Clear the phase first: the handover replaces this screen (and
    // unmounts it), and no further step may run the jump again.
    this.hyperspace = null;
    // The system switch is the caller's: it advances the date and builds
    // the destination's flight view with the arrival parameters.
    this.onWarp(target.system, target.planetName, shipFacing, speed);
  }

  // --- the landing sequence (DoLandingLogic) ---------------------------------

  // The Eden wormhole's approach trigger (SPEC-0046 REQ-0046.5): the
  // reference travels a wormhole by landing on it (Ship.cpp:5428-5432); this
  // port's wormhole carries no planet spec, so it never enters the landable
  // list, and travel fires when the flagship comes within the wormhole
  // object's radius — the approach half of the same gesture. The placements
  // stand at their entry-date positions mid-flight (SystemScene's comment on
  // the reference's SetDate), so the placement's own coordinates are the
  // trigger point.
  private stepWormholeEntry(): void {
    if (this.wormholeTriggered || !this.onWormhole || !this.scene) return;
    for (const placement of this.scene.planets) {
      if (!placement.planet.wormhole) continue;
      const radius = this.planetRadius(placement.planet);
      if (Math.hypot(this.state.x - placement.x, this.state.y - placement.y) <= radius) {
        this.wormholeTriggered = true;
        this.onWormhole(
          placement.planet,
          stepsToDegrees(this.state.facing),
          this.state.speed,
        );
        return;
      }
    }
  }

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
    // The handover ends any active ship order (as beginJump does).
    this.order = null;
    // Landing advances time (REQ-0030.8): the rocks' mined state resets —
    // they are fresh rock again on departure.
    this.rockMineStates.clear();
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
    // The pointer gestures fold into the axes: an activated hold turns the
    // ship toward the held point (a held keyboard turn key wins when both are
    // set), and — touch only — a second finger drives the ship along its
    // facing (the owner's two-finger gesture). A hold never thrusts on its
    // own (defect 3): thrust stays W/Up.
    let turn = this.input.turn;
    const steer = this.steerPoint();
    if (steer && turn === 0) turn = this.touchTurnValue();
    // The thrust hold (SPEC-0032 REQ-0032.1): the Thrust button rides the
    // thrust key's semantics everywhere the key is read below — the axes,
    // the smart-stop gate and the manual-cancel read. Named apart from the
    // thrustHeld held-frame field (:1349) the flames read — no overlap, but
    // the shadow read as one (review finding 1).
    const thrustKeyHeld = this.input.thrust || this.touchButtonThrust;
    let thrust = thrustKeyHeld || this.touchThrust;
    let reverse = this.input.reverse;
    let stop = this.input.stop;
    // The held reverse key's smart deceleration (defect 2 — FlightSim.
    // reverseKeyCommand): while S/Down is held and the ship moves, the
    // reference's AI::Stop orientation runs instead of blind reverse thrust —
    // the fastest stopping path, the reverse thrusters included when they are
    // quicker. Once stopped the key latches into pure reverse thrust (backing
    // up) until it is released or a thrust key joins. Shift+S (the STOP
    // order) keeps its own behavior below.
    if (!reverse || thrustKeyHeld) this.reverseSmartStopped = false;
    if (reverse && !thrustKeyHeld) {
      const result = reverseKeyCommand(this.state, this.physics!, this.reverseSmartStopped);
      this.reverseSmartStopped = result.smartStopped;
      if (result.smartStopped) {
        // Backing up: the key's reverse rides the player's turn/thrust axes.
        reverse = true;
      } else {
        // The AI::Stop orientation owns the step's axes.
        thrust = result.input.thrust;
        reverse = result.input.reverse;
        stop = result.input.stop;
        turn = result.input.turn;
      }
    }
    const keyboard: FlightInput = { thrust, reverse, stop, turn };
    // Any manual maneuver key or gesture cancels the autopilot (the
    // reference's ShouldCancelAutopilot). The target stays selected — only
    // the autopilot disengages. Read from the RAW inputs, not the substituted
    // command: an AI::Stop step mid-turn can command nothing on some axes
    // while the reverse key is still held.
    const manual = thrustKeyHeld || this.input.reverse || this.input.turn !== 0
      || steer !== null || this.touchThrust;
    if (manual) {
      this.autopilot = null;
      // REQ-0018.8: the ship order's cancel rides the autopilot's rule — the
      // same raw-input read; the target stays selected.
      this.cancelShipOrder();
      // A disabled ship cannot act (CannotAct, Ship.cpp:2973-2981 — issue
      // #33 / SPEC-0023): the manual command is suppressed; the cancels
      // above still ride (the target stays selected). An unmanned ship
      // suppresses it the same way (SPEC-0030 REQ-0030.7).
      return (this.playerDisabled || this.boardUnmanned) ? { ...NO_INPUT } : keyboard;
    }
    // A disabled ship commands nothing — no order, no autopilot: it drifts
    // (REQ-0023.2/.3, Ship.cpp:2973-2981; the jump/landing initiation gate
    // Ship.cpp:5486-5491 rides the suppressed autopilot). The autopilot/order
    // states stand; the manual input above still cancels them. An unmanned
    // ship commands nothing the same way (SPEC-0030 REQ-0030.7).
    if (this.playerDisabled || this.boardUnmanned) return { ...NO_INPUT };
    // The active ship order's movement (REQ-0018.2/.3/.5) — orders and
    // autopilots are mutually exclusive (REQ-0018.10), so the order branch
    // runs before the autopilot's.
    if (this.order) return this.orderInput();
    // The Approach autopilot (SPEC-0027 / REQ-0027.8): close on the lock
    // without the chase bound, then hold station inside the firing reach.
    if (this.autopilot === 'approach') return this.approachAutopilotInput();
    // The boarding approach (SPEC-0030 REQ-0030.4): the same trajectory
    // match with the board band as the hold; arrival opens the panel.
    if (this.autopilot === 'board') return this.boardApproachInput();
    // The fire assist (SPEC-0027 / REQ-0027.3): fire held with a lock and
    // nothing else owning the movement — no order (above), no autopilot
    // (the branches below), no manual input (returned above) — the assist
    // keeps the lock inside the firing reach. It yields per step: the manual
    // rule above has already returned for any input this step. The gates
    // mirror the fire command's (stepWeapons): game over, the map and a
    // fired action's panel — a held fire key's auto-repeat can re-arm
    // firingHeld after the ship is destroyed, and the assist must not fly
    // the wreck.
    if (!this.autopilot && this.firingHeld && !this.gameOver
      && !this.mapOpen && !this.timerOverlay) {
      const assist = this.targetLockAssist();
      if (assist) return assist;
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
        // The takeoff grace gates the autopilot too (engageLand's gate): over
        // the departure planet before clearing its radius, the landing does
        // not engage.
        if (this.takeoffGraceActive(target)) {
          this.autopilot = null;
          this.takeoffGraceMessage(target);
          return { ...NO_INPUT };
        }
        this.beginLanding();
        return { ...NO_INPUT };
      }
      return flyTo(this.state, this.physics!, pos.x, pos.y, radius, 1.0).input;
    }
    if (this.autopilot === 'jump' && this.warpTarget) {
      const ctx = this.jumpContext(this.warpTarget.system.pos);
      const readiness = isReadyToJump(ctx);
      // The departure charge (SPEC-0033 REQ-0033.5 — the owner: "a bit
      // earlier, like loading the warp"): it sounds at the first step of the
      // engagement — the maneuver step when the ship must maneuver, the jump
      // step when it was ready on engagement — once per engagement (the
      // latch; setWarpTarget re-arms it). The reference sounds it at the
      // ramp's start (Engine.cpp:1801-1820); this moves it earlier by
      // request.
      if (jumpChargeCue(readiness.ready, this.jumpChargePlayed)) {
        this.jumpChargePlayed = true;
        this.audio.play('hyperdrive');
      }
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
  // Over the planet the descent carries CanLand's semantics (the owner-
  // reported "ships taking off instantly land", defect 1): the takeoff grace
  // and the speed < 1 u/step gate (Ship.cpp:2947-2963) — the click-again /
  // double-click / L flows all run through here, and the old flow landed at
  // any speed while over the radius.
  private engageLand(): void {
    if (!this.physics || this.landing || this.hyperspace) return;
    if (this.boardUnmanned) {
      this.unmannedHint();
      return;
    }
    // REQ-0018.10: the command slot is one — issuing LAND cancels an active
    // ship order (the reference's autopilot-cancel rule, AI.cpp:64-77).
    this.cancelShipOrder();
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
    const target = this.targetPlanet;
    const pos = this.planetSystemPosition(target.planet);
    const radius = this.planetRadius(target.planet);
    const dist = Math.hypot(this.state.x - pos.x, this.state.y - pos.y);
    if (dist <= radius && this.takeoffGraceActive(target)) {
      // Over the departure planet before clearing its radius: the takeoff
      // grace blocks the landing (the reference gates it on the takeoff zoom
      // window — see takeoffGraceActive).
      this.takeoffGraceMessage(target);
      return;
    }
    this.audio.play('soft');
    if (dist <= radius) {
      if (this.state.speed < 1) {
        // Slow enough (CanLand): the descent brakes and eases in.
        this.beginLanding();
        return;
      }
      // Over the planet but too fast: the landing autopilot bleeds the speed
      // (flyTo) and lands the moment CanLand holds.
      this.setStatusMessage('Too fast to land — slowing over the planet.');
      this.autopilot = 'land';
      return;
    }
    this.autopilot = 'land';
  }

  // The takeoff grace — a deliberate deviation from the reference, per the
  // owner's report ("ships taking off instantly land"). The reference gates
  // every action during takeoff on the ship's zoom: Place sets zoom = 0 for a
  // departing ship (Ship.cpp:1758-1761) and CannotAct refuses actions while
  // zoom != 1 (Ship.cpp:2968-2975), so a just-launched ship cannot order
  // itself landed. This build has no takeoff zoom phase; the owner's
  // expectation is the stand-in: the departure planet cannot be landed on
  // until the ship has left its radius.
  private takeoffGraceActive(planet: LandableTarget): boolean {
    if (!this.launchedFromPlanet || !this.spawnPlanet) return false;
    if (planet.planet !== this.spawnPlanet.planet) return false;
    return !this.clearedSpawnRadius;
  }

  private takeoffGraceMessage(planet: LandableTarget): void {
    const name = planet.planet.name ?? 'the planet';
    this.setStatusMessage(`Takeoff: fly clear of ${name} before landing there.`);
    this.audio.play('failure');
  }

  // The grace lifts the moment the ship is outside the departure planet's
  // radius — and stays lifted for the visit.
  private trackTakeoffGrace(): void {
    if (this.clearedSpawnRadius || !this.launchedFromPlanet || !this.spawnPlanet) return;
    const pos = this.planetSystemPosition(this.spawnPlanet.planet);
    const radius = this.planetRadius(this.spawnPlanet.planet);
    const dist = Math.hypot(this.state.x - pos.x, this.state.y - pos.y);
    if (dist > radius) this.clearedSpawnRadius = true;
  }

  // The JUMP command: with a target, engage the jump autopilot (the
  // reference's PrepareForHyperspace + IsReadyToJump); without one, open the
  // destination picker. Failures post the reference's messages (AI.cpp:5081-5099)
  // with the FAILURE sound.
  private engageJump(): void {
    if (!this.physics || this.hyperspace) return;
    if (this.boardUnmanned) {
      this.unmannedHint();
      return;
    }
    // REQ-0018.10: issuing JUMP cancels an active ship order.
    this.cancelShipOrder();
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
      // Engaging the jump leaves the rock — the panel's job ends with it
      // (SPEC-0030 REQ-0030.11).
      this.closeAsteroidPanel();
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
    // REQ-0018.10: issuing STOP cancels an active ship order.
    this.cancelShipOrder();
    this.autopilot = 'stop';
  }

  // --- ship orders (issue #26 / SPEC-0018) ------------------------------------

  // The AI command buttons' engage gates (REQ-0018.1/.4): the ship must be
  // flyable (not landing, not in hyperspace, not destroyed) and a living ship
  // targeted; Board additionally carries the reference's CanBoard gate — the
  // target disabled (the stranded arm has no model: no fuel/energy model
  // here, SPEC-0018's Deviations). A refusal posts the status message with
  // the FAILURE sound, the way the other command failures do.
  //
  // The reference never auto-flies the player's ship in combat (issue #26's
  // premise — the owner: "make my current ship behave like an AI"); the
  // pursuit reuses the traffic attack AI's steering (src/game/TrafficCombat.ts)
  // and the reference's FIGHT order's finish-off semantics for a disabled
  // target (AI.cpp:608-612). Boarding follows the reference's board order
  // (AI.cpp:2054's MoveTo + Command::BOARD) and its docking maneuver
  // (Ship.cpp:5662-5700); the enemy boarding outcome is stubbed at initiation
  // — boarding combat and issue #31's parley are not modeled (SPEC-0018's
  // Deviations).
  private engageShipOrder(kind: ShipOrderKind): void {
    if (!this.physics || this.landing || this.hyperspace || this.gameOver) return;
    // SPEC-0030 REQ-0030.7: an unmanned ship (the captain-only crafting
    // job) issues no order — the refusal waits for the job's end or cancel.
    if (this.boardUnmanned) {
      this.unmannedHint();
      return;
    }
    const target = this.targetShip;
    if (!target || target.dead) {
      this.setStatusMessage(`Target a ship first (${statusKey('target')}), then issue the order.`);
      this.audio.play('failure');
      return;
    }
    if (kind === 'board' && !canBoardTarget(target)) {
      this.setStatusMessage(`${target.givenName} cannot be boarded — it is not disabled.`);
      this.audio.play('failure');
      return;
    }
    this.audio.play('soft');
    // One command slot (REQ-0018.10): the order cancels any active autopilot,
    // as the reference's BOARD/maneuver commands cancel the autopilot actions
    // (AI.cpp:64-77).
    this.autopilot = null;
    this.lastOrderOutcome = null;
    this.order = { kind, phase: initialOrderPhase(kind, target), target };
    const message = kind === 'destroy' ? `Destroying ${target.givenName}.`
      : kind === 'incapacitate' ? `Incapacitating ${target.givenName}.`
        : `Boarding ${target.givenName}.`;
    this.setStatusMessage(message);
    this.refreshOrdersHud();
  }

  // The order's cancel (REQ-0018.8): manual maneuver input ends the order —
  // the reference's ShouldCancelAutopilot rule, the same raw-input read; the
  // target stays selected. The autopilot engagements cancel it too
  // (REQ-0018.10). Silent, as the reference's cancels are.
  private cancelShipOrder(): void {
    if (!this.order) return;
    this.lastOrderOutcome = {
      kind: this.order.kind,
      targetName: this.order.target.givenName,
      detail: 'cancelled',
    };
    this.order = null;
  }

  // One step of the active order's movement (REQ-0018.2/.3/.5). The automatic
  // fire rides stepWeapons (orderAutoFireReady); the manual cancel rides
  // commandInput's raw-input rule.
  private orderInput(): FlightInput {
    const order = this.order;
    if (!order || !this.physics) return { ...NO_INPUT };
    const target = order.target;
    // The target lost — destroyed or left the system (REQ-0018.8): the order
    // ends. The destroyed detail reads the combat adapter's hull (the
    // destruction condition); a ship that jumped out or settled carries none.
    if (target.dead || !this.traffic.includes(target)) {
      const hull = this.trafficCombat.get(target)?.combat.hull;
      this.lastOrderOutcome = {
        kind: order.kind,
        targetName: target.givenName,
        detail: hull !== undefined && hull < 0 ? 'destroyed' : 'lost',
      };
      this.order = null;
      return { ...NO_INPUT };
    }
    if (order.kind === 'destroy') {
      // Pursue and fire until destroyed (REQ-0018.2) — the finish-off arm: a
      // disabled target is still fired on (AI.cpp:608-612).
      const reach = this.playerWeaponReach();
      return attackOrderStep(this.state, this.physics, target, reach.projectileSpeed).input;
    }
    if (order.kind === 'incapacitate') {
      if (order.phase === 'attack' && target.disabled) {
        // The disable crossed (REQ-0018.3): cease fire, stop and hold.
        order.phase = 'hold';
        this.setStatusMessage(`${target.givenName} disabled — holding.`);
      }
      if (order.phase === 'hold') {
        // The hold: the reference's Stop order runs until stopped, then the
        // ship holds where it is (no commands; the order stays active for the
        // status readout until it is cancelled).
        const result = stopCommand(this.state, this.physics);
        return result.done ? { ...NO_INPUT } : result.input;
      }
      const reach = this.playerWeaponReach();
      return attackOrderStep(this.state, this.physics, target, reach.projectileSpeed).input;
    }
    // Board: the approach leg, then the docking maneuver.
    const gate = boardGate(this.state, target.state);
    if (!gate.closed) {
      order.phase = 'close';
      // The approach — the reference's MoveTo (40, 0.8) toward the target
      // (AI.cpp:2054), stationary-point reduced (a boardable target is
      // disabled, and a disabled ship drifts to a stop — ShipOrders' header).
      return flyTo(
        this.state,
        this.physics,
        target.state.x,
        target.state.y,
        BOARD_APPROACH_RADIUS,
        BOARD_APPROACH_SLOW,
      ).input;
    }
    order.phase = 'lock';
    // The docking maneuver (Ship.cpp:5666-5698) replaces the step's thrust:
    // the nudge moves the ship, and stepFlight integrates the matched
    // velocity around it (the reference's DoMovement).
    const dock = boardDockStep(this.state, target.state, this.physics.turnRate);
    if (dock.initiated) this.initiateBoarding(target);
    return { ...NO_INPUT };
  }

  // The boarding initiation (REQ-0018.6/.7, REQ-0020.1) — Ship::Board's two
  // arms (Ship.cpp:2415-2507): the friendly arm repairs the target (the hull
  // raised to min(max(hull, minimumHull × 1.5), maxHull) and the disabled
  // flag cleared; the fuel/energy transfer has no model — no fuel/energy
  // model here, SPEC-0018's Deviations); the enemy arm ends the order at
  // initiation, reports the boarding, and opens the parley (issue #31 /
  // SPEC-0020 — the reference's own enemy outcome is the siphon/plunder and
  // the combat outside Ship::Board, which this build does not model).
  private initiateBoarding(target: TrafficShip): void {
    const politics = this.trafficFleet?.politics ?? null;
    const enemy = politics ? politics.isEnemy(PLAYER_GOVERNMENT, target.government) : false;
    this.order = null;
    if (!enemy) {
      const entry = this.trafficCombatant(target);
      if (entry) {
        const repair = repairFriendlyTarget({
          hull: entry.combat.hull,
          maxHull: entry.combat.maxHull,
          minimumHull: target.minimumHull,
          disabled: target.disabled,
        });
        entry.combat.hull = repair.hull;
      }
      target.disabled = false;
      this.lastOrderOutcome = {
        kind: 'board',
        targetName: target.givenName,
        detail: 'repaired',
      };
      // The reference posts no message for the hull repair itself (its
      // friendly-arm messages cover the fuel/energy transfers); this line is
      // the milestone's feedback, like "<name> destroyed."
      this.setStatusMessage(`${target.givenName} repaired.`);
    } else {
      this.lastOrderOutcome = {
        kind: 'board',
        targetName: target.givenName,
        detail: 'boarded',
      };
      this.setStatusMessage(`${target.givenName} boarded.`);
      // The parley opens over the flight view (REQ-0020.1) — the order has
      // ended; the surface carries the demand from here.
      this.openParley(target);
    }
    this.audio.play('normal');
  }

  // --- the boarding parley (issue #31 / SPEC-0020) --------------------------

  // The parley's opening (REQ-0020.1-2): the enemy board's initiation opens
  // the surface over the flight view — paused (the tick gate, the ships-menu
  // pattern) — with the target's situation (disabled; whether allies of its
  // government are alive and well in the system) and the demand action. One
  // parley at a time: a second initiation while the surface is open reads
  // nothing (the order has ended; the surface is the top one).
  private openParley(target: TrafficShip): void {
    if (this.parley) return;
    // The parley is the top surface: the star map closes under it (the
    // review's stacking edge — the map overlay's z-30 sits above the
    // scrim's z-25, and a board order completing while the map is open
    // would open the parley beneath the map). One surface on screen;
    // the map reopens with one keypress once the parley resolves.
    if (this.mapOpen) this.closeMap();
    const politics = this.trafficFleet?.politics ?? null;
    this.parley = {
      target,
      governmentName: politics?.displayName(target.government) ?? target.government,
      // The ally scan reads the system's other traffic (REQ-0020.3).
      alliesPresent: alliesPresent(
        { government: target.government },
        this.traffic.filter((ship) => ship !== target),
        politics,
      ),
      resolved: null,
      demand: null,
    };
    // The reference's rule at boarding: stop targeting the boarded ship,
    // "so you will not board it again right away" (Ship.cpp:2503-2505) —
    // the tribute cannot be farmed by re-clicking Board. Re-targeting and
    // boarding again stays possible (the reference's rule covers the
    // immediate re-click only; recorded for the owner, SPEC-0020).
    this.applyShipTarget(null, '');
    this.buildParleyElement();
  }

  // The surface's DOM (REQ-0020.2): a full-view scrim with the panel — the
  // map overlay's shape — taking the clicks and the keyboard from the flight
  // view underneath.
  private buildParleyElement(): void {
    const parley = this.parley;
    if (!parley) return;
    const scrim = document.createElement('div');
    scrim.className = 'flight-parley';
    const panel = document.createElement('div');
    panel.className = 'flight-parley-panel';
    const title = document.createElement('div');
    title.className = 'flight-parley-title';
    title.textContent = `Parley — ${parley.target.givenName}`;
    const situation = document.createElement('div');
    situation.className = 'flight-parley-situation';
    situation.textContent = `${parley.target.givenName} is disabled and adrift.`;
    const allies = document.createElement('div');
    allies.className = 'flight-parley-allies';
    allies.textContent = parley.alliesPresent
      ? `Allies of ${parley.governmentName} are alive and well in the system.`
      : `No allies of ${parley.governmentName} are alive and well in the system.`;
    const outcome = document.createElement('div');
    outcome.className = 'flight-parley-outcome';
    this.parleyOutcome = outcome;
    const actions = document.createElement('div');
    actions.className = 'flight-parley-actions';
    const demand = document.createElement('button');
    demand.type = 'button';
    demand.className = 'flight-button flight-parley-demand';
    demand.textContent = 'Demand tribute';
    demand.title = 'Demand tribute in exchange for leaving them alone.';
    demand.addEventListener('click', () => this.demandTribute());
    this.parleyDemandButton = demand;
    const leave = document.createElement('button');
    leave.type = 'button';
    leave.className = 'flight-button';
    leave.textContent = 'Leave them alone';
    leave.addEventListener('click', () => this.closeParley());
    actions.append(demand, leave);
    panel.append(title, situation, allies, outcome, actions);
    scrim.append(panel);
    this.parleyElement = scrim;
    this.element.appendChild(scrim);
  }

  // The demand (REQ-0020.3-8): resolve once — refusal by allies alive and
  // well, else the randomised tribute — and land it on the player. The
  // target is left alone either way (REQ-0020.9): not destroyed, its
  // disabled state unchanged.
  private demandTribute(): void {
    const parley = this.parley;
    if (!parley || parley.resolved) return;
    const target = parley.target;
    const politics = this.trafficFleet?.politics ?? null;
    const resolution = resolveParley({
      alliesPresent: parley.alliesPresent,
      // The traffic hold only ever carries harvested flotsam
      // (src/game/Harvest.ts) — an empty hold is common (REQ-0020.7's
      // fallback).
      holdEmpty: target.hold.cargo.size === 0,
      rand: Math.random,
      cost: target.cost,
      reputation: politics ? politics.reputation(target.government) : 0,
      // The crew arm's count: the hull's required crew — the only crew
      // number this build carries (REQ-0020.8's deviation).
      crewCount: this.trafficFleet?.catalog.get(target.name)?.requiredCrew ?? 0,
    });
    parley.resolved = resolution.resolved;
    parley.demand = resolution.demand;
    let outcome: string;
    if (resolution.resolved === 'refused' || !resolution.demand) {
      outcome = `${target.givenName} refuses — their allies are alive and well. They will not pay.`;
      this.audio.play('failure');
    } else {
      const demand = resolution.demand;
      if (demand.kind === 'credits') {
        // REQ-0020.6: the amount lands on the account.
        this.player.account.credits += demand.amount;
        outcome = `They pay ${demand.amount.toLocaleString('en-US')} credits.`;
      } else if (demand.kind === 'goods') {
        // REQ-0020.7: the hold contents move to the player's hold through
        // the harvested-outfit path, clamped to the free space — what fits
        // moves, the rest stays with the target (the reference's
        // TransferAll, CargoHold.cpp:431-476).
        outcome = this.landGoodsTribute(target);
      } else {
        // REQ-0020.8: the crew arm reports the handover — this build models
        // no crew to receive them (SPEC-0020's Deviations).
        outcome = `They hand over ${demand.crewCount} crew.`;
      }
      this.audio.play('normal');
    }
    if (this.parleyOutcome) this.parleyOutcome.textContent = outcome;
    if (this.parleyDemandButton) this.parleyDemandButton.disabled = true;
    this.setStatusMessage(outcome);
  }

  // The goods arm's landing: move the target's hold contents to the player
  // (what fits), subtract the moved units from the target's hold, and read
  // the outcome line.
  private landGoodsTribute(target: TrafficShip): string {
    const parts: string[] = [];
    let moved = 0;
    for (const [name, count] of [...target.hold.cargo]) {
      const fitted = this.player.addHarvestedOutfit(name, count);
      if (fitted <= 0) continue;
      moved += fitted;
      parts.push(`${fitted} × ${name}`);
      // The reference's victim side: the transferred units leave the hold
      // (CargoHold.cpp:411-428's Remove half).
      const mass = this.player.outfitMassOf?.(name) ?? 0;
      const remaining = count - fitted;
      if (remaining > 0) target.hold.cargo.set(name, remaining);
      else target.hold.cargo.delete(name);
      target.hold.used -= fitted * mass;
    }
    if (moved === 0) {
      return `${target.givenName} offers their goods, but your hold has no room for them.`;
    }
    return `They hand over ${parts.join(', ')}.`;
  }

  // The leave action (REQ-0020.10): close the surface — without a demand
  // the target is left alone and pays nothing.
  private closeParley(): void {
    if (!this.parley) return;
    this.parley = null;
    this.parleyDemandButton = null;
    this.parleyOutcome = null;
    this.parleyElement?.remove();
    this.parleyElement = null;
  }

  // The player's weapon reach for the orders' fire gate — the same reads
  // ensureTrafficCombat runs over the traffic mounts (the longest range, the
  // fastest projectile for the lead estimate).
  private playerWeaponReach(): { maxRange: number; projectileSpeed: number } {
    let maxRange = 0;
    let projectileSpeed = 0;
    for (const mount of this.weaponSystem?.mounts ?? []) {
      maxRange = Math.max(maxRange, mount.spec.range);
      projectileSpeed = Math.max(
        projectileSpeed,
        mount.spec.velocity + mount.spec.randomVelocity / 2,
      );
    }
    return { maxRange, projectileSpeed };
  }

  // The automatic fire gate (REQ-0018.2/.3): the attack orders fire without
  // the fire key — the same facing-based stand-in the traffic combat AI's
  // aimOk runs (TrafficCombat.ts's header): aimed inside the tolerance and
  // the target inside weapon reach. The hold phase and the board order never
  // fire (REQ-0018.3's cease-fire; boarding carries no guns).
  private orderAutoFireReady(): boolean {
    const order = this.order;
    if (!order || !this.physics || !this.weaponSystem) return false;
    if (order.kind !== 'destroy' && order.kind !== 'incapacitate') return false;
    if (order.phase !== 'attack') return false;
    const target = order.target;
    if (target.dead) return false;
    const { maxRange, projectileSpeed } = this.playerWeaponReach();
    if (maxRange <= 0) return false;
    const aim = attackOrderAim(this.state, target, projectileSpeed);
    return orderFireGate(
      stepsToDegrees(this.state.facing),
      aim.aimDeg,
      aim.dist,
      maxRange,
    );
  }

  // --- the target lock (issue #61 / SPEC-0027) --------------------------------

  // The lock view: the selected target — a ship (taking precedence) or an
  // asteroid, per the owner's "this also goes for asteroids" (REQ-0027.1).
  // Null when nothing is selected or the lock is gone — the ship destroyed
  // or left the system, the minable depleted (the gone rules read the
  // traffic state here, with it). An asteroid's velocities are its own: a
  // regular rock carries its drift, a minable carries its per-step orbital
  // velocity (SystemScene's stepScene computes it the way the reference's
  // Minable::Move does), so the lead tracks an orbiting minable instead of
  // chasing its current spot — the owner's "maintain a decent orbit".
  private lockView(): TargetLockView | null {
    const ship = this.targetShip;
    if (ship && !ship.dead && this.traffic.includes(ship)) {
      return {
        kind: 'ship',
        x: ship.state.x,
        y: ship.state.y,
        vx: ship.state.vx,
        vy: ship.state.vy,
        gone: false,
        name: ship.givenName,
      };
    }
    const rock = this.targetAsteroid;
    return this.asteroidLock(rock);
  }

  // The asteroid as a lock view (null when it is gone — a depleted minable
  // has left the field). Shared by lockView and the asteroid marker's
  // in-band mark (SPEC-0027).
  private asteroidLock(rock: AsteroidInstance | null): TargetLockView | null {
    if (!rock || (rock.minable && this.minableStates.get(rock)?.depleted)) return null;
    return {
      kind: 'asteroid',
      x: rock.x,
      y: rock.y,
      vx: rock.vx,
      vy: rock.vy,
      gone: false,
      name: rock.name,
    };
  }

  // The lock's range state for the readout and the indicators (REQ-0027.2,
  // REQ-0027.13).
  private currentLockStatus(): ReturnType<typeof lockStatus> {
    return lockStatus(this.state, this.lockView(), this.playerWeaponReach().maxRange);
  }

  // The fire assist's command for this step, or null when the assist does
  // not apply (REQ-0027.3): no physics, no lock, or no guns aboard (the
  // assist's job is keeping the ship inside its weapons' reach — an unarmed
  // hull's reach reads zero). The manual-input and order/autopilot gates
  // ride commandInput — they return before this is read.
  private targetLockAssist(): FlightInput | null {
    if (!this.physics) return null;
    const lock = this.lockView();
    if (!lock) return null;
    const reach = this.playerWeaponReach();
    if (reach.maxRange <= 0) return null;
    return targetLockAssistInput(
      this.state,
      this.physics,
      lock,
      reach.maxRange,
      reach.projectileSpeed,
    );
  }

  // One step of the Approach autopilot (REQ-0027.8): close on the lock
  // without the chase bound, then hold station inside the firing reach. The
  // lock lost — destroyed or left (REQ-0027.10) — ends the approach with a
  // report.
  private approachAutopilotInput(): FlightInput {
    const lock = this.lockView();
    if (!lock || !this.physics) {
      this.autopilot = null;
      this.setStatusMessage('Approach ended — target lost.');
      return { ...NO_INPUT };
    }
    const reach = this.playerWeaponReach();
    return approachLockInput(
      this.state,
      this.physics,
      lock,
      reach.maxRange,
      reach.projectileSpeed,
    );
  }

  // The Approach action (REQ-0027.8-11) — Space or the touch button. It
  // engages in the autopilot command slot: cancelling any active ship
  // order (the one-command rule, REQ-0018.10) and replacing a stop/land/jump
  // autopilot; any manual maneuver input cancels it (the existing autopilot
  // rule in commandInput). Engaging it again toggles it off.
  // One step of the boarding approach (REQ-0030.4): the same trajectory
  // match as the Approach autopilot — close on the lock, then hold inside
  // the board band — with the panel opening on arrival inside the radius.
  // The rock gone or depleted ends the approach with a report; the manual
  // cancel rides the autopilot rule in commandInput.
  private boardApproachInput(): FlightInput {
    const rock = this.boardApproachRock;
    const index = rock && this.scene ? this.scene.asteroids.indexOf(rock) : -1;
    if (!rock || index < 0 || !this.physics || !this.state
      || (rock.minable && this.minableStates.get(rock)?.depleted === true)) {
      this.autopilot = null;
      this.boardApproachRock = null;
      this.setStatusMessage('The boarded rock is gone.');
      return { ...NO_INPUT };
    }
    const dist = Math.hypot(rock.x - this.state.x, rock.y - this.state.y);
    if (dist <= LAND_HOLD) {
      // Arrival — the ship has landed on the rock: the panel opens, the
      // approach ends, the tether ties the ship from the next step.
      this.autopilot = null;
      this.boardApproachRock = null;
      this.openAsteroidPanel(rock, index);
      return { ...NO_INPUT };
    }
    // The velocity-matching steering (REQ-0030.4, the owner's amended
    // direction): the closing speed reads the distance — fast to intercept
    // from far, gentle to land up close.
    return boardApproachSteer(this.state, this.physics, rock, boardClosingSpeed(dist));
  }

  private toggleApproach(): void {
    if (this.autopilot === 'approach') {
      this.autopilot = null;
      this.setStatusMessage('Approach cancelled.');
      return;
    }
    if (!this.physics || this.landing || this.hyperspace || this.gameOver) return;
    if (this.boardUnmanned) {
      this.unmannedHint();
      return;
    }
    const lock = this.lockView();
    if (!lock) {
      // REQ-0027.11: a hint, nothing engaged. The message, not the status
      // line — the per-frame status readout would overwrite it.
      this.setStatusMessage(`Target a ship (${statusKey('target')}) or click one, then Approach.`);
      return;
    }
    this.cancelShipOrder();
    this.autopilot = 'approach';
    this.setStatusMessage(`Approaching ${lock.name}…`);
  }

  // The target lock's live state — the e2e's assertions read it (the
  // Approach autopilot's engagement, the lock's name and range state).
  debugTargetLock(): {
    approachActive: boolean;
    lockName: string | null;
    rangeState: LockRangeState | null;
    dist: number;
    firingHeld: boolean;
  } {
    const lock = this.lockView();
    const status = this.currentLockStatus();
    return {
      approachActive: this.autopilot === 'approach',
      lockName: lock?.name ?? null,
      rangeState: lock ? status.state : null,
      dist: status.dist,
      firingHeld: this.firingHeld,
    };
  }

  private lastShipTransform = '';
  private lastShipOpacity = '';
  private lastShipWarpGlow: boolean | null = null;

  private refreshShipTransform(): void {
    if (!this.shipsGroup) return;
    const scale = this.landingScale();
    let transform = `translate(${this.state.x}, ${this.state.y}) rotate(${stepsToDegrees(this.state.facing)})`;
    if (scale < 1) transform += ` scale(${scale.toFixed(3)})`;
    // The warp distortion (issue #5, SPEC-0010): while the hyperspace
    // phases run the sprite stretches along the direction of travel — a
    // shear and a scale on the group's local axes after the heading
    // rotate — with a slight fade and a glow class, on the same
    // hyperspace percentage as the streaks. Landing and hyperspace are
    // mutually exclusive, so the two scale terms never combine.
    // The journey profile (SPEC-0033 — the owner's target shape): the two
    // transitions read the full-peak envelope (warpStretch over the
    // percentage), and the interlude reads its own eased envelope —
    // "less so when in warp".
    const hyper = this.hyperspace;
    const pct = this.hyperspacePct();
    const warp = pct <= 0 || !hyper ? null
      : hyper.phase === 'interlude'
        ? warpInterludeStretch(hyper.interludeEaseElapsed)
        : warpStretch(pct);
    // The shear + scale terms ride the shared suffix (SPEC-0031), so the
    // flagship's stretch and the traffic ships' cannot drift. The chromatic
    // shift rides the same warp class via the CSS (the #warp-chromatic
    // filter on the group's sprite image) — no extra per-frame write here.
    if (warp) transform += warpTransformSuffix(warp);
    if (transform !== this.lastShipTransform) {
      this.shipsGroup.setAttribute('transform', transform);
      this.lastShipTransform = transform;
    }
    // The fade and the glow are change-detected writes of their own: the
    // opacity attribute while the phases run, the glow class toggled once
    // per phase boundary (the CSS filter costs no per-frame work).
    const opacity = warp ? warp.opacity.toFixed(3) : '';
    if (opacity !== this.lastShipOpacity) {
      if (opacity) this.shipsGroup.setAttribute('opacity', opacity);
      else this.shipsGroup.removeAttribute('opacity');
      this.lastShipOpacity = opacity;
    }
    const glow = warp !== null;
    if (glow !== this.lastShipWarpGlow) {
      this.shipsGroup.classList.toggle('flight-ship--warp', glow);
      this.lastShipWarpGlow = glow;
    }
  }

  // --- the thruster flames (defect 5) ----------------------------------------
  // One engine step of the held-frame math (see the thrustHeld field block):
  // +2 per commanded step up to MAX_THRUST_HELD, -1 per step of decay. The
  // reference increments a kind when its command is applied (DoMovement,
  // Ship.cpp:5563-5587 — FORWARD/BACK for thrust, LEFT/RIGHT for turn) and
  // decays every kind every step (:2094-2096). A reverse command without a
  // reverse thruster is ignored (:5583-5585 — isReversing checks the
  // capability), so it draws no REVERSE flame; the reference's FORWARD-held
  // quirk for that ignored command (:5585's else arm) is not mirrored — a
  // flame on a command that moves nothing would read as a defect.
  private stepThrusterFlames(input: FlightInput): void {
    const held = this.thrustHeld;
    const thrustCommand = (input.thrust ? 1 : 0) - (input.reverse ? 1 : 0);
    const forwardOn = thrustCommand > 0 && (this.physics?.thrust ?? 0) > 0;
    const reverseOn = thrustCommand < 0 && (this.physics?.reverseThrust ?? 0) > 0;
    held.forward = forwardOn ? Math.min(MAX_THRUST_HELD, held.forward + 2) : Math.max(0, held.forward - 1);
    held.reverse = reverseOn ? Math.min(MAX_THRUST_HELD, held.reverse + 2) : Math.max(0, held.reverse - 1);
    const leftOn = input.turn < 0;
    const rightOn = input.turn > 0;
    held.left = leftOn ? Math.min(MAX_THRUST_HELD, held.left + 2) : Math.max(0, held.left - 1);
    held.right = rightOn ? Math.min(MAX_THRUST_HELD, held.right + 2) : Math.max(0, held.right - 1);
    this.flameGimbalTurn = input.turn;
  }

  // The decay for the steps that command no thrusters (hyperspace, the
  // landing ease) — the reference's per-step decay runs there too (the
  // held-frame loop precedes the hyperspace/landing early-outs in
  // Ship::Update, Ship.cpp:2094-2112).
  private decayThrusterFlames(): void {
    const held = this.thrustHeld;
    held.forward = Math.max(0, held.forward - 1);
    held.reverse = Math.max(0, held.reverse - 1);
    held.left = Math.max(0, held.left - 1);
    held.right = Math.max(0, held.right - 1);
    this.flameGimbalTurn = 0;
  }

  private lastFlameKey = '';

  // The per-frame flame transforms: the held fraction scales each flame the
  // way FlareCurve scales the reference's flare sprites — (x², x³) as
  // (length, width) (Ship.cpp:159-163) — at the engine point's anchor, and
  // the gimbal swings the thrust flames opposite the turn while thrusting
  // (DrawFlareSprites, Ship.cpp:180-184: gimbalDirection = (FORWARD || BACK)
  // × -Turn, scaled by the point's parsed gimbal degrees — the avgi hulls
  // declare 6°, most ships none). The per-point zoom (the line's third value
  // or the "zoom" child) multiplies the flare's size (Ship.cpp:194). The
  // reference's forward/reverse exclusivity (Ship.cpp:2210-2215 — the else-if:
  // the forward branch wins while its frames are held) is mirrored.
  private refreshFlames(): void {
    const slots = this.flameSlots;
    if (slots.length === 0) return;
    const held = this.thrustHeld;
    const key = `${held.forward},${held.reverse},${held.left},${held.right},${this.flameGimbalTurn},${this.shipHalfH.toFixed(2)}`;
    if (key === this.lastFlameKey) return;
    this.lastFlameKey = key;
    const curve = (frames: number): { len: number; wid: number } | null => {
      if (frames <= 0) return null;
      const x = frames / MAX_THRUST_HELD;
      return { len: x * x, wid: x * x * x };
    };
    const thrusting = held.forward > 0 || held.reverse > 0;
    // The gimbal's direction (Ship.cpp:180-181): -Turn while thrusting.
    const gimbalDir = thrusting ? -this.flameGimbalTurn : 0;
    const halfH = this.shipHalfH;
    // The reference's exclusivity: the forward branch wins while its frames
    // are held (Ship.cpp:2210-2215).
    const forwardActive = held.forward > 0;
    for (const slot of slots) {
      let scale: { len: number; wid: number } | null = null;
      if (slot.kind === 'forward') scale = forwardActive ? curve(held.forward) : null;
      else if (slot.kind === 'reverse') scale = (!forwardActive && held.reverse > 0) ? curve(held.reverse) : null;
      else if (slot.steeringSide === 'left') scale = curve(held.left);
      else if (slot.steeringSide === 'right') scale = curve(held.right);
      // A steering point with no side scales by the forward thrust's frames
      // (Ship.cpp:200-202 — the NONE arm draws thrustScale).
      else scale = curve(held.forward);
      // The anchor: the engine point (world units), or the generic fallback
      // derived from the loaded sprite's half-height.
      const point = slot.point;
      const tx = point ? point.x : slot.fallback === 'side-left' ? -8 : slot.fallback === 'side-right' ? 8 : 0;
      const ty = point ? point.y
        : slot.fallback === 'stern' ? halfH - 2
        : slot.fallback === 'bow' ? -(halfH - 2)
        : halfH * 0.4;
      const facing = point ? point.facing : slot.fallbackFacing;
      const gimbalDeg = point ? point.gimbal : slot.fallbackGimbal;
      const zoom = point ? point.zoom : 1;
      const rot = facing + gimbalDir * gimbalDeg;
      const place = (el: SVGPathElement, maxLen: number, maxWid: number): void => {
        if (!scale) {
          el.style.display = 'none';
          return;
        }
        el.style.display = '';
        const len = (maxLen * scale.len * zoom).toFixed(2);
        const wid = (maxWid * scale.wid * zoom).toFixed(2);
        el.setAttribute(
          'transform',
          `translate(${tx.toFixed(2)}, ${ty.toFixed(2)}) rotate(${rot.toFixed(1)}) scale(${wid}, ${len})`,
        );
      };
      place(slot.outer, slot.maxLen, slot.maxWid);
      if (slot.core && slot.coreMaxLen !== null && slot.coreMaxWid !== null)
        place(slot.core, slot.coreMaxLen, slot.coreMaxWid);
    }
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
    this.refreshFlames();
    this.updateCamera();
    this.updateAsteroidTransforms();
    this.syncFlotsamElements();
    this.syncDebrisElements();
    this.updatePlanetTransforms();
    this.updatePlanetLabels();
    this.updateTrafficTransforms();
    this.refreshWeaponHud();
    this.refreshIntegrity();
    this.refreshRepairButton();
    this.renderEffects();
    this.drawMiniMap();
    this.drawRadar();
    this.refreshHostileAlarm();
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
    this.refreshOrdersHud();
    this.refreshTargetStatus();
    // The touch Fire button's lock ring (SPEC-0027 REQ-0027.14): the ring
    // tracks the lock's range state — none / out of the reach / in it.
    if (this.touchControls) {
      const lockState = this.currentLockStatus().state;
      this.touchControls.setLockState(
        lockState === 'none' ? 'none' : lockState === 'in-range' ? 'in' : 'out',
      );
    }
    this.updateWarpStreaks();
    this.updateWarpInterlude();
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
    if (this.gameOver) {
      // The game-over gap: the reference's post-destruction flow is not
      // modeled — the ship is left drifting with the destroyed message.
      text = 'destroyed';
    } else if (this.playerDisabled) {
      // The captain's self-repair (issue #33 / SPEC-0023) — the existing
      // status line carries the readout: no new surface, and no game message
      // posts on disable (the reference posts none).
      text = 'disabled — the captain is repairing the hull';
    } else if (this.hyperspace) {
      // The interlude (issue #30 / SPEC-0026) reads as its own state — the
      // countdown overlay carries the running part.
      text = this.hyperspace.phase === 'entering'
        ? 'entering hyperspace…'
        : this.hyperspace.phase === 'interlude'
          ? 'warp interlude'
          : 'exiting hyperspace…';
    } else if (this.landing) {
      text = 'landing…';
    } else if (this.order) {
      // The active ship order's readout (REQ-0018.9) — the kind and the
      // target's name; the hold state for Incapacitate.
      text = orderStatusText(this.order, this.order.target.givenName);
    } else if (this.autopilot === 'stop') {
      text = 'stopping…';
    } else if (this.autopilot === 'approach') {
      // The Approach autopilot's readout (SPEC-0027) — the lock's name,
      // the way the orders' readout names theirs.
      const lock = this.lockView();
      text = lock ? `approaching ${lock.name}…` : 'approaching…';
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

  // The transient message: shows a reference message for a few seconds (the
  // reference's Messages::Add log lines), then clears itself. It rides above
  // the bar as an overlay (SPEC-0025) — the is-visible class shows it only
  // while a message is up, so the empty element adds nothing.
  private setStatusMessage(text: string): void {
    if (!this.messageText) return;
    this.messageText.textContent = text;
    this.messageText.classList.toggle('is-visible', text !== '');
    if (this.messageTimer !== null) window.clearTimeout(this.messageTimer);
    this.messageTimer = window.setTimeout(() => {
      this.messageTimer = null;
      if (this.messageText) {
        this.messageText.textContent = '';
        this.messageText.classList.remove('is-visible');
      }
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

    // The landing readiness and hint — computed for both Land controls, the
    // bar button and the touch pill (SPEC-0032 REQ-0032.2): the touch sync
    // used to ride inside the bar button's guard, coupling the two
    // (review finding 3).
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
      // The takeoff grace (defect 1): over the departure planet before
      // clearing its radius, the landing does not engage.
      if (this.takeoffGraceActive(this.targetPlanet)) {
        hint = 'Fly clear of the departure planet first';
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
    if (this.landButton) {
      if (engageable !== this.lastLandDisabled || title !== this.lastLandTitle) {
        this.landButton.disabled = !engageable;
        this.landButton.title = title;
        this.lastLandDisabled = engageable;
        this.lastLandTitle = title;
      }
    }
    // The touch Land button (SPEC-0032 REQ-0032.2): actionable with
    // nothing targeted — engageLand's bare-L rule, the nearest landable
    // planet — disabled only while a landing or a jump already runs. Its
    // title never carries the bar's readiness hints: the pill stays enabled
    // through them (the autopilot slows and lands), and a hint on an enabled
    // button would misread as a refusal (review finding 5).
    this.touchControls?.setLandEnabled(
      !this.landing && !this.hyperspace,
      this.targetPlanet
        ? 'Land — the autopilot slows and lands when it can'
        : 'Land on the nearest planet',
    );
  }

  // The ship-orders cluster's refresh (issue #26 / SPEC-0018, REQ-0018.1):
  // visible while a ship is targeted, with the target readout and the three
  // order buttons' gates. Change-detected like the rest of the HUD — the loop
  // runs 60×/sec and these writes land once per change.
  private refreshOrdersHud(): void {
    if (!this.ordersCluster || !this.ordersTargetText) return;
    // The cluster shows for any lock — ship or asteroid (SPEC-0027,
    // REQ-0027.13); hidden while no lock exists.
    const lock = this.lockView();
    const hidden = !lock;
    if (hidden !== this.lastOrdersHidden) {
      this.ordersCluster.style.display = hidden ? 'none' : '';
      this.lastOrdersHidden = hidden;
    }
    if (!lock) return;
    // The readout: the lock's name, its distance in world units and its
    // range state (REQ-0027.13) — "Target: <name> — 1240u · in range". The
    // distance is rewritten every frame and flickers while moving, so the
    // label is throttled to ~150ms — but a changed target refreshes at once,
    // so re-targeting never shows a stale readout (and the distance and state
    // stay consistent, both riding the same write).
    const status = this.currentLockStatus();
    const label = `Target: ${lock.name} — ${Math.round(status.dist)}u · ${lockStateWords(status.state)}`;
    const now = performance.now();
    const targetChanged = lock.name !== this.ordersLockName;
    if (label !== this.lastOrdersLabel
      && (targetChanged || now - this.ordersLabelAt >= READOUT_THROTTLE_MS)) {
      this.ordersTargetText.textContent = label;
      this.lastOrdersLabel = label;
      this.ordersLabelAt = now;
      this.ordersLockName = lock.name;
    }
    // The order buttons: the ship orders need a ship (REQ-0018); an
    // asteroid lock shows the row with the Board button alone — the
    // board command's surface for a rock (SPEC-0030 REQ-0030.3/.14, the
    // review's blocking finding: the row hid for asteroid locks, so the
    // promised button never rendered for a rock).
    const ship = lock.kind === 'ship' ? this.targetShip : null;
    const rowVisible = !!ship || lock.kind === 'asteroid';
    if (rowVisible !== this.lastOrdersRowVisible && this.ordersRow) {
      this.ordersRow.style.display = rowVisible ? '' : 'none';
      this.lastOrdersRowVisible = rowVisible;
    }
    const engageable = !!this.physics && !this.landing && !this.hyperspace && !this.gameOver;
    if (!ship) {
      // An asteroid lock (or no lock with the row hidden): the ship orders
      // are disabled with a title that says why, the Board button carries
      // the engageable gate and clicks through to activateBoard.
      const key = `${engageable}|asteroid|${rowVisible}`;
      if (key === this.lastOrderButtonsKey) return;
      this.lastOrderButtonsKey = key;
      const busy = engageable ? '' : 'The ship is not flyable right now';
      for (const [button, title] of [
        [this.destroyOrderButton, 'Ship orders — target a ship'],
        [this.incapacitateOrderButton, 'Ship orders — target a ship'],
      ] as [HTMLButtonElement | null, string][]) {
        if (!button) continue;
        button.disabled = true;
        button.title = title;
        button.classList.remove('is-active');
      }
      if (this.boardOrderButton) {
        this.boardOrderButton.disabled = !engageable;
        this.boardOrderButton.title = busy || 'Board the locked rock';
        this.boardOrderButton.classList.remove('is-active');
      }
      return;
    }
    // The gates: Destroy/Incapacitate need a flyable ship and a living
    // target; Board carries CanBoard's disabled gate (REQ-0018.4). The
    // active order's button lights up (the status readout names it too).
    const boardable = engageable && canBoardTarget(ship);
    const activeKind = this.order?.kind ?? '';
    // The ship's name rides the key: the button titles name the target, and
    // a re-target with the same gates must still refresh them.
    const key = `${engageable}|${boardable}|${activeKind}|${ship.givenName}`;
    if (key === this.lastOrderButtonsKey) return;
    this.lastOrderButtonsKey = key;
    const busy = !engageable
      ? (this.gameOver ? 'destroyed' : 'The ship is not flyable right now')
      : '';
    if (this.destroyOrderButton) {
      this.destroyOrderButton.disabled = !engageable;
      this.destroyOrderButton.title = busy || `Destroy ${ship.givenName}`;
      this.destroyOrderButton.classList.toggle('is-active', activeKind === 'destroy');
    }
    if (this.incapacitateOrderButton) {
      this.incapacitateOrderButton.disabled = !engageable;
      this.incapacitateOrderButton.title = busy || `Incapacitate ${ship.givenName}`;
      this.incapacitateOrderButton.classList.toggle('is-active', activeKind === 'incapacitate');
    }
    if (this.boardOrderButton) {
      this.boardOrderButton.disabled = !boardable;
      this.boardOrderButton.title = busy
        || (boardable ? `Board ${ship.givenName}` : `${ship.givenName} must be disabled to board`);
      this.boardOrderButton.classList.toggle('is-active', activeKind === 'board');
    }
  }

  // --- the star map (the reference's MapPanel) ─────────────────────────────

  // Open the star map over the flight view — the reference pushes
  // MapDetailPanel over the space view, which keeps simulating underneath.
  private openMap(): void {
    if (this.mapOpen || !this.system) return;
    this.mapOpen = true;
    // The map covers the view — a gesture left mid-air must not keep
    // steering underneath it (the release may never reach the map).
    this.cancelGesturePointers();
    this.touchControls?.setMapOpen(true);
    this.audio.play('normal');
    loadUniverse((m) => console.warn(m)).then((universe) => {
      // The map may have closed while the universe load was in flight
      // (openParley closes it when the parley opens) — a late mount must
      // not orphan the overlay.
      if (this.destroyed || !this.mapOpen) return;
      this.mapScreen = new MapScreen({
        audio: this.audio,
        player: this.player,
        universe,
        onPlot: (name) => this.plotRoute(name),
        checkDrive: () => this.checkDrive(),
        missionMarkers: this.getMissionMarkers,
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
    this.touchControls?.setMapOpen(false);
    this.mapScreen?.unmount();
    this.mapScreen = null;
  }

  // --- the ships menu (issue #28 — the Esc destination) ---

  // Open the ships/fleet menu over the flight view — the owner's chosen
  // Esc destination (issue #28: "we should instead go to our ships
  // menu"): the reference binds Esc to its main menu (keys.txt "Show main
  // menu" = 27); this build opens the paused PlayerInfoScreen surface
  // over the flight view. The shape is the star map's overlay, but the
  // game pauses while it is open (the tick gate in startLoop) rather
  // than simulating underneath. Closing returns to this same instance —
  // the flight state (position, velocity, traffic, phase) is intact, and
  // the in-flight offer state is untouched (the old planet-menu
  // destination dropped it: enterPlanetMenu's invalidateInFlight).
  private openShipsMenu(): void {
    if (this.shipsMenuOpen || this.destroyed) return;
    this.shipsMenuOpen = true;
    // A gesture left mid-air must not keep steering underneath (as the
    // map does); the touch controls hide under the overlay as they do
    // under the map.
    this.cancelGesturePointers();
    this.touchControls?.setMapOpen(true);
    this.shipsMenu = new PlayerInfoScreen({
      audio: this.audio,
      player: this.player,
      loadCatalog: () => loadOutfitCatalog((m) => console.warn(m)),
      // No cargo door in flight — viewing only (issue #28's decision 3,
      // taken conservatively; the warp-interlude issue #30 wants this
      // surface for in-flight configuration later). The planet-side info
      // panel keeps its cargo entry; the footer here carries Done alone.
      onDone: () => this.closeShipsMenu(),
    });
    this.element.appendChild(this.shipsMenu.element);
    this.shipsMenu.mount();
  }

  private closeShipsMenu(): void {
    if (!this.shipsMenuOpen) return;
    this.shipsMenuOpen = false;
    this.touchControls?.setMapOpen(false);
    this.shipsMenu?.unmount();
    this.shipsMenu?.element.remove();
    this.shipsMenu = null;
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
    // SPEC-0030 REQ-0030.7: an unmanned ship does not engage the jump —
    // the refusal waits for the job's end or cancel.
    if (this.boardUnmanned) {
      this.unmannedHint();
      return;
    }
    this.warpTarget = { system, planetName };
    if (!this.hasHyperdrive) {
      this.setStatusMessage('You do not have a hyperdrive installed.');
      this.audio.play('failure');
      return;
    }
    // Engaging the jump leaves the rock — the panel's job ends with it
    // (SPEC-0030 REQ-0030.11).
    this.closeAsteroidPanel();
    this.autopilot = 'jump';
    // The departure charge re-arms with each engagement (SPEC-0033
    // REQ-0033.5): once per engagement, at its first step.
    this.jumpChargePlayed = false;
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
    const facing = facingUnit(this.state.facing);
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

  // --- pointer gestures (defects 3+4 — the owner's pointer scheme) ----------
  // A press on the map (off a planet, ship or asteroid) is a pending tap
  // until the hold threshold passes or the pointer drags: a tap is a click
  // (the planet/ship/asteroid handlers), never steering judder; an activated
  // hold turns the ship toward the held point — turn ONLY, never thrust
  // (thrust stays W/Up; the old "hold thrusts" scheme is defect 3). On touch
  // a second finger adds thrust along the facing (the owner's two-finger
  // gesture: "perhaps a two finger press thrusts"); the ship still turns
  // toward the first finger. The keyboard scheme is untouched.
  private steerPointers = new Map<number, {
    x: number; y: number; startX: number; startY: number;
    activated: boolean; timer: number | null;
  }>();
  private steerRect: { left: number; top: number; width: number; height: number } | null = null;
  // The two-finger thrust state (touch): a second pointer down while the
  // first steers. commandInput reads it.
  private touchThrust = false;
  // The Thrust button's hold state (SPEC-0032 REQ-0032.1): the button's
  // pointerdown/up set it; commandInput folds it into the axes beside the
  // key and the two-finger gesture.
  private touchButtonThrust = false;
  // The pinch zoom (SPEC-0032 REQ-0032.3): the separation the pair held
  // when it became a pinch, and the ladder index it started from. A pair
  // that moves past PINCH_MOVE_PX pinches (zooms, suppressing turn and the
  // two-finger thrust); a pair held still keeps the thrust gesture.
  private pinchRefDist: number | null = null;
  private pinchActive = false;
  private pinchAnchor: { dist: number; zoom: number } | null = null;

  private handleSteerDown(event: PointerEvent): void {
    if (!this.system || !this.physics || !this.mapSvg) return;
    // The warp interlude's Linger (issue #30 / SPEC-0026 REQ-0026.2): a click
    // on the map during the interlude keeps the warp looping — the countdown
    // restarts. No steering gesture runs in the interlude (the ship is
    // committed to the jump), so this stands in for the hyperspace guard below.
    if (this.hyperspace?.phase === 'interlude') {
      this.audio.play('soft');
      this.lingerWarp();
      return;
    }
    if (this.hyperspace || this.landing || this.mapOpen) return;
    const target = event.target as Element;
    // Planets, ships and asteroids are click surfaces — a press on them
    // never steers (their click handlers own it).
    if (target.getAttribute
      && (target.getAttribute('data-planet-name') || target.getAttribute('data-ship')
        || target.getAttribute('data-asteroid'))) return;
    const rect = this.mapSvg.getBoundingClientRect();
    this.steerRect = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
    const entry = {
      x: event.clientX, y: event.clientY,
      startX: event.clientX, startY: event.clientY,
      activated: false, timer: null as number | null,
    };
    // The hold threshold: a press released within the window and never
    // dragged was a tap — no steering, no judder.
    entry.timer = window.setTimeout(() => this.activateSteerPointer(event.pointerId), TAP_HOLD_MS);
    this.steerPointers.set(event.pointerId, entry);
    // A pair down: the pinch re-anchors on the moves (the separation is
    // read there, where both points live).
    if (this.steerPointers.size >= 2) {
      this.pinchRefDist = null;
      this.pinchActive = false;
      this.pinchAnchor = null;
    }
    try {
      this.mapSvg.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is best-effort.
    }
    this.updateGestureThrust();
  }

  // The hold threshold passed (or the pointer dragged): the press steers.
  private activateSteerPointer(pointerId: number): void {
    const entry = this.steerPointers.get(pointerId);
    if (!entry || entry.activated) return;
    entry.activated = true;
    if (entry.timer !== null) {
      window.clearTimeout(entry.timer);
      entry.timer = null;
    }
    this.updateGestureThrust();
  }

  private handleSteerMove(event: PointerEvent): void {
    const entry = this.steerPointers.get(event.pointerId);
    if (!entry) return;
    entry.x = event.clientX;
    entry.y = event.clientY;
    // A drag past the threshold is a deliberate hold — activate it now.
    if (!entry.activated) {
      const dx = entry.x - entry.startX;
      const dy = entry.y - entry.startY;
      if (Math.hypot(dx, dy) > TAP_DRAG_PX) this.activateSteerPointer(event.pointerId);
    }
    this.updatePinch();
  }

  // The pinch (SPEC-0032 REQ-0032.3): with a pair down, watch their
  // separation — past the threshold the pair becomes a pinch and the zoom
  // ladder follows the distance ratio; while the pinch holds, turn and the
  // two-finger thrust are suppressed (steerPoint and updateGestureThrust
  // read pinchActive). A pair that never moves past the threshold is not a
  // pinch — the two-finger thrust gesture stands.
  private updatePinch(): void {
    if (this.steerPointers.size < 2) {
      this.pinchRefDist = null;
      this.pinchActive = false;
      this.pinchAnchor = null;
      return;
    }
    const [first, second] = [...this.steerPointers.values()];
    const dist = Math.hypot(first.x - second.x, first.y - second.y);
    if (this.pinchRefDist === null) {
      this.pinchRefDist = dist;
      return;
    }
    if (!this.pinchActive) {
      if (Math.abs(dist - this.pinchRefDist) <= PINCH_MOVE_PX) return;
      // A zero-distance anchor — two fingers down on one pixel — would
      // divide by zero in the ratio and snap the ladder to its top step on
      // any spread; re-anchor on the current separation instead (review
      // finding 2).
      if (this.pinchRefDist <= 0) {
        this.pinchRefDist = dist;
        return;
      }
      this.pinchActive = true;
      this.pinchAnchor = { dist: this.pinchRefDist, zoom: this.zoom() };
    }
    this.pinchZoomTo(dist);
  }

  // The ladder step a pinch distance asks for: the anchor zoom scaled by
  // the distance ratio, snapped to the nearest ZOOM_LEVELS step.
  private pinchZoomTo(dist: number): void {
    const anchor = this.pinchAnchor;
    if (!anchor) return;
    const target = anchor.zoom * (dist / anchor.dist);
    let best = this.zoomIndex;
    let bestDelta = Infinity;
    ZOOM_LEVELS.forEach((level, index) => {
      const delta = Math.abs(level - target);
      if (delta < bestDelta) {
        bestDelta = delta;
        best = index;
      }
    });
    if (best !== this.zoomIndex) {
      this.zoomIndex = best;
      this.applyZoom();
    }
  }

  private endSteerPointer(event: PointerEvent): void {
    const entry = this.steerPointers.get(event.pointerId);
    if (!entry) return;
    if (entry.timer !== null) window.clearTimeout(entry.timer);
    this.steerPointers.delete(event.pointerId);
    this.updatePinch();
    this.updateGestureThrust();
  }

  // Drop every tracked pointer (the star map opens over the view, the screen
  // unmounts) — a press left mid-air must not keep steering.
  private cancelGesturePointers(): void {
    for (const entry of this.steerPointers.values()) {
      if (entry.timer !== null) window.clearTimeout(entry.timer);
    }
    this.steerPointers.clear();
    this.touchThrust = false;
    this.pinchRefDist = null;
    this.pinchActive = false;
    this.pinchAnchor = null;
  }

  // The steering point: the first activated pointer — "the ship still turns
  // toward the first finger" (the owner's two-finger gesture). Null while
  // every pointer is a pending tap, and while a pinch holds (the pair is
  // zooming, not steering — REQ-0032.3).
  private steerPoint(): { x: number; y: number } | null {
    if (this.pinchActive) return null;
    for (const entry of this.steerPointers.values()) {
      if (entry.activated) return { x: entry.x, y: entry.y };
    }
    return null;
  }

  // The two-finger thrust: a second pointer down while the first steers.
  // A mouse never thrusts from a gesture — a mouse is one pointerId, so it
  // can never reach two (extra buttons re-fire the same pointerId); and a
  // quick two-finger tap does not blip thrust — the first finger must have
  // activated (past the tap threshold) for the pair to count.
  private updateGestureThrust(): void {
    let steering = false;
    let count = 0;
    for (const entry of this.steerPointers.values()) {
      if (entry.activated) steering = true;
      count += 1;
    }
    // A pinching pair is zooming, not thrusting (REQ-0032.3).
    this.touchThrust = steering && count >= 2 && !this.pinchActive;
  }

  // The turn axis toward the steering point: the angle from the ship to the
  // held world point, eased to zero as the ship aligns, so a hold settles at
  // the target heading instead of spinning past it.
  private touchTurnValue(): number {
    const steer = this.steerPoint();
    if (!steer || !this.steerRect || !this.physics) return 0;
    const { left, top, width, height } = this.steerRect;
    const zoom = this.zoom();
    const wx = (steer.x - left - width / 2) / zoom + this.state.x;
    const wy = (steer.y - top - height / 2) / zoom + this.state.y;
    const dx = wx - this.state.x;
    const dy = wy - this.state.y;
    if (Math.hypot(dx, dy) < 1) return 0;
    const targetDeg = (180 / Math.PI) * Math.atan2(dx, -dy);
    let diff = (targetDeg - stepsToDegrees(this.state.facing)) % 360;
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
    if (!planetName) {
      // A miss snaps to the nearest ship or asteroid within the reach
      // (SPEC-0036 REQ-0036.1); a direct sprite hit never reaches here —
      // the sprite's own listener selected it, and the closest() guard in
      // the snap keeps sprite and planet-label hits out.
      this.snapToNearestTargetable(target, event);
      return;
    }
    const planet = this.landable.find(l => l.planet.name === planetName);
    if (!planet) return;
    if (this.targetPlanet && this.targetPlanet.planet.name === planetName) {
      // Clicking the already-targeted planet — the reference issues the LAND
      // command (Engine.cpp: the click on the current target stellar), which
      // engages the landing autopilot. This is also the second click of a
      // double-click: the first click of the pair targeted the planet, so
      // "double-click a planet to land" is this flow plus the pair's timing
      // (the owner's gesture — the descent carries engageLand's takeoff grace
      // and CanLand's speed gate).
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

  // The click's world position under the camera — the inversion rides the
  // CACHED mapRect, the same source the camera transform draws against
  // (updateCamera): the two must never disagree (issue #86 / SPEC-0039 —
  // the defect inverted against the element's live rect, which drifts from
  // the cache whenever layout moves the element without a window resize).
  // The click's own offset still reads the event against the live rect —
  // that is where the pointer is — while the centre and the size are the
  // camera's.
  private clickWorldPoint(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.mapSvg!.getBoundingClientRect();
    return cameraPointToWorld(
      { x: clientX - rect.left, y: clientY - rect.top },
      {
        rectWidth: this.mapRect.width,
        rectHeight: this.mapRect.height,
        zoom: this.zoom(),
        shipX: this.state.x,
        shipY: this.state.y,
      },
    );
  }

  // The missed click's snap (SPEC-0036): the click's world position under the
  // camera (the same translate/scale/translate the camera transform applies,
  // inverted — clickWorldPoint), the nearest ship or asteroid within the
  // reach — the reach is screen px (REQ-0036.2), so it divides by the zoom
  // into world units — and that object's own click path (REQ-0036.4). Nothing
  // within the reach leaves the selection (REQ-0036.3).
  private snapToNearestTargetable(target: Element, event: MouseEvent): void {
    if (target.closest('[data-planet-name], [data-ship], [data-asteroid]')) return;
    const zoom = this.zoom();
    const point = this.clickWorldPoint(event.clientX, event.clientY);
    const candidates = [
      ...this.traffic
        .filter((ship) => !ship.dead)
        .map((ship) => ({ kind: 'ship' as const, x: ship.state.x, y: ship.state.y, ref: ship })),
      ...this.asteroidEls.map((entry) => ({
        kind: 'asteroid' as const,
        x: entry.instance.x,
        y: entry.instance.y,
        ref: entry.instance,
      })),
    ];
    const best = nearestTargetable(candidates, point, NEAREST_CLICK_SNAP_PX / zoom);
    if (!best) return;
    if (best.kind === 'ship') {
      // The ship sprite's own click path (createTrafficEl's listener).
      const ship = best.ref;
      this.targetShip = ship;
      this.audio.play('soft');
      this.setStatusMessage(`Targeted: ${ship.givenName}. ${statusKey('hail')} to hail.`);
      this.refreshShipTargetMarker();
    } else {
      this.selectAsteroid(best.ref);
    }
  }

  // The set of currently-held control keys — the authority for thrust/reverse/turn.
  private heldControlKeys = new Set<string>();

  // The hold-to-drive commands (SPEC-0012): the control keys dispatch
  // through the live bindings — the defaults are the reference's arrows
  // with the port's WASD aliases kept alongside (the recorded deviation,
  // DESIGN.md §10; issue #25 fork 1).
  private static readonly CONTROL_COMMANDS: CommandId[] = ['forward', 'reverse', 'left', 'right'];

  private refreshInputFromKeys(): void {
    // The held set is physical keys; which command a held key drives reads
    // the live bindings (SPEC-0012). One key bound to several commands
    // drives all of them — the reference's ReadKeyboard ORs every command
    // whose keycode is held (Command.cpp:126-146).
    const held = (command: CommandId): boolean =>
      keyBindings()[command].some(binding => this.heldControlKeys.has(normalizeKey(binding.key)));
    this.input.thrust = held('forward');
    this.input.reverse = held('reverse');
    const left = held('left');
    const right = held('right');
    this.input.turn = (right ? 1 : 0) - (left ? 1 : 0);
  }

  private handleKeyUp(event: KeyboardEvent): void {
    const canonical = normalizeKey(event.key);
    // The fire command is held while its key is held (Engine.cpp:2200 keeps
    // PRIMARY active while the key is down; the default key is Tab,
    // keys.txt:7 — the binding reads live, SPEC-0012).
    if (bindingMatches('primary', event)) {
      this.firingHeld = false;
      return;
    }
    if (this.heldControlKeys.delete(canonical)) {
      this.refreshInputFromKeys();
    }
  }

  handleKey(event: KeyboardEvent): boolean {
    // The star map takes the keyboard while it is open (the reference's map
    // panel is non-interruptible): the MAP and ABORT bindings close it —
    // plus the reference's hardcoded 'd' (MapPanel.cpp:775) — and the zoom
    // bindings zoom; MapScreen.handleKey reads the live bindings
    // (SPEC-0012).
    if (this.mapOpen) {
      return this.mapScreen ? this.mapScreen.handleKey(event) : true;
    }
    // The fired action's panel takes the keyboard while it is open (the
    // reference's panel is the top one): the flight keys do not reach the
    // ship underneath.
    if (this.timerOverlay) {
      return this.timerOverlay.handleKey(event);
    }
    // The ships menu takes the keyboard while it is open (the overlay is
    // the top surface, as the map and the fired action's panel are):
    // Escape closes it; the flight keys do not reach the ship underneath.
    if (this.shipsMenuOpen) {
      return this.shipsMenu ? this.shipsMenu.handleKey(event) : true;
    }
    // The parley takes the keyboard while it is open (the scrim is the top
    // surface, REQ-0020.10): Escape is the leave action; the flight keys do
    // not reach the ship underneath.
    if (this.parley) {
      if (event.key === 'Escape') this.closeParley();
      return true;
    }
    // The asteroid panel takes Escape while it is open — leave the panel,
    // cancel any running job (SPEC-0030 REQ-0030.5). The panel is NOT
    // modal: every other key falls through to the flight dispatch (the
    // spare-crew case keeps the ship flyable while the panel works).
    if (this.asteroidPanel && event.key === 'Escape') {
      event.preventDefault();
      this.closeAsteroidPanel();
      return true;
    }

    // The warp interlude's Linger (issue #30 / SPEC-0026 REQ-0026.2): Space
    // during the interlude keeps the warp looping — the countdown restarts.
    // keys.txt binds nothing to Space in the flight view (SPEC-0006), so this
    // is the key's only job here; the overlays above already took the keyboard.
    // A held Space repeats at the OS rate — the repeat keeps the warp looping
    // too, but the confirmation sound rides the discrete presses only.
    if (this.hyperspace?.phase === 'interlude' && event.key === ' ') {
      event.preventDefault();
      if (!event.repeat) this.audio.play('soft');
      this.lingerWarp();
      return true;
    }

    // The dispatch reads the live bindings (src/game/KeyBindings.ts,
    // SPEC-0012): the defaults are the reference's keys.txt letters for
    // the modeled commands (issue #25 / SPEC-0029). One key
    // matching several commands: this fixed order decides for the one-shot
    // commands; the held controls of every matching command engage
    // (Command.cpp:126-146).
    if (bindingMatches('map', event)) {
      this.openMap();
      return true;
    }

    // The reference's fire key is Tab (keys.txt:7 — "Fire primary weapon" 9 =
    // SDLK_TAB). Holding it holds the fire command; the weapons step gates on
    // it (stepWeapons). Right-click firing (the mouse-steering alternate,
    // Engine.cpp:2414-2439) is not modeled — the mouse-hold gesture turns the
    // ship (defect 3); firing stays the binding / the touch Fire button.
    if (bindingMatches('primary', event)) {
      event.preventDefault();
      this.firingHeld = true;
      return true;
    }

    if (bindingMatches('abort', event)) {
      event.preventDefault();
      this.audio.play('normal');
      // The owner's destination for Esc in flight (issue #28): the ships
      // menu, paused over the flight view — not the reference's main
      // menu (keys.txt "Show main menu" = 27), and not the planet menu
      // of a planet the ship is no longer at.
      this.openShipsMenu();
      return true;
    }
    // Shift+S / Shift+Down — the reference's STOP command (shift+BACK): the
    // Stop order runs until the ship is stopped.
    if (bindingMatches('stop', event)) {
      event.preventDefault();
      this.engageStop();
      return true;
    }
    // The Approach action (issue #61 / SPEC-0027): Space by default — the
    // reference binds nothing to Space (keys.txt carries no SDLK_SPACE
    // entry), so the binding costs no parity. Toggle: engaging it again
    // cancels; manual input cancels (the autopilot rule). The toggle rides
    // the press, not the auto-repeat: a held Space key repeats keydown at
    // the OS rate, and an unguarded toggle would flicker on and off until
    // the key lifts.
    if (bindingMatches('approach', event)) {
      event.preventDefault();
      if (!event.repeat) this.toggleApproach();
      return true;
    }
    // The reference's jump key is 'j' (keys.txt:14 "Initiate hyperspace
    // jump" 106) — and only 'j'. Space was inert here as in the reference
    // (issue #10, SPEC-0006) until SPEC-0027 gave it the port's own
    // Approach command. R's reference command is "Select nearest hostile
    // ship" (keys.txt:16, 114), which the port does not model; R stays
    // inert rather than jump.
    if (bindingMatches('jump', event)) {
      event.preventDefault();
      this.engageJump();
      return true;
    }
    if (bindingMatches('land', event)) {
      event.preventDefault();
      this.engageLand();
      return true;
    }
    // B — board (keys.txt:11 "Board selected ship" 98; issue #70 /
    // SPEC-0012 REQ-0012.12): the targeted ship's board order, or a locked
    // asteroid's panel (SPEC-0030 REQ-0030.3 — the asteroid extension).
    // The dispatch order follows the reference's enumeration — BOARD
    // right after LAND (Command.cpp:61-62). The orders cluster's Board
    // button shares the path.
    if (bindingMatches('board', event)) {
      event.preventDefault();
      this.activateBoard();
      return true;
    }
    // N — select the next ship (the reference's "Select next ship",
    // keys.txt:15); T — hail the targeted ship (keys.txt:12). Issue #25
    // fork 2 moved the pair from the port's old T/H.
    if (bindingMatches('target', event)) {
      event.preventDefault();
      this.targetNearestShip();
      return true;
    }
    if (bindingMatches('hail', event)) {
      event.preventDefault();
      this.hailTarget();
      return true;
    }
    if (bindingMatches('zoomIn', event)) {
      this.zoomIn();
      return true;
    }
    if (bindingMatches('zoomOut', event)) {
      this.zoomOut();
      return true;
    }
    // The menu command — unbound by default (SPEC-0012 decision 11); the
    // Menu button is the default path to the main menu.
    if (bindingMatches('menu', event)) {
      this.audio.play('normal');
      this.onMenu();
      return true;
    }
    // Control keys — hold-to-drive, through the bindings. Any of these
    // cancels the autopilot (commandInput), exactly like the reference's
    // maneuver keys.
    for (const command of FlightScreen.CONTROL_COMMANDS) {
      if (bindingMatches(command, event)) {
        event.preventDefault();
        this.heldControlKeys.add(normalizeKey(event.key));
        this.refreshInputFromKeys();
        return true;
      }
    }
    return false;
  }

  mount(): void {
    requestAnimationFrame(() => this.element.classList.add('is-visible'));
  }

  unmount(): void {
    this.destroyed = true;
    this.heldControlKeys.clear();
    this.firingHeld = false;
    this.cancelGesturePointers();
    window.removeEventListener('keyup', this.keyupHandler);
    window.removeEventListener('resize', this.resizeHandler);
    window.removeEventListener('blur', this.blurHandler);
    if (this.animationFrame !== null) cancelAnimationFrame(this.animationFrame);
    this.animationFrame = null;
    if (this.messageTimer !== null) window.clearTimeout(this.messageTimer);
    this.timerOverlay?.unmount();
    this.timerOverlay = null;
    this.timerFireQueue = [];
    this.closeShipsMenu();
    this.effects?.destroy();
    this.effects = null;
    this.element.classList.remove('is-visible');
  }
}