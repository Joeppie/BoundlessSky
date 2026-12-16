// tier: fast
import { test, expect } from '@playwright/test';

// The corner HUD (issue #50, SPEC-0024): fixed top-right, out of flow, never
// taking a pointer. Pre-fix the element had no CSS at all — an unstyled
// in-flow div below #app that grew body's scrollable range once a ship was
// owned, so any scroll-into-view dragged the whole app (the mobile geometry
// test measured the flight header at a dragged offset). These pin the fix:
// the placement, the HUD's zero contribution to the scroll range, the
// click-through, the touch step-down below the fullscreen button, and the
// flight header's reservation.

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

async function buyFirstShip(page): Promise<void> {
  await page.locator('.shipyard-card').first().click();
  await page.locator('.shipyard-buy').click();
  // The buy confirmation (SPEC-0048) — its OK steps into the name panel.
  await page.locator('.shipyard-confirm-ok').click();
  await page.locator('.shipyard-name-input').fill('Mule');
  await page.locator('.shipyard-name-confirm').click();
}

async function buyAndFly(page): Promise<void> {
  await buyFirstShip(page);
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

// The screen entry transition (0.38s, translateY(18px) scale(0.99)) moves
// boxes and overflows the body for its length — geometry is measured after
// it settles, as the mobile suite's waits do.
async function settle(page): Promise<void> {
  await page.locator('.screen.is-visible').last().waitFor();
  await page.waitForTimeout(450);
}

// The fix's claim, measured directly: hiding the HUD changes body's
// scrollable range by nothing — it is out of flow. (Pre-fix, the unstyled
// in-flow HUD grew the range to its own height and scroll-into-view dragged
// it; that is the drag the issue measured.)
async function hudScrollContribution(page): Promise<number> {
  return page.evaluate(() => {
    const hud = document.querySelector('.corner-hud') as HTMLElement | null;
    if (!hud) return -1;
    const withHud = document.body.scrollHeight;
    const prev = hud.style.display;
    hud.style.display = 'none';
    const without = document.body.scrollHeight;
    hud.style.display = prev;
    return withHud - without;
  });
}

// e2e-tier because: computed layout geometry and a real pointer click-through of the fixed corner element.
test('the HUD is fixed, in the corner, and takes no clicks', async ({ page }) => {
  await reachShipyard(page);
  await settle(page);
  const hud = page.locator('.corner-hud');
  await expect(hud).toBeVisible();

  // Out of flow: fixed positioning, and the HUD adds nothing to body's
  // scrollable range (which stays empty with the screen settled).
  await expect(hud).toHaveCSS('position', 'fixed');
  expect(await hudScrollContribution(page)).toBe(0);
  const scroll = await page.evaluate(() => ({
    scrollHeight: document.body.scrollHeight,
    clientHeight: document.body.clientHeight,
  }));
  expect(scroll.scrollHeight).toBeLessThanOrEqual(scroll.clientHeight);

  // In the top-right corner, inside the viewport.
  const box = await hud.boundingBox();
  expect(box).not.toBeNull();
  const vp = page.viewportSize()!;
  expect(box!.y).toBeLessThan(vp.height * 0.2);
  expect(box!.x + box!.width).toBeGreaterThan(vp.width - 60);

  // Click-through: the reference's hud is canvas-drawn and takes no clicks;
  // the point under the HUD belongs to the screen beneath it.
  await expect(hud).toHaveCSS('pointer-events', 'none');
  const under = await page.evaluate(([x, y]) => {
    const el = document.elementFromPoint(x, y);
    return el ? !!el.closest('.corner-hud') : false;
  }, [box!.x + box!.width / 2, box!.y + box!.height / 2]);
  expect(under).toBe(false);
});

// e2e-tier because: measured element geometry — the header box versus the HUD box in a real viewport.
test('the flight header reserves the HUD corner; the geometry holds', async ({ page }) => {
  await reachShipyard(page);
  await buyAndFly(page);
  await settle(page);

  // The issue's failure signature: the header sits at the top of the
  // viewport — never at a dragged offset.
  const header = await page.locator('.flight-header').boundingBox();
  expect(header).not.toBeNull();
  expect(header!.y).toBe(0);

  // The HUD renders with its glyph once a ship is owned, and the Menu
  // button (the header's corner occupant pre-HUD) clears it — the
  // reservation, not an overlap.
  const hud = page.locator('.corner-hud');
  await expect(hud).toBeVisible();
  await expect(page.locator('.corner-hud-glyph')).toBeVisible();
  const hudBox = await hud.boundingBox();
  const menuBox = await page.locator('.flight-menu-button').boundingBox();
  expect(hudBox).not.toBeNull();
  expect(menuBox).not.toBeNull();
  const overlap =
    menuBox!.x < hudBox!.x + hudBox!.width &&
    menuBox!.x + menuBox!.width > hudBox!.x &&
    menuBox!.y < hudBox!.y + hudBox!.height &&
    menuBox!.y + menuBox!.height > hudBox!.y;
  expect(overlap, 'Menu button under the corner HUD').toBe(false);

  // And the HUD still adds nothing to the scroll range on the flight screen.
  expect(await hudScrollContribution(page)).toBe(0);
});

// e2e-tier because: computed layout under the touch-controls flag — the stepped position in a real viewport.
test('on touch the HUD steps below the fullscreen button', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('boundless-sky:touch-controls', '1'));
  await page.setViewportSize({ width: 844, height: 390 });
  await reachShipyard(page);
  await buyFirstShip(page);
  await settle(page);

  const fs = page.locator('.fs-button');
  await expect(fs).toBeVisible();
  const hud = page.locator('.corner-hud');
  await expect(hud).toBeVisible();

  const fsBox = await fs.boundingBox();
  const hudBox = await hud.boundingBox();
  expect(fsBox).not.toBeNull();
  expect(hudBox).not.toBeNull();
  // The button keeps the corner; the HUD yields below it.
  expect(hudBox!.y).toBeGreaterThanOrEqual(fsBox!.y + fsBox!.height - 1);

  // The phone viewport where the drag was measured: the scroll range is
  // empty even with the glyph loaded.
  expect(await hudScrollContribution(page)).toBe(0);
  const scroll = await page.evaluate(() => ({
    scrollHeight: document.body.scrollHeight,
    clientHeight: document.body.clientHeight,
  }));
  expect(scroll.scrollHeight).toBeLessThanOrEqual(scroll.clientHeight);
});

// --- SPEC-0025 (issue #59): the fuel-capacity element -----------------------

// e2e-tier because: measured element geometry — the readout box below the ring cluster in a real viewport.
test('the fuel-capacity readout shows below the rings (SPEC-0025)', async ({ page }) => {
  await reachShipyard(page);
  await buyFirstShip(page);
  await settle(page);

  // The starter ship is the Shuttle — its parsed fuel capacity is 400
  // (endless-sky/data/human/ships.txt:3667; Ship.test.ts pins the same
  // number from the same file).
  const fuel = page.locator('.corner-hud-fuel');
  await expect(fuel).toBeVisible();

  // Below the glyph rings, as the reference stacks the fuel bar under the
  // rings (interfaces.txt:1245-1250).
  const glyphBox = await page.locator('.corner-hud-glyph').boundingBox();
  const fuelBox = await fuel.boundingBox();
  expect(glyphBox).not.toBeNull();
  expect(fuelBox).not.toBeNull();
  expect(fuelBox!.y, 'fuel element above the rings').toBeGreaterThanOrEqual(glyphBox!.y + glyphBox!.height - 1);

  // The bar is full (the port models no consumption — docs/LIMITS.md) in
  // the reference's fuel color (interfaces.txt:66 — .70 .62 .43 .75).
  const barBox = await page.locator('.corner-hud-fuel-bar').boundingBox();
  const fillBox = await page.locator('.corner-hud-fuel-fill').boundingBox();
  expect(barBox).not.toBeNull();
  expect(fillBox).not.toBeNull();
  expect(fillBox!.width, 'fuel bar not full').toBeCloseTo(barBox!.width, 0);
  await expect(page.locator('.corner-hud-fuel-fill'))
    .toHaveCSS('background-color', 'rgba(179, 158, 110, 0.75)');

  // The number equals Ship.fuelCapacity, labeled as a capacity readout —
  // never as a depletable level.
  await expect(page.locator('.corner-hud-fuel-value')).toHaveText('400');
  await expect(page.locator('.corner-hud-fuel-label')).toHaveText('fuel capacity');

  // Energy and heat stay out (REQ-0025.6 — SPEC-0024's deferral stands for
  // those; resources are Milestone 3+).
  await expect(page.locator('.corner-hud-energy, .corner-hud-heat')).toHaveCount(0);
});

// e2e-tier because: the omission is asserted on the rendered HUD after the live flight boot (a jsdom port is named in the inventory).
test('a flagship without fuel capacity omits the fuel element (SPEC-0025)', async ({ page }) => {
  await reachShipyard(page);
  // The cheat menu (F2 — docs/LIMITS.md's testing tool): add the Dagger, a
  // fighter parsed without "fuel capacity" (endless-sky/data/human/
  // ships.txt:1436 — no hyperdrive), so the fleet's first ship — the
  // flagship — has fuelCapacity 0 (REQ-0025.5).
  // F2 is gated by the cheats flag (SPEC-0046 — the owner's checkbox ask),
  // so the test turns the flag on through the debug hook first.
  await page.evaluate(() => (window as any).__boundlessSky.debugSetCheats(true));
  await page.keyboard.press('F2');
  await page.locator('input.cheat-menu-input[placeholder="Ship model, e.g. Shuttle"]').fill('Dagger');
  await page.locator('.cheat-menu-button', { hasText: 'Add ship' }).click();
  await expect(page.locator('.cheat-menu-status')).toContainText('Added', { timeout: 20_000 });
  await page.keyboard.press('F2');

  await page.locator('.shipyard-leave').click();
  await page.locator('.planet-menu-depart').click();
  await page.locator('.flight-screen').waitFor({ timeout: 20_000 });
  await settle(page);

  // The HUD renders with the Dagger's glyph — but no fuel element: no bar,
  // no zero.
  await expect(page.locator('.corner-hud')).toBeVisible();
  await expect(page.locator('.corner-hud-glyph')).toBeVisible();
  await expect(page.locator('.corner-hud-fuel')).toHaveCount(0);
});