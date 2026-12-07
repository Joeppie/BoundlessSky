# Review summary — change/raid-attraction-order (SPEC-0003)

Date: 2026-12-07
Reviewer: independent reviewer session, basalt — independent of producer:
degraded (same model, fresh context; did not write the diff). Recorded as
an escalation trigger per the brief and constitution P10.
Read: spec diff (specs/0003-raid-attraction.md), code diff
(`git diff 1a8a7a2..HEAD`, hunk by hunk), the raw reference files the spec
names (RaidFleet.cpp/.h, PlayerInfo.cpp, DataNode.cpp, System.cpp,
Government.cpp, the raid lines of governments.txt and map systems.txt), the
tests, the reference's own test tree, the mutation reports on disk,
docs/feedback-log.md, docs/PARITY.md, docs/LIMITS.md, docs/DESIGN.md,
AGENTS.md, the stack docs at pin 15b6920 (constitution, critical-path,
rules, gates/mutation.md, templates), and my own gate runs (typecheck,
unit, conformance fast, the `--reporter=basic` reproduction). I did not
read the producer's summary of any of it; the handover's claims were
treated as claims to verify.

Merge base: `1a8a7a2` (main's tip at review time; the branch is four
commits: `cbda5fe`, `fe1de03`, `2e04eae`, `582b0d3`). Working tree clean;
no uncommitted work.

Changed files (8, exactly the claimed set): `specs/0003-raid-attraction.md`
(new, 126 lines), `src/game/System.ts` (+22 −6), `src/data/GovernmentData.ts`
(+23 −6), `src/game/Fleets.ts` (+7 −3, comments only),
`src/data/SystemData.test.ts` (+29 −3), `src/data/GovernmentData.test.ts`
(+36 −1), `src/game/Fleets.test.ts` (+15 −10), `docs/feedback-log.md`
(+6 −1, two escalation entries). The last two commits touch
docs/feedback-log.md only.

## What changed

Both raid-line parsers read the raid line's first attraction number as the
maximum and the second as the minimum — inverted against the reference,
which reads min first, max second (RaidFleet.cpp:45-47). The `|| default`
coercions additionally dropped a stated 0 to the default. The change
swaps the parse order in System.ts and GovernmentData.ts (token 2 →
minAttraction, default 2; token 3 → maxAttraction, default 0), applies the
defaults only to an absent token (the reference's `node.Size() >
(valueIndex + 1)` guard), warns and reads 0 on a non-numeric token, and
re-anchors the parser and band tests to the reference's order, defaults,
stated-zero case and real data lines. The comments in Fleets.ts are
corrected; `raidAttraction`'s code is unchanged — it consumed the named
fields correctly all along; the bug was in which token fed which field.

## What it affects

Raid firing for all content: the five systems carrying `raid "Unfettered
Hai Space Raid" 20` (map systems.txt:7244, :7351, :17131, :34617, :36070)
and every government raid line (governments.txt, e.g. :531, :850, :1705).
Pre-fix, raids fired at players below the reference's floor (min defaulted
to 0 where the reference defaults to 2) and were blocked above the number
the reference reads as a floor (the port treated 2/8/20 as a ceiling; the
reference's max defaults to 0 = no ceiling). Post-fix the band matches the
reference. No save impact: bands are parsed from data at load time, never
serialized; the interface field reorder (minAttraction before
maxAttraction) is compile-time only and every reader accesses by name
(Fleets.ts:405-406, Cheats.ts:140-146, FlightScreen.ts:2313). No deployment
impact.

## Spec agreement

agree. Every changed hunk maps to a REQ and every REQ maps to hunks and
tests: REQ-0003.1 (order) → System.ts:236-237, GovernmentData.ts:121-122;
REQ-0003.2 (defaults min 2 / max 0, max 0 = no ceiling) → the same
fallbacks plus Fleets.ts:405 (the `> 0` gate) and the parser tests;
REQ-0003.3 (stated value used as-is; non-numeric warns and reads 0; no
fleet warns and skips) → the attraction helpers (System.ts:224-233,
GovernmentData.ts:109-118) and the no-fleet guards (System.ts:220-223,
GovernmentData.ts:101-104); REQ-0003.4 (band gating, clamp equivalence) →
Fleets.ts:405-406 (unchanged, verified faithful) with the callers checked
(Traffic.ts:734-735, Cheats.ts:135-136). All six spec scenarios execute
against the cited tests, with one boundary caveat recorded as finding 2.
All five Tasks are checked and map to the diff. The spec follows
specs/TEMPLATE.md, which is identical to agentic-stack@15b6920's
templates/spec.md (verified by diff); STACK.md's pin (15b6920, recorded
2026-12-07) matches. Deviations section: "none" is correct — deterrence
stays unmodeled as LIMITS.md records, and the clamp equivalence is
recorded in REQ-0003.4 itself.

## Parity verdict

faithful. What was checked against the reference, not just asserted:
RaidFleet.cpp:27-30 (constructor: minAttraction first, maxAttraction
second) and :34-48 (`Load`: `Value(valueIndex + 1)` default 2. is the
minimum, `Value(valueIndex + 2)` default 0. is the maximum, each applied
only when `node.Size() > (valueIndex + 1)` / `> (valueIndex + 2)`);
RaidFleet.h:27-28; PlayerInfo.cpp:1558-1592 (max gate
`MaxAttraction() > 0 && factors.first > MaxAttraction()` → 0 at :1569-1570;
`.005 * (attraction − deterrence − MinAttraction())` at :1572; clamp to
[0, 1] at :1592); DataNode.cpp:121-131 (Value reads 0 on out-of-range or
non-numeric, traced) and :201-235 (the IsNumber grammar); the dispatch
callers System.cpp:126/:311-312 and Government.cpp:173/:266-267
(valueIndex = 1 in add mode: token 1 fleet name, tokens 2/3 the numbers —
matching the port's `attraction(2, 2)` / `attraction(3, 0)`); the data
lines (governments.txt:531 Free Worlds bare, :850 Hai (Unfettered) `8`,
:1705 Pirate bare; map systems.txt five `20` lines). The port's
absent-token guards (`child.getSize() <= index` → fallback, System.ts:225,
GovernmentData.ts:110) are equivalent to the reference's Size() guards.
The clamp-equivalence claim in REQ-0003.4 was checked at both callers:
Traffic.ts:735 skips `attraction <= 0`, and `rand() >= attraction` never
fires for attraction > 1 (rand ∈ [0, 1)) — same behavior as the reference's
clamp at these call sites. Deterrence unmodeled: recorded in LIMITS.md
(the raiding-parties bullet, "raid rates run high"), not a new deviation.
No drift found: every claimed behavior cites a reference line that says
what the spec claims it says.

## Constitution conformance

conforms, with one P7 recording-accuracy issue recorded as finding 1
(non-blocking; the producer fixes the record, not the code). P1 (faithful
re-anchoring), P2 (spec in the diff, REQ-cited commits), P4 (independent
reviewer session), P5 (tests cite reference lines and real data files),
P6 (submodule untouched — R4 PASS, diff never touches endless-sky/),
P8 (R5 PASS), P9 (plain wording), P10 (degraded review and the gate debt
recorded, not hidden) all hold.

## Gate numbers

(all re-measured by me unless marked otherwise)

- typecheck: pass (`npm run typecheck`, tsc --noEmit clean)
- unit: pass, 1120/1120 in 68 files (`npx vitest run`, default reporter,
  Vitest 5.1.1) — matches the handover
- e2e: pass as recorded by the producer's full run (R3, 2026-12-07 21:41,
  feedback-log 582b0d3); not independently re-run by the reviewer (outside
  the reviewer's allowed gate set)
- conformance: fast mode re-run by me twice — before this artifact landed:
  0 fails, 1 warning (R10: no review artifact; this file is it); after:
  0 fails, 0 warnings (R10 PASS, R1/R4/R5/R6/R7/R8/R9/R11 all PASS, R8
  lane C). R2/R3 do not run in fast mode. Full mode was not re-run: R2 is
  the recorded broken gate (above).
- mutation score (changed modules): changed-hunk scope
  (System.ts:212-238, GovernmentData.ts:99-123 — verified against
  reports/mutation/mutation.json's config): 44/44 = 100%, zero
  Timeout/Survived/NoCoverage mutants in the raw JSON — matches the
  handover. Whole-module scope (the gate's recorded wording, git diff
  --name-only): the raw JSON (reports/mutation/mutation-modulescope.json,
  433 mutants) gives Stryker's own score — its formula is
  totalDetected/totalValid with totalDetected = killed + timeout
  (mutation-testing-metrics, the package Stryker's reporters score with) —
  as 308/433 = 71.13% (System.ts 224/318 detected = 70.44%,
  GovernmentData.ts 84/115 = 73.04%). The feedback-log entry records
  271/433 = 62.59% — a killed-only hand count that treats the 37 Timeout
  mutants as undetected; see finding 1. Both numbers sit below the
  owner-confirmed 80% threshold, so the recorded escalation stands either
  way; the 162 non-killed mutants (15 Survived + 110 NoCoverage + 37
  Timeout) are all located in unchanged parser code (verified mutant by
  mutant against the hunk ranges). Fleets.ts excluded from module scope:
  comment-only change, reason recorded in the feedback-log entry.
- coverage (informational): n/a — no coverage gate is configured in this
  stack and no coverage number is claimed in the handover or the
  feedback-log; the mutation gate is the suite-quality check.

## Escalations

1. Degraded review (mandatory trigger): reviewer ran on the same model as
   the producer (basalt, fresh context, did not write the diff). Recorded
   per the brief; every gate number and parity claim above was re-measured,
   not accepted on trust.
2. Carried from docs/feedback-log.md (dispositions verified, not
   re-reported as new findings — I agree with both):
   - Mutation gate module-scope conflation: the changed-hunk scope scores
     100% (verified from the raw JSON) while the whole-module scope sits
     below 80% on pre-existing suite debt. The gate doc's exit route
     (gates/mutation.md step 3: below 80% after triage → escalate to the
     owner rather than fail review with no exit) was followed; tuning the
     scope rule is a stack-artifact change (standards review + owner
     merge). Correct disposition.
   - Full-conformance R2 broken on Vitest 5.1.1: independently reproduced
     — `npx vitest run --reporter=basic` exits 1 with "Startup Error:
     Failed to load custom Reporter from basic" while the suite is green
     1120/1120 with the default reporter; scripts/conformance.sh:59-62 is
     byte-identical to the stack's gates/conformance.sh (verified by
     diff), so the bug is in the stack artifact and the gate-change flow
     is the correct route. Correct disposition.
3. Lane C: R8 confirms (content parsing via src/data/*; the
   standards/gates hit is docs/feedback-log.md matching the
   `feedback-log\.md` pattern at conformance.sh:172 — the log's own side
   note is accurate). No auto-merge; the owner reads the spec diff, the
   escalations and the gate numbers.

## Findings for the review log

1. **Recorded number — docs/feedback-log.md (commit 2e04eae), the
   mutation gate-scope entry.** The entry records the module-scope score
   as "271/433 = 62.59%" and calls "the 162 remaining survivors ... all
   pre-existing gaps". 271/433 counts only status-Killed mutants; the raw
   JSON on disk also holds 37 Timeout mutants, and Stryker's own score
   formula (mutation-testing-metrics: mutationScore = totalDetected /
   totalValid × 100, totalDetected = killed + timeout — the package
   Stryker's reporters score with) counts timeouts as detected. The raw
   score as Stryker reports it — gates/mutation.md step 3's required
   number — is 308/433 = 71.13%, and Stryker's undetected set is 125
   (15 Survived + 110 NoCoverage), not 162. The entry records the scoping
   method but not the counting method, so the number as written is
   neither Stryker's nor reproducible from its definition (constitution
   P7: the method is recorded with the number). Why it matters: the
   feedback log is the evidence trail for the owner's pending decision;
   the number in it must be the gate's own. Both numbers are below 80%,
   so the escalation outcome is unchanged, and the hunk-scope 44/44 =
   100% is unaffected (no Timeout mutants there — verified). Suggested
   direction: correct the entry to Stryker's raw score (308/433 = 71.13%,
   with the per-file numbers), or keep the killed-only figure but record
   the counting method explicitly and note the 37 timeouts Stryker counts
   as detected.
2. **Scenario wording + unpinned boundary — specs/0003-raid-attraction.md:75-80
   ("the band gates") and src/game/Fleets.test.ts:554-555.** The scenario's
   THEN says "the result is 0 at and below the floor", and the test
   comment says "At and below the floor the scaled attraction is zero or
   less — no raid"; but the cited test pins only the exactly-at-floor
   value (raidAttraction(p, raid, defs, 2) === 0, Fleets.test.ts:555).
   Below the floor raidAttraction returns a negative number
   (0.005 × (a − 2) < 0 for a < 2): the port deliberately does not clamp
   (correct per REQ-0003.4's own clamp-equivalence note), and the callers
   skip non-positive results (Traffic.ts:734-735, Cheats.ts:135-136). The
   scenario as written therefore does not literally execute, and the
   below-floor half of the boundary is asserted nowhere. Why it matters:
   the scenarios are the owner's review surface, and the brief asks
   whether scenarios execute. Suggested direction: reword the THEN to
   "the result is ≤ 0 at and below the floor — the callers skip
   non-positive results (Traffic.ts, Cheats.ts)", and/or add one
   below-floor assertion to the test (e.g.
   expect(raidAttraction(p, raid, defs, 0)).toBeLessThan(0)) to pin the
   boundary the scenario claims.

Record-only notes (not findings):

- The feedback-log entry's Fleets.ts first-run number ("299/395 = 75.7%,
  first run, wrong scope") cannot be verified from on-disk artifacts:
  reports/ is gitignored, the later runs overwrote the first run's
  reports, and the cited "run logs of 2026-12-07 21:34-21:37" are not in
  the repo. The number is context for a recorded exclusion decision that
  does not change any outcome (Fleets.ts is comment-only; module scope is
  below 80% with or without it). The load-bearing numbers (hunk 44/44,
  module 433 total, the cluster locations) are all in the JSON on disk
  and were verified.
- Trailers: all four commits carry Spec: and Agent: trailers; the
  behavior commits (cbda5fe, fe1de03) cite REQ-0003.1..REQ-0003.4; the
  tip (582b0d3) cites the spec as gate evidence (a docs-only
  feedback-log entry — no REQ to cite). R7 PASS. Reviewer:/Gates:
  trailers follow the previous change set's convention — they land on the
  review-artifact commit (precedent f071be3) and the owner's merge commit
  (precedent 1a8a7a2), not on producer code commits.
- Adversarial pass — inputs named, findings stated:
  - Parse boundaries: absent token → default; present token → used
    as-is; `raid "X"` (bare) → min 2, max 0. Equivalent to the
    reference's Size() guards at valueIndex = 1. No divergence.
  - Stated zero: `raid "Zero Floor" 0 5` → min 0 (pinned by test); the
    pre-fix `|| 2` coercion is gone.
  - Non-numeric token: warns and reads 0 (DataNode.cpp:121-131
    semantics), pinned in both parsers with and without a warning
    collector (the not.toThrow assertions pin the optional-chaining
    calls — real: loadSystem/loadGovernments take onWarn optionally,
    SystemData.ts:59-63).
  - Empty fleet name (`raid ""`): port warns and skips; the reference
    keeps a RaidFleet with a null fleet pointer that can never fire
    (PlayerInfo.cpp:1561-1565: raidGov null → attraction stays 0 →
    clamped to 0). Behaviorally equivalent for raid outcomes; the
    port's skip+warn is the shared malformed-line discipline
    REQ-0003.3 names. No finding.
  - Negative band (`raid "X" -5 -2`): max −2 → the `> 0` gate is
    false → no ceiling; min −5 → 0.005 × (a + 5). Port matches the
    reference (Fleets.ts:405-406 vs PlayerInfo.cpp:1569-1572).
  - Huge/exotic tokens: "1e999" → Number = Infinity → not finite →
    warn + 0; the reference's manual parse yields a negative-scaled or
    clamped-to-0 result — both paths give no raid. Hex tokens ("0x10")
    are the one nameable grammar divergence: the port's Number()
    accepts them (16), the reference's IsNumber rejects them (reads 0,
    DataNode.cpp:201-235). This is the file's pre-existing number
    discipline (DataNode.value(), fleet period, pos, departure all use
    Number + isFinite — the raid parsers follow it), and it is
    unreachable in shipped content: every raid line in every data file
    is bare or carries plain non-negative integers (verified by grep
    over all raid lines). Observation recorded; no finding.
  - Operation order: the two attraction() calls are independent pure
    reads of the same child node; object-literal evaluation order is
    immaterial. No shared mutable state; the parsers are pure; the
    memoized loaders are unchanged. Save compatibility: bands are
    never serialized (see What it affects). Submodule: untouched (R4
    PASS). Credentials: none in the diff (R5 PASS). Critical-path side
    effects: gate scripts unmodified (R9 PASS; stryker.conf.json
    identical to the stack's prototype, verified by diff).

Checked, no finding:

- PARITY.md concordance: the "Politics: reputations, attitudes, raids"
  row is unchanged by this diff and remains accurate (it claims raid
  entry on the cargo-space attraction, which holds; the band arithmetic
  this change set fixes is not contradicted by the row's text). The
  "In-system fleets" row's verifier column already lists
  SystemData.test.ts. LIMITS.md's raiding-parties bullet (deterrence
  unmodeled, raid rates run high) remains true post-change. DESIGN.md
  has no raid content (grep empty). README.md:57 (raid-fleet report
  line) is consistent. AGENTS.md rules hold (tests green before commit,
  submodule read-only, TypeScript only).
- The reference's own test tree: no test_raidfleet.cpp or
  test_government.cpp exists (verified); test_datanode.cpp:235-245 pins
  IsNumber on integer strings only. The new tests are therefore written
  against the reference's source lines and real data files — the
  AGENTS.md oracle pattern — not ported from reference unit tests that
  do not exist. Citations verified line by line (see Parity verdict).
- Test quality: the band test is non-vacuous — the 0.015 assertion
  proves fleet-definition resolution, the enemy check and the scaling all
  ran; the merchant-raid assertion distinguishes the enemy gate (0 vs
  0.015). The real-data oracle (Hai (Unfettered), governments.txt:850)
  pins the one-number parse against shipped content. The malformed-line
  tests pin both the warning text and the no-collector path.
- Spec template conformance: sections Status/Pin, Parity rows,
  Reference, Requirements, Scenarios, Tasks, Tests, Deviations all
  present, per specs/TEMPLATE.md (= stack pin 15b6920).

## Verdict

**Escalate to owner.** The change set itself verifies cleanly: parity is
faithful (checked line by line against the reference), the changed-hunk
mutation score is 100% (44/44, raw JSON), the tests are non-vacuous and
cite the reference, scope is disciplined (no gate-script, submodule or
out-of-scope edits), and the unit suite is green 1120/1120. The escalation
is not about the code: (a) the review is degraded (same model as the
producer) — a mandatory trigger per the brief; (b) the two findings above
go back to the producer — both are record/wording fixes (the feedback-log
number and the scenario boundary), and the loop continues with a round-2
re-review from the raw diff; (c) two owner decisions are already pending
from the recorded escalations (the mutation gate-scope rule and the
broken R2 gate script, both stack artifacts), and lane C does not
auto-merge. The owner receives this artifact with the findings history;
the merge decision is the owner's.

---

# Round 2 — 2026-12-07, after the producer addressed the round-1 findings

Re-reviewed from the raw diff, not from round 1's conclusions or the
producer's summary. Range: `git diff 1a8a7a2..8d9af93` — six commits;
the two new since round 1: `045faa4` (the producer's fixes:
docs/feedback-log.md 1 line reworded, specs/0003-raid-attraction.md
+10 −3, src/game/Fleets.test.ts +4 −1 — nothing else) and `8d9af93`
(carries my round-1 artifact, +328, Reviewer:/Agent: trailers). Merge
base still `1a8a7a2` (main has not moved); the tree was clean at review
start. Method: raw diff of the two new commits hunk by hunk; the
mutation scores recomputed from the raw JSON on disk (no round-1 number
reused); the cited metrics-package source read; the code diff
byte-compared against the round-1 state with git; the reference anchor
re-checked; my own gate runs (typecheck, unit, conformance fast).

## Round-1 findings — dispositions

1. **Finding 1 (feedback-log mutation number) — RESOLVED, verified
   against the raw artifacts.** The corrected entry records Stryker's
   raw score 308/433 = 71.13% with the per-file numbers (System.ts
   224/318 detected = 70.44%, GovernmentData.ts 84/115 = 73.04%), the
   counting method (totalDetected = killed + timeout; mutationScore =
   totalDetected/totalValid), Stryker's undetected set as 125 (15
   Survived + 110 NoCoverage), the hunk scope as "44/44 = 100% (all
   Killed, no Timeouts)", the original error's history (the killed-only
   271/433 = 62.59%, corrected by review round 1 finding 1), the
   Fleets.ts first-run number's provenance stated as the session run log
   rather than an on-disk artifact, and the owner-decision option
   updated from "~160" to "125 pre-existing undetected mutants". My
   independent recomputation from the raw JSON on disk (both reports
   byte-identical since round 1 — same mtimes and sizes, the evidence
   untouched): module scope 271 Killed + 37 Timeout + 15 Survived + 110
   NoCoverage = 433; detected 308/433 = 71.13%; per-file 224/318 and
   84/115 exactly as recorded; undetected 125 = 15 + 110. Hunk scope
   22 + 22, all Killed, zero of any other status — 44/44 = 100% as
   recorded. The formula citation is exact:
   mutation-testing-metrics dist/src/calculateMetrics.js:170 is
   `const totalDetected = timeout + killed;` and :189 is the
   `mutationScore: totalValid > 0 ? (totalDetected / totalValid) * 100`
   line. Validity of the recorded scores after the test edit (the
   producer did not re-run mutation; my check): the mutated modules
   (System.ts, GovernmentData.ts) are byte-identical since the run
   (`git diff 582b0d3..HEAD` over the five code/test files: empty), and
   the only test edit — the new assertion in Fleets.test.ts — imports
   System and GovernmentData type-only (Fleets.test.ts:25, :34, erased
   at compile), so its runtime path touches neither mutated module and
   no other test file changed. The recorded scores therefore remain
   valid evidence for the current tree in both scopes; I did not re-run
   Stryker, and the numbers above are my recomputation from the raw
   JSON.
2. **Finding 2 (scenario boundary + unpinned assertion) — RESOLVED,
   verified by execution.** The scenario's THEN now reads "≤ 0 at and
   below the floor — below it the port returns the negative scaled
   value, no clamp; the callers skip non-positive results
   (Traffic.ts:734-735, Cheats.ts:135-136) — and 0.005 × (a − 2) above
   it; a raid with a positive maximum blocks any attraction above it and
   scales below it." That is literally what the port does and what the
   cited test now pins: at the floor 0 (the existing `toBe(0)` at
   attraction 2), below the floor negative (the new assertion), above
   the floor the scaled value (the `0.015` at attraction 5), the max
   gate (the capped raid's 0 at attraction 5). The caller citations are
   exact (re-verified: Traffic.ts:734-735 is the raidAttraction call and
   the `attraction <= 0` skip; Cheats.ts:135-136 the call and the
   `chance <= 0` check). The new assertion
   `expect(raidAttraction(p, raid, defs, 1)).toBeCloseTo(-0.005, 6)`
   (Fleets.test.ts:554) is sound: with min 2, max 0 (no ceiling), an
   enemy government, 0.005 × (1 − 2) = −0.005 exactly; it passes in my
   unit run and pins the sign and magnitude below the floor — a flipped
   subtraction would return +0.005 and fail it. The test comment was
   updated to match (no clamp — REQ-0003.4's equivalence; caller
   citation). The spec gained a task bullet recording the round-1 fixes
   (REQ-0003.4). The scenario now executes literally against the cited
   test.

## Gate numbers (all re-measured by me this round)

- typecheck: pass (`npm run typecheck`, tsc --noEmit clean)
- unit: pass, 1120/1120 in 68 files (`npx vitest run`, default reporter,
  Vitest 5.1.1) — the new assertion passes; the count is unchanged
  (the assertion was added inside an existing test)
- e2e: not re-run by the reviewer (outside the reviewer's allowed gate
  set); the producer's full-run R3 PASS is recorded in feedback-log
  582b0d3
- conformance: fast mode re-run by me — 0 fails, 1 warning: R7 warns
  because the tip commit (8d9af93, the round-1 artifact carrier) carries
  no `Spec:` trailer; R1/R4/R5/R6/R9/R10/R11 PASS; R8 lane C (content
  parsing; standards/gates via the feedback-log.md pattern). The
  producer's claimed "0 fails 0 warnings" is consistent with a run at
  tip 045faa4, which does carry a `Spec:` trailer — the carrier commit
  came after, and the warning is that commit's doing (finding 1 below).
- mutation score (changed modules): not re-run by the producer or by me
  this round; the on-disk evidence is valid for the current tree (the
  validity check under disposition 1 above): changed-hunk scope 44/44 =
  100% (raw JSON); whole-module scope Stryker raw 308/433 = 71.13% (raw
  JSON, recomputed) — below the owner-confirmed 80% threshold, so the
  recorded escalation stands; the feedback-log entry now records exactly
  these numbers.
- coverage (informational): n/a — no coverage gate is configured in this
  stack and no coverage number is claimed.

## Findings for the review log (round 2)

1. **Provenance — the carrier commit 8d9af93 carries no `Spec:`
   trailer; R7 warns at the branch tip.** The tip is "Review artifact:
   review round 1 (escalate to owner)" with Reviewer: and Agent:
   trailers only. The previous change set's artifact-carrier commit
   (f071be3) carried `Spec: specs/0002-depreciation.md REQ-0002.3,
   REQ-0002.4`, and the merge commit (1a8a7a2) carried all four
   trailers. R7 (rules.md: the tip commit must cite a requirement; a
   warning while tuning) now fires against the tip, and the brief's
   provenance question asks whether the tip commit cites the
   requirement. Why it matters: R7 is the gate that operationalizes the
   trailer convention, and the owner's merge commit will carry the gate
   row — a tip warning is a deviation from the recorded convention
   though warning-level today. Suggested direction: the round-2 carrier
   commit (the one that commits this section) carries a `Spec:` trailer
   citing specs/0003-raid-attraction.md (e.g. REQ-0003.1..REQ-0003.4,
   round-2 record), matching f071be3 — that clears R7 at the next tip;
   the producer may also amend 8d9af93. The `Gates:` trailer continuing
   to land on the owner's merge commit is the precedent (1a8a7a2), not
   a deviation.

Record-only note (not a finding): the corrected feedback-log entry
attaches its cluster list to the undetected-set sentence ("...Stryker's
undetected set is 125 (15 Survived + 110 NoCoverage), all located in
unchanged parser code (a NoCoverage cluster at System.ts:336-338 = 50
mutants, a Timeout cluster, untested warning paths at System.ts:171-208
and GovernmentData.ts:85-94/152-165)"), but the Timeout cluster (37
mutants) is detected under Stryker's own formula and is not part of the
125. Every fact in the list is true (the Timeout locations are in
unchanged code too — verified mutant by mutant against the same
unchanged JSON), and the entry's explicit decompositions (308 = 271 +
37 detected; 125 = 15 + 110 undetected) leave no numeric ambiguity.
Suggested direction: on the next docs touch, move "a Timeout cluster"
out of the undetected parenthetical (house precedent: carried nits are
fixed when the file is next touched).

## Re-verification of the unchanged parts (round 2 trusts no round-1 conclusion)

- The code diff is byte-identical to what round 1 verified:
  `git diff 582b0d3..HEAD` over src/game/System.ts, src/data/
  GovernmentData.ts, src/game/Fleets.ts, src/data/SystemData.test.ts,
  src/data/GovernmentData.test.ts is empty; 045faa4 touches only the
  feedback log, the spec and Fleets.test.ts.
- Parity: the reference is untouched (the full diff 1a8a7a2..8d9af93
  never touches endless-sky/; R4 PASS) and the anchor re-checked —
  RaidFleet.cpp:46-47 still reads `node.Size() > (valueIndex + 1) ?
  node.Value(valueIndex + 1) : 2.` (the minimum, default 2) and
  `node.Size() > (valueIndex + 2) ? node.Value(valueIndex + 2) : 0.`
  (the maximum, default 0), each gated on the token's presence —
  matching the spec's reference description and the port's
  `attraction(2, 2)` / `attraction(3, 0)`. Round 1's line-by-line
  parity verification (RaidFleet.cpp/.h, PlayerInfo.cpp:1558-1592,
  DataNode.cpp:121-131/:201-235, System.cpp:126/:311-312,
  Government.cpp:173/:266-267, the governments.txt and map systems.txt
  raid lines) applies unchanged to byte-identical code. Verdict:
  faithful.
- The round-1 artifact is carried intact: the committed 8d9af93 version
  of this file was byte-identical to my round-1 final text (git diff
  empty, checked before appending this section; the edited conformance
  line is present).
- Round 1's adversarial observations stand against the unchanged code
  (the hex-grammar divergence unreachable in shipped content; the
  reference's null-fleet entry that never fires vs the port's skip+warn;
  the negative band; operation order; bands never serialized). This
  round adds no new adversarial surface: the fixes are a record
  correction, a scenario rewording, and one test assertion.

## Verdict

**Escalate to owner.** On the merits the change set is clean: both
round-1 findings are resolved and verified from the raw artifacts (the
corrected feedback-log numbers match my recomputation from the raw JSON
and the cited formula exactly; the reworded scenario now executes
literally against the pinned below-floor assertion), the code is
byte-identical to the round-1 parity verification (faithful), the gates
are green but for one warning-level item (R7 at the carrier commit —
finding 1, resolved by the round-2 carrier commit's trailer), and the
mutation evidence stands (hunk 100%; module 71.13% — below 80%, the
recorded escalation stands). The escalation is procedural and unchanged
from round 1: (a) the review is degraded — same model as the producer,
fresh context — a mandatory trigger regardless of verdict; (b) two
owner decisions are pending on stack-artifact escalations (the mutation
gate-scope rule; the broken R2 gate script); (c) lane C never
auto-merges. The loop converges on the reviewer side: the only open
item is the carrier-commit trailer note, which the round-2 carrier
commit resolves by carrying a `Spec:` trailer. The owner receives this
artifact with the full findings history (rounds 1–2); the merge
decision is the owner's.