# Review summary — change/workflow-docs-sync (docs-only change set)

Date: 2026-12-07
Reviewer: independent reviewer session, basalt — independent of producer:
degraded (same model, fresh context; did not write the diff). Recorded as
an escalation trigger per the brief, review.md and constitution P4/P10.
Read: the specs/ change (none — the diff carries no specs/ file; the
docs-only nature rests on the owner's recorded instruction, verified
below), the code diff (`git diff 80563e3...change/workflow-docs-sync`,
hunk by hunk, plus the branch's one commit and its trailers), the gate
output (conformance fast and full re-run by me, below), the concordance
sources the brief names on the stack repo's working tree at branch
change/github-pr-flow (review.md "The pull request and the loop" and
"What reaches the owner", internal-pr-review.md, WAY-OF-WORKING.md stage
5, gating.md, and the shaping-log rows of 2026-12-07 — lines 25, 27, 29,
30, 31 — plus constitution.md), the repo's other workflow docs (docs/
review-log.md, docs/feedback-log.md headers and entries, specs/
TEMPLATE.md, docs/RECONCILIATION.md), the repo's own git history for the
cited dates (root commit, origin state — live `git ls-remote`, and the
draft PR states via `gh`), and the precedent artifact
reviews/change-debt-cleanup.md on change/debt-cleanup. I did not read
the producer's summary of any of it; the handover's claims were treated
as claims to verify.

Merge base: `80563e3` (main's tip; the PR #1 merge — the D1 change set,
merged through GitHub PR #1 per shaping-log row 30). The branch is one
commit: `f58d21f`. Working tree clean at review start; no uncommitted or
untracked work (`git status --porcelain` empty).

Changed files (2, exactly the claimed docs-only set): `AGENTS.md`
(+6 −3), `docs/STACK.md` (+3 −0). Zero lines under src/, zero specs/
file, zero gate-script edit (R9 PASS), zero lines under endless-sky/
(R4 PASS). The docs-only claim verifies against the diff.

## What changed

The repo's discipline summary predated the GitHub flow the stack
standards adopted on 2026-12-07, and the stack pointer doc was silent
about the stack repo having no remote. AGENTS.md's branch-discipline
bullet now carries the vehicle: change branches pushed to origin when
created, draft PRs while in flight, merges through the GitHub PR (merge
commit, branch history preserved), main's protection since 2026-12-07 as
the mechanical floor. docs/STACK.md notes the stack repo's local-only
state (owner decision 2026-12-07 — remote deferred) so citations
pointing at stack artifacts from this repo's logs are honest about
resolving into the local repo until it has one. Nothing else in either
file was touched.

## What it affects

No behavior: no source file, no test, no gate script, no spec — so no
game behavior, no save compatibility, no deployment surface, no suite
movement. The affected surface is the docs layer: the repo's workflow
discipline summary (AGENTS.md) and its stack pointer doc (docs/STACK.md)
now match the adopted standard instead of the pre-GitHub state.

## Spec agreement

agree — with the spec question itself resolved by record, not by a diff.
The change set carries no specs/ file. The owner's recorded instruction
(stack shaping-log row 31, 2026-12-07 night): "Integrate workflow, fix
docs, I'm afk" — and row 31 names this change set's exact scope:
"BoundlessSky's AGENTS.md branch discipline and STACK.md citation note
sync on a dedicated docs branch, change/workflow-docs-sync". The
stack's own landing plan scoped the convention's arrival here the same
way (internal-pr-review.md landing point 5: "BoundlessSky: no file
copies change; the convention reaches the repo through the stack pointer
(the AGENTS.md section) and the pin"). Constitution P2 ("A behavior
change edits the spec first") is not triggered: this change set changes
no behavior (0 source lines, verified above). Every changed hunk maps to
a purpose the commit states: the AGENTS.md hunk to the GitHub vehicle
(review.md), the STACK.md hunk to the local-citation note
(internal-pr-review.md + the shaping-log deferral row). No hunk exceeds
the recorded scope, and the recorded scope is fully covered. REQ IDs:
none exist for this change set (docs-only); R7 PASSes — the tip commit's
`Spec:` trailer cites the requirement (owner instruction 2026-12-07 +
stack shaping-log).

## Parity verdict

faithful — and for a docs-only change set the reference is not the
endless-sky submodule but the stack standard the docs describe. Each
claim was checked clause by clause against the stack working tree on
change/github-pr-flow (the brief's authoritative source; note the stack
repo's own main sits at exactly the pin, 14240c0 — the standard lives on
the stack's unmerged branch, recorded under note 1), not just asserted:

- "pushed to origin when it is created and opened as a draft PR while
  the work is in flight" — review.md:46-49 carries the same wording
  ("pushed to origin when it is created and opened as a draft PR while
  the work is in flight"); WAY-OF-WORKING.md stage 5:126-128 ("the
  branch is pushed when it is created, the PR merge updates origin/main,
  and local main follows by pull"). Verified live for this very branch:
  `git ls-remote` shows origin/change/workflow-docs-sync at f58d21f (the
  local tip), and `gh pr view` shows PR #3 open, draft, head
  change/workflow-docs-sync, base main — the change set follows the rule
  it documents.
- "one active change branch at a time" — review.md:66-73 ("One person
  keeps one active change branch at a time (R11 warns on a second
  change/* branch) ... a solo second branch is only a very deliberate,
  recorded choice. The record lives in the shaping log"); shaping-log
  row 25 (the owner's "Everything should be branches", strict). The
  pre-existing clause survives the diff unchanged (verified in the hunk).
- "merges run through the GitHub PR (merge commit, branch history
  preserved)" — review.md:60-62 ("The owner merges through the GitHub PR
  (merge method: merge commit, branch history preserved); local main
  follows by pull"); gating.md:42-48; the precedent is real: PR #1's
  merge commit is main's tip 80563e3 (shaping-log row 30: "merged
  through GitHub PR #1 (merge commit 80563e3, branch history preserved;
  the first merge under the new main protection — direct pushes still
  rejected)").
- "there is no direct-to-main path for any author" — review.md:51-52,
  verbatim; gating.md:47-48 ("there is no direct-to-main path for any
  author"). Pre-existing clause, preserved.
- "enforced by main's protection since 2026-12-07" — review.md:52-54
  ("The mechanical floor is the repo's protection: where configured it
  rejects direct pushes (BoundlessSky's main since 2026-12-07)");
  shaping-log row 29 records the configuration the same day ("PR
  required, 0 approvals (owner self-merge), force-push and deletion
  blocked, admins included — direct push verified rejected by probe the
  same day"). The date is right; the enforcement claim is the recorded
  probe, which is the evidence the standard itself names.
- The STACK.md note — internal-pr-review.md:20-24 ("the stack repo has
  none yet, so its change sets keep the local flow until it gets one.
  While that is so, citations pointing at stack artifacts from another
  repo's logs (stack SHAs, shaping-log rows) are pointers into the local
  repo — not GitHub-resolvable until the stack repo has a remote");
  shaping-log row 29 ("Stack repo remote: deferred by the owner — the
  stack repo keeps the local flow until it has one"), row 27 ("The stack
  repo itself has no remote yet — the rule is vacuous there until it has
  one; a remote for the stack repo is a separate open item for the
  owner"). The note's wording matches both, and its date (owner decision
  2026-12-07) matches row 29. "This repo's logs" is exactly the "another
  repo's logs" the standard addresses, from the stack's side.
- The dates the brief names: main protection 2026-12-07 ✓ (row 29);
  stack remote deferred 2026-12-07 ✓ (row 29); BoundlessSky remote since
  2026-11-23 — the diff does not cite this date, but the stack's claim
  (internal-pr-review.md:18: "BoundlessSky has had its remote since
  2026-11-23 (the repo's creation; pushes since)") checks against the
  repo's own history: the root commit is 8b4314c "Initial commit:
  project README", dated 2026-11-23, and origin is live. No wrong date
  found anywhere in the diff.
- The old bullet's content was not weakened: all three pre-existing
  clauses (reviewed branch named `change/<slug>`; one active change
  branch at a time; no direct-to-main path for any author) survive
  inside the new wording — verified in the diff hunk, which replaces the
  3-line bullet with a 6-line one and touches nothing else in the file.

## Constitution conformance

conforms. P1 (faithfulness is the requirement): no drift — the docs now
match the standard they cite, clause by clause above; the reference for
workflow docs is the stack's confirmed artifacts, and nothing in the
diff differs from them without a record. P2 (spec before code): no
behavior change, so not triggered; the commit still cites the
requirement (`Spec:` trailer). P3 (one architecture per milestone):
untouched (see note 2 for the RECONCILIATION wording observation). P4
(the producer is not the reviewer): this session did not write the diff;
no gate the producer ran is the sole basis for trust — conformance fast
and full were both re-run by me, and the origin/PR states were measured
live. P5 (tests mirror the reference): n/a, no tests touched. P6 (the
submodule is read-only): R4 PASS; the diff is empty under endless-sky/.
P7 (numbers over vibes): every gate number below was re-measured with
its method. P8 (credential sweep): R5 PASS; the 12 changed lines carry
no secret-shaped string. P9 (plain wording): the new wording names the
thing and the fact, subject-verb order, no embellishment. P10 (degrade
honestly): the degraded review is recorded here; the R11 warning and its
record are stated, not hidden; the pin/stack-branch state is recorded
under note 1 rather than glossed.

## Gate numbers

(all re-measured by me unless marked otherwise)

- conformance fast (`bash scripts/conformance.sh . fast` on the branch):
  0 fails, 2 warnings — R10 (no reviews/change-workflow-docs-sync.md on
  the branch; this file discharges it) and R11 (2 unmerged change/*
  branches — change/debt-cleanup and change/workflow-docs-sync; the
  recorded deliberate choice under the owner's instruction, shaping-log
  row 31: "R11 warns until it merges"; review.md:70-73 confirms the
  warning persists until the branch is merged, archived, or deleted).
  R1 typecheck, R4 submodule integrity, R5 credential sweep, R6 new
  exports tested, R7 commit cites requirement, R9 gate integrity all
  PASS; R8 triage hint routes lane C (critical: standards/gates). Matches
  the claimed gate state exactly.
- conformance full (`bash scripts/conformance.sh . full`): 0 fails, the
  same 2 warnings; R2 unit suite PASS, R3 e2e suite PASS added.
- mutation score: n/a — no module changed (docs-only); the gate's scope
  is changed source modules, of which there are none.
- coverage: informational, n/a — no coverage gate is configured in this
  stack (the D1 and debt-cleanup reviews recorded the same); the diff
  touches no code surface.
- typecheck/unit/e2e: pass, via R1/R2/R3 in the full run above.

## Adversarial pass (question 4 — docs-only adaptation)

Inputs named, findings stated:

- Dates — the breakable claims of a docs diff. All three verified above
  against the shaping-log rows and the repo's own git history; no wrong
  date found.
- The enforcement claim ("enforced by main's protection"): the evidence
  is the recorded probe (shaping-log row 29, "direct push verified
  rejected by probe the same day"); the configuration itself lives on
  GitHub and is not re-verifiable from the repo — taken as recorded,
  consistent with review.md's wording ("where configured it rejects
  direct pushes"). No misbehaving sequence found: a direct push is
  rejected by the protection; a PR merge without the branch history
  would contradict review.md's merge-method line, but that is the
  owner's merge act, not this diff's.
- "one active change branch at a time" vs the two unmerged change
  branches on the repo right now: not a contradiction the diff creates —
  review.md itself carries the recorded-choice exception ("a solo second
  branch is only a very deliberate, recorded choice. The record lives in
  the shaping log"), row 31 records it, and R11's warning persisting is
  the standard behaving as designed. The diff does not weaken the
  single-track rule (the clause survives verbatim).
- Concordance both ways (the brief's explicit check): docs/review-log.md
  on main is header-only — the debt-cleanup review's dispositions ride
  that change set, verified present on change/debt-cleanup and on
  origin/change/debt-cleanup (69a48b9, "Review log: the debt-cleanup
  review's two findings, dispositioned"), per shaping-log row 31; not a
  stale claim on main. docs/feedback-log.md headers and entries:
  historical failure records (gate misses, mutation numbers, the R2
  bug) — no branch-flow claim the diff should have updated. specs/
  TEMPLATE.md: the spec template (status lifecycle, REQ discipline,
  parity trace) — no flow claim. docs/RECONCILIATION.md: the standing
  rules are architecture discipline; see note 2 — checked, not a
  finding. No claim found elsewhere that this change set's nature
  requires fixing.
- Credential leakage: none (R5 PASS; the diff is 12 lines of workflow
  prose).
- Submodule edits: none (R4 PASS; diff empty under endless-sky/).
- Critical-path side effects outside the spec's scope: gate scripts
  unmodified (R9 PASS); the debt-cleanup change set's reviewed scope is
  untouched — the file sets are disjoint (verified by diffing both
  branches against main: debt-cleanup touches docs/feedback-log.md,
  docs/review-log.md, three test files and its own review artifact; this
  branch touches AGENTS.md and docs/STACK.md only).
- Boundary values, empty/null inputs, negative and huge numbers,
  ordering of operations, error paths, save compatibility, state shared
  across sessions: n/a for a docs-only diff — stated, not skipped; the
  diff contains no logic of any kind.

## Escalations

1. Degraded review (mandatory trigger): the reviewer ran on the same
   model as the producer (basalt, fresh context, did not write the
   diff). Per review.md "What reaches the owner" the owner's reading
   burden rises: the owner reads the full diff — here 12 lines across 2
   files — plus this artifact. Every gate number and concordance claim
   above was re-measured from the raw artifacts (stack working tree,
   shaping-log rows, git history, live origin/PR state), not accepted on
   trust. Per the standing rule (degraded + lane C always reaches the
   owner), this artifact reaches the owner.
2. Lane C (R8: standards/gates pattern): the touched files are the
   repo's discipline summary and its stack pointer doc — the standards
   area. No auto-merge; the owner decides and merges through PR #3
   (draft, verified). The merge is not done until origin shows it
   (WAY-OF-WORKING.md stage 5).

## Findings for the review log

none.

Record-only notes (not findings):

1. The pin and the stack branch: STACK.md's pin (14240c0, recorded
   2026-12-07) is exactly the stack repo's main tip, and none of the
   three copied files (scripts/conformance.sh, specs/TEMPLATE.md,
   stryker.conf.json) changed between 14240c0 and the stack branch HEAD
   (verified: `git diff --name-only 14240c0..HEAD` on the stack repo
   touches only WAY-OF-WORKING.md, gating.md, internal-pr-review.md,
   review.md, reviews/change-github-pr-flow.md, shaping-log.md,
   triage.md). The GitHub-PR-flow standard the AGENTS.md bullet now
   summarizes therefore lives on the stack's unmerged branch
   change/github-pr-flow (5 commits ahead of stack main; owner-confirmed
   — shaping-log rows 29 and 31 — with the standards review's Keep
   artifact on that branch). The pin stays accurate for its stated
   purpose (the update path for the copies); moving it is the update
   path's work, on its own change branch, when the stack branch merges —
   the stack repo keeps the local flow until it has a remote, so that
   merge is the stack owner's act. Recorded so the owner sees the exact
   state the citation resolves against.
2. docs/RECONCILIATION.md's standing rule ("New work lands on main (or
   on a branch that re-verifies against main before merging)") predates
   the strict flow; read literally against it, the direct-to-main option
   is no longer available. Not a finding, and checked deliberately
   because the brief names the file: the sentence's substance (one
   architecture per milestone; verify against main before merging)
   matches AGENTS.md's untouched Branch-discipline text ("New code is
   verified against main before it merges") and constitution P3; its
   parenthetical branch path is now the only path; the stack's landing
   plan scoped the BoundlessSky sync to the AGENTS.md section
   (internal-pr-review.md landing point 5); and the recorded scope of
   this change set is the two files it touches (shaping-log row 31).
   Flagged so the owner can tighten the literal wording in a future
   docs pass if they want it — the monthly staleness sweep (WAY-OF-WORKING
   stage 6) is the standard's own mechanism for residual drift.
3. Trailers: f58d21f carries `Spec:` (owner instruction 2026-12-07 +
   stack shaping-log) and `Agent:` (OpenChamber session, basalt); the
   tip cites the requirement — R7 PASS. Reviewer:/Gates: follow the
   previous change sets' convention (the debt-cleanup review recorded
   the same): they land on the review-artifact commit — the producer
   carries this artifact, per the brief — and the owner's merge commit.
4. The change set follows the rule it documents: the branch was pushed
   to origin (verified live: origin/change/workflow-docs-sync = f58d21f
   via `git ls-remote`) and is open as draft PR #3 (verified via `gh`;
   PR #2, debt-cleanup, is likewise draft, matching shaping-log row 30).

## Verdict

**Escalate to owner.** The change set itself verifies cleanly: the
docs-only scope is exact (2 files, +9 −3, nothing else touched), every
clause of the new wording matches the stack standard it cites (review.md,
internal-pr-review.md, WAY-OF-WORKING.md stage 5, gating.md, shaping-log
rows 25/27/29/31 — checked clause by clause, not on trust), the dates
are right (main protection 2026-12-07; stack remote deferred
2026-12-07; the repo-creation date behind the stack's remote claim
checks against the root commit), the concordance both ways found no
stale claim the change set's nature requires fixing, the gates reproduce
to the digit (fast and full: 0 fails, the two recorded warnings), and
the change set follows the rule it documents (branch pushed, draft PR
#3 open). There are no findings — the escalation is procedural, not
substantive: (a) the review is degraded (same model as the producer) —
a mandatory trigger, and with lane C the owner reads this artifact and
the 12-line diff in full; (b) lane C does not auto-merge — the owner
decides and merges through PR #3. The merge decision is the owner's.

---

## Addendum — conformance fast re-run after this artifact landed

`bash scripts/conformance.sh . fast` re-run after writing this file:
R10 flips to PASS (the artifact exists on the branch), R11 still warns
(the second unmerged change branch — the recorded deliberate choice,
shaping-log row 31; the warning persists until this branch merges, per
review.md), R8 still routes lane C; 0 fails, 1 warning in fast mode.
(Full mode was run before this artifact landed and recorded its single
pair of warnings above — the R10 discharge is this file.)