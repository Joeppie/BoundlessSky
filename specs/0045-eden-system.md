# SPEC-0045 — Eden: the debug test system

Status: proposed — the owner's ask (2026-12-15, verbatim): "there should be a
test-system that isnt even on the map for debug-jumps where we have every single
ship for sale and every single system, for all races, and have a circle of
asteroids going around the sun for each and every mineral. This system could be
called eden, and is not in the game files, it just exists as debug." Status
accepted at review 2026-12-15 (PR #93 review comment); the reviewing session
did not write the diff.
Pin: agentic-stack@d384092 (docs/STACK.md's recorded pin, 2026-12-11).

Parity rows: none — Eden is debug-only content, not reference behavior. Every
REQ below traces to a deviation entry (the Deviations section) and the owner's
ask. Eden is not reference content: it exists only as TypeScript, never as a
data file, and never appears in the universe index or on the star map.

Reference: endless-sky v0.11.4 (the pinned submodule) — the machinery Eden
reuses, not its content:

- Minable placement: `Minable::Place` (Minable.cpp:171-205) places a minable on
  an ellipse whose scale is a random fraction of the belt radius; the port's
  scene builder carries the same math (src/game/SystemScene.ts,
  `buildScene`'s minable arm).
- Multiple belts: the reference's System carries a `WeightedList<double>` of
  belt radii (System.cpp:330-338, :524-526) and `AsteroidField::Add` places
  each minable at a random belt pick (AsteroidField.cpp:70-80). This build
  reduces belts to the single `System.belt` radius (src/game/System.ts); Eden's
  per-mineral rings need a per-ring radius (Deviations).
- The mineral set: data/harvesting.txt defines the minables and the harvest
  outfits; the outfits carrying the `minable` attribute are the minerals
  (Minable.cpp payload drops, MinablesData.ts). Eden enumerates them from the
  parsed file at runtime — no hardcoded list.
- The ship catalog: the reference loads every ship file into one catalog
  (Ship.cpp); this build's catalog is src/data/FleetData.ts `loadShipCatalog`
  over every race's ship files. Eden's shipyard stock enumerates that catalog.

## Requirements

- REQ-0045.1 WHEN a warp destination is named "Eden" THE SYSTEM SHALL resolve
  it to the synthetic system defined in src/game/Eden.ts — the system loader,
  the planet loader and the shipyard loader each resolve Eden's names to the
  synthetic definitions, and no data file is consulted for them.
- REQ-0045.2 THE SYSTEM SHALL place in Eden one star at the system center and
  one asteroid ring per mineral the harvest data defines — every harvest outfit
  with the `minable` attribute, enumerated from data/harvesting.txt at runtime
  — each ring's asteroids being the minables that drop that mineral, placed by
  the existing minable placement machinery at a per-ring radius.
- REQ-0045.3 THE SYSTEM SHALL give Eden one landable planet with a spaceport
  and a shipyard, and that shipyard's stock SHALL be the entire ship catalog:
  every ship model every race's ship files define, enumerated from the
  catalog the fleet layer builds, not a copy of it.
- REQ-0045.4 THE SYSTEM SHALL NOT place Eden in the universe index, the star
  map, the jump links, the planet-to-system index or the planet-facts index —
  Eden is never charted, never routable and never listed; only the debug warp
  reaches it.
- REQ-0045.5 THE SYSTEM SHALL spawn no traffic and no raid fleets in Eden: the
  system carries no government, no fleet-arrival events, no raid fleets and no
  links.
- REQ-0045.6 THE SYSTEM SHALL carry no hazards in Eden: no hazard/haze/shroud
  lines (the parser skips them), no trade lines (the trading button stays
  hidden), and a departure distance of 1000 like a normal system.

## Scenarios

- Scenario: Eden loads through the world's system lookup (REQ-0045.1; test
  src/game/Eden.test.ts — "the loaders resolve Eden")
  GIVEN the fetch layer mocked over the real data files
  WHEN loadSystem("Eden") runs
  THEN the synthetic Eden system comes back and "map systems.txt" is never
  fetched; loadPlanet("Eden Prime") and loadShipyards(["Eden Yards"]) likewise
  resolve to the synthetic planet and the full-catalog stock.
- Scenario: every mineral has a ring (REQ-0045.2; test src/game/Eden.test.ts)
  GIVEN the real harvesting.txt parsed
  WHEN Eden's rings are built
  THEN every harvest outfit with the `minable` attribute has exactly one ring,
  the ring's minable drops that mineral, every ring sits at its own radius, and
  each ring carries the fixed debug count.
- Scenario: the rings place through the existing machinery (REQ-0045.2; test
  src/game/Eden.test.ts — the buildScene arm)
  GIVEN Eden's system and the real star masses
  WHEN buildScene places the scene
  THEN every asteroid instance is a minable, the instances land on their
  ring's ellipse, and the star sits at the center.
- Scenario: the shipyard stock is the full catalog (REQ-0045.3; test
  src/game/Eden.test.ts)
  GIVEN the real ship files parsed into the catalog
  WHEN the Eden stock is built
  THEN the stock equals the catalog by count and by name, with spot checks
  across races (human, hai, bunrodea, drak, korath, quarg, pug, remnant, iije,
  avgi, incipias, vyrmeid, wanderer).
- Scenario: Eden is off the chart (REQ-0045.4; test src/game/Eden.test.ts)
  GIVEN the real map systems.txt and map planets.txt parsed
  WHEN the universe index and the planet index are built
  THEN neither carries "Eden" nor "Eden Prime", and no system links to Eden.

## Tasks

- [ ] specs/0045-eden-system.md (this file)
- [ ] src/game/Eden.ts — the synthetic system, planet, rings and stock (REQ-0045.1/.2/.3/.5/.6)
- [ ] src/game/System.ts + src/game/SystemScene.ts — the per-ring radius hook (REQ-0045.2)
- [ ] src/data/FleetData.ts — the catalog build extracted as a pure function the tests share (REQ-0045.3)
- [ ] src/data/SystemData.ts, src/data/PlanetData.ts, src/data/ShipyardData.ts — the three resolution hooks (REQ-0045.1)
- [ ] src/game/Eden.test.ts (see Tests)

## Tests

- src/game/Eden.test.ts (REQ-0045.1-.4) — the loader hooks over a mocked fetch
  layer, the ring coverage over the real harvesting.txt, the stock against the
  real catalog built by FleetData's extracted build, the buildScene arm, and
  the absence from the universe and planet indexes. No e2e: every claim here is
  pure logic (the e2e-tier law, SPEC-0028 REQ-0028.1) — nothing is
  browser-bound.

## Deviations

- The reference places minables on a system's weighted belt list
  (System.cpp:330-338, AsteroidField.cpp:70-80); this build reduces belts to
  the single System.belt radius. Eden needs one ring per mineral, so
  SystemAsteroid carries a debug-only optional `ringRadius` that buildScene
  reads in place of the system belt; parsed systems never set it, so their
  placement is unchanged. Confirmed by the owner's ask ("a circle of asteroids
  going around the sun for each and every mineral"), 2026-12-15.
- "every single ship for sale ... for all races" is read as: the shipyard stock
  enumerates the entire ship catalog the fleet layer builds — every ship node
  every race's ship files define, variants included. "every single system" is
  served by the debug warp (the parallel change/debug-menu branch's warp-to-
  system action), not by Eden's contents; Eden is one system. Flagged for the
  orchestrator in the PR body.
- The exotic minerals (Void Orchid, Voidfish, Integral Wood) get rings too: the
  harvest data defines them as minerals (the `minable` attribute), and the ask
  is "each and every mineral". Their rings use the first minable in file order
  that drops them. The payloadless minables ("unknown", the tiny water droplet)
  drop no mineral and get no ring.
- Eden's planet carries no outfitter: the shipyard's "Sell Hull" downgrades to
  a plain sale (the planetHasOutfitter gate, Planet.ts) — acceptable for a test
  system, noted here rather than built.
- Eden carries no trade lines: the trading button stays hidden (the system's
  trade map is empty; systemHasTrade reads the universe index, where Eden does
  not exist). Trading in Eden was not asked for.
- The ring layout (base radius 1500, step 350, 12 asteroids per ring, energy
  2.0, planet at distance 800, star/g5) is a debug-scale choice: the rings fit
  inside the hyperspace arrival distance (11000 + the star's habitable 625).