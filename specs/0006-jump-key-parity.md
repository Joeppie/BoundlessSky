# SPEC-0006 — The jump key is J only; Space is inert in the flight view

Status: proposed — issue #10 (owner, 2026-12-08) reports the deviation and
proposes strict parity as the fix; the owner's 2026-12-08 decision-page
answer authorized the change branch (the branch question; the parity
question was left to the issue's recommended option — strict parity). The
status flips at merge per the template.
Pin: agentic-stack@14240c0 (docs/STACK.md's recorded pin; templates/spec.md
verified identical to specs/TEMPLATE.md on the stack's current HEAD 6eff31d).

Parity rows: docs/PARITY.md carries no key-binding row — the flight view's
command keys live in the DESIGN.md §10 deviation entry ("The orbit-view
click sets the target stellar; L / J / Space / Shift+S issue LAND / JUMP /
STOP…"). This spec narrows that entry: the jump key set returns to
keys.txt's binding (J only), and the entry is updated in this change set.
docs/LIMITS.md's "Jumping" section carries the same claim ("J, Space or the
Jump button issues the command") and is updated with it.

Reference: `keys.txt:14` — "Initiate hyperspace jump" 106 (the SDL keycode
for 'j'). keys.txt binds no key to Space: SDLK_SPACE (32) appears nowhere
in the file — its keysym set is 9, 27, 47, 97-122 and the SDL scancodes —
so in the reference, Space in the flight view does nothing (Space types
into text fields only). `keys.txt:16` binds 114 ('r') to "Select nearest
hostile ship" — ship selection is not modeled, so R stays inert rather
than jump. The port's deviation: `src/ui/FlightScreen.ts` handleKey bound
Space and R as jump alternates ("Space and R stay as alternates"), so a
stray Space engaged the jump autopilot — with no course plotted,
engageJump falls through to engageFacingNearestOrMap and warps the ship to
the facing-nearest neighbor (issue #10's "unclear what is happening").

## Requirements

- REQ-0006.1 WHEN a Space keydown reaches the flight view's key handling
  THE SYSTEM SHALL NOT engage the jump autopilot — Space is inert in the
  flight view, matching the reference's unbound SDLK_SPACE.
- REQ-0006.2 WHEN an 'r'/'R' keydown reaches the flight view's key handling
  THE SYSTEM SHALL NOT engage the jump autopilot — the reference's 'r' is
  "Select nearest hostile ship" (keys.txt:16), a command the port does not
  model; R stays inert rather than jump.
- REQ-0006.3 WHEN a 'j'/'J' keydown reaches the flight view's key handling
  THE SYSTEM SHALL engage the jump autopilot, unchanged — keys.txt:14
  binds the jump to 'j'.

## Scenarios

- Scenario: Space is inert (REQ-0006.1; test e2e `flight.spec.ts` —
  "Space and R are not jump keys; J still jumps")
  GIVEN the flight view, the ship stopped, no course plotted
  WHEN Space is pressed
  THEN nothing happens: no engage message, no star map, the status stays
  'stopped' and the system kicker unchanged. Before the fix this warped to
  the facing-nearest neighbor or opened the star map (issue #10).
- Scenario: R is inert (REQ-0006.2; test e2e `flight.spec.ts` — the same
  test, the R half)
  GIVEN the same state
  WHEN 'r' is pressed
  THEN nothing happens, as for Space.
- Scenario: J still jumps (REQ-0006.3; test e2e `flight.spec.ts` — the
  same test's second half)
  GIVEN a course plotted on the star map (Arcturus, one jump away)
  WHEN 'j' is pressed
  THEN the engage message posts ("Engaging autopilot to jump to the
  Arcturus system.", AI.cpp:4934).

## Tasks

- [x] FlightScreen.ts handleKey: drop Space and R from the jump binding —
  J only (REQ-0006.1, REQ-0006.2, REQ-0006.3).
- [x] e2e `flight.spec.ts`: the Space/R-inert + J-engages test
  (REQ-0006.1, REQ-0006.2, REQ-0006.3).
- [x] DESIGN.md §10's entry and docs/LIMITS.md's "Jumping": the jump key
  is J or the Jump button — no Space/R.
- [x] docs/feedback-log.md: record the mutation-gate note — the changed
  hunk is DOM-bound key dispatch; the e2e test pins it and the vitest
  mutation runner does not execute e2e.
- [x] The flight view's in-game text names J as the jump key (issue #10's
  "any help text that lists Space/R"; review round 1 finding 1): the map
  aria-label ("Space to jump" → "J to jump"), the help panel line ("J or
  Space jump" → "J jumps"), the file header comment ("press J / Space" →
  "press J"), and Game.ts's FlightScreen key enumeration (drop 'r').
  (REQ-0006.1, REQ-0006.2. The strings are not test-pinned — the e2e
  suite pins the key behavior, not the text.)

## Tests

e2e `flight.spec.ts` — "Space and R are not jump keys; J still jumps"
(REQ-0006.1, REQ-0006.2, REQ-0006.3). The existing star-map jump test
("star map: plot a course on the map, then the jump autopilot flies it")
already pins J with a plotted course. No unit test is added: the key
dispatch is window/DOM-bound and the unit environment has no DOM — the
split FlightScreen.test.ts's header states (pure, headless-pinnable logic
only).

## Deviations

none new — this change closes the jump-key half of the DESIGN.md §10
entry: the command keys return to keys.txt's bindings (L / J / Shift+S;
the entry is updated in this change set). Two residuals are noted, not
deviations: (a) a focused `<button>` in the flight view still re-presses
on Space — native web behavior for a real button, which the reference has
no analogue for; issue #10 scopes the re-fire fix to the keep-alternates
option; (b) R stays inert although keys.txt:16 binds it — the reference's
command (select nearest hostile ship) is unmodeled.