# SPEC-0013 — Saving is refused while the ship is not landed

Status: accepted — the owner merged 2026-12-09 (queue-resolution session).
Issue #29 (owner, 2026-12-08) reports the deviation and asks for the
reference's rule: no saves in flight, no precise in-system state.
Pin: agentic-stack@14240c0 (docs/STACK.md's recorded pin; specs/TEMPLATE.md).

Parity rows: docs/PARITY.md carries no save-gate row — the blob's substance is
traced by the SaveLoad suites, but the gate that decides WHEN a save may happen
has no row. This spec adds the gate's reference semantics; whether PARITY.md
gains a persistence row is left to the owner.

Reference: `PlayerInfo.cpp:5621-5624` — `CanBeSaved` requires
`!isDead && planet && system && !filePath.empty() && !pilot->IsLocked()`: a save
happens only at a planet. The reference's silent saves: takeoff —
`PlanetPanel::TakeOff` calls `player.Save()` as its first act while the player
is still at the planet (`PlanetPanel.cpp:601-604`); the mission `autosave`
action — `Autosave()` gated by `CanBeSaved` (`PlayerInfo.cpp:5006-5013`, called
at `:2805`/`:2822-2823`). The reference's save carries no precise in-system
state (no traffic, no ship positions). The port's deviation: `canAutoSave`
(`src/game/SaveLoad.ts`) reads "a slot is bound, the pilot is loaded, and the
player is in a system" — true in flight — because `planetName` persists past
takeoff and cannot mark "landed"; the port's landed marker is `Game.resumeScene`
('planet' landed / 'space' flight). The manual save (`Game.saveGame`) had no
landed gate at all.

## Requirements

- REQ-0013.1 WHEN the silent-save gate (`canAutoSave`, the `CanBeSaved`
  counterpart) is consulted while the player is not landed, THE SYSTEM SHALL
  refuse the save — no slot is written.
- REQ-0013.2 WHEN a mission carrying the `autosave` action is accepted while
  the player is not landed, THE SYSTEM SHALL NOT write a save — the accept path
  routes through the gate, which refuses in flight.
- REQ-0013.3 WHEN the manual save is invoked while the player is not landed,
  THE SYSTEM SHALL refuse it — no slot is written.
- REQ-0013.4 WHEN the player departs a planet, THE SYSTEM SHALL write the
  takeoff save before the flight transition, resuming landed — unchanged.
- REQ-0013.5 THE SYSTEM SHALL keep the save blob free of the precise in-system
  state (no ship positions, no traffic); a resume drops the player into the
  stored system.

## Scenarios

- Scenario: the gate refuses a flight-state save (REQ-0013.1; test
  `src/game/SaveLoad.test.ts` — "the gate refuses a save in flight")
  GIVEN a loaded pilot in a system with a bound slot
  WHEN the gate is consulted with the resume scene 'space'
  THEN it refuses (false) — the reference's `CanBeSaved` requires a planet.
- Scenario: the gate passes a landed save (REQ-0013.1, REQ-0013.4; test
  `src/game/SaveLoad.test.ts` — "passes for a landed pilot in a system with a
  slot")
  GIVEN the same pilot, resume scene 'planet'
  WHEN the gate is consulted
  THEN it passes (true).
- Scenario: an autosave mission accepted in flight writes nothing (REQ-0013.2;
  tests `src/app/SaveSlotsWiring.test.ts` — "the conversation accept saves a
  mission carrying `autosave`" and "the silent save is gated and writes the
  current slot" — with `src/game/SaveLoad.test.ts` — "the gate refuses a save
  in flight")
  GIVEN the player in flight (resume scene 'space')
  WHEN a mission carrying `autosave` is accepted
  THEN the accept routes through autoSave → canAutoSave, the gate refuses, and
  no slot is written.
- Scenario: the manual save is refused in flight (REQ-0013.3; test
  `src/app/SaveSlotsWiring.test.ts` — "the manual save rides the same gate",
  with `src/game/SaveLoad.test.ts` — "the gate refuses a save in flight")
  GIVEN the player in flight (resume scene 'space')
  WHEN the manual save is invoked
  THEN saveGame routes through canAutoSave, the gate refuses, and no slot is
  written.
- Scenario: the takeoff save rides the takeoff, unchanged (REQ-0013.4; test
  `src/app/SaveSlotsWiring.test.ts` — "the takeoff handler saves before the
  flight transition")
  GIVEN the player landed at a planet (resume scene 'planet')
  WHEN the player departs
  THEN the save is written first, resuming landed.
- Scenario: the blob carries no in-system state (REQ-0013.5; test
  `src/game/SaveLoad.test.ts` — "the ships carry no positions and the blob
  carries no traffic")
  GIVEN a serialized save
  THEN the blob carries no ship positions and no traffic.

## Tasks

- [x] `canAutoSave`: read the landed state (the resume scene), the `CanBeSaved`
  planet requirement (REQ-0013.1).
- [x] `Game.autoSave` + `Game.saveGame`: route through the gate with the resume
  scene (REQ-0013.1, REQ-0013.2, REQ-0013.3).
- [x] Tests: the gate's flight refusal and landed pass, the wiring pins, the
  blob guard (REQ-0013.1–REQ-0013.5).

## Tests

unit `src/game/SaveLoad.test.ts` — the `canAutoSave` gate (flight refusal,
landed pass, the existing slot/pilot/system refusals); `src/app/SaveSlotsWiring.test.ts`
— the takeoff save and the accept/manual paths ride the gate.

## Deviations

none new — this change restores the reference's `CanBeSaved` gate: no save
while not landed. The port reads "landed" from `Game.resumeScene`
(`planetName` persists past takeoff and cannot mark it); the reference reads
`player.planet`. The in-flight ships menu (#28) must not offer saving while in
flight — tracked there, not here.