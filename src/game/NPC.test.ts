// The NPC model — the mission ship groups, ported from the reference's NPC
// (endless-sky/source/NPC.h/.cpp). Three layers, mirroring the repo's test
// convention:
//
//   - the real data: the 8 intro-line npc blocks (the 4 escort convoys'
//     pirate + freighter pairs, the 4 adversary spawners) parsed out of the
//     reference's `human/intro missions.txt` — what the blocks declare and
//     what the gates make of it;
//   - the reference's own fleet/on-trigger data (wave 3A): the job files'
//     `fleet` specs (stock + custom definitions, counts), the on-trigger
//     blocks of `coalition/heliarch intro.txt`, and the whole-tree reach
//     pin — the mechanics the intro line cannot show, pinned against the
//     data that does carry them;
//   - synthetic cases for the gates and dispatch: the conflicting
//     objective warnings (NPC.cpp:116-121), the toSpawn latch
//     (NPC.cpp:399-415), the accompany/evade presence rules
//     (NPC.cpp:537-563), the player-origin filter (NPC.cpp:481-484), the
//     held body keys, and the DoActions dispatch rules (NPC.cpp:723-796).

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import type { DataNode } from '../data/DataNode.ts';
import { ConditionsStore } from './ConditionsStore.ts';
import { parseMission, type Mission } from './Mission.ts';
import { NPC, NpcShip, SHIP_EVENT, parseNPC } from './NPC.ts';
import { Personality } from './Personality.ts';
import { parseFleetNode, type FleetDefinition } from '../data/FleetData.ts';
import { REGISTRY_FILES } from '../data/MissionRegistry.ts';
import { PlayerInfo } from './PlayerInfo.ts';
import { PilotProfile } from './PilotProfile.ts';
import { StartConditions } from './StartConditions.ts';
import { Politics } from './Politics.ts';
import type { GovernmentInfo } from '../data/GovernmentData.ts';

const INTRO_FILE = 'endless-sky/data/human/intro missions.txt';

function introRoot(): DataNode {
  return parseData(readFileSync(INTRO_FILE, 'utf8'));
}

// The mission node of the named mission, from the real intro file.
function introMission(name: string): DataNode {
  const root = introRoot();
  const node = root.children.find(n => n.tokenOr(0) === 'mission' && n.tokenOr(1) === name);
  if (!node) throw new Error(`mission "${name}" not found in intro missions.txt`);
  return node;
}

// Parse one synthetic npc block: the objective tokens on the `npc` line,
// the body keys (one tab in) below it.
function npcBlock(
  objectives: string,
  body: string[],
  onWarn?: (m: string) => void,
  conditions: ConditionsStore = new ConditionsStore(),
): NPC {
  const lines = [`npc ${objectives}`.trimEnd(), ...body];
  const root = parseData(lines.join('\n'));
  return parseNPC(root.children[0], conditions, onWarn);
}

// The 4 escort missions and their 4 adversary spawners (the #3 report's
// table — all Interceptor tier).
const ESCORT_MISSIONS = [
  'Intro [1 Interceptor]',
  'Midgard Intro [2 Interceptor]',
  'Mainsail Intro [1 Interceptor]',
  'Delve Intro [1 Interceptor]',
];
const ADVERSARY_MISSIONS = [
  'Intro [2 Interceptor]',
  'Midgard Intro [1 Interceptor]',
  'Mainsail Intro [2 Interceptor]',
  'Delve Intro [2 Interceptor]',
];

describe('The intro line\'s npc blocks (real data)', () => {
  it('the 4 escort missions carry a pirate block and a save convoy block', () => {
    for (const name of ESCORT_MISSIONS) {
      const mission = parseMission(introMission(name), new ConditionsStore());
      expect(mission.npcs.length, name).toBe(2);

      // The hazard block: bare `npc` — no objectives, gates nothing.
      const pirates = mission.npcs[0];
      expect(pirates.government, name).toBe('Pirate');
      expect(pirates.succeedIf, name).toBe(0);
      expect(pirates.failIf, name).toBe(0);
      expect(pirates.ships.length, name).toBe(2);
      for (const ship of pirates.ships) {
        expect(ship.givenName, `${name}/${ship.model}`).not.toBe('');
      }

      // The convoy block: `npc save` — failIf DESTROY, nothing to succeed.
      const convoy = mission.npcs[1];
      expect(convoy.failIf & SHIP_EVENT.DESTROY, name).toBeTruthy();
      expect(convoy.succeedIf, name).toBe(0);
      expect(convoy.government, name).toBe('Merchant');
      expect(convoy.personality, name).toEqual(['timid', 'escort']);
      expect(convoy.ships.length, name).toBe(2);
      for (const ship of convoy.ships) expect(ship.model, name).toBe('Freighter');
    }
  });

  it('the escort blocks carry the fleets the data names', () => {
    // Intro [1 Interceptor] (:812-821): the pirates are a Sparrow + a Fury;
    // the convoy two Freighters.
    const mission = parseMission(introMission('Intro [1 Interceptor]'), new ConditionsStore());
    expect(mission.npcs[0].ships.map(s => s.model)).toEqual(['Sparrow', 'Fury']);
    expect(mission.npcs[0].ships.map(s => s.givenName)).toEqual(['Bloodletter', 'Hand of Fate']);
    expect(mission.npcs[1].ships.map(s => s.givenName)).toEqual(['Horn of Plenty', 'Morning Light']);
    // Midgard [2] (:1308-1318) and Delve [1] (:2131-2140) the same shape.
    const midgard = parseMission(introMission('Midgard Intro [2 Interceptor]'), new ConditionsStore());
    expect(midgard.npcs[0].ships.map(s => s.model)).toEqual(['Sparrow', 'Berserker']);
    expect(midgard.npcs[1].ships.map(s => s.givenName)).toEqual(['Conagher\'s Porter', 'Solemn Vow']);
  });

  it('the two escort pirate blocks are pinned to a system', () => {
    // Midgard [2] (:1309) and Mainsail [1] (:1768): `system "Tania
    // Australis"` / `system "Mirzam"` — the pirates wait in their own
    // system, not on the escort route.
    const midgard = parseMission(introMission('Midgard Intro [2 Interceptor]'), new ConditionsStore());
    expect(midgard.npcs[0].system).toBe('Tania Australis');
    expect(midgard.npcs[1].system).toBe('');
    const mainsail = parseMission(introMission('Mainsail Intro [1 Interceptor]'), new ConditionsStore());
    expect(mainsail.npcs[0].system).toBe('Mirzam');
    // The other two escort pirate blocks roam from the origin (no system).
    const intro = parseMission(introMission('Intro [1 Interceptor]'), new ConditionsStore());
    expect(intro.npcs[0].system).toBe('');
    expect(intro.npcs[0].isAtDestination).toBe(false);
  });

  it('the personalities are the ones the data declares', () => {
    const intro = parseMission(introMission('Intro [1 Interceptor]'), new ConditionsStore());
    // :813 "entering plunders" — the pirates arrive from hyperspace and
    // attack; :818 "timid escort" — the convoy follows.
    expect(intro.npcs[0].personality).toEqual(['entering', 'plunders']);
    expect(intro.npcs[1].personality).toEqual(['timid', 'escort']);
    // Midgard [1] (:1269): the hostile merchant warship — "entering nemesis
    // plunders".
    const midgard = parseMission(introMission('Midgard Intro [1 Interceptor]'), new ConditionsStore());
    expect(midgard.npcs[0].personality).toEqual(['entering', 'nemesis', 'plunders']);
    expect(midgard.npcs[0].government).toBe('Merchant (Hostile)');
    expect(midgard.npcs[0].ships.map(s => s.model)).toEqual(['Leviathan']);
    expect(midgard.npcs[0].ships.map(s => s.givenName)).toEqual(['Arm of Odin']);
    // Mainsail [2] (:1813): "entering plunders nemesis" on a variant hull.
    const mainsail = parseMission(introMission('Mainsail Intro [2 Interceptor]'), new ConditionsStore());
    expect(mainsail.npcs[0].personality).toEqual(['entering', 'plunders', 'nemesis']);
    expect(mainsail.npcs[0].ships[0].model).toBe('Corvette (Speedy)');
  });

  it('the 4 adversary spawners are bare npc blocks that gate nothing', () => {
    // Midgard [1]'s warship flies the hostile-merchant government; the
    // other three are Pirate.
    const governments: Record<string, string> = {
      'Midgard Intro [1 Interceptor]': 'Merchant (Hostile)',
    };
    for (const name of ADVERSARY_MISSIONS) {
      const mission = parseMission(introMission(name), new ConditionsStore());
      expect(mission.npcs.length, name).toBe(1);
      const npc = mission.npcs[0];
      // Bare `npc`: no succeedIf, no failIf — the block is a hazard, not a
      // gate (the #3 report: "adversary spawners gate nothing").
      expect(npc.succeedIf, name).toBe(0);
      expect(npc.failIf, name).toBe(0);
      expect(npc.mustEvade, name).toBe(false);
      expect(npc.mustAccompany, name).toBe(false);
      expect(npc.government, name).toBe(governments[name] ?? 'Pirate');
      // Even a destroyed ship fails nothing: HasFailed's destroy clause
      // needs an owed succeedIf bit (NPC.cpp:610-613), and there are none.
      const ship = npc.ships[0];
      npc.do({ ship, type: SHIP_EVENT.DESTROY, actorIsPlayer: true }, 'Nowhere');
      expect(npc.hasFailed(), `${name} hasFailed`).toBe(false);
      expect(npc.hasSucceeded('Nowhere'), `${name} hasSucceeded`).toBe(true);
    }
    // Intro [2] (:856-859): the Bastion "Hammer of Thor".
    const intro = parseMission(introMission('Intro [2 Interceptor]'), new ConditionsStore());
    expect(intro.npcs[0].ships.map(s => [s.model, s.givenName])).toEqual([['Bastion', 'Hammer of Thor']]);
    // Delve [2] (:2175-2178): the Splinter "Spear of Heimdall".
    const delve = parseMission(introMission('Delve Intro [2 Interceptor]'), new ConditionsStore());
    expect(delve.npcs[0].ships.map(s => [s.model, s.givenName])).toEqual([['Splinter', 'Spear of Heimdall']]);
  });

  it('the escort missions are satisfied while the convoy lives, failed when it is destroyed', () => {
    const conditions = new ConditionsStore();
    for (const name of ESCORT_MISSIONS) {
      const mission = parseMission(introMission(name), conditions);
      const player = {
        conditions,
        systemName: 'Anywhere',
        hasSpace: () => true,
        meetsRequirements: () => true,
      };
      // Convoy alive: the save block's succeedIf is 0 and nothing has
      // failed — the mission is satisfied (NPC.cpp:565-566).
      expect(mission.isSatisfiedNow(player), `${name} alive`).toBe(true);
      expect(mission.isFailedNow(player), `${name} alive`).toBe(false);
      // One freighter destroyed: failIf DESTROY (NPC.cpp:89-90) fails the
      // block, and any failed NPC fails the mission (Mission.cpp:1158-
      // 1160).
      const convoy = mission.npcs[1];
      const result = convoy.do(
        { ship: convoy.ships[0], type: SHIP_EVENT.DESTROY, actorIsPlayer: false },
        'Anywhere',
      );
      expect(result.handled, `${name} handled`).toBe(true);
      expect(result.failedNow, `${name} failedNow`).toBe(true);
      expect(convoy.hasFailed(), `${name} hasFailed`).toBe(true);
      expect(mission.isFailedNow(player), `${name} isFailedNow`).toBe(true);
      expect(mission.isSatisfiedNow(player), `${name} satisfied`).toBe(false);
      // The pirate block's fate is irrelevant: killing the pirates changes
      // nothing (bare block — the failIf is only DESTROY on the convoy).
      const pirates = mission.npcs[0];
      pirates.do({ ship: pirates.ships[0], type: SHIP_EVENT.DESTROY, actorIsPlayer: true }, 'Anywhere');
      expect(pirates.hasFailed(), `${name} pirates`).toBe(false);
    }
  });

  it('fills the <npc> substitution from the last block\'s first ship', () => {
    // The reference's Instantiate fills a substitution map shared by every
    // block (Mission.cpp:1701-1707), each block overwriting with its first
    // ship's given name (NPC.cpp:704-708) — the last block with ships wins.
    // Intro [1 Interceptor]: the convoy is the last block, first ship
    // "Horn of Plenty" (:820).
    const mission = parseMission(introMission('Intro [1 Interceptor]'), new ConditionsStore());
    mission.instantiateNPCs('Origin');
    expect(mission.npcSubs.get('<npc>')).toBe('Horn of Plenty');
    expect(mission.npcSubs.get('<npc model>')).toBe('Freighter');
    // The home system: no block states one, so every block homes at the
    // origin (NPC.cpp:658).
    expect(mission.npcs[0].homeSystem).toBe('Origin');
    expect(mission.npcs[1].homeSystem).toBe('Origin');
    // The pinned blocks keep their system (Midgard [2] :1309).
    const midgard = parseMission(introMission('Midgard Intro [2 Interceptor]'), new ConditionsStore());
    midgard.instantiateNPCs('Origin', 'Destination');
    expect(midgard.npcs[0].homeSystem).toBe('Tania Australis');
    expect(midgard.npcs[1].homeSystem).toBe('Origin');
  });
});

describe('NPC semantics (synthetic)', () => {
  it('warns on the conflicting objective combinations (NPC.cpp:116-121)', () => {
    const warnings: string[] = [];
    npcBlock('save kill', [], m => warnings.push(m));
    expect(warnings).toContain('Conflicting NPC mission objective to save and destroy or capture.');
    warnings.length = 0;
    npcBlock('save capture', [], m => warnings.push(m));
    expect(warnings).toContain('Conflicting NPC mission objective to save and destroy or capture.');
    warnings.length = 0;
    npcBlock('evade accompany', [], m => warnings.push(m));
    expect(warnings).toContain('NPC mission objective to accompany and evade is synonymous with kill.');
    warnings.length = 0;
    npcBlock('evade kill', [], m => warnings.push(m));
    expect(warnings).toContain('Redundant NPC mission objective to evade and destroy or capture.');
    // A clean block warns nothing.
    warnings.length = 0;
    npcBlock('save', [], m => warnings.push(m));
    expect(warnings).toEqual([]);
  });

  it('reads the objective tokens into the event bits (NPC.cpp:87-113)', () => {
    const npc = npcBlock(
      'kill board assist disable "scan cargo" "scan outfits" capture provoke evade accompany',
      [],
    );
    expect(npc.succeedIf).toBe(
      SHIP_EVENT.DESTROY | SHIP_EVENT.BOARD | SHIP_EVENT.ASSIST | SHIP_EVENT.DISABLE
      | SHIP_EVENT.SCAN_CARGO | SHIP_EVENT.SCAN_OUTFITS | SHIP_EVENT.CAPTURE | SHIP_EVENT.PROVOKE,
    );
    expect(npc.mustEvade).toBe(true);
    expect(npc.mustAccompany).toBe(true);
    // An unrecognized condition token warns with the reference's text.
    const warnings: string[] = [];
    npcBlock('fly nice', [], m => warnings.push(m));
    expect(warnings).toContain('Skipping unrecognized NPC completion condition "fly"');
  });

  it('the unspawned NPC ignores its objectives (NPC.cpp:522-527)', () => {
    // A block gated behind a condition that does not hold: it has not
    // spawned, so HasSucceeded is true and HasFailed false — the mission
    // behaves as if the NPC were not there.
    const conditions = new ConditionsStore();
    const npc = npcBlock('save', [
      '\tto spawn',
      '\t\thas "convoy ready"',
      '\tship "Freighter" "Slow Pole"',
    ], undefined, conditions);
    expect(npc.toSpawn.isEmpty()).toBe(false);
    expect(npc.passedSpawnConditions).toBe(false);
    npc.updateSpawning();
    expect(npc.checkedSpawnConditions).toBe(true);
    expect(npc.shouldSpawn()).toBe(false);
    expect(npc.hasSucceeded('Here')).toBe(true);
    expect(npc.hasFailed()).toBe(false);
    // A destroy on its ship fails nothing while unspawned.
    npc.do({ ship: npc.ships[0], type: SHIP_EVENT.DESTROY, actorIsPlayer: true }, 'Here');
    expect(npc.hasFailed()).toBe(false);
    // The condition passes: the latch holds and the gates come alive.
    conditions.add('convoy ready', 1);
    npc.updateSpawning();
    expect(npc.shouldSpawn()).toBe(true);
    expect(npc.hasFailed()).toBe(true);
    // A later condition change never un-spawns (NPC.cpp:402-408).
    conditions.add('convoy ready', -5);
    npc.updateSpawning();
    expect(npc.shouldSpawn()).toBe(true);
  });

  it('the spawn latch: empty conditions imply spawned; despawn latches too (NPC.cpp:399-415)', () => {
    // An empty toSpawn implies spawned at load (NPC.cpp:242-243).
    const bare = npcBlock('save', ['\tship "Freighter" "Horn of Plenty"']);
    expect(bare.passedSpawnConditions).toBe(true);
    expect(bare.shouldSpawn()).toBe(true);
    // A toDespawn that passes despawns the block: a despawned NPC neither
    // succeeds (by default — NPC.cpp:522-527) nor fails (:601-603).
    const conditions = new ConditionsStore();
    const despawnable = npcBlock('save', [
      '\tto despawn',
      '\t\thas "phase done"',
      '\tship "Freighter" "Gone Tomorrow"',
    ], undefined, conditions);
    despawnable.updateSpawning();
    expect(despawnable.shouldSpawn()).toBe(true);
    expect(despawnable.hasFailed()).toBe(false);
    conditions.add('phase done', 1);
    despawnable.updateSpawning();
    expect(despawnable.passedDespawnConditions).toBe(true);
    expect(despawnable.shouldSpawn()).toBe(false);
    expect(despawnable.hasFailed()).toBe(false);
    expect(despawnable.hasSucceeded('Here')).toBe(true);
    // The despawn allowance only shifts the early-out: a despawnable block
    // that still owes a succeedIf bit reports succeeded when the caller
    // allows the shortcut (the default — NPC.cpp:524-527), and not when it
    // does not (NPC::Do's alreadySucceeded reads, NPC.cpp:471).
    const conditions2 = new ConditionsStore();
    const owed = npcBlock('disable', [
      '\tto despawn',
      '\t\thas "phase done"',
      '\tship "Bastion" "Late"',
    ], undefined, conditions2);
    conditions2.add('phase done', 1);
    owed.updateSpawning();
    expect(owed.passedDespawnConditions).toBe(true);
    expect(owed.hasSucceeded('Here')).toBe(true);
    expect(owed.hasSucceeded('Here', false)).toBe(false);
  });

  it('accompany: the ship must be present and mobile (NPC.cpp:537-563)', () => {
    const npc = npcBlock('accompany save', ['\tship "Freighter" "Faithful"']);
    const ship = npc.ships[0];
    // Present and mobile: succeeded.
    ship.system = 'Here';
    expect(npc.hasSucceeded('Here')).toBe(true);
    // Left behind in another system: not yet.
    ship.system = 'Elsewhere';
    expect(npc.hasSucceeded('Here')).toBe(false);
    // A ship with no system at all counts as present (NPC.cpp:556-559).
    ship.system = null;
    expect(npc.hasSucceeded('Here')).toBe(true);
    // Destroyed: it "has either succeeded or no longer counts" — the block
    // is failed by the save bit, but the presence loop skips it (NPC.cpp:
    // 546-548).
    npc.do({ ship, type: SHIP_EVENT.DESTROY, actorIsPlayer: false }, 'Here');
    expect(npc.hasFailed()).toBe(true);
    // IsLeftBehind (the stopover gate, Mission.cpp:1272-1276): a failed or
    // absent accompanied ship is left behind.
    expect(npc.isLeftBehind('Here')).toBe(true);
    const alive = npcBlock('accompany', ['\tship "Freighter" "Faithful"']);
    alive.ships[0].system = 'Elsewhere';
    expect(alive.isLeftBehind('Here')).toBe(true);
    alive.ships[0].system = 'Here';
    expect(alive.isLeftBehind('Here')).toBe(false);
    // A bare block is never "left behind".
    expect(npcBlock('save', []).isLeftBehind('Here')).toBe(false);
  });

  it('evade: the ship must be gone, destroyed or immobile (NPC.cpp:537-563)', () => {
    const npc = npcBlock('evade', ['\tship "Sparrow" "Slippery"']);
    const ship = npc.ships[0];
    // Present and mobile: not yet succeeded.
    ship.system = 'Here';
    expect(npc.hasSucceeded('Here')).toBe(false);
    // Gone: succeeded.
    ship.system = 'Elsewhere';
    expect(npc.hasSucceeded('Here')).toBe(true);
    // Present but disabled: immobile, counts as evaded.
    ship.system = 'Here';
    npc.do({ ship, type: SHIP_EVENT.DISABLE, actorIsPlayer: true }, 'Here');
    expect(npc.hasSucceeded('Here')).toBe(true);
  });

  it('the succeedIf bits decide completion when there are any (NPC.cpp:565-571)', () => {
    const npc = npcBlock('disable', ['\tship "Bastion" "Hammer of Thor"']);
    const ship = npc.ships[0];
    // Nothing recorded yet: the ship owes the bit.
    expect(npc.hasSucceeded('Here')).toBe(false);
    // The bit lands: succeeded.
    npc.do({ ship, type: SHIP_EVENT.DISABLE, actorIsPlayer: true }, 'Here');
    expect(npc.hasSucceeded('Here')).toBe(true);
    // The destroy-while-owing rule (NPC.cpp:610-613): a ship destroyed
    // before performing its action fails the block.
    const killer = npcBlock('disable', ['\tship "Bastion" "Hammer of Thor"']);
    killer.do({ ship: killer.ships[0], type: SHIP_EVENT.DESTROY, actorIsPlayer: true }, 'Here');
    expect(killer.hasFailed()).toBe(true);
  });

  it('NPC::Do: the player filter, the ASSIST-clears-DISABLE rule, the transitions (NPC.cpp:445-518)', () => {
    // "scan cargo" is one token — the data quotes it (NPC.cpp:100).
    const npc = npcBlock('"scan cargo"', ['\tship "Starling" "Finder"']);
    const ship = npc.ships[0];
    // A non-player-originated scan does not count (NPC.cpp:481-484).
    const result = npc.do({ ship, type: SHIP_EVENT.SCAN_CARGO, actorIsPlayer: false }, 'Here');
    expect(result.handled).toBe(true);
    expect(ship.events & SHIP_EVENT.SCAN_CARGO).toBe(0);
    expect(npc.hasSucceeded('Here')).toBe(false);
    // The player's scan does.
    const playerScan = npc.do({ ship, type: SHIP_EVENT.SCAN_CARGO, actorIsPlayer: true }, 'Here');
    expect(ship.events & SHIP_EVENT.SCAN_CARGO).toBeTruthy();
    expect(playerScan.succeededNow).toBe(true);
    // An event on a ship outside this NPC is not handled (the Mission::Do
    // scan, Mission.cpp:1479-1487).
    const other = new NpcShip('Freighter', 'Stranger');
    expect(npc.do({ ship: other, type: SHIP_EVENT.DESTROY, actorIsPlayer: true }, 'Here').handled).toBe(false);
    // ASSIST clears the ship's DISABLE (NPC.cpp:474-475).
    const assist = npcBlock('assist', ['\tship "Freighter" "Adrift"']);
    assist.do({ ship: assist.ships[0], type: SHIP_EVENT.DISABLE, actorIsPlayer: false }, 'Here');
    expect(assist.ships[0].events & SHIP_EVENT.DISABLE).toBeTruthy();
    assist.do({ ship: assist.ships[0], type: SHIP_EVENT.ASSIST, actorIsPlayer: true }, 'Here');
    expect(assist.ships[0].events & SHIP_EVENT.DISABLE).toBe(0);
    // A CAPTURE counts as a destroy too (NPC.cpp:455-467 — the copy swap
    // reduces to the bit fold; this build has no capture).
    const capture = npcBlock('save', ['\tship "Freighter" "Prize"']);
    capture.do({ ship: capture.ships[0], type: SHIP_EVENT.CAPTURE, actorIsPlayer: true }, 'Here');
    expect(capture.hasFailed()).toBe(true);
  });

  it('carries the body keys the grammar states (NPC.cpp:123-246)', () => {
    const root = parseData([
      'npc',
      '\tgovernment Pirate',
      '\tpersonality plunders entering',
      '\tship "Sparrow" "Nameless"',
      '\tship "Fury"',
      '\tfleet "Pirate Attack" 2',
      '\tplanet "Some Planet"',
      '\tsystem "Mirzam"',
      '\tconversation "some conversation"',
      '\ton destroy',
      '\t\tpayment 100',
      '\ton encounter',
      '\t\tdialog `Hello.`',
    ].join('\n'));
    const warnings: string[] = [];
    const parsed = parseNPC(root.children[0], new ConditionsStore(), m => warnings.push(m));
    expect(parsed.government).toBe('Pirate');
    expect(parsed.personality).toEqual(['plunders', 'entering']);
    expect(parsed.ships.map(s => [s.model, s.givenName])).toEqual([['Sparrow', 'Nameless'], ['Fury', '']]);
    expect(parsed.fleets).toEqual([{ name: 'Pirate Attack', count: 2, custom: null }]);
    expect(parsed.planet).toBe('Some Planet');
    expect(parsed.system).toBe('Mirzam');
    expect(parsed.conversationName).toBe('some conversation');
    // The on-trigger actions parse into GameActions (the NPCAction →
    // MissionAction → GameAction chain): the `payment` and the `dialog`
    // keys land where the reference's NPCAction carries them.
    expect(parsed.actions.map(a => a.trigger)).toEqual(['destroy', 'encounter']);
    expect(parsed.actions[0].action.payment).toBe(100);
    expect(parsed.actions[1].action.dialog.isEmpty()).toBe(false);
    expect(parsed.actions.every(a => !a.triggered)).toBe(true);
    expect(warnings).toEqual([]);

    // The keys this build does not model warn rather than drop silently.
    // ("cargo settings" is one quoted token in the data — derelicts.txt:68.)
    const odd = parseData([
      'npc',
      '\tuuid 12345',
      '\t"cargo settings"',
      '\t\t"asteroids" 5',
      '\ton warp',
      '\t\tdialog `x`',
    ].join('\n'));
    const oddWarnings: string[] = [];
    parseNPC(odd.children[0], new ConditionsStore(), m => oddWarnings.push(m));
    expect(oddWarnings.some(w => w.includes('uuid'))).toBe(true);
    expect(oddWarnings.some(w => w.includes('cargo settings'))).toBe(true);
    expect(oddWarnings.some(w => w.includes('unrecognized'))).toBe(true);
  });

  it('carries the block-form personality (Personality.cpp:137-165)', () => {
    // The reference's Load parses the block's inline tokens (:143-144) and
    // every child that is not a "confusion" child — a confusion child is
    // parsed separately into a Confusion object (:147-155), every other
    // child's tokens are trait tokens (:156-161). This build carries the
    // tokens (the Personality catalog resolves them); a confusion child
    // contributes nothing (this build models no confusion — Personality.ts
    // header).
    const root = parseData([
      'npc',
      '\tpersonality plunders entering',
      '\t\tconfusion "militia"',
      '\t\tcoward secretive',
    ].join('\n'));
    const parsed = parseNPC(root.children[0], new ConditionsStore());
    expect(parsed.personality).toEqual(['plunders', 'entering', 'coward', 'secretive']);

    // The real block-form data with a confusion SUB-block — the avgi first
    // contact's npc (avgi 0 first contact.txt:168): the confusion's
    // parameter tokens are not traits and must not reach the list.
    const findNpcWithPersonalityChildren = (file: string): DataNode => {
      const nodeRoot = parseData(readFileSync(file, 'utf8'));
      const found: DataNode[] = [];
      const visit = (n: DataNode): void => {
        if (n.tokenOr(0) === 'npc' && (n.children ?? []).some(
          c => c.tokenOr(0) === 'personality' && c.children.length > 0)) found.push(n);
        for (const c of n.children ?? []) visit(c);
      };
      for (const c of nodeRoot.children) visit(c);
      expect(found.length).toBeGreaterThan(0);
      return found[0];
    };
    const avgiNpc = parseNPC(
      findNpcWithPersonalityChildren('endless-sky/data/avgi/avgi 0 first contact.txt'),
      new ConditionsStore());
    expect(avgiNpc.personality).toEqual(['coward', 'secretive', 'uninterested', 'vindictive']);
    // The catalog resolves the carried tokens with no unknown-token warnings.
    const avgiWarnings: string[] = [];
    const persona = new Personality(avgiNpc.personality, m => avgiWarnings.push(m));
    expect(avgiWarnings).toEqual([]);
    expect(persona.isCoward()).toBe(true);
    expect(persona.isVindictive()).toBe(true);

    // The named-confusion form (gegno I corroboration.txt:151 — `personality
    // heroic vindictive staying uninterested` with a `confusion "militia"`
    // child): the traits carry, the confusion child drops.
    const gegnoNpc = parseNPC(
      findNpcWithPersonalityChildren('endless-sky/data/gegno/gegno I corroboration.txt'),
      new ConditionsStore());
    expect(gegnoNpc.personality).toEqual(['heroic', 'vindictive', 'staying', 'uninterested']);
  });

  it('the to spawn / to despawn conditions parse (NPC.cpp:161-170)', () => {
    const root = parseData([
      'npc',
      '\tship "Freighter" "Conditional"',
      '\tto spawn',
      '\t\thas "ships: Freighter"',
      '\tto despawn',
      '\t\tnot "flagship: Conditional"',
    ].join('\n'));
    const npc = parseNPC(root.children[0], new ConditionsStore());
    expect(npc.toSpawn.isEmpty()).toBe(false);
    expect(npc.toDespawn.isEmpty()).toBe(false);
    expect(npc.passedSpawnConditions).toBe(false);
  });

  it('the on-trigger action fires through the sink once (NPCAction.cpp:82-90)', () => {
    const root = parseData([
      'npc',
      '\tship "Sparrow" "Trigger"',
      '\ton destroy',
      '\t\tpayment 100',
    ].join('\n'));
    const fired: { trigger: string; payment: number }[] = [];
    const npc = parseNPC(root.children[0], new ConditionsStore());
    npc.onAction = (action, trigger) => fired.push({ trigger, payment: action.payment });
    npc.do({ ship: npc.ships[0], type: SHIP_EVENT.DESTROY, actorIsPlayer: true }, 'Here');
    expect(fired).toEqual([{ trigger: 'destroy', payment: 100 }]);
    // All actions are one-time-use: the latch holds, a second destroy does
    // not run the action again (and the first-destroy dedup, NPC.cpp:
    // 741-745, keeps the repeat event off the trigger set as well).
    npc.do({ ship: npc.ships[0], type: SHIP_EVENT.DESTROY, actorIsPlayer: true }, 'Here');
    expect(fired.length).toBe(1);
    // No sink wired: the fire is still consumed (the latch flips), no
    // effect runs — the headless gates do not throw on a held action.
    const headless = parseNPC(root.children[0], new ConditionsStore());
    headless.do({ ship: headless.ships[0], type: SHIP_EVENT.DESTROY, actorIsPlayer: true }, 'Here');
    expect(headless.actions[0].triggered).toBe(true);
  });
});
// --- wave 3A: the fleets and the on-trigger actions --------------------------
//
// The intro line carries neither a `fleet` block nor an `on <trigger>` action
// (measured: the 8 intro blocks use government/personality/ship/system keys
// only) — so the mechanics are pinned against the reference's OWN data that
// does carry them: the job files' fleet specs (stock by name with counts and
// custom definitions), the Mereti observation's hull-counted custom fleets,
// the Heliarch drill's destroy/board/capture actions, and the whole-tree
// reach. The dispatch rules themselves (the all-ships gate, the capture
// exclusion, the first-destroy dedup, the one-shot latch) are synthetic —
// the data exercises a subset.

const JOBS_FILE = 'endless-sky/data/human/jobs.txt';
const FLEETS_FILE = 'endless-sky/data/human/fleets.txt';
const HELIARCH_FILE = 'endless-sky/data/coalition/heliarch intro.txt';
const MERETI_FILE = 'endless-sky/data/wanderer/wanderers middle.txt';

function missionNode(file: string, name: string): DataNode {
  const root = parseData(readFileSync(file, 'utf8'));
  const node = root.children.find(n => n.tokenOr(0) === 'mission' && n.tokenOr(1) === name);
  if (!node) throw new Error(`mission "${name}" not found in ${file}`);
  return node;
}

// The stock fleet definition the job files reference, parsed from the real
// fleet file (the reference loads the faction files into GameData::Fleets()).
function northernPirateDef(): FleetDefinition {
  const root = parseData(readFileSync(FLEETS_FILE, 'utf8'));
  const node = root.children.find(n => n.tokenOr(0) === 'fleet' && n.tokenOr(1) === 'Small Northern Pirates');
  if (!node) throw new Error('fleet "Small Northern Pirates" not found in human/fleets.txt');
  return parseFleetNode(node);
}

const ESCORT_MISSION = 'Escort (Medium, Northern, Dangerous Destination)';

describe('The fleet specs in the reference\'s data (NPC.cpp:222-243)', () => {
  it('the job files\' escort mission carries stock specs with counts and a custom one', () => {
    const mission = parseMission(missionNode(JOBS_FILE, ESCORT_MISSION), new ConditionsStore());
    expect(mission.npcs.length).toBe(5);
    // The four pirate blocks: stock specs, the last one doubled.
    for (const npc of mission.npcs.slice(0, 4)) {
      expect(npc.fleets.length).toBe(1);
      expect(npc.fleets[0].name).toBe('Small Northern Pirates');
      expect(npc.fleets[0].custom).toBeNull();
    }
    expect(mission.npcs.slice(0, 3).every(npc => npc.fleets[0].count === 1)).toBe(true);
    expect(mission.npcs[3].fleets[0].count).toBe(2);
    // The escort block: the custom definition (names phrase + one variant).
    const escort = mission.npcs[4];
    expect(escort.fleets.length).toBe(1);
    expect(escort.fleets[0].custom).not.toBeNull();
    expect(escort.fleets[0].count).toBe(1);
    expect(escort.fleets[0].custom!.namesPhrase).toBe('civilian');
    expect(escort.fleets[0].custom!.variants)
      .toEqual([{ weight: 1, ships: [{ name: 'Freighter', count: 1 }] }]);
    // No `ship` lines anywhere: every hull comes from a fleet.
    for (const npc of mission.npcs) expect(npc.ships.length).toBe(0);
  });

  it('expands the specs into ships — variant draws, counts, the latch, the home system', () => {
    const mission = parseMission(missionNode(JOBS_FILE, ESCORT_MISSION), new ConditionsStore());
    const def = northernPirateDef();
    const defs = new Map([[def.name, def]]);
    // rand 0 draws the first variant every time — "Sparrow" (weight 5).
    const rand = () => 0;
    const known = () => true;
    mission.npcs[0].homeSystem = 'Home';
    expect(mission.npcs[0].expandFleets({ defs, isKnownModel: known, rand })).toBe(1);
    expect(mission.npcs[0].ships.map(s => [s.model, s.fleet])).toEqual([['Sparrow', def]]);
    // The ships start in the block's home system (NPC.cpp:677-695 — "ships
    // should either enter the system or start out there").
    expect(mission.npcs[0].ships[0].system).toBe('Home');
    // The doubled block draws twice — two copies of the fleet, one ship each.
    mission.npcs[3].homeSystem = 'Home';
    expect(mission.npcs[3].expandFleets({ defs, isKnownModel: known, rand })).toBe(2);
    expect(mission.npcs[3].ships.map(s => s.model)).toEqual(['Sparrow', 'Sparrow']);
    // The custom block expands its own definition (the defs map is ignored).
    const escort = mission.npcs[4];
    expect(escort.expandFleets({ defs: new Map(), isKnownModel: known, rand })).toBe(1);
    expect(escort.ships.map(s => [s.model, s.fleet]))
      .toEqual([['Freighter', escort.fleets[0].custom]]);
    // Latched: a second pass adds nothing (the draws must not re-roll).
    expect(mission.npcs[0].expandFleets({ defs, isKnownModel: known, rand })).toBe(0);
    expect(mission.npcs[0].ships.length).toBe(1);
  });

  it('draws the given names through the hook and refills <npc> after expanding', () => {
    const mission = parseMission(missionNode(JOBS_FILE, ESCORT_MISSION), new ConditionsStore());
    mission.instantiateNPCs('Origin', 'Destination');
    // No `ship` lines: the accept-time fill found no ships — <npc> unset.
    expect(mission.npcSubs.has('<npc>')).toBe(false);
    const def = northernPirateDef();
    const defs = new Map([[def.name, def]]);
    for (const npc of mission.npcs)
      npc.expandFleets({
        defs,
        isKnownModel: () => true,
        drawName: (d, model) => `${d.namesPhrase || 'unnamed'} ${model}`,
        rand: () => 0,
      });
    // The reference fills "<npc>" AFTER the conversion (NPC.cpp:703-708 —
    // the last block with ships wins): the escort block's Freighter fronts it.
    for (const npc of mission.npcs) npc.fillSubstitutions(mission.npcSubs);
    expect(mission.npcSubs.get('<npc>')).toBe('civilian Freighter');
    expect(mission.npcSubs.get('<npc model>')).toBe('Freighter');
    // The pirate blocks drew through the fleet's names phrase.
    expect(mission.npcs[0].ships[0].givenName).toBe('pirate Sparrow');
  });

  it('expands the Mereti custom definitions with their hull counts', () => {
    const mission = parseMission(missionNode(MERETI_FILE, 'Wanderers: Mereti Observation'), new ConditionsStore());
    expect(mission.npcs.length).toBe(2);
    // Variant::Load repeats a hull its count times (Variant.cpp:41-47).
    const added = mission.npcs.map(npc =>
      npc.expandFleets({ defs: new Map(), isKnownModel: () => true, rand: () => 0 }));
    // Block 0: "Kar Ik Vot 349" ×1 + "Met Par Tek 53" ×3 = 4;
    // block 1: "Model 64" ×1 + "Model 32" ×2 + "Model 16" ×5 = 8.
    expect(added).toEqual([4, 8]);
    expect(mission.npcs[0].ships.map(s => s.model)).toEqual([
      'Kar Ik Vot 349', 'Met Par Tek 53', 'Met Par Tek 53', 'Met Par Tek 53',
    ]);
    expect(mission.npcs[1].ships.map(s => s.model)).toEqual([
      'Model 64', 'Model 32', 'Model 32', 'Model 16', 'Model 16', 'Model 16', 'Model 16', 'Model 16',
    ]);
    // The ships carry the fleet definition they drew from — the given-name
    // phrase reads it at spawn (Fleet.cpp:524-528).
    expect(mission.npcs[0].ships[0].fleet!.namesPhrase).toBe('kor sestor');
    expect(mission.npcs[1].ships[0].fleet!.namesPhrase).toBe('kor mereti');
  });

  it('skips what the reference skips — unknown fleets, unknown models, no variants', () => {
    const warnings: string[] = [];
    const unknown = npcBlock('', ['\tship "Sparrow" "Named"', '\tfleet "No Such Fleet"'], m => warnings.push(m));
    expect(unknown.expandFleets({ defs: new Map(), isKnownModel: () => true, rand: () => 0 })).toBe(0);
    expect(warnings.some(w => w.includes('No Such Fleet'))).toBe(true);
    // An unknown model is skipped with the reference's warning text
    // (Fleet.cpp:513-518); a known one joins the block's ships, × its count.
    const def: FleetDefinition = {
      name: 'Test Fleet',
      government: 'Republic',
      variants: [{ weight: 1, ships: [{ name: 'Ghost Hull', count: 2 }, { name: 'Shuttle', count: 1 }] }],
      personality: [], namesPhrase: '', fighterNames: '', fighterPersonality: null,
    };
    const second = npcBlock('', ['\tfleet "Test Fleet"'], m => warnings.push(m));
    expect(second.expandFleets({
      defs: new Map([['Test Fleet', def]]),
      isKnownModel: (name) => name === 'Shuttle',
      rand: () => 0,
    })).toBe(1);
    expect(second.ships.map(s => s.model)).toEqual(['Shuttle']);
    expect(warnings.some(w => w.includes('Skipping invalid ship model "Ghost Hull" in fleet "Test Fleet".'))).toBe(true);
    // A count of 0 still places one copy (NPC.cpp:238-241 — the else arm).
    const zero = npcBlock('', ['\tfleet "Test Fleet" 0'], m => warnings.push(m));
    expect(zero.expandFleets({
      defs: new Map([['Test Fleet', def]]),
      isKnownModel: (name) => name === 'Shuttle',
      rand: () => 0,
    })).toBe(1);
    // A fleet with no variants places nothing, silently (Fleet.cpp:387-388).
    const empty: FleetDefinition = { ...def, variants: [] };
    const bare = npcBlock('', ['\tfleet "Test Fleet"'], m => warnings.push(m));
    bare.fleets = [{ name: 'Test Fleet', count: 1, custom: empty }];
    expect(bare.expandFleets({ defs: new Map(), isKnownModel: () => true, rand: () => 0 })).toBe(0);
  });

  it('the measured reach across the tree: 902 fleet blocks, 94 on-trigger blocks', () => {
    // The 2026-12-06 measurement over the registry's file manifest (the 83
    // mission files of the 2347-entry tree): 1211 npc blocks; 902 carry
    // `fleet` specs (661 of those lines custom definitions; 900 of the
    // fleet blocks carry no `ship` line at all); 94 carry `on <trigger>`
    // actions — 104 blocks, no block repeating a trigger (the merge is
    // then unobservable in the data) and none carrying `triggered`.
    let npcBlocks = 0;
    let withFleet = 0;
    let customLines = 0;
    let withOn = 0;
    let onBlocks = 0;
    let dupTrigger = 0;
    let triggeredKeys = 0;
    for (const file of REGISTRY_FILES) {
      const root = parseData(readFileSync('endless-sky/' + file, 'utf8'));
      for (const node of root.children) {
        if (node.tokenOr(0) !== 'mission') continue;
        for (const npc of node.children) {
          if (npc.tokenOr(0) !== 'npc') continue;
          npcBlocks += 1;
          const triggers: string[] = [];
          let fleet = false;
          let on = false;
          for (const child of npc.children) {
            const key = child.tokenOr(0);
            if (key === 'fleet') {
              fleet = true;
              if (child.hasChildren()) customLines += 1;
            } else if (key === 'on') {
              on = true;
              onBlocks += 1;
              triggers.push(child.tokenOr(1));
              if (child.children.some(c => c.tokenOr(0) === 'triggered')) triggeredKeys += 1;
            }
          }
          if (fleet) withFleet += 1;
          if (on) withOn += 1;
          if (new Set(triggers).size !== triggers.length) dupTrigger += 1;
        }
      }
    }
    expect(npcBlocks).toBe(1211);
    expect(withFleet).toBe(902);
    expect(customLines).toBe(661);
    expect(withOn).toBe(94);
    expect(onBlocks).toBe(104);
    expect(dupTrigger).toBe(0);
    expect(triggeredKeys).toBe(0);
  });
});

describe('The DoActions dispatch (NPC.cpp:723-796)', () => {
  it('the all-ships rule: every ship must be affected (NPC.cpp:783-791)', () => {
    const npc = npcBlock('kill', [
      '\tship "Sparrow" "One"',
      '\tship "Sparrow" "Two"',
      '\ton destroy',
      '\t\tpayment 100',
    ]);
    const fired: string[] = [];
    npc.onAction = (_action, trigger) => fired.push(trigger);
    npc.do({ ship: npc.ships[0], type: SHIP_EVENT.DESTROY, actorIsPlayer: true }, 'Here');
    expect(fired).toEqual([]);
    npc.do({ ship: npc.ships[1], type: SHIP_EVENT.DESTROY, actorIsPlayer: true }, 'Here');
    expect(fired).toEqual(['destroy']);
  });

  it('a captured ship excludes the destroy trigger; kill still fires (NPC.cpp:772-776)', () => {
    const npc = npcBlock('', [
      '\tship "Sparrow" "One"',
      '\tship "Sparrow" "Two"',
      '\ton destroy',
      '\t\tpayment 1',
      '\ton kill',
      '\t\tpayment 2',
    ]);
    const fired: string[] = [];
    npc.onAction = (_action, trigger) => fired.push(trigger);
    // Capture the first ship (the fold records CAPTURE|DESTROY): the kill
    // trigger's all-ships gate fails on the untouched second ship.
    npc.do({ ship: npc.ships[0], type: SHIP_EVENT.CAPTURE, actorIsPlayer: true }, 'Here');
    expect(fired).toEqual([]);
    // Destroy the second: the destroy trigger's exclusion sees the capture
    // (it will not run), the kill requirement (CAPTURE|DESTROY, nonzero)
    // holds on both ships — kill fires.
    npc.do({ ship: npc.ships[1], type: SHIP_EVENT.DESTROY, actorIsPlayer: true }, 'Here');
    expect(fired).toEqual(['kill']);
  });

  it('the first-destroy dedup: a repeat destroy event fires nothing (NPC.cpp:741-745)', () => {
    const npc = npcBlock('', [
      '\tship "Sparrow" "One"',
      '\ton destroy',
      '\t\tpayment 1',
    ]);
    const fired: string[] = [];
    npc.onAction = (_action, trigger) => fired.push(trigger);
    // The ship already carries a destroy scar (the save's shipEvents
    // entry): the event adds no new bit, so the DESTROY bit comes off the
    // trigger set — the action never runs. This is the dedup, not the
    // one-shot latch: the latch is still unflipped.
    npc.ships[0].hasEvents = true;
    npc.ships[0].events |= SHIP_EVENT.DESTROY;
    npc.do({ ship: npc.ships[0], type: SHIP_EVENT.DESTROY, actorIsPlayer: true }, 'Here');
    expect(fired).toEqual([]);
    expect(npc.actions[0].triggered).toBe(false);
  });

  it('provoke fires on one ship and on a non-player origin (NPC.cpp:783-791, :739)', () => {
    const npc = npcBlock('', [
      '\tship "Sparrow" "One"',
      '\tship "Sparrow" "Two"',
      '\ton provoke',
      '\t\tpayment 1',
    ]);
    const fired: string[] = [];
    npc.onAction = (_action, trigger) => fired.push(trigger);
    // Provoke skips the all-ships rule — one ship's event fires it — and
    // the dispatch reads the event's raw bits: a non-player provoke is
    // stripped from the RECORD (NPC.cpp:481-484) but still dispatches.
    npc.do({ ship: npc.ships[0], type: SHIP_EVENT.PROVOKE, actorIsPlayer: false }, 'Here');
    expect(fired).toEqual(['provoke']);
    expect(npc.ships[0].events & SHIP_EVENT.PROVOKE).toBe(0);
  });

  it('kill fires on a capture alone (NPC.cpp:734 — CAPTURE → {CAPTURE, KILL})', () => {
    const npc = npcBlock('', [
      '\tship "Sparrow" "One"',
      '\ton kill',
      '\t\tpayment 1',
    ]);
    const fired: string[] = [];
    npc.onAction = (_action, trigger) => fired.push(trigger);
    npc.do({ ship: npc.ships[0], type: SHIP_EVENT.CAPTURE, actorIsPlayer: true }, 'Here');
    expect(fired).toEqual(['kill']);
  });

  it('the encounter trigger never fires — nothing posts the bit (ShipEvent.h:69-70)', () => {
    const npc = npcBlock('', [
      '\tship "Sparrow" "One"',
      '\ton encounter',
      '\t\tpayment 1',
    ]);
    const fired: string[] = [];
    npc.onAction = (_action, trigger) => fired.push(trigger);
    for (const type of [SHIP_EVENT.ASSIST, SHIP_EVENT.DESTROY, SHIP_EVENT.PROVOKE, SHIP_EVENT.DISABLE])
      npc.do({ ship: npc.ships[0], type, actorIsPlayer: true }, 'Here');
    expect(fired).toEqual([]);
    expect(npc.actions[0].triggered).toBe(false);
  });

  it('same-trigger blocks merge into one action; the `triggered` key pre-latches', () => {
    const root = parseData([
      'npc',
      '\tship "Sparrow" "One"',
      '\ton destroy',
      '\t\tpayment 100',
      '\ton destroy',
      '\t\tpayment 50',
      '\t\tset "fired once"',
      '\ton board',
      '\t\ttriggered',
      '\t\tpayment 7',
    ].join('\n'));
    const npc = parseNPC(root.children[0], new ConditionsStore());
    // The reference accumulates same-trigger blocks into one NPCAction
    // (NPC.cpp:192 — npcActions[trigger].Load appends): one action, the
    // children in document order, the payments summing.
    expect(npc.actions.length).toBe(2);
    expect(npc.actions[0].trigger).toBe('destroy');
    expect(npc.actions[0].action.payment).toBe(150);
    expect(npc.actions[0].action.conditions.assignments.length).toBe(1);
    // The `triggered` child pre-latches (NPCAction.cpp:47-48): the board
    // action never runs.
    expect(npc.actions[1].triggered).toBe(true);
    const fired: string[] = [];
    npc.onAction = (action, trigger) => fired.push(`${trigger}:${action.payment}`);
    npc.do({ ship: npc.ships[0], type: SHIP_EVENT.DESTROY, actorIsPlayer: true }, 'Here');
    npc.do({ ship: npc.ships[0], type: SHIP_EVENT.BOARD, actorIsPlayer: true }, 'Here');
    expect(fired).toEqual(['destroy:150']);
  });

  it('the fired-action latch rides the save (NPC.cpp:310-311 → NPCAction.cpp:58-69)', () => {
    const lines = [
      '\tship "Sparrow" "One"',
      '\ton destroy',
      '\t\tpayment 1',
      '\ton board',
      '\t\tpayment 2',
    ];
    const npc = npcBlock('', lines);
    npc.do({ ship: npc.ships[0], type: SHIP_EVENT.BOARD, actorIsPlayer: true }, 'Here');
    const state = npc.serializeState();
    expect(state.firedActions).toEqual(['board']);
    // A re-parse restores the actions un-fired; the state re-latches by
    // trigger name — the latched board stays latched, the destroy fires.
    const restored = npcBlock('', lines);
    restored.applyState(state);
    expect(restored.actions[0].triggered).toBe(false);
    expect(restored.actions[1].triggered).toBe(true);
    const fired: string[] = [];
    restored.onAction = (_action, trigger) => fired.push(trigger);
    restored.do({ ship: restored.ships[0], type: SHIP_EVENT.DESTROY, actorIsPlayer: true }, 'Here');
    restored.do({ ship: restored.ships[0], type: SHIP_EVENT.BOARD, actorIsPlayer: true }, 'Here');
    expect(fired).toEqual(['destroy']);
  });
});

describe('The on-trigger actions in the reference\'s data (Heliarch Drills 3)', () => {
  const STARTS_FILE = 'endless-sky/data/starts.txt';

  // The real default start (starts.txt): the mission gates read none of the
  // fleet and no conditions but the ones the action itself writes.
  function defaultScenario(): StartConditions {
    const root = parseData(readFileSync(STARTS_FILE, 'utf8'));
    const node = root.children.find(n => n.tokens[0] === 'start' && n.tokens[1] === 'default');
    if (!node) throw new Error('default scenario not found');
    const conditions = new ConditionsStore();
    const start = StartConditions.load(node, new ConditionsStore(), conditions);
    start.setState();
    return start;
  }

  function heliarchMission(): Mission {
    return parseMission(missionNode(HELIARCH_FILE, 'Heliarch Drills 3'), new ConditionsStore());
  }

  it('the three actions parse with their fail, reputation and dialog content', () => {
    const mission = heliarchMission();
    expect(mission.npcs.length).toBe(1);
    const npc = mission.npcs[0];
    // `npc disable save`: disable it, keep it alive.
    expect(npc.succeedIf & SHIP_EVENT.DISABLE).toBeTruthy();
    expect(npc.failIf & SHIP_EVENT.DESTROY).toBeTruthy();
    expect(npc.actions.map(a => a.trigger)).toEqual(['destroy', 'board', 'capture']);
    // destroy and board: a bare `fail` (failCaller — the mission owning the
    // action fails) + the two reputation writes + the dialog.
    for (const index of [0, 1]) {
      const action = npc.actions[index].action;
      expect(action.failCaller).toBe(true);
      expect(action.failNames).toEqual([]);
      const store = new ConditionsStore();
      action.conditions.apply(store);
      expect(store.get('reputation: Heliarch')).toBe(-1000);
      expect(store.get('reputation: Coalition')).toBe(-1000);
      expect(action.dialog.isEmpty()).toBe(false);
    }
    // capture: the dialog alone.
    const capture = npc.actions[2].action;
    expect(capture.failCaller).toBe(false);
    expect(capture.dialog.isEmpty()).toBe(false);
    // The destroy dialog is the one the data states.
    expect(npc.actions[0].action.dialog.text(() => '')).toContain('final cries');
  });

  it('firing the actions runs them through the player — the mission fails, the Coalition turns', () => {
    const player = new PlayerInfo();
    player.new(defaultScenario(), new PilotProfile());
    player.setName('Elena', 'Voss');
    // The "reputation: " condition reads and writes the politics model (the
    // reference's provider, PlayerInfo.cpp:4724-4739 — Government::
    // Reputation/SetReputation delegate to GameData::GetPolitics), so the
    // writes below land there; the app wires the live politics the same way
    // (Game.wirePolitics).
    const gov = (name: string): GovernmentInfo => ({
      name,
      displayName: name,
      initialPlayerReputation: 0,
      defaultAttitude: 0,
      attitudeToward: new Map(),
      raidFleets: [],
    });
    const politics = new Politics(new Map([
      ['Heliarch', gov('Heliarch')],
      ['Coalition', gov('Coalition')],
    ]));
    player.politics = politics;
    const mission = heliarchMission();
    player.acceptMission(mission);
    expect(player.acceptedMissions).toContain(mission);
    // The view's wiring (FlightScreen.runNpcAction): the fired action runs
    // through the player's mission-action applier.
    const npc = mission.npcs[0];
    const firedTriggers: string[] = [];
    npc.onAction = (action, trigger) => {
      firedTriggers.push(trigger);
      player.applyMissionAction(mission, action);
    };
    // The destroy: failIf DESTROY fails the block, the bare `fail` fails
    // the mission (lifted from the accepted list), the reputation writes
    // land.
    const result = mission.doShipEvent(
      { ship: npc.ships[0], type: SHIP_EVENT.DESTROY, actorIsPlayer: true },
      player.systemName,
    );
    expect(result.handled).toBe(true);
    expect(result.failedNow).toBe(true);
    expect(firedTriggers).toEqual(['destroy']);
    expect(player.acceptedMissions).not.toContain(mission);
    // The two reputation writes landed in the model — and the condition
    // reads them back through the provider.
    expect(politics.reputation('Heliarch')).toBe(-1000);
    expect(politics.reputation('Coalition')).toBe(-1000);
    expect(player.conditions.get('reputation: Heliarch')).toBe(-1000);
    expect(player.conditions.get('reputation: Coalition')).toBe(-1000);
    // One-shot + dedup: a repeat destroy runs nothing (the latch holds and
    // the ship's destroy scar keeps the bit off the trigger set).
    mission.doShipEvent(
      { ship: npc.ships[0], type: SHIP_EVENT.DESTROY, actorIsPlayer: true },
      player.systemName,
    );
    expect(firedTriggers).toEqual(['destroy']);
    // The board fires its own action (also a fail — the mission is already
    // lifted, the fail half skips it); the capture fires the dialog alone.
    mission.doShipEvent(
      { ship: npc.ships[0], type: SHIP_EVENT.BOARD, actorIsPlayer: true },
      player.systemName,
    );
    mission.doShipEvent(
      { ship: npc.ships[0], type: SHIP_EVENT.CAPTURE, actorIsPlayer: true },
      player.systemName,
    );
    expect(firedTriggers).toEqual(['destroy', 'board', 'capture']);
    // And each stays latched.
    mission.doShipEvent(
      { ship: npc.ships[0], type: SHIP_EVENT.BOARD, actorIsPlayer: true },
      player.systemName,
    );
    expect(firedTriggers).toEqual(['destroy', 'board', 'capture']);
  });
});
