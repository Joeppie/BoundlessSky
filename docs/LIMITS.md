# Limits — what this milestone does not model

Everything in this file is a known, deliberate shortfall of the current milestone. The
rule: a limit is either **hidden, not faked** (a panel/button that doesn't exist) or
**labeled** (a screen says so on screen). Nothing in the UI pretends to do something
the code does not. Code comments at each site carry the same note — this doc is the
index of them. The per-subsystem parity state (reference module → TS module → state →
verifier) is indexed in [PARITY.md](PARITY.md).

## The flight view (Milestone 2 — in progress)

The flight view runs the reference's movement, autopilot and jump models,
reverse-engineered from `endless-sky/source/Ship.cpp` (DoMovement,
DoInitializeMovement, DoHyperspaceLogic, DoLandingLogic, InertialMass,
DragForce, Drag, TurnRate, Acceleration, MaxVelocity, CanLand,
IsReadyToJump), `endless-sky/source/AI.cpp` (MoveTo, StoppingPoint,
TurnToward, Stop, PrepareForHyperspace, the autopilot command model),
`endless-sky/source/System.cpp` (CalculatePeriods, SetDate),
`endless-sky/source/AsteroidField.cpp` and `Minable.cpp` (the field steps).
Plays at full speed — no time scaling — fixed 60 Hz engine steps (the
reference locks its game loop to 60 FPS), momentum, planets at their real
orbital positions, animated asteroids.

- **Fixed 60 Hz steps** — position integrates `velocity` per step
  (`position += velocity`), velocity in units/step (units/second = ×60).
- **Angles are in degrees, clock orientation** (0 = up, clockwise positive),
  y down — matching the reference's Angle class.
- **The full movement derivation chain** — `InertialMass = Mass /
  inertiaReduction`; `Acceleration = thrust / InertialMass ×
  accelerationMult`; `TurnRate = turn / InertialMass × turnMult`;
  `DragForce = (drag / dragReduction) / InertialMass`, clamped to 1;
  `MaxVelocity = thrust / Drag()` where `Drag = min(drag/dragReduction,
  InertialMass)`. All values come from the ship's **aggregated attributes**
  (base attributes + installed outfits × count — the reference's
  `Outfit::Add` model), so inertia-reduction / drag-reduction / acceleration-
  multiplier / turn-multiplier outfits are honored.
- **Not modeled: afterburner, crew scaling, energy/heat gating** — the
  reference's `CrewAcceleration`/`CrewTurnRate` scale with the crew ratio (a
  fully crewed ship: ratio 1 — the milestone's player ships always are);
  `NeedsEnergy()` drift-stop and the thrust/turn resource costs need the
  resource model (Milestone 3+); afterburner thrust likewise.
- **Turning** — applied before thrust, at the ship's real turn rate.
- **Thrust** — accelerates along the facing direction. **Reverse**
  accelerates backward along the facing direction (the milestone ships have no
  reverse thruster — a Reverse command is ignored, as in the reference).
- **Drag is applied ONLY while thrusting/reversing**:
  `dragAcceleration = acceleration − velocity × dragForce × accelerationMult`,
  scaled by `0.5 × (1 + dot(thrust̂, draĝ))` so drag cannot push the ship
  into a direction it did not aim for. **No drag while coasting** — the ship
  keeps its momentum forever, exactly like the reference.
- **The command model is the reference's** (Engine.cpp key handling +
  AI.cpp's autopilot): the defaults are the reference's keys.txt letters
  for the modeled commands (issue #25 / SPEC-0029) — W/Up thrust, S/Down
  reverse, A/D turn, with WASD kept alongside the arrows as the port's
  aliases (the recorded deviation, DESIGN.md §10: the reference binds the
  arrows alone, keys.txt:2-4/:6, and strict parity would leave W/S/D/A
  dead — the port models none of the reference's W/S/D/A commands);
  **Shift+S** is
  the STOP command (the reference's shift+BACK, Engine.cpp:2229-2246 —
  the port's Shift+Down matches it; Shift+S is a recorded extra) — the
  reference's Stop order
  runs until the ship is stopped (turn around + thrust, or reverse if that is
  faster), with the Full-Stop fudge. **The Stop order always completes**
  (issue #43 / SPEC-0022): the reference's close window (TurnToward,
  AI.cpp:2583) and its limit gate (AI.cpp:2690-2691) can leave the stop
  command idle at low speed — no turn, no thrust — and the reference freezes
  there (v0.11.4 and upstream master alike); this build commands the
  withheld thrust/reverse where the reference idles on a full stop,
  completing through the reference's own STOP fudge. Deviation confirmed by
  the owner 2026-12-09 (keep the fix) — DESIGN.md §10. The held **S/Down reverse key runs the
  same AI::Stop orientation logic while the ship moves** (AI.cpp:2678-2740 —
  the forward vs reverse-thruster timing comparison takes the faster; a ship
  already facing retrograde stops with its forward engine), then latches to
  plain reverse thrust at rest (the owner's request, 2026-12-06); without
  the latch a held key oscillates around zero. **Clicking a planet targets
  it** (the reference's orbit-view click sets the flagship's target stellar);
  clicking the targeted planet again, **double-clicking** a planet, or
  **L**, issues the LAND command — the landing autopilot (`MoveToPlanet`:
  radius = planet radius, slow 1.0) and the landing engages the moment
  `CanLand()` is true (speed < 1.0 units/step within the planet's sprite
  radius). The descent carries CanLand's full gate over the departure
  planet, plus a **takeoff grace**: no landing on the planet you left until
  you have flown clear of its radius — this build's stand-in for the
  reference's zoom-window CannotAct gate (Ship.cpp:1758-1761/:2968-2975),
  per the owner's takeoff report (a click-again right after takeoff used to
  land instantly). **Pointer scheme** (owner's report): a brief press is a
  tap (a click, never steering judder — 220 ms / 8 px threshold); holding
  off a planet, ship or asteroid turns toward the pointer only (desktop
  mouse and one touch finger — thrust stays W/Up or the two-finger gesture,
  the owner's); asteroids are excluded from steering and clickable (a
  selection marker — this build has no player-side mining surface to feed,
  unlike the reference's NEAREST_ASTEROID). **Any manual thrust/turn key
  cancels the autopilot** (the reference's `ShouldCancelAutopilot`) — the
  target stays. Not modeled: AUTOSTEER (auto-turn toward the target) and the
  map-panel travel-destination flow (the reference sets travel destinations
  from the star map; here the orbit-view click sets the target directly).
- **The keys.txt binding gaps** (issue #25 fork 4 / SPEC-0029 — bind each
  command when its command is modeled; until then the key stays unbound or
  inert) — the reference's keys.txt binds commands this build does not
  model, and their keys carry nothing here: R — Select nearest hostile ship
  (keys.txt:16; inert since SPEC-0006, the command is not modeled); H, F,
  Y, G, U, Z — the fleet orders (keys.txt:29-34; no escorts — H is freed
  by the hail move to T, Z rides the port's zoom-out); E — Auto steer
  (keys.txt:5; the AUTOSTEER gap above); Q / W — fire / select secondary
  weapon (keys.txt:8-9; no secondary weapons — W is the forward-thrust
  alias); S — Scan selected ship (keys.txt:13; the SCAN_CARGO NPC event
  exists (src/game/NPC.ts) but no scan key — S is the reverse-thrust
  alias); V — Select nearest asteroid (keys.txt:17; asteroid selection
  rides the click and the board surface of SPEC-0030 — the
  nearest-asteroid key itself stays unbound); D — Deploy / recall fighters (keys.txt:18;
  no player fighters — fighters are traffic-only, #23 — D is the
  turn-right alias); A — Fire afterburner (keys.txt:19; afterburner is not
  modeled — A is the turn-left alias); C — Toggle cloaking device
  (keys.txt:20; no cloaking — the bullet above); I — View player info
  (keys.txt:22; the info surface exists — the planet-side panel and the
  in-flight ships menu on Esc — but carries no separate flight key); / —
  View message log (keys.txt:23; no message log); F11 — Toggle fullscreen
  (the FullscreenButton chrome carries it on touch; no key); Caps Lock /
  P / F3 — fast-forward, pause, performance info (the flight view runs at
  a fixed 60 Hz with no time scaling); F1 — Show help (the help toggle
  button carries it; no key); Mouse turning (hold) (keys.txt:35; the
  pointer-hold gesture turns the ship — the owner's pointer scheme above —
  but the reference's held-mouse command carries no key). The port's own
  bindings keep their keys with no reference counterpart: zoom X / + / =
  and Z / − (flight and map), the extra Shift+S stop (the reference's STOP
  is shift+BACK only, Engine.cpp:2229-2246 — Shift+Down matches it), and
  approach on Space (SPEC-0027 — keys.txt binds nothing to Space).
- **Ship orders (the AI command buttons, issue #26 / SPEC-0018)** — with a
  ship targeted, the HUD's orders cluster offers **Destroy**,
  **Incapacitate** and **Board**: the ship's AI flies the order without
  manual input (any maneuver input cancels it, the autopilot's cancel rule).
  Destroy pursues and fires automatically until the target is destroyed (the
  reference's FIGHT order's finish-off semantics for a disabled target,
  AI.cpp:608-612); Incapacitate fires until the target is disabled, then
  ceases fire and holds; Board carries the reference's CanBoard gate
  (AI.cpp:95-105) reduced to what this build models, flies to the target
  (the board order's MoveTo, AI.cpp:2054), runs the reference's docking
  maneuver inside distance 50 / relative speed 1 and initiates inside
  distance 10 (Ship.cpp:5662-5700). Beyond the reference (it never
  auto-flies the player's ship in combat — the owner's feature, issue #26):
  the pursuit reuses this port's traffic attack AI (src/game/TrafficCombat.ts
  — lead point, MoveToAttack, the facing-based fire gate). Not modeled:
  CanBoard's "stranded" arm (NeedsFuel || NeedsEnergy — no fuel/energy model,
  so the gate reads "disabled"); the friendly board's fuel/energy transfer
  (Ship.cpp:2431-2456 — the hull repair and the disabled clear are,
  Ship.cpp:2424-2430); and boarding combat (the reference's enemy-arm
  outcome after initiation, Ship.cpp:2465-2507 — the order ends at
  initiation and reports the boarding, and issue #31's parley opens over
  it, the entry below). The orders ride the buttons and the board command:
  board is modeled as a bindable command — 'b', keys.txt:11 "Board selected
  ship" (issue #70 / SPEC-0012 REQ-0012.12) — pressing B issues the Board
  order with the button's gates and refusal messages, and the Board
  button's keycap reads the live binding; with an asteroid locked, the
  same key and button board the rock instead (the asteroid panel — the
  entry below, SPEC-0030), and on a touch device the touch Board button
  carries the same decision (SPEC-0030 REQ-0030.14). Destroy and
  Incapacitate are port-side orders
  with no reference command (issue #26's UI note: "Keys optional") and
  stay buttons-only.
- **Boarding parley (issue #31 / SPEC-0020)** — boarding a disabled enemy
  opens a parley surface (paused over the flight view): the player demands
  tribute with the promise to leave the target alone, and the target either
  acquiesces (lone) or refuses (allies of its government alive and well in
  the system). This is an original mechanic — the reference has no
  ransom/parley (boarding is combat; hailing an enemy is a hail) — so its
  shape is the spec's, not the reference's: the tribute is randomised among
  credits (the account), crew (reported — **no crew model to receive them**;
  the hull's required crew is the only crew number this build carries) and
  goods (the target's hold contents move through the harvested-outfit path;
  an empty hold — common, the traffic hold only carries flotsam — pays the
  credits amount instead), the amount weighted by the player's reputation
  with the target's government. The ally scan reads the current system's
  traffic (the reference's own strength tally is per-system,
  AI.cpp:5195-5227): alive, undisabled ships of the target's government or
  of a government holding a positive attitude toward it. Not modeled: the
  tribute's credits materialise from nowhere (no NPC credit model — the
  reference's mission payments do the same); boarding combat remains
  unmodeled (the parley replaces the reference's enemy-arm outcome); a
  single demand per parley (no negotiation rounds).
- **Asteroid interactions (issue #71 / SPEC-0030)** — with an asteroid
  locked (the click — SPEC-0027's lock surface) and the ship inside the
  board radius (the rock's radius + 40), the board key ('b') or the orders
  cluster's Board button opens the asteroid panel; outside the radius the
  same surfaces fly the ship to the rock first — the boarding approach,
  which matches the rock's velocity and keeps a low closing speed toward
  it (SPEC-0030 REQ-0030.4) — and the panel opens on arrival: the rock's composition
  (a minable's payload minerals; a regular asteroid's metal/rock family
  and the in-system minerals it resembles), a repair-component job and a
  mine on any boarded rock — both crew-scaled (one crew member takes the
  full base, more crew drop it asymptotically toward a 2 s floor): craft
  60 s; a regular asteroid's mine 30 s, a minable's mine scaled to its hull
  (the damage to break it) over a rate, so soft rocks are quick and hard
  ones slow. A mine on a minable is the owner's per-rock economy (SPEC-0030
  REQ-0030.15): every job succeeds — the waiting never comes away empty —
  and the yield is dice: each crew member rolls 0..12, scaled by its
  position effectiveness (halving every 49 members — the 50th adds ~50% of
  the first), so the total rises asymptotically; a whole crew may roll
  empty (re-roll, no climb); the yield is capped by the rock's remaining
  value;
  each chunk climbs the next job's time ×1.2 + 1 s (after the crew
  scaling, so a big crew cannot divide it away), and the rock's total
  yield value is capped at 400,000 credits (2× yottrite) — the rock reads
  worked out once the value is spent; a planet landing or hyperspace
  (time advancing) resets every rock's state, re-boarding the same rock
  does not (REQ-0030.16). A mine on a regular asteroid rolls the 25%
  scavenge chance for one unit, a family-similar in-system mineral.
  Anything mined beyond the hold's fit is jettisoned into space as
  drifting flotsam at the rock (recoverable, like any drop). Landing on
  a rock locks the panel's actions for 5 seconds (the landing systems
  settling); Cancel and Close stay reachable throughout. The crew reading
  is minimal —
  the hull's required crew, minimum one (the captain); a captain-only job
  incapacitates the ship (the disabled drift path, no controls) until the
  job ends, a spare-crew job leaves it flyable. Jobs are anchored to the
  rock, not to distance (the rocks drift), and end when the rock leaves
  the field or the ship lands/jumps — a minable depleted while boarded
  leaves its body until the panel closes (REQ-0030.13). While the panel is
  open the ship tethers to its rock (REQ-0030.12): the ship advances by
  the rock's per-step displacement — the drift, the ellipse or the field's
  4096 wrap jump, the ship warping with the rock — while thrust stays
  free; an unmanned job carries the ship with the rock instead of stopping
  it. Components are saved (an
  optional save field) and spent from the flight HUD at +10% of max hull
  each (one kit per attempt, the owner's "+10% for each further repair"). A depleted minable sheds cosmetic rock fragments beside the
  reference's explosion and flotsam (DESIGN.md §10). Reductions: no
  material consumption (the job costs its time and the crew assignment
  only), no crew roles (issue #32 stays research), and the panel's buttons
  stand in for the owner's future manual 3D/cockpit/EVA interaction.
- **Landing animation** — the reference eases the ship toward the planet
  center (`.97 × position + .03 × target` per step) while the view zooms in
  by `landingSpeed` (the "landing speed" attribute, default 0.02) per step.
  The milestone eases the ship the same way and scales the ship sprite down
  (the view-zoom approximation), then opens the planet menu.
- **Jumping** — picking a warp destination sets the jump target (the
  reference's target system + target planet) and engages the jump autopilot:
  the reference's `PrepareForHyperspace` maneuvers the ship — out of the
  system's departure distance (the systems.txt `departure` line), slow to at
  or below the hyperdrive's jump speed, facing the target system (with the
  scram-drive deviation check when a Scram Drive is installed) — and the jump
  starts the moment `IsReadyToJump()` is true. J or the Jump button
  issues the command (keys.txt binds the jump to 'j' alone — Space is
  inert in the flight view, SPEC-0006); with no course plotted and no
  target, the jump goes to the seen link neighbor whose direction best
  matches the ship's facing (the max dot product, `AI.cpp:4889-4911`), and
  the destination picker (star map) opens only when there is none (the rule
  DESIGN.md §10 records as confirmed; SPEC-0007 added this record). Command
  failures post the reference's messages (`data/_ui/messages.txt`: "You do not
  have a hyperdrive installed.", "You cannot jump while landing.") with the
  FAILURE sound, and engaging the autopilot posts "Engaging autopilot to jump
  to the X system." (`AI.cpp:4934`).
- **Not modeled: jump fuel cost** — `IsReadyToJump`'s fuel check needs the
  fuel model (Milestone 4). Jump-neighbor systems are real (map systems.txt
  links); systems with no named planet are disabled rows.
- **Hyperspace sequence** — the reference's `DoHyperspaceLogic`: 100 steps of
  entry (the ship keeps its velocity), the system switch (the in-game date
  advances +1 day — `EnterSystem` → `AdvanceDate`), then the exit: the ship
  appears 11000 units from the target planet (`HYPER_C²/2 × HYPER_A +
  HYPER_D`), on the side opposite its facing, and decelerates to the exit
  velocity — `max(HYPER_A, MaxVelocity)`, lowered to the speed at which it can
  still stop within 1000 units (the reference's altV root). The hyperspace
  effects are the reference's: while the ship is in hyperspace the starfield
  stretches into streaks along the direction of travel, intensity following the
  hyperspace percentage (`Engine.cpp:1165-1176` + `shader/StarField.cpp:186-231`),
  and the departure sound (`sounds/hyperdrive.wav`) plays the moment the ship
  begins entering hyperspace (`Engine.cpp:1801-1820`; the flagship plays no
  arrival sound). The reference's one-shot white arrival flash sits behind a
  preference that defaults off (`Engine.cpp:1838`) and is drawn as a
  full-screen fill (`:1250-1251`); this port models a TNG-style one-shot
  arrival flash instead — a brief bright ship-localised bloom at the
  flagship's arrival, not an expanding ring (issue #73 / SPEC-0031). The
  flagship's own sprite distortion during the phases (the skew/stretch along
  the heading, fade and glow — SPEC-0010) is beyond the reference: a
  deliberate deviation the owner asked for (issue #5, DESIGN.md §10).
  SPEC-0031 extends that distortion to every ship — the traffic ships'
  warp-out ramp and warp-in deceleration carry the same stretch, fade and
  glow — and adds a chromatic shift (the colour channels split and offset
  along the heading, drawn as an SVG filter on the sprite), also beyond the
  reference by the owner's ask (issue #73). SPEC-0033 tunes that distortion
  by the owner's eye (the 2026-12-11 review of the shipped effect): far more
  elongation, most pronounced at the two normal-space transitions and eased
  down through the interlude — and it moves the departure charge earlier by
  owner request: the port sounds it where the ship begins loading for the
  jump (the first prepare-for-hyperspace maneuver step, traffic ships and
  the flagship alike, once per jump) instead of the reference's ramp-start
  moment (Engine.cpp:1801-1820, :1959-1994).
- **The warp interlude** (issue #30 / SPEC-0026 — beyond the reference: the
  reference's jump runs entry → switch → exit straight through) — when the
  100 entry frames complete, the system switch waits while the owner's
  5-second break runs: a countdown over the looping warp effect (the streak
  layer pulsed in waves + CSS warp rings — procedural, no asset). Space or a
  click keeps the warp looping (the Linger semantics, owner-confirmed
  2026-12-09): the countdown restarts; the interlude ends when the countdown
  expires with no Linger input, and the switch runs as before. The ships
  menu (#28's surface) opens paused over the break — fleet-config
  view/arrange only (no passenger interaction, no in-flight outfit swaps —
  the owner's scope decision of 2026-12-10). Saving during warp is refused
  with a clear message (the owner's decision: not the corrupted-save
  alternative). The interlude advances no date of its own — the day between
  jumps still advances at the system switch.
- **The in-game date advances** +1 day on game start and on every system
  entry (the reference's `Engine::Place`/`EnterSystem` → `AdvanceDate`). The
  reference also runs daily events and the daily economy on each advance —
  the daily economy steps here (closed 2026-12-06: the supply drift,
  exports, redistribution and deferred purchases); the daily EVENTS are
  still not modeled (Milestone 4).
- **Planets, moons and stars are placed by the reference's
  `CalculatePeriods`/`SetDate`** — explicit `period` lines honored; the
  binary-orbit `offset` added to the angle; multi-star systems sum every
  star's mass (and star distance) for the periods; distance-0 objects stay at
  the system center; moons orbit their parent at the parent's mass. The
  result is static for the life of a system visit — which matches the
  reference: the date only changes on system entry, so planets do not move
  within one visit.
- **Asteroids and minables animate** — every engine step runs the reference's
  field step (`AsteroidField::Step` / `Minable::Move`): regular asteroids
  drift on their velocity and spin (velocity = random heading × Random ×
  energy, spin = Random(energy) − Random(energy) degrees/step) and wrap at
  the field's 4096-unit periodicity; minables advance along their ellipses
  (theta += angularMomentum / radius², radius from the ellipse equation).
  Placement is seeded and deterministic; the reference's own RNG stream
  differs, so the exact scatter differs while the distribution and math are
  the reference's.
- **No asteroid-field tiling** — the reference wraps the regular asteroid
  field by 4096 and tiles it across the whole world; the milestone places
  them in a centered square (the ship flies in a bounded region, so the same
  scatter reads). The field's counts, sprites, energies and placement math
  are all real data; only the wrap tiling is skipped.
- **Moons render but are scenery** — they sit on their planets at the parent's
  mass, positioned in the view, but are never landable here. The reference is
  not: every named object at any depth binds to a planet (System.cpp:1190-1206)
  and `CanLand` has no moon exclusion — 156 planet specs ride nested/moon
  objects there, 0 here (docs/PARITY-INVENTORY.md #8).
- **Landing radius** — half the sprite's smaller dimension, the reference's
  `StellarObject::Radius` (stars are capped at 80 there; stars are not
  landable here).
- **No accessibility/politics checks on landing** — the reference's
  `Planet::CanLand` also checks accessibility, politics, bribes and the
  government's landing rules; those need the government/politics model
  (Milestone 4). Every named planet with a loadable spec is landable here.
- **No cloaking** — the reference has cloaking (cloak speed / disruption); the
  milestone does not.
- **Flight-view map overlays** — the flight view renders the system's real contents:
  the stars, all named and unnamed planets (with their SetDate positions),
  the moons (scenery), the belt ring, the animated regular asteroids and
  minables, a static decorative starfield, the target ring, the camera
  centered on the ship, and the ship — plus two reference HUD overlays
  (closed 2026-12-06): a translucent star-chart **mini-map** (MiniMap.cpp —
  system rings/names, jump links, mission pointers with the deadline blink,
  the jump-target arrow; gated like Preferences::MinimapDisplay, default
  'always' here since this build has no preferences screen) and a ship
  **radar** (Radar.cpp — the camera-relative north-up proximity plot, the
  RadarType ladder and the data's radar colors, interfaces.txt:1281-1288/
  :139-149). One deviation for phones (owner-reported 2026-12-06, "the
  radar covers more than half the screen"): the reference's radar is fixed
  pixels (the 256 px sprite at 128,128) and desktop windows always read that
  as a corner instrument; below a 720 px smallest dimension the whole radar
  group scales about its corner anchor (floor 0.45 — `radarScaleFactor`),
  pixel-identical to the reference at and above it. The contacts draw as the
  reference's ring-shader disc (closed 2026-12-07, owner-reported "trouble
  seeing them on radar"): the opaque core at size−1 with the feather halo out
  to size (RingShader.cpp's dot form + ring.frag's alpha ramp), where the old
  hard-edged circle at half the radius read as specks on the dark scope. Two
  additions on top: the warp-in ping artifact (owner design 2026-12-07, beyond
  parity — the reference's radar is silent): a blip born on the rim at the
  bearing the contact arrives from, fuzzed while it tweens (ease-out) to the
  contact's plot at its actual location, then faded, with a synthesized ping
  chirp at the listener (`ping` in Audio.ts — no file in the tree is reused
  under a new meaning); and the hostile-appearance siren, ported
  (Engine.cpp:2867-2900): a hostile ship newly in the system and targeting the
  player fires the alarm once per appearance wave behind a 300-frame latch,
  with the red-alert tag blinking on the 20-frame parity
  (interfaces.txt:1273-1275). The nuke alarm (Engine.cpp:734-754 — enemy
  nuke-class projectiles in flight) is still not ported. The reference's
  remaining map surfaces — routes beyond the jump
  target and the side panel — are still not modeled.
- **The system's traffic is the fleet port's ships** — fleet events and raiding
  parties (see "In-system fleets"), plus the performance harness's test swarms
  (docs/PERF.md). The reference's per-planet traffic streams and its hazards
  are not modeled.
- **No 3D glyphs** — the planets, stars and the ship are drawn as their
  reference sprites, at the reference's drawn size (half the sprite's natural
  pixels at the default view zoom — `Drawable.h`: "a zoom of 1 means the
  sprite should be drawn at half size"; one sprite pixel is two world units,
  so the drawn disc matches the landing radius).
- **No day/night shading on planets** — the reference shades a planet's far
  side from the star (terminator + atmosphere rim); the milestone draws the
  sprite flat.
- **Takeoff launches the ship at 1 unit/step in a random heading** (the
  reference's `Engine::Place`: random offset within the planet's radius +
  `velocity = angle.Unit()`). The player takes over from there.
- **Warp destinations** are the system's real jump-neighbor systems with a
  named, loadable planet. The arrival exits hyperspace 11000 + the system's
  extra arrival distance from the system center when that extra is non-zero
  (the reference's rule); with extra 0 the target is the chosen planet — the
  reference falls back to the first planet with a spaceport (services are not
  modeled; the first landable planet stands in; with none found, the system
  center).
- **The flight view renders in SVG DOM**, not the Three.js canvas the design
  document settled on (DESIGN.md §11) — a recorded deviation (DESIGN.md §10);
  the canvas migration remains open.

## In-system fleets

- **Fleets arrive on the reference's schedule, not on demand.** A system's sky
  comes from its own `fleet` events in map systems.txt: five seconds' worth
  placed on entry, then one roll per STEP per event at 1/period
  (Engine::SpawnFleets, Engine.cpp:1871/:2057 — 60 rolls per second), with
  the reference's anti-mob cap: a fleet stops arriving while in-system
  allies already outnumber its government's enemies 2:1 during a battle
  (Engine.cpp:2062-2068, strengths per AI::UpdateStrengths AI.cpp:5195-
  5227). The map carries 3213 fleet events across 591 systems (periods
  100-90000), and the starter system is busy, not a backwater: Rutilicus
  carries four events (Small Southern Merchants 600 / Large Southern
  Merchants 2000 / Small Militia 6000 / Human Miners 3000) — a caravan
  every ~6 seconds. (An earlier version of this bullet claimed Rutilicus
  was sparse and the rolls ran per second; both were wrong — the roll was
  bucketed per second, making every fleet 60× too sparse. Fixed
  2026-12-06.)
- **Raiding parties exist, but only part of the reference's arithmetic.**
  Their entry (Engine.cpp:1582-1595) is ported: each raid fleet of the system
  (its own `raid` lines, else its government's) rolls ten times per system
  entry at its attraction, and a fired roll places the party and tells the
  player their fleet drew it in. The attraction reads the player's fleet
  attraction — the cargo-space sum of their ships (Ship.cpp:5822) — but the
  reference subtracts a weapon-strength deterrence (Ship.cpp:5829+) that this
  milestone does not model, so raid rates run high.
- **Reputation never moves during play.** It is seeded per government from
  its `player reputation` (Pirate -10, so a fresh pilot is the pirate
  government's enemy from day one and raids can fire), but the reference's
  movers — offenses and fines, bribery, provocation, mission rewards — are
  not ported, so the seeded values are the only values a save ever holds.
- **Government diplomacy is read, partially used.** The attitude matrix and
  the initial reputations drive the hostility question (Politics.cpp:77-103)
  and the fleet entry preference (attack fleets avoid safe directions; enemy
  governments' planets are never departure points). Travel restrictions
  (`IsRestrictedFrom`) are not parsed, and two governments that are neither
  the player's are only weighed through attitudes.
- **No jump fuel.** Every hull with a hyperdrive or jump drive behaves as if
  it had one jump in the tank, and landing refuels it; the reference tracks
  fuel per ship. A hull with no drive never picks a system target — it lands
  or hovers, as the reference's non-jump ships do.
- **Ship phrase names load from the whole tree; formations and fleet cargo
  loads do not.** Fleet variants' `names`/`fighters` phrase keys are parsed
  and traffic ships spawn with their given names (the phrase registry is
  whole-tree — 44 files, 868 entries, 642 names — the 17 government name
  files cover all 50 fleet keys; the fallback is the hull name, the
  reference's display fallback). The reference's formation flying and the
  fleet definitions' `cargo` loads are absent.
- **The mining hold is ours.** Miner hulls (those whose default outfits carry
  mining equipment) hold at a minable asteroid; the player-side harvest chain
  is complete (mining laser -> depletion -> payload drops -> flotsam ->
  pickup -> hold) — and since SPEC-0030's default fix every weapon chips a
  minable (a weapon's minable damage defaults to its hull damage,
  Weapon.cpp:407-409; the port's default-0 gap retired), so the chain's
  first link is any gun, the mining laser the fast one. Traffic harvesting
  landed 2026-12-06 (the wave-2 port
  of AI.cpp:3366-3420 DoHarvesting — the mining gates, the chase, the
  collection bounds, the harvested-record). Partial by design: the
  hold-end loop is the expressible half — the reference's traffic sell flow
  (Ship.cpp:5427-5456) has no counterpart, and the random-walk belt search
  and catchability gate are documented reductions.
- **Ships leave the way the reference's ships leave** (closed 2026-12-07,
  owner-reported "they also seem to warp away at high speeds than I
  expect"). A ship with a system target works the reference's departure —
  `PrepareForHyperspace` (AI.cpp:2745-2797: fly to the closest point outside
  the system's departure ring, slow to the jump speed facing the linked
  system, the scram deviation check when the hull carries one) + the JUMP
  command + the `DoHyperspaceLogic` entry (Ship.cpp:5247-5400: the 100-frame
  acceleration away along the facing, ~200 u/step at the end, a ~10,000-unit
  departure run) — and the jump-out cue posts where the entry begins
  (Engine.cpp:1962-1978), not where the ship vanishes. The old flow cruised
  straight past a 3000-unit soft boundary at full speed. Departing ships
  rise from planets the reference's way too (Fleet.cpp:355-362: a random
  point inside the planet's disc, 1 unit/step along the random heading, the
  DoLandingLogic takeoff ramp easing them out at the landing speed) — the
  old burst off the surface at a fraction of max speed was ours.
- **A stuck ship expires.** The reference's ships leave by landing or
  jumping, never by expiring; a 240-second age cap catches a ship that gets
  stuck in the geometry.

## The corner HUD

- **Rings report 100%/mint-ship integrity** — no damage or resource model exists
  yet, so the shield/hull rings are decorative 100%. They are not live readouts.
- **The fuel bar is a capacity readout, not a level** (SPEC-0025, issue #59) —
  the flagship's parsed fuel capacity (the "fuel capacity" attribute) draws as
  the reference's hud fuel bar, full, with the capacity number beside it and
  labeled as a capacity readout; the port models no consumption (Milestone 4 —
  see "No jump fuel" above), so there is no level to draw. A hull parsed
  without the attribute omits the element — no bar, no zero.
- **No energy/heat bars** — resources are not modeled (Milestone 3+); those bars
  are omitted rather than faked as full. SPEC-0025's fuel element amends this
  deferral for fuel capacity only.

## Player Info / Ship Info

- **Untracked stats are footnoted, never invented** — cargo and the combat/fleet
  rating once stood here as untracked; both now have surfaces (the fleet-cargo
  screen — CargoScreen.ts, an owner-requested addition 2026-12-06; the combat
  rating — wave 2). The Ship Info tab shows the reference's stat table
  (model, cost, shields, hull, mass, movement, free capacities, energy/heat) computed
  from the real ship and its installed outfits (`src/game/ShipInfo.ts`), with the
  reference's inertia reduction and acceleration/turn multipliers applied to the
  movement display. Numbers match the reference's Star Barge display to ~2nd decimal.
- **No outfit installation** — outfits are resolved against the real outfit catalog
  and shown grouped by category, but there is no Buy/Install button (not modeled yet).
- **No damage, no resources** — same as the corner HUD.
- **The in-flight ships menu is viewing-only** — Escape in flight (and the
  Esc button on the ship's HUD) opens this panel as a paused overlay over the
  flight view (issue #28 / SPEC-0015 — the owner's choice of the Esc
  destination, not the reference's main menu; the flight state is intact on
  close). The fleet-cargo door is not offered in flight (the footer carries
  Done alone; the planet-side panel keeps its cargo entry). During the warp
  interlude (issue #30 / SPEC-0026) this is the in-flight ship-management
  surface — fleet-config view/arrange only: no passenger interaction
  (passengers are hold entries only) and no in-flight outfit swaps (no
  reference precedent; its own issue if pursued — the owner's scope decision
  of 2026-12-10).

## The Outfitter

- **Buy/install and sell work** — the outfitter lists the planet's own stock and can
  buy & install an outfit (the reference's affordability and install checks, with its
  messages verbatim) and sell one back at a depreciated refund. Installed outfits are
  listed, and the owned ship's outfit list drives flight physics and jump readiness.
- **Per-ship holds, planetary storage and buy-back stock all exist** —
  ships carry CargoHold contents: mission cargo + passengers are placed per
  ship at accept (the reference's AddMissionCargo order, CargoHold.cpp:
  565-584), takeoff distributes the unplaced share across the departing
  ships (PlayerInfo.cpp:2130-2155) and a mission that still does not fit
  ABORTS with the reference's messages (:2001-2100 — nothing blocks
  takeoff); `Ship::Mass()`'s cargo.Used() term (Ship.cpp:3726-3730) weighs
  on the flight physics. Outfits uninstall to the SHIP'S HOLD first, then
  planetary storage (the reference's 's' order, OutfitterPanel.cpp:864-875),
  reinstall from either, buy back (the buy-back stock clears on takeoff,
  depreciated per unit), and hulls sell with their outfits stored (CargoHold,
  PlayerInfo planetaryStorage + stock + distributeCargoAtTakeOff,
  OutfitterScreen move flows). What is still absent: commodities and spare
  outfits stay fleet-level (the pool is never split onto the ships), so the
  takeoff overflow's commodity-sell/outfit-store branches are inert; no
  negative stock state (measured: no observable reader); quantities pick
  with option buttons, not held modifier keys.
- **Licenses gate purchases** — buying a license records it (the reference's
  `license: <root>` condition), and the purchase gating below reads it: a ship or
  outfit whose licenses cannot be obtained here is refused, with the reference's
  messages verbatim.
- **Linked outfits absent** — weapon-ammo auto-management is not modeled; installing
  ammunition fires the reference's "ammunition for a weapon" check instead.
- **Stock is read live from map planets.txt** — the shops a planet carries are the
  planet's own `outfitters`; never a hardcoded list.

## The Planet menu / Shops

- **Shops serve the planet's own stock** — the shipyard and outfitter show the
  shops the landing planet names (never a hardcoded New Boston list).
- **Unimplemented panels are hidden** — Spaceport, Bank, Trading, Job Board, Hire
  Crew, Rename, Logbook, Missions, and the rest of the reference's planet panel
  are not implemented and are omitted rather than faked.
- **Depart gates on the fleet's flight check** (SPEC-0042, issue #90) — any owned
  ship reporting a blocking error of the reference's `Ship::FlightCheck`
  (`no bunks!`, `overheating!`, `no energy!`, `no fuel!`, `no thruster!`,
  `no steering!` — Ship.cpp:1650-1690) blocks the takeoff, saves nothing, and
  pops that ship's reference conversation (data/_ui/flight checks.txt). Not
  ported with it: the reference's non-blocking warning conditions and the shop
  sidebar's hover tooltips (ShopPanel.cpp:830-860), the bay-availability counts
  (no carried-ship model — SPEC-0021), and the parked/absent-ship parking
  confirm (no parking model — every owned ship is present and checked).

## Missions and the quest line

The mission lifecycle runs on the reference's mechanics, reduced to the intro
quest line's reach (`src/game/Mission.ts`, `MissionPool.ts`,
`PlayerInfo.checkLanded/completeMission/failMission/checkDeadlines`,
`src/data/MissionData.ts` pool, `src/app/Game.ts` offer/landing steps):

- **The pool is the data, not a list** — every mission of
  `data/human/intro missions.txt` is parsed; offers come from the conditions
  (`to offer`/`to accept`/`to fail`, the `": offered"` repeat cap, source
  planet), nothing is hardcoded to a mission name or a start. The pool carries
  the file's top-level `substitutions` (the finale's `<intro end suit>` among
  them) as the base text-replacement layer.
- **The lifecycle is the reference's** — accept (`++offered ++active`), decline
  (`++offered ++declined`), complete (`--active ++done` + the on-complete
  action's payment/logs/conversation), fail (`--active ++failed`), visit
  (the on-visit action's GameAction half RUNS at the destination — payment/
  logs/conditions, CanBeDone-gated, writing no conditions — and its dialog
  shows when landed without completing, with the reference's anti-spam
  aggregation and the freshlyLoaded guard, PlayerInfo.cpp:4930-4954), defer
  (no condition — offered again at the next visit), the landing step's two
  passes (PlayerInfo.cpp:4890-4968), the blocked message
  (HandleBlockedMissions), and SortMissions' priority filter over the
  offerable list. The condition strings, the endpoint mapping
  (accept/launch → accept, decline/flee → decline, defer/depart → defer) and
  the deadline math (fixed date, or `base + multiplier × jumps` resolved at
  offer/accept from the full-chart greedy-walk estimate — the reference's
  CalculateJumps over the whole star chart, SPEC-0040) are the reference's,
  with the reference's line numbers at each site.
- **Mission timers are the reference's** — frame-based countdowns,
  independent of the date-based deadlines: waitTime + random variance at
  accept (MissionTimer.cpp:239-242), activation gates (idle/peaceful/system;
  uncloaked passes trivially and solo always satisfied — documented
  reductions, no data mission uses either), on-timeup/on-deactivation
  actions, non-optional timers gating IsSatisfied (Mission.cpp:1126-1129),
  elapsed persisted and completed timers not serialized. The 60 Hz flight
  loop steps them (frame order per MainPanel.cpp:127-130). The universe's
  only two timer missions ("Sad Archie", "Wanderers: Mereti Observation")
  are resident now that the whole tree loads (coverage #8) — both are
  `landing`-located and gated by their own condition chains, so they surface
  only where those pass; the mechanics are proven by synthetic tests with
  real-file parse oracles; a timer action's conversation/dialog content is
  displayable (closed 2026-12-06 — a fired timer carries its content to an
  in-flight overlay over the flight view, the engine keeping simulating
  underneath; headless resolution through the shared mission-text layer).
- **The quest line is walked end to end** — Intro [0] → the tier the fleet
  opens (Transport / Freighter / Interceptor) → [1] → [2] → [3] → the finale
  conversation. Verified headless against the real data file
  (`src/game/MissionLine.test.ts` — the whole chain, both tiers, the deadline
  failure path, decline/defer semantics, sibling exclusion, the repeat cap)
  and through the UI (e2e `quest-line.spec.ts`).
- **What is absent** (the reference's Mission machinery beyond the line's
  reach): the cargo's
  pickup/delivery flows (boarding, docking at the pickup point — the intro
  line's cargo is abstracted into the reservation: it occupies space at accept
  and leaves at complete, the reference's CargoHold does the same for the
  off-world legs, CargoHold.cpp:565-584); hired crew and parked ships (the
  capacity sum counts every owned ship; the reference sums the ships at the
  player's planet, non-parked, with hired crew subtracted — PlayerInfo.cpp:
  1696-1712); the in-flight offer locations' remaining gap — boarding/
  assisting parse and gate but no surface carries a boarded ship (no
  boarding flow); entering/transition and the shipyard/outfitter panels'
  offer step closed 2026-12-06 (wave 3B — the invalid-start guards fire);
  the daily toast messages (a passed
  deadline is warned and surfaced at the next landing, not toasted
  mid-flight); the mission
  panel's list-over-star-map integration (the list is its own screen; the map
  carries the destination pointers).
- **One offer at a time** — the reference offers from
  each sub-panel (spaceport, landing, shipyard, outfitter, job board) as its
  panels step; this app's planet menu stands in for the spaceport/landing
  panels, and the shipyard/outfitter screens run the offer step since
  2026-12-06 (wave 3B — the panel stays open under the offer and re-runs on
  fleet change, per the reference; the job board surface stays unwired —
  zero data missions carry the location at this pin). Within a visit, a
  deferred mission is not re-offered until the next landing (the reference's
  CreateMissions-on-Land); a declined or accepted mission never is again (the
  repeat cap — every unique mission, including every intro mission, is
  `repeat 1` by default, Mission.cpp:265, 1029).
- **Cargo and passengers are reservations** — accepting a mission reserves
  its cargo tons and passengers in the fleet's hold (the reference's
  AddMissionCargo, CargoHold.cpp:565-576); completing, failing or aborting
  releases them (RemoveMissionCargo, :579-584); the reservations are
  re-derived from the accepted list on save restore. The capacity check is
  the reference's HasSpace (Mission.cpp:1074-1089): CanAccept fails when the
  cargo or the passengers do not fit, and the blocked message's
  `<capacity>` is filled from the reference's BlockedMessage wording
  (:1186-1236 — "another bunk", "3 more bunks", "another ton of cargo
  space", "no additional space"); `<conditions>` ("meet"/"do not meet") is
  filled as before. The capacity sum is reduced (docs/LIMITS.md, "What is
  absent" above): every owned ship contributes its cargo space and its bunks
  minus its required crew.
- **The star map carries the mission pointers** — one per accepted mission at
  its destination system, drawn as the reference's DrawPointer triangles (a
  black backing triangle with the colored pointer on it, tip toward the
  system center, MapPanel.cpp:204-211 — the bigger satisfied variant included)
  rather than plain dots, colored by satisfiability (the reference's
  "active mission" / "blocked mission" colors, interfaces.txt:94-96,
  MapPanel.cpp:1713-1760), angled 30° per mission on the same system and
  labeled with the mission's name. The waypoint-color kinds are present
  (waypoint, stopover, marked, tracked — interfaces.txt:99, closed
  2026-12-06), with the reference's per-system accounting (max 12 pointers
  per system, MapPanel.cpp:195, :97-101) and the blinking deadline-near
  indicator (:216-230). The available-job pointers are present (closed
  2026-12-06, interfaces.txt:90,92 — they draw once jobs load); a pointer
  draws at every mission-referenced system's position seen or not — the
  reference's DrawMissions carries no seen check (SPEC-0040: an uncharted
  destination's pointer is exactly how the map tells the pilot where to go);
  the special-mission color has no input path here (it needs a
  conversation-opened map, ConversationPanel.cpp:277 — documented). A small
  legend (bottom-left, shown only while markers are on the map) explains
  the colors — an addition of ours: the reference's DrawKey explains the
  coloring modes (reputation by default, MapPanel.cpp:499), and its mission
  pointers carry no reference legend.
- **The mission panel is a list, not the map** — the reference's MissionPanel
  draws the lists over the star map with destination rings and pointers
  (DrawMissionSystem); this app's `MissionScreen` is its own screen and
  carries each entry's destination line and what the mission carries (the
  reservation in the hold), with a "view on map" action (the `m` key) that
  opens the star map focused on the destination system, while the star map
  itself draws the destination pointers (above). Completing a mission surfaces
  a one-line toast (the mission + the payment) — an owner-requested addition:
  the reference completes jobs silently (RemoveMission just runs the actions,
  PlayerInfo.cpp:2857), so story missions keep their on-complete conversation
  and jobs get the payment line. The reference's "Missions available here:"
  jobs list is implemented (MissionPanel.cpp:294-299): the planet-menu
  "Job Board" button and its `j` key gate on the planet's job-board service
  (PlanetPanel.cpp:317, :218-219 — planet `services` are parsed now), the
  list shows available jobs with CanAccept dimming and deadline badges, and
  the reference's lowercase `a` accepts an available job (MissionPanel.cpp:
  335-338; the capacity shortfall rides the blocked/capacity text — the
  reference's sell-cargo/fire-crew dialog has no counterpart in our hold
  machinery). The list draws the tree's offerable jobs at the planet (closed
  2026-12-06 — the LocationFilter gates and derived conditions landed with
  coverage #8; the canonical Coalition job offers end-to-end, pinned by
  src/game/JobBoard.test.ts). Abort is the reference's: `A` behind the
  confirm dialog, `--active ++aborted ++failed`, the on-abort action with the
  on-fail fallback (Mission.cpp:1284-1310).
- **Save/load** — accepted missions are stored by name and re-resolved from
  the pool; resolved deadlines are stored as day/month/year triples and come
  back with the mission. A mission the data no longer defines drops (its
  conditions still restore). A destination the offer step's fallback resolved
  does not survive a restore — the re-parsed mission carries the file's raw
  name again and re-resolves at the next offer.

## Purchase and service gating

- **License gating is the reference's** — a ship or outfit whose licenses cannot be
  obtained here is refused with the reference's messages verbatim
  (`ShipyardPanel.cpp:342-344`, `OutfitterPanel.cpp:522-531`; `Licenses.ts`
  `licenseCost` is `ShopPanel::LicenseCost`, `ShopPanel.cpp:738-761`); buyable
  licenses join the price and are paid with the purchase, recorded as the
  `license: <root>` condition. What the data shows at the pin: 12 of 74 human
  ships are license-gated (6 licenses, all zero-cost license outfits). Two have
  a grant path in active data — City-Ship (the Deep campaign's "Scientist
  Rescue" missions) and Militia (the free-worlds "Defend Sabik") — and the
  campaign content that grants them is not loaded here. The other four (Navy,
  Navy Auxiliary, Navy Cruiser, Navy Carrier) have no grant path anywhere in
  active v0.11.4 data (deprecated files only): those ships are refused at every
  shipyard for every pilot — the reference behaves identically, so that is
  faithful, not a shortfall (docs/PARITY-INVENTORY.md #9). No human outfit
  requires a license; "Pilot's License" (120000 credits, human/outfits.txt:558-564)
  is the only buyable one, granted by all five human starts, and no human ship
  or outfit requires it.
- **Services are reputation-gated** — the shipyard and outfitter check
  `Politics::CanUseServices` (`Politics.cpp:205-217`): the player's reputation with
  the planet's government (its own override, else its system's — `Planet.cpp:632-635`)
  against the planet's `required reputation` (`map planets.txt`; default 0,
  `Planet.h:202`). The reference hides the shop buttons when the check fails and
  shows no message (`PlanetPanel.cpp:212-235, 305-316`); this UI has no dialog for
  it, so the shop opens on a labeled status line instead — the one labeled deviation
  on this path.
- **No landing clearance** — the reference's `Planet::CanLand` also checks the
  required reputation (`Politics.cpp:180-192`), but landing is not gated here. The
  data shows a reputation-0 player would be locked out of ordinary planets: 37
  planets in `map planets.txt` require reputation 1 and many governments seed the
  player at 0 or 1 (planets of a reputation-1 government that require 2 are closed
  to a fresh pilot), and the landing decision lives in the flight view, which this
  milestone does not touch. Every named planet with a loadable spec stays landable
  (the flight-view entry above, unchanged).
- **No bribes, no domination** — the reference's bribery (`BribePlanet`) and
  domination (`DominatePlanet`) overrides of the service and landing checks
  (`Politics.cpp:198-242`) are not modeled; reputation is the only gate.
- **The cheats menu (F2) is a testing tool** — `src/ui/CheatMenuScreen.ts`: add
  credits, set reputation with any government (it writes the live politics and the
  governments seed, so the fleet logic of future system entries inherits it), grant
  or revoke a license, add a ship of any catalog model, and report what the current
  system's raiding fleets will roll. The raid action reports rather than spawns: the
  live sky belongs to the flight view, which has no public entry point from the app
  root. Nothing here is reference behavior.

## The ship (milestone model)

- **Single flagship** — the player has one flagship; no fleet beyond it, no cargo
  hold, no damage model.
- **Outfits are resolved but not installed** — an outfit appears in the ship's
  outfits column because the milestone ship comes with a fixed set; the install
  mechanics (slot, mass, outfit-space checks) are not modeled.
- **No cargo, no ammo, no weapons** in the milestone ship — the physics model uses
  the aggregated movement attributes (thrust, reverse thrust, turn, drag and the
  reduction/multiplier attributes) and mass.

## The start flow

- **Start flow is Milestone 1-2 only** — the new-pilot start (the default scenario →
  conversation → planet menu, with the shipyard opening over it when the pilot
  owns no ship → buy → the planet menu offers the intro mission conversation →
  Depart) is the only flow, following the reference's sequence
  (`StartConditionsPanel.cpp:255-277`, `PlanetPanel.cpp:186-198`). The picker
  requires a DELIBERATE pick (owner, 2026-12-06): nothing is preselected and
  hovering is visual only — a click (or an arrow key, the reference's own
  navigation) must choose the scenario before Start arms; the reference
  preselects the first scenario and lets Enter confirm it at once
  (`StartConditionsPanel.cpp:97/:179-181`), a deviation this build keeps on
  purpose. No scenario
  loading beyond the default; no other start conditions. There is no landing or
  quest splash: the reference opens no screen of its own at those points, and
  neither do we.
- **The start flow offers the quest line's first mission** — after the purchase,
  the planet menu's offer step offers whatever the pilot's conditions open
  (Intro [0] for the default start); the whole chain lives in "Missions and the
  quest line" below.

## Content coverage — human faction, and what that means

- **Shops, ships and outfits come from the human faction files** — `ShipyardData` and
  `OutfitterData` load `data/human/{sales,ships,outfits,weapons,engines,power}.txt`. The
  reference resolves shops through a whole-tree registry (`UniverseObjects.cpp` lists every
  `data/*.txt`); a content registry is the parity path. Until then, landing on a
  non-human planet queries the human sales files: its named shops resolve or the screen
  shows its error state — never a silent empty list.
- **Gamerules are the pinned defaults** — `DEFAULT_GAMERULES` in `PilotProfile.ts` matches
  `data/gamerules.txt` at the pin; the file is never loaded, so a pin bump changing a
  gamerule drifts silently until this loader exists.
- **UI strings are copied, not loaded** — the reference's messages/tooltips/help live in
  `data/_ui/*.txt`; the strings we show are verbatim copies at the pin (e.g. the route
  errors, the engage message). Nothing loads those files, so drift on a pin bump is
  invisible until a loader exists.
- **The dialogue text pipeline expands whole-tree phrases; Dictionary and
  personality remain absent** — `Conversation.ts` parses the reference's
  node set and conditions, and `Phrase.ts`/`PhraseData.ts` load and expand
  the whole tree's phrase registry (44 files carrying phrase nodes — 868
  entries, 642 distinct names, zero dangling references; `${name}`
  expansion with the reference's bare-name fallback, weighted choices, the
  on-visit dialog path, redefinitions appending). The Dictionary, the
  personality text pipeline and the global `substitutions.txt` are still
  absent.
- **Ship stats are base-ship stats** — `variants.txt` is never loaded; a ship the
  reference would show with a government variant shows base stats here. Ship
  naming draws from the whole-tree phrase registry: a blank shipyard name
  draws the `"civilian"` phrase (model name only if that phrase is missing
  or empty), and traffic ships carry their fleet's given name.
- **The outfitter category order loads from `categories.txt`** (the pinned fallback list
  stands in only if the fetch fails); ship categories are read from the ships' own
  `attributes` blocks.

## Corner HUD / menu / screens not implemented

- **No menu-level tabs** beyond the ones wired in the Milestone 1 tail.
- **Save games are localStorage slots** (closed 2026-12-06): an 8-slot registry
  with per-slot metadata (pilot, in-game date, system, scene, credits, ships,
  saved-at), **silent auto-save at takeoff** — the reference's semantics
  (PlanetPanel::TakeOff calls player.Save() as its first act,
  PlanetPanel.cpp:601/:604, gated by CanBeSaved PlayerInfo.cpp:5621-5624; a
  landing-only save would miss the visit's trading/purchases/accepts) — the
  mission `autosave` action (149 action lines across 10 loaded files; the
  intro set carries none), per-slot upload/download as JSON files, Continue =
  the most recently saved slot (recent.txt semantics, PlayerInfo.cpp:649),
  and a migration of the legacy single-key save into slot 1. Remaining gaps
  vs the reference: no backup rotation ("~~previous-N", PlayerInfo.cpp:
  652-660) and no ~autosave.txt side file (PlayerInfo::Autosave :5006-5013 —
  an autosave here writes the bound slot itself); the reference's file-based
  saves (SavedGame/Files/ZipFile) are a versioned JSON blob in localStorage
  per the owner's request.
- **The star map is the milestone's map** — `m` opens it over the flight view: it charts
  the systems the pilot has seen (`PlayerInfo::Visit` marks a system and everything within
  the neighbor distance seen), links draw only between two seen systems with at least one
  visited end, a click plots the course over hyperlane links under the reference's
  knowledge gate (`DistanceMap::CheckLink` reduced to hyperdrives: fewest hops), the travel
  plan chains through arrivals, and the four route-error strings are the reference's
  verbatim. Not modeled: planet cards / orbit radar / trade prices, the star-icon mode,
  Find, shift+click plan appending, fuel-weighted routing (fuel is not modeled),
  and the reference's zoom-scaled rings (ours draw at a fixed screen size).
  The knowledge gating is modeled (closed 2026-12-06): Visit's
  hidden-neighbor rule, HasSeen's shrouded rules, CanView and KnowsName
  (PlayerInfo.cpp:3051-3156) — the map's existing seen/known consumption now
  rides those rules. The
  beyond-patir systems (`data/map beyond patir.txt`, 9 systems with unquoted names) are
  not in the universe index.
- **No sound engine for the reference's full sound set** — the build plays the
  reference's UI sounds (click/soft/buzz/target/fail, UI.cpp) plus the flow
  sounds `hyperdrive.wav` on the flagship's jump entry, `hyperdrive in` /
  `hyperdrive out` where a traffic ship enters or leaves the system
  (Engine.cpp:1962-1996), `landing.wav` on touchdown and `takeoff.wav` on
  Depart (Engine.cpp:1801-1820, PlayerInfo.cpp:1730/1889), the weapon sounds
  of every human weapons.txt `sound` with a file in the tree (blaster, mod
  blaster, heavy blaster, laser~, heavy laser~, mining laser~, meteor,
  javelin, rocket, torpedo, sidewinder, typhoon, gatling, proton, plasma,
  particle, flamethrower~, electron beam~, tractor beam~, anti-missile,
  nuke — closed 2026-12-07, owner-reported "firing sounds dont feel like
  they quite match": the unmapped ones had been firing silently), the
  missile-hit sound (effects.txt) and the explosion tiers (a mass-band
  heuristic for the hull's weighted `explode` lines). World sounds are
  positional (closed 2026-12-07): the reference plays them through OpenAL at
  their world position — the listener is the camera center — with the offset
  scaled so 500 units count as 1 OpenAL unit (Audio.cpp:465-475) and
  AL_INVERSE_DISTANCE_CLAMPED gain from one unit (:143): gain
  1/sqrt(1 + (D/500)²), the pan the x offset over the one-unit forward
  distance (Move(), Audio.cpp:55-62). The warp cues taper on the same curve
  (owner ask 2026-12-07, checked against this build): hyperdrive in/out plays
  at the ship's position — 45% at 1000 units, 22% at 2000, 11% at 4000 — the
  reference's curve is the taper; no extra rolloff added. The reference's
  looping sounds are
  looping here too (closed 2026-12-06, owner-reported "the sound of the
  weapon lasts way too long"): a "~" file (Sound.cpp:43) is one reusable
  looping source per sound, re-triggers keep it alive (and re-position it)
  and the keep-alive expiring starts the reference's fast fade
  (Audio.cpp:366-412) — playing `laser~.wav` (2.84 s) whole per shot was the
  bug. Reductions: gain ramps stand in for the Fade cross-fade machinery,
  and the reference's rest is not modeled: engine/ambient loops (the
  thruster flare sounds), music, the @3x fast-forward variants, and the
  other governments' weapon sounds (their hulls' fire stays silent until
  their sound sets are loaded).

## Not a bug — deliberate view choices

- **The jump picker offers one row per named planet of each destination system** —
  the picked planet becomes the jump target and the hyperspace arrival point; the
  milestone's jump model does not pick a specific orbital position otherwise.

## Where the code keeps the same notes

The same honesty rules are in the code, next to the code:

- `src/ui/CornerHud.ts` — rings honest 100%; no fuel/energy/heat bars.
- `src/ui/FlightScreen.ts` — camera-on-ship view, the reference's command model
  (target/LAND/STOP/JUMP), the landing and hyperspace sequences, warp gates.
- `src/game/FlightSim.ts` — the reference's physics derivation chain, the STOP fudge,
  MoveTo/StoppingPoint/TurnToward/Stop, IsReadyToJump, PrepareForHyperspace, the
  hyperspace constants.
- `src/game/SystemScene.ts` — the reference's CalculatePeriods/SetDate placement and
  the asteroid/minable field steps.
- `src/ui/OutfitterScreen.ts` — browsing only; no install button.
- `src/ui/PlayerInfoScreen.ts` — untracked stats footnoted; no install button.
- `src/ui/PlanetMenuScreen.ts` — unimplemented panels hidden.
## Weapons (beam and projectile)

- **Ammo is never expended.** Firing never deducts ammunition: the reference's
  `Hardpoint::ExpendAmmo` reads cargo (Hardpoint.cpp:515-517) and this
  milestone has no cargo model. At the pin, Meteor Missile and Javelin are
  *ammunition* outfits, not weapons; an installed one fires through a labeled
  stand-in carrying the consuming launcher's reference firing attributes, and a
  real launcher skips the stand-in. Storage containers (Meteor Missile Box)
  never fire.
- **Turrets swivel onto the target** (closed 2026-12-06): turret-ness = the
  outfit's "turret mounts" ≠ 0 (Ship.cpp:1117-1131), the mount swivels at
  the weapon's "turret turn" rate toward the intercept point (AI.cpp
  AimTurrets — one step of lead, then RendezvousTime, :3938-4035/:4379-4407),
  clamped to its arc (out-of-arc targets aim at the nearer edge,
  AI.cpp:4010-4022), and fires along the aim, not the facing
  (Hardpoint.cpp:296-300); no target swings back to the idle angle.
  Reductions (Weapons.ts header): ship-file hardpoint arcs are not parsed
  (no served weapon carries an "arc", so every served turret is
  omnidirectional), the opportunistic sweep (AI.cpp:3905-3925) is not
  ported, and one aim target per ship — no player-side mining-target arm.
- **Thruster flames draw at engine points** (closed 2026-12-06): the ship
  files' `engine`/`reverse engine`/`steering engine` lines are parsed (Ship.cpp:
  547-586, with the base-hull inheritance :951-953) and the flares draw at
  those points (DrawFlareSprites :173-195/:2206-2220) — stern flame on forward
  thrust, bow flame on reverse, steering puffs on turn, scaled by the
  reference's ThrustHeldFrames/FlareCurve math (Ship.cpp:99/:5882-5886,
  :159-163). All 500 served hulls declare at least one engine line (measured),
  so the per-kind generic fallback is purely defensive — the reference draws
  nothing for a kind with no declared engines (Ship.cpp:2206-2220), a
  documented deviation kept for the owner's feel requirement.
- **Traffic fights with a labeled port of the reference's attack AI.** Hostile
  traffic (src/game/TrafficCombat.ts) gathers enemies within 1.5× its weapons'
  range (AI.cpp:4204-4210), steers by AI::MoveToAttack (AI.cpp:3014-3044), and
  fires when a mount is ready inside the aim gate. Ships disable instead of
  dying outright (closed 2026-12-06 — wave 2): hull < minimumHull disables
  (Ship.cpp:2914-2921, :4660-4677), the disabled ship drifts and cannot act
  (Ship.cpp:5547-5548) until finished off (hull < 0 destroys,
  Entity.cpp:237-240); a player-originated disable writes the combat rating
  (PlayerInfo.cpp:2891-2901, capped at 2e9). Deviations: the lead point
  is one intercept estimate, not the reference's iterative TargetAim solve;
  targets re-pick every 30 steps; no artillery stand-off (the ShipAICache
  min-safe-distance is not parsed); traffic shields do not regenerate; the
  never-disabled ship key is not parsed (story hulls outside ordinary
  traffic); and because our firing model fires along the facing, the gate
  is an aim-error cone rather than the reference's aimed projectiles.
- **Distant fire fades, it does not stop.** Traffic fire sounds play at each
  ship's position with the reference's inverse-distance gain and pan
  (positionalGain/positionalPan, Audio.ts — 500 units per OpenAL unit, the
  reference's QueueEntry::Add scaling); a far battle is soft and directional
  like the reference's. A far cap (TRAFFIC_FIRE_SOUND_CAP, 6000 units — the
  gain there is under 0.09) only bounds a swarm's node count, it is not the
  loudness control.
- **The player can be shot down.** Traffic return fire lands on the player's
  combatant: shields bleed, then hull, then the reference's verbatim destroyed
  message. A swarm of focused pirates kills a starter hull in about a second —
  the reference would do the same; docs/PERF.md records the measurement.
- **The test swarm is ours.** spawnSwarm (the performance harness,
  scripts/perf-swarm.mjs) places hulls in formation slots behind the player —
  the reference's traffic never follows the player. Two swarms of hostile
  governments fight each other; it is a stress tool, not game behavior.
- **No game-over flow.** Destruction plays the reference's message, an
  explosion and a status line; the reference's post-destruction flow is not
  modeled.
- **Missiles fly straight.** No homing or tracking (the Meteor stand-in's
  homing/infrared absent); acceleration and drag integrate, turn does not.
- **Weapons fire from the ship's position.** ships.txt `gun x y` offsets are
  parsed as counts only.
- **Collisions are circles.** One circle per hull and per rock stands in for
  the reference's sprite masks; minables are not hittable (regular asteroids
  stop projectiles); explosion tiers key off hull mass, not the per-hull
  `explode` lines; die effects and submunitions are emitted but not drawn.
- **Beams are fast short-lived projectiles.** At this pin the reference has no
  Beam class and no `beams` attribute in the data — beams are velocity-300/400,
  lifetime-1 projectiles; the shimmering quad in the effects layer is a labeled
  stand-in for the reference's one-frame stretched beam sprite.
- **The shields/hull readouts live on the flight HUD.** The corner-HUD rings
  stay decorative; the flight view carries the live values.
