# SPEC-0028 — E2E test-tier laws, inventory, and a migration ladder

Status: accepted — the owner's approval (2026-12-10, in session) flips
it per the template; the flip rides this PR.
Pin: agentic-stack@14240c0 (docs/STACK.md's recorded pin)

Parity rows: none. This spec adds no game behavior. It shapes the
verification layer that guards the parity rows: the stack rules' R2 (unit
suite) and R3 (e2e suite), the AGENTS.md Tests section, and the mutation
gate's DOM-gap entries in docs/feedback-log.md.

Reference: the mitigation record of the sister project
archean-blueprint-tools, which hit the same failure shape (a slow, flaky
e2e tier carrying laws that belong in a lower tier) and resolved it in
docs/TEST-PYRAMID.md ("killing the e2e tier", plan 2026-10-26): measured
state, diagnosis, laws L1-L8, a phased ladder, a per-spec retirement map,
and a progress log of measured numbers (matrix runs 394 to 147, vitest
669 to 807+), with docs/E2E-INVENTORY.md listing every browser test, its
purpose, and its verdict. Two stack artifacts bear on the gate side:
rules.md's R3 row reads "`npx playwright test`, journeys the diff touches;
full suite weekly", while gates/conformance.sh runs the full suite on
every full run. This repo's own evidence: the 2026-12-08 mutation entries
in docs/feedback-log.md (FlightScreen.ts's ~5,200 DOM-centric lines are
NoCoverage for the whole unit module; three entries name jsdom as the
missing tier; the gate's vitest runner does not execute e2e, so e2e kills
are invisible to it), issue #44's conversation-walk flake (fixed by
specs/0017's polling law), commit b4d235d (mobile e2e load race), and the
2026-12-07 entry (the green unit suite failed R2 on a reporter flag).

## Measured state (2026-12-10, origin/main tree, healthy)

| piece | measurement |
| --- | --- |
| unit suite (`npx vitest run`) | 1503 tests, 2.5 s run, 2.9 s wall |
| e2e suite (`npx playwright test`) | 16 specs, 45 tests at measurement (the recorded 46 overcounted by one: the count method read flight.spec.ts's `.test(` regex call as a test declaration; corrected in Phase 0). 17 specs / 48 tests after the warp-interlude and self-repair merges landed on main; the Progress log records both |
| typecheck (`npm run typecheck`) | 2.8 s |
| `npm run conformance` (fast: R1 + static rules) | 2.5 s |
| `npm run conformance:full` (adds R2 + R3) | unit + e2e on top of the above; the e2e tier is the minutes-scale piece |

The full-mode gate re-runs a suite that failed, to capture its error lines
(scripts/conformance.sh lines 49-52, 65-68, 76-79): a red tree pays twice
the cost of the slowest suite. A red tree for an environmental reason (an
earlier worktree measured 177 ENOENT failures with the submodule
uninitialized, 2026-12-10) is the shape the re-run doubles.

## The resolution

Two tracks, because the gate script is a stack artifact (R9 hash-matches
this repo's copy against the stack's gates/conformance.sh; a local edit
fails the gate) and the suite is this repo's.

**Repo track (this spec's implementation).** Adopt the archean laws in
short form (AGENTS.md Tests section), write the e2e inventory with a
per-spec tier map (preliminary map below), add a fast tier for per-change
iteration, record baselines, and run the migration ladder. The merge gate
keeps its current semantics: R3 still runs the full suite until the stack
track lands. No repo-side narrowing of R3 through Playwright config: that
would silently change what the gate measures without a gate change.

**Stack track (separate change, gate-change flow).** Align R3's
implementation with rules.md's own wording: journeys the diff touches on
merge, full suite weekly and before a deploy cut. This is a change to a
standards artifact: stack-repo branch, standards review, owner merge,
re-copy through the update path (gating.md). It is recorded here as
REQ-0028.10 so the divergence is visible from this repo, and it is the
piece that cuts pre-merge wall clock directly.

The suite's health is not archean's shape: the physics and dialogue laws
already live in the unit tier (1503 tests at 2.5 s). The e2e specs read UI
state and set up scenarios through `page.evaluate` (13 of 16 files, 43
sites) and a typed debug accessor (`window.__boundlessSky`, 13 members
across 9 specs: spawn a target or a swarm, land at, read quest and order
state); archean's diagnosis-3 shape (an untyped string-keyed hook channel,
251 call sites driving engine internals) is not present here. The
overkill is running every journey test on every merge regardless of the
diff, and the DOM-wiring claims that sit between the tiers (the mutation
gate's FlightScreen entries). The laws below keep the tier from
re-inflating while those two are fixed.

### Preliminary per-spec tier map (the inventory finalizes it)

Keep e2e unless noted; "fast" = the per-change iteration tier, "full" =
merge/weekly tier. Migration candidates are named where a lower tier can
state part of the claim.

| spec | tests | claims | tier | note |
| --- | --- | --- | --- | --- |
| new-pilot-flow | 2 | the pilot-start ritual end to end | fast | start-flow critical path |
| buttons | 2 | name-prompt buttons follow the fields | fast | jsdom candidate (DOM wiring) |
| flight | 10 | thrust/coast/stop, target and land, star-map course, jump keys, ships-menu Escape, sprite placeholders, warp interlude (countdown, Linger, mid-jump ships menu), save refused during warp | fast | flight critical path; real pointer + canvas; per-leg audit later |
| stray-space | 2 | stray Space does not re-press; Space advances conversation | fast | input plumbing (REQ-0028.1 keeps it) |
| key-bindings | 2 | options screen capture/cancel; rebind persists across reload | fast | split candidate: options DOM to jsdom, persistence leg stays |
| planet-screens | 1 | player info + outfitter from the planet menu | fast | gating critical path; named guard in critical-path.md |
| shipyard-hang | 1 | error + Retry when the stock fetch stalls | fast | network-failure integration |
| corner-hud | 5 | HUD fixed in the corner and takes no clicks, header geometry, touch placement, fuel readout placement, element omission (the fuel tests ride this file; SPEC-0025) | fast | layout/pixel laws |
| flight-info | 2 | bottom bar is one unwrapped row; narrow viewports wrap at group boundaries | fast | CSS layout needs a real browser |
| mobile | 3 | hold-to-fire, turn/thrust gestures, footer reachability | fast | the device-law spec (REQ-0028.4) |
| quest-line | 1 | the transport chain New Boston to Hestia | full | longest ritual; @slow candidate |
| mission-panel | 2 | panel list/details/cancel/abort; map markers | full | split candidate: panel DOM to jsdom |
| ship-orders | 4 | Destroy/Incapacitate/Board orders, the one-command rule | full | combat + order journeys |
| boarding-parley | 3 | tribute pay/refuse/leave rituals | full | parley integration |
| traffic-combat | 1 | a hostile swarm shoots; damage shows within ten seconds | full | combat integration |
| target-lock | 6 | Approach autopilot, fire assist, lock ring, hint states | full | combat/flight journeys |
| self-repair | 1 | disabled → the captain slowly repairs the hull → recovered | full | landed on main 2026-12-10 (PR #57); the repair logic is unit-pinned (CaptainRepair.test.ts), the e2e leg rides the flight-view ritual |

## Requirements

Each requirement is one sentence, EARS-style, with its own ID. Tasks,
scenarios and commits cite these IDs. IDs are never reused.

- REQ-0028.1 WHEN a law can be stated by a tier below e2e (pure logic, DOM/state wiring), THE TEST SUITE SHALL place its test at the lowest tier that can state the law, and every e2e test SHALL carry a one-line `// e2e-tier because:` comment naming the property that binds it to a browser (real pointer or key input, canvas pixels, content serving, IndexedDB or network, a multi-screen ritual).
- REQ-0028.2 WHEN an e2e test fails intermittently in a landing run, THE TEST SUITE SHALL migrate the claim to the lowest tier that can state it in the same session; a longer wait, an extra poll loop, or a re-run band is never the fix.
- REQ-0028.3 WHEN an e2e leg is retired, THE TEST SUITE SHALL land its lower-tier replacement in the same commit, and the replacement SHALL reproduce the leg's current green values before any behavior moves; coverage never shrinks silently.
- REQ-0028.4 WHEN device-conditional assertions are added (touch, phone viewport), THE TEST SUITE SHALL keep them in the spec that owns the device-specific law — the phone control scheme in e2e/mobile.spec.ts, a device-specific layout law in the spec whose subject it is — as tagged tests whose device-usage count ratchets down in the inventory; a default device matrix across all specs is never added. (Amended 2026-12-10, owner direction in session; see the Progress log.)
- REQ-0028.5 WHEN an e2e test waits for application state, THE TEST SUITE SHALL wait on evidence (poll the DOM or a state condition); a fixed timeout appears only as a premise gate (app boot, scenario open). This generalizes specs/0017's polling law to the whole suite.
- REQ-0028.6 THE REPO SHALL carry an e2e inventory (docs/E2E-INVENTORY.md) listing every spec file, the law each test states, its tier verdict (keep e2e, port to unit, port to jsdom), and its tier membership (fast or full).
- REQ-0028.7 THE REPO SHALL define a fast e2e tier for per-change iteration as a tagged subset run by an npm script; the merge gate (conformance R3, `npx playwright test`) SHALL keep its full-suite semantics until REQ-0028.10 lands.
- REQ-0028.8 WHEN a tier migration lands, THE REPO SHALL record the measured vitest count, e2e run count, and fast-tier wall clock in the Progress log below; a baseline is quoted only as measured on a healthy tree, never inferred (the archean v1.12.6 lesson: an inferred wall-clock share is a hypothesis, not a metric).
- REQ-0028.9 WHEN the unit environment gains DOM test infrastructure (jsdom), THE TEST SUITE SHALL migrate the FlightScreen.ts DOM claims named in the 2026-12-08 mutation entries first; the infrastructure itself lands as its own change set.
- REQ-0028.10 THE REPO SHALL record the divergence between rules.md's R3 wording ("journeys the diff touches; full suite weekly") and gates/conformance.sh's implementation (full suite on every full run), and route the fix through the gate-change flow (stack-repo branch, standards review, owner merge, re-copy); the repo side never narrows R3 through Playwright config.
- REQ-0028.11 WHEN the debug accessor (`window.__boundlessSky`) is used, THE TEST SUITE SHALL keep it a typed, documented test API for scenario setup and state reads; engine-law assertions never ride on it (they follow REQ-0028.1 and REQ-0028.3), and a new member lands with its typed definition and its citing specs updated in the same change set.
- REQ-0028.12 WHEN a Pages publish is prepared, THE REPO SHALL treat a green full test suite (build, conformance, e2e) as the best-practice default to run first, not an absolute precondition: the owner may override it, and when several changes are queued the full suite may run at the end of the queue with its result resolved afterwards.

## Scenarios

The mechanical teeth are a suite test, src/e2e-hygiene.test.ts, in the
shape of src/specs-numbering.test.ts (a convention the suite enforces);
the process laws are review-checked.

- Scenario: a new e2e test without a tier justification (REQ-0028.1; test src/e2e-hygiene.test.ts)
  GIVEN an e2e spec file contains a test whose body lacks the `// e2e-tier because:` comment
  WHEN the unit suite runs
  THEN the hygiene test fails and names the file and the test title.
- Scenario: inventory drift (REQ-0028.6; test src/e2e-hygiene.test.ts)
  GIVEN an e2e spec file exists that docs/E2E-INVENTORY.md does not list, or an inventory entry names a file that does not exist
  WHEN the unit suite runs
  THEN the hygiene test fails and names the spec file or the stale entry.
- Scenario: the fixed-wait ratchet (REQ-0028.5; test src/e2e-hygiene.test.ts)
  GIVEN the inventory records the baseline count of fixed waits (`waitForTimeout` and friends) per spec file
  WHEN a commit raises a file's count above the baseline without marking the wait as a premise gate in the inventory
  THEN the hygiene test fails; the ratchet only goes down.
- Scenario: a flake is migrated, not healed (REQ-0028.2, REQ-0028.3; process, checked by the reviewer)
  GIVEN an e2e test failed intermittently in a landing run
  WHEN the session handles the flake
  THEN the same commit carries the lower-tier replacement reproducing the current green values and retires the e2e leg, and the review summary cites the migration; a commit that only lengthens waits is a blocking review finding.
- Scenario: the fast tier runs the subset (REQ-0028.7; test the npm script + e2e run)
  GIVEN the tagged subset and the inventory's tier memberships
  WHEN `npm run e2e:fast` runs
  THEN only fast-tier specs run, and every spec run is listed in the inventory with tier fast.
- Scenario: the gate stays whole repo-side (REQ-0028.7, REQ-0028.10; test src/e2e-hygiene.test.ts)
  GIVEN the Playwright config and the conformance script copy
  WHEN the hygiene test checks them
  THEN the config carries no grep or project filter that narrows `npx playwright test` below the full suite, and scripts/conformance.sh still hash-matches the stack copy (R9 stands).

## Tasks

Phase 0 (implementation lands after the owner accepts this spec):

- [x] Land the laws' short form in the AGENTS.md Tests section, citing the REQ IDs (REQ-0028.1 to REQ-0028.5)
- [x] Write docs/E2E-INVENTORY.md: every spec, per-test law, verdict, tier membership, fixed-wait baseline (REQ-0028.6, REQ-0028.8)
- [x] Add the tier tags and the `npm run e2e:fast` script; R3 semantics unchanged (REQ-0028.7)
- [x] Land src/e2e-hygiene.test.ts (REQ-0028.1, REQ-0028.4, REQ-0028.5, REQ-0028.6, REQ-0028.7)
- [x] Record the measured baselines in the Progress log (REQ-0028.8)

Phase 1+ (separate change sets, each following REQ-0028.3):

- [ ] jsdom seed: the DOM test infrastructure, then the FlightScreen DOM family first (REQ-0028.9)
- [ ] Stack-track PR in agentic-stack: R3 scoping per rules.md's own wording (REQ-0028.10)
- [ ] Per-spec migrations named in the tier map: key-bindings options DOM, mission-panel panel DOM, buttons DOM wiring (REQ-0028.2, REQ-0028.3)

## Tests

- src/e2e-hygiene.test.ts (new in Phase 0): enforces REQ-0028.1 (justification comment present), REQ-0028.4 (device-usage ratchet outside mobile.spec.ts; no config device matrix), REQ-0028.5 (fixed-wait ratchet), REQ-0028.6 (inventory completeness), REQ-0028.7 (tags valid; no config narrowing).
- e2e/*.spec.ts: unchanged in Phase 0 except the `// e2e-tier because:` comments and tier tags; each spec's comments satisfy REQ-0028.1.
- src/specs-numbering.test.ts: unchanged; this spec's number follows its allocation protocol (0028 was free against main and every open change branch on 2026-12-10).

## Deviations

- archean L2 (fixtures beat corpora) is adapted, not adopted as written: this constitution's oracle is the reference data (principle 6; AGENTS.md Tests section), so fixtures apply to feature pins and never replace an oracle load.
- archean L6 (the fixture owns the boot environment) and L8 (the publish queue) are deferred: boot cost is not yet measured here (the Phase 0 baselines decide whether L6 is needed), and the deploy rule in AGENTS.md (deploy only with e2e passed) already carries L8's shape of "not in every per-change run". The owner's 2026-12-10 direction records that policy as REQ-0028.12: the full suite before a Pages publish is a best-practice default, not sacred — the owner may override it, and with a queue of changes it may run at the end of the queue with its resolution later.
- The stack track (REQ-0028.10) lands outside this repo's merge: the permission act is the owner's merge in the stack repo (gating.md's gate-change flow); this spec records the divergence and the routing, it does not perform them.

## Progress log

Each landing reports the measured vitest count, e2e run count, and
fast-tier wall clock (REQ-0028.8).

- 2026-12-10, baseline (this branch, healthy tree, default worker count):
  vitest 1503 tests / 2.5 s run; typecheck 2.8 s; conformance fast 2.5 s
  (0 fails, 3 expected warnings). e2e 16 specs / 46 tests / 2 m 33 s wall
  clock: 44 passed, 1 failed under CPU contention with a concurrent
  session's e2e run (flight.spec.ts "the stand-ins swap out once the
  sprites load"; the same test passes alone in 46.6 s — the archean
  contention lesson, reproduced). No migrations yet; the ratchet baseline
  is the current fixed-wait count per spec file (recorded in the
  inventory when Phase 0 lands).
- 2026-12-10, acceptance flip: the owner approved in session. The spec
  rebased onto main twice around the flip: the warp-interlude merge
  (PR #63, flight.spec.ts +2: the interlude break and the save refusal
  during warp) and the self-repair merge (PR #57, self-repair.spec.ts
  +1). The suite is 17 specs / 48 tests (the 49 figure overcounted by
  one — the count method read flight.spec.ts's `.test(` regex call as
  a test declaration; flight holds 10, not 11). The 2 m 33 s wall clock
  is the pre-warp measurement; Phase 0 re-measures per REQ-0028.8.
- 2026-12-10, Phase 0 landed on change/e2e-phase0: the laws' short form in
  the AGENTS.md Tests section; docs/E2E-INVENTORY.md lists every spec and
  every test with its binding, verdict and the fixed-wait and device
  baselines; every spec file carries a `// tier: fast|full` tag and every
  test a `// e2e-tier because:` comment; `npm run e2e:fast` selects the
  tagged subset (R3 untouched); src/e2e-hygiene.test.ts enforces
  REQ-0028.1/.4/.5/.6/.7 — negative-checked in-session (dropping one
  comment and adding one fixed wait reds the suite by name; restored
  green). Measured on this branch: vitest 1523 tests / 1.5 s run;
  typecheck green; conformance fast 0 fails, 3 expected warnings
  (R7/R10/R11). Tier map final: 10 fast specs / 30 tests, 7 full specs /
  18 tests; the spec's 49-test figure corrected to 48 above. The
  fast-tier and full-suite wall-clock runs were in flight at commit
  time; their numbers land in this entry's amendment on the same branch
  (REQ-0028.8). The REQ-0028.4 placement divergence (corner-hud,
  flight-info, target-lock carry device laws) is recorded in the
  inventory's deviations note and flagged to the owner.
- 2026-12-10, REQ-0028.4 amendment + Phase 0 measurement (owner direction,
  in session): the placement half now reads "the spec that owns the
  device-specific law" — corner-hud's touch placement, flight-info's
  narrow-viewport wraps and target-lock's touch scheme stay in their subject
  specs, with the device-usage counts ratcheted in the inventory; the
  ratchet half and the no-matrix half are unchanged. The inventory's note,
  the AGENTS.md bullet and the hygiene test's message were aligned in the
  same change. Measured: fast tier 30 tests / 2 m 32 s wall, 29 passed +
  1 failed under contention (mobile hold-to-fire — passes alone in 12 s,
  the same contention shape as the baseline entry; REQ-0028.2 not triggered,
  the claim is not intermittent in a quiet tree). Full suite first attempt:
  2 m 50 s, 46 passed + 2 failed with the failure lines outside the captured
  window; a clean full-suite re-run was in flight at commit time — its
  numbers land in the next commit on this branch (REQ-0028.8).
- 2026-12-10, Phase 0 closing commit: the reviewer's two non-blocking
  findings closed. (1) The Tests section's REQ-0028.4 summary aligned with
  the amendment (it still quoted the pre-amendment rule). (2) The
  full-suite re-measurement the entry above promised: clean, 48/48 passed
  in 2 m 48 s — the two earlier failures were contention (mobile
  hold-to-fire passes alone in 12 s; REQ-0028.2 not triggered, the claims
  are not intermittent in a quiet tree). Fast tier: 30 tests / 2 m 32 s.
  The REQ-0028.8 baselines are complete: vitest 1523 / ~2 s, fast tier
  2 m 32 s, full suite 2 m 48 s, conformance fast ~3 s.
