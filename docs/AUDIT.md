# Audit backlog — normal-flow fidelity, deferred fixes

The normal-flow fidelity audit (boot → menu → scenario → conversation → planet
services → flight → landing → map → jump → save/load, compared against the
pinned reference v0.11.4) ranked 28 findings. The S-sized ones that lived in
files no other session owned landed in `150851c` (payment substitution,
substitution precedence, goto text, conversation header, name rules, gamerule
defaults); license and service gating landed in `45ce559`. What remains is
tracked here so the repository reports its own gaps honestly. `docs/PARITY.md`
indexes parity state; this file is the fix backlog, ordered by impact on the
normal flow of play.

Categories: (a) missing · (b) incorrectly mapped · (c) invented.
Severity: breaks flow / degrades flow / cosmetic.

## Deferred, not yet fixed

| # | Sev | Cat | Finding | Reference | Ours | Fix, size |
|---|---|---|---|---|---|---|
| 3 | degrades | b | Buying the Local Map installs it as an outfit instead of revealing the map | `OutfitterPanel.cpp:371-386`, `PlayerInfo::Map` visits nearest N systems | `src/ui/OutfitterScreen.ts` normal install path | special-case map outfits; M |
| 4 | degrades | b | Landing radius half-scale vs scene geometry | `CanLand` = 0.5 × min(spriteW, spriteH) (StellarObject.cpp:63) | `src/ui/FlightScreen.ts` 0.25 × min | radius = 0.5 × min in world units; S |
| 6 | degrades | b | LAUNCH endpoint does not auto-depart | `PlanetPanel.cpp:110-116` TakeOffIfReady | conversation ends, player stays landed | trigger departure on launch; S |
| 8 | degrades | a/b | Travel destination planet not modeled — arrival lands nowhere specific | map planet click → travel destination → autopilot lands on it (AI.cpp:5036-5047); arrival exits at first planet with services (Ship.cpp:5305-5315) | `planetName` null after warp | map planet → destination → landing; M/L |
| 9 | degrades | b | Travel plan not re-targeted per frame; map-click target semantics missing | `AI::MovePlayer` re-points per frame (AI.cpp:4484-4508); map click clears / appends targets (MapPanel.cpp:1038-1045) | target set on J press / arrival chain only | per-frame targeting + map-click behaviors; S |
| 10 | degrades | b | `prepareForHyperspace` departs along the wrong direction | departure circle along current position direction (AI.cpp:2757-2762) | `src/game/FlightSim.ts` uses target-system direction | use position direction; S |
| 11 | degrades | b | Save/load does not persist ship position or velocity | ships resume at saved positions/velocities | `src/game/SaveLoad.ts` respawns flagship at spawn planet, velocity 0 | persist position/velocity in the blob; S |
| 12 | cosmetic | b | Player Info shows only the Pilot's license | lists all player licenses | `src/ui/PlayerInfoScreen.ts` hardcodes "Pilot's" | render the full license set; S |
| 13 | degrades | b | Mission lifecycle remainder — the engine, the mission panel and the cargo/passenger model landed (offer/accept/decline/defer/visit/complete/fail/abort, deadlines, payments, pool-based offers, the panel's list/details/abort behind the reference's confirm; the HasSpace acceptance gate, the accept-time cargo/passenger reservations, the `<capacity>` blocked wording, the commodity `require` gates and the star map's mission pointers); what is left is the reference's machinery beyond the intro line's reach | pickup/delivery flows, hired crew and parked ships, outfit `require`s and a commodity inventory (mining/trading — Intro [2.1]'s silicon is unattainable without one), NPC escorts, timers, waypoints/stopovers, in-flight offers (boarding/assisting/entering/transition), job board, destination rings / list-over-map, daily toasts | `src/game/Mission.ts`, `MissionPool.ts`, `PlayerInfo.ts` (cargo model), `MissionMap.ts`, `src/ui/MissionScreen.ts` (docs/LIMITS.md "Missions and the quest line" lists each) | no step scheduled; the remainder is milestone scope |
| 15 | cosmetic | c | Invented autopilot fallbacks: bare L flies to nearest planet; bare J opens the map | reference clears LAND autopilot (AI.cpp:5051); bare J no-ops (AI.cpp:5036-5039) | `src/ui/FlightScreen.ts` fallbacks | remove both; S |
| 16 | cosmetic | c | T/H targeting invented: T = nearest any-government ship; H = hardcoded friendly lines | TARGET cycles ships, NEAREST = nearest hostile (Command.cpp:67-68); HAIL opens data-driven hail panel | `src/ui/FlightScreen.ts` FRIENDLY_HAILS | cycle/hostile targeting; hail from data or drop the fake line; S |
| 18 | degrades | b | `visitCurrentSystem` marks everything seen without the reference's filters | Hidden/inaccessible/invalid filtered (PlayerInfo.cpp:3149-3157, System.cpp:555-575) | `src/app/Game.ts` marks all links + within 100 | apply the filters; S |
| 19 | degrades | b | Travel-plan validity on entry checks only `hasSeen(next)` | also `CanJump` (Engine.cpp:600-627) | `src/app/Game.ts` | add the CanJump check; S |
| 20 | cosmetic | b | HUD lies about unvisited systems and landing access | "unexplored system" when !CanView (Engine.cpp:800-806); CanLand accessibility/politics (Engine.cpp:787-790) | corner HUD shows real names and a physics-only gate | gate both strings on the reference's conditions; S |
| 21 | cosmetic | a | Missing daily "Entering the X system on DATE." message | Engine.cpp:1483-1485 | no equivalent | add on system entry; S |
| 22 | latent | a | StartConditions ignores `ship`/`ships` blocks | `PlayerInfo::New` → InstantiateShips (PlayerInfo.cpp:297) | `src/game/StartConditions.ts` skips them | parse and instantiate; S (no bundled start uses them) |
| 23 | cosmetic | b | Blank ship name → model name instead of a random phrase | random "civilian" phrase (ShipyardPanel.cpp:487-491) | `src/ui/ShipyardScreen.ts` fallback | random-phrase naming; S |
| 24 | cosmetic | a | Planet menu lacks `m` → star map | `PlanetPanel.cpp:267-270`, Command::MAP | no map from the planet menu | add the key/button; S |
| 28 | ambient | b | Raid attraction uses base cargoSpace, not the aggregated value; deterrence and system-fleet modifiers absent | Ship::Attraction reads aggregated cargo space; RaidFleetAttraction modifiers (PlayerInfo.cpp:1573-1580) | `src/ui/FlightScreen.ts` playerAttraction | aggregate; add modifiers when fleets land; S |

## Already fixed (for the record)

- Mission lifecycle + the quest line (audit items 1, 5, 7, 25, and the engine
  half of 13): the pool is the data (every mission of `intro missions.txt`,
  offers from conditions only — no hardcoded mission or start); the lifecycle
  is the reference's (accept/decline/defer/visit/complete/fail with its
  condition strings, the `": offered"` repeat cap, SortMissions' priority
  filter, blocked messages, fixed + jump-relative deadlines, the endpoint
  mapping accept/launch · decline/flee · defer/depart); the landing step runs
  the reference's two passes with the on-complete conversations, payments and
  visit dialogs; file-level substitutions evaluate in order. Verified headless
  (`src/game/MissionLine.test.ts` walks the whole Transport and Freighter
  chains, the deadline failure path, decline/defer, sibling exclusion against
  the real data file) and through the UI (e2e `quest-line.spec.ts`, New
  Boston → Hestia). Commit `7a113c8`.
- `<payment>` substitution, mission-vs-player substitution precedence
  (`<system>/<date>/<day>` keep mission values), chosen-option text on goto,
  invented conversation header, name charset/length rules, gamerule defaults —
  commit `150851c`.
- License gating (LicenseCost + verbatim refusals), reputation-based service
  availability, cheats menu — commit `45ce559`.
- Weapons (fire chain, collisions, damage, shader effects layer) — commit
  `ccede55`; their gaps are recorded under "Weapons" in LIMITS.md.