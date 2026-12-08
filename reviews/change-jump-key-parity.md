# Review summary — change/jump-key-parity (SPEC-0006: the jump key is J only; Space is inert in the flight view)

Date: 2026-12-08
Reviewer: OpenChamber subagent session, basalt — independent of producer:
degraded (same model, fresh context; did not write the diff). Only one agent
model is available in this deployment, so an independent-model review is not
possible; recorded per constitution P4/P10 and review.md. Lane C: the owner
reads the full spec diff regardless of this artifact.
Read: the full diff (`git diff main...HEAD`, hunk by hunk) and the three
commits' messages and trailers (`git log main..HEAD`); the spec
(specs/0006-jump-key-parity.md, commit 2bb1e9b); the reference's keys.txt
(endless-sky/keys.txt — read-only; :14, :16, and a whole-file grep for
SDLK_SPACE/32); the code the diff touches (src/ui/FlightScreen.ts handleKey
plus the engageJump / engageFacingNearestOrMap / setWarpTarget / targetPlanHop
paths, the help panel, the map aria-label; src/app/Game.ts handleGlobalKey;
src/main.ts the keydown wiring; src/data/UniverseData.ts and SystemData.ts —
the loadUniverse/loadSystem memoization); the parity records the change
touches (docs/DESIGN.md §10, docs/LIMITS.md "Jumping", docs/PARITY.md —
verified it carries no key-binding row); docs/feedback-log.md's new entry;
the mutation artifact (reports/mutation/mutation.json — parsed and recomputed,
not re-run); the stack docs (constitution.md, gates/mutation.md,
templates/review-summary.md, templates/spec.md, docs/STACK.md's pin); issue
#10 and PR #12 on GitHub (public — fetched); the precedent artifact
reviews/change-starfield-literal.md (format and severity vocabulary); the
global wording doc. I did not read the producer's session output; the
handover's claims were treated as claims to verify, and every one I could
check reproduces.

Merge base: `eaa4df5` (main's tip at review start; main advanced to
`77e8060` — PR #11's merge — during the review, see the addendum). The
branch is three commits: `2bb1e9b` (SPEC-0006, the spec — spec-first),
`7afefb1` (the fix + the e2e test + DESIGN.md/LIMITS.md), `2e2e870` (the
mutation-gate record). Working tree clean at review start. PR #12 (draft)
carries the same three commits and says "Fixes #10".

## What changed

The flight view's jump binding was 'j'/'J' plus Space and R as alternates;
it is now 'j'/'J' only (src/ui/FlightScreen.ts handleKey, one hunk: the
condition `event.key === ' ' || canonical === 'j' || event.key === 'r' ||
event.key === 'R'` became `canonical === 'j'`; the comment names keys.txt
:14 and :16). Space and R are inert in the flight view. The change adds one
e2e test ("Space and R are not jump keys; J still jumps"), narrows the
DESIGN.md §10 deviation entry and the LIMITS.md "Jumping" section to the
J-only binding, and records the mutation-gate numbers in docs/feedback-log.md.
The spec lands in its own commit before the implementation, per spec-first.

## What it affects

The flight view's keyboard command surface only: a stray Space no longer
engages the jump autopilot (issue #10's "unclear what is happening" — with
no course plotted the old binding warped the ship to the facing-nearest
neighbor or opened the star map). The J path is unchanged (engageJump, the
Jump button, the star-map course flow all route through the same code). No
save-format, content or deployment surface changes. The DESIGN.md §10,
LIMITS.md and feedback-log.md records are updated with it.

## Spec agreement

agree. Checked requirement by requirement against the code:

- REQ-0006.1 (Space inert): the `' '` term is gone; no branch of handleKey
  matches `' '` (canonical of `' '` is `' '`), so handleKey returns false;
  handleGlobalKey consumes nothing after the screen call. Space engages no
  jump. The e2e inert half pins it (message, status, map overlay, kicker).
- REQ-0006.2 (R inert): canonical `'r'` matches no branch; same fall-through.
  The reference's 'r' is "Select nearest hostile ship" (keys.txt:16),
  unmodeled — R stays inert rather than jump, as the spec says.
- REQ-0006.3 (J engages): `canonical === 'j'` — canonical lowercases
  single-character keys, so 'j' and 'J' both engage; preventDefault +
  engageJump + return true are unchanged. The e2e J half asserts the engage
  message for a plotted course (Arcturus).
- Nothing else in handleKey changed behavior: the diff is one hunk — comment
  plus condition; handleKeyUp, the other branches and the wiring are
  untouched.

The spec's own claims all verify: keys.txt:14 binds 106 ('j') to "Initiate
hyperspace jump"; keys.txt:16 binds 114 ('r') to "Select nearest hostile
ship"; no SDLK_SPACE/32 entry exists anywhere in keys.txt (whole-file grep);
docs/PARITY.md carries no key-binding row (the command keys live in the
DESIGN.md §10 entry, as the spec says); docs/STACK.md records the pin
14240c0 and templates/spec.md is identical at the stack's current HEAD
6eff31d and unchanged since the pin (git diff 14240c0..HEAD empty for the
file; specs/TEMPLATE.md byte-identical); SPEC-0006 carries every template
section. The Deviations section is honest (see Parity verdict). The spec's
task list, however, did not include the in-game help text that issue #10's
proposed fix explicitly asked to update — finding 1 below.

## Parity verdict

faithful — the change closes the jump-key half of the DESIGN.md §10 entry.
What was checked against the reference (endless-sky/keys.txt, read-only):

- keys.txt:14 "Initiate hyperspace jump" 106 — the port now binds the jump
  to 'j' alone, matching the reference.
- No SDLK_SPACE (32) entry exists in keys.txt — in the reference, Space in
  the flight view does nothing (it types into text fields only). The port's
  flight view has no text field (verified: no input/textarea/contentEditable
  in FlightScreen.ts), and Space now engages nothing. Match.
- keys.txt:16 binds 114 ('r') to "Select nearest hostile ship" — the port
  does not model ship selection, so R stays inert rather than jump. Recorded
  as the spec's residual (b), not a deviation.

The spec's two noted residuals are accurately described:

- (a) A focused `<button>` still re-presses on Space. Verified at code
  level: the old code's preventDefault was keydown-only (handleKeyUp does
  not intercept Space), so the native button activation — delivered on
  keyup — was never suppressed by the port, exactly as issue #10 states
  ("the code shows keydown-only suppression"; "worth confirming in a
  browser"). The reference has no buttons, so there is no parity claim
  either way; the issue scopes the re-fire fix to the keep-alternates
  option, which the owner did not take. The PR offers blur-after-click as a
  follow-up. Not browser-confirmed by me (see Findings, record-only notes).
- (b) R inert although keys.txt:16 binds it — verified above; the reference
  command is unmodeled.

One in-product surface still contradicts the parity fix — the help panel and
the map's aria-label tell the player Space jumps (finding 1, blocking). That
is a finding against the change's completeness, not a parity deviation of
the key handling.

## Constitution conformance

conforms, with the degraded-review record:

- P1 faithfulness: closes a visible difference from the reference (the
  Space jump alternate); both residuals recorded. The stale help text
  (finding 1) is the exception the principle names — an unrecorded wrong
  claim in the product — and is escalated as a blocking finding.
- P2 spec before code: 2bb1e9b (the spec) precedes 7afefb1 (the
  implementation); both implementation commits carry `Spec:` trailers;
  conformance R7 PASS.
- P3 one architecture: no new architecture; the edit is inside the existing
  FlightScreen handleKey.
- P4 producer is not the reviewer: this session did not write the diff; the
  review is degraded (same model — the only one available) and recorded in
  the header; lane C does not auto-merge.
- P5 tests mirror the reference: the e2e test cites keys.txt:14/:16 and
  AI.cpp:4934. No unit test added — justified: the key dispatch is
  window/DOM-bound and the unit environment has no DOM (the split
  FlightScreen.test.ts's header states).
- P6 submodule read-only: no submodule change in the diff; conformance R4
  PASS (tree clean, pin not drifted).
- P7 numbers over vibes: every recorded number re-verified below.
- P8 credential sweep: conformance R5 PASS; manual sweep of the diff — no
  credential material.
- P9 plain wording: no "the user" anywhere in the diff (grep); the new text
  is plain and literal.
- P10 degrade honestly: the degraded review is recorded here; the residuals
  are recorded in the spec's Deviations; the mutation debt is escalated,
  not papered over.

## Gate numbers

Re-run or re-verified by me (2026-12-08):

- typecheck: pass — conformance R1 ran `npm run typecheck`, clean.
- unit: pass — 68 files, 1180/1180 (my re-run of `npx vitest run`).
- e2e: pass — `npx playwright test e2e/flight.spec.ts` 5/5 (my re-run,
  49.6s; the new test 10.3s). The producer's 48.6s is session-local (the
  feedback-log entry says the run log is not committed); the committed test
  is the durable pin.
- conformance: pass (fast) — 0 fails, 2 warnings: R10 (no review artifact —
  this artifact fixes it) and R11 (2 unmerged change/* branches —
  change/jump-key-parity and change/hyperspace-exit-distance; the
  owner-authorized single-track exception; the warning persists by design).
  R8: lane C (critical: movement/physics — the `*Flight*` pattern; also
  standards/gates — feedback-log.md is in the change set). R4, R5, R7, R9
  all PASS.
- mutation score (changed modules): module scope — 4925 mutants, 195
  Killed, 0 Timeout, 29 Survived, 4701 NoCoverage; raw score 3.96% — below
  the 80% threshold (gates/mutation.md); the owner-exit route applies.
  Changed-hunk scope — 7 mutants (5 on :5828, 1 on :5829, 1 on :5830), all
  NoCoverage under the vitest runner; triage: 6 killed by the e2e test's
  assertions, 1 equivalent (the removed `event.preventDefault()` on 'j').
  Verified against reports/mutation/mutation.json: the counts match to the
  digit; the Killed mutants all sit in lines 428-719 and the Survived in
  351-718 (the pure-helper region FlightScreen.test.ts pins), exactly as the
  feedback-log entry states; the JSON's embedded source equals the current
  HEAD file, so the recorded run corresponds to this tree. I did not re-run
  Stryker — a re-run would overwrite the artifact the feedback-log entry
  cites.
- coverage (informational): n/a — the unit environment has no DOM; the
  module's ~5,200 DOM-centric lines (5891 total; the helper region 351-719
  is the only unit-reachable part) cannot be reached without DOM test
  infrastructure.

The e2e test genuinely pins the behavior — reasoned through, not assumed:

- Under the pre-fix code, Space/R engage engageJump; with no course plotted
  it falls to engageFacingNearestOrMap, which either posts "Engaging
  autopilot to jump to the X system." (setWarpTarget with announce=true —
  caught by the test's `not.toContainText('Engaging autopilot')`) or opens
  the star map (caught by `toBeHidden()`). The async universe load is warm
  by test time — loadUniverse memoizes over the same systemsPromise fetch
  the flight view's loadSystem already made — so the engage lands inside the
  test's 1500ms window. The test would fail pre-fix.
- Mutant classes (verified mutant by mutant against the JSON): `!== 'j'`
  and the `true` constant make Space/R engage → the inert half fails; the
  `""` literal, the `false` constant and the emptied body stop J engaging →
  the J half fails; the removed `engageJump()` call stops J engaging → the
  J half fails; the removed `preventDefault()` is equivalent (no text field
  holds focus in the flight view; 'j' carries no native default). 6 killed
  + 1 equivalent, as recorded.

## Escalations

1. Strict-parity confirmation + issue #10's residual half (owner, lane C).
   The decision-page answer selected only the branch question (the R11
   single-track exception, owner-authorized 2026-12-08); the parity question
   was left to the issue's recommended option — strict parity. The owner
   should confirm strict parity when reading the spec diff (lane C requires
   reading it regardless). Confirming strict parity also means accepting
   residual (a): issue #10's focused-button re-press half is not closed by
   this change — the issue scopes the re-fire fix to the keep-alternates
   option, and the PR offers blur-after-click as a follow-up. PR #12 says
   "Fixes #10": the owner should decide whether #10 closes on this PR with
   the residual recorded (and the follow-up declined or scheduled), or stays
   open for residual (a).
2. Mutation gate — owner-exit route (gates/mutation.md). The module-scope
   raw score (3.96%) is below the 80% threshold, so the change set cannot
   pass review on the number alone; the producer triaged and escalated
   (precedent: docs/feedback-log.md 2026-12-07 | gates, the module-scope
   conflation entry the owner decided). The owner's recorded options: (a)
   merge on the hunk-scope evidence — 7 mutants, 6 killed by the e2e test's
   assertions, 1 recorded equivalent, both scopes verified by me against
   mutation.json; (b) DOM test infrastructure (e.g. jsdom in the unit
   environment) as its own change set; (c) tune the gate's scope rule (a
   stack-artifact change: standards review + owner merge).
3. Degraded review + lane C (mandatory triggers). The review is degraded —
   same model as the producer, the only one available — and lane C does not
   auto-merge; the owner reads the full spec diff.

## Findings for the review log

1. **Blocking — two user-facing surfaces still tell the player Space jumps;
   issue #10's proposed fix asked for exactly this update.**
   - src/ui/FlightScreen.ts:1108 — the map SVG's aria-label ends "Shift+S to
     stop, Space to jump". Screen readers speak it; Space no longer jumps,
     and the label never names J.
   - src/ui/FlightScreen.ts:1268 — the in-game help panel ("?" toggle),
     'space' group: "— J or Space jump —".
   Issue #10's proposed fix: "Update the Jump button's key hint and any help
   text that lists Space/R." The Jump button's hint is already "J"
   (FlightScreen.ts:1521), but both help-text locations were missed by the
   change — and by the spec's task list, whose docs task covers DESIGN.md
   §10 and LIMITS.md only. Why it matters: the change's whole purpose is that
   Space is not a jump key; the product's own help and accessibility label
   still claim it is — an unrecorded visible wrong claim (constitution P1).
   No test pins either string (verified: grep across e2e/ and src/ for
   'flight-help', 'Space to jump', 'J or Space' — no test reference), so the
   fix is two one-line edits. Suggested direction: add the in-game text to
   the spec's task list (spec-first), fix both lines to name J (aria-label
   "...Shift+S to stop, J to jump"; help line "— J jump —"), and re-run the
   e2e journey.
2. **Non-blocking — stale file-header comment.** src/ui/FlightScreen.ts:22 —
   "click a warp destination, or press J / Space → the JUMP command". The
   change updated the inline handleKey comment (:5822-5827) and the docs but
   left the file header's command-model list naming Space as a jump key.
   Suggested direction: "press J → the JUMP command".
3. **Non-blocking — stale key enumeration.** src/app/Game.ts:2600-2601 — the
   F2 no-collision comment lists FlightScreen's keys as "m/Escape/j/l/t/h/r/x/z/+/-/wasd/arrows";
   'r' is now inert (FlightScreen no longer handles it). The no-collision
   claim itself still holds. Note the enumeration also omitted Space
   pre-change — pre-existing; the 'r' entry is made stale by this change.
   Suggested direction: drop 'r' from the enumeration.

Record-only notes (not findings):

- The 29 module-scope Survived mutants (lines 351-718) are characterized
  structurally in the feedback-log entry (all in the pure-helper region) but
  are not individually triaged as missing-test or equivalent — gates/mutation.md
  §4 asks for a per-survivor disposition. That debt belongs to whichever
  owner-exit route is chosen; noted here so it does not get lost.
- Hunk-scope precision: the full hunk line range 5819-5831 carries 10
  mutants; the producer's 7 covers the added lines 5822-5828 plus body lines
  5829-5830 (verified exactly: 5 on :5828, 1 on :5829, 1 on :5830, all
  NoCoverage). The three excluded sit on context lines (5819/5820 — the
  Shift+S block's tail; 5831 — the branch's `return true`). The :5831 mutant
  (`return true` → `false`) is NoCoverage under the runner and behaviorally
  equivalent under the flight view: handleGlobalKey does not consume
  handleKey's return value (nothing runs after the screen call; the window
  listener ignores it).
- LIMITS.md's carried sentence "with no target it opens the destination
  picker" is a pre-existing simplification: the code warps to the
  facing-nearest seen neighbor when one exists (engageFacingNearestOrMap)
  and opens the map only when none exists; the adjacent DESIGN.md line
  carries the facing-nearest rule. Unchanged by this diff; noted for
  completeness.
- Residual (a) empirical status: verified at code level only (keydown-only
  suppression — handleKeyUp does not intercept Space; the flight view has
  focusable buttons — Menu, Map, Land, Jump, Abort, zoom, touch controls).
  Not browser-confirmed by me; the e2e test does not exercise focused-button
  re-press (out of scope per the spec's Deviations). Issue #10 itself flags
  the keyup mechanism as "worth confirming in a browser".
- The e2e test does not pin residual (a)'s absence or presence — consistent
  with it being out of scope; if the owner later takes the blur-after-click
  follow-up, a test for it will be needed.
- What I could not check: the decision-page answer's exact wording (taken
  from the handover; issue #10 carries no comment recording it — the
  decision was made outside the repo); the producer's e2e wall-clock (48.6s
  — session-local; my re-run reproduced 5/5 in 49.6s); a Stryker re-run
  (deliberately skipped — it would overwrite the cited artifact; the recorded
  numbers were verified against the JSON instead); a browser-level
  confirmation of residual (a) (code-level only — see the record-only note
  above). PR #12's draft state was confirmed on GitHub (Draft, "Fixes #10");
  the branch's merge state against the main that landed during the review is
  recorded in the addendum.

## Verdict

**Escalate to owner.** The change set's substance verifies: the code matches
the spec's REQs exactly (one hunk; 'j' only; Space/R inert; nothing else in
handleKey changed), the e2e test genuinely pins the behavior (it would fail
under the pre-fix code, and every in-scope mutant class maps to a failing
assertion — reasoned mutant by mutant), the docs updates are consistent with
the code and the reference, the spec's Deviations are honest, and every
recorded number reproduces (unit 1180/1180; e2e 5/5; conformance fast 0
fails + the 2 expected warnings; the mutation JSON matches to the digit, and
its embedded source equals the current file). But the change set does not
merge on this review: (i) the blocking finding goes back to the producer —
two one-line user-facing strings (the map's aria-label and the help panel)
still say Space jumps, which issue #10's proposed fix explicitly asked to
update; (ii) the mutation gate's owner-exit decision is the owner's; (iii)
the strict-parity confirmation and issue #10's residual-half disposition are
the owner's; (iv) the review is degraded and lane C does not auto-merge. The
merge decision is the owner's.

---

## Addendum — the tree moved during the review; conformance re-run after this artifact landed

During the review the working tree moved underneath me (not by me — I did
not switch branches): main advanced with PR #11's merge (`77e8060`,
change/hyperspace-exit-distance, SPEC-0005), and the tree was checked out
to `change/pr-per-issue-flow` at main's tip (the owner's PR-per-issue flow
work — AGENTS.md gained a "one PR per unrelated GitHub issue" rule during
the review). `change/jump-key-parity` is intact at `2e2e870` (verified
after the move); this artifact's verdicts are against that state.

The conformance fast re-run after this artifact landed therefore ran on the
moved tree (`change/pr-per-issue-flow` @ `77e8060`): 0 fails, 1 warning —
R7 WARN (the tip is PR #11's merge commit, which carries no `Spec:`
trailer — a merge-commit shape, not this change set); R8 lane A candidate
(the changed set is this untracked `.md` artifact only); R10 PASS (the
artifact's existence check — the file is on disk); R11 PASS (the unmerged
change/* count is 1 — change/jump-key-parity only; change/hyperspace-exit-
distance merged with PR #11, so the single-track exception warning no
longer fires).

A proper re-run on `change/jump-key-parity` with this artifact on disk
should show: R7 PASS (the tip `2e2e870` carries a `Spec:` trailer — the
first run verified it), R8 lane C (movement/physics + standards/gates),
R10 PASS, R11 PASS, 0 fails.

Merge state for the producer: the branch is 7 commits behind the new main
(merge base `eaa4df5`, unchanged). PR #11 and this branch overlap on four
files — docs/DESIGN.md, docs/LIMITS.md, docs/feedback-log.md,
src/ui/FlightScreen.ts. In FlightScreen.ts the overlap is benign: PR #11's
hunks sit at :184/:339/:1389 (imports, the options interface, spawnShip's
arrival block) and touch none of this branch's regions — the handleKey hunk
(~:5819), the aria-label (:1108), the help line (:1268) or the header
comment (:22); the +2 line offset of those strings on main comes from the
options-interface hunk. The hunk-level conflict risk is in the docs: both
sides modify docs/feedback-log.md (this branch appends the 2026-12-08 gates
entry; PR #11 carries SPEC-0005's review records) and both touch the
DESIGN.md §10 table and LIMITS.md. The three stale strings this change makes
wrong (finding 1's aria-label and help line, finding 2's header comment)
exist on the new main too (at :22, :1110, :1270 there) — findings 1-2
apply to the merged tree as well. Before merge: merge the new main into
the branch, resolve any docs conflicts, and re-run the gates.