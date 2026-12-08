# SPEC-0005 — The hyperspace exit distance and its extra arrival distance

Status: proposed — the owner's "Do it!" 2026-12-08 (after the six-issue
triage, issue #8) authorized this change set; the status flips at merge
per the template.
Pin: agentic-stack@c1672be (templates/spec.md unchanged since; verified
identical to specs/TEMPLATE.md on the stack's current HEAD 6eff31d).

Parity rows: docs/PARITY.md "Systems and universe" (System.ts /
SystemData.ts — the `arrival` and `habitable` keys join the faithful
list) and "Hyperspace state machine" (FlightSim.ts — the exit distance
gains the reference's extra arrival distance and the system-center
target). Both rows' state changes are carried by this spec.

Reference: `source/System.cpp` — the `arrival` parse (:427-441: plain
value sets hyper = value and jump = |value|; the `link`/`jump` children
override per drive), the explicit `habitable` parse (:410-413), the
habitable sum over the system's star sprites (:579-597, skipped when an
explicit habitable line is set), and `ExtraHyperArrivalDistance()`
(:849-866: explicit arrival distance wins; else, when habitable-based
arrival distance is on, `clamp(habitable, min, max)`; then max with the
system-arrival-min gamerule when set). `source/Ship.cpp`
`DoHyperspaceLogic` (:5305-5360: the exit target is the system center
unless the extra arrival distance is 0 — "Except when you arrive at an
extra distance from the target, in that case always use the system-
center as target", :5308-5325 — and the exit distance is
`HYPER_C²/2 × HYPER_A + HYPER_D` = 11000 **plus** the extra, :5347-5349).
`source/Gamerules.cpp` / `data/gamerules.txt` (:31-33: "habitable based
arrival distance" true, "habitable arrival min" 500, "habitable arrival
max" 5000, "system arrival min" unset). Data: `data/stars.txt` — the
per-star-sprite `habitable` distances (g5 625, g0 1080, o0 13720);
`data/map systems.txt` — no system carries an explicit `habitable` line,
and two carry an `arrival` line (Aaura-Kaska :1563 `arrival 1313.28`,
Valkraa-Uuoru :34086 `arrival 3651.37`). Port: `src/data/StarsData.ts`
(mass-only today), `src/game/System.ts` (the `arrival` key is in the
skip chain, :338; no `habitable` parse), `src/game/SystemScene.ts`
(`buildScene`), `src/game/FlightSim.ts` (`HYPERSPACE_EXIT_DISTANCE`,
`hyperspaceExitPosition`), `src/ui/FlightScreen.ts` (`spawnShip`,
`arrivalTargetPoint`).

## Requirements

- REQ-0005.1 WHEN a `system` node carries an `arrival` line THE SYSTEM
  SHALL parse the extra arrival distances as the reference does — the
  plain value sets the hyperspace distance and the jump-drive distance
  (absolute value); the `link` child overrides the hyperspace distance
  and the `jump` child overrides the jump-drive distance (absolute
  value) — instead of skipping the key.
- REQ-0005.2 WHEN a `system` node carries an explicit `habitable` line
  THE SYSTEM SHALL use it as the system's habitable distance; WHEN it
  does not THE SYSTEM SHALL sum the habitable distances of the
  system's star sprites (stars.txt), a sprite with no habitable value
  contributing 0.
- REQ-0005.3 WHEN the extra hyperspace arrival distance is computed
  THE SYSTEM SHALL apply the reference's precedence: the system's
  explicit arrival distance when set; else, when habitable-based
  arrival distance is on, the habitable distance clamped to
  [habitable arrival min, habitable arrival max]; then the maximum with
  the system-arrival-min gamerule when that is set. The shipped gamerule
  defaults (habitable-based on, min 500, max 5000, system-arrival-min
  unset) are the values used until gamerules.txt loading lands.
- REQ-0005.4 WHEN a ship exits hyperspace on the hyperdrive path THE
  SYSTEM SHALL place it `11000 + extraHyperArrivalDistance` units from
  the exit target, on the side opposite its facing (the existing
  `HYPER_C²/2 × HYPER_A + HYPER_D` base plus the extra).
- REQ-0005.5 WHEN the extra arrival distance is non-zero THE SYSTEM
  SHALL target the system center for the hyperspace exit; WHEN it is
  zero THE SYSTEM SHALL keep the reference's planet target — the arrival
  target planet, else the first landable planet, else the center.

## Scenarios

- Scenario: the arrival line parses per drive (REQ-0005.1; test
  `src/data/SystemData.test.ts`)
  GIVEN a system node carrying `arrival 1313.28`
  WHEN the node parses
  THEN the hyperspace extra distance is 1313.28 and the jump-drive extra
  is |1313.28|; GIVEN `arrival` with `link 800` and `jump 900` children
  THEN the hyperspace extra is 800 and the jump-drive extra is 900.
- Scenario: the shipped arrival lines are read (REQ-0005.1; test
  `src/data/SystemData.test.ts`, real-data oracle)
  GIVEN the real Aaura-Kaska (`arrival 1313.28`) and Valkraa-Uuoru
  (`arrival 3651.37`) nodes
  WHEN they parse
  THEN each system's hyperspace extra distance equals its stated value
  (the explicit line, not a habitable clamp).
- Scenario: the habitable distance sums the star sprites (REQ-0005.2;
  test `src/game/SystemScene.test.ts`, real-data oracle)
  GIVEN the real Rutilicus (a single star/g5 system)
  WHEN the scene is built
  THEN the system's habitable distance is 625 (star/g5's habitable).
- Scenario: an explicit habitable line wins (REQ-0005.2; test
  `src/data/SystemData.test.ts`)
  GIVEN a system node carrying `habitable 1234`
  WHEN the habitable distance is computed
  THEN it is 1234, not the star-sprite sum.
- Scenario: the extra arrival distance precedence (REQ-0005.3; test
  `src/game/FlightSim.test.ts`)
  GIVEN the shipped gamerule defaults
  WHEN the extra is computed for habitable 625 / 13720 / a system with
  an explicit arrival distance
  THEN the results are 625 / 5000 (clamped to the max) / the explicit
  value (the explicit line wins over the clamp).
- Scenario: the exit distance and center target (REQ-0005.4,
  REQ-0005.5; test `src/game/FlightSim.test.ts`)
  GIVEN extra 625 and a facing
  WHEN the exit position is computed
  THEN the ship is placed 11000 + 625 = 11625 units from the system
  center (the target is the center because the extra is non-zero),
  opposite the facing; GIVEN extra 0 THEN the target is the planet
  target (the existing arrival-target path).

## Tasks

- [x] Parse `arrival` (plain + `link`/`jump` children) and the explicit
  `habitable` line in `src/game/System.ts`; add the fields; drop
  `arrival` from the skip chain (REQ-0005.1, REQ-0005.2).
- [x] Parse the per-star-sprite `habitable` distance in
  `src/data/StarsData.ts` (REQ-0005.2).
- [x] Add `systemHabitableDistance` (System.ts) and compute the system
  habitable in `buildScene`, carried on `ScenePlacement`
  (REQ-0005.2).
- [x] Add `SHIPPED_ARRIVAL_GAMERULES` and `extraHyperArrivalDistance`
  (FlightSim.ts) (REQ-0005.3).
- [x] Give `hyperspaceExitPosition` a distance argument and update
  `spawnShip`'s arrival to the 11000 + extra distance and the
  center-when-nonzero target (FlightSim.ts, FlightScreen.ts)
  (REQ-0005.4, REQ-0005.5).
- [x] Tests for every scenario above (REQ-0005.1–REQ-0005.5).
- [x] Update docs/PARITY.md's "Systems and universe" and "Hyperspace
  state machine" rows.

## Tests

`src/data/SystemData.test.ts` (the arrival parse, the shipped arrival
lines, the explicit habitable line — REQ-0005.1, REQ-0005.2);
`src/game/SystemScene.test.ts` (the Rutilicus habitable sum —
REQ-0005.2); `src/game/FlightSim.test.ts` (the extra-arrival-distance
precedence and the exit distance / center target — REQ-0005.3,
REQ-0005.4, REQ-0005.5).

## Deviations

- The jump-drive arrival path is not distinguished: the reference reads
  `ExtraJumpArrivalDistance()` when the ship is using a jump drive, but
  this build's warp path does not distinguish the jump drive from the
  hyperdrive (Game.ts:681-683, a recorded reduction), so the exit uses
  the hyperdrive extra distance. The jump-drive extra distance is
  parsed (REQ-0005.1) for when that distinction lands.
- The reference's "first planet with services" arrival target stands in
  as "first landable planet" (services are not modeled — docs/LIMITS.md,
  a recorded reduction); it is reached only when the extra is zero,
  which the shipped gamerules make never (the clamp floor is 500).
- gamerules.txt is not loaded yet (Milestone 4); the shipped arrival
  gamerule defaults are constants (REQ-0005.3) citing gamerules.txt:
  29-33 (the unset line sits at :29), to be read from the loaded rules
  when that lands.