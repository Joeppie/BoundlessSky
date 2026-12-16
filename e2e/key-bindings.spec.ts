// tier: fast
import { test, expect, type Page } from '@playwright/test';

// The key bindings (issue #27, SPEC-0012) — the issue's acceptance sketch:
// rebind → honoured in the flight view → persisted across reload → reset
// restores the defaults. Plus the menu-side interactions: the capture
// state, the Escape cancel, the menu-key confirmation (the reference's
// PreferencesPanel.cpp:322-337), the clear control, the conflict marker
// and the reset control.
//
// The flight leg reuses the same start steps as flight.spec.ts (the
// new-pilot flow + the departure) — copied here so the specs stay
// independent files.

// The pilot start flow — the same steps flight.spec.ts drives: scenario
// picker → name → intro conversation → shipyard → buy → quest accept.
async function startPilotAndBuyShip(page: Page) {
  await page.goto('/');
  await expect(page.locator('.menu-screen')).toBeVisible({ timeout: 30_000 });
  await page.locator('.menu-screen .menu-button--primary').click();
  await expect(page.locator('.startconditions-screen')).toBeVisible();
  await page.locator('.startconditions-row').first().click();
  await page.locator('.startconditions-button--start').click();

  await expect(page.locator('.conversation-name-input').first()).toBeVisible({ timeout: 15_000 });
  await page.locator('.conversation-name-input').first().fill('Elena');
  await page.locator('.conversation-name-input').nth(1).fill('Voss');
  await page.locator('.conversation-name-confirm').click();
  await expect(page.locator('.conversation-done')).toBeVisible({ timeout: 15_000 });
  await page.locator('.conversation-done').click();

  await expect(page.locator('.shipyard-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.shipyard-card')).toHaveCount(3, { timeout: 15_000 });
  await page.locator('.shipyard-card').first().click();
  await page.locator('.shipyard-buy').click();
  // The buy confirmation (SPEC-0048) — its OK steps into the name panel.
  await page.locator('.shipyard-confirm-ok').click();
  await expect(page.locator('.shipyard-name-input')).toBeVisible();
  await page.locator('.shipyard-name-input').fill('Watchful');
  await page.locator('.shipyard-name-confirm').click();

  await expect(page.locator('.shipyard-screen')).toBeVisible();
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

  await expect(page.locator('.planet-menu-screen:not(.is-leaving)')).toBeVisible({ timeout: 15_000 });
}

// The main menu's Options action — the options screen (SPEC-0012).
async function openOptions(page: Page) {
  await page.locator('.menu-button', { hasText: 'Options' }).click();
  await expect(page.locator('.options-screen')).toBeVisible();
}

// The row's keycap text (the row's current binding, or the capture/unbound
// state text).
async function rowKeys(page: Page, command: string): Promise<string> {
  return (await page.locator(`.options-row[data-command="${command}"] .options-row-keys`).textContent()) ?? '';
}

// e2e-tier because: real key capture — the options screen records physical key presses and cancels them.
test('the options screen: rows, capture, cancel, clear, conflict, the menu-key confirmation, reset', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await expect(page.locator('.menu-screen')).toBeVisible({ timeout: 30_000 });

  // The Options action opens the screen (the menu's 'o' key rides too).
  await openOptions(page);
  await expect(page.locator('.options-title')).toHaveText('CONTROLS');

  // Every modeled command shows its name and current key — the defaults
  // are the reference's keys.txt letters for the modeled commands (SPEC-
  // 0029; REQ-0012.2). Seventeen: the port's own approach command
  // (SPEC-0027) and the board command (issue #70 / SPEC-0030) joined the
  // table.
  await expect(page.locator('.options-row')).toHaveCount(17);
  expect(await rowKeys(page, 'jump')).toContain('J');
  expect(await rowKeys(page, 'land')).toContain('L');
  expect(await rowKeys(page, 'abort')).toContain('Esc');
  expect(await rowKeys(page, 'forward')).toContain('W');
  expect(await rowKeys(page, 'forward')).toContain('↑');
  expect(await rowKeys(page, 'primary')).toContain('Tab');
  expect(await rowKeys(page, 'board')).toContain('B');
  expect(await rowKeys(page, 'approach')).toContain('Space');
  // The parity pair (issue #25 fork 2): hail T (keys.txt:12), select next
  // ship N (keys.txt:15).
  expect(await rowKeys(page, 'hail')).toContain('T');
  expect(await rowKeys(page, 'target')).toContain('N');
  await expect(page.locator('.options-row[data-command="menu"] .options-row-unbound')).toBeVisible();

  // Click a row → the capture state; Escape cancels it, the binding is
  // unchanged (REQ-0012.3).
  await page.locator('.options-row[data-command="target"] .options-row-main').click();
  await expect(page.locator('.options-row[data-command="target"] .options-row-capture')).toContainText('Press a key');
  await page.keyboard.press('Escape');
  await expect(page.locator('.options-row[data-command="target"] .options-row-capture')).toHaveCount(0);
  expect(await rowKeys(page, 'target')).toContain('N');

  // Rebind Jump J → K: the next keypress becomes the binding (the old key
  // goes with it — the reference's one-keycode-per-command model).
  await page.locator('.options-row[data-command="jump"] .options-row-main').click();
  await page.keyboard.press('k');
  await expect(page.locator('.options-row[data-command="jump"] .options-row-capture')).toHaveCount(0);
  expect(await rowKeys(page, 'jump')).toContain('K');
  expect(await rowKeys(page, 'jump')).not.toContain('J');

  // One key, several commands: bind Target to K as well — both rows keep
  // it and both carry the conflict marker (REQ-0012.4).
  await page.locator('.options-row[data-command="target"] .options-row-main').click();
  await page.keyboard.press('k');
  await expect(page.locator('.options-row[data-command="jump"] .options-conflict')).toBeVisible();
  await expect(page.locator('.options-row[data-command="target"] .options-conflict')).toBeVisible();

  // Clear: the row loses its key; an unbound row's clear is disabled
  // (REQ-0012.6).
  await page.locator('.options-row[data-command="land"] .options-row-clear').click();
  await expect(page.locator('.options-row[data-command="land"] .options-row-unbound')).toBeVisible();
  await expect(page.locator('.options-row[data-command="land"] .options-row-clear')).toBeDisabled();
  // The cleared command stays cleared — Jump and Target keep K.
  expect(await rowKeys(page, 'jump')).toContain('K');
  expect(await rowKeys(page, 'target')).toContain('K');

  // The menu-key confirmation (REQ-0012.5): the reference's dialog,
  // verbatim (PreferencesPanel.cpp:330-333); cancel leaves the binding.
  await page.locator('.options-row[data-command="menu"] .options-row-main').click();
  await expect(page.locator('.options-confirm')).toBeVisible();
  await expect(page.locator('.options-confirm-text')).toHaveText(
    "Rebinding this key will change the keypress you need to access this menu. You really shouldn't rebind this unless needed.",
  );
  await page.locator('.options-confirm-cancel').click();
  await expect(page.locator('.options-confirm')).toHaveCount(0);
  await expect(page.locator('.options-row[data-command="menu"] .options-row-unbound')).toBeVisible();
  // The menu row carries no clear control (PreferencesPanel.cpp:313-318).
  await expect(page.locator('.options-row[data-command="menu"] .options-row-clear')).toHaveCount(0);
  // Confirm → the capture runs and the binding lands.
  await page.locator('.options-row[data-command="menu"] .options-row-main').click();
  await page.locator('.options-confirm-ok').click();
  await expect(page.locator('.options-row[data-command="menu"] .options-row-capture')).toContainText('Press a key');
  await page.keyboard.press('p');
  expect(await rowKeys(page, 'menu')).toContain('P');

  // Reset to defaults (REQ-0012.8): the stored config is discarded — and
  // the defaults are the keys.txt parity set (SPEC-0029 REQ-0029.6).
  await page.locator('.options-reset').click();
  await expect(page.locator('.options-status')).toHaveText('Bindings reset to defaults.');
  expect(await rowKeys(page, 'jump')).toContain('J');
  expect(await rowKeys(page, 'land')).toContain('L');
  expect(await rowKeys(page, 'target')).toContain('N');
  expect(await rowKeys(page, 'hail')).toContain('T');
  expect(await rowKeys(page, 'menu')).toContain('Unbound');
  expect(await page.evaluate(() => localStorage.getItem('boundless-sky:keys'))).toBe(null);

  // Escape closes the screen — back to the main menu; the 'o' key opens
  // it again.
  await page.keyboard.press('Escape');
  await expect(page.locator('.menu-screen')).toBeVisible();
  await page.keyboard.press('o');
  await expect(page.locator('.options-screen')).toBeVisible();
});

// e2e-tier because: real key input honoured in the flight view, and the rebind persists across a page reload.
test('rebind J → K: the flight view honours K, J no longer jumps; it persists across reload; reset restores', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/');
  await expect(page.locator('.menu-screen')).toBeVisible({ timeout: 30_000 });

  // Rebind Jump J → K on the options screen, then back to the menu.
  await openOptions(page);
  await page.locator('.options-row[data-command="jump"] .options-row-main').click();
  await page.keyboard.press('k');
  expect(await rowKeys(page, 'jump')).toContain('K');
  await page.keyboard.press('Escape');
  await expect(page.locator('.menu-screen')).toBeVisible();

  // The pilot and the departure — flight.spec.ts's flow.
  await startPilotAndBuyShip(page);
  await page.locator('.planet-menu-depart').click();
  await expect(page.locator('.flight-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.flight-hud')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.flight-status')).toHaveText('coasting', { timeout: 15_000 });

  // The button hint and the help text read the live bindings
  // (REQ-0012.9): the Jump button's keycap is K, the help says "K jumps".
  await expect(page.locator('.flight-button--warp .menu-key')).toHaveText('K');
  await page.locator('.flight-help-toggle').click();
  await expect(page.locator('.flight-help-panel.is-open')).toBeVisible();
  await expect(page.locator('.flight-help-line', { hasText: 'jumps' }).first()).toContainText('K jumps');

  // J no longer jumps (the issue's acceptance): a stray J engages nothing.
  const kickerBefore = await page.locator('.flight-kicker').allTextContents();
  await page.keyboard.press('j');
  await page.waitForTimeout(1500);
  await expect(page.locator('.flight-message')).not.toContainText('Engaging autopilot');
  await expect(page.locator('.map-overlay')).toBeHidden();
  expect(await page.locator('.flight-kicker').allTextContents()).toEqual(kickerBefore);

  // K jumps: with no course plotted the jump engages the facing-nearest
  // neighbor (the engage message, AI.cpp:4934 — the system varies with the
  // takeoff heading, so the assertion is on the message's shape).
  await page.keyboard.press('k');
  await expect(page.locator('.flight-message')).toContainText('Engaging autopilot to jump to the', { timeout: 15_000 });

  // Persisted across reloads (REQ-0012.7): the bindings live in
  // localStorage — a fresh page still reads K.
  await page.reload();
  await expect(page.locator('.menu-screen')).toBeVisible({ timeout: 30_000 });
  await openOptions(page);
  expect(await rowKeys(page, 'jump')).toContain('K');
  expect(await page.evaluate(() => localStorage.getItem('boundless-sky:keys'))).toContain('"jump":[{"key":"k"}]');

  // Reset restores the defaults (REQ-0012.8).
  await page.locator('.options-reset').click();
  expect(await rowKeys(page, 'jump')).toContain('J');
  expect(await page.evaluate(() => localStorage.getItem('boundless-sky:keys'))).toBe(null);
});

// The speed readout's number (u/s) — the W-thrust leg's observable.
async function speedReadout(page: Page): Promise<number> {
  const text = await page.locator('.flight-speed-current').textContent();
  return parseInt(text ?? '0', 10);
}

// e2e-tier because: real key input — the reference's default binding set under pressed and held keys in the live flight view.
test('the defaults fire their commands; the freed and unmodeled keys do nothing (SPEC-0029)', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/');
  await expect(page.locator('.menu-screen')).toBeVisible({ timeout: 30_000 });

  // The pilot and the departure — flight.spec.ts's flow.
  await startPilotAndBuyShip(page);
  await page.locator('.planet-menu-depart').click();
  await expect(page.locator('.flight-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.flight-hud')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.flight-status')).toHaveText('coasting', { timeout: 15_000 });

  // The button keycaps read the live bindings (REQ-0012.9): Land "L"
  // (keys.txt:10), Jump "J" (keys.txt:14), the Ships button "Esc" — the
  // abort command (SPEC-0015; issue #25 fork 3 stands).
  await expect(page.locator('.flight-button--land .menu-key')).toHaveText('L');
  await expect(page.locator('.flight-button--warp .menu-key')).toHaveText('J');
  await expect(page.locator('.flight-button--ships .menu-key')).toHaveText('Esc');

  // Traffic seeds on the first engine step after the async fleet-data loads
  // resolve (the #64 load-race fix): wait for a ship to exist rather than
  // bet on a wall-clock window.
  await expect
    .poll(async () => page.locator('.flight-traffic [data-ship]').count(), {
      timeout: 45_000,
      message: 'a traffic ship spawns in-system',
    })
    .toBeGreaterThan(0);

  // The freed and unmodeled keys do nothing (REQ-0029.3): H — the old hail
  // key, now unbound (the reference's H is "Fleet: Hold position", a
  // command the port does not model; docs/LIMITS.md) — and R (nearest
  // hostile, inert since SPEC-0006). An unbound key has no dispatch path
  // at all (the binding table pins it — KeyBindings.test.ts), so the
  // observables are read right after the presses: no settle window for a
  // misfire that has no code path to happen in (REQ-0028.5 — poll the
  // state; a fixed wait is a premise gate only).
  const snapshot = async () => ({
    message: (await page.locator('.flight-message').textContent()) ?? '',
    kicker: await page.locator('.flight-kicker').allTextContents(),
    status: (await page.locator('.flight-status').textContent()) ?? '',
  });
  const before = await snapshot();
  await page.keyboard.press('h');
  await page.keyboard.press('r');
  expect(await snapshot()).toEqual(before);
  await expect(page.locator('.map-overlay')).toBeHidden();
  await expect(page.locator('.playerinfo-screen')).toBeHidden();

  // B boards (keys.txt:11 — issue #70 / SPEC-0030 REQ-0030.3): with no
  // ship targeted and no asteroid selected the hint names both targets.
  // The binding table's own pins ride KeyBindings.test.ts; this leg is the
  // real key event reaching them (REQ-0028.1 — poll the DOM, no fixed wait).
  await page.keyboard.press('b');
  await expect(page.locator('.flight-message')).toContainText('Target a ship or click an asteroid', { timeout: 10_000 });

  // T hails (keys.txt:12) — with no ship targeted the hint cites the live
  // target key (REQ-0029.4): "Target a ship first (N), then hail it."
  await page.keyboard.press('t');
  await expect(page.locator('.flight-message')).toContainText('Target a ship first (N), then hail it.', { timeout: 10_000 });

  // N selects the next ship (keys.txt:15 — the port's target command moved
  // from T): the cycle targets and the message cites the live hail key.
  await page.keyboard.press('n');
  await expect(page.locator('.flight-message')).toContainText('Targeted:', { timeout: 10_000 });
  await expect(page.locator('.flight-message')).toContainText('T to hail');

  // The Board button's keycap reads the live binding (issue #70 /
  // REQ-0012.12, REQ-0012.9): the orders cluster shows with the target.
  await expect(page.locator('.flight-button--board .menu-key')).toHaveText('B');

  // Esc opens the ships menu, paused (SPEC-0015 — fork 3 stands: not the
  // reference's main menu); Esc closes it. The menu command stays unbound
  // (SPEC-0012 decision 11).
  await page.keyboard.press('Escape');
  await expect(page.locator('.flight-screen .playerinfo-screen')).toBeVisible({ timeout: 15_000 });
  await page.keyboard.press('Escape');
  await expect(page.locator('.flight-screen .playerinfo-screen')).toBeHidden({ timeout: 10_000 });

  // M opens the star map; M closes it (keys.txt:21 — the map's close set).
  await page.keyboard.press('m');
  await expect(page.locator('.map-overlay')).toBeVisible({ timeout: 20_000 });
  await page.keyboard.press('m');
  await expect(page.locator('.map-overlay')).toBeHidden({ timeout: 10_000 });

  // W rides the movement (REQ-0029.2 — the recorded WASD deviation): held,
  // it thrusts — the speed readout rises above the takeoff coast.
  const coastSpeed = await speedReadout(page);
  await page.keyboard.down('w');
  await expect
    .poll(async () => speedReadout(page), {
      timeout: 15_000,
      message: 'held W thrusts — the speed rises above the coast',
    })
    .toBeGreaterThan(coastSpeed);
  await page.keyboard.up('w');

  // Shift+Down stops (the reference's STOP — shift+BACK, Engine.cpp:
  // 2229-2246; the port's Shift+S rides too, a recorded extra).
  await page.keyboard.down('Shift');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.up('Shift');
  await expect(page.locator('.flight-status')).toHaveText('stopped', { timeout: 20_000 });

  // J jumps (keys.txt:14) — last: with no course plotted the engage picks
  // the facing-nearest neighbor (the engage message, AI.cpp:4934).
  await page.keyboard.press('j');
  await expect(page.locator('.flight-message')).toContainText('Engaging autopilot to jump to the', { timeout: 15_000 });
});
// e2e-tier because: real key input and the real autopilot flight over the live view — the board command closing on a locked rock until the panel opens, the panel's instant actions and the mine job's working ring over the live scene (SPEC-0030, SPEC-0034).
test('the board command flies the ship to a locked rock and opens its panel (SPEC-0030)', async ({ page }) => {
  await startPilotAndBuyShip(page);
  await page.locator('.planet-menu-depart').click();
  await page.locator('.flight-screen').waitFor({ timeout: 20_000 });
  await page.locator('.flight-status').filter({ hasText: 'coasting' }).waitFor({ timeout: 20_000 });

  // Lock a rock: click an on-screen one, retrying while the field drifts
  // (the poll is the wait — the fixed-wait ratchet holds, REQ-0028.5).
  let locked = false;
  for (let attempt = 0; attempt < 12 && !locked; attempt += 1) {
    await page.evaluate(() => {
      const els = [...document.querySelectorAll('.flight-asteroids image[data-asteroid]')];
      const vw = window.innerWidth, vh = window.innerHeight;
      for (const el of els) {
        const r = el.getBoundingClientRect();
        if (r.width === 0) continue;
        const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
        if (cx > vw * 0.12 && cx < vw * 0.88 && cy > vh * 0.12 && cy < vh * 0.75) {
          el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
          return;
        }
      }
    });
    let attemptOk = true;
    try {
      await expect
        .poll(async () => /Target:/.test((await page.locator('.flight-orders-target').textContent().catch(() => '')) ?? ''), {
          timeout: 2_000,
          intervals: [200, 400],
        })
        .toBe(true);
    } catch {
      attemptOk = false;
    }
    locked = locked || attemptOk;
  }
  expect(locked, 'a rock locks from a click').toBe(true);

  await page.keyboard.press('b');
  // The approach closes and holds inside the board band; the panel opens
  // on arrival (REQ-0030.4) — poll the DOM, no fixed wait.
  await expect(page.locator('.flight-asteroid-panel')).toBeVisible({ timeout: 60_000 });
  // Landing is instantaneous (SPEC-0034 REQ-0034.1 — the boarding lockout
  // is withdrawn): the actions are enabled at once, no settling countdown.
  await expect(page.locator('.flight-asteroid-action', { hasText: 'Mine' })).toBeEnabled();
  await expect(page.locator('.flight-asteroid-crew')).toBeHidden();
  // The working mark rides the mine job (SPEC-0034 REQ-0034.4): the pulsing
  // ring over the rock while it works.
  await page.locator('.flight-asteroid-action', { hasText: 'Mine' }).click();
  await expect(page.locator('.flight-mining-ring')).toHaveCount(1, { timeout: 10_000 });
  await expect(page.locator('.flight-asteroid-job-label')).toContainText('Mining');
});
