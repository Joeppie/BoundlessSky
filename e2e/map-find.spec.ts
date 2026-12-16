// tier: fast
import { test, expect, type Page } from '@playwright/test';

// The star map's Find facility and the planet-service listing (SPEC-0049 —
// the owner's ask 2026-12-16: "see where a ship can be bought, or an
// outfit"). The matching logic is pinned in src/ui/MapScreen.test.ts; this
// file drives the browser-bound surface: the search field's key routing
// (the map's close key must not fire while the field is typed into) and the
// find → select → listing flow.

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
  // it, else click the first choice (issue #44 — quests differ in length).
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
}

async function departToFlight(page: Page) {
  await page.locator('.planet-menu-depart').click();
  await expect(page.locator('.flight-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.flight-hud')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.flight-status')).toHaveText('coasting', { timeout: 15_000 });
}

async function stopShip(page: Page) {
  await page.keyboard.down('Shift');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.up('Shift');
  await expect(page.locator('.flight-status')).toHaveText('stopped', { timeout: 20_000 });
}

// e2e-tier because: key routing into the map's search field — the map's close key must not fire while the field holds focus — real keyboard input through the app's window keydown router.
test('star map find: search a planet, see its system and its ships and outfits (SPEC-0049)', async ({ page }) => {
  test.setTimeout(150_000);
  await startPilotAndBuyShip(page);
  await departToFlight(page);
  await stopShip(page);

  // 'm' opens the star map over the flight view.
  await page.keyboard.press('m');
  await expect(page.locator('.map-overlay')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.map-ring').first()).toBeVisible();

  // Click a direct link neighbor: the selection moves to Arcturus (the
  // banner carries its name — the intro quest's destination charts it, or
  // the name reads "unexplored system"; either way the selection moved off
  // the current system) and the detail listing shows its planet, New
  // Greenland, which carries no shipyard or outfitter (no service tags).
  await page.locator('.map-ring[data-system-name="Arcturus"]').click({ force: true });
  await expect(page.locator('.map-banner')).toContainText('Arcturus', { timeout: 10_000 });
  await expect(page.locator('.map-detail-title')).toHaveText('Arcturus', { timeout: 10_000 });
  await expect(page.locator('.map-detail-planet', { hasText: 'New Greenland' })).toBeVisible();
  await expect(page.locator('.map-detail-service')).toHaveCount(0);

  // 'f' focuses the search field (the reference's Find key, MapPanel.cpp:808).
  await page.keyboard.press('f');
  await expect(page.locator('.map-find-input')).toBeFocused({ timeout: 5_000 });

  // The typing guard: the map's close key 'd' typed into the field does not
  // close the map (SPEC-0049.5) — without the guard the overlay would be
  // gone by the next line.
  await page.keyboard.press('d');
  await expect(page.locator('.map-overlay')).toBeVisible();

  // Find "new boston" (lowercase — the reference's Format::Search is
  // case-insensitive): the planet match selects its system, Rutilicus (the
  // current system — the banner carries its name again), and the listing
  // shows New Boston with its Shipyard and Outfitter rows (SPEC-0049.1/.4).
  await page.locator('.map-find-input').fill('new boston');
  await page.locator('.map-find', { hasText: 'Find' }).locator('button').click();
  await expect(page.locator('.map-banner')).toHaveText('Selected system: Rutilicus', { timeout: 10_000 });
  await expect(page.locator('.map-detail-title')).toHaveText('Rutilicus');
  await expect(page.locator('.map-detail-planet', { hasText: 'New Boston' })).toBeVisible();
  await expect(page.locator('.map-detail-service', { hasText: 'Shipyard' })).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.map-detail-service', { hasText: 'Outfitter' })).toBeVisible();

  // The map closes as before ('m' — the field no longer holds focus).
  await page.locator('.map-find-input').blur();
  await page.keyboard.press('m');
  await expect(page.locator('.map-overlay')).toBeHidden({ timeout: 10_000 });
});