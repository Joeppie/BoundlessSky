# SPEC-NNNN — <title>

Status: proposed | accepted | superseded by SPEC-MMMM
Pin: <agentic-stack commit this spec template was taken from>

Parity row: <the docs/PARITY.md row this implements, or "new behavior —
deviation entry required">

Reference: <endless-sky source files, functions and line numbers the
behavior is taken from; data files where the content is data>

## Requirements

Each requirement is one sentence, EARS-style (WHEN ... THE SYSTEM SHALL ...),
with its own ID. Tasks, scenarios, tests and commits cite these IDs.

- REQ-NNNN.1 WHEN ... THE SYSTEM SHALL ...
- REQ-NNNN.2 ...

## Scenarios

Each scenario is GIVEN-WHEN-THEN, cites a requirement ID and the test that
executes it. Human review time goes to this section, not the code.

- Scenario: <name> (REQ-NNNN.N; test <file>)
  GIVEN <initial context>
  WHEN <event>
  THEN <expected outcome>

## Tasks

- [ ] <task> (REQ-NNNN.N)

## Tests

<unit and e2e files, each citing the REQ IDs it covers>

## Deviations

<none | DESIGN.md §10 entry: what deviates, why, who confirmed, when>