# Review summary — PR #47 / SPEC-0016 (issue #46)

Date: 2026-12-09
Reviewer: OpenChamber reviewer session, fresh context, did not write the diff —
degraded (same model as producer: basalt; recorded per review.md. The repo's
review-log.md is deprecated per issue #13, so the degradation rides here.)
Read: spec diff, code diff, gate output, parity rows, reference files.
Merge base: dd8f751aea544b91f70746452a5fb7b1dd790cc0 (main at review time).
Changed files (3, +201/−0, single commit 3e2229f):
specs/0016-conversation-done-race.md, src/ui/ConversationScreen.test.ts,
src/ui/ConversationScreen.ts.

## What changed

The conversation screen's done endpoint — the "[ done ]" button click, or the
keyboard activation (Enter / d / D / Space) in the done state — now reports to
the caller exactly once per conversation: `finish()` claims a one-shot
`DoneLatch` before anything else, disables the done button on the first
activation, and only then calls `onDone(endpoint)`. Both activation paths
route through `finish()` (the click listener and handleKey's done branch), so
both ride the same claim; `onDone` is called from nowhere else. A new
conversation is a new screen with its own latch (Game.ts constructs a fresh
ConversationScreen per offer). This closes issue #46's double-accept race —
the async accept handler (Game.finishMission → acceptOfferedMission) kept the
button live through the await, and a fast double-click re-ran the accept —
restoring the property the reference has by construction.

## What it affects

Only mission-offer conversations, and of their endpoints only the accept path
was exposed (decline/defer are synchronous up to the screen replacement —
verified against Game.ts). No save-schema change, no content change, nothing
beyond the normal build for deployment. The sibling offer path (DialogScreen,
no-conversation offers) already carries its own one-shot guard (the `closed`
flag in accept()/cancel(), DialogScreen.ts) — no equivalent exposure there.

## Spec agreement

agree. REQ-0016.1 (report exactly once per conversation; every later
activation ignored): DoneLatch.claim() gates finish(); verified onDone is
called only from finish() (ConversationScreen.ts:648) and finish() is reached
only from the click listener (:247) and handleKey's done branch (:656).
REQ-0016.2 (disable the button before reporting): doneButton.disabled = true
(:646) precedes the report (:648); nothing re-enables it. REQ-0016.3
(suppressed for the screen's lifetime; new conversation = new screen): the
latch is per-instance. The scenario names its test by title; the Tasks list
matches the diff; the cited parity rows exist (docs/PARITY.md "Conversations",
"Mission lifecycle"); the recorded stack pin matches docs/STACK.md (14240c0).
Renumbering sound: main carries no specs/0015; PR #40's in-flight branch owns
specs/0015-escape-ships-menu.md (verified on that branch); 0016 avoids the
collision. The spec's Tests section is honest about what the tests do not
measure (no DOM in vitest — confirmed: the vitest config sets no environment,
default node); see finding 1 for what it does not mention.

## Parity verdict

faithful — checked against the reference myself:
endless-sky/source/ConversationPanel.cpp:167-176 (the ended conversation draws
"[done]"; its click zone calls Exit()) and :491-495 (Exit() pops the panel via
GetUI().Pop(this) — the button is gone the moment it is activated, so a second
activation cannot reach it). The port's deviation (issue #46): the screen
stays mounted and interactive while the caller's async accept handler runs.
This change restores the once-only property without adding behavior the
reference lacks. The spec's Deviations section records the deviation and
cites the owner's fix direction in issue #46 (author Joeppie, OWNER — verified
via gh api).

## Constitution conformance

conforms, with notes: P2 — spec edited first, commit cites `Spec:` and
`Agent:` trailers (verified in 3e2229f). P4 — producer ≠ reviewer honored;
same model as producer, so the review is recorded degraded (above). P5 — no
reference unit test exists to mirror (the reference is immune by
construction); the tests cite what they pin and what they do not. P7 — gate
numbers below; the mutation gate is blocked by finding 1, recorded not hidden.
P8 — R5 credential sweep passes; the diff carries no credential material.
P10 — the spec's stated limits are honest; this summary records the mutation
gate's inability to run rather than skipping the line.

## Gate numbers

(all run by the reviewer in the review worktree, read-only)

- typecheck: pass (tsc --noEmit)
- unit: pass — 73 files, 1266 tests (matches the producer's claim)
- e2e: pass — 24 tests, 1.8 min (full playwright suite; includes the
  conversation journeys: stray-space.spec.ts "Space still advances
  conversation", mission-panel, new-pilot flow). No e2e pins the race itself —
  the spec says so; these confirm no regression in the rendered flows.
- conformance (fast): fails=0, warnings=2 — R10 review artifact (this file
  resolves it), R11 single-track (3 unmerged change/* branches; predates this
  branch — escape-ships-menu (PR #40) and flight-spec-landing-flake).
- mutation score (changed modules): BLOCKED — the change set's own wiring
  pins abort Stryker's dry run (finding 1). Scoped run
  `npx stryker run --mutate "src/ui/ConversationScreen.ts"`: 716 mutants
  instrumented; the initial test run fails on "the screen wiring > finish()
  claims the latch, disables the button, then reports once" (expected -1 to
  be greater than -1) and Stryker refuses to proceed.
- coverage (informational): n/a — no coverage tooling configured; the vitest
  environment has no DOM.

## Escalations

1. Degraded review (same model, fresh context) — per review.md the owner
   reads the full spec diff, not just this summary.
2. Finding 1 (blocking): request changes — the producer's fix round. If the
   interaction proves unfixable inside the repo's idioms, it is a stack-level
   gap (source-pin idiom × mutation gate) and routes to the owner as such,
   not as a silent skip of the gate line.
3. Spec acceptance: SPEC-0016 is `proposed`; proposed → accepted is the
   owner's decision at review (spec-conventions §2). Recommendation: accept
   the spec content — it is accurate, the scenario/test citations check out,
   and the stated limits are honest.
4. R11 single-track warning predates this branch (two other unmerged
   change/* branches) — the owner's call, not this PR's.

## Findings for the review log

1. BLOCKING — src/ui/ConversationScreen.test.ts's two wiring pins read
   src/ui/ConversationScreen.ts via readFileSync and pin exact statement
   forms (`this.doneButton.disabled = true`, `if (this.done) {`). Stryker's
   sandbox serves an instrumented copy of any module in its mutation scope;
   the instrumenter rewrites both forms (the sandbox copy contains
   `this.doneButton.disabled = stryMutAct_…("628") ? false : …` and an
   instrumented `this.done` condition; verified string-by-string against
   .stryker-tmp/sandbox-fDCl5I). Both pins therefore fail in ANY Stryker run
   whose scope includes ConversationScreen.ts — the module-scoped gate run
   and any full-repo run — and the dry-run ConfigError aborts the run before
   a single mutant is tested. The mutation gate (gates/mutation.md §1: scope
   = src/ui/ConversationScreen.ts) cannot produce a score for this change set
   as-is. Reproduced: scoped run, 716 mutants, dry-run failure names the pin
   test. Precedent distinction: the existing source pins survived
   instrumentation because they pin stable substrings (PoliticsWiring's
   `this.politics` against FlightScreen.ts — mutated 2026-12-08, that run
   completed) or modules never in mutation scope (SaveSlotsWiring's Game.ts /
   MenuScreen.ts / SaveSlotsScreen.ts); this change set is the first to pin
   exact statement forms inside a mutated module, and the spec's Tests
   section cites the source-pin idiom without noting the interaction. Note
   the wiring pins are load-bearing: the race regression test drives a local
   mimic of finish(), so it does not exercise the real screen's claim→disable
   →report ordering — only the pins do. Fix is the producer's call: pin
   substrings that survive instrumentation (e.g. `doneLatch.claim()`,
   `doneButton.disabled`, `onDone(this.endpoint)` survive — verified in the
   sandbox copy), or pin the wiring at behavior level via the
   PointerBlur.test.ts injection idiom.

## Verdict

request changes — finding 1 only. Everything else is agree / faithful /
conforms with the gate numbers above. After the producer's fix round (one
commit), re-review from the raw diff, including a mutation run that now
completes; then approve. Spec acceptance (0016) and the merge remain the
owner's decisions.