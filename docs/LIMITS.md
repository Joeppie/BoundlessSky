# Limits — what this milestone does not model

Everything in this file is a known, deliberate shortfall of the current milestone. The
rule: a limit is either **hidden, not faked** (a panel/button that doesn't exist) or
**labeled** (a screen says so on screen). Nothing in the UI pretends to do something
the code does not. Code comments at each site carry the same note — this doc is the
index of them.

## The flight view (Milestone 2 — in progress)

The flight view is the reference's movement model, reverse-engineered from
`endless-sky/source/Ship.cpp` (DoMovement, TurnRate, Acceleration, DragForce),
`endless-sky/source/AI.cpp` (MoveTo, StoppingPoint, TurnToward, Stop) and
`endless-sky/source/Body.cpp`. Plays at full speed — no time scaling —
fixed 60 Hz engine steps, momentum, planets at their real orbital distances.

- **Fixed 60 Hz steps** — position integrates `velocity` per step
  (`position += velocity`), velocity in units/step (units/second = ×60).
- **Angles are in degrees, clock orientation** (0 = up, clockwise positive),
  y down — matching the reference's Angle class.
- **Turning** — applied before thrust, at the ship's real turn rate
  (`turn / inertialMass`, degrees/step).
- **Thrust** — accelerates along the facing direction at
  `thrust / inertialMass` (units/step²). **Reverse** accelerates backward along
  the facing direction at `reverseThrust / inertialMass` (the milestone ships
  have no reverse thruster — a Reverse command is ignored, as in the
  reference).
- **Drag is applied ONLY while thrusting/reversing**:
  `dragAcceleration = acceleration − velocity × dragForce × accelerationMult`,
  where `dragForce = min(drag / inertialMass, 1)`. The net acceleration is
  scaled by `0.5 × (1 + dot(thrust̂, draĝ))` so drag cannot push the ship
  into a direction it did not aim for. **No drag while coasting** — the ship
  keeps its momentum forever, exactly like the reference.
- **STOP command** — the Full-Stop fudge from the reference
  (`dragAcceleration = −vNormal × facing` when the net acceleration is opposite
  the velocity's normal component and large enough) — applied to stop-orders.
- **Autopilot** (MOVE_TO / landing) — right-click sets a move target (radius 10,
  slow 0.1, the reference's MOVE_TO order); clicking a planet drives the ship
  there (radius = planet radius, slow 1.0, the reference's MoveToPlanet) and
  the reference's auto-LAND engages once the ship is slow and inside the
  planet radius (`CanLand()`: speed < 1.0 units/step within the planet's
  sprite radius). Direct keyboard input (W/Up, S/Down, A/D) overrides the
  autopilot. The 20-unit stop-zone boundary is the reference's — inside it the
  autopilot gives up moving and starts the Stop order (turn around + thrust,
  or reverse if that is faster).
- **Landing is auto-engaged** — the reference LANDS the ship once it can
  land on the targeted planet; the milestone does the same (the landing flow
  returns to the planet menu).
- **No cloaking** — the reference has cloaking (cloak speed / disruption); the
  milestone does not.
- **No jump range / fuel cost / heat cost** — warp uses only the
  hyperdrive jump-speed gate (below). Jump-neighbor systems are real
  (map systems.txt links); Systems with no named planet are disabled rows.
- **Planets do not orbit** — they sit at their file's distance at angle 0
  (straight up from the system center), with faint target rings at the real
  orbital distances. The reference re-positions planets each day
  (speed = 360/period, angle = now*speed + offset); this milestone does not
  model the date or orbits, and the angle is pinned, documented at
  `src/ui/FlightScreen.ts`.
- **No full map model** — the flight view renders the system with the star
  and planets at their real positions, the camera centered on the ship, and
  a static starfield. The reference's full map (its star/system map, radar,
  minimap, routes) is not modeled.
- **No 3D glyphs** — the planets and star are drawn as their reference sprites
  (natural size), the ship as its reference sprite.
- **Warp requires the ship to travel at or below the installed hyperdrive's
  jump speed** (the reference's `IsReadyToJump` — the Shuttle's hyperdrive sets
  0.2 units/step = 12 u/s). The button says so when disabled
  ("No hyperdrive installed" / "Slow below the hyperdrive jump speed to warp").
- **Takeoff launches the ship at 1 unit/step in a random heading** (the
  reference's `Engine::Place`: random offset within the planet's radius +
  `velocity = angle.Unit()`). The player takes over from there.
- **Warp arrivals spawn the ship stopped at the destination planet** — the
  milestone does not model the hyperspace animation (instant jump + a 1s
  overlay), so the arrival is a parked ship, not a hyperspace-exit decel.
- **Warp destinations** are the system's real jump-neighbor systems with a
  named, loadable planet, exactly as the milestone had it.

## The corner HUD

- **Rings report 100%/mint-ship integrity** — no damage or resource model exists
  yet, so the shield/hull rings are decorative 100%. They are not live readouts.
- **No fuel/energy/heat bars** — resources are not modeled (Milestone 3+); the bars
  are omitted rather than faked as full.

## Player Info / Ship Info

- **Untracked stats are footnoted, never invented** — cargo is not tracked, combat/
  fleet ratings do not exist. The Ship Info tab shows the reference's stat table
  (model, cost, shields, hull, mass, movement, free capacities, energy/heat) computed
  from the real ship and its installed outfits (`src/game/ShipInfo.ts`). Numbers match
  the reference's Star Barge display to ~2nd decimal.
- **No outfit installation** — outfits are resolved against the real outfit catalog
  and shown grouped by category, but there is no Buy/Install button (not modeled yet).
- **No damage, no resources** — same as the corner HUD.

## The Outfitter

- **Browsing only** — the outfitter lists the planet's own stock (the shops the planet
  names) with thumbnails and details. **No install button** — installing outfits is
  not modeled (Milestone 3), so there is no working install path and no fake button.
- **Stock is read live from map planets.txt** — the shops a planet carries are the
  planet's own `outfitters`; never a hardcoded list.

## The Planet menu / Shops

- **Shops serve the planet's own stock** — the shipyard and outfitter show the
  shops the landing planet names (never a hardcoded New Boston list).
- **Unimplemented panels are hidden** — Spaceport, Bank, Trading, Job Board, Hire
  Crew, Rename, Logbook, Missions, and the rest of the reference's planet panel
  are not implemented and are omitted rather than faked.

## The ship (milestone model)

- **Single flagship** — the player has one flagship; no fleet beyond it, no cargo
  hold, no damage model.
- **Outfits are resolved but not installed** — an outfit appears in the ship's
  outfits column because the milestone ship comes with a fixed set; the install
  mechanics (slot, mass, outfit-space checks) are not modeled.
- **No cargo, no ammo, no weapons** in the milestone ship — the physics model uses
  only thrust, drag, turn, and mass.

## The start flow

- **Start flow is Milestone 1 only** — the new-pilot start (the default scenario →
  conversation → landing splash → planet menu → shipyard → first quest) is the
  only flow. No scenario loading beyond the default; no other start conditions.
- **A single mission (Intro [0]) is offered** — the intro mission accept/decline
  path is the only mission; no other missions, no mission history.

## Corner HUD / menu / screens not implemented

- **No menu-level tabs** beyond the ones wired in the Milestone 1 tail.
- **No save/load** — the game does not persist anything across reloads.
- **No minimap / global map / routes** — no global map; no route planning.
- **No sound engine for the reference's full sound set** — the milestone uses the
  small ambient set (a few UI sounds), not the reference's full audio.

## Not a bug — deliberate view choices

- **The warp picker jumps to any named planet in the destination system** — the
  picker offers one row per named planet of the destination system (the milestone's
  jump model does not pick a specific orbital position, so any named planet can be
  the destination).

## Where the code keeps the same notes

The same honesty rules are in the code, next to the code:

- `src/ui/CornerHud.ts` — rings honest 100%; no fuel/energy/heat bars.
- `src/ui/FlightScreen.ts` — camera-on-ship view, autopilot, auto-LAND, warp gates.
- `src/game/FlightSim.ts` — the reference's physics formulas, the STOP fudge,
  the autopilot (MoveTo/StoppingPoint/TurnToward).
- `src/ui/OutfitterScreen.ts` — browsing only; no install button.
- `src/ui/PlayerInfoScreen.ts` — untracked stats footnoted; no install button.
- `src/ui/PlanetMenuScreen.ts` — unimplemented panels hidden.
- `src/ui/CornerHud.ts`, `src/ui/FlightScreen.ts` — jump-range/fuel costs not modeled.
