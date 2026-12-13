// The player-surface batch's app-layer pins (2026-12-06): the completion
// feedback line (missionCompletionNote — Game.ts) over a real mission's
// payment, the mission screen's destination line over the real Intro [0],
// and the wiring shapes (the PoliticsWiring.test.ts source-pin idiom).
//
// The owner report these answer: "when I complete a mission, I dont see
// anything happen" (the line), "the mission screen should show us where on
// the map things should go" (the destination line), and the fleet-cargo
// screen's doors (the source pins — the builder itself is pinned in
// src/ui/CargoScreen.test.ts).

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import { ConditionsStore } from '../game/ConditionsStore.ts';
import { PlayerInfo } from '../game/PlayerInfo.ts';
import { PilotProfile } from '../game/PilotProfile.ts';
import { StartConditions } from '../game/StartConditions.ts';
import { parseMission, type Mission } from '../game/Mission.ts';
import { destinationLine } from '../ui/MissionScreen.ts';
import { missionCompletionNote } from './Game.ts';

const INTRO_FILE = 'endless-sky/data/human/intro missions.txt';
const STARTS_FILE = 'endless-sky/data/starts.txt';

function introMission(name: string): Mission {
  const root = parseData(readFileSync(INTRO_FILE, 'utf8'));
  const node = root.children.find(
    n => n.tokenOr(0) === 'mission' && n.tokenOr(1) === name);
  if (!node) throw new Error(`mission "${name}" not found`);
  return parseMission(node, new ConditionsStore());
}

function freshPilot(): PlayerInfo {
  const root = parseData(readFileSync(STARTS_FILE, 'utf8'));
  const node = root.children.find(n => n.tokens[0] === 'start' && n.tokens[1] === 'default');
  if (!node) throw new Error('default scenario not found');
  const conditions = new ConditionsStore();
  const start = StartConditions.load(node, new ConditionsStore(), conditions);
  start.setState();
  const player = new PlayerInfo();
  player.new(start, new PilotProfile());
  player.setName('Elena', 'Voss');
  player.advanceDate();
  return player;
}

describe('missionCompletionNote — the completion feedback line', () => {
  it('names the mission and the payment received', () => {
    expect(missionCompletionNote('Passenger to New Greenland', 2000))
      .toBe('Mission complete: "Passenger to New Greenland". You received 2,000 credits.');
  });

  it('a payment-free mission reads as a plain completion line', () => {
    expect(missionCompletionNote('Some Errand', 0))
      .toBe('Mission complete: "Some Errand".');
  });

  it('a negative payment reads as what was paid, and one credit stays singular', () => {
    expect(missionCompletionNote('Fine', -250))
      .toBe('Mission complete: "Fine". You paid 250 credits.');
    expect(missionCompletionNote('Tip', 1))
      .toBe('Mission complete: "Tip". You received 1 credit.');
  });

  it('the line shows the amount completeMission credited (the real Intro [0])', () => {
    const player = freshPilot();
    const mission = introMission('Intro [0]');
    // The real data: a 10,000-credit payment on completion
    // (intro missions.txt:604-606 — `on complete / payment 10000`).
    expect(mission.onComplete?.paid()).toBe(10000);
    const before = player.account.credits;
    player.acceptMission(mission);
    player.completeMission(mission);
    expect(player.account.credits - before).toBe(10000);
    // The note's payment is the same amount the account received.
    expect(missionCompletionNote(mission.title, mission.onComplete?.paid() ?? 0))
      .toBe('Mission complete: "Passenger to <planet>". You received 10,000 credits.');
  });
});

describe('destinationLine — the mission screen\'s destination lines', () => {
  it('the real Intro [0] carries its destination planet', () => {
    const mission = introMission('Intro [0]');
    // intro missions.txt:584 — destination "New Greenland".
    expect(destinationLine(mission)).toBe('→ New Greenland');
  });

  it('a mission without a destination shows no line', () => {
    const root = parseData('mission "No Dest"\n\ton complete\n\t\tpayment 1\n');
    const node = root.children.find(n => n.tokenOr(0) === 'mission')!;
    const mission = parseMission(node, new ConditionsStore());
    expect(destinationLine(mission)).toBeNull();
  });
});

describe('the wiring shapes (source pins)', () => {
  const game = readFileSync('src/app/Game.ts', 'utf8');
  const missionScreen = readFileSync('src/ui/MissionScreen.ts', 'utf8');
  const playerInfo = readFileSync('src/ui/PlayerInfoScreen.ts', 'utf8');
  const cargoScreen = readFileSync('src/ui/CargoScreen.ts', 'utf8');
  const mapScreen = readFileSync('src/ui/MapScreen.ts', 'utf8');

  it('the landing loop feeds the completion lines to the toast', () => {
    // runLandingMissions collects the completed events into a toast step...
    expect(game).toContain("kind: 'toast'");
    // ...built from missionCompletionNote over each completion's payment.
    expect(game).toContain('missionCompletionNote(');
    // runDialogQueue shows it without blocking the walk.
    expect(game).toContain('this.showMissionToast(step.lines)');
  });

  it('the cargo screen opens from Player Info and returns to it', () => {
    expect(playerInfo).toContain('playerinfo-cargo');
    expect(playerInfo).toContain('onOpenCargo');
    expect(game).toContain('onOpenCargo: () => { void this.openCargoScreen(); }');
    expect(game).toContain('new CargoScreen({');
    // The cargo screen's Back returns to the info panel it opened from.
    expect(game).toContain('onBack: () => this.showScreen(this.playerInfoScreen())');
  });

  it('the mission screen\'s map jump opens the overlay focused on the destination', () => {
    expect(missionScreen).toContain('onViewOnMap');
    expect(missionScreen).toContain('View on map');
    // Every list entry carries its destination line (the DOM hook).
    expect(missionScreen).toContain('mission-entry-destination');
    expect(game).toContain('onViewOnMap: (mission) => { void this.viewMissionOnMap(mission); }');
    expect(game).toContain('focusSystem');
    // The overlay is modal over the surface beneath it.
    expect(game).toContain('if (this.mapOverlay) {');
  });

  it('the cargo screen assembles the fleet view and the map draws the pointer triangles', () => {
    expect(cargoScreen).toContain('buildFleetCargo');
    expect(mapScreen).toContain('pointerOffsets');
    expect(mapScreen).toContain('markersToDraw');
  });
});