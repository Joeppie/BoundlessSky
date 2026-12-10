// tier: fast
import { test, expect } from '@playwright/test';

// The phone control scheme. The controls are forced on with the localStorage
// flag (src/util/device.ts) so a desktop browser can drive them; the suite
// checks what a thumb needs: hold-to-fire, the one-finger-turn / two-finger-
// thrust view gestures, the targeting row, the header Map button, and a
// shipyard whose Leave/Buy stay reachable without hunting for the fold.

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

  // e2e-tier because: pointer hold and tap gestures on the touch-control scheme — real pointer input a thumb provides.
  test('hold-to-fire, the targeting row and the Map button answer a thumb', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('boundless-sky:touch-controls', '1'));
    await reachShipyard(page);
    await buyAndFly(page);
    // Traffic seeds on the first engine step after the async fleet-data
    // loads resolve (FlightScreen.initTrafficFleet), and the arrival rolls
    // keep spawning after that — a fixed wait bets on the machine being
    // idle enough for the loads to finish in time (they outlast it under
    // parallel load). Wait for the first traffic ship to actually exist:
    // every ship in-system gets a sprite in .flight-traffic the moment it
    // spawns, so the targeting row below is asked with a ship present —
    // the feedback that answers is the "Targeted" message (the per-frame
    // status line would overwrite a "No ships" one before it can be read).
    await expect
      .poll(async () => page.locator('.flight-traffic [data-ship]').count(), {
        timeout: 45_000,
        message: 'a traffic ship spawns in-system',
      })
      .toBeGreaterThan(0);

    await expect(page.locator('.flight-touch-fire')).toBeVisible();
    await expect(page.locator('.flight-touch-target')).toHaveCount(3);

    // Geometry: the header stays at the top, and the controls sit above the
    // bottom bar — however tall the bar wraps in this orientation.
    const header = await page.locator('.flight-header').boundingBox();
    expect(header).not.toBeNull();
    // The leaving overlay screens and the view's entry settle within a few
    // hundred ms of the flight view mounting — a one-shot sample catches
    // the offset (the header measured 19px at coasting and 0 by +400ms,
    // with a leaving screen still mounted at the sample). Poll the
    // condition rather than the sample (REQ-0028.5).
    await expect
      .poll(async () => (await page.locator('.flight-header').boundingBox())?.y ?? -1, {
        timeout: 5_000,
        message: 'the header settles at the top',
      })
      .toBe(0);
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

    // The Board button (SPEC-0030 REQ-0030.14): the touch path to the
    // board command — with no lock the hint names both targets.
    await page.locator('.flight-touch-board').click();
    await expect(page.locator('.flight-message')).toContainText('Target a ship or click an asteroid', { timeout: 10_000 });

    // The targeting row reports back — with a ship present (waited for
    // above), Nearest answers with the "Targeted" message.
    await page.locator('.flight-touch-target', { hasText: 'Nearest' }).click();
    const feedback =
      ((await page.locator('.flight-message').textContent()) ?? '') +
      ((await page.locator('.flight-status').textContent()) ?? '');
    expect(feedback).toMatch(/Targeted|No ships|politics/i);

    // With the row's ship locked, the tap carries the board order's own
    // CanBoard refusal over the touch path — the key path's gates are
    // e2e/ship-orders.spec.ts's, the button path's ride the orders cluster.
    await page.locator('.flight-touch-board').click();
    await expect(page.locator('.flight-message')).toContainText('cannot be boarded', { timeout: 10_000 });

    // The header Map button opens the star map; the controls hide under it.
    await page.locator('.flight-map-button').click();
    await expect(page.locator('.map-overlay')).toBeVisible();
    await expect(page.locator('.flight-touch')).toBeHidden();
    await page.locator('.map-overlay .map-button', { hasText: 'Done' }).click();
    await expect(page.locator('.flight-touch')).toBeVisible();
  });

  // e2e-tier because: multi-touch pointer gestures — one finger turns, two thrust; real pointer input.
  test('one finger turns, two fingers thrust: the gesture scheme answers a thumb', async ({ page }) => {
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

    const view = page.locator('.flight-map');
    const box = (await view.boundingBox())!;

    // The gesture: finger 1 holds (turn only), finger 2 joins (thrust).
    // The asteroid field scatters rocks evenly and a press on one never
    // steers (defect 4 — rocks are click surfaces) — a press that lands
    // on a rock does not answer; lift, shift the press point and try
    // again (the field drifts too).
    const pressAt = async (pointerId: number, fx: number, fy: number): Promise<void> => {
      await view.dispatchEvent('pointerdown', {
        pointerId,
        isPrimary: pointerId === 1,
        pointerType: 'touch',
        clientX: box.x + box.width * fx,
        clientY: box.y + box.height * fy,
      });
    };
    const lift = async (): Promise<void> => {
      await view.dispatchEvent('pointerup', { pointerId: 1, pointerType: 'touch' });
      await view.dispatchEvent('pointerup', { pointerId: 2, pointerType: 'touch' });
    };

    let turned = before;
    let held = 0;
    const spots: [number, number][] = [[0.75, 0.5], [0.7, 0.35], [0.8, 0.65], [0.65, 0.5]];
    for (const [fx, fy] of spots) {
      // The single-finger hold (defect 3 — the old scheme thrust on it):
      // the press turns the ship toward the held point ONLY. Hold past
      // the tap threshold so the press activates as a steer, then check
      // the speed — coasting holds it (no drag while not thrusting).
      await pressAt(1, fx, fy);
      await page.waitForTimeout(400);
      turned = await speed();
      expect(Math.abs(turned - before)).toBeLessThanOrEqual(4);
      // The second finger: thrust along the facing (the ship still turns
      // toward the first finger — the owner's two-finger gesture). Poll
      // the speed instead of betting on one window — under a loaded
      // machine the engine loop (rAF) can run few steps per wall second,
      // and the climb is ~4 u/s per step (the keyboard thrust test's
      // numbers).
      await pressAt(2, fx, fy + 0.05);
      let rose = turned;
      for (let i = 0; i < 15 && rose <= turned + 30; i += 1) {
        await page.waitForTimeout(200);
        rose = await speed();
      }
      // The release of both fingers, then the readout — the speed at the
      // moment of release is what the coast holds (reading before the
      // release would catch the ship still climbing).
      await lift();
      held = await speed();
      if (held > turned + 30) break;
      // The press did not answer (a rock under it, most likely) — the
      // field drifted; try the next spot.
      await page.waitForTimeout(600);
    }
    expect(held).toBeGreaterThan(turned + 30);

    // Momentum — no drag while coasting, so the speed holds.
    await page.waitForTimeout(500);
    const coast = await speed();
    expect(Math.abs(coast - held)).toBeLessThanOrEqual(2);
    await expect(page.locator('.flight-status')).toHaveText('coasting');
  });

  // e2e-tier because: phone-viewport layout — the footer stays reachable without hunting for the fold.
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