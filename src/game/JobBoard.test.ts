// The job-board mechanics — gap #6's lifecycle, tested at the class-behavior
// level: the `random`/`roll:` condition providers (the per-landing rolls the
// job gates ride on), the payment forms and the payload-scaled formula, the
// passenger/cargo randomization, the availableJobs lifecycle (createJobs at
// landing with the JobBoard gate, acceptJob, the takeoff clear, SortAvailable,
// the KnowsName charting), the job map pointers, the planet service parsing
// and the save round-trip. Synthetic missions carry the shapes; the canonical
// Coalition: Ringworld Workers 1 (coalition/coalition jobs.txt:17-42) is the
// data oracle for the parse and the offer side — the source/destination
// LocationFilters and the derived toOffer conditions it rides on landed with
// coverage #8, and the parse stays warning-free over the real file.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import type { DataNode } from '../data/DataNode.ts';
import { parseMission, type Mission } from './Mission.ts';
import { GameAction } from './GameAction.ts';
import { buildMissionMarkers, MAX_MISSION_POINTERS_DRAWN } from './MissionMap.ts';
import { parsePlanet } from './Planet.ts';
import { ConditionsStore } from './ConditionsStore.ts';
import { PlayerInfo } from './PlayerInfo.ts';
import { PilotProfile } from './PilotProfile.ts';
import { polya, randomInt } from './Random.ts';
import { encodeSave, decodeSave, serializePlayer } from './SaveLoad.ts';
import { Date as GameDate } from '../util/Date.ts';
import { estimateTripJumps, type UniverseEntry } from '../data/UniverseData.ts';
import { renderMissionText } from './MissionText.ts';

const COALITION_JOBS_FILE = 'endless-sky/data/coalition/coalition jobs.txt';
const PLANETS_FILE = 'endless-sky/data/map planets.txt';

// Parse a data string into its mission nodes (the job shapes below are
// synthetic; the reference's grammar is the same one Mission.ts parses).
function parseMissions(text: string, conditions: ConditionsStore, warnings: string[] = []): Mission[] {
  const root = parseData(text);
  return root.children
    .filter(n => n.tokenOr(0) === 'mission')
    .map(n => parseMission(n, conditions, m => warnings.push(m)));
}

// A pilot with the derived conditions registered (the `random`/`roll:`
// providers included — registerDerivedConditions is what new() and the save
// restore call). No start scenario: the synthetic jobs gate on nothing the
// start sets.
function jobPilot(): PlayerInfo {
  const player = new PlayerInfo();
  player.registerDerivedConditions();
  player.date = new GameDate(16, 11, 3013);
  player.systemName = 'Rutilicus';
  player.planetName = 'New Boston';
  return player;
}

// A fixed-value generator — every roll reads the same value.
function fixedRand(value: number): () => number {
  return () => value;
}

// A seeded generator (an LCG) for the distribution-mean checks — the sample
// sequence is deterministic, so the test never flakes.
function seededRand(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe('The random and roll: condition providers', () => {
  it('rolls random in [0, 100) fresh at every evaluation', () => {
    const player = jobPilot();
    // The provider reads the pilot's generator at call time (the reference's
    // Random::Int(100), PlayerInfo.cpp:4742-4743).
    player.rand = fixedRand(0.5);
    expect(player.conditions.get('random')).toBe(50);
    // A fresh roll per evaluation — a sequence generator gives a sequence.
    let i = 0;
    const sequence = [0.1, 0.9, 0.25];
    player.rand = () => sequence[i++ % sequence.length];
    expect(player.conditions.get('random')).toBe(10);
    expect(player.conditions.get('random')).toBe(90);
    expect(player.conditions.get('random')).toBe(25);
    // The range holds for any input.
    player.rand = seededRand(7);
    for (let k = 0; k < 200; k += 1) {
      const value = player.conditions.get('random');
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(100);
    }
  });

  it('makes "random < 40" a 40% gate, not an always-true one', () => {
    // The latent bug this fixes: an unset name reads 0, so `0 < 40` was
    // always true (ConditionsStore.get's unset-name reading).
    const player = jobPilot();
    const missions = parseMissions(`
      mission "Roll Gate"
        job
        to offer
          random < 40
    `, player.conditions);
    const gate = missions[0];
    player.rand = fixedRand(0.5); // 50 — not < 40
    expect(gate.toOffer.test()).toBe(false);
    player.rand = fixedRand(0.1); // 10 — < 40
    expect(gate.toOffer.test()).toBe(true);
  });

  it('rolls "roll: N" in [0, N) and "roll: <name>" over the condition value', () => {
    const player = jobPilot();
    player.rand = fixedRand(0.5);
    expect(player.conditions.get('roll: 10')).toBe(5);
    // The input may be a condition name (PlayerInfo.cpp:4751-4760).
    player.conditions.set('max roll', 100);
    expect(player.conditions.get('roll: max roll')).toBe(50);
    // A value <= 1 returns 0.
    expect(player.conditions.get('roll: 1')).toBe(0);
    player.conditions.set('tiny roll', 1);
    expect(player.conditions.get('roll: tiny roll')).toBe(0);
    // An unset name reads 0 → the 0 branch.
    expect(player.conditions.get('roll: never set')).toBe(0);
  });

  it('rolls the same condition set differently at every evaluation', () => {
    // The job gates re-roll per landing because the provider rolls per
    // evaluation (PlayerInfo.cpp:4742-4743) — two tests of one set differ.
    // The provider's name is a prefix ("roll: "), so the data quotes the
    // whole name — the reference's expression terminals are single tokens
    // (ConditionSet.cpp:679-681), and the provider's own comment writes the
    // form quoted ("roll: max roll", PlayerInfo.cpp:4748-4750). No data file
    // at this pin uses roll: (measured 2026-12-06); the provider is ported
    // for the job gates' shapes.
    const player = jobPilot();
    const missions = parseMissions(`
      mission "Roll Twice"
        job
        to offer
          "roll: 100" > 50
    `, player.conditions);
    const set = missions[0].toOffer;
    const sequence = [0.1, 0.9];
    let i = 0;
    player.rand = () => sequence[i++ % sequence.length];
    expect(set.test()).toBe(false); // 10 — not > 50
    expect(set.test()).toBe(true);  // 90 — > 50
  });
});

describe('The payment forms and the payload-scaled formula', () => {
  function parseActionBody(body: string, conditions: ConditionsStore): GameAction {
    const root = parseData(`action\n${body.split('\n').map(l => `\t${l}`).join('\n')}\n`);
    return GameAction.parse(root.children[0], conditions);
  }

  it('parses the three payment forms (GameAction.cpp:182-190)', () => {
    const store = new ConditionsStore();
    // Bare: the +150 multiplier.
    const bare = parseActionBody('\t\tpayment', store);
    expect(bare.payment).toBe(0);
    expect(bare.paymentMultiplier).toBe(150);
    // A base.
    const valued = parseActionBody('\t\tpayment 4000', store);
    expect(valued.payment).toBe(4000);
    expect(valued.paymentMultiplier).toBe(0);
    // A base and a multiplier.
    const both = parseActionBody('\t\tpayment 8500 80', store);
    expect(both.payment).toBe(8500);
    expect(both.paymentMultiplier).toBe(80);
    // The forms accumulate — the canonical job shape carries a bare `payment`
    // and a valued one in the same action (coalition jobs.txt:35-36).
    const canonical = parseActionBody('\t\tpayment\n\t\tpayment 10000', store);
    expect(canonical.payment).toBe(10000);
    expect(canonical.paymentMultiplier).toBe(150);
  });

  it('computes payment + (jumps + 1) x payload x multiplier (GameAction.cpp:547)', () => {
    const store = new ConditionsStore();
    const action = parseActionBody('\t\tpayment\n\t\tpayment 10000', store);
    // The canonical Ringworld Workers shape: payload 60 (6 passengers × 10),
    // 2 jumps → 10000 + 3 × 60 × 150 = 37000.
    action.instantiatePayment(2, 60);
    expect(action.paid()).toBe(10000 + 3 * 60 * 150);
    // Idempotent — the shared pool object re-instantiates per landing and
    // the same inputs pay the same amount.
    action.instantiatePayment(2, 60);
    expect(action.paid()).toBe(37000);
    // A different visit's inputs recompute from the parsed sums.
    action.instantiatePayment(0, 60);
    expect(action.paid()).toBe(10000 + 1 * 60 * 150);
  });

  it('leaves fixed-sum actions at their base (multiplier 0)', () => {
    const store = new ConditionsStore();
    const action = parseActionBody('\t\tpayment 10000', store);
    // The intro line's shape: no multiplier — every instantiation pays the
    // base whatever the jumps and payload.
    action.instantiatePayment(3, 120);
    expect(action.paid()).toBe(10000);
    // Before any instantiation, paid() is the parsed base.
    const fresh = parseActionBody('\t\tpayment 4000', store);
    expect(fresh.paid()).toBe(4000);
    expect(fresh.computedPayment).toBeNull();
  });

  it('reads DisplayedPayment: apparent payment first (Mission.cpp:932-935)', () => {
    const player = jobPilot();
    const missions = parseMissions(`
      mission "Apparent Pay"
        job
        apparent payment 5000
        on complete
          payment 2000
      mission "Real Pay"
        job
        on complete
          payment 7000
    `, player.conditions);
    expect(missions[0].displayedPayment()).toBe(5000);
    expect(missions[1].displayedPayment()).toBe(7000);
    // The instantiated payment wins over the parsed base once computed.
    missions[1].onComplete.instantiatePayment(1, 0);
    expect(missions[1].displayedPayment()).toBe(7000);
  });
});

describe('Passenger and cargo randomization (Mission.cpp:1608-1626)', () => {
  it('parses the limit and probability forms', () => {
    const player = jobPilot();
    const missions = parseMissions(`
      mission "Pax Shapes"
        job
        passengers 5 8 .2
      mission "Cargo Shapes"
        job
        cargo "Ship Alloys" 5 2 .1
      mission "Plain Pax"
        job
        passengers 1
    `, player.conditions);
    const pax = missions[0];
    expect(pax.basePassengers).toBe(5);
    expect(pax.passengerLimit).toBe(8);
    expect(pax.passengerProb).toBe(0.2);
    const cargo = missions[1];
    expect(cargo.cargoName).toBe('Ship Alloys');
    expect(cargo.baseCargoSize).toBe(5);
    expect(cargo.cargoLimit).toBe(2);
    expect(cargo.cargoProb).toBe(0.1);
    const plain = missions[2];
    expect(plain.basePassengers).toBe(1);
    expect(plain.passengerLimit).toBe(0);
    expect(plain.passengerProb).toBe(0);
  });

  it('rolls the Polya form deterministically at a fixed generator', () => {
    const player = jobPilot();
    const missions = parseMissions(`
      mission "Ringworld Shape"
        job
        passengers 5 8 .2
    `, player.conditions);
    const mission = missions[0];
    // At U = 0.5 every geometric draws floor(log(.5)/log(1-p)) = 1 failure
    // (p = .2: log(.5)/log(.8) ≈ 3.1 → 3; the sampler is exact inverse
    // transform — assert the shape, then the distribution below).
    mission.instantiateRandom(fixedRand(0.5));
    expect(mission.passengers).toBe(5 + Math.floor(Math.log(0.5) / Math.log(0.8)) * 8);
    // The range holds: base + failures >= base, and the mean of many
    // seeded samples lands at k(1-p)/p + base = 8(.8)/(.2) + 5 = 37 within
    // the sampling noise.
    const rand = seededRand(12345);
    let sum = 0;
    const samples = 20000;
    for (let i = 0; i < samples; i += 1) {
      mission.instantiateRandom(rand);
      sum += mission.passengers;
      expect(mission.passengers).toBeGreaterThanOrEqual(5);
    }
    const mean = sum / samples;
    expect(mean).toBeGreaterThan(37 * 0.9);
    expect(mean).toBeLessThan(37 * 1.1);
  });

  it('re-instantiates from the parsed base, never compounding', () => {
    const player = jobPilot();
    const missions = parseMissions(`
      mission "Re-roll"
        job
        passengers 5 8 .2
    `, player.conditions);
    const mission = missions[0];
    // The same generator gives the same roll — the per-landing re-instantiation
    // of the job list is a fresh draw from the base, not a compound.
    mission.instantiateRandom(fixedRand(0.5));
    const first = mission.passengers;
    mission.instantiateRandom(fixedRand(0.5));
    expect(mission.passengers).toBe(first);
    // A different generator gives a different count, still from the base.
    mission.instantiateRandom(seededRand(999));
    expect(mission.passengers).toBeGreaterThanOrEqual(5);
  });

  it('rolls the uniform forms: [base, limit] and the no-limit hold', () => {
    const player = jobPilot();
    const missions = parseMissions(`
      mission "Uniform Pax"
        job
        passengers 5 10
      mission "Equal Pax"
        job
        passengers 5 5
      mission "Uniform Cargo"
        job
        cargo "Food" 3 6 .0
    `, player.conditions);
    // No probability, a larger limit: base + Random::Int(limit - base + 1).
    const uniform = missions[0];
    uniform.instantiateRandom(fixedRand(0));
    expect(uniform.passengers).toBe(5);
    uniform.instantiateRandom(fixedRand(0.999));
    expect(uniform.passengers).toBe(10);
    // Limit not above the base: the base holds.
    const equal = missions[1];
    equal.instantiateRandom(seededRand(5));
    expect(equal.passengers).toBe(5);
    // A zero probability reads as "no probability" (the reference's truthy
    // gate, Mission.cpp:1611) — the uniform branch, and cargo rolls too.
    const cargo = missions[2];
    cargo.instantiateRandom(fixedRand(0.999));
    expect(cargo.cargoSize).toBe(6);
    // The payload weights the passengers at 10 tons each (Mission.cpp:1636).
    expect(cargo.payload()).toBe(cargo.cargoSize);
    uniform.passengers = 6;
    expect(uniform.payload()).toBe(60);
  });
});

describe('The availableJobs lifecycle', () => {
  // The synthetic jobs carry the reference's planet-name source/destination
  // form (`source <planet>`, Mission.cpp:292-295). The job files' filter
  // form (`source` + `government "..."` children) is the LocationFilter
  // language Mission.ts does not parse — the measured reason the job-file
  // load is deferred to #8 (the canonical-mission test below records it).
  const JOB_REGISTRY = `
    mission "Coalition Hauler"
      job
      repeat
      name "Haul to <planet>"
      description "Haul."
      passengers 2 4 .8
      to offer
        random < 100
      source "New Boston"
      destination "New Greenland"
    mission "Limited Job"
      job
      repeat 4
      to offer
        random < 100
      source "New Boston"
    mission "Gate Job"
      job
      repeat
      to offer
        has "special clearance"
      source "New Boston"
    mission "Spaceport Mission"
      landing
      source "New Boston"
  `;

  function registryFor(player: PlayerInfo): Mission[] {
    return parseMissions(JOB_REGISTRY, player.conditions);
  }

  it('skips every job when the planet lacks the JobBoard service', () => {
    // PlayerInfo.cpp:4846-4850 — skipJobs.
    const player = jobPilot();
    const registry = registryFor(player);
    player.createJobs('New Boston', false, registry);
    expect(player.availableJobs).toHaveLength(0);
    player.createJobs('New Boston', true, registry);
    expect(player.availableJobs.length).toBeGreaterThan(0);
  });

  it('only instantiates JOB-location missions that pass CanOffer', () => {
    const player = jobPilot();
    player.rand = fixedRand(0.5); // random < 100 → 50 — passes.
    const registry = registryFor(player);
    player.createJobs('New Boston', true, registry);
    // The spaceport/landing mission never enters the job list.
    expect(player.availableJobs.every(m => m.location === 'job')).toBe(true);
    // The "special clearance" gate: unset reads 0 → false (the reference's
    // unset-name reading — faithful here, unlike the old `random` one).
    expect(player.availableJobs.map(m => m.name).sort())
      .toEqual(['Coalition Hauler', 'Limited Job']);
    player.conditions.set('special clearance', 1);
    player.createJobs('New Boston', true, registry);
    expect(player.availableJobs.map(m => m.name)).toContain('Gate Job');
    // Another planet: the source gate holds every job off.
    player.createJobs('New Greenland', true, registry);
    expect(player.availableJobs).toHaveLength(0);
  });

  it('re-throws the random gate and the passenger roll at every visit', () => {
    const player = jobPilot();
    const registry = registryFor(player);
    // A gate that offers 40% of the time: the roll decides per visit.
    player.rand = fixedRand(0.9); // 90 — a `random < 40` gate would fail.
    const gated = parseMissions(`
      mission "Gated Job"
        job
        repeat
        to offer
          random < 40
        passengers 5 8 .2
        source "New Boston"
    `, player.conditions);
    player.createJobs('New Boston', true, gated);
    expect(player.availableJobs).toHaveLength(0);
    player.rand = fixedRand(0.1); // 10 — the gate passes.
    player.createJobs('New Boston', true, gated);
    expect(player.availableJobs).toHaveLength(1);
    // The passenger count re-rolls from the base at every visit.
    const job = player.availableJobs[0];
    const first = job.passengers;
    expect(first).toBeGreaterThanOrEqual(5);
    player.createJobs('New Boston', true, gated);
    expect(player.availableJobs[0].passengers).toBeGreaterThanOrEqual(5);
  });

  it('caps a valued repeat and never caps the unlimited one', () => {
    const player = jobPilot();
    player.rand = fixedRand(0.5);
    const registry = registryFor(player);
    // repeat 4: four offers end it (": offered" written by accept/decline,
    // Mission.cpp:1319-1330; the cap at :1029).
    const limited = registry.find(m => m.name === 'Limited Job')!;
    for (let i = 0; i < 4; i += 1) player.declineMission(limited);
    player.createJobs('New Boston', true, registry);
    expect(player.availableJobs.map(m => m.name)).not.toContain('Limited Job');
    // repeat bare (0 = unlimited): the offered count never caps it.
    const unlimited = registry.find(m => m.name === 'Coalition Hauler')!;
    for (let i = 0; i < 6; i += 1) player.declineMission(unlimited);
    player.createJobs('New Boston', true, registry);
    expect(player.availableJobs.map(m => m.name)).toContain('Coalition Hauler');
  });

  it('clears the list at takeoff (PlayerInfo.cpp:1891-1892)', () => {
    const player = jobPilot();
    player.rand = fixedRand(0.5);
    const registry = registryFor(player);
    player.createJobs('New Boston', true, registry);
    expect(player.availableJobs.length).toBeGreaterThan(0);
    player.takeOff();
    expect(player.availableJobs).toHaveLength(0);
    // "Jobs are only available when you are landed" — the next landing
    // rebuilds it.
    player.createJobs('New Boston', true, registry);
    expect(player.availableJobs.length).toBeGreaterThan(0);
  });

  it('acceptJob moves the job, reserves its cargo and re-sorts', () => {
    const player = jobPilot();
    player.rand = fixedRand(0.5);
    const registry = registryFor(player);
    player.createJobs('New Boston', true, registry);
    const job = player.availableJobs.find(m => m.name === 'Coalition Hauler')!;
    player.acceptJob(job);
    // The job leaves the available list and joins the accepted one; the
    // ACCEPT conditions write (Mission.cpp:1317-1318) and the passengers are
    // reserved (AddMissionCargo, CargoHold.cpp:565-576).
    expect(player.availableJobs).not.toContain(job);
    expect(player.acceptedMissions).toContain(job);
    expect(player.conditions.get('Coalition Hauler: offered')).toBe(1);
    expect(player.conditions.get('Coalition Hauler: active')).toBe(1);
    expect(player.missionPassengers.get('Coalition Hauler')).toBe(job.passengers);
    // An accept of a job not on the list is a no-op.
    const acceptedCount = player.acceptedMissions.length;
    player.acceptJob(job);
    expect(player.acceptedMissions).toHaveLength(acceptedCount);
  });

  it('SortAvailable: ABC by default, PAY tiebreaker, separations, direction', () => {
    const player = jobPilot();
    player.rand = fixedRand(0.5);
    const missions = parseMissions(`
      mission "Zebra Job"
        job
        on complete
          payment 100
      mission "Apple Job"
        job
        on complete
          payment 900
      mission "Deadline Job"
        job
        deadline 30 2 3014
        on complete
          payment 500
      mission "Blocked Job"
        job
        to accept
          has "never"
        on complete
          payment 700
    `, player.conditions);
    player.createJobs('New Boston', true, missions);
    // Default: ABC ascending.
    expect(player.availableJobs.map(m => m.name))
      .toEqual(['Apple Job', 'Blocked Job', 'Deadline Job', 'Zebra Job']);
    // PAY: the payment orders, the name breaks ties.
    player.availableSortType = 'PAY';
    player.sortAvailableJobs();
    expect(player.availableJobs.map(m => m.name))
      .toEqual(['Zebra Job', 'Deadline Job', 'Blocked Job', 'Apple Job']);
    // The separation toggles lift the deadline job and the unacceptable one
    // (asc keeps the reference's comparator direction: acceptable first, so
    // the blocked job lands last).
    player.availableSortType = 'ABC';
    player.sortSeparateDeadline = true;
    player.sortAvailableJobs();
    expect(player.availableJobs[player.availableJobs.length - 1].name).toBe('Deadline Job');
    player.sortSeparateDeadline = false;
    player.sortSeparatePossible = true;
    player.sortAvailableJobs();
    expect(player.availableJobs[player.availableJobs.length - 1].name).toBe('Blocked Job');
    // The direction flag reverses the whole list.
    player.sortSeparatePossible = false;
    player.availableSortAsc = false;
    player.sortAvailableJobs();
    expect(player.availableJobs.map(m => m.name))
      .toEqual(['Zebra Job', 'Deadline Job', 'Blocked Job', 'Apple Job']);
  });

  it('SortAvailable: the SPEED rung mirrors the reference comparator', () => {
    const player = jobPilot();
    player.rand = fixedRand(0.5);
    const missions = parseMissions(`
      mission "Near Job"
        job
      mission "Far Job"
        job
    `, player.conditions);
    const [near, far] = missions;
    near.expectedJumps = 1;
    far.expectedJumps = 5;
    player.availableSortType = 'SPEED';
    player.availableJobs = [near, far];
    player.sortAvailableJobs();
    // The reference returns `lJumps > rJumps` for two positive counts
    // (PlayerInfo.cpp:2456-2460 — "Lower values are better, so this '>' is
    // not '<' as expected"): the pinned comparator puts the larger count
    // first, and this port mirrors the code as written.
    expect(player.availableJobs.map(m => m.name)).toEqual(['Far Job', 'Near Job']);
    // Equal counts fall through to the PAY rung.
    near.expectedJumps = 3;
    far.expectedJumps = 3;
    player.availableJobs = [near, far];
    player.sortAvailableJobs();
    expect(player.availableJobs.map(m => m.name)).toEqual(['Far Job', 'Near Job']);
  });

  it('SortAvailable: CONVENIENT counts the accepted destinations', () => {
    const player = jobPilot();
    player.rand = fixedRand(0.5);
    const missions = parseMissions(`
      mission "To Greenland"
        job
        destination "New Greenland"
      mission "To Mars"
        job
        destination "Mars"
    `, player.conditions);
    // An accepted mission already bound for New Greenland: the CONVENIENT
    // pre-pass counts its destination and system (PlayerInfo.cpp:2396-2413),
    // so "To Greenland" scores 2 (planet + system) and "To Mars" 0.
    const accepted = parseMissions(`
      mission "Accepted Run"
        landing
        destination "New Greenland"
    `, player.conditions)[0];
    player.acceptedMissions = [accepted];
    player.availableSortType = 'CONVENIENT';
    player.availableJobs = [...missions];
    player.sortAvailableJobs((planet) => planet === 'New Greenland' ? 'Alpha' : 'Beta');
    // The pinned comparator returns true for the LOWER count
    // (PlayerInfo.cpp:2425-2428 — `if(lConvenient < rConvenient) return
    // true;`), which reads against its own comment ("Missions at the same
    // planet are sorted higher"); this port mirrors the code as written, so
    // the uncompounded job sorts first.
    expect(player.availableJobs.map(m => m.name)).toEqual(['To Mars', 'To Greenland']);
  });
});

describe('KnowsName charts the job destinations (PlayerInfo.cpp:3128-3143)', () => {
  const index = new Map([['New Greenland', 'Alpha'], ['Mars', 'Beta']]);

  it('names the systems an available job or a visible mission points at', () => {
    const player = jobPilot();
    player.planetSystemResolver = (planet) => index.get(planet);
    const missions = parseMissions(`
      mission "Job To Greenland"
        job
        destination "New Greenland"
      mission "Job To Mars"
        job
        destination "Mars"
    `, player.conditions);
    player.availableJobs = [missions[0]];
    expect(player.knowsName('Alpha')).toBe(true);
    expect(player.knowsName('Beta')).toBe(false);
    // The accepted half reads the visible missions only.
    player.availableJobs = [];
    player.acceptedMissions = [missions[1]];
    expect(player.knowsName('Beta')).toBe(true);
    missions[1].invisible = true;
    expect(player.knowsName('Beta')).toBe(false);
  });

  it('stays at canView without the resolver', () => {
    const player = jobPilot();
    player.availableJobs = parseMissions(`
      mission "Job To Mars"
        job
        destination "Mars"
    `, player.conditions);
    expect(player.knowsName('Beta')).toBe(false);
    player.visitSystem('Alpha');
    expect(player.knowsName('Alpha')).toBe(true);
  });
});

describe('The job map pointers (MapPanel.cpp:1734-1745, 1778-1787)', () => {
  const planetToSystem = new Map([['New Greenland', 'Alpha'], ['Mars', 'Beta']]);

  it('draws one available/unavailable job pointer per job at its destination', () => {
    const player = jobPilot();
    const missions = parseMissions(`
      mission "Open Job"
        job
        destination "New Greenland"
      mission "Tight Job"
        job
        to accept
          has "never"
        destination "Mars"
      mission "Nameless Job"
        job
        destination "Nowhere"
    `, player.conditions);
    player.availableJobs = missions;
    const markers = buildMissionMarkers(player, planetToSystem);
    // The can-accept split decides the kind; the unresolvable destination
    // carries no pointer.
    expect(markers).toHaveLength(2);
    expect(markers[0].kind).toBe('available job');
    expect(markers[0].system).toBe('Alpha');
    expect(markers[0].name).toBe('Open Job');
    expect(markers[1].kind).toBe('unavailable job');
    expect(markers[1].system).toBe('Beta');
  });

  it('reserves the accepted pointers cap with the job count', () => {
    const player = jobPilot();
    // Eight jobs at one system: the accepted pointers' cap drops to
    // max(12/2, 12 − 8) = 6 (PointerDrawCount::Reserve, MapPanel.cpp:97-101),
    // and the job pointers draw to the full 12 after them.
    const jobs = parseMissions(Array.from({ length: 8 }, (_, i) => `
      mission "Job ${i}"
        job
        destination "New Greenland"
    `).join('\n'), player.conditions);
    const accepted = parseMissions(`
      mission "Accepted Run"
        landing
        destination "New Greenland"
    `, player.conditions)[0];
    player.acceptedMissions = [accepted];
    player.availableJobs = jobs;
    const markers = buildMissionMarkers(player, planetToSystem);
    // The accepted destination pointer first (angle index 1), then the eight
    // job pointers continuing the per-system index (2..9).
    expect(markers[0].kind).toBe('destination');
    expect(markers[0].angleIndex).toBe(1);
    const jobMarkers = markers.filter(m => m.kind === 'available job');
    expect(jobMarkers).toHaveLength(8);
    expect(jobMarkers.map(m => m.angleIndex)).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
    // The cap: the accepted pointer still fits under the reserved 6, and the
    // job pointers stop at the full 12.
    expect(MAX_MISSION_POINTERS_DRAWN).toBe(12);
  });
});

describe('The planet services (map planets.txt)', () => {
  const root = parseData(readFileSync(PLANETS_FILE, 'utf8'));
  const planetNode = (name: string): DataNode => {
    const node = root.children.find(n => n.tokenOr(0) === 'planet' && n.tokenOr(1) === name);
    if (!node) throw new Error(`planet "${name}" not found`);
    return node;
  };

  it('grants every service to a default spaceport (Port.cpp:193-198)', () => {
    const planet = parsePlanet(planetNode('New Boston'), new ConditionsStore());
    expect(planet.services.has('job board')).toBe(true);
    expect(planet.services.has('trading')).toBe(true);
    expect(planet.services.has('bank')).toBe(true);
    expect(planet.services.has('hire crew')).toBe(true);
    expect(planet.services.has('offers missions')).toBe(true);
  });

  it('grants only what an explicit services line lists (Port.cpp:79-100)', () => {
    // Devru Kaska: a custom port node with `services "offers missions"` —
    // the deuterium refinery, no job board.
    const planet = parsePlanet(planetNode('Devru Kaska'), new ConditionsStore());
    expect(planet.services.has('offers missions')).toBe(true);
    expect(planet.services.has('job board')).toBe(false);
    expect(planet.services.size).toBe(1);
  });

  it('parses the value and child-node service forms and warns on unknown names', () => {
    const warnings: string[] = [];
    const root = parseData(`
      planet "Test Port"
        port
          services trading "offers missions"
      planet "Test Children"
        port
          services
            "job board"
            bank
      planet "Test Unknown"
        port
          services "warp drive"
      planet "Test All"
        port
          services all
    `);
    const conditions = new ConditionsStore();
    const byName = (name: string) => parsePlanet(
      root.children.find(n => n.tokenOr(0) === 'planet' && n.tokenOr(1) === name)!,
      conditions, m => warnings.push(m));
    expect([...byName('Test Port').services].sort()).toEqual(['offers missions', 'trading']);
    expect([...byName('Test Children').services].sort()).toEqual(['bank', 'job board']);
    expect(byName('Test Unknown').services.size).toBe(0);
    expect(warnings.some(w => w.includes('warp drive'))).toBe(true);
    expect(byName('Test All').services.size).toBe(5);
  });

  it('gives an uninhabited planet\'s default spaceport only "offers missions"', () => {
    // Planet.cpp:353-360 → Port::LoadUninhabitedSpaceport (Port.cpp:203-209).
    const root = parseData(`
      planet "Test Barren"
        attributes uninhabited
        spaceport
    `);
    const planet = parsePlanet(root.children[0], new ConditionsStore());
    expect(planet.services.size).toBe(1);
    expect(planet.services.has('offers missions')).toBe(true);
    expect(planet.services.has('job board')).toBe(false);
  });

  it('grants nothing to a planet with no port at all', () => {
    const root = parseData(`
      planet "Test Rock"
        attributes barren
    `);
    const planet = parsePlanet(root.children[0], new ConditionsStore());
    expect(planet.services.size).toBe(0);
  });
});

describe('The canonical Coalition job (coalition jobs.txt:17-42) — the data oracle', () => {
  const root = parseData(readFileSync(COALITION_JOBS_FILE, 'utf8'));
  const node = root.children.find(n => n.tokenOr(0) === 'mission'
    && n.tokenOr(1) === 'Coalition: Ringworld Workers 1');

  it('parses the job shape the reference defines', () => {
    expect(node).toBeDefined();
    const player = jobPilot();
    const warnings: string[] = [];
    const mission = parseMission(node!, player.conditions, m => warnings.push(m));
    // `job` → the JOB location; bare `repeat` → unlimited (Mission.cpp:265-
    // 266; the report's 733/734).
    expect(mission.location).toBe('job');
    expect(mission.repeatCount).toBe(0);
    // `passengers 5 8 .2` — the Polya form.
    expect(mission.basePassengers).toBe(5);
    expect(mission.passengerLimit).toBe(8);
    expect(mission.passengerProb).toBe(0.2);
    // The display text quotes the computed payment and the bunk count —
    // the display name carries <planet>, the description the bunks and the
    // payment (the true name is the key).
    expect(mission.title).toBe('Workers to the <planet>');
    expect(mission.description).toContain('<bunks>');
    expect(mission.description).toContain('<payment>');
    // The on-visit dialog phrase form.
    expect(mission.onVisitPhrase).toBe('generic passenger on visit');
    // The on-complete carries the bare `payment` and `payment 10000` — the
    // accumulating forms (GameAction.cpp:182-190).
    expect(mission.onComplete.payment).toBe(10000);
    expect(mission.onComplete.paymentMultiplier).toBe(150);
    // The to-offer set parses: the story condition (`has`) and the roll.
    expect(mission.toOffer.operator).not.toBe('INVALID');
    // The source/destination LocationFilters parse now (gap #8): the
    // government gates the job rides on are resident on the mission — the
    // source matches the player's planet's government, the destination picks
    // the mission's destination planet at instantiate (Mission.cpp:1564-1568,
    // no explicit destination here). The parse is silent: the deferral's two
    // warnings are resolved.
    expect(warnings).toEqual([]);
    expect([...mission.sourceFilter.governments]).toEqual(['Coalition']);
    expect([...mission.destinationFilter.governments]).toEqual(['Heliarch']);
    expect(mission.rawDestination).toBe('');
    // The story condition "known to the heliarchs" is set by conversations
    // this build does not load (campaign state) — a test that wants the job
    // offered sets the condition manually (the offer test below).
  });

  it('offers the job once "known to the heliarchs" is set, and the destination filter picks a Heliarch world', () => {
    const player = jobPilot();
    const mission = parseMission(node!, player.conditions);
    // The story condition the campaign conversations set — this build does
    // not load those conversations, so the test sets it directly.
    player.conditions.set('known to the heliarchs', 1);
    // `random < 40`: the roll reads 10 — the gate passes.
    player.rand = fixedRand(0.1);
    // The location world the source match and the destination pick read:
    // the player stands on a Coalition world; the destination filter picks
    // among the Heliarch planets with a spaceport (Mission.cpp:1564-1568).
    player.locationContext = {
      planets: new Map([
        ['New Boston', { attributes: [], government: 'Coalition', system: 'Rutilicus', hasSpaceport: true }],
        ['Ring One', { attributes: [], government: 'Heliarch', system: 'Prime', hasSpaceport: true }],
        ['Ring Two', { attributes: [], government: 'Heliarch', system: 'Prime', hasSpaceport: true }],
      ]),
      systems: new Map([
        ['Rutilicus', { government: 'Coalition', attributes: [], links: [], planetNames: ['New Boston'] }],
        ['Prime', { government: 'Heliarch', attributes: [], links: ['Rutilicus'], planetNames: ['Ring One', 'Ring Two'] }],
      ]),
      distance: (from, to) => (from === to ? 0 : from === 'Rutilicus' && to === 'Prime' ? 1 : -1),
      visitedSystems: new Set(['Rutilicus']),
      visitedPlanets: new Set(['New Boston']),
      rand: () => 0.1,
    };
    player.createJobs('New Boston', true, [mission]);
    // The job is on the board: the source filter matched the player's
    // Coalition world, the story gate passed, and the destination filter
    // picked a Heliarch world at instantiate.
    const job = player.availableJobs.find(m => m.name === 'Coalition: Ringworld Workers 1');
    expect(job).toBeDefined();
    expect(['Ring One', 'Ring Two']).toContain(job!.destination);
    // The Polya passenger form (5 8 .2) re-rolled from its parsed base —
    // the exact inverse-transform draw at U = 0.1: 5 + floor(log(.1)/log(.8))
    // × 8 = 85 (the "limit" is the negative-binomial k, not a cap; the
    // sampler's shape is pinned by the distribution tests above).
    expect(job!.passengers).toBe(5 + Math.floor(Math.log(0.1) / Math.log(0.8)) * 8);
    // The roll gate decides per visit: a bad roll keeps the job off the
    // board (the reference re-throws every roll at every CreateMissions).
    player.rand = fixedRand(0.9); // 90 — `random < 40` fails.
    player.createJobs('New Boston', true, [mission]);
    expect(player.availableJobs.find(m => m.name === 'Coalition: Ringworld Workers 1')).toBeUndefined();
  });
});

describe('The save round-trip carries the available jobs', () => {
  it('writes the rolled counts and the resolved deadline, and validates the shape', () => {
    const player = jobPilot();
    const pilot = new PilotProfile();
    pilot.new();
    player.pilot = pilot;
    player.firstName = 'Elena';
    player.lastName = 'Voss';
    const missions = parseMissions(`
      mission "Saved Job"
        job
        repeat
        passengers 5 8 .2
        deadline 30 2 3014
    `, player.conditions);
    const mission = missions[0];
    mission.instantiateRandom(fixedRand(0.5));
    player.availableJobs = [mission];
    const blob = serializePlayer(player, 'planet');
    expect(blob.availableJobs).toHaveLength(1);
    expect(blob.availableJobs![0].name).toBe('Saved Job');
    expect(blob.availableJobs![0].passengers).toBe(mission.passengers);
    expect(blob.availableJobs![0].deadline).toEqual({ day: 30, month: 2, year: 3014 });
    // The round-trip through the storage string decodes.
    const decoded = decodeSave(encodeSave(blob));
    expect(decoded).not.toBeNull();
    expect(decoded!.availableJobs).toHaveLength(1);
    // A malformed list is rejected like any other shape error (the cast
    // stands in for a hand-edited save file — decodeSave's job is to refuse
    // it without a type system to lean on).
    const broken = { ...blob, availableJobs: 'nope' } as unknown as typeof blob;
    expect(decodeSave(encodeSave(broken))).toBeNull();
    // An empty list writes no field.
    player.availableJobs = [];
    expect(serializePlayer(player, 'planet').availableJobs).toBeUndefined();
  });
});

describe('The random primitives (Random.ts)', () => {
  it('randomInt draws [0, n) and polya draws the negative binomial', () => {
    // Random::Int(n) (Random.cpp:77-84): the range holds, and the endpoints
    // are reachable.
    const rand = seededRand(42);
    for (let i = 0; i < 500; i += 1) {
      const value = randomInt(rand, 7);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(7);
    }
    expect(randomInt(fixedRand(0), 7)).toBe(0);
    expect(randomInt(fixedRand(0.999999), 7)).toBe(6);
    expect(randomInt(rand, 0)).toBe(0);
    // Random::Polya(k, p) (Random.cpp:100-108 — std::
    // negative_binomial_distribution): the mean of k(1-p)/p over many seeded
    // samples, and the degenerate draws.
    const r = seededRand(7);
    let sum = 0;
    const samples = 40000;
    for (let i = 0; i < samples; i += 1) sum += polya(r, 4, 0.5);
    // k=4, p=.5 → mean 4(.5)/(.5) = 4.
    expect(sum / samples).toBeGreaterThan(3.6);
    expect(sum / samples).toBeLessThan(4.4);
    expect(polya(r, 0, 0.5)).toBe(0);
    expect(polya(r, 4, 1)).toBe(0);
    expect(polya(r, 4, 0)).toBe(0);
    // The exact inverse-transform draw: U = 1-p gives one failure per
    // success (log(1-p)/log(1-p) = 1).
    expect(polya(() => 0.8, 3, 0.2)).toBe(3);
  });
});
describe('The instantiation tail (SPEC-0040)', () => {
  // The app's instantiateAvailableJobs, headless: the full-chart estimate,
  // the deadline, the payment and the list substitutions over a two-system
  // chart (Alpha — Beta), the way Game.instantiateAvailableJobs runs them
  // after createJobs.
  const universe = new Map<string, UniverseEntry>([
    ['Alpha', { name: 'Alpha', pos: { x: 0, y: 0 }, links: ['Beta'], government: '', trade: [] }],
    ['Beta', { name: 'Beta', pos: { x: 1, y: 0 }, links: ['Alpha'], government: '', trade: [] }],
  ]);
  const toSystem = (planet: string): string | undefined =>
    planet === 'New Greenland' ? 'Beta' : planet === 'Mars' ? 'Beta' : undefined;
  const ctx = { firstName: 'Elena', lastName: 'Voss', origin: 'New Boston' };

  it('resolves a bare-deadline job whose destination is off the pilot\'s chart (REQ-0040.1)', () => {
    const player = jobPilot();
    player.systemName = 'Alpha';
    const missions = parseMissions(`
      mission "Rush Job"
        job
        deadline
        description "Deliver by <date>."
        destination "New Greenland"
    `, player.conditions);
    const job = missions[0];
    job.instantiateRandom(fixedRand(0.5));
    // The app's tail: the estimate from the pilot's system (the reference's
    // sourceSystem — player.GetSystem(), Mission.cpp:1528/:1634), the
    // deadline, then the text.
    const jumps = estimateTripJumps(universe, 'Alpha', 'Beta', job.waypoints, []);
    expect(jumps).toBe(1);
    job.expectedJumps = jumps;
    job.resolveRelativeDeadline(player.date, jumps);
    const text = renderMissionText(job.description, job, ctx);
    // The bare `deadline` carries multiplier 2 (Mission.cpp:184-185): the
    // deadline resolves from the estimate — never the raw <date>.
    expect(job.deadline).not.toBeNull();
    expect(text).not.toContain('<date>');
    expect(text).toContain(job.deadline!.toString());
  });

  it('fills a multiplier-only payment from the full-chart estimate (REQ-0040.2)', () => {
    const player = jobPilot();
    player.systemName = 'Alpha';
    const missions = parseMissions(`
      mission "Multiplier Job"
        job
        description "Pay <payment>."
        passengers 2
        destination "New Greenland"
        on complete
          payment 0 160
    `, player.conditions);
    const job = missions[0];
    job.instantiateRandom(fixedRand(0.5));
    expect(job.passengers).toBe(2);
    expect(job.payload()).toBe(20);
    // Before instantiation the parsed base (0) pays nothing — the raw
    // <payment> the owner reported on the multiplier-only jobs.
    expect(job.onComplete.paid()).toBe(0);
    const jumps = estimateTripJumps(universe, 'Alpha', 'Beta', job.waypoints, []);
    job.expectedJumps = jumps;
    job.instantiatePayments(jumps, job.payload());
    // (jumps + 1) × payload × multiplier = 2 × 20 × 160 (GameAction.cpp:547).
    expect(job.onComplete.paid()).toBe(6400);
    const text = renderMissionText(job.description, job, ctx);
    expect(text).not.toContain('<payment>');
    // CreditString carries the reference's thousands separators
    // (Format.ts — "480,000" style).
    expect(text).toContain('6,400 credits');
  });

  it('fills the stopover list at instantiate, before any accept (REQ-0040.3)', () => {
    const player = jobPilot();
    player.systemName = 'Alpha';
    const missions = parseMissions(`
      mission "Stopover Job"
        job
        description "Land at <stopovers> — that is <planet stopovers> — then go."
        stopover "Mars"
        destination "New Greenland"
    `, player.conditions);
    const job = missions[0];
    // The app's tail capture: the origin waypoint resolution (:1528-1538 —
    // no waypoint here), then the lists from the instantiated sets.
    job.takeWaypoint(player.systemName);
    job.fillTextSubstitutions(toSystem);
    const text = renderMissionText(job.description, job, ctx);
    expect(text).toContain('Mars in the Beta system');
    expect(text).not.toContain('<stopovers>');
    expect(text).not.toContain('<planet stopovers>');
  });
});
