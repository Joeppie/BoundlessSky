# SPEC-0033 — Warp elongation tuning: far more stretch, the transition profile, the charge earlier

Status: proposed — the owner reviewed the shipped warp effect (issue #73 /
SPEC-0031, PR #74 merged 2026-12-11) and gave tuning feedback, verbatim
(2026-12-11): "Looks good, but other ships that warp, should elongate *FAR*
more, and the arp charging sound should be a bit earlier, like loading the
warp, that also goes for players. The elongation is most pronounced when
exiting and entering normal space, and less so when in warp." ("arp" is a
typo for "warp": no sound named arp exists in the catalog; the departure
charge is 'hyperdrive' for the flagship and 'hyperdrive out' for traffic
ships.) The owner confirmed the profile sentence is the TARGET SHAPE, not a
description of current behavior: the elongation is most pronounced when the
ship exits normal space (the departure ramp) and when it enters normal space
(the arrival deceleration), and toned down while it is fully in warp (the
interlude). This spec also answers the tuning question SPEC-0031 left open
("the owner's tuning question (how far it reads as 'warp', not as a sprite
bug) stays open on the issue"). The status flips at review per the template.
Pin: agentic-stack@d384092 (templates/spec.md verified identical to
specs/TEMPLATE.md at that commit).

Parity rows: docs/PARITY.md "Warp visuals + sound" — the row SPEC-0010,
SPEC-0026 and SPEC-0031 deviate on. This spec extends the same row twice:
the sprite distortion's magnitudes and journey profile, and the departure
charge's timing. The row's "departure sound verbatim" claim narrows: the
charge no longer sounds at the ramp's start (the reference's moment) but
where the ship begins loading for the jump.

Reference: the reference's departure sounds play at the moment the ship
begins entering hyperspace — the flagship's at Engine.cpp:1801-1820 ("If the
flagship just began jumping": `wasHyperspacing` false, `IsEnteringHyperspace`
true), the traffic ships' at Engine.cpp:1959-1994 ("Did this ship just begin
hyperspacing?"). The port plays them at the same moments today (beginJump;
the 'warp-out' visual at the ramp's start, Traffic.ts). The reference never
transforms the ship sprite on jump entry or exit (issue #5 / SPEC-0010,
extended to every ship by SPEC-0031): the magnitudes and the profile below
are beyond the reference by request. The reference has no interlude (SPEC-0026
is the port's): the eased elongation inside it has no reference counterpart.
The charge files: sounds/hyperdrive.wav (4.68 s), sounds/hyperdrive out.wav
(1.7 s).

## Requirements

Each requirement is one sentence, EARS-style, with its own ID. Tasks,
scenarios, tests and commits cite these IDs. IDs are never reused.

- REQ-0033.1 WHEN any ship — the flagship or a traffic ship — is in a
  hyperspace phase, THE SYSTEM SHALL draw its stretch, squeeze, shear and
  fade at retuned magnitudes, well past SPEC-0031's shipped peak (the owner:
  "other ships that warp, should elongate *FAR* more"): the along-travel peak
  scale rises from 1.6 to 2.6, with the squeeze, the shear and the fade
  scaled to match; every magnitude stays a named constant the unit tests
  pin, so the owner's by-eye retune is a one-liner.
- REQ-0033.2 THE SYSTEM SHALL shape the elongation over the journey as the
  owner's target shape (confirmed 2026-12-11): most pronounced when the ship
  exits normal space — the departure ramp rises from identity to the full
  peak — and when it enters normal space — the arrival deceleration starts at
  the full peak and relaxes to identity — and less so while the ship is fully
  in warp: the interlude's elongation eases from the full peak down to
  WARP_INTERLUDE_LEVEL of it over WARP_INTERLUDE_EASE_STEPS, then holds.
- REQ-0033.3 WHILE a traffic ship runs its jump-out ramp or its exit
  deceleration (traffic ships run no interlude: the ramp's end ends the
  ship), THE SYSTEM SHALL draw the same full-peak envelope at both
  transitions — no interlude level applies to them.
- REQ-0033.4 WHEN a traffic ship begins loading for a jump — the first step
  it runs the prepare-for-hyperspace maneuvers for its target system — THE
  SYSTEM SHALL post the departure charge at the ship's position, once per
  target, and the view SHALL sound 'hyperdrive out' there; the ramp-start
  'warp-out' cue keeps its flash and plays no sound; a ship ready the moment
  its target is chosen (no maneuver ran) posts the charge together with the
  warp-out at the jump moment, so no jump is silent.
- REQ-0033.5 WHEN the flagship's jump autopilot runs its first step for the
  engagement — a maneuver step when the ship is not ready to jump, the jump
  step when it was ready on engagement and no maneuver ran — THE SYSTEM
  SHALL sound the departure charge ('hyperdrive') once per engagement; a
  ship that already charged for the engagement sounds nowhere.
- REQ-0033.6 WHILE the tuned effect runs on any ship, THE SYSTEM SHALL keep
  REQ-0031.7's frame budget: the profile is arithmetic on the ship group's
  existing per-frame transform write, the charge cues are one audio node per
  jump — no new per-frame DOM, transform- and filter-only writes.

## Scenarios

Each scenario is GIVEN-WHEN-THEN, cites a requirement ID and the test that
executes it.

- Scenario: the retuned peak magnitudes (REQ-0033.1; test
  src/ui/FlightScreen.test.ts — the constant pins updated from SPEC-0031's
  conservative defaults, the identity-at-0 and peak-at-1 reads, the monotone
  ramp)
  GIVEN the warp constants as tuned on this branch
  WHEN warpStretch reads its edges and its ramp
  THEN the percentage 0 is identity, the percentage 1 is the retuned peak
  (along 2.6, across 0.62, shear 10°, opacity 0.68), and the terms move
  monotonically between.
- Scenario: the interlude eases down and holds (REQ-0033.2; test
  src/ui/FlightScreen.test.ts — warpInterludeStretch)
  GIVEN the flagship's entry ramp has completed (the full peak)
  WHEN the interlude opens and steps
  THEN the interlude's elongation at elapsed 0 equals the peak (continuous
  with the ramp's end), eases monotonically down to WARP_INTERLUDE_LEVEL of
  the peak over WARP_INTERLUDE_EASE_STEPS, and holds there past the ease;
  the hold is below the peak and above identity ("less so when in warp").
- Scenario: the arrival relaxes from the peak (REQ-0033.2; test
  src/ui/FlightScreen.test.ts — the exit arm reads warpStretch with the
  percentage counting down)
  GIVEN the arrival view opens in the exit phase (percentage 1)
  WHEN the deceleration runs
  THEN the elongation starts at the full peak and relaxes to identity with
  the percentage — the same ramp the departure arm reads, run backwards.
- Scenario: traffic reads the full peak at both transitions (REQ-0033.3;
  test src/ui/FlightScreen.test.ts — the traffic percentage drives
  warpStretch, the full-peak function)
  GIVEN a traffic ship on its jump-out ramp or its exit deceleration
  WHEN its transform reads the warp terms
  THEN it reads warpStretch at its warp percentage: the full peak at the
  ramp's end and at the deceleration's start, identity at both ends.
- Scenario: the traffic charge sounds where the loading begins (REQ-0033.4;
  test src/game/Traffic.test.ts)
  GIVEN a traffic ship that chose a linked system and is not ready to jump
  WHEN the step traffic runs the prepare maneuvers
  THEN a 'warp-charge' visual posts at the ship once for the target (the
  first maneuver step); the ramp-start 'warp-out' visual posts where the
  entry begins, flash only; a ship already ready at its target choice posts
  the charge and the warp-out together at the jump moment.
- Scenario: the flagship charge sounds once per engagement (REQ-0033.5; test
  src/ui/FlightScreen.test.ts — jumpChargeCue pins the placement)
  GIVEN the jump autopilot engaged on a system
  WHEN its first step runs
  THEN an uncharged engagement sounds ('maneuver' when the ship must
  maneuver, 'jump' when it was ready on engagement); a charged engagement
  sounds nowhere.
- Scenario: the frame budget stands (REQ-0033.6; structural — the diff adds
  no per-frame DOM: the profile is arithmetic on the existing transform
  write and the charge cues are one audio node per jump; the existing jump
  e2e's presence assertions — the shear, the two-argument scale, the sub-1
  opacity, the warp class, the chromatic filter — still pass unchanged).

## Tasks

- [ ] The spec (this file). (REQ-0033.1–.6)
- [ ] The retuned magnitudes: the four constants, the comment blocks that
  record SPEC-0031's open tuning question as answered, the unit pins.
  (REQ-0033.1)
- [ ] The journey profile: WARP_INTERLUDE_LEVEL, WARP_INTERLUDE_EASE_STEPS,
  warpInterludeStretch; the flagship's transform reads it through the
  interlude phase; the traffic ships keep the full-peak read.
  (REQ-0033.2, REQ-0033.3)
- [ ] The traffic charge: the 'warp-charge' visual kind, the per-target latch
  in the jump branch, the view's cue routing (the charge sounds, the
  warp-out flash-only). (REQ-0033.4)
- [ ] The flagship charge: the per-engagement latch, the cue at the first
  step of the engagement, the ready-on-engagement fallback, beginJump's
  sound removed. (REQ-0033.5)
- [ ] Unit tests: the retuned pins, the interlude ease, the charge timing
  (Traffic.test.ts + jumpChargeCue). (REQ-0033.1–.5)
- [ ] Docs: docs/PARITY.md "Warp visuals + sound" row, docs/DESIGN.md §10's
  warp rows.

## Tests

src/ui/FlightScreen.test.ts — the retuned constant pins (REQ-0033.1),
warpInterludeStretch's ease and hold (REQ-0033.2), the traffic full-peak
read (REQ-0033.3) and jumpChargeCue's placement (REQ-0033.5).
src/game/Traffic.test.ts — the departure test's visuals updated for the
charge (the charge at the loading's start, the warp-out at the entry's
start), the charge-once-per-target count, the ready-at-target-choice pair
(REQ-0033.4). e2e/flight.spec.ts — unchanged: the jump test's assertions
are presence reads (shear, scale, opacity, class, filter), not magnitudes,
and the interlude test asserts the overlay, not the ship's terms; both
stand (REQ-0033.6). The sound timing itself is not observable in e2e (no
audio assertions exist in the suite): the traffic side rides the sim test
above, the flagship side the jumpChargeCue pin; the by-eye confirmation is
the owner's on the dev server.

## Deviations

- The charge timing (REQ-0033.4, REQ-0033.5): the reference sounds the
  departure charge at the ramp's start (Engine.cpp:1801-1820, :1959-1994);
  the owner wants it "a bit earlier, like loading the warp, that also goes
  for players" (2026-12-11, verbatim above). This spec reads "like loading
  the warp" as the start of the prepare-for-hyperspace maneuver: traffic at
  the first maneuver step for the target, the flagship at the first step of
  the engagement, each sounding once; the ready-on-engagement fallback
  keeps every jump audible. A deliberate deviation, owner-requested; the
  exact moment (the first maneuver step versus the engagement click) is the
  owner's to confirm by ear on the dev server. A known artifact: cancelling
  the jump mid-maneuver leaves the charge running to its end (the audio
  layer has no stop — the reference's sounds run out likewise).
- The magnitudes and the profile (REQ-0033.1–.3): beyond the reference — the
  reference never transforms the ship sprite (SPEC-0010, extended to every
  ship by SPEC-0031). The tuning question SPEC-0031 left open is answered by
  the owner's 2026-12-11 feedback; the exact magnitudes are the owner's
  by-eye tuning on the dev server — every magnitude is a named constant, so
  a retune is a one-liner and the unit pin follows it. The interlude ease
  has no reference counterpart (the reference has no interlude — SPEC-0026
  is the port's). Who confirmed: the owner, 2026-12-11 (the verbatim
  feedback and the target-shape confirmation recorded in the header). When:
  at review (lane C: FlightScreen.ts matches the critical-path flight
  pattern).