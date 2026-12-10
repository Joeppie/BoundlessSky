# SPEC-0027 — Target-lock combat assist: fire-held range-keeping, the Approach action, the target readout and lock indicators

Status: proposed — issue #61 (owner, 2026-12-10) asks for a ship that keeps
its firing lock without manual input; the owner's three design decisions
(asteroids, hold-station Approach, the 4000-unit chase bound) are recorded on
the issue and in the Deviations. Amended 2026-12-10 after the review round:
the hold/close target is the raw weapon range (the owner's "fire range"),
not the 1.5× engagement band — the band version held the ship outside the
range its shots actually reach (Deviations).
Pin: agentic-stack@14240c0 (docs/STACK.md's recorded pin).

Parity rows: docs/PARITY.md's "Flight movement + commands" row (the player's
command model — this spec adds a fire-held assist and an Approach command the
reference has no row for) and its "Weapons: beams + projectiles" row (the
assist keeps the ship inside the weapons' firing range). The behavior is a
deliberate deviation — the reference never auto-flies the player's ship
(issue #26's premise) — recorded in docs/DESIGN.md §10.

Reference: endless-sky v0.11.4 (the pinned submodule):

- keys.txt — the reference binds nothing to Space (no SDLK_SPACE entry), so
  Space is inert in the flight view and free for the Approach command (the
  port already records this in FlightScreen.ts's jump-key comment).
- AI.cpp:1613-1618 — the short-range engage distance: a ship that is not
  hunting engages any ship within 4000 (the code's value; the comment says
  3000). This spec repurposes 4000 as the fire assist's chase bound.
- AI.cpp:3014-3044 (MoveToAttack) — the pursuit steering this port already
  carries (TrafficCombat.leadPoint / attackMoveInput, reused by SPEC-0018's
  destroy order): turn toward the lead point, thrust when roughly facing and
  far enough not to overshoot.
- AI.cpp:3849-3850, :4205-4206 — the reference's 1.5× weapon-range extension
  ("Extend the weapon range slightly to account for velocity differences")
  is a target-SELECTION convention (which enemies the AI considers, which
  ships turrets track) — not the distance at which shots reach. The assist's
  hold/close target is the raw weapon range, the owner's "fire range"; the
  margin rule (90 steps) carries the temporal slack the extension carries
  for the AI.
- data/_ui/interfaces.txt:151-157 — the ship-target outline colours per
  relation (player/friendly/unfriendly/hostile/inactive/special): the
  reference draws the targeted ship's outline in its relation's colour; this
  spec colours the port's target ring from the same palette.
- The reference has no player-side hold-station controller and no auto-fly in
  combat — the hold-station margin rule and the assist as a whole are
  original mechanics (Deviations).

Issue: #61 (owner, 2026-12-10). The owner's ask, verbatim: "When you press
fire and have a target, I want the ship to automatically make choices/inputs
that DO NOT disrupt the target lock. I.e. if target is in front and moving
away, thrust so as to match it speed so the expectation is that roughly 1-1.5
seconds or so, you still will be in fire range. If not in fire range, then
move to be in fire range again. This also goes for [asteroids], and it should
make the game easier to play without having to give manual input. If user
manual input is active, this doesnt happen. This pertains to all thrust /
rotation. ... Lets refine this to a 'target lock' situation. What is the
normal function of space? Perhaps that can move us closer. that should be an
action button always where. And selected target should have a HUD element so
its visible on screen. ... Target lock should have a visual indicator that
makes sense, probably around a would-be manual fire button."

Decisions (owner, same session, three-choice form — recorded on issue #61):

1. "Comets" means **asteroids / rocks**: the same lock-keeping applies when
   shooting asteroids and minables.
2. The Approach action (Space on desktop, always-visible button on touch):
   **fly in, then hold station** — close to fire range, then match the
   target's speed and hold the gap inside the firing reach; any manual
   thrust/turn cancels (the autopilot rule); pressing Approach again cancels.
3. Fire-assist auto-chase bound: **up to 4000 units** — the reference's
   short-range engage distance; beyond it the assist does not close on its
   own, Approach is the way in.

Reading of the ask recorded here: "no viable alternative target within fire
range" describes when the fly-to-target happens (nothing closer to shoot),
not an auto-retarget — the assist always serves the selected lock and never
switches targets on its own.

## Requirements

Each requirement is one sentence, EARS-style, with its own ID.

- REQ-0027.1 WHEN a ship or an asteroid is selected THE SYSTEM SHALL treat it
  as the target lock — a ship lock taking precedence when both are selected —
  and the lock SHALL end when its target is destroyed or leaves.
- REQ-0027.2 THE SYSTEM SHALL compute the lock's firing reach as the longest
  installed weapon range and the lock's range state as in range (inside the
  reach), out of range (outside the reach but within the 4000-unit chase
  bound) or out of reach (beyond the bound).
- REQ-0027.3 WHEN the fire command is held, a lock exists, the ship carries
  weapons and no manual maneuver input, ship order or autopilot is active
  THE SYSTEM SHALL command thrust and rotation each step that keep the lock
  inside its firing reach (the fire assist).
- REQ-0027.4 WHEN the fire assist runs and the lock is outside the reach but
  within the 4000-unit chase bound THE SYSTEM SHALL close on the lock's lead
  point with the pursuit steering (turn toward the aim, thrust per
  MoveToAttack).
- REQ-0027.5 WHEN the fire assist runs and the lock is inside the reach
  THE SYSTEM SHALL hold station — turning to keep the aim on the lead point,
  thrusting when the gap is projected to leave the reach within 1.5 seconds
  (90 steps) at the current separation rate, reversing (when the hull has
  reverse thrusters) when the gap is projected to fall below the 150-unit
  hold floor within that margin, and coasting otherwise.
- REQ-0027.6 WHEN the fire assist runs and the lock is beyond the 4000-unit
  chase bound THE SYSTEM SHALL not close on it — the assist coasts and the
  readout shows out of reach (Approach is the way in).
- REQ-0027.7 WHILE manual maneuver input is active THE SYSTEM SHALL withhold
  the fire assist for that step (read from the raw inputs, the autopilot's
  rule), resuming it while fire stays held and the lock holds.
- REQ-0027.8 WHEN the Approach action engages with a lock THE SYSTEM SHALL
  fly the ship to the lock without the chase bound and, inside the reach,
  hold station as in REQ-0027.5, until it is cancelled.
- REQ-0027.9 WHEN Approach engages THE SYSTEM SHALL place it in the autopilot
  command slot — cancelling any active ship order and replacing a
  stop/land/jump autopilot (the one-command rule) — and any manual maneuver
  input SHALL cancel it (the existing autopilot rule).
- REQ-0027.10 WHEN Approach engages while already active THE SYSTEM SHALL
  cancel it; WHEN its lock is destroyed or lost THE SYSTEM SHALL end it and
  report the loss.
- REQ-0027.11 WHEN Approach engages with no lock THE SYSTEM SHALL post a
  status hint and engage nothing.
- REQ-0027.12 THE SYSTEM SHALL add an "Approach target" command to the
  key-bindings table defaulting to Space — the reference binds nothing to
  Space — and an always-visible Approach button to the touch controls.
- REQ-0027.13 WHILE a lock exists THE SYSTEM SHALL show the lock's name, its
  distance in world units and its range state in the flight HUD's target
  readout (the orders cluster), for ship and asteroid locks alike.
- REQ-0027.14 THE SYSTEM SHALL show the lock state around the touch Fire
  button — no ring without a lock, a ring while the lock is outside the
  firing reach, a bright solid ring while inside it.
- REQ-0027.15 THE SYSTEM SHALL colour the world-space target ring by the
  target's radar relation with the reference's ship-target-outline palette
  (interfaces.txt:151-157) and mark the in-range state on it.

## Scenarios

Each scenario cites a requirement ID and the test that executes it.

- Scenario: the assist keeps a fleeing target in range (REQ-0027.3,
  REQ-0027.4, REQ-0027.5; tests `src/game/TargetLock.test.ts`)
  GIVEN a ship holding fire with a lock outside its firing reach and no
  manual input
  WHEN the step runs
  THEN the command closes on the lock's lead point; once inside the reach
  the command holds station — thrusting while the gap is projected to leave
  the reach within 90 steps, coasting once the velocities match.

- Scenario: the hold margin and the floor (REQ-0027.5; test
  `src/game/TargetLock.test.ts`)
  GIVEN a lock inside the reach
  WHEN the gap is projected to leave the reach within 90 steps at the
  current separation rate
  THEN the ship thrusts (when facing the lock); given the gap projected to
  fall below 150 units within the margin, the ship reverses when the hull
  has reverse thrusters and coasts otherwise; given matched velocities, the
  ship coasts.

- Scenario: the chase bound (REQ-0027.2, REQ-0027.6; test
  `src/game/TargetLock.test.ts`)
  GIVEN a lock beyond 4000 units while holding fire
  WHEN the assist runs
  THEN it commands nothing (the ship coasts) and the lock state reads
  out of reach; within 4000 but outside the reach it closes.

- Scenario: Approach flies in and holds (REQ-0027.8, REQ-0027.9, REQ-0027.10;
  tests `src/game/TargetLock.test.ts`, `e2e/target-lock.spec.ts`)
  GIVEN a lock at any distance
  WHEN the player engages Approach (Space or the touch button)
  THEN the ship closes on the lock without the chase bound and holds station
  inside the reach; any manual maneuver input cancels it, engaging it again
  cancels it, and losing the lock ends it with a report.

- Scenario: manual input wins (REQ-0027.7, REQ-0027.9; test
  `e2e/target-lock.spec.ts`)
  GIVEN the assist or Approach running
  WHEN the player holds a thrust or turn key (or a steering hold)
  THEN the assist withholds for the step and Approach cancels — the reference
  autopilot rule, read from the raw inputs.

- Scenario: the readout and the indicators (REQ-0027.13, REQ-0027.14,
  REQ-0027.15; test `e2e/target-lock.spec.ts`)
  GIVEN a lock (ship or asteroid)
  WHEN the flight HUD renders
  THEN the target readout shows the name, the distance and the range state;
  the touch Fire button carries the lock ring per its state; the world ring
  takes the relation's outline colour and marks the in-range state.

## Tasks

- [x] specs/0027-target-lock-assist.md: this spec (REQ-0027.1-15).
- [x] src/game/TargetLock.ts: the lock model as pure functions — the reach
  and the range states, the hold-station margin rule, the close steering
  (reusing TrafficCombat's leadPoint/attackMoveInput/turnToward), the assist
  and Approach entry points — with `src/game/TargetLock.test.ts`
  (REQ-0027.2-6, REQ-0027.8).
- [x] src/game/KeyBindings.ts: the "approach" command, default Space, with
  the KeyBindings.test.ts command-table pin, the defaults pin and the e2e
  options-row pin updated (REQ-0027.12).
- [x] src/ui/FlightScreen.ts: the lock view (ship over asteroid, the gone
  rules), the commandInput branches (the assist after the manual/order/
  autopilot returns; the Approach autopilot), toggleApproach, the Space
  handling (the inert-Space comment updated), the status readout's Approach
  branch, the target readout with distance and state, the ring's relation
  colour and in-range mark, the help lines (REQ-0027.1, REQ-0027.3,
  REQ-0027.8-11, REQ-0027.13, REQ-0027.15).
- [x] src/ui/TouchControls.ts: the Approach button beside the Fire button and
  the Fire button's lock-ring state API, with `src/ui/TouchControls.test.ts`
  pinning the vocabulary (REQ-0027.12, REQ-0027.14).
- [x] src/style.css: the Approach button, the lock-ring states, the ring
  palette (REQ-0027.14, REQ-0027.15).
- [x] e2e/target-lock.spec.ts: the wiring end to end through the real
  controls (REQ-0027.7-11, REQ-0027.13, REQ-0027.14).
- [x] docs/DESIGN.md §10: the deviation entry and the Space-inert row update;
  docs/PARITY.md: the flight-row note; README.md: the phone section's
  Approach and lock-ring lines (REQ-0027 whole).

## Tests

- `src/game/TargetLock.test.ts` (REQ-0027.1-6, REQ-0027.8): the lock view's
  kind, the reach and the states at behavior level — the hold margin rule
  both directions, the floor reverse, the matched-velocity coast, the chase
  bound, the close steering's aim at the lead point, the Approach's uncapped
  close.
- `src/game/KeyBindings.test.ts` (REQ-0027.12): the command-table pin gains
  the approach command; the defaults pin its Space binding.
- `src/ui/TouchControls.test.ts` (REQ-0027.12, REQ-0027.14): the lock-ring
  vocabulary and the Approach callback — shape pins; the controls' DOM
  behavior rides the e2e (the vitest environment has no DOM).
- `src/ui/FlightScreen.test.ts`: the help lines' Approach mention (the
  pinned group names stand).
- `e2e/target-lock.spec.ts` (REQ-0027.7-11, REQ-0027.13, REQ-0027.14): the
  Space/touch-button engagement, the cancel rules, the readout, the lock
  ring. What these do NOT measure: the flight dynamics of the hold controller
  (the unit tests hold the commands; the e2e holds the wiring — engage,
  cancel, readout, indicators).

## Deviations

- The hold/close target is the raw weapon range — the owner's "fire range" —
  not the reference's 1.5× engagement band. The band is the reference's
  target-SELECTION extension ("Extend the weapon range slightly to account
  for velocity differences", AI.cpp:3849-3850 and :4205-4206 — the same
  RANGE_FACTOR this port's traffic AI and SPEC-0018's fire gate read); it is
  not the distance at which shots reach. Holding at 1.5× the range would
  park the ship outside its own guns' reach (a 300-range beam held at 450
  cannot hit), and the owner's ask is "you still will be in fire range" —
  the margin rule (90 steps) carries the temporal slack the extension
  carries for the AI. Who confirmed: the producer's amendment of 2026-12-10
  against the owner's recorded words; flagged for the owner at the lane-C
  review. When: 2026-12-10.
- The whole feature: the reference never auto-flies the player's ship in
  combat (issue #26's premise) — the fire assist and the Approach action are
  owner-directed deviations for mobile playability and new-player
  forgiveness. The hold-station margin rule (thrust/reverse on a 90-step
  projection, the 150-unit floor) is an original mechanic — the reference has
  no player-side equivalent; the pursuit steering reuses this port's traffic
  attack AI exactly as SPEC-0018 does. Who confirmed: the owner, issue #61
  with the three recorded decisions. When: 2026-12-10.
- Space: the reference binds nothing to Space (keys.txt carries no SDLK_SPACE
  entry — FlightScreen.ts's jump-key comment records it), so the binding
  costs no parity; "Approach target" joins the port's own commands (zoom,
  abort) in the bindings table per SPEC-0012's model. Who confirmed: the
  owner ("Perhaps that can move us closer. that should be an action button
  always"), issue #61. When: 2026-12-10.
- The chase bound repurposes the reference's traffic short-range engage
  distance (AI.cpp:1613-1618, 4000) as the player assist's bound — a labeled
  reuse, not a reference behavior for the flagship. The owner chose it from
  the three options, issue #61. When: 2026-12-10.
- Asteroid locks: the reference's asteroid targeting ("Select nearest
  asteroid", keys.txt 'v') feeds its mining AI (PlayerTargetMinable,
  AI.cpp:4944-4945); this build has no player-side mining, so the asteroid
  lock serves the assist, Approach and the readout (the owner: "this also
  goes for asteroids" — asteroids/rocks per the recorded decision). When:
  2026-12-10.
- The ring's relation colours are the reference's ship-target-outline palette
  (interfaces.txt:151-157) applied to this port's ring marker — the reference
  draws an outline around the targeted ship, the port draws a ring; the
  in-range mark (solid vs dashed stroke) is the port's own.