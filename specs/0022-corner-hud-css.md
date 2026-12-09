# SPEC-0022 — The corner HUD renders: fixed top-right, out of flow (issue #50)

Status: proposed
Pin: agentic-stack@14240c0 (docs/STACK.md's recorded pin; specs/TEMPLATE.md
verified identical to the stack's templates/spec.md at that pin, 2026-12-09).

Parity rows: docs/PARITY.md has no row for the "hud" interface's player-status
block (the register runs to the Renderer row); this spec is the record of the
HUD's target placement, and a register row is deferred to the next register
edit (SPEC-0021's precedent — the spec file carries the record until the
registers are free). Each REQ below traces to the reference lines cited under
Reference, or to a deviation entry.

Reference: `data/_ui/interfaces.txt` — the "hud" interface (:1198), anchored
`top right` (:1200): the `ui/status` backdrop sprite (:1202-1204), the
location string right-aligned, width 140, truncate back (:1206-1211), the date
(:1212-1215) and credits (:1216-1219) right-aligned at the corner, the player
sprite 70×70 at center -75 155 (:1226-1228), the shields ring 120×120
(:1230-1233) and hull ring 110×110 (:1235-1238) around it; the ring colors
`color "shields" .43 .55 .85 .8` and `color "hull" .70 .62 .43 .75`
(:60-61). Draw order: `hud->Draw(info)` runs inside `Engine::Draw`
(`source/Engine.cpp`:1319, within :1161), which `MainPanel::Draw` calls
(`source/MainPanel.cpp`:152); `Panel::DoDraw` draws children after the parent
(`source/Panel.cpp`:569-574), so panels stacked over MainPanel — the map, the
dialogs — cover the hud. The info the hud draws is populated at
`Engine.cpp`:718-777 (location, date, credits, the integrity bars). The
fuel/energy/heat bars (:1245-1262) are Milestone 3+ and stay out
(src/ui/CornerHud.ts's honesty note; docs/LIMITS.md:744).

## Requirements

- REQ-0022.1 WHEN the corner HUD is visible (the player loaded) THE SYSTEM
  SHALL render it pinned to the top-right corner of the viewport and out of
  the document flow (position: fixed), so it never contributes to the body's
  scrollable range — the issue #50 drag chain (unstyled in-flow div below
  #app → scroll-into-view drags body → the flight view measures at the
  dragged offset) dies with the flow membership.
- REQ-0022.2 WHEN the HUD renders its status block THE SYSTEM SHALL follow
  the reference's corner stack (interfaces.txt:1206-1238): the system name,
  date and credits right-aligned top-to-bottom, the system line width-capped
  and truncated at the back as the reference caps location (width 140,
  truncate back, :1210-1211), and the flagship glyph inside the shield/hull
  rings below the lines, at a fixed size.
- REQ-0022.3 THE SYSTEM SHALL layer the HUD above the app screens (#app,
  z-index 10) and below the overlays that cover the flight view — parley
  (25), map overlay (30), mission toast (40), scanlines (60), fullscreen
  button (200) and its hint (201): the reference draws the hud with the
  space view and panels stacked over it cover it (Panel.cpp:569-574).
- REQ-0022.4 THE SYSTEM SHALL never let the HUD intercept pointer input
  (pointer-events: none) — the reference's hud is drawn into the canvas and
  takes no clicks; the component is aria-hidden status.
- REQ-0022.5 WHEN touch controls are on (coarse pointer or the forced flag)
  THE SYSTEM SHALL step the HUD below the fullscreen button's corner,
  following the existing corner-reservation pattern (.fs-button keeps the
  corner; the HUD yields — style.css's .flight-header/.map-buttons precedent).
- REQ-0022.6 WHEN the flight header renders on a viewport where the HUD is
  in the corner (fine pointer, touch not forced) THE SYSTEM SHALL reserve
  the HUD's corner with padding-right, so the header's Menu button never
  sits under the HUD — the reservation pattern's direction (the corner
  occupant keeps the corner).

## Scenarios

- Scenario: no body drag with the HUD at full height (REQ-0022.1; test
  e2e/corner-hud.spec.ts)
  GIVEN a pilot who owns a ship — the HUD visible with its glyph, the tallest
  state the element reaches
  WHEN the page's scroll geometry is measured
  THEN body's scrollable range is empty (scrollHeight ≤ clientHeight) and
  .corner-hud's computed position is fixed.

- Scenario: the corner stack renders (REQ-0022.2; test
  e2e/corner-hud.spec.ts; content already asserted by e2e/planet-screens.spec.ts:28-30)
  GIVEN the HUD visible on a desktop viewport
  WHEN its box is measured
  THEN it sits in the top-right corner inside the viewport, the status lines
  are right-aligned, and the glyph box is below them.

- Scenario: the HUD takes no clicks (REQ-0022.4; test e2e/corner-hud.spec.ts)
  GIVEN the HUD visible over a screen
  WHEN the point at the HUD's center is hit-tested
  THEN the element there is not inside .corner-hud, and the HUD's computed
  pointer-events is none.

- Scenario: touch steps the HUD below the fullscreen button (REQ-0022.5;
  test e2e/corner-hud.spec.ts)
  GIVEN a phone viewport with touch controls forced
  WHEN the HUD and the fullscreen button are measured
  THEN the HUD's top edge is at or below the button's bottom edge.

- Scenario: the flight header clears the HUD (REQ-0022.6; test
  e2e/corner-hud.spec.ts)
  GIVEN the flight screen on a desktop viewport with a ship owned
  WHEN the Menu button's and the HUD's boxes are measured
  THEN they do not intersect.

- Scenario: the mobile geometry signature is stable (REQ-0022.1; test
  e2e/mobile.spec.ts:2 "hold-to-fire, the targeting row and the Map button
  answer a thumb")
  GIVEN the phone-viewport flow that bought a ship and flew (the HUD visible
  below the fold pre-fix)
  WHEN the flight header is measured
  THEN header.y is 0 regardless of suite load — the observed -279/-153 drags
  had the in-flow HUD as their cause.

## Tasks

- [x] CSS for .corner-hud and its descendants in src/style.css: fixed
  top-right, out of flow, z-index 20, pointer-events none, the reference's
  corner stack and ring colors, the touch step-down, the flight-header
  reservation (REQ-0022.1-.6)
- [x] e2e/corner-hud.spec.ts pinning the placement, the out-of-flow geometry,
  the click-through, the touch step-down and the header reservation
  (REQ-0022.1-.6)
- [x] Gates: typecheck, vitest, conformance (fast), e2e for the journeys the
  diff touches

## Tests

- e2e/corner-hud.spec.ts (new) — the placement, out-of-flow, click-through,
  touch step-down and flight-header scenarios (REQ-0022.1, .2, .4, .5, .6)
- e2e/mobile.spec.ts (existing, unchanged) — the issue's failure signature:
  header.y === 0 under the phone flow (REQ-0022.1)
- e2e/planet-screens.spec.ts (existing, unchanged) — the HUD's content
  assertions (.corner-hud-system, .corner-hud-credits), which now render

## Deviations

- Root cause (issue #50, instrumented): the classes corner-hud,
  corner-hud-header, corner-hud-glyph, corner-hud-rings and friends never had
  any CSS — `git log -S ".corner-hud" -- src/style.css` is empty — so the
  element Game.ts:194 appends to document.body was an unstyled in-flow div
  below #app; once the player was loaded (refreshHud → setPlayer unhides it,
  Game.ts:2623-2625) it grew body's scrollable range (measured scrollHeight
  1432 vs a 390 client on the phone viewport) and any scroll-into-view —
  Playwright's actionability scroll or the browser's focus scroll — dragged
  body, leaving the flight view measured at the dragged offset. The fix is
  CSS only: the component and its display toggling are unchanged.
- No PARITY.md row exists for the hud interface; the row is deferred (see
  Parity rows above).
- The reference draws a ui/status backdrop sprite (220×450,
  interfaces.txt:1202-1204) behind the corner block; the port does not
  reproduce it — the lines read against the dark space backdrop with a subtle
  dark text-shadow. The reference's lower sprite area covers the
  fuel/energy/heat bars, which stay out (Milestone 3+). Open question for
  the owner (PR): none-chosen-vs-a-port-styled-panel backing.
- The reference's right margin for date/credits is 20px (from -20); the port
  pins the corner at the fullscreen button's convention (safe-area insets +
  0.55rem) so the HUD and the button it steps below share one corner rhythm.
- The reference centers the glyph 75px from the right edge (center -75 155,
  :1227); the port right-aligns the glyph box with the status stack as one
  column.
- Ring geometry stays the component's (viewBox 84, r 38/31 — src/ui/CornerHud.ts,
  unchanged since 9ffabdc); the CSS sizes the box (5.25rem) rather than the
  reference's 120/110 ring dimensions. Ring colors follow the reference
  (interfaces.txt:60-61: shields rgb(110,140,217) @ .8, hull rgb(179,158,110)
  @ .75 — the component comment's "cyan" reading of shields is the reference's
  blue). Ring stroke-width is 2.5 where the reference's rings carry size 1.5
  at a 120-unit dimension: the port's box is smaller, the stroke tuned to
  read at it.
- The HUD shows on every screen once the player is loaded (9ffabdc's
  decision, the component's comment: menu, planet menu, shipyard, map/flight);
  the reference draws the hud interface only in the space layer (MainPanel).
  This spec renders the existing policy faithfully; it does not revisit when
  the HUD shows. On phone viewports the panels span nearly the full width, so
  the HUD overlays the panel's top-right content there (checked 2026-12-09 in
  a real browser: the shipyard's card list under the stepped-down HUD);
  pointer-events none keeps the content underneath clickable. Open question
  for the owner (PR): keep the all-screens policy or narrow it to flight.
- The touch step-down offset is the fullscreen hint's 3.2rem (the button
  ends at 0.55 + 2.4 = 2.95rem); the hint (transient, z-index 201, shown only
  when fullscreen is unsupported, FullscreenButton.ts:53-65) overlaps the
  HUD's first line while visible and draws over it.
- The flight-header reservation (REQ-0022.6) exists because the reference has
  no flight header — it is port chrome, and the reference decides nothing
  about the collision. The reserved width (10rem) bounds the HUD's capped
  width (9rem) plus the corner offset and a gap. Open question for the
  owner (PR): reserve the header corner (chosen — the reservation pattern's
  direction) vs move the Menu button vs let the HUD yield on the flight
  screen.