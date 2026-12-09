# SPEC-0011 — The traffic hyperspace entry and the star hover (issue #21)

Status: accepted — the owner's "go ahead and find out" 2026-12-08 on issue
#21 (Menkalinan: ships cant land) authorized this change set; the owner's
ruling of 2026-12-08 ("parity with endless sky — fix by making planets land
on something that isnt there in endless sky? no!") settled the last open
question: no landable planets are added to Menkalinan (see Deviations), and
the owner moved proposed → accepted at this review. Review round 1 (the
independent reviewer) returned REQUEST CHANGES on two points the code did
not yet carry — the exit deceleration (REQ-0011.1's velocity clause) and
the shared neighbour facing — and the owner's screenshot of the parked
crowd around Menkalinan's stars (2026-12-08) confirmed the hover divergence
the round-1 deviations had mis-recorded as faithful; REQ-0011.3/0011.4 and
the corrected deviations carry both into this change set. The owner reads
the spec diff at merge (conformance R8: lane C).
Pin: agentic-stack@c1672be (templates/spec.md unchanged since; verified
identical to specs/TEMPLATE.md on the stack's current HEAD 6eff31d).

Parity rows: docs/PARITY.md "In-system fleets + independent ships" (the jump
entry from a linked neighbour gains the reference's hyperspace exit distance
in place of the stationary entry ring, the exit deceleration phase, the
shared neighbour facing, and the star hover that keeps flying in place of
the parked standstill) and "Hyperspace state machine" (the exit distance
and the exit deceleration the player's arrival already carries, SPEC-0005,
now also carry the traffic entry). Both rows' state changes are carried by
this spec.

Reference: `source/Fleet.cpp` — `Fleet::Enter`'s hyperspace-entry arm
(:355-370): the entering ship is staged in the linked neighbour
(`ship->SetSystem(source)`, :359), placed stationary within 1000 of *that*
system's centre (`position` stays `Point()`, `radius` stays 1000, :205-206;
`ship->Place(pos, Point(), angle)`, :367) facing the entered system
(`angle = Angle(system.Position() - source->Position())`, :366), with
`ship->SetTargetSystem(target)` (:370) — a ship **in transit from the
neighbour**, not a pop-in into the entered system. The entered system sees
its hyperspace **exit**: `source/Ship.cpp` `DoHyperspaceLogic` — the exit
distance is `HYPER_C²/2 × HYPER_A + HYPER_D` = 11000 plus the system's extra
arrival distance, the target the system centre when that extra is non-zero
(SPEC-0005; `source/System.cpp` `ExtraHyperArrivalDistance` :849-866). The
fleet is spawned by `source/Engine.cpp` `SpawnFleets` :2071
(`fleet.Get()->Enter(*player.GetSystem(), newShips)`). The exit the entered
system sees: the ship leaves hyperspace at the ramp-accumulated velocity
along its facing (`velocity = velocity.Length() * angle.Unit()`,
Ship.cpp:5354 — the entry ramp adds `HYPER_A` per step over `HYPER_C` steps,
:5255-5257/:5357, so 200 for a ship staged at rest) and decelerates on-screen
at `HYPER_A` per step until `velocity·facing ≤ exitV = max(HYPER_A,
MaxVelocity())` (lowered by the stopping-distance root), which it is then set
to and the phase ends (Ship.cpp:5356-5385) — the player's arrival already
runs this phase (FlightScreen.ts `stepHyperspace`'s exiting arm). The
fleet-shared facing: `angle = Angle(system.Position() - source->Position())`
(Fleet.cpp:366), "Have all ships exit hyperspace at the same distance so
that your escorts always stay with you" (Ship.cpp:5345-5346). The hover
fallback: "If there is nothing this ship can land on, have it just go to the
star and hover over it rather than drifting far away" — `Objects().front()`
becomes the target stellar (AI.cpp:2155-2163); `MoveToPlanet` flies it there
(`MoveTo(..., targetStellar->Radius(), 1., cruiseSpeed)`, AI.cpp:2607-2611);
within 100 of the star the target clears (AI.cpp:2222-2223) and the next
step re-chooses. Port: `src/game/Traffic.ts` (`instantiate`'s `'jump'` arm —
the old `ENTRY_RADIUS` ring is dropped; the hyperspace dispatch in
`stepTraffic`; `stepHyperspaceExit`; the cruise/hover branches),
`src/ui/FlightScreen.ts` (the traffic step context: `entryDistance`,
`starPoint`), reusing `src/game/FlightSim.ts` (`HYPERSPACE_EXIT_DISTANCE`,
`HYPERSPACE_ACCEL`, `HYPERSPACE_ENTRY_STEPS`, `extraHyperArrivalDistance`,
`hyperspaceExitPosition`, `hyperspaceExitVelocity`, `angleOf`,
`facingUnit`).

## Requirements

- REQ-0011.1 WHEN a fleet's hulls enter the current system via hyperspace
  from a linked neighbour (the `'jump'` entry intent) THE SYSTEM SHALL place
  each ship at the hyperspace exit distance from the system centre — the
  base `HYPERSPACE_EXIT_DISTANCE` (11000) plus the system's extra arrival
  distance — on the side opposite its facing, facing the centre, with the
  reference's exit velocity along the facing (the entry-ramp velocity,
  `HYPERSPACE_ACCEL × HYPERSPACE_ENTRY_STEPS` = 200 for a ship staged at
  rest, Ship.cpp:5354) — and THE SYSTEM SHALL run the exit deceleration
  phase with it: each step the velocity decelerates along the facing at
  `HYPERSPACE_ACCEL` until its projection on the facing is at or below the
  exit velocity (`hyperspaceExitVelocity`), which it is then set to, and the
  phase ends (Ship.cpp:5356-5385) — so the ship decelerates as it arrives,
  instead of cruising in at terminal speed — rather than placing it
  stationary within a 1000-unit entry ring.
- REQ-0011.2 WHEN the traffic step context carries an entry distance THE
  SYSTEM SHALL use it as the exit distance from the centre; WHEN the context
  carries none (the headless test contexts) THE SYSTEM SHALL fall back to
  the base `HYPERSPACE_EXIT_DISTANCE`. The flight view supplies the base
  plus the current system's extra arrival distance (its `arrival` line, else
  the star sprites' habitable distances clamped to the shipped gamerule
  bounds — SPEC-0005's `extraHyperArrivalDistance`).
- REQ-0011.3 WHEN the hulls of one fleet enter from a linked neighbour THE
  SYSTEM SHALL face them all toward the entered system from that neighbour —
  the reference's `angle = Angle(system.Position() - source->Position())`
  (Fleet.cpp:366), in the entered system's frame the direction from the
  neighbour toward the centre — so the fleet leaves hyperspace together at
  one point on the neighbour's side ("Have all ships exit hyperspace at the
  same distance so that your escorts always stay with you", Ship.cpp:5345-
  5346); WHEN the intent states no source, or the source's link direction is
  missing from the context, THE SYSTEM SHALL fall back to a per-ship random
  facing.
- REQ-0011.4 WHEN a ship has nowhere to land and nowhere to jump (the roam
  choice `'hover'`) THE SYSTEM SHALL fly it to the system's first object —
  the reference's `Objects().front()`, the primary star in the shipped data
  (AI.cpp:2157-2163) — chasing the position the step context carries, and
  WHEN it comes within 100 of it THE SYSTEM SHALL clear the target so the
  next step re-chooses and the ship flies again (AI.cpp:2222-2223): the
  ship keeps flying around the star, it never holds station; WHEN the
  context carries no first-object position THE SYSTEM SHALL fall back to
  the system centre.

## Scenarios

- Scenario: the jump entry exits at the arrival distance, not the entry ring
  (REQ-0011.1; test `src/game/Traffic.test.ts`)
  GIVEN a fleet event that fires every roll, a jump-capable hull and one
  linked neighbour
  WHEN the arrival roll spawns the fleet
  THEN each ship stands `entryDistance` from the system centre (not within
  1000), faces the centre, and carries the ramp velocity (200) toward it —
  and over the following steps its speed along the facing falls by
  `HYPERSPACE_ACCEL` per step until the phase ends at the exit velocity.
- Scenario: the fleet shares the neighbour's facing (REQ-0011.3; test
  `src/game/Traffic.test.ts`)
  GIVEN a fleet whose intent states a linked source and a context carrying
  that link's direction
  WHEN the arrival roll spawns the fleet's hulls
  THEN every hull exits at the same point — on the neighbour's side of the
  centre — facing the centre; GIVEN no source or no matching link THEN each
  hull rolls its own facing.
- Scenario: the entry distance falls back to the base when absent
  (REQ-0011.2; test `src/game/Traffic.test.ts`)
  GIVEN a traffic context that states no entry distance
  WHEN the arrival roll spawns a fleet
  THEN each ship stands the base 11000 from the centre; GIVEN a context
  carrying 11625 THEN the ship stands 11625 from the centre.
- Scenario: the hover keeps flying over the star (REQ-0011.4; test
  `src/game/Traffic.test.ts`)
  GIVEN a drive-less ship in a system with no landable planet and a context
  carrying the first object's position
  WHEN it chooses to hover
  THEN it flies toward that point (not the centre), and within 100 of it the
  target clears and the next step re-chooses — the ship is still moving
  steps later; GIVEN a context with no first-object position THEN it falls
  back to the centre.

## Tasks

- [x] Add `entryDistance?: number` to `TrafficStepContext` (Traffic.ts)
  (REQ-0011.2).
- [x] Place the `'jump'` entry at `hyperspaceExitPosition(center, facing,
  entryDistance)` facing the centre; drop the stationary 1000 entry ring and
  the now-unused `ENTRY_RADIUS` (Traffic.ts) (REQ-0011.1).
- [x] Compute and pass `entryDistance` (base + the system's extra arrival
  distance) in the flight view's traffic context (FlightScreen.ts)
  (REQ-0011.2).
- [x] Tests for both scenarios (Traffic.test.ts).
- [x] Update docs/PARITY.md's "In-system fleets + independent ships" row.
- [x] Spawn the `'jump'` entry at the ramp velocity (200) along the facing
  and run the exit deceleration phase — `stepHyperspaceExit` mirroring the
  player's exiting arm — until the velocity's facing projection is at or
  below `hyperspaceExitVelocity`, then clamp and end the phase (Traffic.ts)
  (REQ-0011.1).
- [x] Face the `'jump'` entry's hulls from the intent's source link
  (`angleOf(-link direction)`); fall back to a per-ship random facing when
  the source or its link direction is missing (Traffic.ts) (REQ-0011.3).
- [x] Add `starPoint` to `TrafficStepContext` (the first object's live
  position — the flight view's first star, else first planet); fly the hover
  to it, clear within 100 and re-choose (no standstill, `HOVER_SECONDS`
  dropped); fall back to the centre when absent (Traffic.ts,
  FlightScreen.ts) (REQ-0011.4).
- [x] Tests: the ramp-velocity + deceleration pin, the shared neighbour
  facing, the hover keep-flying cycle and its centre fallback (Traffic.ts
  → Traffic.test.ts); re-pin the Rutilicus seeded count with the reason
  (Traffic.test.ts).
- [x] Update docs/PARITY.md's "In-system fleets + independent ships" row
  (the exit deceleration, the shared facing, the star hover).

## Tests

`src/game/Traffic.test.ts` (the jump entry exits at the arrival distance,
faces the centre, carries the ramp velocity and decelerates as it arrives,
falls back to the base, the fleet shares the neighbour's facing, and the
hover flies the star and keeps flying with the centre fallback —
REQ-0011.1, REQ-0011.2, REQ-0011.3, REQ-0011.4). The extra-arrival-distance
precedence and the exit-deceleration math itself are SPEC-0005's
(`src/game/FlightSim.test.ts`, already tested); this spec reuses them.

## Deviations

- The smaller fix, not full parity: the reference stages the entering ship
  in the linked neighbour and simulates its crossing (Fleet::Enter's
  `SetSystem(source)`); this places the ship directly at the exit point in
  the entered system, at the ramp velocity, and runs the exit
  deceleration. The entered system sees the same result — the ship leaves
  hyperspace far out and decelerates as it arrives — so the on-screen
  behaviour matches; the source-system staging (the invisible leg of the
  journey) is not modelled. Issue #21 asked for the pop-in to move out; this
  is that change (owner, 2026-12-08).
- The jump-drive vs hyperdrive exit distance is not distinguished: the
  reference reads `ExtraJumpArrivalDistance()` for a jump-drive arrival, but
  this build's warp path does not distinguish the drives (SPEC-0005's
  recorded reduction), so traffic uses the hyperdrive exit distance, as the
  player's arrival does. The jump-drive arrival's other shape (a random
  angle 300-600 + extra from the target, Ship.cpp:5330-5342) is likewise
  not modelled for traffic.
- Escort offsets are not modelled: the reference keeps a parented escort's
  exit position within 1000 of its parent (`hyperspaceOffset`, Ship.cpp:
  5388-5394), and parents the fleet's uncarried ships to the first one as
  the flagship (Fleet.cpp:371-376). This build's traffic ships are all
  independent (no parent/formation model — docs/LIMITS.md), so every hull
  exits at the one point REQ-0011.3 places them. Carried fighters (the
  reference's `PlaceFighter`/`Carry`, Fleet.cpp:296-298, Ship.cpp:3924-3944)
  are a separate gap, tracked as issue #23.
- The hover's fly-to radius is the 100 clear threshold, not the star's
  sprite radius (the reference's `MoveToPlanet` uses `targetStellar->
  Radius()` for `MoveTo`'s isClose, AI.cpp:2611): the clear at 100 (the
  observable cycle — approach, clear, re-choose, fly again) is unchanged;
  only the "close and slow, stop thrusting" short-circuit's bound differs.
  The hover also drops the reference's `cruiseSpeed` preference in `MoveTo`
  (the traffic fly-to has never modelled it — the same reduction as every
  other traffic move).
- The "stuck" half of issue #21, corrected: the round-1 text here recorded
  it as faithful ("a drive-less hull hovers over the star") — the triage
  comment on the issue had it right and this spec wrong: ours flew the
  drive-less hulls to the system **centre** and **stopped** them there for
  15 seconds at a time, while arrivals kept coming — the owner's screenshot
  of the crowd parked around Menkalinan's stars (2026-12-08) showed it. The
  reference keeps them flying over the **star** (AI.cpp:2157-2163,
  :2222-2223). REQ-0011.4 is the fix; what stays faithful is the landing
  half: Menkalinan's planets are unnamed, and `System::LoadObject` binds no
  planet to an unnamed object (`HasValidPlanet = planet && planet->
  IsValid()`), so there is nothing to land on — as in the reference.
  Whether Menkalinan should gain landable planets was put to the owner
  (issue #21); the owner ruled 2026-12-08: no — parity with Endless Sky is
  the rule, and a system must not gain landable planets the reference does
  not have. Menkalinan stays unlandable, exactly as in the reference.
- A "staying"-personality ship still holds station in place (the stay
  branch) where the reference flies it to a random object and keeps moving
  (AI.cpp:2225-2229, `MoveToPlanet` + the 100 clear); no fleet served in
  the shipped data states "staying" for traffic entry (the token appears in
  mission content), so this rides untouched — recorded, not fixed here.
- The NPC `entering` path keeps the 1000-unit ring pop-in
  (`NPC_ENTRY_RADIUS`, FlightScreen.ts) where the reference stages an
  entering NPC in the neighbour like traffic (NPC.cpp:686-687 →
  Fleet.cpp:431-465): pre-existing, outside issue #21's scope, recorded
  here so it is not lost (the fleet-comment at Fleet.cpp:459-462 the port
  cites is the *source* system's staging ring, not the entered system's).
- The uninhabited-planet fallbacks are not modelled, on either side: on the
  entry side, when a fleet has no drive and the system has no inhabited
  planet, the reference still departs it from an uninhabited valid planet
  (Fleet.cpp:265-276); `enterIntent` returns null instead. On the roam
  side, a ship that cannot jump considers landable-but-uninhabited planets
  before hovering (AI.cpp:2150-2156); `chooseRoam` filters inhabited only
  (Fleets.ts:516). In Menkalinan the outcomes coincide on both sides (its
  planets are unnamed → `HasValidPlanet` false → neither fallback finds
  anything); recorded for systems that differ.