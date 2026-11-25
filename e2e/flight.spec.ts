import { test, expect, type Page } from '@playwright/test';

// The flight view — Depart opens it, landing and warp both work, and the real
// destination systems are used. Driving the whole flow reuses the same start
// steps as the full-flow test.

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

  await expect(page.locator('.arrival-screen')).toBeVisible({ timeout: 15_000 });
  await page.locator('.arrival-continue').click();
  await expect(page.locator('.planet-menu-screen')).toBeVisible({ timeout: 15_000 });

  // Buy a Shuttle.
  await page.locator('.planet-menu-shipyard').click();
  await expect(page.locator('.shipyard-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.shipyard-card')).toHaveCount(3, { timeout: 15_000 });
  await page.locator('.shipyard-card').first().click();
  await page.locator('.shipyard-buy').click();
  await expect(page.locator('.shipyard-name-input')).toBeVisible();
  await page.locator('.shipyard-name-input').fill('Watchful');
  await page.locator('.shipyard-name-confirm').click();

  // Accept the first quest — walk the choices in order.
  await expect(page.locator('.conversation-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.conversation-choice').first()).toBeVisible({ timeout: 15_000 });
  await page.locator('.conversation-choice').first().click();
  await expect(page.locator('.conversation-choice').first()).toBeVisible({ timeout: 15_000 });
  await page.locator('.conversation-choice').first().click();
  await expect(page.locator('.conversation-choice').first()).toBeVisible({ timeout: 15_000 });
  await page.locator('.conversation-choice').first().click();
  await expect(page.locator('.conversation-done')).toBeVisible({ timeout: 15_000 });
  await page.locator('.conversation-done').click();

  await expect(page.locator('.arrival-screen')).toBeVisible({ timeout: 15_000 });
  await page.locator('.arrival-continue').click();
  await expect(page.locator('.planet-menu-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.planet-menu-title')).toHaveText('New Boston');
}

test('fly to a point: the autopilot drives the ship there', async ({ page }) => {
  test.setTimeout(180_000);
  await startPilotAndBuyShip(page);

  await page.locator('.planet-menu-depart').click();
  await expect(page.locator('.flight-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.flight-hud')).toBeVisible({ timeout: 20_000 });

  // The ship launches from the planet at 1 u/step (the reference's takeoff).
  await expect(page.locator('.flight-status')).toHaveText('coasting', { timeout: 15_000 });

  // Right-click — set a move target ~250 world units away.
  const mapBox = await page.locator('.flight-map').boundingBox();
  expect(mapBox).not.toBeNull();
  const cx = mapBox!.x + mapBox!.width / 2;
  const cy = mapBox!.y + mapBox!.height / 2;
  await page.mouse.click(cx + 200, cy - 200, { button: 'right' });

  // The autopilot drives the ship toward the marker — the status changes.
  await expect(page.locator('.flight-status')).not.toHaveText('stopped', { timeout: 30_000 });

  // The ship converges on the target and comes to a stop.
  await expect(page.locator('.flight-status')).toHaveText('stopped', { timeout: 90_000 });

  // Esc aborts back to the planet menu at New Boston.
  await page.keyboard.press('Escape');
  await expect(page.locator('.planet-menu-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.planet-menu-title')).toHaveText('New Boston');
});

test('click the planet: the ship flies to it and auto-lands', async ({ page }) => {
  test.setTimeout(180_000);
  await startPilotAndBuyShip(page);

  await page.locator('.planet-menu-depart').click();
  await expect(page.locator('.flight-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.flight-hud')).toBeVisible({ timeout: 20_000 });

  // Click the planet sprite — the autopilot drives the ship to it and the
  // reference's auto-LAND engages (the ship is already slow and over it).
  const planetImg = page.locator('.flight-map image[data-planet-name="New Boston"]');
  await expect(planetImg).toBeVisible({ timeout: 15_000 });
  // The ship launches and drifts, so the planet image is always moving —
  // click regardless of stability.
  await planetImg.click({ force: true });

  // Auto-land — the flow returns to the planet menu at New Boston.
  await expect(page.locator('.planet-menu-screen:not(.is-leaving)')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.planet-menu-screen:not(.is-leaving) .planet-menu-title')).toHaveText('New Boston');
});

test('warp to the next system: real destination from the neighbors', async ({ page }) => {
  test.setTimeout(180_000);
  await startPilotAndBuyShip(page);

  await page.locator('.planet-menu-depart').click();
  await expect(page.locator('.flight-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.flight-controls')).toBeVisible({ timeout: 20_000 });

  // The ship launched at 1 u/step — wait for the scene to load, then fly it
  // near the spawn so it comes to a stop (the reference's warp gate: the ship
  // must travel at or below the jump speed).
  await expect(page.locator('.flight-status')).toHaveText('coasting', { timeout: 20_000 });
  const mapBox = await page.locator('.flight-map').boundingBox();
  const cx = mapBox!.x + mapBox!.width / 2;
  const cy = mapBox!.y + mapBox!.height / 2;
  await page.mouse.click(cx + 4, cy + 4, { button: 'right' });
  await expect(page.locator('.flight-status')).toHaveText('stopped', { timeout: 60_000 });

  await expect(page.locator('.flight-button--warp')).toBeEnabled({ timeout: 15_000 });
  await page.locator('.flight-button--warp').click();

  // The picker lists real jump neighbors — Arcturus and Menkent have named planets.
  await expect(page.locator('.flight-warp-button').first()).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.flight-warp-button', { hasText: 'New Greenland' })).toBeVisible();

  // Warp — the flow jumps to Arcturus and lands on New Greenland.
  await page.locator('.flight-warp-button', { hasText: 'New Greenland' }).click();
  await expect(page.locator('.flight-jump-title')).toBeVisible({ timeout: 15_000 });
  // The old screen fades out, then the destiny flight view replaces it.
  await expect(async () => {
    const count = await page.locator('.flight-screen').count();
    const kicker = await page.locator('.flight-kicker').allTextContents();
    if (count !== 1) throw new Error('transition in flight');
    if (kicker[0] !== 'Arcturus — flight') throw new Error('not Arcturus yet');
  }).toPass({ timeout: 30_000, intervals: [250] });

  // The ship spawns at New Greenland, slow — Land it.
  await expect(page.locator('.flight-button--land')).toBeEnabled({ timeout: 20_000 });
  await page.locator('.flight-button--land').click();

  // The planet menu shows New Greenland — the real spec from map planets.txt.
  await expect(page.locator('.planet-menu-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.planet-menu-title')).toHaveText('New Greenland');
});
