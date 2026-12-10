# SPEC-0022 — the Stop order always completes (the reference's idle-gate freeze)

Status: accepted — issue #43 ("flight view: the Stop order can hang — status
stuck at 'stopping…'", owner, 2026-12-09) dispatched the investigation; this
spec is the behaviour change it lands. The owner's decisions (2026-12-09)
flip it per the template: keep the fix (the recorded deviation answers the
spec's parity question — the defect is the reference's own, verified against
upstream master and unchanged, so the issue's premise "the reference's Stop
always completes" does not hold, and completing the stop here deviates from
the reference in exactly the states where the reference freezes); the
review's escalate-to-owner verdict (PR #54, 2026-12-09T22:19:48Z) settled on
flip + merge; the mutation gate ran on the change set as the owner directed
(added-lines 92.59%, 25/27 killed, the two survivors recorded equivalent —
docs/feedback-log.md).
Pin: agentic-stack@6eff31d (templates/spec.md verified identical to
specs/TEMPLATE.md at that commit).

Parity rows: docs/PARITY.md "Flight movement + commands" (the `AI.cpp`
autopilot row — the reference's Stop order, ported as `stopCommand`). This
spec's deviation entry rides on that row: the row's "faithful chain" claim
holds everywhere except the idle-gate disagreement states this change fixes.

Reference: `AI.cpp` `Stop` (:2679-2743 — the turn-around-and-thrust /
reverse-thrust maneuver, the `limit` facing gate, the VELOCITY_ZERO done
threshold), `TurnToward` (:2572-2601 — the fractional turn and the `close`
window at precision 0.9999), `TurnBackward` (:2562-2565), the flagship's
STOP autopilot branch (:5071-5075 — Stop runs until it returns done),
`UpdateKeys` (:552-580) and `Engine.cpp` :2237-2250 (shift+BACK translates
to Command::STOP); the STOP fudge in `Ship.cpp` `DoMovement` (:5626-5638 —
the full-stop "cheat" that cancels the facing-parallel velocity when the
ship moves slow enough to stop this frame). Upstream master's `Stop`,
`TurnToward` and the autopilot branch are unchanged from v0.11.4 (checked
2026-12-09) — upstream has never fixed the freeze this spec addresses.

## Requirements

Each requirement is one sentence, EARS-style (WHEN ... THE SYSTEM SHALL
...), with its own ID. Tasks, scenarios, tests and commits cite these
IDs. IDs are never reused; a withdrawn requirement keeps its ID with a
withdrawn note; it is never deleted.

- REQ-0022.1 WHEN a full Stop order is running (the shift+S autopilot, the
  held reverse key's smart deceleration, or the Incapacitate order's hold
  phase) and the reference's command for the step would be idle — the turn
  zeroed by `TurnToward`'s close window (the ship faces retrograde within
  arccos(√0.9999) ≈ 0.573°) while the `limit` facing gate withholds
  thrust/reverse (the gate demands alignment tighter than the close window
  left the ship at) — and the ship still moves above the done threshold,
  THE SYSTEM SHALL command the withheld thrust/reverse anyway, so the stop
  order can never idle.
- REQ-0022.2 WHILE a full stop runs, THE SYSTEM SHALL reach the done
  threshold (speed ≤ VELOCITY_ZERO) from any initial velocity and facing —
  no state in which neither the turn nor the thrust changes the ship's
  motion may persist; the override of REQ-0022.1 completes the stop through
  the reference's own STOP fudge (Ship.cpp:5626) in at most two steps from
  the frozen state — measured for 73 of the 74 human-catalog models at the
  sampled worst case; the algebraic bound needs Acceleration ≲ 0.16, and
  the Dagger (Acceleration 0.2609) measures 36 steps ≈ 0.6 s, fleet-only
  in the data with no gameplay exposure — otherwise within the turn phase
  to exact retrograde; completion itself is universal (the 2026-12-09
  catalog probe: 74 models × 312 states = 23,112, zero hangs). On the
  reverse path the fudge condition |aNormal| > |vNormal| can fail in a
  narrow sub-band (ReverseAcceleration < ~0.63 × Acceleration — the
  Hauler: 0.0264 < 0.0297); completion still holds there, via reverse
  deceleration plus forward-path recovery.
- REQ-0022.3 THE SYSTEM SHALL keep the reference's behaviour bit-identical
  outside the idle-gate disagreement states: the override fires only where
  the reference's own command is idle (turn zero AND gate withheld) on a
  full stop — the partial-stop paths (maxSpeed > 0, the jump approach) and
  every turning or thrusting step are untouched.

## Scenarios

Each scenario is GIVEN-WHEN-THEN, cites a requirement ID and the test that
executes it. Human review time goes to this section, not the code.

- Scenario: the traced freeze geometry completes (REQ-0022.1, REQ-0022.2;
  test src/game/FlightSim.test.ts)
  GIVEN the Shuttle's e2e landing-test flow — takeoff at a random heading,
  thrust held until the takeoff grace lifts, then the Stop order — whose
  deceleration lands the ship at a speed above VELOCITY_ZERO facing
  retrograde inside the close window but outside the limit gate (the traced
  2026-12-09 hang: speed 0.0083 u/step, facing 0.4° off retrograde)
  WHEN the stop autopilot runs
  THEN the order completes within a bounded number of steps (the traced
  flow: the override thrusts once, the STOP fudge zeroes the facing-
  parallel velocity, the next step reports done) — the status never sticks
  at "stopping…".

- Scenario: no initial state hangs (REQ-0022.2; test
  src/game/FlightSim.test.ts)
  GIVEN a grid of initial states — speeds across the freeze band and beyond,
  facings at every angle to the velocity — on ships with and without
  reverse thrusters
  WHEN the stop autopilot runs from each
  THEN every state reaches done within a bounded step budget; before this
  change the grid's low-speed near-retrograde cells hang forever (the scan
  that found the bug: 102 of 468 takeoff-flow states, 22 of 644 grid
  states).

- Scenario: the e2e victim passes (REQ-0022.1–.3; test e2e/flight.spec.ts)
  GIVEN the landing test's stop phase — the flow the issue's two 2026-12-09
  hangs and the 2026-12-09 60-run instrumented batch (2 hangs, 3.3%) hit
  WHEN Shift+S stops the ship
  THEN the status reaches "stopped" within the test's budget; the batch
  after the fix shows no hang in the same flow.

## Tasks

- [x] FlightSim.stopCommand: the idle-gate override on the full-stop paths
  (REQ-0022.1, REQ-0022.3).
- [x] FlightSim.test.ts: the traced-geometry regression, the grid scan over
  both thruster classes, and the idle-command pin (REQ-0022.1, REQ-0022.2).
- [x] docs/DESIGN.md §10 deviation line; docs/PARITY.md "Flight movement +
  commands" row note (REQ-0022.3).
- [x] e2e verification batch on the landing test's stop phase (the
  instrumented repro spec, run out-of-tree) (REQ-0022.1–.2).

## Tests

- src/game/FlightSim.test.ts — the stopCommand describe block: the traced
  freeze geometry completes, the (speed, facing-angle) grid completes on
  ships with and without reverse thrusters, the idle state commands thrust
  instead of idling, a full stop still mid-turn keeps the reference's
  turn-only command (the override withholds where the command is not
  idle), and the partial-stop path (maxSpeed > 0) keeps the reference's
  command exactly (REQ-0022.1–.3).
- e2e/flight.spec.ts — the landing test's stop phase is the victim flow
  (stopShip's 20 s budget); no e2e change needed — the fix makes the
  existing assertions hold. The instrumented repro harness
  (e2e/stop-hang-repro.spec.ts, investigation-only, not committed) ran the
  pre-fix batch: 58/60 completed, 2 hangs with the frozen-state dump
  matching REQ-0022.1's geometry exactly.

## Deviations

- DESIGN.md §10 line: on a full Stop order, when the reference's own
  command would be idle (TurnToward's close window zeroes the turn while
  the limit gate withholds thrust), the port commands the thrust/reverse
  anyway and completes the stop through the reference's STOP fudge; the
  reference — v0.11.4 and upstream master alike — freezes in exactly those
  states (the ship coasts forever at up to ~4.7 u/s, the Stop order never
  completing). Why: the issue's premise that the reference's Stop always
  completes is factually wrong (AI.cpp:2572-2601 vs :2679-2743 — the two
  fudges disagree by construction: the close window stops turning at 0.573°
  while the limit gate at low speed demands < 0.044° alignment to thrust;
  the velocity direction weathervanes off exact retrograde as the
  facing-parallel component crosses zero because only dragForce (~0.9%/step
  on the Shuttle) decays the perpendicular one), and a Stop order that
  never completes is player-facing whatever the reference does. The
  override fires only in the reference's frozen states — everywhere else
  the port stays bit-identical (REQ-0022.3). Who confirmed: the owner —
  keep this fix (PR #54 decision, 2026-12-09; option 1 of the decision
  section); the deviation is recorded per DESIGN §10.
