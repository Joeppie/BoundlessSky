# SPEC-0001 — The start flow (Milestone 1)

Status: accepted retroactively. The code exists and is verified; the spec
is written after the fact. That is deliberate: writing the spec for
committed behavior is a calibration exercise. If the spec and the code
disagree, the disagreement is a finding, recorded in `shaping-log.md`,
not silently fixed in either direction.

Parity rows: `docs/PARITY.md` — "Start flow", "Planet menu", "Quest line
(intro missions)".

Reference: `source/StartConditionsPanel.cpp` (picker, conversation end),
`source/PlanetPanel.cpp` (Step), `source/PlayerInfo.cpp` (New),
`data/starts.txt` (the scenario oracle), `data/human/intro missions.txt`
(the quest line).

## Requirements

- REQ-0001.1 WHEN the app boots to a new pilot, THE SYSTEM SHALL list the
  start scenarios from `data/starts.txt` with name and description.
- REQ-0001.2 WHEN the scenario picker renders, THE SYSTEM SHALL preselect
  nothing; hover is visual only. (Deliberate deviation, DESIGN.md §10:
  the reference preselects the first scenario,
  StartConditionsPanel.cpp:97; the owner required the explicit pick on
  2026-12-06.)
- REQ-0001.3 WHEN a scenario is picked and confirmed, THE SYSTEM SHALL run
  its start conversation (scene, text) and then the name prompt.
- REQ-0001.4 WHEN the conversation ends, THE SYSTEM SHALL open the planet
  menu following StartConditionsPanel::OnConversationEnd: landscape image,
  description with live conditions, Shipyard / Outfitter / Player Info /
  Depart.
- REQ-0001.5 A pilot with no ships SHALL have the shipyard open over the
  planet menu at game start; buying from the planet's own stock is silent.
- REQ-0001.6 WHEN the pilot owns a ship, THE SYSTEM SHALL offer the
  "Intro [0]" conversation once from the planet menu; accept and decline
  both return to the planet menu. No quest splashes: the reference opens
  no screen of its own at those points.
- REQ-0001.7 THE SYSTEM SHALL offer the whole starter line from conditions
  only, nothing hardcoded: Intro [0] → tier by fleet (Transport /
  Freighter / Interceptor) → [1] → [2] → [3] → finale. Completions pay,
  log and run their conversations; deadlines fail on expiry.

## Scenarios

- Scenario: boot to picker (REQ-0001.1; test `e2e/new-pilot-flow.spec.ts`)
  GIVEN the app loads
  WHEN the main menu resolves
  THEN the picker lists the `starts.txt` scenarios

- Scenario: no preselection (REQ-0001.2; test `e2e/buttons.spec.ts`)
  GIVEN the picker is open
  WHEN it renders
  THEN no scenario is selected until a click or arrow pick

- Scenario: conversation and naming (REQ-0001.3; test
  `e2e/new-pilot-flow.spec.ts`)
  GIVEN a picked scenario
  WHEN it is confirmed
  THEN the conversation runs, then the name prompt, then the planet menu

- Scenario: shipyard over planet menu (REQ-0001.4, REQ-0001.5; test
  `e2e/planet-screens.spec.ts`)
  GIVEN a pilot with no ships
  WHEN the planet menu opens
  THEN the shipyard is open over it and a buy from the planet's stock is
  silent

- Scenario: intro mission offer (REQ-0001.6; tests
  `e2e/quest-line.spec.ts`, `src/game/MissionLine.test.ts`)
  GIVEN the pilot owns a ship
  WHEN the planet menu opens
  THEN Intro [0] is offered once, and accept and decline both return to
  the planet menu

## Tasks

- [x] implemented and verified (Milestone 1, commits on main; verifier
      column of the parity rows)

## Tests

`e2e/new-pilot-flow.spec.ts`, `e2e/buttons.spec.ts`,
`e2e/planet-screens.spec.ts`, `e2e/quest-line.spec.ts`,
`src/game/MissionLine.test.ts` (headless chain walks of the quest line).

## Deviations

- REQ-0001.2: picker requires an explicit pick; the reference preselects.
  Owner requirement, 2026-12-06, recorded in DESIGN.md §10 and the
  PARITY.md start-flow row.
- Labeled status lines instead of hidden shop buttons where the reference
  hides them: docs/LIMITS.md.