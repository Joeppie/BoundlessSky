// tier: fast
import { test, expect, type Page } from '@playwright/test';

// End-to-end: the full new-pilot flow — boot → NEW PILOT → scenario picker →
// intro conversation → planet menu with the shipyard over it → buy (silent) →
// Leave → the planet menu offers the first quest (accept) → menu. Asserts the
// pilot card, the mission conditions, the fleet, and the credits.

async function debugPlayer(page: Page) {
  return page.evaluate(() => {
    const game = (window as any).__boundlessSky;
    return {
      pilotName: game.player.pilot?.fullName(),
      credits: game.player.account.credits,
      totalShips: game.player.conditions.get('total ships'),
      ships: [...game.player.ships].map((s: any) => ({ givenName: s.givenName, model: s.model.name })),
      acceptedMissions: game.player.acceptedMissions.map((m: any) => m.name),
      offered: game.player.conditions.get('Intro [0]: offered'),
      active: game.player.conditions.get('Intro [0]: active'),
      declined: game.player.conditions.get('Intro [0]: declined'),
      engaged: game.player.logbook.length,
      logbookTexts: game.player.logbook.map((e: any) => e.paragraphs.join(' ')),
      specialJames: game.player.specialLogs.get('Minor People')?.get('James')?.paragraphs?.[0] ?? null,
    };
  });
}

// e2e-tier because: the full pilot-start ritual — menu, conversation, shipyard, quest — driven by real clicks.
test('new pilot: start a scenario, buy a ship, accept the first quest', async ({ page }) => {
  await page.goto('/');

  // Loading → menu.
  await expect(page.locator('.menu-screen')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.menu-kicker')).toContainText('re-implementation');

  // NEW PILOT → scenario picker.
  await page.locator('.menu-screen .menu-button--primary').click();
  await expect(page.locator('.startconditions-screen')).toBeVisible();
  await expect(page.locator('.startconditions-row')).toHaveCount(6);
  // The sixth row is the Eden test scenario (SPEC-0046) — labelled a test,
  // appended after the file scenarios.
  await expect(page.locator('.startconditions-row').last()).toContainText('Eden Test Scenario (debug)');
  // The owner's requirement (2026-12-06): starting demands a deliberate pick —
  // Enter alone does nothing while no scenario is selected.
  await page.keyboard.press('Enter');
  await expect(page.locator('.startconditions-screen')).toBeVisible();
  // The default scenario is first (UNLOCKED) — and nothing is preselected
  // (the owner's deliberate-pick requirement, 2026-12-06): click it, confirm.
  await expect(page.locator('.startconditions-row').first()).toContainText('Endless Sky');
  await page.locator('.startconditions-row').first().click();
  await page.keyboard.press('Enter'); // start the chosen scenario

  // The intro conversation: name prompt.
  await expect(page.locator('.conversation-screen')).toBeVisible();
  await expect(page.locator('.conversation-name-input').first()).toBeVisible();
  await page.locator('.conversation-name-input').first().fill('Elena');
  await page.locator('.conversation-name-input').nth(1).fill('Voss');
  await page.locator('.conversation-name-confirm').click(); // confirm the name

  // Walk the conversation to done.
  await expect(page.locator('.conversation-done')).toBeVisible({ timeout: 15_000 });
  await page.keyboard.press('Enter');

  // The planet panel pops and the shipyard opens over it — the pilot owns no
  // ships (StartConditionsPanel::OnConversationEnd). No splash.
  await expect(page.locator('.shipyard-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.shipyard-card')).toHaveCount(3, { timeout: 15_000 });
  await expect(page.locator('.shipyard-card').first()).toContainText('Shuttle');
  // The reference prices a ship as chassis + its default outfits (the
  // stockDepreciation.Value overload), not the chassis alone.
  await expect(page.locator('.shipyard-card').first()).toContainText('338,000');

  // Buy the Shuttle: Enter → the buy confirmation (SPEC-0048) → Enter →
  // name input → type the ship name → Enter. The keyboard path walks the
  // confirmation and the naming panel end to end.
  await page.keyboard.press('Enter');
  await expect(page.locator('.shipyard-confirm')).toBeVisible();
  await expect(page.locator('.shipyard-confirm-text')).toContainText('Buy the Shuttle for 338,000 credits?');
  await page.keyboard.press('Enter'); // OK → the name panel
  await expect(page.locator('.shipyard-name-input')).toBeVisible();
  await page.locator('.shipyard-name-input').fill('Watchful');
  await page.keyboard.press('Enter');

  // The purchase is silent and the shipyard stays open; leaving it returns to
  // the planet menu, where the intro mission conversation is offered.
  await page.locator('.shipyard-leave').click();
  await expect(page.locator('.conversation-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.conversation-kicker')).toHaveText('Quest');
  await expect(page.locator('.conversation-text')).toContainText('first starship', { timeout: 15_000 });

  // Accept path: pick the first choice each time ("Yeah, I'm in shock" →
  // "Sure, where are you trying to get to?" → "Sounds good!").
  for (const optionText of ['shock', 'Sure, where', 'Sounds good']) {
    await expect(page.locator('.conversation-choice').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.conversation-choice').first()).toContainText(optionText);
    await page.keyboard.press('Enter'); // option 1
  }

  // The final text node ends with "accept" → [done] → Enter.
  await expect(page.locator('.conversation-done')).toBeVisible({ timeout: 15_000 });
  await page.keyboard.press('Enter');

  // Back at the planet menu — no splash: the conversation pops and the player
  // is on the planet. The pilot is loaded and Depart is enabled.
  await expect(page.locator('.planet-menu-screen:not(.is-leaving)')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.planet-menu-title')).toHaveText('New Boston');
  await expect(page.locator('.planet-menu-depart')).toBeEnabled();
  await page.keyboard.press('Escape'); // Depart → flight view
  await expect(page.locator('.flight-screen')).toBeVisible({ timeout: 15_000 });
  await page.locator('.flight-menu-button').click(); // → menu

  // Back at the menu — the pilot is loaded.
  await expect(page.locator('.menu-screen')).toBeVisible();
  await expect(page.locator('.menu-pilot-name')).toContainText('Elena Voss');
  await expect(page.locator('.menu-button--normal')).toBeEnabled();

  // The mission was actually accepted (conditions + logs + fleet + credits).
  const state = await debugPlayer(page);
  expect(state.pilotName).toBe('Elena Voss');
  expect(state.credits).toBe(142000);
  expect(state.totalShips).toBe(1);
  expect(state.ships).toEqual([{ givenName: 'Watchful', model: 'Shuttle' }]);
  expect(state.acceptedMissions).toContain('Intro [0]');
  expect(state.offered).toBe(1);
  expect(state.active).toBe(1);
  expect(state.declined).toBe(0);
  // Two plain logs: the intro conversation's and the mission's on-accept one.
  expect(state.engaged).toBe(2);
  expect(state.logbookTexts.some((t: string) => t.includes('Finally scraped together'))).toBe(true);
  expect(state.logbookTexts.some((t: string) => t.includes('basic instructions'))).toBe(true);
  expect(state.specialJames).toContain('old man');
});

// e2e-tier because: the pilot-start ritual decline branch, driven by real clicks across the same screens.
test('new pilot: decline path keeps the pilot at the menu without a quest', async ({ page }) => {
  await page.goto('/');

  await expect(page.locator('.menu-screen')).toBeVisible({ timeout: 30_000 });
  await page.locator('.menu-screen .menu-button--primary').click();
  await expect(page.locator('.startconditions-screen')).toBeVisible();
  await page.locator('.startconditions-row').first().click(); // deliberate pick (no preselection)
  await page.keyboard.press('Enter');

  // Intro conversation → name → done.
  await expect(page.locator('.conversation-name-input').first()).toBeVisible({ timeout: 15_000 });
  await page.locator('.conversation-name-input').first().fill('Bjorn');
  await page.locator('.conversation-name-input').nth(1).fill('Karlsson');
  await page.locator('.conversation-name-confirm').click();
  await expect(page.locator('.conversation-done')).toBeVisible({ timeout: 15_000 });
  await page.keyboard.press('Enter');

  // The shipyard opens over the planet menu — the pilot owns no ships.
  await expect(page.locator('.shipyard-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.shipyard-card')).toHaveCount(3, { timeout: 15_000 });

  // Buy the Star Barge (press down twice to select it — 395,000 credits,
  // chassis plus its default outfits): Enter → the buy confirmation
  // (SPEC-0048) → Enter → name input.
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('.shipyard-confirm-text')).toContainText('Buy the Star Barge for 395,000 credits?');
  await page.keyboard.press('Enter'); // OK → the name panel
  await expect(page.locator('.shipyard-name-input')).toBeVisible();
  await page.locator('.shipyard-name-input').fill('Cargo Mule');
  await page.keyboard.press('Enter');

  // The purchase is silent; leaving the shipyard offers the quest conversation.
  await page.locator('.shipyard-leave').click();
  await expect(page.locator('.conversation-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.conversation-text')).toContainText('first starship', { timeout: 15_000 });
  await expect(page.locator('.conversation-choice').first()).toBeVisible({ timeout: 15_000 });
  await page.keyboard.press('ArrowDown'); // "Well, I don't plan to get too attached..."
  await page.keyboard.press('ArrowDown'); // "Beat it, old-timer..."
  await page.keyboard.press('Enter');      // decline

  await expect(page.locator('.conversation-done')).toBeVisible({ timeout: 15_000 });
  await page.keyboard.press('Enter');

  // Back at the planet menu — no accepted mission.
  await expect(page.locator('.planet-menu-screen:not(.is-leaving)')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.planet-menu-title')).toHaveText('New Boston');
  await page.locator('.planet-menu-depart').click();
  await expect(page.locator('.flight-screen')).toBeVisible({ timeout: 15_000 });
  await page.locator('.flight-menu-button').click();
  await expect(page.locator('.menu-screen')).toBeVisible({ timeout: 15_000 });
  const state = await debugPlayer(page);
  expect(state.pilotName).toBe('Bjorn Karlsson');
  expect(state.totalShips).toBe(1);
  expect(state.ships[0]).toEqual({ givenName: 'Cargo Mule', model: 'Star Barge' });
  expect(state.offered).toBe(1);
  expect(state.active).toBe(0);
  expect(state.declined).toBe(1);
  expect(state.acceptedMissions).toEqual([]);
});

// SPEC-0048: the double-click buy, the search field and the description pane
// (the filter logic is unit-pinned in src/game/ShipyardFilter.test.ts).
// e2e-tier because: the real double-click timing and the live search field's typing are browser-bound.
test('new pilot: the shipyard double-clicks to confirm, searches, and shows the description', async ({ page }) => {
  await page.goto('/');

  await expect(page.locator('.menu-screen')).toBeVisible({ timeout: 30_000 });
  await page.locator('.menu-screen .menu-button--primary').click();
  await expect(page.locator('.startconditions-screen')).toBeVisible();
  await page.locator('.startconditions-row').first().click();
  await page.keyboard.press('Enter');

  await expect(page.locator('.conversation-name-input').first()).toBeVisible({ timeout: 15_000 });
  await page.locator('.conversation-name-input').first().fill('Elena');
  await page.locator('.conversation-name-input').nth(1).fill('Voss');
  await page.locator('.conversation-name-confirm').click();
  await expect(page.locator('.conversation-done')).toBeVisible({ timeout: 15_000 });
  await page.keyboard.press('Enter');

  // The shipyard opens over the planet menu — the flyable stock, Shuttle first.
  await expect(page.locator('.shipyard-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.shipyard-card')).toHaveCount(3, { timeout: 15_000 });

  // The detail pane carries the selected ship's description (the served
  // Shuttle's opens on Betelgeuse Shipyards).
  await expect(page.locator('.shipyard-detail-desc')).toContainText('Betelgeuse');

  // The search filters the list by name/description — "barge" leaves the
  // Star Barge alone. Enter in the field blurs it; the next Enter buys the
  // match: the confirmation opens, Escape cancels it, the list stands.
  await page.locator('.shipyard-search').fill('barge');
  await expect(page.locator('.shipyard-card')).toHaveCount(1);
  await expect(page.locator('.shipyard-card').first()).toContainText('Star Barge');
  await page.keyboard.press('Enter'); // blur the search field
  await page.keyboard.press('Enter'); // buy the match → the confirmation
  await expect(page.locator('.shipyard-confirm-text')).toContainText('Buy the Star Barge for 395,000 credits?');
  await page.keyboard.press('Escape'); // cancel
  await expect(page.locator('.shipyard-confirm')).toBeHidden();
  await expect(page.locator('.shipyard-card')).toHaveCount(1);

  // Clear the search — the full flyable list returns.
  await page.locator('.shipyard-search').fill('');
  await expect(page.locator('.shipyard-card')).toHaveCount(3);

  // The double-click buys behind the confirmation (the owner's ask): the
  // Shuttle card, OK, then the name panel completes the purchase.
  await page.locator('.shipyard-card').first().dblclick();
  await expect(page.locator('.shipyard-confirm-text')).toContainText('Buy the Shuttle for 338,000 credits?');
  await page.locator('.shipyard-confirm-ok').click();
  await expect(page.locator('.shipyard-name-input')).toBeVisible();
  await page.locator('.shipyard-name-input').fill('Watchful');
  await page.keyboard.press('Enter');

  // The purchase is silent; the fleet and the credits follow.
  const state = await debugPlayer(page);
  expect(state.credits).toBe(142000);
  expect(state.ships).toEqual([{ givenName: 'Watchful', model: 'Shuttle' }]);
});
