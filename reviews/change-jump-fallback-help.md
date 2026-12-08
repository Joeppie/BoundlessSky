# Review summary — SPEC-0007, the flight help explains the no-course jump fallback (change/jump-fallback-help)

Date: 2026-12-08
Reviewer: OpenChamber session, basalt — independent of producer: degraded (same model, fresh context)
Read: spec diff, code diff, gate output, parity row, reference files

Merge base: `77e80609b32f186896b00383e39dda933c3240ac` (= main tip). Branch commits:
3af39e8 (spec), 1b76e17 (implementation), d2e929f (mutation fix seed).

Changed files (4, `git diff main --name-only`):
docs/feedback-log.md, specs/0007-jump-fallback-help.md,
src/ui/FlightScreen.test.ts, src/ui/FlightScreen.ts.

## What changed

The flight help panel's groups move from a `buildHud`-local array to an exported
module constant `FLIGHT_HELP_GROUPS` (src/ui/FlightScreen.ts) so a unit test can
pin them; the 'space' line's standalone "M star map" token is replaced by the
no-course jump rule — with no course plotted the jump picks the neighbor the
ship points at, and plotting a course on the map (M) chooses deliberately. Two
unit tests pin the line (the rule phrases) and the block structure (five named
groups, non-empty lines — the mutation fix seed). The feedback log records the
mutation run. No behavior changes: the render loop is unchanged (same data,
same DOM construction), and the jump logic (`engageJump`,
`engageFacingNearestOrMap`, `nearestFacingNeighborName`) is untouched on this
branch.

## What it affects

The flight help panel's copy only. No save compatibility impact (nothing
persisted), no deployment change. No e2e surface: nothing under e2e/ references
the help text (grep: zero hits across all nine spec files), and the change set
touches no e2e. The jump/autopilot behavior is unchanged — the documented rule
is the reference's and the port's implementation of it predates this branch.
R6 passes: the new export `FLIGHT_HELP_GROUPS` is cited by the unit test and
the spec. The exported constant is typed `[string, string][]` (mutable);
nothing in the repo mutates it — noted, not a finding.

## Spec agreement

agree: every changed hunk maps to a REQ/task — `FLIGHT_HELP_GROUPS` + the
'space' line → REQ-0007.1 / task 1; the line test → task 2; the structure
test → task 3 (mutation fix seed); the feedback-log entry → the record the
spec's Tests section promises ("recorded in docs/feedback-log.md"). Every REQ
maps to hunks and tests. REQ IDs are cited by tasks (REQ-0007.1), by the test
comments (SPEC-0007, issue #9, AI.cpp:4889-4911) and by the commit trailers
(1b76e17 and d2e929f cite `Spec: specs/0007-jump-fallback-help.md
(REQ-0007.1)`; 3af39e8 cites the spec itself; R7 passes on the tip).

The cited scenario executes. The spec names the test "the help panel states
the no-course jump rule"; the actual test title is "the key group carrying the
jump states the no-course rule" in describe "the flight help panel (issue #9 —
the no-course jump is explained)" — the spec's name is descriptive rather than
verbatim; the test exists, runs the claimed behavior, and pins exactly the two
claimed phrases. Not a finding; noted for the record.

The 'space' line also drops the standalone "M star map" token, folding the M
binding into the new phrasing ("plot a course on the map (M)"); the binding
information survives and the vocabulary matches the panel's own ("the map",
the header Map button). Within REQ-0007.1's scope — stating the rule requires
the map mention. The tests' deliberate avoidance of the key wording is
verified: neither assertion contains "J" or "Space" as a key token, so either
merge order with PR #12 ("J jumps") leaves them executable.

## Parity verdict

faithful — what was checked against the raw reference (endless-sky/, read-only,
clean; pin 406661ebc undrifted, R4 pass):

- `source/AI.cpp:4889-4911`: the `Command::JUMP | Command::FLEET_JUMP` branch;
  `player.TravelPlan().empty() && !isWormhole` (:4891) → `bestMatch = -2.`,
  over `JumpNeighbors(JumpRange())` or `Links()`, skipping `!player.HasSeen`,
  `direction = link->Position() - ship.GetSystem()->Position()`,
  `match = ship.Facing().Unit().Dot(direction.Unit())`, strict `>` so the first
  maximum wins, `SetTargetSystem(link)` (:4903-4908). The spec's description
  matches line for line, including the line range.
- `source/AI.cpp:4920-4936`: the engage block; :4934 posts
  "Engaging autopilot to jump to the X system." via `Messages::Add` (the
  message log stays available — the port's 4 s fade claim checked at
  `setStatusMessage`, FlightScreen.ts:5411, 4000 ms).
- `keys.txt:14` (reference root): "Initiate hyperspace jump" 106 = 'j' —
  matches the spec's claim that the reference binds the jump to 'j'.

The port's rule implementation (seen link neighbors, facing·direction dot,
strict `>`) lives in `FlightScreen.engageFacingNearestOrMap` /
`nearestFacingNeighborName` — on main, untouched by this change set. The help
panel is this build's UI: no reference file and no parity row covers it, and
the spec says so; docs/PARITY.md's "Flight movement + commands" row (:20,
`AI.cpp` autopilot → FlightSim/FlightScreen, faithful) is unchanged and its
state does not shift. One concordance gap in the confirmation chain the spec
cites: DESIGN.md §10's entry (:218, quoted verbatim by the spec — the quote is
accurate) says "Confirmed — recorded in docs/LIMITS.md", but LIMITS.md nowhere
records the rule and its Jumping entry (:94) describes the no-course path
differently — finding 1. The implementation-vs-reference parity is faithful;
the gap is document-to-document (Q10), not parity drift.

## Constitution conformance

conforms, with notes:

- §1 (faithfulness is the requirement): the documented rule is the reference's
  own, checked verbatim above.
- §2 (spec before code): 3af39e8 (spec) precedes 1b76e17 (implementation).
- §4 (the producer is not the reviewer): this review is DEGRADED — same model
  as the producer, fresh context. Recorded here per §4's enforcement;
  escalated to the owner (see Escalations).
- §5 (tests mirror the reference): the new tests pin this build's UI copy (the
  reference has no help panel); they cite AI.cpp:4889-4911 for the rule the
  copy describes. Appropriate for a copy change.
- §6 (submodule read-only): R4 pass; submodule tree clean (0 dirty files);
  reference files were read, never edited.
- §7 (numbers over vibes): every gate number below was re-run by the reviewer,
  not taken from the producer; one record inaccuracy found (finding 2).
- §8 (credential sweep): R5 pass.
- §9 (plain wording): the help copy is plain, HUD register.
- §10 (degrade honestly): the degraded review is recorded here and in the
  verdict; R11's single-track warning (4 unmerged change/* branches;
  owner-authorized exception for PRs #12/#15 in flight, per the review brief)
  persists by design.

## Gate numbers

All re-run by the reviewer on 2026-12-08 in this worktree; none taken from the
producer.

- typecheck: pass (`tsc --noEmit`, clean).
- unit: pass — 1196/1196, 69 files (matches the recorded 1196; the change set
  adds the two cited tests).
- e2e: not run — fast conformance per the review brief; the change set
  contains no e2e change and nothing under e2e/ references the help text
  (verified by grep across all nine spec files).
- conformance: pass — `mode=fast fails=0 warnings=2`: R10 review artifact
  (pending at run time — this artifact resolves it on disk) and R11
  single-track (4 unmerged change/* branches; owner-authorized exception for
  the in-flight PRs per the brief). R1 typecheck, R4 submodule integrity, R5
  credential sweep, R6 new exports tested, R7 commit cites requirement, R9
  gate integrity all PASS. R8 triage hint: lane C (movement/physics via
  FlightScreen.ts; standards/gates via feedback-log.md) — heuristic, even
  though the change is copy-only.
- mutation score (changed module): FlightScreen.ts module scope — 4942
  mutants, 211 killed, raw 4.27%; detected-over-covered 211/240 = 87.92%;
  4702 NoCoverage; 29 survivors, all on lines this change set did not touch
  (0 on added lines). Added-lines scope (the FLIGHT_HELP_GROUPS block):
  16/16 killed — the whole-array mutant (L729, the array literal spanning
  L729-735) plus three per group on L730-734 (entry→[], name→"", line→"");
  the line test kills the 'space' entry's three plus the whole-array mutant,
  the structure test kills the remaining twelve. Additionally 1 NoCoverage
  mutant sits on an added line — L1280's `{}` on the rewritten for-statement
  (DOM-bound; the vitest environment has no DOM; recorded structural debt,
  PR #12's record). The feedback-log's per-mutant decomposition of the block
  (space's three + whole-array killed by the line test; four groups × three
  survived pre-fix-seed) checks out against Stryker's actual placement. One
  inaccuracy in the entry's buildHud-hunk parenthetical — finding 2.
- coverage (informational): n/a — no coverage reporter is configured on this
  gate path; the module's NoCoverage share (4702/4942) is the DOM-centric
  module's recorded structural ceiling.

## Escalations

1. Degraded review: the reviewer is the same model as the producer (fresh
   context). Per the brief's escalation rule this escalates to the owner
   regardless of verdict (constitution §4).
2. R8 triage hint: lane C (movement/physics; standards/gates) routes the
   merge to owner reading even though the change is copy-only — consistent
   with this escalation.

No drift and no spec disagreement: the parity verdict is faithful; finding 1
is a document-concordance gap (Q10 finding), not parity drift.

## Findings for the review log

1. docs/LIMITS.md:94 ↔ docs/DESIGN.md:218 — the confirmation chain the spec
   leans on ("Confirmed — recorded in docs/LIMITS.md") breaks at its last
   link: LIMITS.md nowhere records the no-course facing-nearest rule, and its
   Jumping entry ("with no target it opens the destination picker") describes
   the no-course path differently from the port (facing-nearest seen neighbor
   first; the star map only when none) and differently from the help copy this
   change set introduces. Pre-existing on main (DESIGN.md and LIMITS.md are
   untouched here), surfaced by this change set's citation. Why it matters:
   the spec's "the rule is confirmed" claim cites a chain a reader cannot
   follow, and the docs now disagree with the new UI text. Suggested
   direction: docs-only fix — record the rule in LIMITS.md's Jumping entry
   (replace/qualify the "opens the destination picker" phrasing with the
   actual fallback), making DESIGN.md §10's cross-reference true — on this
   branch (recorded in the spec) or as a recorded follow-up; producer/owner
   decide. Low severity: docs only, no behavior.
2. docs/feedback-log.md (the 2026-12-08 change/jump-fallback-help entry) —
   "The buildHud hunk's 8 mutants are all NoCoverage on context lines":
   measured 7 NoCoverage mutants in the hunk's new range (FlightScreen.ts
   L1273-1283) — six on context lines and one (L1280, the rewritten
   for-statement) on an added line (its `{}` mutant, NoCoverage, DOM-bound).
   The count and the line classification are off by one. Why it matters: the
   feedback log is the evidence record; a later reader re-checks these
   numbers. Suggested direction: correct the entry ("7 in the hunk's new
   range, all NoCoverage — six context lines, one on the added for-line") or
   state the range counted. Low severity: the substance (nothing killable in
   the hunk; structural DOM debt) holds.

Notes, not findings: the structure test pins the exact group names and order
(stronger than task 3's "named and carries a non-empty line") — deliberate,
explained in the test comment, and what kills the entry→[]/name→"" mutants in
one assertion; d2e929f carries gate numbers in its body without a `Gates:`
trailer, matching the ba2c4fb precedent (SPEC-0005's fix-seed commit, also
Spec+Agent only) — R7 passes on the tip either way; the reviewer cannot
re-verify the pre-fix-seed mutation state (12 survivors) without reverting the
fix seeds — the aggregate 16/16 killed reproduces exactly.

## Verdict

request changes — findings 1-2 are producer fixes (both low severity,
docs/record only; no behavior change, no gate regression; every recorded gate
number reproduces from the reviewer's own runs). Escalated to the owner:
degraded review (same model as the producer, fresh context) per the brief's
rule, and the R8 lane C hint. The change set does what the spec says, nothing
more, nothing less.