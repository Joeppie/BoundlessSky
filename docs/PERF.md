# Performance — what the flight view costs, and what it holds

Measured, not felt. The harness is `scripts/perf-swarm.mjs`
(`npm run perf:swarm`); it plays to the flight view, spawns ship swarms through
the debug handle, and collects requestAnimationFrame deltas in the page with
vsync uncapped (`--disable-gpu-vsync --disable-frame-rate-limit`), so the
deltas are real frame periods rather than a 60 Hz ceiling. The view carries an
opt-in per-step timing (`FlightScreen.setPerfTiming`, off by default and
therefore free in play): engine seconds split into traffic+sim and the weapon
step, plus the HUD/effects render pass. `debugStats()` reports live traffic,
projectiles, the player's shields/hull and those averages.

Each scenario runs in a fresh page (a swarm cannot be un-spawned):

| scenario | what it loads |
| --- | --- |
| baseline | the empty system — the view's own cost |
| follow | 49 hulls holding formation behind the player |
| hostile | 49 armed pirates: acquire, approach and shoot the player |
| fleet-combat | 49 pirates + 49 merchants — two hostile governments fighting each other (and the player), 98 ships |

## Measured numbers

Headless Chromium, 1280×800, dev build (unminified JS — production is faster,
not slower), 8-second windows, warm-up frames dropped:

| scenario | frames | avg | p50 | p95 | p99 | sim | weapons | render | traffic | projectiles in flight |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| baseline | 8458 | 0.95 ms | 0.80 | 3.40 | 3.80 | 0.01 | 0.02 | 0.97 | 0 | 0 |
| follow | 8242 | 0.97 ms | 0.80 | 3.80 | 4.10 | 0.01 | 0.08 | 1.24 | 49 | 0 |
| hostile | 8059 | 0.99 ms | 0.80 | 3.70 | 4.10 | 0.03 | 0.03 | 1.37 | 49 | 245 at sample |
| fleet-combat | 7168 | 1.12 ms | 0.90 | 4.30 | 4.90 | 0.03 | 0.20 | 1.66 | 98 | 120 mid-window |

With vsync on (the capped run that matches a real display), every scenario
holds 60.0 fps with p99 ≤ 16.8 ms — no dropped frame in any of them.

## Reading the numbers

- **The frame budget is barely touched.** At 98 ships in combat the whole
  per-frame JavaScript work is about 1.1 ms against the 16.7 ms a 60 Hz frame
  allows — roughly 7%, about 15× headroom. The p95/p99 tail (3.4–4.9 ms) is
  the browser's own compositing jitter, not the engine.
- **Where the time goes, in order:** the HUD and effects pass (SVG transform
  writes for every ship plus the WebGL effects frame) at 0.97 ms for the empty
  system and 1.66 ms at 98 ships; the traffic weapon step (98 WeaponSystem
  instances, projectile sweeps against every combatant) at 0.20 ms; traffic
  simulation (steering, formation, fleet rolls) at 0.03 ms. Adding 49 following
  ships costs +0.27 ms of render and nothing measurable in sim.
- **Combat is cheap because the pipeline is per-ship and bounded:** each armed
  ship sweeps its own projectiles against the combatant list once per engine
  step; there is no global pairwise pass. Retargeting is every 30 steps, so
  the O(ships × combatants) gather runs rarely.
- **Sound is gated by distance** (900 world units): a swarm's volleys stay a
  visual event, not an audio-buffer flood.

## Findings worth keeping

- **49 focused pirates kill a starter hull in about one second** (shields 500
  then hull 600, gameOver). That is the reference's balance behaving honestly —
  forty-nine armed enemies focusing one ship is death in Endless Sky too — not
  a defect. In fleet-combat the pirates' attention splits with the merchant
  swarm and the player survives the window.
- **The swarm spawner needs the fleet tick** (catalog, politics): the harness
  settles 2.5 s after the flight view appears before spawning, and
  `spawnSwarm` returns 0 rather than spawning into a half-loaded system.
- **The tail is the browser, not the game.** If a future change pushes p99 past
  ~8 ms uncapped, the first suspects are the per-ship SVG writes in
  `updateTrafficTransforms` and the effects canvas frame — both are inside the
  timed render pass, so a regression shows up here before players feel it.

## Reproducing

```bash
npm run dev                      # or any server the harness can reach
npm run perf:swarm -- --url http://127.0.0.1:5173/ --seconds 8 --count 49
```

Flags: `--url`, `--seconds` (window length), `--count` (swarm size). The same
handle (`window.__boundlessSky.spawnSwarm / debugStats / setPerfTiming`) is
what the e2e suite drives in `e2e/traffic-combat.spec.ts`.