// The mission pool — every mission and conversation of the intro quest line,
// loaded from the reference's `data/human/intro missions.txt`.
//
// The file holds the starter quest line for every start: the New Boston
// default line (Intro [0] → [1] → [2] → [3], branched by ship class into the
// Transport / Freighter / Interceptor tiers), the Midgard, Mainsail and Delve
// lines, and the invalid-start guards (Intro [0 Fighter/Drone/Jackal]). Each
// mission gates itself with conditions ("start: X", the previous mission's
// ": done", sibling exclusions), so the pool is loaded whole and the offer
// step (src/game/MissionPool.ts) picks from it — nothing is hardcoded to a
// start or a mission name (the audit's item 1).
//
// The file is fetched and parsed once (cached); the missions are re-parsed
// per run so their condition sets bind to the player's live conditions store.

import { parseData } from './DataParser';
import type { DataNode } from './DataNode';
import { fetchText } from './fetchText';
import { parseMission, type Mission } from '../game/Mission';
import { parseConditionSet, ConditionSet } from '../game/ConditionSet';
import type { ConditionsStore } from '../game/ConditionsStore';

export const INTRO_MISSION_NAME = 'Intro [0]';

export interface LoadedIntroMission {
  // The conversation the mission offers (unparsed; the conversation screen
  // parses it lazily at run time against the player's live conditions).
  conversationNode: DataNode | null;
  // The parsed mission for this player.
  mission: Mission;
}

// The whole intro quest line: every mission of the file plus every named
// conversation (the missions' on-offer and on-complete conversations are
// looked up by name — a mission may also carry its conversation inline, which
// parseMission keeps on the mission itself). The substitutions are the file's
// top-level `substitutions` node — the text replacements every conversation
// of the file reads (the reference's GameData text replacements for the file:
// a variant applies when its conditions test, later matches overriding
// earlier ones — the finale's "<intro end suit>" among them).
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

// Pure parse: the whole pool. Missions keep the file's order; conversations
// are indexed by name (a duplicate name keeps the first, like the reference's
// GameData map — a redefinition warns).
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
      // Variants in document order; a variant with condition children applies
      // when they test, one without applies always. Later matches override.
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
  }
  return { missions, conversationNodes, substitutions };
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

// Load the whole pool for the given conditions. As above: the file is shared,
// the missions freshly parsed per run (their condition sets bind to the live
// store).
export async function loadMissionPool(
  conditions: ConditionsStore,
  onWarn?: (message: string) => void,
): Promise<MissionPool> {
  const root = await loadMissionsFile(onWarn);
  return parseIntroMissionPool(root, conditions, onWarn);
}