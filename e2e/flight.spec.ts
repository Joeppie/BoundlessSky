// tier: fast
import { test, expect, type Page } from '@playwright/test';

// The flight view — the reference's command model: manual thrust/turn with
// momentum, the STOP command (Shift+S), click-to-target + the landing
// autopilot (L), and the jump autopilot (pick a destination → the ship
// maneuvers until IsReadyToJump → hyperspace). Driving the whole flow reuses
// the same start steps as the full-flow test. The last two tests cover the
// load-time placeholder stand-ins (issue #6 — a delivery mitigation beyond
// the reference, not command-model behaviour).

async function startPilotAndBuyShip(page: Page) {
  await page.goto('/');
  await expect(page.locator('.menu-screen')).toBeVisible({ timeout: 30_000 });
  await page.locator('.menu-screen .menu-button--primary').click();
  await expect(page.locator('.startconditions-screen')).toBeVisible();
  await page.locator('.startconditions-row').first().click();
  await page.locator('.startconditions-button--start').click();

  await expect(page.locator('.conversation-name-input').first()).toBeVisible({ timeout: 15_000 });
  await page.locator('.conversation-name-input').first().fill('Elena');
  await page.locator('.conversation-name-input').nth(1).fill('Voss');
  await page.locator('.conversation-name-confirm').click();
  await expect(page.locator('.conversation-done')).toBeVisible({ timeout: 15_000 });
  await page.locator('.conversation-done').click();

  // The reference: the planet panel pops and the shipyard opens over it for a
  // pilot with no ships (StartConditionsPanel::OnConversationEnd) — no splash.
  await expect(page.locator('.shipyard-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.shipyard-card')).toHaveCount(3, { timeout: 15_000 });
  await page.locator('.shipyard-card').first().click();
  await page.locator('.shipyard-buy').click();
  // The buy confirmation (SPEC-0048) — its OK steps into the name panel.
  await page.locator('.shipyard-confirm-ok').click();
  await expect(page.locator('.shipyard-name-input')).toBeVisible();
  await page.locator('.shipyard-name-input').fill('Watchful');
  await page.locator('.shipyard-name-confirm').click();

  // The purchase is silent and the shipyard stays open; leaving it returns to
  // the planet menu, where the intro mission conversation is offered.
  await expect(page.locator('.shipyard-screen')).toBeVisible();
  await page.locator('.shipyard-leave').click();

  // Accept the first quest — walk the conversation: [done] visible → click
  // it, else click the first choice. The offered quest is random per pilot
  // and quests differ in conversation length, so the walk polls instead of
  // counting a fixed three (issue #44 — a fixed-count loop runs out on a
  // longer quest and the conversation waits for input forever). The bounded
  // iteration count is only a backstop against an endless walk.
  await expect(page.locator('.conversation-screen')).toBeVisible({ timeout: 15_000 });
  let finished = false;
  for (let i = 0; i < 20 && !finished; i += 1) {
    const done = page.locator('.conversation-done').first();
    if (await done.isVisible().catch(() => false)) {
      await done.click();
      finished = true;
      break;
    }
    const choice = page.locator('.conversation-choice').first();
    if (await choice.isVisible().catch(() => false)) {
      await choice.click();
      continue;
    }
    await page.waitForTimeout(150); // neither is up yet — the next node has not rendered
  }
  expect(finished, 'the quest conversation never reached [done]').toBe(true);

  // Back on the planet menu — no splash: the player never left the planet.
  await expect(page.locator('.planet-menu-screen:not(.is-leaving)')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.planet-menu-title')).toHaveText('New Boston');
}

// Depart to the flight view and wait for the ship to launch (the reference's
// takeoff: 1 u/step = 60 u/s in a random heading).
async function departToFlight(page: Page) {
  await page.locator('.planet-menu-depart').click();
  await expect(page.locator('.flight-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.flight-hud')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.flight-status')).toHaveText('coasting', { timeout: 15_000 });
}

async function speedReadout(page: Page): Promise<number> {
  const text = await page.locator('.flight-speed-current').textContent();
  return parseInt(text ?? '0', 10);
}

// Shift+S — the reference's STOP command (shift+BACK): the Stop order runs
// until the ship is stopped.
async function stopShip(page: Page) {
  await page.keyboard.down('Shift');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.up('Shift');
  await expect(page.locator('.flight-status')).toHaveText('stopped', { timeout: 20_000 });
}

// Issue #42: two conversation forms appear during the flight phase, and a
// test that waits on a flight outcome must walk whichever one appears — the
// reference's panel push before the action's half runs (MissionAction.cpp:
// 319-354). (1) The landing-time mission offer: a full screen replacement
// (Game's offerMission → showScreen — the flight screen is gone underneath).
// (2) The flight view's hosted timer-fire overlay (FlightScreen.
// showNextTimerFire — a ConversationScreen or DialogScreen appended to the
// flight element). Both carry `.is-visible` via mount/playEnter — the hosted
// one a frame later (rAF) — and `.screen` is pointer-events:none without it,
// so the helper matches any visible conversation/dialog screen
// class-agnostically and retries each poll: during that frame gap a click
// can fail the receives-events check, and the next poll lands it. One step
// per call — the done button when it shows (the dialog's OK carries it too),
// otherwise the first choice; the caller polls, so a multi-step conversation
// advances.
async function dismissVisibleConversation(page: Page): Promise<void> {
  for (const sel of ['.conversation-screen', '.dialog-screen']) {
    const screens = page.locator(sel);
    const count = await screens.count();
    for (let i = 0; i < count; i += 1) {
      const screen = screens.nth(i);
      if (!(await screen.isVisible().catch(() => false))) continue;
      const done = screen.locator('.conversation-done');
      if ((await done.count()) > 0 && (await done.last().isVisible().catch(() => false))) {
        await done.last().click();
        return;
      }
      const choices = screen.locator('.conversation-choice');
      if ((await choices.count()) > 0) {
        await choices.first().click();
        return;
      }
    }
  }
}

// e2e-tier because: real key input (held W) drives the live flight loop; the speed readout rides the rendered HUD.
test('manual flight: thrust accelerates, releasing coasts at constant speed', async ({ page }) => {
  test.setTimeout(180_000);
  await startPilotAndBuyShip(page);
  await departToFlight(page);

  // The takeoff drifts at 1 u/step — the ship coasts on its momentum.
  const launchSpeed = await speedReadout(page);
  expect(launchSpeed).toBeGreaterThan(0);

  // Hold thrust — the speed climbs well past the takeoff drift.
  await page.keyboard.down('w');
  await page.waitForTimeout(1200);
  await page.keyboard.up('w');
  const thrustSpeed = await speedReadout(page);
  expect(thrustSpeed).toBeGreaterThan(launchSpeed + 120);

  // Momentum — no drag while coasting, so the speed holds.
  await page.waitForTimeout(500);
  const coastSpeed = await speedReadout(page);
  expect(Math.abs(coastSpeed - thrustSpeed)).toBeLessThanOrEqual(2);
  await expect(page.locator('.flight-status')).toHaveText('coasting');
});

// e2e-tier because: real key input (Shift+S) through the flight view key handling.
test('Shift+S: the stop command brings the ship to a full stop', async ({ page }) => {
  test.setTimeout(180_000);
  await startPilotAndBuyShip(page);
  await departToFlight(page);

  await stopShip(page);
  expect(await speedReadout(page)).toBe(0);
});

// e2e-tier because: real pointer clicks on the star chart plus the flight-to-landing multi-screen ritual.
test('click a planet to target it; L flies there and lands', async ({ page }) => {
  test.setTimeout(180_000);
  await startPilotAndBuyShip(page);
  await departToFlight(page);

  // The takeoff grace (defect 1 — "ships taking off instantly land"): the
  // ship spawns at a random offset INSIDE the departure planet's radius,
  // moving radially outward, and the landing does not engage on the
  // departure planet until the ship has left the radius. Read the grace
  // state and issue the L command in one evaluate (no engine step between
  // them) so the assertion never races the takeoff drift; a run that loads
  // slowly enough to drift clear skips the check.
  const graceRun = await page.evaluate(() => {
    const stats = window.__boundlessSky.debugStats();
    if (!stats || !stats.takeoffGrace) return false;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', bubbles: true }));
    return true;
  });
  if (graceRun) {
    await expect(page.locator('.flight-message')).toContainText('fly clear of New Boston', { timeout: 10_000 });
  }

  // Fly clear of the radius: thrust and poll the grace state instead of
  // betting on one window — the takeoff heading is random, and the grace
  // lifts the moment the ship is outside the planet's radius.
  await page.keyboard.down('w');
  for (let i = 0; i < 60; i += 1) {
    const grace = await page.evaluate(() => window.__boundlessSky.debugStats()?.takeoffGrace ?? false);
    if (!grace) break;
    await page.waitForTimeout(100);
  }
  await page.keyboard.up('w');

  // Stop so the planet sits still on screen for a reliable click. The ship
  // stopped just outside the radius, so the planet is close by — on screen.
  await stopShip(page);

  // Click the planet — it becomes the target (the reference's orbit-view
  // click sets the flagship's target stellar). Double-clicking a planet
  // lands the same way: the second click of the pair issues the command.
  const planetImg = page.locator('.flight-map image[data-planet-name="New Boston"]');
  await expect(planetImg).toBeVisible({ timeout: 15_000 });
  await planetImg.click({ force: true });
  await expect(page.locator('.flight-target-ring--landing')).toBeVisible();

  // L — the landing autopilot: MoveToPlanet to the target, and the landing
  // engages the moment CanLand() is true.
  await page.keyboard.press('l');

  // The landing sequence runs and the planet menu opens at New Boston.
  // An offer conversation can pop up mid-approach and block the menu until
  // dismissed (issue #42) — walk it while waiting, the buyAndFly idiom from
  // mobile.spec; the assertions below are unchanged.
  const landingDeadline = Date.now() + 60_000;
  while (!(await page.locator('.planet-menu-screen:not(.is-leaving)').isVisible().catch(() => false))) {
    if (Date.now() > landingDeadline) break;
    await dismissVisibleConversation(page);
    await page.waitForTimeout(250);
  }
  await expect(page.locator('.planet-menu-screen:not(.is-leaving)')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.planet-menu-screen:not(.is-leaving) .planet-menu-title')).toHaveText('New Boston');
});

// e2e-tier because: real pointer input on the map overlay and the jump ritual across the system switch.
test('star map: plot a course on the map, then the jump autopilot flies it', async ({ page }) => {
  test.setTimeout(180_000);
  await startPilotAndBuyShip(page);
  await departToFlight(page);
  await stopShip(page);

  // 'm' opens the star map over the flight view (the reference's View star
  // map command, keys.txt 'm').
  await page.keyboard.press('m');
  await expect(page.locator('.map-overlay')).toBeVisible({ timeout: 20_000 });
  // The charted systems: Rutilicus plus everything Visit marked seen.
  await expect(page.locator('.map-ring').first()).toBeVisible();

  // A direct link neighbor: the click plots the course — one jump away, and
  // the banner carries the reference's jump-count wording.
  await page.locator('.map-ring[data-system-name="Arcturus"]').click({ force: true });
  await expect(page.locator('.map-banner')).toContainText('(1 jump away)', { timeout: 10_000 });
  await expect(page.locator('.map-route-error')).toHaveText('');

  // Re-plot to another neighbor — the plan replaces, not appends. An
  // unvisited system's banner reads "unexplored system" (KnowsName), like the
  // reference's.
  await page.locator('.map-ring[data-system-name="Menkent"]').click({ force: true });
  await expect(page.locator('.map-banner')).toContainText('Selected system: unexplored system', { timeout: 10_000 });
  await expect(page.locator('.map-banner')).toContainText('(1 jump away)', { timeout: 10_000 });

  // Close the map ('m') and press J — the engage message (AI.cpp:4934), then
  // the autopilot maneuvers until IsReadyToJump and the ship enters hyperspace.
  await page.keyboard.press('m');
  await expect(page.locator('.map-overlay')).toBeHidden({ timeout: 10_000 });

  // Arm the arrival-flash recorder before the jump. The flash is one-shot and
  // brief: it blooms at the handover and its 0.6 s CSS animation removes it —
  // a presence poll that starts after the switch loop's own round-trips can
  // miss it entirely (the 2026-12-13 flake: the loop caught the switch, the
  // poll found the element already gone). The observer records every
  // .flight-arrival-flash the view adds — DOM evidence that cannot race the
  // flash's lifetime (REQ-0028.5: wait on evidence, not on a window).
  await page.evaluate(() => {
    const w = window as unknown as { __arrivalFlashes?: number };
    w.__arrivalFlashes = 0;
    new MutationObserver((muts) => {
      for (const m of muts) {
        for (const n of m.addedNodes) {
          if (n instanceof Element && n.classList.contains('flight-arrival-flash')) {
            w.__arrivalFlashes = (w.__arrivalFlashes ?? 0) + 1;
          }
        }
      }
    }).observe(document.body, { childList: true, subtree: true });
  });

  await page.keyboard.press('j');
  await expect(page.locator('.flight-message')).toContainText('Engaging autopilot to jump to the Menkent system.', { timeout: 15_000 });

  // The system switch at the end of the 100 entry frames: the flight view
  // rebuilds for Menkent. The loop also watches the flagship group: while
  // the ship is in hyperspace the warp distortion (issue #5, SPEC-0010)
  // puts shear and scale terms on its transform, an opacity below 1 on the
  // group and the warp glow class — the 100 entry frames run ~1.7 s at the
  // 1/60 s step, and the 250 ms poll interval samples them several times
  // over.
  let sawWarpDistortion = false;
  let sawWarpScale = false;
  let sawWarpFade = false;
  let sawWarpGlow = false;
  let sawWarpChroma = false;
  await expect(async () => {
    const kicker = await page.locator('.flight-kicker').allTextContents();
    const ship = page.locator('.flight-ship');
    const transform = await ship.getAttribute('transform');
    if (transform?.includes('skewX(')) sawWarpDistortion = true;
    // The distortion is shear AND scale: the two-argument scale is the warp
    // stretch (the landing's one-argument scale never runs in a jump).
    if (/scale\([\d.]+, [\d.]+\)/.test(transform ?? '')) sawWarpScale = true;
    const opacity = await ship.getAttribute('opacity');
    if (opacity !== null && parseFloat(opacity) < 1) sawWarpFade = true;
    if (await ship.evaluate((el) => el.classList.contains('flight-ship--warp'))) sawWarpGlow = true;
    // The chromatic shift (issue #73 / SPEC-0031): the warp class puts the
    // #warp-chromatic filter on the sprite image — the image's only warp
    // filter (the glow drop-shadow rides the group, not the image).
    const imgFilter = await ship.locator('image').first()
      .evaluate((el) => getComputedStyle(el).filter || 'none');
    if (imgFilter !== 'none') sawWarpChroma = true;
    if (kicker[0] !== 'Menkent — flight') throw new Error('not Menkent yet');
  }).toPass({ timeout: 60_000, intervals: [250] });
  expect(sawWarpDistortion, 'the warp distortion ran during the jump').toBe(true);
  expect(sawWarpScale, 'the warp stretch scaled the hull').toBe(true);
  expect(sawWarpFade, 'the flagship faded while the distortion ran').toBe(true);
  expect(sawWarpGlow, 'the glow class rode the distortion').toBe(true);
  expect(sawWarpChroma, 'the chromatic shift rode the distortion').toBe(true);

  // The TNG-style one-shot arrival flash (issue #73 / SPEC-0031
  // REQ-0031.6): the flash bloomed at the ship as the Menkent arrival view
  // opened (the handover the loop just completed) — the recorder armed
  // before the jump logged it (REQ-0028.5 evidence: the recorded count, not
  // a presence poll, states the bloom, so the flash's brief lifetime cannot
  // race the assertion). Its absence now confirms the one-shot release (it
  // is a flash, not a persistent element, and not an expanding ring — no
  // pop-ring).
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __arrivalFlashes?: number }).__arrivalFlashes ?? -1), {
      timeout: 5_000,
      message: 'the arrival flash bloomed at the Menkent handover',
    })
    .toBe(1);
  await expect(page.locator('.flight-arrival-flash')).toHaveCount(0, { timeout: 5_000 });

  // The arrival: the ship exits hyperspace at the exit velocity — coasting.
  await expect(page.locator('.flight-status')).toHaveText('coasting', { timeout: 20_000 });

  // The exit deceleration relaxes the distortion; once the phase ends the
  // transform is back to translate + rotate, without the warp terms, and
  // the fade and the glow class are off.
  await expect(async () => {
    const ship = page.locator('.flight-ship');
    const transform = await ship.getAttribute('transform');
    if (transform?.includes('skewX(')) throw new Error('the warp distortion is still running');
    if ((await ship.getAttribute('opacity')) !== null) throw new Error('the fade is still on');
    if (await ship.evaluate((el) => el.classList.contains('flight-ship--warp'))) throw new Error('the glow class is still on');
  }).toPass({ timeout: 20_000, intervals: [250] });
});

// e2e-tier because: real key input — the flight view key bindings under pressed and held keys.
test('Space and R are not jump keys; J still jumps', async ({ page }) => {
  test.setTimeout(180_000);
  await startPilotAndBuyShip(page);
  await departToFlight(page);
  await stopShip(page);

  // keys.txt binds no key to Space (no SDLK_SPACE entry) and binds 'r' to
  // "Select nearest hostile ship" (keys.txt:16), not to the jump. A stray
  // Space used to engage the jump autopilot (issue #10): with no course
  // plotted it warped to the facing-nearest neighbor or opened the map.
  const nothingHappens = async () => {
    await expect(page.locator('.flight-message')).not.toContainText('Engaging autopilot');
    await expect(page.locator('.flight-status')).toHaveText('stopped');
    await expect(page.locator('.map-overlay')).toBeHidden();
  };
  const kickerBefore = await page.locator('.flight-kicker').allTextContents();

  await page.keyboard.press(' ');
  // The facing-nearest path is async (universe load) — give a stray engage
  // the same window before calling it inert.
  await page.waitForTimeout(1500);
  await nothingHappens();
  expect(await page.locator('.flight-kicker').allTextContents()).toEqual(kickerBefore);

  await page.keyboard.press('r');
  await page.waitForTimeout(1500);
  await nothingHappens();
  expect(await page.locator('.flight-kicker').allTextContents()).toEqual(kickerBefore);

  // J still engages the jump: plot a course on the star map, close it,
  // press J — the engage message (AI.cpp:4934).
  await page.keyboard.press('m');
  await expect(page.locator('.map-overlay')).toBeVisible({ timeout: 20_000 });
  await page.locator('.map-ring[data-system-name="Arcturus"]').click({ force: true });
  await expect(page.locator('.map-banner')).toContainText('(1 jump away)', { timeout: 10_000 });
  await page.keyboard.press('m');
  await expect(page.locator('.map-overlay')).toBeHidden({ timeout: 10_000 });
  await page.keyboard.press('j');
  await expect(page.locator('.flight-message')).toContainText('Engaging autopilot to jump to the Arcturus system.', { timeout: 15_000 });
});

// The load-time placeholder stand-ins (issue #6 / SPEC-0009 — a delivery
// mitigation, not reference behaviour: the reference serves content from
// local disk, so its sprites appear effectively instantly and it has no
// placeholder state). Two journeys: the stand-ins hold the sky while the
// sprites never arrive, and they swap out once the sprites load.

// e2e-tier because: content serving — every /content image fetch is aborted and the stand-ins must hold.
test('sprite placeholders: a system whose sprites never arrive still reads as a system', async ({ page }) => {
  test.setTimeout(180_000);
  await startPilotAndBuyShip(page);
  // Block every content image from here on: the flight view's sprites all
  // fail — the issue's "the sprite may never arrive" (REQ-0009.3).
  await page.route('**/content/images/**', (route) => route.abort());
  await departToFlight(page);

  // A dark disc stands in for each stellar body (REQ-0009.1)...
  await expect(page.locator('.flight-map circle.flight-placeholder').first()).toBeVisible({ timeout: 15_000 });
  // ...and the flagship carries its relation-coloured glow (REQ-0009.4).
  await expect(page.locator('.flight-ship .flight-glow')).toBeVisible();

  // A spawned traffic ship's glow stands in for its blocked sprite. The
  // fleet tick and catalog load after the flight view appears (the
  // traffic-combat test's wait).
  await page.waitForTimeout(2500);
  const spawned = await page.evaluate(() => window.__boundlessSky.spawnSwarm(3, 'Pirate', true));
  expect(spawned).toBe(true);
  await expect(page.locator('.flight-traffic .flight-glow').first()).toBeVisible({ timeout: 15_000 });

  // Persistent failure: the stand-ins stay — no empty sky.
  await page.waitForTimeout(2000);
  await expect(page.locator('.flight-map circle.flight-placeholder').first()).toBeVisible();
  await expect(page.locator('.flight-ship .flight-glow')).toBeVisible();
  await expect(page.locator('.flight-traffic .flight-glow').first()).toBeVisible();
});

// e2e-tier because: real image loads from the content routes — the stand-ins swap once the sprites arrive.
test('sprite placeholders: the stand-ins swap out once the sprites load', async ({ page }) => {
  test.setTimeout(180_000);
  await startPilotAndBuyShip(page);
  // Delay every content image by several seconds: the flight view builds
  // with the sprites pending, so the stand-ins are up first, then swap out
  // on load (REQ-0009.2, REQ-0009.4). The delay is generous so the
  // stand-in assertions below run well inside the pending window even when
  // the suite's parallel workers load the machine. The deadline is SHARED by
  // every request: a ship sprite resolves through its spelling chain
  // (shuttle.png's misses walk to shuttle=0.png on the fourth try), and a
  // per-request delay multiplies the chain — four 10 s hops pushed the
  // flagship's load to ~40 s, past the swap window's edge (the 2026-12-13
  // flake). One deadline keeps the premise — pending at build, swapping
  // after — and lets the chain resolve as soon as the window opens.
  let releaseAt = 0;
  await page.route('**/content/images/**', async (route) => {
    if (releaseAt === 0) releaseAt = Date.now() + 10_000;
    const remaining = releaseAt - Date.now();
    if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
    await route.continue();
  });
  await departToFlight(page);

  // The stand-ins are up while the sprites are pending...
  await expect(page.locator('.flight-map circle.flight-placeholder').first()).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.flight-ship .flight-glow')).toBeVisible();

  // ...and every body stand-in and the flagship glow are gone once the
  // sprites have loaded (the real sprite takes over).
  await expect(page.locator('.flight-map circle.flight-placeholder')).toHaveCount(0, { timeout: 30_000 });
  await expect(page.locator('.flight-ship .flight-glow')).toHaveCount(0, { timeout: 30_000 });
});

// Escape in flight opens the ships menu — paused, over the flight view,
// state intact on close (issue #28 / SPEC-0015). The reference binds Esc
// to its main menu; the owner chose the ships menu (issue #28) — the
// journey pins the port's behaviour.
// e2e-tier because: real key input (Escape) and the flight-to-ships-menu-to-flight multi-screen ritual.
test('Escape in flight opens the ships menu, paused; closing returns to the same flight', async ({ page }) => {
  test.setTimeout(180_000);
  await startPilotAndBuyShip(page);
  await departToFlight(page);

  // Coast with momentum: thrust past the takeoff drift, release.
  await page.keyboard.down('w');
  await page.waitForTimeout(1200);
  await page.keyboard.up('w');
  const coastSpeed = await speedReadout(page);
  expect(coastSpeed).toBeGreaterThan(0);
  await expect(page.locator('.flight-status')).toHaveText('coasting');

  // Escape — the ships menu opens over the flight view: the flight screen
  // stays mounted, and the planet menu (the pre-fix destination) never
  // appears.
  await page.keyboard.press('Escape');
  const menu = page.locator('.flight-screen .playerinfo-screen');
  await expect(menu).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('.planet-menu-screen')).toHaveCount(0);

  // Paused: the coasting ship holds still — position and speed both frozen
  // while the menu is open (the coast would move the ship; the HUD holds).
  const ship = page.locator('.flight-ship');
  const frozen = await ship.getAttribute('transform');
  await page.waitForTimeout(1200);
  expect(await ship.getAttribute('transform')).toBe(frozen);
  expect(await speedReadout(page)).toBe(coastSpeed);

  // Escape closes the menu — the overlay takes the keyboard.
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();

  // The same flight resumes: no catch-up burst — the speed is the pause
  // speed, the ship moves again (the coast resumed), and the controls
  // respond.
  expect(Math.abs((await speedReadout(page)) - coastSpeed)).toBeLessThanOrEqual(2);
  await page.waitForTimeout(600);
  expect(await ship.getAttribute('transform')).not.toBe(frozen);

  // The on-screen Esc button mirrors the key; Done closes the menu. The
  // label states the destination (the relabel off "Abort" — the old label
  // described the old planet-menu destination). No cargo door in flight —
  // the footer carries Done alone.
  await expect(page.locator('.flight-button--ships')).toContainText('Ships');
  await page.locator('.flight-button--ships').click();
  await expect(menu).toBeVisible({ timeout: 10_000 });
  await expect(menu.locator('.playerinfo-cargo')).toHaveCount(0);
  await page.locator('.playerinfo-done').click();
  await expect(menu).toBeHidden();
  await expect(page.locator('.flight-screen')).toBeVisible();
});

// The warp interlude (issue #30 / SPEC-0026 — beyond the reference: the
// reference's jump runs straight through). The owner's break: when the entry
// frames complete, a 5-second countdown opens over the looping warp effect;
// Space or a click keeps the warp looping (the Linger semantics,
// owner-confirmed 2026-12-09); the ships menu (#28's surface) opens paused
// over the break; expiry runs the system switch as before.
// e2e-tier because: the jump multi-screen ritual — countdown, Linger and the ships menu mid-jump on the live loop.
test('the warp interlude breaks the jump: countdown, Linger, ships menu, then the switch', async ({ page }) => {
  test.setTimeout(240_000);
  await startPilotAndBuyShip(page);
  await departToFlight(page);
  await stopShip(page);

  // Plot a course to a direct neighbour and engage the jump (the same flow
  // as the star-map test).
  await page.keyboard.press('m');
  await expect(page.locator('.map-overlay')).toBeVisible({ timeout: 20_000 });
  await page.locator('.map-ring[data-system-name="Arcturus"]').click({ force: true });
  await expect(page.locator('.map-banner')).toContainText('(1 jump away)', { timeout: 10_000 });
  await page.keyboard.press('m');
  await expect(page.locator('.map-overlay')).toBeHidden({ timeout: 10_000 });
  await page.keyboard.press('j');
  await expect(page.locator('.flight-message')).toContainText('Engaging autopilot to jump to the Arcturus system.', { timeout: 15_000 });

  // REQ-0026.1: the interlude opens when the 100 entry frames complete —
  // the countdown overlay shows over the looping warp effect. The maneuver
  // phase runs first, so the poll is generous.
  const interlude = page.locator('.warp-interlude');
  const countdown = page.locator('.warp-interlude-countdown');
  await expect(interlude).toBeVisible({ timeout: 90_000 });
  await expect(countdown).toHaveText(/^\d\.\d$/);
  // REQ-0026.4: the procedural ring layer — three staggered CSS rings, no
  // asset behind them.
  await expect(page.locator('.warp-interlude-ring')).toHaveCount(3);

  // REQ-0026.2 (Space Linger): let the countdown run down, press Space — the
  // countdown restarts near full and the warp keeps looping.
  await expect(async () => {
    const value = parseFloat((await countdown.textContent()) ?? '0');
    if (!(value < 4.5)) throw new Error('the countdown has not run down yet');
  }).toPass({ timeout: 10_000, intervals: [100] });
  await page.keyboard.press(' ');
  await expect(async () => {
    const value = parseFloat((await countdown.textContent()) ?? '0');
    if (!(value >= 4.5)) throw new Error('Space did not restart the countdown');
  }).toPass({ timeout: 5_000, intervals: [50] });

  // REQ-0026.2 (click Linger): let it run down again, click the map — the
  // countdown restarts as well.
  await expect(async () => {
    const value = parseFloat((await countdown.textContent()) ?? '0');
    if (!(value < 4.5)) throw new Error('the countdown has not run down yet');
  }).toPass({ timeout: 10_000, intervals: [100] });
  await page.locator('.flight-map').click({ position: { x: 40, y: 40 }, force: true });
  await expect(async () => {
    const value = parseFloat((await countdown.textContent()) ?? '0');
    if (!(value >= 4.5)) throw new Error('the click did not restart the countdown');
  }).toPass({ timeout: 5_000, intervals: [50] });

  // REQ-0026.5/.6: the ships menu (#28's surface) opens paused over the
  // interlude — the countdown holds while it is open, and Escape closes it
  // back to the break. Fleet-config view/arrange only: no cargo door in
  // flight (the footer carries Done alone, as #28 decided).
  await page.keyboard.press('Escape');
  const menu = page.locator('.playerinfo-screen');
  await expect(menu).toBeVisible({ timeout: 10_000 });
  await expect(menu.locator('.playerinfo-cargo')).toHaveCount(0);
  const held = await countdown.textContent();
  await page.waitForTimeout(600);
  expect(await countdown.textContent(), 'the countdown holds while the menu is open').toBe(held);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden({ timeout: 10_000 });

  // REQ-0026.3: no more Linger — the countdown runs out and the system
  // switch runs: the destination view builds, then the exit deceleration.
  await expect(async () => {
    const kicker = await page.locator('.flight-kicker').allTextContents();
    if (kicker[0] !== 'Arcturus — flight') throw new Error('not Arcturus yet');
  }).toPass({ timeout: 30_000, intervals: [250] });
  await expect(page.locator('.flight-status')).toHaveText('coasting', { timeout: 20_000 });
  // The interlude overlay left with the departure screen — the arrival
  // view's own overlay stays hidden (the arrival spawns mid-warp: the exit
  // phase runs, no interlude of its own).
  await expect(page.locator('.warp-interlude:visible')).toHaveCount(0);
});

// Saving during warp (issue #30 / SPEC-0026 REQ-0026.7 — the owner's
// decision 2026-12-10: refuse with a clear message, not the corrupted-save
// alternative). The Menu button over an interrupted jump keeps the game's
// warp state (Game.inWarp survives the flight view's unmount — the save is
// refused in that limbo too), so the refusal reads in the menu's status.
// e2e-tier because: real clicks and keys during warp; the refusal is read from the browser localStorage registry.
test('saving during warp is refused with a clear message', async ({ page }) => {
  test.setTimeout(240_000);
  await startPilotAndBuyShip(page);
  await departToFlight(page);
  await stopShip(page);

  await page.keyboard.press('m');
  await expect(page.locator('.map-overlay')).toBeVisible({ timeout: 20_000 });
  await page.locator('.map-ring[data-system-name="Arcturus"]').click({ force: true });
  await expect(page.locator('.map-banner')).toContainText('(1 jump away)', { timeout: 10_000 });
  await page.keyboard.press('m');
  await expect(page.locator('.map-overlay')).toBeHidden({ timeout: 10_000 });
  await page.keyboard.press('j');
  await expect(page.locator('.flight-message')).toContainText('Engaging autopilot to jump to the Arcturus system.', { timeout: 15_000 });

  // Wait for the interlude — the comfortable window over the warp.
  await expect(page.locator('.warp-interlude')).toBeVisible({ timeout: 90_000 });

  // Menu → Save Game: the save is refused, and the message says why. The
  // registry is read before and after — the refusal writes no slot.
  const registryBefore = await page.evaluate(() => window.localStorage.getItem('boundless-sky:save-slots'));
  await page.locator('.flight-menu-button').click();
  await expect(page.locator('.menu-screen')).toBeVisible({ timeout: 15_000 });
  await page.locator('.menu-button--save').click();
  await expect(page.locator('.menu-status')).toContainText('You cannot save while in warp', { timeout: 10_000 });
  const registryAfter = await page.evaluate(() => window.localStorage.getItem('boundless-sky:save-slots'));
  expect(registryAfter, 'the refusal wrote a slot').toBe(registryBefore);
});
