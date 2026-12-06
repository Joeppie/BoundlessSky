// The accepted reductions, pinned. Each test below locks a documented
// divergence from the reference (endless-sky v0.11.4) so the reduction cannot
// drift silently: the test asserts THIS build's behavior and cites the
// reference's differing approach. The reductions are accepted deviations
// (docs/LIMITS.md's territory) — these tests do not "fix" them toward the
// reference; they make them regression-tested, per the Part 3 directive.
//
//   R1 — PlayerInfo.failMission applies the fail at once (conditions + the
//        on-fail action + the removal); the reference's FailMission only marks
//        hasFailed and defers the removal "until safe" (PlayerInfo.cpp:2878-
//        2887, GameAction.cpp:486-487).
//   R2 — an action's condition assignments land with the action (before the
//        fail half); the reference applies them AFTER the fail (GameAction.cpp:
//        522, after :481-504).
//   R3 — the harvest pickup bound is a circle (the sum of the radii); the
//        reference sweeps the ship's sprite mask against the flotsam's radius-5
//        circle (Engine.cpp:2683-2758). canPickUp keeps Ship::CanPickUp's cargo
//        half only (Ship.cpp:4424-4431) — the source/government halves have no
//        counterpart because the boxes spawn from rocks (Flotsam.cpp:75-95).
//   R4 — a shrouded system off the current system's direct links is unseen;
//        the reference checks the system's VisibleNeighbors for the current
//        system (a view-range test, PlayerInfo.cpp:3088-3092). And every warp
//        arrival records 'hyperdrive'; the reference reads the flagship's drive
//        (Engine.cpp:1835-1837).
//   R5 — escort blocks re-place at the player in every system; the reference
//        routes them across systems with the jump gated on their readiness
//        (AI.cpp:2277-2298, EscortsReadyToJump AI.cpp:126-143).

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import { ConditionsStore } from './ConditionsStore.ts';
import { StartConditions } from './StartConditions.ts';
import { PilotProfile } from './PilotProfile.ts';
import { PlayerInfo } from './PlayerInfo.ts';
import { parseMission, type Mission } from './Mission.ts';
import { GameAction } from './GameAction.ts';
import { NPC, parseNPC } from './NPC.ts';
import {
  canPickUp,
  flotsamPickupRadius,
  FLOTSAM_PICKUP_MARGIN,
} from './Harvest.ts';

function loadDefaultScenario() {
  const root = parseData(readFileSync('endless-sky/data/starts.txt', 'utf8'));
  const node = root.children.find(n => n.tokens[0] === 'start' && n.tokens[1] === 'default');
  if (!node) throw new Error('default scenario not found');
  const conditions = new ConditionsStore();
  const start = StartConditions.load(node, new ConditionsStore(), conditions);
  start.setState();
  return start;
}

function makePlayer(): PlayerInfo {
  const player = new PlayerInfo();
  player.new(loadDefaultScenario(), new PilotProfile());
  return player;
}

// Parse one synthetic mission node over the game's parser.
function missionNode(text: string, conditions = new ConditionsStore()): Mission {
  const root = parseData(text);
  const node = root.children.find(n => n.tokenOr(0) === 'mission');
  if (!node) throw new Error('mission node not found');
  return parseMission(node, conditions);
}

// Parse one synthetic npc block (the NPC.test.ts pattern): the objective
// tokens on the `npc` line, the body keys (one tab in) below it.
function npcBlock(objectives: string, body: string[]): NPC {
  const lines = [`npc ${objectives}`.trimEnd(), ...body];
  const root = parseData(lines.join('\n'));
  return parseNPC(root.children[0], new ConditionsStore());
}

describe('R1 — failMission applies the fail at once (PlayerInfo.cpp:2878-2887)', () => {
  it('writes the conditions, runs the on-fail action and lifts the mission in one step', () => {
    const player = makePlayer();
    const mission = missionNode(`
mission "Reduction Fail"
	source "A"
	destination "B"
	on fail
		log "It is over."
`);
    player.acceptMission(mission);
    player.failMission(mission);
    // This build does the whole fail at once: the failed flag, the condition
    // pair, the on-fail action, and the removal from the accepted list.
    expect(mission.failed).toBe(true);
    expect(player.conditions.get('Reduction Fail: active')).toBe(0);
    expect(player.conditions.get('Reduction Fail: failed')).toBe(1);
    expect(player.logbook.some(e => e.paragraphs.includes('It is over.'))).toBe(true);
    expect(player.acceptedMissions).toEqual([]);
    // The reference's FailMission only marks hasFailed (PlayerInfo.cpp:2878-
    // 2887 — "do not remove it from the mission list yet"); the removal is
    // deferred "until it is safe to do so" (GameAction.cpp:486-487, :501-502).
    // The observable end state — failed and gone — is the same, which is the
    // accepted reduction.
  });
});

describe('R2 — the action\'s conditions land before the fail (GameAction.cpp:522)', () => {
  it('applies the condition with the action, then the fail half', () => {
    const player = makePlayer();
    const mission = missionNode(`
mission "Reduction Fail2"
	source "A"
	destination "B"
`);
    player.acceptMission(mission);
    // An action that assigns a condition and bare-fails its caller.
    const action = GameAction.parse(
      parseData('action\n\tset "reduction: seen"\n\tfail\n').children[0],
      player.conditions,
    );
    player.applyMissionAction(mission, action);
    // This model applies the conditions with the rest of the action
    // (applyGameAction) and THEN the fail half (applyFails) — so the
    // condition is set and the mission is failed and lifted.
    expect(player.conditions.get('reduction: seen')).toBe(1);
    expect(mission.failed).toBe(true);
    expect(player.acceptedMissions).toEqual([]);
    // The reference applies the action's conditions AFTER the fail
    // (GameAction.cpp:522 — conditions.Apply() follows the fail half at
    // :481-504). This model's order (conditions before the fail) is the
    // accepted reduction — harmless because no action in the data at this
    // pin reads its own fail outcome through a condition (PlayerInfo.ts's
    // applyFails note).
  });
});

describe('R3 — the harvest reductions (Harvest.ts header)', () => {
  it('the pickup bound is a circle; the reference sweeps the sprite masks', () => {
    // The reference collects a box when the ship's collision mask is swept
    // against the flotsam's radius-5 collection circle (Engine.cpp:2683-2758,
    // :2689). This build's collision model is circles, so the bound is the
    // sum of the ship radius, the box radius and the reference's 5 — the
    // circular stand-in (Harvest.flotsamPickupRadius).
    expect(FLOTSAM_PICKUP_MARGIN).toBe(5);
    expect(flotsamPickupRadius(16, 7.5)).toBe(28.5);
    // The canPickUp gate reduces Ship::CanPickUp (Ship.cpp:4424-4431) to its
    // cargo half (free space >= one unit's size). The source and government
    // halves (:4426-4429) have no counterpart: the boxes spawn from the
    // system's rocks (Flotsam.cpp:75-95 — Place from a non-ship body), never
    // from a ship, so those checks could never exclude the player's.
    expect(canPickUp(5, 5)).toBe(true);
    expect(canPickUp(4.9, 5)).toBe(false);
  });
});

describe('R4 — the knowledge and entry reductions (PlayerInfo.cpp:3088-3092, Engine.cpp:1835-1837)', () => {
  it('a shrouded system off the direct links is unseen; the reference checks view range', () => {
    const player = makePlayer();
    player.systemName = 'Alpha';
    player.visitSystem('Alpha');
    const facts: Record<string, { hidden?: boolean; shrouded?: boolean; links: string[] }> = {
      Alpha: { links: ['Near'] },
      // Shrouded, linked only to an unknown system, NOT hidden, and a direct
      // link of the current system.
      Near: { shrouded: true, links: ['Nowhere'] },
      // The same, but NOT a direct link of the current system.
      Far: { shrouded: true, links: ['Nowhere'] },
    };
    player.systemKnowledge = name => {
      const fact = facts[name];
      return fact
        ? { hidden: fact.hidden ?? false, shrouded: fact.shrouded ?? false, links: fact.links }
        : undefined;
    };
    // Near: shrouded, no viewable link (Nowhere unknown), but a direct link
    // of the current system and not hidden → seen (the direct-links stand-in).
    expect(player.hasSeen('Near')).toBe(true);
    // Far: shrouded, no viewable link, NOT a direct link of the current
    // system → unseen. The reference would check Far's VisibleNeighbors for
    // the current system (PlayerInfo.cpp:3088-3092) — a view-range test that
    // can include systems beyond the direct links. This build has no view-
    // range model, so the current system's direct links stand in (the
    // accepted reduction).
    expect(player.hasSeen('Far')).toBe(false);
  });

  it('every warp arrival records \'hyperdrive\'; the reference reads the drive', () => {
    const player = makePlayer();
    player.takeOff();
    expect(player.entry).toBe('takeoff');
    player.recordWarpEntry();
    expect(player.entry).toBe('hyperdrive');
    expect(player.conditions.get('entered system by: hyperdrive')).toBe(1);
    expect(player.conditions.get('entered system by: takeoff')).toBe(0);
    // The reference's EnterSystem reads the flagship's drive at system entry
    // (Engine.cpp:1835-1837: wormhole → WORMHOLE, jump drive → JUMP, else
    // HYPERDRIVE) and stores it (SetSystemEntry, PlayerInfo.cpp:972-975).
    // This build's warp path carries no per-ship drive model, so every
    // arrival records 'hyperdrive' (PlayerInfo.recordWarpEntry — the
    // accepted reduction, Game.onWarp).
  });
});

describe('R5 — escort blocks re-place at the player (AI.cpp:126-143, :2277-2298)', () => {
  it('escorts place in every system; a pinned non-escort places only at home', () => {
    // An escort block (timid escort) pinned to a home system.
    const escort = npcBlock('save', ['\tpersonality timid escort', '\tsystem "Tania Australis"']);
    expect(escort.isEscort()).toBe(true);
    // The reference routes escorts to the player ACROSS systems (AI.cpp:
    // 2277-2298) with the flagship's jump gated on their readiness
    // (EscortsReadyToJump, AI.cpp:126-143, :2200). This build has no
    // cross-system escort jumping, so it re-places them at the player on
    // system entry — they place in every system (the accepted reduction).
    expect(escort.spawnsInSystem('Tania Australis')).toBe(true);
    expect(escort.spawnsInSystem('Alpha')).toBe(true);
    // A non-escort block places only in its home system.
    const pirate = npcBlock('kill', ['\tpersonality plunders', '\tsystem "Tania Australis"']);
    expect(pirate.isEscort()).toBe(false);
    expect(pirate.spawnsInSystem('Tania Australis')).toBe(true);
    expect(pirate.spawnsInSystem('Alpha')).toBe(false);
    // An "uninterested" escort is no longer an escort.
    const broken = npcBlock('save', ['\tpersonality escort uninterested']);
    expect(broken.isEscort()).toBe(false);
    // A block with no home roams (places anywhere).
    const rover = npcBlock('kill', ['\tpersonality plunders']);
    expect(rover.spawnsInSystem('Alpha')).toBe(true);
  });
});