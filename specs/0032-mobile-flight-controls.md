# SPEC-0032 — Mobile flight controls: a thrust button, a land button, pinch zoom and a landscape bar that leaves the map the screen

Status: proposed — the owner's report (2026-12-11, this session): "Mobile;
I need a way to zoom, landscape the bottom var reserves tool much of screen.
No land button. We must have a button to thrust." The four asks read as one
direction: on a phone the flight view's controls must live under the thumb
(thrust, land, zoom), and the bottom bar must stop eating the landscape
screen. The status flips at review per the template. Pin:
agentic-stack@6eff31d (templates/spec.md verified identical to
specs/TEMPLATE.md at that commit; SPEC-0025 and SPEC-0031 record the same
pin).

Parity rows: docs/PARITY.md has no row for the touch control scheme — the
flight touch controls are port chrome (SPEC-0027 introduced them for issue
#61, SPEC-0025 for the bar), so every REQ below traces to the owner's report
or to a port contract the change amends, listed under Deviations. The
reference has no touch controls at all (it is a desktop game); the two-finger
thrust gesture and the bar itself are already-recorded port chrome.

Reference: the port's own touch contracts — src/ui/TouchControls.ts (the
hold-to-fire button's pointer idiom: pointerdown starts, pointerup/pointercancel
ends, pointer capture keeps the release arriving when the thumb slides off),
src/ui/FlightScreen.ts's pointer gestures (one-finger hold turns, a second
finger adds thrust — the owner's two-finger gesture, e2e/mobile.spec.ts) and
commandInput's manual-cancel rule (any manual maneuver input cancels the
autopilot, the reference's ShouldCancelAutopilot, AI.cpp:64-77). The zoom
ladder is the reference's (Preferences zoomIndex, ZOOM_LEVELS in
FlightScreen.ts). The corner HUD's fixed top-right anchor is SPEC-0024's
(interfaces.txt "hud" :1198) — REQ-0032.4 keeps the touch controls out of it.

## Requirements

Each requirement is one sentence, EARS-style (WHEN ... THE SYSTEM SHALL
...), with its own ID. Tasks, scenarios, tests and commits cite these IDs.
IDs are never reused; a withdrawn requirement keeps its ID with a withdrawn
note; it is never deleted.

- REQ-0032.1 WHILE the touch controls show THE SYSTEM SHALL carry a Thrust
  button beside the Fire button that thrusts along the ship's facing while
  held and releases to coast — the touch path to the FORWARD thrust command,
  riding the Fire button's hold idiom (press starts, release ends, capture
  keeps the release arriving) — and its hold counts as a manual maneuver
  input, cancelling the autopilot on the reference's rule (the same read
  commandInput already makes for the thrust key and the two-finger gesture).
- REQ-0032.2 WHILE the touch controls show THE SYSTEM SHALL carry a Land
  button in the touch action row that routes through the same engageLand the
  L key and the bar's Land button command: actionable with nothing targeted
  (the nearest landable planet, the bare-L rule), with the landing autopilot
  flying to it; disabled only while a landing or a jump is already running.
- REQ-0032.3 WHEN two pointers are down on the map and their separation
  changes past the pinch threshold THE SYSTEM SHALL step the zoom ladder
  toward the finger-distance ratio, suppressing turn and the two-finger
  thrust for the pinch's duration; a pair held without moving past the
  threshold keeps the two-finger thrust gesture unchanged.
- REQ-0032.4 WHILE the touch controls show THE SYSTEM SHALL lay them out so
  no control overlaps the corner HUD in a landscape phone viewport: the
  action row (Thrust, Land, Approach, Board) rides above the targeting row
  on the left, the Fire button alone on the bottom right — the right column
  above Fire stays clear of the corner HUD's fixed top-right block.
- REQ-0032.5 WHEN the flight view renders on a short viewport (max-height
  ≤ 480 px, the landscape phone) THE SYSTEM SHALL compress the bottom bar —
  tighter group padding, smaller type, the keycaps and the max-speed box
  omitted — so the bar stays one unwrapped row wherever the groups fit and
  otherwise wraps only at group boundaries (REQ-0025.1 stands); every
  control keeps its click target and disabled states (REQ-0025.2 stands),
  and the map row (the grid's 1fr) takes every pixel the bar gives back.
  This amends REQ-0025.2's keycap clause and REQ-0025.1's ship-group content
  list for the short-viewport class only: the keycaps and the max-speed
  readout are omitted there, no control loses its function.
- REQ-0032.6 WHILE the touch controls show THE SYSTEM SHALL name them in the
  help panel's touch line: the held Thrust button, the Land button, pinch
  zoom and the two-finger thrust gesture, beside the Fire button, the
  targeting row and the header Map button.

## Scenarios

Each scenario is GIVEN-WHEN-THEN, cites a requirement ID and the test that
executes it. Human review time goes to this section, not the code.

- Scenario: the thrust button climbs and coasts (REQ-0032.1; test
  e2e/mobile.spec.ts — new test in the phone file)
  GIVEN a pilot coasting in-system with touch controls forced
  WHEN the Thrust button is held
  THEN the speed climbs past the coast figure, and on release the speed
  holds (coasting, no drag) — the same poll shape as the two-finger gesture
  test beside it.
- Scenario: the land button engages the landing autopilot (REQ-0032.2; test
  e2e/mobile.spec.ts)
  GIVEN a pilot in-system with touch controls forced and a landable planet
  in the system
  WHEN the Land button is tapped (re-tapped while the takeoff grace holds)
  THEN the navigation line reads "Landing on:" once the grace lifts — the
  touch path reaches the same autopilot the L key commands.
- Scenario: pinch zooms, a held pair still thrusts (REQ-0032.3; test
  e2e/mobile.spec.ts — the gesture test beside it stays unchanged)
  GIVEN two fingers on the map at a known separation
  WHEN they spread or converge past the pinch threshold
  THEN the zoom readout steps off 100% in the finger-distance direction;
  and the existing held-pair thrust test passes unchanged beside it.
- Scenario: landscape leaves the corner HUD clear (REQ-0032.4; test
  e2e/mobile.spec.ts)
  GIVEN a phone-landscape viewport (844×390) with touch controls forced
  WHEN the control boxes and the corner HUD's box are measured
  THEN no touch control's box intersects the corner HUD's box, and every
  control's box stays above the bar's top edge (the existing geometry
  contract, extended to the new buttons).
- Scenario: the landscape bar leaves the map the screen (REQ-0032.5; test
  e2e/mobile.spec.ts)
  GIVEN the phone-landscape viewport
  WHEN the bar's box is measured
  THEN it occupies one unwrapped row at or below the compressed figure
  (the map row takes the remainder), and at a width where the groups do not
  fit the wrap happens only at group boundaries.
- Scenario: the help line names the new controls (REQ-0032.6; test
  src/ui/FlightScreen.test.ts — the module-level flightHelpGroups pin)
  GIVEN the help groups as built
  WHEN the touch line is read
  THEN it names the held Thrust button, the Land button and pinch zoom.

## Tasks

- [ ] SPEC-0032 written and committed ahead of the behavior (this file).
- [ ] TouchControls: the Thrust hold button and the Land button, the action
  row (Thrust, Land, Approach, Board) above the targeting row, the land
  button's enabled/title sync (REQ-0032.1, .2, .4).
- [ ] FlightScreen: the thrust hold folded into commandInput's axes and its
  manual-cancel read; the Land button routed through engageLand with the
  sync; the pinch gesture on the steer pointers (threshold, suppression,
  ladder step); the blur path clearing the held thrust; the help touch line
  (REQ-0032.1, .2, .3, .6).
- [ ] style.css: the new buttons' idiom, the action row, and the short-
  viewport bar compression (REQ-0032.4, .5).
- [ ] Tests: TouchControls.test.ts (the options vocabulary), FlightScreen
  .test.ts (the help line), e2e/mobile.spec.ts (the four scenarios above;
  the two-finger gesture test unchanged beside them).
- [ ] Gates: npm run typecheck, npx vitest run, npm run conformance (fast
  before review; full before merge), the e2e fast tier and the touched
  journeys.
- [ ] Visual read: the flight view at 844×390 and 390×844 with touch
  controls forced — the bar's row figure, the action row clear of the
  corner HUD and the minimap, the new buttons legible.

## Tests

- src/ui/TouchControls.test.ts — the options vocabulary carries the thrust
  and land callbacks (REQ-0032.1, .2); the lock-ring pin stands.
- src/ui/FlightScreen.test.ts — the touch help line names the new controls
  (REQ-0032.6).
- e2e/mobile.spec.ts — the four scenarios above (REQ-0032.1-.5); the
  existing hold-to-fire/targeting/Map test and the two-finger gesture test
  run unchanged beside them (REQ-0025.2's contracts).

## Deviations

- The touch control scheme and the bottom bar are port chrome (SPEC-0027,
  SPEC-0025's deviation 1): the reference has no touch controls and no
  flight bottom bar. What this spec adds to that chrome — the thrust and
  land buttons, the action row, pinch zoom, the landscape compression — is
  the port's own, directed by the owner's report (2026-12-11: "Mobile; I
  need a way to zoom, landscape the bottom var reserves tool much of screen.
  No land button. We must have a button to thrust."). Who confirmed: the
  owner — the report above; the review records the visual read.
- The pinch gesture coexists with the owner's two-finger thrust gesture by
  movement: a pair that moves past the threshold pinches (zooms), a pair
  held still thrusts. The threshold and the suppression are this spec's;
  the gesture itself is the owner's ("perhaps a two finger press thrusts",
  FlightScreen's pointer-gesture header) and its e2e test runs unchanged.
- The landscape compression omits the keycaps and the max-speed box
  (REQ-0032.5 amends REQ-0025.1/.2 for the short-viewport class): the
  owner's complaint is the bar's screen share, and the width those two
  pieces cost is the difference between one row and two on a landscape
  phone. No control loses its function; the desktop figures stand.