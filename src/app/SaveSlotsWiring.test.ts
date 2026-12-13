// The save-game wiring pins — the app-layer shapes the SaveLoad suites do
// not reach (the PoliticsWiring.test.ts source-pin idiom): the takeoff
// auto-save rides the takeoff handler, the mission `autosave` action saves
// at the conversation accept, the new-pilot flow binds its slot, and the
// menu's Continue/Load ride the slot registry. Plus the measured reach of
// the `autosave` action in the loaded mission set.
//
// What these pins do NOT measure: the screens' feel (the owner's eyes) and
// the browser's localStorage behaviour — the registry itself is pinned in
// src/game/SaveLoad.test.ts with injected storage.

import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const GAME = readFileSync('src/app/Game.ts', 'utf8');
const MENU = readFileSync('src/ui/MenuScreen.ts', 'utf8');
const SLOTS = readFileSync('src/ui/SaveSlotsScreen.ts', 'utf8');

describe('the takeoff auto-save (PlanetPanel::TakeOff semantics)', () => {
  it('the takeoff handler saves before the flight transition', () => {
    // The reference saves at TAKEOFF, not landing: PlanetPanel::TakeOff
    // calls player.Save() as its first act (PlanetPanel.cpp:601-604). The
    // takeoff save captures the whole visit — trading, missions, purchases.
    // SPEC-0042's flight check gates ahead of both: the reference's
    // TakeOffIfReady blocks a ship that cannot fly before TakeOff (and its
    // save) is ever reached (PlanetPanel.cpp:358-436).
    const start = GAME.indexOf('private async handleDepart()');
    expect(start).toBeGreaterThan(-1);
    const handler = GAME.slice(start, start + 1600);
    const checkAt = handler.indexOf('this.departureFlightCheck()');
    const saveAt = handler.indexOf('this.autoSave();');
    const takeOffAt = handler.indexOf('this.player.takeOff();');
    expect(checkAt).toBeGreaterThan(-1);
    expect(checkAt).toBeLessThan(saveAt);
    // The save rides the takeoff, before the flight transition — the saved
    // scene is the planet the ship is leaving (resumeScene at the menu).
    expect(saveAt).toBeLessThan(takeOffAt);
  });

  it('the blocked departure checks the fleet and returns to the menu', () => {
    // SPEC-0042: the check reads every owned ship's live outfit list
    // through the catalog and its hold's used tonnage; the conversation's
    // done returns to the planet menu — still landed, no save, no takeoff
    // (REQ-0042.1/.5).
    const checkStart = GAME.indexOf('private async departureFlightCheck()');
    expect(checkStart).toBeGreaterThan(-1);
    const check = GAME.slice(checkStart, checkStart + 900);
    expect(check).toContain('resolveOwnedOutfits(ship.outfits');
    expect(check).toContain('shipFlightCheck(ship.model, installed, cargoUsed)');
    const convStart = GAME.indexOf('private async showFlightCheckConversation(');
    expect(convStart).toBeGreaterThan(-1);
    const conv = GAME.slice(convStart, convStart + 1400);
    expect(conv).toContain('onDone: () => { this.showScreen(this.planetMenuScreen()); }');
    expect(conv).not.toContain('autoSave');
    expect(conv).not.toContain('takeOff');
  });

  it('the silent save is gated and writes the current slot', () => {
    // canAutoSave — the reference's CanBeSaved reading (PlayerInfo.cpp:
    // 5621-5624): no save without a bound slot, a loaded pilot, a system, and
    // a landed player (the resume scene — SPEC-0013, issue #29).
    expect(GAME).toContain('if (!canAutoSave(this.player, this.currentSlot, this.resumeScene)) return;');
    // Silent per the reference — the takeoff handler shows no save toast
    // (the reference's TakeOff just calls player.Save()).
    const start = GAME.indexOf('private async handleDepart()');
    const handler = GAME.slice(start, start + 1600);
    expect(handler).not.toContain('Game saved');
  });

  it('the manual save rides the same gate', () => {
    // The reference's CanBeSaved gates the manual save too: no save while not
    // landed (SPEC-0013, issue #29). saveGame routes through canAutoSave with
    // the resume scene, so an in-flight manual save is refused.
    expect(GAME).toContain('if (!canAutoSave(this.player, this.currentSlot, this.resumeScene))');
  });

  it('the manual save is refused in warp with a clear message', () => {
    // Issue #30 / SPEC-0026 REQ-0026.7 — the owner's decision (2026-12-10):
    // refuse saving during warp with a clear message, not the corrupted-save
    // alternative. The warp check stands ahead of the landed gate, and the
    // refusal reads as the menu's status (saveGame returns the message).
    expect(GAME).toContain('private saveGame(): string | null');
    expect(GAME).toContain('if (this.inWarp) return');
    expect(GAME).toContain('You cannot save while in warp — land at a planet first.');
    // The flight view reports its warp state; the app's flag drives the gate.
    expect(GAME).toContain('onWarpStateChange: (inWarp) => {');
    expect(GAME).toContain('private inWarp = false;');
    // The menu reports the refusal verbatim (null = saved).
    expect(MENU).toContain('const refusal = this.onSave();');
    expect(MENU).toContain('this.setStatus(refusal ??');
  });

  it('the interlude adds no date advance of its own', () => {
    // REQ-0026.8: the day between jumps advances at the system switch (the
    // onWarp handler's advanceDateWithDeadlineCheck), which the interlude
    // only delays — the interlude path itself advances no date. The switch
    // handler keeps its single advance (unchanged from before the interlude).
    const warpHandler = GAME.slice(GAME.indexOf('onWarp: (system, planetName, facingDeg, speed)'), GAME.indexOf('onWarp: (system, planetName, facingDeg, speed)') + 2200);
    expect(warpHandler).toContain('this.advanceDateWithDeadlineCheck();');
    // The interlude's expiry runs the same handover — no second date advance
    // is introduced anywhere in the flight view's interlude path.
    const FLIGHT = readFileSync('src/ui/FlightScreen.ts', 'utf8');
    const finish = FLIGHT.indexOf('private finishWarpInterlude()');
    expect(finish).toBeGreaterThan(-1);
    expect(FLIGHT.slice(finish, finish + 900)).not.toContain('advanceDate');
  });
});

describe('the mission autosave action', () => {
  it('the conversation accept saves a mission carrying `autosave`', () => {
    // The reference: PlayerInfo.cpp:2805 reads RecommendsAutosave at the
    // ACCEPT endpoint and :2822-2823 calls Autosave() — the parsed mission
    // key (Mission.cpp:238-239; this build's Mission.ts:1232-1233).
    expect(GAME).toContain('if (mission.autosave) this.autoSave();');
    // The job-board accept path does not autosave — the reference's
    // AcceptJob (PlayerInfo.cpp:2531-2547) has no Autosave call either.
    const jobStart = GAME.indexOf('private acceptAvailableJob(');
    const job = GAME.slice(jobStart, jobStart + 1200);
    expect(job).not.toContain('autoSave');
  });

  it('the autosave action reaches the loaded mission set (measured 2026-12-06)', () => {
    // The reach in the loaded set — the registry's mission files (the same
    // 85 files src/data/MissionRegistry.ts lists). Mission-level `autosave`
    // action lines: 149 across 10 files (wanderer stories 57, human free
    // worlds 88, avgi first contact 2, hai unfettered 1, human deep 1).
    // The intro set (human/intro missions.txt — the new-pilot flow's
    // missions) carries none: the grammar lands regardless, and the story
    // missions that carry it are reachable through the loaded pool.
    const tree = 'endless-sky/data';
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) walk(full);
        else if (entry.endsWith('.txt')) files.push(full);
      }
    };
    walk(tree);
    const actionLine = /^[ \t]*autosave[ \t]*$/;
    let total = 0;
    const perFile = new Map<string, number>();
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      const count = text.split('\n').filter(l => actionLine.test(l)).length;
      if (count) {
        total += count;
        perFile.set(file, count);
      }
    }
    expect(total).toBe(149);
    expect(perFile.size).toBe(10);
    // The intro set carries none — measured, not assumed.
    const intro = readFileSync('endless-sky/data/human/intro missions.txt', 'utf8');
    expect(intro.split('\n').filter(l => actionLine.test(l))).toHaveLength(0);
    // Every carrying file is inside the loaded registry (the pool parses
    // all of them — the grammar is reachable, not dead data).
    const registry = readFileSync('src/data/MissionRegistry.ts', 'utf8');
    for (const file of perFile.keys())
      expect(registry).toContain(`'${file.replace(/^endless-sky\//, '')}',`);
  });
});

describe('the new-pilot slot binding', () => {
  it('the pilot flow allocates a slot at the conversation end', () => {
    // The reference's pilot flow gives the new pilot its own named file
    // (LoadPanel::WriteSnapshot copies the autosave to the named file,
    // LoadPanel.cpp:597) — this build's new pilot plays in a new slot,
    // bound when the intro conversation ends.
    expect(GAME).toContain("allocateSlot(this.player, 'planet')");
    expect(GAME).toContain('this.currentSlot = slot;');
    // A full registry refuses the flow up front — the menu says why.
    expect(GAME).toContain('listSlots().length >= SLOT_LIMIT');
  });

  it('a loaded slot binds as the current one', () => {
    expect(GAME).toContain('this.currentSlot = slotId;');
  });
});

describe('the menu wiring', () => {
  it('Continue runs the in-memory pilot, else the most recent slot', () => {
    // continuePilot keeps today's behavior for an in-memory running game;
    // with no pilot in memory, Continue loads the recent slot (the
    // reference's recent.txt, PlayerInfo.cpp:624, :649).
    expect(MENU).toContain('this.onContinue();');
    expect(MENU).toContain('this.onContinueRecent();');
    expect(GAME).toContain('private async continueRecent(): Promise<string | null>');
    expect(GAME).toContain('recentSlotId()');
  });

  it('Load opens the slot screen; Save writes the current slot', () => {
    expect(MENU).toContain('this.onLoad();');
    expect(GAME).toContain('private openSaveSlots(): void');
    expect(GAME).toContain('new SaveSlotsScreen(');
    // The manual Save stays, alongside the auto-save — the current slot. The
    // write's result rides the return: null when it landed, the refusal
    // message when it did not (issue #30 / SPEC-0026 REQ-0026.7).
    expect(GAME).toContain('return writeSlot(this.currentSlot!, this.player, this.resumeScene, undefined, this.economy?.snapshot())');
  });

  it('the slot screen confirms the delete and re-reads the registry', () => {
    // Delete is destructive — one tap arms the confirmation, the next
    // deletes (no modal in this build's idiom for in-row actions).
    expect(SLOTS).toContain('Confirm?');
    // The list re-reads live — a delete or an upload re-renders in place.
    expect(SLOTS).toContain('this.getSlots()');
    // Upload rides a file input; a refusal imports nothing (importSlot).
    expect(SLOTS).toContain('type = \'file\'');
    expect(GAME).toContain('importSlot(text)');
  });
});