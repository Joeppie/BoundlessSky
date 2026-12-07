# Parity inventory — quantifiable gaps

The reference (endless-sky v0.11.4, the read-only submodule) has mechanics
BoundlessSky does not. Each entry below is a gap that **prevents a parity
claim** and carries a **metric that can be measured** — one subagent per
entry quantifies it against the real data and source. Measurements land in
the *Measured* column as the runs report back; until then it reads *pending*.

Ground counts taken 2026-12-06 from the submodule: 516 ships, 507 outfits,
22 commodities, 2347 mission entries, 868 phrase entries, 685 systems (151
quoted + 534 unquoted names), 613 planet specs, 169 missions with `npc`
blocks (292 npc lines).

| # | Gap | Reference anchor | Ours | Metric | Measured |
|---|-----|------------------|------|--------|----------|
| 1 | Commodity inventory, trading, mining/harvesting | `data/commodities.txt` (22), per-system `trade` lines, `data/harvesting.txt`, `CargoHold` commodity tracking | `commodities` map never populated; no trading, no mining | commodities priced universe-wide; systems with trade lines; `require <commodity>` mission gates in the data; minable types | **2026-12-06**: 22 commodities (10 ranged, 12 special); 480/685 systems carry trade lines (4800 lines, 10 commodities each); 28 `require` gates in 9 files (4 mineral, 24 equipment outfits); 25 minable types referenced (1146 lines), 34 defined in harvesting.txt; ours ≈ 0% of the loop; effort **L** — full report below |
| 2 | Outfit inventory and storage | `Ship`/`Outfit` (attributes × count), `CargoHold::OutfitsSize`, planetary outfit storage, install/uninstall/sell | default outfits only; buy exists (`OutfitterScreen`); no inventory/storage | outfits in data vs loadable here; outfits with non-numeric special behaviors; slots the inventory model lacks | **2026-12-06**: 507 outfits in the data (881 tree-wide); we parse 171 (4 human files), 133 reachable through planet-named shops; 516 ships, 55 buyable; storage 0 vs one CargoHold per planet + takeoff-cleared buy-back stock; outfit tonnage 0; 128 outfits carry display-only non-numeric refs; effort **M** — full report below |
| 3 | NPC objectives | `npc` blocks in mission actions (169 missions, 292 lines); `Mission`'s NPC handling | parsed as warnings, unmodeled — the Interceptor tier cannot complete on NPC success | missions with `npc` blocks per government file; npc block kinds; intro-line missions affected | **2026-12-06**: 169 missions (292 lines) in `*missions*` files, ~40 more in jobs/scenario files; kinds: bare 138, accompany 45, kill 38, save 30, assist 10, evade 9, board 7, disable 7, scan-outfits 6, provoke 2; intro impact: all 8 Interceptor-tier missions carry npc blocks — the 4 escort missions gate completion/fail on convoy survival; ours: warnings only, no runtime; effort **L** — full report below |
| 4 | Waypoints, stopovers, marks, tracked systems | multi-system mission keys in `Mission`; `MapPanel` waypoint/stopover/mark pointers (waypoint color) | absent — pointers only at destinations | missions using each key; pointer kinds the reference draws that we do not | **2026-12-06**: waypoint 167 lines/84 missions, stopover 160/94, mark 29/15; `tracked` is not a mission key (NPC personality token); intro pool carries 1 mark + 1 on-enter (Delve [2.1]'s Procyon hint — highlight-only, gates nothing) = 2 of our 69 parse warnings; 4 pointer kinds + job pointers + deadline blink not drawn; completion gate (emptiness) missing but unreachable in the loaded pool; effort **M** — full report below |
| 5 | Mission timers | `timer` keys in mission actions — **2 missions in 2 files** (a loose grep's "5 files" was event names/prose) | absent | missions with timers; timer semantics (duration, on-fail) | **2026-12-06**: real `timer` keys: 2 missions (sheragi archaeology :344, wanderers middle :644); frame-based countdown, expiry fires actions + gates completion (non-optional), never fails; intro line: 0; ours: parse warning + silent drop, missions unreachable anyway (coverage #8); effort **S** — full report below |
| 6 | Job-board missions | per-government `*jobs.txt`, `AvailableJobs`, the job-board panel | absent — the jobs list has nothing to show | jobs in the data; governments with jobs; job kinds | **2026-12-06**: 748 job-board missions tree-wide (734 in 21 `*jobs*.txt` across 9 faction dirs + 14 in 5 others); 733/734 unlimited-repeat, 1 `repeat 4`; 744/758 blocks roll `random <` per landing; payment scales `(jumps+1)×payload` (242 bare-`payment` +150% form); 567 planets carry an all-services spaceport (⇒ job board); ours loads 0 — no availableJobs list/UI/pointers, and `random` is unmodeled (would read always-true); effort **M** — full report below |
| 7 | Phrase system, fleet phrase names, formations | 868 `phrase` entries across data files; `Phrase::ExpandPhrases`; `formations.txt` | absent — substitution layers only | phrase entries and files using them; ships/fleets with phrase names; formation entries | **2026-12-06**: 868 entries / 44 files / 657 distinct names (hails 205+121, names 81…); 223 fleets — 201 carry `names`, 41 `fighters`; 14 formations, 0 fleet-level uses at this pin; our rendered surfaces contain **zero** raw `${}` tokens — but 3 on-visit phrase dialogs are silently dropped and 1 `<npc>` token renders raw (intro missions.txt:212); effort **M** for the text pipeline, formations separate (L) — full report below |
| 8 | Mission and conversation coverage | 2347 mission entries across all data; 54 named conversations plus nested nodes | the intro set only (`human/intro missions.txt`) | missions loaded vs total; intro-line missions referencing conversations we do not load | **2026-12-06**: we load **53 of 2347** (2.3%) — 0 of 748 job-location, 0 of 80 in-flight; conversations 54 named stock + 1701 inline vs our 14+45 (0 dangling refs); starter offer surface: reference 1 explicit + attribute tail (28-54) + jobs vs our 1; **dead-end found and fixed 2026-12-06**: destinations naming nested moons dead-end here — the sweep found Norn (Midgard Alt) and Ingot (8 missions); both defined in the reference, where moons are landable; the offer step now applies the reference's Instantiate fallback (Mission.cpp:1570-1578); systems 685 (151 quoted + 534 unquoted), hidden 29 / shrouded 37 ungated; effort **L** — mechanics, not content — full report below |
| 9 | Shipyard license blocking | `ShopPanel::LicenseCost`, `ShipyardPanel` gating; LIMITS: every human ship license is a zero-cost mission-granted outfit | human ships refused unless the license is already held | human ships blocked vs total; license outfits vs those obtainable in this build | **2026-12-06**: 12 of 74 human ships are license-gated (6 licenses); 9 of 55 stocked models gated — refused everywhere, 0 gated-but-buyable; 2 of 6 licenses have a grant path in active data (City-Ship, Militia — campaign content, not loaded); **4 have none** (Navy, Navy Auxiliary, Navy Cruiser, Navy Carrier — deprecated files only): those ships are unbuyable for every pilot, in the reference too; our gating is a faithful port (same 9 refusals, same message); the LIMITS "mission-granted" claim was wrong for 4 — reworded; effort **S** — full report below |
| 10 | Flight physics numerics | `Ship::DoMovement`/`DoInitializeMovement` (turn/thrust/drag derivations) | `FlightSim.ts` reduced | headless A/B on a canonical ship: per-step velocity/facing deltas vs the reference formulas | **2026-12-06**: derivations bit-identical (mass/dragForce/accel/turnRate, 3 ships, perturbed multipliers); exact-formula variant matches per phase (≤3.3e-13 — hypot-vs-sqrt ulp noise); the **only** divergence is angle int32 quantization (the reference llrounds turn deltas to 1/65536° steps; we run continuous doubles): ≤0.82° facing / ≤0.3% speed / ≤1.93 u position per 300-step sustained turn, zero in non-turning phases; effort **S** — optional polish, not a correctness fix — full report below |

## Reports

### #1 Economy loop — measured 2026-12-06

**Reference (v0.11.4).** One `trade` node (`data/commodities.txt:14`) defines
22 commodities, parsed by `Trade::Load` (`source/Trade.cpp:27-52`);
`isSpecial = Size < 4` (`Trade.cpp:32`) splits 10 ranged commodities from 12
special (no price range). System prices: `trade` lines parse at
`source/System.cpp:421-422` → `Price::SetBase` (`:1297-1301`); live price =
`base + int(-100·erf(supply/20000))` (`:1305-1308`). Daily economy:
`Engine.cpp:1511` → `GameData::StepEconomy` (`GameData.cpp:422-457`):
deferred purchases subtract supply, per-system
`exports = .10·supply; supply = supply·.89 + Normal·2000` (`System.cpp:
1101-1110`), then neighbor redistribution. Trading UI:
`source/TradingPanel.cpp` (buy = sell = `system.Trade(name)`, `:153`, `:318`).
Hold: `CargoHold.h:125` commodity map; commodities never block mission cargo
(`CargoHold.cpp:193-200`). Mining/harvest: minables carry `payload "<Outfit>"`
(`source/Minable.cpp:107-108`) — the harvested items are **outfits** (16 in
harvesting.txt); collection via flotsam and harvest-personality ships
(`AI.cpp:3368 DoHarvesting`). Mission `require` resolves through
`GameData::Outfits()` (`MissionAction.cpp:98-105, 238-288`) — outfit checks,
not commodity categories.

**Ours.** `PlayerInfo.ts:101-106` — `commodities` map, never populated
(only tests, `Cargo.test.ts:212`); `meetsRequirements` (`:695-704`) checks it,
so gates can never be satisfied. `System.ts:288-290` — `trade` keys
deliberately skipped. No commodities loader; `MinablesData.ts` loads
harvesting.txt for sprites only. No trading screen (17 screens, none
trading; `PlanetMenuScreen.ts:12` omits it rather than faking it). Mining is
visual only (`System.ts:230-250`, `SystemScene.ts:244-273`); traffic miners
produce nothing (`Traffic.ts`, `HARVEST_SECONDS = 4`). What exists: mission
tonnage reservations, require-gate plumbing, minable placement. Honest ≈ 0%
of the loop.

**Numbers.** 22 commodities (10 ranged: Food 100-600 … Luxury Goods
920-1520; 12 special). 480 of 685 systems carry trade lines — 4800 lines,
every trading system carries all 10; universe spread e.g. Food 103-600, Heavy
Metals 520-1320. 28 `require "<name>" <n>` gates in 9 files (remnant 1
introduction 7, coalition jobs 5, remnant 2 cognizance 4, human intro 4,
kahet 3, remnant jobs 2, human missions 1, coalition 1, sheragi 1); 4 mineral
(Silicon 5 ×3, Lead 5 ×1 — `human/intro missions.txt:896,1365,1752,2218`),
24 equipment outfits. 25 distinct minable types referenced over 1146 lines
(iron 158, lead 157, silicon 155, …); harvesting.txt defines 34 (16 harvest
outfits; 9 never referenced by systems.txt).

**Effort: L** — commodities + harvesting-payload loaders, trade-price parsing,
a commodity inventory wired to Free, the Trading panel, the daily supply
economy, the harvest→flotsam→cargo chain, and re-pointing the 4 mineral
gates at real outfit cargo.

**Closed 2026-12-06 (the loop lands; traffic harvesting a documented
partial).** New: `src/game/Erf.ts` (Taylor + erfc continued fraction,
PRICE_LIMIT 20000, tradePrice with C's truncate-toward-zero; validated
against a g++ `<cmath>` harness — max erf error 5.55e-16, zero price
mismatches at 41 supply points × 5 bases including the truncation
boundaries); `src/data/CommoditiesData.ts` (the 22 commodities, isSpecial =
Size < 4, Trade.cpp:27-52); `src/game/Economy.ts` (the three-phase StepEconomy
— deferred purchases GameData.cpp:461-466 (only negative tons recorded —
buying never moves supply), exports .10 / keep .89 / drift Normal×2000,
System.cpp:1101-1110, neighbor redistribution, snapshots); `src/game/Harvest.ts`
+ `src/data/MinablesData.ts` (payload parse — 34 minables, 16 harvest outfits;
hit → depletion → binomial payload drops (Minable.cpp:251-283, Random.cpp:
112-119) → box-split at TONS_PER_BOX 5 (Flotsam.h:83) → drift (Flotsam.cpp:
75-118) → circular pickup bound (Ship.cpp:4424-4431) → hold clamp (CargoHold.cpp:
523-537)); `src/ui/TradingScreen.ts` (the full panel — buy/sell = system.Trade
per row, buy-all/sell-all, sell minables/outfits + store outfits behind the
confirm, key set, Panel::Modifier scaling, TradingPanel.cpp:311-340, :217-276).
Trade lines parsed into the system index (System.ts — 480/685 systems, 4800
lines); the commodity inventory with Free semantics (commodities never block
mission cargo, CargoHold.cpp:175-196) and cost basis; the require gates
re-pointed at the OUTFIT path — measured first: Silicon/Lead are harvest
outfits (harvesting.txt:112/:178), not commodities, and MissionAction.cpp:
255-292 resolves positive counts as flagship-installed + pooled cargo, zero/
negative across every ship; all 28 data gates resolve. Save/load carries
commodities/cargoOutfits/costBasis/economy. The player-side harvest chain is
complete end to end (mined silicon → hold → the [2.1] gates pass). Traffic
harvesting landed 2026-12-06 (wave 2 — the DoHarvesting loop: gates, chase,
collection bounds, the harvested-record; partial by design — the hold-end
loop is the expressible half, the traffic sell flow has no counterpart).
Remaining partials (Harvest.ts:34-48):
same-frame destruction vs the reference's next-step; flotsam boxes start at
rest; the circular pickup bound instead of a swept mask (all three pinned by
ReductionPins.test.ts — accepted reductions).
60 new tests (Erf/CommoditiesData/Economy/Harvest/Random + Cargo/SaveLoad
extensions); Silicon/Lead gate tests re-pointed at player.cargo; 695 total
green.

### #2 Outfit inventory and storage — measured 2026-12-06

**Reference (v0.11.4).** Outfit attachment (`source/Ship.cpp`): the `outfits`
sub-block is a `map<const Outfit*, int>` (Ship.cpp:821-836, Ship.h:793);
`gun`/`turret` lines seed hardpoints with per-mount angle/parallel/arc/
blindspot/turn-multiplier/side (Ship.cpp:588-669), leftover weapons
auto-place (Ship.cpp:1076-1090). Attribute aggregation = base attributes +
Σ outfit × count (`Outfit::Add`, Ship.cpp:1066-1074, Outfit.cpp:687-714),
with `CanAdd`/`LowerLimit` bounds (Outfit.cpp:659-681). `weapon` sub-blocks
build a `Weapon` and record ammo as a linked outfit (Outfit.cpp:361-379).
Two distinct stores in PlayerInfo: **buy-back stock** — `map<const Outfit*,
int> stock` (PlayerInfo.h:578), sold-since-landing outfits buyable back until
takeoff, cleared on takeoff (PlayerInfo.cpp:1895), saved/loaded
(:5179-5185, :446-451); **planetary storage** — `map<const Planet*,
CargoHold>` (PlayerInfo.h:516), one hold per planet (PlayerInfo.cpp:
1651-1656), the destination of uninstall-to-storage and cargo overflow
(OutfitterPanel.cpp:865-940). `OutfitsSize = ceil(Σ count × Mass())`
(CargoHold.cpp:217-230) feeds `Used()` and ship mass (Ship.cpp:3726-3730).
Outfitter flows: CanMoveOutfit gates Shop↔Ship↔Cargo↔Storage
(OutfitterPanel.cpp:363+), license paid before outfit (:737-743), sell-one →
AddStock + depreciation (:856-862), buy-back (:784-790), quantity loops
(:820-834), linked-outfit auto-strip (:889-940).

**Ours.** Catalog: only `data/human/{outfits,weapons,engines,power}.txt`
(OutfitterData.ts:90-95) — 171 outfits; stock filtered to the landing
planet's `outfitter` names (Planet.ts:79-81, OutfitterData.ts:53-88). Ships:
`data/human/sales.txt` + `ships.txt` only (ShipyardData.ts:18-19); variants
never loaded. Buy/install: PlayerInfo.ts:302-314, 403-408; OutfitShop.ts:
67-151 (CanAdd bounds Outfit.ts:187-205, hardpoint consumption :109-115);
sell: PlayerInfo.ts:414-425. Attribute aggregation matches `Outfit::Add`
(ShipInfo.ts:30-45). `gun`/`turret` parsed as counts only (Ship.ts:160-175).
What the inventory model lacks: planetary storage **0** (no CargoHold, no
per-planet map, nothing persisted — the save blob carries no planetary-
storage field); buy-back stock **0**
(a sold outfit is gone for good); outfit tonnage **0** (no OutfitsSize
anywhere); quantity steppers, Sell-Hull-with-storeOutfits
(PlayerInfo.cpp:1379-1416), uninstall-without-sale, linked-outfit
auto-management. Special keys parsed but never acted on: `unique` (29
outfits), `unplunderable` (60), `can jettison` (32), `inscrutable` (2),
`illegal` (2), `automaton` (1), `ammo`/`linked` refs (25) — all display-only
in the reference too (Outfit.ts:74-78 skips them, as the reference traces
and skips).

**Numbers.**

| Measure | Reference data | Ours |
|---|---|---|
| Outfit blocks, `data/*/*outfits*.txt` (19 files) | 507 | — |
| Outfit blocks, whole `data/` tree (42 files) | 881 | — |
| Outfit catalog parsed | whole-tree registry | 171 (4 human files) |
| Reachable through planet-named shops (60 outfitter names) | — | 133 unique |
| Ship blocks, `data/*/*ships*.txt` | 516 (human: 74 blocks / 72 models + 2 variants) | — |
| Ship models buyable here (61 shipyard names) | — | 55 unique, license-gated |
| Outfits with nested `outfits` sub-block | 0 (sub-outfits live in ship defs only) | n/a |
| Outfits with `gun ports`/`turret mounts` keys | 52 / 48 — all negative-consumption attrs, not hardpoint-granting | consumed in checks; placement not modeled |
| Outfits with ≥1 non-numeric value key | 128 outfits / 269 refs (sprites/sounds 188, ammo 10, linked 15, afterburner effect 7, flotsam 6, jump sound 1) | same skip |
| `weapon` sub-blocks | 113 (set) / 366 (tree) | parsed as separate records — matches reference structure |
| `licenses` lists | 140 (set) / 164 (tree) | parsed + gating |
| Planetary storages | one CargoHold per planet + player-level buy-back stock | 0 / 0 |

**Effort: M** — one CargoHold module (outfits map + OutfitsSize/Used per
CargoHold.cpp:84-91, 217-230), a planetaryStorage map + buy-back stock with
takeoff clear (PlayerInfo.h:516,578; PlayerInfo.cpp:1651-1656, 1895,
3612-3637), the OutfitterScreen Cargo/Storage/Uninstall/Install moves with
quantity steppers and Sell-Hull-storeOutfits (OutfitterPanel.cpp:723-960;
PlayerInfo.cpp:1379-1416), and SaveLoad persistence for both stores. The
parse side already carries everything needed; the dropped non-numeric refs
are display-only.

**Closed 2026-12-06.** `src/game/CargoHold.ts` (outfits map, OutfitsSize/
Used, add/remove/get/transfer, serialize), planetaryStorage + buy-back stock
with the takeoff clear (hooked into the single takeoff path), the
uninstall/install/sell-from-storage move flows + quantity steppers
(OutfitterScreen), Sell Hull with outfit storage (ShipyardScreen), save/load
for both stores. 29 new tests (CargoHold.test.ts, Storage.test.ts); 474 total
green. Deviations the reduction forced: hold entries carry `boughtDay` per
item (the reference keeps days in a persistent Depreciation record); stock
keeps one record day per unit with no negative state (re-measured 2026-12-06:
no observable reader); no chassis-depreciation record on ship sale (re-measured
2026-12-06: the reference's only reader is the shipyard's buy-back pricing —
this build has no buy-back list — so it stays absent, documented, no dead
code); quantities pick with option buttons, not held modifier keys. The
fleet-cargo deviation CLOSED 2026-12-06 (the parity-completion run, wave 1):
ships carry per-ship holds, the takeoff distribution/overflow has a
counterpart, and `Ship::Mass()`'s cargo.Used() term weighs on the physics
(see the audit section's run status).

### #3 NPC objectives — measured 2026-12-06

**Reference (v0.11.4).** `npc` is a mission-level key parsed into
`Mission::npcs` (Mission.cpp:346-347, Mission.h:305), one NPC per block. The
tokens after `npc` are success/failure objectives (NPC.cpp:85-113):
`kill`→DESTROY, `board`, `assist`, `disable`, `"scan cargo"/"scan outfits"`,
`capture`, `provoke` → succeedIf bits; `evade`/`accompany` →
mustEvade/mustAccompany; **`save` → failIf |= DESTROY** (NPC.cpp:89-90) —
"keep this ship alive". Conflicting combos warn (NPC.cpp:116-121). The block
body carries government, personality, ship/fleet, system/planet location,
toSpawn/toDespawn conditions, dialog/conversation and `on <trigger>`
NPCActions (NPC.cpp:123-246). Spawn: on takeoff `UpdateMissionNPCs`
evaluates toSpawn/toDespawn (PlayerInfo.cpp:1819-1821, 2522-2526;
Engine.cpp:284), then `Engine::Place` puts every ShouldSpawn() NPC's ships
into the flight view (Engine.cpp:285-286, 368-443); re-placed on system
entry (Engine.cpp:2043-2048). The personality drives the AI — escorts
follow the player (AI.cpp:133, 2267). ShipEvents route through
`Mission::Do` → `NPC::Do` (Mission.cpp:1479-1487): per-ship event bits,
on-trigger NPCActions, "Mission failed"/success posts (NPC.cpp:445-518);
unregistered destroys swept at landing (PlayerInfo.cpp:4884-4890).
Conditions: IsSatisfied requires every NPC HasSucceeded (Mission.cpp:
1123-1125); IsFailed requires every NPC HasFailed (:1158-1160); HasSucceeded
/HasFailed at NPC.cpp:522-578 / 599-618; IsLeftBehind gates the last
stopover (Mission.cpp:1272-1276); `Instantiate` fills the `<npc>`
substitution from the first ship's name (NPC.cpp:706, Mission.cpp:
1697-1717). The visit dialog fires at landing only when the mission can
neither fail nor complete (PlayerInfo.cpp:4928-4945).

**Ours.** `npc` hits the unrecognized-key fallback — one warning per block
(Mission.ts:352-358; drift-detector tests assert them, MissionLine.test.ts:
141-148). No NPC model: nothing spawns, tracks or fails on NPC ships;
canCompleteAt/isFailedNow/isSatisfiedNow explicitly drop the NPC gates
(Mission.ts:157-173, 215-223). On-visit: the phrase is parsed with warning
"no phrase loader — not shown" (Mission.ts:342-351); the landing step only
collects inline onVisitText (PlayerInfo.ts:615-629). The phrase
(dialog phrases.txt:14-16: "You have reached <planet>, but you left the <npc>
behind! …") has no `<npc>` filler on our side. Player experience (all 4
starter systems' Interceptor tiers): the escort "[1]" plays as a plain
delivery — no pirates, no convoy; landing completes it with payment +
conversation; the convoy can never be lost, so the reference's fail path
(freighter destroyed → IsFailed) never exists (docs/LIMITS.md:296-299).

**Numbers.** Per file (`*missions*.txt`): missions with ≥1 npc block | npc
lines — coalition 5|5, drak 4|6, gegno intro 8|15, hai 14|29, unfettered 1|4,
human/boarding 6|10, human/deep 28|58, human/human 34|72, **human/intro
8|12**, kahet 37|43, korath 5|5, pug 1|1, remnant 2 side 7|12, sheragi
archaeology 8|16, successor side 1|1, wanderer 2|3. **Total: 169 missions,
292 npc lines** (npc blocks also occur in ~40 non-mission files — jobs,
scenario intros). Kinds: bare 138, `accompany` 45 (all `accompany save`),
`kill` 38, `save` 30, `assist` 10, `evade` 9, `board` 7, `disable` 7,
`"scan outfits"` 6, `provoke` 2.

Intro line — 8 missions, all Interceptor tier:

| Mission | npc block(s) | What it does | NPC gate? |
|---|---|---|---|
| Intro [1 Interceptor] (:792) | `npc` :812 (2 pirates) + `npc save` :817 (2 Freighters) | escort New Greenland→Gemstone | **yes** — save→failIf DESTROY; HasSucceeded gates CanComplete; on-visit :837 |
| Intro [2 Interceptor] (:845) | `npc` :856 (Bastion "Hammer of Thor") | adversary spawner | no gate |
| Midgard [1] (:1246) | `npc` :1268 (Leviathan, Merchant hostile) | adversary spawner | no gate |
| Midgard [2] (:1298) | `npc` :1308 (2 pirates) + `npc save` :1314 (2 Freighters) | escort Valhalla→Ingot | **yes**; on-visit :1336 |
| Mainsail [1] (:1757) | `npc` :1767 (2 pirates) + `npc save` :1773 (2 Freighters) | escort Pearl→Prime | **yes** |
| Mainsail [2] (:1802) | `npc` :1812 (Corvette "Eye of Loki") | adversary spawner | no gate |
| Delve [1] (:2111) | `npc` :2131 (2 pirates) + `npc save` :2136 (2 Freighters) | escort Burthen→Lodestone | **yes**; on-visit :2156 |
| Delve [2] (:2164) | `npc` :2175 (Splinter "Spear of Heimdall") | adversary spawner | no gate |

`generic arrived-without-npc dialog` is used by the 3 escort missions with
on-visits; the other intro on-visits are the [2.1]-tier mining fallbacks.

**Effort: L** — the NPC runtime: block grammar (objectives, location,
toSpawn/toDespawn, dialog/conversation, on-triggers), ship instantiation on
takeoff/system-entry with escort-following AI, ShipEvent tracking feeding
HasSucceeded/HasFailed/IsLeftBehind into CanComplete/IsFailed, the `<npc>`
substitution plus a phrase loader for the on-visit dialog — only then do the
4 escort missions' convoy-survival gates and fail paths become real; full
parity additionally needs fleets, NPCActions and the personality catalog for
the other 161 missions.

**Closed 2026-12-06 (the intro line's reach).** `src/game/NPC.ts` — the
block grammar parsed in full (objectives → succeedIf/failIf bits, save →
failIf DESTROY per NPC.cpp:89-90, government/personality/ship/fleet/system/
planet/toSpawn/toDespawn/dialog/on-triggers carried (on-triggers parse,
fire and dispatch since wave 3A); unrecognized forms warn
rather than drop), and the runtime methods mirrored one-for-one:
updateSpawning/shouldSpawn (NPC.cpp:399-422), Do (:445-518 — the
player-origin filter, ASSIST clears DISABLE, CAPTURE folds into DESTROY),
hasSucceeded/hasFailed (:522-578/:599-618 — unspawned ignores objectives),
isLeftBehind (:583-596), fillSubstitutions (:704-708 — `<npc>` from the
first ship's given name, the phrase layer from #7). Mission gates folded in
(Mission.cpp:1123-1125/:1158-1160 — note: the reference's IsFailed returns
true on the FIRST failed NPC, not every); spawn at takeoff with
toSpawn/toDespawn re-evaluation (PlayerInfo.cpp:1819-1821, 2522-2526),
placement at the hyperspace entry ring / planet surface with escort follow
slots (Engine.cpp:368-443), destroy events routed through the mission
(Mission.cpp:1479-1487) with the reference's failure message, the landing
sweep of unregistered destroys (PlayerInfo.cpp:4884-4890). AI at the intro
scale: escorts follow (AI.cpp:2264-2298) but re-place rather than jump with
the flagship (EscortsReadyToJump, :126-143 — documented); plunderers engage
via the existing politics-based traffic combat; timid flight-from-danger,
nemesis targeting and the plunders target rules landed 2026-12-06 (wave
4A — ShouldFlee + the flee action, the FindTarget nemesis/merciful/
disables/plunders branches; the boarding/plunder-theft remainder is the
honest leftover, documented in code — the NPC.ts block-form personality
gap closed the same day in the follow-up package: the reference's Load
grammar parses both shapes, definitive counts 1171 key-line / 40
block-form of 1211 npc blocks).
Fleets instantiate and on-triggers dispatch (closed 2026-12-06 — wave 3A:
the NPC.cpp:663-696 conversion at first placement — the reference converts
at Instantiate, a documented timing deviation — and the NPC::DoActions
dispatch with the one-shot latch persisted). NPC runtime state now persists (closed 2026-12-06 —
the save-schema package: NPC.serializeState/applyState ride the mission
blob, scars and spawn latches included, MissionSaveState.test.ts). Honest
reachability note:
the intro escort missions' on-visit phrases are unreachable by the
reference's own rule (a bare `save` block succeeds unless the convoy dies,
and death takes the fail path) — the mechanism is proven by a synthetic
accompany mission. 24 new tests (NPC.test.ts + MissionLine escort/fail/
sweep walks); drift detectors updated honestly (npc warnings resolve;
`mark` still warns); 566 total green.

### #5 Mission timers — measured 2026-12-06

**Reference (v0.11.4).** `timer <frames> [randomFrames]` is a mission-node
key (Mission.cpp:348-349 → MissionTimer ctor), stored in
`list<MissionTimer> timers` (Mission.h:306-307). Sub-keys (MissionTimer.cpp:
56-158): `elapsed` (:74-75, save/load only), `optional` (:76-77), `pause
when inactive` (:78-79), activation requirements (:80-133 — `idle [maxSpeed]`
:88-98, default threshold 25 = speed 5²; `peaceful` :99-100;
`cloaked`/`uncloaked` :101-118; `solo` :119-120; `system <name>` :121-129),
`on timeup`/`on deactivation` actions (:134-143), triggered actions (:144-154).
Countdown is frame-based: waitTime = first value, randomWaitTime =
max(1, second) (:65-67); at Instantiate waitTime += Random::Int(randomWaitTime)
(Mission.cpp:1713-1715, MissionTimer.cpp:239-242). Running: stepped once per
UI frame while active and unpaused (MainPanel.cpp:129-130 →
PlayerInfo::StepMissionTimers PlayerInfo.cpp:4989-4993 → Mission::StepTimers
Mission.cpp:1402-1406 → MissionTimer::Step :281-311): skipped while
zooming/hyperspacing (:289-292); CanActivate false → Deactivate (:294-299,
:374-391); else timeElapsed++, at ≥ waitTime fires `on timeup` and sets
isComplete (:301-310). CanActivate (:315-370): system filter, solo, idle
(no thrust/steer/reverse + velocity² ≤ threshold), peaceful (no non-special
weapon firing), cloak state. Expiry never fails the mission — it fires the
action and marks complete; a **non-optional** timer gates completion
(IsSatisfied requires every non-optional timer IsComplete, Mission.cpp:
1126-1129). Save/load: completed timers not serialized, elapsed persists
(MissionTimer.cpp:162-218). Timers vs deadlines: independent — deadline is
date-based (parsed Mission.cpp:180-190, resolved at Instantiate
today + base + multiplier × jumps :1638-1640, checked daily in AdvanceDate
PlayerInfo.cpp:920-961, CheckDeadline Mission.cpp:956-964); the timer is a
frame-based state-gated countdown.

**Numbers.** Real `timer` keys in the whole data tree: **2 missions in 2
files** (grep -rnE "^[[:space:]]*timer([[:space:]]|$)"). The inventory's
earlier "(5 files)" was an overcount — a loose grep hits 16 files, 14 of
them event names containing "timer" (`event "<name>" N [M]` = day-based
scheduled events, GameAction.cpp:214, fired via PlayerInfo.cpp:930-936 — a
different mechanism) or prose.
1. `data/sheragi/archaeology missions.txt:344` — "Sad Archie" (:336,
invisible, non-blocking): `timer 7200 3600` (≈2-3 min), requirements system
"Ildaria" + idle + uncloaked + peaceful (:345-349), on timeup → conversation
(:350-354). Non-optional → gates completion.
2. `data/wanderer/wanderers middle.txt:644` — "Wanderers: Mereti
Observation" (:597): `timer 3600 3600`, pause when inactive (:645),
requirement system "Mesuket" (:646-647), on timeup → dialog (:648-649).
Non-optional; the on-visit dialog (:650-651) is the "not enough data yet"
path.
Intro line: **0** — human/intro missions.txt has no timer key (its matches
are prose). Other dependents: none — MissionTimer is referenced only by
Mission.cpp/h, MainPanel.cpp:130, PlayerInfo.cpp:4989; no jobs/scenario/
conversation/event depends on it.

**Ours.** The pool loads only `data/human/intro missions.txt`
(MissionData.ts:47, :105-115) — the two timer missions are in files the pool
never loads (FleetData.ts:116 fetches the sheragi file but extracts only
`ship` nodes, :219). If one were parsed: parseMission (Mission.ts:246) has no
timer branch → unrecognized-key warning (:352-359) → console.warn; Mission
carries no timer field (:159, :217, :244, :354). Parse-time warning, silent
runtime drop. Player experience today: nothing — neither mission exists in
the build (coverage is gap #8). Docs already honest (LIMITS.md:299,
PARITY.md:30).

**Effort: S** — a MissionTimer port (~150 lines: the 6 sub-keys the data
uses, Step/CanActivate/Deactivate, timeup/deactivation actions via the
existing GameAction), a per-step hook in the 60 Hz flight loop, the
IsSatisfied non-optional gate, save/load of elapsed. The needed subset is
small (system filter, idle — FlightSim has velocity, peaceful; uncloaked is
trivially true). Caveat: player-visible only when sheragi/wanderer mission
coverage (#8) lands.

**Closed 2026-12-06.** `src/game/MissionTimer.ts` — the `timer` key and the
six sub-keys the data uses parsed (MissionTimer.cpp:56-158), instantiate
variance (waitTime += Random::Int(randomWaitTime), :239-242), Step /
CanActivate / Deactivate (:281-311, :315-370, :374-391) with on-timeup /
on-deactivation actions via the existing GameAction; the IsSatisfied
non-optional gate (Mission.cpp:1126-1129) folded into isSatisfiedNow; the
60 Hz step hook in the flight loop (frame order per MainPanel.cpp:127-130,
activation context from the step's commands and post-movement velocity²);
elapsed save/load, completed timers not serialized. Documented rather than
faked: uncloaked passes trivially and solo always satisfied (no data mission
uses either). A timer action's conversation/dialog content became displayable
2026-12-06 (the follow-up package: a fired timer carries its content to an
in-flight overlay — the engine keeps simulating underneath; headless
resolution via the shared MissionText layer; Sad Archie parses warning-free).
29 new tests (MissionTimer.test.ts) including real-file parse
oracles for both data missions ("Sad Archie", "Mereti Observation"); 503
total green.

### #4 Waypoints, stopovers, marks, tracked systems — measured 2026-12-06

**Reference (v0.11.4).** Parsing (Mission::Load, source/Mission.cpp):
`waypoint <system>` / `visited` / filter (:320-328; filters resolve at
Instantiate :1529-1538, a waypoint that is the source system is
pre-visited); `stopover <planet>` / filter (:329-337 — planets that must be
**landed on**, Mission.h:289-290; may be on planets without a spaceport
:1552-1556); `mark <system>` / `unmarked` (:338-343 → markedSystems/
unmarkedSystems — "systems that don't need to be visited, but which the
mission still wants to highlight", Mission.h:293-296; **highlights only,
gates nothing**). `tracked` is **not a mission key**: tracked systems derive
from the NPC personality token `tracked` (Personality.cpp:106;
hasTrackedNpcs Mission.cpp:420; RecalculateTrackedSystems :848-866, called
on load/accept/NPC events). `mark`/`unmark` are GameAction keys
(GameAction.cpp:226-235 → Mission::Mark/Unmark Mission.cpp:870-886).
`on enter "<system>"` / `on land "<planet>"` (:350-373, fire once per
action). Per step: waypoint cleared on system entry — flagship JUMP event
(Engine.cpp:491-495) → HandleEvent (PlayerInfo.cpp:2903-2904) → Mission::Do
erases it, inserts into visitedWaypoints, runs `on waypoint` (Mission.cpp:
1463-1471), then `on enter` (:1473-1476). Stopover cleared on landing
(Do(STOPOVER) :1264-1282, invoked per mission by StepMissions
PlayerInfo.cpp:4924). Completion gate: IsSatisfied false while waypoints or
stopovers remain (Mission.cpp:1109-1110) — such a mission **cannot complete**
until every waypoint is entered and stopover landed. Also `<waypoints>/
<stopovers>` substitutions (:1677-1688) and deadline-reachability estimates
(:1800-1806). Map (MapPanel::DrawMissions :1713-1788): destination pointer
active/blocked with deadline-blink; **four more pointer kinds in the
waypoint color** — waypoint (:1765), stopover (:1767-1772), marked (:1773-4),
tracked (:1775-6) — plus available/unavailable job pointers (:1734-1745,
:1778-1787) and the special-mission color (:1723). Colors: interfaces.txt:
99 "waypoint" .1 .2 .9 1. (= rgb(26,51,230)), :100 "waypoint back", :90/:92
jobs, :94/:96/:98 active/blocked/special. 30° angle delta per pointer
(MapPanel.cpp:74), max 12/system (:195) with a half-cap reservation for
active missions (:97-101). The minimap draws the same kinds (MiniMap.cpp:
240-267).

**Numbers (whole data tree, mission blocks only).**

| key | lines | files | missions | forms |
|---|---|---|---|---|
| `waypoint` | 167 | 24 | 84 | 157 explicit, 10 filter, 0 visited |
| `stopover` | 160 | 27 | 94 | 112 explicit, 48 filter, 0 visited |
| `mark` (mission-level) | 29 | 11 | 15 | all explicit, 0 unmarked |
| `tracked` | — not a mission key; 50 `personality … tracked` lines in 3 files | | | |
| `on waypoint` / `on stopover` | 10 / 80 | | 10 / 80 missions | |
| `on enter` / `on land` | 189 / **0** | | 126 / 0 | `on land` parsed but unused at this pin |
| `mark`/`unmark` actions in missions | 8 / 27 | | conversations add 9 / 35 | |

Loaded intro pool: 0 waypoint, 0 stopover, 1 mark + 1 on-enter (Delve
[2.1]) → 2 of the pool's 69 parse warnings.

**Ours.** No waypoint/stopover/mark/tracked fields (Mission.ts:16, :159,
:216, :244); the keys drop through the unrecognized-warning branch (:352-359).
canCompleteAt (Mission.ts:162-166) has **no emptiness check** — a waypoint
mission would complete on landing at the destination without visiting the
waypoints (more lenient than the reference); unreachable in the loaded pool
(human/intro missions.txt carries 0). checkLanded (PlayerInfo.ts:612-634)
has no STOPOVER trigger and no on-enter/on-land/on-waypoint dispatch. Map:
buildMissionMarkers (MissionMap.ts:27-41) emits destination markers only
(MapScreen.ts:457-482 draws them with the active/blocked colors and 30°
delta); not drawn: the four waypoint-color kinds, job pointers, special
color, deadline blink, MaximumActive reservation; our legend is an addition
(style.css:2732-2733). **Delve Intro [2.1 Interceptor]** (intro missions.
txt:2193-2219): reference — accept puts a waypoint-colored pointer on
Procyon (`mark "Procyon"` :2199); jumping in runs `on enter "Procyon"` →
`unmark` (:2211-2212); completion gated by destination Relic + `require
"Silicon" 5` (:2218) + the on-visit dialog — **the mark never gates
completion**. Ours — both keys dropped with warnings; no Procyon pointer;
the completion path is otherwise identical. The free-worlds arc files (not
loaded; gap #8) are heavy waypoint users (14/17/8/2/2/3/5 lines).

**Effort: M** — parse the four keys (+ filter/visited forms) and the
mark/unmark actions, add the entry/landing clears with the IsSatisfied
emptiness gate, and the four waypoint-color pointer kinds with the
angle/MaximumActive accounting. The filter forms and tracked-systems ride on
gaps #3 and the filter model; no intro-line mission's completion changes —
the visible delta is the Delve [2.1] Procyon hint pointer.

**Closed 2026-12-06.** `waypoint`/`stopover` (+ visited forms), `mark`/
`unmarked`, `on enter`/`on land` (named + generic, once per action, spent-
specific falls through to generic as the reference's else does), `on
waypoint`/`on stopover` and the mark/unmark GameActions parsed (Mission.cpp:
320-343, 350-373; GameAction.cpp:226-235, 476-499). The clears: waypoint on
system entry (Engine.cpp:491-495 → Mission.cpp:1463-1476 — on waypoint
fires when the set empties, then on enter), stopover on landing via
Do(STOPOVER) on the first landing pass only (Mission.cpp:1264-1282,
PlayerInfo.cpp:4924), with the left-behind gate (Mission.cpp:1272-1277)
surfacing the reference's dialog. The IsSatisfied emptiness gate
(Mission.cpp:1109-1110) folded into canCompleteAt — the more-lenient delta
closed. Source-system waypoints pre-visited (:1536-1538); tracked systems
derive from the NPC personality token (Personality.cpp:106, Mission.cpp:
420, :848-866, recalculated on accept/destroy); `<waypoints>`/`<stopovers>`
/`<planet stopovers>`/`<marks>` substitutions + Format::List
(:1672-1690); remainingDeadlineDays (:2324-2328). MissionMap rewritten:
five pointer kinds with the reference's per-system accounting (max 12,
half-cap reservation shape, MapPanel.cpp:78-101, :195), the 30°
post-increment angle (:74 — also fixes our first-pointer angle, which was
0° where the reference draws 30°) and the deadline blink (:216-230,
rgb(26,51,230) waypoint color, interfaces.txt:99). Filter forms (Location
Filter language, Mission.cpp:327-337; MissionAction.cpp:112-125) are a
filter language, not our condition model — parse-and-warn, documented; no
loaded mission uses one. Waypoint/stopover/mark progress now persists
(closed 2026-12-06 — the save-schema package: Mission.serializeProgress/
applyProgress, the six sets + the performed on-enter/on-land markers,
round-trip tested). The Delve
[2.1] delta proven end-to-end twice (mark → jump → unmark → pointer gone →
completion unaffected). Pool warnings 54 → 52 (the task's "66 → 64"
predated #3's 12 resolved npc warnings; the remainder are 49 conversation
fall-throughs + 2 clearance). 36 new tests (Waypoint.test.ts, including
the spaceport-less stopover on the real oracle planet Aera); Cargo.test.ts
marker tests and the e2e legend count updated to the new marker shape;
602 total green.

### #7 Phrase system, fleet phrase names, formations — measured 2026-12-06

**Reference (v0.11.4).** `phrase "name"` nodes load from every data file via
the whole-tree dispatch (UniverseObjects.cpp:525-530; Phrase.cpp:63-81) —
**868 entries across 44 files** (top: human/hails.txt 205, korath hails 121,
human/names.txt 81, successor hails 46, coalition 45, dialog phrases 38,
avgi hails 38). **657 distinct names** — redefinitions append sentences
(Phrase.cpp:75-80), so 868 ≠ 657. Syntax is multi-line: `word` (weighted
text choices, second value = weight, Phrase.cpp:216-218), `phrase` (named
sub-phrase reference :219-221), `replace` (:222-224); Get() picks a random
sentence, then a weighted choice per part, recursing into sub-phrases
(:102-122); cyclic references render empty (:228-236). Expansion:
`Phrase::ExpandPhrases` replaces `${name}` (:27-52); **unknown-phrase
fallback is the bare name** (:43-44). Expansion points (all
`Format::Replace(ExpandPhrases(text), subs)`): conversation text
(Conversation.cpp:329), dialog lines (DialogSettings.cpp:132-136),
messages/hails (Message.cpp:253-269), mission display name/description/
clearance/blocked (Mission.cpp:1783-1786, substitutions :1230/:1694, cargo
text :1584, fine :1630), ship names — fleet ships' `names`/`fighters` keys
(Fleet.cpp:89-98) applied at spawn (:526-528 SetGivenName), ship-given
names (ShipFactory.h:87), shipyard default name = the `"civilian"` phrase
(ShipyardPanel.cpp:487-491), `<npc>` from an escort's given name
(NPC.cpp:706). Fleets/formations: 223 fleet nodes, **201 carry `names`, 41
`fighters`** (values like "civilian"/"pirate"/"korath" — per-government
names.txt); formations.txt: **14 formations**; fleet-level `formation` parsed
(Fleet.cpp:114-115) but **zero fleet blocks use it at this pin** — real use
is player fleet command (AI.cpp:457-503, FormationPositioner AI.cpp:1967,
2247).

**Ours.** No phrase loader anywhere (grep: only "not read / no phrase
loader" comments — FleetData.ts:16-17, Fleets.ts:36, GovernmentData.ts:
83-84, Mission.ts:97-100/345-347). No `${` expansion — Format.ts:78-98
replace() handles `<key>` only. Substitution layers we do fill: file-level
substitutions with conditions (MissionData.ts:75-97), mission-level
unconditional last-wins (Mission.ts:316-319 — 0 conditional mission-level
subs exist in the intro data), precedence file → mission → reserved
(ConversationScreen.ts:254-349), Game.missionText's first/last/planet/
destination/origin/cargo/bunks/passengers/fare/payment/date/day/ship/model
(Game.ts:836-868), `<capacity>` (PlayerInfo.capacityText). Traffic ships
spawn with hull names — no given-name generation (Fleets.ts:183-221).
Friendly hails are 4 hardcoded lines (FlightScreen.ts:201-206, 1257-1266),
not hails.txt. Shipyard default name falls back to the model name
(ShipyardScreen.ts:639-640).

**Player-visible delta (measured against the actual intro data).**
`${...}` tokens in what we render: **zero** (intro missions.txt 0,
starts.txt 0, map planets.txt 0, human/ships.txt 0; data-wide only 46 lines
/ 64 occurrences — news, hails, jobs, surfaces we don't render). What we do
drop: 3 on-visit phrase dialogs — `dialog phrase "generic arrived-without-npc
dialog"` at intro missions.txt:838, 1337, 2157 (Intro/Midgard [2]/Delve [1]
Interceptor; dialog phrases.txt:14-16: "You have reached <planet>, but you
left the <npc> behind!…") — carried as a name, never shown (Mission.ts:
345-347 warns; PlayerInfo.ts:626 fires only inline text). And 1 raw token:
`<npc>` at intro missions.txt:212 ("interceptor escort end" on-complete
conversation) renders raw if it fires — the reference fills it from the
escort's given name (NPC.cpp:706); we have no NPC layer and no `<npc>` sub.
All other `<...>` tokens in the intro data are covered (mission subs supply
`<trade>/<while>/<their>/<they're>/<they are>/<person>/<enemy>/<magnitude>/
<captain>`).

**Numbers.** 868 entries / 44 files / 657 distinct names · 223 fleets, 201
with `names`, 41 with `fighters`, 0 fleet-level `formation` · 14 formations
· 1516 phrase-key reference lines data-wide (top: "generic cargo on visit"
×294) · 46 `${}` lines data-wide, 0 in our rendered surfaces · 3 dropped
on-visit phrase dialogs + 1 raw `<npc>` token on the intro line.

**Effort: M** — a phrase loader (the 44 files' word/phrase/replace parts,
weighted random Get() with the cycle guard) + ExpandPhrases wired into
ConversationScreen/Game.missionText/dialog-phrase lines + showing the
on-visit phrase dialogs closes the text pipeline (fleet ship names become a
trivial `names`-phrase call at spawn). Formations are separate flight-model
work (L — positioner + steering); `<npc>` needs the NPC layer (#3), not the
phrase pipeline.

**Closed 2026-12-06 (the measured subset).** `src/game/Phrase.ts` +
`src/data/PhraseData.ts` — the Phrase model (word/phrase/replace parts,
weighted Get(), sub-phrase recursion, the cycle guard, `${name}`
interpolation, ExpandPhrases ported literally including the
unterminated-`${` tail-drop edge), loading 18 measured files: dialog
phrases.txt + the 17 government name files, which cover all 50 fleet
`names`/`fighters` keys the 23 fleet files reference (284 distinct names +
one dangling get-or-create entry, pinned by test). Expansion wired into
conversation text (the reference's order), mission display name/
description, dialog-phrase lines and the on-visit display path; traffic
ships spawn with their fleet's given name (carried hulls use the fighters
personality); the shipyard's blank name draws the "civilian" phrase.
Fallbacks documented in code: unknown `${name}` → bare name (faithful),
unknown fleet phrase → hull name, unknown on-visit → warn and skip.
Out of scope, noted: formations, the `<npc>` sub (#3), data-driven hails,
whole-tree loading (#8). The intro pool's parse warnings drop 69 → 66 (the
three on-visit-phrase warnings resolve; the unknown-name warning moved to
display time). 39 new tests, 542 total green.

### #6 Job-board missions — measured 2026-12-06

**Reference (v0.11.4).** A job is a `mission "Name"` block carrying the
`job` keyword, which sets location = JOB (Mission.cpp:240-241; the sibling
`job board` key → JOB_BOARD, :260-261, appears 0 times in the data). Default
location is SPACEPORT (Mission.h:227) — the 24 missions in jobs-files without
`job` (bounty attack/defense, Navy Advisory, mostly `minor`) are
spaceport-offered. Canonical entry: coalition/coalition jobs.txt:17-42
("Coalition: Ringworld Workers 1"): `job`, bare `repeat`, name/description
quoting `<payment>`, `passengers 5 8 .2`, `to offer` (`has "known to the
heliarchs"` + `random < 40`), source/destination government filters, on-visit
dialog, on-complete (payment, payment 10000, dialog phrase).

Repetition: bare `repeat` = 0 = unlimited, `repeat N` = cap (Mission.cpp:
265-266); default repeat = 1 (Mission.h:260); cap check `": offered" >=
repeat` in CanOffer (:1029), counter written on accept/decline (:1319,
1329). Payment: `payment` bare adds +150% multiplier, `payment N` a base,
`payment N M` base + M% (GameAction.cpp:182-190); final = `payment + (jumps
+ 1) × payload × multiplier` (GameAction.cpp:547) with payload = cargoSize +
10 × passengers (Mission.cpp:1637); the computed value fills `<payment>`
(GameAction.cpp:548-549); `apparent payment` pre-fills it (Mission.cpp:
221-222, 1670-71) and backs DisplayedPayment (:932-935), the job-list sort's
PAY tiebreaker (PlayerInfo.cpp:2487-2494). Randomization: `conditions["random"]`
is a provider returning Random::Int(100) **per evaluation**
(PlayerInfo.cpp:4742-4743) plus a `roll:` prefix provider (:4751-4760);
passengers randomize via Random::Polya (Mission.cpp:213-219, 1619-1626);
`cargo random min max prob` likewise (:1586).

Job→mission mechanics: PlayerInfo::CreateMissions (PlayerInfo.cpp:4839-4876)
runs **every landing** (Land, :1829) and once at start (:287) — skips JOB
missions when the planet lacks the JobBoard service (:4846), instantiates
every CanOffer-passing mission into availableJobs (:4856-4860), so `random <`
rolls are re-thrown per visit. Jobs cleared on takeoff (:1891-1892). Sort:
SortAvailable (:2392-2512) — CONVENIENT/SPEED/PAY/ABC (PlayerInfo.h:70-75).
Accept: MissionPanel's lowercase `a` (MissionPanel.cpp:335-338) → capacity
dialog (:1023-1046) → AcceptJob (PlayerInfo.cpp:2531-2547: AddMissionCargo,
splice, Do(OFFER)+Do(ACCEPT), re-sort). UI: the planet panel's job-board
button gated on `port.HasService(JobBoard)` (PlanetPanel.cpp:317; "has job
board" condition :218-219); a default spaceport carries ServicesType::All
including JobBoard (Port.cpp:193-198, Planet.cpp:271-274); explicit `services`
lines list only what they grant (Port.cpp:79-100). The panel draws "Missions
available here:" from AvailableJobs (MissionPanel.cpp:125-131, 294-299). The
star map draws available/unavailable job pointers (MapPanel.cpp:1719-1720,
1734-1745, 1778-1787; interfaces.txt:90,92). Available jobs persist as
`"available job"` save nodes (PlayerInfo.cpp:476-477, 5246-5247) and chart
destinations via KnowsName (:3135-3137).

**Numbers.** 21 `*jobs*.txt` files in 9 faction directories; 758 mission
blocks, **734 carry `job`**; 24 are spaceport-default bounty/advisory
missions. Plus 14 job missions in 5 non-jobs files (human missions 5,
remnant-2-cognizance 4, kahet 3, deep 1, quarg 1) → **748 job-board missions
tree-wide**. Per file: avgi 51, coalition 74, gegno 6, hai 75, hai
unfettered 12, human/jobs 152, human/far north 4, human/free worlds war 29,
human/south 11, human/paradise world 51, human/deep 30, human/pirate 74,
human/near earth 13, human/dirt belt 11, human/rim 10, human/syndicate 31,
human/frontier 8, korath 11, remnant 21, successors 24, wanderer 36.
Repeatable: 733/734 bare `repeat` (unlimited); one valued cap — `repeat 4`
(remnant jobs.txt:82-86). Randomized: 851 `random <` lines; 744/758 blocks
carry ≥1 roll. Deadlines: 298 lines. Payment forms: 242 bare (multiplier),
723 valued. Service gate surface: 567 planets with a spaceport node
(all-services default ⇒ job board), 20 explicit `services` lines.

**Ours.** Pool loads only human/intro missions.txt (MissionData.ts:47) — **0
of the 748 load**. Parse side exists, routing doesn't: `job` → location
'Mission.ts:263-265), repeat parsed (:287-289), cap in canOfferAt (:141-144)
— but pickMissionOffer only picks 'spaceport'|'landing' (MissionPool.ts:
61-66); no availableJobs list exists. **`random` is unmodeled**: it parses
as an ordinary condition name (ConditionSet.ts:319-323); ConditionsStore.get
returns 0 for unset (ConditionsStore.ts:25-38) — `random < 40` would
evaluate `0 < 40` = always true. Payment: fixed `<n>` only; the
base+multiplier form and (jumps+1)×payload scaling unmodeled (GameAction.ts:
45-48, 105-110); passengers take the min, no Polya roll (Mission.ts:280-281).
UI: the jobs list omitted (MissionScreen.ts:9-13), lowercase `a` does
nothing (:243-247), button always shown with no service gate
(PlanetMenuScreen.ts:92-97; Planet.ts never parses `services`, :35-40), no
job pointers (MissionMap.ts:6-7). Docs honest (LIMITS.md:303, 331-333,
343-351; PARITY.md:33). Player-visible: the reference shows a "Job Board"
button (j) on essentially every planet — 567 spaceport planets — opening
escort/hauling/mining/bounty jobs with per-visit rolls, deadlines and
unlimited repeats; ours shows only the accepted-missions list, and the map
carries no job pointers.

**Effort: M** — the parse side and mission engine are already ported;
closing means loading the job files (rides on coverage #8), an availableJobs
lifecycle (CreateMissions-on-landing with the JobBoard gate, takeoff clear,
SortAvailable, AcceptJob, save/load), the "Missions available here:" list +
`a`-accept UI and button gate, a `random`/`roll:` condition provider, the
(jumps+1)×payload payment formula and passenger/cargo randomization, and the
available/unavailable job map pointers.

**Closed 2026-12-06 (mechanics; the file load defers to #8, measured).**
`src/game/Random.ts` — randomInt mirrors Random::Int (Random.cpp:77-84);
polya mirrors the negative_binomial_distribution the code constructs
(Random.cpp:100-108 — the comment at :98-99 claims mean k/(1-p), which
contradicts the distribution; verified with a g++ harness that the code's
moments are k(1-p)/p, and mirrored the code). The `random`/`roll:` providers
register per evaluation where the reference registers them
(PlayerInfo.cpp:4742-4760) — the latent always-true bug closed; the intro
pool uses neither name. Payment: the three parsed forms accumulate per
GameAction.cpp:182-190; instantiatePayment is IDEMPOTENT from the parsed
sums (pool objects re-instantiate per landing — cumulative mutation would
compound), final = payment + (jumps+1) × payload × multiplier
(GameAction.cpp:547), payload = cargoSize + 10 × passengers (Mission.cpp:
1636); `<payment>` fill order and apparent payment pre-fill mirrored
(:1670-71, :932-935). Passengers/cargo randomize via Polya/uniform recomputed
from the parsed base every call (:213-219, :1608-1626). The availableJobs
lifecycle: createJobs on every landing + at start behind the JobBoard gate
(PlayerInfo.cpp:4839-4876), takeoff clear (:1891-1892), SortAvailable's four
rungs with the separations (:2392-2512 — the SPEED/CONVENIENT comparators
mirrored AS WRITTEN, their directions reading against their own comments;
the pinned code is the spec), AcceptJob splice/reservation/re-sort (:2531-
2547), KnowsName charting (:3128-3143), save/load of the rolled counts and
resolved deadlines. Planet `services` parsed (bare spaceport → all five,
Port.cpp:193-198; explicit lines → listed only, :79-100; uninhabited default
→ missions alone, Planet.cpp:353-360) — also stops the `port`-key warning on
the 20 custom-port planets. UI: the Job Board button + `j` gate on the
service (PlanetPanel.cpp:317), "Missions available here:" with CanAccept
dimming and deadline badges, `a` accept (MissionPanel.cpp:335-338); the map
draws the available/unavailable job pointers (interfaces.txt:90,92) with the
Reserve cap max(6, 12 − jobs). **Stretch deferred with the measurement**:
700/748 job blocks carry a `source` LocationFilter form and 523/748 a
`destination` one (a filter language Mission.ts does not parse — loading
today would drop the gates), plus unregistered derived toOffer conditions
(combat rating 192, month, day, event:, salary:, language:, landing access:,
cargo/passenger space, credits, outfit:, hyperjumps, reputation:) and 8 offer
actions with unmodeled require gates — so the lifecycle is wired over an
empty registry seam (ensureJobRegistry, Game.ts, the measurement in its
comment) and the canonical Coalition: Ringworld Workers 1 test asserts the
real block's shapes AND the two deferral warnings (drift-detector visible).
33 new tests (JobBoard.test.ts); intro pool warnings stand at 52; 635 total
green.

### #9 Shipyard license blocking — measured 2026-12-06

**Reference (v0.11.4).** A license is a name in PlayerInfo's set
(PlayerInfo.cpp:1157-1180). Grant paths: start scenarios' `set "license: X"`
and mission actions through the `license: ` condition prefix
(PlayerInfo.cpp:4067-4073 — positive → AddLicense, zero → RemoveLicense);
shipyard purchase pays the license and records it (ShipyardPanel.cpp:476-483);
outfit purchase likewise (OutfitterPanel.cpp:737-743). Ships carry licenses in
their attributes block (ships are Outfits, Outfit.cpp:385-396). LicenseCost
(ShopPanel.cpp:738-761): per unheld license, find the `"<name> License"`
outfit; **missing, zero-cost, or not in the landing planet's outfitter stock →
return -1** (purchase impossible, :756); otherwise the cost joins the price.
The shipyard's -1 refusal is verbatim at ShipyardPanel.cpp:342-344 ("Buying
this ship requires a special license. You will probably need to complete some
sort of mission to get one."); the tipping-point message at :361-366.

**The data (human, v0.11.4 pin).** 74 ship blocks; **12 require ≥1 license;
6 distinct licenses**: Navy (6 ships: Combat Drone, Dropship, Frigate,
Gunboat, Rainmaker, Surveillance Drone), Navy Auxiliary (Auxiliary), Navy
Cruiser (Cruiser), Navy Carrier (Carrier), Militia (Dreadnought, Skein),
City-Ship (Bactrian). 7 license outfits: Pilot's License costs 120000
(human/outfits.txt:558-564); the other six — Navy :566-571, Navy Auxiliary
:573-578, Navy Cruiser :580-585, Navy Carrier :587-592, Militia :594-599,
City-Ship :601-606 — carry **no cost line (zero)**. Grant paths in active
data: **Pilot's** — all five human starts grant it (starts.txt:33 default,
:108 deep, :146 paradise, :187 syndicate, :246 hai); **City-Ship** — "Deep:
Scientist Rescue 3A" on-complete (deep missions.txt:2421, 2468-2469) and 3B
on-offer (:2485, 2493-2494); **Militia** — "Defend Sabik" on-offer
(free worlds 0 prologue.txt:2369, 2379-2380) + invisible migration "FW
License Fix" (:2506-2515). **Navy, Navy Auxiliary, Navy Cruiser, Navy
Carrier: no grant path anywhere in active data** — only
_deprecated/deprecated outfits.txt:208,219. No human outfit requires a
license (Purchases.test.ts:104).

**Reference answer — can a default pilot buy a human ship?** Yes, but only
license-free ones. Default start (starts.txt:17-34): New Boston, 480000
credits + mortgage, holds {Pilot's} only. New Boston's shipyard is "Basic
Ships" (map planets.txt:3914) = Shuttle, Sparrow, Star Barge (sales.txt:
14-17), all license-free → LicenseCost 0 → buyable. The 9 license-gated
stocked ships are refused everywhere: Navy Basics (Ada, Geminus, Luna, Prime
— map planets.txt:51, 2081, 3286, 4726) and Navy Advanced (Geminus :2082)
refuse Rainmaker/Gunboat/Combat Drone/Surveillance Drone/Dropship/Frigate/
Cruiser/Carrier — **permanently**, since no data path grants those licenses;
Lionheart Advanced (Asgard, Midgard, Valhalla :380, 3593, 6215) refuses
Bactrian until the Deep campaign mission. Auxiliary/Dreadnought/Skein are in
no shipyard stock at all.

**Ours.** Gating is a faithful port: Licenses.ts:46-57 (= LicenseCost, sole
deviation the owned/stock early-out, documented Licenses.ts:43-45 — no
cargo/storage), refusal verbatim Licenses.ts:60-62; ShipyardScreen.ts:344-352,
495-517, 608, 646; ship license parsing Ship.ts:133-139 (variants inherit
base, :109-111); licenses held as `license: <root>` conditions
(PlayerInfo.ts:447-455, 433-438, 469-474). The default start's `set "license:
Pilot's"` **is applied** (Game.ts:173-175 → PlayerInfo.ts:133; verified
headless: default holds Pilot's, not Navy). But the loaded pool is
human/intro missions.txt only (MissionData.ts:47) with **zero `set "license:`
lines** — the granting missions are deep/FW campaign content, not loaded.
Licenses obtainable in our build: the start-granted Pilot's (no ship needs
it) and the F2 cheat menu (Cheats.ts:76-84, testing tool). e2e never touches
gating: first card is the Shuttle (new-pilot-flow.spec.ts:56-60), second buys
Star Barge (:138), quest-line.spec.ts:42. Purchases.test.ts 20/20 pass.

**Numbers** (scratch run over the real files, repo parsers):

| Measure | Value |
|---|---|
| Human ships / license-gated | 74 / **12** (6 licenses) |
| Gated ships in shipyard stock | **9 of 55** unique stocked models (88 entries / 23 shipyards: 79 license-free, 9 gated, **0 gated-but-buyable**) |
| License outfits | 7 — 1 buyable (Pilot's 120000, required by 0 ships), 6 zero-cost |
| Zero-cost licenses with an active grant path | **2 of 6** (City-Ship, Militia — campaign content, not loaded) |
| Zero-cost licenses with **no** grant path | **4** (Navy, Navy Auxiliary, Navy Cruiser, Navy Carrier) |
| Licenses held at our default start | 1 (Pilot's) — granted, not gating anything |
| Our refusals vs reference | identical: same 9 ships, same message |

**Verdict on the LIMITS claim** (old LIMITS.md:359-369): right on the
mechanics (zero-cost outfits, refused-unless-held, Pilot's the only buyable,
no human outfit requires one) and right that our gating matches the
reference — but **"mission-granted" was wrong for 4 of the 6**: Navy/Navy
Auxiliary/Navy Cruiser/Navy Carrier are granted by nothing in active v0.11.4
data, so those ships are refused at every shipyard for every pilot, forever
(the reference behaves identically — not a shortfall of ours). The real delta
is content coverage (gap #8), not gating. LIMITS.md reworded accordingly
(2026-12-06).

**Effort: S** — the gating code is already faithful; closing means the
rewording (done) . Making Bactrian/Dreadnought/Skein reachable would require
loading the deep/FW campaign missions — that is gap #8's content registry
(M-L), not this gap.

### #8 Mission and conversation coverage — measured 2026-12-06

**Reference (v0.11.4).** Whole-tree loading: UniverseObjects::Load recursively
lists every data/**/*.txt (Files::RecursiveList, UniverseObjects.cpp:50-60)
and dispatches each top-level node by key into global registries: `mission` →
missions (:497-502), `conversation` → conversations (:417-422); `overwrite`
clears a prior definition (:394-401); `disable mission` → NeverOffer()
(:116-127). Every mission and conversation in every file is resident for the
whole game. Offerability: a mission's location comes from its keys —
job/landing/boarding/assisting/shipyard/outfitter/job board/entering/
transition (Mission.cpp:240-264), default SPACEPORT (Mission.h:227). On every
landing CreateMissions (PlayerInfo.cpp:4839-4877, called :1827-1829) iterates
the whole registry, skips JOB missions without the JobBoard service
(:4846-4850), instantiates every CanOffer mission, then SortMissions (:120-160)
and MissionToOffer (:2554-2568) pick the first offerable+acceptable per panel
location; in-flight offers run from separate lists (:2572-2645).
CanOffer (Mission.cpp:999-1053): source planet/filter, to offer, to fail, the
": offered" repeat cap, action CanBeDone. Conversation resolution: a mission
action carries `conversation` inline (node with children) or by stock name,
resolved tree-wide (GameData::Conversations().Get, MissionAction.cpp:94-97);
an undefined stock name validates the action as "stock conversation"
(MissionAction.cpp:192-199) → the mission is invalid (Mission.cpp:714-734).
Mission-referenced conversations live inside the mission's own file (the 14
named intro conversations are defined in human/intro missions.txt itself);
only starts.txt (5) and _ui/flight checks.txt (5) hold conversations outside
mission files. Undefined-planet destinations fall back to the player's planet
(Mission.cpp:1571-1578).

**Ours.** Pool = one file (MissionData.ts:47 — human/intro missions.txt):
every top-level mission (:77-78), every named top-level conversation into a
name→node map (:79-83), the file's conditional substitutions (:84-98). No
whole-tree registry exists. Named refs parsed only under on offer/on complete
(Mission.ts:321-326, 335-341); a `conversation` under on decline/abort/fail
falls through GameAction into ConditionAssignments (GameAction.ts:114-115) —
no-op + warning. Runtime: offer resolves inline-or-named, **null — including
a dangling name — silently auto-accepts** (Game.ts:779-788); complete:
dangling → console.warn, skipped, payment/log still applied (Game.ts:968-976).
Today zero dangling: all 58 named refs in the intro file resolve against the
14 names defined in the same file. The 50 "incomplete assignment" warnings
are on-complete conversation nodes passing through GameAction — harmless
noise. Offer surface: MissionPool.ts:61-65 routes only spaceport/landing.

**Divergence found in the loaded pool:** Midgard Intro [1 Transport Alt]
destination "Norn" (intro missions.txt:1064) and [2 Transport Alt] source
"Norn" (:1106). Norn is a named moon with no planet spec (map systems.txt:
2112, Adhara). The reference resolves it to an undefined planet and falls the
destination back to the player's planet (Mission.cpp:1571-1578) — offered and
completable at the source. Ours offers it with an unlandable destination
(moons are scenery, System.ts:46-47, FlightScreen.ts:108-110) — a dead-end
mission the reference would never produce.

**Reachability.** UniverseData.ts:29-48 indexes all system nodes;
shrouded/hidden keys are deliberately skipped (System.ts:288-291); visit marks
seen with no rules (PlayerInfo.ts:186-190). Reference gates: hidden systems
invisible unless linked to a visited one (System.cpp:797-802), shrouded not
remembered out of view (:805-810; PlayerInfo.cpp:3051-3105). Beyond-patir's 9
systems are not indexed (LIMITS.md:462-463). Landing: every named top-level
planet with a loadable spec is landable here, no politics/accessibility gates
(LIMITS.md:131-134, 378-385); the reference gates via Planet::CanLand →
IsAccessible + politics (Planet.cpp:782-797). Moons: ours never landable, but
the reference binds every named object at any depth to a planet
(System.cpp:1190-1206) with no moon exclusion in CanLand — 156 specs ride
nested objects there and 0 here. (LIMITS.md's "the reference does not treat
them as landable either" was inaccurate for named nested objects — reworded
2026-12-06.)

**Numbers.**

| Measure | Reference data | Ours |
|---|---|---|
| Mission entries, whole tree | **2347** in 83 files (2347 unique names, 0 dups — the inventory's earlier 2342 was off by 5) | **53** (2.3% of all; 3.5% of the 1519 panel-offerable spaceport/landing/shipyard/outfitter — every endpoint type now parses, gates and routes since wave 3B; **0** of 748 job-location, **0** of 80 in-flight — the intro pool carries none; in-flight offers route on system entry, wave 3B) |
| By government dir | human 1126, coalition 248, wanderer 203, hai 167, remnant 151, successors 109, kahet 97, avgi 89, gegno 42, sheragi 33, korath 30, drak 13, incipias 11, quarg 8, rulei 7, root 5, pug 4, _deprecated 3, bunrodea 1 | — |
| Top files | human missions 189, human jobs 161, kahet 96, deep 87, coalition 87, wanderers start 81, pirate jobs 80, wanderers middle 79, remnant 1 intro 75, hai jobs 75, coalition jobs 74, hai 59, fw3 57, **intro 53**, fw2 52 | — |
| By location key | landing 981, job 748, spaceport 533, entering 46, transition 15, assisting 11, boarding 8, shipyard 4, outfitter 1 | spaceport 46, landing 4, shipyard 3 (guards routed — wave 3B) |
| Conversations | **54 named** stock defs (18 files: intro 14, flight checks 5, starts 5, deep 4, boarding 4, …) + **1701 inline** nodes + **126 nested named refs** (all resolve tree-wide) | 14 named + 45 inline = 59 defs; 58 named refs (22 offer + 36 complete), **0 dangling**; decline/abort/fail refs unparsed (none in intro file) |
| Parse warnings, intro pool | — | 69: 12 npc + 2 clearance + 1 mark + 1 on-enter unrecognized, 3 on-visit phrase, 50 incomplete-assignment |
| Starter-system offer surface | per starter planet: 1 explicit-source mission (the Intro [0] line) + attribute-filtered tail — Rutilicus/dirt belt 28, Aludra/deep 54, Alhena/paradise 30, Scheat/core 26 — plus government-wide jobs (gov+attr upper bound 160/186/162/50, of which jobs 90/112/102/32) | **1 per starter system** (the fixed quest line) |
| Systems | **685** in map systems.txt (151 quoted + 534 unquoted — the inventory's earlier "151" counted quoted only) + 9 beyond-patir; hidden **29**, shrouded **37** | all 685 indexed, no hidden/shrouded rules; beyond-patir absent |
| Planet specs | **613** = 454 top-level attached (all landable here) + 156 nested/moon-attached (0 landable here; reference landable) + 3 unattached | 454 landable; 159 unreachable (moons + unattached) |

**Effort: L** — the content ships in the submodule; closing this is porting
**mechanics, not content**: a whole-tree registry loader (UniverseObjects.cpp:
37-77, 364-530), a stock-conversation registry with inline/stock dispatch
(MissionAction.cpp:94-97), offer-surface routing (in-flight locations
PlayerInfo.cpp:2572-2645, job board :4846-4850, shipyard/outfitter panels
— landed 2026-12-06, wave 3B),
shrouded/hidden knowledge gating (System.cpp:797-810, PlayerInfo.cpp:
3051-3105) — and because almost every one of the 2347 missions rides on
completion machinery we lack, the gaps it depends on: npc blocks (#3),
waypoints/stopovers (#4), timers (#5), phrases (#7), commodities (#1),
clearance/licenses (#9). Loading the tree alone would yield 2347 unofferable,
uncompletable missions.

**Closed 2026-12-06 (the mechanics; the partials are listed precisely).**
The dependency warning stopped holding once #1-#7/#9 landed. New:
`src/data/MissionRegistry.ts` — the whole-tree loader (UniverseObjects.cpp:
37-77, 364-530): every data/**/*.txt mission file (the 86-file manifest),
`mission` nodes into the registry (2347), `conversation` nodes tree-wide (54
named stock defs across 18 files + the inline nodes), `overwrite` clears a
prior definition (:394-401), `disable mission` → NeverOffer (:116-127) —
zero parse warnings across the manifest. `src/game/LocationFilter.ts` — #6's
deferred filter language (government/attributes/not/near/neighbor/distance +
planet matching), which unlocks the 748 jobs and the starter-planet
attribute tails. `src/game/DialogSettings.ts` — the dialog/phrase settings
surface. The offer step rebuilt on the reference's two halves (follow-up
session): `buildOfferList` = CreateMissions' offer half (PlayerInfo.cpp:
4839-4876 — canOfferAt incl. the `random` gates + instantiateLocation ONCE
per candidate per landing, then sort), `pickMissionOffer` = MissionToOffer
(:2554-2568 — scans the fixed list, canAccept per pick); Game.ts carries the
offerCache at the visit boundary (built at the landing, lazily for the start
flow) with liftFromOfferCache mirroring MissionCallback's splice (:2803-
2839) — this closed the per-step re-roll fidelity bug (a `random < 10`
mission was ~10% per STEP; the reference rolls once per landing — the e2e
caught it via Exotic Life: New Greenland). The fail grammar (fail
"<mission>" + bare fail — GameAction.cpp:238-239, 482-490, 503-504) with
applyFails; the ships-empty offer gate (:2556-2557, :2720-2721 — the start
flow rides it); the planet-panel step loop (silent auto-accept → next offer,
PlanetPanel.cpp:96, :190-198 — Archon/Resetter ride the silent self-fail
path, measured tree-wide: 126 silent + 162 no-action offers, 116 self-fails);
the invalidity validation (undefined stock conversation → invalid mission,
MissionAction.cpp:192-199 → Mission.cpp:714-734 — replacing the silent
auto-accept on dangling refs); 11 derived-condition providers (date/Zeller/
days-since-epoch over the scenario's 16 11 3013, credits, salary:, fleet
space, outfit holdings, ship attribute, landing access:, visited sets,
hyperjumps, entry/previous records, name readers); the knowledge gating
(Visit's hidden-neighbor rule :3149-3156, HasSeen's shrouded rules
:3051-3096 incl. the mission-chart half, CanView :3101-3106, KnowsName
:3128-3143 — MapScreen's existing hasSeen/knowsName consumption now rides
faithful rules). The Coalition: Ringworld Workers 1 oracle now offers
end-to-end (#6's deferral warnings resolved). Documented partials (cited in
code): view-range reduced to direct links; entry jump-vs-
hyperdrive; the event:/language: condition write sides (the
combat-rating write closed 2026-12-06 — wave 2; the in-flight locations +
shipyard/outfitter offer surfaces closed 2026-12-06 — wave 3B; the
reputation: write side closed 2026-12-06 — wave 4B);
visit-dialog text only; failMission applies at once vs the reference's
deferred "when safe" removal (same end state); action conditions apply
before the fails. 70+ tests across the registry/filters/conditions/knowledge/
fail/offer-cache surface; the drift detectors rebuilt around the new
registries (the manifest loads warning-free); 765 total green; the e2e walk
made deterministic (player.rand pin-window + the Pookie decline at Hestia)
and 3× reliable.

### #10 Flight physics numerics — measured 2026-12-06

**Method.** Headless A/B in a scratch Vitest file (deleted). Ours =
makeShipPhysics/stepFlight fed by the production path (parseData→parseShip→
resolveInstalledOutfits→physicsInputs) on real human data files. Reference =
line-by-line transcription of Ship::DoMovement in the same script, run as two
variants: **exact** (formulas, continuous facing — isolates formula drift)
and **quantized** (the reference as compiled: int32 Angle). Identical input
sequences through both. Ships: Shuttle (mass 192 = 80 base + 112 outfits,
drag 1.8, thrust 24.075, turn 552; accel 0.12539 u/step², turnRate 2.875
°/step), Blackbird (734, 6.2, 69.9, 1699.5), Hauler (822.8, 9.8, 38.85,
1699.5, reverse 21.75).

**Reference formulas** (Ship::DoMovement, Ship.cpp:5538-5643, then position +=
velocity :2124, in order): (1) Turn (Ship.cpp:5551-5571): Turn(cmd ×
TurnRate() × slowMultiplier=1 :5544); TurnRate = turn/InertialMass × turnMult
(:3741-3744); `angle += Angle(delta)` rounds the delta to whole steps:
`llround(delta × 65536/360) & 0xFFFF` (Angle.cpp:33-35, 79-86, 107-112;
Body.cpp:166-168). (2) Thrust (:5573-5594): thrustCommand = FORWARD − BACK
(:5573); acceleration += angle.Unit() × cmd × (Acceleration |
ReverseAcceleration) (:5591); Acceleration = thrust/InertialMass × accelMult
(:3763-3767), ReverseAcceleration (:3798-3801), InertialMass = Mass/inertia-
Reduction (:3734-3737); angle.Unit() is the lookup at the **quantized** angle
(Angle.cpp:38-54, 156-159). Afterburner (:5595-5609) never engages (thrust >
0). (3) Drag, only while accelerating (:5611-5642): dragAcc = acc − v ×
dragForce × accelMult (:5615); dragForce = min(drag/dragReduction, mass)/mass,
clamped ≤ 1 (:3679-3684); scaled by 0.5 × (acc̈.Unit() · dragAcc.Unit() + 1)
(:5621); STOP fudge (:5626-5638); v += dragAcc (:5639). Coasting: no drag.
**No velocity clamp anywhere** (MaxVelocity :3786-3794 is AI-only).

**Ours.** Derivation chain makeShipPhysics (FlightSim.ts:121-159): mass :125,
dragForce :126-130, acceleration :134, reverseAcceleration :136, turnRate
:138; inputs from physicsInputs (ShipInfo.ts:51-68) mirroring
ShipAttributeCache.cpp:172, 194, 216, 308-312. stepFlight (FlightSim.ts:
198-263): turn-first :200-203, thrust/reverse :209-221, drag + 0.5(1+dot)
fudge :223-257, STOP :245-252, position :259-261. Facing is a **continuous
double** with exact sin/cos (:205-207).

**Measured deltas** (ours vs reference; identical inputs). Derivation
identity: **Δ = 0 bit-for-bit** on mass/dragForce/accel/turnRate for all
three ships, and under perturbed multipliers (accel ×1.25, turn ×0.8, inertia
÷1.5, drag ÷0.9). Per-phase worst |Δv| (u/step) / |Δfacing| (deg), fraction
of steps over 1% tolerance:

| Phase (300 steps unless noted) | exact variant | quantized variant (Shuttle) |
|---|---|---|
| i — rest → full thrust, 600 | **0 / 0** (bit-identical) | **0 / 0** |
| ii — full turn, thrust on | 1.1e-15 / 0 | **0.0264 / 0.623°**; fracV 12%, fracF 95.7%; Δpos 0.56 u |
| ii — full turn, thrust off | 0 / 0 | 0 / **0.623°**; fracF 95.7% |
| iii — coast | 0 / 0 | 0 / 0 |
| iv — thrust opposite velocity (brake) | 0 / 0 | 0 / 0 |
| v — turn 0.5, thrust off | 0 / 0 | 0 / **0.513°**; fracF 97.3% |
| v — turn 0.5 + thrust | 2.0e-15 / 0 | **0.0393 / 0.513°**; fracV 9.7%, fracF 97.3%; Δpos 1.74 u |

Second/third data points — Blackbird: quantized worst 0.0323 u/step,
**0.816°** (fracF 97.3%), Δpos 1.93 u; Hauler (incl. reverse-brake, all 0):
worst 4.9e-4 u/step, 0.0235° (fracF 12.3%). Exact-variant worst across
everything: 3.3e-13 u/step, 8.8e-12°.

**Divergence causes.** (1) **Angle int32 quantization — the only measured
divergence.** Reference facing is int32 ∈ [0, 65536) (Angle.h:74-78); each
turn delta rounds to whole steps by llround (Angle.cpp:79-86) and unit
vectors read from the stepped angle (Angle.cpp:156-159; Ship.cpp:5591). Ours:
continuous double + exact sin/cos. Per-step facing bias =
|turnRate·182.044 − llround(turnRate·182.044)|/182.044 °/step, accumulating
**linearly**: Shuttle full turn +0.378 step/step → 0.62°/300 steps; half turn
+0.3125 → 0.51°; Blackbird full +0.493 → 0.82°; Hauler −0.014 → 0.02°.
Velocity effect second-order (rotated thrust direction): ≤ 0.04 u/step ≈ 0.3%
of top speed; position ≤ 1.93 u over 300 steps. Inert in non-turning phases.
(2) ulp noise, not formula: Math.hypot (FlightSim.ts:228, 233) vs
Point::Length = sqrt(x²+y²) (Point.cpp:298-311); with the reference switched
to hypot, exact residuals collapse 3.3e-13 → 1.7e-15 u/step, facing → 0.
(3) Reading-only structural notes: FORWARD+BACK together — reference cancels
(Ship.cpp:5573), ours prefers forward (FlightSim.ts:211-214); afterburner
(Ship.cpp:5595-5609) and energy gating/drift-stop (:5547-5548, 5557-5560,
5577-5580) unmodeled (FlightSim.ts:33-37) — inert at full energy with thrust
> 0; STOP fudge transcription matches (:245-252 ↔ :5626-5638).

**Effort: S** — represent facing as the reference's int32 angle steps:
llround each turn delta (Angle.cpp:79-86), facing ∈ [0, 65536), unit vectors
from the stepped angle — localized to stepFlight plus the facing readers in
flyTo/stopCommand/turnToward/isReadyToJump; no data or architecture change,
~1-2 h including FlightSim.test.ts expectation updates. Given the measured
impact (≤ 0.8° facing and ≤ 0.3% speed over a 5-second sustained turn),
closing is optional polish, not a correctness fix.

**Closed 2026-12-06.** FlightSim now represents facing as the reference's
int32 angle steps: llround'd turn deltas (halves away from zero, unlike JS
Math.round), a 65536-entry unit table matching InitUnitCache's exact formula,
sqrt-of-squares lengths (Point::Length), FORWARD−BACK cancellation
(Ship.cpp:5573), isReadyToJump's exact integer comparison (Ship.cpp:
3130-3137); every facing reader converts at the degree boundary. The A/B was
re-run: **zero mismatches, bit-identical Δv/Δpos across all 12 ship×phase
combinations** — the measured divergence is gone. 7 quantization tests added;
one pre-existing expectation adjusted (turnRate now reads in steps: 523 =
llround(2.875 × 65536/360)). Three pre-existing deviations surfaced during
the port and deliberately left (outside this gap's measurement):
prepareForHyperspace aims at the jump direction rather than the reference's
ring point (AI.cpp:2762 — already AUDIT #10); stoppingPoint uses the
accelMult-scaled reverse acceleration where the reference uses bare
reverseThrust/InertialMass (AI.cpp:3723); turnToward returns 0 for a zero
vector where the reference's sign algebra yields −1.

## Run protocol

One subagent per entry, at most two in flight, spawned as slots free.
Subagents measure only: they never edit repo files, never commit, and remove
any scratch files before finishing. Each returns a short report — reference
semantics with citations, our state with citations, the numbers, and an
S/M/L effort to close. The *Measured* column above is filled from those
reports; this file is committed only when the owner says so.

**Run status: measurement complete, 2026-12-06** — all ten entries measured,
reports below the table. **Closure run started 2026-12-06** (owner: "all of
em, 2 at a time if they don't clash or 1 by 1"): **all ten closed** — #10,
#2, #5, #7, #3, #4, #6, #1 and #8 (see their reports); the closure run is
complete, deployed 2026-12-06. Two LIMITS.md claims were corrected en route: #9's
"mission-granted" license wording (four licenses have no grant path in
active data) and #8's moon-landability claim (named nested objects are
landable in the reference). #8 also surfaced a live-pool defect: missions
whose destination is a nested moon dead-end here — the sweep found **two**,
Norn (a moon of Muspel in Adhara) and Ingot (a moon of an unnamed gas
planet in Tania Australis, dead-ending 8 missions across the whole
Freighter/Interceptor [2]-onward stretch). Both are defined in the
reference, where moons are landable; this build treats nested moons as
scenery. **Fixed 2026-12-06**: the offer step applies the reference's
Instantiate fallback (Mission.cpp:1570-1578) keyed on this build's
landability — `Mission.resolveDestinationFallback`, ten tests in
`MissionDestination.test.ts`.

## Testability audit — 2026-12-06

The owner's directive after the closure run: every remainder that is not
dynamic gameplay a human must audit — i.e. everything objectively verifiable
— gets tested; refactor the code where needed to make that possible. The
audit classified every documented remainder into four buckets: **close**
(closable fidelity gap → closed + tested), **pin** (implemented reduction →
regression test locking the behavior, reference citation in the test),
**report** (unimplemented parity → cost + testability, below), **human-audit**
(dynamic gameplay — no test can capture it beyond the mechanics).

**Closed (all tested, round-trip or headless):**
- The three save-schema gaps the closures flagged "not faked": NPC runtime
  state (scars, spawn latches, destroy — NPC.cpp:268-338), waypoint/
  stopover/mark progress + the performed on-enter/on-land markers
  (Mission.cpp:559-597), tracked-system recalculation on load
  (PlayerInfo.cpp:542-550). `MissionSaveState.test.ts`, 7 tests (`8fe7b5a`).
- On-visit action execution: the reference runs Do(VISIT)'s GameAction half
  at every destination visit (PlayerInfo.cpp:4930-4932 — CanBeDone-gated,
  no conditions written); ours showed text only. Plus the anti-spam
  aggregation (:4939-4954) and the freshlyLoaded guard (:4930, spent on the
  resume path since this build opens the saved scene directly instead of
  landing — the documented divergence, noted at the field). 6 tests
  (`334c733`).
- Timer-action conversation/dialog display: a fired timer carries its
  content (TimerFire) to an in-flight DOM overlay over the flight view —
  the engine keeps simulating underneath, only the timer step pauses while
  the panel is open (MainPanel.cpp:120, :129-130); headless resolution via
  the extracted `MissionText.renderMissionText` + `resolveTimerFireDisplay`.
  Sad Archie parses warning-free; Mereti's `<planet>` fills at display.
  4 tests (`334c733`).

**Pinned (implemented reductions — the prose claims are now executable;
`ReductionPins.test.ts`, 6 tests, `334c733`):** failMission-at-once vs the
reference's deferred removal (PlayerInfo.cpp:2878-2887); action-conditions-
before-fails (GameAction.cpp:522 vs :481-504); the circular pickup bound,
flotsam-at-rest and same-frame destruction (Harvest.ts:34-48); view-range-
as-direct-links + the 'hyperdrive' entry record (PlayerInfo.cpp:3088-3092,
Engine.cpp:1835-1837); escort re-place vs the jump-gated routing
(AI.cpp:126-143, :2277-2298). Three structural affordances
(isEscort/spawnsInSystem, recordWarpEntry, flotsamPickupRadius) make the
app-layer reductions headless-testable.

**Reported — unimplemented parity (deterministic once built; each is a
scope decision, not a verification gap):** bay propagation. The chassis-depreciation
record and the negative stock state were RE-MEASURED 2026-12-06 and stay
absent by decision (no observable reader in this build — documented in
code, no dead code). CLOSED since the audit: traffic harvesting + the
harvested-record + the combat-rating write (wave 2); NPC fleet
instantiation + on-trigger NPCActions (wave 3A); in-flight offer locations
+ shipyard/outfitter offer surfaces (wave 3B); personality catalog +
live-outfit recompute + the reputation: write side (wave 4).

**Parity-completion run (owner: "implement the unimplemented parity,
please") — wave status, 2026-12-06:** wave 1 CLOSED — whole-tree phrase
loading (44 files, 868 entries, 642 names — the audit's 657 was a raw-line
artifact: 15 comment/weight variants; zero dangling references tree-wide;
the subset pins retired) and data-driven hails (the government's four
pools, Government.cpp:705-717; Ship::GetHail's ship layer; the H-key order
HailPanel.cpp:56-140; CanSendHail gates; the canned responses verbatim;
bribe/assistance/tribute/disabled-pools-in-combat documented absent) and
fleet cargo (per-ship holds, accept placement, the takeoff distribution +
abort messages PlayerInfo.cpp:2001-2100, the Ship::Mass() cargo term, the
extended move flows, ship-hold save/load; commodities/spare outfits stay
fleet-level — the overflow's sell/store branches inert, cited). Wave 2
CLOSED 2026-12-06 — the traffic-combat disable state (the minimumHull
boundary Ship.cpp:4660-4677, drift/cannot-act, finish-off; the NPC disable
objectives and the hostile-disabled hail pool go live), the combat-rating
write (PlayerInfo.cpp:2891-2901, capped) and traffic harvesting (the
DoHarvesting loop — partial by design: the hold-end loop, no sell flow);
26 tests, the never-disabled key + minableDamage default documented as
divergences needing out-of-scope files. The owner then tested the build and
reported five flight-control defects + a turret-firing request — the
defect package (takeoff grace + the click-again speed gate; smart
deceleration on the reverse key per AI::Stop with the reverse thrusters
preferred when faster; mouse-hold turn-only + tap-vs-hold + two-finger
thrust + asteroid clicks + double-click-to-land; thruster flames per
DrawFlareSprites; turret swivel per AI.cpp AimTurrets) is inserted before
wave 3. The package CLOSED 2026-12-06 — all five defects fixed against the
reference plus the turret swivel in full (the aim/fire core landed with no
partial; the reductions are the unparsed ship-file hardpoint arcs — none
served — no opportunistic sweep, one aim target per ship), 14 tests,
the flight + mobile e2e specs re-pointed to the new gestures. Wave 3
CLOSED 2026-12-06 — 3A: NPC fleet instantiation (the NPC.cpp:663-696
conversion at first placement with the timing deviation documented, the
Fleet.cpp Place chain, given names, the home-system rule, the
post-conversion `<npc>` fill; reach: 412 of 2347 missions carry npc fleets)
+ on-trigger NPCActions (the NPC::DoActions dispatch — the seven rules, the
one-shot latch persisted through firedActions; reach: 66 missions;
ENCOUNTER dormant — nothing posts the bit, no proximity model). 3B: the ten
endpoint locations parse + gate faithfully (Mission.cpp:240-264/:1001-1021),
in-flight entering/transition offers route on system entry (the
CreateEnteringMissions/CreateTransitionMissions chain + the blocked-in-flight
scan asymmetry), the shipyard/outfitter panels run the offer step (the
5-mission gap closes — the panel-offerable 1519 all routable; the JOB_BOARD
surface stays unwired, zero data reach). 45 tests. A pre-existing
date-aliasing bug was found and reported (PlayerInfo.new binds the scenario
Date by reference — days-since-start reads 0 forever, gating the shipyard
guards' real app reach) — FIXED in wave 4B (the value copy per
PlayerInfo.cpp:271 + the flagship gate on the placement advance per
Engine.cpp:1472-1478). Wave 4 CLOSED 2026-12-06 — 4A: the personality
catalog (Personality.cpp/h ported whole — 39 traits, the composite/lookup
rules, the real-data shapes; reach: 1466 blocks — 239 fleet defs, 1211
npc, 16 person) + the AI behaviors it drives (FindTarget's modifier
branches, the nemesis/merciful/disables/plunders rules, ShouldFlee + the
flee action with the exits, the stay/linger/mining gates, the launch
traits, the disabled-target fire gate; the feel half is the owner's
human-audit; the NPC.ts block-form personality gap — reported, queued —
closed the same day in the follow-up package, definitive counts 40 of
1211 block-form) ‖ 4B: the date-aliasing fix + the
live-outfit recompute (the live aggregate at every read, the hold resize
riding all five outfit-change flows; 10 of the Shuttle catalog's 17
attribute keys move with outfits, 61/74 human ships get their drive only
from a default outfit) + the reputation: write side (the politics model
injected, the truncating provider, the assign grammar routed, the
mission/conversation write sites pinned on real data; event:/language:
stay blocked). 65 tests. Blocked by absent mechanics,
documented not faked: `event:` writes (campaign events, Milestone 4),
`language:` writes (no language model), boarding offers (no ship-boarding),
bay propagation (no fighters/bays in the flight view).
Follow-up package CLOSED 2026-12-06 (the wave-4 agents' reported findings:
the jump reads ride the model-default aggregate — false for every human
NPC model before; one shared memoized politics so mission reputation writes
reach the traffic side; the reputation save round-trip per the reference's
"reputation with" block; the NPC.ts block-form personalities parse; 8
tests).
UI/feel wave CLOSED 2026-12-06 (the owner's tested-build feedback batch: a
cleaner game HUD; the star-chart mini-map (MiniMap.cpp) and ship radar
(Radar.cpp — the reference does have a radar; the owner asked for "both")
ported faithfully; thruster flames at the parsed engine points (Ship.cpp:
547-586 — all 500 hulls declare engines, the "Scout has none" premise was
wrong); planet labels at font 18/14 + ring/leader/fade (PlanetLabel.cpp);
DrawPointer triangle map markers (MapPanel.cpp:204-211); plus the
owner-requested additions beyond parity — the fleet-cargo screen, the
mission-completion toast, and mission destination lines with a view-on-map
jump). 53 tests.
Flight-feel wave CLOSED 2026-12-07 (the owner's tested-build feedback
batch — four feel reports, each traced to a reference deviation and fixed
at the source: AI ships drawn BEHIND planets — the draw order now rides the
reference's (stellar objects, then asteroids, flotsam, every ship, flagship
on top, Engine.cpp:1680-1726); AI ships that "warp away at high speeds" —
the departure is now the reference's PrepareForHyperspace + JUMP +
DoHyperspaceLogic entry (ring approach, slow to the jump speed, face the
linked system, the 100-frame acceleration away) instead of cruising past a
3000-unit soft boundary at full speed, and the jump-out cue posts where the
entry begins (Engine.cpp:1962-1978); en route, PrepareForHyperspace's ring
approach now leaves radially from the ship's own position (AI.cpp:2759 —
the player's jump autopilot carried the same deviation), and a Scram-Drive
hull (no jump speed stated) is no longer locked out of jumping by the
jumpSpeed <= 0 guard; "the entire game moves a bit quicker than it should"
— fleet takeoffs no longer burst off the planet surface at a fraction of
max speed (the reference's 1 unit/step random heading inside the disc +
the DoLandingLogic ramp, Fleet.cpp:355-362, Ship.cpp:5466-5472), and the
planets/moons stand static in flight as the reference's date-gated SetDate
does — the build had been orbiting them at a slow day-rate; "firing sounds
dont feel like they quite match" — positional audio (the reference's
500-units-per-OpenAL-unit inverse-distance gain and pan, Audio.cpp:55-62/
:465-475), every human weapon sound with a file in the tree mapped (the
unmapped ones had been firing silently), and "hyperdrive in"/"out" for
traffic warp events). 11 tests; the two arrival-rate pins moved with the
departure rework (the shared RNG stream shifts with the ships' step
timing — the rate sanity is the bounds, not the exact counts).

**Human-audit dynamic gameplay (no test can capture it beyond the
mechanics):** escort-following and timid-AI feel; formation choreography
(the positioner math would be testable; the dance is not); conversation
pacing; flight feel; flotsam drift and mining visuals; the quantity-stepper
UX choice (option buttons vs held modifiers); hail text content.

State at the audit's end: 788 unit tests, 17/17 e2e, typecheck clean,
deployed.Radar-feel wave CLOSED 2026-12-07 (the owner's second feedback batch on the
same build: contacts hard to see on the radar — the reference's ring-shader
contact disc (RingShader.cpp's dot form + ring.frag's alpha ramp: opaque core
at size−1, feather halo out to size) replaces the hard-edged circle at half
the radius; before a ship appears you hear the alert that it is targeting you
— the hostile-appearance siren is ported (Engine.cpp:2867-2900: one alarm per
appearance wave behind a 300-frame latch, the red-alert tag blinking on the
20-frame parity, interfaces.txt:1273-1275); and the owner-designed warp-in
ping, beyond parity (the reference's radar is silent): a blip born on the rim
at the bearing the contact arrives from, fuzzed while it tweens (ease-out) to
the contact's plot at its actual location, then faded, with a synthesized ping
chirp at the listener. The warp-sound taper the batch also asked for was
verified as already shipped in the flight-feel wave: hyperdrive in/out plays
at the ship's position on the reference's inverse-distance curve — 45% at
1000 units, 22% at 2000 — no extra rolloff added. 6 tests.)
