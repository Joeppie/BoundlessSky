# Review summary — SPEC-0005, the hyperspace exit distance (change/hyperspace-exit-distance)

Date: 2026-12-08
Reviewer: OpenChamber session, basalt — independent of producer: degraded (same model, fresh context)
Read: spec diff, code diff, gate output, parity row, reference files

Merge base: `eaa4df513ac050e78b0c4b8338014f1d6ab7fb60` (main). Branch commits:
a92a8dc (spec), a8ab852 (implementation), 61b71c7 (comment concordance),
ba2c4fb (mutation fix seeds + feedback-log entry).

Changed files (13, `git diff main...HEAD --name-only`):
docs/PARITY.md, docs/feedback-log.md, specs/0005-hyperspace-exit-distance.md,
src/app/Game.ts, src/data/StarsData.test.ts, src/data/StarsData.ts,
src/data/SystemData.test.ts, src/game/FlightSim.test.ts, src/game/FlightSim.ts,
src/game/System.ts, src/game/SystemScene.test.ts, src/game/SystemScene.ts,
src/ui/FlightScreen.ts.

## What changed

The port exited hyperspace a fixed 11000 units from the arrival target
planet; the reference exits 11000 + ExtraHyperArrivalDistance from the system
center when that extra is non-zero, else at 11000 from the arrival target
(Ship.cpp DoHyperspaceLogic, :5305-5350). The change set parses the system's
`arrival` line (plain value + `link`/`jump` children) and an explicit
`habitable` line in System.ts, sums the star sprites' habitable distances
from stars.txt (StarsData.ts, systemHabitableDistance), computes the extra
arrival distance under the shipped arrival gamerules (habitable-based clamp
500..5000, FlightSim.extraHyperArrivalDistance), and places the exit at
11000 + extra from the system center when the extra is non-zero, else from
the arrival planet target (FlightSim.hyperspaceExit, FlightScreen.spawnShip).
Docs: PARITY.md's two rows updated; the feedback log records the mutation
triage; two stale code comments refreshed.

## What it affects

Every hyperspace arrival in the flight view: the ship now exits farther
(up to +5000) and, because the shipped gamerules make the extra never zero,
center-targeted instead of planet-targeted. System data parsing: the
`arrival` and `habitable` keys leave the skip chain and are parsed.
ScenePlacement gains a `habitable` field (derived at buildScene). No save
compatibility impact — the arrival distances are derived data, re-parsed
each load, never persisted. No deployment change. The reference's jump-drive
arrival path is not distinguished (recorded reduction, Game.ts onWarp
comment, spec Deviations). The view's periodicity/camera handling is
unchanged; the exit formula follows the reference.

## Spec agreement

agree: every changed hunk maps to a REQ (or to a required doc/feedback-log
element): arrival parse + skip-chain drop → REQ-0005.1; explicit habitable +
sprite sum + buildScene carry → REQ-0005.2; SHIPPED_ARRIVAL_GAMERULES +
extraHyperArrivalDistance → REQ-0005.3; exit distance → REQ-0005.4;
center-when-nonzero target → REQ-0005.5. Every REQ maps to hunks and tests.
All six scenarios execute — each cited test exists and pins the claimed
values: the arrival parse (1313.28 / link 800 / jump 900), the shipped
lines from real data (Aaura-Kaska 1313.28, Valkraa-Uuoru 3651.37), the
Rutilicus sprite sum from real data (625), the explicit-habitable
short-circuit (1234), the precedence (625 / 13720→5000 / explicit wins),
and the exit (11625 from center at facing 0; planet fallback at extra 0).
REQ IDs are cited by tasks, tests and commits (a8ab852's Spec trailer cites
REQ-0005.1..REQ-0005.5). The spec's pin claim verified: agentic-stack
templates/spec.md @ c1672be is identical to specs/TEMPLATE.md; stack HEAD
is 6eff31d.

## Parity verdict

faithful — checked against the reference, hunk by hunk:

- ExtraHyperArrivalDistance precedence (System.cpp:849-866) vs
  FlightSim.extraHyperArrivalDistance: explicit arrival wins; else, when
  habitable-based is on, clamp(habitable, min ?? 0, max ?? Infinity); then
  max with system-arrival-min when set. `Math.max(min, Math.min(h, max))` is
  std::clamp; the `??` defaults are value_or. Line-for-line match.
- Shipped gamerule values (gamerules.txt:29-33 — "system arrival min" unset,
  "habitable based arrival distance" true, min 500, max 5000) vs
  SHIPPED_ARRIVAL_GAMERULES: match. (The spec/FlightSim comment cites
  :31-33 for the block including the unset line, which sits at :29 — trivial
  citation range, not a behavior issue.)
- arrival parse (System.cpp:423-441; hasValue = Size > 1 at :127) vs
  System.ts:274-293: plain value sets hyper = value and jump = |value|; the
  `link`/`jump` children override per drive; the size guard matches.
  Non-numeric tokens: the port skips (isFinite), the reference's Value()
  reads 0 — a malformed-data divergence recorded in the test comments;
  shipped data carries exactly two arrival lines, both numeric.
- Explicit habitable (System.cpp:410-413) and the star-sprite sum
  (System.cpp:579-597) vs systemHabitableDistance: the reference sums
  HabitableDistance() over all stellar objects; every habitable line in
  stars.txt (85) sits on a star node — the planet-mass section carries none,
  and star/m4 + star/giant carry no habitable line (default 0,
  StellarObjectSpriteData.h:48), so summing the system's stars is
  equivalent. The isStar rule (System.cpp:1231, sprite starts with "star/")
  matches the port's collection.
- DoHyperspaceLogic exit (Ship.cpp:5305-5350) vs hyperspaceExit /
  hyperspaceExitPosition: extra != 0 → target (0,0) (system center);
  extra == 0 → arrival planet, else first planet with services, else (0,0);
  distance = (100² × 0.5 × 2) + 1000 + extra = 11000 + extra;
  position = target − distance × angle.Unit(). The services fallback stands
  in as "first landable planet" (logged deviation, spec + LIMITS.md); the
  jump-drive path is not distinguished (logged, Game.ts onWarp). Clock
  orientation verified: 0° = (0,-1), 90° = (1,0), matching the Angle.cpp
  unit table the port reproduces bit-for-bit.
- hyperspaceOffset (Ship.cpp:5350) is only ever set for a ship with a
  parent (:5390-5395); the player flagship has none, so it stays (0,0) —
  the port's omission is faithful on the player path.
- Real-data oracles verified in the submodule: Aaura-Kaska arrival 1313.28
  (map systems.txt:1563), Valkraa-Uuoru 3651.37 (:34086), star/g5 habitable
  625 (stars.txt:134), star/g0 1080 (:122), star/o0 13720 (:26), Rutilicus
  a single star/g5 system (map systems.txt:28572ff).
- The reference has no unit tests for arrival/habitable/DoHyperspace
  (checked tests/unit/) — the port's tests are new tests citing the
  reference's source lines and real data, per constitution principle 5.

One unlogged malformed-data divergence found: a valueless `habitable` line
(finding 3 below). It is unreachable in shipped data (map systems.txt
carries zero habitable lines — verified).

## Constitution conformance

conforms — with the note that the deviation/limitation records
(DESIGN.md §10 row, LIMITS.md warp bullet) now misdescribe the behavior and
must be refreshed (findings 1-2; principle 10 asks weaknesses to be recorded
honestly, and a stale record is not honest). Principle 2 (spec before code):
the spec commit precedes the implementation; Spec: trailers present.
Principle 4 (producer ≠ reviewer): a separate session reviewed, but the
review is degraded (same model, fresh context) — recorded above and in
Escalations. Principle 6: submodule untouched (R4 pass, clean tree).
Principle 7: gate numbers recorded with their method; the mutation triage
lives in the feedback log. Principle 8: R5 credential sweep pass.

## Gate numbers

- typecheck: pass (re-run, clean)
- unit: pass, 1194/1194 (re-run; matches the producer's number)
- e2e: owner's lane (lane C, conformance:full). The producer ran the flight
  star-map jump e2e — passed. Verified the e2e asserts the arrival state
  ("coasting"), not an exact position, so the distance/target change cannot
  break the asserted behavior. Not re-run here.
- conformance (fast): pass — 0 fails, 1 warn (R10 review artifact — this
  summary is the artifact; the warn clears once the file is on disk, which
  it now is)
- mutation score (changed modules): module scope 64.65% — below the 80%
  threshold; per the feedback log 434 of 448 survivors sit on lines this
  change set did not touch (FlightSim 306, SystemScene 99, StarsData 28,
  System 1); escalated per gates/mutation.md's owner-exit route. Hunk scope
  88.89% (176/198) — verified from reports/mutation/mutation.json.
  Added-lines scope: I classified every mutant against
  `git diff main --unified=0` — 92 mutants on added lines, 91 killed, 1
  survived: the System.ts skip-chain `continue → {}` BlockStatement, the
  recorded equivalent (its reason checked against the code: the skip-chain
  branch is the loop body's end, so continue and fall-through are identical).
  The log's "14 mutants / 13 killed by fix seeds" is the pre-fix-seed
  survivor count of the module run; the final state confirms every killable
  added-line mutant is killed.
- coverage (informational): 40.98% lines (re-run; no coverage gate is
  configured — the gate set is typecheck/unit/conformance/mutation)

## Escalations

1. Degraded review: the reviewer runs as the same model as the producer
   (fresh context, separate session) — per the brief a degraded review
   escalates; the owner reads the full spec diff.
2. Module-scope mutation score 64.65% is below the 80% threshold: 434
   pre-existing survivors are untriaged (FlightSim/SystemScene/StarsData
   were outside the 2026-12-07 debt cleanup's scope). The producer
   escalated with the change set per gates/mutation.md's owner-exit route,
   attaching the hunk-scope (88.89%) and added-lines (all killable killed +
   1 recorded equivalent) evidence. The owner decides at merge (lane C).
3. The verdict is not a clean approve (findings 1-5) — escalated per the
   brief.
4. Lane C: conformance:full (e2e) is the owner's pre-merge decision; the
   movement/physics and content-parsing critical paths both route here.

## Findings for the review log

1. docs/DESIGN.md:220 — the deviation-log row still describes the
   pre-change exit ("The hyperspace arrival targets the chosen planet (else
   the system center), exiting 11000 units out"); the build now exits
   11000 + extra from the system center when the extra is non-zero — which
   the shipped gamerules make always. Why it matters: §10 is the deviation
   log the owner reads; a row that misdescribes current behavior contradicts
   the new PARITY.md state (principle 10). Direction: rewrite the row to
   describe the remaining deviations (the services→landable fallback
   substitution, the gamerule constants until gamerules.txt loads) and note
   the exit distance/target now follows the reference.
2. docs/LIMITS.md:207-210 — "The arrival targets the chosen planet" now
   contradicts the implementation (the center is the target whenever the
   extra is non-zero, always under shipped gamerules; the planet path is the
   zero-extra fallback). The spec's Deviations section cites this entry as
   the services-substitution record, so the cited record must describe
   current behavior. Direction: update the bullet with the exit rule
   (11000 + extra from the system center when non-zero) and the fallback
   substitution.
3. src/game/System.ts:294-298 — a valueless `habitable` line (Size 1) sets
   explicitHabitable = 0: tokenOr(1) returns '', Number('') = 0 passes
   isFinite, and the explicit value then short-circuits the star-sprite sum.
   The reference skips valueless keys (the hasValue guard, System.cpp:234),
   so the sum applies there. Unreachable in shipped data (zero habitable
   lines in map systems.txt — verified), but the sibling `arrival` branch
   guards with `child.getSize() >= 2` exactly to match the reference's
   effective behavior, and the test named "skips a valueless, non-numeric or
   unknown-child arrival / habitable line" does not cover valueless
   habitable. Direction: add the same getSize() guard to the habitable
   branch (bringing the valueless case in line with the reference), or a
   test pinning the port's behavior with a recorded reason.
4. Mutation module scope deviates from gates/mutation.md §1 without a
   recorded reason: the doc scopes to the modules the change set touched
   (`git diff --name-only` filtered to src/**/*.ts excluding tests) — six
   here (Game.ts, StarsData.ts, FlightSim.ts, System.ts, SystemScene.ts,
   FlightScreen.ts); the run covered four, excluding FlightScreen.ts (which
   carries the spawnShip call-site change; its unit file covers mini-map/
   radar only, so its mutants would likely be NoCoverage/Survived) and
   Game.ts (comment-only, benign). The feedback-log entry does not state
   why the scope narrowed. Direction: record the narrowing and its reason
   in the 2026-12-08 entry (principle 7: the method lands with the number),
   or run FlightScreen.ts and triage.
5. specs/0005-hyperspace-exit-distance.md:115-131 — the seven task
   checkboxes are unchecked although the work is complete on this branch;
   every other spec in the repo (including proposed SPEC-0004) carries
   checked tasks. Direction: tick the seven boxes.

## Verdict

escalate to owner — the review is degraded by construction (same model as
the producer, fresh context), the module-scope mutation score sits below
the threshold on the gates doc's owner-exit route, and five findings go
back to the producer (docs concordance 1-2, the valueless-habitable
boundary 3, the mutation-scope record 4, the spec task ticks 5). The
findings list returns to the producer for the next round; re-review from
the raw diff of each new round.