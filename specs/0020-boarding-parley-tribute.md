# SPEC-0020 — Boarding parley: demand tribute from unfriendly ships

Status: accepted — the rework addressed all nine review findings (round comment
on PR #53) and the owner's merge decision (2026-12-09) flip it per the
template. Origin: issue #31 (owner, 2026-12-08) asks for the boarding parley:
"when boarding, we should have the ability to talk to unfriendlies, maybe
parley, and demand … a random be paid in either credits, or crew handed over,
or goods given to us." The owner's trigger decision (2026-12-09 comment on
issue #31): the trigger is boarding, not hailing in flight. The remaining
design details (the reputation weighting, the ally-presence reading, the
tribute mix, the acquiescence rule) ride conservatively here and are flagged
for the owner at review — the pattern accepted for #40's open decisions.
Pin: agentic-stack@14240c0 (docs/STACK.md's recorded pin).

Parity rows: docs/PARITY.md's "Flight movement + commands" row (the board
order's enemy outcome — this spec closes the stub SPEC-0018 left for issue
#31) and its "In-system fleets + independent ships" row (the traffic layer
the target and the ally scan read). The parley itself is an original
mechanic — Endless Sky has no ransom/parley (the issue records it) — so the
deviation entries below carry its design.

Reference: endless-sky v0.11.4 (the pinned submodule):

- Ship.cpp:2465-2507 (Ship::Board, the enemy arm) — the initiation point the
  parley hangs off; the reference's own outcome there is the siphon/plunder
  and the boarding combat outside Ship::Board.
- AI.cpp:90-105 (CanBoard) and Ship.cpp:5648-5712 (StepTargeting) — the
  boarding approach SPEC-0018 ports; unchanged here, the parley opens at the
  initiation its docking maneuver reaches.
- AI.cpp:5195-5227 (AI::UpdateStrengths) — the reference's own ally reading:
  strengths tally per system (`GetSystem() == playerSystem`), and an "able"
  ship is one that is not disabled (nor overheated/ionized/needs-energy — no
  model for those here). The ally-presence scan reads the same shape.
- Engine.cpp:2062-2068 — the anti-mob cap's ally/enemy strength comparison,
  the reference's ally-presence question in the spawn path.
- Politics.cpp:77-103 (IsEnemy) — the hostility question; the ally scan
  complements it with the attitude matrix's positive entries (IsEnemy reads
  the negatives).
- Ship.cpp:1612-1615, :1065-1074 (Ship::Cost) — the tribute base; this
  build's TrafficShip.cost carries the same aggregate.
- CargoHold.cpp:431-476, :523-537 (Transfer/Add's capacity clamp) — the
  goods landing clamps to the player's free space the same way.
- HailPanel.cpp:56-140, MainPanel.cpp:430-467 — the reference's hail panel
  and its bribe/tribute actions (not modeled there, docs/LIMITS.md); this
  parley is its own surface, not the hail panel's.

Issue: #31 (owner, 2026-12-08); trigger decision 2026-12-09. Dependency:
#26 / SPEC-0018 / PR #51 merged — the Board command, its gate, the approach
and the initiation are on main; this spec replaces the stubbed enemy outcome
(SPEC-0018 REQ-0018.7's Deviations entry) with the parley.

## Requirements

Each requirement is one sentence, EARS-style, with its own ID.

- REQ-0020.1 WHEN boarding initiates against a non-enemy-free (enemy)
  target THE SYSTEM SHALL end the board order at initiation (SPEC-0018's
  semantics) and open the parley surface over the flight view, pausing the
  flight step while the surface is open.
- REQ-0020.2 WHILE the parley surface is open THE SYSTEM SHALL show the
  target's given name, whether allies of its government are alive and well
  in the system, and a demand action carrying the promise to leave the
  target alone.
- REQ-0020.3 WHEN the player demands tribute THE SYSTEM SHALL assess ally
  presence — other in-system traffic ships that are alive, not disabled, and
  fly for the target's government or for a government holding a positive
  attitude toward the target's government (or the reverse) — and a target
  with no allies present SHALL acquiesce.
- REQ-0020.4 WHEN the player demands tribute from a target with allies
  alive and well present THE SYSTEM SHALL resolve the demand as refusal: no
  tribute is paid, the refusal is reported, and the target is left as it is.
- REQ-0020.5 WHEN an acquiescing target pays tribute THE SYSTEM SHALL
  randomise the kind among credits, crew and goods, and the amount from the
  target's cost times a reputation multiplier: the player's reputation with
  the target's government, the multiplier 1 at reputation 0, falling toward
  a floor of one half at reputation −100 and below.
- REQ-0020.6 WHEN the tribute kind is credits THE SYSTEM SHALL credit the
  amount to the player's account.
- REQ-0020.7 WHEN the tribute kind is goods THE SYSTEM SHALL move the
  target's hold contents to the player's hold through the harvested-outfit
  path, clamped to the player's free space; a target whose hold is empty
  pays the credits amount instead.
- REQ-0020.8 WHEN the tribute kind is crew THE SYSTEM SHALL report the
  target's crew count, the hull's required crew, as handed over; this build
  models no crew to receive them (Deviations).
- REQ-0020.9 WHEN the parley resolves in either direction THE SYSTEM SHALL
  leave the target alone: not destroyed, its disabled state unchanged, and
  the parley's outcome recorded.
- REQ-0020.10 WHILE the parley surface is open THE SYSTEM SHALL take the
  keyboard from the flight view, and the leave action (Escape or the
  button) SHALL close the surface; without a demand the target is left
  alone and pays nothing.
- REQ-0020.11 WHEN the parley opens THE SYSTEM SHALL clear the ship target
  — the reference's rule at boarding, "so you will not board it again right
  away" (Ship.cpp:2503-2505).

## Scenarios

Each scenario cites a requirement ID and the test that executes it.

- Scenario: a lone disabled enemy acquiesces and pays (REQ-0020.1-3,
  REQ-0020.5-7, REQ-0020.9; tests `src/game/Parley.test.ts`,
  `e2e/boarding-parley.spec.ts`)
  GIVEN a disabled enemy ship targeted in-system with no allies alive and
  well present
  WHEN the player boards it and demands tribute
  THEN the demand resolves as acquiescence: one of credits, crew or goods is
  paid — credits land on the account, goods move out of the target's hold
  (the credits amount when the hold is empty), crew is reported — and the
  target is left alive, still disabled.

- Scenario: a target with live allies refuses (REQ-0020.1-4, REQ-0020.9;
  tests `src/game/Parley.test.ts`, `e2e/boarding-parley.spec.ts`)
  GIVEN a disabled enemy ship targeted in-system with an ally alive and well
  present
  WHEN the player demands tribute
  THEN the demand resolves as refusal: no tribute is paid, the refusal is
  reported, and the target is left as it is.

- Scenario: leaving without a demand (REQ-0020.10; test
  `e2e/boarding-parley.spec.ts`)
  GIVEN the parley surface open against a boarded enemy
  WHEN the player leaves without demanding
  THEN the surface closes, no tribute is paid, and the target is left as it
  is.

- Scenario: the friendly arm is untouched (REQ-0020.1; test
  `e2e/ship-orders.spec.ts`)
  GIVEN a disabled friendly ship targeted in-system
  WHEN the player boards it
  THEN the repair runs as SPEC-0018 REQ-0018.6 and no parley opens.

## Tasks

- [x] specs/0020-boarding-parley-tribute.md: this spec (REQ-0020.1-11).
- [x] src/game/Parley.ts: the parley logic as pure functions — the
  ally-presence assessment, the demand resolution (refusal by allies, the
  acquiescing randomised kind, the reputation-weighted amount), and the
  outcome shapes the view lands (REQ-0020.3-5, REQ-0020.8).
- [x] src/ui/FlightScreen.ts: the wiring — the enemy board initiation opens
  the parley, the paused overlay surface with the demand and leave actions,
  the tribute landing on the player (the account credits, the
  harvested-outfit transfer), the target clear at the opening, the tick
  gate, the keyboard gate, and the debug hooks (debugParley, debugCredits)
  (REQ-0020.1-2, REQ-0020.6-7, REQ-0020.9-11).
- [x] src/app/Game.ts: the debug-hook passthroughs for the e2e
  (REQ-0020.1-11 verification).
- [x] e2e/boarding-parley.spec.ts: the acquiesce and resist paths through
  the real surface, on debug-spawned targets (the ship-orders.spec.ts
  pattern) (REQ-0020.1-4, REQ-0020.9-10).
- [x] e2e/ship-orders.spec.ts: the stubbed enemy-board test updated — the
  parley opens at initiation; the order still ends 'boarded' and the target
  stays untouched without a demand (REQ-0020.1).
- [x] docs/LIMITS.md: the boarding-outcome gap entry updated — the outcome
  is the parley now; the crew arm's receiving gap recorded (REQ-0020.8).
- [x] docs/PARITY.md: the flight-movement row — the enemy board's outcome
  closed by SPEC-0020.

## Tests

- `src/game/Parley.test.ts` (REQ-0020.3-5, REQ-0020.8): the ally assessment
  (same government, positive attitude either way, disabled and dead
  excluded, neutral bystanders excluded), the refusal by allies, the
  acquiescence randomisation (the kind coverage, the amount band, the
  reputation multiplier's clamps), and the credits/goods/crew outcome
  shapes.
- `e2e/boarding-parley.spec.ts` (REQ-0020.1-4, REQ-0020.9-11): the
  acquiesce, resist and leave paths through the real surface; the leave
  path's hidden-orders-cluster assertion pins the target clear (the
  parley's opening clears the ship target). What these do NOT measure:
  the exact random kind (the unit tests hold the distribution); the e2e
  holds the wiring (spawn → board → surface → demand → outcome → landing).
- `e2e/ship-orders.spec.ts` (REQ-0020.1): the enemy board's initiation now
  opens the parley; the friendly repair path is unchanged.

## Deviations

- The parley is an original mechanic. Endless Sky has no ransom/parley:
  boarding an enemy is the siphon/plunder and the combat outside Ship::Board
  (Ship.cpp:2465-2507), and hailing an enemy is a hail (HailPanel). Issue
  #31 frames the feature as the owner's Pirates!-flavoured direction and
  asks for the design from scratch. Who confirmed: the owner, via issue #31
  ("Design from scratch; record it in the spec") and the trigger decision
  (2026-12-09). When: 2026-12-09.
- The crew arm reports a count but lands nowhere: this build models no crew
  (no hired-crew model, docs/LIMITS.md; the hull's required crew is the only
  crew number it carries). The handover is reported; a receiving model
  (hired crew) is a later feature. Who confirmed: flagged for the owner at
  review (the issue's comment: the design details ride conservatively).
  When: 2026-12-09.
- Ally presence reads the current system's traffic: the reference's own
  strength tally is per-system (AI::UpdateStrengths, AI.cpp:5200), so "allies
  on the map" reduces to the system. Neutral bystanders (no positive attitude
  either way) do not count as allies — the attitude matrix's positive entries
  are the ally signal, IsEnemy reading the negatives (Politics.cpp:100-102).
  The reference's broader "enemy of my enemy" ally reading (AI.cpp:5216-5224)
  is not carried: it would make almost every system carry the target's
  allies, against the owner's "a lone disabled ship acquiesces". Who
  confirmed: flagged for the owner at review. When: 2026-12-09.
- The goods arm's empty-hold fallback: a traffic ship's hold only ever
  carries harvested flotsam (TrafficHold's reduction, src/game/Harvest.ts),
  so an empty hold is common; the arm pays the credits amount instead of
  reporting nothing. Who confirmed: flagged for the owner at review.
  When: 2026-12-09.
- The tribute's credits materialise from nowhere: no NPC credit model (the
  reference's mission payments do the same). The base band (5-15% of the
  target's cost) and the reputation multiplier (1 at reputation 0, floored
  at one half at −100) are conservative picks. Who confirmed: flagged for
  the owner at review. When: 2026-12-09.
- The parley is a single demand: no negotiation rounds — the issue's "pinky
  promise to leave them alone" is one exchange. Who confirmed: flagged for
  the owner at review. When: 2026-12-09.
- The surface pauses the flight step (the ships-menu pattern, issue #28's
  pause choice) rather than simulating underneath (the reference's dialogs
  do not pause). Who confirmed: flagged for the owner at review.
  When: 2026-12-09.
- The parley opening clears the ship target (REQ-0020.11, the reference's
  Ship.cpp:2503-2505 rule) — the immediate Board re-click cannot farm the
  tribute, but re-targeting and boarding again stays possible; the
  reference's rule covers the immediate re-click only, and a per-ship
  "parleyed" memory would need save integration the issue does not ask
  for. Who confirmed: flagged for the owner at review. When: 2026-12-09.