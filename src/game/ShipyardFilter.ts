// The shipyard's buy-list filter (SPEC-0048) — the pure pieces of the
// screen's list shaping, exported so the tests can walk them without the
// DOM (the repo's headless idiom).
//
// The flyability gate is the departure check itself: a stock ship whose
// shipFlightCheck over its DEFAULT outfits (resolved against the outfit
// catalog, empty hold) returns an error is never offered — the same
// function and resolution Game.departureFlightCheck rides at the planet
// menu (FlightCheck.ts, SPEC-0042), so a ship that could not depart is
// not for sale. One source of truth: no second flyability rule here.
//
// The search is the owner's ask (2026-12-16): "filter by name/description
// in a search" — a plain case-insensitive substring over the model name
// or its description (the ships.txt `description` key, Ship.ts). The
// reference's own search (ShipyardPanel::FindItem, ShipyardPanel.cpp:542-
// 560) is a type-ahead JUMP over DisplayModelName alone; the filter shape
// is the deviation recorded in SPEC-0048.

import type { Ship } from './Ship.ts';
import type { Outfit } from './Outfit.ts';
import { resolveOwnedOutfits } from './ShipInfo.ts';
import { shipFlightCheck } from './FlightCheck.ts';

// The ship flies on its default outfits: the departure check over the
// model's outfit list resolved against the catalog, an empty hold. Outfits
// the catalog does not define are skipped silently (resolveOwnedOutfits'
// skip — the FlightCheck.test.ts sweep measures that every served default
// outfit resolves, so the skip never hides a real stock ship).
export function shipIsFlyable(ship: Ship, catalog: Map<string, Outfit>): boolean {
  const installed = resolveOwnedOutfits(ship.outfits, ship.name, catalog);
  return shipFlightCheck(ship, installed, 0) === null;
}

// The search match: the query (trimmed) is a plain case-insensitive
// substring of the ship's name or its description. An empty query matches
// every ship.
export function matchesShipQuery(ship: Ship, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return ship.name.toLowerCase().includes(q) || ship.description.toLowerCase().includes(q);
}

// The buy list's rows: the flyable ships (REQ-0048.2) that also match the
// query (REQ-0048.5), in stock order.
export function filterShipyardStock(
  ships: readonly Ship[],
  catalog: Map<string, Outfit>,
  query: string,
): Ship[] {
  return ships.filter(ship => shipIsFlyable(ship, catalog) && matchesShipQuery(ship, query));
}

// The buy confirmation's message — the reference's sell-dialog shape
// ("Sell the {name} for {credits}?", ShipyardPanel::Sell:461-469, the
// DialogPanel::CallFunctionIfOk pattern), turned on the buy by the owner's
// ask (2026-12-16). `cost` is the full price the purchase pays: chassis +
// default outfits + any buyable licenses (the confirmation gates a buy the
// license and credit checks already passed).
export function buyConfirmMessage(ship: Ship, cost: number): string {
  return `Buy the ${ship.name} for ${cost.toLocaleString('en-US')} credits?`;
}