// The NPC model — the mission ship groups of the intro line, ported from
// the reference's NPC (endless-sky/source/NPC.h/.cpp). Two layers, mirroring
// the repo's test convention:
//
//   - the real data: the 8 intro-line npc blocks (the 4 escort convoys'
//     pirate + freighter pairs, the 4 adversary spawners) parsed out of the
//     reference's `human/intro missions.txt` — what the blocks declare and
//     what the gates make of it;
//   - synthetic cases for what the intro data cannot show: the conflicting
//     objective warnings (NPC.cpp:116-121), the toSpawn latch
//     (NPC.cpp:399-415), the accompany/evade presence rules
//     (NPC.cpp:537-563), the player-origin filter (NPC.cpp:481-484), the
//     held body keys.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import type { DataNode } from '../data/DataNode.ts';
import { ConditionsStore } from './ConditionsStore.ts';
import { parseMission } from './Mission.ts';
import { NPC, NpcShip, SHIP_EVENT, parseNPC } from './NPC.ts';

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
    expect(parsed.fleets).toEqual([{ name: 'Pirate Attack', count: 2 }]);
    expect(parsed.planet).toBe('Some Planet');
    expect(parsed.system).toBe('Mirzam');
    expect(parsed.conversationName).toBe('some conversation');
    expect(parsed.actions.map(a => a.trigger)).toEqual(['destroy', 'encounter']);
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

  it('the held on-trigger action warns once when its trigger fires', () => {
    const root = parseData([
      'npc',
      '\tship "Sparrow" "Trigger"',
      '\ton destroy',
      '\t\tpayment 100',
    ].join('\n'));
    const warnings: string[] = [];
    const npc = parseNPC(root.children[0], new ConditionsStore(), m => warnings.push(m));
    npc.onWarn = m => warnings.push(m);
    npc.do({ ship: npc.ships[0], type: SHIP_EVENT.DESTROY, actorIsPlayer: true }, 'Here');
    expect(warnings.some(w => w.includes('on-destroy'))).toBe(true);
    // Once per trigger, not per event.
    const count = warnings.length;
    npc.do({ ship: npc.ships[0], type: SHIP_EVENT.DESTROY, actorIsPlayer: true }, 'Here');
    expect(warnings.length).toBe(count);
  });
});