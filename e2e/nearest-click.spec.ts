// tier: fast
import { test, expect, type Page } from '@playwright/test';

// The missed click snaps to the nearest targetable (SPEC-0036): a click ~80 px
// off the debug-spawned ship — inside the ~100 px reach, outside the sprite —
// targets it. The pick math and the camera inversion are unit-pinned
// (FlightScreen.test.ts); this proves the click plumbing on a real browser.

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

// Spawn one debug target (the retry pattern target-status.spec.ts uses — the
// catalog can lag the flight view's first frames). The test does NOT target
// it by name: the click under test is what must do the targeting.
async function spawnTarget(page: Page): Promise<string> {
  let name: string | null = null;
  for (let i = 0; i < 20 && name === null; i += 1) {
    name = await page.evaluate(
      () => (window as never as { __boundlessSky: { debugSpawnOrderTarget(g: string, o: unknown): string | null } }).__boundlessSky.debugSpawnOrderTarget('Pirate', {}),
    );
    if (name === null) await page.waitForTimeout(500);
  }
  expect(name, 'the debug target spawned').not.toBeNull();
  return name!;
}

// e2e-tier because: the snap's click plumbing — a real click on the SVG, the camera transform in the browser — is browser-bound; the pick math is unit-pinned.
test('a click just off a ship targets it', async ({ page }) => {
  await bootToFlight(page);
  const name = await spawnTarget(page);

  // The click point: 80 px from the ship toward the screen centre — inside
  // the 100 px reach, outside the sprite, and the centre side is the empty
  // side of the field.
  const point = await page.evaluate((n) => {
    const pos = (window as never as { __boundlessSky: { debugShipScreenPosition(n: string): { x: number; y: number } | null } }).__boundlessSky.debugShipScreenPosition(n);
    const svg = document.querySelector('.flight-map') as SVGSVGElement;
    const rect = svg.getBoundingClientRect();
    const dx = rect.width / 2 - pos.x;
    const dy = rect.height / 2 - pos.y;
    const len = Math.hypot(dx, dy) || 1;
    return {
      x: rect.left + pos.x + (dx / len) * 80,
      y: rect.top + pos.y + (dy / len) * 80,
    };
  }, name);
  await page.mouse.click(point.x, point.y);

  // The ship's own click path ran: the status cluster shows while the ship is
  // locked, carrying its name (the poll reads the group's display — the
  // cluster's show/hide mechanism).
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const g = document.querySelector('.flight-target-status');
          return g ? getComputedStyle(g).display !== 'none' : false;
        }),
      { timeout: 5_000, message: 'the snap targeted the ship — the cluster shows' },
    )
    .toBe(true);
  await expect(page.locator('.flight-target-status-name')).toHaveText(name);
});