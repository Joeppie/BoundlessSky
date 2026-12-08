# Review summary — SPEC-0011, the traffic entry and the star hover (change/menkalinan-traffic-entry)

Date: 2026-12-08
Reviewer: two OpenChamber subagent sessions, basalt — round 1 (fresh context
against 71e91e5) and round 2 (follow-up against the round-2 delta),
independent of producer: degraded (same model as the producer, fresh
context; did not write the diff). Only one agent model is available in this
deployment, so an independent-model review is not possible; recorded per
constitution §10 (degrade honestly) and review.md. Lane C: Traffic.ts and
FlightScreen.ts match the critical-path movement/physics pattern (conformance
R8: "lane C; critical: movement/physics") — the owner reads the full spec
diff regardless of this artifact.
Read (consolidated from the two rounds' session outputs): the repo's
AGENTS.md; the spec (specs/0011-traffic-hyperspace-entry.md — round-1 text
and the round-2 amendments); the full diffs (`git diff main..HEAD` hunk by
hunk, plus the round-2 working-tree diff); the changed regions of
src/game/Traffic.ts (the `'jump'` arm, `stepHyperspaceExit`/
`stepHyperspaceEntry`, the hyperspace dispatch, the cruise/hover branches,
`TrafficStepContext`, `TrafficShip`), src/ui/FlightScreen.ts (the traffic
step-context builder, the player's exiting arm, `spawnRadarPing`),
src/game/Traffic.test.ts, src/game/Fleets.ts (`chooseRoam`, `enterIntent`,
`canJump`, `entryOptions`), src/game/FlightSim.ts (the hyperspace helpers,
`flyTo`, `stepFlight`, `angleOf`); the pinned reference (endless-sky/ at
406661ebc, read-only — Ship.cpp `DoHyperspaceLogic` :5247-5400, Fleet.cpp
`Enter` :191-380 + `Instantiate`/`PlaceFighter` :510-553, Ship.cpp
`Carry` :3924-3944, AI.cpp :2102-2232 + :2607-2611, System.cpp
`ExtraHyperArrivalDistance` :849-866, NPC.cpp :675-687; the data census of
data/human/ships.txt + variants.txt + fleets.txt + map systems.txt); the
gate output (typecheck, vitest, playwright, conformance fast + full);
specs/TEMPLATE.md; docs/PARITY.md; issues #21 and #23 and PR #22 on GitHub
(fetched); the precedent artifacts (reviews/change-warp-stretch-effect.md —
format and the degraded-review record). I did not read the producer's
session output; the handover's claims were treated as claims to verify.

## What changed

Traffic in a system with nothing to land on now behaves like the reference
in three ways. A fleet entering via hyperspace leaves hyperspace at the
arrival distance — the base 11000 plus the system's extra arrival distance —
on the neighbour's side, with the fleet's shared facing (the reference's
Fleet.cpp:366 angle), at the entry-ramp velocity (200 along the facing) and
decelerating to the exit velocity as it closes (the new
`stepHyperspaceExit`, mirroring the player's exiting arm) — instead of
popping in stationary within a 1000-unit ring on top of stars and the
player. A drive-less ship with nowhere to land flies the system's first
object (the reference's `Objects().front()`, the star) and keeps flying —
within 100 of it the target clears and the next step re-chooses — instead of
parking at the system centre in 15-second standstills while arrivals kept
coming (the owner's Menkalinan screenshot, 2026-12-08, showed the parked
crowd). And the spec records the owner's ruling of 2026-12-08: Menkalinan
gains no landable planets — parity with Endless Sky is the rule, and the
reference has nothing landable there either.

## What it affects

The traffic spawn and movement path of the flight view only (src/game/
Traffic.ts, the flight view's traffic step context in src/ui/FlightScreen.ts).
No save-format, content-parsing, deployment or player-control surface
changes. The Rutilicus seeded pins re-pin (merchant 10 → 15, allShips 20 →
27): the shared RNG stream shifts (the jump entry no longer draws a per-ship
facing on the resolved path) and ship lifetimes change under the exit
deceleration; the rate bounds (3-20, 5-30) still hold. The e2e suite passes
unchanged (20 tests). Issue #23 (carried fighters warp in as independents —
the reference carries them in bays) is registered as a separate follow-up;
the carry model is not in this change set.

## Spec agreement

agree. Checked requirement by requirement against the code (round 2):

- REQ-0011.1 (exit distance, ramp velocity, deceleration): the `'jump'` arm
  spawns at `hyperspaceExitPosition(center, facing, entryDistance)` with the
  ramp velocity `HYPERSPACE_ACCEL × HYPERSPACE_ENTRY_STEPS` along the facing
  (Traffic.ts), `hyperspaceCount = HYPERSPACE_ENTRY_STEPS` +
  `exitingHyperspace`, and `stepHyperspaceExit` runs the reference's
  decrement → decelerate → check → clamp → integrate order (Ship.cpp:5257,
  :5358, :5378-5384, :5395) until the velocity's facing projection is at or
  below `hyperspaceExitVelocity`, which it is then set to. The dispatch
  `continue`s, so the phase blocks AI (the reference's Update early-return).
  The round-1 blocker — a requirement the code did not implement — is
  resolved: the spec and the code now say the same thing.
- REQ-0011.2 (entry distance + fallback): unchanged from round 1 (verified
  there): `ctx.entryDistance ?? HYPERSPACE_EXIT_DISTANCE`; the flight view
  supplies base + `extraHyperArrivalDistance` from the same source as the
  player arrival.
- REQ-0011.3 (shared neighbour facing): `jumpEntryFacing` implements
  `Angle(system.Position() - source->Position())` (Fleet.cpp:366) — the
  negated link direction through `angleOf`; the sign convention verified
  end-to-end (link (1,0) east → facing −90° west → exit (+11625, 0), the
  neighbour's side, facing back at the centre). Zero rand draws on the
  resolved path; the random fallback is defensive (the production entry
  always resolves its source against the context's links).
- REQ-0011.4 (the star hover): the hover branch flies `ctx.starPoint ??
  ctx.center` at radius 100 / slow 1.0 and clears at strict `< 100` from the
  object's position (AI.cpp:2222's `< 100.`, absolute — units and
  strictness match), re-choosing next step; `HOVER_SECONDS` dropped; the
  stay gate still holds staying ships before the roam choice; `chooseRoam`'s
  `total === 0` early return consumes no rand, so the cycle is rand-neutral.
  The flight view supplies the scene's first star, else first planet, after
  `stepScene` (the stars stand at entry-date positions mid-flight — the
  reference's own behaviour).
- Scenarios ↔ tests: all four scenarios have corresponding tests; the pins
  discriminate (round 2 verified the round-1 code fails every new pin).

## Parity verdict

faithful — deviations logged: the spec's Deviations (the smaller fix: no
neighbour staging; jump- vs hyper-drive exit shapes; escort offsets not
modelled; the hover's fly-to radius and the dropped cruiseSpeed preference;
the staying-branch hold; the NPC `entering` ring; the uninhabited-planet
fallbacks). Checked against the reference, not just asserted: the exit
step-by-step (Ship.cpp:5345-5385 — position reset, ramp velocity kept,
deceleration, clamp, integrate), the fleet-shared facing and the one-point
exit guarantee (Fleet.cpp:366, Ship.cpp:5345-5346), the hover cycle
(AI.cpp:2155-2163, :2203-2223, :2607-2611 — no standstill state exists in
the reference's hover path), the exit-distance constants (Ship.cpp:5347 vs
FlightSim.ts:850-851), and the Menkalinan data census (the planets are
unnamed → `HasValidPlanet` false → nothing landable, as in the reference;
the owner's ruling keeps it that way). The round-1 mis-record ("the stuck
half is faithful") is corrected in the spec's Deviations — the triage
comment had it right, the spec wrong, the owner's screenshot proved it.

## Constitution conformance

conforms. Spec edited first (the round-2 amendments preceded the code);
the commits cite the requirement (`Spec:` trailers, R7); the branch is
reviewed by a separate session (two rounds, the degradation recorded above);
lane C routes the merge to the owner (escalations below); the credential
sweep is clean (R5); the unit suite was green at every commit point; the
new bug the owner's screenshot exposed got its own issue (#23) rather than
riding this PR (one PR per unrelated issue).

## Gate numbers

- typecheck: pass — `npm run typecheck`, clean (also conformance R1).
- unit: pass — 70 files, 1217/1217 (`npx vitest run`; the reviewer
  re-ran it independently at round 2 — 1217, Traffic.test.ts 26/26).
- e2e: pass — `npx playwright test` 20/20 (conformance:full R3, 1.8 m; the
  round-1 tree's R3 failure was a load flake — the same suite re-run clean
  before the round-2 changes, and green after).
- conformance: pass — fast and full both 0 fails, 1 warning (R10 — this
  artifact; R11 single-track PASS on this branch). R8: lane C (critical:
  movement/physics — Traffic.ts, FlightScreen.ts).
- mutation score (changed modules — src/game/Traffic.ts): the scoped run
  (824 mutants; FlightScreen.ts excluded per the change/hyperspace-exit-
  distance precedent: its change is call-site supply in the DOM screen's
  `advanceOneStep`, which has no unit-test infrastructure — its mutants
  would be pre-existing NoCoverage debt, and the supplied values are pinned
  by Traffic.test.ts's entryDistance/starPoint tests and FlightSim.test.ts's
  extra-arrival-distance tests). Module-raw: 401/824 = 48.67% detected
  (382 Killed + 19 Timeout; 316 Survived, 107 NoCoverage) — below the 80%
  threshold on pre-existing suite debt: Traffic.ts sat outside the
  2026-12-07 debt-cleanup scope, so its debt surfaces here (the established
  shape, feedback-log 2026-12-07/2026-12-08 entries). Added-lines scope
  (the change set's evidence; `git diff main --unified=0` added ranges):
  62 mutants — **53 Killed, every killable mutant on the change's lines
  killed (53/53 = 100%)**, 8 Survived + 1 NoCoverage recorded as
  equivalents. Hunk scope: 94 mutants, 73 Killed, 20 undetected — 12 on
  context lines inside the hunks (pre-existing debt; 20 Killed there) + 8
  recorded equivalents. The fix seeds (this change set's tests): the dy≠0
  `jumpEntryFacing` cases (kill the `+link.dy` sign flip), the south-link
  deceleration run (the mid-phase count and post-clamp drift assertions
  kill the count/direction/clamp/integration survivors — the west-facing
  pin carries vy = 0 and cannot see them), the takeoff-spawn phase test
  (kills the mode-gate-always-open survivor): 10 added-lines survivors
  killed. Recorded equivalents: L562 OptionalChaining (the `?.` is
  defensive — the jump arm runs only inside stepTraffic's `if (tick)`
  block, so ctx.tick is non-null at every call site; the mutant's TypeError
  path is unreachable) + L562 ArrayDeclaration (the `?? []` fallback never
  executes — tick.links is a required field; NoCoverage consistent) +
  L1113 ×7 (the hover-clear cluster — observationally equivalent for every
  hover-eligible ship: the re-choose always returns hover (chooseRoam's
  total===0 path — no rand, no side effect; links/planets fixed per system)
  and flyTo's done/drift dynamics are identical, so clearing at <100 /
  ≤100 / ≥100 / every step / never / at a wrong distance gives the same
  trajectory step-by-step; the reference's strict `< 100.` (AI.cpp:2222)
  is implemented as specified). The full record rides the feedback-log
  entry of this run.
- coverage (informational): n/a for FlightScreen.ts — the unit environment
  has no DOM (the structural ceiling the warp-stretch record names);
  Traffic.ts is covered by Traffic.test.ts.

## Escalations

- Lane C: no auto-merge — the owner reads the spec diff (specs/0011's
  round-2 amendments: REQ-0011.1's velocity clause, REQ-0011.3/0011.4, the
  corrected Deviations) and decides the merge.
- The mutation module-raw score (to be recorded above) sits below the 80%
  threshold on pre-existing suite debt, per the established shape
  (feedback-log 2026-12-07/2026-12-08 entries): the added-lines scope is the
  change-set evidence; the owner decides at merge on that basis
  (gates/mutation.md's owner-exit route).
- Recorded for the owner, pre-existing and unchanged by this change set:
  the 240 s MAX_AGE safety net still culls the circling crowd (Traffic.ts)
  where the reference's hovering ships circle indefinitely — the crowd now
  flies, but it still thins after ~4 minutes.

## Findings for the review log

Round 1 (on 71e91e5 — verdict: REQUEST CHANGES):

1. BLOCKER — exit-velocity semantics: ships spawned at the terminal
   `exitV` with no deceleration phase while REQ-0011.1/Deviations/the code
   comment claimed one (Traffic.ts:531-534 vs Ship.cpp:5354, :5356-5385).
2. Non-blocking — entry side random per ship; the reference is
   neighbour-determined and fleet ships exit together (Fleet.cpp:366,
   Ship.cpp:5345-5346) — undocumented.
3. Non-blocking (record) — the NPC `entering` path keeps the 1000-ring
   pop-in the reference no longer has; out of scope, unrecorded.
4. Non-blocking — tests did not pin facing / inward velocity despite the
   test name and spec claiming them.
5. Nit — the spec's Reference section listed the deleted `ENTRY_RADIUS` as
   a port site.
6. Nits — stale "entry ring" comments (FlightScreen.ts:4561;
   Traffic.test.ts:715-719).

Round 2 (on the round-2 delta — verdict: APPROVE): all round-1 findings
resolved (1 implemented + spec corrected; 2 fixed, not just recorded; 3
recorded accurately; 4 pinned and discriminating; 5/6 cleaned). Six nits,
no blockers, no non-blocking items: the ramp-constant comment precision
(99 accel frames + entry velocity ≈ 198.2, idealised to 200 — internally
consistent with the reference's own Ship.cpp:5347 constant; no change
required); the stale NPC ring citations at FlightScreen.ts:406/:2590/:2637
(optional cleanup when the NPC path is touched); the G-3191 first-object
edge (`stars[0]` ≠ `Objects().front()`, trivial — drive-less +
non-landable vajra only); the hover keep-flying bar `moved > 5` is loose
(catches the parked bug; fine as a smoke test); the roam-side
uninhabited-planet fallback (AI.cpp:2150-2156) unrecorded (pre-existing,
outside the delta); the MAX_AGE note (escalations above).

## Verdict

**Approve (round 2).** Round 1's blocker is resolved with faithful, tested
code: the exit deceleration runs the reference's step order and clamp
target, the phase blocks AI, no stranding path exists (the clamp fires by
step 99 at the latest; the flag and dispatch gate release the ship even if
the count ran out), and the arithmetic reproduces (speed 100 at step 50;
phase end at step 99 with speed = exitV; resumption ~1725 from the centre).
The shared facing verifies end-to-end on the sign convention; the hover
cycle matches AI.cpp's (no standstill state exists in the reference's hover
path; the clear threshold's units and strictness match); the re-pins are
legitimate RNG-stream consequences inside the rate bounds; the spec and the
PARITY row match the code on every claim checked. The merge route is lane
C: the owner reads the spec diff and decides.

## Dispositions (producer, after the review)

Recorded here rather than in docs/review-log.md: the review log is
deprecated and must not take entries (issue #13); dispositions ride the
artifact until the owner decides its successor.

- Finding 1 (blocker) — ACCEPTED, fixed in the round-2 change set: the
  `'jump'` entry spawns at the ramp velocity (200) along the facing and runs
  `stepHyperspaceExit` (decelerate → check → clamp → integrate, mirroring
  the player's exiting arm); REQ-0011.1 reworded to state exactly that; the
  Deviations' deceleration claim is now backed by code. The round-2 review
  verified the port step-by-step.
- Finding 2 — ACCEPTED, fixed (not merely recorded): `jumpEntryFacing`
  (Traffic.ts) implements the neighbour-determined shared facing with the
  defensive random fallback; tests pin the one-point exit and both branches.
- Finding 3 — ACCEPTED, recorded in the spec's Deviations (NPC `entering`
  path, pre-existing, out of issue #21's scope, with the
  misattributed-comment correction). The stale code citations at
  FlightScreen.ts:406/:2590/:2637 ride with the NPC-path work (issue #23's
  neighbourhood).
- Finding 4 — ACCEPTED, fixed: the jump test pins the neighbour-side exit
  point, the quantized facing, the first-step deceleration and the
  integration; the new deceleration test pins the phase end and the clamp.
- Finding 5 — ACCEPTED, fixed: the spec's Reference section rewritten (the
  exit phase, the shared facing, the hover; `ENTRY_RADIUS` appears only as
  accurate history).
- Finding 6 — ACCEPTED, fixed: the ping-bearing comment and the merchant-pin
  comment updated.
- Round-2 nit (roam-side uninhabited-planet fallback) — ACCEPTED: the
  spec's Deviations entry now records both sides (entry Fleet.cpp:265-276,
  roam AI.cpp:2150-2156).
- Round-2 nits (ramp-comment precision, NPC citations, G-3191 edge, loose
  `moved > 5` bar) — RECORDED, no action: the reviewer marked them
  no-change-required or optional-when-touched; the brittle "20 shipped
  systems" count in the starPoint comments is reworded to the robust form
  (a handful of systems lead with a non-star).
- Note (the MAX_AGE cull of the circling crowd) — ROUTED to the owner in
  the escalations; pre-existing safety net, unchanged by this change set.