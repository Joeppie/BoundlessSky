# E2E inventory

The e2e tier's record, per SPEC-0028 (REQ-0028.6): every spec file, the law
each test states, its tier verdict, and its tier membership. The laws of the
tier live in the AGENTS.md Tests section; the mechanical teeth ride
src/e2e-hygiene.test.ts, which cross-checks this file against e2e/.

Reading the columns:

- **tier** — the file's first-line tag (`// tier: fast` or `// tier: full`).
  fast = the per-change iteration tier (`npm run e2e:fast`); full = the
  merge/weekly tier. The merge gate (conformance R3) runs the full suite
  regardless, until REQ-0028.10 lands.
- **tests** — the count of `test(` declarations in the file.
- **waits** — the fixed-wait baseline (REQ-0028.5): the count of
  `waitForTimeout(` plus the sleep idiom (`setTimeout(resolve`). The
  ratchet only goes down: a commit that raises a file's count must convert
  the wait to an evidence poll, or mark it a premise gate by raising the
  number here in the same commit.
- **device** — the device-usage baseline (REQ-0028.4): the count of
  `hasTouch`, `isMobile`, `devices[`, `setViewportSize`, `viewport:` and
  `touch-controls` uses on code lines. mobile.spec.ts is exempt — it is
  the device-law spec; the other files' counts ratchet down.
- **verdict** — where the claim belongs: keep e2e, port to unit, port to
  jsdom. The Phase 1+ candidates are named in the tier map of
  specs/0028-e2e-tier-laws.md.

## Tier map

| spec file | tier | tests | waits | device | verdict |
| --- | --- | --- | --- | --- | --- |
| buttons.spec.ts | fast | 2 | 1 | 0 | keep e2e |
| corner-hud.spec.ts | fast | 5 | 4 | 2 | keep e2e |
| flight-info.spec.ts | fast | 2 | 4 | 2 | keep e2e |
| flight.spec.ts | fast | 10 | 14 | 0 | keep e2e |
| key-bindings.spec.ts | fast | 4 | 2 | 0 | keep e2e |
| map-find.spec.ts | fast | 1 | 1 | 0 | keep e2e |
| mobile.spec.ts | fast | 6 | 8 | 5 | keep e2e |
| nearest-click.spec.ts | fast | 2 | 2 | 0 | keep e2e |
| new-pilot-flow.spec.ts | fast | 3 | 0 | 0 | keep e2e |
| planet-screens.spec.ts | fast | 1 | 0 | 0 | keep e2e |
| shipyard-hang.spec.ts | fast | 1 | 0 | 0 | keep e2e |
| stray-space.spec.ts | fast | 2 | 2 | 0 | keep e2e |
| boarding-parley.spec.ts | full | 3 | 6 | 0 | keep e2e |
| mission-panel.spec.ts | full | 2 | 2 | 0 | keep e2e |
| quest-line.spec.ts | full | 1 | 2 | 0 | keep e2e |
| self-repair.spec.ts | full | 1 | 4 | 0 | keep e2e |
| ship-orders.spec.ts | full | 4 | 6 | 0 | keep e2e |
| target-lock.spec.ts | full | 6 | 6 | 1 | keep e2e |
| target-status.spec.ts | full | 1 | 5 | 0 | keep e2e |
| traffic-combat.spec.ts | full | 1 | 5 | 0 | keep e2e |

20 spec files, 56 tests: 12 fast (37 tests), 8 full (19 tests).

## Per-test laws

Each test title states its law (the reference-faithful claim); the binding
column is the test's `// e2e-tier because:` comment — the property that ties
the claim to a browser (real pointer or key input, canvas pixels, content
serving, IndexedDB or network, a multi-screen ritual). The verdict column
names where the claim should live; a Phase 1+ candidate leaves e2e under
REQ-0028.3 with its lower-tier replacement in the same commit.

### fast tier

#### buttons.spec.ts

The name-prompt buttons follow the name fields; the pilot-start flow is drivable with clicks.

| test | binding | verdict |
| --- | --- | --- |
| the whole new-pilot flow is drivable with clicks | the whole pilot-start ritual is driven by real pointer clicks across four screens. | keep e2e |
| the name prompt confirm button follows the name fields | real pointer clicks and typed text on the conversation name prompt (a jsdom port is named in the inventory). | port to jsdom (Phase 1+ candidate) |

#### corner-hud.spec.ts

The corner HUD is fixed in the corner, out of flow, takes no pointer: geometry, click-through, touch placement, fuel readout.

| test | binding | verdict |
| --- | --- | --- |
| the HUD is fixed, in the corner, and takes no clicks | computed layout geometry and a real pointer click-through of the fixed corner element. | keep e2e |
| the flight header reserves the HUD corner; the geometry holds | measured element geometry — the header box versus the HUD box in a real viewport. | keep e2e |
| on touch the HUD steps below the fullscreen button | computed layout under the touch-controls flag — the stepped position in a real viewport. | keep e2e |
| the fuel-capacity readout shows below the rings (SPEC-0025) | measured element geometry — the readout box below the ring cluster in a real viewport. | keep e2e |
| a flagship without fuel capacity omits the fuel element (SPEC-0025) | the omission is asserted on the rendered HUD after the live flight boot (a jsdom port is named in the inventory). | keep e2e |

#### flight-info.spec.ts

The flight bottom bar: one unwrapped row on desktop, group-boundary wraps on narrow viewports.

| test | binding | verdict |
| --- | --- | --- |
| the desktop bar is one unwrapped row within 3.5 rem | CSS layout measurement — the bar row height and wrap state in a real browser viewport. | keep e2e |
| narrow viewports wrap at group boundaries | CSS layout under resized viewports — the bar wraps only at group boundaries. | keep e2e |

#### flight.spec.ts

The flight critical path: thrust/coast/stop, target and land, star-map course, jump keys, ships menu, sprite placeholders, warp interlude.

| test | binding | verdict |
| --- | --- | --- |
| manual flight: thrust accelerates, releasing coasts at constant speed | real key input (held W) drives the live flight loop; the speed readout rides the rendered HUD. | keep e2e |
| Shift+S: the stop command brings the ship to a full stop | real key input (Shift+S) through the flight view key handling. | keep e2e |
| click a planet to target it; L flies there and lands | real pointer clicks on the star chart plus the flight-to-landing multi-screen ritual. | keep e2e |
| star map: plot a course on the map, then the jump autopilot flies it | real pointer input on the map overlay and the jump ritual across the system switch. | keep e2e |
| Space and R are not jump keys; J still jumps | real key input — the flight view key bindings under pressed and held keys. | keep e2e |
| sprite placeholders: a system whose sprites never arrive still reads as a system | content serving — every /content image fetch is aborted and the stand-ins must hold. | keep e2e |
| sprite placeholders: the stand-ins swap out once the sprites load | real image loads from the content routes — the stand-ins swap once the sprites arrive. | keep e2e |
| Escape in flight opens the ships menu, paused; closing returns to the same flight | real key input (Escape) and the flight-to-ships-menu-to-flight multi-screen ritual. | keep e2e |
| the warp interlude breaks the jump: countdown, Linger, ships menu, then the switch | the jump multi-screen ritual — countdown, Linger and the ships menu mid-jump on the live loop. | keep e2e |
| saving during warp is refused with a clear message | real clicks and keys during warp; the refusal is read from the browser localStorage registry. | keep e2e |

#### key-bindings.spec.ts

Rebind → honoured in flight → persists across reload → reset restores defaults; the options-screen capture interactions; the defaults parity pass (SPEC-0029); the boarding approach (SPEC-0030 — the board command flies the ship to a locked rock and opens its panel on arrival).

| test | binding | verdict |
| --- | --- | --- |
| the options screen: rows, capture, cancel, clear, conflict, the menu-key confirmation, reset | real key capture — the options screen records physical key presses and cancels them. | port to jsdom (Phase 1+ candidate) |
| rebind J → K: the flight view honours K, J no longer jumps; it persists across reload; reset restores | real key input honoured in the flight view, and the rebind persists across a page reload. | keep e2e |
| the defaults fire their commands; the freed and unmodeled keys do nothing (SPEC-0029) | real key input — the reference's default binding set under pressed and held keys in the live flight view. | keep e2e |
| the board command flies the ship to a locked rock and opens its panel (SPEC-0030) | real key input and the real autopilot flight over the live view — a rock clicked from the field, 'b' pressed, the panel opening on arrival inside the board band. | keep e2e |

#### map-find.spec.ts

The star map's Find facility and the planet-service listing (SPEC-0049): the search field's key routing and the find → select → listing flow.

| test | binding | verdict |
| --- | --- | --- |
| star map find: search a planet, see its system and its ships and outfits (SPEC-0049) | key routing into the map's search field — the map's close key must not fire while the field holds focus — real keyboard input through the app's window keydown router. | keep e2e |

#### mobile.spec.ts

The phone control scheme: hold-to-fire, turn/thrust gestures, the thrust and land buttons, pinch zoom, the landscape bar's row figure and footer reachability. The device-law spec (REQ-0028.4).

| test | binding | verdict |
| --- | --- | --- |
| hold-to-fire, the targeting row and the Map button answer a thumb | pointer hold and tap gestures on the touch-control scheme — real pointer input a thumb provides. | keep e2e |
| one finger turns, two fingers thrust: the gesture scheme answers a thumb | multi-touch pointer gestures — one finger turns, two thrust; real pointer input. | keep e2e |
| the thrust hold and the land button answer a thumb (SPEC-0032) | thumb hold and tap on the touch controls and the landing autopilot they command — real pointer input. | keep e2e |
| pinch zooms the map (SPEC-0032 REQ-0032.3) | multi-touch pinch pointer gestures on the map — real pointer input. | keep e2e |
| the landscape bar leaves the map the screen and the corner HUD clear (SPEC-0032) | phone-landscape layout — the bar's row figure and the controls' clearance from the corner HUD are real geometry. | keep e2e |
| the shipyard footer stays reachable on a phone | phone-viewport layout — the footer stays reachable without hunting for the fold. | keep e2e |

#### nearest-click.spec.ts

A missed click snaps to the nearest ship or asteroid (SPEC-0036 REQ-0036.1).

| test | binding | verdict |
| --- | --- | --- |
| a click just off a ship targets it | the snap's click plumbing — a real click on the SVG, the camera transform in the browser — is browser-bound; the pick math is unit-pinned. | keep e2e |
| the click inversion follows the rect the camera drew, not the live rect | the defect lives in the browser's layout — the handler reads the live rect, the camera the cached one (issue #86 / SPEC-0039); the mismatch is created in the page's layout. | keep e2e |

#### new-pilot-flow.spec.ts

The full new-pilot flow: boot → scenario → intro → buy → first quest; the decline branch; the shipyard's double-click buy, search and description pane (SPEC-0048).

| test | binding | verdict |
| --- | --- | --- |
| new pilot: start a scenario, buy a ship, accept the first quest | the full pilot-start ritual — menu, conversation, shipyard, quest — driven by real clicks. | keep e2e |
| new pilot: decline path keeps the pilot at the menu without a quest | the pilot-start ritual decline branch, driven by real clicks across the same screens. | keep e2e |
| new pilot: the shipyard double-clicks to confirm, searches, and shows the description | the real double-click timing and the live search field's typing — browser-bound (SPEC-0048; the filter logic itself is unit-pinned in src/game/ShipyardFilter.test.ts, the flyability gate is FlightCheck.test.ts's). | keep e2e |

#### planet-screens.spec.ts

Player info + outfitter, launched from the planet menu.

| test | binding | verdict |
| --- | --- | --- |
| player info + outfitter, launched from the planet menu | a multi-screen ritual (planet menu → info/outfitter) with real clicks and key navigation. | keep e2e |

#### shipyard-hang.spec.ts

The shipyard error + Retry when the stock fetch stalls.

| test | binding | verdict |
| --- | --- | --- |
| the shipyard shows an error + Retry when the stock fetch stalls | network — the stock fetch is stalled by route interception, then retried against the live server. | keep e2e |

#### stray-space.spec.ts

A stray Space does not re-press a pointer-clicked button; Space still advances conversation.

| test | binding | verdict |
| --- | --- | --- |
| a pointer-clicked flight-view button does not re-press on stray Space | the issue's own input sequence — a real pointer click followed by a stray Space key press. | keep e2e |
| Space still advances conversation and text inputs still receive it | real key input — Space advances the conversation screens and types into text inputs. | keep e2e |

### full tier

#### boarding-parley.spec.ts

The boarding parley end to end: board a disabled enemy, resolve the demand, the tribute lands.

| test | binding | verdict |
| --- | --- | --- |
| Acquiesce: a lone disabled enemy pays the demanded tribute and is left alone | the board order runs the live flight loop before the parley surface opens — a multi-screen ritual on real clicks. | keep e2e |
| Resist: a target with an ally alive and well refuses the demand | the ally check and the demand resolution ride the live flight loop — a multi-screen ritual on real clicks. | keep e2e |
| Leave: closing the parley without a demand pays nothing | the parley surface opens over the live flight view — a multi-screen ritual closed by real clicks. | keep e2e |

#### mission-panel.spec.ts

The mission panel: list, details, cancel, abort; mission markers on the star map.

| test | binding | verdict |
| --- | --- | --- |
| mission panel: list, details, the cancel path and the abort | the panel ritual over the planet menu with the reference confirm dialog — multi-screen, real clicks. | port to jsdom (Phase 1+ candidate) |
| mission markers: an accepted mission's destination shows on the star map | the star chart renders the markers after the accept — rendered output across the menu-to-map ritual. | keep e2e |

#### quest-line.spec.ts

The main quest line past the first offer: the transport chain New Boston to Hestia.

| test | binding | verdict |
| --- | --- | --- |
| quest line: the transport chain from New Boston to Hestia | the longest multi-screen ritual — every hop of land, conversation and offer in the quest chain. | keep e2e |

#### self-repair.spec.ts

The captain's self-repair: disabled → the slow hull rise → control's return.

| test | binding | verdict |
| --- | --- | --- |
| disabled → the captain slowly repairs the hull → recovered | the repair runs on the live flight loop at the fixed slow rate; the wait polls the live state. | keep e2e |

#### ship-orders.spec.ts

The three AI orders — Destroy, Incapacitate, Board — and the one-command rule.

| test | binding | verdict |
| --- | --- | --- |
| Destroy: the order pursues, fires automatically and destroys the target; manual input cancels it | real button clicks and key input over the live combat loop until the kill lands. | keep e2e |
| Incapacitate: the order fires until the target is disabled, then holds | real button clicks over the live combat loop until the target disables and the order holds. | keep e2e |
| Board: the gate refuses a live target; a disabled friendly is boarded and repaired | real button clicks and key input over the live approach and docking maneuvers until the repair lands. | keep e2e |
| Board: against a disabled enemy the order initiates, ends, and opens the parley (issue #31) | the board-to-parley multi-screen ritual over the live flight loop. | keep e2e |

#### target-lock.spec.ts

Approach autopilot, fire assist, lock readout and ring, hint states, the touch scheme.

| test | binding | verdict |
| --- | --- | --- |
| Approach: Space engages the autopilot, toggles off, and manual input cancels it | real key input (Space, held W) over the live flight loop with a spawned target. | keep e2e |
| the target readout shows the name, the distance and the range state (REQ-0027.13) | the rendered HUD readout over the live flight view with a spawned target. | keep e2e |
| Approach with no lock posts a hint and engages nothing (REQ-0027.11) | real key input — Space with no lock posts the hint on the live flight view. | keep e2e |
| the fire assist closes on the lock while fire is held (REQ-0027.3, REQ-0027.4) | a held Tab key over the live flight loop while the assist closes the distance. | keep e2e |
| Approach cancels an active ship order — the one-command rule (REQ-0027.10, REQ-0018.10) | real button clicks and key input over the live flight loop (the one-command rule). | keep e2e |
| the Approach button toggles and the Fire button carries the lock ring (REQ-0027.12, REQ-0027.14) | the touch-control scheme — real clicks on the Approach and Fire buttons. | keep e2e |

#### target-status.spec.ts

The target status cluster riding the lock (SPEC-0035 REQ-0035.2).

| test | binding | verdict |
| --- | --- | --- |
| locking a ship shows its status cluster below the radar | the cluster is a DOM/SVG overlay riding the live lock, so its show/hide, text and the disposition line's colour are browser-bound (the gauge math and the disposition ladder are unit-pinned). | keep e2e |

#### traffic-combat.spec.ts

A hostile swarm shoots; damage or fire shows within ten seconds.

| test | binding | verdict |
| --- | --- | --- |
| a hostile swarm shoots: damage or fire shows up within ten seconds | the live combat loop — a spawned swarm fires and the damage shows on the rendered flight view. | keep e2e |

## Note — REQ-0028.4 placement (amended 2026-12-10, owner direction)

Three specs carry device or viewport laws of their own, which the tier map
assigns to them: corner-hud (touch placement below the fullscreen button),
flight-info (narrow-viewport group-boundary wraps), target-lock (the touch
scheme). REQ-0028.4 was amended by the owner's direction to match: a
device-conditional assertion rides the spec that owns the device-specific
law, and its device-usage count ratchets down in the baselines above.
src/e2e-hygiene.test.ts enforces that — device usage outside
mobile.spec.ts only goes down, and the Playwright config never grows a
default device matrix.
