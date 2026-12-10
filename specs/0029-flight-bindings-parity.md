# SPEC-0029 — Flight-view bindings: parity with the reference's keys.txt defaults

Status: proposed — the owner's four binding decisions are recorded on issue
#25 (the issue body, 2026-12-08, and the comment of 2026-12-10T09:18:02Z);
this spec lands them. Fork 1 (WASD) was decided 2026-12-09; forks 2-4 were
confirmed 2026-12-10, which unblocked the issue.

Pin: 14240c0 (agentic-stack, docs/STACK.md)

Parity rows: PARITY.md "Flight movement + commands" — the dispatch side:
the flight view and the star map honour the binding table, and this spec
moves the table's defaults from the port's old hardcoded set to the
reference's keys.txt letters for the commands the port models. The WASD
aliases, the Esc destination and the unbound commands are deviation entries
(DESIGN.md §10 / docs/LIMITS.md) for new behavior.

Reference: endless-sky/keys.txt (v0.11.4, the read-only submodule) — the
reference's default binding file (loaded base, GameData.cpp:211-212, user
config over it): :7 "Fire primary weapon" 9 (Tab), :10 "Land on planet /
station" 108 (L), :12 "Talk to selected ship" 116 (T), :14 "Initiate
hyperspace jump" 106 (J), :15 "Select next ship" 110 (N), :16 "Select
nearest hostile ship" 114 (R), :21 "View star map" 109 (M), :1 "Show main
menu" 27 (Esc); the arrows :2-4 and :6 (Forward thrust / Turn left / Turn
right / Reverse — 1073741903-1073741906, no WASD). Engine.cpp:2229-2246
(STOP = shift+BACK only). MapPanel.cpp:775 (the map's close keys). Command
.cpp:46-88 (the description strings the options screen shows). The port's
binding model: SPEC-0012 (the table, the remap, the live hints); the Esc
destination: SPEC-0015; the jump key: SPEC-0006; the stray Space re-fire:
SPEC-0014.

## Requirements

Each requirement is one sentence, EARS-style (WHEN ... THE SYSTEM SHALL ...),
with its own ID. Tasks, scenarios, tests and commits cite these IDs. IDs
are never reused; a withdrawn requirement keeps its ID with a withdrawn
note; it is never deleted.

- REQ-0029.1 WHEN the flight view or the star map dispatches a key THE
  SYSTEM SHALL do so through the binding table whose defaults are the
  reference's keys.txt letters for every command the port models: Talk to
  selected ship on T (keys.txt:12) and Select next ship on N (keys.txt:15)
  — the port's old T (target nearest) moves to N and hail moves H → T —
  alongside the letters the port already shared with the reference: land L
  (keys.txt:10), jump J (keys.txt:14), star map M (keys.txt:21), fire
  Tab (keys.txt:7), reverse S/Down and stop Shift+S / Shift+Down.
- REQ-0029.2 THE SYSTEM SHALL keep the WASD aliases alongside the arrows
  for thrust, turn and reverse — a recorded deviation (DESIGN.md §10; the
  owner's fork 1, issue #25, 2026-12-09): the reference binds the arrows
  alone (keys.txt:2-4, :6), and strict parity would free W/S/D/A for the
  reference's secondary-select (W), scan (S), fighters (D) and afterburner
  (A) commands, none of which the port models — dead keys that would hurt
  players who expect WASD.
- REQ-0029.3 THE SYSTEM SHALL NOT bind a command the port does not model,
  and the keys the reference gives such commands SHALL stay unbound or
  inert: R (Select nearest hostile ship, keys.txt:16 — inert since
  SPEC-0006, the command is not modeled), H (the reference's Fleet: Hold
  position — no escorts; freed by the hail move to T), and the rest of
  keys.txt's unmodeled set, recorded as gaps in docs/LIMITS.md (the
  owner's fork 4, issue #25, 2026-12-10: each command binds when its
  command is modeled; the rest stays a recorded gap).
- REQ-0029.4 WHEN a flight status message cites a bound key THE SYSTEM
  SHALL read the live binding, not a hardcoded letter — the SPEC-0012
  REQ-0012.9 rule extended to the target/hail status lines: the "Targeted:
  … to hail" and "Target a ship first (…)" messages follow the live hail
  and target bindings, so the letters they cite stay true after a rebind;
  and the no-target hail hint SHALL post as a transient message — the
  surface the orders' no-target hint already rides — because the
  per-frame status line would overwrite it before it can be read (the
  applyShipTarget rule).
- REQ-0029.5 WHEN Escape is pressed in the flight view THE SYSTEM SHALL
  stand as recorded: it opens the ships menu, paused (SPEC-0015), not the
  reference's main menu (keys.txt:1 "Show main menu" 27) — the owner's
  fork 3, issue #25, 2026-12-10 — and the menu command stays unbound by
  default (SPEC-0012 decision 11).
- REQ-0029.6 WHEN the options screen's reset-to-defaults control runs THE
  SYSTEM SHALL restore this defaults table (SPEC-0012 decision 6: the
  parity lands as a defaults-table change and the reset follows it).

## Scenarios

Each scenario is GIVEN-WHEN-THEN, cites a requirement ID and the test that
executes it. Human review time goes to this section, not the code.

- Scenario: the reference's letters fire their commands (REQ-0029.1; test
  e2e/key-bindings.spec.ts)
  GIVEN the flight view after takeoff with a traffic ship in-system
  WHEN N is pressed
  THEN the next ship targets and the message reads "Targeted: … T to
  hail."; WHEN T is pressed with no target
  THEN the hint reads "Target a ship first (N), then hail it."; WHEN J, M
  or Esc is pressed
  THEN the jump autopilot, the star map or the ships menu engage as those
  commands do, and the Land/Jump/Ships button keycaps read L, J and Esc.
- Scenario: the freed and unmodeled keys do nothing (REQ-0029.3; test
  e2e/key-bindings.spec.ts)
  GIVEN the flight view
  WHEN H is pressed (the old hail key, now unbound) or R (inert since
  SPEC-0006)
  THEN no command engages — no message, no overlay, no autopilot.
- Scenario: WASD rides the movement (REQ-0029.2; test
  e2e/key-bindings.spec.ts; the aliases are pinned by
  src/game/KeyBindings.test.ts)
  GIVEN the ship is coasting
  WHEN W is held
  THEN the ship thrusts — the alias drives Forward thrust alongside the
  arrow.
- Scenario: the status lines read the live bindings (REQ-0029.4; test
  src/ui/FlightScreen.test.ts)
  GIVEN the hail binding is rebound
  WHEN the flight view builds its target/hail status text
  THEN the message cites the live key, and an unbound command reads
  "(unbound)" rather than an empty hole.
- Scenario: Esc stands as recorded (REQ-0029.5; test e2e/flight.spec.ts —
  SPEC-0015's scenarios pin the behaviour; the new
  e2e/key-bindings.spec.ts scenario re-checks the Esc leg)
  GIVEN the ship is in flight
  WHEN Escape is pressed
  THEN the ships menu opens over the flight view, paused — not the main
  menu.
- Scenario: reset restores the parity defaults (REQ-0029.6; test
  e2e/key-bindings.spec.ts)
  GIVEN the bindings were rebound
  WHEN reset-to-defaults runs
  THEN the rows read the keys.txt letters again (target N, hail T) and
  the stored config is discarded.

## Tasks

- [x] specs/0029 — this spec: the chosen binding set with the reference
      citations (REQ-0029.1–.6)
- [x] src/game/KeyBindings.ts — the defaults table: hail H → T, target T →
      N; the comment citations to keys.txt (REQ-0029.1, .2, .3)
- [x] src/ui/FlightScreen.ts — the target/hail status messages read the
      live bindings (statusKey); the no-target hail hint posts as a
      transient message (the orders-hint surface); the T/H comments
      updated (REQ-0029.4)
- [x] docs/DESIGN.md §10 — the deviation row: WASD kept, the T/H set
      adopted, the gaps recorded (REQ-0029.2, .3, .5)
- [x] docs/LIMITS.md — the keys.txt gap record; the board-order note
      updated (REQ-0029.3)
- [x] Unit tests — the defaults pin, the statusKey live reads
      (REQ-0029.1, .4)
- [x] e2e — the bound keys fire their commands, the unbound keys do
      nothing, the options rows and reset read the new defaults
      (REQ-0029.1, .3, .6)

## Tests

- src/game/KeyBindings.test.ts — REQ-0029.1, .2, .3: the defaults pin
  (hail T, target N, the WASD aliases, H/R/menu unbound), the old-key
  negatives (hail does not answer H, target does not answer T).
- src/ui/FlightScreen.test.ts — REQ-0029.4: statusKey reads the live
  bindings and the unbound rule.
- e2e/key-bindings.spec.ts — REQ-0029.1, .3, .6: the issue's acceptance
  sketch — each bound key fires its command (N target, T hail hint, W
  thrust, J jump, M map, Esc ships menu, the button keycaps), an unbound
  key does nothing (H, R); the options rows read the new defaults; reset
  restores them.

## Deviations

- DESIGN.md §10 entries (the owner confirmed the forks on issue #25):
  1. WASD kept alongside the arrows for thrust/turn/reverse (REQ-0029.2) —
     the reference binds the arrows alone (keys.txt:2-4, :6). The trade is
     recorded: the reference's W (Select secondary weapon), S (Scan
     selected ship), D (Deploy/recall fighters) and A (Fire afterburner)
     commands stay unbound while WASD rides the movement keys. Who
     confirmed: the owner (issue #25 fork 1), 2026-12-09.
  2. Esc in flight opens the paused ships menu, not the reference's main
     menu (REQ-0029.5) — the row already stands in §10 (SPEC-0015); fork
     3 confirms it stands (issue #25, 2026-12-10).
  3. Unmodeled commands stay unbound, recorded as gaps in docs/LIMITS.md
     (REQ-0029.3) — fork 4 (issue #25, 2026-12-10). The gap list includes
     the board-order reading flagged for the owner at review (lane C): the
     reference's B (Board selected ship, keys.txt:11) — the board order is
     modeled as a button (SPEC-0018/0020) but not as a bindable command
     (SPEC-0012 REQ-0012.2 lists board among the unmodeled), so B stays
     unbound until the port models board as a command. It has since:
     issue #70 / SPEC-0012 REQ-0012.12 models board as a command — B
     bound (2026-12-10).
  4. Port-only bindings keep their keys with no reference counterpart:
     zoom X / + / = and Z / − (the reference's Z is a fleet order, N/A),
     the extra Shift+S stop (the reference's STOP is shift+BACK only,
     Engine.cpp:2229-2246 — the port's Shift+Down matches it), and
     approach on Space (SPEC-0027 — keys.txt binds nothing to Space).
     Recorded in docs/LIMITS.md.