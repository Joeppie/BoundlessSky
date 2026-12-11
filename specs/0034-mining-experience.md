# SPEC-0034 — The mining experience: instant landing, unmaintained shields, the drill sound and a working mark

Status: proposed — the owner's playtest report (2026-12-11, this session):
"Landing on asteroids should be instantaneous, not a 5 second timer. When
mining my ship should have its shields drop to about 50% slowly, as they
are not maintained. Also, there should be some sound approximating
drilling or extraction of rocks, and some visual indication of mining
happening on the surface of the rock that is easy and simple to implement
and more of a status indicator than anything else." The four asks read as
one direction: the mining loop should feel like work — the ship settles on
the rock at once, the shields sag while the crew drills, the drill is
audible and the rock visibly reads as worked. The status flips at review
per the template. Pin: agentic-stack@d384092 (docs/STACK.md's recorded
pin, 2026-12-11; SPEC-0032 and SPEC-0033 record their pins the same way).

Parity rows: docs/PARITY.md has no row for a boarding lockout, for shield
behavior during mining or for any manual-mining feedback — the asteroid
panel and the mining economy are SPEC-0030's original mechanics (no
reference row), so every REQ below traces to the owner's report or amends
a SPEC-0030 contract, listed under Deviations. REQ-0034.1 withdraws the
lockout sentence of SPEC-0030 REQ-0030.16 (the owner's reversal of his
2026-12-10 instruction); the mined-state sentence of REQ-0030.16 stands.

Reference: endless-sky v0.11.4 (the pinned submodule):

- sounds/drill~.wav — the reference's drill loop; the MCS Extractor
  (coalition weapons.txt:466) and a Gegno outfit (gegno outfits.txt:915)
  carry `sound "drill"`. The "~" file is a loop (Sound.cpp:43); the port's
  Audio.ts already carries the reference's reusable-loop behavior
  (Audio.cpp:93-94, :366-412).
- Ship.cpp:5004-5067 — shield regeneration (the port's regenerateShields,
  Weapons.ts): the reference regenerates regardless of what the ship does;
  REQ-0034.2 gates it off while a mine job runs (original, the owner's).
- SPEC-0030 (specs/0030-asteroid-mining-boarding.md) — the panel, the
  jobs and the mining economy this spec amends.

## Requirements

Each requirement is one sentence, EARS-style (WHEN ... THE SYSTEM SHALL ...),
with its own ID. Tasks, scenarios, tests and commits cite these IDs. IDs
are never reused; a withdrawn requirement keeps its ID with a withdrawn
note; it is never deleted.

- REQ-0034.1 WHEN the asteroid panel opens on a boarded rock THE SYSTEM
  SHALL enable every panel action immediately — the five-second boarding
  lockout (SPEC-0030 REQ-0030.16's lockout sentence, BOARD_LOCKOUT_SECONDS)
  is withdrawn; landing on a rock is instantaneous (the owner: "Landing on
  asteroids should be instantaneous, not a 5 second timer").
- REQ-0034.2 WHILE a mine job runs THE SYSTEM SHALL stop the ship's shield
  regeneration and decay its shields toward a floor of half the maximum at
  a constant rate — MINE_SHIELD_DECAY_SECONDS is the full-to-floor time,
  flagged tuning (the owner: "shields drop to about 50% slowly, as they are
  not maintained"). WHEN the mine job ends — completes, cancels or the
  panel closes — THE SYSTEM SHALL resume regeneration. Shields at or below
  the floor do not decay further; a ship with no shield maximum does not
  decay. The repair job does not decay shields (the owner's "when mining").
- REQ-0034.3 WHILE a mine job runs THE SYSTEM SHALL play the reference's
  drill loop (sounds/drill~.wav) at the rock's world position, re-triggered
  each engine step (the loop keep-alive); WHEN the job stops THE SYSTEM
  SHALL let the loop fast-fade (Audio.ts's keep-alive fade, the reference's
  loop behavior).
- REQ-0034.4 WHILE a mine job runs THE SYSTEM SHALL show a pulsing status
  ring on the boarded rock; the ring hides when no mine job runs (the
  owner: "easy and simple to implement and more of a status indicator than
  anything else").

## Scenarios

Each scenario is GIVEN-WHEN-THEN, cites a requirement ID and the test that
executes it. Human review time goes to this section, not the code.

- Scenario: landing is instantaneous (REQ-0034.1; test
  e2e/key-bindings.spec.ts's boarding leg)
  GIVEN a rock locked inside the board radius
  WHEN the board command opens the panel
  THEN the craft and mine actions are enabled at once and no settling
  countdown posts.
- Scenario: shields sag while mining and hold at the floor (REQ-0034.2;
  test src/game/AsteroidOps.test.ts)
  GIVEN full shields and a running mine job
  WHEN the engine steps
  THEN regeneration does not run and the shields decay toward the half
  maximum floor at the constant rate, stopping there; GIVEN shields at or
  below the floor THEN nothing decays further; GIVEN no shield maximum
  THEN nothing decays.
- Scenario: the drill is the reference's loop (REQ-0034.3; test
  src/audio/Audio.test.ts)
  GIVEN the sound table
  WHEN it is read
  THEN the drill key maps to the reference's "~" file and reads as a loop,
  and the file exists in the pinned tree. The per-step trigger and the
  fade ride the view's step (the module's loop tests pin the mechanism;
  the wiring itself is review-read, not unit-pinned).
- Scenario: the working mark (REQ-0034.4; test e2e/key-bindings.spec.ts's
  boarding leg)
  GIVEN a mine job running on the boarded rock
  WHEN the view draws
  THEN the pulsing ring rides the rock's position; WHEN the job ends THEN
  the ring is gone. The ring's DOM presence is the browser-bound property
  (the tier-law comment rides the test per SPEC-0028); its look needs the
  owner's eyes (the verify-web-work pass, SPEC-0030's pattern).

## Tasks

- [ ] Withdraw the lockout sentence of SPEC-0030 REQ-0030.16; record the
      DESIGN.md §10 deviation row (REQ-0034.1-.4)
- [ ] AsteroidOps — remove BOARD_LOCKOUT_SECONDS; add the shield-decay
      read (the floor fraction, the full-to-floor seconds, the per-step
      decay, the one-step decay)
- [ ] FlightScreen — remove the lockout mechanism (the panel state, the
      start gate, the countdown, the disabled actions); wire the decay into
      the regen step; trigger the drill loop and sync the working ring per
      step; hide the ring on job end, cancel and close
- [ ] Audio — the drill key (the "~" loop file)
- [ ] style.css — the pulsing ring
- [ ] Tests — AsteroidOps (the decay pins replace the lockout pin), Audio
      (the drill loop), e2e/key-bindings (instant actions, the ring)

## Tests

- src/game/AsteroidOps.test.ts — REQ-0034.2 (the rate, the full-to-floor
  run, the floor hold, the below-floor hold, the zero maximum).
- src/audio/Audio.test.ts — REQ-0034.3 (the drill maps to the "~" file and
  reads as a loop; the file exists in the pinned tree).
- e2e/key-bindings.spec.ts — REQ-0034.1 (the actions enable at once) and
  REQ-0034.4 (the ring rides the job) — the boarding leg, tier fast.
- The ring's look and the drill's feel need the owner's eyes: the
  verify-web-work pass covers them before review (the FlightScreen.test.ts
  philosophy, SPEC-0030's Tests section).

## Deviations

All four requirements are the owner's 2026-12-11 playtest report (quoted
above) — the ask carries the parity deviation for the original mechanics,
the pattern of SPEC-0030's Deviations. The reference has no manual mining,
no boarding and no lockout, and its shields regenerate on their own
schedule regardless (Ship.cpp:5004-5067); the drill file and the loop
behavior are the reference's own (coalition weapons.txt:466, Audio.cpp's
loops). Numbers flagged for the owner: MINE_SHIELD_DECAY_SECONDS (the
decay's full-to-floor time — the owner's "slowly") and the ring's look
(color, pulse). The lockout reversal supersedes the owner's 2026-12-10
instruction recorded in SPEC-0030 REQ-0030.16 ("a 5-second lockout after
landing on an asteroid before we can even do anything at all").