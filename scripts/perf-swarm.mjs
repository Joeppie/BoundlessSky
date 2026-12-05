// The performance harness: N-ship swarms in the live game, frame-time
// analysis. Run it against a dev server or the deployed site:
//
//   node scripts/perf-swarm.mjs [--url http://127.0.0.1:5173/] [--seconds 8] [--count 49]
//
// Scenarios (each in a fresh page — the swarm cannot be un-spawned):
//   baseline        empty sky, the view's own cost
//   follow          49 hulls holding formation behind the player
//   hostile         49 armed pirates: they acquire, approach and shoot the
//                   player (the player is the enemy target)
//   fleet-combat    49 pirates + 49 merchants: two hostile governments
//                   fighting each other (and the player) — 98 ships
//
// Frame times are requestAnimationFrame deltas in the page (the frame period
// the compositor actually delivers); the per-step split (sim / weapons /
// render) comes from the view's opt-in timing (FlightScreen.setPerfTiming).
// Numbers land in docs/PERF.md.

import { chromium } from '@playwright/test';

const arg = (name, dflt) => {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : dflt;
};
const URL = arg('url', 'http://127.0.0.1:5173/');
const SECONDS = Number(arg('seconds', 8));
const COUNT = Number(arg('count', 49));

async function reachFlight(page) {
  await page.goto(URL);
  await page.locator('.menu-screen .menu-button--primary').click();
  await page.locator('.startconditions-row').first().click();
  await page.locator('.startconditions-button--start').click();
  await page.locator('.conversation-name-input').first().fill('Perf');
  await page.locator('.conversation-name-input').nth(1).fill('Test');
  await page.locator('.conversation-name-confirm').click();
  await page.locator('.conversation-done').last().click();
  await page.locator('.shipyard-screen').waitFor({ timeout: 30_000 });
  await page.locator('.shipyard-card').first().click();
  await page.locator('.shipyard-buy').click();
  await page.locator('.shipyard-name-input').fill('Mule');
  await page.locator('.shipyard-name-confirm').click();
  await page.locator('.shipyard-leave').click();
  await page.waitForTimeout(900);
  for (let i = 0; i < 14; i += 1) {
    const vis = page.locator('.screen.is-visible.conversation-screen');
    if (await vis.count() === 0) break;
    const done = vis.locator('.conversation-done');
    const choices = vis.locator('.conversation-choice');
    if (await done.count() > 0 && await done.last().isVisible().catch(() => false)) {
      await done.last().click();
      await page.waitForTimeout(500);
      continue;
    }
    if (await choices.count() > 0) {
      await choices.first().click();
      await page.waitForTimeout(400);
      continue;
    }
    break;
  }
  await page.locator('.planet-menu-depart').click();
  await page.locator('.flight-screen').waitFor({ timeout: 30_000 });
}

async function measure(page, label, seconds) {
  await page.evaluate(() => {
    window.__perfDeltas = [];
    let last = performance.now();
    const loop = (t) => {
      window.__perfDeltas.push(t - last);
      last = t;
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
  const started = Date.now();
  let diedAt = null;
  while (Date.now() - started < seconds * 1000) {
    await page.waitForTimeout(1000);
    const stats = await page.evaluate(() => window.__boundlessSky.debugStats());
    if (stats && stats.gameOver && diedAt === null) diedAt = (Date.now() - started) / 1000;
  }
  const data = await page.evaluate(() => ({
    deltas: window.__perfDeltas,
    stats: window.__boundlessSky.debugStats(),
  }));
  // Drop the warm-up frames; the rest are sorted for percentiles.
  const d = data.deltas.slice(30).sort((a, b) => a - b);
  const at = (p) => (d.length ? d[Math.min(d.length - 1, Math.floor(d.length * p))] : 0);
  const avg = d.length ? d.reduce((s, x) => s + x, 0) / d.length : 0;
  return {
    label,
    frames: d.length,
    avg,
    p50: at(0.5),
    p95: at(0.95),
    p99: at(0.99),
    fps: avg > 0 ? 1000 / avg : 0,
    diedAt,
    stats: data.stats,
  };
}

const browser = await chromium.launch({
  // Uncapped frame rate: with vsync on, rAF pins at 60 and hides the headroom
  // the engine actually has. Off, the deltas are the real frame periods.
  args: ['--disable-gpu-vsync', '--disable-frame-rate-limit'],
});

async function scenario(name, setup) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await reachFlight(page);
  // The fleet tick and its catalog load after the flight view appears; the
  // swarm spawner needs them. Settle before spawning.
  await page.waitForTimeout(2500);
  await page.evaluate(() => window.__boundlessSky.setPerfTiming(true));
  let spawned = 0;
  if (setup) spawned = await setup(page);
  // Let the swarm settle into formation / acquire targets before measuring.
  await page.waitForTimeout(1500);
  const result = await measure(page, name, SECONDS);
  result.errors = errs;
  console.log(
    `${result.label.padEnd(13)} spawned=${String(spawned).padStart(3)}` +
    ` frames=${String(result.frames).padStart(4)} ` +
    `avg=${result.avg.toFixed(2)}ms p50=${result.p50.toFixed(2)} p95=${result.p95.toFixed(2)} ` +
    `p99=${result.p99.toFixed(2)} fps=${result.fps.toFixed(1)}` +
    (result.diedAt !== null ? ` died=${result.diedAt.toFixed(0)}s` : '') +
    ` | traffic=${result.stats.traffic} projectiles=${result.stats.projectiles}` +
    ` hull=${result.stats.playerHull.toFixed(0)} shields=${result.stats.playerShields.toFixed(0)}` +
    ` | sim=${result.stats.simMsAvg.toFixed(2)} weapons=${result.stats.weaponMsAvg.toFixed(2)}` +
    ` render=${result.stats.renderMsAvg.toFixed(2)}ms` +
    (errs.length ? ` | PAGEERRORS: ${errs.join(' | ')}` : ''),
  );
  await context.close();
}

await scenario('baseline', null);
await scenario('follow', (page) => page.evaluate((n) => window.__boundlessSky.spawnSwarm(n, 'Escort', false), COUNT));
await scenario('hostile', (page) => page.evaluate((n) => window.__boundlessSky.spawnSwarm(n, 'Pirate', true), COUNT));
await scenario('fleet-combat', async (page) => {
  await page.evaluate((n) => window.__boundlessSky.spawnSwarm(n, 'Pirate', true), COUNT);
  await page.evaluate((n) => window.__boundlessSky.spawnSwarm(n, 'Merchant', true), COUNT);
});

await browser.close();