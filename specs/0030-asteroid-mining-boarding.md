# SPEC-0030 — Asteroid interactions: mining-fire parity, board rocks, repair components, scavenging

Status: proposed — the owner's request of 2026-12-10 (issue #71), which
pre-confirms the deviation in the request itself ("Yes this brings us
somewhat out of parity, add a spec that confirms this and go"). Issue #70
(bind a key to the Board action) rides the same branch — the same
board-command area, one message. The tuning numbers are flagged in
Deviations for the owner at review.

Pin: agentic-stack@14240c0 (docs/STACK.md's recorded pin).

Parity rows: docs/PARITY.md's "Weapons: beams + projectiles" row
(REQ-0030.1 — the minable-damage default the port documented as a gap;
the fix restores the reference's rule), its "Economy: commodities,
trading, mining" row (REQ-0030.2, .6, .8 — the debris and the scavenging
are original mechanics with no reference row), and its "Flight movement +
commands" row (REQ-0030.3, .4, .5, .7, .9, .10, .11 — the board command
is keys.txt parity; the asteroid panel, the crew reading and the repair
component are original). The board key's binding-table side is the
SPEC-0012 REQ-0012.12 (Decision 12, issue #70).

Reference: endless-sky v0.11.4 (the pinned submodule):

- keys.txt:11 — "Board selected ship" 98 ('b'); Command.cpp:46-88 — the
  description strings the options screen's rows carry.
- Weapon.cpp:407-409 — "Minable damage defaults to hull damage instead of
  0": the parity fix of REQ-0030.1. The collision path is already ported
  (Engine.cpp:2501-2502 — every weapon collides with minables by default;
  :2573-2578 — the minable hit routes through the DamageProfile minable
  path; the port's hit event carries the rock's id).
- Minable.cpp:251-283 — depletion: hull below 0 explodes the rock, rolls
  every payload's drop and spawns the flotsam, and the rock leaves the
  field. The port carries this chain whole (src/game/Harvest.ts,
  FlightScreen.damageMinable); REQ-0030.2 adds cosmetic fragments beside
  it and changes nothing in it.
- data/harvesting.txt — the minable definitions: sprite, hull, the
  `payload "<Outfit>"` mineral names (the composition reveal and the
  scavenge pool).
- data/map systems.txt — the system files' `asteroids "<name>" <count>
  <energy>` lines (the six regular families: small/medium/large ×
  rock/metal) and `minables <name> <count> <energy>` lines (the
  minables a system carries — the in-system minerals).
- AI.cpp:95-105 — CanBoard: the ship board path REQ-0030.3 leaves
  unchanged (the Board button's path — SPEC-0018, the parley — SPEC-0020).
- Ship.cpp:2424-2430 — the friendly board's repair-to-undisable clamp.
  Contrast only: the repair component's +10%-of-max formula is original,
  not this clamp (the owner's "minimum required to fly" anchor is an open
  reading — REQ-0030.9, flagged).
- The reference has no asteroid boarding, no component crafting, no
  manual mining of regular asteroids and no break-up fragments — those
  are original mechanics on the owner's request, recorded in DESIGN.md
  §10.

## Requirements

Each requirement is one sentence, EARS-style (WHEN ... THE SYSTEM SHALL ...),
with its own ID. Tasks, scenarios, tests and commits cite these IDs. IDs
are never reused; a withdrawn requirement keeps its ID with a withdrawn
note; it is never deleted.

- REQ-0030.1 WHEN a weapon definition states no "minable damage" line THE
  SYSTEM SHALL default that weapon's minable damage to its hull damage
  (Weapon.cpp:407-409), so every weapon's hits chip a minable through the
  existing depletion chain — the traffic ships' stray fire included (the
  reference's CanCollideMinables default).

- REQ-0030.2 WHEN a minable is depleted THE SYSTEM SHALL shed small rock
  fragments at the depletion point beside the reference's explosion and
  flotsam drops; the fragments SHALL be cosmetic only — they drift
  outward, fade out, collide with nothing and drop nothing.

- REQ-0030.3 THE SYSTEM SHALL model the reference's "Board selected ship"
  command (keys.txt:11) as a bindable command whose default binding is 'b'
  (the SPEC-0012 REQ-0012.12, Decision 12), and WHEN the board
  command is activated — the key or the orders cluster's Board button —
  THE SYSTEM SHALL board the targeted ship through the existing board-order
  path (the CanBoard gate unchanged) when a ship is locked; ELSE, when an
  asteroid is locked, it SHALL follow REQ-0030.4; ELSE it SHALL post a
  hint naming both targets.

- REQ-0030.4 WHEN the board command is activated against a locked
  asteroid THE SYSTEM SHALL open the asteroid panel only when the flagship
  is inside the board radius — the rock's radius plus the 40-unit approach
  band, mirroring the ship board's BOARD_APPROACH_RADIUS (ShipOrders.ts).
  WHEN outside it THE SYSTEM SHALL fly the flagship to the rock by
  matching its motion: the approach matches the rock's velocity and keeps
  a closing speed toward the rock that reads the distance — fast enough to
  intercept quickly from far, gentle enough to land soft up close — and
  opens the panel when the ship has landed on the rock (the owner's
  direction, 2026-12-10 — first "should work quite similarly to how we
  match a target's trajectory for weapons lock, as well as for landing on
  a planet", then, the weapon-lock-style pursuit having proved unable to
  land on a moving rock: "it should match speed perfectly so it can land
  on it, similar to how AI attacks it, but instead keep a low speed
  towards the asteroid so its easier to land on it quickly, which is
  necessary for quickly moving asteroids", then, the fixed closing
  having proved too slow and the menu having opened at the band edge
  rather than with the ship on the rock: "the speed left to help intercept
  is too low" and "once we are 'attached' to the asteroid or 'landed on'
  it, then the menu should open"). The approach closes to the landing
  distance — the rock's radius plus a margin, the ship visibly at the
  rock — not to the board band's edge; the board command activated inside
  the board radius but outside the landing distance docks first. The ship
  lands sitting straight on the rock — its nose along the rock-ship
  radial, pointing away from the rock, the belly to the surface — not at
  whatever angle the closing approach left it (the owner, 2026-12-10: "I
  want the docking to occur by sitting straight on the comet, rather than
  on its side"); the velocity-matching steering faces the ship along the
  closing error, which on an orbiting rock reads sideways to the surface,
  so the landing seats the ship radially. Pure pursuit cannot hold a band
  around a moving rock — the ship must ride the rock's motion. The approach rides the autopilot command slot (the
  one-command rule, REQ-0018.10); any manual maneuver key, a re-press of
  the board command, the rock leaving the field or depleting, or a phase
  change ends it; the re-press cancels with a report.

- REQ-0030.5 WHEN the asteroid panel is open THE SYSTEM SHALL show the
  rock's name, its composition line (REQ-0030.6) and its actions — Make
  repair component, Mine (regular asteroids only), Cancel while a job
  runs, Close; the panel SHALL stay on screen while a job runs and SHALL
  NOT cover the flagship — the camera rides the ship at the screen's
  center, so a centered panel hides the very ship the owner is boarding
  (the owner, 2026-12-10: "the menu is PRECISELY in the middle, I can
  enver se emy ship") — anchored off-center (right of the view on wide
  screens, below the header on narrow ones); the panel SHALL NOT block
  the flight keys (the ship stays flyable — the spare-crew case); WHEN
  Escape or Close is activated THE SYSTEM SHALL leave the panel and cancel
  any running job; WHEN the panel is switched to another rock while a job
  runs THE SYSTEM SHALL post the job's end message (the crew returns; no
  component is fabricated — the review's finding 4); the star map, the
  ships menu and the parley SHALL keep the keyboard ahead of the panel.

- REQ-0030.6 WHEN the panel opens on a minable THE SYSTEM SHALL state its
  composition as the payload minerals harvesting.txt gives it; WHEN it
  opens on a regular asteroid THE SYSTEM SHALL state its type family
  (metal or rock, from the system file's asteroid name) and the in-system
  minerals that family resembles.

- REQ-0030.7 WHEN Make repair component is activated on a boarded rock THE
  SYSTEM SHALL start a job timed in engine steps whose duration reads the
  ship's crew count — one crew member (the captain alone) takes the
  owner's full 60 seconds ("1 minute"), each further crew member drops it
  asymptotically toward a 10-second floor (the owner, 2026-12-10: "if you
  have more crew, it drops down asymptotically, so its still a minimum of
  10 seconds ... if you have 300 crew, you dont magically make a repair kit
  in 0.1 seconds") — and assign exactly one crew member to it — a spare when the
  ship carries crew beyond the captain, otherwise the captain — and WHEN
  the captain is the assigned member THE SYSTEM SHALL incapacitate the
  ship (no controls, drifting, the disabled drift path) until the job
  ends; WHEN the job completes THE SYSTEM SHALL add one repair component,
  return the crew member and post a message; WHEN Cancel is activated THE
  SYSTEM SHALL stop the job without a component and return the crew
  member.

- REQ-0030.8 WHEN Mine is activated on an asteroid — a regular one or a
  minable — THE SYSTEM SHALL start a job whose duration reads the ship's
  crew count on the asymptotic shape (floor + (base − floor)/crew): one crew
  member takes the base, each further crew member drops it toward the
  2-second floor. The base reads the rock's hardness: a regular asteroid
  takes 30 seconds ("it starts with 30", the owner, 2026-12-10); a minable's
  base scales with the hull — the damage taken to break it that
  harvesting.txt gives — over the mine rate, so the soft rocks are quick and
  the hard ones slow in proportion (the owner, 2026-12-10: mining "should
  also work for mineable asteroids as a more sustainable way of mining them,
  but it should be scaled depending on how hard the asteroid itself is ...
  silicon is quick, but e.g. uranium takes proportionally just as long as
  the amount of damage taken to break these asteroids would in EndlessSky").
  Mining a minable is the sustainable way to work it — blasting a rock up
  is the wasteful path (the owner, 2026-12-10: "simply destroying them is
  wasteful"). WHEN the job completes on a minable THE SYSTEM SHALL run the
  mining economy (REQ-0030.15): a random yield × crew of the rock's
  composition — every job succeeds, the waiting never comes away empty —
  the climb making the next job dearer. WHEN the job completes on a
  regular asteroid THE SYSTEM SHALL roll the scavenge chance (25%): on
  success it SHALL add one unit, preferring the in-system minerals its
  family resembles, else any in-system mineral at random. Either way the
  yield lands through the harvested-outfit path, writes the harvested
  record and posts what came up; anything mined beyond the hold's fit
  SHALL be jettisoned into space as drifting flotsam at the rock —
  recoverable like any other drop, never left in the rock (the owner,
  2026-12-10: "anything mined beyond cargo capacity gets thrown into
  space as jettison"); on a regular asteroid's failed scavenge roll it
  SHALL post that the rock yielded nothing workable.

- REQ-0030.9 WHEN the ship carries at least one repair component and its
  hull is below maximum THE SYSTEM SHALL offer a repair action on the
  flight HUD; WHEN it is activated THE SYSTEM SHALL consume one component
  and restore 10% of the ship's maximum hull, capped at the maximum (the
  owner, 2026-12-10: "+10% for each further repair made", one kit per
  attempt). The owner's "max repair to minimum required to fly the ship
  +10%" anchor — whether the restore is also bounded by the ship's minimum
  flyable hull (the disable threshold) — is an open reading, flagged.

- REQ-0030.10 THE SYSTEM SHALL read the flagship's crew as its hull's
  required crew, minimum one (the captain — the pilot), the spare crew
  being the difference; repair components SHALL persist in the save as an
  optional field (a blob without it reads 0, the harvested block's
  pattern).

- REQ-0030.11 WHEN the boarded rock leaves the field, or WHEN the ship
  begins landing, hyperspace or a jump, or is destroyed, THE SYSTEM SHALL
  cancel any running job and close the panel; a job is anchored to its
  rock, not to distance — the rock's own drift never cancels it (minables
  ride their ellipses and the field steps every frame; a distance rule
  would cancel jobs within seconds on drift alone). A minable depleted
  while its panel is open leaves its body behind until the panel closes
  (REQ-0030.13), so depletion alone no longer ends a job.
- REQ-0030.12 WHILE the panel is open on a rock, THE SYSTEM SHALL tie the
  ship to that rock: every engine step the ship rides the rock's motion —
  its velocity matches the rock's per-step velocity (the regular drift,
  the minable's ellipse motion), so the ship does not drift off the rock
  (the owner, 2026-12-10: "it doesnt actually tie my ship to the
  asteoird!!! a menu opens and my ship just sits there, drifting"), and
  the field's wrap jump — which is not in the rock's velocity, a regular
  asteroid's position jumping at the edge while its drift stands — shifts
  the ship's position by the jump's excess, so the ship warps with the
  rock (the reference's field repeats every WRAP = 4096, AsteroidField.h's
  tiling; the port keeps the periodicity in its centered square,
  docs/LIMITS.md). The attach step stops the relative closing: the ship
  comes to rest on the rock as the menu opens. Thrust and turning stay
  free while boarded — the view applies them on top, and the match
  re-reads the rock's velocity each step. An unmanned job (REQ-0030.7)
  carries the ship with the rock instead of bleeding it to a stop. The
  tie ends when the panel closes.
- REQ-0030.13 A minable depleted while its panel is open SHALL NOT leave
  the field while boarded: its payload drops once as flotsam, its body
  stays in the field inert (out of collisions and targeting), any running
  job continues on its own rules and the panel stays open; WHEN the panel
  closes, THE SYSTEM SHALL let the ordinary departure take the body.
- REQ-0030.14 THE SYSTEM SHALL keep the board command reachable on every
  control surface: the key, the orders cluster's Board button — which the
  orders row shows for an asteroid lock as well, the ship orders disabled
  there (they need a ship, REQ-0018) — and the touch controls' Board
  button, the touch path to the command (the Approach button's pattern,
  SPEC-0027 REQ-0027.12). The review's blocking finding (2026-12-10) is
  what this requirement closes: the row hid for asteroid locks, so the
  button surface the spec and the docs promised never rendered for a
  rock, and touch had no Board button at all.

- REQ-0030.15 Mining a minable is a per-rock economy (the owner's
  2026-12-10 redesign, amended twice the same day after his live tests —
  "the waiting and getting nothing is somewhat annoying ... the yield,
  not the chance of getting one, should be random" — then the dice shape:
  "a roll, like a DND, but if with 100 crews, you get 100 rolls, with a
  chance of the amount of rocks per crew member being e.g. 0-12. But the
  total yield is of course capped, and with 100 crew, each crew member
  has a smaller chance ... a function to reduce effectiveness, so yield
  starts rising asymptotically, and more than 50 crew makes the 50th
  crew member only add 50% or so of what a new crew member did compared
  to having just 1 crew"): every mining job succeeds — no roll decides
  whether the crew comes away empty — and the yield is dice: each crew
  member rolls one die (MINE_ROLL_MIN..MINE_ROLL_MAX, 0..12), scaled by
  the member's position effectiveness — the first member reads full,
  effectiveness halves every MINE_CREW_HALF_LIFE (49) members, so the
  50th member adds ~50% of the first and the total rises asymptotically
  (the effectiveness sum converges) instead of with the crew count. The
  job's yield is the sum, floored, capped by the rock's remaining
  value; a member may roll 0 and a whole crew may come away empty
  (units 0, the rock NOT worked out — the crew re-rolls, no climb without
  a yield). The total yield value any one rock gives is capped at 2×
  yottrite — 400,000 credits, "the value of mining 2 yottrite" — so a
  common rock yields a large amount (silicon, 400/unit: 1000 units) but
  never more value than the rarest; the deposit tracks value, so a
  mixed composition draws off the same cap. Each yielded chunk makes the
  next job dearer — ×1.2 and +1 s per chunk, applied after the crew
  scaling so a big crew cannot divide the climb away ("successful yields
  will make it harder to then mine more from the rock ... asteroids
  naturally deplete"). Hardness still reads in the job's time (the
  hull over the mine rate — REQ-0030.8). When the rock's value is
  spent it reads worked out: no further yield. The 3-crew target holds:
  ~50 silicon "relatively easily" in a few quick jobs.

- REQ-0030.16 Each rock carries its mined state — the chunks mined (the
  climb) and the value left — while the ship is in-system: re-boarding the
  same rock reads the state on (the owner, 2026-12-10: leaving and coming
  back does not pause the game, "and thus is risky"). A planet landing or
  hyperspace travel — both advance time — resets every rock's state; so
  does a new system's scene arriving. WHEN the ship lands on an asteroid
  THE SYSTEM SHALL lock the panel's actions — craft and mine — for five
  seconds (BOARD_LOCKOUT_SECONDS, the owner: "a 5-second lockout after
  landing on an asteroid before we can even do anything at all"): the
  buttons disabled and the countdown posted, the landing systems settling.
  The close and cancel stay reachable — trapping the ship aboard for five
  seconds is not the reading, flagged for the owner.
  (Withdrawn — SPEC-0034 REQ-0034.1: the owner's 2026-12-11 reversal,
  "Landing on asteroids should be instantaneous, not a 5 second timer".
  The lockout sentence is withdrawn; the mined-state sentence above
  stands. The ID is kept per the template, never deleted.)

## Scenarios

Each scenario is GIVEN-WHEN-THEN, cites a requirement ID and the test that
executes it. Human review time goes to this section, not the code.

- Scenario: every weapon chips a minable (REQ-0030.1; test
  src/game/Weapons.test.ts)
  GIVEN a weapon whose definition states hull damage and no minable
  damage line
  WHEN the definition parses
  THEN the spec's minableDamage equals its hullDamage; WHEN a hit lands on
  a minable the existing chain depletes it and drops its payload (the
  Harvest.test.ts depletion tests, unchanged).

- Scenario: depletion sheds fragments (REQ-0030.2; test
  src/game/AsteroidOps.test.ts)
  GIVEN the fragment spawn at a depletion point
  WHEN the fragments step
  THEN they drift outward within the recorded speed band, shrink into the
  recorded scale band and expire within the recorded lifetime band; the
  module touches no collision list and spawns no drops.

- Scenario: the board key reaches ship, rock and nothing (REQ-0030.3,
  REQ-0030.4; tests src/game/KeyBindings.test.ts,
  src/game/AsteroidOps.test.ts, e2e/key-bindings.spec.ts)
  GIVEN the binding table
  WHEN it is read
  THEN the board row exists with the default 'b' (keys.txt:11) and reset
  restores it; GIVEN the dispatch decision
  WHEN a ship is locked THEN the board-order path engages (the CanBoard
  gate as the Board button carries it); WHEN an asteroid is locked inside
  the board radius THEN the panel opens, and outside it the too-far hint
  posts; WHEN nothing is locked THEN the hint names both targets. The e2e
  leg (fast tier) presses 'b' with no lock in the browser and reads the
  hint — the browser-bound property is the real key event through the
  dispatch path.

- Scenario: the board command flies the ship to a locked rock (REQ-0030.3,
  REQ-0030.4; test e2e/key-bindings.spec.ts's boarding-approach leg)
  GIVEN a rock locked outside the board radius
  WHEN the board command is activated
  THEN the ship matches the rock's motion — its velocity plus a low
  closing speed toward the rock — and the panel opens on arrival inside
  the radius; GIVEN the approach running WHEN a manual maneuver key is
  pressed THEN the approach cancels and the panel stays closed.
- Scenario: the approach lands on a moving rock (REQ-0030.4; tests
  src/game/AsteroidOps.test.ts's convergence pins — the owner's complaint
  that the weapon-lock-style pursuit "can never land" on an orbiting or
  fast-moving rock; a straight-line pin and an orbiting-rock pin whose
  velocity direction curves every step)
  GIVEN a rock moving fast enough that pure pursuit never closes the gap
  WHEN the boarding approach steers the flagship
  THEN the flagship's velocity converges on the rock's plus the closing
  component, the gap shrinks at the closing speed, and the ship reaches
  the board band — the approach never rams and never gives up.
- Scenario: the panel's composition (REQ-0030.5, REQ-0030.6; test
  src/game/AsteroidOps.test.ts)
  GIVEN a minable whose payloads are Copper
  WHEN its composition line is built
  THEN it names Copper; GIVEN a "medium metal" rock in a system carrying
  iron and silicon minables
  WHEN the line is built
  THEN it names the metal family and the metal minerals in-system (Iron)
  as the resembles; the panel's DOM itself (layout, buttons, the progress
  read) is for the owner's eyes, as FlightScreen.test.ts's header states.

- Scenario: a captain-only job incapacitates the ship (REQ-0030.7,
  REQ-0030.10; test src/game/AsteroidOps.test.ts)
  GIVEN a flagship whose required crew is 1
  WHEN the craft job starts
  THEN the captain is the assigned member and the ship reads incapacitated
  (the drift path, no controls); GIVEN a required crew of 3
  WHEN the job starts
  THEN a spare is assigned and the ship stays flyable; WHEN the job
  completes the component count rises by one and the crew returns; WHEN
  Cancel runs instead the count is unchanged and the crew returns.

- Scenario: the job time reads the crew count (REQ-0030.7, REQ-0030.8;
  test src/game/AsteroidOps.test.ts)
  GIVEN a craft job at one crew member
  WHEN the duration is read
  THEN it is the owner's full minute, and each further crew member drops it
  asymptotically toward the 10 s floor (the mine job: 30 s down to a 2 s
  floor) — the floor holding at any crew count, never a fractional second.

- Scenario: the scavenge roll (REQ-0030.8; test src/game/AsteroidOps.test.ts)
  GIVEN a "small metal" rock and a system carrying iron and silicon
  minables
  WHEN the mineral pick runs with a seeded source
  THEN an iron-family mineral is chosen while the system carries one, and
  the silicon pick only when no metal mineral is in-system; WHEN the
  chance roll fails, or the system carries no minables, the outcome is
  the nothing-workable message; the unit lands through the harvested-outfit
  path and the harvested record is written on success — anything beyond the
  hold's fit is jettisoned into space as flotsam, never left in the rock.

- Scenario: mining a minable — the sustainable way, timed by hardness
  (REQ-0030.8, REQ-0030.15; test src/game/AsteroidOps.test.ts)
  GIVEN a minable whose hull harvesting.txt states (silicon 360, uranium
  2880)
  WHEN its mine job's duration is read
  THEN the base is the hull over the mine rate (silicon quick at 6 s,
  uranium proportionally longer at 48 s), crew dropping it toward the floor
  as ever; WHEN it completes it yields a random amount × crew of the
  rock's own composition minerals (not the family pool), every job
  succeeding; and the rock is worked by value, not blasted — blasting it
  is what destroys it.

- Scenario: the mining economy — dice yield, crew effectiveness, climb, cap
  (REQ-0030.15; test src/game/AsteroidOps.test.ts)
  GIVEN the value cap of 400,000 credits (2× yottrite)
  WHEN a rock's deposit is read THEN a silicon rock allows 1000 units, a
  uranium rock 80, a yottrite rock 2 — the common rock giving more units
  but never more value; GIVEN a crew
  WHEN the job's yield is read
  THEN each member rolls a die (0..12) scaled by its position
  effectiveness — the first member full, halving every 49 members so the
  50th adds ~50% of the first and the total rises asymptotically — summed,
  floored, capped by the value left; no roll decides whether the crew
  comes away empty (a whole crew may roll 0: units 0, the rock not worked
  out, no climb); GIVEN chunks already mined
  WHEN the next job's time is read THEN it has climbed ×1.2 and +1 s per
  chunk after the crew scaling; WHEN the value is spent the rock reads
  worked out: no further yield. The 3-crew target holds: ~50 silicon in a
  couple of jobs under a minute.

- Scenario: the rock remembers, time resets (REQ-0030.16; test
  src/game/AsteroidOps.test.ts for the state; the view's resets ride the
  verify-web-work pass. The lockout leg is withdrawn — SPEC-0034
  REQ-0034.1: landing is instantaneous and the actions enable at once;
  e2e/key-bindings.spec.ts's boarding leg carries the new assertion.)
  GIVEN a rock mined while in-system
  WHEN the ship re-boards it THEN the climb and the value left read on;
  WHEN the ship lands on a planet or jumps THEN every rock's state resets
  (time advanced).

- Scenario: a component repairs the hull (REQ-0030.9; test
  src/game/AsteroidOps.test.ts, src/game/SaveLoad.test.ts)
  GIVEN a hull at half its maximum and one component
  WHEN the repair action runs
  THEN the hull rises by 10% of the maximum, capped at it, and the count
  drops by one; GIVEN a save blob without the field
  WHEN it loads
  THEN the component count reads 0 (the harvested block's pattern).

- Scenario: the board command's surface reaches every control (REQ-0030.3,
  REQ-0030.14; test src/ui/TouchControls.test.ts for the callback,
  e2e/mobile.spec.ts for the touch button's thumb leg, and the review
  artifact for the row's asteroid-lock visibility the owner's eyes confirm)
  GIVEN an asteroid lock within the board radius on a touch device
  WHEN the touch Board button is tapped
  THEN the rock's panel opens — the same decision the 'b' key and the
  orders cluster's Board button share; GIVEN an asteroid lock on desktop
  THEN the orders row shows the Board button with the ship orders disabled
  and titled as ship orders.
- Scenario: the tether carries the ship with its rock (REQ-0030.12; test
  src/game/AsteroidOps.test.ts for the wrap-jump delta; the view's
  application rides the verify-web-work pass)
  GIVEN the panel open on a rock that moves or wraps
  WHEN the field steps
  THEN the ship's position advances by the rock's per-step displacement —
  drift, ellipse or the 4096 wrap jump — while thrust and turning stay
  free; the unmanned job carries the ship with the rock instead of
  stopping it; closing the panel ends the coupling.
- Scenario: a depleted boarded rock stays aboard (REQ-0030.13; test
  src/game/AsteroidOps.test.ts for the departs decision; the deferral
  rides the verify-web-work pass)
  GIVEN the panel open on a minable
  WHEN the minable is depleted
  THEN its payload drops once as flotsam, its body stays in the field
  inert, any job continues and the panel stays open; closing the panel
  lets the ordinary departure take the body.
- Scenario: jobs end with their rock (REQ-0030.11; test
  src/game/AsteroidOps.test.ts)
  GIVEN a running job
  WHEN the rock is depleted or leaves the field, or the ship lands, jumps,
  enters hyperspace or is destroyed
  THEN the job cancels and the panel closes; WHEN the rock drifts beyond
  the board radius while the job runs
  THEN the job continues (the anchor rule above).

## Tasks

- [x] src/game/Weapons.ts — the minable-damage default (hull damage when
      the line is unstated); the FlightScreen gap comment retires with it
      (REQ-0030.1)
- [x] src/game/AsteroidOps.ts — the pure mechanics: the job state and its
      step/cancel, the crew assignment and the incapacitated reading, the
      family table and the scavenge pick, the composition lines, the
      board-radius gate, the repair application, the fragment spawn/step
      (REQ-0030.2, .4, .6, .7, .8, .9, .11)
- [x] src/game/KeyBindings.ts — the board command: the table row and the
      'b' default (REQ-0030.3; the SPEC-0012 REQ-0012.12)
- [x] src/ui/FlightScreen.ts — the board dispatch (key and Board button),
      the panel DOM and its keyboard precedence, the job stepping beside
      stepCaptainRepair, the incapacitated drift, the HUD repair action,
      the help line, the close-on-transition hooks (REQ-0030.3, .5, .7,
      .8, .9, .11)
- [x] src/game/PlayerInfo.ts + src/game/SaveLoad.ts — the repair-component
      count and its save round-trip (REQ-0030.10)
- [x] src/style.css — the panel and its buttons (REQ-0030.5)
- [x] docs — DESIGN.md §10 rows, the LIMITS.md entries (the B and V key
      gaps, the orders bullet, the mining-hold bullet), the PARITY.md rows
      (all REQs)
- [x] tests — the files below
- [ ] src/game/AsteroidOps.ts + src/ui/FlightScreen.ts — the tether (the
      per-step positional coupling, the wrap jump carrying the ship with
      the rock, the unmanned drift carrying it) and the boarded rock's
      deferral (depletion departs at close, not at depletion)
      (REQ-0030.12, .13)
- [x] FlightScreen + TouchControls + style.css — the board command's
      surfaces: the orders row shows for an asteroid lock (the ship orders
      disabled and titled, the Board button carrying the engageable gate),
      the touch Board button, the help lines; the mobile e2e thumb leg
      (REQ-0030.14 — the review's blocking finding)
- [x] FlightScreen + AsteroidOps — the boarding approach: the autopilot's
      'board' mode, the cancels of REQ-0030.4; the steering as amended
      2026-12-10 — boardApproachSteer matches the rock's velocity and keeps
      a distance-read closing speed (boardClosingSpeed: fast to intercept,
      gentle to land); the approach lands the ship on the rock (LAND_HOLD —
      the rock's radius plus the ship's) and the panel opens on landing,
      the board command inside the radius docking first; the tether as
      amended — stepTethered ties the ship to the rock (velocity match +
      wrap-jump shift, no drift); the switch-cancel message (REQ-0030.5,
      the review's finding 4); the panel off-center so the ship stays
      visible (REQ-0030.5); the e2e boarding-approach leg, the convergence
      and real-field pins, the tether and closing pins
- [x] FlightScreen + AsteroidOps — the owner's live-pass amendments
      (2026-12-10): the docking seat — the ship lands sitting straight on
      the rock (nose along the rock-ship radial, away from it), not at the
      approach's oblique angle (REQ-0030.4); the job times read the crew
      count — jobSeconds' floor + (base − floor)/crew, the craft job 60 s
      to a 10 s floor, the mine job 30 s to a 2 s floor (REQ-0030.7, .8);
      the repair component restores +10% of max hull per kit, the
      "minimum required to fly" anchor an open reading (REQ-0030.9); the
      docking-seat and crew-scaling pins, the repair pin updated
- [x] FlightScreen + AsteroidOps — mining minables (the owner's
      2026-12-10 ask): the Mine action reaches a minable as well as a
      regular asteroid; a minable's mine time reads its hardness — the hull
      harvesting.txt states over the mine rate (MINE_HULL_RATE 60, so every
      served hull lands on a clean integer: silicon 6 s, uranium 48 s) —
      and it yields the rock's own composition (pickMineableMineral), never
      depleting it (the sustainable way to work a minable); the hull-scaled
      timing and composition pins
- [x] FlightScreen + AsteroidOps — the mining-economy redesign (the
      owner's 2026-12-10 greenlight): the per-rock value cap (400,000 —
      2× yottrite), the hardness-scaled chance roll, the chunk per success,
      the ×1.2 + 1 s climb after crew scaling, the per-rock mined state
      (carried across re-boarding, reset by landing/hyperspace/new scene),
      the 5-second boarding lockout, and the jettison of mined overflow
      into drifting flotsam (REQ-0030.8, .15, .16); the economy pins
- [x] AsteroidOps — the owner's live-test amendment (2026-12-10): "the
      waiting and getting nothing is somewhat annoying" — the chance roll
      is gone; every mine job succeeds and the YIELD is the random: a
      uniform 8..16 units per crew member × the ship's crew, capped by the
      value left (REQ-0030.15); the cap, the climb and the per-rock state
      stand; the yield pins replace the chance pins — pure logic, no e2e
      (the owner: "this is entirely testable without e2e tests")
- [x] AsteroidOps — the owner's dice amendment (2026-12-10): "a roll, like
      a DND, but if with 100 crews, you get 100 rolls ... a function to
      reduce effectiveness, so yield starts rising asymptotically, and more
      than 50 crew makes the 50th crew member only add 50% or so of what a
      new crew member did" — each member rolls a die (0..12) scaled by its
      position effectiveness (halving every 49 members; the 50th reads
      exactly 50%), the total rising asymptotically; a whole crew may roll
      0 (empty-handed, not worked out, no climb) (REQ-0030.15)

## Tests

- src/game/Weapons.test.ts — REQ-0030.1 (the default parse; the pins that
  recorded the old default-0 gap update with it).
- src/game/AsteroidOps.test.ts — REQ-0030.2, .4, .6, .7, .8, .9, .11, .12,
  .13, .15, .16 (the fragment bands, the radius gate, the composition
  lines, the job completion/cancel and the crew assignment, the scavenge
  pick and chance, the repair cap, the interruption rules, the tether delta
  across a wrap jump, the departs decision, the mining economy — cap,
  random yield × crew, climb, depletion — and the lockout constant).
- src/game/KeyBindings.test.ts — REQ-0030.3 (the board row, the 'b'
  default, the reset) with the SPEC-0012 amendment.
- src/game/SaveLoad.test.ts — REQ-0030.10 (the round-trip; the blob
  without the field reads 0).
- e2e/key-bindings.spec.ts — REQ-0030.3 (the fast-tier leg above; the
  tier-law comment rides the test per SPEC-0028). The boarding leg's
  countdown-and-disable assertions are withdrawn with the lockout
  (SPEC-0034 REQ-0034.1) — the leg now asserts the instant actions and
  the working ring there.
- The panel's DOM drawing needs the owner's eyes (the FlightScreen.test.ts
  philosophy): the verify-web-work pass covers it before review.

## Deviations

- DESIGN.md §10 rows (proposed here, status flips at review):
  1. The asteroid panel — board a rock for its composition, craft repair
     components on a crew timer, scavenge regular asteroids by hand. The
     reference has no row for any of it: its asteroids are scenery or
     shootable minables, full stop. The owner asked for the mechanic and
     pre-confirmed the deviation in the request ("add a spec that confirms
     this and go", 2026-12-10).
  2. The break-up fragments — the reference deletes the depleted minable
     with its explosion and flotsam (Minable.cpp:251-283); the owner
     asked to see rocks break into smaller rocks. The fragments are
     visual only: no collision, no drops, the reference chain untouched.
  3. The board key's asteroid extension — the reference's 'b' is
     ship-only ("Board selected ship", keys.txt:11); the port's board
     command also boards a locked rock inside the board radius. The ship
     path is unchanged.
  4. The tether and the boarded rock's persistence — the reference has no
     boarding at all, and its depleted minables leave the field with their
     explosion (AsteroidField.cpp's Step erases them); the owner asked for
     the ship to drift with its rock — the field's 4096 wrap kept (the
     reference tiles it, AsteroidField.h; the port keeps the periodicity
     in its centered square) and the wrap jump carrying the ship with the
     rock — and for a boarded rock never to vanish mid-job (the owner's
     decision 2026-12-10, the decision page).
- The crew reading is minimal and scoped: crew = the hull's required crew
  (minimum 1 — the captain), spare = the difference, no hired-crew model.
  Issue #32's crew vision (roles, food, rumors, the Ebon Hawk layer)
  stays research and unscheduled; the owner's 2026-12-10 message describes
  exactly this mechanic ("Only spare crew can make such things … if its
  just the captain (you) it will mean the ship is temporarily
  incapacitated") and is the explicit go-ahead #32 demands, scoped to it.
  The parley's existing crew note (SPEC-0020 — "no crew model to receive
  them") stands.
- No material consumption: a component costs its craft time (crew-scaled,
  below) and the crew assignment, nothing else — the owner listed those
  costs and no rock quantity; the rock is the workplace. Flagged for the
  owner: if rocks should deplete into crafting, the minable's hull is the
  material pool ready to read.
- Tuning numbers, the owner's to adjust at review: the craft job is the
  owner's stated 1 minute at one crew member, dropping asymptotically to a
  10 s floor with more crew (the owner's 2026-12-10 amendment); the mine
  job starts at 30 s and floors at 2 s on the same shape; the scavenge
  chance (25%), the harvest (1 unit — "small chance, small harvest" are the
  owner's words, the numbers ours), the repair (+10% of max hull per kit,
  the "minimum required to fly" anchor an open reading), the
  board radius (rock radius + 40, mirroring BOARD_APPROACH_RADIUS) and
  the fragments (3, scale 0.3-0.5, 2.5-4 s) are the port's picks. The
  family table: the eleven metal minerals (Aluminum, Copper, Gold, Iron,
  Lead, Neodymium, Platinum, Silver, Titanium, Tungsten, Uranium) read
  metal; Silicon and Yottrite read rock.
- Future, recorded not built: the owner's note that manual interaction
  (3D, cockpit movement, EVA — the X3/X4 manner) could later replace the
  panel's buttons.