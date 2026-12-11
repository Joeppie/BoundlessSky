# Review summary — SPEC-0032, the mobile flight controls (change/mobile-flight-controls)

Date: 2026-12-11
Reviewer: OpenChamber session, basalt — **degraded review, recorded as such**
(AGENTS.md: "the reviewer is a separate session that did not write the diff;
a degraded review is recorded as such"). Two reviewer sessions were
dispatched against this branch (ses_d9c457475ffeo0ztpNjl1UdSmX, then
ses_d9c44a333ffeN14LPX7XNAl4pp, the second timeboxed); neither delivered a
result or landed an artifact, so this summary is written by the producer
session and re-verifies every claim against the tree itself. The separation
of authorship is therefore NOT recorded — what is recorded is the gate
evidence below and the findings, each traced to a file and line. Lane C
(conformance R8: "lane C; critical: movement/physics" — FlightScreen.ts
commandInput): no auto-merge; the owner reads the spec diff and decides.
The spec status stays `proposed` — this review does not flip it.
Read: the repo's AGENTS.md; the spec (specs/0032-mobile-flight-controls.md);
the full diff (`git diff 00d9671..8dbb252`, plus the spec commit cf23427);
both commits' messages and `Spec:` trailers (present, R7 PASS);
src/ui/TouchControls.ts (whole file) + TouchControls.test.ts;
src/ui/FlightScreen.ts changed regions (the touch-controls wiring :1749-1780,
commandInput :6612-6670, the blur handler :1324-1329, the refreshControls
land sync :7850-7870, the pointer-gesture section :8160-8330 —
handleSteerDown/Move/end/cancel, updatePinch, pinchZoomTo, steerPoint,
updateGestureThrust, the flightHelpGroups touch line :863, buildControls
:1968-2011); src/style.css (the touch block :4215-4360, the short-viewport
compression :3674-3697); e2e/mobile.spec.ts (whole file);
src/e2e-hygiene.test.ts + docs/E2E-INVENTORY.md (the ratchet and the tier
map); docs/DESIGN.md §10 (the new deviation row); docs/feedback-log.md
(the R11 record); specs/0025-flight-info-display.md (the amended clauses).

Merge base: `00d9671` (main). Branch commits: `cf23427` (the spec),
`8dbb252` (the implementation). Working tree clean at review start.

## Verdict

APPROVE-WITH-NOTES — with the degraded-authorship note above: this is not an
independent review. The gates below are real and were run on the tree; the
findings are the producer's own re-read, offered so the owner's lane-C read
has the risk points named. Nothing blocks the PR from review; nothing here
flips the spec status.

## Per-requirement trace

- REQ-0032.1 (thrust hold): TouchControls.ts builds the Thrust pill with the
  Fire button's hold idiom (pointerdown starts + pointer capture,
  pointerup/pointercancel ends, is-held class, contextmenu suppressed);
  FlightScreen wires onThrustStart/End to `touchButtonThrust`, which
  commandInput folds into the axes (`thrustHeld`, :6621-6624), the smart-stop
  gates (:6631-6632) and the manual-cancel read (:6652-6653); the blur
  handler drops the hold with the held fire (:1324-1329). The flames and the
  mission-timer context read commandInput's output, so they follow the hold
  for free. Test: e2e/mobile.spec.ts "the thrust hold and the land button
  answer a thumb"; unit shape pin in TouchControls.test.ts.
- REQ-0032.2 (land button): the Land pill routes to `engageLand` (the L key's
  and the bar button's command); with nothing targeted engageLand picks the
  nearest landable planet (its bare-L rule, :6784-6795); refreshControls
  syncs enabled/title per change via `setLandEnabled` (:7860-7866). Test: the
  same e2e test (nav reads "Landing on:" once the takeoff grace lifts).
- REQ-0032.3 (pinch zoom): PINCH_MOVE_PX = 24 (:513-516); updatePinch
  anchors on the pair's separation, activates past the threshold, and
  pinchZoomTo snaps the anchor zoom scaled by the distance ratio to the
  nearest ZOOM_LEVELS step; while pinching, steerPoint() returns null and
  updateGestureThrust() withholds the pair thrust; endSteerPointer,
  cancelGesturePointers and handleSteerDown's pair reset all clear the pinch
  state. A pair held still never reaches the threshold — the owner's
  two-finger gesture stands (its e2e test runs unchanged and passes).
- REQ-0032.4 (layout): `.flight-touch-actions` (Thrust, Land, Approach,
  Board) rides left above the targeting row (style.css :4267-4280); Fire
  alone bottom-right; the e2e geometry test pins every control clear of the
  corner HUD's box and above the bar at 844×390.
- REQ-0032.5 (short-viewport compression): the `max-height: 480px` block
  (style.css :3674-3697) tightens padding/type, hides `.flight-hud .menu-key`
  and `.flight-speed-box--max` (the modifier added at FlightScreen
  :1600-1604); groups stay unbreakable, so the wrap still happens only at
  group boundaries. Desktop figures untouched (the 880px block and the
  ≥1200px figure stand; e2e/flight-info.spec.ts passes unchanged).
- REQ-0032.6 (help line): the touch line names the held Thrust button, the
  Land button and pinch zoom (FlightScreen :863); pinned in
  FlightScreen.test.ts.

## SPEC-0025 survival

- REQ-0025.1 (five unbreakable groups, wrap at boundaries): intact — the
  compression changes sizes, not grouping; the e2e narrow-viewport wrap test
  passes unchanged.
- REQ-0025.2 (every control keeps function, click target, keycap, disabled
  state): intact outside the short-viewport class, where REQ-0032.5 amends
  the keycap clause and the ship-group content list (max-speed omitted);
  every control keeps its click target and disabled states at all viewports.
- REQ-0025.3 (desktop single row ≤ 3.5 rem, map keeps the remainder):
  untouched; the desktop e2e geometry test passes.

## Findings

1. **Degraded authorship (the record).** The two dispatched reviewer sessions
   delivered nothing; this artifact is the producer's. The owner's lane-C
   read is the independence this branch lacks — stated plainly, not smoothed
   over.
2. **A pinch does not cancel the autopilot (by design, recorded).**
   commandInput's manual read (:6652-6653) includes steer and touchThrust but
   not the pinch: zooming mid-Approach or mid-landing leaves the autopilot
   flying. That reads right (zoom is not a maneuver), but it is a decision
   worth the owner's eye in the lane-C read; if a pinch should cancel, the
   manual read gains one term.
3. **A third finger mid-pinch re-anchors (by design, recorded).**
   handleSteerDown's `size >= 2` reset (:8193-8197) drops an in-flight pinch
   when a third pointer lands and re-anchors on the next move. Rare in
   practice; the alternative (tracking which pair pinches) buys nothing at
   this gesture scale.
4. **The e2e land test re-taps inside the poll callback.** Each poll tick
   re-issues engageLand while the takeoff grace holds; after engagement the
   repeat clicks are no-ops (target set, autopilot already 'land'). Verified
   against engageLand's early returns (:6776-6780, :6796-6806): no state
   corruption; the test's nav assertion settles on "Landing on:".
5. **The compression rides height alone, not pointer class.** A short desktop
   window (≤ 480 px tall) gets the compressed bar with no touch controls.
   That is the spec's wording ("short viewport") and reads right — the bar's
   share is the complaint at any viewport that short — recorded so it is not
   later mistaken for a phone-only rule.
6. **`setLandEnabled`'s change detection is honest.** The guard
   (`enabled === this.lastLandEnabled && title === this.landButton.title`)
   reads back the written title, so repeated identical calls write nothing
   and any change of either field writes once — the comment above it is
   accurate. No finding; checked because the call sits in the 60 Hz
   refresh path.

## Gates (run on the tree at review)

- `npm run typecheck` — PASS.
- `npx vitest run` — 81 files, 1586 tests PASS (includes the hygiene ratchets
  and the new help-line pin).
- `npm run e2e:fast` — 35/35 PASS (author run, same tree; the six mobile
  tests include the three new ones).
- `npm run conformance` (fast) — fails=0; warnings: R10 (this artifact is its
  resolution once pushed) and R11 (two unmerged change/* branches — PR #74's
  warp dispatch was in flight when this was assigned; recorded in
  docs/feedback-log.md, the branches touch disjoint areas).
- Visual read: 844×390 and 390×844 with touch controls forced — one-row bar
  (38 px, was 83 px at 844×390), action row clear of the minimap and the
  corner HUD, Fire alone bottom-right; console clean on load and on thrust/
  land/help interaction.

## What this review does NOT prove

It is not independent (finding 1). It does not run the full e2e suite (the
merge gate's bare `npx playwright test` still rides the merge), does not run
the mutation gate, and does not flip the spec status. Lane C stands: no
auto-merge; the owner reads the spec diff (specs/0032-mobile-flight-controls.md)
and the DESIGN.md §10 row before merging.