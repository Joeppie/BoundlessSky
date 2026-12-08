# SPEC-0011 — The traffic hyperspace entry exits at the arrival distance

Status: proposed — the owner's "go ahead and find out" 2026-12-08 on issue
#21 (Menkalinan: ships cant land) authorized this change set; the status
flips at merge per the template.
Pin: agentic-stack@c1672be (templates/spec.md unchanged since; verified
identical to specs/TEMPLATE.md on the stack's current HEAD 6eff31d).

Parity rows: docs/PARITY.md "In-system fleets + independent ships" (the jump
entry from a linked neighbour gains the reference's hyperspace exit distance
in place of the stationary entry ring) and "Hyperspace state machine" (the
exit distance the player's arrival already carries, SPEC-0005, now also
carries the traffic entry). Both rows' state changes are carried by this
spec.

Reference: `source/Fleet.cpp` — `Fleet::Enter`'s hyperspace-entry arm
(:355-370): the entering ship is staged in the linked neighbour
(`ship->SetSystem(source)`, :359), placed stationary within 1000 of *that*
system's centre (`position` stays `Point()`, `radius` stays 1000, :205-206;
`ship->Place(pos, Point(), angle)`, :367) facing the entered system
(`angle = Angle(system.Position() - source->Position())`, :366), with
`ship->SetTargetSystem(target)` (:370) — a ship **in transit from the
neighbour**, not a pop-in into the entered system. The entered system sees
its hyperspace **exit**: `source/Ship.cpp` `DoHyperspaceLogic` — the exit
distance is `HYPER_C²/2 × HYPER_A + HYPER_D` = 11000 plus the system's extra
arrival distance, the target the system centre when that extra is non-zero
(SPEC-0005; `source/System.cpp` `ExtraHyperArrivalDistance` :849-866). The
fleet is spawned by `source/Engine.cpp` `SpawnFleets` :2071
(`fleet.Get()->Enter(*player.GetSystem(), newShips)`). Port:
`src/game/Traffic.ts` (`instantiate`'s `'jump'` arm, `ENTRY_RADIUS`,
`TrafficStepContext`), `src/ui/FlightScreen.ts` (the traffic step context),
reusing `src/game/FlightSim.ts` (`HYPERSPACE_EXIT_DISTANCE`,
`extraHyperArrivalDistance`, `hyperspaceExitPosition`,
`hyperspaceExitVelocity`).

## Requirements

- REQ-0011.1 WHEN a fleet's hulls enter the current system via hyperspace
  from a linked neighbour (the `'jump'` entry intent) THE SYSTEM SHALL place
  each ship at the hyperspace exit distance from the system centre — the
  base `HYPERSPACE_EXIT_DISTANCE` (11000) plus the system's extra arrival
  distance — on the side opposite its facing, facing the centre, with its
  velocity along the facing at the reference's exit velocity
  (`hyperspaceExitVelocity`), so it decelerates as it arrives
  (Ship::DoHyperspaceLogic, SPEC-0005) — instead of placing it stationary
  within a 1000-unit entry ring.
- REQ-0011.2 WHEN the traffic step context carries an entry distance THE
  SYSTEM SHALL use it as the exit distance from the centre; WHEN the context
  carries none (the headless test contexts) THE SYSTEM SHALL fall back to
  the base `HYPERSPACE_EXIT_DISTANCE`. The flight view supplies the base
  plus the current system's extra arrival distance (its `arrival` line, else
  the star sprites' habitable distances clamped to the shipped gamerule
  bounds — SPEC-0005's `extraHyperArrivalDistance`).

## Scenarios

- Scenario: the jump entry exits at the arrival distance, not the entry ring
  (REQ-0011.1; test `src/game/Traffic.test.ts`)
  GIVEN a fleet event that fires every roll, a jump-capable hull and one
  linked neighbour
  WHEN the arrival roll spawns the fleet
  THEN each ship stands `entryDistance` from the system centre (not within
  1000), faces the centre, and carries velocity toward it.
- Scenario: the entry distance falls back to the base when absent
  (REQ-0011.2; test `src/game/Traffic.test.ts`)
  GIVEN a traffic context that states no entry distance
  WHEN the arrival roll spawns a fleet
  THEN each ship stands the base 11000 from the centre; GIVEN a context
  carrying 11625 THEN the ship stands 11625 from the centre.

## Tasks

- [ ] Add `entryDistance?: number` to `TrafficStepContext` (Traffic.ts)
  (REQ-0011.2).
- [ ] Place the `'jump'` entry at `hyperspaceExitPosition(center, facing,
  entryDistance)` facing the centre with `hyperspaceExitVelocity` along the
  facing; drop the stationary 1000 entry ring and the now-unused
  `ENTRY_RADIUS` (Traffic.ts) (REQ-0011.1).
- [ ] Compute and pass `entryDistance` (base + the system's extra arrival
  distance) in the flight view's traffic context (FlightScreen.ts)
  (REQ-0011.2).
- [ ] Tests for both scenarios (Traffic.test.ts).
- [ ] Update docs/PARITY.md's "In-system fleets + independent ships" row.

## Tests

`src/game/Traffic.test.ts` (the jump entry exits at the arrival distance,
faces the centre, carries inward velocity, and falls back to the base —
REQ-0011.1, REQ-0011.2). The extra-arrival-distance precedence itself is
SPEC-0005's (`src/game/FlightSim.test.ts`, already tested); this spec reuses
it.

## Deviations

- The smaller fix, not full parity: the reference stages the entering ship
  in the linked neighbour and simulates its crossing (Fleet::Enter's
  `SetSystem(source)`); this places the ship directly at the exit point in
  the entered system. The entered system sees the same result — the ship
  leaves hyperspace far out and decelerates — so the on-screen behaviour
  matches; the source-system staging (the invisible leg of the journey) is
  not modelled. Issue #21 asked for the pop-in to move out; this is that
  change (owner, 2026-12-08).
- The jump-drive vs hyperdrive exit distance is not distinguished: the
  reference reads `ExtraJumpArrivalDistance()` for a jump-drive arrival, but
  this build's warp path does not distinguish the drives (SPEC-0005's
  recorded reduction), so traffic uses the hyperdrive exit distance, as the
  player's arrival does.
- The "stuck" half of issue #21 is faithful and is left untouched:
  Menkalinan's planets are unnamed, and `System::LoadObject` binds no planet
  to an unnamed object (`HasValidPlanet = planet && planet->IsValid()`), so
  there is nothing to land on — as in the reference. A hull with a drive
  jumps out; a drive-less hull hovers over the star (AI.cpp:2157-2165).
  Whether Menkalinan should gain landable planets (a divergence from ES and
  our rule) is the owner's call (issue #21) and is not taken here.