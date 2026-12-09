# SPEC-0016 — A conversation's done endpoint fires once per conversation

Status: accepted — the review approve (PR #47 re-review verdict, 2026-12-09) flips it per the template
Pin: agentic-stack@14240c0 (docs/STACK.md's recorded pin).

Parity rows: docs/PARITY.md's "Conversations" row (the node grammar and the
screen) and "Mission lifecycle" row (endpoint mapping, accept/decline/defer).
This spec adds no behavior the reference lacks: it restores a property the
reference has by construction — the done button cannot be activated twice.

Reference: endless-sky/source/ConversationPanel.cpp:167-176 — the ended
conversation draws "[done]" and its click zone calls `Exit()`;
ConversationPanel.cpp:491-495 — `Exit()` pops the panel from the UI at once
(`GetUI().Pop(this)`), so the button is gone the moment it is activated and
a second click cannot reach it. The port's deviation (issue #46): the
conversation screen stays mounted and interactive while the caller's
endpoint handler runs, and for the accept endpoint that handler is async —
Game.ts wires `onDone` to `finishMission`, which awaits `acceptOfferedMission`
(the deadline resolve and the planet-index load) before `showScreen` replaces
the screen. A fast double-click on the done button re-runs the accept: the
mission's timers/NPCs re-instantiate and the log entries duplicate. The
decline (-2/-5) and defer (-3/-6) endpoints are synchronous up to the screen
replacement, so no window opens there; only the accept endpoint is exposed.

## Requirements

- REQ-0016.1 WHEN a conversation's done endpoint is activated — a click on
  the done button, or the keyboard activation that finishes the conversation
  (Enter, d, D or Space via the screen's key handling) — THE SYSTEM SHALL
  report that endpoint to the caller exactly once per conversation; every
  later activation of the same conversation's done state SHALL be ignored.
- REQ-0016.2 WHEN the done endpoint is activated for the first time THE
  SYSTEM SHALL disable the done button before reporting the endpoint, so the
  button can no longer be clicked while the caller's accept runs.
- REQ-0016.3 WHEN the done endpoint has been reported and the caller's
  handling is still pending THE SYSTEM SHALL keep further activations
  suppressed for the lifetime of that conversation screen — the screen is
  replaced when the endpoint handling completes; a new conversation is a new
  screen with its own latch.

## Scenarios

- Scenario: fast double-click on an accepting offer conversation
  (REQ-0016.1, REQ-0016.2, REQ-0016.3; test
  `src/ui/ConversationScreen.test.ts` — "a second done click during a
  pending accept cannot re-run the accept")
  GIVEN an offer conversation whose done endpoint is accept (-1), and the
  caller's endpoint handler async (the deadline resolve and the planet-index
  load run before the screen is replaced)
  WHEN the done button is clicked twice in quick succession while the first
  accept is still pending
  THEN the endpoint is reported exactly once: the mission's timers/NPCs
  instantiate once and the log entries do not duplicate. The button is
  disabled at the first click, and the keyboard activation (Enter / d / D /
  Space) rides the same one-shot guard.

## Tasks

- [ ] specs/0016-conversation-done-race.md: this spec (REQ-0016.1-3).
- [ ] src/ui/ConversationScreen.ts: the one-shot done latch — `finish()`
  claims it before reporting the endpoint and disables the done button; the
  keyboard done path already routes through `finish()` and is covered by the
  same claim (REQ-0016.1, REQ-0016.2, REQ-0016.3).
- [ ] src/ui/ConversationScreen.test.ts: the race regression at the
  class-behavior level plus the wiring pins (REQ-0016.1, REQ-0016.2).

## Tests

`src/ui/ConversationScreen.test.ts` (REQ-0016.1, REQ-0016.2, REQ-0016.3):
the race pinned with an async endpoint handler that stays pending across the
second activation — the endpoint is reported once — and the wiring pinned at
the behavior level: a fake document is injected (PointerBlur.test.ts's
idiom) and the screen's own click listener and `handleKey` drive the real
`finish()`, so the tests observe the claim → disable → report order and the
keyboard done branch riding `finish()` rather than reporting directly. The
wiring was first pinned by reading the source's statement forms; Stryker's
sandbox serves an instrumented copy of the module in mutation scope and the
instrumenter rewrites those forms, which aborts the mutation gate's dry run
(PR #47's review finding 1) — behavior-level pins survive any
instrumentation. What these tests do NOT measure: the vitest environment
has no DOM (the repo's headless idiom — PointerBlur.test.ts's header), so
the real button's disabled rendering and the real double-click timing are
not exercised here; the fix is one latch plus one disable in the screen, and
the owner's eyes / an e2e would pin the rendered behavior.

## Deviations

none new — the reference is immune by construction (ConversationPanel::Exit
pops the panel the moment done is activated, ConversationPanel.cpp:491-495);
the port made the endpoint handler async for the accept path (issue #46's
evidence) and left the button live through the await. This spec restores the
one-report-per-conversation property with a one-shot latch in the screen and
a disabled button on first activation. Who confirmed: the owner, in issue
#46's fix direction (guard the done button against re-click while the accept
runs). When: 2026-12-09.