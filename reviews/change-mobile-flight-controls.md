# Review summary — SPEC-0032, mobile flight controls (change/mobile-flight-controls)

Date: 2026-12-11
Reviewer: OpenChamber session — independent of producer: did not write the
diff (the producer session wrote it; this review re-verified every claim
against the tree). Model independence: degraded — the producer's and this
review's sessions run the same model pack, fresh context; the session
separation (did not write the diff, re-verified every claim) is the recorded
independence (the target-lock review's precedent). Lane: the diff touches
FlightScreen's commandInput — conformance R8's critical path (movement/
physics) routes it to lane C per the target-lock review's precedent: no
auto-merge; the owner reads the spec diff. The spec status stays `proposed`
— this review does not flip it.
Read: the repo's AGENTS.md; the spec (specs/0032-mobile-flight-controls.md,
whole file); the full diff (`git diff 00d9671..8dbb252`, all 10 files); both
commit messages and their `Spec:` trailers (spec commit cf23427 cites
SPEC-0032; implementation commit 8dbb252 cites REQ-0032.1-.6 — R7 PASS);
the changed regions of src/ui/FlightScreen.ts (PINCH_MOVE_PX :513-516,
flightHelpGroups :863, blurHandler :1328-1332, the speed-box `--max`
modifier :1610-1613, the TouchControls wiring :1772-1775, commandInput
:6634-6675, the touch Land sync in refreshControls :7880-7884, the pinch
state and handleSteerDown/updatePinch/pinchZoomTo/endSteerPointer/
cancelGesturePointers/steerPoint/updateGestureThrust :8185-8364,
engageLand :6795-6807, zoom/ZOOM_LEVELS :447, :1970-1972);
src/ui/TouchControls.ts (whole diff); src/style.css (the short-viewport
block :3674-3696, the touch-controls section :4218-4409); e2e/mobile.spec.ts
(the three new tests, whole); src/ui/TouchControls.test.ts,
src/ui/FlightScreen.test.ts (the new pins); docs/E2E-INVENTORY.md (the
mobile row and totals); docs/DESIGN.md (the new deviation row);
docs/feedback-log.md (the R11 entry); specs/0025*.md (REQ-0025.1/.2/.3
texts); src/e2e-hygiene.test.ts (what the fixed-wait ratchet counts:
`waitForTimeout(` + `setTimeout(resolve`); the existing review shape
(reviews/change-target-lock-assist.md); the stack's WAY-OF-WORKING.md
roles/pipeline and gates/ (conformance.sh, mutation.md — no review.md or
gating.md exists at the pin; the review protocol stays in the stack repo per
docs/STACK.md).
I did not read the producer's session output; the PR body's claims were
treated as claims to verify.

Merge base: `00d9671` (main). Branch commits: `cf23427` (the spec),
`8dbb252` (the implementation). Working tree clean at review start (HEAD
8dbb252). PR #75 (draft) carries the same commits.

Changed files (10): docs/DESIGN.md, docs/E2E-INVENTORY.md,
docs/feedback-log.md, e2e/mobile.spec.ts, specs/0032-mobile-flight-controls.md
(new), src/style.css, src/ui/FlightScreen.test.ts, src/ui/FlightScreen.ts,
src/ui/TouchControls.test.ts, src/ui/TouchControls.ts. The submodule is
untouched (read-only rule holds). No credential-shaped content in the diff.

## What changed

The touch flight view gains a Thrust hold button and a Land button in a new
action row (Thrust, Land, Approach, Board) above the targeting row on the
left — Approach and Board moved out of the right column that sat on the
corner HUD in landscape; the Fire button stays alone bottom-right. The
thrust hold rides the Fire button's pointer idiom (pointerdown starts,
pointerup/pointercancel ends, capture keeps the release arriving) and folds
into commandInput's `thrustHeld` — the axes, the reverse smart-stop gate and
the manual autopilot-cancel read — with the blur path dropping the hold
beside the fire hold. The Land button routes through the same engageLand
the L key commands (the bare-L rule: nearest landable planet with nothing
targeted), synced enabled/title per change from refreshControls. On the
map, a two-finger pair that moves past PINCH_MOVE_PX (24 px) becomes a
pinch: the zoom ladder follows the anchor distance ratio snapped to the
nearest ZOOM_LEVELS step, turn (steerPoint) and the two-finger thrust
(updateGestureThrust) are suppressed while it holds, and a pair held still
thrusts unchanged. On a short viewport (max-height ≤ 480 px) the bottom bar
compresses — tighter group padding and type, keycaps and the max-speed box
omitted — so the landscape bar stays one unwrapped row (the commit's figure:
83 px to 38 px at 844×390) and the map's 1fr row takes the remainder. The
help panel's touch line names the new controls.

## Per-REQ trace

- REQ-0032.1 (thrust hold) — HOLDS. TouchControls.ts: the thrust button's
  pointerdown (preventDefault, capture in try/catch for synthetic events,
  is-held class, onThrustStart) and the shared thrustRelease on
  pointerup/pointercancel, plus contextmenu suppression — the Fire button's
  idiom verbatim. FlightScreen.ts:1772-1775 wires onThrustStart/End to
  `touchButtonThrust`; commandInput :6640 folds it into `thrustHeld`, used
  at :6641 (the axis), :6651-6652 (the reverse smart-stop gate) and :6672
  (the manual-cancel read — the hold cancels the autopilot on the
  reference's rule). I grepped every read of `this.input.thrust`: the only
  consumer is :6640 (the key handler sets it at :8429), so no read was
  missed and the touch hold rides every semantics the key does. The blur
  handler (:1328-1332) drops the hold with the fire. Release coasts: the
  hold only ORs into the FORWARD read.
- REQ-0032.2 (land button) — HOLDS. onLand → `engageLand()` (FlightScreen
  :1774), the same command the L key and the bar's Land button run;
  engageLand's bare-L rule is intact (:6804-6807 — nearestLandable with
  nothing targeted). The sync (:7880-7884) enables on
  `!this.landing && !this.hyperspace` — exactly "disabled only while a
  landing or a jump already runs" — and engageLand's own early return
  (:6796) mirrors that gate, so the button state and the command agree.
  The title with nothing targeted reads 'Land on the nearest planet'.
- REQ-0032.3 (pinch zoom) — HOLDS, code sound. See the pinch walk below.
- REQ-0032.4 (layout, corner HUD clear) — HOLDS. The action row is one
  flex row appended between the targeting row and the Fire button
  (TouchControls root order: targets, actions, fire), anchored bottom-left
  (style.css `.flight-touch-actions`), the right column now holds the Fire
  button alone. The e2e geometry test measures every control box against
  the corner HUD's box (no intersection) and the bar's top edge.
- REQ-0032.5 (short-viewport compression) — HOLDS, scoped correctly. The
  compression is a single `@media (max-height: 480px)` block (style.css
  :3674-3696): group padding/gap, status/nav type and max-width, button
  padding, `.flight-hud .menu-key { display: none; }` (the keycaps) and
  `.flight-speed-box--max { display: none; }` (the max-speed box, tagged
  with the new modifier at FlightScreen :1613). The groups stay
  unbreakable (the existing rule), so where width runs out the wrap is at
  group boundaries. Nothing outside the ≤480 px class changes the bar's
  desktop or narrow-viewport figures — the only base-rule edit is the
  additive `flight-speed-box--max` class name, which carries no style
  outside the media query. The touch-action-row compression rides the
  pre-existing ≤480 px touch block (:4395-4409).
- REQ-0032.6 (help line) — HOLDS. flightHelpGroups' touch line (FlightScreen
  :863) names the held Thrust button, the Land button, pinch zoom and the
  two-finger thrust; pinned by FlightScreen.test.ts :506-518.

## SPEC-0025 survival (REQ-0025.1/.2/.3)

Outside the max-height ≤ 480 px class the bar's contracts stand: REQ-0025.1
(the group arrangement) — the group CSS is untouched outside the media
query; REQ-0025.2 (every control keeps its function and click target) —
the compression omits only display elements (keycaps, the max-speed
readout), no control loses its handler, and the desktop click targets are
unchanged; REQ-0025.3 (the desktop ≥1200 px figures) — untouched. The
amendment is exactly the class-scoped one the spec's Deviations record.

## The pinch walk (FlightScreen :8185-8364)

- handleSteerDown (:8226-8230): a pair down resets pinchRefDist/pinchActive/
  pinchAnchor — the separation re-anchors on the moves, where both points
  live. Correct: a pair that never moves never pinches.
- updatePinch (:8271-8291), called from the pointermove handler after
  entry.x/y are updated (:8256-8264 — verified the call sits below the
  coordinate write) and from endSteerPointer (:8320): below two pointers
  it clears all three fields; the first move anchors the reference
  distance; past PINCH_MOVE_PX it activates and anchors {dist, zoom}; then
  pinchZoomTo runs every move. Lifting one finger re-runs it through
  endSteerPointer — the pinch deactivates and updateGestureThrust
  recomputes beside it. cancelGesturePointers clears the three fields
  (:8332-8334).
- pinchZoomTo (:8294-8311): target = anchor.zoom × (dist/anchor.dist),
  snapped to the nearest ZOOM_LEVELS entry (the ladder clamps at both
  ends by construction); applyZoom only on a step change. With the anchor
  at 1.0 and a 168 px pair spread to 328 px the target ≈1.95 snaps to the
  2.0 step — the e2e comment's figure checks out against ZOOM_LEVELS
  (:447).
- Suppression: steerPoint returns null while pinchActive (:8340), so turn
  dies; updateGestureThrust ORs `!this.pinchActive` into touchThrust
  (:8361). A held pair (both activated, no move past the threshold) keeps
  the two-finger thrust unchanged — the existing gesture test stands.
- Sound, with two observations recorded as findings 2 and 3 (the third
  finger's re-anchor, and the manual-cancel read staying false through a
  pinch — the spec is silent on both; neither is a defect against it).

## Do the e2e tests measure what the REQs claim

- The thrust/land test (e2e/mobile.spec.ts :205-249): the climb is polled
  (speed past +30 within 10 s), never a fixed wait; the release clears
  is-held; the land poll re-taps while the takeoff grace holds until the
  nav reads 'Landing on'. It measures REQ-0032.1's climb/coast and
  REQ-0032.2's autopilot engagement. Tier comment present; the claim
  (real thumb pointer input on the controls and the autopilot they
  command) matches the law.
- The pinch test (:251-306): three spot pairs clear of the click surfaces,
  a real two-pointer down/move/up sequence spreading past the threshold,
  asserted on the zoom readout stepping off 100%. It measures REQ-0032.3's
  zoom side; the held-pair thrust side is the unchanged gesture test
  beside it, as the scenario promises.
- The landscape test (:308-357): polls the bar to ≤48 px (one unwrapped
  row at the compressed figure), then one instant's box set — the map row
  reaching the bar, every control box clear of the corner HUD and above
  the bar. It measures REQ-0032.4/.5's geometry.
- Fixed-wait ratchet: the new tests add zero `waitForTimeout(` /
  `setTimeout(resolve` — the two forms src/e2e-hygiene.test.ts:73 counts —
  so mobile.spec.ts's baseline of 5 stands and the inventory row (3→6
  tests, 49→52 total) is honest. The hygiene and specs-numbering tests run
  inside `npx vitest run` and passed (below).

## Is setLandEnabled's change-detection honest against its comment

Yes. TouchControls.ts `setLandEnabled`: the early return compares the
incoming enabled against the cached `lastLandEnabled` (null on the first
call, so the initial state always lands) and the incoming title against
the live `landButton.title`. When either changes, both fields are written;
when only the title changes, the disabled write re-lands the same value —
a no-op DOM write. "These writes land once per change" holds for both
fields. The asymmetry with the bar buttons (which cache both fields) is
harmless; recorded as finding 4, not a defect.

## Gate numbers

Re-run by me on the review tree (2026-12-11, HEAD 8dbb252, tree clean):

- typecheck: pass — `npm run typecheck` (tsc --noEmit), clean.
- unit: pass — `npx vitest run`: 81 files, 1586/1586 (1.23 s), including
  the new TouchControls options pin, the FlightScreen help-line pin, the
  e2e-hygiene ratchet against the updated inventory, and the spec-numbering
  test.
- e2e: NOT RUN by me (per the review brief). The producer reports the fast
  tier 35/35; taken as a producer claim, not a re-verification.
- conformance: NOT RUN by me (per the review brief). The producer reports
  fast fails=0 with the R11 single-track warning recorded in
  docs/feedback-log.md (the two unmerged change/* branches, disjoint
  areas). R8's lane-C routing for a commandInput touch is taken from the
  target-lock precedent, not re-derived here.
- mutation: not run on this tree. Per gates/mutation.md the FlightScreen
  exclusion precedent applies; the changed TouchControls surface is a thin
  DOM layer pinned by the options vocabulary test.

## Findings for the review log

1. (minor, naming) commandInput's local `thrustHeld` (FlightScreen.ts:6640)
   shadows the field `this.thrustHeld` (:1349 — the keyboard held-frame
   math state). No behavioral overlap — the field is read only in the
   held-frame methods (:7530, :7548, :7571) — but the two names mean
   different things in one file; a future reader could confuse them.
   Suggest `touchThrustKey` or similar at the next touch of the file.
2. (observation) updatePinch reads the first two steerPointers in Map
   insertion order; a third finger down re-anchors the pinch (the pair
   reset in handleSteerDown fires on every down at size ≥ 2). Safe — the
   pinch re-anchors on the next move — but a three-finger gesture's zoom
   reference is whatever two pointers happen to be first. The spec does
   not state a three-finger law; recorded, not blocking.
3. (observation) During a pinch, steerPoint is null and touchThrust false,
   so commandInput's manual read (:6672) is false and a pinch does not
   cancel an active autopilot. The spec suppresses turn and thrust but is
   silent on the autopilot; the chosen semantics (zooming is not a manual
   maneuver) is defensible and matches the suppression's letter. Recorded
   so the owner sees the read.
4. (minor, style) setLandEnabled change-detects enabled against a cached
   field but the title against the live DOM property — honest (see above)
   but asymmetric with the bar buttons' two-cache pattern in the caller.
   Either cache the title too or drop the comment's "like the bar's
   buttons" comparison. No behavior at stake.
5. (observation) The touch Land button reuses the bar's title variable
   when a planet is targeted — which can read like a gate ('Too fast —
   slow to land', 'Not over the planet') while the button stays enabled
   (it commands the autopilot that flies there and lands when it can).
   The tooltip is informational, not a disabled state, but the wording
   could mislead a thumb player mid-approach. Suggest a distinct touch
   title at the next pass.
6. (observation) The pinch e2e test's spot fractions carry pixel figures
   in the comment ("168px pair spread to 328px") that hold at the
   844×390 project viewport; if the map width changes the comment drifts
   while the test still passes (the assertion is readout ≠ 100%, not the
   step value). The step claim is deliberately not asserted — noted so
   the comment's numbers are not trusted as invariants.
7. (observation) At ≤480 px the action-row buttons compress to min-height
   2rem (32 px) — below the 44 px thumb guideline — continuing the
   pre-existing short-landscape block's figure (the old Approach button
   had the same min-height there). The spec's REQ-0032.5 owns the
   compression; recorded for the owner's visual read, not a deviation.

None of the findings blocks the verdict.

## Degraded review — what was skipped

- e2e and conformance were not re-run by me (review brief); the producer's
  35/35 fast tier and conformance fast fails=0 stand as claims.
- No visual read at 844×390 / 390×844 with touch controls forced — the
  spec's Tasks list it as a gate; it rides the owner's live pass or a
  browser-panel check before merge (lane C wants the owner's eyes anyway).
- The stack's review protocol lives in the stack repo (docs/STACK.md:
  "Stays in the stack repo: ... gating, review protocol"); gates/ holds
  only conformance.sh and mutation.md at the pin, so this review follows
  the in-repo precedent (reviews/change-target-lock-assist.md) plus
  WAY-OF-WORKING.md's role split rather than a fetched review.md.
- Model independence: same pack as the producer, fresh context (the
  recorded degradation).

## Verdict

APPROVE-WITH-NOTES — every REQ-0032.1-.6 holds in the code as traced
above; the pinch is sound against its spec text; the SPEC-0025 amendment
is class-scoped exactly as recorded; the e2e additions measure what the
scenarios claim and add no fixed waits; typecheck and the full unit suite
are green on my re-run. The seven findings are minor, observations or
naming — none blocks merge. Lane C stands: no auto-merge; the owner reads
the spec diff (specs/0032-mobile-flight-controls.md) and the visual read
before merging, and the spec status flips at the owner's review.