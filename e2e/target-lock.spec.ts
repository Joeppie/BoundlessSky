// tier: full
import { test, expect, type Page } from '@playwright/test';

// The target-lock assist end to end (issue #61 / SPEC-0027): the Approach
// action's wiring — Space on desktop, the touch button on the phone — the
// toggle and the cancel rules, the target readout's name/distance/range
// state, and the Fire button's lock ring. The unit tests hold the commands
// (src/game/TargetLock.test.ts); this proves the wiring: target → action →
// autopilot/readout/indicator, on debug-spawned targets (the ship-orders.
// spec.ts pattern — the debug surface spawns a deterministic target and
// reads the lock's state).
//
// What these do NOT measure: the flight dynamics of the hold controller —
// the assist's close/hold commands are held by TargetLock.test.ts; the e2e
// holds the engage/cancel gates, the readout and the indicators.

interface TargetLockState {
  approachActive: boolean;
  lockName: string | null;
  rangeState: string | null;
  dist: number;
  firingHeld: boolean;
}

async function bootToFlight(page: Page): Promise<void> {
  await page.goto('/');
  await page.locator('.menu-screen .menu-button--primary').click();
  await page.locator('.startconditions-row').first().click();
  await page.locator('.startconditions-button--start').click();
  await page.locator('.conversation-name-input').first().fill('Lock');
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
      ([g]) => (window as never as { __boundlessSky: { debugSpawnOrderTarget(g: string, o: unknown): string | null } }).__boundlessSky.debugSpawnOrderTarget(g, {}),
      [government] as const,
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

function targetLock(page: Page): Promise<TargetLockState | null> {
  return page.evaluate(
    () => (window as never as { __boundlessSky: { debugTargetLock(): TargetLockState | null } }).__boundlessSky.debugTargetLock(),
  );
}

async function lastOutcome(page: Page): Promise<string> {
  return page.evaluate(
    () => (window as never as { __boundlessSky: { debugLastOrderOutcome(): { detail: string } | null } }).__boundlessSky.debugLastOrderOutcome()?.detail ?? '',
  );
}

async function orderState(page: Page): Promise<{ kind: string } | null> {
  return page.evaluate(
    () => (window as never as { __boundlessSky: { orderState(): { kind: string } | null } }).__boundlessSky.orderState(),
  );
}

// e2e-tier because: real key input (Space, held W) over the live flight loop with a spawned target.
test('Approach: Space engages the autopilot, toggles off, and manual input cancels it', async ({ page }) => {
  await bootToFlight(page);
  const name = await spawnAndTarget(page, 'Pirate');

  // The lock is live before the action engages (REQ-0027.1).
  const before = await targetLock(page);
  expect(before?.lockName).toBe(name);
  expect(before?.approachActive).toBe(false);

  // Space engages (REQ-0027.8); the status readout names it.
  await page.keyboard.press('Space');
  let lock = await targetLock(page);
  expect(lock?.approachActive).toBe(true);
  await expect(page.locator('.flight-status')).toContainText('approaching');

  // Engaging it again toggles it off (REQ-0027.10).
  await page.keyboard.press('Space');
  lock = await targetLock(page);
  expect(lock?.approachActive).toBe(false);

  // Engage, then manual input cancels (REQ-0027.9 — the autopilot's rule,
  // read from the raw inputs): the thrust key, held long enough for a step.
  await page.keyboard.press('Space');
  expect((await targetLock(page))?.approachActive).toBe(true);
  await page.keyboard.down('w');
  await page.waitForTimeout(300);
  await page.keyboard.up('w');
  expect((await targetLock(page))?.approachActive).toBe(false);
});

// e2e-tier because: the rendered HUD readout over the live flight view with a spawned target.
test('the target readout shows the name, the distance and the range state (REQ-0027.13)', async ({ page }) => {
  await bootToFlight(page);

  // No lock: the cluster hides (the orders cluster was hidden while no ship
  // was targeted; SPEC-0027 shows it for any lock — none hides it still).
  await expect(page.locator('.flight-hud-cluster--orders')).toBeHidden();

  const name = await spawnAndTarget(page, 'Pirate');
  await expect(page.locator('.flight-hud-cluster--orders')).toBeVisible();
  // The readout: "Target: <name> — <dist>u · <state>" — the distance in
  // world units and the range state (in range / out of range / out of
  // reach). The state word rides the lock's actual firing reach, so the
  // test reads any of the three.
  await expect
    .poll(async () => (await page.locator('.flight-orders-target').textContent()) ?? '', {
      message: 'the readout carries the name, the distance and a range state',
    })
    .toMatch(new RegExp(`Target: ${name} — \\d+u · (in range|out of range|out of reach)`));
  // The debug surface agrees with the readout's state.
  const lock = await targetLock(page);
  expect(lock?.lockName).toBe(name);
  expect(['in-range', 'out-of-range', 'out-of-reach']).toContain(lock?.rangeState);
});

// e2e-tier because: real key input — Space with no lock posts the hint on the live flight view.
test('Approach with no lock posts a hint and engages nothing (REQ-0027.11)', async ({ page }) => {
  await bootToFlight(page);
  await page.keyboard.press('Space');
  expect((await targetLock(page))?.approachActive).toBe(false);
  await expect(page.locator('.flight-message')).toContainText('Target a ship');
});

// e2e-tier because: a held Tab key over the live flight loop while the assist closes the distance.
test('the fire assist closes on the lock while fire is held (REQ-0027.3, REQ-0027.4)', async ({ page }) => {
  await bootToFlight(page);
  await spawnAndTarget(page, 'Pirate');

  // The debug target spawns 450 behind the player — outside the Sparrow's
  // 300-unit beam reach — so the lock reads out of range and the assist
  // closes on it while fire is held (the assist is NOT the Approach
  // autopilot: approachActive stays false).
  const before = await targetLock(page);
  expect(before?.approachActive).toBe(false);
  expect(before!.dist).toBeGreaterThan(400);

  await page.keyboard.down('Tab');
  await expect
    .poll(async () => (await targetLock(page))?.dist ?? Number.NaN, {
      timeout: 15_000,
      message: 'the assist flies the ship closer to the lock while fire is held',
    })
    .toBeLessThan(before!.dist - 50);
  await page.keyboard.up('Tab');

  // Closing the distance did not engage the Approach autopilot.
  expect((await targetLock(page))?.approachActive).toBe(false);
});

// e2e-tier because: real button clicks and key input over the live flight loop (the one-command rule).
test('Approach cancels an active ship order — the one-command rule (REQ-0027.10, REQ-0018.10)', async ({ page }) => {
  await bootToFlight(page);
  await spawnAndTarget(page, 'Pirate');

  // A destroy order is active.
  await page.locator('.flight-button--destroy').click();
  expect((await orderState(page))?.kind).toBe('destroy');

  // Engaging Approach cancels the order (the one-command rule) and takes
  // the autopilot slot.
  await page.keyboard.press('Space');
  expect(await orderState(page)).toBeNull();
  expect(await lastOutcome(page)).toBe('cancelled');
  expect((await targetLock(page))?.approachActive).toBe(true);
});

test.describe('the touch scheme (issue #61 / SPEC-0027)', () => {
  // e2e-tier because: the touch-control scheme — real clicks on the Approach and Fire buttons.
  test('the Approach button toggles and the Fire button carries the lock ring (REQ-0027.12, REQ-0027.14)', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('boundless-sky:touch-controls', '1'));
    await bootToFlight(page);

    // The Approach button is always visible beside the Fire button.
    await expect(page.locator('.flight-touch-approach')).toBeVisible();
    await expect(page.locator('.flight-touch-fire')).toBeVisible();

    const name = await spawnAndTarget(page, 'Pirate');
    // The lock is live: the Fire button carries a ring — the lock exists,
    // so the ring reads out or in (which one rides the lock's firing reach).
    const fire = page.locator('.flight-touch-fire');
    await expect(fire).toHaveClass(/is-lock-(out|in)/);

    // The button toggles the autopilot (REQ-0027.8, REQ-0027.10).
    await page.locator('.flight-touch-approach').click();
    expect((await targetLock(page))?.approachActive).toBe(true);
    await page.locator('.flight-touch-approach').click();
    expect((await targetLock(page))?.approachActive).toBe(false);
    expect((await targetLock(page))?.lockName).toBe(name);
  });
});