# Parity matrix — reference module → TS module → state → verifier

The single index of where the re-implementation stands against the pinned reference
(v0.11.4, `endless-sky/`). One row per reference subsystem: the reference module, our
module, the parity state (faithful / reduced / deviation / absent), and what verifies it.
`docs/LIMITS.md` carries the honesty rules and the full shortfall text; this matrix is the
index. Update a row when the parity state changes — a row without a verifier is a TODO.

| Subsystem | Reference | Ours | State | Verifier |
|---|---|---|---|---|
| Data parsing (node grammar) | `source/DataFile.cpp`, `DataFileNode` | `src/data/DataParser.ts`, `DataNode.ts` | faithful subset; no whole-tree recursive dispatch | `src/data/DataParser.test.ts` |
| Systems and universe | `source/System.cpp`, `data/map systems.txt` | `src/game/System.ts`, `src/data/SystemData.ts`, `src/data/UniverseData.ts` | faithful (pos, links, departure, asteroids/minables); beyond-patir systems absent | `src/data/SystemData.test.ts`, `src/data/UniverseData.test.ts` |
| Knowledge (seen / visited) | `source/PlayerInfo.cpp` `Visit`/`CanView`/`KnowsName`/`HasSeen` | `src/game/PlayerInfo.ts` + `Game.visitCurrentSystem` | faithful reduction (no shrouded/hidden rules) | e2e `flight.spec.ts` (map charts seen set) |
| Route plotting | `source/DistanceMap.cpp`, `RoutePlan.cpp` | `src/data/UniverseData.ts` `planRoute` | reduced: hyperdrive-only BFS under the reference's gate; fuel-weighted ordering absent (no fuel) | `src/data/UniverseData.test.ts` |
| Star map | `source/MapPanel.cpp`, `MapDetailPanel.cpp` | `src/ui/MapScreen.ts` | reduced: seen-set chart, link gate, plan chain, route errors verbatim; no planet cards / orbit radar / star mode / Find / fog; fixed-size rings | e2e `flight.spec.ts` (map test) |
| Travel plan + chained jumps | `source/PlayerInfo.cpp` `TravelPlan`/`PopTravel`, `AI.cpp:4476-4504` | `src/game/PlayerInfo.ts` + `FlightScreen.targetPlanHop` | faithful order (back = next hop), pop on arrival, silent chaining | e2e `flight.spec.ts` |
| Hyperspace state machine | `source/Ship.cpp` `DoHyperspaceLogic` | `src/game/FlightSim.ts` | faithful (100-frame entry/exit, HYPER_A/HYPER_D, exit velocity root) | `src/game/FlightSim.test.ts` |
| Warp gates | `source/Ship.cpp` `IsReadyToJump`, `AI.cpp` `PrepareForHyperspace` | `src/game/FlightSim.ts` | faithful (jump speed, departure distance, facing, scram deviation); fuel check absent (no fuel) | `src/game/FlightSim.test.ts` |
| Warp visuals + sound | `Engine.cpp:1165-1176`, `shader/StarField.cpp`, `sounds/hyperdrive.wav` | `FlightScreen` streak layer + `src/audio/Audio.ts` | reduced: streaks along travel ramp with the hyperspace percentage; departure sound verbatim; arrival flash behind a default-off preference — absent | e2e `flight.spec.ts` (jump test) |
| Flight movement + commands | `source/Ship.cpp` movement chain, `AI.cpp` autopilot | `src/game/FlightSim.ts`, `src/ui/FlightScreen.ts` | faithful chain; AUTOSTEER absent | `FlightSim.test.ts` + e2e `flight.spec.ts` |
| Planet menu | `source/PlanetPanel.cpp`, `interfaces.txt` "planet" | `src/ui/PlanetMenuScreen.ts` | faithful labels/accelerators (i/s/o/d); shop subset only | e2e `planet-screens.spec.ts` |
| Shipyard: buy + sell | `source/ShipyardPanel.cpp`, `PlayerInfo.cpp` BuyShip/SellShip, `Depreciation.cpp` | `src/ui/ShipyardScreen.ts`, `src/game/PlayerInfo.ts`, `src/game/Depreciation.ts` | faithful: price = chassis + default outfits (the stockDepreciation.Value overload), silent purchase, sell behind the reference's confirm dialog with depreciated proceeds and flagship promotion; cargo/planetary storage (Sell Hull / Uninstall-to-storage) and stock depreciation absent | e2e `new-pilot-flow.spec.ts`, `buttons.spec.ts` |
| Outfitter: buy/install + sell | `source/OutfitterPanel.cpp`, `PlayerInfo.cpp` install/sell, `CanMoveOutfit` checks | `src/ui/OutfitterScreen.ts`, `src/game/OutfitShop.ts`, `src/game/Outfit.ts` | faithful install/removal checks with the reference's messages verbatim, depreciated refunds, installed-outfit list, licenses recorded; linked outfits (weapon-ammo auto-management) and quantity steppers absent | `OutfitShop.test.ts`, `PlayerInfo.test.ts` |
| Start flow | `source/StartConditionsPanel.cpp`, `PlayerInfo.New` | `src/ui/StartConditionsScreen.ts`, `src/app/Game.ts` | faithful (conversation → planet menu → shipyard over it for no ships) | e2e `new-pilot-flow.spec.ts` |
| Conversations + missions | `source/Conversation.cpp`, `Mission.cpp` | `src/ui/ConversationScreen.ts`, `src/game/Conversation.ts`, `Mission.ts` | node grammar faithful; Dictionary/Phrase/personality text pipeline absent; mission framework = offer/accept/decline | e2e `new-pilot-flow.spec.ts`, `PlayerInfo.test.ts` |
| Audio | `source/audio/Audio.cpp`, `source/UI.cpp` | `src/audio/Audio.ts` | reduced: UI sounds + hyperdrive/landing/takeoff; weapons/engines/ambient/music absent | manual |
| UI stack | `source/UI.cpp` `Push/Pop/PopThrough` | `src/app/Game.ts` `showScreen` (replace) | deviation — recorded in DESIGN.md §10 | — |
| Renderer | `source/Render.cpp`, `source/shader/*` | `src/render/Background.ts` (WebGL starfield) + SVG flight view | deviation — recorded in DESIGN.md §10 | — |