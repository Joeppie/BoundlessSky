# SPEC-0007 — The flight help explains the no-course jump fallback

Status: proposed — the owner's 2026-12-08 instruction (address the
highest-priority open issue in a PR; meaningful decisions stay with the
owner) authorizes this change set: issue #9's proposed-fix item 2,
"document the rule in help text". It changes no behavior — the rule it
documents is the reference's and is confirmed. Item 1 of the issue
(the engage announcement's durable visibility, and the message-log
surface) is a product decision and stays with the owner, recorded on
the issue. The status flips at merge per the template.
Pin: agentic-stack@14240c0 (docs/STACK.md's recorded pin;
templates/spec.md verified identical to specs/TEMPLATE.md on the
stack's current HEAD 6eff31d).

Parity rows: docs/PARITY.md "Flight movement + commands" (`AI.cpp`
autopilot) is the row the documented rule traces to. The rule itself
changes no parity state: the facing-nearest fallback is the
reference's behavior and is confirmed in the DESIGN.md §10 entry ("the
star map (`m`) plots the travel plan ... and J with no course takes
the facing-nearest neighbor" — "Confirmed — recorded in
docs/LIMITS.md"). This change set records the rule in docs/LIMITS.md's
Jumping entry as well, so the confirmation chain resolves at every
link (review round 1, finding 1 — the chain's last link was missing:
the entry described the no-course path as opening the destination
picker). The help panel is this build's UI; no parity row covers it
and none changes state.

Reference: `source/AI.cpp` :4889-4911 — the JUMP command with no travel
plan picks, among the system's seen link neighbors, the one whose
direction from the current system best matches the ship's facing
(`Facing().Unit().Dot(direction.Unit())`, max wins), and :4920-4936
posts "Engaging autopilot to jump to the X system." `keys.txt:14` —
the jump is bound to 'j'. The reference posts the engage line to its
message log, which stays available; the port's line fades after 4 s
(`FlightScreen.ts` `setStatusMessage`) — that durability gap is the
issue's item 1, an owner decision, not this spec. Port:
`src/ui/FlightScreen.ts` — `engageJump`, `engageFacingNearestOrMap`,
`nearestFacingNeighborName` (the faithful rule), and the help panel's
groups (`buildHud`).

## Requirements

- REQ-0007.1 WHEN the flight help panel is opened THE SYSTEM SHALL
  state, in the key group that carries the jump, that with no course
  plotted the jump picks the neighbor the ship points at, and that
  plotting a course on the star map chooses the destination
  deliberately.

## Scenarios

- Scenario: the fallback is explained (REQ-0007.1; test
  `src/ui/FlightScreen.test.ts` — "the help panel states the
  no-course jump rule")
  GIVEN the flight help panel's groups
  WHEN the 'space' group's line is read
  THEN it explains the no-course jump: the jump picks the neighbor the
  ship points at, and plotting a course on the map chooses
  deliberately. Issue #9: the choice read as random because nothing
  told the player the rule.

## Tasks

- [x] FlightScreen.ts: the help panel's groups become an exported
  constant (`FLIGHT_HELP_GROUPS`) the unit test pins; the 'space'
  line states the no-course rule (REQ-0007.1).
- [x] FlightScreen.test.ts: the line test (REQ-0007.1).
- [x] FlightScreen.test.ts: the mutation fix seed — every group is
  named and carries a non-empty line (REQ-0007.1).
- [x] docs/LIMITS.md's Jumping entry: record the no-course
  facing-nearest rule (review round 1, finding 1) — the record
  DESIGN.md §10's "Confirmed — recorded in docs/LIMITS.md" points at.

## Tests

`src/ui/FlightScreen.test.ts` — the 'space' group line pins the
explanation (REQ-0007.1); the structure test is the mutation fix
seed for the block's other groups (the 12 survivors: an emptied
entry, name or line each — recorded in docs/feedback-log.md). The
assertions avoid the key wording ("J or Space jump" on main; PR #12
narrows it to "J jumps") so the tests survive either merge order. No
e2e change: the help panel already renders and the change set
touches no journey's behavior.

## Deviations

none new — the help panel is this build's UI; the rule it documents is
the reference's (AI.cpp:4889-4911) and is confirmed in DESIGN.md §10.