# Review summary — SPEC-0010, the flagship's warp stretch (change/warp-stretch-effect)

Date: 2026-12-08
Reviewer: OpenChamber subagent session, basalt — independent of producer:
degraded (same model as the producer, fresh context; did not write the diff).
Only one agent model is available in this deployment, so an independent-model
review is not possible; recorded per constitution §10 (degrade honestly) and
review.md. Lane C: FlightScreen.ts matches the critical-path flight pattern
(conformance R8: "lane C; critical: movement/physics") — the owner reads the
full spec diff regardless of this artifact.
Read: the repo's AGENTS.md; the spec (specs/0010-warp-stretch-effect.md);
the full diff (`git diff main..HEAD`, hunk by hunk) and the three commits'
messages and trailers; the changed regions of src/ui/FlightScreen.ts (the
warpStretch block :728-768, the cache fields :5185-5186, refreshShipTransform
:5188-5223, hyperspacePct :2021-2024, updateWarpStreaks :2033-2074,
landingScale :4940-4944, advanceOneStep :4584-4600, beginJump/stepHyperspace
:4833-4899, beginLanding/stepLanding :4903-4937, engageLand :5077-5113,
engageJump :5152-5176, setWarpTarget :5598-5607, the arrival setup :1449-1469,
the ship group's class :1831); src/game/FlightSim.ts (facingUnit/buildUnitCache
:100-122, HYPERSPACE_ENTRY_STEPS/HYPERSPACE_ACCEL :844-846,
hyperspaceExitVelocity :898-899, STEP_SECONDS :370 + the rAF accumulator
:4549-4577); src/style.css (.flight-ship--warp); src/render/EffectsLayer.ts
(the layer claim); e2e/flight.spec.ts (the extended jump test); src/ui/FlightScreen.test.ts
(the four new distortion tests); docs/DESIGN.md §10, docs/LIMITS.md
("Hyperspace sequence"), docs/feedback-log.md (the new mutation entry),
docs/PARITY.md (the "Warp visuals + sound" and "Renderer" rows),
docs/review-log.md (format and precedent dispositions); the pinned reference
(endless-sky/ at 406661ebc, read-only — Engine.cpp :1161-1176, :1655-1675,
:1795-1825, :1828-1845, :620-640; source/Ship.cpp :2137-2160, :3019-3050,
:5260-5295, :2310-2330; source/shader/StarField.cpp :180-235; a whole-source
grep for 'skew'; the hyperspacePercentage/doFlash usage sweep); specs/TEMPLATE.md
and the pin claim (templates/spec.md at agentic-stack 6eff31d, diffed against
specs/TEMPLATE.md — byte-identical); the stack's constitution.md,
templates/review-summary.md, WAY-OF-WORKING.md; the global wording doc;
issue #5 and PR #20 on GitHub (fetched); the precedent artifacts
reviews/change-jump-key-parity.md (origin/change/jump-key-parity) and
reviews/change-hyperspace-exit-distance.md (format, severity vocabulary);
reports/mutation/mutation.json (parsed and recomputed, not re-run — see Gate
numbers). I did not read the producer's session output; the handover's claims
were treated as claims to verify, and every one I could check reproduces,
except the mutation record's equivalent-bucket count (finding 1).

Merge base: `77e8060` (main). Branch commits: `3a559f9` (the spec + the
implementation + the first e2e extension + the docs rows), `e76a4db` (the
jump test extended to pin fade/glow/scale + the spec's scenario/task lines),
`0130a8d` (the mutation-gate record in docs/feedback-log.md). All three carry
`Spec:` trailers (conformance R7 PASS). Working tree clean at review start
(HEAD 0130a8d). PR #20 (draft) carries the same commits and says "Addresses
issue #5 — not auto-closing".

Changed files (8, `git diff main..HEAD --name-only`): docs/DESIGN.md,
docs/LIMITS.md, docs/feedback-log.md, e2e/flight.spec.ts,
specs/0010-warp-stretch-effect.md, src/style.css, src/ui/FlightScreen.test.ts,
src/ui/FlightScreen.ts.

## What changed

The flagship's ship group in the flight view now carries a warp distortion
while the hyperspace phases run: the transform gains a shear (skewX) and a
two-argument scale (stretch along the heading — the group's local y after the
heading rotate — with a squeeze across), the group gains an opacity fade and
a glow class (a static CSS drop-shadow, toggled once per phase boundary).
The driver is the same hyperspace percentage the streak layer already uses
(hyperspacePct: 0→1 over the 100 entry frames, 1→0 over the exit
deceleration); the distortion is identity at the phase edges and the peak
constants at pct 1, via the new pure function warpStretch (four named
constants: 0.6 stretch, 0.18 squeeze, 5° shear, 0.22 fade). The writes are
change-detected per observable (transform, opacity, glow) — the file's
existing pattern. Traffic ships are unchanged. The reference has no
ship-sprite warp effect on jump entry or exit (verified line by line, below),
so this is a deliberate deviation beyond the reference, recorded as a new
DESIGN.md §10 row (status Proposed — owner confirmation pending at review)
with a LIMITS.md cross-note; the issue's open questions (skew strength and
duration, the arrival-flash preference, the SVG layer versus the effects
layer, NPC ships) stay with the owner and the PR decides none of them.

## What it affects

The flight view's presentation surface only, and only during the hyperspace
entry/exit phases: the flagship group's transform, opacity attribute and CSS
class while a phase runs. No sim, physics, movement, save-format, content or
deployment surface changes — the effect reads hyperspacePct (a render-side
quantity) and writes DOM attributes; the sim state is untouched. The CSS adds
one class (.flight-ship--warp) with a static filter. The e2e jump test is
extended (the same flow, new assertions); the unit suite gains four tests for
the distortion math. The DESIGN.md §10, LIMITS.md and feedback-log.md records
are updated with it. REQ-0010.4's frame-budget measurement stays open, as in
SPEC-0009 (the swarm harness measures the steady state and cannot see the
hyperspace phases; the spec's task list records the structural per-frame
cost).

## Spec agreement

agree. Checked requirement by requirement against the code:

- REQ-0010.1 (stretch along travel, shear, squeeze, ramp): warpStretch
  (:759-767) is identity at 0 and the peak constants at 1, clamped outside
  [0,1]; refreshShipTransform (:5199-5204) appends `skewX(...)` and
  `scale(across, along)` while pct > 0. The stretch is along the direction of
  travel: the group transform chain is translate → rotate(stepsToDegrees(
  facing)) → [landing scale] → skewX → scale(across, along), and after the
  rotate the group's local y axis lies along the facing — facingUnit(0) =
  (0, −1) in FlightSim's unit cache (x = sin, y = −cos, verified at
  FlightSim.ts:104-122), so the heading rotate puts local −y on the facing.
  The unit tests pin identity-at-0, peak-at-1, clamping and the monotonic
  ramp (FlightScreen.test.ts:402-443).
- REQ-0010.2 (fade + glow, same driver): the opacity attribute
  (warp.opacity = 1 − 0.22·p) and the glow class ride the same hyperspacePct
  as the streaks — updateWarpStreaks reads the same hyperspacePct()
  (:2035), and the CSS glow colour reads the streaks' (#cfe9ff →
  rgba(207, 233, 255)). ✓
- REQ-0010.3 (release + first-frame arrival): when the phase clears,
  hyperspacePct() returns 0 → warp null → the transform loses the warp
  terms, the opacity attribute is removed, the glow class is toggled off
  (:5205-5222). The arrival view opens with count = HYPERSPACE_ENTRY_STEPS
  (:1464-1468), so pct = 1 on its first frame — the effect draws from the
  first frame and relaxes as the percentage counts down. Note (record-only):
  the entry side never draws pct = 1 — count 100 triggers the system
  handover within the same step (:4867-4878) — the peak draw happens on the
  arrival view's first frame; REQ-0010.3 covers that explicitly and the peak
  constants are unit-pinned.
- REQ-0010.4 (no per-frame work beyond the existing writes): the writes are
  change-detected per observable — the transform write per frame while the
  ship moves (the file's existing pattern, main wrote transform every frame
  too), the opacity write only while a phase runs (the value changes every
  frame then anyway), the class toggle only at phase boundaries (change
  detection on the boolean). No new DOM per frame. The frame-budget
  measurement stays open, honestly recorded in the spec's task list.
- REQ-0010.5 (flagship only): refreshShipTransform writes this.shipsGroup —
  the flagship group only (:1831 carries class 'flight-ship'; the warp class
  toggles on the same group). Traffic ships go through a different path and
  are untouched by the diff. ✓

The spec's own claims all verify: the pin (templates/spec.md at
agentic-stack 6eff31d) is byte-identical to specs/TEMPLATE.md (diffed);
the cited PARITY rows exist ("Warp visuals + sound" :19, "Renderer" :37);
the reference citations resolve (below); the spec carries every template
section, EARS-style REQs with IDs, GIVEN-WHEN-THEN scenarios citing the
tests, and an honest Deviations section ("Who confirmed: pending — the owner
confirms at review"). The spec's Reference section cites "shader/StarField.cpp"
where the file sits at source/shader/StarField.cpp — the repo's existing
convention (the same short form in PARITY.md:19 and FlightScreen.ts:2028);
the cited line range :186-231 is StarField::Draw's blur/unit/elongation code.
Not a finding.

## Parity verdict

deviation (logged: DESIGN.md §10, the new row; docs/LIMITS.md "Hyperspace
sequence" cross-note) — and the deviation claim itself verifies line by line
against the pinned reference (endless-sky/ at 406661ebc, read-only). What was
checked against the reference, not just that the log is faithful:

- The reference never transforms the ship sprite on jump entry or exit:
  - Engine.cpp:1161-1176 (Engine::Draw): the hyperspace presentation is the
    starfield motion blur — `motionBlur *= baseBlur + pow(hyperspacePercentage
    * k, 2)` (:1170) fed to the background draw. No sprite transform.
  - Engine.cpp:1667-1671: `hyperspacePercentage = flagship->
    GetHyperspacePercentage() / 100.` — the percentage is set from the ship's
    count and passed only to `camera.MoveTo` (camera tracking, also :478).
  - A usage sweep of `hyperspacePercentage` across source/: exactly four
    sites — the declaration (Engine.h:293), the camera (Engine.cpp:478,
    :1671), the motion blur (:1170). None transforms a sprite.
  - Ship.cpp:2137-2160 + the draw path (:2144 onward): Ship::Draw carries no
    hyperspace reference; the only hyperspace use in its neighbourhood is
    Ship::Launch's deploy guard (:2321 — a ship does not launch fighters
    while jumping), which is not a draw transform.
  - A whole-source grep for 'skew' across source/ and shaders/: one hit, an
    unrelated MapPanel.cpp comment about range skew. No sprite skew, stretch
    or distort transform exists anywhere in the reference.
- The reference's three hyperspace presentations, as the spec and issue #5
  state them: starfield motion blur (above; source/shader/StarField.cpp
  :186-231 stretches the stars along the blur vector — the port's streak
  layer, already recorded); jump-drive sparks (Ship.cpp:5268-5282 —
  `sparkAmount = hyperspaceCount * Width() * Height() * .000006`,
  CreateSparks — particle effects, not sprite transforms); and the arrival
  flash (Engine.cpp:1838 `doFlash = Preferences::Has("Show hyperspace
  flash")` → flash = .4 on system entry, :627-632 — a preference with no
  default data entry, i.e. default-off, matching LIMITS.md's "not modeled").
- The departure sound (Engine.cpp:1801-1820, play on IsEnteringHyperspace) —
  the port plays 'hyperdrive' in beginJump (:4841-4845), unchanged by this
  diff.
- The driver the spec reuses: GetHyperspacePercentage (Ship.cpp:3033-3036)
  is the raw count; Engine.cpp:1668 divides by 100. The port's hyperspacePct
  (:2021-2024) is the same quantity (count / HYPERSPACE_ENTRY_STEPS,
  clamped), already driving the streaks — the spec's "what the reference
  supplies and this change reuses" is accurate.

So: the change deviates from the reference by design, the deviation is
recorded in the two places the repo's rules require, the status is honest
("Proposed — owner confirmation pending at review"), and the issue's open
questions are left to the owner exactly as issue #5 frames them. The PR's
decision record decides nothing the owner should decide (checked against the
PR body: the magnitudes are the issue's own conservative defaults as named
constants, the arrival flash stays unmodeled, the transform rides the SVG
layer because EffectsLayer.ts is a WebGL canvas that draws shader quads and
cannot transform an SVG sprite — verified at EffectsLayer.ts's header — and
the flagship is the only ship that gets it; #5 is not auto-closed).

The in-product wording is plain and literal (wording doc): no "the user"
anywhere in the diff (grep); the new comments name the thing and the fact.

## Constitution conformance

conforms, with the degraded-review record:

- §1 faithfulness: the change deviates from the reference by design and
  records it (DESIGN.md §10 row + LIMITS.md cross-note + the spec's
  Deviations) — the principle's route for deliberate deviations. The
  deviation claim itself was verified against the reference (above): the log
  does not paper over a parity gap.
- §2 spec before code: the spec lands in 3a559f9 together with the
  implementation rather than a preceding commit; the constitution's
  enforcement is R7 (the spec exists and the commit cites the requirement —
  all three commits carry `Spec:` trailers, R7 PASS), and e76a4db edits the
  spec's scenario/task lines together with the test change. The precedent's
  separate-spec-commit shape is stricter than §2 requires; recorded here, not
  a finding.
- §3 one architecture: no new architecture; the effect rides the existing
  FlightScreen ship group and the file's existing change-detected write
  pattern (per-observable compare → write → cache, the same idiom as main's
  transform write).
- §4 producer is not the reviewer: this session did not write the diff; the
  review is degraded (same model — the only one available) and recorded in
  the header; lane C does not auto-merge.
- §5 tests mirror the reference: the four unit tests pin the distortion
  math (the reference supplies the percentage, not the distortion — the math
  is the deviation's own); the e2e jump test pins the four components during
  the jump and their release after, on the reference's flow (the jump
  autopilot the port already mirrors). No reference-mirroring gap: the
  deviation is the point, and it is recorded.
- §6 submodule read-only: no submodule change in the diff; conformance R4
  PASS. (Note: the submodule checkout has no fetched tags — `git describe`
  finds no names — so the v0.11.4 pin is verifiable only via HEAD's commit
  message ("docs: v0.11.4 changelog", 406661ebc). Pre-existing state, not
  touched by this change.)
- §7 numbers over vibes: every recorded number re-verified below; the
  mutation classification spot-checked mutant by mutant (finding 1 is the
  exception the principle names — a record number that does not reproduce).
- §8 credential sweep: conformance R5 PASS; manual sweep of the diff — no
  credential material.
- §9 plain wording: no "the user" (grep); plain and literal throughout.
- §10 degrade honestly: the degraded review is recorded here; the mutation
  debt is escalated through the gates doc's owner-exit route, not papered
  over; finding 1 reports the record discrepancy in the change's own favour.

## Gate numbers

Re-run or re-verified by me (2026-12-08):

- typecheck: pass — `npm run typecheck`, clean (also conformance R1).
- unit: pass — 69 files, 1198/1198 (my re-run of `npx vitest run`, 1.24 s) —
  matches the producer's 1198/1198, including the four new tests
  (src/ui/FlightScreen.test.ts:402-443, "the flagship's warp distortion").
- e2e: pass — `npx playwright test e2e/flight.spec.ts` 4/4 (my re-run,
  36.9 s; the jump test 10.8 s) — matches the producer's 4/4.
- conformance: pass (fast) — 0 fails, 2 warnings: R10 (no review artifact —
  this artifact fixes it) and R11 (7 unmerged change/* branches — the
  known single-track warning, the in-flight PRs recorded in PR #20's
  decision record; persists by design). R8: lane C (critical:
  movement/physics — FlightScreen.ts; standards/gates — feedback-log.md and
  the spec are in the change set). R4, R5, R6, R7, R9 all PASS.
- mutation score (changed modules — src/ui/FlightScreen.ts, the only src
  module the change touched): parsed reports/mutation/mutation.json (dated
  2026-12-08 18:34, this tree — the mutant line numbers match HEAD's file
  exactly; I did not re-run Stryker, a re-run would overwrite the artifact
  the feedback-log entry cites, and the handover authorises parsing).
  Module scope: 4981 mutants, 206 Killed, 0 Timeout, 29 Survived, 4746
  NoCoverage — raw score 4.14% (206/4981), detected-over-covered 87.66%
  (206/235): matches the feedback-log entry to the digit. Added-lines scope
  (`git diff main --unified=0`, added ranges 62-66, 728-768, 5185-5186,
  5191-5222): 50 mutants — 11 Killed + 39 NoCoverage, 0 Survived (the PR's
  "0 survivors on the change's lines" ✓). The 11 Killed all sit in the
  warpStretch body (:759-765) and are killed by the four new unit tests;
  the four constants (:739-742) carry no mutants (the default mutator set
  has no number-literal mutator — verified against the JSON's mutator list);
  the header-comment lines carry none, as recorded.
  Classification spot-check, mutant by mutant against the JSON:
  - The 6 "pre-existing on moved lines" verify: :5191 (the base transform
    template ×1) and :5192 (the landing-scale condition + template ×5) are
    content-identical to main's ternary form (diffed against `git show
    main:src/ui/FlightScreen.ts`), moved by the refreshShipTransform
    rewrite; not change-set quality, as recorded.
  - The "equivalent/unobservable" bucket (claimed 6) does not fully
    reproduce: I substantiate 4 — the three always-write
    ConditionalExpression:true change-detect variants (:5205, :5213, :5219;
    the always-write rewrites the same value, write frequency is the only
    observable they touch and no test reads it) and the opacity cache's
    initial value (:5185 — the mutated string reaches the comparison only on
    the first phase-end frame, which takes the removeAttribute no-op path
    and resets the cache). The record's second named string — "the
    empty-string else literal" (best match: :5212, the `: ''` in the opacity
    ternary) — traces to an e2e kill: the mutated value reaches the opacity
    attribute via setAttribute on the first post-phase frame, and the
    release assertion reads the raw value (`getAttribute('opacity') !==
    null` → throw → 20 s timeout → killed). The bucket's own description
    also fails to sum (3 always-write + 2 strings = 5 ≠ 6). Finding 1.
  - The remaining 27+2 = 29 trace to e2e kills as the record reasons (the
    pct guard's variants make the release assertion catch identity-warp
    frames; the warp-suffix appends break the skewX/scale assertions; the
    never-write and emptied-body variants leave the DOM stale; the
    attribute/class-name strings throw or are ignored, failing the
    matching assertion). The corrected split: 29 e2e-killed + 4 equivalent
    + 6 moved — the discrepancy is in the change's favour.
- coverage (informational): n/a — the unit environment has no DOM; the
  module's DOM-centric lines are NoCoverage for the whole module (the
  structural ceiling the feedback-log entry and the PR record).

The e2e polling assertions are race-reliable, reasoned through:

- The entry window is 100 steps at the 1/60 s accumulator (STEP_SECONDS,
  FlightScreen.ts:370) ≈ 1.67 s of wall time; the poll interval is 250 ms,
  so the window spans ~6.7 intervals — deterministic sampling puts at least
  6 observations inside it whatever the phase alignment. (The e2e comment's
  phrasing inverts the relationship — finding 2; the conclusion holds.)
- Belt-and-suspenders on the exit side: the poll loop's terminating
  iteration — the one that sees the 'Menkent — flight' kicker — reads the
  ship's attributes before the kicker check, and that read lands on the
  rebuilt arrival screen, which opens in the exit phase (count = 100,
  pct = 1) and decays over ~100+ steps (the arrival speed is ~200 u/step
  after the entry acceleration, decelerating at 2.0/step to the exit
  velocity) — far longer than the ≤250 ms until the loop terminates. Even
  if every entry-window sample were missed (not reachable at this pacing),
  the four flags still set.
- The two-argument scale regex cannot match the landing's one-argument
  scale, and the two never combine anyway: landing and hyperspace are
  mutually exclusive — advanceOneStep runs hyperspace first with an early
  return (:4589-4595), engageJump refuses while landing (:5154-5158, "You
  cannot jump while landing"), engageLand refuses while hyperspacing
  (:5078), beginLanding is reachable only through those two guarded paths,
  and the arrival setup builds a fresh screen with landing null. Verified:
  this.landing && this.hyperspace is never simultaneously non-null, so the
  two scale terms never appear in one transform string.
- The release check (20 s, 250 ms intervals) starts after 'coasting' — by
  then hyperspace is already null and the DOM update lands on the next
  render frame; the check reads raw values (the opacity attribute removed →
  null, the class removed, the transform without the warp terms). Generous
  but bounded; no race.

## Escalations

1. Lane C + the deviation confirmation (owner). FlightScreen.ts matches the
   critical-path flight pattern (R8: lane C; critical: movement/physics) —
   no auto-merge; the owner reads the full spec diff. The DESIGN.md §10 row
   is "Proposed — owner confirmation pending at review": the effect is a
   deliberate deviation beyond the reference (verified line by line, above),
   made by the owner's request (issue #5). The owner confirms the effect —
   as-is or tuned (the magnitudes are named constants: 0.6 stretch, 0.18
   squeeze, 5° shear, 0.22 fade) — or directs changes. The issue's open
   questions stay with the owner and the PR decides none of them: whether to
   model the reference's default-off arrival-flash preference, whether the
   effect belongs on the SVG layer or waits for the effects-layer shader
   work (the transform rides the SVG layer because EffectsLayer.ts is a
   WebGL canvas for shader quads), and whether NPC ships get the effect.
   PR #20 does not auto-close #5 — #5 closes when the owner accepts the
   effect or directs changes.
2. Mutation gate — owner-exit route (gates/mutation.md). The module-scope
   raw score (4.14%) sits below the 80% threshold against the DOM
   structural ceiling (4746 of 4981 mutants NoCoverage — the unit
   environment has no DOM); the same FlightScreen.ts shape as the
   2026-12-07/08 runs. The producer triaged and escalated (precedent: the
   feedback-log's module-scope-conflation entries the owner decided). The
   owner's recorded options: (a) merge on the added-lines evidence — 50
   mutants, 0 survivors on the change's lines, 11 killed by the unit tests,
   29 killed by the extended e2e surface (reasoned; corrected per finding
   1), 6 equivalent, 6 pre-existing on moved lines — both scopes verified
   by me against mutation.json; (b) DOM test infrastructure (e.g. jsdom in
   the unit environment) as its own change set; (c) tune the gate's scope
   rule (a stack-artifact change).
3. Degraded review (P10). The review is degraded — same model as the
   producer (basalt, local), fresh context; the only model available in this
   deployment. Recorded per constitution §10 and review.md.

## Findings for the review log

1. **Non-blocking — the mutation record's "equivalent/unobservable" bucket
   (6) does not fully reproduce; my independent trace substantiates 4.**
   - docs/feedback-log.md (0130a8d) and PR #20's gate section classify the
     50 added-line mutants as 11 unit-killed + 27 e2e-killed (reasoned) + 6
     equivalent/unobservable + 6 pre-existing on moved lines. I traced all
     39 NoCoverage added-line mutants against reports/mutation/mutation.json:
     the three always-write ConditionalExpression:true change-detect
     variants (FlightScreen.ts :5205, :5213, :5219) and the opacity cache's
     initial value (:5185) are equivalent as claimed; but the record's
     second named string — "the empty-string else literal", best match
     :5212 (the `: ''` in `const opacity = warp ? warp.opacity.toFixed(3)
     : ''`) — is killed by the extended e2e: the mutated value reaches the
     opacity attribute on the first post-phase frame, and the release
     assertion reads the raw value (getAttribute('opacity') !== null →
     throw → 20 s timeout → killed). The bucket's description also fails to
     sum (3 always-write + 2 strings = 5 ≠ 6). Corrected split: 29
     e2e-killed + 4 equivalent + 6 moved. Why it matters: the gate record
     is the owner's merge evidence (lane C); a bucket count that does not
     reproduce invites a re-audit at the worst moment. The discrepancy is
     in the change's favour (the e2e surface kills more than the record
     claims), so this is a record fix, not a code or test change. Suggested
     direction: reconcile the feedback-log entry (correct the bucket to
     29 + 4, or name the intended six mutants and why the release assertion
     does not catch them). Pattern: record-vs-artifact check before writing
     a survivor's reason (review-log precedent 2026-12-07, change/
     debt-cleanup).
2. **Non-blocking — the e2e comment inverts the poll/window relationship.**
   - e2e/flight.spec.ts, the jump test's watch comment: "the entry window
     is the 100 entry frames, well inside the 250 ms poll interval" — the
     window (~1.67 s at the 1/60 s accumulator) is ~6.7× the interval, not
     inside it; the interval sits inside the window. The reliability
     conclusion holds (≥6 samples per window, plus the exit-side
     guarantee — Gate numbers above); the sentence reads backwards.
     Suggested direction: "the 250 ms poll interval samples the ~1.7 s
     entry window several times over". Pattern: a comment must state the
     fact it cites correctly (review-log precedent: post-fix comments track
     the fix).

Record-only notes (not findings):

- docs/PARITY.md's "Warp visuals + sound" row (:19) is not updated: its port
  cell ("FlightScreen streak layer + src/audio/Audio.ts", "reduced: …") does
  not mention the sprite distortion. The deviation is recorded in DESIGN.md
  §10 and the LIMITS.md cross-note, and the row is a summary — but the
  "Renderer" row (:37) points at §10 the same way, and a pointer here would
  keep the parity chain unbroken (review-log precedent: a citation must
  resolve to a row that exists). Owner routing: add the pointer or extend
  the cell when the deviation is confirmed.
- The feedback-log's module-delta attribution ("the change adds 56 mutants
  and 11 detections") compares against the jump-key-parity run, whose base
  was eaa4df5; main has since advanced (PR #11's merge touched
  FlightScreen.ts too — the call-site swap its own entry records). The
  strict added-lines figure is 50 (verified against the JSON); the +56
  module delta includes ~6 mutants of base drift. The 11 detections are
  correctly attributed (all 11 Killed sit on added lines). Not load-bearing
  — the added-lines scope is the strict evidence and it verifies.
- The spec lands in the same commit as the implementation (3a559f9) rather
  than a preceding commit; constitution §2's enforcement is R7 (trailer +
  spec present), which passes, and e76a4db edits the spec alongside the test
  change. The precedent's separate-spec-commit shape is stricter than §2
  requires. Noted for the record, not a finding.
- The 29 module-scope Survived mutants are pre-existing (all in the
  pure-helper region, unchanged from the jump-key-parity run's 29) and are
  not individually triaged here — gates/mutation.md §4's per-survivor
  disposition belongs to whichever owner-exit route is chosen; noted so it
  does not get lost (the precedent's record-only note carried the same
  debt).
- The submodule checkout has no fetched tags (git describe finds no names);
  the v0.11.4 pin is verifiable only via HEAD's commit message. Pre-existing
  state, not touched by this change; noted for whoever re-pins.

## Verdict

**Escalate to owner.** The change set's substance verifies: the spec
agreement is exact (all five REQs checked against the code); the deviation
claim was verified line by line against the pinned reference (the reference
never transforms the ship sprite on jump entry or exit — hyperspacePercentage
feeds only the camera and the starfield blur, Ship::Draw has no hyperspace
path, 'skew' appears nowhere in the reference source); every gate reproduces
(typecheck clean; 1198/1198 unit; 4/4 e2e; conformance 0 fails + the 2 known
warnings; the mutation module numbers match to the digit and the added-lines
classification reproduces except the equivalent bucket — finding 1); the e2e
polling is race-reliable (the entry window spans ~6.7 poll intervals, and
the loop's terminating iteration reads the exit-phase ship anyway); and the
PR's decision record decides nothing the owner should decide. But lane C
does not auto-merge, the DESIGN.md §10 deviation is "owner confirmation
pending at review" by design, and the mutation gate's owner-exit route
applies — so the change goes to the owner with the two non-blocking findings
and the escalations above for disposition.
## Dispositions (producer, after the review)

Recorded here rather than in docs/review-log.md: the review log is deprecated
and must not take entries (issue #13, PR #16 in flight — "do not add
entries"); the successor for reviewer-finding dispositions is an open owner
decision (issue #13, scope item 3). Until that is decided, dispositions ride
the artifact.

- Finding 1 (the equivalent bucket) — ACCEPTED, fixed in 550de0b: the
  feedback-log entry's record correction carries the corrected split
  (29 e2e-killed + 4 equivalent + 6 moved) and the record-correction note
  naming the two mutants (L5212, L5214 always-true) the release assertion
  kills. The bucket description's sum is fixed with it.
- Finding 2 (the poll comment) — ACCEPTED, fixed in 550de0b: the comment
  now states the relation the review traced (the ~1.7 s window spans ~6.7
  poll intervals).
- Note (PARITY.md's "Warp visuals + sound" row) — OWNER ROUTING, no action
  here: the review routes the row's extension to the confirmation moment
  ("add the pointer or extend the cell when the deviation is confirmed").
  The row update rides the owner's §10 confirmation decision; the deviation
  is recorded in the places the rules require now (DESIGN.md §10, LIMITS.md
  cross-note, the spec's Deviations).
- Note (the +56 module delta) — folded into finding 1's fix (550de0b): the
  entry attributes the delta correctly (strict added-lines 50; ~6
  base-drift mutants in the comparison run's delta).
- Note (the spec landed with the implementation) — recorded, no action:
  R7 passes (all commits carry `Spec:` trailers); the separate-spec-commit
  shape is a stricter precedent than constitution §2 requires.
- Note (the 29 pre-existing survivors untriaged) — routed with the
  escalation: gates/mutation.md §4's per-survivor disposition belongs to
  whichever owner-exit route the owner picks at merge.
- Note (the submodule's unfetched tags) — pre-existing state, no action in
  this change set; noted for whoever re-pins.
