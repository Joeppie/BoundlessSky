# SPEC-0040 — Mission map conformance: full-chart estimates, offer-time text, uncharted pointers

Status: proposed
Pin: d384092

Parity rows: docs/PARITY.md — "Star map" (mission pointers), "Mission
lifecycle" (deadlines, the job-board mechanics), "Quest line" (deadline
resolution at the offer step).

Reference: endless-sky/source/Mission.cpp — `CalculateJumps` :1796-1842
(the greedy nearest-first walk over waypoints, stopovers and the
destination, an unreachable leg counting −1 "to match previous
behavior"; its `sourceSystem` is `player.GetSystem()`, :1528/:1634 — not
the mission's source planet), the Instantiate deadline :1638-1640, `<origin>`
:1663-1667 and the list substitutions :1672-1690 (`<stopovers>`,
`<planet stopovers>`, `<waypoints>`, `<marks>`), the Instantiate waypoint
resolution :1528-1538 (a waypoint on the player's system is already
visited); GameAction.cpp:547 (the (jumps + 1) × payload payment);
MapPanel.cpp `DrawMissions` :1713-1788 (a pointer draws at every
mission-referenced system's position — no seen check). Data: the job
files' description texts carry the placeholders (`coalition jobs.txt` —
"…by <date>. Payment will be <payment>.", `successor jobs.txt`,
`syndicate jobs.txt` — `payment 0 160`).

## Requirements

- REQ-0040.1 WHEN a mission carrying a relative deadline is instantiated
  for offer (the job-board instantiation or the offer step), THE SYSTEM
  SHALL resolve the deadline from a full-chart trip estimate — the
  reference's greedy nearest-first walk over the mission's waypoints,
  stopover systems and destination across the whole hyperlane graph,
  each unreachable leg counting −1 (CalculateJumps, Mission.cpp:1796-1842)
  — so `<date>`/`<day>` fill for every destination the full chart can
  reach, charted or not.
- REQ-0040.2 WHEN a mission's payment instantiates, THE SYSTEM SHALL
  compute it from the same full-chart estimate ((jumps + 1) × payload ×
  the multiplier, GameAction.cpp:547), so multiplier-only payments
  (`payment 0 N`) fill `<payment>` for every chartable destination.
- REQ-0040.3 WHEN a mission's offer text is displayed (a job-list entry,
  an offer dialog or conversation), THE SYSTEM SHALL fill the list
  substitutions (`<stopovers>`, `<planet stopovers>`, `<waypoints>`,
  `<marks>`) from the instantiated sets at instantiate/offer time —
  after the origin system's waypoints are resolved the way the
  reference's Instantiate resolves them (Mission.cpp:1528-1538) — so no
  list placeholder rides raw display text.
- REQ-0040.4 WHEN the star map draws mission pointers, THE SYSTEM SHALL
  draw a pointer at every mission-referenced system's map position
  whether or not the pilot has seen the system (DrawMissions carries no
  seen check, MapPanel.cpp:1713-1788 — the pointer sits at the system's
  position where no ring is drawn).
- REQ-0040.5 WHEN mission text renders, THE SYSTEM SHALL fill `<origin>`
  from the player's current planet, the way the reference's Instantiate
  reads it (Mission.cpp:1663-1667) — a filter-source job carries no fixed
  source name, so the mission's own source stands in only when no planet
  is set (in flight).

## Scenarios

- Scenario: a job deadline resolves uncharted (REQ-0040.1; test
  src/game/JobBoard.test.ts)
  GIVEN a `job` mission with a bare `deadline` (multiplier 2) whose
  destination system the pilot has never visited
  WHEN the job board instantiates the job
  THEN the deadline resolves to today + 2 × the estimate, and the
  rendered description carries no `<date>`.
- Scenario: an unreachable leg counts −1 (REQ-0040.1; test
  src/data/UniverseData.test.ts)
  GIVEN a synthetic universe in which the destination has no full-chart
  path
  WHEN the trip estimate runs
  THEN the leg counts −1 and the deadline still resolves.
- Scenario: a multiplier-only payment (REQ-0040.2; test
  src/game/JobBoard.test.ts)
  GIVEN a job whose on-complete action carries `payment 0 160`
  WHEN the job instantiates on a chartable route
  THEN the payment is 160 × (estimate + 1) × payload ≠ 0, and
  `<payment>` fills.
- Scenario: the stopover list fills before accept (REQ-0040.3; test
  src/game/JobBoard.test.ts)
  GIVEN a job whose destination filter picks a stopover
  WHEN the job list renders before the pilot accepts
  THEN `<stopovers>` / `<planet stopovers>` carry the picked names,
  never the raw placeholder.
- Scenario: a pointer on an unvisited system (REQ-0040.4; test
  src/ui/MapScreen.test.ts)
  GIVEN an accepted mission whose destination system is unvisited
  WHEN the star map draws
  THEN the destination pointer draws at that system's position.

## Tasks

- [ ] The full-chart trip estimate (greedy walk, −1 legs) in
      UniverseData.ts, wired through computeMissionJumps (REQ-0040.1/.2)
- [ ] The list substitutions filled at instantiate/offer time — jobs and
      story offers alike, after origin waypoint resolution
      (REQ-0040.3)
- [ ] The seen filter dropped from the map's marker selection
      (REQ-0040.4)
- [ ] `<origin>` filled from the player's planet at render (REQ-0040.5)
- [ ] Tests and the LIMITS.md / PARITY.md upkeep

## Tests

src/data/UniverseData.test.ts (REQ-0040.1/.2 — the estimate over the
real galaxy and a synthetic unreachable case), src/game/JobBoard.test.ts
(REQ-0040.1/.2/.3 — the job-board instantiation end to end),
src/ui/MapScreen.test.ts (REQ-0040.4 — the marker selection),
src/game/MissionText.test.ts (REQ-0040.5 — the `<origin>` fill).

## Deviations

- Units: the reference's estimate accumulates travel DAYS
  (DistanceMap::Days); this build accumulates full-chart hyperlane HOP
  counts — the repo's standing jump-count reduction (docs/LIMITS.md,
  "base + multiplier × jumps"). The deadline shape (today + base +
  multiplier × estimate) is the reference's.
- The accept-time re-capture of the list substitutions stays: it is
  idempotent, and the job-board accept path has no offer surface of its
  own to hang the capture on.
- The SPEED sort rung now reads the full-chart estimate (expectedJumps)
  instead of the charted-route count — a consequence of REQ-0040.1, the
  reference sorting on its own full-chart CalculateJumps value.