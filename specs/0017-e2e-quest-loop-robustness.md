# SPEC-0017 — The e2e pilot-start quest walk polls the conversation, it does not count it

Status: proposed
Pin: agentic-stack@14240c0 (docs/STACK.md's recorded pin).

Parity rows: docs/PARITY.md's "Conversations" row (the conversation screen's
choice/done surface the helpers walk) and "Start flow" row (the pilot-start
sequence the walk rides in). This spec adds no game behavior: the reference's
conversation advances node by node on input whatever the conversation's
length, and the helpers must survive whatever length the offered quest carries.

Reference: endless-sky/source/ConversationPanel.cpp — a choice node waits for
input and advances on it; the conversation's length is content-dependent.
Port side: src/ui/ConversationScreen.ts — `pickChoice` → `goto` advances
synchronously and the done button is always in the DOM, toggled by `display`
(renderChoices/renderAll; doneButton's `style.display` flips at `this.done`).
Issue #44's diagnosis: the three fixed "click the first choice three times,
then expect [done]" walks in the pilot-start helpers run out of clicks on a
quest whose on-offer conversation has more than three nodes — the
conversation waits for input, `[done]` never shows, the test fails (one
occurrence in ~30 runs of flight.spec.ts's landing test, 2026-12-09, before
any flight). The robust idiom already exists in the suite: mobile.spec.ts's
`buyAndFly` and quest-line.spec.ts / mission-panel.spec.ts's `acceptOffer`
poll — done visible → click it, else first choice, bounded iterations a
backstop.

## Requirements

- REQ-0017.1 WHEN the e2e pilot-start helpers walk the offered quest
  conversation (flight.spec.ts's `startPilotAndBuyShip`, buttons.spec.ts's
  click-through test, key-bindings.spec.ts's `startPilotAndBuyShip`), THE TEST
  SUITE SHALL advance by polling — `[done]` visible → click it and finish;
  else click the first choice — so the walk reaches `[done]` for a quest
  conversation of any length, not only the three-node one a fixed count fits.
- REQ-0017.2 WHEN the walk's bounded iteration count is exhausted without
  `[done]` ever becoming visible, THE TEST SUITE SHALL fail the test with a
  message naming the quest conversation as the cause — not hang to the test
  timeout and not fail a later assertion.

## Scenarios

- Scenario: a quest longer than the old fixed count
  (REQ-0017.1; tests e2e/flight.spec.ts, e2e/buttons.spec.ts,
  e2e/key-bindings.spec.ts)
  GIVEN a pilot who bought a ship and left the shipyard, and an offered quest
  whose on-offer conversation has more than three choice nodes
  WHEN the helper walks the conversation
  THEN it clicks the first choice at every choice node and clicks `[done]`,
  and the flow reaches the planet menu — the walk's length is the
  conversation's length, not a constant.
- Scenario: the bounded backstop (REQ-0017.2; tests the same three specs)
  GIVEN a conversation that never reaches `[done]` (a regression that loops
  the walk)
  WHEN the bounded iteration count is exhausted
  THEN the test fails with "the quest conversation never reached [done]"
  instead of hanging or failing on the planet-menu assertion.

## Tasks

- [x] specs/0017-e2e-quest-loop-robustness.md: this spec (REQ-0017.1-2).
- [x] e2e/flight.spec.ts: `startPilotAndBuyShip`'s quest walk — the fixed
  three-choice loop replaced by the polling walk (REQ-0017.1, REQ-0017.2).
- [x] e2e/buttons.spec.ts: the click-through test's quest walk — the same
  replacement (REQ-0017.1, REQ-0017.2).
- [x] e2e/key-bindings.spec.ts: `startPilotAndBuyShip`'s quest walk — the same
  replacement (REQ-0017.1, REQ-0017.2).

## Tests

e2e/flight.spec.ts (`startPilotAndBuyShip`, REQ-0017.1-2),
e2e/buttons.spec.ts (the click-through test, REQ-0017.1-2) and
e2e/key-bindings.spec.ts (`startPilotAndBuyShip`, REQ-0017.1-2): the polling
walk is exercised by these specs' pilot-start phase only — each run drives
the real conversation screen in a real browser via the Playwright runner
(`npm run e2e`). What these tests do NOT measure: the vitest environment has
no DOM (the repo's headless idiom), so no unit test covers the helpers — they
are exercised only by the e2e runner. The flake itself is probabilistic (one
occurrence in ~30 runs): a green run proves the walk on the quest that pilot
was offered, not on every quest length; the bounded backstop's failure path
(REQ-0017.2) has no dedicated test — it fires only on a regression that loops
the walk. mobile.spec.ts's `buyAndFly` and quest-line.spec.ts /
mission-panel.spec.ts's `acceptOffer` already carry the idiom and are
untouched.

## Deviations

none — test harness, not game behavior. The reference's conversation panel
waits for input at a choice node whatever the conversation's length; the
port's helpers had assumed a fixed length. Who confirmed: the owner, in issue
#44's fix direction (the issue endorses the buyAndFly idiom across the three
helpers; whether the copies are patched in place or extracted into one shared
helper module is left open for the owner — this change set patches the copies
in place). When: 2026-12-09.