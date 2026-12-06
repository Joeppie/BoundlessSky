// The hail system (src/game/Hails.ts) — the selection checked against the
// real data: the governments of governments.txt, the whole-tree phrase
// registry (src/data/PhraseData.ts), the politics seeded from the real
// `player reputation` values.
//
// The contract these tests hold (the reference citations live in Hails.ts):
//   - the pool pick: Government::GetHail (Government.cpp:705-717) — enemy or
//     friendly by Politics::IsEnemy, disabled or not, "" when the government
//     states no such phrase;
//   - the H-key selection's order: mute → no response, unknown language →
//     the alien voice, else the ship's government pool (HailPanel.cpp:56-140);
//   - the substitutions: <npc> from the hailed ship's given name
//     (Ship.cpp:1972) and the player keys (PlayerInfo.cpp:2952-2992) fill —
//     measured: the only <...> tokens inside the pool-referenced phrases are
//     <last> (friendly civilian), <ship> and <system> (the ka'het pools);
//   - the ambient gates: CanSendHail (Ship.cpp:1998-2024) — ported, tested;
//     the cadence itself (Engine.cpp:2153-2177) is not wired (Hails.ts header);
//   - the four hardcoded friendly lines are gone from FlightScreen.ts.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import { parseGovernmentNode, type GovernmentInfo } from '../data/GovernmentData.ts';
import { LoadedPhraseRegistry, parsePhraseFile, PHRASE_FILES } from '../data/PhraseData.ts';
import { Politics, PLAYER_GOVERNMENT } from './Politics.ts';
import { Date as GameDate } from '../util/Date.ts';
import {
  hail, hailPool, governmentHail, governmentHailPhraseName, renderHailText,
  playerHailSubstitutions, canSendHail,
  NO_RESPONSE_HAIL, UNRECOGNIZED_LANGUAGE_HAIL,
  type HailTarget,
} from './Hails.ts';
import type { PhraseRegistry } from './Phrase.ts';

// The real governments + the whole-tree phrase registry, once per file run.
function realGovernments(): Map<string, GovernmentInfo> {
  const root = parseData(readFileSync('endless-sky/data/governments.txt', 'utf8'));
  const governments = new Map<string, GovernmentInfo>();
  for (const node of root.children) {
    if (node.tokenOr(0) !== 'government') continue;
    const gov = parseGovernmentNode(node);
    if (gov.name) governments.set(gov.name, gov);
  }
  return governments;
}

function loadPhraseRegistry(): PhraseRegistry {
  const registry = new LoadedPhraseRegistry();
  for (const url of PHRASE_FILES) {
    parsePhraseFile(parseData(readFileSync(`endless-sky/${url}`, 'utf8')), registry);
  }
  return registry;
}

const governments = realGovernments();
const phrases = loadPhraseRegistry();
const politics = new Politics(governments);

// A test pilot — the scenario's date and a named flagship.
const playerState = {
  firstName: 'Tester',
  lastName: 'Testerson',
  systemName: 'Rutilicus',
  previousSystem: '',
  previousPlanet: '',
  date: new GameDate(16, 11, 3013),
  flagship: { givenName: 'Testbed', modelName: 'Arrow' },
};

// A generator cycling [0, 1) — deterministic, and the draws walk the
// sentence/choice space (the codebase's fixed-draw pattern).
function cycling(steps = 4096): () => number {
  let i = 0;
  return () => (i++ % steps) / steps;
}

// A fresh generator per render: the first draw picks the sentence, the rest
// the choices (Phrase::Get's order, Phrase.cpp:102-122).
function fixedRender(sentence: number): () => number {
  let first = true;
  return () => {
    if (first) { first = false; return sentence; }
    return 0.5;
  };
}

function target(overrides: Partial<HailTarget> = {}): HailTarget {
  return {
    government: 'Merchant',
    givenName: 'Test Target',
    personality: [],
    category: '',
    isDisabled: false,
    ...overrides,
  };
}

function context(overrides: Partial<Parameters<typeof hail>[1]> = {}): Parameters<typeof hail>[1] {
  return {
    governments,
    politics,
    phrases,
    substitutions: playerHailSubstitutions(playerState),
    ...overrides,
  };
}

describe('Pool selection (Government::GetHail, Government.cpp:705-717)', () => {
  it('picks the pool by enemy and disabled state', () => {
    expect(hailPool(false, false)).toBe('friendly');
    expect(hailPool(false, true)).toBe('friendly-disabled');
    expect(hailPool(true, false)).toBe('hostile');
    expect(hailPool(true, true)).toBe('hostile-disabled');
  });

  it('reads the phrase names the government states', () => {
    const republic = governments.get('Republic');
    expect(governmentHailPhraseName(republic, 'friendly')).toBe('friendly navy');
    expect(governmentHailPhraseName(republic, 'friendly-disabled')).toBe('friendly disabled');
    expect(governmentHailPhraseName(republic, 'hostile')).toBe('hostile navy');
    expect(governmentHailPhraseName(republic, 'hostile-disabled')).toBe('hostile disabled');
    // A government stating one pool leaves the others null — and GetHail
    // renders "" for them (Government.cpp:714).
    const merchantHostile = governments.get('Merchant (Hostile)');
    expect(governmentHailPhraseName(merchantHostile, 'hostile')).toBe('hostile pirate');
    expect(governmentHailPhraseName(merchantHostile, 'friendly')).toBeNull();
    expect(governmentHailPhraseName(undefined, 'friendly')).toBeNull();
  });

  it('renders the real pools; an unstated pool renders empty', () => {
    // The Republic's friendly pool ("friendly navy", human/hails.txt) draws
    // a non-empty hail; the unstated friendly pool of "Merchant (Hostile)"
    // renders "" — the reference's null-phrase rule.
    const republic = governments.get('Republic');
    const friendly = governmentHail(republic, 'friendly', phrases, fixedRender(0.5));
    expect(friendly.length).toBeGreaterThan(0);
    expect(friendly).not.toContain('${');
    const merchantHostile = governments.get('Merchant (Hostile)');
    expect(governmentHail(merchantHostile, 'friendly', phrases)).toBe('');
    // An unknown government, and a null registry, render "".
    expect(governmentHail(undefined, 'friendly', phrases)).toBe('');
    expect(governmentHail(republic, 'friendly', null)).toBe('');
  });
});

describe('The H-key hail (hail(), HailPanel.cpp:56-140)', () => {
  // The reference rendering of a pool, through the same layers hail() runs —
  // one shared generator, the phrase draw first, the expansion/substitution
  // pass after (Ship.cpp:1967-1973, Message.cpp:251-269).
  function expectedPoolText(government: string, pool: Parameters<typeof governmentHail>[1]): string {
    const gen = fixedRender(0.5);
    const raw = governmentHail(governments.get(government), pool, phrases, gen);
    return renderHailText(
      raw,
      new Map([...playerHailSubstitutions(playerState), ['<npc>', 'Test Target']]),
      phrases, gen,
    );
  }

  it('answers an enemy government with its hostile pool', () => {
    // A fresh pilot is the Pirate government's enemy (its `player reputation`
    // is -10 — Politics::IsEnemy, Politics.cpp:88-97).
    expect(politics.isEnemy(PLAYER_GOVERNMENT, 'Pirate')).toBe(true);
    const outcome = hail(target({ government: 'Pirate' }), context({ rand: fixedRender(0.5) }));
    expect(outcome.kind).toBe('ship');
    if (outcome.kind !== 'ship') return;
    expect(outcome.text.length).toBeGreaterThan(0);
    // The text is the hostile pool's ("hostile pirate"), not the friendly's.
    expect(outcome.text).toBe(expectedPoolText('Pirate', 'hostile'));
  });

  it('answers a friendly government with its friendly pool — and flips when the reputation does', () => {
    // The Merchant are friendly (reputation +10): the "friendly civilian"
    // pool answers.
    expect(politics.isEnemy(PLAYER_GOVERNMENT, 'Merchant')).toBe(false);
    const friendly = hail(target({ government: 'Merchant' }), context({ rand: fixedRender(0.5) }));
    expect(friendly.kind).toBe('ship');
    if (friendly.kind !== 'ship') return;
    expect(friendly.text).toBe(expectedPoolText('Merchant', 'friendly'));
    // Raise the reputation with the pirates above zero and the same ship
    // answers with the friendly pool instead (Politics.cpp:88-97 — the
    // reputation is the whole test).
    const spy = new Politics(governments);
    spy.setReputation('Pirate', 5);
    const asFriend = hail(target({ government: 'Pirate' }), context({ politics: spy, rand: fixedRender(0.5) }));
    const asFoe = hail(target({ government: 'Pirate' }), context({ rand: fixedRender(0.5) }));
    expect(asFriend.kind).toBe('ship');
    expect(asFoe.kind).toBe('ship');
    if (asFriend.kind !== 'ship' || asFoe.kind !== 'ship') return;
    expect(asFriend.text).toBe(expectedPoolText('Pirate', 'friendly'));
    expect(asFoe.text).toBe(expectedPoolText('Pirate', 'hostile'));
    expect(asFriend.text).not.toBe(asFoe.text);
  });

  it('draws the disabled pools when the ship is disabled', () => {
    // The reference's IsDisabled arm (Government.cpp:711-713): an enemy
    // disabled ship answers "hostile disabled ...", a friendly one
    // "friendly disabled ...". The flight view passes the real disabled
    // state (wave 2 — ship.disabled, set when the hull crosses the
    // minimum-hull threshold); these pools render the same either way.
    const disabledFoe = hail(target({ government: 'Pirate', isDisabled: true }), context({ rand: fixedRender(0.5) }));
    expect(disabledFoe.kind).toBe('ship');
    if (disabledFoe.kind !== 'ship') return;
    expect(disabledFoe.text).toBe(expectedPoolText('Pirate', 'hostile-disabled'));
    const disabledFriend = hail(target({ government: 'Republic', isDisabled: true }), context({ rand: fixedRender(0.5) }));
    expect(disabledFriend.kind).toBe('ship');
    if (disabledFriend.kind !== 'ship') return;
    expect(disabledFriend.text).toBe(expectedPoolText('Republic', 'friendly-disabled'));
  });

  it('gives no response to a mute personality or a Drone hull (HailPanel.cpp:61-67)', () => {
    expect(hail(target({ personality: ['mute'] }), context())).toEqual({ kind: 'fixed', text: NO_RESPONSE_HAIL });
    expect(hail(target({ category: 'Drone' }), context())).toEqual({ kind: 'fixed', text: NO_RESPONSE_HAIL });
    // The mute check comes first (HailPanel.cpp:66-69): even a language
    // government's drone is silent, not alien.
    expect(hail(target({ government: 'Korath', personality: ['mute'] }), context())).toEqual({ kind: 'fixed', text: NO_RESPONSE_HAIL });
  });

  it('gives the alien voice to a language the player does not know (HailPanel.cpp:63, :68-69)', () => {
    // This build's player knows no language (the reference grants them
    // through campaign missions — Hails.ts header), so every language
    // government answers with the canned line: Korath, Coalition, Avgi.
    for (const government of ['Korath', 'Coalition', 'Avgi', 'Wanderer']) {
      expect(hail(target({ government }), context())).toEqual({ kind: 'fixed', text: UNRECOGNIZED_LANGUAGE_HAIL });
    }
    // A language-free government answers with its pool.
    const merchant = hail(target({ government: 'Merchant' }), context());
    expect(merchant.kind).toBe('ship');
  });

  it('renders nothing when the ship has nothing to say', () => {
    // A government with no pool for the situation (Ship.cpp:1969-1970 — the
    // empty short-circuit; HailPanel.cpp:432-434 skips the log line): the
    // outcome carries the empty text, and the flight view leaves its status
    // line untouched (FlightScreen.ts hailTarget). "Merchant (Hostile)"
    // states the hostile hail alone — a reputation above zero (the player
    // is not its enemy) leaves the friendly pool unstated, and GetHail
    // renders "" (Government.cpp:714).
    const friendly = new Politics(governments);
    friendly.setReputation('Merchant (Hostile)', 5);
    expect(hail(target({ government: 'Merchant (Hostile)' }), context({ politics: friendly })))
      .toEqual({ kind: 'ship', text: '' });
    // An unknown government, and an unloaded registry, answer the same way.
    expect(hail(target({ government: 'Nowhere' }), context())).toEqual({ kind: 'ship', text: '' });
    expect(hail(target(), context({ phrases: null }))).toEqual({ kind: 'ship', text: '' });
  });

  it('keeps the reference\'s two fixed responses verbatim (HailPanel.cpp:67, :69)', () => {
    expect(NO_RESPONSE_HAIL).toBe('(There is no response to your hail.)');
    expect(UNRECOGNIZED_LANGUAGE_HAIL).toBe('(An alien voice says something in a language you do not recognize.)');
  });
});

describe('Substitutions (Ship.cpp:1967-1973, PlayerInfo.cpp:2952-2992)', () => {
  it('carries the player keys the reference sets in flight', () => {
    const subs = playerHailSubstitutions(playerState);
    expect(subs.get('<first>')).toBe('Tester');
    expect(subs.get('<last>')).toBe('Testerson');
    expect(subs.get('<ship>')).toBe('Testbed');
    expect(subs.get('<flagship>')).toBe('Testbed');
    expect(subs.get('<model>')).toBe('Arrow');
    expect(subs.get('<flagship model>')).toBe('Arrow');
    expect(subs.get('<system>')).toBe('Rutilicus');
    expect(subs.get('<current system>')).toBe('Rutilicus');
    expect(subs.get('<date>')).toBe(playerState.date!.toString());
    expect(subs.get('<day>')).toBe(playerState.date!.longString());
    // <current planet> is absent exactly as in flight — the reference sets it
    // only while landed (SetPlanet(nullptr) on leaving, Engine.cpp:360);
    // the previous-system/planet keys only when known.
    expect(subs.has('<current planet>')).toBe(false);
    expect(subs.has('<previous system>')).toBe(false);
    const known = playerHailSubstitutions({ ...playerState, previousSystem: 'Aludra', previousPlanet: 'Mars' });
    expect(known.get('<previous system>')).toBe('Aludra');
    expect(known.get('<previous planet>')).toBe('Mars');
  });

  it('fills <last> in the real "friendly civilian" hail (human/hails.txt:2526)', () => {
    // The Merchant's friendly pool is "friendly civilian" — 61 definitions,
    // one of which reads " Captain <last>. " (:2519-2530). A deterministic
    // sweep of draws: the key fills (the surname shows), and no draw keeps a
    // raw token.
    const merchant = governments.get('Merchant');
    const rand = cycling();
    let sawSurname = false;
    for (let i = 0; i < 1500; i++) {
      const outcome = hail(target({ government: 'Merchant' }), context({ rand }));
      if (outcome.kind !== 'ship') throw new Error('expected a ship hail');
      expect(outcome.text).not.toContain('<last>');
      expect(outcome.text).not.toContain('${');
      if (outcome.text.includes('Captain Testerson')) sawSurname = true;
    }
    expect(sawSurname).toBe(true);
    expect(merchant).toBeDefined();
  });

  it('fills every government pool\'s tokens (measured: <last>, <ship>, <system>)', () => {
    // The measurement (2026-12-06): inside the 95 phrase names the
    // governments' hail keys reference, the only <...> tokens are <last>
    // (friendly civilian), <ship> and <system> (the ka'het pools) — all
    // player keys. Every pool draws substitutions filled and phrases
    // expanded; a stated pool never renders empty.
    const rand = cycling();
    const playerKeys = ['<first>', '<last>', '<ship>', '<model>', '<flagship>', '<flagship model>',
      '<system>', '<current system>', '<date>', '<day>', '<npc>', '<previous system>', '<previous planet>'];
    let pools = 0;
    for (const gov of governments.values()) {
      for (const pool of ['friendly', 'friendly-disabled', 'hostile', 'hostile-disabled'] as const) {
        const name = governmentHailPhraseName(gov, pool);
        if (!name) continue;
        ++pools;
        const text = governmentHail(gov, pool, phrases, rand);
        expect(text.length, `${gov.name} ${pool}`).toBeGreaterThan(0);
        for (const key of playerKeys) expect(text, `${gov.name} ${pool}`).not.toContain(key);
        expect(text, `${gov.name} ${pool}`).not.toContain('${');
      }
    }
    // The 95 distinct pool names over the governments' stated keys:
    expect(pools).toBeGreaterThan(90);
  });

  it('expands ${...} before substituting (Message.cpp:251-269, MissionText.ts order)', () => {
    // The registry knows "human names" (human/names.txt) — the expansion
    // layer renders it; the substitution layer then fills <last>.
    const registry = new LoadedPhraseRegistry();
    parsePhraseFile(parseData(`
phrase "greeting"
	word
		"Hey <last>, "
	phrase
		"human names"
`), registry);
    const rendered = renderHailText(registry.find('greeting')!.get(), new Map([['<last>', 'Testerson']]), registry);
    expect(rendered).not.toContain('${');
    expect(rendered).toContain('Testerson');
  });
});

describe('CanSendHail (Ship.cpp:1998-2024) — the ambient gates', () => {
  const base = {
    sameSystem: true,
    isPlayerShip: false,
    isMute: false,
    isQuiet: false,
    playerKnowsLanguage: false,
    allowUntranslated: false,
  };

  it('gates on system, ownership and the personality flags', () => {
    const merchant = governments.get('Merchant');
    expect(canSendHail({ ...base, government: merchant })).toBe(true);
    expect(canSendHail({ ...base, government: merchant, sameSystem: false })).toBe(false);
    expect(canSendHail({ ...base, government: merchant, isPlayerShip: true })).toBe(false);
    expect(canSendHail({ ...base, government: merchant, isMute: true })).toBe(false);
    expect(canSendHail({ ...base, government: merchant, isQuiet: true })).toBe(false);
    expect(canSendHail({ ...base, government: undefined })).toBe(false);
  });

  it('gates on the language, unless the government sends untranslated hails', () => {
    // The Korath speak Korath and send their hails untranslated (the
    // ambient path's rule, Engine.cpp:2163): the ambient roll reaches them,
    // the direct-hail and AI paths (allowUntranslated false, Ship.cpp:2020-
    // 2021) do not.
    const korath = governments.get('Korath');
    expect(canSendHail({ ...base, government: korath })).toBe(false);
    expect(canSendHail({ ...base, government: korath, allowUntranslated: true })).toBe(true);
    // The Coalition speak Coalition without the untranslated flag: even the
    // ambient roll is blocked — the player knows no language.
    const coalition = governments.get('Coalition');
    expect(coalition?.language).toBe('Coalition');
    expect(canSendHail({ ...base, government: coalition, allowUntranslated: true })).toBe(false);
    // ...but a player who learned the language hears them (the reference's
    // condition read, Ship.cpp:2021).
    expect(canSendHail({ ...base, government: coalition, playerKnowsLanguage: true })).toBe(true);
    // The language-free Merchant always pass.
    expect(canSendHail({ ...base, government: governments.get('Merchant') })).toBe(true);
  });
});

describe('The hardcoded friendly lines are gone (FlightScreen.ts)', () => {
  it('no hardcoded hail line remains in the flight view', () => {
    const source = readFileSync('src/ui/FlightScreen.ts', 'utf8');
    // The four lines the pre-data-driven build carried:
    expect(source).not.toContain('I just got back from seeing the latest at the club.');
    expect(source).not.toContain("Keep your transponder clear and we won't have problems.");
    expect(source).not.toContain('A fine day to be out of the system, isn\'t it?');
    expect(source).not.toContain("We're just trading runs — nothing to worry about.");
    expect(source).not.toContain('FRIENDLY_HAILS');
  });
});
