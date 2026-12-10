# SPEC-0031 — Warp in/out on every ship: the stretch, the chromatic shift and the arrival flash

Status: proposed — issue #73 (author Joeppie/OWNER) asked that "ships when
they warp out or in should have the stretch effect and the chromatic shift
from start trek TNG/DS9". The owner's direction (card answer recorded in the
timer's run notebook, 2026-12-10 ~21:52Z, which authorized this dispatch)
settled SPEC-0010's open questions: ALL ships get the effect (not only the
flagship — the NPC-ship question), the starfield streaking is part of the
effect and already exists (integrate, do not duplicate), the TNG-style
one-shot arrival flash is modeled (SPEC-0010 and docs/LIMITS.md record it as
not modeled), there is no pop-ring, and a shader-based implementation is
permissive ("shader effect or something"). The status flips at review per the
template. Pin: agentic-stack@6eff31d (templates/spec.md verified identical to
specs/TEMPLATE.md at that commit).

Parity rows: docs/PARITY.md "Warp visuals + sound" (the row SPEC-0010 and
SPEC-0026 already deviate on — the reference has no ship-sprite warp effect
on jump entry or exit and its arrival flash sits behind a default-off
preference). Each REQ below traces to the DESIGN.md §10 deviation entry this
change extends, not to a parity row. Context row: docs/PARITY.md "Renderer"
(the SVG flight view itself is a recorded deviation).

Reference: the reference's hyperspace presentation is the starfield's motion
blur (Engine.cpp:1165-1176, shader/StarField.cpp:186-231 — already ported as
the streak layer, FlightScreen.ts `updateWarpStreaks`, driven by
`hyperspacePct`), the hyperspace percentage (GetHyperspacePercentage,
Ship.cpp:3033-3036 returns `hyperspaceCount`; Engine.cpp:1668 divides by 100),
and an optional one-shot white arrival flash behind a preference that defaults
off (Engine.cpp:1838 `doFlash = Preferences::Has("Show hyperspace flash")`,
set to .4 and decaying `flash * .99 - .002` per frame at Engine.cpp:627-633,
drawn as a full-screen fill at Engine.cpp:1250-1251; the preference is
data/_ui/tooltips.txt:1542). The reference never transforms the ship sprite on
jump entry or exit (issue #5 / SPEC-0010). The traffic ships' own hyperspace
is the reference's DoHyperspaceLogic: the jump-out entry arm (Ship.cpp:
5255-5262 — the counter ramps 1→HYPERSPACE_ENTRY_STEPS while the ship
accelerates away along its facing) and the exit deceleration arm
(Ship.cpp:5356-5385 — the counter counts down while the velocity decelerates
to the exit velocity); this port runs both for traffic ships
(Traffic.ts `stepHyperspaceEntry` / `stepHyperspaceExit`, SPEC-0011). What the
reference supplies and this change reuses is the hyperspace percentage and the
streak layer; what it does not supply is any sprite distortion or chromatic
shift — those are the owner's Star-Trek ask, beyond the reference by request.

Where the effect lives (this change settles SPEC-0010's open layer question):
the SVG layer. The stretch rides the ship group's per-frame transform (the
group's local −y is the heading — `facingUnit(0) = (0, −1)`, so a stretch
along travel is a scale along the group's local y after the heading rotate,
exactly as SPEC-0010 built for the flagship). The chromatic shift rides an
SVG filter on the ship's sprite: the WebGL effects layer
(src/render/EffectsLayer.ts) draws its own quads and cannot transform an SVG
sprite (SPEC-0010's recorded constraint), so the sprite-bound effects stay on
the SVG layer. The filter splits the sprite's colour channels and offsets them
along the heading (the group's rotate carries the offset direction), which is
the Star-Trek fringing. The owner is permissive on a shader implementation;
the SVG filter is this change's choice, and a shader pass that drew the sprite
as a texture three times (one per channel) is the flagged alternative. The
arrival flash rides a one-shot SVG element at the ship, like the other warp
visuals (the streaks, the interlude rings).

## Requirements

Each requirement is one sentence, EARS-style, with its own ID. Tasks,
scenarios, tests and commits cite these IDs. IDs are never reused.

- REQ-0031.1 WHEN any ship — the flagship or a traffic ship — is in a
  hyperspace phase (the flagship's entry, interlude or exit phase; a traffic
  ship's jump-out ramp or its exit deceleration), THE SYSTEM SHALL draw that
  ship's sprite stretched along its direction of travel — scaled along the
  heading with a slight squeeze across and a slight shear — the magnitudes
  ramping with the ship's warp percentage: identity at the phase's edges
  (percentage 0), peak at full warp (percentage 1). (This extends SPEC-0010's
  flagship-only stretch, REQ-0010.1, to every ship — the owner's answer to
  SPEC-0010's open NPC-ship question.)
- REQ-0031.2 WHILE a ship is in a hyperspace phase, THE SYSTEM SHALL draw a
  chromatic shift on its sprite — the colour channels split and offset along
  the direction of travel, the Star-Trek fringing — over the stretch, the
  split's offset a named constant.
- REQ-0031.3 WHILE a ship is in a hyperspace phase, THE SYSTEM SHALL fade the
  ship slightly and draw a glow around it, both driven by the same warp
  percentage that drives the streaks. (This extends SPEC-0010's flagship-only
  fade and glow, REQ-0010.2, to every ship.)
- REQ-0031.4 A traffic ship's warp percentage SHALL be its hyperspace count
  over `HYPERSPACE_ENTRY_STEPS`, counting up through the jump-out ramp
  (`hyperspaceCount` 1→100) and down through the exit deceleration
  (`hyperspaceCount` 100→0); WHEN a traffic ship's hyperspace phase ends (the
  count clears) THE SYSTEM SHALL restore its sprite — the transform back to
  translate + rotate, the opacity off, the chromatic shift and the glow gone.
- REQ-0031.5 THE SYSTEM SHALL keep the existing starfield streak layer
  (FlightScreen.ts `updateWarpStreaks`, the reference's motion blur) as the
  streak component of the warp effect — the streaks ride the flagship's
  hyperspace percentage — and SHALL add no second streak system and no new
  streak DOM per frame (the owner: the streaking is part of the effect and
  already exists; integrate, do not duplicate).
- REQ-0031.6 WHEN the flagship arrives — the arrival view opens in the exit
  phase, the moment it drops out of warp, the reference's system-entry flash
  timing (Engine.cpp:1838) — THE SYSTEM SHALL draw a one-shot TNG-style
  arrival flash: a brief bright flash at the ship, fired once per arrival, and
  not an expanding ring (no pop-ring — the owner). This models the arrival
  flash SPEC-0010 and docs/LIMITS.md record as not modeled.
- REQ-0031.7 WHILE the effect runs on any ship, THE SYSTEM SHALL add no
  per-frame work beyond that ship group's existing per-frame transform write,
  one opacity write and the class toggles at the phase boundaries — no new DOM
  per frame, no per-frame layout (transform- and filter-only, inside the frame
  budget).

## Scenarios

Each scenario is GIVEN-WHEN-THEN, cites a requirement ID and the test that
executes it.

- Scenario: the traffic warp percentage ramps and releases (REQ-0031.1,
  REQ-0031.4; test src/ui/FlightScreen.test.ts — the traffic warp percentage
  and the shared distortion terms)
  GIVEN a traffic ship's hyperspace count at any value 0..100
  WHEN its warp percentage and distortion terms are read
  THEN the percentage is count/100 clamped to [0, 1] (up the jump-out ramp,
  down the exit deceleration), the distortion is identity at 0 and the peak
  constants at 1, and the same `warpStretch` magnitudes the flagship's read
  drive the traffic ship's stretch.
- Scenario: every ship's warp distortion runs and releases (REQ-0031.1,
  REQ-0031.2, REQ-0031.3; test e2e/flight.spec.ts — the existing jump test
  extended: the flagship group carries the shear, the two-argument scale, the
  sub-1 opacity and the warp class during the jump, the sprite image carries
  the chromatic filter, and all are released after the exit)
  GIVEN the jump autopilot engages and the ship enters hyperspace
  WHEN a hyperspace frame draws
  THEN the ship group carries the warp shear and scale terms, an opacity below
  1 and the warp class (the glow on the group, the chromatic filter on its
  sprite image); WHEN the arrival view's exit deceleration completes THEN the
  transform is back to translate + rotate, the opacity is off, the warp class
  is gone and with it the glow and the chromatic filter.
- Scenario: the chromatic shift rides the warp, its offset pinned (REQ-0031.2;
  test src/ui/FlightScreen.test.ts — WARP_CHROMA_OFFSET is the named constant
  the filter reads; test e2e/flight.spec.ts — the jump test's chromatic flag:
  the sprite image carries a filter while the warp class is on)
  GIVEN a ship in a hyperspace phase
  WHEN its sprite draws
  THEN the #warp-chromatic filter splits its colour channels and offsets them
  along the heading (the WARP_CHROMA_OFFSET constant, carried to the direction
  of travel by the group's rotate), and the filter is gone when the warp class
  comes off at the phase end.
- Scenario: the arrival flash fires once, as a flash (REQ-0031.6; test
  e2e/flight.spec.ts — the flash element is present at the Menkent arrival and
  gone within its one-shot lifetime; the trigger is the arrival handover — the
  view's scene callback fires showArrivalFlash once when this.arrival is set)
  GIVEN the flagship arrives (the arrival view opens in the exit phase)
  WHEN the arrival frame draws
  THEN a one-shot bright flash element is drawn at the ship and relaxes away
  within its lifetime, and no expanding ring is drawn for it (no pop-ring).
- Scenario: the streaks are not duplicated (REQ-0031.5; structural — the diff
  adds no streak code: the streak layer (buildWarpStreaks / updateWarpStreaks)
  is unchanged, and the warp effect reads the existing layer the flagship's
  hyperspace percentage drives)
  GIVEN the warp effect runs
  THEN the only streaks on screen are the existing `updateWarpStreaks` layer
  the flagship's hyperspace percentage drives.

## Tasks

- [x] The spec (this file). (REQ-0031.1–.7)
- [x] The traffic warp percentage + the shared distortion terms: a pure
  helper the traffic transform reads (count/100 clamped, `trafficWarpPct`),
  reusing `warpStretch` and a shared `warpTransformSuffix` the flagship's
  transform reads too. (REQ-0031.1, REQ-0031.4)
- [x] The chromatic-shift SVG filter (the channel split + the heading offset)
  in the view's defs (`buildWarpDefs`), applied to a ship's sprite by the
  existing warp class's CSS (`.flight-ship--warp image`) during its warp
  phase. (REQ-0031.2)
- [x] The stretch, fade and glow extended to the traffic ship groups
  (`updateTrafficTransforms`): the warp terms on the group's transform, the
  opacity and the warp class (the glow + the chromatic filter), change-detected
  and released at the phase end. (REQ-0031.1, REQ-0031.3, REQ-0031.4)
- [x] The flagship's chromatic shift: it rides the same warp class via the CSS
  (no separate class — the `.flight-ship--warp image` filter applies to the
  flagship's sprite beside its glow). (REQ-0031.2)
- [x] The one-shot TNG-style arrival flash (`showArrivalFlash`): fired once
  when the arrival view opens in the exit phase, a flash (not a ring),
  relaxed within its lifetime. (REQ-0031.6)
- [x] The streaks left as they are (no second system, no new per-frame DOM).
  (REQ-0031.5)
- [x] Unit tests: the traffic warp percentage and the shared distortion terms,
  the chromatic-offset constant. (REQ-0031.1, REQ-0031.2, REQ-0031.4)
- [x] e2e: the existing jump test extended for the chromatic shift and the
  arrival flash; the release assertions unchanged. (REQ-0031.1, REQ-0031.2,
  REQ-0031.3, REQ-0031.6)
- [x] Docs: DESIGN.md §10 deviation row extended (every ship, the chromatic
  shift, the arrival flash), docs/PARITY.md "Warp visuals + sound" row, and
  docs/LIMITS.md "Hyperspace sequence" (the arrival flash is now modeled).
  SPEC-0010's open-question note marked answered by this spec.

## Tests

src/ui/FlightScreen.test.ts — the traffic warp percentage (count/100 clamped,
ramping up the jump-out and down the exit), the shared distortion terms (the
warpStretch magnitudes and the warpTransformSuffix format the flagship's and
the traffic ships' transforms both read) and the chromatic-offset constant
(REQ-0031.1, REQ-0031.2, REQ-0031.4). e2e/flight.spec.ts — the existing jump
test extended: the chromatic shift (the sprite image's filter) rides the
distortion window, and the arrival flash is present at the arrival and gone
within its one-shot lifetime (REQ-0031.1, REQ-0031.2, REQ-0031.3,
REQ-0031.6). The traffic ships' hyperspace counter itself (hyperspaceCount up
the ramp / down the deceleration) is SPEC-0011's (src/game/Traffic.test.ts,
already tested); this spec re-reads it through trafficWarpPct. The streak
layer's unchanged drive (REQ-0031.5) is structural — the diff adds no streak
code. docs/PERF.md (the frame budget, REQ-0031.7 — the harness measures the
steady state and cannot see the hyperspace phases; the per-frame cost while a
phase runs is structural and recorded in the task list).

## Deviations

- The sprite distortion on every ship (REQ-0031.1, REQ-0031.3): beyond the
  reference — the reference never transforms the ship sprite on jump entry or
  exit. SPEC-0010 built this for the flagship (issue #5); this change extends
  it to every ship (the owner's answer to SPEC-0010's open NPC-ship question:
  "ALL ships get the effect, not only the flagship"). Who confirmed: the owner,
  2026-12-10 (the card answer in the timer's run notebook). When: at review
  (lane C: FlightScreen.ts matches the critical-path flight pattern).
- The chromatic shift (REQ-0031.2): beyond the reference — the reference has no
  sprite chromatic effect; its hyperspace presentation is the starfield
  streaks, the jump-drive sparks and the optional arrival flash. The owner
  asked for the Star-Trek stretch + chromatic shift (issue #73). The technique
  is settled by the owner's 2026-12-10 follow-up — "use a relatively
  cheap/inexpensive but modern technique to render ... you have artistic
  freedom ... just make it happen": this change draws the shift as an SVG
  filter on the sprite (one shared `#warp-chromatic` def the warp class
  references, a static filter on a small sprite — cheap; a current web
  standard, GPU-composited — modern), because the effects layer cannot
  transform an SVG sprite (SPEC-0010's recorded constraint). The shader-pass
  alternative (drawing the sprite as a texture per channel on the WebGL
  effects layer) was the owner's earlier "shader effect or something" permission
  but is the heavier route; the SVG filter is the cheap/modern choice the
  follow-up points at. Decided under that green light; the owner can still
  redirect at review. When: at review.
- The arrival flash (REQ-0031.6): the reference's one-shot white arrival flash
  sits behind the "Show hyperspace flash" preference, which defaults off
  (Engine.cpp:1838), and is drawn as a full-screen fill (Engine.cpp:1250-1251)
  — SPEC-0010 and docs/LIMITS.md record it as not modeled. This change models
  it per the owner ("model the TNG-style one-shot arrival flash"), as a
  brief bright flash at the ship and not an expanding ring ("no pop-ring").
  The shape and scope are decided under the owner's 2026-12-10 artistic
  freedom: a ship-localised radial bloom (the TNG idiom — the ship flares as
  it drops out of warp) rather than the reference's full-screen fill, always
  on (no preference gate — the owner asked for it modeled, not hidden), and
  for the flagship only — the dramatic "you are arriving" moment; traffic
  arrivals keep their existing location cues (the warp-in ring, ping and
  sound) and gain the stretch/chromatic sprite treatment, so a fleet
  entering together does not stack a bloom per hull. "No pop-ring" is read as
  the new flash being a flash and not a ring; the existing traffic ring is
  left as it was (removing prior owner-approved behaviour on an ambiguous
  word is the owner's call, flagged not assumed). Decided under the green
  light; the owner can still redirect at review. When: at review.
- The streaks (REQ-0031.5): not a deviation — the owner's note that the
  starfield streaking is part of the effect and already exists (integrate, do
  not duplicate). The existing `updateWarpStreaks` layer is the streak
  component; this change adds no second streak system. Recorded so the
  integration is explicit.
- The frame budget (REQ-0031.7): as in SPEC-0010, the swarm harness measures
  the steady state and the effect only runs during the hyperspace phases. What
  it adds per frame while a phase runs, per ship, is the transform string the
  group already writes, one opacity write and the class toggles at the phase
  boundaries; the chromatic filter is static (no per-frame attribute writes).
  A phase-window number needs a journey the harness does not have yet.