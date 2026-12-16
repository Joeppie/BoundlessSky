# SPEC-0041 — The override weapons fire: velocity and range override parsed

Status: accepted — the owner's review on PR #89 records "lgtm" (2026-12-13);
the merge session re-gated the rebased tip 2026-12-16. The owner's playtest
report (2026-12-13, verbatim): "new bug: blaster that the shuttle starts with
doesnt fire. In fact, go through all weapons and ensure they all can fire."
The sweep below found the cause: the port dropped the weapon block's
`velocity override` and `range override`, so every weapon that states only an
override parsed at velocity 0 and its projectile died on the first step.
Pin: agentic-stack@d384092 (docs/STACK.md's recorded pin, 2026-12-11).

Parity rows: docs/PARITY.md line 23 (Weapons: beams + projectiles — the
velocity composition and the fire loop the override feeds). The reference
parses both overrides; this restores them.

Reference: endless-sky v0.11.4 (the pinned submodule):

- `source/Weapon.cpp:386-389` — `range override` and `velocity override`
  parse into `rangeOverride` / `velocityOverride` (each `max(0., value)`).
- `source/Weapon.h:411` — `WeightedVelocity()` returns the velocity override
  when it is positive, else the `velocity` attribute.
- `source/Weapon.cpp:561-572` — `TotalLifetime()`: with a range override the
  lifetime is `rangeOverride / WeightedVelocity()`; else the stated lifetime
  (plus any submunitions' — not modelled here).
- `source/Weapon.cpp:576-580` — `Range()`: the range override when positive,
  else `WeightedVelocity() × TotalLifetime()`.
- The served weapons that state only an override (`data/human/weapons.txt`):
  Twin Blaster (:38 — `velocity override` 10.625, `range override` 510),
  Twin Modified Blaster (:164 — `velocity override` 10, `range override` 480),
  Torpedo Launcher (:1305 — `velocity` 0, `velocity override` 6) and Torpedo
  Pod (:1348 — `velocity` 0, `velocity override` 6).

## Requirements

- REQ-0041.1 WHEN a weapon block states a `velocity override` greater than 0
  THE SYSTEM SHALL fire at that override as the muzzle velocity (the
  reference's `WeightedVelocity`), in place of the `velocity` attribute.
- REQ-0041.2 WHEN a weapon block states a `range override` greater than 0
  THE SYSTEM SHALL set the projectile's range to it and its lifetime to
  `range override / velocity` (the reference's `TotalLifetime` / `Range`).
- REQ-0041.3 WHEN any installable weapon (one whose outfit states a category —
  the submunitions state none and are fired by their parent) is fired THE
  SYSTEM SHALL spawn a projectile that moves at a nonzero speed and lives.

## Scenarios

- Scenario: the twin blasters fire at their override velocity (REQ-0041.1/.2;
  test `src/game/Weapons.test.ts` "folds the velocity and range overrides into
  the effective values")
  GIVEN the Twin Blaster (velocity override 10.625, range override 510)
  WHEN its weapon block is parsed
  THEN the spec carries velocity 10.625, lifetime 48 (510 / 10.625) and range
  510; the Twin Modified Blaster carries 10 / 48 / 480.
- Scenario: the torpedo weapons fire at their override velocity (REQ-0041.1;
  test `src/game/Weapons.test.ts`, same)
  GIVEN the Torpedo Launcher (stated velocity 0, velocity override 6, lifetime
  900, no range override)
  WHEN parsed
  THEN the spec carries velocity 6, lifetime 900 and range 5400.
- Scenario: every installable weapon fires (REQ-0041.3; test
  `src/game/Weapons.test.ts` "each weapon the outfitters sell spawns a live
  projectile at a nonzero speed")
  GIVEN every weapon outfit in the served files that states a category
  WHEN each is mounted alone and fired for one step
  THEN each spawns one projectile with a nonzero speed and a positive
  lifetime.

## Tasks

- [x] Parse `velocity override` / `range override` and fold them into the
  spec's velocity / lifetime / range (REQ-0041.1/.2) — `src/game/Weapons.ts`.
- [x] Regression tests for the four override weapons and the installable sweep
  (REQ-0041.1/.2/.3) — `src/game/Weapons.test.ts`.

## Tests

`src/game/Weapons.test.ts` — the override-fold parsing test (REQ-0041.1/.2)
and the installable sweep over the real outfit files (REQ-0041.3).

## Deviations

Submunition weapons (the twin blasters, the proton guns, the flamethrower, the
gatling guns) fire the parent's single projectile; the reference spawns the
named submunitions instead. The parent's own damage block is what the projectile
carries — the twin blasters' parent states no damage (it lives on their
submunitions), so those bolts fly at the right speed and range but deal no
damage until submunitions are modelled. Submunitions were already absent from
the port (the Weapons.ts header; docs/LIMITS.md "die effects and submunitions
are emitted but not drawn"); this spec does not add them. The owner's report is
about weapons not firing at all; the sweep (REQ-0041.3) is the firing guarantee.