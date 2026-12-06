// The mission pool — every mission and conversation the game can offer,
// loaded from the whole-tree registry (MissionRegistry.ts: the 83 mission
// files' 2347 missions and the 18 conversation files' 54 stock defs).
//
// The pool is parsed per run: the registry's nodes are resident and shared
// (memoized fetch+parse), the missions are re-parsed every run so their
// condition sets bind to the player's live conditions store (the pattern the
// intro pool used before the whole-tree loader landed). Missions keep the
// reference's iteration order — the registry's name-ordered map (the
// reference's Set is a std::map, byte order; CreateMissions iterates it,
// PlayerInfo.cpp:4849) — so the offer step's picks are deterministic.
//
// The single-file intro loader (parseIntroMission / parseIntroMissionPool)
// stays: the quest-line and destination tests read `human/intro missions.txt`
// alone (the reference data file is the expected-output oracle), and the
// drift detectors pin their own warning sets.

import { parseData } from './DataParser';
import type { DataNode } from './DataNode';
import { fetchText } from './fetchText';
import { parseMission, type Mission } from '../game/Mission';
import { parseConditionSet, ConditionSet } from '../game/ConditionSet';
import type { ConditionsStore } from '../game/ConditionsStore';
import { loadMissionRegistry, type MissionRegistry } from './MissionRegistry';

export const INTRO_MISSION_NAME = 'Intro [0]';

export interface LoadedIntroMission {
  // The conversation the mission offers (unparsed; the conversation screen
  // parses it lazily at run time against the player's live conditions).
  conversationNode: DataNode | null;
  // The parsed mission for this player.
  mission: Mission;
}

// The whole pool: every mission of the registry plus every stock conversation
// (the missions' on-offer and on-complete conversations are looked up by name
// — a mission may also carry its conversation inline, which parseMission keeps
// on the mission itself). The substitutions are the merged top-level
// `substitutions` nodes of every registry file (the reference's GameData text
// replacements, UniverseObjects.cpp:675-679): a variant applies when its
// conditions test, later matches overriding earlier ones — the finale's
// "<intro end suit>" among them.
export interface MissionPool {
  missions: Mission[];
  conversationNodes: Map<string, DataNode>;
  substitutions: Map<string, string>;
}

const MISSIONS_URL = 'data/human/intro missions.txt';

// Pure parse: find the conversation + mission in a parsed intro missions root.
export function parseIntroMission(root: DataNode, conditions: ConditionsStore, onWarn?: (message: string) => void): LoadedIntroMission {
  let conversationNode: DataNode | null = null;
  let missionNode: DataNode | null = null;
  for (const node of root.children) {
    if (node.tokenOr(0) === 'conversation' && node.tokenOr(1) === 'intro mission') {
      conversationNode = node;
    } else if (node.tokenOr(0) === 'mission' && node.tokenOr(1) === INTRO_MISSION_NAME) {
      missionNode = node;
    }
  }

  if (!missionNode) {
    throw new Error(`mission "${INTRO_MISSION_NAME}" not found in intro missions.txt`);
  }

  const mission = parseMission(missionNode, conditions, onWarn);
  return { conversationNode, mission };
}

// Pure parse: the whole intro pool, single file. Missions keep the file's
// order; conversations are indexed by name (a duplicate name keeps the first,
// like the reference's GameData map — a redefinition warns). The substitutions
// are the file's own top-level `substitutions` node only — the single-file
// oracle; the whole-tree pool merges every registry file's node.
export function parseIntroMissionPool(root: DataNode, conditions: ConditionsStore, onWarn?: (message: string) => void): MissionPool {
  const missions: Mission[] = [];
  const conversationNodes = new Map<string, DataNode>();
  const substitutions = new Map<string, string>();
  for (const node of root.children) {
    if (node.tokenOr(0) === 'mission') {
      missions.push(parseMission(node, conditions, onWarn));
    } else if (node.tokenOr(0) === 'conversation') {
      const name = node.tokenOr(1);
      if (!name) continue;
      if (conversationNodes.has(name)) onWarn?.(`duplicate conversation "${name}" in intro missions.txt — first definition kept`);
      else conversationNodes.set(name, node);
    } else if (node.tokenOr(0) === 'substitutions') {
      applySubstitutions(node, conditions, substitutions, onWarn);
    }
  }
  return { missions, conversationNodes, substitutions };
}

// One top-level `substitutions` node's variants, in document order: a variant
// with condition children applies when they test, one without applies always;
// later matches override earlier ones.
function applySubstitutions(
  node: DataNode,
  conditions: ConditionsStore,
  substitutions: Map<string, string>,
  onWarn?: (message: string) => void,
): void {
  for (const variant of node.children) {
    if (variant.getSize() < 2) continue;
    const key = variant.token(0);
    const value = variant.token(1);
    let applies = true;
    if (variant.hasChildren()) {
      const set: ConditionSet = parseConditionSet(variant, conditions, onWarn);
      applies = set.test();
    }
    if (applies) substitutions.set(key, value);
  }
}

// Pure parse: the whole-tree pool from a resident registry. Missions are
// parsed in the registry's name order (byte order — the reference's std::map
// iteration); a mission the registry's `disable mission` marked is flagged
// neverOffer (UniverseObjects.cpp:122-124 → NeverOffer, Mission.cpp:604-607);
// every mission is validated against the registry's conversations
// (Mission::IsValid's action part — MissionAction.cpp:192-196) and the reason
// recorded (invalidReason): an invalid mission is never offered (the
// reference's load path drops it, PlayerInfo.cpp:3966-3970, and its offer
// philosophy is "should not be offered", Mission.cpp:1508-1509).
export function buildMissionPool(
  registry: MissionRegistry,
  conditions: ConditionsStore,
  onWarn?: (message: string) => void,
): MissionPool {
  const missions: Mission[] = [];
  // Byte order: JS string comparison is UTF-16 code-unit order, which for the
  // data's ASCII mission names is byte order (the reference's std::map<string>
  // key order).
  const names = [...registry.missions.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  for (const name of names) {
    const mission = parseMission(registry.missions.get(name)!, conditions, onWarn);
    if (registry.neverOffer.has(name)) mission.neverOffer = true;
    mission.invalidReason = mission.validate(registry.conversations);
    missions.push(mission);
  }
  const substitutions = new Map<string, string>();
  for (const node of registry.substitutionNodes)
    applySubstitutions(node, conditions, substitutions, onWarn);
  return { missions, conversationNodes: registry.conversations, substitutions };
}

let missionsPromise: Promise<DataNode> | null = null;

function loadMissionsFile(onWarn?: (message: string) => void): Promise<DataNode> {
  if (!missionsPromise) {
    const promise = (async () => {
      const text = await fetchText(MISSIONS_URL);
      return parseData(text, { onWarn });
    })();
    // A failed attempt must not poison later attempts — the next call refetches.
    promise.catch(() => { if (missionsPromise === promise) missionsPromise = null; });
    missionsPromise = promise;
  }
  return missionsPromise;
}

// Load the intro mission for the given conditions. The conversation node is
// shared (read-only); the mission is freshly parsed per run.
export async function loadIntroMission(
  conditions: ConditionsStore,
  onWarn?: (message: string) => void,
): Promise<LoadedIntroMission> {
  const root = await loadMissionsFile(onWarn);
  return parseIntroMission(root, conditions, onWarn);
}

// Load the whole-tree pool for the given conditions. As above: the registry
// is shared (memoized fetch+parse of the 86 manifest files), the missions
// freshly parsed per run (their condition sets bind to the live store).
export async function loadMissionPool(
  conditions: ConditionsStore,
  onWarn?: (message: string) => void,
): Promise<MissionPool> {
  const registry = await loadMissionRegistry(onWarn);
  return buildMissionPool(registry, conditions, onWarn);
}