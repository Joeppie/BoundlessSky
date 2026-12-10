# SPEC-0012 — Options screen: customizable key bindings

Status: accepted — the owner accepted the documented defaults and merged
2026-12-09 (queue-resolution session; issue #27). Amended 2026-12-10 for
issue #70: the board binding — REQ-0012.2's list amended, REQ-0012.12
added (the owner's decision; PR #68 review item 1).
Pin: 14240c0 (agentic-stack, docs/STACK.md)

Parity rows: PARITY.md "Flight movement + commands" (the dispatch side —
the flight view and star map honour the binding table); the remap UI itself
is a deviation entry for new behavior: the reference carries a controls page
in its Preferences panel, the port had none and models no settings screen.

Reference: endless-sky/source/Command.cpp (description table :46-88,
LoadSettings :152-183, SaveSettings :186-196, SetKey :199-217,
HasConflict :258-269), PreferencesPanel.cpp (next-keypress capture :246-252,
menu-key confirmation :322-337, clear guard :313-318, conflict marker :694),
GameData.cpp:211-212 (data defaults, then the user config override),
MapPanel.cpp:767-815 (the map's keys: MAP command / 'd' / Escape close,
+/- zoom), endless-sky/keys.txt (the reference's default bindings).

## Requirements

- REQ-0012.1 WHEN the player opens the main menu THE SYSTEM SHALL offer an
  Options action, and WHEN it is activated THE SYSTEM SHALL open an options
  screen whose Controls page lists every bindable command, each row showing
  the command's name and its currently bound key(s).
- REQ-0012.2 THE SYSTEM SHALL list exactly the commands the port models —
  Show main menu, Forward thrust, Turn left, Turn right, Reverse, Stop your
  ship, Fire primary weapon, Land on planet / station, Board selected ship,
  Talk to selected ship, Initiate hyperspace jump, Select next ship, View
  star map, Zoom in, Zoom out, Abort flight, Approach target — and SHALL
  NOT list commands the port does not model (scan, the fleet orders, …).
- REQ-0012.3 WHEN the player clicks a row THE SYSTEM SHALL enter a capture
  state; WHEN a key is pressed while capturing THE SYSTEM SHALL bind that
  key to the command — replacing every key the command held — persist the
  change, and leave the capture state; WHEN Escape is pressed while
  capturing THE SYSTEM SHALL cancel the capture and change nothing.
- REQ-0012.4 THE SYSTEM SHALL model the reference's binding lookup (Command
  SetKey, Command.cpp:199-217): each command's binding replaces the
  command's own key set only, and changing one command SHALL NOT touch
  another command's binding even when both name the same key; one key SHALL
  be allowed to map to several commands; a row whose key is also bound to
  another command SHALL carry a conflict marker (the reference's HasConflict
  warning, PreferencesPanel.cpp:694).
- REQ-0012.5 WHEN the player clicks the "Show main menu" row THE SYSTEM
  SHALL ask for confirmation before the capture state (the reference's
  PreferencesPanel.cpp:322-337 dialog, verbatim); cancel leaves the binding
  unchanged. THE SYSTEM SHALL NOT offer a clear control on that row (the
  reference's clear guard, PreferencesPanel.cpp:313-318).
- REQ-0012.6 THE SYSTEM SHALL offer a clear control on every other row;
  WHEN it is activated THE SYSTEM SHALL remove all of the command's key
  bindings and persist.
- REQ-0012.7 THE SYSTEM SHALL persist bindings in localStorage (the web
  analogue of the config keys.txt, PreferencesPanel.cpp:1382); on boot the
  data defaults load first and the stored user config overrides per command
  (GameData.cpp:211-212); absent, unreadable or malformed storage falls back
  to the defaults.
- REQ-0012.8 THE SYSTEM SHALL offer a reset-to-defaults control; WHEN it is
  activated THE SYSTEM SHALL discard the stored user config and restore the
  defaults.
- REQ-0012.9 THE SYSTEM SHALL render the button key hints (Land, Jump,
  Abort, the zoom titles) and the flight help text from the live bindings,
  not from hardcoded strings.
- REQ-0012.10 THE SYSTEM SHALL dispatch the flight view's and the star
  map's keys through the binding table: a rebound key engages its command
  and the command's previous key no longer does.
- REQ-0012.11 THE SYSTEM SHALL keep the options screen viewable on touch
  devices; rebinding captures the next physical keypress only (no on-screen
  keyboard capture).
- REQ-0012.12 THE SYSTEM SHALL model the reference's board command
  ("Board selected ship", keys.txt:11 — Command.cpp:62, the reference's
  command map names it "board", Command.cpp:288): the command joins the
  table defaulting to B, and the flight view dispatches its binding to the
  Board order — the order the Board button issues, its gates (a living ship
  targeted, CanBoard's disabled gate) and refusal messages the same
  (SPEC-0018) — while the Board button's keycap and the weapons help line
  read the live binding (REQ-0012.9).

## Decisions (the issue's open points — recorded for the owner's review)

1. Screen placement: main menu only. The reference reaches Preferences from
   the main menu; the flight view keeps its Menu-button path to the menu. No
   new flight-view key opens the screen. The main menu's Options button
   carries the port's 'O'/'o' key and its 'O' keycap hint — a port-side
   addition the reference does not have (its Preferences is a menu button,
   bound to no key); recorded here per the review finding (PR #34).
2. Scope: an options screen whose first (and today only) page is Controls —
   keys only. No placeholder settings pages: the port models no other
   settings yet, and dead placeholders would be UI with nothing behind them.
   The screen's structure (one page container per page) leaves the room a
   later settings page needs.
3. Unmodeled commands: hidden, not disabled rows. The list is the modeled
   set (REQ-0012.2); disabled rows for scan/fleet orders would be dead UI.
   #26's AI commands get rows when they exist. Board was among the
   unmodeled until issue #70 made it a command (decision 12).
4. Clearing: in scope — a per-row Clear control (REQ-0012.6). The reference
   clears with x/Delete on the keyboard (PreferencesPanel.cpp:313-318); the
   port's rows are click-driven, so the clear is a per-row control. The menu
   row is excluded, per the reference's guard.
5. Conflicts: allowed, with a warning — the reference's model (one key may
   map to several commands, keycodeCount tracks the sharing, the panel marks
   the conflicted row). No prevention. Dispatch consequence, documented: when
   one key matches several commands, the fixed dispatch order decides for
   one-shot commands (map, fire, abort, stop, jump, land, board, hail, target,
   zoom, menu, then the held controls); held controls from several commands
   all engage, as the reference's ReadKeyboard ORs them (Command.cpp:126-146).
   The port's conflict check is shift-aware: two bindings conflict only when
   one press can match both — the reference counts raw keycode sharing,
   which would flag the default Stop ('s' shifted) against Reverse ('s'
   unshifted) even though no single press matches both.
6. Defaults: the port's current hardcoded bindings (src/ui/FlightScreen.ts
   handleKey/handleKeyUp, src/ui/MapScreen.ts handleKey), NOT the keys.txt
   set — #25 owns defaults parity; the remap wraps what the port binds
   today. The reset control restores this default table, so #25's parity
   lands as a defaults-table change and reset follows it.
7. Rebinding replaces the command's whole key set (the reference's
   one-keycode-per-command model). The port's default aliases (W + ArrowUp)
   are a port deviation the reference does not have; rebinding a command
   drops its aliases. The owner can re-add none — one command, one captured
   key — or reset to defaults.
8. Modifier-only presses (Shift, Control, Alt, Meta alone) are never
   captured as a binding; the capture waits for a real key. Shifted
   combos (Shift+S) capture as Shift+key. A Ctrl/Alt/Meta combo with a key
   captures as the key plus its shift state — the model carries no
   ctrl/alt/meta fields, and the reference's has none either.
9. Options-screen keyboard: Escape only — cancel capture while capturing,
   back to the menu otherwise. The reference panel navigates with
   up/down/Enter (PreferencesPanel.cpp:255-262); the port's panels are
   click/tap-driven (the save-slot screen's idiom), so rows are activated by
   click/tap. Recorded as a reduction.
10. The star map's close keys: the live MAP bindings, the live ABORT
    bindings, and the hardcoded 'd' — the reference's MapPanel.cpp:775
    hardcodes 'd' beside the MAP command and Escape; the port's Escape role
    is Abort, so the port ties the close to the MAP and ABORT bindings.
11. The menu command has no default key: the port opens the main menu by
    the Menu-button click only (wiring a key would be a behavior change that
    belongs to #25). The row is listed, unbound; the confirmation guard
    covers every rebind of it, binding included. If #25 later binds the menu
    key, the same guard covers that row.
12. The board binding (issue #70, the owner's decision 2026-12-10 — the
    PR #68 review item 1): board joins the modeled commands (REQ-0012.2's
    list amended — its approach omission corrected at the same time, the
    command REQ-0027.12 added and the e2e already counted) and binds the
    reference's B (keys.txt:11 — "Board selected ship" 98 = SDLK_b).
    The dispatch rides the orders' own path: pressing B issues the Board
    order the button issues, gates and refusals included (SPEC-0018 pins
    the order's flight); its place in the fixed dispatch order follows the
    reference's enumeration (BOARD right after LAND — Command.cpp:61-62).
    The Board button carries the keycap — the makeKeyButton idiom
    (REQ-0012.9) — and the weapons help line names the key; Destroy and
    Incapacitate are port-side orders with no reference command (issue
    #26's UI note: "Keys optional") and stay buttons-only. The other
    unmodeled commands stay unbound — fork 4's rule stands (issue #25 /
    SPEC-0029 REQ-0029.3: each command binds when its command is modeled).
    The key's asteroid extension (board a locked rock inside the board
    radius) is SPEC-0030 REQ-0030.3/.4's, a deviation recorded there —
    the reference's 'b' is ship-only.

## Scenarios

- Scenario: options open from the main menu (REQ-0012.1, REQ-0012.2; test
  e2e/key-bindings.spec.ts)
  GIVEN the main menu
  WHEN the player opens Options
  THEN the Controls page lists the seventeen modeled commands, each row
  showing the command name and its current key(s) — Jump "J", Land "L",
  Abort "Esc", thrust "W / ↑", …

- Scenario: rebind, honoured in flight (REQ-0012.3, REQ-0012.10; test
  e2e/key-bindings.spec.ts)
  GIVEN the player rebound Jump from J to K
  WHEN the flight view receives K
  THEN the jump engages; WHEN it receives J
  THEN nothing jumps.

- Scenario: Escape cancels the capture (REQ-0012.3; test
  e2e/key-bindings.spec.ts)
  GIVEN a row in its capture state
  WHEN Escape is pressed
  THEN the row leaves the capture state and its binding is unchanged.

- Scenario: one key, two commands (REQ-0012.4; test
  src/game/KeyBindings.test.ts)
  GIVEN Jump bound to J and Target rebound to J
  WHEN the lookup is read
  THEN both commands keep J, and both rows carry the conflict marker.

- Scenario: the menu key asks first (REQ-0012.5; test
  e2e/key-bindings.spec.ts)
  GIVEN the Controls page
  WHEN the player clicks "Show main menu"
  THEN the reference's confirmation dialog shows before the capture; cancel
  leaves the binding unchanged, and the row carries no clear control.

- Scenario: clear (REQ-0012.6; test src/game/KeyBindings.test.ts)
  GIVEN Land bound to L
  WHEN the player clears the row
  THEN Land holds no key and L engages no command.

- Scenario: persistence and reset (REQ-0012.7, REQ-0012.8; test
  e2e/key-bindings.spec.ts)
  GIVEN a rebound binding
  WHEN the page reloads
  THEN the binding is restored from storage; WHEN reset-to-defaults runs
  THEN the stored config is discarded and the defaults render.

- Scenario: live hints (REQ-0012.9; test src/ui/FlightScreen.test.ts)
  GIVEN the bindings changed
  WHEN the flight view builds its button hints and help text
  THEN they read the live bindings, not hardcoded strings.

- Scenario: defaults pin (REQ-0012.6, REQ-0012.10; test
  src/game/KeyBindings.test.ts)
  GIVEN a fresh install
  WHEN the defaults table is read
  THEN it mirrors the port's hardcoded bindings (FlightScreen handleKey,
  MapScreen handleKey) exactly.

- Scenario: the board key reaches the Board order (REQ-0012.12; test
  e2e/key-bindings.spec.ts — the no-lock hint and the Board button's
  keycap; e2e/ship-orders.spec.ts — the CanBoard refusal over the key
  path; the table legs ride src/game/KeyBindings.test.ts, the help line
  src/ui/FlightScreen.test.ts)
  GIVEN the flight view with no ship targeted and no asteroid selected
  WHEN B is pressed
  THEN the board command's no-lock hint names both targets ("Target a
  ship or click an asteroid, then board." — SPEC-0030 REQ-0030.3's
  asteroid extension). GIVEN a live ship targeted that cannot be
  boarded WHEN B is pressed
  THEN CanBoard's refusal posts ("… cannot be boarded — it is not
  disabled.") — the gates the Board button carries, over the key path;
  the order's flight against a disabled target rides SPEC-0018's
  scenarios (the button path, e2e/ship-orders.spec.ts). GIVEN a ship
  targeted WHEN the flight view is read
  THEN the Board button's keycap reads the live binding ("B" by
  default; REQ-0012.9).

## Tasks

- [x] src/game/KeyBindings.ts — the command table, the default bindings,
      the reference's SetKey/LoadSettings/SaveSettings model over
      localStorage, the shift-aware conflict check, key labels
      (REQ-0012.2, .4, .6, .7, .8)
- [x] src/ui/OptionsScreen.ts — the Controls page: rows, capture state, the
      menu-key confirmation, clear, reset-to-defaults (REQ-0012.1, .3, .5,
      .6, .8, .11)
- [x] MenuScreen + Game wiring — the Options action on the main menu
      (REQ-0012.1)
- [x] FlightScreen / MapScreen — dispatch through the binding table; live
      button hints and help text (REQ-0012.9, REQ-0012.10)
- [x] Unit tests — the model, the conflict check, the labels, the help text
      (REQ-0012.3, .4, .6, .7, .9)
- [x] e2e — rebind → honoured → persisted → reset (REQ-0012.1, .3, .5, .7,
      .8, .10)
- [x] specs/0012 — the amendment: REQ-0012.2's list, REQ-0012.12,
      decision 12 (issue #70)
- [x] src/game/KeyBindings.ts — the board command, default B (keys.txt:11)
      (REQ-0012.2, REQ-0012.12)
- [x] src/ui/FlightScreen.ts — the board dispatch (the orders' path), the
      Board button's keycap, the weapons help line (REQ-0012.12,
      REQ-0012.9)
- [x] docs — LIMITS.md (the B gap closes; the orders bullet), DESIGN.md
      §10 (the defaults row), PARITY.md (the flight row),
      E2E-INVENTORY.md (the board test's binding row), SPEC-0018/0029
      forward pointers
- [x] Unit tests — the table pin, the defaults pin, the dispatch pin, the
      unknown-name example, the help line (REQ-0012.2, .12)
- [x] e2e — the rows count and the board row, the B key leg, the Board
      button's keycap, the CanBoard refusal over the key path
      (REQ-0012.2, .12)

## Tests

- src/game/KeyBindings.test.ts — REQ-0012.2, .3, .4, .6, .7, .8, .12
  (defaults pin, SetKey semantics, clear, storage round-trip, fallbacks,
  conflict, labels; the board command's table, defaults and dispatch
  pins; the unknown-command example moves off board to scan).
- src/ui/FlightScreen.test.ts — REQ-0012.9, .12 (the help groups read
  live bindings — the weapons line names the board key; the no-course
  rule stays pinned).
- e2e/key-bindings.spec.ts — REQ-0012.1, .3, .5, .7, .8, .10, .12 (the
  issue's acceptance sketch: rebind → honoured in the flight view →
  persisted across reload → reset restores defaults; the capture cancel;
  the menu-key confirmation; the board row and its B keycap; the B key
  leg).
- e2e/ship-orders.spec.ts — REQ-0012.12 (the CanBoard refusal over the
  B key path — the button stays disabled, the key posts the refusal).

## Deviations

- DESIGN.md §10 entries, none confirmed by the owner yet (recorded here for
  the PR review):
  1. The options screen's keyboard is Escape-only (Decision 9) — the
     reference panel navigates with up/down/Enter.
  2. The conflict check is shift-aware (Decision 5) — the reference counts
     raw keycode sharing.
  3. The defaults are the port's hardcoded bindings, not keys.txt
     (Decision 6) — #25 owns the parity landing.
  4. Clear is a per-row control, not the x/Delete keys (Decision 4) — the
     port's rows are click-driven.
  5. No pagination — the port models seventeen commands; the reference's
     list is long enough to need pages.