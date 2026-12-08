# SPEC-0008 — Ship speed anchors: the measurement issue #7 proposes

Status: proposed — the owner's instruction of 2026-12-08 ("find the
highest priority open issue and address it in a PR made from your fresh
branch") selected issue #7 ("Ships move a bit quicker than they should —
measure against the reference"); this spec is the change set's measurement.
The status flips at review per the template.
Pin: agentic-stack@c1672be (templates/spec.md unchanged since; verified
identical to specs/TEMPLATE.md on the stack's current HEAD 6eff31d).

Parity rows: docs/PARITY.md "Flight movement + commands" (the tests column
gains the anchor file — the row's state is unchanged; the anchors pin the
faithful chain the row already claims).

Reference: `source/Ship.cpp` — `Mass` (:3726-3729), `InertialMass`
(:3734-3737), `Drag` (:3643-3648: drag over drag reduction, clamped to the
inertial mass), `DragForce` (:3679-3684), `TurnRate` (:3741-3744),
`Acceleration` (:3763-3767), `ReverseAcceleration` (:3798-3801),
`MaxVelocity` (:3786-3794: thrust / Drag, the "v × drag == thrust"
derivation in its comment), `DoMovement` (:5538-5645: drag applied only
while accelerating, the 0.5(1+dot) fudge, the STOP fudge).
`source/ship/ShipAttributeCache.cpp` — `Thrust` (:172), `Turn` (:194),
`ReverseThrust` (:216), `Misc` (:306-312: the reductions and multipliers
are 1 + the summed attribute, :309-312). `source/Outfit.cpp` — `Outfit::Add`
(:687-691: the mass field and every numeric attribute sum × count).
`source/ShipInfoDisplay.cpp` — the movement block (empty mass :235, full
mass :259, `ship.Drag()` :266, max speed 60 × mainThrust / drag :273-274,
the inertia reduction and the full/empty pair :293-303, acceleration
3600 × thrust × accelMult / mass :306-308, turning 60 × turn × turnMult /
mass :326-328). `source/Angle.cpp` (:79-86: llround quantization
of a turn delta) and `source/Body.cpp` (:166-168: `angle += amount`).
Recorded measurement: docs/PARITY-INVENTORY.md #10 (the 2026-12-06 A/B —
the Shuttle/Blackbird/Hauler aggregate tuples and the bit-identical
result after the quantization closure). Data: `data/human/ships.txt` and
the four outfit catalogs (outfits.txt, weapons.txt, engines.txt,
power.txt). Port: `src/game/ShipInfo.ts` (aggregateShipAttributes /
physicsInputs / computeShipInfo), `src/game/FlightSim.ts`
(makeShipPhysics / stepFlight).

## Requirements

- REQ-0008.1 WHEN the movement physics of a fixed ship + outfit set is
  derived through the production chain (parseShip → resolveInstalledOutfits
  → physicsInputs → makeShipPhysics) THE SYSTEM SHALL produce InertialMass,
  DragForce, Acceleration, TurnRate and MaxVelocity equal to the values
  computed from the reference formulas (Ship.cpp:3734-3737, 3679-3684,
  3763-3767, 3741-3744, 3786-3794) on the same aggregated attributes.
- REQ-0008.2 WHEN the aggregated attributes of the three A/B ships are
  read THE SYSTEM SHALL equal the numbers recorded in
  docs/PARITY-INVENTORY.md #10 — Shuttle mass 192, drag 1.8, thrust 24.075,
  turn 552; Blackbird 734, 6.2, 69.9, 1699.5; Hauler 822.8, 9.8, 38.85,
  1699.5 with reverse thrust 21.75 — the parser + aggregator pinned to the
  recorded measurement.
- REQ-0008.3 WHEN a ship at rest thrusts full ahead for a sustained run
  (no turn input) THE SIMULATION SHALL move monotonically toward the
  reference terminal velocity thrust/Drag() without overshooting it, and
  the first step's velocity change SHALL equal Acceleration() (the closed
  forms of Ship.cpp:3786-3794 and the DoMovement drag term).
- REQ-0008.4 WHEN a ship turns at a full command THE SIMULATION SHALL
  rotate the facing by a constant per-step delta — llround(TurnRate ×
  65536/360) angle steps (Angle.cpp:79-86, Body.cpp:166-168) — within half
  an angle step of the unquantized rate.
- REQ-0008.5 WHEN the ship info movement stats are computed THE SYSTEM
  SHALL equal the reference display formulas (ShipInfoDisplay.cpp:259-328:
  max speed 60 × mainThrust / ship.Drag(); acceleration 3600 × mainThrust ×
  accelMult / mass; turning 60 × turn × turnMult / mass; the masses
  divided by the inertia reduction, full/empty pair), and the displayed
  max speed SHALL equal 60 × the simulated MaxVelocity (the speedometer
  agrees with the simulation — u/s = u/step × 60).
- REQ-0008.6 WHEN every human ship model is scanned (variants merged onto
  their base as src/data/FleetData.ts:270-276 does) THE SYSTEM SHALL show
  zero divergence between the production physics/display derivations and
  the reference formulas, and every model SHALL resolve its default outfits
  with no warnings.

## Scenarios

- Scenario: the fixed ships derive the reference formulas (REQ-0008.1;
  test `src/game/ShipSpeedAnchors.test.ts`)
  GIVEN the Shuttle, Blackbird and Hauler from the real ships.txt and the
  four outfit catalogs
  WHEN their physics is derived through the production chain
  THEN InertialMass, DragForce, Acceleration, TurnRate and MaxVelocity
  equal the reference formulas on their aggregated attributes (Shuttle:
  192, 1.8/192, 24.075/192, 552/192, 24.075/1.8).
- Scenario: the aggregates match the recorded A/B (REQ-0008.2; test
  `src/game/ShipSpeedAnchors.test.ts`)
  GIVEN the three A/B ships
  WHEN their aggregated attributes are read
  THEN they equal the PARITY-INVENTORY #10 tuples above (mass, drag,
  thrust, turn, reverse thrust).
- Scenario: sustained thrust converges to thrust/Drag() (REQ-0008.3; test
  `src/game/ShipSpeedAnchors.test.ts`)
  GIVEN a ship at rest, full thrust, no turn input
  WHEN it steps for 600 steps
  THEN the speed never decreases, never exceeds thrust/Drag(), and lands
  within 1% of it (the Shuttle's drag force 1.8/192 leaves (1−0.009375)^600
  ≈ 0.35% of the gap); GIVEN the first step from rest THEN its Δv equals
  Acceleration().
- Scenario: the quantized turn rate is constant per step (REQ-0008.4; test
  `src/game/ShipSpeedAnchors.test.ts`)
  GIVEN a full turn command, no thrust
  WHEN the ship steps
  THEN every step's facing delta equals llround(TurnRate × 65536/360)
  angle steps (the Shuttle: 523), constant across steps, within half a
  step of 2.875 °/step.
- Scenario: the movement display matches the reference formulas (REQ-0008.5;
  test `src/game/ShipSpeedAnchors.test.ts`)
  GIVEN the three fixed ships
  WHEN computeShipInfo runs
  THEN max speed, acceleration full/empty and turning full/empty equal the
  ShipInfoDisplay.cpp formulas on the aggregated attributes, and the
  displayed max speed equals 60 × the simulated MaxVelocity (the human
  catalog carries no drag reduction and no ship whose drag reaches its
  inertial mass, so ship.Drag() = drag there).
- Scenario: the whole human catalog is divergence-free (REQ-0008.6; test
  `src/game/ShipSpeedAnchors.test.ts`)
  GIVEN every ship node in the real ships.txt (74 at the pinned submodule,
  variants merged onto their bases)
  WHEN the sweep derives physics and display for each
  THEN every model matches the reference formulas within 1e-9, the
  speedometer identity holds, and outfit resolution raises no warnings.
- Scenario: degenerate inputs stay finite (REQ-0008.1 guard; test
  `src/game/ShipSpeedAnchors.test.ts`)
  GIVEN a zero-mass or zero-reduction input the reference divides without
  a guard (NaN/inf)
  WHEN makeShipPhysics derives
  THEN the guarded finite values stand (FlightSim.ts:203-213, the recorded
  deviation) — no ship in the swept catalog hits this path.

## Tasks

- [x] Scratch measurement over the whole human catalog (2026-12-08):
  74 models, zero physics/display divergence vs the reference formulas
  (the issue's proposed unit anchors, run once before the tests were
  written).
- [x] Fixed anchors: the three A/B ships — aggregates vs the recorded
  numbers, physics vs the reference formulas (REQ-0008.1, REQ-0008.2).
- [x] Dynamics anchors: terminal velocity, first-step Δv, monotone
  no-overshoot convergence, the quantized turn delta (REQ-0008.3,
  REQ-0008.4).
- [x] Display anchors: the movement fields vs ShipInfoDisplay.cpp and the
  speedometer × 60 identity (REQ-0008.5).
- [x] Whole-catalog sweep with variant merging and the warning check
  (REQ-0008.6).
- [x] Update docs/PARITY.md's "Flight movement + commands" tests column.

## Tests

`src/game/ShipSpeedAnchors.test.ts` — REQ-0008.1 through REQ-0008.6, real
data files only (ships.txt + the four outfit catalogs), no fabricated
scenarios. What the anchors do NOT measure: the in-play perception
comparison (which ship, which situation — the issue's repro question,
open with the owner); the reference's energy throttling / drift-stop,
crew scaling, afterburner and slowness damage (DoMovement :5544-5580 —
recorded reductions, docs/LIMITS.md); outfits outside the human catalog
(other factions' ships lose non-catalog outfits in resolution — the
recorded traffic scope); the non-human data files.

## Deviations

- None — a test-only change set; no engine behavior changes. The
  makeShipPhysics denominator guards (FlightSim.ts:203-213: the reference
  divides without a guard, so a degenerate zero-mass input gives NaN/inf
  there) are pre-existing recorded behavior, pinned by the guard scenario.