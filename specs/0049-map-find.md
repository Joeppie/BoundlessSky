# SPEC-0049 — Star map Find: search charted systems and planets, see where ships and outfits are sold

Status: accepted — the owner approved the workstream in advance (dispatch
2026-12-16); the reviewing session accepted the diff 2026-12-16 (PR #97 review
comment).
Pin: d384092 (docs/STACK.md's recorded pin, 2026-12-11).

Parity rows: docs/PARITY.md "Star map" (`source/MapPanel.cpp`,
`MapDetailPanel.cpp` → `src/ui/MapScreen.ts`). This spec partially lifts the
recorded reduction "no planet cards / ... / Find" (docs/LIMITS.md star-map
entry, docs/PARITY.md Star map row): the Find facility and the selected
system's planet-service listing come to the port's map; planet cards stay
reduced to a text list (deviations below).

Reference: endless-sky/source/MapPanel.cpp — `Find` (:1075-1116, the search:
charted systems by name, then planets by name; best match = smallest
`Format::Search` index, prefix match wins at once; select + center, no course
planning), the 'f' key (:808-811, opens the "Search for:" dialog — hardcoded
in KeyDown, as 'd' is at :775); endless-sky/source/text/Format.cpp —
`Format::Search` (:1019-1026: case-insensitive substring, the index of the
first match, -1 when absent); endless-sky/source/MapDetailPanel.cpp —
`GeneratePlanetCards` (:542-566, the selected system's planets as cards,
deduped by planet, wormholes and inaccessible planets skipped) and
`DrawInfo`; endless-sky/source/MapPlanetCard.cpp — the card's service reads
(:51-52 `hasShipyard`/`hasOutfitter`, :215-219 the "Shipyard"/"Outfitter"
rows, medium when present, faint when not); endless-sky/source/Planet.cpp —
`HasShipyard`/`HasOutfitter` (:566-570, :599-602: the sales lists non-empty
AND the access condition passing). Data: `data/map planets.txt` (the named
`shipyard`/`outfitter` keys), `data/map systems.txt` (the named `object`
nodes — the port's `UniverseEntry.planetNames`).

Owner ask (2026-12-16, verbatim): "Also the starmap should have like endless
sky does features so you can see where a ship can be bought, or an outfit."

## Scope decision

The reference's discovery surface for "where can I buy ships/outfits" is two
pieces: **Find** (name search over charted systems and planets → select +
center) and the **planet cards** of the selected system (each planet's
shipyard/outfitter presence). The reference has no global "show all
shipyards" filter — its coloring modes are reputation/government/commodity,
not services — so a service filter would be beyond the reference, not part
of "features like endless sky does". The port adopts exactly the reference's
two pieces, at milestone scope:

- Find as an inline field on the map (the reference's dialog is a modal
  string request; the field keeps the map's key routing intact) with the
  reference's matching rules verbatim.
- The selected system's detail as a compact text list — planet name plus the
  Shipyard/Outfitter presence the reference's card reads. No sprites, no
  government/reputation/visited/description rows (the card's other rows stay
  reduced, as the rest of the detail panel does).

What stays reduced (docs/LIMITS.md star-map entry, updated by this spec's
landing): orbit radar, trade prices, the star-icon mode, shift+click plan
appending, fuel-weighted routing, fog of war — unchanged. Planet cards exist
now only as the service listing below.

## Requirements

Each requirement is one sentence, EARS-style (WHEN ... THE SYSTEM SHALL ...),
with its own ID. Tasks, scenarios, tests and commits cite these IDs. IDs are
never reused; a withdrawn requirement keeps its ID with a withdrawn note; it
is never deleted.

- REQ-0049.1 WHEN the star map is open and a non-empty query is submitted in
  its search field, THE SYSTEM SHALL select and center the best match —
  charted systems by name first, then charted planets by name — under the
  reference's rules (case-insensitive substring, `Format::Search`; the
  smallest match index wins; equal indices go to the alphabetically first
  name, systems ahead of planets; a match at index 0 — the query is a prefix
  of the name — wins at once), and SHALL NOT plot a course (the reference's
  Find selects and centers, it never plans).
- REQ-0049.2 THE SYSTEM SHALL scope Find's candidates to the charted set —
  the seen systems in normal charting, the whole universe while the debug
  reveal flag holds (SPEC-0044.7) — the reference's `CanView` gate reduced to
  the port's charting model.
- REQ-0049.3 WHEN no charted system or planet matches the query, THE SYSTEM
  SHALL change nothing (the reference's Find leaves the selection and the
  view when no match is found).
- REQ-0049.4 WHILE the map is open, THE SYSTEM SHALL list the selected
  system's named planets with each planet's shipyard and outfitter presence —
  the reference's `MapPlanetCard` reads — the presence read from map
  planets.txt's named `shipyard`/`outfitter` keys, and a planet carrying
  neither listed by name alone.
- REQ-0049.5 WHEN the search field holds focus, THE SYSTEM SHALL route keys
  to the field only: the map's close/zoom keys ('d', the map/abort bindings,
  +/-) do not act on the map while the field is being typed into.
- REQ-0049.6 WHEN 'f' is pressed while the map is open and the search field
  does not hold focus, THE SYSTEM SHALL focus the field (the reference's Find
  key, MapPanel.cpp:808, hardcoded in KeyDown as 'd' is).

## Scenarios

Each scenario is GIVEN-WHEN-THEN, cites a requirement ID and the test that
executes it. Human review time goes to this section, not the code.

- Scenario: the best match (REQ-0049.1, REQ-0049.3; test
  src/ui/MapScreen.test.ts — findMapTarget)
  GIVEN a universe fixture and a charted set, WHEN a query is submitted, THEN
  the smallest-index match wins across systems then planets (case-insensitive,
  e.g. "menkent" finds Menkent; a system name ahead of a planet at equal
  index), a prefix match (index 0) wins at once, and a query matching
  nothing returns null — the selection and view unchanged.

- Scenario: the charted scope (REQ-0049.2; test src/ui/MapScreen.test.ts —
  findMapTarget)
  GIVEN a universe whose charted set excludes a system, WHEN a query matches
  only that system, THEN Find returns null (the reference's CanView gate —
  an uncharted system is not a candidate, seen or revealed set decides).

- Scenario: the service listing (REQ-0049.4; tests src/data/PlanetData.test.ts
  — buildPlanetServices; src/ui/MapScreen.test.ts — systemDetailRows)
  GIVEN map planets.txt's real tree, THEN New Boston carries a shipyard and
  outfitters and an unnamed-service planet carries neither; GIVEN a selected
  system whose planetNames repeat one planet (a ringworld), THEN the listing
  carries the planet once (the reference's `shown` dedupe).

- Scenario: typing into the field (REQ-0049.5, REQ-0049.6; e2e
  e2e/map-find.spec.ts)
  GIVEN the star map open over the flight view, WHEN 'f' focuses the field
  and a query containing the map's close key ('d') is typed into it, THEN the
  map stays open and the field holds the query; submitting it selects the
  matching planet's system and the detail panel lists the planet with its
  Shipyard/Outfitter rows.

## Tasks

- [ ] Spec file (this file)
- [ ] src/data/PlanetData.ts — `buildPlanetServices` (pure: the named
  shipyard/outfitter keys per planet) + `loadPlanetServices` (memoized over
  the same fetch) (REQ-0049.4)
- [ ] src/ui/MapScreen.ts — the search field + Find button, `findMapTarget` /
  `searchIndex` / `systemDetailRows` (pure, exported), the detail panel,
  'f' focus, the typing guard in handleKey, the header comment's reduction
  notes (REQ-0049.1-.6)
- [ ] src/style.css — the field and the detail panel's styles
- [ ] Tests — src/data/PlanetData.test.ts, src/ui/MapScreen.test.ts
  (REQ-0049.1-.4); e2e/map-find.spec.ts (REQ-0049.5, .6 and the flow)
- [ ] Gates: typecheck, vitest, conformance (fast), credential sweep; headless
  visual check of the map with the features

## Tests

- src/ui/MapScreen.test.ts — REQ-0049.1, .2, .3 (findMapTarget over fixtures:
  system match, planet match, case-insensitivity, prefix short-circuit,
  alphabetical tie-break, charted scope, no match) and REQ-0049.4
  (systemDetailRows: dedupe, flags).
- src/data/PlanetData.test.ts — REQ-0049.4 (buildPlanetServices over the real
  map planets.txt: New Boston's shipyard + outfitters, a no-service planet).
- e2e/map-find.spec.ts (tier: fast) — REQ-0049.5, .6 and the flow: the field
  swallows the close key while focused, 'f' focuses it, a planet query
  selects its system and the panel lists the planet's services.

## Deviations

The reference's surface, reduced to this milestone's model. Concretely:

1. Find's dialog (MapPanel.cpp:810, `DialogPanel::RequestString`) becomes an
   inline field on the map; Escape while the field holds focus does not
   cancel a dialog (there is none — the field swallows the key, the map
   closes via Done as before). The matching rules are the reference's.
   (REQ-0049.1, REQ-0049.5)
2. Find's candidate gate — the reference's `IsValid() && !Inaccessible() &&
   CanView` (:1080) — reduces to the port's charted set: the seen systems
   (or the whole universe under the debug flag). Inaccessible systems do not
   exist in the port's universe index (beyond-patir, docs/LIMITS.md).
   (REQ-0049.2)
3. The detail is a text list, not the reference's planet cards: no sprite, no
   government/reputation/visited/description rows; the Shipyard/Outfitter
   rows show when present (the card draws them faint when absent too — the
   list omits the absent labels, the planet's name carrying the row). The
   listing carries the system and planet names as they are — the banner's
   "unexplored system" wording is the map's name rendering (KnowsName), not
   the detail's; the reference's detail panel draws the selected system's
   name too. The reference's card skips wormhole and inaccessible planets
   (MapDetailPanel.cpp:551-555); the port's `planetNames` carries every named
   top-level object, wormholes included — a wormhole lists by name with no
   service rows. Duplicate names in one system (ringworlds) list once, the
   reference's `shown` dedupe. (REQ-0049.4)
4. Service presence is the named-key test on map planets.txt — the same
   reduction the port's Planet carries (planetHasOutfitter, src/game/Planet.ts:
   222-231: no planet at this pin sets an access condition). The reference's
   `HasShipyard`/`HasOutfitter` additionally require a non-empty sales list
   and the access condition (Planet.cpp:566-570, :599-602); stock-level
   emptiness is not read here — the named shop's presence is the map's
   signal, and the shop screens read the stock. (REQ-0049.4)

Deviation-log lines the orchestrator adds to docs/DESIGN.md §10 /
docs/LIMITS.md / docs/PARITY.md (owned by other branches this round; we do
not edit them):

- "Star map Find + planet-service listing (SPEC-0049): the map carries the
  reference's Find facility (name search over charted systems and planets —
  MapPanel::Find) as an inline field, and the selected system's planet
  listing with shipyard/outfitter presence (the MapPlanetCard reads, as a
  text list). Partially lifts the recorded 'no planet cards / Find'
  reduction; orbit radar, trade prices, star mode stay reduced."