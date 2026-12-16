# BoundlessSky

A faithful reproduction of the Endless Sky game: same logic, dialogue, quests and
systems. The engine is re-implemented in TypeScript (statically compiled — not
webassembly, not the reference's C++ engine), rendering with Three.js on a canvas
(sprites initially; shaders for special effects later).

The project starts as a faithful 2D reproduction of the entire game — complete parity:
everything the reference game does, BoundlessSky does. A 3D presentation is added later
as an optional mode/module/mod layered on the 2D core — never load-bearing, never a
rewrite. The ideal is a fully 3D mode, kept as an option: fully 2D or fully 3D.

[Endless Sky](https://github.com/endless-sky/endless-sky) is the reference implementation
and the source of all content we carry over: its code is GPL-3.0, and its artwork and sounds
are public domain or under permissive Creative Commons licenses.

## Repo layout

- `endless-sky/` — the EndlessSky source tree, as a git submodule, pinned explicitly to the **v0.11.4 release tag** (commit `406661ebc`) — release tags only, never upstream `master`. Do not edit it in place; our changes live in this repo. See [docs/DESIGN.md](docs/DESIGN.md) §7.
- `docs/` — the design document, the scaffold (implementation list), the parity
  matrix, the honest limits, the fidelity-audit backlog ([docs/AUDIT.md](docs/AUDIT.md))
  and project notes.

## Status

Milestone 1 (the start) is committed and verified: the loading/boot flow, the main menu, the
scenario picker, the start conversation (scene, text, name prompt), the planet menu (landscape
image, description with live conditions, the Shipyard/Outfitter/Player Info/Depart buttons —
the shipyard opens over it at game start for a pilot with no ships), the shipyard (buy a ship
from the planet's own stock; the purchase is silent) and the first quest (the "Intro [0]"
mission: the planet menu offers its conversation once you own a ship; accept or decline).
Milestone 2 adds the flight view, warp/hyperspace, the star map, touch steering,
beam and projectile weapons (Tab to fire, drawn by a shader effects layer) and the

mobile layouts, and friendly in-system NPC traffic; the shipyard and outfitter now buy AND
sell (ships and outfits) on the reference's depreciation model. The flow follows the
reference's (StartConditionsPanel::OnConversationEnd, PlanetPanel::Step);
there are no landing or quest splashes — the reference opens no screen of its own at those
points, and neither do we. On top of it, the reference-screen tail is committed: the corner HUD (always-on
top-right), the Player Info panel (Player Info + Ship Info tabs) and the Outfitter (the
planet's stock with thumbnails). The flight view now runs the reference's models: the full
movement derivation chain (inertial mass, drag/acceleration/turn reductions and multipliers
from the aggregated ship+outfit attributes), momentum, the reference's command model
(click-to-target + LAND autopilot, Shift+S stop, jump autopilot with IsReadyToJump gates
and the hyperspace entry/exit sequence), SetDate/CalculatePeriods placement of stars,
planets, moons (offsets, explicit periods, multi-star masses) and animated asteroids/
minables — see [docs/LIMITS.md](docs/LIMITS.md) for the honest limits and
[docs/DESIGN.md](docs/DESIGN.md) §10 for the deviation log.

Purchase gating now matches the reference: ship and outfit purchases check licenses
(the reference's `ShopPanel::LicenseCost` and its refusal messages, verbatim), and a
planet's shipyard/outfitter are gated on the player's reputation with the planet's
government (`Politics::CanUseServices`; where the reference hides the shop buttons,
this UI shows a labeled status line — docs/LIMITS.md). A cheats menu — **F2** from any
screen — is a testing tool, not reference behavior: add credits, set reputation with
any government, grant or revoke a license, add a ship of any catalog model, and report
what the current system's raiding fleets will roll.

World routes, the real map/MainPanel and 3D are out of scope — see
[docs/SCAFFOLD.md](docs/SCAFFOLD.md). Verified with the Vitest unit suite (`npx vitest run`)
and the Playwright e2e suite (`npx playwright test`); the reference's own unit tests are
ported to TypeScript.

## Commands

- `npm run dev` — dev server on 0.0.0.0:5173
- `npm run typecheck` — `tsc --noEmit`
- `npx vitest run` — unit tests (Vitest)
- `npx playwright test` — e2e suite (Playwright, port 5174)
- `npm run build` — production build

## Playing on GitHub Pages

The game builds to a static site and is served from the `release` branch:
<https://joeppie.github.io/BoundlessSky/>. Redeploy with:

```bash
npm run deploy:pages
```

The build bakes `VITE_CONTENT_BASE` — jsDelivr serving `endless-sky/endless-sky`
at the same tag as the submodule — so the site ships only the built app and
pulls its data, sprites and sounds from the pinned reference at runtime. Content
URLs in the code are content-relative (`src/util/content.ts`), so the same code
runs from the dev middleware (`/content/`), from a preview server, and from the
Pages path. The `release` branch holds one orphan commit per deploy — the built
site and nothing else.

Content delivery rides out CDN trouble: fetches retry transient 403/5xx with
backoff, and a cache entry that stays poisoned past the retry budget falls
back once to `raw.githubusercontent.com` — the same pinned tag, served without
the CDN cache (`src/util/net.ts`). One known caveat: sprites the flight view
embeds directly by URL (planets, ships, stars) do not go through that fetch
path, so a poisoned cache entry for one of them hides the sprite until the
CDN cache heals; a reload afterwards restores it.

## Playing on a phone

The game is playable by touch, in either orientation. The reference is
keyboard-only; the touch scheme is ours:

- **Thrust & steer**: hold anywhere off a planet — the ship turns toward your
  finger and thrusts until you lift. Release to coast.
- **Fire**: hold the round Fire button (the Tab key's equivalent). With a
  target locked, holding Fire also flies the ship for you — it keeps the
  target inside firing range (matching its speed when it pulls away) until
  you steer by hand.
- **Approach**: the button above Fire flies to your target and holds firing
  range there (the Space key's equivalent on desktop); press it again to
  take back the controls.
- **Target**: the Next / Nearest / Enemy row picks a ship; the Enemy button
  uses the same government test combat uses for friendly fire. The targeted
  ship carries a ring in its relation's colour, and the Fire button's ring
  shows the lock's range state.
- **Map**: the header's Map button opens the star map — plot a course there to
  jump.
- **Fullscreen**: the corner switch, on every screen. iOS Safari has no page
  fullscreen API; there the switch explains the Add-to-Home-Screen route,
  which does give a fullscreen app.
- The shipyard's Buy and Leave stay pinned under the thumb instead of buried
  below the stock list.

The controls appear on touch devices automatically. To try them in a desktop
browser, add `?touch=1` to the URL (or set the localStorage flag
`boundless-sky:touch-controls` to `1`) — the same switch the e2e suite drives
them with.

## Performance

`npm run perf:swarm` runs the swarm harness — 49-ship formations, hostile
swarms shooting the player, 98-ship fleet combat — against a running server
and prints frame-time percentiles. The method, the measured numbers and where
the time goes live in [docs/PERF.md](docs/PERF.md).
