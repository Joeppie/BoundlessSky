// tier: full
import { test, expect, type Page } from '@playwright/test';

// The ship orders end to end (issue #26 / SPEC-0018): the three AI command
// buttons — Destroy, Incapacitate, Board — drive the player's ship without
// manual input. The unit tests hold the maneuvers (src/game/ShipOrders.
// test.ts); this proves the wiring: target → button → order → outcome, on
// debug-spawned targets (the traffic-combat.spec.ts pattern — the debug
// surface spawns a deterministic target and reads the order's state).
//
// The pilot buys the Sparrow: New Boston's Basic Ships stock carries it and
// it arms the flagship with two Beam Lasers — the orders' fire needs guns.
// The spawned target carries the "staying" personality (it holds its ground
// instead of roaming out of the test) and faces away from the player, so its
// own combat AI never gets an aim — the test measures the player's order,
// not a gunfight.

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
async function spawnAndTarget(
  page: Page,
  government: string,
  opts: { disabled?: boolean; hullFraction?: number } = {},
): Promise<string> {
  let name: string | null = null;
  for (let i = 0; i < 20 && name === null; i += 1) {
    name = await page.evaluate(
      ([g, o]) => (window as never as { __boundlessSky: { debugSpawnOrderTarget(g: string, o: unknown): string | null } }).__boundlessSky.debugSpawnOrderTarget(g, o),
      [government, opts] as const,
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

async function lastOutcome(page: Page): Promise<string> {
  return page.evaluate(
    () => (window as never as { __boundlessSky: { debugLastOrderOutcome(): { detail: string } | null } }).__boundlessSky.debugLastOrderOutcome()?.detail ?? '',
  );
}

async function orderState(page: Page): Promise<{ kind: string; phase: string; targetName: string; targetDisabled: boolean } | null> {
  return page.evaluate(
    () => (window as never as { __boundlessSky: { orderState(): { kind: string; phase: string; targetName: string; targetDisabled: boolean } | null } }).__boundlessSky.orderState(),
  );
}

// e2e-tier because: real button clicks and key input over the live combat loop until the kill lands.
test('Destroy: the order pursues, fires automatically and destroys the target; manual input cancels it', async ({ page }) => {
  await bootToFlight(page);
  const name = await spawnAndTarget(page, 'Pirate', { hullFraction: 0.05 });

  await page.locator('.flight-button--destroy').click();
  const engaged = await orderState(page);
  expect(engaged).not.toBeNull();
  expect(engaged!.kind).toBe('destroy');
  expect(engaged!.targetName).toBe(name);
  // The status readout shows the active order (REQ-0018.9).
  await expect(page.locator('.flight-status')).toContainText('destroying');

  // Manual input cancels the order (REQ-0018.8) — the thrust key, held long
  // enough for a step to read it.
  await page.keyboard.down('w');
  await page.waitForTimeout(300);
  await page.keyboard.up('w');
  expect(await orderState(page)).toBeNull();
  expect(await lastOutcome(page)).toBe('cancelled');

  // Re-engage: no manual input — the AI closes, fires and destroys.
  await page.locator('.flight-button--destroy').click();
  await expect
    .poll(async () => lastOutcome(page), { timeout: 60_000, message: 'the destroy order ends in a kill' })
    .toBe('destroyed');
});

// e2e-tier because: real button clicks over the live combat loop until the target disables and the order holds.
test('Incapacitate: the order fires until the target is disabled, then holds', async ({ page }) => {
  await bootToFlight(page);
  const name = await spawnAndTarget(page, 'Pirate', { hullFraction: 0.05 });

  await page.locator('.flight-button--incapacitate').click();
  await expect(page.locator('.flight-status')).toContainText('incapacitating');

  // The first hits cross the target's minimum-hull threshold; the order
  // ceases fire and holds (REQ-0018.3) — and stays active until cancelled.
  await expect
    .poll(async () => {
      const s = await orderState(page);
      return s ? `${s.phase}|${s.targetDisabled}` : 'gone';
    }, { timeout: 60_000, message: 'the incapacitate order reaches the hold on a disabled target' })
    .toBe('hold|true');
  await expect(page.locator('.flight-status')).toContainText('holding');
  const held = await orderState(page);
  expect(held!.targetName).toBe(name);
});

// e2e-tier because: real button clicks and key input over the live approach and docking maneuvers until the repair lands.
test('Board: the gate refuses a live target; a disabled friendly is boarded and repaired', async ({ page }) => {
  await bootToFlight(page);
  // The gate (REQ-0018.4): a live target cannot be boarded — the button
  // stays disabled until the target is disabled.
  await spawnAndTarget(page, 'Escort');
  await expect(page.locator('.flight-button--board')).toBeDisabled();

  // The gate over the key path (issue #70 / SPEC-0012 REQ-0012.12): the
  // button stays disabled, but B reaches the order's CanBoard gate and
  // posts the refusal.
  await page.keyboard.press('b');
  await expect(page.locator('.flight-message')).toContainText('cannot be boarded', { timeout: 10_000 });

  const name = await spawnAndTarget(page, 'Escort', { disabled: true });
  await expect(page.locator('.flight-button--board')).toBeEnabled();
  await page.locator('.flight-button--board').click();
  await expect(page.locator('.flight-status')).toContainText('boarding');

  // The approach closes inside 50 / relative speed 1, the docking maneuver
  // initiates inside 10 (REQ-0018.5), and the friendly arm repairs: the hull
  // rises to minimumHull × 1.5 and the disabled flag clears (REQ-0018.6).
  await expect
    .poll(async () => lastOutcome(page), { timeout: 60_000, message: 'the board order ends in a repair' })
    .toBe('repaired');
  const ship = await page.evaluate(
    (n) => (window as never as { __boundlessSky: { debugShipState(n: string): { disabled: boolean; dead: boolean; hull: number; maxHull: number; minimumHull: number } | null } }).__boundlessSky.debugShipState(n),
    name,
  );
  expect(ship).not.toBeNull();
  expect(ship!.disabled).toBe(false);
  expect(ship!.dead).toBe(false);
  expect(ship!.hull).toBeGreaterThanOrEqual(ship!.minimumHull * 1.5 - 0.001);
  expect(ship!.hull).toBeLessThanOrEqual(ship!.maxHull);
});

// e2e-tier because: the board-to-parley multi-screen ritual over the live flight loop.
test('Board: against a disabled enemy the order initiates, ends, and opens the parley (issue #31)', async ({ page }) => {
  await bootToFlight(page);
  const name = await spawnAndTarget(page, 'Pirate', { disabled: true });

  await page.locator('.flight-button--board').click();
  // The order ends at initiation and reports the boarding (SPEC-0018's
  // REQ-0018.7 semantics); issue #31 / SPEC-0020 now opens the parley
  // surface over it — the demand and its resolution ride
  // e2e/boarding-parley.spec.ts.
  await expect
    .poll(async () => lastOutcome(page), { timeout: 60_000, message: 'the enemy board initiates' })
    .toBe('boarded');
  expect(await orderState(page)).toBeNull();
  await page.locator('.flight-parley').waitFor({ timeout: 10_000 });
  // Without a demand the target is left untouched: alive, still disabled.
  const ship = await page.evaluate(
    (n) => (window as never as { __boundlessSky: { debugShipState(n: string): { disabled: boolean; dead: boolean } | null } }).__boundlessSky.debugShipState(n),
    name,
  );
  expect(ship).not.toBeNull();
  expect(ship!.dead).toBe(false);
  expect(ship!.disabled).toBe(true);
  await page.locator('.flight-parley button', { hasText: 'Leave them alone' }).click();
});