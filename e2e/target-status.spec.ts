// tier: full
import { test, expect, type Page } from '@playwright/test';

// The target status cluster (SPEC-0035 REQ-0035.2): locking a ship shows its
// name, model and government with proportional shields/hull rings below the
// radar, and the disposition line (SPEC-0037 REQ-0037.1). The unit tests hold
// the gauge math (FlightScreen.test.ts's targetStatusRingDash) and the
// disposition ladder (targetDisposition); this proves the wiring on a
// debug-spawned target — the same surface the ship-orders and traffic-combat
// specs use.

async function bootToFlight(page: Page): Promise<void> {
  await page.goto('/');
  await page.locator('.menu-screen .menu-button--primary').click();
  await page.locator('.startconditions-row').first().click();
  await page.locator('.startconditions-button--start').click();
  await page.locator('.conversation-name-input').first().fill('Order');
  await page.locator('.conversation-name-input').nth(1).fill('Test');
  await page.locator('.conversation-name-confirm').click();
  await page.locator('.conversation-done').last().click();
  await page.locator('.shipyard-screen').waitFor({ timeout: 30_000 });
  await page.locator('.shipyard-card', { hasText: 'Sparrow' }).click();
  await page.locator('.shipyard-buy').click();
  // The buy confirmation (SPEC-0048) — its OK steps into the name panel.
  await page.locator('.shipyard-confirm-ok').click();
  await page.locator('.shipyard-name-input').fill('Verity');
  await page.locator('.shipyard-name-confirm').click();
  await page.locator('.shipyard-leave').click();
  await page.waitForTimeout(900);
  for (let i = 0; i < 14; i += 1) {
    const vis = page.locator('.screen.is-visible.conversation-screen');
    if (await vis.count() === 0) break;
    const done = vis.locator('.conversation-done');
    const choices = vis.locator('.conversation-choice');
    if (await done.count() > 0 && await done.last().isVisible().catch(() => false)) { await done.last().click(); await page.waitForTimeout(500); continue; }
    if (await choices.count() > 0) { await choices.first().click(); await page.waitForTimeout(400); continue; }
    break;
  }
  await page.locator('.planet-menu-depart').click();
  await page.locator('.flight-screen').waitFor({ timeout: 30_000 });
  // The fleet tick and catalog load after the flight view appears.
  await page.waitForTimeout(2500);
}

// Spawn one debug target of the government and target it by name. The
// catalog can lag the flight view's first frames — the spawn retries.
async function spawnAndTarget(page: Page, government: string): Promise<string> {
  let name: string | null = null;
  for (let i = 0; i < 20 && name === null; i += 1) {
    name = await page.evaluate(
      (g) => (window as never as { __boundlessSky: { debugSpawnOrderTarget(g: string, o: unknown): string | null } }).__boundlessSky.debugSpawnOrderTarget(g, {}),
      government,
    );
    if (name === null) await page.waitForTimeout(500);
  }
  expect(name, 'the debug target spawned').not.toBeNull();
  const targeted = await page.evaluate(
    (n) => (window as never as { __boundlessSky: { debugTargetShipByName(n: string): boolean } }).__boundlessSky.debugTargetShipByName(n),
    name!,
  );
  expect(targeted, 'the debug target targeted').toBe(true);
  return name!;
}

// e2e-tier because: the cluster is a DOM/SVG overlay riding the live lock, so its show/hide and text are browser-bound (the gauge math is unit-pinned).
test('locking a ship shows its status cluster below the radar', async ({ page }) => {
  await bootToFlight(page);
  const name = await spawnAndTarget(page, 'Pirate');

  // The cluster shows (its display flips off none when a ship locks) with the
  // locked ship's name. The poll reads the group's own display style — the
  // cluster's show/hide mechanism — rather than a locator-visibility guess.
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const g = document.querySelector('.flight-target-status');
          return g ? getComputedStyle(g).display !== 'none' : false;
        }),
      { timeout: 5_000, message: 'the cluster shows while a ship is locked' },
    )
    .toBe(true);
  await expect(page.locator('.flight-target-status-name')).toHaveText(name);
  // The disposition line (SPEC-0037): the Pirate government's reputation
  // with the player is -10 — the word reads HOSTILE in the hostile red.
  await expect(page.locator('.flight-target-status-disposition')).toHaveText('HOSTILE');
  const dispositionClass = await page.locator('.flight-target-status-disposition').getAttribute('class');
  expect(dispositionClass, 'the disposition word carries the hostile colour').toContain(
    'flight-target-status-disposition--hostile',
  );
  // The shields and hull rings carry a proportional dash array.
  const shieldsDash = await page.locator('.flight-target-status-ring--shields').getAttribute('stroke-dasharray');
  const hullDash = await page.locator('.flight-target-status-ring--hull').getAttribute('stroke-dasharray');
  expect(shieldsDash, 'the shields ring has a dash array').toBeTruthy();
  expect(hullDash, 'the hull ring has a dash array').toBeTruthy();
  expect(shieldsDash!.split(' ')[0]).not.toBe('0.00');
});