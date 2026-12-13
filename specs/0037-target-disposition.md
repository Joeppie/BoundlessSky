# SPEC-0037 — The target's disposition reads friendly, neutral or hostile

Status: proposed — the owner's playtest report (2026-12-13, verbatim): "Also
we need to know if a target is neutral friendly or hostile, so we don't end
up fouling relations." The owner played the build with the SPEC-0035 status
cluster (deployed Pages build = 0c94413 = main) and still asked, so the ask
is the explicit disposition label the cluster lacks — its government line
names the government, not the relation. The form is the owner's, confirmed
in the same session: the three words HOSTILE / NEUTRAL / FRIENDLY on the
cluster, coloured with the reference's relation palette. Status flips at
review per the template. Pin: agentic-stack@d384092 (docs/STACK.md's
recorded pin, 2026-12-11).

Parity rows: docs/PARITY.md line 20 (Flight movement + commands — the target
readout's distance and range state, the relation-coloured target ring,
SPEC-0027/SPEC-0035) and line 22 (Politics — the reputation the label reads).
The label is an owner-requested addition beyond the reference's cluster
(Deviations below); the reference carries no disposition word on its target
cluster — the ship's relation reads on the radar dot's colour and the
government string.

Reference: endless-sky v0.11.4 (the pinned submodule):

- The reputation the label reads: Politics.cpp's hostility question
  (Politics::IsEnemy:96-102 — reputation below zero is the enemy), the
  port's Politics.reputation (src/game/Politics.ts:43, seeded per
  government from governments.txt's "player reputation").
- The colours: data/_ui/interfaces.txt:151-157 — the ship-target-outline
  palette the port's target ring already carries (REQ-0027.15; style.css
  .flight-target-ring--friendly/unfriendly/hostile).
- The cluster the label rides: data/_ui/interfaces.txt:1304-1350 (SPEC-0035
  REQ-0035.2) — the name/model/government strings stack below the radar;
  the disposition line joins that stack.

## Requirements

Each requirement is one sentence, EARS-style (WHEN ... THE SYSTEM SHALL ...),
with its own ID. Tasks, scenarios, tests and commits cite these IDs. IDs are
never reused; a withdrawn requirement keeps its ID with a withdrawn note; it
is never deleted.

- REQ-0037.1 WHEN the lock is on a ship THE SYSTEM SHALL show the target's
  disposition — HOSTILE, NEUTRAL or FRIENDLY — as a word on the target
  status cluster (the owner: "we need to know if a target is neutral
  friendly or hostile, so we don't end up fouling relations").
- REQ-0037.2 THE SYSTEM SHALL read the disposition from the player's
  reputation with the ship's government (Politics.reputation): below zero
  hostile, zero neutral, above zero friendly; a mission escort NPC reads
  friendly (it flies for the player); a ship actively targeting the player
  reads hostile whatever the number says (the owner's concern is the
  relation a shot would foul — a ship shooting us is already past it).
- REQ-0037.3 THE SYSTEM SHALL colour the disposition word with the
  reference's relation palette (interfaces.txt:151-157, the palette the
  target ring carries): hostile red, neutral yellow, friendly blue (the
  owner's form call, confirmed 2026-12-13: word + colour).
- REQ-0037.4 WHEN the lock drops, the target dies or leaves THE SYSTEM SHALL
  hide the disposition line with the cluster (SPEC-0035 REQ-0035.2's
  show/hide, extended to the line).

## Scenarios

Each scenario is GIVEN-WHEN-THEN, cites a requirement ID and the test that
executes it. Human review time goes to this section, not the code.

- Scenario: the label reads the reputation ladder (REQ-0037.2; test
  src/ui/FlightScreen.test.ts)
  GIVEN an escort NPC, a ship of a government at reputation -10, 0 and +1,
    and a ship targeting the player
  WHEN the disposition reads
  THEN the escort reads friendly, -10 hostile, 0 neutral, +1 friendly, and
    the targeting ship hostile.
- Scenario: the cluster carries the word and its colour (REQ-0037.1,
  REQ-0037.3, REQ-0037.4; test e2e/target-status.spec.ts)
  GIVEN the lock is on a debug-spawned Pirate (reputation -10)
  WHEN the cluster shows
  THEN the disposition line reads HOSTILE in the hostile red; the line
    hides with the cluster when the lock drops.

## Tasks

- [ ] The pure disposition read (targetDisposition) in FlightScreen.ts
  (REQ-0037.2).
- [ ] The disposition line on the cluster — build, refresh and hide — with
  its palette colours in style.css (REQ-0037.1, REQ-0037.3, REQ-0037.4).
- [ ] Unit and e2e tests (REQ-0037.1-.4).

## Tests

- src/ui/FlightScreen.test.ts — targetDisposition: the escort arm, the
  reputation ladder's three rungs, the targeting-player override
  (REQ-0037.2).
- e2e/target-status.spec.ts — the Pirate lock's HOSTILE line and colour,
  extending the cluster test (REQ-0037.1, REQ-0037.3, REQ-0037.4).

## Deviations

- The reference's target cluster carries no disposition word — its relation
  reads on the radar dot's colour and the government string; the reference's
  radar ladder also collapses a neutral government into its friendly colour
  (shipRadarType's !governmentIsEnemy arm), which is exactly the distinction
  the owner needs and this spec restores via the reputation read. The word,
  the word+colour form and the three-way ladder are the owner's design
  decisions, confirmed 2026-12-13 (this session).