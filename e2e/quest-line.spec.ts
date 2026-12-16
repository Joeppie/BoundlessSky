// tier: full
import { test, expect, type Page } from '@playwright/test';

// End-to-end: the main quest line past the first offer. The headless walk
// (src/game/MissionLine.test.ts) covers the lifecycle in depth; this spec
// drives the same line through the UI — accept Intro [0], land at each
// destination (the debug landAt hook stands in for the flight), walk the
// completion conversations, take the next tier's offer at every hop, and
// close the line at Hestia with the finale conversation. The credit total
// and the quest-state hook confirm the lifecycle ran.
//
// Timing note: after a completion conversation closes, the planet menu opens
// and the offer step runs from it — when the next tier is offerable the offer
// conversation replaces the menu within a frame or two, so the spec asserts
// the menu only where nothing follows it (after an accept, or at the end).

async function questState(page: Page) {
  return page.evaluate(() => (window as any).__boundlessSky.questState());
}

async function landAt(page: Page, planet: string) {
  const ok = await page.evaluate((name) => (window as any).__boundlessSky.landAt(name), planet);
  expect(ok).toBe(true);
}

// Start the default scenario and buy the Shuttle (a Transport — it opens the
// transport tier after Intro [0]). Same steps as new-pilot-flow.spec.ts.
async function startPilotWithShuttle(page: Page) {
  await page.goto('/');
  await expect(page.locator('.menu-screen')).toBeVisible({ timeout: 30_000 });
  // Pin the random generator for the whole walk. The intro line carries no
  // random gates, but the whole tree's side events do — Exotic Life: New
  // Greenland and the New China Mourners are `random < 10`, and with the
  // offer list rebuilt per step (the pre-fix re-roll) a 10%-per-step gate
  // opened with near-certainty over the walk's many steps, replacing the
  // planet menu the spec settles on. player.rand is injected once here and
  // survives new()/clear() (the generator closure reads it at roll time);
  // 0.99 fails every `random < N` gate the line's planets could roll.
  await page.evaluate(() => {
    (window as any).__boundlessSky.player.rand = () => 0.99;
  });
  await page.locator('.menu-screen .menu-button--primary').click();
  await expect(page.locator('.startconditions-screen')).toBeVisible();
  await page.locator('.startconditions-row').first().click(); // deliberate pick (no preselection)
  await page.keyboard.press('Enter'); // the default scenario

  await expect(page.locator('.conversation-name-input').first()).toBeVisible({ timeout: 15_000 });
  await page.locator('.conversation-name-input').first().fill('Elena');
  await page.locator('.conversation-name-input').nth(1).fill('Voss');
  await page.locator('.conversation-name-confirm').click();
  await expect(page.locator('.conversation-done')).toBeVisible({ timeout: 15_000 });
  await page.keyboard.press('Enter');

  await expect(page.locator('.shipyard-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.shipyard-card').first()).toContainText('Shuttle');
  await page.keyboard.press('Enter'); // buy → the confirmation (SPEC-0048)
  await page.keyboard.press('Enter'); // OK → the name panel
  await expect(page.locator('.shipyard-name-input')).toBeVisible();
  await page.locator('.shipyard-name-input').fill('Watchful');
  await page.keyboard.press('Enter');
  await page.locator('.shipyard-leave').click();
}

// Accept the offered quest conversation: pick the first choice at every
// choice node, then [done]. (Every offer on the line ends in `accept`.)
async function acceptOffer(page: Page) {
  await expect(page.locator('.conversation-screen')).toBeVisible({ timeout: 20_000 });
  for (let guard = 0; guard < 10; ++guard) {
    const choices = page.locator('.conversation-choice');
    if (await choices.first().isVisible().catch(() => false)) {
      await page.keyboard.press('Enter'); // choice 1 — the accepting one
      continue;
    }
    const done = page.locator('.conversation-done');
    if (await done.isVisible().catch(() => false)) {
      await page.keyboard.press('Enter');
      return;
    }
    await page.waitForTimeout(120);
  }
  throw new Error('the offer conversation never reached [done]');
}

// The on-complete conversation at a landing: its distinctive text, then [done].
async function readCompletion(page: Page, contains: string) {
  await expect(page.locator('.conversation-screen')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.conversation-text').first()).toContainText(contains, { timeout: 15_000 });
  await page.keyboard.press('Enter'); // [done]
}

// Decline the offered side event: pick the second choice (the declining
// one), which ends the conversation on `decline` — the chosen choice's text
// is appended and [done] opens, exactly as acceptOffer's accept path does.
// Pressing [done] fires onDone(-2) → decline → the planet menu. Used at the
// line's terminus, where the whole tree's side events ride the offer surface
// too (see the Hestia block).
async function declineOffer(page: Page) {
  await expect(page.locator('.conversation-screen')).toBeVisible({ timeout: 20_000 });
  for (let guard = 0; guard < 10; ++guard) {
    const choices = page.locator('.conversation-choice');
    if (await choices.first().isVisible().catch(() => false)) {
      await page.keyboard.press('ArrowDown'); // move to choice 2 — (Decline.)
      await page.keyboard.press('Enter');     // pick it
      continue;
    }
    const done = page.locator('.conversation-done');
    if (await done.isVisible().catch(() => false)) {
      await page.keyboard.press('Enter');
      return;
    }
    await page.waitForTimeout(120);
  }
  throw new Error('the decline conversation never reached [done]');
}

// e2e-tier because: the longest multi-screen ritual — every hop of land, conversation and offer in the quest chain.
test('quest line: the transport chain from New Boston to Hestia', async ({ page }) => {
  await startPilotWithShuttle(page);

  // --- Intro [0]: offered at New Boston, accepted. ------------------------
  await expect(page.locator('.conversation-screen')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.conversation-kicker')).toHaveText('Quest');
  await acceptOffer(page);
  await expect(page.locator('.planet-menu-screen:not(.is-leaving)')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.planet-menu-title')).toHaveText('New Boston');

  // --- Complete Intro [0] at New Greenland: the on-complete conversation,
  // then the transport tier's offer pops from the planet menu that follows. --
  await landAt(page, 'New Greenland');
  await readCompletion(page, 'Congrats on your first trip');
  await expect(page.locator('.conversation-screen')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.conversation-text').first()).toContainText('Wonderful to see you again', { timeout: 15_000 });

  let state = await questState(page);
  expect(state.planet).toBe('New Greenland');
  expect(state.credits).toBe(152_000); // 142 000 after the ship + 10 000
  expect(state.missions.find((m: any) => m.name === 'Intro [0]').state).toBe('done');

  // --- Intro [1 Transport]: accept; the menu settles (nothing else to offer).
  await acceptOffer(page);
  await expect(page.locator('.planet-menu-screen:not(.is-leaving)')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.planet-menu-title')).toHaveText('New Greenland');
  state = await questState(page);
  expect(state.missions.find((m: any) => m.name === 'Intro [1 Transport]').state).toBe('active');
  // The family of five boards: the reservation occupies the Shuttle's bunks.
  const carried = await page.evaluate(() =>
    (window as any).__boundlessSky.player.missionPassengers.get('Intro [1 Transport]') ?? null);
  expect(carried).toBe(5);

  // --- Complete Intro [1] at New China, then Intro [2]'s offer pops. -------
  await landAt(page, 'New China');
  await readCompletion(page, 'Hendersons');
  await expect(page.locator('.conversation-screen')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.conversation-text').first()).toContainText('carrying some tourists', { timeout: 15_000 });
  state = await questState(page);
  expect(state.credits).toBe(192_000); // + 40 000
  expect(state.missions.find((m: any) => m.name === 'Intro [1 Transport]').state).toBe('done');

  // --- Intro [2 Transport]: accept; the menu settles. ----------------------
  await acceptOffer(page);
  await expect(page.locator('.planet-menu-screen:not(.is-leaving)')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.planet-menu-title')).toHaveText('New China');

  // --- Complete Intro [2] at Earth, then Intro [3]'s offer pops. -----------
  await landAt(page, 'Earth');
  await readCompletion(page, 'pickpockets');
  await expect(page.locator('.conversation-screen')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.conversation-text').first()).toContainText('where our race began', { timeout: 15_000 });
  state = await questState(page);
  expect(state.credits).toBe(212_000); // + 20 000
  expect(state.missions.find((m: any) => m.name === 'Intro [2 Transport]').state).toBe('done');

  // --- Intro [3 Transport] ("intro earth offer"): accept; menu settles. ----
  await acceptOffer(page);
  await expect(page.locator('.planet-menu-screen:not(.is-leaving)')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.planet-menu-title')).toHaveText('Earth');

  // --- Complete the line at Hestia: the finale conversation. ----------------
  await landAt(page, 'Hestia');
  await expect(page.locator('.conversation-screen')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.conversation-text').first()).toContainText('How do I look?', { timeout: 15_000 });
  // The file-level substitution resolved for the default start.
  await expect(page.locator('.conversation-text').first()).toContainText('lifelong textile worker');
  // First question: "Like a millionaire." (choice 1) → the Q&A hub.
  await page.keyboard.press('Enter');
  // The hub offers five questions; the last one ends the conversation.
  await expect(page.locator('.conversation-choice').last()).toContainText('I\'m ready to go out on my own.', { timeout: 15_000 });
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('.conversation-done')).toBeVisible({ timeout: 15_000 });
  await page.keyboard.press('Enter');

  // At Hestia the line is closed — but the whole tree rides the offer surface
  // too: "Pookie, Part 1" (human missions.txt:230-249) carries no to-offer
  // gate and offers here unconditionally. The captain declines the side
  // event; the menu then settles and the line's closure is verified.
  await declineOffer(page);
  await expect(page.locator('.planet-menu-screen:not(.is-leaving)')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.planet-menu-title')).toHaveText('Hestia');
  state = await questState(page);
  expect(state.planet).toBe('Hestia');
  expect(state.credits).toBe(242_000); // + 30 000
  for (const name of ['Intro [0]', 'Intro [1 Transport]', 'Intro [2 Transport]', 'Intro [3 Transport]']) {
    expect(state.missions.find((m: any) => m.name === name).state, name).toBe('done');
  }
  // The finale's log entries: James retired to Hestia.
  const james = await page.evaluate(() =>
    (window as any).__boundlessSky.player.specialLogs.get('Minor People')?.get('James')?.paragraphs?.[0] ?? null);
  expect(james).toContain('Hestia');
});