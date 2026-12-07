# SPEC-0002 — Depreciation and sale values

Status: accepted — retroactive, written after the code exists; accepted by
the owner 2026-12-07 at the review of change/depreciation-survivors
(spec-conventions.md lifecycle).
Pin: agentic-stack@15b6920 (template unchanged since its re-copy at
c1672be).

Parity rows: `docs/PARITY.md` — "Shipyard: buy + sell" (the depreciated
proceeds), "Outfitter: buy/install + sell" (the depreciated refunds).

Reference: `source/Depreciation.cpp` — `Depreciate(int age)` (:363-375),
`DefaultDepreciation` (:381-384), `Value` overloads (:232-299, the int64
return), `MaxAge`/`GracePeriod` (:37-50); the "Default" gamerules preset,
`data/gamerules.txt` (depreciation min 0.25, grace period 7, daily 0.997,
max age 1000). Port: `src/game/Depreciation.ts`.

## Requirements

- REQ-0002.1 WHEN an item with a purchase record is sold, THE SYSTEM SHALL
  pay its depreciated value: the depreciated fraction of its cost, from
  the item's age in days (today − day bought).
- REQ-0002.2 WHEN the age is at or below the grace period (7 days), THE
  SYSTEM SHALL pay full value.
- REQ-0002.3 WHEN the age is past the grace period and below MaxAge, THE
  SYSTEM SHALL apply the reference's decay: the daily factor (0.997)
  raised to the effective age (age − grace), times the linear taper
  (MaxAge − effective age) / MaxAge, scaled between the minimum
  fraction and full value (Depreciation.cpp:371-374). MaxAge is the
  max-age gamerule plus the grace period, 1000 + 7 = 1007
  (Depreciation.cpp:47-50; REQ-0002.4).
- REQ-0002.4 WHEN the age reaches or passes max age (1007 days: the
  reference's MaxAge is max age 1000 + grace 7, Depreciation.cpp:47-49),
  THE SYSTEM SHALL pay the minimum fraction (0.25), and every older age
  pays the minimum too.
- REQ-0002.5 WHEN an item has no purchase record, THE SYSTEM SHALL pay
  the minimum fraction regardless of today — the player-side default
  (DefaultDepreciation, Depreciation.cpp:381-384): an item the player did
  not acquire through a shop never had a record, and is not a young item.
- REQ-0002.6 THE SYSTEM SHALL truncate the sale value toward zero, as the
  reference's int64 return does (Depreciation.cpp:269-300).
- REQ-0002.7 THE SYSTEM SHALL use the reference's Default gamerules
  constants — min 0.25, grace 7, daily 0.997, max age 1000 — pinned the
  same way OUTFIT_CATEGORIES is pinned; loading gamerules.txt is
  Milestone 4.

## Scenarios

- Scenario: full value within the grace period (REQ-0002.2; test
  `src/game/Depreciation.test.ts`)
  GIVEN an item bought at most 7 days ago
  WHEN it is sold
  THEN the proceeds equal the full cost

- Scenario: the taper (REQ-0002.1, REQ-0002.3; test
  `src/game/Depreciation.test.ts`)
  GIVEN an item bought 8 to 1006 days ago
  WHEN it is sold
  THEN the proceeds are the decayed fraction, strictly above the minimum
  until max age

- Scenario: the minimum at and beyond max age (REQ-0002.4; test
  `src/game/Depreciation.test.ts`)
  GIVEN an item at least 1007 days old
  WHEN it is sold
  THEN the proceeds are the truncated minimum (0.25 × cost)

- Scenario: no record (REQ-0002.5; test `src/game/Depreciation.test.ts`)
  GIVEN an item with no purchase record, on any day
  WHEN it is sold
  THEN the proceeds are the truncated minimum, not a young item's value

- Scenario: int64 truncation (REQ-0002.6; test
  `src/game/Depreciation.test.ts`)
  GIVEN a sale whose product is fractional (0.25 × 999)
  WHEN it is sold
  THEN the proceeds truncate toward zero (249)

## Tasks

- [x] the model implemented and verified against the reference (code on
      main; the parity rows' verifier columns)
- [x] the sale taper corrected to the reference's MaxAge divisor
      (2026-12-07; owner-directed after review escalation round 1 surfaced
      the drift; `Depreciation.ts:40`, the formula test re-anchored)
- [x] mutation survivors triaged (2026-12-07): the test gaps closed with
      fix-seed tests; the taper fix turned one "equivalent" mutant into a
      killable one, leaving one recorded equivalent (`docs/feedback-log.md`)

## Tests

`src/game/Depreciation.test.ts` — all five scenarios, unit level. No e2e
test exercises the arithmetic; the parity rows' e2e columns cover the
screens (buy/sell flows), the value model is pinned at unit level.

## Deviations

- The stock side of the reference's Depreciation is not modeled: the
  reference keeps per-day purchase bins and a planet resells the most
  depreciated items first (`Depreciation.cpp` isStock paths). A shop here
  buys back at the depreciated value and resells at full price — the stock
  side only matters for used stock, which this milestone does not have
  (the port's header comment; `docs/LIMITS.md`).
- The sale-side chassis-depreciation record stays absent (measured: no
  reader — the shipyard has no buy-back list), per the PARITY.md shipyard
  row.