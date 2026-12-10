# SPEC-0015 — Escape in flight opens the ships menu (paused), not the planet menu

Status: accepted — the owner's merge decision (PR #40, merged 2026-12-09)
flips it per the template; the flip rides this docs PR per the owner's
direction (2026-12-09). Origin: the owner's standing instruction ("check open
pull requests first, then address the highest-priority open issue") selected
issue #28 ("Escape in flight opens the planet menu of a planet that isn't
there — it should open our ships menu"); no open PR carried review feedback
needing rework, and #28 is the highest-priority open bug without an
in-flight PR.
Pin: agentic-stack@6eff31d (templates/spec.md verified identical to
specs/TEMPLATE.md at that commit).

Parity rows: none directly — the Esc destination is new behaviour with no
reference counterpart to copy (the reference binds Esc to its main menu,
keys.txt "Show main menu" = 27; the owner chose the ships menu instead,
issue #28: "we should instead go to our ships menu"); each REQ below
traces to the DESIGN.md §10 deviation entry this change adds. Context
row: docs/PARITY.md "Renderer" (the SVG flight view itself is a recorded
deviation) and the single-screen-replace row (§10: `Game.showScreen` is
the closest analogue to push-over; the star map overlay is the existing
precedent this change follows).

Reference: the reference has no planet menu in flight — the planet panel
opens only on landing — and its Esc is the main menu over whatever view
is showing (keys.txt "Show main menu" = 27; the port's flight view routed
Esc to the planet menu of `player.planetName`, which persists past
takeoff: the "planet menu that doesn't exist" the owner hit). What the
reference does supply, and this change reuses as a surface, is the info
panel: `source/ShipInfoPanel.cpp` + the "info panel" interface — the port
already renders it as `PlayerInfoScreen` (player stats + the fleet's ship
info), reachable planet-side only. The overlay-over-view shape follows the
reference's panel stack (the port's star map, MapPanel over the space
view, is the existing analogue — §10's single-screen-replace row).

## Requirements

Each requirement is one sentence, EARS-style (WHEN ... THE SYSTEM SHALL
...), with its own ID. Tasks, scenarios, tests and commits cite these
IDs. IDs are never reused; a withdrawn requirement keeps its ID with a
withdrawn note; it is never deleted.

- REQ-0015.1 WHEN the Escape key is pressed in the flight view and no
  overlay is open, THE SYSTEM SHALL open the ships/fleet menu (the
  PlayerInfoScreen surface) as an overlay over the flight view, and SHALL
  NOT open the planet menu, change the resume scene, or drop the
  in-flight offer state.
- REQ-0015.2 WHILE the ships-menu overlay is open, THE SYSTEM SHALL NOT
  step the flight simulation (the game is paused — the owner: "pressing
  escape pauses the game, and while that is not incorrect"), and the
  resume after closing SHALL take no catch-up steps.
- REQ-0015.3 WHEN the overlay is closed (Done or Escape), THE SYSTEM
  SHALL return to the same flight-view instance with the flight state
  intact (ship position, velocity, traffic, hyperspace phase) — the
  flight view is not rebuilt.
- REQ-0015.4 WHILE the ships-menu overlay is open, THE SYSTEM SHALL route
  the keyboard to the overlay: Escape closes it, and the flight keys do
  not reach the ship underneath.
- REQ-0015.5 WHEN the on-screen Esc button is pressed, THE SYSTEM SHALL
  do what the Escape key does — the button mirrors the key, like the
  Land (L), Jump (J) and Map (M) buttons.
- REQ-0015.6 THE SYSTEM SHALL keep the in-flight ships menu honest about
  the flight context: no planet services (the PlayerInfoScreen surface
  carries none), and the fleet-cargo door is not offered in flight —
  viewing only; the planet-side info panel keeps its cargo entry.

## Scenarios

Each scenario is GIVEN-WHEN-THEN, cites a requirement ID and the test
that executes it. Human review time goes to this section, not the code.

- Scenario: Escape opens the ships menu, paused (REQ-0015.1, REQ-0015.2;
  test e2e/flight.spec.ts)
  GIVEN the ship is in flight and coasting
  WHEN the player presses Escape
  THEN the ships menu appears over the flight view (the flight screen
  stays mounted; no planet menu appears), and the ship's position and
  speed hold while the menu is open — the coast that would move the ship
  is paused.

- Scenario: closing returns to the same flight, state intact
  (REQ-0015.3, REQ-0015.4; test e2e/flight.spec.ts)
  GIVEN the ships menu is open over the flight view
  WHEN the player closes it with Escape
  THEN the overlay takes the keyboard (Escape closes it rather than
  reaching the ship), the same flight view resumes at the paused speed
  with no catch-up burst, the coast resumes (the ship moves again), and
  the controls respond.

- Scenario: the on-screen Esc button mirrors the key (REQ-0015.5,
  REQ-0015.6; test e2e/flight.spec.ts)
  GIVEN the ship is in flight
  WHEN the player clicks the on-screen Esc button
  THEN the ships menu opens as it does on the Escape key, with the Done
  button alone in the footer (no cargo door in flight), and Done closes
  it back to the flight.

## Tasks

- [ ] FlightScreen: the Escape key and the on-screen Esc button open the
  ships-menu overlay; the `onAbort` → planet-menu path is removed
  (REQ-0015.1, REQ-0015.5).
- [ ] FlightScreen: the flight loop pauses while the overlay is open, and
  the clock stays aligned so the resume takes no catch-up steps
  (REQ-0015.2).
- [ ] FlightScreen: the keyboard routes to the overlay while it is open
  (map/timer-overlay pattern); closing unmounts it and returns to the
  same instance (REQ-0015.3, REQ-0015.4).
- [ ] Game: inject `loadCatalog` into the flight view (the memoized
  outfit-catalog loader the planet-side info panel uses); the resume
  scene and the in-flight offer state are untouched by the overlay
  (REQ-0015.1).
- [ ] DESIGN.md §10 deviation line; LIMITS.md note for the viewing-only
  in-flight scope (REQ-0015.6).
- [ ] e2e journey: the three scenarios above (REQ-0015.1–.5).

## Tests

- e2e/flight.spec.ts — the three scenarios (REQ-0015.1–.5): the
  behaviour is DOM-bound (the unit environment has no DOM — the header
  of FlightScreen.test.ts states the split), so the e2e pins it, as the
  flight view's other journeys do. The pause is pinned observably: the
  coasting ship's transform and speed hold while the menu is open, and
  the resume moves the ship again without a burst.
- Unit: none — the change adds no pure helper; the overlay, the pause
  gate and the key routing are DOM-bound. The mutation gate's
  added-lines evidence rides in the PR (the record shape #38 set: meta
  information lives in the PR, not in repo files).

## Deviations

- DESIGN.md §10 line: Escape in flight — and the on-screen Esc button —
  opens the paused ships/fleet menu (the PlayerInfoScreen surface) over
  the flight view; the reference's main-menu binding (keys.txt "Show
  main menu" = 27) is not adopted, and the planet menu is no longer the
  flight's Esc destination. Why: the owner's choice (issue #28,
  2026-12-08: "we should instead go to our ships menu"); the paused
  overlay keeps the flight state intact and drops no in-flight state.
  Who confirmed: the owner (issue #28), when 2026-12-08 — the
  destination. The implementation choices below are the issue's open
  decisions, taken conservatively and flagged for the owner at review
  (lane C — the owner reads the spec diff):
  1. The surface: the existing PlayerInfoScreen (the issue: "The closest
     existing surface is PlayerInfoScreen"), not a dedicated Ships
     screen — a dedicated screen is a larger build; the choice is
     reversible at review.
  2. The scope: flight view only — the planet-side surfaces keep their
     own Escape handling (the issue's decision 2, phrased as settled).
  3. In-flight scope: viewing only — no cargo door in the flight
     overlay (the footer carries Done alone; the planet-side info panel
     keeps its cargo entry), and no in-flight configuration. The
     warp-interlude issue #30 wants the same surface for in-flight
     configuration; this overlay is the surface it can extend.
- Related-issue check (the #14 rule): #30 (the warp interlude — wants
  this surface for in-flight configuration) and #25 (the binding
  parity pass — its Esc decision is answered by this change's
  owner-confirmed destination; #25 is blocked on the owner's binding
  decisions) are the closely related issues. Neither clusters favorably:
  different nature of change (feature / blocked parity pass vs. this
  bug fix); #27's key-customization (PR #34) merged 2026-12-09 — a
  separate change in the key area. Separate PR; the coordination notes
  ride in the PR body.
