# SPEC-0026 — Warp interlude: a 5-second break with a looping warp effect

Status: proposed
Pin: agentic-stack@14240c0 (docs/STACK.md's recorded pin; specs/TEMPLATE.md)

Parity rows: docs/PARITY.md "Warp visuals + sound" (the interlude is a
deviation entry on that row — the reference's DoHyperspaceLogic runs
straight through from entry to exit with no break); the save gate traces
to SPEC-0013's row semantics (no PARITY row — the gate's reference
semantics live in SPEC-0013; this spec adds the warp refusal message on
top of it).

Reference: `Ship.cpp` `DoHyperspaceLogic` (the entry → system switch →
exit sequence this spec inserts a break into) and `Engine.cpp:1165-1176`
+ `shader/StarField.cpp:186-231` (the hyperspace streak layer the
interlude's effect loops). The interlude itself has no reference
precedent — the reference's jump runs straight through in a few seconds.
The owner's ask (issue #30, 2026-12-08): "in the game a day passes
between warps, so it feels entirely logical that we can take a break
there, while warping, have a 5 second timer in the screen and if you
press space, or click in that time, the warping is a continuous looping
on. There should be a decent sci-fi effect we can generate procedurally
for the warp, with stars flashing by at the same time." Owner decisions
(issue #30 comment 2026-12-10, comment id issuecomment-7581173955):
Linger semantics (space/click keeps the warp looping — answered
2026-12-09); in-interlude ship management is fleet-config view/arrange
only, the #28 ships-menu surface; saving during warp is refused with a
clear message (not the corrupted-save alternative).

The save refusal builds on SPEC-0013 (accepted): the reference's
`CanBeSaved` (PlayerInfo.cpp:5621-5624) requires a planet, so no save
happens in flight; this port's gate (`canAutoSave`, resume scene
'planet'/'space') already refuses an in-flight manual save. What this
spec adds is the warp-specific refusal message and the warp-state the
app needs to produce it.

## Requirements

Each requirement is one sentence, EARS-style, with its own ID. Tasks,
scenarios, tests and commits cite these IDs. IDs are never reused.

- REQ-0026.1 WHEN the flagship completes the hyperspace entry phase of a
  jump (the 100 entry frames, `HYPERSPACE_ENTRY_STEPS`), THE SYSTEM SHALL
  enter a warp interlude before the system switch: a 5-second countdown
  shown on screen, with the warp effect looping continuously for the
  duration.
- REQ-0026.2 WHEN the player presses Space or clicks during the
  interlude, THE SYSTEM SHALL keep the warp looping — the countdown
  restarts from 5 seconds (the Linger semantics, owner-confirmed) — and
  the interlude SHALL end only when its countdown expires with no Linger
  input.
- REQ-0026.3 WHEN the interlude countdown expires, THE SYSTEM SHALL
  complete the jump exactly as before: the system switch (the `onWarp`
  handover — date advance, arrival view, exit deceleration at the
  carried speed).
- REQ-0026.4 THE SYSTEM SHALL generate the interlude's warp effect
  procedurally — in code, no game assets: the streak layer streaming at
  full hyperspace percentage, pulsed so the stars flash by in waves,
  with looping warp rings expanding from the ship.
- REQ-0026.5 WHILE the interlude is active, THE SYSTEM SHALL let the
  in-flight ships menu (issue #28's surface — `PlayerInfoScreen` over
  the flight view) open on the Abort binding; the game pauses while it
  is open (the existing tick gate), which holds the interlude countdown.
- REQ-0026.6 Ship management during the interlude SHALL stay at
  fleet-config view/arrange only: no passenger interaction (passengers
  are hold entries only — no entity, no dialogue) and no in-flight
  outfit swaps (no reference precedent; design-heavy, its own issue if
  pursued) — the owner's scope decision of 2026-12-10.
- REQ-0026.7 WHEN a save is attempted while the game is in warp, THE
  SYSTEM SHALL refuse it with a clear message and write no slot (the
  owner's decision: refuse with a clear message, not the
  corrupted-save alternative).
- REQ-0026.8 THE SYSTEM SHALL NOT advance the in-game date during the
  interlude — the day that passes between jumps advances at the system
  switch (the existing `onWarp` date advance), which the interlude only
  delays.

## Scenarios

Each scenario is GIVEN-WHEN-THEN, cites a requirement ID and the test
that executes it. Human review time goes to this section, not the code.

- Scenario: the interlude follows the entry frames (REQ-0026.1; test
  e2e `flight.spec.ts` — "the warp interlude breaks the jump")
  GIVEN a plotted course and the jump engaged, the ship having run its
  100 entry frames
  WHEN the entry phase completes
  THEN the interlude overlay shows (countdown at 5 seconds, counting
  down) and the warp effect loops, before the system switch runs.
- Scenario: Linger keeps the warp looping (REQ-0026.2; test e2e
  `flight.spec.ts` — "the warp interlude breaks the jump")
  GIVEN the interlude is running
  WHEN the player presses Space (or clicks) during it
  THEN the countdown restarts from 5 seconds and the warp keeps looping;
  the interlude ends only after a full 5 seconds without Linger input.
- Scenario: the interlude ending completes the jump (REQ-0026.3; test
  e2e `flight.spec.ts` — "the warp interlude breaks the jump")
  GIVEN the interlude's countdown expiring with no Linger input
  WHEN the interlude ends
  THEN the system switch runs as before — the destination view builds,
  the ship exits hyperspace decelerating to the exit velocity.
- Scenario: the effect is procedural (REQ-0026.4; test
  `src/ui/FlightScreen.test.ts` — the interlude constants, the countdown
  copy and the streak pulse are pinned; e2e asserts the overlay and the
  ring layer are present during the interlude)
  GIVEN the interlude is running
  THEN the effect is drawn in code (streaks + rings + countdown), with
  no asset loaded for it.
- Scenario: the ships menu during the interlude (REQ-0026.5,
  REQ-0026.6; test e2e `flight.spec.ts` — "the warp interlude breaks
  the jump")
  GIVEN the interlude is running
  WHEN the player presses Escape
  THEN the ships menu opens over the flight view, the game pauses (the
  countdown holds), and closing it returns to the interlude — viewing
  and arranging the fleet config only (the surface carries no cargo
  door in flight, as #28 decided).
- Scenario: saving during warp is refused with a clear message
  (REQ-0026.7; test `src/app/SaveSlotsWiring.test.ts` — "the manual save
  is refused in warp with a clear message"; e2e `flight.spec.ts` — "the
  warp interlude breaks the jump": during the interlude, Menu → Save
  Game reports the refusal)
  GIVEN the game is in warp
  WHEN a save is attempted
  THEN no slot is written and the menu reports that saving in warp is
  refused.
- Scenario: the interlude does not advance the date (REQ-0026.8; test
  `src/app/SaveSlotsWiring.test.ts` — the source pin: the interlude
  path adds no date advance; the `onWarp` advance is unchanged)
  GIVEN the interlude is running
  WHEN it ends and the system switch runs
  THEN the date advanced exactly once, at the switch, as before.

## Tasks

- [ ] The spec (this file). (REQ-0026.1–.8)
- [ ] The interlude phase in `FlightScreen`: entry completion opens the
  interlude instead of the system switch; the countdown steps down;
  Linger (Space / click) restarts it; expiry runs the existing `onWarp`
  handover. (REQ-0026.1–.3)
- [ ] The procedural effect: streaks at full percentage pulsed in waves,
  looping warp rings, the countdown overlay with its hint copy.
  (REQ-0026.4)
- [ ] The ships menu stays available during the interlude (the Abort
  binding is ungated today); the interlude's hint names it.
  (REQ-0026.5, REQ-0026.6)
- [ ] The save refusal: the flight view reports its warp state to the
  app; `Game.saveGame` refuses in warp with a clear message; the menu
  reports the refusal. (REQ-0026.7)
- [ ] Tests: the unit pins (interlude constants, countdown copy, pulse,
  the save-refusal wiring, the no-date-advance pin) and the e2e
  (interlude flow, Linger, ships menu, save refusal).
- [ ] Docs: `docs/LIMITS.md` (the in-flight ships-menu bullet now names
  the interlude; the warp row gains the interlude note).

## Tests

unit `src/ui/FlightScreen.test.ts` — the interlude constants
(`WARP_INTERLUDE_SECONDS`, `WARP_INTERLUDE_STEPS`), the countdown copy
format and the streak-pulse function (REQ-0026.1, .2, .4);
`src/app/SaveSlotsWiring.test.ts` — the manual-save wiring: the warp
refusal message and the unchanged gate (REQ-0026.7), the interlude path
adding no date advance (REQ-0026.8).

e2e `e2e/flight.spec.ts` — "the warp interlude breaks the jump": the
interlude overlay after the entry frames, Linger restarting the
countdown, the system switch after expiry, the ships menu opening
paused during the interlude, and the save refusal through Menu →
Save Game (REQ-0026.1–.3, .5, .7).

## Deviations

- The interlude itself (REQ-0026.1–.4): beyond the reference — the
  reference's DoHyperspaceLogic runs entry → switch → exit straight
  through. The owner asked for it (issue #30, 2026-12-08) and confirmed
  the Linger semantics (2026-12-09) and the scope (2026-12-10).
- The warp save-refusal message (REQ-0026.7): the reference's
  `CanBeSaved` simply refuses in flight (no warp-specific message — the
  reference shows no save path in flight to message). This port refuses
  in flight already (SPEC-0013) and adds the clear warp message the
  owner asked for (issue #30 decision, 2026-12-10).
- The in-interlude ship management (REQ-0026.5, .6): beyond the
  reference — the reference refits at spaceports only and offers no
  in-flight fleet view. The owner's scope keeps it at the #28
  view/arrange surface (issue #30 decision, 2026-12-10).