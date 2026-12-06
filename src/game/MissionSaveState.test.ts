// The accepted missions' runtime state across save/load — the three
// "flagged, not faked" remainders closed (docs/PARITY-INVENTORY.md #3's NPC
// event bits and #4's waypoint/stopover/mark progress). Headless, against
// the real data files where they carry the form and synthetic missions over
// the same parser elsewhere (the SaveLoad/Waypoint/NPC test pattern).
//
// The reference persists what this build's re-parse model cannot restore:
//   - Mission::Save writes the waypoint/stopover sets with their visited
//     forms, the mark sets (Mission.cpp:561-574) and the npc nodes
//     (:576-577), then saves only the UNPERFORMED on-enter/on-land actions
//     (:585-597 — a performed one is absent from the save, so the loaded
//     mission cannot fire it again).
//   - NPC::Save writes the uuid, the objective bits, mustEvade/mustAccompany,
//     toSpawn ONLY while the spawn conditions have not passed (NPC.cpp:287-
//     298 — "so that if a player quits the game and returns, NPCs that were
//     spawned do not then become despawned"), toDespawn, npcActions,
//     government, personality, dialog, conversation and every ship with its
//     shipEvents bits (:318-335 — the scars). A despawned NPC is not
//     serialized at all (:270-272); the load derives passedSpawnConditions
//     from the (possibly absent) toSpawn (:248-252) and leaves
//     checkedSpawnConditions false until the next UpdateSpawning
//     (NPC.h:157-159 — "generally true, except when reloading a save").
//   - The tracked systems are NOT persisted: the load recalculates them
//     (CacheMissionInformation, PlayerInfo.cpp:542-550 →
//     RecalculateTrackedSystems, Mission.cpp:848-866).
//
// This build re-parses the accepted missions from the data by name (Game.ts
// loadGame), so the instance state rides in two blob records (SaveLoad.ts's
// missionProgress / missionNpcs) and re-attaches to the re-parsed mission by
// position/name after the re-parse and before the restored game's first
// step or offer (applyMissionState): the NPC latches and the ships' scars,
// then the sets and the performed markers, then the tracked-system
// recalculation. The restore order the tests run mirrors Game.ts loadGame.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import type { DataNode } from '../data/DataNode.ts';
import { ConditionsStore } from './ConditionsStore.ts';
import { PlayerInfo } from './PlayerInfo.ts';
import { PilotProfile } from './PilotProfile.ts';
import { StartConditions } from './StartConditions.ts';
import { parseMission, type Mission } from './Mission.ts';
import { SHIP_EVENT } from './NPC.ts';
import { Date as GameDate } from '../util/Date.ts';
import {
  applySaveBlob,
  applyMissionState,
  decodeSave,
  encodeSave,
  serializePlayer,
  type SaveBlob,
} from './SaveLoad.ts';

const INTRO_FILE = 'endless-sky/data/human/intro missions.txt';
const STARTS_FILE = 'endless-sky/data/starts.txt';

function introRoot(): DataNode {
  return parseData(readFileSync(INTRO_FILE, 'utf8'));
}

// The mission node of the named mission, from the real intro file.
function introMissionNode(name: string): DataNode {
  const node = introRoot().children.find(n => n.tokenOr(0) === 'mission' && n.tokenOr(1) === name);
  if (!node) throw new Error(`mission "${name}" not found in intro missions.txt`);
  return node;
}

// Parse one synthetic mission node over the game's parser.
function parseOne(text: string, conditions = new ConditionsStore()): Mission {
  const node = parseData(text).children.find(n => n.tokenOr(0) === 'mission');
  if (!node) throw new Error('mission node not found');
  return parseMission(node, conditions);
}

// The real default start (starts.txt): system Rutilicus, planet New Boston.
function defaultScenario(): StartConditions {
  const root = parseData(readFileSync(STARTS_FILE, 'utf8'));
  const node = root.children.find(n => n.tokens[0] === 'start' && n.tokens[1] === 'default');
  if (!node) throw new Error('default scenario not found');
  const conditions = new ConditionsStore();
  const start = StartConditions.load(node, new ConditionsStore(), conditions);
  start.setState();
  return start;
}

// A fresh default-start pilot: named, dated, at New Boston. No ship — the
// mission gates read none of the fleet (the MissionLine pattern).
function freshPilot(): PlayerInfo {
  const player = new PlayerInfo();
  player.new(defaultScenario(), new PilotProfile());
  player.setName('Elena', 'Voss');
  player.advanceDate();
  return player;
}

// Serialize, then decode — the blob survives the JSON round-trip or the test
// fails at the gate.
function roundTrip(player: PlayerInfo): SaveBlob {
  const blob = serializePlayer(player, 'space');
  const decoded = decodeSave(encodeSave(blob));
  expect(decoded).not.toBeNull();
  return decoded!;
}

// The player half of the load: applySaveBlob with the (empty) fleet and the
// start scenario resolved.
function restoredPlayer(blob: SaveBlob): PlayerInfo {
  const restored = new PlayerInfo();
  applySaveBlob(restored, blob, { ships: [], start: defaultScenario() });
  return restored;
}

// The app's loadGame sequence for one accepted mission (src/app/Game.ts):
// re-parse from the data, re-instantiate the NPCs at the loaded position,
// re-attach the runtime state (applyMissionState — the NPC latches and the
// ships' scars, the progress and the performed markers, the tracked-system
// recalculation), then the resolved deadline and the timers. The order is
// the point: the re-attach lands AFTER the re-parse and BEFORE the first
// step or offer of the restored game.
function loadMission(name: string, blob: SaveBlob, player: PlayerInfo, reParse: () => Mission): Mission {
  const mission = reParse();
  player.acceptedMissions.push(mission);
  mission.instantiateNPCs(player.systemName);
  applyMissionState(mission, blob.missionProgress?.[name], blob.missionNpcs?.[name]);
  const saved = blob.missionDeadlines?.[name];
  if (saved && !mission.deadline)
    mission.deadline = new GameDate(saved.day, saved.month, saved.year);
  const savedTimers = blob.missionTimers?.[name];
  if (savedTimers) {
    for (let i = 0; i < Math.min(savedTimers.length, mission.timers.length); i += 1) {
      mission.timers[i].elapsed = savedTimers[i].elapsed;
      if (savedTimers[i].complete) mission.timers[i].complete = true;
    }
  }
  return mission;
}

// The synthetic mission the full round-trip walks: a stopover, a waypoint, a
// data mark, an accompanied convoy ship, and the four action forms the
// performed-marker re-attach keys on — a named on-enter, TWO generic on-
// enters (the index alignment), a named on-land.
const PROGRESS_MISSION = `
mission "Save State Test"
	source "New Boston"
	destination "Gemstone"
	stopover "Aera"
	waypoint "Genserra"
	mark "Procyon"
	npc accompany save
		ship "Freighter" "Faithful"
	on enter "Genserra"
		payment 100
	on enter
		payment 200
	on enter
		payment 250
	on land "New China"
		payment 300
`;

describe('The full round-trip: scars, progress and performed markers (Mission.cpp:561-597, NPC.cpp:268-338)', () => {
  it('keeps the escort mission\'s scars and the mission progress across save/load', () => {
    const player = freshPilot();
    // The real escort mission: the pirate hazard block and the `save` convoy
    // block (Intro [1 Interceptor]), plus the synthetic progress mission.
    const escort = parseMission(introMissionNode('Intro [1 Interceptor]'), player.conditions);
    const progress = parseOne(PROGRESS_MISSION, player.conditions);
    player.acceptMission(escort);
    player.acceptMission(progress);
    player.takeOff();
    const startCredits = player.account.credits;

    // The waypoint clears on entry and its named on-enter fires once
    // (Mission.cpp:1463-1476); the generic one fires on the next system —
    // 'Alpha' has no specific action, so the first generic runs.
    player.enterSystem('Genserra');
    expect([...progress.waypoints]).toEqual([]);
    expect([...progress.visitedWaypoints]).toEqual(['Genserra']);
    expect(player.account.credits).toBe(startCredits + 100);
    player.enterSystem('Alpha');
    expect(player.account.credits).toBe(startCredits + 100 + 200);
    // The stopover clears on landing (Do(STOPOVER), Mission.cpp:1264-1282).
    player.checkLanded('Aera');
    expect([...progress.stopovers]).toEqual([]);
    expect([...progress.visitedStopovers]).toEqual(['Aera']);
    // The named on-land fires on a non-stopover landing (Mission::Land,
    // Mission.cpp:1873-1892).
    player.checkLanded('New China');
    expect(player.account.credits).toBe(startCredits + 100 + 200 + 300);
    // The marks: the data's mark is unmarked, a runtime mark added.
    progress.unmark(['Procyon']);
    progress.mark(['Altair']);

    // The kills: one pirate ship and one convoy ship destroyed, the flight
    // view's registration (FlightScreen.routeNpcEvent — the destroyed latch
    // plus the mission's DESTROY event). The convoy's failIf DESTROY now
    // fails the mission — but the failed flag lands at the next LANDING, so
    // the mission is still accepted at the save (the scar rides it).
    const pirates = escort.npcs[0];
    const convoy = escort.npcs[1];
    pirates.ships[0].destroyed = true;
    escort.doShipEvent(
      { ship: pirates.ships[0], type: SHIP_EVENT.DESTROY, actorIsPlayer: true },
      player.systemName,
    );
    convoy.ships[1].destroyed = true;
    escort.doShipEvent(
      { ship: convoy.ships[1], type: SHIP_EVENT.DESTROY, actorIsPlayer: true },
      player.systemName,
    );

    // --- the blob carries the substance ---------------------------------
    const blob = serializePlayer(player, 'space');
    // Only the mission with progress writes an entry; the escort mission
    // carries no sets and fired nothing.
    expect(Object.keys(blob.missionProgress ?? {})).toEqual(['Save State Test']);
    expect(blob.missionProgress!['Save State Test']).toEqual({
      waypoints: [],
      visitedWaypoints: ['Genserra'],
      stopovers: [],
      visitedStopovers: ['Aera'],
      markedSystems: ['Altair'],
      unmarkedSystems: ['Procyon'],
      didEnter: ['Genserra'],
      didEnterGeneric: [0],
      didLand: ['New China'],
      didLandGeneric: [],
    });
    expect(Object.keys(blob.missionNpcs ?? {}).sort())
      .toEqual(['Intro [1 Interceptor]', 'Save State Test']);
    const escortNpcs = blob.missionNpcs!['Intro [1 Interceptor]'];
    const pirateState = escortNpcs[0]!;
    const convoyState = escortNpcs[1]!;
    const pirateShips = pirateState.ships ?? [];
    const convoyShips = convoyState.ships ?? [];
    // The scars: the destroyed ships' event bits and destroys, the living
    // ship's system. (DESTROY is 1 << 7.)
    expect(pirateShips[0]).toEqual({ events: SHIP_EVENT.DESTROY, destroyed: true, system: 'Rutilicus' });
    expect(pirateShips[1]).toEqual({ system: 'Rutilicus' });
    expect(convoyShips[1]).toEqual({ events: SHIP_EVENT.DESTROY, destroyed: true, system: 'Rutilicus' });
    expect(convoyShips[0]).toEqual({ system: 'Rutilicus' });
    // The intro blocks' toSpawn is empty — the parse default IS "spawned",
    // so no latch rides (the reference omits toSpawn once passed, NPC.cpp:
    // 287-298, and derives the latch at load, :248-250).
    expect(pirateState.passedSpawnConditions).toBeUndefined();
    expect(convoyState.passedDespawnConditions).toBeUndefined();

    // --- the restore -----------------------------------------------------
    const decoded = decodeSave(encodeSave(blob));
    expect(decoded).not.toBeNull();
    const restored = restoredPlayer(decoded!);
    const backEscort = loadMission('Intro [1 Interceptor]', decoded!, restored, () =>
      parseMission(introMissionNode('Intro [1 Interceptor]'), restored.conditions));
    const backProgress = loadMission('Save State Test', decoded!, restored, () =>
      parseOne(PROGRESS_MISSION, restored.conditions));

    // The scar persists: the destroyed ships stay destroyed, their event
    // bits stay; the untouched convoy ship stays clean. The convoy's failIf
    // DESTROY still fails the mission — the mission still reads failed.
    expect(backEscort.npcs[0].ships[0].destroyed).toBe(true);
    expect(backEscort.npcs[0].ships[0].hasEvents).toBe(true);
    expect(backEscort.npcs[0].ships[0].events & SHIP_EVENT.DESTROY).toBeTruthy();
    expect(backEscort.npcs[1].ships[1].destroyed).toBe(true);
    expect(backEscort.npcs[1].ships[1].events & SHIP_EVENT.DESTROY).toBeTruthy();
    expect(backEscort.npcs[1].ships[0].destroyed).toBe(false);
    expect(backEscort.npcs[1].ships[0].hasEvents).toBe(false);
    expect(backEscort.isFailedNow(restored)).toBe(true);

    // The progress persists: the cleared sets stay cleared, the marks stay.
    expect([...backProgress.waypoints]).toEqual([]);
    expect([...backProgress.visitedWaypoints]).toEqual(['Genserra']);
    expect([...backProgress.stopovers]).toEqual([]);
    expect([...backProgress.visitedStopovers]).toEqual(['Aera']);
    expect([...backProgress.markedSystems]).toEqual(['Altair']);
    expect([...backProgress.unmarkedSystems]).toEqual(['Procyon']);

    // The cleared progress does not re-gate completion: the accompanied
    // ship stands in the restored system (its saved system), so the mission
    // is satisfiable at its destination.
    expect(backProgress.canCompleteAt('Gemstone', restored)).toBe(true);

    // The fired on-enter does NOT re-fire: re-entering the waypoint system
    // spends the specific action's marker and falls through to the first
    // UNPERFORMED generic (the reference's else, Mission.cpp:1848-1869) —
    // the SECOND generic action (250), proving the first one's marker
    // re-attached by index. The next system finds both generics performed.
    const afterRestore = restored.account.credits;
    restored.enterSystem('Genserra');
    expect(restored.account.credits).toBe(afterRestore + 250);
    restored.enterSystem('Beta');
    expect(restored.account.credits).toBe(afterRestore + 250);
    // The fired on-land does not re-fire either.
    restored.checkLanded('New China');
    expect(restored.account.credits).toBe(afterRestore + 250);

    // And the gates still drive the lifecycle after the load: the landing
    // fails the scarred escort mission and completes the progress mission.
    const events = restored.checkLanded('Gemstone');
    expect(events.map(e => e.kind)).toEqual(['completed']);
    expect(restored.conditions.get('Save State Test: done')).toBe(1);
    expect(restored.conditions.get('Intro [1 Interceptor]: failed')).toBe(1);
    expect(restored.acceptedMissions).toHaveLength(0);
  });
});

describe('The waypoint/stopover progress (Mission.cpp:561-569, :320-335)', () => {
  it('a mission mid-progress restores only the remaining waypoint as a gate', () => {
    const text = `
mission "Waypoint Persist Test"
	source "New Boston"
	destination "Gemstone"
	waypoint "Genserra"
	waypoint "Alpha"
`;
    const player = freshPilot();
    const mission = parseOne(text, player.conditions);
    player.acceptMission(mission);
    player.enterSystem('Genserra');
    expect([...mission.waypoints]).toEqual(['Alpha']);
    // One waypoint remains: the mission is not satisfied (Mission.cpp:
    // 1109-1110 — the emptiness gate).
    expect(mission.canCompleteAt('Gemstone', player)).toBe(false);

    const decoded = roundTrip(player);
    const restored = restoredPlayer(decoded);
    const back = loadMission('Waypoint Persist Test', decoded, restored, () =>
      parseOne(text, restored.conditions));

    // The re-parsed mission's sets are REPLACED by the saved ones (the
    // reference's loaded mission is the save itself): the entered waypoint
    // does not come back as a requirement.
    expect([...back.waypoints]).toEqual(['Alpha']);
    expect([...back.visitedWaypoints]).toEqual(['Genserra']);
    expect(back.canCompleteAt('Gemstone', restored)).toBe(false);
    // The remaining waypoint still gates — taking it satisfies.
    expect(back.takeWaypoint('Alpha')).toBe(true);
    expect(back.canCompleteAt('Gemstone', restored)).toBe(true);
  });
});

describe('The NPC spawn latches (NPC.cpp:248-252, :287-298)', () => {
  it('an NPC that spawned before the save does not despawn after the load', () => {
    const text = `
mission "Spawn Persist Test"
	source "A"
	destination "B"
	npc kill
		to spawn
			has "convoy ready"
		ship "Freighter" "Slow Pole"
	npc kill
		to spawn
			has "never ready"
		ship "Freighter" "Never Spawns"
`;
    const player = freshPilot();
    const mission = parseOne(text, player.conditions);
    player.acceptMission(mission);
    // The first block's condition does not hold yet: unspawned.
    player.takeOff();
    expect(mission.npcs[0].shouldSpawn()).toBe(false);
    // It passes at the next takeoff: spawned.
    player.conditions.add('convoy ready', 1);
    player.takeOff();
    expect(mission.npcs[0].shouldSpawn()).toBe(true);

    const blob = serializePlayer(player, 'space');
    // The passed latch rides (it differs from the parse default); the
    // never-passed one does not (the parse default IS unspawned).
    expect(blob.missionNpcs!['Spawn Persist Test'][0].passedSpawnConditions).toBe(true);
    expect(blob.missionNpcs!['Spawn Persist Test'][1].passedSpawnConditions).toBeUndefined();

    const decoded = decodeSave(encodeSave(blob));
    expect(decoded).not.toBeNull();
    const restored = restoredPlayer(decoded!);
    // The condition no longer holds at load time — the reference's spawned
    // NPC stays spawned because its toSpawn was not saved (NPC.cpp:287-298)
    // and the load derives the latch from the empty condition (:248-250).
    restored.conditions.set('convoy ready', 0);
    const back = loadMission('Spawn Persist Test', decoded!, restored, () =>
      parseOne(text, restored.conditions));
    restored.updateMissionNpcs();
    expect(back.npcs[0].shouldSpawn()).toBe(true);
    // The never-spawned block re-tests its conditions like any fresh parse:
    // still unspawned while the condition fails, spawned once it passes.
    expect(back.npcs[1].shouldSpawn()).toBe(false);
    restored.conditions.add('never ready', 1);
    restored.updateMissionNpcs();
    expect(back.npcs[1].shouldSpawn()).toBe(true);
  });

  it('a despawned NPC stays despawned (the reference omits it, NPC.cpp:270-272)', () => {
    const text = `
mission "Despawn Persist Test"
	source "A"
	destination "B"
	npc accompany
		to spawn
			has "escort ready"
		to despawn
			has "escort gone"
		ship "Freighter" "Faithful"
`;
    const player = freshPilot();
    const mission = parseOne(text, player.conditions);
    player.acceptMission(mission);
    player.conditions.add('escort ready', 1);
    player.takeOff();
    expect(mission.npcs[0].shouldSpawn()).toBe(true);
    // The despawn condition passes at the next takeoff: despawned.
    player.conditions.add('escort gone', 1);
    player.takeOff();
    expect(mission.npcs[0].shouldSpawn()).toBe(false);

    const blob = serializePlayer(player, 'space');
    // The reference never serializes a despawned NPC at all; this build's
    // npc list is fixed by the data, so the latched record stands in for
    // the omission — both latches ride.
    expect(blob.missionNpcs!['Despawn Persist Test'][0]).toEqual({
      passedSpawnConditions: true,
      passedDespawnConditions: true,
      ships: [{ system: 'Rutilicus' }],
    });

    const decoded = decodeSave(encodeSave(blob));
    expect(decoded).not.toBeNull();
    const restored = restoredPlayer(decoded!);
    const back = loadMission('Despawn Persist Test', decoded!, restored, () =>
      parseOne(text, restored.conditions));
    // The despawn latch survives the re-test: the NPC stays despawned, and
    // its objectives read as the reference's despawned reading (not failed,
    // NPC.cpp:603-604).
    restored.updateMissionNpcs();
    expect(back.npcs[0].shouldSpawn()).toBe(false);
    expect(back.npcs[0].hasFailed()).toBe(false);
  });
});

describe('The tracked systems recalculate on restore (Mission.cpp:848-866)', () => {
  it('the blob carries no tracked systems — the restored mission recalculates them', () => {
    const text = `
mission "Tracked Persist Test"
	source "A"
	destination "B"
	npc
		personality tracked
		ship "Freighter" "Watcher"
	npc
		personality tracked
		ship "Freighter" "Gone Watcher"
`;
    const player = freshPilot();
    const mission = parseOne(text, player.conditions);
    player.acceptMission(mission);
    // Accept recalculates: the tracked ships stand in their home system
    // (PlayerInfo.acceptMission → RecalculateTrackedSystems).
    expect([...mission.trackedSystems]).toEqual(['Rutilicus']);

    // The second mission's tracked ships all die before the save.
    const doomed = parseOne(text.replace('Tracked Persist Test', 'Tracked Doomed Test'), player.conditions);
    player.acceptMission(doomed);
    for (const npc of doomed.npcs)
      for (const ship of npc.ships) {
        ship.destroyed = true;
        doomed.doShipEvent(
          { ship, type: SHIP_EVENT.DESTROY, actorIsPlayer: true },
          player.systemName,
        );
      }
    expect(doomed.trackedSystems.size).toBe(0);
    expect(doomed.hasTrackedNpcs).toBe(false);

    const blob = serializePlayer(player, 'space');
    // The state shape carries no tracked-systems field at all (NpcState).
    expect(JSON.stringify(blob)).not.toContain('trackedSystems');

    const decoded = decodeSave(encodeSave(blob));
    expect(decoded).not.toBeNull();
    const restored = restoredPlayer(decoded!);
    // The alive mission: the re-parse starts with an empty set; the restore
    // recalculates from the re-attached ships' systems.
    const back = loadMission('Tracked Persist Test', decoded!, restored, () =>
      parseOne(text, restored.conditions));
    expect([...back.trackedSystems]).toEqual(['Rutilicus']);
    expect(back.hasTrackedNpcs).toBe(true);
    // The doomed mission: every tracked ship is destroyed — the recalculation
    // empties the set and latches the tracking off (Mission.cpp:862-865).
    const backDoomed = loadMission('Tracked Doomed Test', decoded!, restored, () =>
      parseOne(text.replace('Tracked Persist Test', 'Tracked Doomed Test'), restored.conditions));
    expect(backDoomed.trackedSystems.size).toBe(0);
    expect(backDoomed.hasTrackedNpcs).toBe(false);
  });
});

describe('The empty-state blob', () => {
  it('a game with no mission progress saves and loads unchanged', () => {
    // Intro [0] carries no npc block, no waypoint/stopover/mark and no on-
    // enter/on-land: nothing to write.
    const player = freshPilot();
    player.acceptMission(parseMission(introMissionNode('Intro [0]'), player.conditions));
    const blob = serializePlayer(player, 'space');
    expect(blob.missionProgress).toBeUndefined();
    expect(blob.missionNpcs).toBeUndefined();
    // A pilot holding no missions at all writes neither field either.
    const empty = serializePlayer(freshPilot(), 'space');
    expect(empty.missionProgress).toBeUndefined();
    expect(empty.missionNpcs).toBeUndefined();

    const decoded = roundTrip(player);
    expect(decoded.missionProgress).toBeUndefined();
    expect(decoded.missionNpcs).toBeUndefined();
    const restored = restoredPlayer(decoded);
    const back = loadMission('Intro [0]', decoded, restored, () =>
      parseMission(introMissionNode('Intro [0]'), restored.conditions));
    expect(restored.acceptedMissions).toHaveLength(1);
    expect(back.name).toBe('Intro [0]');
    expect(back.waypoints.size).toBe(0);
    expect(back.npcs).toHaveLength(0);
  });

  it('rejects a malformed mission-state record instead of misreading it', () => {
    const player = freshPilot();
    player.acceptMission(parseMission(introMissionNode('Intro [0]'), player.conditions));
    const blob = serializePlayer(player, 'space');
    expect(decodeSave(JSON.stringify({ ...blob, missionProgress: 'nope' }))).toBeNull();
    expect(decodeSave(JSON.stringify({ ...blob, missionNpcs: 7 }))).toBeNull();
    // The well-formed blob still decodes.
    expect(decodeSave(encodeSave(blob))).not.toBeNull();
  });
});