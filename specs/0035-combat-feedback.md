# SPEC-0035 — Combat feedback: beams that stop at the impact, and the target's status

Status: proposed — the owner's playtest report (2026-12-11, this session):
"Weapons beams dont stop where they impact. I dont see my target's status
like in endless sky either." The two asks read as one direction: combat
feedback should tell the player what happened — where the shot landed, and
what the target is at. The status flips at review per the template. Pin:
agentic-stack@d384092 (docs/STACK.md's recorded pin, 2026-12-11; SPEC-0034
records its pin the same way).

Parity rows: docs/PARITY.md line 23 (Weapons: beams + projectiles — "beams/
bolts/impacts drawn by a shader effects layer"); REQ-0035.1 amends the beam
draw so it stops at the impact. Line 20 (Flight movement + commands — the
target readout's distance and range state, the relation-coloured target ring,
SPEC-0027); REQ-0035.2 adds the reference's target status cluster
(interfaces.txt:1304-1350) beside the existing readout.

Reference: endless-sky v0.11.4 (the pinned submodule):

- Beams: data/human/weapons.txt:254-277 (Beam Laser — velocity 300, lifetime
  1) and :318 (Heavy Laser — velocity 400, lifetime 1). The reference's beam
  projectile lives one step and sweeps one velocity-length segment; the range
  is velocity × lifetime (Weapon.cpp:220-221), so a served beam crosses its
  whole range in that one sweep. The beam is drawn from the ship toward the
  projectile and ends where the projectile dies — including at a collision
  (Engine.cpp DoCollisions: the projectile dies on the swept-segment hit).
  The port's stand-in draws the beam at the weapon's full range off the fire
  event (FlightScreen.ts handleWeaponEvents → EffectsLayer.addBeam, with
  beamLength = spec.range set in Weapons.ts fire()); it does not stop at the
  impact. REQ-0035.1 clips it.
- Target status: data/_ui/interfaces.txt:1304-1350 — the "target" point
  (center 75 315, dimensions 140 140), the ship image/outline (70×70), the
  "target shields" (120×120) and "target hull" (110×110) rings, and the
  "target name" (75 395), "target type" (75 415), "target government"
  (75 435) strings, stacked below the radar (the "ui/target" sprite from
  0 240). The reference's ring primitives draw arcs proportional to the
  value. The name is the ship's given name (Ship::givenName, Ship.h:740),
  the type the model, the government the fleet's.

## Requirements

Each requirement is one sentence, EARS-style (WHEN ... THE SYSTEM SHALL ...),
with its own ID. Tasks, scenarios, tests and commits cite these IDs. IDs are
never reused; a withdrawn requirement keeps its ID with a withdrawn note; it
is never deleted.

- REQ-0035.1 WHEN a beam weapon's projectile hits a body in the step it was
  fired THE SYSTEM SHALL clip that shot's drawn beam to the impact: its
  length the distance from the ship to the impact point and its direction
  toward the impact point, so the beam stops where it impacts instead of
  running to the weapon's full range (the owner: "Weapons beams dont stop
  where they impact"). WHEN a beam hits nothing THE SYSTEM SHALL draw it at
  the full swept segment, unchanged.
- REQ-0035.2 WHEN the lock is on a ship THE SYSTEM SHALL show the target's
  status in the reference's target cluster below the radar: the target's
  name, model and government as text, and its current shields and hull as
  rings proportional to their maximums (the owner: "I dont see my target's
  status like in endless sky either"). WHEN the lock drops, the target dies
  or leaves THE SYSTEM SHALL hide the cluster.

## Scenarios

Each scenario is GIVEN-WHEN-THEN, cites a requirement ID and the test that
executes it. Human review time goes to this section, not the code.

- Scenario: a beam stops at its impact (REQ-0035.1; test src/game/Weapons.test.ts)
  GIVEN a beam weapon (velocity 300, lifetime 1) fired at a body partway
    along its range
  WHEN the step resolves the hit at fraction bestT of the swept segment
  THEN the fire event's beam length is bestT × the segment length and its
    direction points at the impact point — not the full range along the aim.
- Scenario: a beam that hits nothing runs its segment (REQ-0035.1; test
  src/game/Weapons.test.ts)
  GIVEN a beam fired with no body in its path
  WHEN the step resolves no hit
  THEN the fire event's beam length stays the full range (the swept segment).
- Scenario: the target status cluster (REQ-0035.2; test e2e/target-status.spec.ts
  and a unit test on the cluster's reads)
  GIVEN the lock is on a ship with a given name, model and government and
    live shields/hull below their maximums
  WHEN the HUD refreshes
  THEN the cluster shows the name, model and government, and the shield and
    hull rings proportional to shields/maxShields and hull/maxHull.
  GIVEN the lock drops or the ship dies or leaves
  WHEN the HUD refreshes
  THEN the cluster hides.

## Tasks

- [ ] Clip the beam fire event to the impact in Weapons.ts collide() —
  correlate the projectile to its fire event within the step and shorten the
  beam length and aim to the impact point (REQ-0035.1).
- [ ] Add the target status cluster to FlightScreen.ts below the radar —
  name/model/government text plus proportional shield/hull rings for a ship
  lock, hidden otherwise (REQ-0035.2).
- [ ] Unit and e2e tests for both (REQ-0035.1, REQ-0035.2).

## Tests

- src/game/Weapons.test.ts — the beam clip: a hit at bestT clips the fire
  event's beam length and aim; a miss leaves the full range (REQ-0035.1).
- The target status cluster's reads (name/model/government from the
  TrafficShip, shields/hull from the trafficCombatant) and its show/hide on
  the lock (REQ-0035.2) — unit where the reads are pure, e2e for the cluster
  riding the lock.

## Deviations

- The beam is the labeled stand-in (the glowing shimmering quad, PARITY line
  23), not the reference's stretched beam sprite; REQ-0035.1 shortens the
  stand-in to the impact. The reference's beam tracks its projectile over the
  flight; the port draws a one-shot effect at the firing step, so the clip
  reflects the hit resolved in the firing step — for a served beam (lifetime
  1) that is the beam's whole flight, so the clip is exact.
- The target status cluster is a DOM/SVG stand-in for the reference's UI
  primitives. The reference's cluster also carries the ship image at the ring
  centre, a mission-target string, the range and crew displays; the port's
  cluster carries the name/model/government text and the shield/hull rings —
  the ship image and the extra strings are confirmed during implementation
  (drawn if the target's sprite is readily available in the HUD, else the
  omission is recorded here).