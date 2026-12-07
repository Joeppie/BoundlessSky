# Review summary — change/debt-cleanup (test-only change set)

Date: 2026-12-07
Reviewer: independent reviewer session, basalt — independent of producer:
degraded (same model, fresh context; did not write the diff). Recorded as
an escalation trigger per the brief, review.md and constitution P10.
Read: the specs/ change (none — the diff carries no specs/ file; the
test-only nature rests on the owner's recorded decision, verified below),
the code diff (`git diff 80563e3...change/debt-cleanup`, hunk by hunk, plus
`git log main..change/debt-cleanup` and every commit's trailers), the gate
output (all three gates re-run by me, below), the parity rows and the
reference files the tests name (endless-sky/source/System.cpp, Fleet.cpp,
AI.cpp, Engine.cpp, the shipped map/government data — read-only), the
reference's own test tree (endless-sky/tests/unit/src/), the mutation
reports on disk, docs/feedback-log.md, docs/STACK.md, the stack docs at
pin 14240c0 (constitution, review.md, shaping-log.md, triage/lane docs),
and the precedent artifact reviews/change-raid-attraction-order.md. I did
not read the producer's summary of any of it; the handover's claims were
treated as claims to verify.

Merge base: `80563e3` (main's tip; the branch is four commits: `4f485a7`
wave 1, `3c57ff9` the reconciliation merge of main — D1/SPEC-0003 through
PR #1 — `1b9482a` waves 3-4, `904e467` the equivalents record; 4f485a7's
parent is `f26b933`, the pin-sync merge on main). Working tree clean at
review start; no uncommitted work.

Changed files (4, exactly the claimed test-only set): `docs/feedback-log.md`
(+8 −3), `src/data/GovernmentData.test.ts` (+110 −2),
`src/data/SystemData.test.ts` (+238 −0), `src/game/Fleets.test.ts`
(+485 −0). 59 new tests (18 + 31 + 10), suite 1120 → 1179. Zero lines
under src/ outside the three test files; zero lines under endless-sky/
(submodule diff empty, R4 PASS); no specs/ file; no gate-script edit.
The test-only claim verifies against the diff.

## What changed

Fix seeds and pinning tests for the pre-existing undetected mutants the D1
gate run measured, in three waves, plus the records the triage requires:

- Wave 1 (`4f485a7`, SystemData.test.ts): the 50-mutant skip-chain cluster
  (every chain key pinned by a silence assertion), the departure distances
  with per-type child overrides (System.cpp:442-460), the belt guard edges,
  the pos finite-pair discipline, the attributes collection; plus the
  System.ts guard/warning-path tests (wave 2 block: throw-on-non-system,
  defaults, link dedup, fleet warning paths, asteroid/object guards).
- Waves 3-4 (`1b9482a`, all three test files): the clusters the wave-2 run
  left — warning paths without a sink (System's fleet/asteroid/object/
  unrecognized-key lines, resolveNpcFleetHulls, the attitude line), the
  loader's sinks reaching both parser and government parse, asteroid counts
  and minables, moon reading, the departure child guards, pickVariant's
  weight boundary and zero-weight tail, the entry roll's eight-fold
  weighting, the jump fallback's planet filter and index, placeIntent's
  guards and index, the seeded roll's 60/period edge, raidAttraction's
  unknown-fleet refusal and equal-to-maximum boundary, the strength cap's
  governmentless ship and the ally-counted-once rule (four governments),
  the arrival cap's exactly-twice boundary, and chooseRoam's planet weight,
  weighted-loop early stop and planet-branch remainder.
- The record (`904e467`, feedback-log): the 20 survivors of the final run
  recorded as equivalent mutants, each with its reason; plus the starfield
  drift escalation the wave-1 test surfaced (one entry, owner decision
  pending). The feedback-log dispositions the reconciliation merge touched
  (D1 entry → resolved/merged, gate-scope entry → resolved/owner decision,
  R2 entry → resolved/pin-synced) preserve main's entries — the −3 lines
  are the three updated entries, nothing dropped.

## What it affects

No behavior: no source file is touched, so no game behavior, no save
compatibility (nothing serialized changes), no deployment surface. The
player-visible surface of the recorded starfield drift (23 systems' parse
warnings) is pre-existing on main and unchanged by this change set — the
escalation asks the owner to decide on it, it does not act on it.

## Spec agreement

agree — with the spec question itself resolved by record, not by a diff.
The change set carries no specs/ file. The owner's recorded decision
(2026-12-07, stack shaping-log.md): a test-only change set needs no new
spec — spec precedes behavior change (constitution P2: "A behavior change
edits the spec first"); this change set changes no behavior (0 source
lines, verified above), so P2 is not triggered. Two provenance notes,
neither a finding: (a) the shaping-log records the queuing decision (row
28: the debt-cleanup change set triages the pre-existing undetected
mutants) and the PR #2 draft status (row 30), but not the verbatim
"no new spec" wording — the exemption follows from P2's own scope and the
verified test-only diff; (b) the record the decision promises ("lands in
the review artifact + feedback-log") is discharged by this artifact and
the two feedback-log entries. Every changed hunk maps to a purpose the
commits state (fix seed / pinning test / record), and every cluster the
commits and the feedback-log entry name maps to tests that exist and run
(the commit messages' cluster list was checked against the test files
cluster by cluster). REQ IDs: none exist for this change set (test-only);
R7 ("commit cites requirement") PASSes — the tip commit cites the record
that accompanies the seeds, and all four commits carry Spec: and Agent:
trailers.

## Parity verdict

faithful, and the one drift found is handled the way the drift rule
requires. What was checked against the reference, not just asserted:

- Starfield drift (the wave-1 finding). The port's skip chain
  (System.ts:336-338) skips the one-word key 'starfield'; the shipped data
  writes the quoted two-word key "starfield density" — verified: 23
  occurrences in endless-sky/data/map systems.txt, first at :10948, and
  the tokenizer (DataParser.ts:11-15) keeps a quoted string as one token,
  so the shipped form never matches the one-word literal and falls to the
  unrecognized-key warning (System.ts:341-342). The reference reads the
  key: System.cpp:157-158 (reset, starfieldDensity = 1.) and :419-420
  (starfieldDensity = child.Value(valueIndex)). The reference citations
  in the feedback-log entry check out; the system-name list in it does
  not — finding 1. Handling verified as the brief requires: the wave-1
  test (SystemData.test.ts:171-203) pins the chain AS WRITTEN — a silence
  assertion per key, with the starfield entry commented to say the
  one-word literal matches no shipped line, that the real quoted form
  falls to the warning, that this is recorded as drift in the
  feedback-log pending the owner's decision, and that the test pins the
  chain as written. Nothing was silently "fixed". The escalation is
  complete on substance: what the reference does (cited and verified),
  what the port does (verified), player-visible impact (console warnings
  at parse time on 23 systems; the flight view draws no starfield density
  — the reduction itself is intended; verified the port has no
  starfieldDensity field and the chain's comment says the keys are
  skipped deliberately), and the decision the owner owns (fix the literal
  or record the warning as accepted). The one defect is the wrong system
  list — finding 1.
- The tests' reference citations were spot-checked line by line:
  System.cpp — hidden :210-211, shrouded :212-213, attributes :240-246,
  asteroids :280-295 (name first, count/energy at valueIndex+1/+2 — the
  port's tokenOr(2)/tokenOr(3) with valueIndex = 1 match), fleet :297-310,
  belt :330, pos :401-405 (`Size() >= 3` — the port's `getSize() >= 3`
  match), music :408-409, jump range :415, haze :417, arrival :423,
  departure :442-460 (hasValue guard = the port's `getSize() >= 2`; the
  link/jump child overrides with the jump child taking fabs), unrecognized
  trace :120/:464. AI.cpp — planetWeight `jumps ? (1 + 40 / jumps) : 1`
  at :2112 (port Fleets.ts:515 match) and the weight
  `static_cast<int>(11. + 10. * Facing().Unit().Dot(direction.Unit()))`
  at :2129-2130 (port :525 match — trunc toward zero equals static_cast
  for these positive weights); the ally-counted-once rule at :5213-5225
  (`allies.contains` guard — "the enemy of my enemy is my friend"). I
  re-derived the test's four-government expectation by hand against the
  reference loop: enemy {Pirate 110, Republic 80, X 110, Z 80} and ally
  {Pirate 80, Republic 110, X 80, Z 110} both come out of the reference's
  semantics exactly as the test pins them. Engine.cpp — the governmentless
  refusal at :2060-2061 (`if(!gov) continue;`) and the anti-mobbing cap at
  :2067-2068 (`enemyStrength && AllyStrength > 2 * enemyStrength` —
  strictly above; the port's `> 2 *` at Fleets.ts:498 matches, and the
  test pins exactly-twice as not blocking). PlayerInfo.cpp — the
  raid-attraction band arithmetic (max gate `> MaxAttraction()` at
  :1569-1570, `.005 * (attraction − deterrence − min)` at :1572) was
  verified in the D1 review; the new equal-to-maximum test cites it and
  its value (0.005 × 5 at attraction = max = 5) follows.
- Where no reference exists, the tests cite the port's own guards
  (Fleets.ts:188-192, :273-277, :285, :312, :316-319, :324, :342-347,
  :368, :384, :403-405, :436, :458-463, :496, :498, :515, :542-543,
  :547; System.ts:171-172, :175-176, :198-211, :265-274, :308, :316-318;
  GovernmentData.ts:94) — verified each named line says what the test
  comment says it says.
- The reference's own test tree: endless-sky/tests/unit/src/ holds
  test_datanode.cpp, test_weightedList.cpp, test_ship.cpp and others — no
  test_system.cpp, test_fleet.cpp, test_government.cpp or test_ai.cpp
  (verified by listing). The new tests are therefore written against the
  reference's source lines and the real data files — the AGENTS.md oracle
  pattern — not ported from reference unit tests that do not exist. Same
  situation the D1 review recorded.

## Constitution conformance

conforms, with two P7 recording-accuracy issues recorded as findings
(1-2; non-blocking for the code — both are feedback-log fixes, the
producer's work). P1 (the drift is recorded and escalated, not silently
fixed; the tests cite the reference), P2 (no behavior change; the
test-only exemption per the owner's decision), P4 (the reviewing session
did not write the diff; no gate the producer ran is the sole basis for
trust — I re-ran all three), P5 (tests cite reference behavior; oracle
pattern where no reference test exists), P6 (submodule untouched — R4
PASS, diff empty under endless-sky/), P8 (R5 PASS; the only alarming
string in the diff, "Stryker was here!", is Stryker.js's own StringLiteral
mutator marker, quoted in the feedback-log entry from the gitignored
report — not credential material), P9 (plain wording throughout the new
tests and comments), P10 (the degraded review and the drift are recorded,
not hidden) all hold. P7 holds for the gates (numbers with method, below);
the two findings are P7-adjacent record defects inside the log entries
themselves.

## Gate numbers

(all re-measured by me unless marked otherwise; my Stryker run
overwrote the gitignored reports/ — the numbers below are from my run,
and they match the producer's claim exactly)

- typecheck: pass (conformance R1, in the full run below)
- unit: pass, 1179/1179 in 68 files (`npx vitest run`, Vitest 5.1.1,
  1.15s) — matches the claim
- e2e: pass (conformance R3, full run below)
- conformance: full mode re-run by me — `bash scripts/conformance.sh .
  full`: 0 fails, 1 warning (R10: no reviews/change-debt-cleanup.md on
  branch — this file is it; R1/R2/R3/R4/R5/R6/R7/R9/R11 all PASS, R8
  lane C). Fast mode re-run after this artifact landed: see the addendum
  at the bottom.
- mutation score (the three-module run, the gate's scope):
  `npx stryker run --reporters json --mutate "src/game/System.ts,src/game/Fleets.ts,src/data/GovernmentData.ts"`
  — 828 mutants instrumented, run completed in 24s: combined 808/828 =
  97.58% (System 315/318 = 99.06%, Fleets 379/395 = 95.95%,
  GovernmentData 114/115 = 99.13%) — matches the claim to the last
  digit, with the identical 20 Survived mutants at identical locations
  and replacements (verified mutant by mutant against the raw JSON, both
  the producer's on-disk copy and my re-run's). The 80% threshold is
  confirmed from the run config itself (mutation.json thresholds:
  high 80, low 60). Counting method verified at the source:
  mutation-testing-metrics calculateMetrics.js (dist) —
  totalDetected = timeout + killed, mutationScore = totalDetected /
  totalValid × 100; my run's 808 = 803 Killed + 5 Timeout. The 5
  Timeouts are all detected, so they are not part of the survivor triage
  (see finding 2 for the record's misattribution around one of them).
- coverage: informational, n/a — no coverage gate is configured in this
  stack (the D1 review recorded the same); the mutation gate is the
  suite-quality check, and this change set touches no source module, so
  there is no coverage surface to move. The suite grew 1120 → 1179 with
  the new seeds.
- Baseline (context claim, not re-measurable): "combined 565/834 =
  67.75% (System 196/321 = 61.06%, Fleets 300/395 = 75.95%,
  GovernmentData 69/118 = 58.47%)" — reports/ is gitignored and later
  runs overwrote it, so the baseline's provenance is the session run log
  (the same situation the D1 review recorded for its Fleets first-run
  number; record-only note below). The numbers are internally consistent
  (sums check; wave 1's commit message cites the same 196/321). The
  mutant-count shift baseline → final (System 321 → 318, GovernmentData
  118 → 115, Fleets constant at 395) is explained by the reconciliation
  merge: D1 changed System.ts and GovernmentData.ts sources, so Stryker
  instruments a different mutant set; both numbers are Stryker's raw
  score on their respective trees. The load-bearing numbers (the final
  run) are re-measured above.

## Equivalence-record scrutiny (question 6 — the brief's core)

The feedback-log's final entry lists the 20 survivors with a reason each.
I checked every claim against the source, using the raw mutant data
(status, mutator, replacement, and — where the guard chain made it
necessary — the exact column range of the mutated sub-expression) from
the final-run JSON. Verdict: all 20 reasons are sound; the entry's
surrounding prose misattributes one hang (finding 2). The five most
load-bearing, verified in depth:

1. Fleets L542 (x3) — the index-bound unreachability argument. CONFIRMED.
   The mutated sub-expressions are the right operand of the while's `&&`
   (cols 27-55: `i < systemWeights.length - 1`), so the three survivors
   are `i <= len - 1`, `i < len + 1`, and the bound → true (which leaves
   `choice >= 0` alone). The branch at L539 admits only choice <
   systemTotal; every weight is ≥ 1 (trunc(11 + 10·dot), dot ∈ [−1, 1]);
   the loop subtracts weights in order, so at the moment the index bound
   would first fail (i = len − 1, after the last weight was subtracted)
   choice = choice₀ − systemTotal < 0 — the `choice >= 0` check exits the
   loop first, under both the original and every mutant. The bound never
   decides, so mutating it changes nothing. The → true survivor ran 136ms
   and could not hang (it drops a check the choice check already covers);
   the mutant that hung is the BlockStatement {} one (finding 2).
2. System L247 — `getSize() >= 2` → true. CONFIRMED. A size-1
   `departure` line under the mutant reads tokenOr(1), which returns ''
   out of range (DataNode.ts:32-34); Number('') = 0, isFinite(0), so the
   mutant sets jumpDepartureDistance = 0 and hyperDepartureDistance =
   Math.abs(0) = 0 — the same values the defaults already hold
   (System.ts:183-184) and the same end state the guard's skip produces.
   Identical on every input; the guard is fidelity to the reference's
   hasValue shape (System.cpp:443), not a behavior difference.
3. Fleets L496 — `?? ''` → `?? 'Stryker was here!'`. CONFIRMED. The
   fallback fires only for a missing definition or a governmentless
   fleet. Under the mutant gov becomes the marker string; L497 reads
   cap.enemy.get(marker) — a Map keyed by government names from the data,
   which cannot contain the marker — so `?? 0` yields enemyStrength 0,
   and L498's `enemyStrength &&` short-circuits exactly as it does with
   gov = '' (falsy). Same control flow on every input.
4. GovernmentData L165 — the reset guard `governmentsPromise ===
   promise` → true. CONFIRMED race-unreachable. The only assignments to
   governmentsPromise are the catch's own reset and L166 (reachable only
   while the variable is falsy — memoized calls return the same promise,
   so a second promise cannot exist while the first is assigned). The
   catch callback runs once, at the promise's rejection, and nothing can
   reassign the variable between rejection and callback; at callback time
   the guard is always true. The mutant (always reset) behaves identically
   on every sequence, including the test's fail-then-succeed path.
5. Fleets L531 (x2) / L532 (x2) — identical branches. CONFIRMED. L531's
   two mutants (condition → true, `>` → `>=`) both make `planets` equal
   `landingPlanets` unconditionally; when landingPlanets is empty the
   original's `[]` and the mutant's `landingPlanets` are both empty and
   every downstream use is `.length`-gated, so the results coincide.
   L532's two mutants make the `total += planetWeight * planets.length`
   arm always run; with planets empty it adds planetWeight × 0 = +0
   (planetWeight is finite and positive: 1, or 1 + 40/jumps with jumps ≥
   1), so total is unchanged.

The remaining fifteen, verified against source (brief summary each):

- Fleets L288 ('takeoff' → ''): entry.kind is written here and compared
  only against 'jump' at L313; any non-'jump' takes the same takeoff
  return at L330. entryOptions is module-private with one caller
  (verified by grep). CONFIRMED.
- Fleets L303 / L306 (x3) / L367 (guards): column-range forensics show
  the surviving mutants are exactly the downstream-redundant operands —
  L303's and L367's third operand (`def.variants.length === 0` → false;
  empty variants then yield pickVariant's null at L184, caught by L306 in
  enterIntent and by placeIntent's L342), and L306's three (hulls is
  never null with L303 intact, so the LogicalOperator variant never
  dereferences null and the two → false variants let an empty hull list
  through to L310's empty-resolved catch). The dangerous operands
  (!def, !def.government, whole-condition variants) are all KILLED by
  tests — verified from the raw JSON's killedBy fields — so the record's
  "every operand is unreachable or behaviour-identical" describes the
  survivors precisely. CONFIRMED.
- Fleets L531/L532 covered above; Fleets L545 (`?.` removal): i stays in
  [0, len − 1] (the bound and the ++i), and links and systemWeights are
  built by the same loop so links[i] is always defined. CONFIRMED.
- Fleets L548 (`planets.length + 1` in the Math.min): entering the
  planet branch leaves choice − systemTotal < planetWeight × len, so
  floor(choice/planetWeight) ≤ len − 1 < len + 1 — the min is always the
  floor. CONFIRMED (checked the jumps = 0 edge: planetWeight 1, same
  bound).
- System L298 (`!== 'object'` → false): a non-object grandchild of an
  object node (sprite/distance/offset/period lines in the shipped shape)
  carries no children, so numericString returns '' and the L300 guard
  skips it — same result as the original's continue. CONFIRMED, with the
  data-shape assumption the record states.
- System L338 (`continue` → {}): the skip-chain branch is the last
  branch of the if/else chain and its `continue` is the branch's whole
  body; the loop body ends right after the chain (System.ts:336-344).
  Fall-through and continue are the same control flow. CONFIRMED.

No survivor could not be confirmed. No mutation-survivor pattern the
suite should have constrained is left untriaged: everything else (808 of
828) is detected, and the suite's boundary coverage is strong where it
matters (belt 0/−5/Infinity/abc, the weight edge at exactly 11/32, the
60/period roll, attraction equal to the maximum, the cap at exactly
twice, choice 0).

## Test quality (question 5)

Non-vacuous throughout. Every assertion is a concrete value, slot, length
or warning-content check; the seeded rolls compute their slots by hand
and the comments show the arithmetic (e.g. the eight-fold-weighting test
distinguishes 8× from 9× and 17-slot from 19-slot vectors at four rand
values; the chooseRoam tests pin floor-vs-ceiling at 8/41 and the
choice-goes-negative stop at 25/37). The `not.toThrow()` assertions are
path exercises, not vacuous ones: each feeds its malformed input through
every warning path without a sink, pinning the optional-chaining guards
(a dropped `?.` would throw). The skip-chain test pins every chain
operand and string literal via silence. The GovernmentData mocking is
honest: `vi.hoisted` + `vi.mock('./fetchText.ts', ...)` replaces the
loader's named import (verified against the import), `vi.resetModules()`
plus a dynamic import gives fresh memoized module state per test (the
governmentsPromise memoization cannot leak across tests), `beforeEach`
resets call history, and the sink is actually exercised — the URL
assertion ('data/governments.txt'), the rejection-then-success path, the
warning propagation through the loader into the government parse (wave 3)
and down to the parser level itself (wave 3b's missing-quote case). The
tests read the real shipped data read-only (endless-sky/data/map systems.txt
via readFileSync for the loadSystem oracle tests) — the submodule is never
written (R4 PASS).

## Escalations

1. Degraded review (mandatory trigger): the reviewer ran on the same
   model as the producer (basalt, fresh context, did not write the diff).
   Per review.md the owner's reading burden rises: the owner reads the
   full diff, not just the summary — here there is no spec diff (the
   change set is test-only), so the owner reads this artifact plus the
   two feedback-log entries. Every gate number and equivalence claim
   above was re-measured from the raw artifacts, not accepted on trust.
   Per the standing rule (degraded + lane C always reaches the owner),
   this artifact reaches the owner.
2. Lane C: R8 confirms (critical: content parsing — the touched test
   files live under src/data/*; standards/gates — docs/feedback-log.md
   matching its pattern). No auto-merge; the owner decides. (The branch
   is PR #2, draft, per the shaping-log row 30.)
3. Carried from docs/feedback-log.md (dispositions verified, not
   re-reported as new findings — I agree with both):
   - The starfield drift escalation is correctly routed (drift rule:
     escalated, never silently fixed; the test pins the chain as
     written). The owner's pending decision is unaffected by finding 1's
     correction — the count (23), the impact (console warnings only) and
     the decision shape (fix the literal or accept the warnings) are all
     verified.
   - The 20 equivalents are recorded with sound reasons (all 20 verified
     above); the gate's ≥80% raw threshold is met at 97.58% with wide
     margin.

## Findings for the review log

1. **Wrong system list in the starfield escalation —
   docs/feedback-log.md, the produce entry dated 2026-12-07 ("writing the
   debt-cleanup fix seed surfaced a wrong literal...").** The entry says
   the quoted two-word key appears on "23 systems — Due, Four, Good,
   Kaus, Kor, Lone, Mei, Thshybo, Uwo". The count (23), the quoted form
   and the first line (:10948) verify. The nine named systems do not:
   none of them exists as a system in endless-sky/data/map systems.txt
   (verified by header extraction per occurrence and by direct grep —
   "Thshybo" appears only inside the system name "Thshybo Le" and as a
   link target; the other eight appear nowhere as system names). The 23
   systems that actually carry "starfield density" are, in file order:
   E-4183 (:10948), E-9182, G-6183, G-719, G-819, H-8188, H-9187,
   Kella-Uoasa, L-118, L-6181, Luue-Saqru, M-1188, MC-42, MS-219,
   Maspa-Cavaasa, Maspa-Mavra, Maspa-Raaqa, Mosaa-Iyra, O-3184,
   Osolaa-Uuoru, U-5188, V-2189, W-3197. Why it matters: the
   feedback-log is the evidence trail for the owner's pending decision
   (the D1 review's finding-1 logic applies verbatim); the owner will
   look for the named systems and find none. The decision itself is
   unaffected — the blast radius (23 systems, console warnings only, no
   UI) is correctly stated. Suggested direction: replace the name list
   with the verified 23 (or a few examples plus "et al.").
2. **The equivalents entry misattributes the runner hang —
   docs/feedback-log.md, the final gates entry ("the 20 recorded
   equivalent mutants").** The entry says of Fleets L542: "the → true
   mutant hangs the runner (tooling artifact, recorded)", and its opening
   sentence lists "one runner hang recorded as a tooling artifact"
   among the survivors' reasons. The cited final-run artifact (which I
   reproduced) says otherwise: the L542 ConditionalExpression → true
   mutant — cols 27-55, the index-bound operand of the while's `&&` —
   SURVIVED in 136ms; it drops only the bound check, and the entry's own
   (correct) unreachability argument shows the `choice >= 0` check exits
   the loop first, so it cannot hang. The mutant that hung is the L542
   BlockStatement {} mutant (the emptied loop body never advances
   choice or i — an infinite loop), status Timeout, "Hit limit reached
   (7701/7700)" — a DETECTED mutant (Timeout counts as detected), not a
   survivor, and not one of the 20. Relatedly, the run holds five
   Timeout mutants in total — Fleets L230 (`copy -= 1`), L244 and L277
   (`i -= 1`), L364 (`--i`) and L542 (`{}`) — all loop-increment or
   emptied-body infinite-loop artifacts Stryker detects via its hit
   limit; the entry mentions none of them. The score is unaffected
   (803 Killed + 5 Timeout = 808, verified). Why it matters: P7 — the
   record must match the artifact it cites, and the owner triages from
   this entry; a reader checking the JSON will find the → true mutant
   survived and wonder which run the entry describes. Suggested
   direction: correct the L542 sentence (the hang is the {} BlockStatement
   mutant, detected as a Timeout; the → true survivor's reason is the
   unreachability argument, which stands on its own), and optionally note
   the five detected Timeout mutants as the run's infinite-loop artifacts.

Record-only notes (not findings):

- The baseline numbers (565/834 combined) cannot be re-verified from
  on-disk artifacts: reports/ is gitignored, later runs overwrote it, and
  the run log is not in the repo. The number is context for a triage
  decision that does not change any outcome (the final run is the gate
  number, and it is re-measured above). The internally consistent
  reading: the baseline was measured on the pre-D1 tree (System 321 /
  GovernmentData 118 mutants); the final run is post-reconciliation
  (318 / 115) — the shift is the D1 source change, not a measurement
  difference.
- The handover's "owner's recorded decision" for the test-only exemption
  is attributed to the shaping-log; the log carries the queuing decision
  (row 28) and the PR #2 draft status (row 30) but not the verbatim
  exemption wording. The exemption holds under P2's own scope ("a
  behavior change edits the spec first" — this change set has no
  behavior change) and the verified test-only diff. Noted so the owner
  knows the record's exact shape.
- Trailers: all four commits carry Spec: and Agent: trailers; the tip
  (904e467) cites the record that accompanies the seeds; R7 PASS.
  Reviewer:/Gates: trailers follow the previous change set's convention —
  they land on the review-artifact commit (the producer carries this
  artifact, per the brief) and the owner's merge commit.
- The reconciliation merge (3c57ff9) resolved its feedback-log conflict
  correctly: main's three updated entries keep their content with
  dispositions advanced (D1 resolved/merged through PR #1; gate-scope
  resolved/owner decision; R2 resolved/pin-synced via f26b933), and the
  two new entries (starfield drift, equivalents) are appended. Nothing
  from main was dropped (the diff's −3 lines are the three updated
  entries). docs/STACK.md's pin (14240c0, recorded 2026-12-07) matches
  the pin-sync the R2 entry cites.
- Adversarial pass — inputs named, findings stated:
  - Boundary values: belt 0/−5/Infinity/abc vs a real 1771 (pinned);
    the pickVariant weight edge at exactly the first weight's boundary
    (rand 0.5 → choice 1, strict `<` moves on — pinned); the zero-weight
    tail (pinned); the seeded roll at exactly 60/period (pinned — 60
    does not fire); raid attraction equal to the maximum (pinned — not
    blocked); the arrival cap at exactly twice enemy strength (pinned —
    not blocked); chooseRoam's choice landing exactly on the first
    weight's edge (pinned — the loop continues); choice 0 (covered by
    the rand-0 tests). No misbehaving input found.
  - Empty/null: no entry options → null (pinned); no inhabited planets →
    hover (chooseRoam) / planet-null (placeIntent) (pinned); missing
    definition / governmentless fleet / empty variants at both
    enterIntent and rollSeededFleets (pinned); missing government table
    at raidFleetsFor (pinned).
  - Negative and huge numbers: negative departure (hyper takes the
    absolute — pinned); negative asteroid count (floors to 0 — pinned);
    non-finite tokens everywhere follow the port's isFinite discipline
    (the tests record where the reference would read 0 — DataNode.cpp
    Value semantics — and where shipped data cannot reach it).
  - Ordering: departure's parent value before the per-type child
    overrides (pinned with children after the parent); the moon loop's
    spriteless skip (pinned).
  - Error paths: every warning path exercised without a sink must not
    throw (pinned in all three test files); the loader's failed attempt
    must not poison later ones (pinned — GovernmentData fail-then-succeed;
    the same pattern SystemData.ts:33 records).
  - Save compatibility: nothing serialized changes (no source edits).
  - State shared across sessions: the memoized loaders' module state is
    fresh per test via vi.resetModules (GovernmentData) — the
    memoization tests cannot leak; the SystemData oracle tests read the
    file read-only.
  - Credential leakage: none (R5 PASS; the "Stryker was here!" string is
    the mutator's own marker, quoted in the log from the gitignored
    report — noted above under P8).
  - Submodule edits: none (R4 PASS; the diff is empty under
    endless-sky/).
  - Critical-path side effects outside the change set's scope: gate
    scripts unmodified (R9 PASS); the only non-test file touched is
    docs/feedback-log.md — the record the change set's nature requires.

## Verdict

**Escalate to owner.** The change set itself verifies cleanly: the
test-only scope is exact (4 files, 0 source lines, 0 submodule lines),
every gate number reproduces to the digit (unit 1179/1179; conformance
full 0 fails; mutation 808/828 = 97.58% with the identical 20 survivors),
all 20 equivalence claims hold against the source (five verified in
depth, the guard-chain three by mutant column-range forensics), the tests
are non-vacuous and citation-verified against the reference and the
shipped data, the mocking is honest, and the one drift the work surfaced
was handled the way the drift rule requires — pinned as written,
escalated, not silently fixed. The escalation is not about the code:
(a) the review is degraded (same model as the producer) — a mandatory
trigger, and with lane C the owner reads this artifact in full;
(b) the two findings above go back to the producer — both are
feedback-log record fixes (the starfield system list and the L542 hang
attribution), no code or test change, and the loop continues with a
round-2 re-review from the raw diff; (c) the owner's pending starfield
decision (fix the literal or accept the warnings) arrives with finding 1's
correction, and lane C does not auto-merge. The merge decision is the
owner's.

---

## Addendum — conformance fast re-run after this artifact landed

`bash scripts/conformance.sh . fast` re-run after writing this file:
R10 flips to PASS (the artifact exists on the branch), R8 still routes
lane C; 0 fails, 0 warnings in fast mode. (Full mode was run before this
artifact landed and recorded its single warning above — the R10
discharge is this file.)