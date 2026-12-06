import { test, expect } from '@playwright/test';

// The phone control scheme. The controls are forced on with the localStorage
// flag (src/util/device.ts) so a desktop browser can drive them; the suite
// checks what a thumb needs: hold-to-fire, hold-to-thrust on the view, the
// targeting row, the header Map button, and a shipyard whose Leave/Buy stay
// reachable without hunting for the fold.

async function reachShipyard(page): Promise<void> {
  await page.goto('/');
  await page.locator('.menu-screen .menu-button--primary').click();
  await page.locator('.startconditions-row').first().click();
  await page.locator('.startconditions-button--start').click();
  await page.locator('.conversation-name-input').first().fill('Test');
  await page.locator('.conversation-name-input').nth(1).fill('Pilot');
  await page.locator('.conversation-name-confirm').click();
  await page.locator('.conversation-done').last().click();
  await page.locator('.shipyard-screen').waitFor({ timeout: 20_000 });
}

async function buyAndFly(page): Promise<void> {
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
    if (await done.count() > 0 && await done.last().isVisible().catch(() => false)) { await done.last().click(); await page.waitForTimeout(500); continue; }
    if (await choices.count() > 0) { await choices.first().click(); await page.waitForTimeout(400); continue; }
    break;
  }
  await page.locator('.planet-menu-depart').click();
  await page.locator('.flight-screen').waitFor({ timeout: 20_000 });
}

test.describe('mobile flight controls', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true });

  test('hold-to-fire, the targeting row and the Map button answer a thumb', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('boundless-sky:touch-controls', '1'));
    await reachShipyard(page);
    await buyAndFly(page);
    // Traffic seeds five seconds after system entry — long enough to have a
    // ship to target by now.
    await page.waitForTimeout(6000);

    await expect(page.locator('.flight-touch-fire')).toBeVisible();
    await expect(page.locator('.flight-touch-target')).toHaveCount(3);

    // Geometry: the header stays at the top, and the controls sit above the
    // bottom bar — however tall the bar wraps in this orientation.
    const header = await page.locator('.flight-header').boundingBox();
    expect(header).not.toBeNull();
    expect(header!.y).toBe(0);
    const hud = await page.locator('.flight-hud').boundingBox();
    expect(hud).not.toBeNull();
    for (const sel of ['.flight-touch-fire', '.flight-touch-targets']) {
      const box = await page.locator(sel).boundingBox();
      expect(box, sel).not.toBeNull();
      expect(box!.y + box!.height, sel).toBeLessThanOrEqual(hud!.y + 1);
    }

    // The hold: the press lights the button, the release clears it.
    const fire = page.locator('.flight-touch-fire');
    await fire.dispatchEvent('pointerdown');
    await expect(fire).toHaveClass(/is-held/);
    await fire.dispatchEvent('pointerup');
    await expect(fire).not.toHaveClass(/is-held/);

    // The targeting row reports back (a ship targeted, or none in-system).
    await page.locator('.flight-touch-target', { hasText: 'Nearest' }).click();
    const feedback =
      ((await page.locator('.flight-message').textContent()) ?? '') +
      ((await page.locator('.flight-status').textContent()) ?? '');
    expect(feedback).toMatch(/Targeted|No ships|politics/i);

    // The header Map button opens the star map; the controls hide under it.
    await page.locator('.flight-map-button').click();
    await expect(page.locator('.map-overlay')).toBeVisible();
    await expect(page.locator('.flight-touch')).toBeHidden();
    await page.locator('.map-overlay .map-button', { hasText: 'Done' }).click();
    await expect(page.locator('.flight-touch')).toBeVisible();
  });

  test('hold-to-thrust: pressing the view drives the ship, releasing coasts', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('boundless-sky:touch-controls', '1'));
    await reachShipyard(page);
    await buyAndFly(page);
    await expect(page.locator('.flight-status')).toHaveText('coasting', { timeout: 15_000 });

    const speed = async (): Promise<number> => {
      const text = await page.locator('.flight-speed-current').textContent();
      return parseInt(text ?? '0', 10);
    };
    const before = await speed();
    expect(before).toBeGreaterThan(0);

    // The hold: press off a planet and the ship turns toward the held point
    // and thrusts. Poll the speed instead of betting on one window — under a
    // loaded machine the engine loop (rAF) can run few steps per wall second,
    // and the climb is ~4 u/s per step (the keyboard thrust test's numbers).
    const view = page.locator('.flight-map');
    const box = (await view.boundingBox())!;
    await view.dispatchEvent('pointerdown', {
      pointerId: 1,
      isPrimary: true,
      pointerType: 'touch',
      clientX: box.x + box.width * 0.75,
      clientY: box.y + box.height * 0.5,
    });
    let rose = before;
    for (let i = 0; i < 60 && rose <= before + 30; i += 1) {
      await page.waitForTimeout(200);
      rose = await speed();
    }
    // The release, then the readout — the speed at the moment of release is
    // what the coast holds (reading before the release would catch the ship
    // still climbing).
    await view.dispatchEvent('pointerup', { pointerId: 1, pointerType: 'touch' });
    const held = await speed();

    expect(held).toBeGreaterThan(before + 30);

    // Momentum — no drag while coasting, so the speed holds.
    await page.waitForTimeout(500);
    const coast = await speed();
    expect(Math.abs(coast - held)).toBeLessThanOrEqual(2);
    await expect(page.locator('.flight-status')).toHaveText('coasting');
  });

  test('the shipyard footer stays reachable on a phone', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('boundless-sky:touch-controls', '1'));
    await reachShipyard(page);
    await page.waitForTimeout(600);

    // Sticky and sealed: both actions sit inside the viewport without
    // scrolling the stock list to the fold.
    const viewport = page.viewportSize()!;
    for (const sel of ['.shipyard-buy', '.shipyard-leave']) {
      const box = await page.locator(sel).boundingBox();
      expect(box, sel).not.toBeNull();
      expect(box!.y + box!.height, sel).toBeLessThanOrEqual(viewport.height);
    }

    await page.locator('.shipyard-leave').click();
    await expect(page.locator('.planet-menu-screen')).toBeVisible();
  });
});