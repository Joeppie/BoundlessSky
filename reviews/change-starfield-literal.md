# Review summary — change/starfield-literal (SPEC-0004: the starfield-density skip literal)

Date: 2026-12-07
Reviewer: independent reviewer session, basalt — independent of producer:
degraded (same model, fresh context; did not write the diff). Recorded as
an escalation trigger per the brief, review.md and constitution P4/P10.
Read: the spec diff (specs/0004-starfield-literal.md, commit d726cd1),
the code diff (`git diff 69a48b9...HEAD`, hunk by hunk, plus
`git log change/debt-cleanup..HEAD` and every commit's trailers), the gate
output (all re-run by me, below), the parity row and the reference files the
spec names (endless-sky/source/System.cpp, System.h, shader/StarField.cpp —
read-only; endless-sky/data/map systems.txt and map beyond patir.txt), the
reference's own test tree (endless-sky/tests/unit/src/), the stack docs
(constitution.md, review.md, templates/spec.md, shaping-log.md on
change/github-pr-flow @ 6eff31d), this repo's docs/feedback-log.md,
docs/review-log.md, docs/PARITY.md, docs/DESIGN.md (§3, §10, §11),
docs/LIMITS.md, docs/STACK.md, and the precedent artifact
reviews/change-debt-cleanup.md. I did not read the producer's summary of any
of it; the handover's claims were treated as claims to verify.

Merge base: `69a48b9` (change/debt-cleanup's tip — "Review log: the
debt-cleanup review's two findings, dispositioned"). The branch is two
commits: `d726cd1` (SPEC-0004, the spec) and `3138574` (the fix + tests +
feedback-log). The branch's own commits are self-contained on top of
debt-cleanup (the merge base is debt-cleanup's tip; the diff carries exactly
the two commits' work) — the stacking claim is honest: the fix updates PR
#2's wave-1 skip-chain test (which pinned the pre-fix chain as written, per
the drift rule) and rides PR #2's System.ts mutation seeds. Merge order PR
#2 → this is recorded in the stack's shaping-log (last table row: "merge
order: PR #2 first, then PR #4"). Working tree clean at review start; no
uncommitted work.

Changed files (4, +96 −8): `specs/0004-starfield-literal.md` (+81, new),
`src/game/System.ts` (+1 −1), `src/data/SystemData.test.ts` (+13 −6),
`docs/feedback-log.md` (+1 −1). Suite 1179 → 1180 (+1 test, same 68 files).
Zero lines under endless-sky/ (submodule diff empty, R4 PASS); no
gate-script edit (R9 PASS); the only non-spec, non-test file is
docs/feedback-log.md — the record the change set's nature requires.

## What changed

- The fix (System.ts:338): the skip chain's literal `'starfield'` →
  `'starfield density'` — one line, in place (no line-number shift anywhere
  in the file).
- The tests (SystemData.test.ts): the wave-1 skip-chain entry takes the
  data's real quoted form (`['"starfield density"', '.2']` — the entry feeds
  `parseOne(\`${key} ${value}\`)`, and the tokenizer keeps a quoted string as
  one token, DataParser.ts:86-95); a new pin asserts the one-word fall-through
  warns as unrecognized (REQ-0004.2).
- The record (feedback-log.md): the drift entry's disposition moves
  escalated → resolved with the owner's decision recorded; the middle
  column's tense corrected ("pins" → "pinned", "the owner decides" → "the
  owner decided 2026-12-07").
- The spec (specs/0004): status proposed (flips at merge per the template),
  REQ-0004.1/2, two scenarios, three tasks, the tests section, deviations
  none.

## What it affects

Player-visible: the 23 systems carrying `"starfield density"` no longer emit
parse-time console warnings (measured below). Nothing in the UI changes (the
flight view draws no starfield density — the reduction is intended, and
pre-existing). The one-word form now warns — it matches no shipped line. No
save-compatibility surface: nothing serialized changes (parse-only; the
System shape is unchanged — no new fields).

## Spec agreement

agree. Every changed hunk maps to a REQ or the spec's own record task; every
REQ maps to hunks:

- REQ-0004.1 (the quoted key skips silently): System.ts:338 + the test entry
  (SystemData.test.ts:192) + scenario 1 — the named test ("skips the
  system-level facts the flight view does not show, silently", :171) exists
  and runs the quoted form through the chain asserting silence.
- REQ-0004.2 (the one-word form warns): the new pin (:204-210) exists and
  asserts the 'unrecognized key' warning content; scenario 2 names it. No
  code hunk needed — the fix removes the one-word match; the pin covers the
  fall-through.
- Task 3 (the feedback-log record): the +1 −1 hunk — the disposition move
  verifies, and every claim in the resolved text checks out (the literal is
  now 'starfield density'; the 23 systems parse silently — probe-measured,
  and none of the 23 carries a ramscoop line, so "silently" is literal; the
  one-word form warns).
- The spec precedes the fix: d726cd1 is the parent of 3138574 (P2,
  spec-before-code). The tip cites REQ-0004.1/REQ-0004.2 (R7 PASS); both
  commits carry Spec: and Agent: trailers. Reviewer:/Gates: follow the
  previous change set's convention — they land on the review-artifact commit
  and the owner's merge commit.
- Template conformance: the spec carries the template's sections (status /
  pin / parity rows / reference / requirements / scenarios / tasks / tests /
  deviations) in the template's shapes (REQ IDs, EARS, GIVEN-WHEN-THEN
  scenarios naming their tests, tasks citing REQ IDs). The pin claim
  verifies: templates/spec.md is identical at c1672be, 15b6920 and the stack
  tip 6eff31d (0-line diffs), and 15b6920 is an ancestor of the stack tip —
  the spec's "verified unchanged on the stack's change/github-pr-flow" holds.
- The owner's decision is recorded: the stack's shaping-log.md
  (change/github-pr-flow @ 6eff31d, last table row) — "starfield drift: fix
  authorized as its own change set — confirmed — owner decision", the
  decision card quoted: "Fix — own change set." The row also records the
  stacking and the merge order. (The brief pointed at the log's "last row":
  the row is the last of the main table; the file continues with a
  "## Decisions" prose section — noted for precision; the record exists and
  is confirmed.)

## Parity verdict

faithful — the fix verified against the reference and the shipped data, with
one record defect found (finding 1):

- The reference reads the quoted key — verified at the cited lines:
  System.cpp:419-420 (Load: `else if(key == "starfield density")
  starfieldDensity = child.Value(valueIndex)`); :158-159 (the remove branch
  resets to 1.); System.h:264 (default `starfieldDensity = 1.`); the getter
  :1001-1003. The consumer: shader/StarField.cpp:188 (`double density =
  system ? system->StarfieldDensity() : 1.;`) — verified; :198 gates drawing
  on `density > 0.`.
- The data's real form: the quoted `"starfield density"` on 23 systems in
  map systems.txt — re-derived independently (awk tracking both quoted and
  unquoted `system` headers, per the debt-cleanup finding-1 correction):
  E-4183 (:10948), E-9182, G-6183, G-719, G-819, H-8188, H-9187,
  Kella-Uoasa, L-118, L-6181, Luue-Saqru, M-1188, MC-42, MS-219,
  Maspa-Cavaasa, Maspa-Mavra, Maspa-Raaqa, Mosaa-Iyra, O-3184, Osolaa-Uuoru,
  U-5188, V-2189, W-3197 — exactly the spec's and the feedback-log's list,
  one line each.
- The one-word form: no shipped line carries a bare `starfield` key — grep
  across all of endless-sky/data/ (the word appears only as a quoted
  interface name, _ui/interfaces.txt:1492, and in tooltip text,
  _ui/tooltips.txt — UI contexts parseSystem never parses; the sole
  production caller of parseSystem is SystemData.ts:67 over map systems.txt's
  system nodes). The claim holds in its stated sense (a system-node key).
- The fix's effect, measured on the shipped data (probe — a temporary vitest
  file written and deleted for this review; the pre-fix parser is
  `git show change/debt-cleanup:src/game/System.ts`, parsed alongside the
  fixed one): map systems.txt, 685 systems — pre-fix unrecognized-key
  warnings: `{starfield density: 23, ramscoop: 93}`; post-fix:
  `{ramscoop: 93}`; other warnings: 0 both ways. The delta is exactly the 23
  starfield systems; nothing else changes. map beyond patir.txt (the only
  other file with system nodes, 9 systems): 2 'habitable' warnings,
  identical pre/post — pre-existing, untouched.
- The port's reduction claim verifies: nothing in src/ consumes a per-system
  starfield density (grep — the only 'starfield' hits outside the chain and
  the tests are the decorative flight-view starfield, FlightScreen.ts:1561-
  1607 — "decoration, not data" — and the Three.js backdrop's visuals,
  Background.ts). Skipping the key is the intended reduction, and the fix
  makes it fire.
- The record defect (finding 1): the spec's Parity-rows section and
  Deviations section rest on "the Renderer row's recorded deviation".
  PARITY.md:37 (the Renderer row) says "deviation — recorded in DESIGN.md
  §10" — but DESIGN.md §10 carries no starfield/background-density row (full
  table read; grep 'density'/'starfield' across DESIGN.md/LIMITS.md/PARITY.md:
  the only starfield mentions are the warp-visuals row, the flight-view's
  "static decorative starfield" line, and the §11 UI decision). The
  faithfulness contract (DESIGN.md §3) requires every visible difference to
  be "a documented deliberate deviation (this document)", documented in §10.
  The pointer is broken — pre-existing since b7eccc0 (the Renderer row's
  introduction) — but this change set's spec repeats it and leans on it for
  "Deviations: none". The reduction is substantively real and intended, and
  the fix's authorization is solidly recorded; the defect is the record
  chain (finding 1).
- The reference's own test tree: endless-sky/tests/unit/src/ holds no
  test_system.cpp (verified by listing; no test file mentions starfield) —
  the tests are written against the reference's source lines and the real
  data files (the oracle pattern the debt-cleanup review recorded), not
  ported from reference unit tests that do not exist.

## Constitution conformance

conforms on the change's substance; the record chain carries one finding
(finding 1, P1-adjacent):

- P1 (faithfulness): the fix moves the port toward the skip chain's stated
  intent; the underlying reduction (no density consumption) is intended and
  pre-existing — but the §10 record the spec cites does not exist (finding
  1). The owner decides the record fix's shape.
- P2 (spec before code): d726cd1 (spec) precedes 3138574 (fix); the tip
  cites the REQ IDs. ✓
- P3 (one architecture per milestone): the fix lands on main's parser; no
  new architecture. ✓
- P4 (producer ≠ reviewer): degraded review recorded (same model, fresh
  context, did not write the diff); every gate re-measured, not accepted on
  trust. ✓
- P5 (tests mirror the reference): the tests cite the data's real form and
  the chain's stated intent; no reference test exists for System parsing
  (verified) — the oracle pattern applies. ✓
- P6 (submodule read-only): R4 PASS; the diff is empty under endless-sky/. ✓
- P7 (numbers over vibes): every number below re-measured from raw
  artifacts; the record defect is finding 1. ✓
- P8 (credential sweep): R5 PASS; no credential material in the diff. ✓
- P9 (plain wording): the spec, tests and feedback-log text are plain. ✓
- P10 (degrade honestly): the degraded review is recorded here; the ramscoop
  sibling drift and the broken §10 pointer are recorded, not hidden. ✓

## Gate numbers

(all re-measured by me unless marked otherwise; my runs overwrote the
gitignored reports/ — the numbers below are from my runs)

- typecheck: pass (conformance R1, in the full run below).
- unit: pass, 1180/1180 in 68 files (`npx vitest run`, Vitest 5.1.1,
  1.12s) — matches the claim (debt-cleanup's 1179 + the new pin).
- e2e: pass (conformance R3, full run below).
- conformance: full mode re-run by me — `bash scripts/conformance.sh .
  full`: 0 fails, 2 warnings — R10 (no reviews/change-starfield-literal.md
  on branch — this file is it) and R11 (3 unmerged change/* branches — the
  recorded deliberate choices in the stack shaping-log:
  change/starfield-literal, change/debt-cleanup, change/workflow-docs-sync).
  R1/R2/R3/R4/R5/R6/R7/R9 PASS; R8 lane C (critical: content parsing — the
  touched test file lives under src/data/; standards/gates —
  docs/feedback-log.md matching its pattern). Fast mode re-run after this
  artifact landed: see the addendum at the bottom.
- mutation score (the System.ts scope the producer ran): `npx stryker run
  --reporters json --mutate "src/game/System.ts"` — 318 mutants, 315/318 =
  99.06% (314 Killed + 1 Timeout detected; 3 Survived: L247, L298, L338) —
  matches the claim to the digit, with the identical survivor set at
  identical locations and replacements to the debt-cleanup record. The
  counting method verified at the source: mutation-testing-metrics
  calculateMetrics.js — totalDetected = timeout + killed; mutationScore =
  totalDetected / totalValid × 100. The ≥80% threshold confirmed from the
  run config (thresholds: high 80, low 60).
- Two discarded contended runs, recorded for provenance: my first Stryker
  run raced the concurrent conformance job (a SIGABRT'd vitest child; three
  empty-reason Timeouts including the L298 recorded equivalent) — discarded.
  My first conformance run's R3 check-run crashed under the same contention
  (empty failure detail; playwright's own .last-run.json from the detail
  re-run says "passed", failedTests: []). Both were re-run clean and
  sequentially; the clean runs above are the recorded numbers, and they
  reproduce the producer's claims exactly. The clean Stryker run holds one
  Timeout the debt-cleanup run killed (L180, `stars: []` → the marker: empty
  reason, 7632ms; sibling ArrayDeclaration mutants killed in 8-274ms; no
  loop exists in the parse path — no `while` in System.ts or the test file)
  — a detected mutant, score and survivor set unaffected; a runner-timing
  artifact of my single-module run.
- coverage: informational, n/a — no coverage gate is configured in this
  stack (the debt-cleanup review recorded the same); the change touches one
  source line, already inside the mutation scope. The suite grew 1179 →
  1180.

## Survivor scrutiny (question 6 — the recorded equivalents)

The three survivors are the debt-cleanup entry's recorded equivalents; I
re-verified each against the current source (the fix was in-line, so the
record's line numbers are unchanged — verified: the BlockStatement survivor
reports start line 338, the branch's `{`):

1. System L247 (`getSize() >= 2` → true): a size-1 `departure` under the
   mutant reads tokenOr(1) = '' out of range → Number('') = 0, isFinite →
   sets jump/hyper departure to 0/|0| = 0 — the same values the defaults
   hold (System.ts:183-184) and the same end state the guard's skip produces.
   CONFIRMED.
2. System L298 (`!== 'object'` → false): non-object grandchildren carry no
   'sprite' child node → numericString returns '' → the :300 guard skips
   them — identical result. CONFIRMED.
3. System L338 (BlockStatement `{}` — the record's "continue → {}"): the
   skip-chain branch is the loop body's end — its body is the comment +
   `continue`, and emptying it leaves the same control flow (the else
   belongs to the same chain, so a matching key still skips the warning).
   CONFIRMED.

No mutation-survivor pattern the suite should have constrained is left
untriaged: every mutant on the changed line is killed (verified from the
raw JSON: all 12 at line 338 — StringLiteral ×4, EqualityOperator ×4,
ConditionalExpression ×4 — Killed; the suite feeds the quoted form and
asserts silence, so any literal or operand mutation drops the key to the
warning and fails), and the thirteenth there is the recorded BlockStatement
equivalent.

## Test quality (question 5)

Non-vacuous. The skip-chain entry asserts silence per key (toHaveLength(0))
— any literal or operand mutation drops the key to the warning and fails the
test (empirically: all 12 mutants at the changed line are killed). The new
pin asserts the warning content ('unrecognized key'), not a truthy check.
The tests cite the data's real form (the quoted key exactly as the data
writes it) and the chain's stated intent; the reference has no unit test for
System parsing (verified) — the oracle pattern the debt-cleanup review
recorded applies. No snapshots of the code's own output. The describe-level
comment's stale enumeration is finding 2.

## Adversarial pass (question 4)

Inputs named, findings stated:

- Does anything else depend on the one-word 'starfield' skip? grep src/ for
  'starfield': the skip chain (System.ts:338), the skip-chain test's
  comment/entry, the flight view's decorative starfield (FlightScreen.ts —
  SVG dots, no data), the Three.js backdrop's visuals (Background.ts — no
  density input), style.css. No other code reads a 'starfield' key. Found
  none.
- The quoted form vs the tokenizer: DataParser.ts:86-95 keeps a quoted
  string as one token (quotes stripped) — the test's assumption holds in
  code, not just comment; empirically, the 23 shipped lines now match the
  chain (the probe). A missing closing quote warns and keeps the token
  (DataParser.ts:88-93) — no shipped line here is malformed.
- Other shipped data files: grep endless-sky/data/ for both forms — the
  quoted key exists only in map systems.txt; the bare one-word key exists in
  no file. The only other file with system nodes is map beyond patir.txt
  (the sole production caller is SystemData.ts over map systems.txt;
  FleetData/PhraseData reference kahet asset files carrying no system
  nodes) — probed: identical pre/post. The fix changes no other file's
  behavior.
- Boundary values: the chain matches exact string equality — no numeric
  path (the port skips the value; the reference reads it — the recorded
  reduction). A `"starfield density"` line with a non-numeric or missing
  value: the port skips regardless (no value parse) — the reference would
  read Value(valueIndex); unreachable divergence class, pre-existing, same
  for every skipped key.
- Empty/null: the quoted form + '.2' — pinned; the one-word pin — pinned. A
  system node carrying both forms: handled independently (one skips, one
  warns) — the chain is per-key; the two pins cover both paths.
- Ordering: the if/else chain's operands are disjoint literals — order
  cannot matter.
- Error paths: the one-word fall-through warns via the existing
  unrecognized-key path (System.ts:341-342); the wave-2 no-sink test covers
  that path without a sink (SystemData.test.ts:385-394, 'nonsense 1') — the
  spec's Tests section cites it correctly.
- Save compatibility: nothing serialized changes (parse-only; the System
  shape unchanged).
- State shared across sessions: parseSystem is pure; no module state
  touched.
- Credential leakage: none (R5 PASS; no secret-like strings in the diff).
- Submodule edits: none (R4 PASS).
- Critical-path side effects: gate scripts unmodified (R9 PASS); the only
  non-spec, non-test file touched is docs/feedback-log.md — the record the
  change set's nature requires.
- Session-tooling strays (not part of the change set): a 0-byte file named
  `orlds|` appeared at repo root mid-session (mtime during my gate runs;
  the tree was clean at start; nothing in src/, e2e/ or scripts/ writes it)
  — removed; the tree is clean at artifact time except this file. My probe's
  temporary files (review-probe.test.ts, src/game/__review_prefix_System.ts)
  were written and deleted for this review — the tree carries neither.
- The sibling drift found while probing (not a finding against this diff —
  pre-existing, out of scope, for the owner's routing): the skip chain's
  `'ramscop'` literal (System.ts:337, introduced b7eccc0, Milestone 2)
  matches nothing the data writes — the shipped data writes `'ramscoop'` (93
  lines in map systems.txt) and the reference reads `"ramscoop"`
  (System.cpp:218-229; the Remove branch :160). The port carries no
  ramscoop/solar concept (grep src/ — the chain line and the test are the
  only hits), so skipping would be the intended reduction — but the literal
  never fires, and 93 unrecognized-key warnings reach the parse of the
  shipped data (measured: `{ramscoop: 93}`, identical pre/post this fix).
  Same class as the starfield drift this change set fixes; none of the 23
  starfield systems carries a ramscoop line (verified), so the two drifts do
  not interact. Also pre-existing and out of scope: 2 'habitable' warnings
  in map beyond patir.txt (the chain has no 'habitable' operand; the
  reference reads it at System.cpp:410-413). I did not fix or test either —
  the drift rule routes them to the owner's decision, the same shape the
  starfield drift took.

## Provenance (question 7)

Both commits carry Spec: and Agent: trailers; the tip cites REQ-0004.1/
REQ-0004.2; d726cd1 cites the spec itself. Reviewer:/Gates: follow the
previous change set's convention (they land on the review-artifact commit
and the owner's merge commit). The owner's decision is recorded in the
stack's shaping-log.md (change/github-pr-flow @ 6eff31d, last table row,
"confirmed — owner decision", the decision card quoted). The feedback-log
entry's disposition moved only because the decision is recorded — per
review.md's rule ("the entry's status changes only when the decision is
recorded"). The review-log (docs/review-log.md) carries the debt-cleanup
findings' dispositions (line 6 — the starfield list correction, accepted
and fixed in 0fb8be5, verified on the debt-cleanup branch); this review's
findings disposition there when the owner does.

## Touchdown (question 9)

A behavior change carries what its nature requires, and this change set has
all of it: the spec diff (specs/0004, precedes the fix), the implementation
(System.ts, one line), unit tests citing the data's real form and the chain's
intent (SystemData.test.ts, +13 −6), mutation coverage of the changed module
(the System.ts scope, re-run — 315/318 with the recorded survivors), the
feedback-log record (the drift entry resolved with the decision), and the
review artifact (this file). The docs-only surface (feedback-log) carries
its concordance — the entry's claims verify against the diff and the probe.

## Escalations

1. Degraded review (mandatory trigger): the reviewer ran on the same model
   as the producer (basalt, fresh context, did not write the diff). Per
   review.md the owner's reading burden rises: the owner reads the full spec
   diff (81 lines) plus this artifact and the gate numbers. Every gate
   number and parity claim above was re-measured from the raw artifacts, not
   accepted on trust.
2. Lane C: R8 confirms (critical: content parsing — the touched test file
   lives under src/data/; standards/gates — docs/feedback-log.md matching
   its pattern). No auto-merge; the owner decides. The branch is the stacked
   PR (PR #4 per the shaping-log row; PR #2 merges first — GitHub retargets).
3. Finding 1 (the broken §10 record chain) — P1-adjacent: the owner decides
   the fix's shape (add the §10 row — retroactive recording of the landed
   Phase-1 reduction — or repair the PARITY.md pointer and the spec's
   citation). Non-blocking for the code; the loop continues with the
   producer's fix and a round-2 re-review.
4. The ramscoop sibling drift (+ the habitable warnings) — pre-existing, out
   of scope, recorded here for the owner's routing (the drift rule:
   escalated, never silently fixed — the producer correctly did not fix them
   inside this change set).

## Findings for the review log

1. **The spec's deviation record chain points at a record that does not
   exist — specs/0004-starfield-literal.md, the Parity-rows section and the
   Deviations section (resting on the pre-existing PARITY.md:37 pointer).**
   The spec says the port's starfield background "is a deviation recorded in
   DESIGN.md" and that the underlying reduction "is the Renderer row's
   recorded deviation". PARITY.md:37 (the Renderer row) says "deviation —
   recorded in DESIGN.md §10" — but DESIGN.md §10 carries no
   starfield/background-density row (verified: full table read; grep
   'density'/'starfield' across DESIGN.md/LIMITS.md/PARITY.md finds no such
   record). The faithfulness contract (DESIGN.md §3) requires every visible
   difference to be "a documented deliberate deviation (this document)",
   documented in §10. Why it matters: P1 — the port's renderer differs from
   the reference's density-modulated starfield; the record that is supposed
   to make that difference acceptable is missing, and the spec leans on it
   for "Deviations: none". The defect is the record chain (pre-existing
   since b7eccc0 — the Renderer row — but this change set's spec repeats and
   relies on it), not the fix: the reduction is substantively real and
   intended (nothing in src/ consumes density — verified), and the fix's
   authorization is solidly recorded. Suggested direction: add the §10 row
   (retroactive recording of the landed Phase-1 reduction,
   owner-confirmed), or repair the PARITY.md pointer and the spec's citation
   to point at where the reduction is actually recorded. The producer's call
   with the owner; the fix is a docs edit, no code change.
2. **The describe-level comment was not updated with the fix —
   src/data/SystemData.test.ts:172-180.** The comment enumerates the skip
   chain as "hazard, haze, ramscop, jump range, shrouded, hidden, starfield,
   arrival, music, speed" — after the fix the chain's key is 'starfield
   density', not 'starfield' (the entry-level comment at :188-191 was
   updated; the describe-level enumeration was not). And the claim "ramscop,
   starfield and speed carry no lines in the shipped data (defensive
   entries)" is literally true only for the exact strings — for 'ramscop' it
   obscures the mismatch this review surfaced: the data writes 'ramscoop' on
   93 lines, which never matches the chain's literal and warns (see the
   adversarial pass). 'speed' is accurate (0 lines); 'starfield' is accurate
   for the one-word form (which the new pin now covers). Why it matters: a
   reader comparing the comment to the code sees the mismatch, and the
   "defensive entries" framing hides a real 93-warning drift from anyone
   reading only the test file. Suggested direction: update the enumeration
   to the post-fix chain, and reword the ramscop claim to match reality (or
   fix the literal in its own change set, per the owner's routing).

Record-only notes (not findings):

- The spec's Pin line cites agentic-stack@15b6920 while docs/STACK.md
  records 14240c0; 15b6920 is an ancestor of 14240c0 and of the stack tip,
  and templates/spec.md is identical at c1672be/15b6920/14240c0/6eff31d
  (0-line diffs) — the spec's claim ("template unchanged since its re-copy
  at c1672be") holds as stated. Noted so the owner knows the record's exact
  shape.
- The one-word "no shipped line" claim is about system-node keys; the word
  "starfield" does appear in shipped data as a quoted interface name
  (_ui/interfaces.txt:1492) and in tooltip text (_ui/tooltips.txt) —
  contexts parseSystem never parses (the sole production caller is
  SystemData.ts:67 over map systems.txt). The claim holds in its stated
  sense.
- The clean Stryker run holds one Timeout (L180) the debt-cleanup run
  killed — a detected mutant, recorded above; the score and survivor set are
  unaffected.
- The brief's "last row" pointer for the owner's decision: the row is the
  last of the shaping-log's main table; the file continues with a "##
  Decisions" prose section. The decision exists, is confirmed, and quotes
  the decision card.
- Trailers/convention: Reviewer:/Gates: land on the review-artifact commit
  and the owner's merge commit (the debt-cleanup precedent).

## Verdict

**Escalate to owner.** The change set verifies cleanly: the fix is the one
line the spec promises (System.ts:338, in place), its effect measures
exactly as claimed (the 23 starfield warnings gone, zero collateral — probe
on the shipped data), every gate reproduces to the digit (unit 1180/1180;
conformance full 0 fails, 2 warnings R10+R11; System.ts mutation 315/318 =
99.06% with the identical recorded survivors), the tests are non-vacuous and
every mutant on the changed line is killed, the owner's decision is
recorded, and the stacking is honest (merge base = debt-cleanup tip; the
branch's commits self-contained; PR #2 first, then this). The escalation is
not about the code: (a) the review is degraded (same model as the producer)
— a mandatory trigger — and lane C does not auto-merge; (b) the two findings
go back to the producer — a docs record fix and a comment fix, no code
change — and the loop continues with a round-2 re-review from the raw diff;
(c) the adversarial pass surfaced the ramscoop sibling drift (93 warnings,
pre-existing, same class) for the owner's routing — the producer correctly
left it alone inside this change set. The merge decision is the owner's.

---

## Addendum — conformance fast re-run after this artifact landed

`bash scripts/conformance.sh . fast` re-run after writing this file: R10
flips to PASS (the artifact exists on the branch), R8 still routes lane C;
0 fails, 1 warning in fast mode — R11 (3 unmerged change/* branches; the
recorded deliberate choice — it persists until the merges). (Full mode was
run before this artifact landed and recorded its two warnings above — the
R10 discharge is this file.)