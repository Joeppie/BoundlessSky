// tier: full
import { test, expect, type Page } from '@playwright/test';

// The captain's self-repair end to end (issue #33 / SPEC-0023): the disabled
// latch, the slow hull rise, the no-thrust suppression and control's return —
// the wiring the unit tests hold at behavior level
// (src/game/CaptainRepair.test.ts). The debug surface latches the state the
// damage path produces (debugDisablePlayer — the hull seeded below the
// threshold, the checkDisabledTransition latch a hit's disable transition
// rides), deterministically: the live-fire path is racy, one big hit can
// carry the hull from above the threshold straight below zero.
//
// The repair runs at the fixed slow rate (2 hull points per second): the
// Shuttle's band — hull 243 up to the clamp's 366 — takes about a minute, so
// the test carries a generous timeout and the recovery wait polls the flag.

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

  await expect(page.locator('.shipyard-screen')).toBeVisible({ timeout: 15_000 });
  await page.locator('.shipyard-card').first().click();
  await page.locator('.shipyard-buy').click();
  // The buy confirmation (SPEC-0048) — its OK steps into the name panel.
  await page.locator('.shipyard-confirm-ok').click();
  await expect(page.locator('.shipyard-name-input')).toBeVisible();
  await page.locator('.shipyard-name-input').fill('Watchful');
  await page.locator('.shipyard-name-confirm').click();

  await expect(page.locator('.shipyard-screen')).toBeVisible();
  await page.locator('.shipyard-leave').click();

  // Accept the first quest — walk the conversation (the bounded iteration
  // count is only a backstop against an endless walk; quests differ in
  // conversation length, issue #44).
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
    await page.waitForTimeout(150);
  }
  expect(finished, 'the quest conversation never reached [done]').toBe(true);

  await expect(page.locator('.planet-menu-screen:not(.is-leaving)')).toBeVisible({ timeout: 15_000 });
}

async function departToFlight(page: Page) {
  await page.locator('.planet-menu-depart').click();
  await expect(page.locator('.flight-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.flight-hud')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.flight-status')).toHaveText('coasting', { timeout: 15_000 });
}

async function stats(page: Page) {
  return page.evaluate(() => window.__boundlessSky.debugStats());
}

// e2e-tier because: the repair runs on the live flight loop at the fixed slow rate; the wait polls the live state.
test('disabled → the captain slowly repairs the hull → recovered', async ({ page }) => {
  test.setTimeout(240_000);
  await startPilotAndBuyShip(page);
  await departToFlight(page);

  // The latch (REQ-0023.1): the hull seeds below the threshold and the ship
  // goes disabled — the state a pirate volley leaves behind.
  const latched = await page.evaluate(() => window.__boundlessSky.debugDisablePlayer());
  expect(latched).toBe(true);
  let s = await stats(page);
  expect(s.playerDisabled).toBe(true);
  expect(s.playerHull).toBeLessThan(s.playerMinimumHull);

  // The readout (REQ-0023.7): the existing status line carries it — no new
  // surface, no game message.
  await expect(page.locator('.flight-status')).toContainText('disabled', { timeout: 5_000 });

  // The hull rises at the fixed rate (REQ-0023.4): 2 per second, so three
  // seconds of repair land well past three points.
  const hullAt = s.playerHull;
  await page.waitForTimeout(3_000);
  s = await stats(page);
  expect(s.playerDisabled).toBe(true);
  expect(s.playerHull).toBeGreaterThan(hullAt + 3);

  // No thrust while disabled (REQ-0023.2/.3): the held key commands nothing;
  // the speed bleeds off under drag instead of climbing.
  const speedAt = s.playerSpeed;
  await page.keyboard.down('w');
  await page.waitForTimeout(1_500);
  await page.keyboard.up('w');
  s = await stats(page);
  expect(s.playerSpeed).toBeLessThanOrEqual(speedAt);

  // The repair completes (REQ-0023.5): at the target — the repair-to-
  // undisable clamp, 1.5 × the threshold — the disabled state clears.
  await page.waitForFunction(
    () => !window.__boundlessSky.debugStats().playerDisabled,
    undefined,
    { timeout: 200_000 },
  );
  s = await stats(page);
  expect(s.playerDisabled).toBe(false);
  expect(s.playerHull).toBeGreaterThanOrEqual(1.5 * s.playerMinimumHull);

  // Control returns (REQ-0023.2): the same held thrust accelerates again.
  const speedAfter = s.playerSpeed;
  await page.keyboard.down('w');
  await page.waitForTimeout(1_500);
  await page.keyboard.up('w');
  s = await stats(page);
  expect(s.playerSpeed).toBeGreaterThan(speedAfter);
});