# SPEC-0009 — Flight view: placeholder stand-ins while sprites load

Status: proposed — the owner's instruction of 2026-12-08 ("find the highest
priority open issue and address it in a PR made from your fresh branch")
selected issue #6 ("Flight view: placeholder shapes while sprites load
(unidentified bodies, unscanned ship glow)"); this spec is that change set.
The status flips at review per the template.
Pin: agentic-stack@6eff31d (templates/spec.md verified identical to
specs/TEMPLATE.md at that commit).

Parity rows: none directly — the placeholder is new behaviour with no
reference counterpart (issue #6: "There is therefore no reference behaviour
to copy here"); each REQ below traces to the DESIGN.md §10 deviation entry
this change adds. Context row: docs/PARITY.md "Renderer" (the SVG flight
view itself is already a recorded deviation).

Reference: the reference serves all content from local disk, so its sprites
appear effectively instantly and it has no placeholder or "unidentified"
state at all (issue #6). What the reference does supply, and this change
reuses, is the ship's radar relation — `source/Engine.cpp:85-103`
(Ship::RadarType), ported as `shipRadarType` in FlightScreen.ts — the
classification the glow's colour reads. Our side of the gap:
`src/util/content.ts` (the CDN/dev content base — the Pages build pulls
sprites from jsDelivr at runtime) and `FlightScreen.setSpriteFrame0` (the
frame-0 candidate chain; an exhausted chain removes href and the element
draws nothing forever). The README records the same delivery model's
known caveat: a poisoned CDN cache entry hides a flight-view sprite until
the cache heals.

## Requirements

- REQ-0009.1 WHEN a system is entered and a stellar body's (planet, moon or
  star) sprite has not loaded, THE SYSTEM SHALL draw a dark placeholder
  disc at the body's position, sized to half the body's nominal world box
  (the 90/50/44-world-unit boxes the view's `<image>` elements carry
  until each sprite's natural size replaces them on load — the reference's
  drawn size for a typical sprite of each kind, half its natural pixels,
  Drawable.h: zoom 1 = half size).
- REQ-0009.2 WHEN a body sprite's load event fires, THE SYSTEM SHALL
  remove that body's placeholder disc (the real sprite takes over).
- REQ-0009.3 WHEN a sprite's candidate chain is exhausted without any load
  (the sprite never arrives), THE SYSTEM SHALL keep the placeholder disc —
  no empty sky.
- REQ-0009.4 WHEN the flagship's or a traffic ship's sprite has not
  loaded, THE SYSTEM SHALL draw a soft glow orb colour-coded by the ship's
  radar relation — the same `shipRadarType` classification the radar dots
  use — and remove it on load or keep it on failure as in
  REQ-0009.2 and REQ-0009.3.
- REQ-0009.5 WHEN placeholders are drawn, THE SYSTEM SHALL keep them out
  of the pointer path (`pointer-events: none`) and add no per-frame work
  beyond the existing transform updates: the body discs are static, the
  traffic glow rides its ship group's per-frame transform, and the
  flagship glow rides the ship group's transform.
- REQ-0009.6 THE SYSTEM SHALL keep the stand-in boxes at or below the
  reference's drawn size for their kind, so a stand-in never overstates
  scale: the star box at the drawn sun (44u, half the ~88px star sprite),
  and a binary system's suns keep at least one solar span — one sun's
  width — of edge-to-edge clearance at their separation (the owner's
  bench, 2026-12-10: Alhena, the Mainsail start's system — its 92.4u
  binary separation against the drawn sun; at the old 220u box the two
  pre-load suns overlapped past their centers, the owner's report).

## Scenarios

- Scenario: stand-ins never overstate scale (REQ-0009.1, REQ-0009.6; test
  src/ui/FlightScreen.test.ts "the binary suns keep at least one solar span
  of clearance at the drawn size")
  GIVEN Alhena — the Mainsail start's system — and its binary suns at a
  92.4u separation
  WHEN the placeholders are drawn before the sprites decode
  THEN the two sun discs keep at least one solar span — one sun's width —
  of edge-to-edge clearance.

- Scenario: a system whose sprites never arrive (REQ-0009.1, REQ-0009.3,
  REQ-0009.4; test e2e/flight.spec.ts "sprite placeholders: a system whose
  sprites never arrive still reads as a system")
  GIVEN every content image request fails
  WHEN the flight view is entered and a swarm is spawned
  THEN a placeholder disc is visible for the stellar bodies, the
  flagship's glow is visible, and a spawned traffic ship's glow is
  visible — and all of them persist (the sprites never arrive).
- Scenario: the stand-ins swap out once the sprites load (REQ-0009.2,
  REQ-0009.4; test e2e/flight.spec.ts "sprite placeholders: the stand-ins
  swap out once the sprites load")
  GIVEN every content image request is delayed by several seconds
  WHEN the flight view is entered
  THEN the placeholder discs and the flagship glow are visible while the
  sprites are pending, and every placeholder is gone once the sprites
  have loaded.
- Scenario: placeholder geometry (REQ-0009.1, REQ-0009.4; test
  src/ui/FlightScreen.test.ts "the sprite load-time placeholders")
  GIVEN the nominal world boxes the view's `<image>` elements carry
  WHEN the placeholder radius is read for each kind
  THEN each body radius equals half its box (planet 45, moon 50, star
  110) and the ship glow radius wraps the 25×35 nominal hull box.

## Tasks

- [x] Nominal-box constants and `spritePlaceholderRadius` (REQ-0009.1,
  REQ-0009.4)
- [x] Placeholder discs for stars, planets and moons; removal on load
  (REQ-0009.1, REQ-0009.2, REQ-0009.3)
- [x] Glow orbs for the flagship and traffic; `trafficShipRadarType`
  extraction; removal on load (REQ-0009.4)
- [x] Pointer-events none; the glow riding existing transforms
  (REQ-0009.5)
- [x] Unit tests for the geometry (REQ-0009.1, REQ-0009.4)
- [x] e2e tests for both journeys (REQ-0009.1 – REQ-0009.4)
- [x] DESIGN.md §10 deviation row
- [ ] Frame-budget numbers after the change (REQ-0009.5)

## Tests

src/ui/FlightScreen.test.ts (the geometry, REQ-0009.1 and REQ-0009.4);
e2e/flight.spec.ts (both journeys, REQ-0009.1 – REQ-0009.4);
docs/PERF.md (the frame budget, REQ-0009.5 — the stand-ins are removed on
load, so the harness measures the steady state without them).

## Deviations

DESIGN.md §10 entry added by this change: the flight view draws
placeholder stand-ins while a sprite loads — a dark disc for planets,
moons and stars, a relation-coloured glow orb for the flagship and
traffic — and keeps them when a sprite fails every spelling. The
reference has no such state: it serves content from local disk. Why: our
runtime CDN delivery can lag, and an exhausted sprite family draws
nothing forever; the stand-in is a delivery mitigation, not reference
behaviour. Who confirmed: pending — the owner confirms at review (lane C:
FlightScreen.ts matches the critical-path flight pattern; the issue's
open aesthetic questions — the disc's fog look, the glow palette and
size, the asteroid/minable/flotsam treatment — stay with the owner; this
change takes the issue's own conservative defaults and leaves those
questions open). When: at review.