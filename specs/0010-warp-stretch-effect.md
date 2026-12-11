# SPEC-0010 — Warp in/out: the flagship's sprite skews and stretches in the hyperspace phases

Status: proposed — the owner's standing instruction of 2026-12-08 ("check
the open pull requests, then address the highest-priority open issue")
selected issue #5 ("Warp in/out: give ships a skew/stretch warp effect
instead of the generic presentation") — the only open issue with no pull
request in flight. This spec is that change set. The status flips at
review per the template.
Pin: agentic-stack@6eff31d (templates/spec.md verified identical to
specs/TEMPLATE.md at that commit).

Parity rows: docs/PARITY.md "Warp visuals + sound" (the row this change
deviates on) — the reference has no ship-sprite warp effect on jump entry
or exit (issue #5), so each REQ below traces to the DESIGN.md §10
deviation entry this change adds, not to a parity row. Context row:
docs/PARITY.md "Renderer" (the SVG flight view itself is a recorded
deviation).

Reference: the reference's hyperspace presentation is the starfield's
motion blur (Engine.cpp:1161-1176, shader/StarField.cpp:186-231 — already
ported as the streak layer, FlightScreen.ts), the jump-drive sparks of
jump-drive ships (Ship.cpp:5268-5282), and an optional one-shot white
arrival flash behind a preference that defaults off (not modeled —
docs/LIMITS.md, "Hyperspace sequence"). The reference never transforms
the ship sprite on jump entry or exit (issue #5). What the reference
supplies and this change reuses is the hyperspace percentage
(GetHyperspacePercentage, Engine.cpp:1667) — ported as
FlightScreen.hyperspacePct, which already drives the streaks. Our side of
the gap: FlightScreen.refreshShipTransform writes the flagship group's
per-frame transform; the ship sprite faces local −y (facingUnit(0) =
(0, −1), FlightSim.ts's unit cache), so a stretch along the direction of
travel is a scale along the group's local y after the heading rotate.
The effects layer (src/render/EffectsLayer.ts) is a WebGL canvas for
beams, bolts and flashes — it draws its own quads and cannot transform
an SVG sprite, so the transform rides the SVG layer (the issue's layer
question stays open with the owner).

## Requirements

- REQ-0010.1 WHEN the flagship is in hyperspace (the entry or the exit
  phase), THE SYSTEM SHALL draw the flagship's sprite stretched along its
  direction of travel — scaled along the heading with a slight squeeze
  across and a slight shear — the magnitudes ramping with the hyperspace
  percentage: identity at the phase's edges (count 0), peak at count =
  HYPERSPACE_ENTRY_STEPS.
- REQ-0010.2 WHILE the flagship is in hyperspace, THE SYSTEM SHALL fade
  the flagship slightly and draw a glow around it, both driven by the
  same hyperspace percentage that drives the streaks.
- REQ-0010.3 WHEN the exit deceleration completes (the hyperspace state
  clears), THE SYSTEM SHALL restore the flagship's sprite to its normal
  transform, opacity and no glow; WHEN an arriving view opens in the exit
  phase, THE SYSTEM SHALL draw the effect from its first frame and relax
  it as the percentage counts down.
- REQ-0010.4 WHILE the effect runs, THE SYSTEM SHALL add no per-frame
  work beyond the ship group's existing per-frame transform write plus
  one opacity write and one class toggle per phase boundary — no new DOM
  per frame, no per-frame layout (transform-only, inside the frame
  budget).
- REQ-0010.5 THE SYSTEM SHALL apply the effect to the flagship only —
  traffic ships entering or leaving warp are unchanged (the reference
  shows nothing for them either; the issue's NPC question stays open).

## Scenarios

- Scenario: the distortion math (REQ-0010.1, REQ-0010.2; test
  src/ui/FlightScreen.test.ts "the flagship's warp distortion")
  GIVEN the hyperspace percentage runs 0 → 1 on entry and 1 → 0 on exit
  WHEN the distortion is read for a percentage
  THEN it is identity at 0 and the peak constants at 1, clamped outside
  [0, 1], and each magnitude moves monotonically with the percentage.
- Scenario: the jump draws the distortion and releases it (REQ-0010.1,
  REQ-0010.2, REQ-0010.3; test e2e/flight.spec.ts "star map: plot a
  course on the map, then the jump autopilot flies it")
  GIVEN the jump autopilot engages and the ship enters hyperspace
  WHEN a hyperspace frame draws
  THEN the flagship group carries the warp shear and scale terms on its
  transform, an opacity below 1 and the glow class; WHEN the arrival
  view's exit deceleration completes THEN the transform is back to
  translate + rotate, without the warp terms, the opacity is off and the
  glow class is gone.

## Tasks

- [x] `warpStretch` + the distortion constants (REQ-0010.1, REQ-0010.2)
- [x] The ship group's transform, opacity and glow class in
  `refreshShipTransform`, change-detected (REQ-0010.1 – REQ-0010.4)
- [x] The glow's CSS (REQ-0010.2)
- [x] Unit tests for the distortion math (REQ-0010.1, REQ-0010.2)
- [x] e2e: the jump test asserts the distortion (shear, scale, fade,
  glow) during the jump and its release after the exit
  (REQ-0010.1 – REQ-0010.3)
- [x] DESIGN.md §10 deviation row + the LIMITS.md cross-note
- [ ] Frame-budget numbers after the change (REQ-0010.4) — open, as in
  SPEC-0009: the swarm harness measures the steady state, and the effect
  only runs during the hyperspace phases. What it adds per frame while a
  phase runs is one transform string, one opacity attribute and one class
  toggle at each phase boundary on the ship group; a phase-window number
  needs a journey the harness does not have yet.

## Tests

src/ui/FlightScreen.test.ts (the distortion math, REQ-0010.1 and
REQ-0010.2); e2e/flight.spec.ts (the distortion's four components during
the jump and their release after the exit, REQ-0010.1 – REQ-0010.3 —
the existing jump test extended, the effect rides the same flow);
docs/PERF.md (the frame budget, REQ-0010.4 — the harness measures the
steady state and cannot see the hyperspace phases; the per-frame cost
while a phase runs is structural and recorded in the task list).

## Deviations

DESIGN.md §10 entry added by this change: the flagship's sprite skews and
stretches along its heading during the hyperspace entry/exit phases — a
stretch with a slight squeeze across, shear and fade, plus a glow —
driven by the hyperspace percentage the streaks use. The reference has
no ship-sprite warp effect on jump entry or exit (issue #5): its
presentation is the starfield streaks, the jump-drive sparks and an
optional default-off arrival flash. Why: the owner asked for a
Star-Trek-style warp look on the ship itself; the effect is beyond the
reference by request. Who confirmed: pending — the owner confirms at
review (lane C: FlightScreen.ts matches the critical-path flight pattern;
the issue's open questions — the skew's strength and duration, whether to
model the arrival-flash preference, the SVG layer versus the effects
layer, and whether NPC ships get the effect — stay with the owner; this
change takes the issue's own conservative defaults: the magnitudes are
named constants, the effect rides the SVG layer because the effects layer
cannot transform an SVG sprite, and the flagship is the only ship that
gets it). When: at review.

Resolved 2026-12-10 (issue #73, the owner's card answer in the timer's run
notebook): the open questions are answered — ALL ships get the effect (not
only the flagship, settling the NPC-ship question), the starfield streaking
is part of the effect and already exists (integrate, do not duplicate), the
TNG-style one-shot arrival flash is modeled, there is no pop-ring, and a
shader-based implementation is permissive. SPEC-0031
(specs/0031-warp-chromatic-shift.md) carries the extension: the stretch and
the fade/glow of this spec reach every ship, a chromatic shift joins them,
and the arrival flash is modeled. This spec's flagship change (the stretch,
the fade, the glow, the SVG-layer choice) stands as built; SPEC-0031 extends
it.