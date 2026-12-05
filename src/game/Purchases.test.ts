// Purchase gating and availability — the reference's license checks
// (ShopPanel::LicenseCost, ShopPanel.cpp:738-761; the refusals
// ShipyardPanel.cpp:342-344 and OutfitterPanel.cpp:522-531, messages verbatim)
// and the reputation gate on a planet's services (Politics::CanUseServices,
// Politics.cpp:205-217, over the planet's "required reputation" and the
// player's seeded reputation), over the real reference data. Plus the cheats
// menu's state mutations (src/game/Cheats.ts — a testing tool, docs/LIMITS.md).
//
// The data facts these tests lean on (the pin, v0.11.4):
//   - human/ships.txt:205-206 — "Auxiliary" requires the "Navy Auxiliary"
//     license; Gunboat/Frigate/Cruiser/... require "Navy" (ships.txt:1139,
//     1933, 2054-2055).
//   - human/outfits.txt:566-571 — "Navy License" carries no cost (mission-
//     granted), so LicenseCost is -1 for it: the shipyard refuses, the
//     reference's message. "Pilot's License" (outfits.txt:558-564) costs
//     120000 and is sold by "Basic Outfits"/"Common Outfits"
//     (sales.txt:165,207) — the buyable-license path.
//   - governments.txt:2144 — the Republic seeds the player's reputation at 2;
//     map planets.txt:1402+ — Earth ("required reputation" 2, Sol's
//     government is the Republic, systems.txt:30869); New Boston names none
//     (0).

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import { parseShips, Ship } from './Ship.ts';
import { parseOutfit, parseOutfits, type Outfit } from './Outfit.ts';
import { parsePlanet } from './Planet.ts';
import { ConditionsStore } from './ConditionsStore.ts';
import { PlayerInfo } from './PlayerInfo.ts';
import { Politics } from './Politics.ts';
import { parseGovernmentNode, type GovernmentInfo } from '../data/GovernmentData.ts';
import {
  licenseCost,
  SHIP_LICENSE_REFUSAL,
  OUTFIT_LICENSE_REFUSAL,
  outfitLicenseMoneyMessage,
  shipLicenseNote,
  shipLicenseTippingPointMessage,
} from './Licenses.ts';
import { applyCheat } from './Cheats.ts';

// --- the real data -----------------------------------------------------------

const humanShips: Ship[] = parseShips(parseData(readFileSync('endless-sky/data/human/ships.txt', 'utf8')));
const shipByName = (name: string): Ship => {
  const ship = humanShips.find(s => s.name === name);
  if (!ship) throw new Error(`ship "${name}" not found in human/ships.txt`);
  return ship;
};

const outfitCatalog = new Map<string, Outfit>();
for (const file of ['outfits', 'weapons', 'engines', 'power']) {
  for (const outfit of parseOutfits(parseData(readFileSync(`endless-sky/data/human/${file}.txt`, 'utf8')))) {
    outfitCatalog.set(outfit.name, outfit);
  }
}

const planetsRoot = parseData(readFileSync('endless-sky/data/map planets.txt', 'utf8'));
const planetNode = (name: string) => {
  const node = planetsRoot.children.find(n => n.tokenOr(0) === 'planet' && n.tokenOr(1) === name);
  if (!node) throw new Error(`planet "${name}" not found in map planets.txt`);
  return node;
};

const governments = new Map<string, GovernmentInfo>();
{
  const root = parseData(readFileSync('endless-sky/data/governments.txt', 'utf8'));
  for (const node of root.children) {
    if (node.tokenOr(0) !== 'government') continue;
    const gov = parseGovernmentNode(node);
    if (gov.name) governments.set(gov.name, gov);
  }
}

// --- license parsing ----------------------------------------------------------

describe('license parsing (the reference Outfit.cpp:385-396)', () => {
  it('reads a ship\'s licenses from its attributes block (the real ships.txt)', () => {
    expect(shipByName('Auxiliary').licenses).toEqual(['Navy Auxiliary']);
    expect(shipByName('Gunboat').licenses).toEqual(['Navy']);
    expect(shipByName('Bactrian').licenses).toEqual(['City-Ship']);
    // A ship without the key needs none.
    expect(shipByName('Shuttle').licenses).toEqual([]);
  });

  it('reads inline and indented license lists, deduped', () => {
    const inline = parseShips(parseData('ship "Inline"\n\tattributes\n\t\tlicenses "Alpha" "Beta"\n'))[0];
    expect(inline.licenses).toEqual(['Alpha', 'Beta']);
    const listed = parseShips(parseData(
      'ship "Listed"\n\tattributes\n\t\tlicenses\n\t\t\tNavy\n\t\t\tMilitia\n\t\t\tNavy\n',
    ))[0];
    // The duplicate is dropped, like Outfit::AddLicense (Outfit.cpp:887-893).
    expect(listed.licenses).toEqual(['Navy', 'Militia']);
  });

  it('reads an outfit\'s top-level licenses, inline and indented', () => {
    const listed = parseOutfit(parseData('outfit "Listed"\n\tlicenses\n\t\tNavy\n\t\tMilitia\n').children[0]);
    expect(listed.licenses).toEqual(['Navy', 'Militia']);
    const inline = parseOutfit(parseData('outfit "Inline"\n\tlicenses "Alpha" "Beta"\n').children[0]);
    expect(inline.licenses).toEqual(['Alpha', 'Beta']);
  });

  it('finds no license requirements in the human outfit files at the pin', () => {
    // The avgi/coalition files require licenses; the human faction's do not —
    // the outfitter's license path is reachable in principle, inert here.
    for (const outfit of outfitCatalog.values()) {
      expect(outfit.licenses).toEqual([]);
    }
  });
});

// --- LicenseCost and the refusals ---------------------------------------------

describe('licenseCost (ShopPanel::LicenseCost, ShopPanel.cpp:738-761)', () => {
  const ctx = (overrides: {
    held?: string[];
    stock?: string[];
    catalog?: Map<string, Outfit>;
  } = {}) => ({
    hasLicense: (name: string) => (overrides.held ?? []).includes(name),
    catalog: overrides.catalog ?? outfitCatalog,
    planetStock: new Set(overrides.stock ?? []),
  });

  it('refuses a license the player cannot buy — the real Navy licenses cost nothing', () => {
    // "Navy Auxiliary License" exists but carries no cost (human/outfits.txt:
    // 573-578): mission-granted, never purchasable — LicenseCost is -1 even
    // with the license outfit "in stock", and the shipyard refuses with
    // SHIP_LICENSE_REFUSAL (the screen's message, ShipyardPanel.cpp:342-344).
    const auxiliary = shipByName('Auxiliary');
    expect(outfitCatalog.get('Navy Auxiliary License')?.cost).toBe(0);
    expect(licenseCost(auxiliary.licenses, ctx({ stock: ['Navy Auxiliary License'] }))).toBe(-1);
    expect(licenseCost(auxiliary.licenses, ctx())).toBe(-1);
    // The same for the Navy ships (Gunboat and friends).
    expect(licenseCost(shipByName('Gunboat').licenses, ctx({ stock: ['Navy License'] }))).toBe(-1);
  });

  it('prices a buyable license — the real Pilot\'s License (120000, sales.txt:165)', () => {
    // The license name is the root the start scenario sets ("license: Pilot's",
    // starts.txt:31); the lookup appends " License" to it (ShopPanel.cpp:755).
    expect(outfitCatalog.get("Pilot's License")?.cost).toBe(120000);
    const stock = ["Pilot's License"];
    // Not held, sold here: the license joins the price.
    expect(licenseCost(["Pilot's"], ctx({ stock }))).toBe(120000);
    // Held: nothing to pay.
    expect(licenseCost(["Pilot's"], ctx({ held: ["Pilot's"], stock }))).toBe(0);
    // Not sold here: unavailable — the refusal, not a price.
    expect(licenseCost(["Pilot's"], ctx())).toBe(-1);
  });

  it('sums the costs of several unheld licenses', () => {
    const catalog = new Map(outfitCatalog);
    catalog.set('Alpha License', parseOutfit(parseData('outfit "Alpha License"\n\tcost 100\n').children[0]));
    catalog.set('Beta License', parseOutfit(parseData('outfit "Beta License"\n\tcost 250\n').children[0]));
    const stock = ['Alpha License', 'Beta License'];
    expect(licenseCost(['Alpha', 'Beta'], ctx({ catalog, stock }))).toBe(350);
    expect(licenseCost(['Alpha', 'Beta'], ctx({ catalog, stock, held: ['Alpha'] }))).toBe(250);
    // One of the two is not sold here: unavailable.
    expect(licenseCost(['Alpha', 'Beta'], ctx({ catalog, stock: ['Alpha License'] }))).toBe(-1);
  });

  it('the refusal messages are the reference\'s, verbatim', () => {
    expect(SHIP_LICENSE_REFUSAL).toBe(
      'Buying this ship requires a special license. You will probably need to complete some sort of mission to get one.',
    );
    expect(OUTFIT_LICENSE_REFUSAL).toBe(
      "You cannot buy this outfit, because it requires a license that you don't have.",
    );
    // OutfitterPanel.cpp:522-526.
    expect(outfitLicenseMoneyMessage(1000, 500, 400)).toBe(
      "You don't have enough money to buy this outfit because you also need to buy a license for it. You need a further 1,100 credits.",
    );
    // ShipyardPanel.cpp:361-366 (the license cost as the tipping point).
    expect(shipLicenseTippingPointMessage(120000)).toBe(
      'You do not have enough credits to buy this ship, because it will cost you an extra 120,000 credits to buy the necessary licenses. Consider checking if the bank will offer you a loan.',
    );
    // ShipyardPanel.cpp:385-388 (the name-dialog note).
    expect(shipLicenseNote(120000, 'Auxiliary')).toBe(
      'Note: you will need to pay 120,000 credits for the licenses required to operate this ship, in addition to its cost. If that is okay with you, go ahead and enter a name for your brand new Auxiliary!',
    );
  });
});

// --- the purchase flows the screens wire ---------------------------------------

describe('the license purchase flows (PlayerInfo, what the screens call)', () => {
  const makeCatalog = (): Map<string, Outfit> => {
    const catalog = new Map(outfitCatalog);
    catalog.set('Test License', parseOutfit(parseData('outfit "Test License"\n\tcategory "Licenses"\n\tcost 500\n').children[0]));
    return catalog;
  };

  it('a buyable license: the shipyard pays it first and records it (BuyShip:476-483)', () => {
    const catalog = makeCatalog();
    const ship = parseShips(parseData(
      'ship "Licensed"\n\tattributes\n\t\tcategory "Utility"\n\t\tlicenses\n\t\t\tTest\n\t\t"cost" 1000\n\t\t"outfit space" 100\n',
    ))[0];
    const player = new PlayerInfo();
    player.account.credits = 5000;
    const stock = new Set(['Test License']);
    const cost = licenseCost(ship.licenses, {
      hasLicense: (name) => player.hasLicense(name),
      catalog,
      planetStock: stock,
    });
    expect(cost).toBe(500);
    // The reference's order: the licenses are paid and recorded first…
    expect(player.buyLicenses(ship.licenses, cost)).toBe(true);
    expect(player.hasLicense('Test')).toBe(true);
    expect(player.account.credits).toBe(4500);
    // …then the hull.
    expect(player.buyShip(ship, 'Licensed', catalog)).toBe(true);
    expect(player.account.credits).toBe(3500);
    expect(player.flagship()?.givenName).toBe('Licensed');
  });

  it('buyLicenses refuses without changing anything when the player cannot pay', () => {
    const player = new PlayerInfo();
    player.account.credits = 100;
    expect(player.buyLicenses(['Test'], 500)).toBe(false);
    expect(player.account.credits).toBe(100);
    expect(player.hasLicense('Test')).toBe(false);
  });

  it('a held license in the set is not re-recorded, and its cost is not charged', () => {
    const player = new PlayerInfo();
    player.account.credits = 5000;
    player.addLicense('Test');
    // LicenseCost counts only the unheld licenses (ShopPanel.cpp:752-759): a
    // set whose other half is held costs just the unheld one's license.
    const catalog = makeCatalog();
    catalog.set('Other License', parseOutfit(parseData('outfit "Other License"\n\tcost 500\n').children[0]));
    const cost = licenseCost(['Test', 'Other'], {
      hasLicense: (name) => player.hasLicense(name),
      catalog,
      planetStock: new Set(['Other License']),
    });
    expect(cost).toBe(500);
    expect(player.buyLicenses(['Test', 'Other'], cost)).toBe(true);
    expect(player.account.credits).toBe(4500);
    expect(player.conditions.get('license: Test')).toBe(1);
    expect(player.hasLicense('Other')).toBe(true);
  });
});

// --- reputation-based service availability --------------------------------------

describe('reputation-based service availability (Politics::CanUseServices)', () => {
  it('reads the required reputation from the real planets (Earth 2, New Boston 0)', () => {
    const conditions = new ConditionsStore();
    const earth = parsePlanet(planetNode('Earth'), conditions);
    const boston = parsePlanet(planetNode('New Boston'), conditions);
    expect(earth.requiredReputation).toBe(2);
    expect(boston.requiredReputation).toBe(0);
  });

  it('a fresh pilot (Republic reputation 2) may use Earth\'s services, a reputation-1 pilot may not', () => {
    // The real data: the Republic seeds the player's reputation at 2
    // (governments.txt:2144); Earth requires 2 (map planets.txt:1418) and
    // follows Sol's government, the Republic (systems.txt:30869).
    expect(governments.get('Republic')?.initialPlayerReputation).toBe(2);
    const politics = new Politics(governments);
    expect(politics.canUseServices('Republic', 2)).toBe(true);
    politics.setReputation('Republic', 1);
    expect(politics.canUseServices('Republic', 2)).toBe(false);
    // Accepted again once the reputation is at or above the requirement.
    politics.setReputation('Republic', 2);
    expect(politics.canUseServices('Republic', 2)).toBe(true);
    politics.setReputation('Republic', 3);
    expect(politics.canUseServices('Republic', 2)).toBe(true);
  });

  it('a planet whose requirement exceeds the reputation refuses, and accepts at or above it', () => {
    const politics = new Politics(new Map([
      ['Escort', { name: 'Escort', displayName: 'Escort', initialPlayerReputation: 0, defaultAttitude: 0, attitudeToward: new Map(), raidFleets: [] }],
      ['Closed Shop', { name: 'Closed Shop', displayName: 'Closed Shop', initialPlayerReputation: 5, defaultAttitude: 0, attitudeToward: new Map(), raidFleets: [] }],
    ]));
    // The planet requires 15 (the reference's "required reputation" 15 — 42
    // planets in map planets.txt carry it).
    expect(politics.canUseServices('Closed Shop', 15)).toBe(false);
    politics.setReputation('Closed Shop', 14);
    expect(politics.canUseServices('Closed Shop', 15)).toBe(false);
    politics.setReputation('Closed Shop', 15);
    expect(politics.canUseServices('Closed Shop', 15)).toBe(true);
  });

  it('a reputation-0 player still passes an ordinary planet (required reputation 0)', () => {
    // The landing-gating data point (docs/LIMITS.md): ordinary friendly
    // planets name no required reputation — a reputation-0 player passes them.
    const politics = new Politics(new Map([
      ['Escort', { name: 'Escort', displayName: 'Escort', initialPlayerReputation: 0, defaultAttitude: 0, attitudeToward: new Map(), raidFleets: [] }],
    ]));
    expect(politics.canUseServices('Escort', 0)).toBe(true);
  });

  it('an unknown government reads reputation 0 (the reference\'s Reputation fallback)', () => {
    const politics = new Politics(governments);
    expect(politics.reputation('No Such Government')).toBe(0);
    expect(politics.canUseServices('No Such Government', 0)).toBe(true);
    expect(politics.canUseServices('No Such Government', 1)).toBe(false);
  });
});

// --- the cheats menu's actions ---------------------------------------------------

describe('cheat actions (applyCheat — a testing tool, docs/LIMITS.md)', () => {
  const freshPlayer = (): PlayerInfo => {
    const player = new PlayerInfo();
    player.account.credits = 1000;
    return player;
  };

  it('adds and drains credits', () => {
    const player = freshPlayer();
    const politics = new Politics(governments);
    expect(applyCheat(player, politics, { kind: 'credits', amount: 1000000 }).ok).toBe(true);
    expect(player.account.credits).toBe(1001000);
    expect(applyCheat(player, politics, { kind: 'credits', amount: -250000 }).ok).toBe(true);
    expect(player.account.credits).toBe(751000);
  });

  it('sets reputation on the live politics and in the governments seed', () => {
    const player = freshPlayer();
    const politics = new Politics(governments);
    const result = applyCheat(player, politics, { kind: 'reputation', government: 'Pirate', value: -5 }, governments);
    expect(result.ok).toBe(true);
    expect(politics.reputation('Pirate')).toBe(-5);
    // The seed write is what carries the cheat into the fleet logic of future
    // system entries (the flight view builds a Politics per entry): a Politics
    // built from the same governments map now seeds the cheated value.
    expect(governments.get('Pirate')?.initialPlayerReputation).toBe(-5);
    expect(new Politics(governments).reputation('Pirate')).toBe(-5);
    // Restore the pin's value (-10, governments.txt:1688) for the other tests.
    applyCheat(player, politics, { kind: 'reputation', government: 'Pirate', value: -10 }, governments);
    expect(governments.get('Pirate')?.initialPlayerReputation).toBe(-10);

    expect(applyCheat(player, politics, { kind: 'reputation', government: '  ', value: 5 }, governments).ok).toBe(false);
  });

  it('grants and revokes licenses by root or by outfit name', () => {
    const player = freshPlayer();
    const politics = new Politics(governments);
    expect(applyCheat(player, politics, { kind: 'license', license: 'Navy', grant: true }).ok).toBe(true);
    expect(player.hasLicense('Navy')).toBe(true);
    // The outfit-name form resolves to the same root.
    expect(applyCheat(player, politics, { kind: 'license', license: 'Navy License', grant: true }).ok).toBe(true);
    expect(player.conditions.get('license: Navy')).toBe(1);
    expect(applyCheat(player, politics, { kind: 'license', license: 'Navy', grant: false }).ok).toBe(true);
    expect(player.hasLicense('Navy')).toBe(false);
    expect(applyCheat(player, politics, { kind: 'license', license: '', grant: true }).ok).toBe(false);
  });

  it('adds a ship of any catalog model to the fleet', () => {
    const player = freshPlayer();
    const politics = new Politics(governments);
    const sparrow = shipByName('Sparrow');
    const result = applyCheat(player, politics, { kind: 'ship', model: sparrow, givenName: '' });
    expect(result.ok).toBe(true);
    expect(player.ships).toHaveLength(1);
    // A blank name falls back to the model's name (the shipyard's rule).
    expect(player.flagship()?.givenName).toBe('Sparrow');
    // The fleet record mirrors a purchase: the model's default outfits.
    expect(player.flagship()?.outfits.map(o => o.name)).toEqual(sparrow.outfits.map(o => o.name));
    // An invalid model is refused.
    const empty = new Ship();
    expect(applyCheat(player, politics, { kind: 'ship', model: empty, givenName: 'X' }).ok).toBe(false);
    expect(player.ships).toHaveLength(1);
  });
});
