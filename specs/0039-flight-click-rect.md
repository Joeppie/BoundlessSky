# SPEC-0039 — The click's inversion rides the rect the camera drew with

Status: accepted — the reviewing session (ses_d8f93409, 2026-12-13) recorded
an approve review; the merge session re-gated the rebased tip 2026-12-16
(conformance:full fails=0). Issue #86 (recorded by the owner lane from the PR #85
diagnosis, 2026-12-13): the flight screen's missed-click snap (SPEC-0036)
inverted the click against the element's LIVE rect while the camera transform
drew against the CACHED viewport rect (`mapRect`, cached at scene build and on
window resize); the two disagree whenever layout moves the element without a
window resize — the diagnosis measured ~6.4×3.6 px on the owner's machine —
and clicks landed inconsistently against what the camera draws. The fix is
mechanical — one consistent rect source. Whether the cache itself should be
kept fresh against layout changes without a resize event is a design decision
beyond that consistency, left to the owner (the PR comment on issue #86).
Pin: agentic-stack@d384092
(docs/STACK.md's recorded pin, 2026-12-11).

Parity rows: docs/PARITY.md's "Flight movement + commands" row (the click-snap
area SPEC-0036 cites). The reference's UI draws and clicks against one window
rect — the split is impossible there; the cache is the port's artifact (a
per-frame getBoundingClientRect forces a synchronous layout), so the
consistency requirement is internal to the port.

Reference: endless-sky v0.11.4 (the pinned submodule): the reference's
click-to-world mapping runs against the same window rect the camera uses — one
rect, no cache. No reference line numbers: the requirement pins the port's
internal consistency, which has no reference counterpart.

## Requirements

Each requirement is one sentence, EARS-style (WHEN ... THE SYSTEM SHALL ...),
with its own ID. Tasks, scenarios, tests and commits cite these IDs. IDs are
never reused; a withdrawn requirement keeps its ID with a withdrawn note; it
is never deleted.

- REQ-0039.1 WHEN the flight view inverts a click to a world point (the
  missed-click snap's screen→world conversion, SPEC-0036) THE SYSTEM SHALL
  invert against the same viewport rect the camera transform draws against
  (the cached `mapRect`) — the click's world position stays consistent with
  the drawn geometry even when the element's live rect disagrees with the
  cache.

## Scenarios

Each scenario is GIVEN-WHEN-THEN, cites a requirement ID and the test that
executes it. Human review time goes to this section, not the code.

- Scenario: the inversion follows the drawn rect, not the live rect
  (REQ-0039.1; test e2e/nearest-click.spec.ts)
  GIVEN the flight view with the element's live rect forced to disagree with
  the camera's cached rect (inline styles; no window resize fires)
  WHEN the snap path inverts a click point
  THEN the world point equals the inversion against the camera's own rect —
  the live-rect inversion (the defect) shifts it by the rect delta over the
  zoom.

## Tasks

- [x] `snapToNearestTargetable` inverts through the cached `mapRect`,
  extracted as `clickWorldPoint` shared with the debug probe (REQ-0039.1).
- [x] The `debugClickWorldPoint` hook (FlightScreen + the Game.ts pass-through)
  and the e2e regression test (REQ-0039.1).

## Tests

- e2e/nearest-click.spec.ts (tier: fast) — the regression above (REQ-0039.1).
- src/ui/FlightScreen.test.ts — the pure inversion's pinning stands unchanged:
  REQ-0039.1 changes which rect the call site passes, not `cameraPointToWorld`'s
  math (REQ-0039.1).

## Deviations

- The reference has no cache/live split — one window rect serves draw and
  click. The port caches the rect to avoid a per-frame synchronous layout
  (FlightScreen's `cacheMapRect`); REQ-0039.1 makes the click ride the
  camera's source. Keeping the cache fresh against layout changes without a
  window resize (ResizeObserver or a change-detected re-cache) is the owner's
  call — flagged in the PR comment on issue #86, not decided here.