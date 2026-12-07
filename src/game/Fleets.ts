// The fleet system — the reference's fleets (Fleet.h/.cpp) and the independent
// ships' roam choices (AI.cpp:2102-2186), ported to TypeScript.
//
// How the reference moves its fleets, and what this module ports:
//
//   - Fleet definitions come from the faction data files (a government, a
//     personality, and weighted variants of hulls). src/data/FleetData.ts
//     loads them.
//   - Every system carries fleet-arrival events (`fleet "<name>" <period>` in
//     map systems.txt; src/game/System.ts parses them).
//   - On system entry the reference places five seconds' worth of fleets
//     around a random inhabited planet (Engine.cpp:1552-1580: roll each event
//     with 60/period, then Fleet::Place) — `rollSeededFleets` here.
//   - Every step it rolls each event by its period — 60 rolls per simulated
//     second: Engine::SpawnFleets runs inside the step loop (Engine.cpp:1871,
//     the roll at :2057-2058) — and when one fires, FLEET ENTERS the system
//     (Fleet::Enter): either it hyperspaces in from a linked neighbor system,
//     or its ships take off from an inhabited planet — `rollArrivalFleets` +
//     `enterIntent` here. A fleet does not enter while its allies in-system
//     already far outnumber its enemies (the anti-mobbing cap, Engine.cpp:
//     2062-2068 — `fleetStrengthCap` here).
//   - A ship with nowhere to be picks its next move (AI.cpp:2102-2186): a
//     linked system — weighted toward the direction it faces (11 + 10·dot) —
//     or a planet it can land on (weight 1 + 40/jumps, so a nearly empty tank
//     makes landing urgent). A ship that picks a system flies out and jumps;
//     one that picks a planet lands; a ship with no jump drive cannot pick a
//     system at all — `chooseRoam` here.
//   - "Lingering" personalities stay put for a while instead (AI.cpp:389-406:
//     up to MinimumFleetPeriod/4) — `lingerSeconds` here.
//
// Deliberate, labeled deviations (docs/LIMITS.md):
//   - No government diplomacy is parsed, so every government is treated as
//     friendly for entry and landing choice (the reference prefers entry from
//     systems friendly to the fleet's government).
//   - No jump fuel is modeled: every ship with a drive behaves as if it had
//     one jump in the tank, and landing refuels it (the reference tracks fuel).
//   - Raiding parties enter on system entry (Engine.cpp:1582-1595, ported in
//     src/game/Traffic.ts's seeding pass): each raid fleet rolls ten times at
//     its attraction, which reads the player's fleet attraction and the
//     hostility question (PlayerInfo::RaidFleetAttraction, PlayerInfo.cpp:
//     1558-1591). Reductions that stand: the weapon-strength deterrence the
//     reference subtracts is not modeled, and the system-fleet strength
//     adjustment and the [0,1] clamp are absent — raid rates run high
//     (docs/LIMITS.md).
//   - Formations and cargo are not read (no formation flying, no cargo —
//     docs/LIMITS.md); ship given names are (src/game/Traffic.ts —
//     trafficGivenName, Fleet.cpp:526-528).

import type { FleetDefinition } from '../data/FleetData';
import type { GovernmentInfo } from '../data/GovernmentData';
import type { Outfit } from './Outfit';
import type { Ship } from './Ship';
import type { FleetEvent, SystemRaidFleet } from './System';
import { PLAYER_GOVERNMENT, Politics } from './Politics';
import { Personality } from './Personality';
import { modelDefaultAttributes } from './ShipInfo';

// A linked system as a direction from the system center (unit vector in the
// clock-orientation plane: 0 degrees = up = -y), for the facing-weighted roam
// choice, and the neighbor's government for the entry preference.
export interface FleetLinkDir {
  name: string;
  dx: number;
  dy: number;
  government: string;
}

// A planet traffic may enter from, place around or land on.
export interface FleetPlanetInfo {
  name: string;
  x: number;
  y: number;
  radius: number;
  // Inhabited in the reference's sense (has services) — Fleet::ChooseCenter
  // and the landing choice key off this.
  inhabited: boolean;
  government: string;
}

// What the roam choice and the entry choice work against.
export interface FleetWorld {
  links: FleetLinkDir[];
  planets: FleetPlanetInfo[];
  center: { x: number; y: number };
  // The system's smallest fleet period (the reference's MinimumFleetPeriod):
  // how long a lingering ship stays.
  minFleetPeriod: number;
  // The politics layer, for the entry preference (Fleet.cpp:239-261 weighs
  // whether the system welcomes the fleet's government and which neighbors
  // are the fleet government's enemies). Null until politics loads — then
  // every government is treated as friendly, as before.
  politics: Politics | null;
  governments: Map<string, GovernmentInfo> | null;
  systemGovernment: string;
}

// One fleet the spawner should create: which definition, which hulls it
// resolves to, and how the ships enter.
export interface FleetSpawnIntent {
  def: FleetDefinition;
  hulls: { name: string; count: number }[];
  // 'place' = already in the system around a planet (Engine::Set seeding);
  // 'jump' = hyperspace entry from a linked system; 'takeoff' = departing a
  // planet in the system.
  mode: 'place' | 'jump' | 'takeoff';
  // The planet a 'takeoff' departs from or a 'place' centers on (null for a
  // 'jump', and for a 'place' with no inhabited planet).
  planet: FleetPlanetInfo | null;
  // The linked system a 'jump' enters from (flavor for the log; the ships
  // appear in-system either way).
  source: string | null;
}

// A ship's next move once it has nowhere to be.
export type RoamChoice =
  | { kind: 'planet'; planet: FleetPlanetInfo }
  | { kind: 'system'; name: string }
  | { kind: 'hover' };

// The personality traits that move ships (Personality.h) — read through the
// catalog (src/game/Personality.ts) so the stored token lists (composite
// tokens, the folded-in confusion names) resolve the reference's way. The
// combat traits (nemesis, plunders, ...) are read by the combat AI
// (src/game/TrafficCombat.ts, wave 4A).
export function isDerelict(personality: readonly string[]): boolean {
  return new Personality(personality).isDerelict();
}
export function isSurveillance(personality: readonly string[]): boolean {
  return new Personality(personality).isSurveillance();
}
export function isLingering(personality: readonly string[]): boolean {
  return new Personality(personality).isLingering();
}
// The stay gate (AI::StayOrLinger, AI.cpp:373-377): a "staying" ship never
// roams — it holds station (the roam gate at AI.cpp:2100-2104). The two
// StayOrLinger arms that follow have no model here (documented): a ship
// hostile to its parent stays (AI.cpp:379-383 — our escorts' parent is the
// player, never hostile), and a fleeing ship does not linger (AI.cpp:384 —
// the fleeing flag is read in src/game/Traffic.ts stepTraffic).
export function shouldStay(personality: readonly string[]): boolean {
  return new Personality(personality).isStaying();
}
// The mission-NPC launch gate (Engine.cpp:308-320): whether a block's ship
// launches with the player from the planet they left, or is placed already
// in action. The reference's launchesWithPlayer requires the player's planet
// to be landable for the ship (CanLand — no travel-restriction model here,
// so any planet counts) and the block not staying or waiting; a "launching"
// block launches regardless. The third arm (hasOwnPlanet && !object) has no
// model: NPC ships carry no planet of their own.
export function npcLaunchesWithPlayer(
  personality: readonly string[],
  hasPlayerPlanet: boolean,
): boolean {
  const p = new Personality(personality);
  return p.isLaunching()
    || (hasPlayerPlanet && !p.isStaying() && !p.isWaiting());
}

// Whether a set of hulls can reach another system at all (the reference's
// hasJump/hasHyper in Fleet::Enter:220-233). The reference reads each
// instantiated ship's jump navigation — calibrated off the ship's LIVE
// aggregate attributes (Ship.cpp:4163-4166: a hyperdrive/jump-drive outfit
// recalibrates on install; the constructor aggregates the model's default
// outfit list, Ship.cpp:1065-1074) — so the drive is read through the
// model's default-outfit aggregate (modelDefaultAttributes), not the parsed
// chassis block alone: 61 of 74 human ships state their drive only in a
// default outfit (measured at this pin).
export function canJump(
  hulls: { name: string }[],
  catalog: Map<string, Ship>,
  outfitCatalog: Map<string, Outfit>,
): boolean {
  for (const hull of hulls) {
    const ship = catalog.get(hull.name);
    if (!ship) continue;
    const aggregated = modelDefaultAttributes(ship, outfitCatalog);
    if ((aggregated.get('hyperdrive') ?? 0) > 0 || (aggregated.get('jump drive') ?? 0) > 0) return true;
  }
  return false;
}

// Choose a fleet variant by weight (the reference's WeightedList<Variant>).
export function pickVariant(def: FleetDefinition, rand: () => number): { name: string; count: number }[] | null {
  if (def.variants.length === 0) return null;
  let total = 0;
  for (const variant of def.variants) total += variant.weight;
  let choice = rand() * total;
  for (const variant of def.variants) {
    choice -= variant.weight;
    if (choice < 0) return variant.ships;
  }
  return def.variants[def.variants.length - 1].ships;
}

// One `fleet` line of an npc block (NPC.cpp:222-243): a stock fleet by name
// or a custom definition parsed from the block itself; `count` is the
// number of copies the line makes — the reference duplicates the fleet
// entry that many times (:230-233 custom, :238-241 stock), and a count of
// 0 or 1 still places one copy.
export interface NpcFleetSpec {
  name: string;
  count: number;
  // The custom definition (the block's `fleet` node with children,
  // NPC.cpp:224-234); null for a stock fleet.
  custom: FleetDefinition | null;
}

// The reference's fleet-to-ship conversion for npc blocks (NPC.cpp:675-676
// → Fleet::Place, Fleet.cpp:385-427): each spec copy draws one weighted
// variant (pickVariant) and resolves its hulls — every hull × its count
// becomes one ship (Variant::Load repeats a hull its count times,
// Variant.cpp:41-47), in the variant's order. A model the catalog does not
// know is skipped with the reference's warning (Fleet.cpp:513-518,
// Fleet::Instantiate). The NPC's government and personality override the
// fleet's at the conversion (NPC.cpp:680-682) — the ships carry the block's,
// not the fleet's; the fleet's names/fighters phrases draw the given names
// (Fleet.cpp:524-528), which the caller does through its own registry.
// Carried fighters need no special case here: the reference places npc-
// fleet fighters as ordinary ships too (carried=false at NPC.cpp:676).
export function resolveNpcFleetHulls(
  specs: NpcFleetSpec[],
  defs: Map<string, FleetDefinition>,
  isKnownModel: (name: string) => boolean,
  rand: () => number,
  onWarn?: (message: string) => void,
): { name: string; fleet: FleetDefinition }[] {
  const hulls: { name: string; fleet: FleetDefinition }[] = [];
  for (const spec of specs) {
    const copies = Math.max(1, Math.trunc(spec.count));
    for (let copy = 0; copy < copies; copy += 1) {
      const def = spec.custom ?? defs.get(spec.name);
      if (!def) {
        onWarn?.(`Skipping unknown fleet "${spec.name}" — not among the loaded fleet definitions`);
        continue;
      }
      // A fleet with no variants places nothing (Fleet.cpp:387-388).
      const variant = pickVariant(def, rand);
      if (!variant) continue;
      for (const ship of variant) {
        if (!isKnownModel(ship.name)) {
          onWarn?.(`Skipping invalid ship model "${ship.name}" in fleet "${def.name}".`);
          continue;
        }
        for (let i = 0; i < ship.count; i += 1) hulls.push({ name: ship.name, fleet: def });
      }
    }
  }
  return hulls;
}

// One system's worth of entry options (Fleet::Enter:214-277): the linked
// systems the fleet could come from, and the inhabited planets it could take
// off from (a surveillance personality never takes off from planets).
//
// The reference's preference (Fleet.cpp:239-251): when the system does not
// welcome the fleet's government, neighbors that are the fleet government's
// enemies get one copy in the choice vector and neighbors that are friendly to
// it get eight — attack fleets do not come from what ought to be a safe
// direction. Planets whose government is the fleet government's enemy are
// never departure points (Fleet.cpp:256-261). Travel restrictions are absent
// (docs/LIMITS.md).
function entryOptions(
  world: FleetWorld,
  canEnterFromPlanets: boolean,
  fleetGovernment: string,
  rand: () => number,
): { kind: 'jump'; source: string } | { kind: 'takeoff'; planet: FleetPlanetInfo } | null {
  const politics = world.politics;
  const isWelcomeHere = !politics || !world.systemGovernment
    || !politics.isEnemy(world.systemGovernment, fleetGovernment);
  const linkVector: string[] = [];
  for (const link of world.links) {
    const neighborEnemy = politics && link.government
      ? politics.isEnemy(link.government, fleetGovernment)
      : false;
    if (isWelcomeHere || neighborEnemy) linkVector.push(link.name);
    else for (let i = 0; i < 8; i += 1) linkVector.push(link.name);
  }
  const planets = canEnterFromPlanets
    ? world.planets.filter(
        (p) => p.inhabited && (!politics || !p.government || !politics.isEnemy(p.government, fleetGovernment)),
      )
    : [];
  const options = linkVector.length + planets.length;
  if (options === 0) return null;
  const choice = Math.floor(rand() * options);
  if (choice < linkVector.length) return { kind: 'jump', source: linkVector[choice] };
  return { kind: 'takeoff', planet: planets[choice - linkVector.length] };
}

// Build one spawn intent from a fired event (Fleet::Enter).
export function enterIntent(
  event: FleetEvent,
  defs: Map<string, FleetDefinition>,
  catalog: Map<string, Ship>,
  outfitCatalog: Map<string, Outfit>,
  world: FleetWorld,
  rand: () => number,
): FleetSpawnIntent | null {
  const def = defs.get(event.name);
  // The reference refuses fleets with no government (Engine.cpp:2060) and
  // derelict fleets from Enter (Fleet.cpp:193).
  if (!def || !def.government || def.variants.length === 0) return null;
  if (isDerelict(def.personality)) return null;
  const hulls = pickVariant(def, rand);
  if (!hulls || hulls.length === 0) return null;
  // Resolve the hulls against the catalog; a fleet whose hulls none resolve to
  // spawns nothing (the reference skips invalid models, Fleet.cpp:515).
  const resolved = hulls.filter((h) => catalog.has(h.name));
  if (resolved.length === 0) return null;
  const entry = entryOptions(world, !isSurveillance(def.personality), def.government, rand);
  if (!entry) return null;
  if (entry.kind === 'jump') {
    // A fleet that can only enter from a system must be able to reach one.
    if (!canJump(resolved, catalog, outfitCatalog)) {
      const planets = world.planets.filter(
        (p) => p.inhabited && (!world.politics || !p.government || !world.politics.isEnemy(p.government, def.government)),
      );
      if (planets.length === 0) return null;
      return {
        def,
        hulls: resolved,
        mode: 'takeoff',
        planet: planets[Math.floor(rand() * planets.length) % planets.length],
        source: null,
      };
    }
    return { def, hulls: resolved, mode: 'jump', planet: null, source: entry.source };
  }
  return { def, hulls: resolved, mode: 'takeoff', planet: entry.planet, source: null };
}

// A placed fleet intent (Fleet::Place's centering): around a random inhabited
// planet, or the system center when none is inhabited.
export function placeIntent(
  def: FleetDefinition,
  catalog: Map<string, Ship>,
  world: FleetWorld,
  rand: () => number,
): FleetSpawnIntent | null {
  const hulls = pickVariant(def, rand);
  if (!hulls) return null;
  const resolved = hulls.filter((h) => catalog.has(h.name));
  if (resolved.length === 0) return null;
  const inhabited = world.planets.filter((p) => p.inhabited);
  const planet = inhabited.length > 0
    ? inhabited[Math.floor(rand() * inhabited.length) % inhabited.length]
    : null;
  return { def, hulls: resolved, mode: 'place', planet, source: null };
}

// The reference's system-entry seeding (Engine.cpp:1552-1580): five simulated
// seconds in which each event is rolled with 60/period and, when it fires,
// Fleet::Place puts the fleet already "in action" around a random inhabited
// planet.
export function rollSeededFleets(
  events: FleetEvent[],
  defs: Map<string, FleetDefinition>,
  catalog: Map<string, Ship>,
  world: FleetWorld,
  rand: () => number,
): FleetSpawnIntent[] {
  const intents: FleetSpawnIntent[] = [];
  for (let i = 0; i < 5; ++i) {
    for (const event of events) {
      const def = defs.get(event.name);
      if (!def || !def.government || def.variants.length === 0) continue;
      if (Math.floor(rand() * event.period) >= 60) continue;
      const intent = placeIntent(def, catalog, world, rand);
      if (intent) intents.push(intent);
    }
  }
  return intents;
}

// The raid fleets a system sends (System::RaidFleets, System.cpp:1181-1186):
// the system's own `raid` lines where it has them, else its government's.
export function raidFleetsFor(
  systemRaidFleets: SystemRaidFleet[],
  governments: Map<string, GovernmentInfo> | null,
  systemGovernment: string,
): SystemRaidFleet[] {
  if (systemRaidFleets.length > 0) return systemRaidFleets;
  return governments?.get(systemGovernment)?.raidFleets ?? [];
}

// The chance a raiding party enters per roll (PlayerInfo::
// RaidFleetAttraction, PlayerInfo.cpp:1558-1592, minus deterrence: the
// weapon-strength half of the factors is not modeled, docs/LIMITS.md). Only
// a government the player is an enemy of raids at all — and only inside the
// raid fleet's attraction band: below the minimum the scaled attraction is
// zero or less, and above a positive maximum the raid is blocked
// (PlayerInfo.cpp:1569-1572). The reference clamps the result to [0, 1]
// (:1592); the callers reach the same behavior without the clamp — a
// non-positive result is skipped and one above 1 always fires.
export function raidAttraction(
  politics: Politics,
  raid: SystemRaidFleet,
  defs: Map<string, FleetDefinition>,
  playerAttraction: number,
): number {
  const def = defs.get(raid.name);
  if (!def || !def.government) return 0;
  if (!politics.isEnemy(def.government, PLAYER_GOVERNMENT)) return 0;
  if (raid.maxAttraction > 0 && playerAttraction > raid.maxAttraction) return 0;
  return 0.005 * (playerAttraction - raid.minAttraction);
}

// The in-system strength sums the spawn cap reads (AI::UpdateStrengths,
// AI.cpp:5195-5227), per government present in the system: `enemy` — the
// strength (the ships' cost sum, Ship.cpp:1627-1630) of the in-system
// governments that are its enemies; `ally` — the strength of the in-system
// governments that are enemies of its enemies ("the enemy of my enemy is my
// friend", AI.cpp:5219-5224).
export interface FleetStrengthCap {
  enemy: Map<string, number>;
  ally: Map<string, number>;
}

// The spawn cap's maps (Engine.cpp:2062-2068 reads them): the per-government
// cost sums of the system's able ships (AI.cpp:5198-5205 — disabled ships do
// not count; the reference also skips overheated/ionized/energy-hungry ships,
// AI.cpp:5203-5204, and this build models no heat for traffic ships —
// TrafficCombat.ts), plus the player's fleet (the reference counts the
// player's non-parked, in-system ships among them — Engine.cpp:273-277),
// then the enemy/ally sums over the governments present (AI.cpp:5208-5227).
// Null without politics — no hostility question, no cap.
export function fleetStrengthCap(
  ships: { government: string; cost: number; disabled: boolean }[],
  playerStrength: Map<string, number> | null,
  politics: Politics | null,
): FleetStrengthCap | null {
  if (!politics) return null;
  const strengths = new Map<string, number>();
  const add = (government: string, cost: number): void => {
    if (!government) return;
    strengths.set(government, (strengths.get(government) ?? 0) + cost);
  };
  for (const ship of ships) {
    if (ship.disabled) continue;
    add(ship.government, ship.cost);
  }
  if (playerStrength)
    for (const [government, cost] of playerStrength) add(government, cost);

  const enemy = new Map<string, number>();
  const ally = new Map<string, number>();
  for (const [government] of strengths) {
    let enemyTotal = 0;
    let allyTotal = 0;
    const allies = new Set<string>();
    for (const [other, otherStrength] of strengths) {
      if (!politics.isEnemy(other, government)) continue;
      // "Know your enemies." (AI.cpp:5217)
      enemyTotal += otherStrength;
      // "The enemy of my enemy is my friend." (AI.cpp:5219-5224) — each ally
      // counted once, however many enemies it holds.
      for (const [allyGov, allyStrength] of strengths) {
        if (allies.has(allyGov)) continue;
        if (politics.isEnemy(allyGov, other)) {
          allyTotal += allyStrength;
          allies.add(allyGov);
        }
      }
    }
    enemy.set(government, enemyTotal);
    ally.set(government, allyTotal);
  }
  return { enemy, ally };
}

// The reference's arrival roll (Engine::SpawnFleets, Engine.cpp:2057-2058):
// each event fires when Random::Int(period) === 0. The reference runs this
// EVERY step — 60 rolls per simulated second (SpawnFleets rides the step
// loop, Engine.cpp:1871) — so the caller rolls it once per engine step.
// `cap` is the in-system strength guard (Engine.cpp:2062-2068): a fleet does
// not enter while its government has enemies in-system and its allies
// already far outnumber them.
export function rollArrivalFleets(
  events: FleetEvent[],
  defs: Map<string, FleetDefinition>,
  catalog: Map<string, Ship>,
  outfitCatalog: Map<string, Outfit>,
  world: FleetWorld,
  rand: () => number,
  cap?: FleetStrengthCap | null,
): FleetSpawnIntent[] {
  const intents: FleetSpawnIntent[] = [];
  for (const event of events) {
    if (Math.floor(rand() * event.period) !== 0) continue;
    // The anti-mobbing cap (Engine.cpp:2062-2068): skip the fleet while its
    // government has enemies in-system and its allies already far outnumber
    // them. The reference refuses a governmentless fleet here too (:2060-
    // 2061); enterIntent refuses it the same way.
    if (cap) {
      const gov = defs.get(event.name)?.government ?? '';
      const enemyStrength = gov ? cap.enemy.get(gov) ?? 0 : 0;
      if (enemyStrength && (gov ? cap.ally.get(gov) ?? 0 : 0) > 2 * enemyStrength) continue;
    }
    const intent = enterIntent(event, defs, catalog, outfitCatalog, world, rand);
    if (intent) intents.push(intent);
  }
  return intents;
}

// The independent ship's roam choice (AI.cpp:2102-2186). `jumps` is the ship's
// jump budget: 0 for a hull with no drive (it can only land), 1 for the rest
// (no fuel is modeled — see the header). System weights prefer the direction
// the ship faces; planet weight grows as the tank empties.
export function chooseRoam(
  ship: { x: number; y: number; facingDeg: number; jumps: number },
  world: FleetWorld,
  rand: () => number,
): RoamChoice {
  const planetWeight = ship.jumps > 0 ? 1 + 40 / ship.jumps : 1;
  const landingPlanets = world.planets.filter((p) => p.inhabited);
  let systemTotal = 0;
  const systemWeights: number[] = [];
  if (ship.jumps > 0) {
    const facing = (ship.facingDeg * Math.PI) / 180;
    const fx = Math.sin(facing);
    const fy = -Math.cos(facing);
    for (const link of world.links) {
      // static_cast<int>(11 + 10 * dot(facing, direction)) — AI.cpp:2129.
      const w = Math.trunc(11 + 10 * (fx * link.dx + fy * link.dy));
      systemWeights.push(w);
      systemTotal += w;
    }
  }
  let total = systemTotal;
  const planets = landingPlanets.length > 0 ? landingPlanets : [];
  if (planets.length > 0) total += planetWeight * planets.length;
  if (total === 0) {
    // Nothing to land on and nowhere to jump: hover over the star rather than
    // drift away (AI.cpp:2157-2165).
    return { kind: 'hover' };
  }
  let choice = Math.floor(rand() * total);
  if (choice < systemTotal) {
    let i = 0;
    choice -= systemWeights[0];
    while (choice >= 0 && i < systemWeights.length - 1) {
      choice -= systemWeights[++i];
    }
    return { kind: 'system', name: world.links[i]?.name ?? world.links[0].name };
  }
  choice -= systemTotal;
  const index = Math.min(planets.length - 1, Math.floor(choice / planetWeight));
  return { kind: 'planet', planet: planets[index] };
}

// How long a lingering ship stays put (AI.cpp:402: up to MinimumFleetPeriod/4
// linger steps; steps are seconds here).
export function lingerSeconds(minFleetPeriod: number): number {
  return Math.max(5, minFleetPeriod / 4);
}