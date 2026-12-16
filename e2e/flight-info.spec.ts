// tier: fast
import { test, expect } from '@playwright/test';

// SPEC-0025 (issue #59): the flight bottom bar — five logical groups
// (state · ship · weapons · navigation · view/menu), each an unbreakable
// unit, so the bar wraps only at group boundaries; on a desktop viewport
// (≥ 1200 px) a single unwrapped row of at most 3.5 rem (the figure the
// owner confirmed at the PR #60 review), and the map row (the grid's 1fr)
// takes every pixel the bar gives back. The transient message overlays
// above the bar (owner-confirmed) and adds no height. The control
// contracts (REQ-0025.2) ride the existing suites unchanged: flight,
// ship-orders, boarding-parley, stray-space, key-bindings, mobile.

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
  // The buy confirmation (SPEC-0048) — its OK steps into the name panel.
  await page.locator('.shipyard-confirm-ok').click();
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

// The screen entry transition (0.38s) moves boxes and overflows the body
// for its length — geometry is measured after it settles.
async function settle(page): Promise<void> {
  await page.locator('.screen.is-visible').last().waitFor();
  await page.waitForTimeout(450);
}

// The five groups' boxes, in DOM order.
async function groupBoxes(page): Promise<Array<{ cls: string; top: number; left: number; right: number; bottom: number }>> {
  return page.evaluate(() => {
    const els = Array.from(document.querySelectorAll('.flight-hud-group')) as HTMLElement[];
    return els.map((el) => {
      const r = el.getBoundingClientRect();
      return { cls: el.className, top: r.top, left: r.left, right: r.right, bottom: r.bottom };
    });
  });
}

// e2e-tier because: CSS layout measurement — the bar row height and wrap state in a real browser viewport.
test('the desktop bar is one unwrapped row within 3.5 rem', async ({ page }) => {
  await reachShipyard(page);
  await buyAndFly(page);
  await settle(page);

  const hud = page.locator('.flight-hud');
  await expect(hud).toBeVisible();

  // The figure (REQ-0025.3): 3.5 rem at the document's root font size.
  const rootFont = await page.evaluate(
    () => parseFloat(getComputedStyle(document.documentElement).fontSize),
  );
  const hudBox = await hud.boundingBox();
  expect(hudBox).not.toBeNull();
  expect(hudBox!.height, 'bar height over the 3.5 rem figure').toBeLessThanOrEqual(3.5 * rootFont + 1);

  // One unwrapped row: all five groups share a single row (same top edge,
  // within a pixel), side by side in order, none overflowing the viewport.
  const groups = await groupBoxes(page);
  expect(groups, 'the five groups').toHaveLength(5);
  const tops = groups.map((g) => g.top);
  expect(Math.max(...tops) - Math.min(...tops), 'groups split across rows').toBeLessThanOrEqual(1);
  const vp = page.viewportSize()!;
  for (const g of groups) {
    expect(g.left, `${g.cls} left edge`).toBeGreaterThanOrEqual(-1);
    expect(g.right, `${g.cls} right edge`).toBeLessThanOrEqual(vp.width + 1);
  }
  // Side by side in the confirmed order: each group's left edge is at or
  // right of the previous group's left edge (no overlap on the one row).
  for (let i = 1; i < groups.length; i += 1) {
    expect(groups[i].left, 'group order').toBeGreaterThanOrEqual(groups[i - 1].left);
  }

  // The map row (the grid's 1fr) takes the viewport's remainder: the map's
  // bottom edge meets the bar's top edge.
  const mapBox = await page.locator('.flight-map-wrap').boundingBox();
  expect(mapBox).not.toBeNull();
  expect(Math.abs((mapBox!.y + mapBox!.height) - hudBox!.y)).toBeLessThanOrEqual(1);

  // The message overlay (owner-confirmed): above the bar, never taking a
  // pointer — positioned out of flow, so it adds no height (the bar's
  // height above already gates that).
  const message = page.locator('.flight-message');
  await expect(message).toHaveCSS('position', 'absolute');
  await expect(message).toHaveCSS('pointer-events', 'none');
});

// e2e-tier because: CSS layout under resized viewports — the bar wraps only at group boundaries.
test('narrow viewports wrap at group boundaries', async ({ page }) => {
  // The phone viewport with touch controls forced — the mobile suite's
  // scheme (e2e/mobile.spec.ts).
  await page.addInitScript(() => localStorage.setItem('boundless-sky:touch-controls', '1'));
  await page.setViewportSize({ width: 844, height: 390 });
  await reachShipyard(page);
  await buyAndFly(page);
  await settle(page);

  const groups = await groupBoxes(page);
  expect(groups, 'the five groups').toHaveLength(5);

  // Each group stays intact: one box, fully within the viewport's width —
  // no group splits across rows (REQ-0025.1).
  const vp = page.viewportSize()!;
  for (const g of groups) {
    expect(g.left, `${g.cls} left edge`).toBeGreaterThanOrEqual(-1);
    expect(g.right, `${g.cls} right edge`).toBeLessThanOrEqual(vp.width + 1);
  }

  // The bar wraps only at group boundaries: groups never overlap — on a
  // shared row their x ranges are disjoint.
  for (let i = 0; i < groups.length; i += 1) {
    for (let j = i + 1; j < groups.length; j += 1) {
      const a = groups[i];
      const b = groups[j];
      const rowsShare = a.top < b.bottom - 1 && b.top < a.bottom - 1;
      const colsShare = a.left < b.right - 1 && b.left < a.right - 1;
      expect(rowsShare && colsShare, `${a.cls} overlaps ${b.cls}`).toBe(false);
    }
  }

  // The touch controls remain above the bar's top edge, however tall the
  // bar wraps (the existing contract, e2e/mobile.spec.ts:55-66).
  const hud = await page.locator('.flight-hud').boundingBox();
  expect(hud).not.toBeNull();
  for (const sel of ['.flight-touch-fire', '.flight-touch-targets']) {
    const box = await page.locator(sel).boundingBox();
    expect(box, sel).not.toBeNull();
    expect(box!.y + box!.height, sel).toBeLessThanOrEqual(hud!.y + 1);
  }
});
