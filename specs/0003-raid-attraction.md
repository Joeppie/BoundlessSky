# SPEC-0003 — Raid attraction band parsing

Status: accepted — owner decision 2026-12-07 (the hold pending the debt
cleanup was revisited; merge instruction given the same day).
Pin: agentic-stack@15b6920 (template unchanged since its re-copy at
c1672be).

Parity rows: `docs/PARITY.md` — "Politics: reputations, attitudes, raids"
(the raid entry arithmetic is a ported claim: "raid parties enter on the
cargo-space attraction with the reference's message"; the band below is the
part of that arithmetic the port reads from data).

Reference: `source/RaidFleet.cpp` — constructor (:27-30: minAttraction
first, maxAttraction second), `RaidFleet::Load` (:34-48: `Value(valueIndex
+ 1)`, default 2, is the minimum attraction; `Value(valueIndex + 2)`,
default 0, is the maximum; the defaults apply only when the token is
absent — `node.Size() > (valueIndex + 1)`); `source/RaidFleet.h` (:27);
`source/PlayerInfo.cpp` — `RaidFleetAttraction` (:1558-1593: the max gate
`MaxAttraction() > 0 && factors.first > MaxAttraction()` → 0 at
:1569-1570; then `.005 * (attraction − deterrence − MinAttraction())` at
:1572; clamped to [0, 1] at :1592); `source/DataNode.cpp` — `Value(int)`
(:121-131: an out-of-range or non-numeric token reads as 0, traced). Data:
`data/map systems.txt` (five systems carry `raid "Unfettered Hai Space
Raid" 20` — the reference reads 20 as the minimum), `data/governments.txt`
(`raid "pirate raid"` at :531 with no numbers; `raid "Large Plundering
Unfettered" 8` at :850). Port: `src/game/System.ts` (system raid lines),
`src/data/GovernmentData.ts` (government raid lines), `src/game/Fleets.ts`
(`raidAttraction` consumes the band).

## Requirements

- REQ-0003.1 WHEN parsing a `raid` line — a system's own lines
  (System.ts) or a government's (GovernmentData.ts) — THE SYSTEM SHALL
  read the first attraction number as the minimum attraction and the
  second as the maximum attraction (RaidFleet.cpp:45-47), in both parsers.
- REQ-0003.2 WHEN a raid line carries no attraction numbers, THE SYSTEM
  SHALL apply the reference's defaults: minimum 2, maximum 0
  (RaidFleet.cpp:46-47). A maximum of 0 means no ceiling: the reference's
  max gate fires only when `MaxAttraction() > 0` (PlayerInfo.cpp:1569).
- REQ-0003.3 WHEN a raid line states an attraction number explicitly —
  including 0 — THE SYSTEM SHALL use the stated value rather than the
  default: the reference's defaults apply only to an absent token
  (RaidFleet.cpp:46-47). WHEN the stated token is not a number, THE
  SYSTEM SHALL warn and read 0 (DataNode.cpp:126-131). WHEN a raid line
  carries no fleet name, THE SYSTEM SHALL warn and skip the line (the
  parsers' shared malformed-line discipline).
- REQ-0003.4 WHEN computing a raid's per-roll probability, THE SYSTEM
  SHALL block above a positive maximum, then scale the attraction below
  the minimum: 0.005 × (fleet attraction − minimum attraction)
  (PlayerInfo.cpp:1569-1572; deterrence is not modeled — docs/LIMITS.md).
  The reference clamps the result to [0, 1] (:1592); the port's callers
  reach the same behavior without the clamp — a non-positive result is
  skipped and a result above 1 always fires (Traffic.ts raid entry,
  Cheats.ts raidStatus), so the clamp is not repeated in
  `raidAttraction`.

## Scenarios

- Scenario: bare raid line (REQ-0003.2; tests
  src/data/SystemData.test.ts, src/data/GovernmentData.test.ts)
  GIVEN `raid "pirate raid"` with no numbers — the shape the real
  governments.txt carries
  WHEN parsed
  THEN minAttraction is 2 and maxAttraction is 0 (no ceiling).
- Scenario: two-number raid line (REQ-0003.1; test
  src/data/SystemData.test.ts)
  GIVEN `raid "Heavy Raiders" 8 2`
  WHEN parsed
  THEN minAttraction is 8 and maxAttraction is 2 — the first number is the
  floor, the second the ceiling (RaidFleet.cpp:45-47).
- Scenario: stated zero (REQ-0003.3; test src/data/SystemData.test.ts)
  GIVEN `raid "Zero Floor" 0 5`
  WHEN parsed
  THEN minAttraction is 0 (stated, not defaulted to 2) and maxAttraction
  is 5.
- Scenario: the band gates (REQ-0003.4; test src/game/Fleets.test.ts)
  GIVEN a raid with min 2, max 0 and a player with fleet attraction a
  WHEN raidAttraction runs
  THEN the result is ≤ 0 at and below the floor — below it the port
  returns the negative scaled value, no clamp; the callers skip
  non-positive results (Traffic.ts:734-735, Cheats.ts:135-136) — and
  0.005 × (a − 2) above it; a raid with a positive maximum blocks any
  attraction above it and scales below it.
- Scenario: one-number raid line in the real data (REQ-0003.1,
  REQ-0003.2; test src/data/GovernmentData.test.ts)
  GIVEN the real governments.txt line `raid "Large Plundering
  Unfettered" 8` (government "Hai (Unfettered)", :850)
  WHEN parsed
  THEN minAttraction is 8 and maxAttraction is 0 (absent-token default).
- Scenario: malformed raid lines (REQ-0003.3; tests
  src/data/SystemData.test.ts, src/data/GovernmentData.test.ts)
  GIVEN a `raid` line with no fleet name, and one whose attraction token
  is not a number
  WHEN parsed
  THEN the no-fleet line is skipped with a warning, and the non-numeric
  attraction reads as 0 with a warning (DataNode.cpp:121-131).

## Tasks

- [x] Swap the parse order in System.ts and GovernmentData.ts; drop the
  `|| default` coercions; reorder the two interfaces min-first
  (REQ-0003.1, REQ-0003.2, REQ-0003.3)
- [x] Correct the band descriptions in the System.ts, GovernmentData.ts
  and Fleets.ts comments (REQ-0003.1, REQ-0003.4)
- [x] Re-anchor the parser tests to the reference's order, defaults and
  the stated-zero case (REQ-0003.1-3)
- [x] Re-anchor the raidAttraction band test to reference-shaped values
  (REQ-0003.4)
- [x] mutation survivors triaged (2026-12-07): the changed-hunk survivors
  closed with four fix seeds — the no-fleet warning and the non-numeric
  token path in both parsers, and the real-data one-number oracle
  (REQ-0003.3); the pre-existing survivors in unchanged code are recorded
  in docs/feedback-log.md, out of this change set's scope
- [x] review round 1 findings addressed (2026-12-07): the feedback-log
  mutation entry corrected to Stryker's raw score (308/433 = 71.13%,
  timeouts counted as detected per mutation-testing-metrics); the
  band-gates scenario reworded to the ≤ 0 boundary the port actually
  returns, with the below-floor assertion added (REQ-0003.4)

## Tests

- src/data/SystemData.test.ts — raid line parsing: bare, two-number,
  stated zero, no-fleet warning, non-numeric token (REQ-0003.1-3)
- src/data/GovernmentData.test.ts — the real governments.txt raid lines:
  the bare pirate line (REQ-0003.2), the one-number Hai (Unfettered) line
  (REQ-0003.1-2), and the malformed-line warnings (REQ-0003.3)
- src/game/Fleets.test.ts — raidAttraction floor and ceiling gates
  (REQ-0003.4)

## Deviations

none — deterrence stays unmodeled as recorded in docs/LIMITS.md
(:233-239); the [0,1] clamp equivalence is recorded in REQ-0003.4, not a
deviation.