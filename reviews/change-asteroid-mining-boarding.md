# Review summary — SPEC-0030 asteroid interactions, the board binding (SPEC-0012 REQ-0012.12) and the SPEC-0009 scale bench (change/asteroid-mining-boarding)

Date: 2026-12-10
Reviewer: OpenChamber session — independent of producer: did not write the
diff (the producer sessions wrote it; this review re-verified every claim
against the tree). Model independence: degraded — the producer's and this
review's sessions run the same model pack (basalt), fresh context; the
session separation (did not write the diff, re-verified every claim) is the
recorded independence (the target-lock review's precedent). Lane B
(conformance R8's triage hint). The spec statuses stay `proposed` — this
review does not flip them; the owner's review does.
Read: the repo's AGENTS.md; docs/RECONCILIATION.md;
specs/0030-asteroid-mining-boarding.md (whole), specs/0012 (the amendment:
REQ-0012.2, REQ-0012.12, decision 12), specs/0009 (the amendment:
REQ-0009.1, REQ-0009.6 + the bench scenario), specs/0018 and specs/0029
(the forward pointers); the full diff (`git diff origin/main...HEAD`,
23 files, +2064/−83); all 7 commit messages and their `Spec:` trailers
(R7 PASS); the changed regions of src/ui/FlightScreen.ts (the panel
section :3533-3957, activateBoard :3559, stepTether/stepAsteroidPanel,
damageMinable's deferral, refreshOrdersHud :7628-7693, handleKey's
precedence :8084-8120, the engagement gates, makeOrderButton/makeKeyButton,
the frame loop :5910-5953, advanceOneStep :5953+); src/game/AsteroidOps.ts
(whole) + AsteroidOps.test.ts (whole); the Weapons.ts / KeyBindings.ts /
PlayerInfo.ts / SaveLoad.ts diffs with their tests; src/style.css (the
panel, the repair button, the fragments); e2e/key-bindings.spec.ts and
e2e/ship-orders.spec.ts (the changed legs); docs/DESIGN.md §10,
docs/LIMITS.md, docs/PARITY.md, docs/E2E-INVENTORY.md; the pinned
reference (endless-sky/ at the submodule pin, read-only): keys.txt:8-18
("Board selected ship" 98 on line 11), Command.cpp:58-66 (BOARD right
after LAND), Weapon.cpp:405-411 ("Minable damage defaults to hull damage
instead of 0"); issue #38's record (the review-artifact placement); the
PR #72 body. I did not read the producer's session output; the PR body's
claims were treated as claims to verify.

Merge base: `04c5756` (origin/main). Branch commits (7): `1e5bbc9` (the
spec), `ad0eb8f` (Weapons default + the board table row), `513d71b`
(AsteroidOps + the save round-trip), `0f02960` (the panel + the dispatch
wiring), `72dadab` (the tether + the deferral), `50ce333` (the board
binding ported from the archived change/board-binding, issue #70),
`9f6919b` (the SPEC-0009 scale bench). Working tree clean at review start
(scratch worktree, detached at the origin tip). PR #72 OPEN, MERGEABLE.

Changed files (23): docs/DESIGN.md, docs/E2E-INVENTORY.md, docs/LIMITS.md,
docs/PARITY.md, e2e/key-bindings.spec.ts, e2e/ship-orders.spec.ts,
specs/0009-sprite-load-placeholders.md, specs/0012-key-bindings.md,
specs/0018-ai-command-buttons.md, specs/0029-flight-bindings-parity.md,
specs/0030-asteroid-mining-boarding.md (new), src/game/AsteroidOps.test.ts
(new), src/game/AsteroidOps.ts (new), src/game/KeyBindings.test.ts,
src/game/KeyBindings.ts, src/game/PlayerInfo.ts, src/game/SaveLoad.test.ts,
src/game/SaveLoad.ts, src/game/Weapons.test.ts, src/game/Weapons.ts,
src/style.css, src/ui/FlightScreen.test.ts, src/ui/FlightScreen.ts.

## What changed

Three concerns ride the branch. (1) Issue #71 / SPEC-0030 — the asteroid
interactions: the minable-damage default closes the port's documented
default-0 gap (every weapon chips a minable now, Weapon.cpp:407-409);
depleted minables shed cosmetic break-up fragments; the board command
boards a locked rock inside the board radius (rock radius 17.5 + the 40
approach band = 57.5), opening the asteroid panel — composition, a 60-second
repair-component job (the owner's minute; a captain-only job incapacitates
the ship on the disabled drift path), a 10-second scavenge mine (25%, one
unit of a family-similar in-system mineral through the harvested-outfit
path), Cancel/Close; the ship tethers to its boarded rock (the per-step
displacement, the 4096 wrap jump included); a minable depleted while
boarded keeps its body until the panel closes; repair components persist
in the save and are spent from the flight HUD at +25% of max hull. (2)
Issue #70 / SPEC-0012 REQ-0012.12 — the board binding: 'b' (keys.txt:11)
joins the command table between land and hail (the reference's
enumeration), the Board button's keycap and the weapons help line read the
live binding, and the key and the button share one dispatch. (3) The
SPEC-0009 scale bench — the stand-in boxes drop to the reference's drawn
size (star 220→44, moon 100→50; the owner's Alhena binary-sun report),
REQ-0009.1 corrected, REQ-0009.6 added with the bench pinned over the
real system data.

The pure mechanics live in the new AsteroidOps.ts (jobs, crew, the radius
gate, the dispatch decision, the family table, the scavenge pick, the
repair application, the interruption rules, the fragments, tetherDelta,
depletedRockDeparts) with 22 unit pins; FlightScreen.ts carries the view
wiring (the panel DOM, the keyboard precedence, the job stepping ahead of
the phase gates, the unmanned gates on every engagement command, the
deferral, the debris layer, the HUD repair action).

## Spec agreement

agree for REQ-0030.1, .2, .4-.11 and .13; REQ-0030.3 is half-met —
finding 1; REQ-0030.12's view application is implemented and unit-pinned
at the pure level, its live verification is the known open item (finding
3). REQ-0012.12 agrees except the same button reachability question its
scenario raises (finding 1). REQ-0009.1/.6 agree (the boxes and the bench
test match the amendment).

- REQ-0030.1 ✓ Weapons.ts:232-242 — the unstated "minable damage"
  defaults to the hull damage; a stated line, 0 included, stands (the
  presence check reads the file's children, not num()'s fallback). Pinned:
  Energy Blaster's 6.6 default, the Mining Laser's stated 1.9, a synthetic
  explicit 0. The FlightScreen gap comment retires with it.
- REQ-0030.2 ✓ spawnDebrisFragments/stepDebrisFragments — 3 fragments,
  scale 0.3-0.5, speed 40-90 u/s, lifetime 150-240 steps; the view draws
  them on their own layer (pointer-events: none), steps them beside the
  flotsam, no collision pass reads them, no drops. Bands pinned.
- REQ-0030.3 — **partial (finding 1).** The key path works end to end
  (e2e-verified: the no-lock hint over a real key event). The ship path is
  unchanged (engageShipOrder's CanBoard gate, the refusal verbatim —
  e2e-verified over the key). The Board button's click is wired to the
  same activateBoard — but the button is hidden whenever the lock is an
  asteroid, so the button can never activate the asteroid branch.
- REQ-0030.4 ✓ canBoardAsteroid(57.5) = ASTEROID_RADIUS 17.5 + the
  BOARD_APPROACH_RADIUS 40 (ShipOrders.ts:177); inclusive edge pinned; the
  too-far hint posts outside it.
- REQ-0030.5 ✓ the panel is centered (position: fixed), non-modal — every
  key but Escape falls through to the flight dispatch (handleKey :8112-8120
  sits behind the map, the timerOverlay, the ships menu and the parley
  checks, so they keep the keyboard ahead of it as the REQ words it);
  Escape/Close leave and cancel the job; the panel stays while a job runs
  (stepAsteroidPanel keeps it until an interruption rule fires).
- REQ-0030.6 ✓ the minable's payload minerals (minableDefs keyed by the
  instance's name — the same key damageMinable reads); the regular
  asteroid's family from the system-file name + the in-system resembles.
- REQ-0030.7 ✓ startAsteroidJob/assignCrew — the 60-second job in engine
  steps, one member assigned (spare when crew > 1, else the captain), the
  captain-only reading incapacitates: stepDisabledDrift, NO_INPUT, the
  firing gate, and the unmanned hints on every engagement command
  (engageLand, engageJump, engageShipOrder, the approach gate,
  setWarpTarget). Completion adds one component + posts; Cancel stops
  without one. startPanelJob takes the command slot (one-command rule).
- REQ-0030.8 ✓ the 10-second job on regular asteroids only (the Mine
  button is the non-minable's); 25% roll; family-similar preferred, else
  any in-system at random (seeded picks pinned); the unit lands through
  addHarvestedOutfit (the hold clamp's no-space message) and
  recordHarvest writes the record on success.
- REQ-0030.9 ✓ the HUD button shows on parts > 0 ∧ hull < max;
  applyRepairPart restores +25% of max capped; a full hull consumes
  nothing; the disabled clear rides the existing CaptainRepair read.
- REQ-0030.10 ✓ crew = requiredCrew minimum 1 (pinned at 0 and 1); the
  save field is optional — zero writes no field, a blob without it reads
  0, a negative/NaN count is a shape error, 1.5 floors on restore (all
  pinned); new() clears it with the pilot.
- REQ-0030.11 ✓ jobShouldCancel (rockGone ∨ systemChange ∨ destroyed;
  distance deliberately absent) read ahead of the phase gates every engine
  step; landing/hyperspace/jump/destroyed close the panel (engageJump and
  setWarpTarget also close it at initiation); a depleted boarded rock is
  not rockGone — the job continues (REQ-0030.13's interaction).
- REQ-0030.12 ✓ implemented, unit-pinned at the pure level: tetherDelta
  is the rock's per-step displacement, the wrap jump reading as the jump
  (the test pins the ±WRAP edge case); stepTether rides after stepScene —
  positional coupling, thrust/turning free (stepFlight runs
  independently); the unmanned drift runs before it and the displacement
  rides on top. The view application's live verification is the known open
  item (finding 3). Observation: the unmanned path still bleeds the
  ship's own velocity under drag while the tether carries its position —
  the ship is carried, not stopped, but on panel close it does not inherit
  the rock's velocity; worth an eye during the live pass.
- REQ-0030.13 ✓ depletedRockDeparts gates the departure; while boarded
  the body stays (element visible, state depleted — the collision list,
  the miners' targets and asteroidLock all filter depleted instances, so
  it is inert and out of targeting); the payload drops once at the
  depletion (the flotsam spawn is unconditional); closeAsteroidPanel lets
  the ordinary departure take the body (panelDepletedPending). The deferral's
  live verification is the known open item (finding 3).
- REQ-0012.12 ✓ the table row between land and hail (the reference's
  enumeration, Command.cpp:61-62), default 'b' (keys.txt:11 — 98 verified),
  the reset restores it, the dispatch sits right after land's, the keycap
  and the help line read the live binding (e2e-verified), the unknown-name
  example moved off board to scan. The scenario's key legs pass; the
  Board button's keycap leg passes. The asteroid-extension surface
  question is finding 1's.
- REQ-0009.1/.6 ✓ the boxes are the reference's drawn size (half the
  natural pixels — Drawable.h's zoom-1 rule); the bench test parses
  Alhena from the real system file: the offset-180 pair, the 92.4u
  separation, the clearance ≥ one solar span at STAR_BOX 44. The e2e
  placeholder legs assert visibility/count only — the resize cannot break
  them.

## Findings for the review log

1. **BLOCKING — the Board button can never open the asteroid panel; the
   docs promise it does; on touch the whole panel is unreachable.**
   REQ-0030.3 words the activation as "the key or the orders cluster's
   Board button" and applies the asteroid branch (REQ-0030.4) to both
   surfaces; LIMITS.md's new entry says plainly "the board key ('b') or
   the orders cluster's Board button opens the asteroid panel"; commit
   0f02960's message says the B key and the Board button "share
   activateBoard — ... a locked rock inside the board radius opens its
   panel". The code does not deliver it: activateBoard has exactly two
   callers — the Board button's click (FlightScreen.ts:1656) and the B key
   (:8210) — and refreshOrdersHud (:7658-7663) hides the whole orders row
   (the button's parent) unless the lock is a ship (`rowVisible = !!ship`,
   the pre-existing "the order buttons are ship-only" rule from
   SPEC-0018/0027, untouched by this PR). A ship lock takes the
   ship-order branch; an asteroid-only lock hides the button. The
   asteroid branch is therefore key-only, and on a touch device — no
   keyboard, and TouchControls carries no Board button (verified: no
   "board" in TouchControls.ts) — the asteroid panel has no reachable
   surface at all. No test covers button→panel (the e2e legs are the key).
   The PR wired the click handler but not the button's visibility.
   Resolution is the producer's/owner's call, either direction:
   (a) make the Board button reachable for an asteroid lock (interacts
   with the ship-only orders rule — a design decision the spec's
   "buttons-only" wording for Destroy/Incapacitate does not cover), or
   (b) amend REQ-0030.3, LIMITS.md and the commit's claim to
   keyboard-only and record the touch gap — which excludes mobile players
   from an owner-requested feature and should be the owner's explicit
   decision. Until one lands, the spec, the docs and the code disagree.

2. **Minor — the PR body omits the SPEC-0009 scale-bench fix.** Commit
   9f6919b (STAR_BOX 220→44, MOON_BOX 100→50, the REQ-0009.1 correction,
   REQ-0009.6 + the bench test) is a third concern on the branch; the PR
   body describes only #70/#71. It carries no issue number (the owner's
   report came by message), so the one-PR-per-issue rule is not broken —
   #70+#71 is the only issue sharing, per the owner's direction, and they
   cluster (the same board-command area, the same nature of change). But
   the review record and the merge decision should name the third change.
   Related hygiene: the SPEC-0009 amendment is not recorded in the
   spec's status line, while this same branch's SPEC-0012 amendment is
   ("Amended 2026-12-10 for issue #70...") — set the precedent in the
   same diff.

3. **Minor — the spec's task list and the live verification (the known
   open item, not a blocker).** The tether/deferral task
   (REQ-0030.12/.13) is unchecked although the implementation landed
   (72dadab; the pure mechanics unit-pinned) — the task stays open until
   the verify-web-work pass confirms the view application, which is in
   flight (the producer's dev server was observed serving the branch
   during this review). Before merge: tick the task when the verification
   passes, and flip the DESIGN.md §10 rows ("the status flips at review")
   at the owner's review. The owner's sign-off on the flagged tuning
   numbers belongs to the same pass: mine 10 s, chance 25%, harvest 1
   unit, repair +25% of max hull, board radius 57.5, the fragment bands —
   and the no-material-consumption choice (the spec flags the minable's
   hull as the material pool if rocks should deplete into crafting).

4. **Minor — switching rocks mid-job cancels silently.** openAsteroidPanel
   on a different rock calls closeAsteroidPanel() with no message: a
   running job on the previous rock is cancelled without feedback (no
   component, the crew returns — no resource corruption). Reachable when
   a second rock drifts inside the board radius while the first's job
   runs (the tether carries the ship with its rock, so this needs a dense
   field). Not spec-covered. Suggest a hint on the silent cancel or a
   spec line; the producer's call.

5. **Minor — B on a depleted boarded rock.** activateBoard reads a
   depleted minable as not rockLive, so pressing B while the panel is
   open on one posts the "Target a ship or click an asteroid, then
   board." hint instead of leaving the panel alone. Cosmetic edge case;
   no action required beyond awareness.

6. **Process note — issue #38 and this artifact.** The owner's ruling of
   2026-12-09 (issue #38, open) places review summaries in PR comments,
   not repo files; R10 still requires reviews/<slug>.md (the stack's
   gate, hash-locked — the issue itself accepts the conformance warning
   until the gate changes). This artifact follows the review round's
   standing instruction and the de-facto practice (PR #62's artifact was
   committed 2026-12-10, after the ruling; two such files sit on main).
   Whether the review content should also be posted as a PR comment per
   #38 is the dispatcher's/owner's call — this review did not post
   anything to GitHub beyond what was instructed.

7. **Record — the gate obligations that predate merge.** conformance:full
   before merging to main (this review ran fast); the mutation score per
   the stack's gates/mutation.md; the verify-web-work pass on the panel
   DOM (the spec's Tests section: "needs the owner's eyes"); the R11
   warning (12 unmerged change/* branches) is pre-existing repo state the
   warning persists on — not caused by this PR.

## Gate numbers

- `npm run typecheck` — clean (tsc --noEmit, no errors).
- `npx vitest run` — 81 files, 1556 tests, all passed (1.65 s), including
  the 22 AsteroidOps pins, the Weapons/KeyBindings/SaveLoad/FlightScreen
  extensions and the e2e-hygiene gate (SPEC-0028's mechanical laws: the
  tier comments, the inventory completeness, the fixed-wait and device
  ratchets — the new e2e legs poll, add no fixed waits, and the
  E2E-INVENTORY Board row was updated to match the test's rationale
  comment).
- `npm run conformance` (fast) — fails=0, warnings=1 (R11 single-track,
  pre-existing). R1-R10 PASS; R8's triage hint: lane B.
- e2e (the two affected specs, headless Chromium, a scratch worktree on
  port 5176 — the producer's 5174 server left untouched): 7/7 passed
  (1.1 min) — key-bindings.spec.ts (the options rows at 17 with the
  board row's B; the B-key no-lock hint leg; the Board button's keycap
  leg) and ship-orders.spec.ts (the CanBoard refusal over the key path;
  the board-repair and parley legs unchanged-green).
- Credential sweep — clean: the diff's only grep hits are `tokenOr`
  identifiers; R5 PASS; no key/token/password/secret material, no
  credential files.
- Spec numbers — unique: SPEC-0030 is new (main ends at 0029);
  REQ-0030.1-.13 appear only in specs/0030 and its citations;
  REQ-0012.12 is new (main ends at REQ-0012.11); REQ-0009.6 is new (main
  ends at REQ-0009.5). No collisions with main's canon.
- Reference grounding — verified against the pinned submodule:
  keys.txt:11 ("Board selected ship" 98 = 'b'); Command.cpp:61-62 (BOARD
  right after LAND — the table and dispatch order follow); Weapon.cpp:
  407-409 (the minable-damage default — the port's fix matches the
  reference's rule, stated-line-stands included).
- Issue sharing — #70 + #71 only, per the owner's direction recorded in
  the PR body and specs/0030's status ("the same board-command area, one
  message"); they cluster (the same spec area, the same nature of
  change). The scale-bench fix carries no issue (finding 2). No other
  sharing on the branch.

## Verdict

request-changes.

The delivery is strong: the spec is written first and the commits cite
it; the pure mechanics are cleanly separated and well pinned (22 new
unit pins plus the extensions); the reference grounding verifies on all
three citations; the gates reproduce green (typecheck, 1556 unit,
conformance fast, the affected e2e legs); the save round-trip, the
keyboard precedence, the unmanned gates and the deferral interaction all
match their REQs; the deviations are recorded honestly in DESIGN.md §10
with the tuning numbers flagged for the owner.

The change request is finding 1: REQ-0030.3, LIMITS.md and the commit
message all promise the orders cluster's Board button as an activation
surface for the asteroid panel, and the code makes that branch
unreachable from the button (the row hides for asteroid locks) and from
any touch surface — the owner-requested feature has no reachable surface
on mobile while the docs say it does. That is a spec-vs-code disagreement
on a requirement path, in a repo where the spec is canon — it must be
resolved (wire the button, or amend the spec/docs and record the touch
gap as an explicit owner decision) before merge. Findings 2-5 are notes
the producer may fold into the same round; finding 3's verification and
the gate obligations are the pre-merge checklist. The spec statuses stay
`proposed` until the owner's review.

---

## Round 2 (2026-12-10) — the fix commits bb8f2f1 and 2abfe07, tip 2abfe07

Reviewer: the same session as round 1 (independence as recorded above).
Reviewed: the two commits since the round-1 artifact (56fcb93) —
`bb8f2f1` (the board command's surfaces made reachable; the review's
blocking finding closed) and `2abfe07` (the boarding approach; the owner's
new direction) — plus the round-1 findings' dispositions. Read: both
commit messages; the full diff since 56fcb93 (11 files, +305/−24);
specs/0030's amended REQ-0030.4/.5, new REQ-0030.14, their scenarios and
task rows; the FlightScreen diff (BOARD_HOLD, the 'board' autopilot mode,
boardApproachInput, activateBoard's too-far branch, openAsteroidPanel's
switch message, refreshOrdersHud's asteroid branch, commandInput's cancel
rules); TouchControls + its test + style.css; the FlightScreen.test
additions; e2e/key-bindings.spec.ts's new test and e2e/mobile.spec.ts's
legs; docs/LIMITS.md, docs/E2E-INVENTORY.md, docs/feedback-log.md; the PR
body (updated); the new AGENTS.md rules (rebase-before-merge, spec-number
allocation, the e2e tier laws). The producer's session output was not
read; its claims were verified or attributed below.

Merge base: `04c5756` — the current origin/main tip (the branch is NOT on
a stale base; the merge session still re-runs the gates on the latest
main per the standing rule). Branch tip at review: `2abfe07`.

### Finding dispositions

1. **Blocking finding 1 — CLOSED, verified.** REQ-0030.14 now words the
   requirement (the board command reachable on every control surface: the
   key, the orders cluster's Board button — the row shown for an asteroid
   lock with the ship orders disabled there — and the touch Board button,
   the Approach button's pattern). The code delivers it:
   refreshOrdersHud shows the row for `lock.kind === 'asteroid'` (the ship
   orders disabled and titled "Ship orders — target a ship"; the Board
   button carries the engageable gate, the "Board the locked rock" title,
   and the click routes through activateBoard — FlightScreen.ts
   :7731-7775); TouchControls gains the Board button above Approach with
   onBoard -> activateBoard (the same decision the key and the orders
   button share), pinned in TouchControls.test.ts; the touch help line
   names it; the mobile e2e thumb leg runs it (the no-lock hint, then the
   CanBoard refusal over the tap once the targeting row locks a ship).
   Empirically verified this round: the mobile spec's thumb test passes
   with both Board legs (8.2 s), and the orders-row change breaks no
   existing assertion (no test pinned the row hidden for asteroid locks;
   the cluster's no-lock-hidden and ship-lock-visible pins are unchanged —
   grep-verified).
2. **Finding 2 (the PR body) — CLOSED.** The body now covers every commit
   on the branch, the SPEC-0009 scale bench included (verified: the body
   names the stand-in boxes / 0009). The feedback-log's spec-numbering
   entry was already on main (b696d1d/0db0e43's landing); this branch's
   addition is the gesture-scheme e2e entry — the REQ-0028.2 shape
   (the claim stays e2e, the sibling claim reworked to a poll in the same
   session, the environmental hang recorded with its evidence).
3. **Finding 3 (the tether task row) — ruling: accept as recorded.** The
   task stays unchecked honestly; the implementation landed in 72dadab and
   is code-reviewed and unit-pinned (tetherDelta, depletedRockDeparts);
   the live verification is partial — the unmanned drift line observed
   live, the manned tether unit-pinned only, the servo-boarding tool
   limitation (drag-less coast) recorded in the dispatch, not in the repo.
   The owner's verify-web-work pass closes it; the partial-verification
   state should get a durable record at merge time (a PR comment per
   issue #38, or the spec's scenario note when the pass lands). Not a
   merge blocker: the pure mechanics are pinned, the view wiring is
   reviewed, and the task row does not claim more than is verified.
4. **Finding 4 (the silent mid-job cancel) — CLOSED, verified.**
   openAsteroidPanel now posts the job's end message on a switch
   ("Crafting/Mining ended with the rock you left."; the crew returns, no
   component); REQ-0030.5 amended to word it; the scenario and the task
   row carry it.
5. **Finding 5 (B on a depleted boarded rock) — ruling: accept as
   recorded.** Cosmetic, no resource path; the dispatch left it as
   recorded and that is proportionate.
6. **Finding 6 (issue #38 placement) — unchanged.** This round-2 section
   follows the same instruction as round 1 (the artifact on the branch);
   whether the review content also rides a PR comment per #38 stays the
   dispatcher's/owner's call. Nothing was posted to GitHub.
7. **Finding 7 (pre-merge obligations) — updated below.**

### The boarding approach (2abfe07) — spec agreement

agree. REQ-0030.4 as rewritten matches the code: the too-far branch
engages the 'board' autopilot mode (the autopilot command slot;
cancelShipOrder first, the one-command rule REQ-0018.10); boardApproachInput
reuses approachLockInput — the weapon-lock trajectory match (REQ-0027.8) —
with BOARD_HOLD (the board radius − 12 = 45.5) as its hold band; arrival
inside the band opens the panel and ends the approach; the cancels ride as
worded — any manual maneuver key (commandInput's generic autopilot
cancel), a re-press of the board command (cancels with "Boarding approach
cancelled."), the rock leaving the field or depleting ("The boarded rock
is gone."), phase changes (engageJump/engageLand/setWarpTarget replace the
autopilot; the engage commands close the panel); the unmanned ship refuses
(activateBoard's too-far branch gates boardUnmanned first). The e2e leg
(the rock clicked from the field, 'b' pressed, the panel opening on
arrival — poll-based, the click retried while the field drifts) passed
this round at 54.6 s — the full approach flight over the live view.

Two semantic observations, neither a defect: (i) the hold state is
subsumed by arrival — approachLockInput's hold branch reads the same
threshold the arrival check fires at, so the panel opens on band entry
rather than after a hold; the spec's "close, then hold, open on arrival"
describes the reused mechanism, and band entry is inside the radius as the
REQ words arrival — consistent with the owner's landing analogy.
(ii) Pressing the board command on a rock inside the radius but outside
the hold band while an approach runs opens the panel without clearing the
approach; the ship glides in and arrival ends it (openAsteroidPanel
early-returns on the same instance). Self-terminating and cosmetic —
worth an eye during the owner's pass, no code change required. Likewise
the panel-open-while-approaching-a-second-rock edge converges on arrival
(the panel switches with the job-end message); and a stale
boardApproachRock after a phase change is guarded by every read's
autopilot === 'board' check (the field comment's "every cancel clear it"
is aspirational for the manual cancel — harmless).

### REQ-0030.14's scenario and the spec hygiene

agree, one note: the spec's Tests section (round 1's) was not updated to
enumerate the new tests — TouchControls.test.ts's onBoard pin,
e2e/mobile.spec.ts's thumb leg, e2e/key-bindings.spec.ts's boarding-
approach test. The scenarios and the task rows cite all three, so the
record exists where a reviewer reads; the Tests list is stale by omission.
Minor — fold into the next spec touch on the branch (or the merge
session's rebase), no new requirement needed.

### New AGENTS.md rules — compliance at the tip

- Rebase before merge: the base is current now (merge-base = origin/main
  tip `04c5756`); the merge session re-fetches, re-runs the gates on the
  latest main and pushes with --force-with-lease — the standing rule, not
  a finding.
- Spec numbers: 0030 is allocated against main (ends at 0029) and the
  open-branch set (this is the only open change/* branch, remote-verified);
  src/specs-numbering.test.ts rides the green suite. REQ-0030.14 extends
  the in-flight spec — no new number claimed.
- E2E tier laws: the new test carries its `// e2e-tier because:` comment
  and polls (no fixed waits — the ratchet held, the inventory's key-bindings
  row 3→4 tests with the new title, fixed waits still 2); the mobile
  one-shot became a condition poll (REQ-0028.5); the gesture claim stands
  with its environmental hang recorded (REQ-0028.2's migrate-not-heal
  shape). The hygiene gate (vitest) is green.

### Gate numbers (this round, at tip 2abfe07)

- `npm run typecheck` — clean.
- `npx vitest run` — 81 files, 1556/1556 passed (1.60 s). The count is
  round 1's by design: the new pins extend existing tests (the
  TouchControls callback, the box citations), no new test functions.
- `npm run conformance` (fast) — fails=0, warnings=0; R1-R11 PASS (R11
  single-track now passes — the stale change/* branches were cleaned up
  since round 1; R8's hint: lane B).
- e2e (headless Chromium, a private port; the producer's server untouched):
  key-bindings.spec.ts 4/4 — including the new boarding-approach test
  (54.6 s) — and mobile.spec.ts 3/3 — including the Board thumb legs and
  the converted header poll — 7/7 in 1.4 min.
- `npm run conformance:full` — the producer ran it at the tip (mode=full,
  fails=0, warnings=0, R1-R11 PASS with R3's full e2e); not independently
  re-run this round — fast plus the two changed specs reproduce the
  changed surfaces, and the merge session re-runs the gates on the latest
  base per the standing rule.
- Credential sweep — clean (R5 PASS; the round-2 diff and this section
  carry no secret material).
- Issue sharing — unchanged: #70 + #71 only, the owner's direction; the
  scale bench and the round-2 work carry no further issues.

### Verdict (round 2)

approve.

The blocking finding is closed and empirically verified (the surfaces
render, the touch path works, the e2e legs pass); findings 2 and 4 are
closed; 3, 5 and 6 are disposed as recorded above; the boarding approach
delivers the owner's direction with the spec amended first and the
trajectory match reused rather than rebuilt. The notes are: the spec's
Tests-section staleness (fold into the next touch), the two cosmetic
edge cases (the band-entry panel open, the concurrent tether-approach
edge — the owner's eyes pass), and the partial-verification record for
the tether task (durable at merge time). Pre-merge obligations that
remain: the mutation run for the change set (AsteroidOps.ts is the
unit-testable module, per the self-repair precedent — no run recorded
yet), the owner's verify-web-work pass (the panel DOM, the tether and
the persistence live), the owner's sign-off on the flagged tuning
numbers, and the merge session's rebase-and-rerun on the latest main.
The spec statuses stay `proposed` until the owner's review; this review
does not flip them, and it does not merge anything.
