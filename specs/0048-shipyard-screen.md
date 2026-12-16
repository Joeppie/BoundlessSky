# SPEC-0048 — Shipyard screen: ES-like selection, the flyability gate, double-click buy with confirmation, the Enter path, and the search filter

Status: accepted — the owner approved the workstream in advance (dispatch
2026-12-16); the reviewing session accepted the diff 2026-12-16 (PR #98 review
comment).

Pin: agentic-stack@d384092 (docs/STACK.md's recorded pin, 2026-12-11).

Parity rows: "Shipyard: buy + sell" (docs/PARITY.md) — the buy list, the
buy flow's confirmation step and the detail pane's description; the sell
flow is unchanged and keeps its own row coverage.

Reference: endless-sky/source/ShipyardPanel.cpp — DrawDetails:128-196 (the
detail pane: the selected ship, its description, attributes, outfits),
DoBuyButton:376-400 (the buy path: ShipNameDialogPanel with "Enter a name
for your brand new {name}! (Or leave it blank to use a randomly chosen
name.)"), Sell:404-470 (the DialogPanel::CallFunctionIfOk confirmation
pattern — "Sell the {name} for {credits}?" with OK / Cancel),
FindItem:542-560 (the reference's type-ahead search over DisplayModelName);
Ship.cpp:873-880 + Paragraphs.cpp:26-35,63-70 (the `description` key —
each quoted line one paragraph, newline-terminated, concatenated; the
variant inheritance at Ship.cpp:967-968); Ship.cpp:1650-1690 (the flight
check — the port's src/game/FlightCheck.ts shipFlightCheck).

Owner ask (2026-12-16, verbatim): "the ship selection should be far more
like endless sky itself. ... Also, any outfit that can't fly, shouldnt be
shown. ... Also, the selection screen from ships to buy, double click
should buy and there should be a confirm dialog. also, pressing enter
should work. Also, you should be able to filter by name/description in a
search."

## Interpretations

- "any outfit that can't fly" = ships that fail the flight check on their
  default outfits. Endless Sky calls ship definitions outfits (a Ship
  derives from Outfit); the port's flight check is
  src/game/FlightCheck.ts `shipFlightCheck(model, installed, cargoUsed)`.
  The buy list omits every stock ship whose check over its default outfits
  (resolved against the outfit catalog, empty hold) returns an error — the
  same function the departure gate rides (Game.ts `departureFlightCheck`,
  SPEC-0042): one source of truth, no second flyability rule.
- "the selection screen from ships to buy" = the buy mode of the shipyard
  (used both at scenario start, the pilot's ship pick, and at shipyards).
- "double click should buy and there should be a confirm dialog": the
  double-click opens the reference-shaped confirmation ("Buy the {name} for
  {credits}?" — the reference's sell-dialog message pattern,
  ShipyardPanel::Sell:461-469); OK proceeds to the naming step (the
  reference's ShipNameDialogPanel, DoBuyButton:384-399), whose confirm
  completes the purchase. The confirmation gates the buy; the naming step
  stays because the reference's buy path is the name dialog.
- "pressing enter should work": Enter drives the whole path end to end —
  list (open the confirmation) → confirmation (OK) → name field (buy). The
  owner's automation hit dead ends on the keyboard path; every step of the
  flow is reachable by Enter alone.
- "filter by name/description in a search": a search field in buy mode
  filters the list by plain substring, case-insensitive, against the ship
  model's name or its description (the `description` key of ships.txt —
  REQ-0048.6 ports the parse; the model carried no description before).

## ES-likeness scope (what this spec adopts, what stays reduced)

Adopted from the reference's ShipyardPanel at this milestone's scope: the
stock list + the selected ship's detail pane + the buy flow (confirmation →
naming → purchase); the detail pane carries the ship's description (the
reference's DrawDetails description field, reduced to plain text — no
collapse toggle); the buy message wording follows DoBuyButton's ("Enter a
name for your brand new {name}! ...") and the confirmation follows the
sell dialog's shape.

Reduced (recorded, not ported): the quantity dropdown (the shipyard's buy
moves one ship), the fleet-capacity line, the ship thumbnail/sprite in the
detail pane (no shipyard sprite rendering exists in this port), the
attributes/outfits tables of the detail pane (ShipInfoDisplay territory —
the flight info display covers the installed ship), the reference's
two-column sidebar layout (this screen keeps its stacked list + detail
layout), and FindItem's type-ahead jump (the search filters the list
instead — the owner asked for a filter, and the reference's jump needs the
sidebar's scroll model this screen does not have).

## Requirements

Each requirement is one sentence, EARS-style, with its own ID.

- REQ-0048.1 WHEN the player confirms a buy in buy mode (the footer Buy
  button, Enter on the list, or a double-click on a list row) and the ship
  passes the license gate and the credit check THE SYSTEM SHALL open the
  buy confirmation dialog reading "Buy the {name} for {credits} credits?"
  (the credits are the full price the purchase pays: chassis + default
  outfits + any buyable licenses), and WHEN the dialog is confirmed (OK or
  Enter) THE SYSTEM SHALL open the naming panel carrying the reference's
  ShipNameDialogPanel wording, and WHEN the name is confirmed THE SYSTEM
  SHALL complete the purchase (licenses paid first, then the hull — the
  reference's BuyShip order, ShipyardPanel.cpp:474-483).
- REQ-0048.2 WHEN rendering the buy list THE SYSTEM SHALL omit every stock
  ship that fails `shipFlightCheck` over its default outfits resolved
  against the outfit catalog with an empty hold — the same check and the
  same resolution the departure gate uses (Game.ts `departureFlightCheck`),
  so a ship that could not depart is never offered for sale.
- REQ-0048.3 WHEN the player double-clicks a buy list row THE SYSTEM SHALL
  select that ship and open the buy confirmation dialog (REQ-0048.1's gate
  applies: a license-blocked or unaffordable ship takes the existing
  refusal/failure path instead).
- REQ-0048.4 WHEN Enter is pressed while the buy list is idle THE SYSTEM
  SHALL open the buy confirmation; WHEN Enter is pressed while the buy
  confirmation is open THE SYSTEM SHALL act as its OK button; WHEN Enter is
  pressed in the name field THE SYSTEM SHALL complete the purchase — the
  keyboard path from list to purchase works end to end.
- REQ-0048.5 WHEN the player types in the buy mode search field THE SYSTEM
  SHALL filter the buy list to the ships whose name or description contains
  the query as a plain case-insensitive substring; an empty query restores
  the full flyable list; the selection resets to the first match.
- REQ-0048.6 WHEN parsing a ship node THE SYSTEM SHALL read every
  `description` line into the model's description, each quoted line one
  paragraph newline-terminated and the paragraphs concatenated (the
  reference's Paragraphs::Load/ToString, Paragraphs.cpp:26-35,63-70, as
  Ship.cpp:873-880 feeds it), and a variant node that states no description
  of its own SHALL inherit its base's (Ship.cpp:967-968).
- REQ-0048.7 THE SYSTEM SHALL show the selected ship's description in the
  buy detail pane (the reference's DrawDetails description field,
  ShipyardPanel.cpp:154-179 — plain text, no collapse).

## Scenarios

- Scenario: the buy path walks confirm → name → purchase by Enter alone
  (REQ-0048.1, REQ-0048.4; e2e `new-pilot-flow.spec.ts` test 1)
  GIVEN the shipyard is open over the planet menu at scenario start
  WHEN Enter is pressed on the list, Enter again in the confirmation, a
  name is typed and Enter is pressed again
  THEN the confirmation read "Buy the Shuttle for 338,000 credits?", the
  naming panel opened with the reference's wording, and the purchase
  completed silently with the shipyard still open.
- Scenario: the click path walks the same confirmation (REQ-0048.1,
  REQ-0048.3; e2e `buttons.spec.ts` test 1)
  GIVEN the buy list is open
  WHEN the Shuttle card is clicked, the footer Buy button clicked, the
  confirmation's OK clicked, a name typed and Name & buy clicked
  THEN the purchase completes — every action a real button, the pointer
  rule intact.
- Scenario: double-click buys behind the confirmation (REQ-0048.3; e2e
  `new-pilot-flow.spec.ts` test 3)
  GIVEN the buy list is open
  WHEN a list row is double-clicked
  THEN the row is selected and the confirmation "Buy the {name} for
  {credits}?" is open; confirming completes the purchase.
- Scenario: a ship that cannot fly is never offered (REQ-0048.2; unit
  `src/game/ShipyardFilter.test.ts`)
  GIVEN a stock list carrying a ship whose default outfits fail
  shipFlightCheck (a hand-built fixture — no thruster)
  WHEN the buy list is filtered
  THEN the unflyable ship is absent and every flyable ship remains; over
  the served data every Basic Ships stock ship (Shuttle, Sparrow, Star
  Barge) remains — the FlightCheck.test.ts sweep proves all default
  outfits pass.
- Scenario: the search filters by name and description (REQ-0048.5,
  REQ-0048.6; unit `src/game/ShipyardFilter.test.ts`, e2e
  `new-pilot-flow.spec.ts` test 3)
  GIVEN the buy list is open
  WHEN the search field takes a query
  THEN only ships whose name or description contains the query
  (case-insensitive substring) remain; an empty query restores the full
  list.
- Scenario: the description parses as the reference's paragraphs
  (REQ-0048.6; unit `src/game/Ship.test.ts`)
  GIVEN a ship node with two `description` lines
  WHEN it is parsed
  THEN the model's description is the two quoted strings, each
  newline-terminated, concatenated — and a variant with no description
  inherits its base's.
- Scenario: the detail pane carries the description (REQ-0048.7; e2e
  `new-pilot-flow.spec.ts` test 3)
  GIVEN a stock ship with a description in ships.txt
  WHEN it is selected
  THEN the detail pane shows its description text.

## Tasks

- [x] Ship.ts: parse the `description` key (paragraph semantics) + variant
      inheritance; the drift-detector test swaps its "description" example
      (REQ-0048.6)
- [x] src/game/ShipyardFilter.ts: the pure filter — flyability (the
      departure check over default outfits), the name/description search,
      the confirmation message (REQ-0048.1/.2/.5)
- [x] ShipyardScreen.ts: the buy list rides the filter; the search field;
      the buy confirmation (double-click, Enter, footer button); the
      reference's naming wording; the description in the detail pane
      (REQ-0048.1-.5, .7)
- [x] style.css: the search field and the detail description (REQ-0048.5,
      .7)
- [x] e2e: the moved buy paths in new-pilot-flow + buttons + mobile; the
      new double-click + search test; the E2E-INVENTORY row (REQ-0048.1-.5)

## Tests

- `src/game/Ship.test.ts` — description parse, variant inheritance, the
  drift detector's unrecognized-key arm (REQ-0048.6).
- `src/game/ShipyardFilter.test.ts` — the flyability filter over real data
  (the served catalog; a hand-built unflyable fixture), the search matching
  (name/description, case-insensitive substring), the confirmation message
  (REQ-0048.1/.2/.5/.6).
- e2e `new-pilot-flow.spec.ts` (tests 1-3), `buttons.spec.ts` (test 1),
  `mobile.spec.ts` (the `buyAndFly` helper every flight test rides) — the
  moved buy paths (REQ-0048.1/.3/.4); `shipyard-hang.spec.ts` unchanged
  (the error state does not touch the buy flow).

## Deviations

DESIGN.md §10 line (to be added at review — this spec carries it, parallel
branches hold DESIGN.md):

> The shipyard's buy list omits ships that fail the departure flight check
> on their default outfits, the buy carries the reference's sell-shaped
> confirmation ("Buy the {name} for {credits}?" — the reference's buy gate
> is the name dialog alone, ShipyardPanel::DoBuyButton:376-400), double-click
> buys, a search field filters the list by name/description (the reference's
> FindItem:542-560 is a type-ahead jump over the model name), and ships.txt
> descriptions parse into the model and show in the detail pane. The
> reference has none of these four at the list level — the flyability gate
> sits at departure (PlanetPanel::TakeOffIfReady), the buy confirmation is
> the name dialog, the search jumps rather than filters, descriptions have
> no list surface. | The owner's ask (2026-12-16, verbatim above): "any
> outfit that can't fly, shouldnt be shown", "double click should buy and
> there should be a confirm dialog", "filter by name/description in a
> search". The flyability filter reuses shipFlightCheck — the departure
> gate's own check (FlightCheck.ts, SPEC-0042) — one source of truth; the
> confirmation message takes the reference's sell-dialog shape
> (ShipyardPanel::Sell:461-469); the naming step stays (the reference's
> buy path, DoBuyButton:384-399). | Proposed — SPEC-0048; the owner's ask
> confirms the deviations; the status flips at review.

What this spec does NOT change: the sell flow (its confirmation, Sell Hull,
the storage downgrade), the license gating and its verbatim messages, the
services-closed state, the silent-purchase behavior (the shipyard stays
open), the default ship name ("civilian" phrase), the error/Retry state.