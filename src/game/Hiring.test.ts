// The hiring surface's math (SPEC-0043) — the reference's HiringPanel::Draw
// stats (HiringPanel.cpp:54-100) and the flagship's AddCrew clamp (Ship.cpp:
// 3711-3714), walked headless against the real ships.txt models (Shuttle —
// required crew 1, bunks 6; Sparrow — required crew 1, bunks 3).

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import { parseShip, Ship } from './Ship.ts';
import { PlayerInfo, createShipHold } from './PlayerInfo.ts';
import { hiringStats, addShipCrew, requiredCrewOf, DAILY_SALARY } from './Hiring.ts';

function shipModel(name: string): Ship {
  const root = parseData(readFileSync('endless-sky/data/human/ships.txt', 'utf8'));
  const node = root.children.find(n => n.tokenOr(0) === 'ship' && n.tokenOr(1) === name);
  if (!node) throw new Error(`ship "${name}" not found`);
  return parseShip(node);
}

const SHUTTLE = shipModel('Shuttle');
const SPARROW = shipModel('Sparrow');

function fleet(...models: Ship[]): PlayerInfo {
  const player = new PlayerInfo();
  for (const model of models) player.grantShip(model, model.name);
  return player;
}

describe('hiringStats (HiringPanel.cpp:54-100)', () => {
  it('reads null without a flagship', () => {
    expect(hiringStats(new PlayerInfo())).toBeNull();
  });

  it('reads one ship: the salary skips the flagship\'s own share', () => {
    const player = fleet(SHUTTLE);
    const stats = hiringStats(player)!;
    // grantShip starts the crew at the required crew (the Recharge state):
    // the required crew member occupies a bunk, so the unused space is one
    // less than the bunks.
    expect(stats.flagshipBunks).toBe(6);
    expect(stats.flagshipRequired).toBe(1);
    expect(stats.flagshipExtra).toBe(0);
    expect(stats.flagshipUnused).toBe(5);
    expect(stats.fleetBunks).toBe(6);
    expect(stats.fleetRequired).toBe(1);
    expect(stats.fleetUnused).toBe(5);
    expect(stats.passengers).toBe(0);
    // 100 per required crew beyond the flagship's own — none here.
    expect(stats.salaryRequired).toBe(0);
    expect(stats.salaryExtra).toBe(0);
    expect(stats.maxFire).toBe(0);
    expect(stats.canFire).toBe(false);
    // The hire bound: the free bunks, less nothing.
    expect(stats.maxHire).toBe(5);
    expect(stats.canHire).toBe(true);
  });

  it('sums the fleet and charges the escorts\' crew', () => {
    const player = fleet(SHUTTLE, SPARROW);
    const stats = hiringStats(player)!;
    expect(stats.fleetBunks).toBe(9);
    expect(stats.fleetRequired).toBe(2);
    expect(stats.salaryRequired).toBe(DAILY_SALARY * 1);
    expect(stats.maxHire).toBe(Math.min(5, 9 - 2 - 0));
  });

  it('reads extra crew as salary and as the fire bound', () => {
    const player = fleet(SHUTTLE);
    const flagship = player.flagship()!;
    addShipCrew(flagship, 2);
    const stats = hiringStats(player)!;
    expect(stats.flagshipExtra).toBe(2);
    expect(stats.salaryExtra).toBe(DAILY_SALARY * 2);
    expect(stats.maxFire).toBe(2);
    expect(stats.canFire).toBe(true);
    // The extra crew eats the free bunks.
    expect(stats.flagshipUnused).toBe(3);
    expect(stats.maxHire).toBe(3);
  });

  it('caps the hire bound at the fleet\'s unused space minus passengers', () => {
    const player = fleet(SHUTTLE);
    player.cargo.addPassengers('Test', 4);
    const stats = hiringStats(player)!;
    expect(stats.passengers).toBe(4);
    // fleetUnused 6 - 1 required - 0 extra - 4 passengers = 1, below the 5
    // free bunks.
    expect(stats.maxHire).toBe(1);
  });

  it('floors the required crew at one (Ship.cpp:3688-3696)', () => {
    const player = new PlayerInfo();
    const bare = new Ship();
    bare.name = 'Bare';
    player.ships.push({
      model: bare, givenName: 'Bare', outfits: [], boughtDay: 0,
      hold: createShipHold(bare), crew: 1,
    });
    expect(requiredCrewOf(player, player.ships[0])).toBe(1);
  });
});

describe('addShipCrew (Ship.cpp:3711-3714)', () => {
  it('clamps the crew to the bunks', () => {
    const player = fleet(SHUTTLE);
    const flagship = player.flagship()!;
    addShipCrew(flagship, 100);
    expect(flagship.crew).toBe(6);
    addShipCrew(flagship, -2);
    expect(flagship.crew).toBe(4);
  });
});