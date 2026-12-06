// The politics unification: the flight view's traffic hostility checks and
// the mission reputation writes share ONE Politics instance — the app's
// memoized one (Game.ensurePolitics). Before the fix the flight view built
// its own Politics from its own governments load, so a mission's reputation
// write (the reference's mission actions write the GameData politics
// singleton — Government.cpp:948-980) never reached the sky's hostility
// checks. The pins: the two source shapes (no second instance; the memoized
// one is handed over), the cheats' dual write (harmless on the shared
// instance), and the real bunrodea accept write visible to the traffic-side
// reader.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import { parseGovernmentNode, type GovernmentInfo } from '../data/GovernmentData.ts';
import { Politics } from '../game/Politics.ts';
import { ConditionsStore } from '../game/ConditionsStore.ts';
import { ConditionAssignments } from '../game/ConditionAssignments.ts';
import { applyCheat } from '../game/Cheats.ts';
import { PlayerInfo } from '../game/PlayerInfo.ts';

// The real governments (governments.txt) — the same map Game's memoized
// politics seeds from (loadGovernments is itself memoized).
function realGovernments(): Map<string, GovernmentInfo> {
  const governments = new Map<string, GovernmentInfo>();
  const root = parseData(readFileSync('endless-sky/data/governments.txt', 'utf8'));
  for (const node of root.children) {
    if (node.tokenOr(0) !== 'government') continue;
    const info = parseGovernmentNode(node);
    if (info.name) governments.set(info.name, info);
  }
  return governments;
}

describe('the politics unification (Game ↔ FlightScreen)', () => {
  it('the flight view builds no politics of its own', () => {
    const source = readFileSync('src/ui/FlightScreen.ts', 'utf8');
    // The second instance is gone — initTrafficFleet resolves the injected
    // promise (this.politics) into the traffic tick.
    expect(source).not.toContain('new Politics(');
    expect(source).toContain('this.politics');
  });

  it('the app hands the memoized instance to the flight screen and the cheats', () => {
    const source = readFileSync('src/app/Game.ts', 'utf8');
    // flightScreen()'s options carry ensurePolitics() — the same memoized
    // promise wirePolitics assigns to player.politics.
    expect(source).toContain('politics: this.ensurePolitics()');
    // The cheats menu writes the same instance (its reputation action).
    expect(source).toContain('ensurePolitics: () => this.ensurePolitics()');
  });

  it('the cheats\' reputation write lands on the shared instance and the seed', () => {
    // The cheats' dual write (Cheats.ts): the live instance (the sky reads
    // it now) and the governments map's seed (a future Politics over the
    // same map carries it). Both stay correct with the one instance.
    const governments = realGovernments();
    const politics = new Politics(governments);
    const result = applyCheat(new PlayerInfo(), politics,
      { kind: 'reputation', government: 'Pirate', value: -25 }, governments);
    expect(result.ok).toBe(true);
    expect(politics.reputation('Pirate')).toBe(-25);
    expect(governments.get('Pirate')!.initialPlayerReputation).toBe(-25);
    expect(new Politics(governments).reputation('Pirate')).toBe(-25);
  });

  it('a mission write on the shared instance is visible to the traffic-side reader', () => {
    const governments = realGovernments();
    // The ONE instance — Game.ensurePolitics memoizes it, wirePolitics hands
    // it to the player and the flight view resolves the same promise.
    const politics = new Politics(governments);
    // The mission writer: the "reputation: " condition provider (PlayerInfo
    // .ts) — mirror its wiring over a bare store.
    const store = new ConditionsStore();
    store.providePrefixed('reputation: ',
      name => Math.trunc(politics.reputation(name)),
      (name, value) => politics.setReputation(name, value));
    // The seeds (governments.txt, measured): Bunrodea, (Megasa) and (Erabu)
    // start at 1; (Guard) at -1.
    expect(politics.reputation('Bunrodea')).toBe(1);
    expect(politics.reputation('Bunrodea (Guard)')).toBe(-1);
    expect(politics.reputation('Bunrodea (Megasa)')).toBe(1);
    expect(politics.reputation('Bunrodea (Erabu)')).toBe(1);
    // The real mission's on-accept block — "First Contact: Bunrodea
    // (Hostile)" sets the four reputations to 0 (bunrodea missions.txt:56-59).
    const root = parseData(readFileSync('endless-sky/data/bunrodea/bunrodea missions.txt', 'utf8'));
    const mission = root.children.find(n =>
      n.tokenOr(0) === 'mission' && n.tokenOr(1) === 'First Contact: Bunrodea (Hostile)');
    expect(mission).toBeDefined();
    const onAccept = mission!.children.find(n => n.tokenOr(0) === 'on' && n.tokenOr(1) === 'accept');
    expect(onAccept).toBeDefined();
    const assignments = new ConditionAssignments(store);
    for (const child of onAccept!.children) assignments.add(child);
    assignments.apply(store);
    // The traffic-side reader — the same instance the flight view holds:
    expect(politics.reputation('Bunrodea')).toBe(0);
    expect(politics.reputation('Bunrodea (Guard)')).toBe(0);
    expect(politics.reputation('Bunrodea (Megasa)')).toBe(0);
    expect(politics.reputation('Bunrodea (Erabu)')).toBe(0);
    // The provider's read side agrees (truncated — PlayerInfo.cpp:4726).
    expect(store.get('reputation: Bunrodea')).toBe(0);
  });
});