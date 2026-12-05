// License gating — the reference's ShopPanel::LicenseCost (ShopPanel.cpp:738-
// 761) and the shops' refusal messages, verbatim.
//
// A ship or outfit may require licenses: ships carry them in their attributes
// block ("licenses", e.g. "Auxiliary" → "Navy Auxiliary", human/ships.txt:
// 205-206) and outfits at the top level (Outfit.cpp:385-396). To buy one, the
// player must hold each required license or be able to buy it here: the
// "<name> License" outfit must exist in the catalog, cost something, and be in
// the landing planet's outfitter stock (ShopPanel.cpp:752-759). A license that
// fails any of those makes the purchase impossible (LicenseCost -1) — the
// reference's "special license" refusals. When the licenses are buyable, their
// cost joins the price and is paid with the purchase, recording each license
// (ShipyardPanel.cpp:476-483, OutfitterPanel.cpp:737-743).
//
// What the data shows at the pin (human faction content): only "Pilot's
// License" carries a cost (120000, human/outfits.txt:558-564, sold by "Basic
// Outfits" and "Common Outfits", human/sales.txt:165,207) and no human ship
// requires it; every license a human ship requires (Navy, Navy Auxiliary, Navy
// Cruiser, Navy Carrier, Militia, City-Ship) has a zero-cost license outfit —
// mission-granted, never purchasable — so LicenseCost is -1 for them and the
// shipyard refuses with the special-license message unless the player already
// holds the license. No human outfit requires a license.

import type { Outfit } from './Outfit';
import { creditString } from './OutfitShop';

export interface LicenseContext {
  // Whether the player holds the license (the reference's PlayerInfo::
  // HasLicense, PlayerInfo.cpp:1173 — the license set).
  hasLicense(name: string): boolean;
  // The full outfit catalog — the "<name> License" lookup (the reference's
  // GameData::Outfits().Find, ShopPanel.cpp:755).
  catalog: Map<string, Outfit>;
  // The landing planet's outfitter stock, by outfit name (the reference's
  // player.GetPlanet()->OutfitterStock(), ShopPanel.cpp:749-757).
  planetStock: Set<string>;
}

// The reference's LicenseCost (ShopPanel.cpp:738-761): the credits the player
// must pay for the licenses the purchase requires, or -1 when a required
// license cannot be obtained here (the purchase is refused).
//
// The reference's early-out for stock transfers (`player.Stock(outfit) > 0` →
// 0, ShopPanel.cpp:745-747) has no counterpart here: there is no cargo or
// planetary storage in this milestone (docs/LIMITS.md).
export function licenseCost(licenses: string[], ctx: LicenseContext): number {
  let cost = 0;
  for (const name of licenses) {
    if (ctx.hasLicense(name)) continue;
    const license = ctx.catalog.get(`${name} License`);
    // No such outfit, a zero-cost one (mission-granted), or one the planet's
    // outfitters do not sell: the license cannot be bought here.
    if (!license || !license.cost || !ctx.planetStock.has(license.name)) return -1;
    cost += license.cost;
  }
  return cost;
}

// The shipyard's refusal (ShipyardPanel.cpp:342-344), verbatim.
export const SHIP_LICENSE_REFUSAL =
  'Buying this ship requires a special license. '
  + 'You will probably need to complete some sort of mission to get one.';

// The outfitter's refusal (OutfitterPanel.cpp:529-531), verbatim.
export const OUTFIT_LICENSE_REFUSAL =
  "You cannot buy this outfit, because it requires a license that you don't have.";

// The outfitter's license-money message (OutfitterPanel.cpp:522-526), verbatim
// up to the figure. The reference formats it with Format::CreditString; this
// UI shows the full number like every other credit readout here
// (OutfitShop.ts creditString).
export function outfitLicenseMoneyMessage(cost: number, licenseCost: number, credits: number): string {
  return 'You don\'t have enough money to buy this outfit because you also need to buy a '
    + `license for it. You need a further ${creditString(cost + licenseCost - credits)}.`;
}

// The shipyard's license tipping-point message (ShipyardPanel.cpp:361-366),
// verbatim up to the figure. The reference formats the license cost with
// Format::AbbreviatedNumber ("16k"); here it is the plain number, like every
// other credit readout.
export function shipLicenseTippingPointMessage(licenseCost: number): string {
  return 'You do not have enough credits to buy this ship, '
    + `because it will cost you an extra ${licenseCost.toLocaleString('en-US')} credits `
    + 'to buy the necessary licenses. Consider checking if the bank will offer you a loan.';
}

// The shipyard's name-dialog note when licenses join the price
// (ShipyardPanel.cpp:385-388), verbatim up to the model name. The reference's
// dialog appends "(Or leave it blank to use a randomly chosen name.)"; the
// name panel keeps its own "leave blank" hint.
export function shipLicenseNote(licenseCost: number, modelName: string): string {
  return `Note: you will need to pay ${creditString(licenseCost)} for the licenses required `
    + 'to operate this ship, in addition to its cost. If that is okay with you, go ahead and '
    + `enter a name for your brand new ${modelName}!`;
}
