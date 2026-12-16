// tier: full
import { test, expect } from '@playwright/test';

// The traffic combat pipeline end to end: the test swarm's hostile ships
// acquire the player, close in and fire — the reference's attack AI
// (src/game/TrafficCombat.ts) riding the shared weapon step. The unit tests
// hold the AI at behavior level; this proves the wiring: spawn → aim → fire →
// damage lands on the player's combatant.

// e2e-tier because: the live combat loop — a spawned swarm fires and the damage shows on the rendered flight view.
test('a hostile swarm shoots: damage or fire shows up within ten seconds', async ({ page }) => {
  await page.goto('/');
  await page.locator('.menu-screen .menu-button--primary').click();
  await page.locator('.startconditions-row').first().click();
  await page.locator('.startconditions-button--start').click();
  await page.locator('.conversation-name-input').first().fill('Combat');
  await page.locator('.conversation-name-input').nth(1).fill('Test');
  await page.locator('.conversation-name-confirm').click();
  await page.locator('.conversation-done').last().click();
  await page.locator('.shipyard-screen').waitFor({ timeout: 30_000 });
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
  await page.locator('.flight-screen').waitFor({ timeout: 30_000 });
  // The fleet tick and catalog load after the flight view appears.
  await page.waitForTimeout(2500);

  const spawned = await page.evaluate(() => window.__boundlessSky.spawnSwarm(10, 'Pirate', true));
  expect(spawned).toBe(true);

  // Sample the stats window: any fire, any damage, or a death proves the
  // pipeline ran. Ten seconds is generous — the swarm closes and fires well
  // inside it.
  let sawCombat = false;
  for (let i = 0; i < 10; i += 1) {
    await page.waitForTimeout(1000);
    const stats = await page.evaluate(() => window.__boundlessSky.debugStats());
    if (stats.projectiles > 0 || stats.playerHull < 600 || stats.playerShields < 500 || stats.gameOver) {
      sawCombat = true;
      break;
    }
  }
  expect(sawCombat).toBe(true);
});