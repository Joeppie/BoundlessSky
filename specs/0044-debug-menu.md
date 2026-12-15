# SPEC-0044 — Debug menu: set the date, warp to a system, reveal the map

Status: accepted — the owner approved the workstream in advance (dispatch
2026-12-15: "A debug menu where we can: change the date (to skip to main
event/quest), warp to a system directly, temporarily reveal the entire map in
a debug view of it, get money. (Money already exists as a cheat — keep it.)");
the reviewing session accepted the diff 2026-12-15 (PR #92 review comment).
Pin: d384092 (docs/STACK.md's recorded pin, 2026-12-11).

Parity rows: none — this is a testing tool, not reference behavior (docs/
LIMITS.md style; the cheats menu already carries that status, src/game/
Cheats.ts header). Every REQ traces to a Deviations entry below.

Reference: no reference behavior — the reference has no debug menu. The warp
action reuses the reference's system-entry path: Engine::EnterSystem
(Engine.cpp:1472-1511, the date advance and economy step it carries are the
two reductions noted below) and PlayerInfo::SetSystem / Visit
(PlayerInfo.cpp:986-991, :3149-3156), as wired in this build's Game.ts
(`onWarp` and `visitCurrentSystem`).

## Requirements

Each requirement is one sentence, EARS-style (WHEN ... THE SYSTEM SHALL ...),
with its own ID. Tasks, scenarios, tests and commits cite these IDs. IDs are
never reused; a withdrawn requirement keeps its ID with a withdrawn note; it
is never deleted.

- REQ-0044.1 WHEN the cheats menu (F2) is open, a pilot is loaded, and whole
  numbers for day, month and year are entered, THE SYSTEM SHALL set the
  player's date to them and report the new date (month 1-12; day within the
  month's day count under the same leap-year rule as util/Date's `advance`).
- REQ-0044.2 WHEN the entered date is not a whole number, the month is not
  1-12, or the day is outside the month, THE SYSTEM SHALL refuse with a clear
  message and change nothing.
- REQ-0044.3 WHEN a system name is entered in the warp field, THE SYSTEM SHALL
  validate it against the loaded universe index (any name the world layer
  resolves — no hardcoded list, so a system another layer registers, a hidden
  test system for one, works once the world layer carries it).
- REQ-0044.4 WHEN the warp target validates and the pilot has a flagship, THE
  SYSTEM SHALL jump through the existing system-entry wiring: setSystem
  (player.systemName moves), the entry mission routing (enterSystem), the
  travel-plan pop when the plan's back is the target, the visit marking
  (visitCurrentSystem), and a fresh flight view over the system.
- REQ-0044.5 WHEN the warp target is unknown, empty, the pilot is not loaded,
  or the pilot has no flagship, THE SYSTEM SHALL refuse with a clear message
  and jump nowhere.
- REQ-0044.6 WHEN the cheats menu's map-reveal toggle is pressed, THE SYSTEM
  SHALL flip a session-scoped debug flag (module state: off by default, off
  again on page reload) and report its new state.
- REQ-0044.7 WHILE the flag holds, THE SYSTEM SHALL chart the entire universe
  in the star map's debug view: every system of the universe index with its
  links and its name (the KnowsName gate does not apply to the debug view).
- REQ-0044.8 WHEN the flag is off, THE SYSTEM SHALL chart exactly the seen
  systems as before — normal charting untouched.
- REQ-0044.9 THE SYSTEM SHALL keep the existing cheat actions (credits,
  reputation, license, ship, raid check) working unchanged.

## Scenarios

Each scenario is GIVEN-WHEN-THEN, cites a requirement ID and the test that
executes it. Human review time goes to this section, not the code.

- Scenario: set the date (REQ-0044.1, REQ-0044.2; test
  src/game/DebugMenu.test.ts)
  GIVEN a loaded pilot whose date is Jan 1 3025
  WHEN the date cheat is applied with 16 Nov 3024
  THEN the player's date reads 16 Nov 3024 and the report carries it; and
  GIVEN the same pilot, WHEN an invalid day/month/year is entered, THEN the
  refusal arrives and the date is unchanged.

- Scenario: warp validation (REQ-0044.3, REQ-0044.5; test
  src/game/DebugMenu.test.ts)
  GIVEN a universe fixture carrying Rutilicus and Menkent
  WHEN "Menkent" resolves against the loaded universe, THEN the target
  validates; WHEN an unlisted name or an empty field is entered, THEN the
  refusal arrives and nothing jumps. (The jump itself is the app wiring —
  Game.debugWarpToSystem — exercised by the app, not by a unit test; it goes
  through the same setSystem/enterSystem/visitCurrentSystem path the
  flight view's warp arrival uses.)

- Scenario: map reveal flag and the charted set (REQ-0044.6, REQ-0044.7,
  REQ-0044.8; test src/game/DebugMenu.test.ts)
  GIVEN a universe fixture and a seen set carrying one system
  WHEN the flag is off, THEN the charted set is the seen set (unknown seen
  names dropped); WHEN the flag holds, THEN the charted set is every system
  of the universe index; WHEN the flag is set back off, THEN the charted set
  is the seen set again.

- Scenario: the existing actions stay (REQ-0044.9; test
  src/game/Purchases.test.ts, unchanged)
  GIVEN the cheats menu's existing actions, WHEN the suite runs, THEN the
  credits/reputation/license/ship tests pass as before.

## Tasks

- [ ] Spec file (this file)
- [ ] Cheat actions in src/game/Cheats.ts — the date action (validate, set,
  report), the warp validation (resolveWarpTarget), the session-scoped reveal
  flag (isDebugMapRevealed / setDebugMapRevealed) (REQ-0044.1-.3, .5, .6)
- [ ] src/ui/CheatMenuScreen.ts — date inputs + button, warp field + button
  (validation, then the injected onWarp jump), map-reveal toggle
  (REQ-0044.1, .3, .6)
- [ ] src/ui/MapScreen.ts — the debug view: chartedSystems helper (seen set
  vs whole universe), links and names for the whole chart while the flag
  holds, fitView over the charted set (REQ-0044.7, .8)
- [ ] src/app/Game.ts wiring — the cheats menu gains the onWarp option;
  debugWarpToSystem performs the jump through the existing entry path
  (REQ-0044.4, .5)
- [ ] Tests — src/game/DebugMenu.test.ts (REQ-0044.1-.8)
- [ ] Gates: typecheck, vitest, conformance (fast), credential sweep

## Tests

- src/game/DebugMenu.test.ts — REQ-0044.1, .2, .3, .5, .6, .7, .8 (the pure
  actions and the charted set; the warp validation runs over an injected
  universe loader, the map flag over the pure chartedSystems helper).
- src/game/Purchases.test.ts — REQ-0044.9 (the existing actions' tests,
  unchanged; they must keep passing).

## Deviations

This is a testing tool, not reference behavior (docs/LIMITS.md style). The
reference has no debug menu; the cheats menu predates this spec (its header
carries the status). Concretely:

1. The debug warp does not advance the date. The reference's EnterSystem
   advances on every system entry (Engine.cpp:1478 via AdvanceDate); here the
   tester sets the date explicitly with the date action, and a jump that
   silently moved it would make the two actions fight. (REQ-0044.4)
2. The debug warp does not step the economy (the reference's EnterSystem runs
   GameData::StepEconomy right after SetDate, Engine.cpp:1510-1511), and does
   not run the in-flight offer loop (the reference's MainPanel loop,
   MainPanel.cpp:109-121, belongs to the hyperspace arrival flow). The
   on-enter/waypoint mission actions still run, through PlayerInfo::
   enterSystem — the same call the flight view's warp arrival makes.
   (REQ-0044.4)
3. The debug warp records the 'hyperdrive' entry (recordWarpEntry) — the same
   reduction the flight view's warp arrival carries (no per-ship drive model;
   Game.ts onWarp). (REQ-0044.4)
4. The date cheat does not run the deadline check or the economy step that
   the date advance rides (advanceDateWithDeadlineCheck, Game.ts); missions
   past a deadline set this way fail at the next landing, as they do for any
   other date movement. (REQ-0044.1)
5. The map debug view shows every system's name (the KnowsName gate does not
   apply) and fits the whole universe; the flag is read at render time, so
   toggling while a map is open takes effect at its next render event or the
   next open. (REQ-0044.7)
6. The warp validation reads the universe index (loadUniverse) — the same
   index the map charts from and the visit marking reads. A system the world
   layer registers anywhere in the parsed systems tree resolves here; the
   jump's flight view loads the system through loadSystem, the same loader
   the flight view uses. (REQ-0044.3)

Deviation-log lines the orchestrator adds to docs/LIMITS.md / docs/DESIGN.md
(owned by other branches this round; we do not edit them):

- "Debug menu (F2): date, warp, map-reveal actions (SPEC-0044) — a testing
  tool; the warp jumps without the date advance, the economy step and the
  in-flight offer loop a hyperspace arrival carries."
- "Star map debug view (SPEC-0044): while the session-scoped reveal flag
  holds, the map charts the whole universe (every system, link and name);
  off by default and on reload."