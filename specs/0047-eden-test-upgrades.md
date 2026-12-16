# SPEC-0047 — Eden test upgrades: outfitter, every license free, 1B credits

Status: accepted — the owner approved the workstream in advance (dispatch
2026-12-16); the reviewing session accepted the diff 2026-12-16 (PR #96 review
comment).
Pin: agentic-stack@d384092 (docs/STACK.md's recorded pin, 2026-12-11).

Owner ask (2026-12-16, verbatim): "eden prime needs an outfiter, and the ship
selection should be far more like endless sky itself. ... Also, on eden prime
start, you need to get every license for free at start, and you need to start
with 1B credits. that way its all testable." (Ship selection is a parallel
branch's scope; this spec carries the outfitter, the licenses and the credits.)

Parity rows: none — debug-only content and machinery the owner asked for,
extending SPEC-0045 (the Eden system) and SPEC-0046 (the test scenario). The
license machinery and the scenario condition assignments are the reference's
(below); the debug content is this port's.

Reference: endless-sky v0.11.4 (the pinned submodule):

- License outfits: data/human/outfits.txt:558-606 — seven outfits with
  category "Licenses" at the pin (Pilot's License, cost 120000; Navy, Navy
  Auxiliary, Navy Cruiser, Navy Carrier, Militia, City-Ship — zero cost).
- License identity: OutfitterPanel.cpp:87-95 (IsLicense / LicenseRoot) — a
  license outfit is one whose name ends " License"; the root is the name
  without the suffix; the condition key is "license: <root>"
  (PlayerInfo.cpp:1173 HasLicense). This port carries both in
  src/game/PlayerInfo.ts (licenseRoot, addLicense/hasLicense).
- Scenario condition assignments: the reference's starts scenarios set
  conditions at start (data/wanderer/wanderers start.txt:419
  `set "license: Wanderer Outfits"`); the port's StartConditions.load routes
  non-state children to ConditionAssignments, and PlayerInfo.new applies them
  (src/game/PlayerInfo.ts:420-421).
- Outfitter stock: sales.txt carries `outfitter "<name>"` nodes; the loader
  resolves the planet's named outfitters (src/data/OutfitterData.ts). The Eden
  shipyard hook (src/data/ShipyardData.ts loadShipyards, SPEC-0045) is the
  pattern the outfitter hook mirrors.

## Interpretations (recorded per the orchestrator's flag list)

- "needs an outfitter": Eden Prime gains an outfitter named "Eden Outfitter"
  (plain, mirroring "Eden Yards"). For "all testable", the outfitter sells the
  ENTIRE outfit catalog — the stock IS the catalog's values, in catalog order
  grouped by category, mirroring the shipyard's full-catalog stock
  (buildEdenShipyardStock). Resolution rides an OutfitterData loader hook in
  the same pattern as ShipyardData's Eden Yards hook: the Eden name resolves
  ahead of the sales.txt lookup. The hook and its stock loader live in
  OutfitterData.ts (not Eden.ts) because the stock builds from OutfitterData's
  own catalog and category machinery; the name and predicate stay in Eden.ts.
  No runtime import cycle between the two modules.
- "every license for free at start": every license outfit in the outfit
  catalog — the four files the loader reads (human outfits/weapons/engines/
  power) — is granted, enumerated from the catalog data by the reference's
  IsLicense rule (name ends " License"), never a hardcoded list. The
  mechanism: the scenario's condition assignments — the synthetic start node
  carries one `set license: <root>` line per license, the reference's own
  mechanism (starts scenarios set license conditions; PlayerInfo.new applies
  start.conditions). The scenario builder takes the catalog and enumerates
  internally; Game.ts loads the catalog (memoized) and passes it in.
- "1B credits": EDEN_TEST_CREDITS 10_000_000 → 1_000_000_000.
- The scenario's description text says what the scenario now carries (the
  outfitter, the licenses, the credits), plain wording per docs/wording.md.
- "every license" is every license in that catalog (seven at the pin); a
  future data change moves the grant with it — the enumeration, not a list.

## Requirements

- REQ-0047.1 WHEN the Eden test scenario starts THE SYSTEM SHALL place the
  pilot with 1,000,000,000 credits.
- REQ-0047.2 WHEN the Eden test scenario starts THE SYSTEM SHALL grant every
  license outfit in the outfit catalog — each recorded as the
  "license: <root>" condition — enumerated from the catalog data, never a
  hardcoded list.
- REQ-0047.3 THE SYSTEM SHALL give Eden Prime an outfitter ("Eden Outfitter")
  whose stock is the entire outfit catalog, resolved through an OutfitterData
  loader hook ahead of the sales.txt lookup — the game files are never
  touched.
- REQ-0047.4 The scenario's description text SHALL say what the scenario
  carries: the credits, the licenses and the planet's outfitter and shipyard.

## Scenarios

- Scenario: the scenario carries 1B credits (REQ-0047.1; test
  src/game/EdenScenario.test.ts)
  GIVEN the synthetic start node parsed by StartConditions.load
  WHEN the scenario is built
  THEN its credits read 1,000,000,000 and the description text says so.
- Scenario: every license in the catalog is granted at start (REQ-0047.2;
  test src/game/EdenScenario.test.ts)
  GIVEN the real outfit files parsed into the catalog
  WHEN the scenario's conditions are applied to a fresh player
  THEN every license root in the catalog reads as held (hasLicense), the
  enumeration covers exactly the catalog's " License"-suffixed outfits, and a
  non-license condition is untouched.
- Scenario: Eden Prime carries the outfitter (REQ-0047.3; test
  src/game/Eden.test.ts)
  GIVEN the synthetic planet spec parsed by the planet parser
  WHEN buildEdenPlanet runs
  THEN the planet's outfitters list carries "Eden Outfitter" and no sales.txt
  entry names it.
- Scenario: the outfitter hook sells the full catalog (REQ-0047.3; test
  src/game/Eden.test.ts, the loader hooks over a mocked fetch layer)
  GIVEN loadOutfitterStock called with "Eden Outfitter"
  WHEN the hook resolves
  THEN the stock is every outfit in the catalog, grouped in category order,
  and sales.txt is never fetched.

## Tasks

- [ ] specs/0047-eden-test-upgrades.md (this file)
- [ ] src/game/Eden.ts — the outfitter name/predicate, the planet's outfitter
  line, the license enumeration and the scenario's `set license:` assignments,
  the 1B credits constant, the description texts (REQ-0047.1-.4)
- [ ] src/data/OutfitterData.ts — the Eden Outfitter hook and its stock
  loader loadEdenOutfitStock (REQ-0047.3)
- [ ] src/app/Game.ts — the scenario builder's catalog argument (wiring point)
- [ ] docs/DESIGN.md §10 — the deviation row (written at merge, not edited
  here — parallel branches)
- [ ] src/game/EdenScenario.test.ts, src/game/Eden.test.ts (see Tests)

## Tests

- src/game/EdenScenario.test.ts (REQ-0047.1/.2/.4) — the credits constant,
  the description text, the license enumeration over the real outfit files
  and the scenario's grant through the condition assignments.
- src/game/Eden.test.ts (REQ-0047.3) — the planet spec carries the outfitter,
  the name recognition, the sales.txt absence, and the loader hook over the
  mocked fetch layer.
- No e2e: every claim here is pure logic or DOM-free state (the e2e-tier law,
  SPEC-0028 REQ-0028.1); the outfitter screen's rendering of the stock and
  the planet menu's outfitter button are the browser-bound remainder of
  machinery that already exists (SPEC-0043/0045), not of this spec.

## Deviations

- DESIGN.md §10 row (written at merge): "Eden Prime carries an outfitter
  selling the entire outfit catalog, and the Eden test scenario grants every
  license in the catalog and 1,000,000,000 credits at start — debug-only
  content the owner asked for; the reference's outfitter, license and scenario
  condition machinery informs it, no reference data carries it."
- The scenario grants licenses through condition assignments on the synthetic
  start node; the reference's human scenarios grant licenses by mission, not
  at start (the wanderer scenarios do set license conditions — the mechanism
  is the reference's, the debug grant is this port's).