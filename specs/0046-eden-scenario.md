# SPEC-0046 — Eden test scenario, cheats flag and the Eden wormhole

Status: accepted — the owner approved the workstream in advance (dispatch
2026-12-16); the reviewing session accepted the diff 2026-12-16 (PR #95 review
comment) and drove the wormhole end-to-end headlessly (Eden → Holeb → Eden).

Pin: agentic-stack@d384092 (docs/STACK.md's recorded pin, 2026-12-11).

Owner ask (2026-12-16, verbatim): "Make eden a testing scenario where you get
loads of money and start at the eden planet, clearly label it a test. also add
a wormhole there, precisely like in the base game that linsk the alien space to
human, and make this wormhole be a place near the first starter planet, so we
dont have to use the debug menu just to get out/back, make a checkbox that says
'cheats' and that determines whether or not that wormhole or the other options
appear, that should be in pilot info. label when mouseover that its for debug."

Parity rows: none — the Eden scenario, the cheats flag and the Eden wormhole
are debug-only additions the owner asked for, not reference behavior. The
wormhole's travel machinery is taken from the reference's wormhole code (below);
the placement is debug-only content.

Reference: endless-sky v0.11.4 (the pinned submodule) — the wormhole machinery:

- Definition: data/map planets.txt carries `planet "<name>"` nodes with a
  `wormhole "<name>"` key and a matching `wormhole "<name>"` node with
  `link <from> <to>` pairs and a color (planets.txt:1544-1555, the Ember
  Wormhole); data/map systems.txt carries the object in each linked system
  (`object "Ember Wormhole"`, sprite planet/wormhole-red — the same named
  object in Aescolanus, Cardea, Insitor, Segesta).
- Travel is a landing (Ship.cpp:5428-5432): the ship targets the wormhole and
  flies to it; when the landing logic completes, the ship is not landed —
  `SetSystem(&landingPlanet->GetWormhole()->WormholeDestination(...))` moves it
  to the destination system. Wormholes are not landable places (Planet.cpp:765
  HasFuelFor excludes them; AI.cpp FindLandingLocation skips them).
- Entry record (Engine.cpp:1824-1837): on system entry, the wormhole "planet"
  in the system the player leaves is marked visited and the entry is recorded
  `SystemEntry::WORMHOLE`.
- Emit position (Engine.cpp:1523-1526): in the destination system the flagship
  is placed at the wormhole object's position.
- Travel plan (Engine.cpp:600-612): a visited wormhole keeps a travel plan
  valid to its destination; the plan's back pops on arrival (Engine.cpp:594-596).
- Display name (Planet.cpp:469): a wormhole's display name is the wormhole's.

## Interpretations (recorded per the orchestrator's flag list)

- "links the alien space to human": the base game's only shipped wormhole
  (Ember Wormhole) links four Ember Waste systems (planets.txt:1549-1555) —
  there is no alien↔human wormhole in the data at the pin. The ask's intent is
  the machinery, placed Eden ↔ a system near the first starter planet: the
  Eden end links Eden to **Holeb**, the nearest of Rutilicus's four linked
  neighbours by map position (Rutilicus pos -535 273; Holeb -590 287 ≈ 57
  units; Arcturus ≈ 72, Menkent ≈ 68, Cebalrai ≈ 75). New Boston — the first
  starter planet (starts.txt:23-24) — sits in Rutilicus, so Holeb is "near the
  first starter planet".
- "the other options" = the cheat menu's actions (SPEC-0044, F2). The checkbox
  gates the cheat menu and the wormholes; nothing else.
- The scenario's credits: **10,000,000** — a large round number; the reference's
  payment scale (mission payments in the thousands, ships in the millions)
  anchors "loads".
- The scenario is always in the picker, clearly labelled a test; the cheats
  flag gates the wormhole and the F2 menu, not the scenario's own listing.
- Starting the scenario turns the cheats flag ON (the ask wants the wormhole
  and the debug options there from the start).
- The cheats flag is **session state** (a module flag, like Cheats.ts's
  debugMapRevealed), not player state that rides a save: a debug tool that
  persisted into saves would leak into ordinary play, and no save rider means
  saves stay backward-compatible with no migration (the SPEC-0043 crew field's
  concern does not arise). Decision recorded here.

## Requirements

- REQ-0046.1 WHEN the start-scenario picker is shown THE SYSTEM SHALL list an
  Eden test scenario, clearly labelled a test (name and description say it is
  a debug test), that starts the pilot landed on Eden Prime in the Eden system
  with 10,000,000 credits; starting it turns the cheats flag ON.
- REQ-0046.2 THE SYSTEM SHALL carry one session-scoped cheats flag, off by
  default, and the Player Info panel SHALL show a "Cheats" checkbox bound to
  it, whose mouseover label says it is for debug testing.
- REQ-0046.3 WHEN the cheats flag is off THE SYSTEM SHALL make the cheat menu
  (F2) inert — F2 neither opens nor creates it; WHEN the flag is on THE SYSTEM
  SHALL let F2 open the cheat menu.
- REQ-0046.4 WHILE the cheats flag is on THE SYSTEM SHALL place one wormhole
  object in Eden (sprite planet/wormhole-red, near the planet/star) whose
  destination end is injected into Holeb's system definition at load time —
  the game files are never touched — and WHEN the flag is off THE SYSTEM SHALL
  carry no wormhole in Eden and no injected end in Holeb.
- REQ-0046.5 WHEN the flagship approaches the Eden wormhole within its radius
  THE SYSTEM SHALL travel it: the system moves to the destination, the entry is
  recorded 'wormhole', the wormhole planet is marked visited, the travel plan
  pops when its back is the destination, and the arrival view spawns from the
  wormhole's position in the destination system. The wormhole is not landable.

## Scenarios

- Scenario: the test scenario starts in Eden (REQ-0046.1; test
  src/game/EdenScenario.test.ts)
  GIVEN the synthetic start node parsed by StartConditions.load
  WHEN the scenario is built and started
  THEN its system is Eden, its planet Eden Prime, its credits 10,000,000, its
  state UNLOCKED, and its name and description label it a debug test.
- Scenario: the cheats flag gates the wormhole's presence (REQ-0046.4; test
  src/game/EdenScenario.test.ts)
  GIVEN Eden built with the flag off, then on
  WHEN buildEdenSystem runs
  THEN the off build carries no wormhole planet and the on build carries the
  wormhole (sprite planet/wormhole-red, destination Holeb) beside Eden Prime.
- Scenario: the destination end injects into Holeb only while cheats is on
  (REQ-0046.4; test src/game/EdenScenario.test.ts)
  GIVEN the real map systems.txt parsed
  WHEN the Holeb system loads with the flag off, then on
  THEN the off load carries Holeb's own planets untouched, the on load carries
  the Eden wormhole's destination end (destination Eden) appended, and the
  cached parsed system is never mutated.
- Scenario: the flag gates the cheat menu (REQ-0046.3; test
  src/game/EdenScenario.test.ts)
  GIVEN the cheats flag toggled
  WHEN cheatMenuAllowed() is read
  THEN it is false while the flag is off (F2 inert) and true while on.
- Scenario: the wormhole entry marks the reference's records (REQ-0046.5; test
  src/game/EdenScenario.test.ts)
  GIVEN a started pilot with a travel plan
  WHEN recordWormholeEntry runs on the wormhole's name
  THEN the entry reads 'wormhole' and the wormhole planet is in visitedPlanets.

## Tasks

- [ ] specs/0046-eden-scenario.md (this file)
- [ ] src/game/DebugCheats.ts — the session cheats flag (REQ-0046.2/.3/.4)
- [ ] src/game/Eden.ts — the wormhole object, the Holeb end builder, the
  start-scenario builder (REQ-0046.1/.4)
- [ ] src/game/System.ts — SystemPlanet's optional wormhole marker (REQ-0046.4)
- [ ] src/data/SystemData.ts — the Holeb injection at load time (REQ-0046.4)
- [ ] src/game/Cheats.ts — cheatMenuAllowed() (REQ-0046.3)
- [ ] src/game/PlayerInfo.ts — recordWormholeEntry (REQ-0046.5)
- [ ] src/app/Game.ts — the picker entry, the F2 gate, the scenario's cheats-on,
  the wormhole travel wiring (REQ-0046.1/.3/.5)
- [ ] src/ui/FlightScreen.ts — the approach trigger and the onWormhole report
  (REQ-0046.5)
- [ ] src/ui/PlayerInfoScreen.ts — the Cheats checkbox (REQ-0046.2)
- [ ] docs/DESIGN.md §10 — the deviation row
- [ ] src/game/EdenScenario.test.ts (see Tests)

## Tests

- src/game/EdenScenario.test.ts (REQ-0046.1-.5) — the scenario build, the flag
  gating of the Eden wormhole and the Holeb injection (the real systems file
  parsed, the loader hooks over a mocked fetch layer — the Eden.test.ts
  pattern), the F2 gate helper and the wormhole entry record. No e2e: every
  claim here is pure logic or DOM-free state (the e2e-tier law, SPEC-0028
  REQ-0028.1); the checkbox's DOM binding and the flight trigger are the
  browser-bound remainder, covered by review, not by a new e2e spec.

## Deviations

- DESIGN.md §10 row: the owner-asked additions (test scenario, cheats flag,
  Eden wormhole) — debug-only content and machinery the reference's wormhole
  code informs but no reference data carries.
- Approach trigger vs the reference's landing travel: the reference travels a
  wormhole by landing on it (Ship.cpp:5428-5432); this port's wormhole carries
  no planet spec, so it never enters the landable list (not landable, as the
  reference's wormholes are not), and travel fires when the flagship comes
  within the wormhole object's radius — the approach half of the same gesture.
- Emit position: the reference places the flagship at the wormhole's exact
  position in the destination system (Engine.cpp:1523-1526); this port's
  arrival view spawns at its standard hyperspace exit distance from the
  wormhole's position, carrying the speed and facing at the trigger (the
  trigger's momentum stands in for the reference's unmodified velocity).
- Travel plan: the port pops the plan when the arrival is its back (the
  debugWarp mechanism, SPEC-0044); the reference's "a visited wormhole keeps
  the plan valid" rule (Engine.cpp:600-612) has no other reader in this port —
  the onWarp path's seen-check stands as the plan's only validity gate.
- The wormhole arrival rides the hyperspace exit visuals (the arrival view's
  exit phase); the reference silences the jump sound on a wormhole entry
  (Engine.cpp:1960). The date advances on wormhole entry (the reference's
  EnterSystem → AdvanceDate), unlike the debug warp's recorded no-advance
  reduction.
- Toggling the flag off while flying in Eden leaves the wormhole in the
  current scene until the next scene build (the flag is read when systems and
  scenes load); toggling it on does not add a wormhole to an already-built
  Eden scene either.