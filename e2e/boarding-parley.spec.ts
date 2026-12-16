// tier: full
import { test, expect, type Page } from '@playwright/test';

// The boarding parley end to end (issue #31 / SPEC-0020): boarding a
// disabled enemy opens the parley surface; the demand resolves as
// acquiescence (a lone target) or refusal (allies alive and well in the
// system), and the tribute lands. The unit tests hold the resolution
// (src/game/Parley.test.ts); this proves the wiring: spawn → board →
// surface → demand → outcome → landing, on debug-spawned targets (the
// ship-orders.spec.ts pattern).
//
// The spawned targets carry the "staying" personality and face away from
// the player, so their combat AI never gets an aim — the test measures the
// parley, not a gunfight. The system (Rutilicus) carries no Pirate or
// Bounty fleets, so a lone spawned Pirate target reads no allies; the
// resist path spawns its own healthy ally.

async function bootToFlight(page: Page): Promise<void> {
  await page.goto('/');
  await page.locator('.menu-screen .menu-button--primary').click();
  await page.locator('.startconditions-row').first().click();
  await page.locator('.startconditions-button--start').click();
  await page.locator('.conversation-name-input').first().fill('Parley');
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

// Spawn one debug target of the government and target it by name (the
// ship-orders.spec.ts helper — the spawn retries while the catalog loads).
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

// Spawn a debug target without targeting it (the resist path's ally).
async function spawnOnly(page: Page, government: string): Promise<string> {
  let name: string | null = null;
  for (let i = 0; i < 20 && name === null; i += 1) {
    name = await page.evaluate(
      (g) => (window as never as { __boundlessSky: { debugSpawnOrderTarget(g: string, o: unknown): string | null } }).__boundlessSky.debugSpawnOrderTarget(g, {}),
      government,
    );
    if (name === null) await page.waitForTimeout(500);
  }
  expect(name, 'the debug ally spawned').not.toBeNull();
  return name!;
}

function parleyState(page: Page): Promise<{
  targetName: string;
  governmentName: string;
  alliesPresent: boolean;
  resolved: 'acquiesced' | 'refused' | null;
  demand: { kind: string; amount: number; crewCount: number } | null;
} | null> {
  return page.evaluate(
    () => (window as never as { __boundlessSky: { debugParley(): unknown } }).__boundlessSky.debugParley() as never,
  );
}

function credits(page: Page): Promise<number | null> {
  return page.evaluate(
    () => (window as never as { __boundlessSky: { debugCredits(): number | null } }).__boundlessSky.debugCredits(),
  );
}

function shipState(page: Page, name: string): Promise<{ disabled: boolean; dead: boolean } | null> {
  return page.evaluate(
    (n) => (window as never as { __boundlessSky: { debugShipState(n: string): { disabled: boolean; dead: boolean } | null } }).__boundlessSky.debugShipState(n),
    name,
  );
}

// Board the targeted ship and wait for the parley surface to open.
async function boardAndWaitForParley(page: Page, targetName: string) {
  await page.locator('.flight-button--board').click();
  await page.locator('.flight-parley').waitFor({ timeout: 60_000 });
  const state = await parleyState(page);
  expect(state, 'the parley is open').not.toBeNull();
  expect(state!.targetName).toBe(targetName);
  return state!;
}

// e2e-tier because: the board order runs the live flight loop before the parley surface opens — a multi-screen ritual on real clicks.
test('Acquiesce: a lone disabled enemy pays the demanded tribute and is left alone', async ({ page }) => {
  await bootToFlight(page);
  const name = await spawnAndTarget(page, 'Pirate', { disabled: true });
  const creditsBefore = await credits(page);

  const opened = await boardAndWaitForParley(page, name);
  // Rutilicus carries no Pirate or Bounty fleets: the target reads no
  // allies (REQ-0020.3).
  expect(opened.alliesPresent).toBe(false);

  await page.locator('.flight-parley button', { hasText: 'Demand tribute' }).click();
  const resolved = await parleyState(page);
  expect(resolved!.resolved).toBe('acquiesced');
  expect(resolved!.demand).not.toBeNull();
  const demand = resolved!.demand!;
  // The spawned target's hold is empty, so a goods roll falls back to
  // credits (REQ-0020.7); the kind is one of the three (REQ-0020.5).
  expect(['credits', 'crew', 'goods']).toContain(demand.kind);
  expect(demand.amount).toBeGreaterThan(0);

  // The landing (REQ-0020.6/.7): a credits kind (including the goods
  // fallback) moves the account by the amount; the crew arm reports only
  // (REQ-0020.8 — no crew model to receive them).
  const creditsAfter = await credits(page);
  if (demand.kind === 'credits') {
    expect(creditsAfter).toBe(creditsBefore! + demand.amount);
  } else {
    expect(creditsAfter).toBe(creditsBefore);
  }

  // The target is left alone (REQ-0020.9): alive, still disabled.
  const ship = await shipState(page, name);
  expect(ship).not.toBeNull();
  expect(ship!.dead).toBe(false);
  expect(ship!.disabled).toBe(true);

  // Leaving closes the surface (REQ-0020.10).
  await page.locator('.flight-parley button', { hasText: 'Leave them alone' }).click();
  expect(await parleyState(page)).toBeNull();
});

// e2e-tier because: the ally check and the demand resolution ride the live flight loop — a multi-screen ritual on real clicks.
test('Resist: a target with an ally alive and well refuses the demand', async ({ page }) => {
  await bootToFlight(page);
  // The ally first: a healthy same-government ship in-system (REQ-0020.3's
  // ally — alive, not disabled, the target's government).
  await spawnOnly(page, 'Pirate');
  const name = await spawnAndTarget(page, 'Pirate', { disabled: true });
  const creditsBefore = await credits(page);

  const opened = await boardAndWaitForParley(page, name);
  expect(opened.alliesPresent).toBe(true);

  await page.locator('.flight-parley button', { hasText: 'Demand tribute' }).click();
  const resolved = await parleyState(page);
  // The owner's rule from issue #31: a target with live allies refuses.
  expect(resolved!.resolved).toBe('refused');
  expect(resolved!.demand).toBeNull();
  expect(await credits(page)).toBe(creditsBefore);

  // The target is left as it is (REQ-0020.4/.9).
  const ship = await shipState(page, name);
  expect(ship).not.toBeNull();
  expect(ship!.dead).toBe(false);
  expect(ship!.disabled).toBe(true);
});

// e2e-tier because: the parley surface opens over the live flight view — a multi-screen ritual closed by real clicks.
test('Leave: closing the parley without a demand pays nothing', async ({ page }) => {
  await bootToFlight(page);
  const name = await spawnAndTarget(page, 'Pirate', { disabled: true });
  const creditsBefore = await credits(page);

  await boardAndWaitForParley(page, name);
  await page.locator('.flight-parley button', { hasText: 'Leave them alone' }).click();

  expect(await parleyState(page)).toBeNull();
  expect(await credits(page)).toBe(creditsBefore);
  const ship = await shipState(page, name);
  expect(ship).not.toBeNull();
  expect(ship!.dead).toBe(false);
  expect(ship!.disabled).toBe(true);
  // The parley's opening cleared the ship target (REQ-0020.11 — the
  // reference's "so you will not board it again right away" rule): with no
  // target the orders cluster hides once the HUD refreshes.
  await expect(page.locator('.flight-hud-cluster--orders')).toBeHidden();
});