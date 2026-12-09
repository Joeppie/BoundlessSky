# SPEC-0021 — Carried fighters ride in bays instead of warping in as independents (issue #23)

Status: accepted — the round-2 re-review's clean approve (formal review
2026-12-09T18:32:28Z) and the owner's merge decision (2026-12-09) flip it per
the template
Pin: agentic-stack@14240c0 (docs/STACK.md's recorded pin; specs/TEMPLATE.md
verified identical to the stack's templates/spec.md at that pin, 2026-12-09).

Parity rows: docs/PARITY.md "In-system fleets + independent ships" — the row
currently records this deviation ("carried fighters warp in as independents
instead of riding in bays, issue #23"); this spec closes it. The register
update itself is deferred: docs/PARITY.md and docs/LIMITS.md are held by the
in-flight PRs #53/#54 (dispatch rule, 2026-12-09), so this spec file is the
record until the registers free (see Deviations).

Reference: `source/Fleet.cpp` — `Fleet::Enter` runs `PlaceFighter` on every
instantiated hull (:296-298, "Carry all ships that can be carried, as they
don't need to be positioned"), the placement loop skips parented ships
(`if(ship->GetParent()) continue;`, :351), and `Fleet::Place` (the seeding
and raiding-party path, `carried` defaulting true, Fleet.h:65-68) carries at
:404-405. `Fleet::PlaceFighter` (:543-553): a hull that `CanBeCarried` tries
every placed ship as parent — the whole list in order, hulls listed later
included — and the first `Ship::Carry` that takes it wins. `Ship::Carry`
(`source/Ship.cpp`:3924-3944): the fighter's category must match an empty
bay's (`bay.category == category && !bay.ship`), then `ship->SetSystem(nullptr)`
(:3933) — a carried hull is not in-system. `CanBeCarried` is the "bay type"
category test (`source/categories.txt`:34-37: Drone, Fighter, Unclassified
Minor; Ship.cpp:1166). The bay declarations parse at Ship.cpp:675-700
(`fighter <x> <y>` / `drone <x> <y>` shorthand with the Size() >= 3 gate,
`bay "<category>" <x> <y>` with Size() >= 4; the hasBays latch clears the
list at the first declaration, :690-694), invalid categories are removed at
FinishLoading (:1147-1160), and a variant that declares no bays inherits its
base's (:949-950). The fleet-level drive guard reads the whole variant list
before any carry (:216-233 — "Assume that if the others don't have that jump
method, they are being carried as fighters"); a carry that fails places the
fighter as an ordinary ship, and the reference's hover path then has a
drive-less one fly over the star and keep flying (AI.cpp:2157-2163 —
SPEC-0011). NPC fleets are the exception: NPC.cpp:676 passes `carried =
false`, so npc-fleet fighters are placed as ordinary ships. Data: the five
Menkalinan fleet events (`data/map systems.txt`:22292-22296) and the census
hulls' bay declarations (`data/human/ships.txt` — Mule :2998 1×Fighter,
Auxiliary :251-257 4×Fighter, Auxiliary (Cargo) :271+ 4×Fighter, Auxiliary
(Transport) :293+ 4×Fighter, Cruiser :1359-1365 4×Drone, Carrier :947-974
8×Fighter + 6×Drone; `data/human/variants.txt`:2710 — Mule (Heavy) declares
none and inherits Mule's; the carriable hulls — Dagger :1436, Dropship
:1552, Lance :2545, Combat Drone :1133 — are Fighter/Drone category with no
drive).

## Requirements

- REQ-0021.1 WHEN a ship node declares a bay line — `fighter <x> <y>` or
  `drone <x> <y>` (the backwards-compatible shorthand, three tokens;
  Ship.cpp:675-676) or `bay "<category>" <x> <y>` (four tokens) — THE SYSTEM
  SHALL record a bay of that category on the parsed model (Ship.cpp:675-700),
  the first declaration replacing any earlier set (the hasBays latch,
  Ship.cpp:690-694), and SHALL drop a bay whose category is not a "bay type"
  (categories.txt:34-37) with a warning (Ship.cpp:1147-1160). WHEN a variant
  node declares no bays THE SYSTEM SHALL inherit its base's (Ship.cpp:949-950).
- REQ-0021.2 WHEN a traffic spawn path spawns one fleet intent — the
  system-entry seeding, a raiding party, or an arrival (Fleet::Place /
  Fleet::Enter semantics) — THE SYSTEM SHALL, before instantiating, resolve
  carries over the variant's expanded hull list (each hull × its count, in
  list order — the reference's Instantiate list, Fleet.cpp:505-540): a
  carriable hull (its category a "bay type", Ship.cpp:1166) that finds an
  open bay of its category on a placed parent SHALL ride in that bay (Ship::
  Carry, Ship.cpp:3924-3944) and SHALL NOT be spawned as an in-system ship
  (the placement skip, Fleet.cpp:351, :404-405). Parents are scanned in list
  order and a hull listed later is a valid parent (Fleet.cpp:546-550); bay
  occupancy carries over as the list is walked.
- REQ-0021.3 WHEN a carriable hull finds no open matching bay THE SYSTEM
  SHALL spawn it as an ordinary independent ship (PlaceFighter's false,
  Fleet.cpp:543-553, places it like any hull); a drive-less one keeps the
  star hover's fly-on behaviour (SPEC-0011, AI.cpp:2157-2163).
- REQ-0021.4 WHEN an npc block's fleet lines are converted THE SYSTEM SHALL
  place every fighter as an ordinary ship — no carry resolution on that path
  (NPC.cpp:676 passes carried = false; the note at src/game/Fleets.ts:218-219
  already records it).
- REQ-0021.5 THE SYSTEM SHALL carry every carriable hull instance in every
  variant of the five fleets Menkalinan serves (Small Northern Merchants,
  Large Northern Merchants, Small Republic, Large Republic, Republic
  Logistics — map systems.txt:22292-22296): with the served content no
  drive-less hull warps into the system as an independent from these fleets
  (issue #23's census: Dagger → Mule / Mule (Heavy)'s Fighter bay; Dropship →
  Auxiliary's four Fighter bays; Lance → Auxiliary's / Carrier's Fighter
  bays; Combat Drone → Cruiser's / Carrier's Drone bays).

## Scenarios

- Scenario: Republic Logistics variant 19 (REQ-0021.2; test
  src/game/Traffic.test.ts)
  GIVEN the real human catalog (ships.txt + variants.txt) and the real
  "Republic Logistics" definition (fleets.txt:1400-1445),
  WHEN its weight-19 hull list (Auxiliary, Dropship 2, Lance 2, Cruiser,
  Combat Drone 4, Frigate, Gunboat 2) is spawned,
  THEN Auxiliary carries the two Dropships and the two Lances (its four
  Fighter bays), Cruiser carries the four Combat Drones (its four Drone
  bays), and exactly five ships spawn: Auxiliary, Cruiser, Frigate, Gunboat
  ×2.

- Scenario: bay capacity overflow (REQ-0021.3; test src/game/Traffic.test.ts)
  GIVEN a variant listing a Carrier (8 Fighter bays) and 9 Lances,
  WHEN the hull list is resolved,
  THEN 8 Lances ride in the Carrier's bays and the 9th spawns as an
  independent.

- Scenario: no parent to carry (REQ-0021.3; test src/game/Traffic.test.ts)
  GIVEN a hull list holding a Dagger and no bay-holding parent,
  WHEN the hull list is resolved,
  THEN the Dagger spawns as an ordinary ship — the reference's fallback —
  and, drive-less, keeps the star hover's fly-on behaviour (SPEC-0011).

- Scenario: the Menkalinan census (REQ-0021.5; test src/game/Traffic.test.ts)
  GIVEN the five Menkalinan fleet definitions and the real human catalog,
  WHEN every variant's hull list is resolved,
  THEN every carriable instance is carried — no drive-less independent —
  and the four census hulls state no hyperdrive/jump drive on the
  default-outfit aggregate.

- Scenario: bay parsing pins (REQ-0021.1; test src/game/Ship.test.ts)
  GIVEN the real ships.txt and variants.txt,
  WHEN the models parse,
  THEN Mule states 1×Fighter, Auxiliary 4×Fighter, Auxiliary (Cargo)
  4×Fighter, Auxiliary (Transport) 4×Fighter, Mule (Heavy) inherits 1×Fighter
  from Mule, Cruiser 4×Drone, Carrier 8×Fighter + 6×Drone.

- Scenario: an npc fleet's fighters stay ordinary (REQ-0021.4; test
  src/game/Fleets.test.ts)
  GIVEN an npc block whose fleet line names a fleet listing fighters,
  WHEN the conversion resolves the hulls,
  THEN every fighter is returned as an ordinary hull — the conversion has no
  carry resolution (NPC.cpp:676).

- Scenario: the arrival spawn end to end (REQ-0021.2; test
  src/game/Traffic.test.ts)
  GIVEN a traffic tick whose events fire "Republic Logistics",
  WHEN stepTraffic spawns the intent,
  THEN no Dropship, Lance or Combat Drone ship exists in the ships list.

## Tasks

- [x] Parse bay declarations and variant inheritance in src/game/Ship.ts;
  home the "bay type" set with the parse as BAY_CATEGORIES (REQ-0021.1)
- [x] Carry resolution over an intent's hull list, wired into the three
  traffic spawn paths (seeding, raid, arrival) in src/game/Traffic.ts
  (REQ-0021.2, REQ-0021.3)
- [x] Keep the npc conversion path carry-free (REQ-0021.4)
- [x] Unit + census tests (REQ-0021.1-.5)

## Tests

- src/game/Ship.test.ts — bay parsing, the latch, invalid-category removal,
  variant inheritance (REQ-0021.1)
- src/game/Traffic.test.ts — resolveCarriedHulls on synthetic lists (carry,
  overflow, no-parent), the real-catalog spawn (Republic Logistics variant
  19), the Menkalinan census, and the stepTraffic arrival and raid-party
  end to end (REQ-0021.2, REQ-0021.3, REQ-0021.5)
- src/game/Fleets.test.ts — the npc conversion's fighters as ordinary hulls
  (REQ-0021.4)

## Deviations

- The bay/launch model stays out, per issue #23's scope ruling: a carried
  fighter rides for the fleet's whole in-system life — no bays UI, no
  launching, no landing back — and Ship::Carry's side effects (cargo
  transfer, fuel return, ammo restock, Ship.cpp:3938-3960) have no model. A
  carried hull simply does not exist in-system while it rides, which is the
  reference's own state (SetSystem(nullptr), Ship.cpp:3933) and what the
  issue mandates.
- The raiding-party path gets the same carry resolution as seeding: the
  reference spawns raids through Fleet::Place with `carried` defaulting true
  (Engine.cpp:1582-1595, Fleet.h:65-68). The issue's fix sketch names "the
  arrival rolls and the seeding rolls" — the two paths the Menkalinan crowd
  exposed; the raid path is the same Place call and carries in the reference,
  so it carries here.
- The fleet-level drive guard is unchanged: canJump reads the whole variant
  list including the hulls that will ride (Fleet.cpp:216-233 reads
  variantShips before any carry; the content convention at :216-219 is the
  reference's own assumption).
- `remove "bays"` is not parsed: the reference's inheritance breaker
  (Ship.cpp:884-889, :949) — no variant in the served data states it
  (measured 2026-12-09 across the data tree); a variant stating it would
  inherit its base's bays where the reference would not.
- Ship::Carry's IsDisabled gate (Ship.cpp:3927) has no model: nothing is
  disabled at spawn time — Fleet::Place disables derelicts after the carry
  pass (Fleet.cpp:404-413) and Fleet::Enter refuses derelict fleets
  (Fleet.cpp:193).
- Self-carry is mirrored but unreachable: the reference's parent scan
  includes the fighter itself (Carry has no self-guard, Ship.cpp:3924-3944);
  no carriable hull in the served data declares a bay (measured 2026-12-09
  across the data tree), so the arm never fires in play.
- The docs/LIMITS.md and docs/PARITY.md register updates are deferred: both
  registers are held by the in-flight PRs #53/#54 (dispatch rule,
  2026-12-09). This spec file is the record; the register lines land with
  the first register PR after this merges. docs/DESIGN.md (held by PR #54)
  is untouched.