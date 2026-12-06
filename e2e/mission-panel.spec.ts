import { test, expect, type Page } from '@playwright/test';

// End-to-end: the mission panel (the reference's MissionPanel) — opened from
// the planet menu (the Job Board button and the reference's job-board key,
// j), listing the accepted mission with its details, and the abort flow
// behind the reference's confirm dialog ("Abort mission \"<name\"?"). The
// lifecycle under it is unit-tested in src/game/MissionLine.test.ts and
// src/game/JobBoard.test.ts; this spec drives the UI.

async function startPilotWithShuttle(page: Page) {
  await page.goto('/');
  await expect(page.locator('.menu-screen')).toBeVisible({ timeout: 30_000 });
  await page.locator('.menu-screen .menu-button--primary').click();
  await expect(page.locator('.startconditions-screen')).toBeVisible();
  await page.keyboard.press('Enter'); // the default scenario

  await expect(page.locator('.conversation-name-input').first()).toBeVisible({ timeout: 15_000 });
  await page.locator('.conversation-name-input').first().fill('Elena');
  await page.locator('.conversation-name-input').nth(1).fill('Voss');
  await page.locator('.conversation-name-confirm').click();
  await expect(page.locator('.conversation-done')).toBeVisible({ timeout: 15_000 });
  await page.keyboard.press('Enter');

  await expect(page.locator('.shipyard-screen')).toBeVisible({ timeout: 15_000 });
  await page.locator('.shipyard-card').first().waitFor({ timeout: 15_000 });
  await page.keyboard.press('Enter');
  await expect(page.locator('.shipyard-name-input')).toBeVisible();
  await page.locator('.shipyard-name-input').fill('Watchful');
  await page.keyboard.press('Enter');
  await page.locator('.shipyard-leave').click();
}

async function acceptOffer(page: Page) {
  await expect(page.locator('.conversation-screen')).toBeVisible({ timeout: 20_000 });
  for (let guard = 0; guard < 10; ++guard) {
    const choices = page.locator('.conversation-choice');
    if (await choices.first().isVisible().catch(() => false)) {
      await page.keyboard.press('Enter');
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

test('mission panel: list, details, the cancel path and the abort', async ({ page }) => {
  await startPilotWithShuttle(page);

  // Accept Intro [0] at New Boston.
  await acceptOffer(page);
  await expect(page.locator('.planet-menu-screen:not(.is-leaving)')).toBeVisible({ timeout: 15_000 });

  // Open the panel with the button — the left column, above Player Info.
  await page.locator('.planet-menu-missions').click();
  await expect(page.locator('.mission-screen')).toBeVisible({ timeout: 15_000 });

  // The list: the accepted mission, its substituted title, no deadline badge.
  await expect(page.locator('.mission-list-label')).toHaveText('Your current missions:');
  await expect(page.locator('.mission-entry').first()).toContainText('Passenger to New Greenland');
  await expect(page.locator('.mission-entry-deadline')).toHaveCount(0);

  // The details: the substituted description, the route, and what the
  // mission carries — the accept-time reservation in the hold.
  await expect(page.locator('.mission-detail-title')).toContainText('Passenger to New Greenland');
  await expect(page.locator('.mission-detail-text')).toContainText('ride along with you to New Greenland');
  await expect(page.locator('.mission-info')).toContainText('New Boston → New Greenland');
  await expect(page.locator('.mission-info')).toContainText('Carrying: 1 passenger');

  // The cancel path: A opens the confirm; Escape cancels — the mission stays.
  await page.keyboard.press('A');
  await expect(page.locator('.dialog-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.dialog-body')).toContainText('Abort mission "Passenger to New Greenland"?');
  await page.keyboard.press('Escape');
  await expect(page.locator('.mission-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.mission-entry').first()).toContainText('Passenger to New Greenland');

  // The abort: A → confirm → ok. The conditions carry the reference's triple
  // (--active, ++aborted, ++failed) and the mission leaves the list.
  await page.keyboard.press('A');
  await expect(page.locator('.dialog-screen')).toBeVisible({ timeout: 15_000 });
  await page.keyboard.press('Enter');
  await expect(page.locator('.mission-empty')).toContainText('No accepted missions.', { timeout: 15_000 });

  const state = await page.evaluate(() => {
    const game = (window as any).__boundlessSky;
    return {
      accepted: game.player.acceptedMissions.map((m: any) => m.name),
      aborted: game.player.conditions.get('Intro [0]: aborted'),
      failed: game.player.conditions.get('Intro [0]: failed'),
      active: game.player.conditions.get('Intro [0]: active'),
    };
  });
  expect(state.accepted).toEqual([]);
  expect(state.aborted).toBe(1);
  expect(state.failed).toBe(1);
  expect(state.active).toBe(0);
  const quest = await page.evaluate(() => (window as any).__boundlessSky.questState());
  expect(quest.missions.find((m: any) => m.name === 'Intro [0]').state).toBe('aborted');

  // Back to the planet menu — and the aborted mission never re-offers (the
  // repeat cap: ": offered" is at its limit, and the mission is failed).
  await page.keyboard.press('Escape');
  await expect(page.locator('.planet-menu-screen:not(.is-leaving)')).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(800); // the offer step has run by now
  await expect(page.locator('.conversation-screen')).toHaveCount(0);

  // The reference's planet-panel key reopens the panel.
  await page.keyboard.press('j');
  await expect(page.locator('.mission-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.mission-empty')).toContainText('No accepted missions.');
});

test('mission markers: an accepted mission\'s destination shows on the star map', async ({ page }) => {
  await startPilotWithShuttle(page);

  // Accept Intro [0] — its destination (New Greenland) becomes a marker on
  // the star map (the reference's MapPanel::DrawMissions).
  await acceptOffer(page);
  await expect(page.locator('.planet-menu-screen:not(.is-leaving)')).toBeVisible({ timeout: 15_000 });

  // The markers hook: one marker, satisfied, at New Greenland's system.
  const markers = await page.evaluate(() => (window as any).__boundlessSky.mapMissionMarkers());
  expect(markers).toHaveLength(1);
  expect(markers[0].system).toBeTruthy();
  expect(markers[0].satisfied).toBe(true);
  expect(markers[0].name).toBe('Passenger to New Greenland');

  // Depart and open the star map: the marker draws (async — the planet→system
  // index resolves after the map opens). The map needs the flight scene
  // resolved first (FlightScreen.openMap bails without a system).
  await page.locator('.planet-menu-depart').click();
  await expect(page.locator('.flight-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.flight-status')).toHaveText('coasting', { timeout: 15_000 });
  await page.keyboard.press('m');
  await expect(page.locator('.map-overlay')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.map-mission-marker').first()).toBeVisible({ timeout: 15_000 });
  const title = await page.locator('.map-mission-marker').first().locator('title').textContent();
  expect(title).toBe('Passenger to New Greenland');

  // The legend explains the dots while any are on the map.
  await expect(page.locator('.map-legend')).toBeVisible();
  await expect(page.locator('.map-legend')).toContainText('Mission destination');
  await expect(page.locator('.map-legend')).toContainText('Blocked mission');
  // The waypoint-color kinds share the legend's third row (gap #4); the job
  // pointers carry their own rows (gap #6 — the available/unavailable
  // job colors, interfaces.txt:90,92).
  await expect(page.locator('.map-legend')).toContainText('Waypoint / stopover / mark / tracked');
  await expect(page.locator('.map-legend')).toContainText('Available job; can accept');
  await expect(page.locator('.map-legend')).toContainText('Unavailable job; cannot accept');
  const legendDots = page.locator('.map-legend-dot');
  await expect(legendDots).toHaveCount(5);
  // The legend swatches carry the same colors as the marker fills.
  const legendColors = await legendDots.evaluateAll((dots) =>
    dots.map((d) => getComputedStyle(d).backgroundColor));
  const markerColor = await page.locator('.map-mission-marker').first().getAttribute('fill');
  expect(legendColors[0]).toBe(markerColor);

  // The abort releases the reservation — the marker goes with it.
  await page.keyboard.press('d'); // close the map
  await expect(page.locator('.map-overlay')).toBeHidden({ timeout: 10_000 });
});