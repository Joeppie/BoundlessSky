# SPEC-0043 — Planet services: sell minables/outfits, buy-back stock, hire crew, spaceport

Status: proposed — the owner's ask (verbatim): "Selling minables ... can be
done through [the shop side] and if you sell something that the planet doesnt
normally have, that is available there until you leave the planet. Also
hiring crew should be possible, and you can go into the spaceport." Status
accepted at review 2026-12-15 (PR #94 review comment); the reviewing session
did not write the diff.
Pin: agentic-stack@d384092 (docs/STACK.md's recorded pin, 2026-12-11).

Parity rows: docs/PARITY.md line 24 (Planet menu — `PlanetPanel.cpp`'s
service buttons; this spec closes the Hire Crew and spaceport buttons the row
notes as absent) and the Cargo and passengers / outfit rows the sell flows
ride (the minables/outfits split and the buy-back stock).

Reference: endless-sky v0.11.4 (the pinned submodule):

- The sell flows: `TradingPanel::SellOutfitsOrMinables` (TradingPanel.cpp:
  344-358) — the hold's carried outfits of one kind go: the depreciated value
  (FleetDepreciation/StockDepreciation) lands in the account, the units move
  to the buy-back stock carrying their record days (PlayerInfo::AddStock,
  PlayerInfo.cpp:3612-3637), the hold loses them. The button conditions
  (:197-208): "Sell Minables" when the hold carries minables; "Sell Outfits"
  when it carries outfits AND the planet has an outfitter; the minable/outfit
  split is the hold's MinablesSizePrecise/OutfitsSizePrecise (:126-127) — the
  "minable" attribute of the harvesting.txt outfits (data/_ui/help.txt:199:
  "Sell Minables" sells materials mined from asteroids/debris; "Sell Outfits"
  sells the other outfits in cargo). The confirm dialogs' text is
  OutfitSalesMessage (:360-408).
- The buy-back stock: selling at the outfitter is a MoveOutfit execution —
  anything removable can be sold (OutfitterPanel.cpp:674-678, the
  toLocation::Shop case), the player gains a stock unit at the depreciated
  price (:856-863, :948-957); the shop's buy list includes the player's stock
  items (:487-495 — "only being shown in the list because you already have
  one"); `PlayerInfo::TakeOff` clears the stock (PlayerInfo.cpp:1895,
  stock.clear()) — sold stock is buyable at that planet's outfitter UNTIL
  departure.
- Hiring crew: `HiringPanel` (HiringPanel.cpp) — an overlay on the planet
  panel (HiringPanel.h:25-27): flagship bunks/required/extra/unused, fleet
  bunks/required/unused (non-parked ships only — no parking model here),
  passengers, `DAILY_SALARY = 100` per required crew beyond the flagship's
  own (:89-92), maxHire/maxFire (:94-97), hire/fire through the flagship's
  `AddCrew` (:126-131 — Ship.cpp:3711-3714, clamped to bunks). The planet
  panel's gate: "can hire crew" from the port's HireCrew service
  (PlanetPanel.cpp:220-221) and the 'h' key (:322); the button is the planet
  interface's "_Hire Crew" (interfaces.txt, planet).
- The spaceport: `SpaceportPanel` (SpaceportPanel.cpp) — a panel of the
  planet menu (PlanetPanel.cpp:68, :295-303 — key 'p', the planet interface's
  dynamic "port name" button, visible if "has port" = `Planet::HasNamedPort`,
  Planet.cpp:352-355); it draws the port's description (Port::Description,
  loaded from the `spaceport` node's text / the `port` node's `description`
  children, Planet.cpp:271-275, Port.cpp:99-105), the port landscape when it
  has one (Port.cpp:106-107) and news (no News model here — Deviations). Its
  Step offers spaceport/landing missions (SpaceportPanel.cpp:74-88) — this
  build's planet-menu offer step already routes both endpoints (Mission.ts's
  location mapping).

## Requirements

- REQ-0043.1 WHEN the trading screen's hold carries minables, THE SYSTEM
  SHALL offer "Sell Minables" and, on confirm, sell every minable outfit the
  hold carries at its depreciated value — the credits land in the account,
  the units move to the buy-back stock carrying their record days, the hold
  loses them.
- REQ-0043.2 WHEN the trading screen's hold carries outfits (non-minable) and
  the landing planet has an outfitter, THE SYSTEM SHALL offer "Sell Outfits"
  and sell them the same way; the confirm dialog carries the reference's
  OutfitSalesMessage text (one kind: "Sell N units of <name> for <credits>?";
  several: the tons line plus one line per kind).
- REQ-0043.3 WHEN an outfit is sold to the outfitter (from cargo, storage or
  the ship), THE SYSTEM SHALL add a buy-back stock unit for it at the
  depreciated sale price, and THE SYSTEM SHALL price and list stock items at
  that planet's outfitter until departure.
- REQ-0043.4 WHEN the player departs (TakeOff), THE SYSTEM SHALL clear the
  buy-back stock — sold outfits are no longer buyable after leaving the
  planet.
- REQ-0043.5 WHEN the planet menu opens on a planet whose port grants the
  "hire crew" service, THE SYSTEM SHALL offer a Hire Crew entry (button + 'h'
  key) opening the hiring surface: the flagship's and fleet's bunks, required
  crew, extra crew and passenger space, the fleet's passengers, and the daily
  salary (100 per required crew beyond the flagship's own, plus 100 per extra
  flagship crew member).
- REQ-0043.6 ON the hiring surface, hire ('h') and fire ('f') SHALL move the
  flagship's crew within the reference's bounds — hire capped by the free
  bunks and the fleet's unused space minus passengers, fire capped by the
  flagship's extra crew — each amount scaled by the Panel modifier.
- REQ-0043.7 WHEN the planet menu opens on a planet with a named port (a
  `spaceport` or `port` node — display name "Space_port" by default), THE
  SYSTEM SHALL offer a spaceport entry (the port's display-name button + 'p'
  key) opening a surface that shows the port's description paragraphs under
  their "to display" conditions.
- REQ-0043.8 THE SYSTEM SHALL gate the hiring and spaceport entries on the
  planet's services / named port exactly as the planet panel gates them, and
  the app's service-access check (the reputation half) SHALL stand behind
  both entries as it does the shops.

## Scenarios

- Scenario: minables sell at their depreciated value (REQ-0043.1; test
  src/game/OutfitSales.test.ts)
  GIVEN a hold carrying a mined minable outfit bought days ago
  WHEN the sell-minables flow runs
  THEN the account gains the depreciated value, the buy-back stock holds the
  unit at its record day, and the hold's entry is gone.
- Scenario: the minable/outfit split (REQ-0043.1/.2; test
  src/game/OutfitSales.test.ts)
  GIVEN a hold carrying both a minable and a non-minable outfit
  WHEN the split is read
  THEN the minable mass lands in the minables total and the outfit mass in
  the outfits total — the reference's MinablesSizePrecise/OutfitsSizePrecise.
- Scenario: sold outfits stay buyable until departure (REQ-0043.3/.4; test
  src/game/PlayerInfo.test.ts)
  GIVEN an outfit sold to the shop at day D
  WHEN the stock is read, the outfit is bought back, and the player takes off
  THEN the stock prices at its record day, the buy consumes the unit, and
  takeOff empties the stock.
- Scenario: the salary math (REQ-0043.5; test src/game/Hiring.test.ts)
  GIVEN a fleet with a flagship and escorts
  WHEN the hiring stats are read
  THEN the required salary is 100 per required crew beyond the flagship's own
  required crew, the extra salary 100 per extra flagship crew member, and the
  hire/fire bounds follow the reference's maxHire/maxFire.
- Scenario: the port description parses (REQ-0043.7; test
  src/game/Planet.test.ts)
  GIVEN a planet with a bare `spaceport` node and one with a custom `port`
  node
  WHEN the planet parses
  THEN the display name is "Space_port" for the default (or the custom name),
  and the description paragraphs carry their "to display" conditions.
- Scenario: the entries gate on the port (REQ-0043.8; test
  src/game/Planet.test.ts, src/app/SaveSlotsWiring.test.ts)
  GIVEN a planet without the "hire crew" service and one without a named port
  WHEN the menu's gates are read
  THEN the hire crew and spaceport entries stay closed for them.

## Tasks

- [ ] specs/0043-planet-services.md (this file)
- [ ] src/game/OutfitSales.ts — the sell-minables/outfits flows extracted
  from TradingScreen (split, message, execution) (REQ-0043.1/.2)
- [ ] src/game/Hiring.ts — hiring stats + the flagship crew move (REQ-0043.5/.6)
- [ ] src/game/PlayerInfo.ts — OwnedShip.crew, initialized at every creation
  site (REQ-0043.5/.6)
- [ ] src/game/Planet.ts — the port's display name + description paragraphs
  (REQ-0043.7)
- [ ] src/game/SaveLoad.ts — the crew record in the ship blob (REQ-0043.6)
- [ ] src/ui/HiringScreen.ts, src/ui/SpaceportScreen.ts (REQ-0043.5-.7)
- [ ] src/ui/PlanetMenuScreen.ts — the two entries + keys (REQ-0043.5/.7/.8)
- [ ] src/app/Game.ts — the wiring (small, additive) (REQ-0043.8)
- [ ] tests (see Tests)
- [ ] docs/DESIGN.md §10 one row for the owner-asked additions

## Tests

- src/game/OutfitSales.test.ts (REQ-0043.1/.2) — the split, the messages and
  the execution against the real harvesting.txt data.
- src/game/Hiring.test.ts (REQ-0043.5/.6) — the stats and bounds against the
  real ships.txt models; the crew move's clamps.
- src/game/PlayerInfo.test.ts (REQ-0043.3/.4) — the stock add/buy/clear chain.
- src/game/Planet.test.ts (REQ-0043.7/.8) — the port parse against hand-built
  nodes and the served map planets.txt.
- src/app/SaveSlotsWiring.test.ts (REQ-0043.8) — the wiring pins if the
  planet-menu wiring is pinned there.

## Deviations

- The crew model is the post-landing state: a ship's crew starts at its
  required crew (the reference's Ship::Recharge tops crew up to RequiredCrew
  on every landing, Ship.cpp:3264-3266 — the hiring panel only opens landed),
  there is no in-flight crew loss to rehire, and the salary is display-only
  (daily expenses are Milestone 4). DESIGN.md §10.
- `Ship::RequiredCrew`'s mandatory-crew and automaton terms are not modeled;
  the stats read the parsed "required crew" attribute (floored at 1, the
  reference's non-automaton branch, Ship.cpp:3688-3696).
- The spaceport shows no news (no News model) and no port landscape (no
  served port node carries one at the pin — measured: every `landscape` in
  map planets.txt is planet-level).
- The spaceport's mission-offering Step is not duplicated: this build's
  planet-menu offer step already routes the spaceport/landing endpoints.
- No parking model: the fleet sums ride every owned ship (the same reduction
  SPEC-0042's flight check takes).