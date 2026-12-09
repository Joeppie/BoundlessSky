# SPEC-0023 — Self-repair when disabled — the captain slowly repairs the hull (issue #33)

Status: proposed
Pin: agentic-stack@14240c0 (docs/STACK.md's recorded pin; specs/TEMPLATE.md
verified identical to the stack's templates/spec.md at that pin, 2026-12-09).

Parity rows: docs/PARITY.md "Flight movement + commands" — the mechanic is an
original one the reference has no row for of its own (the shape the boarding
parley, issue #31 / SPEC-0020, recorded on that same row), built on the
reference's disabled chain cited below. The register update itself is
deferred: the four conservative choices the open decisions ride are pending
owner confirmation and are not recorded in any register until the owner
confirms them, so this spec file is the record until then (see Deviations).

Reference: the disabled condition — `Ship::DoTakeDamage`'s
`isDisabled = isOverheated || levels.hull < minimumHull || (!crew &&
RequiredCrew())` (Ship.cpp:5120); the minimum-hull computation
(Ship::CacheAttributes, Ship.cpp:4660-4677, ported as Traffic.ts's
minimumHullFor) and the disable boundary (Ship::IsDisabled, Ship.cpp:2914-2921,
ported as Traffic.ts's crossesDisabledBoundary). The reference's own
self-repair-while-disabled precedent: `Ship::DoGeneration`'s disabled arm
(Ship.cpp:5070-5085 — "Let the ship repair itself when disabled if it has the
appropriate attribute"): a ship carrying the "disabled recovery time"
attribute (the Avgi windjammers' 720 frames, windjammers.txt:172/:329) counts
up, pays an energy/fuel cost, then applies the repair-to-undisable clamp
`levels.hull = min(max(levels.hull, minimumHull * 1.5), MaxHull())` and clears
`isDisabled`. The same clamp is the friendly board's repair
(Ship.cpp:2424-2430 — "Board a friendly ship, to repair or refuel it", already
ported as ShipOrders.ts's repairFriendlyTarget). The passive repair path — the
"hull repair rate" attribute (ShipAttributeCache.cpp:106-122) applied under
`if(!isDisabled)` (Ship.cpp:4983-5005) — is exactly what a disabled ship does
NOT get in the reference. The disabled ship's movement: "Ships that can't move
due to being disabled or a lack of energy should drift to a stop" —
`velocity *= 1. - dragForce` (Ship.cpp:5546-5548, the drift Traffic.ts's
stepDisabledDrift ports). The cannot-act gates: CannotAct (Ship.cpp:2973-2981
— a crewed ship may still communicate, every other action type is closed) and
DoInitializeMovement (Ship.cpp:5486-5491 — a disabled ship cannot initiate
landing or jumping). The traffic AI's disabled-target reads: FindTarget's
modifiers (AI.cpp:1661-1665, :1682-1694) and the disables/plunders fire gate
(AI.cpp:4249-4251, :4281-4283). The owner's requirement (issue #33,
2026-12-08): "if we get disabled, I want it to be possible to self-repair the
ship ... which can slowly repair hull"; the owner's 2026-12-09 direction:
start now (the damage path onto the player is live — TrafficCombat.ts's return
fire, FlightScreen's player combatant and the gameOver flow), with decisions
2–4 riding conservatively and flagged at review.

## Requirements

Each requirement is one sentence, EARS-style, with its own ID. The open
decisions 2–4 of issue #33 ride the conservative, reference-grounded choice
below and are flagged for the owner at review (Deviations).

- REQ-0023.1 WHEN the player's hull drops below the ship's minimum-hull
  threshold — minimumHullFor (Ship.cpp:4660-4677) — while staying at or above
  0 THE SYSTEM SHALL latch the player's ship disabled on the traffic boundary
  (crossesDisabledBoundary, Ship.cpp:2914-2921); hull below 0 remains the
  destruction event (the gameOver flow), unchanged. The reference's other two
  disable arms have no counterpart here: overheating (no heat model) and
  missing crew (player ships are always fully crewed, DESIGN.md §10).
- REQ-0023.2 WHILE the player's ship is disabled THE SYSTEM SHALL command no
  thrust, reverse or turn — no manual command, no autopilot, no ship order
  (CannotAct, Ship.cpp:2973-2981) — SHALL block weapon fire, SHALL NOT
  initiate a jump or a landing (DoInitializeMovement, Ship.cpp:5486-5491), and
  SHALL stop shield regeneration (the reference's DoGeneration gate,
  Ship.cpp:4983); a jump or landing already under way is not interrupted (the
  reference runs DoHyperspaceLogic/DoLandingLogic ahead of the movement gate —
  in this build damage cannot land during those phases, so the arm is
  structural).
- REQ-0023.3 WHILE the player's ship is disabled THE SYSTEM SHALL drift it to
  a stop — velocity × (1 − dragForce) per engine step, position integrated
  (Ship.cpp:5546-5548, the drift traffic's disabled ships run) — with the
  facing unchanged.
- REQ-0023.4 WHILE the player's ship is disabled THE SYSTEM SHALL raise the
  hull slowly at a fixed rate — the captain's self-repair. The reference's own
  disabled self-repair (Ship.cpp:5070-5085 — the "disabled recovery time"
  attribute, the windjammers' 720 frames, then the clamp and the clear) is the
  precedent; this build generalises it to the player's ship with no attribute
  gate and no energy/fuel cost (no resource model), and spreads it over steps
  instead of the counter's expiry (the owner's "slowly"). The rate is fixed at
  2 hull points per second (1/30 per engine step) — FLAGGED, decision 3: no
  crew scaling (no crew model — issue #32, do-not-auto-solve), no fuel or
  credit cost (no resource model), and slower than any "hull repair rate" the
  served data states (the smallest positive one: 0.1 per frame, korath
  outfits.txt:141).
- REQ-0023.5 THE SYSTEM SHALL set the repair target at the reference's
  repair-to-undisable clamp — min(max(hull, minimumHull × 1.5), maxHull)
  (Ship.cpp:2424-2430's board arm and Ship.cpp:5082-5083's recovery arm — the
  formula ShipOrders.ts's repairFriendlyTarget already ports) — and WHEN the
  hull reaches the target THE SYSTEM SHALL clear the disabled state; control
  returns on the next engine step.
- REQ-0023.6 THE SYSTEM SHALL NOT repair the hull while the ship is not
  disabled — the reference's passive repair (the "hull repair rate" attribute,
  ShipAttributeCache.cpp:106-122, applied under the !isDisabled gate,
  Ship.cpp:4983-5005) stays unmodelled (recorded gap — docs/LIMITS.md) —
  FLAGGED, decision 2: repair runs only while disabled, there is no
  out-of-combat recovery, and repair continues while enemy fire still lands
  (no combat-state model exists to gate it on).
- REQ-0023.7 THE SYSTEM SHALL run the repair automatically over time with no
  new interactive surface — FLAGGED, decision 4: the existing status line
  carries the disabled readout, and no game message posts on disable (the
  reference posts none — the traffic disable's note at checkDisabledTransition).
- REQ-0023.8 THE SYSTEM SHALL carry the player's disabled flag on the
  player's combatant view, so the traffic AI's existing reads apply to the
  player as they do to any ship: FindTarget's disabled modifiers
  (AI.cpp:1661-1665, :1682-1694) and the disables/plunders fire gate
  (AI.cpp:4249-4251, :4281-4283) — FLAGGED: enemy behaviour towards the
  disabled player changes from "shoot it" to the reference's disabled-target
  rules.

## Scenarios

Each scenario is GIVEN-WHEN-THEN, cites a requirement ID and the test that
executes it.

- Scenario: the disable latch (REQ-0023.1; test e2e/self-repair.spec.ts; the
  boundary function itself is pinned by src/game/TrafficDisabled.test.ts)
  GIVEN the player's ship with minimum-hull threshold M (the served starter
  hull: 244),
  WHEN a hit takes the hull below M while it stays at or above 0,
  THEN the ship latches disabled; hull below 0 remains destruction, and a hull
  that crosses back above M after repair re-latches only on a fresh crossing.

- Scenario: the hull rises while disabled (REQ-0023.3, REQ-0023.4; test
  src/game/CaptainRepair.test.ts)
  GIVEN a disabled ship with hull M − 1, minimumHull M and maxHull H,
  WHEN the repair steps run,
  THEN the hull rises by 1/30 per step toward min(1.5 M, H) and no further.

- Scenario: the repair-to-undisable clear (REQ-0023.5; test
  src/game/CaptainRepair.test.ts)
  GIVEN a disabled ship repairing toward min(1.5 M, H),
  WHEN the hull reaches the target,
  THEN the step reports cleared and the hull stops at the target — the view
  clears the disabled state and control returns on the next step.

- Scenario: no repair while not disabled (REQ-0023.6; test
  src/game/CaptainRepair.test.ts)
  GIVEN a ship at or above the target hull,
  WHEN the repair steps run,
  THEN nothing changes — the repaired state reports cleared with zero
  repair.

- Scenario: the rate pin (REQ-0023.4; test src/game/CaptainRepair.test.ts)
  GIVEN the rate constants,
  WHEN they are read,
  THEN the rate is 2 hull points per second and the per-step repair is 1/30.

- Scenario: the disabled ship cannot act (REQ-0023.2, REQ-0023.3; test
  e2e/self-repair.spec.ts)
  GIVEN a disabled ship,
  WHEN thrust is held,
  THEN the command gate suppresses it and the speed bleeds off under drag;
  after the repair clears the disabled state, the same held thrust
  accelerates the ship again. The fire and shield-regen gates share the
  same latch — the e2e's ship (the Shuttle, default outfits) carries no
  weapon, so the fire gate's suppression rides the latch the e2e proves
  rather than a fired shot.

- Scenario: disabled → repair → recovered, end to end (REQ-0023.1,
  REQ-0023.4, REQ-0023.5, REQ-0023.7; test e2e/self-repair.spec.ts)
  GIVEN a pilot in flight,
  WHEN the debug surface latches the disabled state the damage path produces
  (hull seeded below the threshold, the debugSpawnOrderTarget seeding's
  pattern),
  THEN the status line reads the disabled state, the hull rises, and at the
  target the disabled state clears, the hull stands at or above the target and
  control returns.

## Tasks

- [ ] src/game/CaptainRepair.ts — the rate constants and the repair step,
  reusing ShipOrders.ts's repairFriendlyTarget for the clamp (REQ-0023.4,
  REQ-0023.5, REQ-0023.6)
- [ ] FlightScreen wiring: the player's minimumHull and the disabled latch
  (checkDisabledTransition's player arm), the drift step, the command gate,
  the fire gate, the shield-regen gate, the per-step repair, the status
  readout and the view's disabled flag (REQ-0023.1, REQ-0023.2, REQ-0023.3,
  REQ-0023.7, REQ-0023.8)
- [ ] Fix the stale "no enemy fire" comments the issue identifies — the
  playerCombat field note, the stepWeapons destruction check, the
  stepTrafficCombat player-view note and the checkDisabledTransition note —
  they sit in the regions this change touches
- [ ] The debug surface: debugDisablePlayer plus the debugStats fields the
  e2e reads (playerDisabled, playerMinimumHull, playerSpeed)
- [ ] Unit tests (src/game/CaptainRepair.test.ts) and the e2e
  (e2e/self-repair.spec.ts) (REQ-0023.1-.8)

## Tests

- src/game/CaptainRepair.test.ts — the step arithmetic, the target clamp
  (including the maxHull-bound arm), the rate pin, the full disabled →
  recovered walk and the no-op at/above the target (REQ-0023.4, REQ-0023.5,
  REQ-0023.6)
- e2e/self-repair.spec.ts — the wiring end to end: the latch, the hull
  rise, the no-thrust suppression, the clear at the target and control's
  return (REQ-0023.1, REQ-0023.2, REQ-0023.3, REQ-0023.7)
- src/game/TrafficDisabled.test.ts — pins crossesDisabledBoundary and
  minimumHullFor, which the player arm reuses unchanged (no new tests)

## Deviations

- The captain's self-repair is an original mechanic — the owner's request
  (issue #33, 2026-12-08, verbatim above) — the reference has no self-repair
  while disabled for ordinary ships: the passive path is gated behind
  !isDisabled (Ship.cpp:4983), and the reference's own disabled self-repair
  (Ship.cpp:5070-5085) is attribute-gated to the Avgi windjammer hulls and
  costs energy/fuel. This spec builds the mechanic on the reference's pieces:
  the disabled threshold (Ship.cpp:4660-4677, :5120), the repair-to-undisable
  clamp (Ship.cpp:2424-2430, :5082-5083), the disabled drift
  (Ship.cpp:5546-5548) and the rate-based repair concept
  (ShipAttributeCache.cpp:106-122).
- Review flags — the issue's open decisions 2–4 ride the conservative,
  reference-grounded choice and are flagged for the owner (per the owner's
  2026-12-09 direction):
  1. Conditions (decision 2): repair runs only while disabled — no passive
     out-of-combat recovery (the hull-repair-rate attribute stays unmodelled,
     a recorded gap) — and repair continues while enemy fire still lands (no
     combat-state model exists to gate it on).
  2. Rate/cost (decision 3): a fixed 2 hull points per second — slower than
     any "hull repair rate" the served data states (smallest positive: 0.1 per
     frame, korath outfits.txt:141); the reference's own disabled-recovery
     anchor is the windjammers' 720-frame counter (12 s) plus a cost; no crew
     scaling (no crew model — #32) and no fuel/credit cost (no resource
     model). "Slowly" is the owner's tuning question per the issue.
  3. UI (decision 4): automatic over time, no new interactive surface; the
     existing status line carries the readout.
  4. The player's disabled flag feeds the traffic AI's view (REQ-0023.8):
     disables/plunders ships hold fire on the disabled player and FindTarget
     deprioritises it, as they do on any disabled target (AI.cpp:1661-1665,
     :4249-4251) — enemy behaviour towards the disabled player changes.
- Crew-assigned repair is explicitly out of scope (issue #32's crew vision,
  do-not-auto-solve): the ship's requiredCrew/bunks attributes are the only
  crew numbers this build carries.
- The docs/LIMITS.md, docs/PARITY.md and docs/DESIGN.md register updates are
  deferred: the four conservative choices above (the fixed 2 hull/s ride
  rate, repair-only-while-disabled with no passive recovery, the
  status-line-only UI, the enemy behaviour towards a disabled player) are
  owner decisions pending owner confirmation — they are not recorded in any
  register until the owner confirms them. This spec file is the record; the
  register lines land once the owner confirms (with this PR or a follow-up
  register PR). docs/LIMITS.md's "models no fuel/energy/repair need" line
  (cited at Hails.ts:39) goes stale with this mechanic — noted for the
  follow-up doc pass in the PR body. docs/DESIGN.md's §10 deviation entry is
  deferred the same way; the file is untouched here.