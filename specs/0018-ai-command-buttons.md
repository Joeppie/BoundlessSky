# SPEC-0018 — AI command buttons: destroy / incapacitate / board a targeted ship

Status: accepted — issue #26 (owner, 2026-12-08) asks for the AI command
buttons ("make my current ship behave like an AI"); the issue's open questions
are decided conservatively in the Deviations and flagged for the owner as an
issue comment. The review approve (PR #51 verdict, 2026-12-09) flips it per the template.
Pin: agentic-stack@14240c0 (docs/STACK.md's recorded pin).

Parity rows: docs/PARITY.md's "Flight movement + commands" row (the player's
command model — this spec extends it with three ship orders) and its "Weapons:
beams + projectiles" row (the orders' automatic fire rides the existing weapon
step). The boarding outcome stays a recorded gap (docs/LIMITS.md — no boarding
flow): this spec adds the command surface and the reference's friendly repair,
not boarding combat.

Reference: endless-sky v0.11.4 (the pinned submodule):

- AI.cpp:608-612 — the FIGHT command on the flagship's target issues an attack
  order ("focusing fire on …"), and a disabled target switches the order to
  FINISH_OFF — keep firing what is already down.
- AI.cpp:2040-2060, :994, :1190 — the board order: MoveTo the target's position
  and velocity (arrival radius 40, slow 0.8) with Command::BOARD set.
- AI.cpp:90-105 — CanBoard: the target in the same system, not destroyed,
  targetable, and either disabled or (stranded and not an enemy).
- Ship.cpp:5648-5712 (StepTargeting) — the boarding approach: the gate is
  distance < 50 and RELATIVE speed < 1; the docking maneuver (keep the same
  side of the target while turning, velocity += dv.Unit() × 0.1, position +=
  dp.Unit() × 0.5); boarding initiates at distance < 10 and relative speed
  < 1 when not mid-turn.
- Ship.cpp:2415-2437 (Ship::Board, the friendly arm) — board a friendly ship
  to repair it: hull = min(max(hull, minimumHull × 1.5), MaxHull),
  isDisabled = false, plus fuel/energy transfer when needed.
- Ship.cpp:2465-2507 (Ship::Board, the enemy arm) — fuel/energy siphon and
  plunder; the boarding combat itself runs outside Ship::Board.
- AI.cpp:64-77 — ShouldCancelAutopilot: the maneuver commands (and BOARD)
  cancel the autopilot actions.
- src/game/TrafficCombat.ts (this port's attack AI): leadPoint, attackMoveInput,
  AIM_TOLERANCE_DEG, RANGE_FACTOR — the pursuit steering and the facing-based
  fire gate the destroy/incapacitate orders reuse.

Issue: #26 (owner, 2026-12-08). Sequencing per the owner's decision recorded on
issue #31: the boarding parley rides AFTER this spec's Board command lands —
#31 is deliberately not part of this work; the enemy boarding outcome ships
stubbed (Deviations).

## Requirements

Each requirement is one sentence, EARS-style, with its own ID.

- REQ-0018.1 WHEN a ship is targeted THE SYSTEM SHALL offer the three ship
  orders — Destroy, Incapacitate, Board — as buttons beside the target readout
  in the flight HUD, each enabled per its own gate and the ship's state.
- REQ-0018.2 WHEN the player activates Destroy with a living ship targeted
  THE SYSTEM SHALL run an order in which the ship pursues the target (the
  attack AI's lead-point steering) and fires automatically — the facing-based
  aim gate inside weapon reach — until the target is destroyed, and end the
  order when the target is destroyed or lost.
- REQ-0018.3 WHEN the player activates Incapacitate with a living ship
  targeted THE SYSTEM SHALL run an order in which the ship pursues and fires as
  REQ-0018.2 until the target is disabled, then ceases fire, stops and holds,
  and keeps the order active (the status readout showing the held order) until
  it is cancelled.
- REQ-0018.4 WHEN the player activates Board THE SYSTEM SHALL gate the order on
  the reference's CanBoard conditions reduced to what this build models — the
  target in-system, not destroyed and disabled (the stranded arm has no model:
  no fuel/energy model) — and refuse with a status message and the failure
  sound otherwise.
- REQ-0018.5 WHEN a board order runs THE SYSTEM SHALL fly the ship to the
  target and, once the distance is under 50 and the relative speed under 1,
  run the reference's docking maneuver until the distance is under 10 and the
  relative speed under 1, then initiate boarding.
- REQ-0018.6 WHEN boarding initiates against a non-enemy (friendly) target
  THE SYSTEM SHALL apply the reference's repair — the hull raised to
  min(max(hull, minimumHull × 1.5), maxHull) and the disabled flag cleared —
  and report the repair; the fuel/energy transfer has no model (no fuel model
  here) and is recorded as a deviation.
- REQ-0018.7 WHEN boarding initiates against an enemy target THE SYSTEM SHALL
  report that the ship boarded and end the order at initiation; the boarding
  outcome (combat, and the parley/demand surface of issue #31) is not modeled
  (Deviations).
- REQ-0018.8 WHEN any manual maneuver input arrives while an order is active
  THE SYSTEM SHALL cancel the order (the autopilot's cancel rule, read from the
  raw inputs), and the order also ends when its target is destroyed or leaves
  the system.
- REQ-0018.9 WHILE an order is active THE SYSTEM SHALL show it in the status
  readout — the order's kind and the target's name, and the held state for
  Incapacitate.
- REQ-0018.10 WHEN an order is engaged THE SYSTEM SHALL cancel any active
  autopilot, and WHEN an autopilot is engaged THE SYSTEM SHALL cancel any
  active order (the reference's one-command semantics: issuing BOARD or a
  maneuver command cancels the autopilot actions, AI.cpp:64-77).

## Scenarios

Each scenario cites a requirement ID and the test that executes it.

- Scenario: destroy a targeted enemy (REQ-0018.1, REQ-0018.2, REQ-0018.8,
  REQ-0018.9; tests `src/game/ShipOrders.test.ts`,
  `e2e/ship-orders.spec.ts`)
  GIVEN an enemy ship targeted in-system
  WHEN the player activates Destroy and provides no manual input
  THEN the ship closes on the target's lead point, fires automatically once
  aimed inside the aim tolerance and weapon reach, and the target is
  destroyed; the status readout shows the order meanwhile, and any manual
  maneuver input cancels it.

- Scenario: incapacitate, then hold (REQ-0018.3, REQ-0018.9; tests
  `src/game/ShipOrders.test.ts`, `e2e/ship-orders.spec.ts`)
  GIVEN a targeted enemy ship
  WHEN the player activates Incapacitate
  THEN the ship closes and fires until the target's hull crosses its
  minimum-hull threshold, then ceases fire, stops and holds; the status
  readout shows the held order until the player cancels it.

- Scenario: board a disabled friendly and repair it (REQ-0018.4, REQ-0018.5,
  REQ-0018.6, REQ-0018.9; tests `src/game/ShipOrders.test.ts`,
  `e2e/ship-orders.spec.ts`)
  GIVEN a friendly disabled ship targeted in-system
  WHEN the player activates Board
  THEN the ship flies to the target, runs the docking maneuver inside
  distance 50 / relative speed 1, initiates boarding inside distance 10 /
  relative speed 1, and the friendly's hull is raised to
  min(max(hull, minimumHull × 1.5), maxHull) with the disabled flag cleared.

- Scenario: the board gate refuses (REQ-0018.4; test
  `src/game/ShipOrders.test.ts`)
  GIVEN a targeted ship that is not disabled
  WHEN the player activates Board
  THEN the order does not engage: a status message and the failure sound, no
  order state.

- Scenario: board a disabled enemy — initiate, outcome stubbed
  (REQ-0018.5, REQ-0018.7; test `e2e/ship-orders.spec.ts`)
  GIVEN an enemy disabled ship targeted in-system
  WHEN the player activates Board
  THEN the ship closes, docks and initiates; the order ends at initiation
  with the boarding reported — the boarding outcome is issue #31's, not
  modeled here.

## Tasks

- [x] specs/0018-ai-command-buttons.md: this spec (REQ-0018.1-10).
- [x] src/game/ShipOrders.ts: the order logic as pure functions — the CanBoard
  reduction, the attack-order steering and fire gate (reusing TrafficCombat's
  leadPoint/attackMoveInput/AIM_TOLERANCE_DEG/RANGE_FACTOR), the hold phase,
  the board approach/dock/initiate gates and docking maneuver, the friendly
  repair formula, the status-readout strings (REQ-0018.2-8).
- [x] src/ui/FlightScreen.ts: the wiring — the order state and the engage
  gates, the commandInput branch (the manual cancel rides the existing rule),
  the automatic fire in stepWeapons, the status readout, the HUD's order
  buttons beside the target readout, and the e2e debug surface
  (REQ-0018.1-10).
- [x] src/app/Game.ts: the debug-hook passthroughs (debug spawn / target /
  order state / last outcome) for the e2e (REQ-0018.2-7 verification).
- [x] e2e/ship-orders.spec.ts: the three flows end to end through the real HUD
  buttons, on debug-spawned targets (the traffic-combat.spec.ts pattern)
  (REQ-0018.2, REQ-0018.3, REQ-0018.5-7).
- [x] docs/LIMITS.md: the boarding-outcome gap entry (REQ-0018.7).

## Tests

- `src/game/ShipOrders.test.ts` (REQ-0018.2-8): the gates and maneuvers at
  behavior level — the CanBoard reduction, the lead-point approach closes and
  the fire gate opens only inside the tolerance and the reach, the hold
  stops, the board approach docks inside 50/1 and initiates inside 10/1, the
  repair formula's clamps, the status strings.
- `src/ui/FlightScreen.test.ts`: the weapons help line's orders mention (the
  pinned group names stand).
- `e2e/ship-orders.spec.ts` (REQ-0018.2, REQ-0018.3, REQ-0018.5, REQ-0018.6,
  REQ-0018.7): the three flows through the real buttons. What these do NOT
  measure: the enemy boarding outcome (stubbed, REQ-0018.7) and the
  fuel/energy transfer (no model, REQ-0018.6); the unit tests hold the
  maneuvers, the e2e holds the wiring (spawn → button → order → outcome).

## Deviations

- The enemy boarding outcome is stubbed: the reference runs boarding combat
  after initiation (Ship.cpp:2465-2507's siphon/plunder arms and the combat
  outside Ship::Board), and issue #31 sequences a parley/demand surface AFTER
  this Board command lands. This spec ships the command surface and the
  initiation and reports the boarding — it invents no outcome mechanic. Who
  confirmed: the owner, via the task's sequencing decision recorded on issue
  #31. When: 2026-12-09.
- CanBoard's "stranded" arm (NeedsFuel || NeedsEnergy, AI.cpp:90-93) has no
  model — no fuel/energy model here (docs/LIMITS.md) — so the board gate
  reduces to "in-system, not destroyed, disabled". The friendly repair's
  fuel/energy transfer (Ship.cpp:2431-2456) is likewise not modeled: the hull
  repair and the disabled clear are (Ship.cpp:2424-2430).
- The player's own destroy/incapacitate autopilot is beyond the reference —
  the reference never auto-flies the player's ship in combat (issue #26's
  premise); the pursuit reuses this port's traffic attack AI
  (src/game/TrafficCombat.ts) and the reference's finish-off semantics for a
  disabled target (AI.cpp:608-612). Who confirmed: the owner, in issue #26
  ("make my current ship behave like an AI"). When: 2026-12-08.
- Keys: the orders are buttons-only. The reference's B ("Board selected ship",
  keys.txt) rides with the key-bindings parity issue, per issue #26's UI note
  ("Keys optional — B for board lands with the bindings-parity issue").
  Landed since: issue #70 / SPEC-0012 REQ-0012.12 makes board a bindable
  command — B bound, the dispatch rides the orders' own path; destroy and
  incapacitate stay buttons-only (2026-12-10).