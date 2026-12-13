# SPEC-0042 — Departure is blocked when a ship cannot fly

Status: proposed — the owner's playtest report (2026-12-13, verbatim): "I sold
the engine and then launched my ship. this isnt possible. and not allowed. The
game should prevent this. like ENdless sky does. thruster and turning engines
are required, as is power generation." Status flips at review per the template.
Pin: agentic-stack@d384092 (docs/STACK.md's recorded pin, 2026-12-11).

Parity rows: docs/PARITY.md line 24 (Planet menu — `PlanetPanel.cpp`'s
takeoff gate rides this row; the row's "shop subset only" is amended here) and
line 31 (Cargo and passengers — its "nothing blocks takeoff" stays true for the
cargo aborts; the flight check is a separate, earlier gate).

Reference: endless-sky v0.11.4 (the pinned submodule):

- The gate: `PlanetPanel::TakeOffIfReady` (PlanetPanel.cpp:358-436) runs
  `PlayerInfo::FlightCheck` (PlayerInfo.cpp:1245-1290) before `TakeOff`; a ship
  whose check list leads with an error (an entry ending in "!") blocks the
  takeoff — a present ship pops its `flight check: <check>` conversation, an
  absent one is offered for parking. `TakeOff`'s save (PlanetPanel.cpp:601-604)
  sits behind the gate: a blocked departure saves nothing.
- The check: `Ship::FlightCheck` (Ship.cpp:1650-1690) — an else-if chain
  reports at most one error, in this order: `no bunks!`, `overheating!`,
  `no energy!`, `no fuel!`, `no thruster!`, `no steering!`. The warning
  conditions after it never block (they ride the shop sidebar's tooltips —
  Deviations).
- The quantities: the reference's `ShipAttributeCache` (energy generation /
  consumption, fuel generation / consumption / energy, solar collection, heat
  generation, cooling, active cooling, the cooling-inefficiency S-curve,
  thrust / reverse thrust / afterburner thrust / turn, bunks, required /
  mandatory crew, automaton); `Ship::IdleHeat` / `Ship::MaxHeat`
  (Ship.cpp:3549-3573 — `MAXIMUM_TEMPERATURE` 100, Entity.h:146);
  `Ship::RequiredCrew` (Ship.cpp:3688-3697); `Entity::MaxEnergy` / `MaxFuel` /
  `HeatDissipation` (Entity.cpp:167-186 — the .001 heat-dissipation scale);
  Ship.cpp:4654-4657 (the capacities read the energy / fuel capacity
  attributes).
- The conversations: data/_ui/flight checks.txt — five
  (`no energy!`, `no thruster!`, `no steering!`, `overheating!`, `no bunks!`)
  with scenes `scene/engine2`, `scene/engine`, `outfit/bunk room`;
  `ConversationPanel.cpp:84-87` substitutes `<ship>` / `<model>` with the
  checked ship's given name and model name, over the player substitutions.

## Requirements

- REQ-0042.1 WHEN the player triggers Depart while any owned ship cannot fly
  (a `Ship::FlightCheck` error), THE SYSTEM SHALL block the takeoff — no
  auto-save, no flight transition — and present that ship's flight check
  conversation.
- REQ-0042.2 THE SYSTEM SHALL evaluate the reference's six blocking conditions
  in the reference's order (`no bunks!`, `overheating!`, `no energy!`,
  `no fuel!`, `no thruster!`, `no steering!`), report the first hit per ship,
  and present the first blocked ship in fleet order.
- REQ-0042.3 THE SYSTEM SHALL derive every quantity of the check from the
  ship's live aggregated attributes (base attributes + installed outfits ×
  count) and its hold's used tonnage, the way the reference's cache derives
  them — including the cooling-inefficiency S-curve and the .001
  heat-dissipation scale.
- REQ-0042.4 THE SYSTEM SHALL substitute `<ship>` and `<model>` in the
  conversation with the checked ship's given name and model name, over the
  flagship substitution (ConversationPanel.cpp:84-87).
- REQ-0042.5 WHEN the flight check conversation completes, THE SYSTEM SHALL
  return to the planet menu, still landed, with no other state changed (no
  save, no entry change, no cargo distribution).
- REQ-0042.6 WHEN a scene image has no `.jpg` file, THE SYSTEM SHALL fall back
  to the same-named `.png` (the served data's `outfit/bunk room` scene is
  .png).

## Scenarios

- Scenario: the sold engines block the departure (REQ-0042.1/.2; test
  src/game/FlightCheck.test.ts, src/app/SaveSlotsWiring.test.ts)
  GIVEN a Scout whose live outfit list has lost its thrusters (and, in the
  second case, its steering)
  WHEN the check runs
  THEN `no thruster!` is reported for the missing thrusters alone, and
  `no steering!` when only the steering went; Depart presents the
  conversation and neither saves nor launches.
- Scenario: a ship with no power is blocked (REQ-0042.2/.3; test
  src/game/FlightCheck.test.ts)
  GIVEN a hand-built ship with no generator, battery, fuel energy or solar
  collection
  WHEN the check runs
  THEN `no energy!` is reported.
- Scenario: a healthy fleet departs (REQ-0042.2; test
  src/game/FlightCheck.test.ts — the sweep)
  GIVEN every ship of the served human/ships.txt with its default outfits
  resolved against the served catalog
  WHEN the check runs
  THEN no ship reports a blocking error — the gate never fires on stock data.
- Scenario: the conversation names the checked ship (REQ-0042.4; test
  src/data/FlightCheckData.test.ts, src/ui/ConversationScreen.test.ts)
  GIVEN the real _ui/flight checks.txt
  WHEN it parses and the screen renders it for a non-flagship
  THEN five named conversations come out, and `<ship>`/`<model>` read the
  checked ship, not the flagship.
- Scenario: a blocked departure returns to the menu (REQ-0042.1/.5; test
  src/app/SaveSlotsWiring.test.ts)
  GIVEN the departure handler
  WHEN its source is pinned
  THEN the flight check runs before the auto-save and the takeOff, and the
  conversation's done returns to the planet menu.

## Tasks

- [ ] specs/0042-departure-flight-check.md (this file)
- [ ] src/game/FlightCheck.ts — `shipFlightCheck` (REQ-0042.2/.3)
- [ ] src/data/FlightCheckData.ts — `loadFlightCheckConversations`, the memoized loader of _ui/flight checks.txt (REQ-0042.1)
- [ ] src/ui/ConversationScreen.ts — the ship override, the empty-kicker suppression, the .png scene fallback (REQ-0042.4/.6)
- [ ] src/app/Game.ts — the departure gate ahead of the auto-save and the takeOff (REQ-0042.1/.5)
- [ ] tests (see Tests)
- [ ] docs/PARITY.md line 24 + docs/LIMITS.md note

## Tests

- src/game/FlightCheck.test.ts (REQ-0042.1-.3) — hand-built fixtures per
  condition + the stock sweep over the served data files.
- src/data/FlightCheckData.test.ts (REQ-0042.1/.4) — the real file parses to
  the five named conversations with their scenes.
- src/ui/ConversationScreen.test.ts (REQ-0042.4/.6) — the override lands over
  the flagship's `<ship>`; the scene falls back to .png.
- src/app/SaveSlotsWiring.test.ts (REQ-0042.1/.5) — the pins re-shaped around
  the gate.

## Deviations

- The bay-availability part of `PlayerInfo::FlightCheck` (the category/bay
  counts — a ship with bays but no bay ship of that category available) is not
  ported: the carried-ship model does not exist here (SPEC-0021's deviation —
  carried fighters warp in as independents).
- The reference's non-blocking warning conditions and the shop sidebar's hover
  tooltips (ShopPanel.cpp:830-860, OutfitterPanel.h:38) are not ported — only
  the blocking errors gate the departure.
- Parked / absent ships and the "park those ships and depart?" confirm are
  moot: no parking model exists — every owned ship is present and checked.
- The reference's `std::map<const Ship*, ...>` iteration order is pointer
  order; this build presents the first blocked ship in fleet order
  (ships[0] first) — deterministic, the same ship whenever the flagship is the
  one that failed.
- Afterburner thrust is read for the thruster check, but afterburner physics
  stay unmodeled (docs/LIMITS.md's entry stands).