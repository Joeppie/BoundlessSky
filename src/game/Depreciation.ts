// Depreciation — the reference's sale-value model (endless-sky/source/
// Depreciation.cpp + the "Default" gamerules preset, data/gamerules.txt):
// an item's sale value decays from the day it was bought; a fully
// depreciated item keeps a fraction of its cost. Every owned ship and every
// acquired outfit carries a purchase day (the reference's Depreciation
// records, keyed by day); a shop buys an item back at its depreciated value
// (PlayerInfo::SellShip / OutfitterPanel's Ship → Shop move).
//
// The constants are the reference's defaults, pinned the same way
// OUTFIT_CATEGORIES is pinned in src/data/OutfitterData.ts — loading
// gamerules.txt is Milestone 4:
//   "depreciation min" 0.25           (data/gamerules.txt)
//   "depreciation grace period" 7
//   "depreciation daily" 0.997
//   "depreciation max age" 1000
//
// What this does NOT model (the reference's full Depreciation): the per-day
// purchase bins and the stock side (a planet records what it bought back and
// resells the most depreciated items first). A shop here buys back at the
// depreciated value and resells at full price — the stock side only matters
// for used stock, which this milestone does not have.

export const DEPRECIATION_MIN = 0.25;
export const DEPRECIATION_GRACE_PERIOD = 7;
export const DEPRECIATION_DAILY = 0.997;
export const DEPRECIATION_MAX_AGE = 1000;

// The reference's Depreciation::Depreciate(age) — the value fraction for an
// item of the given age in days: full value through the grace period, then a
// daily decay times a linear taper, down to the minimum at max age
// (Depreciation.cpp:365-378).
export function depreciateFraction(age: number): number {
  if (age <= DEPRECIATION_GRACE_PERIOD) return 1.;

  const maxAge = DEPRECIATION_MAX_AGE + DEPRECIATION_GRACE_PERIOD;
  if (age >= maxAge) return DEPRECIATION_MIN;

  const effectiveAge = age - DEPRECIATION_GRACE_PERIOD;
  const daily = Math.pow(DEPRECIATION_DAILY, effectiveAge);
  const linear = (DEPRECIATION_MAX_AGE - effectiveAge) / DEPRECIATION_MAX_AGE;
  return DEPRECIATION_MIN + (1. - DEPRECIATION_MIN) * daily * linear;
}

// The sale value of one item: the depreciated fraction of its cost. An item
// with no purchase record counts as fully depreciated — the reference's
// DefaultDepreciation for the player's fleet is the minimum (an item the
// player did not acquire through a shop has no record). The reference returns
// int64, so the double product truncates toward zero (Depreciation.cpp:269-
// 300).
export function sellValue(cost: number, boughtDay: number | null, today: number): number {
  if (boughtDay === null) return Math.trunc(DEPRECIATION_MIN * cost);
  return Math.trunc(depreciateFraction(today - boughtDay) * cost);
}