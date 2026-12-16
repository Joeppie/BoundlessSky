// tier: fast
import { test, expect } from '@playwright/test';

// The general rule: every action is a tappable button, not a keyboard shortcut.
// This test drives the whole new-pilot flow with mouse clicks only.

// e2e-tier because: the whole pilot-start ritual is driven by real pointer clicks across four screens.
test('the whole new-pilot flow is drivable with clicks', async ({ page }) => {
  await page.goto('/');

  // Menu — click the New Pilot button.
  await expect(page.locator('.menu-screen')).toBeVisible({ timeout: 30_000 });
  await page.locator('.menu-screen .menu-button--primary').click();
  await expect(page.locator('.startconditions-screen')).toBeVisible();

  // Picker — click the first scenario row, then the Start Game button. Six
  // rows: the file scenarios plus the Eden test scenario (SPEC-0046).
  await expect(page.locator('.startconditions-row')).toHaveCount(6);
  await page.locator('.startconditions-row').first().click();
  await expect(page.locator('.startconditions-row.is-selected')).toHaveCount(1);
  await page.locator('.startconditions-button--start').click();

  // Conversation — click the Confirm button on the name panel.
  await expect(page.locator('.conversation-screen')).toBeVisible();
  await expect(page.locator('.conversation-name-input').first()).toBeVisible();
  await page.locator('.conversation-name-input').first().fill('Elena');
  await page.locator('.conversation-name-input').nth(1).fill('Voss');
  await page.locator('.conversation-name-confirm').click();

  // Walk to done — click the [ done ] button, which is a real button.
  await expect(page.locator('.conversation-done')).toBeVisible({ timeout: 15_000 });
  await page.locator('.conversation-done').click();

  // The shipyard opens over the planet menu for a pilot with no ships
  // (StartConditionsPanel::OnConversationEnd) — no splash.
  await expect(page.locator('.shipyard-screen')).toBeVisible({ timeout: 15_000 });

  // Shipyard — click the Shuttle card, the Buy button, the confirmation's
  // OK (SPEC-0048 — the buy confirmation steps into the name panel), then
  // the Name & buy button.
  await expect(page.locator('.shipyard-card')).toHaveCount(3, { timeout: 15_000 });
  await page.locator('.shipyard-card').first().click();
  await page.locator('.shipyard-buy').click();
  await expect(page.locator('.shipyard-confirm-text')).toContainText('Buy the Shuttle for 338,000 credits?');
  await page.locator('.shipyard-confirm-ok').click();
  await expect(page.locator('.shipyard-name-input')).toBeVisible();
  await page.locator('.shipyard-name-input').fill('Watchful');
  await page.locator('.shipyard-name-confirm').click();

  // The purchase is silent and the shipyard stays open; leaving it returns to
  // the planet menu, where the intro mission conversation is offered.
  await page.locator('.shipyard-leave').click();
  // Walk the quest conversation: [done] visible → click it, else click the
  // first choice. The offered quest is random per pilot and quests differ in
  // conversation length, so the walk polls instead of counting a fixed three
  // (issue #44 — a fixed-count loop runs out on a longer quest and the
  // conversation waits for input forever). The bounded iteration count is
  // only a backstop against an endless walk.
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

  // Quest accepted — no splash: the conversation pops and the player is back
  // on the planet menu, where the ship is on file so Depart is enabled.
  await expect(page.locator('.planet-menu-screen:not(.is-leaving)')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.planet-menu-title')).toHaveText('New Boston');
  await expect(page.locator('.planet-menu-depart')).toBeEnabled();

  // Depart back to the menu — the flight view opens, then Menu → menu.
  await page.locator('.planet-menu-depart').click();
  await expect(page.locator('.flight-screen')).toBeVisible({ timeout: 15_000 });
  await page.locator('.flight-menu-button').click();
  await expect(page.locator('.menu-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.menu-pilot-name')).toContainText('Elena Voss');

  const state = await page.evaluate(() => {
    const game = (window as any).__boundlessSky;
    return {
      credits: game.player.account.credits,
      active: game.player.conditions.get('Intro [0]: active'),
      activeMissions: game.player.acceptedMissions.map((m: any) => m.name),
    };
  });
  expect(state.credits).toBe(142000);
  expect(state.active).toBe(1);
  expect(state.activeMissions).toContain('Intro [0]');
});

// e2e-tier because: real pointer clicks and typed text on the conversation name prompt (a jsdom port is named in the inventory).
test('the name prompt confirm button follows the name fields', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.menu-screen')).toBeVisible({ timeout: 30_000 });
  await page.locator('.menu-screen .menu-button--primary').click();
  await expect(page.locator('.startconditions-screen')).toBeVisible();
  await page.locator('.startconditions-row').first().click();
  await page.locator('.startconditions-button--start').click();

  await expect(page.locator('.conversation-screen')).toBeVisible();
  const confirmButton = page.locator('.conversation-name-confirm');
  await expect(confirmButton).toBeVisible();

  // Empty fields — clicking confirm fails (the panel flickers, no navigation).
  await confirmButton.click();
  await expect(page.locator('.conversation-name-confirm')).toBeVisible();
  await expect(page.locator('.conversation-done')).not.toBeVisible();

  // Fill both fields — confirm advances.
  await page.locator('.conversation-name-input').first().fill('Elena');
  await page.locator('.conversation-name-input').nth(1).fill('Voss');
  await confirmButton.click();
  await expect(page.locator('.conversation-done')).toBeVisible({ timeout: 15_000 });
});
