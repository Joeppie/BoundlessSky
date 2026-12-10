# SPEC-0025 — Flight-view info display: regroup the bottom bar, fuel capacity in the corner HUD (issue #59)

Status: accepted — the owner's decisions (2026-12-10) flip it per the
template: the four confirmed spec points (08:38Z) verified by the
independent review (09:10:54Z, APPROVE — posted as a review-comment under
the author credential), the visual read of the regrouped bar and the
fuel-capacity element confirmed, and the merge decision recorded on PR
#60.
Pin: agentic-stack@6eff31d (templates/spec.md verified identical to
specs/TEMPLATE.md at that commit, 2026-12-10; docs/STACK.md records
14240c0 as the adoption pin — SPEC-0022 recorded the same verification
shape at 6eff31d).

Parity rows: docs/PARITY.md has no row for the "hud" interface —
SPEC-0024 recorded the deferral (the spec file carries the record until
the registers are free; SPEC-0021's precedent), and this spec follows
it: the corner HUD's record rides here, and the fuel readout's honesty
boundary is the "Warp gates" row's fuel note (docs/PARITY.md — the fuel
check absent, no fuel model) with docs/LIMITS.md:155-157 and :313-316
(jump fuel at Milestone 4) and :354-357 (the corner HUD's honesty note).
The bottom bar has no reference row: the reference has no flight bottom
bar — the bar is port chrome, and this spec's deviation entries carry
its record.

Reference: `data/_ui/interfaces.txt` — the "hud" interface (:1198-1267):
the fuel bar (:1245-1250 — `from -53.5 425`, `dimensions 0 -192`,
`color "fuel"`, `size 2`), the energy bar (:1251-1256) and the heat bar
(:1257-1262), which this port keeps out (resources are Milestone 3+);
the `color "fuel"` definition (:66 — .70 .62 .43 .75, the same olive/tan
as the hull ring color, :61); the shields/hull rings around the player
glyph (:1230-1238). The reference fills the fuel bar as a level:
`Engine.cpp` :756-762 — `info.SetBar("fuel", flagship->FuelFraction(),
...)`, a solid bar at capacity ≤ 3000 (MAX_FUEL_DISPLAY, :194),
segments of 100 above that; the capacity itself parses as
`capacities.fuel = attributes.Get("fuel capacity")` (`Ship.cpp:4657`).
The port already parses the attribute: `src/game/Ship.ts` :235 into
`fuelCapacity` (field :69). The reference's hud is its only in-flight
status block — there is no flight bottom bar in the reference; the bar
this spec regroups is port chrome added by this port (issue #59, the
owner's direction 2026-12-10).

Decision point (recorded, not committed): the owner's first decision on
PR #58 — a button/popup menu for the actions crowding the top-right
corner — is superseded: the corner treatment gets revisited inside this
redesign. PR #58 merges as-is; its 10rem flight-header reservation
stays for the interim. What the top-right corner holds: on main,
`.map-buttons` (the map overlay's column, src/style.css:3363-3369) and
`.fs-button` (fullscreen, coarse-pointer only, src/style.css:4055-4062);
SPEC-0024 (PR #58, unmerged) adds `.corner-hud` fixed top-right with the
flight-header reservation. Whether the regrouped bar absorbs any of the
corner's actions (the superseded popup-menu idea) or the corner stays
as PR #58 leaves it is the owner's decision at review — nothing in this
spec commits a corner change beyond the fuel element (REQ-0025.4-.6).

Decided at the PR #60 review (comment 2026-12-10T08:35:58Z, Joeppie,
author_association OWNER): the corner stays as PR #58 leaves it — the
regrouped bar absorbs none of the corner's actions. The decision point
is closed; the implementation touches the corner only for the fuel
element (REQ-0025.4-.6).

## Requirements

Each requirement is one sentence, EARS-style (WHEN ... THE SYSTEM SHALL
...), with its own ID. Tasks, scenarios, tests and commits cite these
IDs. IDs are never reused; a withdrawn requirement keeps its ID with a
withdrawn note; it is never deleted. Each REQ traces to a reference
line cited under Reference, or to one of the spec's deviation entries —
the bottom bar's layout has no reference constraint (port chrome), so
its REQs trace to the deviation entries; the fuel readout's content
honesty traces to the reference lines cited.

### (a) The bottom bar — regrouping and tighter height

- REQ-0025.1 WHEN the flight HUD renders THE SYSTEM SHALL arrange the
  bar's elements into five logical groups — state (the status line, the
  navigation line, the transient message), ship (speed, max speed,
  shields, hull), weapons (the armament chips and, while a ship is
  targeted, the target readout with Destroy / Incapacitate / Board),
  navigation (Land, Jump) and view/menu (the zoom row, Ships, the ?
  toggle) — each group an unbreakable unit, so the bar wraps only at
  group boundaries on narrow viewports. [trace: deviation 1 — port
  chrome; the reference has no flight bottom bar. The groups preserve
  the reference-cited content inside them: the status/nav lines are the
  reference's hud block (`Engine.cpp:778-813`), the shields/hull levels
  its hud bars (interfaces.txt:1225-1246), the chips the per-hardpoint
  reload counters (`Hardpoint.cpp:499-503`).]
- REQ-0025.2 WHILE the bar renders THE SYSTEM SHALL preserve every
  existing function: the zoom row's −/readout/+ (zoomIn/zoomOut and the
  percentage readout), Land (engageLand), Jump (engageJump), Ships
  (openShipsMenu), the ? help toggle, the orders (Destroy /
  Incapacitate / Board, hidden while no ship is targeted), the armament
  chips (rebuilt on outfit change), the meters and the status/nav/
  message lines — each control keeping its click target, keycap and
  disabled states. [trace: deviation 1 — port chrome; the functions are
  this port's existing contracts (e2e/flight.spec.ts,
  e2e/ship-orders.spec.ts, e2e/boarding-parley.spec.ts,
  e2e/stray-space.spec.ts, e2e/key-bindings.spec.ts, e2e/mobile.spec.ts).]
- REQ-0025.3 WHEN the flight view renders on a desktop viewport (≥ 1200
  px wide) THE SYSTEM SHALL lay the bar out as a single unwrapped row
  of at most 3.5 rem — the proposed figure, confirmed as proposed at
  the PR #60 review (2026-12-10) — and on narrower viewports wrap it
  only at group boundaries,
  keeping the touch controls above the bar (e2e/mobile.spec.ts:55-66)
  and giving the map row (the grid's 1fr) every pixel the bar gives
  back. [trace: deviation 1 — port chrome; the issue #59 complaint:
  "the normal UI reserves/steals too much space in the bottom."]

The proposed left-to-right order — state, ship, weapons, navigation,
view/menu — moves the orders cluster (today between status and meters)
into the weapons group and splits today's commands cluster into
navigation (Land, Jump — the primary movement pair, keeping its
--land/--warp tints) and view/menu (zoom, Ships, ? — secondary
controls). The grouping proposal and its order were confirmed as
specced at the PR #60 review (2026-12-10). The status stack is the
bar's tallest element today (three lines plus padding); the
tightening compresses it — tighter line spacing and cluster/button
padding — and moves the transient message line above the bar as an
overlay so it adds no height; the message-overlay mechanism was
confirmed at the same review, the height figure in REQ-0025.3 is the
gate.

### (b) Fuel capacity in the corner HUD

- REQ-0025.4 WHEN the player owns a flagship whose fuel capacity is
  greater than zero THE SYSTEM SHALL show its fuel capacity in the
  corner HUD in the reference's bar style — the hud's fuel bar element
  (interfaces.txt:1245-1250), the color "fuel" (:66), placed below the
  glyph rings as the reference stacks the bar under the rings — the bar
  drawn full (the port models no consumption: every hyperdrive hull
  behaves as if it had one jump in the tank and landing refuels it,
  docs/LIMITS.md:313-316), with the capacity number shown beside it and
  labeled as a capacity readout, never as a depletable level. [trace:
  interfaces.txt:1245-1250, :66; `Ship.cpp:4657` (the attribute);
  `Engine.cpp:756-762` (the reference's level gauge — reduced to
  capacity by deviation 2); docs/LIMITS.md:313-316.]
- REQ-0025.5 WHEN the flagship has no fuel capacity (fuelCapacity ≤ 0 —
  a hull parsed without the attribute, e.g. a ship with no hyperdrive)
  THE SYSTEM SHALL omit the fuel element — no bar, no zero. [trace:
  src/game/Ship.ts:235 parses the attribute; omission is the port's
  honesty rule (docs/LIMITS.md:356-357 — omitted rather than faked).]
- REQ-0025.6 WHILE the corner HUD renders THE SYSTEM SHALL keep drawing
  no energy or heat bar (SPEC-0024's deferral stands for those —
  resources are Milestone 3+, docs/LIMITS.md:356-357); the fuel element
  amends that deferral for fuel capacity only. [trace:
  interfaces.txt:1251-1262 (the energy/heat bars stay out);
  specs/0024-corner-hud-css.md (PR #58, unmerged — this spec's
  dependency).]

The element rides SPEC-0024's corner stack — fixed top-right, out of
flow, pointer-events none, below the overlays that cover the flight
view (REQ-0024.1-.4) — so it inherits those constraints; the rebase
after PR #58 merges brings SPEC-0024 onto main first.

### Dependency

This spec amends SPEC-0024's deferral of the hud bars (for fuel capacity
only), and SPEC-0024 lives on PR #58's branch change/cornerhud-css, not
yet on main. Implementation waits for PR #58 to merge; the branch
rebases onto main afterwards. This spec-only commit does not touch
PR #58's branch.

Done 2026-12-10: PR #58 merged (main f8f4f98, 08:41:27Z); this branch
rebased onto it — SPEC-0024 is on main, and the implementation rides
this PR.

## Scenarios

Each scenario is GIVEN-WHEN-THEN, cites a requirement ID and the test
that executes it. Human review time goes to this section, not the code.

- Scenario: the desktop bar is one row and tighter (REQ-0025.3; test
  e2e/flight-info.spec.ts — new, or an extension of e2e/flight.spec.ts)
  GIVEN a pilot in the flight view on a viewport ≥ 1200 px wide
  WHEN .flight-hud's box is measured
  THEN the bar occupies a single unwrapped row at or below the spec's
  height figure, and the map row takes the viewport's remainder (the
  grid's auto 1fr auto).

- Scenario: narrow viewports wrap at group boundaries (REQ-0025.1,
  REQ-0025.3; test e2e/mobile.spec.ts — existing contract)
  GIVEN a phone viewport with touch controls forced
  WHEN the bar wraps
  THEN each group stays intact on one row (no group splits across
  rows), and the touch controls' boxes remain above the bar's top edge
  (e2e/mobile.spec.ts:55-66).

- Scenario: every control keeps its function (REQ-0025.2; existing
  tests — no new assertions)
  GIVEN the regrouped bar
  WHEN the existing journeys run (e2e/flight.spec.ts — zoom, the Ships
  menu; e2e/ship-orders.spec.ts — destroy/incapacitate/board;
  e2e/boarding-parley.spec.ts — board, the orders hidden without a
  target; e2e/stray-space.spec.ts — the zoom buttons; e2e/key-bindings.
  spec.ts — the keycaps)
  THEN they pass unchanged — every control keeps its selector, keycap,
  click target and disabled states.

- Scenario: the fuel capacity shows (REQ-0025.4; test
  e2e/corner-hud.spec.ts — PR #58's file, extended after the rebase)
  GIVEN a player owning a ship with a fuel capacity greater than zero
  (the starter hyperdrive hull)
  WHEN the corner HUD renders
  THEN the fuel element is visible below the glyph rings, its bar is
  full in the reference's fuel color, and its number equals
  Ship.fuelCapacity.

- Scenario: no capacity, no element (REQ-0025.5; test
  e2e/corner-hud.spec.ts)
  GIVEN a flagship parsed without a "fuel capacity" attribute
  (fuelCapacity 0)
  WHEN the corner HUD renders
  THEN no fuel element exists in the HUD's box.

- Scenario: energy and heat stay out (REQ-0025.6; test
  e2e/corner-hud.spec.ts)
  GIVEN the corner HUD rendered with any owned ship
  WHEN its box is inspected
  THEN it contains no energy or heat bar element.

## Tasks

- [x] Rebase onto main after PR #58 (change/cornerhud-css) merges — the
  fuel element amends SPEC-0024's deferral, so SPEC-0024 must be on
  main first (issue #59's dependency). Done: PR #58 merged 2026-12-10
  (main f8f4f98); this branch rebased onto it.
- [x] Bottom bar: regroup into the five groups (state / ship / weapons /
  navigation / view-menu), the orders cluster merged into weapons, the
  commands cluster split (REQ-0025.1).
- [x] Bottom bar: tighter height — compress the status stack and the
  cluster/button padding; single unwrapped row at ≥ 1200 px within the
  figure (REQ-0025.3). The message-overlay mechanism was confirmed at
  the PR #60 review: the transient message overlays above the bar,
  adding no height.
- [x] Preserve every control and its contract; run the existing e2e
  journeys untouched (REQ-0025.2).
- [x] CornerHud: the fuel-capacity element — reference bar style, full
  bar, capacity number, omitted at capacity 0 (REQ-0025.4-.5);
  energy/heat stay out (REQ-0025.6).
- [x] docs/LIMITS.md: amend the corner HUD's honesty note (the fuel
  capacity readout — capacity only, no mechanics until Milestone 4);
  docs/DESIGN.md §10: the two deviation lines below.
- [ ] docs/PARITY.md: the hud interface's register row rides the next
  register edit (SPEC-0024's deferral — the spec file carries the
  record until then).
- [x] Gates: npm run typecheck, npx vitest run, npm run conformance
  (fast), the e2e journeys the diff touches.
- [x] Owner review: read the spec diff; confirm the grouping proposal
  and its order, the height figure, the message-overlay option, and the
  corner-revisit decision point. Done 2026-12-10 (PR #60 comment,
  08:35:58Z, Joeppie, OWNER): all four points confirmed as specced.

## Tests

- e2e/flight-info.spec.ts (new — or an extension of e2e/flight.spec.ts)
  — the desktop one-row geometry (REQ-0025.3).
- e2e/mobile.spec.ts (existing, unchanged) — the touch-controls-above-
  bar and header contracts survive the regrouping (REQ-0025.1, .3).
- e2e/flight.spec.ts, e2e/ship-orders.spec.ts,
  e2e/boarding-parley.spec.ts, e2e/stray-space.spec.ts,
  e2e/key-bindings.spec.ts (existing, unchanged) — the control
  contracts (REQ-0025.2).
- e2e/corner-hud.spec.ts (PR #58's file, extended after the rebase) —
  the fuel element's presence, fullness, color, capacity number,
  omission at zero, and the absence of energy/heat bars (REQ-0025.4-.6).

## Deviations

- DESIGN.md §10 line: the flight bottom bar is port chrome —
  the reference has no flight bottom bar; its layout, grouping and
  height are this port's own, and the reference constrains the content
  inside it (the status/nav lines, the shields/hull levels, the weapon
  chips, the fuel element keep their reference-cited content and style),
  not the bar itself. Why: the owner directed the redesign (issue #59,
  2026-12-10: "the normal UI reserves/steals too much space in the
  bottom. That bar should be redesigned a bit, and various
  grouped/logically grouped buttons should exist that give the
  information that is important"). Who confirmed: the owner — PR #60
  review, 2026-12-10T08:35:58Z (Joeppie, OWNER); recorded in
  DESIGN.md §10.
- DESIGN.md §10 line: the corner HUD's fuel element shows
  capacity, not level — the reference draws the fuel bar as
  FuelFraction (`Engine.cpp:756-762`); this port models no consumption
  (docs/LIMITS.md:313-316 — one jump in the tank, landing refuels), so
  the bar draws full with the capacity number beside it, labeled as a
  capacity readout. The element amends SPEC-0024's deferral of the hud
  bars for fuel capacity only; energy and heat stay deferred. Why: the
  owner chose the capacity readout now (issue #59 decision 1,
  2026-12-10); honesty — no mechanics exist to feed a level. Who
  confirmed: the owner — PR #60 review, 2026-12-10T08:35:58Z (Joeppie,
  OWNER); recorded in DESIGN.md §10.