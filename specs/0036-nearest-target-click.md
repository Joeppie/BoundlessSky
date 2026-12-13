# SPEC-0036 — A missed click targets the nearest ship or asteroid

Status: proposed — the owner's playtest report (2026-12-13, verbatim):
"Targeting astroids and ships is a bit hard, when I click just outside a commet
it doesn't get targeted. That is erachter annoying, can we make a missed clixk
target nearest?" The design calls are the owner's, confirmed in the same
session: the snap target is ships + asteroids, the snap reach is ~100 screen
pixels, and a click with nothing near it keeps the current selection. Status
flips at review per the template. Pin: agentic-stack@d384092 (docs/STACK.md's
recorded pin, 2026-12-11).

Parity rows: docs/PARITY.md line 20 (Flight movement + commands — the target
readout's distance and range state, the relation-coloured target ring,
SPEC-0027/SPEC-0035). The snap is an owner-requested deviation (Deviations
below); the nearest-pick semantics follow the reference's two nearest-target
commands.

Reference: endless-sky v0.11.4 (the pinned submodule):

- data/keys.txt:16 "Select nearest hostile ship" and :17 "Select nearest
  asteroid" (NEAREST_ASTEROID, 'v') — the reference's nearest-target
  commands, keyboard-bound. The reference has no click snap: a click selects
  the sprite under the cursor and nothing else.
- The port already carries both nearest-ship commands — FlightScreen.ts
  targetNearestShip (N, keys.txt:15) and targetEnemyShip — and asteroid
  selection via selectAsteroid (the click handler, ~line 3770). The snap
  reuses the click's own selection paths.

## Requirements

Each requirement is one sentence, EARS-style (WHEN ... THE SYSTEM SHALL ...),
with its own ID. Tasks, scenarios, tests and commits cite these IDs. IDs are
never reused; a withdrawn requirement keeps its ID with a withdrawn note; it
is never deleted.

- REQ-0036.1 WHEN a click misses every planet, ship and asteroid sprite AND a
  ship or asteroid lies within the snap reach of the click's world position
  THE SYSTEM SHALL select the nearest such object — ships and asteroids
  competing on distance (the owner: "can we make a missed clixk target
  nearest?").
- REQ-0036.2 THE SYSTEM SHALL measure the snap reach in screen pixels
  (~100 px, the owner's "just outside" call, confirmed 2026-12-13): the miss
  is what the owner sees, so the reach divides by the view zoom into world
  units and stays the same size on screen at every zoom.
- REQ-0036.3 WHEN a click misses and nothing lies within the snap reach THE
  SYSTEM SHALL leave the current selection unchanged — a miss never
  deselects (the owner's call, confirmed 2026-12-13).
- REQ-0036.4 WHEN the snap selects THE SYSTEM SHALL run that object's own
  click path unchanged: a ship sets the lock, plays the click sound and posts
  the "Targeted:" status message; an asteroid runs selectAsteroid.

## Scenarios

Each scenario is GIVEN-WHEN-THEN, cites a requirement ID and the test that
executes it. Human review time goes to this section, not the code.

- Scenario: a near miss targets the ship (REQ-0036.1, REQ-0036.4; test
  e2e/nearest-click.spec.ts)
  GIVEN a debug-spawned ship on screen
  WHEN the owner clicks ~80 px off its sprite — inside the reach, outside the
    sprite
  THEN the ship is targeted and the status cluster shows its name.
- Scenario: the nearest of the two kinds wins (REQ-0036.1; test
  src/ui/FlightScreen.test.ts)
  GIVEN a ship and an asteroid both within the reach, the ship nearer
  WHEN the nearest-targetable search runs
  THEN the ship is returned; with the distances swapped, the asteroid.
- Scenario: a miss beyond the reach changes nothing (REQ-0036.2, REQ-0036.3;
  test src/ui/FlightScreen.test.ts)
  GIVEN every candidate further than the reach from the click point
  WHEN the search runs
  THEN nothing is returned and the current selection stands.

## Tasks

- [ ] The pure nearest-targetable search and the screen→world click
  conversion in FlightScreen.ts (REQ-0036.1, REQ-0036.2).
- [ ] The snap path in handleClick, guarded off sprite and planet-label hits
  (REQ-0036.1, REQ-0036.3, REQ-0036.4).
- [ ] The debug screen-position hook for the e2e's click point (Game.ts
  wrapper included) and the tests (REQ-0036.1, REQ-0036.4).

## Tests

- src/ui/FlightScreen.test.ts — nearestTargetable: nearest wins across kinds,
  the reach bound, the empty result; the screen→world conversion (REQ-0036.1,
  REQ-0036.2, REQ-0036.3).
- e2e/nearest-click.spec.ts (tier: fast) — click near a debug-spawned ship,
  the cluster shows (REQ-0036.1, REQ-0036.4).

## Deviations

- The reference has no click snap — its clicks hit sprites only; the
  nearest-pick semantics ride its keyboard commands ("Select nearest hostile
  ship" keys.txt:16, "Select nearest asteroid" :17). The snap reach (~100
  screen px), the ships+asteroids scope and the keep-selection miss are the
  owner's design decisions, confirmed 2026-12-13 (this session).