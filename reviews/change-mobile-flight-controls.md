# Review summary — SPEC-0032, the mobile flight controls (change/mobile-flight-controls)

Date: 2026-12-11
Reviewer: OpenChamber session — independent of producer: yes (did not write the
diff; every claim below re-verified against the tree). Model independence:
**degraded** — the reviewer session runs the same model pack (basalt) as the
producer, fresh context (review.md "Who reviews"). The owner's reading
burden with a degraded review: the full spec diff.
Read: the repo's AGENTS.md; the stack's review protocol
(agentic-stack/review.md, internal-pr-review.md, templates/review-summary.md,
constitution.md); the spec (specs/0032-mobile-flight-controls.md, whole);
the full diff (`git diff 00d9671..8dbb252`, 10 files, +620/−46) and both
commits' messages and `Spec:` trailers; src/ui/TouchControls.ts (whole) +
TouchControls.test.ts (the new test); src/ui/FlightScreen.ts changed regions
(the help line :863, the blur handler :1330-1333, the max-speed modifier
:1610-1613, the touch wiring :1769-1776, commandInput :6628-6684,
engageLand :6795-6841, the refreshControls land sync :7846-7887, the
pointer-gesture section :8177-8363); src/style.css (the compression block
:3682-3696, the touch block :4215-4406); e2e/mobile.spec.ts (whole);
src/ui/FlightScreen.test.ts (the new pin); docs/DESIGN.md §10 (the new row);
docs/E2E-INVENTORY.md; docs/feedback-log.md (the R11 record); specs/0025
(the amended clauses, :74-106). The reference (endless-sky/, read-only):
no touch scheme exists to compare against (the chrome is port chrome, the
spec's Deviations row); the zoom ladder's source (Preferences zoomIndex,
ZOOM_LEVELS) and the cancel rule (ShouldCancelAutopilot, AI.cpp:64-77) were
checked through the port's own citations (FlightScreen.ts:446-447,
:6625-6627, :6667-6671).

Merge base: `00d9671` (main). Branch commits reviewed: `cf23427` (the spec),
`8dbb252` (the implementation). Working tree clean at review start.

**Base moved mid-review — recorded.** While this review ran, the branch
moved three times under it: `73bab98` (07:12:58) — a review summary written
by the producer session after two dispatched reviewer sessions appeared to
have delivered nothing; `baf2cbe` (07:13:30) — the feedback-log entry for
those silent dispatches; `50bcdaa` (07:13:38) — a second independent review
artifact, its citations matching the tree, same verdict (APPROVE-WITH-
NOTES, seven minor findings); and this artifact (committed seconds later), which
replaces 50bcdaa's text in the tree per the dispatch this review was
launched under. History keeps all four; the tree keeps this one. Two notes
for the record: (a) per the constitution (§4, "the producer is not the
reviewer") 73bab98 is not an independent review — its own message says so —
and baf2cbe's "neither delivered a result message nor a commit" clause is
now stale: one dispatch landed 50bcdaa eight seconds after the entry was
written. (b) Two independent reviews (50bcdaa and this one) reached the same
verdict from the same diff; this artifact's findings are the ones carried
forward, and 50bcdaa's remain readable at
`git show 50bcdaa:reviews/change-mobile-flight-controls.md`. The producer
artifact's (73bab98) line citations do not match the tree (thrustHeld cited
:6621-6624, actual :6640; the land sync :7860-7866, actual :7883-7886;
engageLand's guard :6776-6780, actual :6796) — its findings' substance was
checked here, its citations not used; 50bcdaa's citations were checked and
match. The dispatch race itself is the spawning session's process record.

## What changed

The flight view's touch controls gain a held Thrust button (the touch path
to the FORWARD command, riding the Fire button's hold idiom, folding into
commandInput's axes, the smart-stop gate and the manual-cancel read) and a
Land button (engageLand's path, actionable with nothing targeted via the
bare-L rule, disabled only mid-landing or mid-jump), in one action row
(Thrust, Land, Approach, Board) moved to the left above the targeting row —
the right column above Fire now stays clear of the corner HUD in landscape.
The map gains pinch zoom: a two-finger pair moving past 24 px zooms the
ladder by the distance ratio while turn and the two-finger thrust are
suppressed; a pair held still keeps the thrust gesture (its e2e test runs
unchanged). On viewports ≤ 480 px tall the bottom bar compresses (tighter
padding/type, keycaps and the max-speed readout omitted) toward one
unwrapped row; the desktop figures stand. The help line names the new
controls.

## What it affects

The flight view's touch UI and the bottom bar on short viewports. No save
compatibility (no persisted state touched), no game-content change, no
reference-file change (submodule untouched — the diff lists no endless-sky
path). Desktop (fine pointer, tall viewport) sees no change: the compression
rides `@media (max-height: 480px)` only, and the touch controls show on
coarse pointers or the test flag.

## Spec agreement

agree — every REQ traces to hunks and tests:

- REQ-0032.1 ✓ Thrust hold. TouchControls.ts:23-24 (the option pair),
  :68-95 (the button: pointerdown starts + capture, pointerup/pointercancel
  end, is-held, contextmenu suppressed — the Fire button's idiom at
  :151-169 verbatim in shape); FlightScreen.ts:1773-1774 (wiring),
  :8188 (the hold state), :1330-1333 (blur drops it with the held fire),
  :6637-6641 (folded into the axes beside the key and the gesture),
  :6651-6652 (the smart-stop gate reads it as the key does), :6672-6673 (the
  manual-cancel read — the reference's ShouldCancelAutopilot rule, the same
  read the key and the two-finger gesture already ride). Tests:
  TouchControls.test.ts:42-58 (the options vocabulary),
  e2e/mobile.spec.ts:206-227 (hold climbs the speed past the coast figure,
  release clears). The manual-cancel clause has no test pin — finding 4.
- REQ-0032.2 ✓ Land button. TouchControls.ts:27 (the callback), :97-115 (the
  button, click → onLand), :183-188 (setLandEnabled, change-detected);
  FlightScreen.ts:1775 (onLand → engageLand — the same command the L key
  (:2011 region) and the bar's Land button run), :7880-7886 (enabled =
  !landing && !hyperspace; the nothing-targeted title "Land on the nearest
  planet"); engageLand's bare-L rule :6804-6815 (nearest landable planet,
  the hint when none). The touch button's enabled rule is deliberately
  looser than the bar's (:7870, which requires a target) — the spec's
  Deviations and the REQ's wording both say so. Test:
  e2e/mobile.spec.ts:228-242 (re-tap through the takeoff grace until the nav
  reads "Landing on:"). The sync sits inside `if (this.landButton)` —
  finding 3.
- REQ-0032.3 ✓ Pinch zoom. FlightScreen.ts:516 (PINCH_MOVE_PX = 24),
  :8226-8232 (a pair down re-anchors), :8264 (the move hook), :8273-8292
  (updatePinch: anchor on the first pair-separation, activate past the
  threshold, zoom from there), :8296-8313 (pinchZoomTo: anchor zoom × the
  distance ratio, snapped to the nearest ZOOM_LEVELS step), :8342 (steerPoint
  null while pinching — turn suppressed), :8362 (the pair thrust withheld
  while pinching), :8320/:8332-8334 (the state cleared on pointer end and
  on cancelGesturePointers). The held-pair gesture stands: a pair that never
  moves past the threshold never activates the pinch, and the existing
  e2e test (e2e/mobile.spec.ts:127-203) is byte-unchanged (the diff is
  +131/−0). The zero-distance anchor edge — finding 2; the e2e's missing
  direction assertion — finding 1.
- REQ-0032.4 ✓ Layout. TouchControls.ts:61-66, :142, :172 (the action row,
  left, above the targeting row; Fire alone bottom-right); style.css:4297-4310
  (the row's placement: left 0.7rem, bottom above the targeting row's
  2.6rem), :4323-4331 (the shared pill idiom), :4394-4406 (the short-viewport
  row). Geometry verified against the existing contract: the targeting row
  tops out near 3.3rem, the action row's bottom is 3.8rem (2.95rem vs
  3.45rem in the short class) — no overlap in either. Test:
  e2e/mobile.spec.ts:294-334 (every control's box clear of the corner HUD's
  box and above the bar's top edge at 844×390).
- REQ-0032.5 ✓ Short-viewport compression. style.css:3682-3696 — the block
  is `@media (max-height: 480px)` only: group padding/type, `.flight-hud
  .menu-key` hidden (the keycap clause of REQ-0025.2 amended for this class
  only), `.flight-speed-box--max` hidden (the ship-group content list of
  REQ-0025.1 amended for this class only — the modifier added at
  FlightScreen.ts:1613, on the max box alone; the speed/shields/hull boxes
  keep the base class). Groups stay unbreakable units, so the wrap still
  happens only at group boundaries (REQ-0025.1 stands). Test:
  e2e/mobile.spec.ts:301-322 (the bar settles at ≤ 48 px — the commit's
  83→38 px figure — and the map row takes the remainder). The base rules
  outside the class are untouched; the desktop figures stand.
- REQ-0032.6 ✓ Help line. FlightScreen.ts:863 (the touch line names the held
  Thrust button, the Land button, pinch zoom and the two-finger gesture,
  beside the Fire button, the targeting row and the header Map button);
  pinned at FlightScreen.test.ts:506-517.

## SPEC-0025 survival (the contracts outside the short-viewport class)

- REQ-0025.1 (five unbreakable groups, wrap at boundaries only): intact —
  the compression changes sizes within groups, not grouping; no group was
  split or merged.
- REQ-0025.2 (every control keeps its function, click target, keycap and
  disabled state): intact outside the class. Inside it, the amendment is
  exactly what REQ-0032.5 names — keycaps and the max-speed readout
  omitted; every control keeps its click target and disabled states (the
  hidden elements are the keycap spans and one readout box, no button loses
  a handler).
- REQ-0025.3 (desktop ≥ 1200 px: one unwrapped row ≤ 3.5 rem, the map keeps
  the remainder): untouched — the new rules are height-keyed and the desktop
  e2e geometry legs run unchanged. A desktop window ≤ 480 px tall gets the
  compressed bar: that is the spec's wording ("short viewport"), and the
  compression only helps the single-row figure, so no conflict.

## Parity verdict

deviation (logged) — the touch control scheme, the bar and the pinch have no
reference counterpart (the reference is a desktop game; the spec's Deviations
row and docs/DESIGN.md §10's new row carry the deviation, the owner's
2026-12-11 report quoted). What was checked against the reference: the zoom
ladder is the reference's (Preferences zoomIndex = 4 default; ZOOM_LEVELS at
FlightScreen.ts:446-447 — the pinch snaps onto that same ladder, it does not
invent levels); the autopilot-cancel rule is the reference's
ShouldCancelAutopilot (AI.cpp:64-77, as commandInput's own comments cite at
:6625-6627/:6667-6671 — the thrust button rides the same read); the bare-L
nearest-planet rule is the port's existing engageLand behavior (:6804-6815),
which the button routes through unchanged. No drift: nothing in the diff
makes the port differ from the reference in a game-behavior way without a
logged row.

## Constitution conformance

conforms — §1 (every REQ traces to the owner's report or a logged deviation
row; DESIGN.md §10's row added in this diff); §2 (the spec commit cf23427
precedes the implementation 8dbb252; both carry `Spec:` trailers — R7);
§3 (extends the existing TouchControls/FlightScreen architecture, no
parallel copy); §4 (this artifact is the reviewer's — the producer's
fallback at 73bab98 does not satisfy §4 and is superseded in the tree,
history preserved; the dispatch failure is escalated below); §5 (the touch
chrome has no reference tests to mirror; the new tests cite the port's
contracts and the spec's scenarios).

## Gate numbers

- typecheck: PASS (reviewer run, `tsc --noEmit` clean).
- unit: PASS (reviewer run — `npx vitest run`, 81 files, 1586/1586, incl.
  specs-numbering (0032 unique), the e2e-hygiene ratchets, the new
  help-line pin).
- e2e: not run by the reviewer (per instruction; slow). Author's report:
  fast tier 35/35, the six mobile tests incl. the three new ones.
- conformance: not run by the reviewer (per instruction scope). Author's
  report: fast, fails=0, R11 warning (two unmerged change/* branches — PR
  #74 and this one) recorded in docs/feedback-log.md 2026-12-11; the
  producer's artifact also cites R10 pending on this file — this push
  resolves it.
- mutation score: n/a for the reviewer (no module-scope mutation run; the
  stack's precedent excludes FlightScreen.ts — the producer's feedback-log
  waves 4/5 for PR #72 set the pattern).
- coverage: n/a (not measured here).
- Credential sweep (repo hard rule): clean — the full diff grepped for keys,
  tokens, passwords, pem/env material; nothing. Submodule: untouched.

## Escalations

1. The review-dispatch process failure — partly recorded already: the
   feedback-log entry (baf2cbe) covers the two dispatched reviewer sessions
   that went silent and the producer's fallback artifact (73bab98) written
   in their place, which is not independence per the constitution's §4. The
   entry predates 50bcdaa's late landing and this artifact's replacement of
   it, so its "neither delivered" clause is stale; the spawning session
   should amend or append the entry with the race's full shape (73bab98 →
   baf2cbe → 50bcdaa → this artifact) when it next touches the log. The
   substantive independence for the owner is this artifact plus 50bcdaa —
   two sessions, same verdict, neither the producer.
2. A verdict that is not a clean approve reaches the owner (review.md "What
   reaches the owner") — with the degraded-model note, the owner's read is
   the full spec diff.

## Findings (numbered; all non-blocking)

1. **e2e/mobile.spec.ts:285-290 — the pinch test asserts change, not
   direction or step.** The spread leg's assertion is `readout !== '100%'`;
   the test's own comment computes the 2.0 step (168 px → 328 px, ratio
   ≈ 1.95 → nearest ladder step 2.0). A ratio-inversion mutant
   (`anchor.dist / dist` instead of `dist / anchor.dist`,
   FlightScreen.ts:8299) would land the readout at 0.5 ('50%') and still
   pass. The scenario's claim is "steps off 100% **in the
   finger-distance direction**" — direction is part of it, and no converge
   (pinch-in, downward-step) case exists at all. Direction: assert the
   computed readout ('200%') for the spread and add a converge leg; the
   private methods have no unit pin, so the e2e is the only tier that can
   state this.
2. **src/ui/FlightScreen.ts:8282-8284 + :8296-8299 — a zero-distance anchor
   divides by zero.** Two fingers landing on the same pixel anchor
   `pinchRefDist = 0`; any spread past the threshold then computes
   `target = anchor.zoom * (dist / 0) = Infinity`, snapping the ladder to
   the top step (2.0, 200%) regardless of the starting zoom. Rare input,
   bounded impact (view-only zoom, one gesture), but it is a named boundary
   the adversarial pass asks for. Direction: skip or re-anchor when
   `anchor.dist` is 0 (or floor the anchor separation at a pixel or two).
3. **src/ui/FlightScreen.ts:7846 + :7883-7886 — the touch Land sync is
   nested inside `if (this.landButton)`.** If the bar's Land button were
   absent while touch controls exist, `setLandEnabled` would never run (the
   button stays enabled, titleless). The bar is always built with the
   flight view and engageLand's own guard (:6796: `!this.physics ||
   this.landing || this.hyperspace`) covers the behavior, so this is
   defensive only. Direction: lift the sync out of the guard or note the
   coupling where it sits.
4. **src/ui/FlightScreen.ts:6672 — REQ-0032.1's autopilot-cancel clause has
   no test pin.** The manual read includes `thrustHeld`, so a held Thrust
   button does cancel the autopilot (verified by code-reading: the same
   expression the pinned key and gesture paths ride), but neither the e2e
   scenario (climb/coast) nor any unit test states the cancel. Direction:
   if the harness allows a unit pin on the cancel read, add one; otherwise
   record the gap so the next round does not mistake absence for
   verification.

## Observations (not findings)

- src/ui/TouchControls.test.ts:42-58 — the options-vocabulary test invokes
  the callbacks directly and asserts the pushed labels; near-tautological
  (the TypeScript shape pins the interface, the DOM wiring's behavior rides
  the e2e). It mirrors the file's existing precedent and the spec's Tests
  row; left as is.
- style.css:3686-3687 — the compression clamps `.flight-status`/`.flight-nav`
  with max-width, a means the REQ's sentence does not name; it serves the
  one-row figure and the e2e's ≤ 48 px pin. Harmless.
- e2e/mobile.spec.ts:294-334 — the scenario's second clause ("at a width
  where the groups do not fit the wrap happens only at group boundaries")
  is not exercised: at 844×390 the groups fit one row, which is the case
  that matters for the owner's complaint.
- The producer's artifact (73bab98) finding 2 — a pinch does not cancel the
  autopilot — agrees with this review's reading: zoom is not a maneuver,
  REQ-0032.3 claims no cancel, and the suppression terms (turn, pair thrust)
  are exactly what the REQ names. Recorded as by-design.

## Findings for the review log

- 2026-12-11 | change/mobile-flight-controls | pinch e2e asserts change not
  direction; no converge case (mobile.spec.ts:285-290) | — | e2e-assertion-
  strength
- 2026-12-11 | change/mobile-flight-controls | zero-distance pinch anchor
  divides by zero → top-step snap (FlightScreen.ts:8282/:8299) | — |
  boundary-value
- 2026-12-11 | change/mobile-flight-controls | touch Land sync nested in the
  bar-button guard (FlightScreen.ts:7846/:7883) | — | defensive-coupling
- 2026-12-11 | change/mobile-flight-controls |
  REQ-0032.1 autopilot-cancel clause unpinned (FlightScreen.ts:6672) | — |
  test-coverage-gap

## Verdict

**APPROVE-WITH-NOTES** — the implementation satisfies every REQ-0032.x as
traced above, the SPEC-0025 contracts stand outside the short-viewport
class, the gesture scheme's regression surface was walked (the held-pair
test byte-unchanged and passing, the pinch suppression exactly the two
terms the REQ names, the blur and cancel paths clearing the new state), and
the compression rides the height class only. The four findings are
non-blocking test-strength and boundary notes for the producer's next round
or the owner's lane-C read; the escalations above (the authorship process
failure, the degraded-model record) reach the owner per review.md. The spec
status stays `proposed` — this review does not flip it; the owner's does.