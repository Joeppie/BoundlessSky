# BoundlessSky — design document

Status: draft, for iteration. Nothing here is a commitment. Anything marked **open** is an
undecided question, not an answer. Distinct changes wait until this document settles.

## 1. Purpose

BoundlessSky is a reproduction of Endless Sky — the same game, not a new one: the same
logic, dialogue, quests and systems. The engine is **re-implemented in TypeScript**
(statically compiled, not webassembly) — not a fork of the reference's C++ engine.
It renders with **Three.js on a canvas**; shaders are used for special effects, but the
first milestones are sprites only. See [SCAFFOLD.md](SCAFFOLD.md) for the
implementation list.

BoundlessSky started as a 3D recreation of the engine. The direction changed (2026-11-23):
the first version is a **faithful 2D reproduction of the entire game**, and the 3D presentation
is added later as a mode/module/mod on top of the 2D core — not a rewrite.

The target is **complete parity**: everything the reference game does, BoundlessSky does.
Parity is what makes the submodule workflow meaningful — when we update the pin to a newer
stable release, we re-verify and keep the game working, because we reproduce the whole game
and not a slice of it.

## 2. Direction: 2D first, 3D later

Owner direction, 2026-11-23:

- **Phase 1 — faithful 2D reproduction.** Get the game running in its most basic setup: a
  faithful re-implementation of the reference's systems — same behavior, same content —
  with the whole game working the same as the reference.
- **Phase 2 — 3D as an optional mode/module/mod.** Once the 2D game runs and matches the
  reference, add 3D presentation as an optional mode/module/mod layered on the 2D core.
  This is a layer over the 2D game, not a separate engine and not a rewrite. 3D is never
  load-bearing: the game must run fully in 2D, and 3D is the option to run it fully 3D.
- **Phase 3+ — 3D spacecraft and full 3D coverage.** 3D versions of the ships and their
  presentation, added after the 2D core is stable. The goal is a fully 3D mode that covers
  the same game — the optional full-3D mode, never a rewrite.

Why 2D first:

- A 2D reproduction is the baseline that proves the re-implementation is faithful — we
  compare it against the reference, which is right there in the submodule.
- Complete parity is what makes the update path safe: bumping the submodule to a newer
  stable release must keep the game working, and the only way to prove that is a game that
  reproduces the whole game, not a slice of it.
- 3D as an optional mode/module/mod keeps the gameplay core identical to the 2D one and
  avoids rewriting logic per presentation.

## 3. Faithfulness contract

Everything the reference game does, BoundlessSky does — same rules, same content:

- **Logic and systems** — game loop, ship movement and combat, missions, minimaps, map
  and flight logic, dialog handling: same behavior, same inputs and outputs. A visible
  difference is a bug or a documented deliberate deviation (this document).
- **Dialogue** — the same text, same choices, same flow. The reference's data files are the
  source; we reproduce them as-is.
- **Quests** — the same missions and events, with the same triggers, conditions and
  rewards.
- **Artwork** — all of `images/`: sprites, asteroids, effects, ship parts, UI icons, in full.
- **Sound effects** — all of `sounds/` (wav effects plus `ui/` and `ambient/`), in full.
- **Everything else** — factions, outfits, ship definitions, maps, start/landing/shipyard
  flows — carried over in full, not trimmed to a subset.

Anything that changes the game's behavior (new dialogue, new quests, changed balance) is
beyond "faithful reproduction". Every such change is documented in §10 and confirmed before
it lands.

## 4. Scope — Phase 1 procedures

The initial scope is **the procedures to get the game running in its most basic setup** —
a faithful re-implementation of many of the reference's systems, in TypeScript. Ordered, each step
verified before the next begins:

1. **Baseline**: build the reference game from the submodule (CMake, per
   `endless-sky/docs/readme-developer.md`) and confirm it runs on Linux. This gives us the
   toolchain, the reference output, and the reference behavior to test against.
2. **Content load**: confirm the reference's data files (`data/`), artwork (`images/`),
   sounds (`sounds/`) and dialogue all load and play. This is the reference for what
   "works" means.
3. **Re-implement the systems** — in TypeScript, one at a time, in roughly this order
   (dependency-first). These are fresh implementations that match the reference's
   behavior, not copies of the reference's C++:
   - data loading (the indented text format and `DataFile`/`DataNode` parsing),
   - windowing/rendering, UI stack and panels,
   - audio (wav playback),
   - game data registry, world model (ships, bodies, systems),
   - mission/quest engine and dialog engine (`Mission.cpp`, `Conversation.cpp`, etc.),
   - flight/combat logic,
   - the rest of the UI (map, panels, menus).
   - Each re-implementation is verified against the reference at the same commit.
4. **Wire BoundlessSky to the same content**: serve the same data/images/sounds so that
   BoundlessSky runs the same game, not a re-skinned one.
5. **Ship the 2D game**: one app that runs the full game, faithful to v0.11.4.

Done = all systems running, the full game behaving like the reference. No 3D, no polish
in this phase.

**Resolved — the re-implementation is not a copy of the reference's C++.** See §11.

## 5. 3D later — mode/module/mod

Phase 2 changes the presentation, not the game. 3D is **optional**, not a rewrite:

- 3D is a **mode/module/mod**: a layer over the 2D core that changes how the scene and
  spacecraft are presented. The 2D game stays the gameplay baseline.
- The player chooses: **fully 2D** (the game as it always runs) or **fully 3D** (the same
  game, fully presented in 3D). 3D is never load-bearing — the game runs without it.
- Coverage grows in stages: ships first, then ship-related visuals. Other presentations
  (asteroid/planet views) are **out of scope** initially — **open**.
- Completing 3D means the optional mode covers the whole game at the same parity level as
  2D; until then, the 3D mode is partial by design, and the 2D mode remains the
  complete baseline.
- 3D spacecraft artwork: generated or modeled per the reference's ships, later — **open**
  (see §9). How 3D is toggled (startup flag, preference, in-game switch) is **open**.
- Asteroid and ship rendering (see §8): initially reuse 2D sprites with our own rotation.
  A simple 3D-rendered sprite for asteroids — and, eventually, for the ships — is a later
  concern, not Phase 1 or 2 scope.

## 6. Repository layout

```
BoundlessSky/
├── README.md           — project overview
├── docs/
│   └── DESIGN.md       — this document
├── endless-sky/        — EndlessSky reference, as a git submodule (pinned, see §7)
└── (future) BoundlessSky app — the TypeScript engine + the re-implemented systems (layout convention: open)
```

## 7. Submodule workflow

- `endless-sky/` is a git submodule of
  `https://github.com/endless-sky/endless-sky.git`, pinned to **release tags only** —
  never to upstream `master`.
- **Pinned at v0.11.4** — tag `v0.11.4`, commit `406661ebc4920816d02ac66e7e89e18554cfe0c8`
  (2026-10-31), the latest stable release as of 2026-11-23 and still the latest as of
  2026-12-16. The pin is the tag commit itself, recorded in the outer repo's gitlink.
- **Upstream `master` runs ahead of the pin between releases — that is expected and
  fine** (owner ruling 2026-12-16, after a drift scan found master 108 commits ahead of
  the tag with no new release). Drift is not a discrepancy to chase; the pin moves only
  at release boundaries.
- **Never edit the submodule in place.** The reference is read-only: it is the comparison
  baseline and the source of all content. Our changes live in this repo.
- **Update cadence**: when a new stable release lands we want, checkout the new tag
  inside `endless-sky/`, commit the new commit SHA in the outer repo, and re-verify the game
  (build, run, behavior) before keeping it. The submodule SHA is recorded in the outer
  repo, so every checkout of BoundlessSky is byte-identical against the reference.
- **Verifying updates**: at each pin bump, confirm the reference still builds and runs on
  the same machine, and that the game's behavior still matches what we re-implement — in 3D mode
  too, once 3D exists. Complete parity is the point: a pin bump that breaks the game is
  caught and rolled back, not kept.

## 8. Content and assets

Everything the reference ships, we carry over in full:

| Content | Location | Notes |
|---|---|---|
| Game data files | `endless-sky/data/` | Indented text format; per-faction subfolders; `_ui/` for menus, messages, tooltips |
| Artwork | `endless-sky/images/` | Sprites (ships, asteroids, bodies, effects, planets…), UI icons |
| Sound effects | `endless-sky/sounds/` | `.wav` effects, plus `sounds/ui/` and `sounds/ambient/` |
| Dialogue | embedded in `data/**/*.txt` | Missions, conversations, events — same text and flow |
| Quests | `data/` (mission definitions) + `source/Mission.cpp`-class logic | Same mission logic; re-implemented in Phase 1 |
| Source code | `endless-sky/source/` | Reference for the re-implementations |
| Tests | `endless-sky/tests/` | Unit + integration; kept for comparison |

Migration: in Phase 1, the content is **served from the submodule** (not copied). A copy
into `BoundlessSky/content/` is only for the 3D phase or if we outgrow the read-only
submodule — **open** (see §9).

Rendering notes:

- **Asteroids.** The reference ships ~54–60 pre-rotated spin-stage PNGs per asteroid class
  (e.g. `images/asteroid/iron/spin-00.png` … `spin-59.png`) and picks a stage per frame.
  We do not re-use that: we rotate a single sprite ourselves, at draw time — Three.js
  rotates sprites via texture transforms, so the many-stage PNG sets are dead weight.
- **Ships and other sprites.** Reuse the 2D sprites as-is for what is needed in Phase 1
  (ships, bodies, effects, UI icons). Rotating them by us is the same approach as asteroids.
- **Later concern.** Asteroids — and eventually the ships — may be drawn as a simple
  3D-rendered sprite (a low-cost fake-3D that bakes one rotated view per frame). This is
  not Phase 1 or 2 scope; it is recorded here so the 2D sprites are not baked in forever.

## 9. Open questions (for iteration — decide before distinct changes)

Resolved — see the decision log (§11): the re-implementation is in TypeScript;
the engine is re-implemented (not a fork of the reference's C++); the app lives in this
repo; the renderer is Three.js on a canvas (sprites initially, shaders later). The
following are open:

1. **Runtime target.** What the statically compiled TypeScript builds into: a browser
   app, a desktop app (native, Electron/Tauri-class), both — the build is settled, the
   target is not. This decides packaging and distribution, not the engine.
2. **App layout convention.** Where the app source lives in this repo (e.g. `src/`,
   `app/`), and how it is wired to the submodule's content. Open.
3. **3D toggle mechanism.** Startup flag, preference, in-game switch — open (3D phase).
4. **3D content pipeline.** Ship models: generated or hand-modeled; how 3D fits the same
   missions/data; when asteroid/ship 3D-rendered sprites replace the 2D sprites. Open —
   do not decide in Phase 1.
5. **Outer repo LICENSE.** The engine is a fresh TypeScript re-implementation, not a
   derivation of the reference's C++. The artwork, sounds and dialogue come from the
   reference and carry its licenses (artwork public domain or CC; the reference's code is
   GPL-3.0). We need an explicit LICENSE before any distribution — not decided here.
6. **Submodule update cadence.** Every stable release, or on demand. Open (leaning on
   demand: we only bump when the reference changes something we care about).
7. **Platforms.** Linux now; Windows and macOS how soon. Open.
8. **Testing strategy.** Compare BoundlessSky against the reference (behavior diff on a
   fixed set of scenarios) vs. port the reference's own tests. Open.
9. **Artwork/sounds distribution.** The reference ships everything; BoundlessSky serves
   the same files from the submodule. Fine as long as we keep the reference layout —
   open.

## 10. Deliberate changes (deviation log)

Anything in this section must be confirmed against this document before it lands, since
it changes the game's behavior:

| Change | Why | Status |
|---|---|---|
| The flight view renders in SVG DOM, not the Three.js canvas settled in §11 | Milestone 2 velocity; the scene is small (a few dozen bodies + a few hundred asteroids). The canvas/WebGL migration remains open. | Open — recorded in docs/LIMITS.md |
| No jump fuel cost / jump maintenance in the warp gate | No fuel model until Milestone 4; the other IsReadyToJump gates (jump speed, departure distance, facing, scram deviation) are implemented. | Recorded — docs/LIMITS.md |
| No accessibility / politics / bribe checks on landing (`Planet::CanLand`) | No government/politics model; every named planet with a loadable spec is landable. | Recorded — docs/LIMITS.md |
| No crew scaling of acceleration/turn, no afterburner, no energy/heat gating | Player ships are always fully crewed (ratio 1); resources are Milestone 3+. | Recorded — docs/LIMITS.md |
| The orbit-view click sets the target stellar; L / J / Shift+S issue LAND / JUMP / STOP — the jump key is 'j' alone, as keys.txt:14 binds it; Space engages the port's own Approach command (SPEC-0027, 2026-12-10) — it was inert in the flight view before that (keys.txt binds no SDLK_SPACE; SPEC-0006 closed the Space/R jump alternates 2026-12-08; SPEC-0014 closed the focused-button re-fire — a pointer-activated button loses focus, 2026-12-09); the star map (`m`) plots the travel plan (MapPanel::Select) and J with no course takes the facing-nearest neighbor | Same command set as the reference (Engine.cpp + AI.cpp autopilot + MapPanel, keys.txt bindings); the map is the milestone's reduced panel (no planet cards / orbit radar / star mode / Find). | Confirmed — recorded in docs/LIMITS.md |
| Single-screen replace (`Game.showScreen`) instead of the reference's `UI::Push/Pop` panel stack | The milestone's screens swap wholesale; the star map is an overlay over the flight view — the closest analogue to push-over in this architecture. Adopting the reference-shaped stack (key routing order, tooltips, interfaces.txt-driven layout) is a prerequisite for Milestone 3 UI growth, not before. | Recorded here + docs/PARITY.md |
| The hyperspace arrival substitutes the first landable planet for the reference's first planet with a spaceport, and the arrival gamerules are the shipped constants, hard-coded until gamerules.txt loads; the exit distance itself follows the reference (11000 + the system's extra arrival distance from the system center when non-zero) | Services are not modeled; the gamerule loader is Milestone 4. The exit-distance gap closed 2026-12-08 (SPEC-0005). | Updated — docs/LIMITS.md |
| Regular asteroid fields are placed in a centered square, not the reference's wrapped, tiled field | The ship flies in a bounded region; the same scatter reads. Counts, sprites, energies, placement math and per-step dynamics are the reference's. | Recorded — docs/LIMITS.md + src/game/SystemScene.ts |
| The in-game date advances +1 day on system entry; daily events/economy do not run | Events/economy are Milestone 4. | Recorded — docs/LIMITS.md |
| Side panel only — NPC ships, combat, the radar and the mini-map are all in the flight view now | The reference simulates the whole system; this build simulates traffic (ships + combat via the fleet/traffic port) and carries the ship radar + star-chart mini-map (closed 2026-12-06). The side panel is still absent. | Updated — docs/LIMITS.md |
| No AUTOSTEER command | The reference's auto-turn-toward-target command; not yet wired. | Recorded — docs/LIMITS.md |
| The flight view draws placeholder stand-ins while a sprite loads: a dark disc for planets, moons and stars, a relation-coloured glow orb for the flagship and traffic, kept when a sprite fails every spelling | The reference serves content from local disk, so its sprites appear effectively instantly and it has no placeholder state; this build delivers sprites over a CDN that can lag, and an exhausted sprite family draws nothing forever (issue #6). The stand-in is a delivery mitigation, not reference behaviour; the issue's open aesthetic questions (the disc's fog look, the glow palette and size, the asteroid/minable/flotsam treatment) stay with the owner. | Proposed — SPEC-0009; owner confirmation pending at review |
| The flagship's sprite skews and stretches along its heading during the hyperspace entry/exit phases — a stretch with a slight squeeze across, shear and fade, plus a glow — driven by the hyperspace percentage the streaks use | The reference never alters the ship sprite on jump entry or exit (issue #5): its presentation is the starfield streaks, the jump-drive sparks and an optional default-off arrival flash. The owner asked for a Star-Trek-style warp look on the ship itself; the effect is beyond the reference by request. The issue's open questions (the skew's strength and duration, the arrival-flash preference, the SVG layer versus the effects layer, whether NPC ships get the effect) were answered 2026-12-10 (issue #73) and carried by SPEC-0031. | Proposed — SPEC-0010; extended by SPEC-0031; owner confirmation pending at review |
| Every ship — the flagship and the traffic ships — skews and stretches along its heading during its hyperspace phase (the jump-out ramp, the exit deceleration), with the fade and glow, and a chromatic shift (the colour channels split and offset along the heading — the Star-Trek fringing — drawn as an SVG filter on the sprite); the starfield streaking is the existing layer, integrated not duplicated; and a TNG-style one-shot arrival flash (a brief bright bloom at the ship, not an expanding ring) punctuates the flagship's arrival | The reference never alters the ship sprite on jump entry or exit and its one-shot white arrival flash sits behind a default-off preference (Engine.cpp:1838, drawn as a full-screen fill at :1250-1251). The owner asked for the Star-Trek stretch + chromatic shift on ships warping out or in (issue #73) and directed: ALL ships get the effect, the streaking is part of it and already exists, the arrival flash is modeled, no pop-ring, a shader-based implementation is permissive. The effect is beyond the reference by request. Flagged for the owner at review: the chromatic shift's SVG-filter layer (versus a shader pass), the arrival flash's ship-localised shape (versus the reference's full-screen fill) and its preference gate, and whether traffic ships get an arrival flash too. | Proposed — SPEC-0031; owner confirmation pending at review |
| The warp elongation is tuned by the owner's eye (SPEC-0033, the 2026-12-11 review of the shipped effect): far more stretch — the peak along-travel scale 2.6 with the squeeze, shear and fade scaled to match — shaped over the journey as most pronounced at the two normal-space transitions (the departure ramp rises to the full peak; the arrival deceleration starts at it and relaxes) and eased down through the interlude (the ship "less so when in warp"); and the departure charge sounds earlier — where the ship begins loading for the jump (the first prepare-for-hyperspace maneuver step), traffic ships and the flagship alike, once per jump, instead of at the ramp's start | The reference never transforms the ship sprite (SPEC-0010/SPEC-0031's deviation continues — the magnitudes and the profile are beyond it by request, and the tuning question SPEC-0031 left open is the owner's feedback answering it). The charge timing departs from the reference by owner request: it sounds the departure charge at the ramp's start (Engine.cpp:1801-1820, :1959-1994); the owner asked for it "a bit earlier, like loading the warp, that also goes for players" (2026-12-11, verbatim in SPEC-0033). The exact moment (the first maneuver step versus the engagement click) and the exact magnitudes are the owner's to confirm by eye and ear on the dev server; every magnitude is a named constant so a retune is a one-liner. | Proposed — SPEC-0033; owner confirmation pending at review |
| Escape in flight — and the on-screen Esc button — opens the paused ships/fleet menu (the PlayerInfoScreen surface) as an overlay over the flight view; the reference's main-menu binding (keys.txt "Show main menu" = 27) is not adopted, and the planet menu is no longer the flight's Esc destination | The owner chose the ships menu as the flight's Esc destination (issue #28: "pressing escape pauses the game ... we go t a planet menu. that doesnt exist, we should instead go to our ships menu" — verbatim, the typo included); the paused overlay keeps the flight state intact and drops no in-flight state (the old planet-menu destination dropped it). The surface choice (PlayerInfoScreen over a dedicated ships screen) and the viewing-only in-flight scope are the issue's open decisions, flagged for the owner at review. | Confirmed (destination) — issue #28 (owner, 2026-12-08); SPEC-0015; implementation choices flagged at review |
| On a full Stop order, when the reference's own command would be idle — TurnToward's close window (AI.cpp:2583) zeroes the turn while the Stop limit gate (AI.cpp:2690-2691) withholds thrust — the port commands the thrust/reverse anyway and completes the stop through the reference's STOP fudge (Ship.cpp:5626); the reference — v0.11.4 and upstream master alike — freezes in exactly those states, the ship coasting forever with the Stop order never completing | Issue #43: the two reference fudges disagree by construction (the close window stops turning at 0.573° off retrograde while the limit gate at low speed demands < 0.044° alignment to thrust), and the velocity weathervanes off exact retrograde during the deceleration, so ~2/30 e2e stops hang at "stopping…". A Stop order that never completes is player-facing whatever the reference does; the override fires only in the reference's frozen states, so the port stays bit-identical everywhere else. The parity question — keep the reference's freeze or keep the fix — was put to the owner in the PR; decided 2026-12-09: keep the fix. | Proposed — SPEC-0022; the owner's keep-fix decision (2026-12-09) confirms the deviation; the status flips at review |
| The flight bottom bar is port chrome — the reference has no flight bottom bar; its layout, grouping (state · ship · weapons · navigation · view/menu, each group an unbreakable unit) and height (a single unwrapped row of at most 3.5 rem on desktop, wrapping only at group boundaries, the transient message overlaying above the bar) are this port's own, and the reference constrains the content inside it — the status/nav lines, the shields/hull levels, the weapon chips, the fuel element keep their reference-cited content and style — not the bar itself | The owner directed the redesign (issue #59, 2026-12-10: "the normal UI reserves/steals too much space in the bottom. That bar should be redesigned a bit, and various grouped/logically grouped buttons should exist that give the information that is important"). | Confirmed — issue #59 (owner, 2026-12-10, PR #60 review); SPEC-0025 |
| The corner HUD's fuel element shows capacity, not level — the reference draws the fuel bar as FuelFraction (Engine.cpp:756-762); this port models no consumption (docs/LIMITS.md — one jump in the tank, landing refuels), so the bar draws full with the capacity number beside it, labeled as a capacity readout. The element amends SPEC-0024's deferral of the hud bars for fuel capacity only; energy and heat stay deferred. | The owner chose the capacity readout now (issue #59 decision 1, 2026-12-10); honesty — no mechanics exist to feed a level. | Confirmed — issue #59 (owner, 2026-12-10, PR #60 review); SPEC-0025 |
| The target-lock combat assist: holding fire with a target locked flies the ship automatically to keep the lock inside the weapons' firing reach — closing on the lock's lead point when it is outside the reach and within 4000 units, holding station inside the reach (match speed, keep the gap inside the reach, back off the 150-unit floor), coasting beyond the bound — and any manual maneuver input withholds it; the Approach action (Space / the touch button — the port's own command; the reference binds nothing to Space) flies to the lock and holds station; the target readout shows the lock's name, distance and range state; the target ring takes the reference's ship-target-outline relation colours; the touch Fire button carries the lock ring | The owner's ask (issue #61): "When you press fire and have a target, I want the ship to automatically make choices/inputs that DO NOT disrupt the target lock … make the port more playable on mobile and more forgiving on a new player." The reference never auto-flies the player's ship (issue #26's premise); the hold-station margin rule is an original mechanic, the pursuit steering reuses this port's traffic attack AI (as SPEC-0018 does), and the chase bound repurposes the reference's short-range engage distance (AI.cpp:1613-1618). The hold target is the raw weapon range, not the reference's 1.5× target-selection extension (AI.cpp:3849-3850). The owner's three decisions — asteroid locks, Approach's fly-in-then-hold, the 4000-unit bound — are recorded on issue #61. | Proposed — SPEC-0027; the owner's issue #61 decisions (2026-12-10) confirm the deviation; the status flips at review |
| The flight bindings' defaults are the reference's keys.txt letters for the commands the port models — T = Talk to selected ship (keys.txt:12), N = Select next ship (keys.txt:15; the port's old T moves here, hail moves H → T), the shared letters kept (land L, jump J, map M, fire Tab, reverse S, stop Shift+S/Shift+Down) — with WASD kept alongside the arrows as aliases, H freed (the reference's H is "Fleet: Hold position", keys.txt:32 — no escorts; a recorded gap), R inert (nearest hostile unmodeled, SPEC-0006), the unmodeled commands unbound and recorded as gaps in docs/LIMITS.md, and Esc in flight standing as recorded — the paused ships menu, not the reference's main menu (the row above) | The owner's binding decisions (issue #25): fork 1 (2026-12-09) — WASD stays alongside the arrows as a deviation: strict parity would free W/S/D/A for the reference's secondary-select, scan, fighters and afterburner commands, none of which the port models — dead keys that would hurt players who expect WASD; the trade: the reference's W/S/D/A commands stay unbound. Fork 2 (2026-12-10) — adopt the reference's T/H set; the port's target command moves cleanly to N. Fork 3 — Esc stands as recorded (SPEC-0015). Fork 4 — each command binds when its command is modeled; the rest stays a recorded gap. | Confirmed — issue #25 (owner, 2026-12-09/10); SPEC-0029 |
| The asteroid interactions: board a rock for its composition, craft repair components on a crew timer (60 s at one crew member, dropping with more; a captain-only job leaves the ship temporarily incapacitated), and mine regular asteroids and minables by hand (a minable yields its own composition on a timer scaled to the rock's hardness — the damage to break it — under the owner's per-rock economy: every job succeeds with dice yield (0..12 per member, position effectiveness halving every 49 members), a diminishing climb, a 400,000-credit value cap, mined overflow jettisoned as flotsam) | The owner's ask (issue #71, 2026-12-10): "we should be able to 'board' asteroids which tells us their composition … the repair components can be used to repair your vessel … This makes for an interesting little additional mechanic … the indescrutable asteroids can also be manually mined and give a small chance, small harvest of a random in-system occuring mineral." The reference has no row for any of it — Endless Sky's asteroids are scenery or shootable minables, with no boarding, no crafting and no manual mining. The owner pre-confirmed the parity deviation in the request itself ("Yes this brings us somewhat out of parity, add a spec that confirms this and go"). | Proposed — SPEC-0030; the owner's issue #71 ask (2026-12-10) confirms the deviation; the status flips at review |
| A depleted minable sheds small rock fragments — visual only: they drift, fade, collide with nothing and drop nothing — beside the reference's explosion and flotsam | The owner reported not seeing rocks break up (issue #71: "i dont see them break into smaller rocks"); the reference deletes the minable with its explosion and payload flotsam (Minable.cpp:251-283) and never splits it. The fragments are spectacle on the owner's ask; the reference chain stays untouched. | Proposed — SPEC-0030; owner confirmation pending at review |
| The board command ('b' — keys.txt:11 "Board selected ship", the parity binding of issue #70) also boards a locked asteroid inside the board radius, opening the asteroid panel | The reference's 'b' is ship-only; the owner asked to board asteroids (issue #71). The ship path is unchanged — the CanBoard gate and the board order (SPEC-0018). | Proposed — SPEC-0030; owner confirmation pending at review |
| The boarded ship tethers to its rock — it drifts with the rock's per-step displacement (the 4096 wrap jump carrying the ship with it) while thrust stays free — and a minable depleted while boarded keeps its body in the field until the panel closes | The reference has no boarding, and its depleted minables leave the field with their explosion (AsteroidField.cpp's Step erases them); the owner asked for the tether and for the boarded rock never to vanish mid-job (the decision page, 2026-12-10). The field's wrap periodicity is the reference's (AsteroidField.h's tiling); the port keeps it in its centered square (docs/LIMITS.md). | Proposed — SPEC-0030 REQ-0030.12/.13; the owner's decision 2026-12-10 confirms the deviation |
| The flight touch controls carry their own command buttons — a held Thrust button (the touch path to the FORWARD command), a Land button (the touch path to the landing autopilot, actionable with nothing targeted), the Approach and Board buttons beside them in one row above the targeting row — and pinch zoom on the map: a two-finger pair that moves past the pinch threshold zooms the ladder, a pair held still keeps the two-finger thrust gesture; on a short viewport (max-height ≤ 480 px) the bottom bar compresses (keycaps and the max-speed readout omitted, every control keeping its function) so the landscape map keeps the screen | The reference is a desktop game with no touch scheme at all; the owner's phone report (2026-12-11): "Mobile; I need a way to zoom, landscape the bottom var reserves tool much of screen. No land button. We must have a button to thrust." The two-finger thrust gesture and the bar's port-chrome status are SPEC-0025's and the pointer-gesture header's; this row adds the buttons, the pinch and the compression on the owner's ask. | Proposed — SPEC-0032; the status flips at review |
| The mining experience: landing on a rock is instantaneous (the five-second boarding lockout withdrawn — the owner's 2026-12-11 reversal of his 2026-12-10 instruction), the ship's shields sag toward half while a mine job runs ("as they are not maintained": regeneration off, the floor at half the maximum), the reference's drill loop (sounds/drill~.wav, the MCS Extractor's sound) plays at the working rock, and a pulsing ring marks the rock being mined | The owner's playtest report (2026-12-11, quoted in SPEC-0034) carries the deviation: the reference has no manual mining, no boarding and no lockout, and its shields regenerate on their own schedule regardless (Ship.cpp:5004-5067). The drill file and the loop behavior are the reference's own (coalition weapons.txt:466, Audio.cpp's loops). The decay's full-to-floor time (MINE_SHIELD_DECAY_SECONDS) and the ring's look are flagged tuning. | Proposed — SPEC-0034; the status flips at review |
| The planet services the owner asked for (SPEC-0043): the trading screen's Sell Minables / Sell Outfits flows, the outfitter's buy-back stock (an outfit sold at the shop stays buyable at that planet's outfitter until departure — TakeOff clears it), the Hire Crew panel (bunks, salary, hire/fire) and the spaceport entry on the planet menu | All four are reference behaviors this build had not yet ported (TradingPanel.cpp:126-140/:344-358, PlayerInfo::stock + TakeOff's stock.clear() (PlayerInfo.cpp:1895), HiringPanel.cpp, SpaceportPanel.cpp) — the owner's ask (verbatim): "Selling minables ... can be done through [the shop side] and if you sell something that the planet doesnt normally have, that is available there until you leave the planet. Also hiring crew should be possible, and you can go into the spaceport." The crew model reduces to the post-landing Recharge state (a ship's crew starts at its required crew, Ship.cpp:3264-3266; no in-flight crew loss; the salary is display-only — daily expenses are Milestone 4), and the spaceport carries no news (no News model) and no port landscape (none served at the pin). | Accepted — SPEC-0043; the owner's dispatch (2026-12-15) and the reviewing session's confirmation |
| Eden Prime carries an outfitter selling the entire outfit catalog, and the Eden test scenario grants every license in the catalog and 1,000,000,000 credits at start (SPEC-0047) | The owner's ask (2026-12-16, verbatim): "eden prime needs an outfiter" ... "on eden prime start, you need to get every license for free at start, and you need to start with 1B credits. that way its all testable." Debug-only content the reference's outfitter, license and scenario-condition machinery informs; no reference data carries it. | Accepted — SPEC-0047; the owner's dispatch and the reviewing session's confirmation (PR #96) |
| The shipyard's buy list omits ships that fail the departure flight check on their default outfits, the buy carries the reference's sell-shaped confirmation ("Buy the {name} for {credits}?" — the reference's buy gate is the name dialog alone, ShipyardPanel::DoBuyButton:376-400), double-click buys, a search field filters the list by name/description (the reference's FindItem:542-560 is a type-ahead jump over the model name), and ships.txt descriptions parse into the model and show in the detail pane (SPEC-0048) | The owner's ask (2026-12-16, verbatim): "any outfit that can't fly, shouldnt be shown", "double click should buy and there should be a confirm dialog", "filter by name/description in a search". The flyability filter reuses shipFlightCheck — the departure gate's own check (FlightCheck.ts, SPEC-0042) — one source of truth; the confirmation message takes the reference's sell-dialog shape (ShipyardPanel::Sell:461-469); the naming step stays (the reference's buy path, DoBuyButton:384-399). | Accepted — SPEC-0048; the owner's ask confirms the deviations; the reviewing session's confirmation (PR #98) |
| Star map Find + planet-service listing (SPEC-0049): the map carries the reference's Find facility (name search over charted systems and planets — MapPanel::Find) as an inline field, and the selected system's planet listing with shipyard/outfitter presence (the MapPlanetCard reads, as a text list) | The owner's ask (2026-12-16, verbatim): "the starmap should have like endless sky does features so you can see where a ship can be bought, or an outfit." Partially lifts the recorded "no planet cards / Find" reduction; orbit radar, trade prices, star mode stay reduced. | Accepted — SPEC-0049; the owner's dispatch and the reviewing session's confirmation (PR #97) |
| Flight view: ship and body sprites draw at their natural pixel half-size (the reference's zoom-1 half-size rule) — the load-time resize reads the natural size through an HTMLImageElement, the element that carries it; thruster flares draw the installed engines' own flare sprites at the hull's engine points, and no side-thruster visual exists (the reference has none for any shipyard hull) (SPEC-0050) | The owner's ask (2026-12-16, verbatim): "Some of the ships dont have the correct size ... they seem to be much smaller than they SHOULD be. Also, the side-thrusters arent things that exist in endless sky, also for some of the alien ships, the effects should probably be different." The findings: the load listeners read naturalWidth off SVG images (which do not carry it), the generic side-puff fallback, and one generic flame per hull — all three fixed at the source (Ship.cpp:174-195, :1287-1293, :2216-2219). | Accepted — SPEC-0050; the owner's ask confirms the deviations; the reviewing session's confirmation (PR #100) |
| The owner-asked debug additions (SPEC-0046): an Eden test start scenario in the picker (landed on Eden Prime, 10,000,000 credits, labelled a test), a session "Cheats" flag with a Player Info checkbox (mouseover: for debug) that gates the F2 cheat menu and the wormholes, and an Eden wormhole (sprite planet/wormhole-red) linking Eden to Holeb — the nearest Rutilicus neighbour — whose destination end injects into Holeb at load time while the flag is on | Debug-only content and tooling the reference carries no data for; the travel machinery is the reference's wormhole code (Ship.cpp:5428-5432, Engine.cpp:1523-1526, :1824-1837, :600-612) reduced to this port's scope (approach trigger, hyperspace-exit emit, plan pop — recorded in SPEC-0046 Deviations). | Proposed — SPEC-0046; the owner's ask (2026-12-16) confirms the deviation; the status flips at review |

## 11. Decision log

| Date | Decision |
|---|---|
| 2026-11-23 | BoundlessSky is a reproduction of the Endless Sky game — same logic, dialogue, quests, systems — not a new game. |
| 2026-11-23 | Phase 1 = a faithful 2D reproduction of the entire game. 3D is added later as a mode/module/mod, not a rewrite. |
| 2026-11-23 | Scope is the procedures to get the game running in its most basic setup — a faithful re-implementation of many code systems. |
| 2026-11-23 | Reference: `endless-sky/endless-sky` submodule, pinned to v0.11.4 (latest stable, 2026-10-31). Never edit in place; update as releases come. |
| 2026-11-23 | Sound effects, artwork and dialogue are supported in full, from Phase 1. |
| 2026-11-23 | Complete parity is the ideal: BoundlessSky reproduces the entire game, so submodule updates can be applied and the game kept working — re-verify and keep, not keep-and-hope. |
| 2026-11-23 | 3D is optional: the player chooses fully 2D or fully 3D; 3D never changes gameplay and is never a rewrite. |
| 2026-11-23 | Engine is re-implemented in TypeScript, statically compiled — not webassembly, not the reference C++ engine reused. |
| 2026-11-23 | The app lives in this repo; the submodule stays the read-only reference; BoundlessSky serves the same content from it. |
| 2026-11-23 | Artwork: 2D sprites reused initially (asteroids and ships included) for what is needed. Asteroids/ships are rotated by us at draw time — the reference's per-rotation spin-stage PNG sets are not re-used. Asteroid and ship 3D-rendered sprites are a later concern. |
| 2026-11-23 | Renderer: Three.js on a canvas, with shaders reserved for special effects. Initially sprites only — no custom shaders. Later: 3D models → a full 3D mode or a pseudo-2D mode (classical gameplay loop intact). |
| 2026-11-23 | Code organized like the reference (same module names, same responsibilities), with an implementation list in [SCAFFOLD.md](SCAFFOLD.md); Milestone 1 = parsing, dialogue, ship selection, the planet menu. |
| 2026-11-23 | UI: DOM/CSS screens over the Three.js starfield background (not a canvas-drawn UI) — needed for animated menus and Web Audio. Content (data, images, sounds, credits) is served from the submodule by the dev-server `/content/*` middleware; nothing is copied into this repo. |
| 2026-11-23 | Unit tests: Vitest, ported from the reference's `tests/unit/src/*.cpp` (behavior level: state, fields, conditions, parsing). `endless-sky/data/starts.txt` is the expected-output oracle for the start flow. |
