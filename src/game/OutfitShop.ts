// The outfitter's buy/sell decisions — the reference's OutfitterPanel::
// CanMoveOutfit (OutfitterPanel.cpp:363-714) at this milestone's scope:
// buy = buy-and-install onto the selected ship (Shop → Ship, the 'b' button),
// sell = sell one installed outfit back to the shop (Ship → Shop, the 's'
// button), uninstall = move one out of the ship (Ship → Cargo, the 'u'
// button — the fleet hold takes it while it has room for the mass, the
// reference overflowing into the planet's storage when it does not,
// OutfitterPanel.cpp:864-875), install = move one from the fleet cargo hold
// or the planet's storage onto the ship (Cargo/Storage → Ship, the 'i'
// button). The checks here are the ship-bound halves (ShipCanAdd /
// ShipCanRemove); the cargo-vs-storage destination decision rides inside
// PlayerInfo.uninstallOutfit (the reference's MoveOutfit execution).
//
// The messages are the reference's, verbatim. Selling needs no shop stock —
// "Can sell anything to the shop that can be removed from elsewhere." (the
// reference's toLocation::Shop case); buying needs the outfit to be in the
// shop's stock, which the caller knows (the stock grid is the source).

import type { Outfit } from './Outfit.ts';
import { attributeLowerLimit, canAddAttributes } from './Outfit.ts';
import type { Ship } from './Ship.ts';
import { aggregateShipAttributes, type InstalledOutfit } from './ShipInfo.ts';

export interface OutfitCheck {
  ok: boolean;
  // The reference's error messages when the check fails; empty when it passes.
  // The reference returns one message per failure; the screens join them.
  errors: string[];
}

// Format::CreditString (text/Format.cpp:414): "1 credit" / "N credits". The
// reference abbreviates large values ("16k"); this UI shows the full number
// like every other credit readout here (the shipyard's prices included).
export function creditString(value: number): string {
  if (value === 1) return '1 credit';
  return `${Math.trunc(value).toLocaleString('en-US')} credits`;
}

// Format::Number at the reference's default decimal places, trailing zeros
// trimmed (text/Format.cpp): two places below 1000, one below 10000, none
// above.
export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return '???';
  if (Number.isInteger(value)) return value.toLocaleString('en-US');
  const places = Math.abs(value) >= 10000 ? 0 : (Math.abs(value) >= 1000 ? 1 : 2);
  return value.toLocaleString('en-US', { maximumFractionDigits: places });
}

// Format::MassString (text/Format.cpp:426): "1 ton" / "N tons".
export function massString(amount: number): string {
  if (amount === 1) return '1 ton';
  return `${formatNumber(amount)} tons`;
}

// Format::CargoString (text/Format.cpp:436) = MassString + " of " + cargo.
function cargoString(amount: number, cargo: string): string {
  return `${massString(amount)} of ${cargo}`;
}

// The reference's TonsFree helper (OutfitterPanel.cpp:578-583).
function tonsFree(needed: number, space: number, name: string): string {
  return `You cannot install this outfit, because it takes up ${cargoString(needed, name)}, `
    + `and this ship has ${massString(space)} free.`;
}

// The buy-and-install check (the reference's CanMoveOutfit Shop → Ship):
// first the money (the reference checks StockDepreciation().Value — full
// price for stock with no purchase record, which is all of our stock), then
// whether the ship can take the outfit (the uniform lower-bound check,
// Outfit::CanAdd, with the reference's per-attribute error report).
export function checkCanBuyAndInstall(
  ship: Ship,
  installed: InstalledOutfit[],
  outfit: Outfit,
  cost: number,
  credits: number,
): OutfitCheck {
  if (cost > credits) {
    return {
      ok: false,
      errors: [`You don't have enough money to buy this outfit. You need a further ${creditString(cost - credits)}.`],
    };
  }

  const aggregated = aggregateShipAttributes(ship, installed);
  if (canAddAttributes(aggregated, outfit, 1) > 0) return { ok: true, errors: [] };

  // The reference's error report (CanMoveOutfit, toLocation::Ship).
  const errors: string[] = [];
  const get = (key: string) => aggregated.get(key) ?? 0;
  const attr = (key: string) => outfit.attributes[key] ?? 0;

  const outfitNeeded = -attr('outfit space');
  const outfitSpace = get('outfit space');
  if (outfitNeeded > outfitSpace)
    errors.push(tonsFree(outfitNeeded, outfitSpace, 'outfit space'));

  const weaponNeeded = -attr('weapon capacity');
  const weaponSpace = get('weapon capacity');
  if (weaponNeeded > weaponSpace)
    errors.push(`Only part of your ship's outfit capacity is usable for weapons. ${tonsFree(weaponNeeded, weaponSpace, 'weapon space')}`);

  const engineNeeded = -attr('engine capacity');
  const engineSpace = get('engine capacity');
  if (engineNeeded > engineSpace)
    errors.push(`Only part of your ship's outfit capacity is usable for engines. ${tonsFree(engineNeeded, engineSpace, 'engine space')}`);

  const cargoNeeded = -attr('cargo space');
  const cargoSpace = get('cargo space');
  if (cargoNeeded > cargoSpace)
    errors.push(tonsFree(cargoNeeded, cargoSpace, 'cargo space'));

  const mountsNeeded = -attr('turret mounts');
  if (mountsNeeded > get('turret mounts'))
    errors.push('This weapon is designed to be installed on a turret mount, but your ship does not have any unused turret mounts available.');

  const gunsNeeded = -attr('gun ports');
  if (gunsNeeded > get('gun ports'))
    errors.push('This weapon is designed to be installed in a gun port, but your ship does not have any unused gun ports available.');

  if (attr('installable') < 0)
    errors.push('This item is not an outfit that can be installed in a ship.');

  // The ammunition special case (OutfitterPanel.cpp:634-641): an ammo outfit
  // that fits no capacity of its own is ammunition for a weapon the ship does
  // not carry (or already has the maximum of).
  if (errors.length === 0 && outfit.category === 'Ammunition'
      && !outfitNeeded && !weaponNeeded && !engineNeeded && !cargoNeeded
      && !mountsNeeded && !gunsNeeded) {
    const hasIt = installed.some(i => i.outfit.name === outfit.name);
    errors.push(hasIt
      ? 'You already have the maximum amount of ammunition for this weapon. If you want to install more ammunition, you must first install more ammunition storage or another of these weapons.'
      : 'This outfit is ammunition for a weapon. You cannot install it without first installing the appropriate weapon.');
  }

  // The generic per-attribute report (OutfitterPanel.cpp:644-661). The
  // reference formats the values with OutfitInfoDisplay::FormatAttribute;
  // here they are plain numbers.
  if (errors.length === 0) {
    for (const [name, value] of Object.entries(outfit.attributes)) {
      if (value >= 0) continue;
      const minimum = attributeLowerLimit(name);
      if (minimum === null) continue;
      const shipAvailable = get(name) - minimum;
      const outfitRequires = -value;
      if (shipAvailable < outfitRequires)
        errors.push(`You cannot install this outfit, because it requires ${formatNumber(outfitRequires)} "${name}" and this ship has ${formatNumber(shipAvailable)} free.`);
    }
  }

  if (errors.length === 0)
    errors.push('You cannot install this outfit in your ship.');

  return { ok: false, errors };
}

// The sell/uninstall check (the reference's CanMoveOutfit Ship → Shop/Storage
// + ShipCanRemove): the ship must have the outfit installed, and removing one
// must not drop any attribute below its lower bound. `actionName` is the
// reference's verb in the refusal messages ("sell" / "uninstall",
// OutfitterPanel.cpp:464, 481-486); the bound check itself (Outfit::CanAdd,
// Outfit.cpp:659-687) is verb-independent.
export function checkCanSell(
  ship: Ship,
  installed: InstalledOutfit[],
  outfit: Outfit,
  actionName = 'sell',
): OutfitCheck {
  const count = installed
    .filter(i => i.outfit.name === outfit.name)
    .reduce((sum, i) => sum + i.count, 0);
  if (count === 0) {
    // The reference's plural default: the name + "s" (Outfit::Load —
    // "If no plural name has been defined, append an 's' to the name").
    return { ok: false, errors: [`You don't have any ${outfit.name}s to ${actionName}.`] };
  }

  const aggregated = aggregateShipAttributes(ship, installed);
  // The reference's ShipCanRemove: CanAdd(outfit, -1) — 0 means removal would
  // violate a bound. (Linked outfits — a weapon's ammunition — are not
  // modeled here; the reference would also strip them from the attributes
  // before the check.)
  if (canAddAttributes(aggregated, outfit, -1) !== 0) return { ok: true, errors: [] };

  // The reference's reason report (CanMoveOutfit, fromLocation::Ship):
  // which attributes would drop below zero, and which installed outfits
  // depend on the one being sold.
  const get = (key: string) => aggregated.get(key) ?? 0;
  const details: string[] = [];
  for (const [name, value] of Object.entries(outfit.attributes)) {
    if (get(name) >= value) continue;
    const dependents = installed
      .filter(i => i.outfit.name !== outfit.name && (i.outfit.attributes[name] ?? 0) < 0)
      .map(i => i.outfit.name);
    if (dependents.length > 0) {
      for (const dependent of dependents)
        details.push(`the "${dependent}" depends on this outfit and must be uninstalled first`);
    } else {
      details.push(`"${name}" value would be reduced to less than zero`);
    }
  }
  if (details.length === 0)
    details.push('the outfit cannot be removed from this ship');

  const errors = [`You cannot ${actionName} this from your ship, because:\n${details.map(d => `- ${d}`).join('\n')}`];
  return { ok: false, errors };
}

// The install-from-storage check (the reference's CanMoveOutfit Storage →
// Ship, OutfitterPanel.cpp:545-553 + 564-676): the storage source check is
// the caller's (the hold's Get — "You don't have any Xs in storage to
// install."), and the destination is the same Ship install check as the buy
// — with no money: the reference's money check lives in the Shop source case
// (:511-530), and an outfit already owned moves for free.
export function checkCanInstall(
  ship: Ship,
  installed: InstalledOutfit[],
  outfit: Outfit,
  credits: number,
): OutfitCheck {
  return checkCanBuyAndInstall(ship, installed, outfit, 0, credits);
}