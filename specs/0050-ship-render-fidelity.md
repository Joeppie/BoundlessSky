# SPEC-0050 — Ship render fidelity: sprite-natural draw sizes, no side thrusters, per-engine flare sprites

Status: accepted — the owner approved the workstream in advance (dispatch
2026-12-16); the reviewing session accepted the diff 2026-12-16 (PR #100 review
comment).
Pin: d384092 (docs/STACK.md's recorded pin, 2026-12-11).

Parity rows: docs/PARITY.md "Flight view" (`source/Engine.cpp`,
`source/Ship.cpp`, `source/shader/BatchDrawList.cpp` → `src/ui/FlightScreen.ts`)
and "Outfits" (`source/Outfit.cpp` → `src/game/Outfit.ts`). The three rows
below lift recorded reductions: the ship-sprite draw size (the nominal-box
stand-in of issue #6 / SPEC-0009 was a load-time stand-in only — the
natural-size resize never ran), the thruster flares (the port's generic
fallback flames vs the reference's engine-point flare sprites), and the
outfit flare-sprite keys (parsed nowhere until now).

Reference: endless-sky/source/Drawable.h (:88-90: "A zoom of 1 means the
sprite should be drawn at half size"); Drawable.cpp (:70-81 `Width`/`Height`
= 0.5 × zoom × scale × sprite dimensions; :170-175 the sprite node's `scale`
child); shader/BatchDrawList.cpp (:80-83 the unit vector carries
0.5 × Drawable zoom; :128-160 the sprite's HEIGHT axis runs along the facing
unit, WIDTH perpendicular); Angle.cpp (:44-49: 0° is up, clockwise);
Ship.cpp (:160-165 `FlareCurve` = (x², x³); :167-171 `ScaledFlareCurve`;
:173-207 `DrawFlareSprites` — per engine point, per aggregated flare entry,
min(count, 3) copies at point.zoom × the curve scale; :547-586 the
"engine"/"reverse engine"/"steering engine" parse; :68-69 the side/steering
tables; :2206-2220 `drawEngineFlares` — a kind draws only when its point list
is non-empty and its flare-sprite list is non-empty); Outfit.cpp (:316-330
the "flare sprite"/"reverse flare sprite"/"steering flare sprite" keys, each
with the sprite node's `scale` child; :189-199 `AddFlareSprites` merges by
sprite+scale summing counts; :694-700 `Add` aggregates per installed count).
Data: no `scale` line in any ships.txt at the pin (measured 2026-12-16); no
human shipyard hull states a "steering engine" line (measured 2026-12-16 —
the declarers are the alien hulls: avgi ships.txt:70-108 and friends, whose
engines state a "steering flare sprite", avgi outfits.txt:361-363 and the
Magnetoplasma Drive's :308); the avgi outfits carry `scale` children on their
flare sprites (avgi outfits.txt:362-594).

## Findings (the owner's report, 2026-12-16, verified against the code)

1. **Draw size.** Every sprite path in FlightScreen.ts (star :2418, planet
   :2509, moon :2547, flagship :2585, traffic :4560) reads
   `naturalWidth`/`naturalHeight` off the SVG `<image>` element — a property
   SVG images do not have (verified in headless chromium:
   `'naturalWidth' in svgImage === false`). The read is always `undefined`,
   the resize branch never runs, and every body keeps its nominal placeholder
   box. Ships therefore draw at SHIP_BOX 25×35 world units stretched to the
   box, not at the reference's sprite-natural half size: mbounders.png is
   110×170 px → the reference draws 55×85 world units, the port drew 25×35;
   scout.png 60×90 → 30×45 vs 25×35. The star/planet/moon boxes happen to
   match their typical sprites at the pin (g5 88×88 → 44 = STAR_BOX; cloud6
   180×180 → 90 = PLANET_BOX), which is why only the ships read wrong — the
   owner's "some ships" is "every ship, worst on the big ones".
2. **Side thrusters.** buildFlames' generic fallback (:2763-2775) adds a
   side-left/side-right puff slot to every hull that declares no steering
   engine point, and refreshFlames shows it on turns — the owner's "side
   thrusters". The reference draws steering flares only from declared
   "steering engine" points with the engine's own "steering flare sprite"
   (Ship.cpp:2216-2219): no human shipyard hull declares a point, so the
   reference never flares the sides of a human ship; the alien hulls that do
   declare points (avgi and friends) flare their RCS sprites, which the port
   never drew — its generic puff stood in for both.
3. **Alien effects.** The reference's flare visuals come from the installed
   engine OUTFIT's own sprites ("flare sprite" / "reverse flare sprite" /
   "steering flare sprite", with the node's `scale` child — the avgi engines
   scale theirs down to 1/16), aggregated per installed count and drawn at
   the hull's engine points. The port's Outfit parser drops the three keys
   (Outfit.ts:74-78 skips non-numeric children) and buildFlames draws the
   same generic teardrop on every hull — human and alien alike.

## Requirements

- REQ-0050.1 WHEN a ship sprite (flagship or traffic) loads THE SYSTEM SHALL
  draw it at half its natural pixel dimensions (one sprite pixel = two world
  units, Drawable.h:88-90), centered on the ship, the nominal box serving
  only as the pre-load stand-in — the resize reading the natural size through
  an HTMLImageElement, the only element that carries it.
- REQ-0050.2 WHEN a star, planet or moon sprite loads THE SYSTEM SHALL apply
  the same natural-size resize (the one broken mechanism, one fix), and a
  named planet's landing radius SHALL read half its sprite's smaller
  dimension (the reference's StellarObject::Radius), not the nominal box's.
- REQ-0050.3 WHEN the flagship turns THE SYSTEM SHALL draw no side-thruster
  visual: a steering flare rides only a hull-declared "steering engine"
  point (none at the pin), never a generic puff (Ship.cpp:2216-2219).
- REQ-0050.4 WHEN the flagship thrusts in a kind whose installed engines
  state a flare sprite THE SYSTEM SHALL draw that sprite at every declared
  engine point of the kind — min(count, 3) copies per merged entry, sized
  0.5 × point.zoom × node scale × natural pixels × FlareCurve(held/12), the
  copies' transform carrying the point's facing and gimbal swing
  (Ship.cpp:173-207, Outfit.cpp:316-330).
- REQ-0050.5 WHEN a kind's installed engines state no flare sprite, or the
  hull declares no point of the kind, THE SYSTEM SHALL draw no flare for it
  (Ship.cpp:2206-2220 — the reference's fallback is silence), superseding
  the port's generic per-kind teardrop fallback (the owner-feel deviation it
  recorded, FlightScreen.ts:2679-2682, is withdrawn by this ask).

## Scenarios

- Scenario: flagship draws at sprite size (REQ-0050.1; headless look,
  /tmp/opencode screenshots; unit pin in FlightScreen.test.ts for the
  natural-size helper's contract is DOM-bound — the look is the check)
  GIVEN the Eden scenario's shipyard sold a human hull (Marauder Bounder,
  sprite 110×170)
  WHEN the flight view draws the flagship after the sprite loads
  THEN the flagship `<image>` carries width/height 55×85 world units
  (not the 25×35 box), and traffic ships of the same hull match.
- Scenario: alien hull draws its own flare (REQ-0050.4; headless look)
  GIVEN an alien hull whose engines state a flare sprite (avgi: scaled)
  WHEN thrust is held
  THEN the flare draws as the outfit's sprite image at the hull's engine
  points, not the generic teardrop, and the human hull draws its ion/plasma
  flare sprite in turn.
- Scenario: no side thrusters (REQ-0050.3; headless look + unit)
  GIVEN a human shipyard hull (none declares a steering engine point at the
  pin)
  WHEN the ship turns
  THEN no flame element of a side kind is built or shown; an alien hull that
  declares points (Koryfi) flares its engine's steering sprite instead.
- Scenario: flare aggregation from real data (REQ-0050.4/.5;
  test src/game/ShipInfo.test.ts)
  GIVEN the human engines catalog and the Scout hull
  WHEN aggregateFlareSprites reads the installed outfits
  THEN the forward entries are the Scout's thrusters' sprites with merged
  counts, the reverse/steering lists carry only what the data states, and an
  engine with no flare sprite contributes nothing.

## Tasks

- [x] Natural-size helper (HTMLImageElement, cached per URL) applied to the
  five sprite load paths; planet radius reads the true sprite radius.
- [x] Outfit parses the three flare-sprite keys with their `scale` child;
  aggregateFlareSprites merges by sprite+scale summing counts.
- [x] buildFlames rebuilds from declared engine points × aggregated entries
  (image copies); generic fallbacks (stern/bow/side puffs) removed;
  refreshFlames places the images on the reference's curve.
- [x] Headless look: human + two alien hulls, sizes and effects compared
  against the reference's model; screenshots in /tmp/opencode.

## Tests

- src/game/ShipInfo.test.ts — flare-sprite parse (keys + scale child),
  aggregateFlareSprites on the real catalogs (REQ-0050.4/.5).
- src/ui/FlightScreen.test.ts — the flare-slot plan pin (kinds × points ×
  entries × copies: a human hull plans no side kind, Koryfi plans its RCS
  copies) and the natural-size contract as a pure seam where one exists
  (REQ-0050.1/.3/.4).
- Headless chromium look (not a committed test): /tmp/opencode/shiplook.mjs
  drives the Eden shipyard per hull; screenshots /tmp/opencode/{hull}-*.png.

## Deviations

- DESIGN.md §10 row text (for the orchestrator): "Flight view: ship and body
  sprites draw at their natural pixel half-size (the reference's zoom-1
  half-size rule) — the load-time resize reads the natural size through an
  HTMLImageElement, the element that carries it; thruster flares draw the
  installed engines' own flare sprites at the hull's engine points, and no
  side-thruster visual exists (the reference has none for any shipyard hull).
  Owner ask 2026-12-16; SPEC-0050."
- The flare sprite's frame animation ("frame rate" on the sprite line) is not
  run: the port draws frame 0, the whole port's sprite policy (SPEC-0009).
- Traffic ships draw no flares at all (the reference flares every ship): a
  pre-existing gap, untouched by this spec — the owner's ask was the ships
  he flies and their size.
- Flares draw over the hull sprite regardless of the point's under/over side
  (the reference splits them under/over, Ship.cpp:2280/:2304): the port's
  single ships-group layer keeps one order; pre-existing, untouched.
