# Review summary — SPEC-0027, the target-lock combat assist (change/target-lock-assist)

Date: 2026-12-10
Reviewer: OpenChamber session, basalt — independent of producer: did not
write the diff (the producer session wrote it; this review re-verified every
claim against the tree). Model independence: degraded — the producer's and
this review's sessions run the same model pack (basalt), fresh context; the
session separation (did not write the diff, re-verified every claim) is the
recorded independence (the warp-stretch review's precedent). Lane C
(conformance R8: "lane C; critical:
movement/physics" — FlightScreen.ts commandInput): no auto-merge; the owner
reads the spec diff and decides. The spec status stays `proposed` — this
review does not flip it.
Read: the repo's AGENTS.md; the spec (specs/0027-target-lock-assist.md);
the full diff (`git diff main...HEAD`, all 14 FlightScreen hunks and every
other file); the two commits' messages and `Spec:` trailers (both present,
R7 PASS); the changed regions of src/ui/FlightScreen.ts (commandInput
:5503-5612, the target-lock section :6144-6283, advanceOneStep :5115-5136,
updateHud :6482-6512, refreshOrdersHud :6670-6700, the ring markers
:3092-3160, toggleApproach/engageJump/engageStop/engageLand, onPlayerDestroyed
:4081-4093, the key handlers :7084-7189); src/game/TargetLock.ts (whole
file); src/game/TargetLock.test.ts (whole file); src/game/TrafficCombat.ts
(leadPoint/attackMoveInput/turnToward/RANGE_FACTOR/SHORT_RANGE_ENGAGE_DISTANCE);
src/game/KeyBindings.ts + KeyBindings.test.ts; src/ui/TouchControls.ts +
TouchControls.test.ts; src/style.css (the ring palette, the Approach button,
the lock-ring states, the short-landscape block); src/app/Game.ts (the
debugTargetLock passthrough); e2e/target-lock.spec.ts (whole file);
e2e/key-bindings.spec.ts (the options-row pin); docs/DESIGN.md §10,
docs/PARITY.md (the flight row), README.md (the phone section); the pinned
reference (endless-sky/ at the submodule pin, read-only: keys.txt — no
binding carries value 32, SDL's SDLK_SPACE; AI.cpp:1610-1618 — the 4000
short-range engage distance, the comment saying 3000;
data/_ui/interfaces.txt:151-157 — the six ship-target-outline colours);
the stack's gates/mutation.md and gates/conformance.sh (the R10 form).
I did not read the producer's session output; the PR body's claims were
treated as claims to verify, and every one I could check reproduces except
where noted (finding 4).

Merge base: `1c9b3fc` (main). Branch commits: `90dc17b` (the spec),
`8aa658a` (the implementation). Working tree clean at review start (HEAD
8aa658a, in step with origin). PR #62 (draft) carries the same commits.

Changed files (16): README.md, docs/DESIGN.md, docs/PARITY.md,
e2e/key-bindings.spec.ts, e2e/target-lock.spec.ts (new),
specs/0027-target-lock-assist.md (new), src/app/Game.ts,
src/game/KeyBindings.test.ts, src/game/KeyBindings.ts,
src/game/TargetLock.test.ts (new), src/game/TargetLock.ts (new),
src/style.css, src/ui/FlightScreen.test.ts, src/ui/FlightScreen.ts,
src/ui/TouchControls.test.ts (new), src/ui/TouchControls.ts.

## What changed

The target lock (the selected target — a ship taking precedence over an
asteroid) now drives three surfaces. The fire assist: while fire is held
(Tab / the touch Fire button) with a lock, weapons aboard, and no manual
input, ship order or autopilot active, the ship keeps the lock inside the
reach band (1.5× the longest weapon range) on its own — closing on the
lock's lead point when outside the band but within 4000 (the reference's
short-range engage distance, repurposed), holding station inside the band
(the margin rule: thrust when the gap is projected to leave the band within
90 steps at the current separation rate, reverse toward the 150-unit floor
when the gap is projected to fall below it within the margin and the hull
has reverse thrusters, coast at matched velocities), coasting beyond the
bound. The Approach action (Space — the reference binds nothing to Space —
and an always-visible button above the touch Fire button): fly to the lock
without the bound, hold station inside the band; it takes the autopilot
command slot, toggles off when engaged again, cancels on manual input, ends
with a report when the lock is lost, posts a hint with no lock. The HUD: the
orders cluster's readout now shows any lock's name, distance (u) and range
state (the order buttons stay ship-only); the world-space target ring takes
the reference's ship-target-outline relation palette and goes solid inside
the band; the touch Fire button carries a lock ring (none / dashed out /
solid in). The command logic is pure functions in the new TargetLock.ts,
reusing TrafficCombat's leadPoint/attackMoveInput/turnToward and the
reference's RANGE_FACTOR; the view owns the engagement gates and the gone
rules. The reference never auto-flies the player's ship, so the feature is
a deliberate owner-directed deviation (issue #61's three recorded
decisions), recorded in docs/DESIGN.md §10 as Proposed.

## What it affects

The flight view's command phase (commandInput gains two branches between
the order branch and the keyboard fallback), the HUD's orders cluster, the
target-ring classes, the touch controls' vocabulary (one new callback, one
new button, two new classes on the Fire button), the key-binding table (one
new command, one new default) and the help lines. The sim, physics,
save-format, content and deployment surfaces are untouched: the assist and
the Approach read the flight state and command FlightInput, the same shape
every other autopilot commands. Movement/physics is the critical path (lane
C) — the command phase is where the branches land.

## Spec agreement

agree — every REQ-0027.1-15 is implemented; the coverage gaps below are
wiring-level test gaps, not behavior gaps.

- REQ-0027.1 (the lock; ship over asteroid; ends on destroyed/leaves):
  lockView (FlightScreen :6157-6175) — the ship when alive and in the
  traffic list, else the asteroid; the gone rules read the view's own
  (targetShip nulled on the destroyed event :4049-4051 and the dead filter
  :4231-4232; a jumped-out ship goes dead at its exit, Traffic.ts
  stepHyperspaceEntry :1236-1238; a depleted minable reads gone via
  minableStates, asteroidLock :6177-6189). Ship precedence holds when both
  are selected (applyShipTarget/selectAsteroid do not clear each other —
  the view resolves by precedence, as the spec words it).
- REQ-0027.2 (the band; the three states): lockBand/lockStatus (TargetLock
  :97-117) — 1.5× the longest range (RANGE_FACTOR), zero unarmed; the
  states at the bound's edge pinned by TargetLock.test.ts (:123-131 —
  4000 reads out of range, 4001 out of reach).
- REQ-0027.3 (the assist's gates): commandInput :5559-5569 — fire held
  (firingHeld), no manual input (the raw-input manual branch returns above),
  no order (the order branch returns above), no autopilot (`!this.autopilot`
  excludes stop/land/jump; approach returned above), weapons aboard
  (targetLockAssist :6206 reads maxRange <= 0 → null), !mapOpen and
  !timerOverlay mirroring stepWeapons' fire gate (:3904-3905). One gate is
  missing — gameOver (finding 1).
- REQ-0027.4 (the close): closeOnLock/lockAimDeg (TargetLock :124-144) —
  the aim at the lead point, attackMoveInput's MoveToAttack rule; unit
  tested (lead aim, stationary close).
- REQ-0027.5 (the hold): holdStationInput (TargetLock :159-190) — the
  margin rule both directions, the floor reverse gated on the hull's reverse
  capability, the matched-velocity coast, the facing guard; the separation
  rate reads the lock's and the ship's velocities along the ship-to-lock
  direction. Unit tested in both directions plus the no-reverse hull
  (TargetLock.test.ts :150-206).
- REQ-0027.6 (beyond the bound): targetLockAssistInput :209-212 returns
  NO_INPUT beyond ASSIST_CHASE_LIMIT; the readout reads out of reach
  (lockStatus). Unit tested (:231-236).
- REQ-0027.7 (the manual withhold): the manual branch (:5543-5551) reads
  the raw inputs (thrust/reverse/turn/steer/touchThrust) and returns before
  the assist gate every step — the withhold is the branch order itself;
  firing is not a maneuver input, so holding fire does not withhold. The
  e2e asserts the shared branch's Approach-cancel half (test 1); the assist
  withhold itself is not directly asserted (finding 3).
- REQ-0027.8 (Approach's fly-in-then-hold): approachLockInput
  (TargetLock :223-236) — no chase bound; the unarmed zero band reads as
  always closing (attackMoveInput coasts at the turning diameter); unit
  tested (:252-269, including the 6000-unit close).
- REQ-0027.9 (the command slot): toggleApproach (:6242-6261) — cancels any
  ship order (cancelShipOrder), replaces stop/land/jump (the one autopilot
  field); the manual branch's `this.autopilot = null` cancels it like every
  autopilot. engageJump/engageStop/engageLand replace it in turn (each sets
  the one slot).
- REQ-0027.10 (the toggle; the lock-lost end): toggleApproach's first
  branch cancels an active approach; approachAutopilotInput (:6220-6238)
  ends it with a report when the lock is gone. The e2e asserts the toggle
  (test 1, test 4); the lock-lost end is code-verified, not e2e-asserted
  (finding 3).
- REQ-0027.11 (no lock → hint): toggleApproach posts the status message and
  engages nothing; e2e test 3 asserts it.
- REQ-0027.12 (the binding; the touch button): the approach command joins
  COMMANDS after abort (KeyBindings.ts), default Space; the options-row pin
  15 → 16 with the Space check (e2e/key-bindings.spec.ts); the defaults pin
  (KeyBindings.test.ts). The reference binds nothing to Space — verified:
  keys.txt carries no entry with value 32 (SDL's SDLK_SPACE). The touch
  Approach button sits above the Fire button (style.css:4059-4085, the
  short-landscape block :4118-4123), pointer-events auto, the ring
  pseudo-element pointer-events none.
- REQ-0027.13 (the readout): refreshOrdersHud (:6670-6700) — the cluster
  shows for any lock; the label carries the name, the rounded distance in u
  and the state word (lockStateWords); the order buttons hide for asteroid
  locks (the row's display). e2e test 2 asserts the ship readout's shape.
- REQ-0027.14 (the Fire button's ring): TouchControls.setLockState toggles
  is-lock-out/is-lock-in change-detected; the flight view maps the range
  state per frame (updateHud :6509-6515); the classes' styles (dashed out,
  solid bright in) at style.css:4086-4107. e2e test 4 asserts the ring with
  a lock; the no-ring-without-lock state is setLockState('none')'s both-
  classes-off path, not asserted (finding 3).
- REQ-0027.15 (the ring palette; the in-band mark): the five relation
  classes match interfaces.txt:151-157's values exactly (player .2 1. 0. →
  rgb(51,255,0); friendly .4 .6 1. → rgb(102,153,255); unfriendly .8 .8 .3
  → rgb(204,204,77); hostile .85 .3 .2 → rgb(217,77,51); inactive .4 .4 .4
  → rgb(102,102,102)); shipRadarType reaches exactly those five for ships
  (special/blink have no model — FlightScreen :667-684); the in-band mark
  (solid, opacity 1, width 1.6) rides the --in-range class, change-detected
  on both markers. The asteroid ring carries no relation colour (asteroids
  have no radar relation here) — per the spec's Deviations.

Scenarios → tests: the spec cites TargetLock.test.ts for scenarios 1-3 and
the Approach scenario, e2e/target-lock.spec.ts for the cancel and
readout/indicator scenarios — all cited tests exist and execute the cited
behavior (the gaps in finding 3 are the uncited halves).

Deviations vs shipped: the spec's five Deviations match what shipped — the
feature's deviation is recorded in docs/DESIGN.md §10 (Proposed — the status
flips at review, not here), the Space row update is in the same table, the
flight row in docs/PARITY.md carries the note and the new verifiers
(TargetLock.test.ts, target-lock.spec.ts), and the README phone section
gains the Approach and lock-ring lines. The spec's status line stays
`proposed` — untouched by the implementation commit.

## Parity verdict

The reference never auto-flies the player's ship (issue #26's premise) —
verified against the pinned reference: keys.txt carries no SDLK_SPACE
binding (no entry with value 32), so Space costs no parity; the 4000 bound
is the reference's traffic short-range engage distance (AI.cpp:1610-1618 —
the code's 4000, the comment's 3000, both cited), repurposed as a labeled
reuse, not a flagship behavior; the ring palette is the reference's
ship-target-outline colours verbatim (interfaces.txt:151-157); the pursuit
steering reuses this port's TrafficCombat (the SPEC-0018 precedent). The
hold-station margin rule is original — no reference counterpart, as the
spec states. The deviation is owner-directed (issue #61's three recorded
decisions) and recorded. Parity: the deviation stands as recorded; nothing
in the diff claims more fidelity than it has.

## Constitution conformance

- Branch discipline: one change branch, two commits, `Spec:` trailers on
  both (R7 PASS); the worktree was read-only except this artifact.
- The endless-sky/ submodule: read-only — the reference reads above were
  reads only.
- Lane C: the command phase is the critical path; no auto-merge; the owner
  reads the spec diff.
- Credential sweep (my own, before committing this artifact): the diff
  carries no secret-shaped material (grep for api_key/password/secret/
  token/PRIVATE KEY over `git diff main...HEAD`: 0 matches; conformance R5
  PASS on the tree).
- Tests before commit: vitest 1493/1493 green on the review tree (below).
- Wording: this artifact follows docs/wording.md (plain, literal; we/us).

## Gate numbers

Re-run by me on the review tree (2026-12-10, HEAD 8aa658a):

- `npm ci`: clean (241 packages; the esbuild install-scripts warning is the
  environment's, not the change's).
- typecheck: pass — `npm run typecheck` (tsc --noEmit), clean (also
  conformance R1).
- unit: pass — `npx vitest run`: 77 files, 1493/1493 (my re-run, 1.68 s) —
  matches the producer's 1493/1493, including the new TargetLock.test.ts
  (28 tests), the KeyBindings pins, the TouchControls shape pins and the
  FlightScreen help-line test.
- conformance: pass (fast) — `npm run conformance`: fails=0, warnings=2:
  R10 (no review artifact — this artifact fixes it) and R11 (6 unmerged
  change/* branches — the recorded persistent single-track warning). R8:
  lane C (critical: movement/physics). R4, R5, R6, R7, R9 all PASS.
- e2e: pass with the documented failure — `npx playwright test` (full
  suite): 35/36 (2.1 m). The one failure is e2e/mobile.spec.ts:44
  "hold-to-fire, the targeting row and the Map button answer a thumb":
  `header!.y` received -279 where 0 was expected — issue #50's body-drag
  signature (the unstyled corner HUD) under full-suite load, fixed by open
  PR #58; the producer verified the same test fails identically on plain
  main with this branch's changes stashed, and the diff touches nothing in
  the header/corner-HUD styles — recorded pre-existing, not a regression.
  No OTHER failure appears. All four target-lock tests pass: the Approach
  Space engage/toggle/manual-cancel, the readout (name/distance/state),
  the no-lock hint, and the touch button + Fire lock ring.
- mutation score (changed modules): NOT RUN on this tree — no
  reports/mutation exists (the producer's PR body does not claim a score).
  Per the stack's gates/mutation.md the gate is review-enforced and a score
  below 80% does not pass review; with no run at all this review is
  recorded degraded on that gate. The changed src modules: TargetLock.ts
  (the pure-logic module — the mutation target), KeyBindings.ts,
  TouchControls.ts, FlightScreen.ts, Game.ts. The producer must run it
  before merge (the feedback-log pattern: a gate round with triaged
  survivors), or the owner takes the gating.md route.

## Findings for the review log

1. **The assist's gate list omits gameOver (minor, one line).** The PR's
   own gate summary for the assist reads "fire held, lock present, weapons
   aboard, !mapOpen, !timerOverlay" — and the code matches (commandInput
   :5566). But stepWeapons gates gameOver (:3837) and toggleApproach gates
   it too (:6248), and the assist does not. Reachable path: the player holds
   fire (Tab) through the ship's destruction — onPlayerDestroyed clears
   firingHeld (:4085), but the OS key auto-repeat re-sets it on the next
   keydown (the primary branch :7143-7146 has no repeat or gameOver guard),
   and the assist then commands the destroyed ship's thrust/turn until the
   key is released (the step loop keeps running post-destruction — the
   documented game-over gap: the message plus the ship left drifting). The
   touch Fire button's onFireStart has the same shape. Cosmetic in effect
   (the game-over state is a status message, not a screen transition), but
   it is a gate inconsistency inside this PR's own new code. Fix: add
   `&& !this.gameOver` to the assist gate (or guard the primary branch).

2. **Holding Space flickers the Approach toggle (minor, UX).** The approach
   branch is a toggle; no keydown handler in the codebase filters
   `event.repeat` (verified: no `event.repeat` or `.repeat` guard anywhere
   in FlightScreen.ts/Game.ts). Holding Space therefore calls
   toggleApproach at the OS auto-repeat rate — engage, cancel, engage —
   jittering the autopilot and flickering the status line. The other
   one-shot commands (jump/land/stop) are idempotent under repeat, so the
   toggle is the only command the repeat reaches; the e2e uses
   `keyboard.press` (no repeat), so it cannot see this. Tap-only semantics
   are defensible for a toggle — but a player holding an "action button"
   gets flicker. Fix (optional): an `event.repeat` guard on the approach
   branch, or accept and document tap-only.

3. **Wiring-level test gaps (record).** The spec's scenario 5 ("manual
   input wins") cites e2e/target-lock.spec.ts for both halves; the e2e
   asserts the Approach-cancel half (test 1) but not the assist withhold —
   the assist's command is not observable through the debug surface
   (debugTargetLock exposes firingHeld, not the commanded input), and the
   withhold rides the pre-existing manual branch whose autopilot-cancel
   behavior earlier specs test. Also unasserted: the Approach lock-lost end
   (code-verified only), the engage-cancels-a-ship-order rule (REQ-0027.9's
   first arm), the asteroid-lock readout (scenario "the readout and the
   indicators" says ship or asteroid; the e2e covers the ship only), the
   world ring's relation class (the producer's programmatic screenshot check
   covered the hostile ring; no test asserts it), and the Fire button's
   no-ring-without-lock state. None blocks: the gaps are the untested
   corners of the shared manual branch and the indicator classes, and the
   spec's Tests section itself bounds the e2e to engage/cancel/readout/
   indicators. Worth fix seeds if the mutation round surfaces them.

4. **The mutation gate has no run on this tree (record, pre-merge
   obligation).** See Gate numbers. The PR body's gate list (typecheck,
   vitest, conformance, e2e 35/36 with the documented mobile failure) is
   what the producer ran; the mutation round (the stack's admission gate on
   agent-written tests) has not happened yet. This review is degraded on
   that gate until the producer runs it.

Record notes (not findings):

- The branch's e2e claim (35/36, the one failure mobile.spec.ts's
  "hold-to-fire..." under full-suite load, issue #50's body-drag root
  cause, fixed by open PR #58, verified identical on plain main with the
  changes stashed) — my full-suite re-run: see Gate numbers.
- The Approach button's geometry (above the Fire button, clear of the
  targeting row, inside the viewport, above the bottom bar) is asserted
  functionally by the touch e2e's click (Playwright actionability requires
  the element to receive the pointer) and by the producer's programmatic
  screenshot checks on desktop 1280×800 and phone landscape 844×390; the
  mobile geometry test's assertions cover the Fire button and the targeting
  row only — the new button does not enter that test's failure signature.
- `holdStationInput`'s reverse gate reads `reverseThrust > 0 &&
  reverseAcceleration > 0` while `attackMoveInput`'s reads `reverseThrust >
  0` alone — harmless: FlightSim derives reverseAcceleration from
  reverseThrust (:219), and the double check matches the existing
  reverseKeyCommand gate (FlightSim :470).
- The readout's per-frame distance write follows the speed readout's
  existing per-frame pattern (FlightScreen :6497-6500) — the open question
  3 below is a preference, not a cost anomaly.

## Open questions for the owner (the PR body's three — my read)

1. **The hold constants (150-unit floor, 90-step margin).** The margin is
   the owner's own "roughly 1-1.5 seconds" (90 steps at 60/s); the floor is
   the producer's (~9 ship radii, combat personal space, not a collision
   model — ships do not collide here). Both are exported constants with
   pins; tuning is cheap. Worth the owner's glance at merge (lane C reads
   the spec diff anyway), not a blocker.
2. **The minable zero-velocity lock view.** Asteroid minables orbit; their
   instance velocities read zero, so the lead falls back to the current
   position; regular asteroids carry their drift. Whether a mining hold
   should model the orbit is a design-semantics question the owner's
   decision ("this also goes for asteroids") does not settle — the current
   reading is reasonable and documented (TargetLock.ts :24-27). Worth owner
   input before merge.
3. **The per-frame distance readout.** It flickers while moving; the speed
   readout already does the same. Keep or throttle is a pure preference —
   worth the owner's input, not a blocker.

All three are tuning/UX questions the owner can answer in the merge
decision; none blocks the review verdict itself.

## Verdict

approve-with-comments.

The spec is implemented requirement by requirement (the agreement table
above), the pure logic is well pinned at behavior level, the reference
grounding verifies (the 4000 bound, the palette values, the unbound Space,
the TrafficCombat reuse), the deviation is recorded honestly as Proposed,
and the gates reproduce: typecheck clean, 1493/1493 unit, conformance
fails=0 with the two known warnings, e2e per the gate numbers above. The
comments are finding 1 (the one-line gameOver gate), finding 2 (the repeat
guard or accepted tap-only semantics), finding 3's fix seeds if the
mutation round wants them, and finding 4 (the mutation run before merge).
Lane C stands: the owner reads the spec diff, answers the three open
questions, and decides the merge; the spec status flips proposed →
accepted at that review, not here.

---

## Producer response (post-review) — 2026-12-10, basalt session

This section is the producer's (the diff author's); the reviewer's findings
and verdict above are unchanged. It records what the review round produced.

**Findings addressed.**

- Finding 1 (the gameOver gate): addressed. The fire assist's commandInput
  gate now reads `!this.gameOver` alongside firingHeld/mapOpen/timerOverlay,
  so a held fire key's auto-repeat cannot re-arm firingHeld after
  onPlayerDestroyed and fly the wreck. It mirrors stepWeapons and
  toggleApproach.
- Finding 2 (the Approach key-repeat): addressed with the guard, not
  tap-only semantics. handleKey's approach branch toggles on `!event.repeat`
  (preventDefault still fires on the repeat), so a held Space cannot flicker
  the toggle at the OS auto-repeat rate.
- Finding 3 (the test gaps): the two cheap, high-value wiring gaps are filled
  in e2e/target-lock.spec.ts — the fire assist closes on the lock while fire
  is held (REQ-0027.3/.4, the headline behavior, previously uncovered end to
  end), and Approach cancels an active ship order (REQ-0027.10 /
  REQ-0018.10, the one-command rule). The withhold negative case rides the
  same raw-input manual branch the manual-cancel e2e already pins; the
  lock-lost end, the asteroid readout and the world-ring relation class stay
  recorded — they need debug surface or field contents the e2e does not
  deterministically control.
- Finding 4 (the mutation gate): run. See below.

**Post-review amendment — the reach semantics.** The review round surfaced a
design issue the producer amended after the verdict: the hold/close target is
the raw weapon range (the owner's "fire range"), not the 1.5× engagement band.
The reference's 1.5× extension (AI.cpp:3849-3850, :4205-4206 — "find all
enemy ships within that radius") is a target-SELECTION radius, not where shots
reach (velocity × lifetime); holding at 1.5× parks the ship outside its own
guns' reach (a 300-range beam held at 450 cannot hit). The agreement table
above covers REQ-0027 against the band semantics as reviewed; the amendment
is recorded in the spec's Deviations (commit c66fefb) and is flagged for the
owner at the lane-C merge — the spec diff is the amendment. This is a
behaviour change the review did not see; the owner's merge decision covers it.

**Mutation gate (finding 4).** Scoped to the changed modules with unit-test
infrastructure — TargetLock.ts, KeyBindings.ts — per gates/mutation.md §1 and
the 2026-12-08 narrowing precedent. Excluded: FlightScreen.ts and
TouchControls.ts (DOM/canvas screens; their logic is pinned by the e2e suite,
a unit mutation score would be NoCoverage debt — the FlightScreen precedent)
and Game.ts (comment-only debug passthrough). Result: scoped 83.25%
(TargetLock 81.03% — 94 killed / 22 survived, after the producer added eight
geometry and decision-boundary tests that pin the dx/dy arithmetic and the
comparison operators; KeyBindings 84.15% — 239 killed / 35 survived). Both
modules clear the 80% threshold. KeyBindings' 33 errors are pre-existing
binding-table runner errors, not this change set's — the change set's
KeyBindings diff is three additive data entries (a union member, a COMMANDS
entry, a binding entry), none of which produces a runner error.

**Gate numbers after the response.** typecheck clean; vitest 1499/1499 (77
files — the producer's eight TargetLock boundary tests added); conformance
fast fails=0 (the R11 single-track warning persists, recorded); e2e 37/38 —
the one failure is the documented pre-existing mobile.spec.ts body-drag
(issue #50, fixed by open PR #58), identical on plain main; mutation scoped
83.25%.

Lane C stands and is unchanged: the owner reads the spec diff (now carrying
the reach amendment), answers the three open questions plus the amendment,
and decides the merge; the spec status flips proposed → accepted at that
review, not here.

---

## Owner decisions (round 2) — 2026-12-10, via the decision form

The owner answered the open questions; all four are resolved. The two
implementation ones landed in commit c15e602:

1. **Reach** — keep the raw weapon range. The amendment stands (the owner's
   "1.5x range may be ok" resolved to "keep raw weapon range" on the form):
   the hold/close target stays the owner's "fire range," so shots connect.
2. **Hold constants** — keep (150-unit floor, 90-step margin; "seem ok").
3. **Minable orbit** — model it. The owner: "we kind of want to maintain a
   decent orbit. I think the AI kind of does already in ES." Implemented:
   SystemScene's stepScene now carries each minable's per-step displacement
   as its velocity, exactly as the reference computes it (Minable.cpp:299-302,
   `velocity = newPosition - position`), so the lock view's lead tracks an
   orbiting minable instead of chasing its current spot. Minable motion is
   unchanged (position stays ellipse-driven; vx/vy are derived for readers),
   and the flotsam caller passes zero velocity regardless, so the change is
   scoped to the lock view. Unit test added; mutation on the changed lines
   100%.
4. **Readout distance** — throttle. The owner: "throttle then, but I am
   unsure of its necessity and correctness." Implemented: the readout
   refreshes at ~150ms (READOUT_THROTTLE_MS) but at once when the target
   changes, so re-targeting is never stale and the distance and range state
   stay consistent (both ride the same write). Display only — the assist and
   the ring fly on the live state. On the owner's doubt: the necessity is
   mild (the flicker is only while moving, and the speed readout beside it
   already flickers the same way), and the correctness is unaffected (it is a
   display throttle; no gameplay path reads it).

**Gates after the round.** typecheck clean; vitest 1500/1500; conformance
fast fails=0; e2e 38/38 on a clean low-load run (--workers=6 — an earlier
run showed unrelated timeouts because a concurrent mutation run oversubscribed
the 32-core box, load average 39, not a regression; the known mobile #50
flake passes under low load); mutation: TargetLock 81.03%, KeyBindings
84.15%, SystemScene changed lines 100%.

Lane C stands: the owner reads the spec diff and decides the merge; the spec
status flips proposed → accepted at that review.