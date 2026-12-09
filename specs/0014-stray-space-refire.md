# SPEC-0014 — A stray Space does not re-press a pointer-activated button

Status: accepted — the owner merged 2026-12-09 (queue-resolution session).
Issue #24 (owner, 2026-12-08) reports the re-fire
("presing space, random things happen") and proposes the pointer-activation
blur as one of two fix options ("Either (or both)"); this change set takes
the first option, the centralised blur, because the second (intercepting
Space in the game views) would touch screens the issue's constraint keeps
out of this fix.
Pin: agentic-stack@14240c0 (docs/STACK.md's recorded pin; templates/spec.md
verified identical to specs/TEMPLATE.md on the stack's current HEAD
6eff31d).

Parity rows: docs/PARITY.md carries no focus/keyboard row — the flight
view's Space behaviour is documented in the DESIGN.md §10 deviation entry
("Space is inert in the flight view … SPEC-0006 closed the Space/R jump
alternates 2026-12-08"). This spec completes that entry's claim:
SPEC-0006's deviations section recorded as residual (a) that a focused
`<button>` in the flight view still re-pressed on Space, scoping the re-fire
fix out to issue #24. This spec closes that residual; the DESIGN.md §10
entry gains the closing note in this change set.

Reference: keys.txt binds no key to Space — SDLK_SPACE (32) appears nowhere
in the file (SPEC-0006's reference section) — so in the reference a stray
Space in the flight view does nothing; Space types into text fields only.
The reference has no analogue of the HTML focused-button re-fire: its panels
draw buttons, they are not focusable DOM elements. The port's deviation:
the HUD's controls are real `<button>` elements, browsers keep DOM focus on
a button after a pointer click (no `.blur()` call existed anywhere in
`src/`), and no screen consumes Space outside the conversation/dialog
screens — FlightScreen.handleKey returns false for `' '` per SPEC-0006,
MapScreen.handleKey likewise — so the browser's native activation re-fired
the focused button on Space keyup. Issue #24's evidence: click the + zoom
button once → the readout steps 100% → 140%; one stray Space → 200% (the
button pressed again). The leak covers every button no handler consumes
Space for: the flight view's commands and zoom, the star map's Done/zoom,
the touch controls, the fullscreen chrome.

## Requirements

- REQ-0014.1 WHEN a `<button>`'s activation completes from a pointer (a
  press that begins and ends on the button, followed by its click) THE
  SYSTEM SHALL remove focus from that button, so no later stray key press
  finds it focused.
- REQ-0014.2 WHEN a button's activation comes from the keyboard (no pointer
  press preceded it on that button) THE SYSTEM SHALL keep focus on the
  button — Tab-to-a-button, Space/Enter-to-fire is unchanged native
  keyboard behaviour.
- REQ-0014.3 WHEN Space is pressed outside a text input after the last
  activated button was pointer-activated THE SYSTEM SHALL activate no
  button — the flight view, the star map, the touch controls and the
  fullscreen chrome see a stray Space as inert, matching the reference's
  unbound SDLK_SPACE.
- REQ-0014.4 WHEN Space is pressed while a conversation / dialog screen is
  active THE SYSTEM SHALL advance the conversation as before (choice
  confirm, done finish) — the screens that consume Space are unchanged.
- REQ-0014.5 WHEN Space is pressed while a text input has focus THE SYSTEM
  SHALL insert the space character into the input — typing is unchanged.

## Scenarios

- Scenario: the zoom readout after a pointer click (REQ-0014.1, REQ-0014.3;
  test e2e `stray-space.spec.ts` — "a pointer-clicked flight-view button
  does not re-press on stray Space")
  GIVEN the flight view, the ship stopped, the zoom readout at the default
  100% (zoom index 4 of the reference's ladder, Preferences.cpp)
  WHEN the + zoom button is clicked once — the button fires, the readout
  steps to 140% — and Space is then pressed
  THEN the button does not fire a second time: the readout stays 140%, the
  status stays 'stopped', no engage message posts and the star map stays
  closed. Before the fix the stray Space re-pressed the focused button and
  the readout stepped to 200% (issue #24's evidence). The test also asserts
  the button no longer holds `document.activeElement` after the click.
- Scenario: pointer activation blurs the focused button (REQ-0014.1; test
  `src/ui/PointerBlur.test.ts` — "blurs the button a pointer press
  activated", and the child-target case: the fullscreen button's SVG inner
  target resolves to its button)
  GIVEN a button holds focus
  WHEN a pointer press begins and ends on it (or on a child inside it) and
  its click fires
  THEN the module blurs the button.
- Scenario: keyboard activation keeps focus (REQ-0014.2; test
  `src/ui/PointerBlur.test.ts` — "keeps focus for a keyboard activation"
  and "keeps focus when a keypress invalidates a stale pointer mark")
  GIVEN a button holds focus and no pointer press preceded its click (or a
  keypress invalidated a pending press)
  WHEN its click fires
  THEN the module does not blur it.
- Scenario: a drag-away press never blurs (REQ-0014.2; test
  `src/ui/PointerBlur.test.ts` — "does not blur a press that dragged away")
  GIVEN a pointer press that began on a button
  WHEN the press ends elsewhere and a click arrives on the button
  THEN the module does not blur it — the press never activated it.
- Scenario: conversation and typing keep Space (REQ-0014.4, REQ-0014.5;
  test e2e `stray-space.spec.ts` — "Space still advances conversation and
  text inputs still receive it")
  GIVEN the name prompt's text input
  WHEN Space is typed into it
  THEN the input receives the space character; and GIVEN the intro
  conversation's choices, and then its done panel
  WHEN Space is pressed
  THEN the choice is picked and the conversation finishes — the screens
  that consume Space behave as before.

## Tasks

- [ ] src/ui/PointerBlur.ts: the central pointer-activation blur — one
  document-level listener set, capture phase (the trading and save-slot
  screens stop click propagation on their buttons); registered once from
  src/main.ts, which every in-flight branch leaves untouched. No screen
  module is touched. (REQ-0014.1, REQ-0014.2, REQ-0014.3)
- [ ] src/ui/PointerBlur.test.ts: the tracker's decision table, driven
  headless — the vitest environment has no DOM (the split FlightScreen.ts /
  FlightScreen.test.ts states), so the module's environment is injected.
  (REQ-0014.1, REQ-0014.2)
- [ ] e2e `stray-space.spec.ts`: the acceptance e2e — the issue's
  zoom-readout pattern, plus the conversation/typing halves.
  (REQ-0014.1, REQ-0014.3, REQ-0014.4, REQ-0014.5)
- [ ] DESIGN.md §10: the Space-inert entry gains the closing note (the
  pointer-activated button no longer holds focus, SPEC-0014).

## Tests

src/ui/PointerBlur.test.ts (REQ-0014.1, REQ-0014.2 — the blur tracker's
decision table, headless via the injected environment). e2e
`stray-space.spec.ts` (REQ-0014.1, REQ-0014.3 — the flight-view zoom
readout; REQ-0014.4, REQ-0014.5 — conversation advance and text-input
typing). REQ-0014.3's map / touch / fullscreen coverage is structural:
the one listener set sits at document level and blurs every button whose
activation came from a pointer; the e2e pins the flight-view pattern the
issue's evidence names.

## Deviations

none new — this closes residual (a) of SPEC-0006's deviations section (a
focused `<button>` in the flight view still re-pressed on Space): a
pointer-activated button no longer holds focus, so a stray Space finds
nothing to re-press and the reference's observable behaviour returns (a
stray Space does nothing). Keyboard activation keeps focus, so the native
keyboard button behaviour the reference has no analogue for stays available
to keyboard users. The screens' key handling is untouched — the fix is one
listener set in src/ui/PointerBlur.ts, registered once from src/main.ts.