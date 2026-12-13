# SPEC-0038 — Traffic is not in a hurry; only the followers are

Status: proposed — the owner's playtest report (2026-12-13, verbatim): "Also,
ships land very fast, they warp in and the next thing I know they landed it
feels quicker than it should be and I think they should not be in a hurry to
get to their destination as quickly as possible unless they are your
followers." The owner's pacing call, confirmed in the same session: slower
cruise + slower landing for the ordinary traffic; the followers keep the
rush. Status flips at review per the template. Pin: agentic-stack@d384092
(docs/STACK.md's recorded pin, 2026-12-11).

Parity rows: docs/PARITY.md line 21 (In-system fleets + independent ships —
the roam choice, landing and warp-out the pacing touches). The reference's
traffic lands on the reference's own timing; this spec slows the ordinary
traffic's approach and settle by owner request (Deviations below).

Reference: endless-sky v0.11.4 (the pinned submodule):

- The approach the port's traffic flies: AI.cpp's MoveTo through the port's
  flyTo (src/game/FlightSim.ts:378, the reference's StoppingPoint/MoveTo
  chain) — the thrust ceiling at 0.99 × max velocity is the rush the owner
  saw.
- The settle: DoLandingLogic's landing arm (Ship.cpp:5466-5472 area) — the
  port's landing phase eases the ship to the planet centre at 0.06 per step
  for LAND_SECONDS (1.2 s) and removes it (Traffic.ts).
- The reference's traffic never follows the player (docs/LIMITS.md) — the
  follow field (Traffic.ts:242, the escort NPCs) is the port's own, and the
  pacing split hangs on it.

## Requirements

Each requirement is one sentence, EARS-style (WHEN ... THE SYSTEM SHALL ...),
with its own ID. Tasks, scenarios, tests and commits cite these IDs. IDs are
never reused; a withdrawn requirement keeps its ID with a withdrawn note; it
is never deleted.

- REQ-0038.1 WHEN a traffic ship without the follow field cruises to its
  destination THE SYSTEM SHALL approach at a fraction of top speed
  (TRAFFIC_CRUISE_FRACTION, 0.45) instead of at the ceiling (the owner:
  "they should not be in a hurry to get to their destination as quickly as
  possible").
- REQ-0038.2 WHEN a traffic ship without the follow field lands THE SYSTEM
  SHALL settle over the longer landing window (LAND_SECONDS_UNHURRIED,
  3.6 s) at the slower ease (0.03 per step) instead of the 1.2 s / 0.06
  settle (the owner: "ships land very fast ... quicker than it should be").
- REQ-0038.3 WHEN a ship carries the follow field THE SYSTEM SHALL keep the
  reference's pacing unchanged — the rush cruise and the 1.2 s settle (the
  owner's exception: "unless they are your followers").

## Scenarios

Each scenario is GIVEN-WHEN-THEN, cites a requirement ID and the test that
executes it. Human review time goes to this section, not the code.

- Scenario: the fraction caps the cruise (REQ-0038.1; tests
  src/game/FlightSim.test.ts, src/game/Traffic.test.ts)
  GIVEN a ship flying to a far point with the fraction passed to flyTo
  WHEN the step runs
  THEN its speed converges at the fraction of top speed, not at the ceiling;
    the traffic ship targeting a planet cruises under its fraction, and the
    same ship with the follow field flies past it.
- Scenario: the settle window (REQ-0038.2, REQ-0038.3; test
  src/game/Traffic.test.ts)
  GIVEN a ship entering the landing phase
  WHEN it settles
  THEN the ordinary ship's settle runs the 3.6 s window and the follower's
    the 1.2 s one.

## Tasks

- [ ] The optional cruise fraction on flyTo's thrust ceiling
  (src/game/FlightSim.ts, REQ-0038.1).
- [ ] The pacing gates in Traffic.ts — the cruise call, the settle window
  and the ease (REQ-0038.1, REQ-0038.2, REQ-0038.3).
- [ ] Unit tests for the fraction and the settle windows (REQ-0038.1-.3).

## Tests

- src/game/FlightSim.test.ts — flyTo's cruise fraction caps the approach
  speed; the default keeps the reference's rush (REQ-0038.1).
- src/game/Traffic.test.ts — the planet-targeting ship cruises under its
  fraction while the follower flies past it; the settle windows run 3.6 s
  and 1.2 s (REQ-0038.1, REQ-0038.2, REQ-0038.3).

## Deviations

- The reference's traffic flies its approach at the reference's ceiling and
  settles on its own landing timing; the owner asked for the ordinary
  traffic to be unhurried ("it feels quicker than it should be"), so the
  port slows the approach to 0.45 of top speed and the settle to 3.6 s at
  the 0.03 ease. The reference's traffic never follows the player
  (docs/LIMITS.md), so "unless they are your followers" hangs on the port's
  own follow field (the escort NPCs). The numbers are the pacing's first
  by-eye pass — the owner's tuning knob, retuneable in one line each.
  Confirmed by the owner 2026-12-13 (this session).