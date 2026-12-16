// tier: fast
import { test, expect, type Page } from '@playwright/test';

// Issue #24 / SPEC-0014 — a stray Space re-pressed the last-clicked button:
// browsers keep DOM focus on a <button> after a pointer click and fire click
// on it when Space is released, and no screen consumes Space outside the
// conversation/dialog screens (SPEC-0006). The fix (src/ui/PointerBlur.ts)
// blurs a button whose activation came from a pointer; keyboard activation
// keeps focus. The zoom readout is the issue's own evidence: the default
// zoom index 4 reads 100%, a + click steps it to 140%, and the stray Space
// re-pressed the focused button to 200%.

// The start steps, shared in shape with flight.spec.ts / buttons.spec.ts.
async function startPilot(page: Page) {
  await page.goto('/');
  await expect(page.locator('.menu-screen')).toBeVisible({ timeout: 30_000 });
  await page.locator('.menu-screen .menu-button--primary').click();
  await expect(page.locator('.startconditions-screen')).toBeVisible();
  await page.locator('.startconditions-row').first().click();
  await page.locator('.startconditions-button--start').click();
}

async function buyShuttle(page: Page) {
  // The shipyard opens over the planet menu for a pilot with no ships
  // (StartConditionsPanel::OnConversationEnd) — no splash.
  await expect(page.locator('.shipyard-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.shipyard-card')).toHaveCount(3, { timeout: 15_000 });
  await page.locator('.shipyard-card').first().click();
  await page.locator('.shipyard-buy').click();
  // The buy confirmation (SPEC-0048) — its OK steps into the name panel.
  await page.locator('.shipyard-confirm-ok').click();
  await expect(page.locator('.shipyard-name-input')).toBeVisible();
  await page.locator('.shipyard-name-input').fill('Watchful');
  await page.locator('.shipyard-name-confirm').click();
  await page.locator('.shipyard-leave').click();
}

async function departToFlight(page: Page) {
  await page.locator('.planet-menu-depart').click();
  await expect(page.locator('.flight-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.flight-hud')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.flight-status')).toHaveText('coasting', { timeout: 15_000 });
}

// Shift+S — the reference's STOP command (shift+BACK).
async function stopShip(page: Page) {
  await page.keyboard.down('Shift');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.up('Shift');
  await expect(page.locator('.flight-status')).toHaveText('stopped', { timeout: 20_000 });
}

// e2e-tier because: the issue's own input sequence — a real pointer click followed by a stray Space key press.
test('a pointer-clicked flight-view button does not re-press on stray Space', async ({ page }) => {
  test.setTimeout(180_000);
  await startPilot(page);

  // Name the pilot, buy the shuttle, accept the intro quest, depart.
  await expect(page.locator('.conversation-name-input').first()).toBeVisible({ timeout: 15_000 });
  await page.locator('.conversation-name-input').first().fill('Elena');
  await page.locator('.conversation-name-input').nth(1).fill('Voss');
  await page.locator('.conversation-name-confirm').click();
  await expect(page.locator('.conversation-done')).toBeVisible({ timeout: 15_000 });
  await page.locator('.conversation-done').click();
  await buyShuttle(page);
  await expect(page.locator('.conversation-screen')).toBeVisible({ timeout: 15_000 });
  for (let i = 0; i < 3; i += 1) {
    await expect(page.locator('.conversation-choice').first()).toBeVisible({ timeout: 15_000 });
    await page.locator('.conversation-choice').first().click();
  }
  await expect(page.locator('.conversation-done')).toBeVisible({ timeout: 15_000 });
  await page.locator('.conversation-done').click();
  await expect(page.locator('.planet-menu-screen:not(.is-leaving)')).toBeVisible({ timeout: 15_000 });
  await departToFlight(page);
  await stopShip(page);

  // The issue's observable: the default zoom reads 100% ...
  const readout = page.locator('.flight-zoom-readout');
  await expect(readout).toHaveText('100%');

  // ... one click on + steps it to 140% — the button fired exactly once ...
  await page.locator('.flight-button--zoom').nth(1).click();
  await expect(readout).toHaveText('140%');

  // ... and the fix drops its focus: a pointer-activated button no longer
  // holds document.activeElement (before the fix it did — issue #24).
  const zoomButtonHoldsFocus = await page.evaluate(() => {
    const active = document.activeElement;
    return active instanceof HTMLElement && active.classList.contains('flight-button--zoom');
  });
  expect(zoomButtonHoldsFocus).toBe(false);

  // A stray Space must not re-press it: the readout stays 140%, the ship
  // stays stopped, nothing engages. (The flight view consumes no Space —
  // SPEC-0006 — so the native button activation was the only re-fire path;
  // the facing-nearest jump is async, hence the wait below.)
  await page.keyboard.press(' ');
  await page.waitForTimeout(1000);
  await expect(readout).toHaveText('140%');
  await expect(page.locator('.flight-status')).toHaveText('stopped');
  await expect(page.locator('.flight-message')).not.toContainText('Engaging autopilot');
  await expect(page.locator('.map-overlay')).toBeHidden();
});

// e2e-tier because: real key input — Space advances the conversation screens and types into text inputs.
test('Space still advances conversation and text inputs still receive it', async ({ page }) => {
  test.setTimeout(180_000);
  await startPilot(page);

  // The name prompt is a text input: Space must still type into it
  // (REQ-0014.5 — the reference binds Space to text fields only).
  await expect(page.locator('.conversation-name-input').first()).toBeVisible({ timeout: 15_000 });
  const first = page.locator('.conversation-name-input').first();
  await first.click();
  await page.keyboard.type('Elena');
  await page.keyboard.press(' ');
  await expect(first).toHaveValue('Elena ');
  await page.keyboard.press('Backspace');
  await expect(first).toHaveValue('Elena');
  // The last-name field takes typing as well — click it over. (The fields'
  // Tab handling toggles twice on one press — the input's own keydown
  // listener and the screen-level handleKey each call
  // focusNameField(1 - nameFocused) — a pre-existing ConversationScreen
  // quirk, not this spec's subject.)
  const second = page.locator('.conversation-name-input').nth(1);
  await second.click();
  await expect(second).toBeFocused();
  await page.keyboard.type('Voss');
  // Enter confirms the name (the conversation's own handler).
  await page.keyboard.press('Enter');

  // The done panel closes on Space too (REQ-0014.4 — the done state).
  await expect(page.locator('.conversation-done')).toBeVisible({ timeout: 15_000 });
  await page.keyboard.press(' ');
  await buyShuttle(page);

  // The intro conversation: Space picks the choices exactly as a click did
  // (REQ-0014.4), three times over, then the done panel finishes it.
  await expect(page.locator('.conversation-screen')).toBeVisible({ timeout: 15_000 });
  for (let i = 0; i < 3; i += 1) {
    await expect(page.locator('.conversation-choice').first()).toBeVisible({ timeout: 15_000 });
    await page.keyboard.press(' ');
    await page.waitForTimeout(200);
  }
  await expect(page.locator('.conversation-done')).toBeVisible({ timeout: 15_000 });
  await page.keyboard.press(' ');

  // The quest is accepted and the player is back on the planet menu.
  await expect(page.locator('.planet-menu-screen:not(.is-leaving)')).toBeVisible({ timeout: 15_000 });
});