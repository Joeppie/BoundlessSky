// tier: full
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
  // Pin the random generator (as quest-line.spec.ts does): the whole tree's
  // random-gated side events at New Boston would otherwise ride the offer
  // surface after the abort and break the "the aborted mission never re-
  // offers" check. player.rand survives new()/clear(); 0.99 fails every
  // `random < N` gate.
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
  await page.locator('.shipyard-card').first().waitFor({ timeout: 15_000 });
  await page.keyboard.press('Enter'); // buy → the confirmation (SPEC-0048)
  await page.keyboard.press('Enter'); // OK → the name panel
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

// e2e-tier because: the panel ritual over the planet menu with the reference confirm dialog — multi-screen, real clicks.
test('mission panel: list, details, the cancel path and the abort', async ({ page }) => {
  await startPilotWithShuttle(page);

  // Accept Intro [0] at New Boston.
  await acceptOffer(page);
  await expect(page.locator('.planet-menu-screen:not(.is-leaving)')).toBeVisible({ timeout: 15_000 });

  // Open the panel with the button — the left column, above Player Info.
  await page.locator('.planet-menu-missions').click();
  await expect(page.locator('.mission-screen')).toBeVisible({ timeout: 15_000 });

  // The list: the reference's DrawPanel draws the job board's available jobs
  // over the accepted missions (gap #6) — "Missions available here:" then
  // "Your current missions:". The accepted mission is scoped away from the
  // job entries (the first .mission-entry is a job now).
  await expect(page.locator('.mission-available-label')).toHaveText('Missions available here:');
  await expect(page.locator('.mission-job-entry').first()).toBeVisible();
  await expect(page.locator('.mission-list-label')).toHaveText('Your current missions:');
  await expect(page.locator('.mission-entry:not(.mission-job-entry)').first()).toContainText('Passenger to New Greenland');
  await expect(page.locator('.mission-entry:not(.mission-job-entry) .mission-entry-deadline')).toHaveCount(0);

  // The details pane prefers the available selection (the reference's
  // DrawMissionInfo :938-945 — the available selection when the list is
  // non-empty): it shows the selected job, not the accepted mission. Its
  // title is the first job entry's, and the status offers the accept.
  const firstJobName = (await page.locator('.mission-job-entry .mission-entry-name').first().textContent())?.trim();
  expect(firstJobName).toBeTruthy();
  await expect(page.locator('.mission-detail-title')).toHaveText(firstJobName!);
  await expect(page.locator('.mission-status')).toContainText('Available');

  // The cancel path: A opens the confirm; Escape cancels — the mission stays.
  await page.keyboard.press('A');
  await expect(page.locator('.dialog-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.dialog-body')).toContainText('Abort mission "Passenger to New Greenland"?');
  await page.keyboard.press('Escape');
  await expect(page.locator('.mission-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.mission-entry:not(.mission-job-entry)').first()).toContainText('Passenger to New Greenland');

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

// e2e-tier because: the star chart renders the markers after the accept — rendered output across the menu-to-map ritual.
test('mission markers: an accepted mission\'s destination shows on the star map', async ({ page }) => {
  await startPilotWithShuttle(page);

  // Accept Intro [0] — its destination (New Greenland) becomes a marker on
  // the star map (the reference's MapPanel::DrawMissions).
  await acceptOffer(page);
  await expect(page.locator('.planet-menu-screen:not(.is-leaving)')).toBeVisible({ timeout: 15_000 });

  // The markers hook: the accepted mission's destination pointer, plus the
  // job board's pointers (gap #6 — one per available job at its destination's
  // system). Filter to the destination kind for the accepted mission.
  const markers = await page.evaluate(() => (window as any).__boundlessSky.mapMissionMarkers());
  const dest = markers.filter((m: any) => m.kind === 'destination');
  expect(dest).toHaveLength(1);
  expect(dest[0].system).toBeTruthy();
  expect(dest[0].satisfied).toBe(true);
  expect(dest[0].name).toBe('Passenger to New Greenland');
  // The job pointers ride the same surface (MapPanel.cpp:1734-1745,
  // :1778-1787): the can-accept split colours them, and they never blink
  // (daysLeft null). With the Shuttle's bunk reserved for Intro [0]'s
  // passenger, the jobs needing space the Shuttle lacks are unavailable.
  const jobPointers = markers.filter((m: any) => m.kind === 'available job' || m.kind === 'unavailable job');
  expect(jobPointers.length).toBeGreaterThan(0);
  for (const j of jobPointers) {
    expect(j.daysLeft).toBeNull();
    expect(j.satisfied).toBe(true);
  }

  // Depart and open the star map: the marker draws (async — the planet→system
  // index resolves after the map opens). The map needs the flight scene
  // resolved first (FlightScreen.openMap bails without a system).
  await page.locator('.planet-menu-depart').click();
  await expect(page.locator('.flight-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.flight-status')).toHaveText('coasting', { timeout: 15_000 });
  await page.keyboard.press('m');
  await expect(page.locator('.map-overlay')).toBeVisible({ timeout: 20_000 });
  // The destination marker is the one whose tooltip carries no kind suffix
  // (MapScreen draws job pointers as "<name> (<kind>)"); select it by title.
  const destMarker = page.locator('.map-mission-marker', {
    has: page.locator('title', { hasText: 'Passenger to New Greenland' }),
  });
  await expect(destMarker).toBeVisible({ timeout: 15_000 });
  const title = await destMarker.locator('title').textContent();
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
  // The legend swatches carry the same colors as the marker fills: the first
  // legend row is the active destination color, the destination marker's fill.
  const legendColors = await legendDots.evaluateAll((dots) =>
    dots.map((d) => getComputedStyle(d).backgroundColor));
  const markerColor = await destMarker.getAttribute('fill');
  expect(legendColors[0]).toBe(markerColor);

  // The abort releases the reservation — the marker goes with it.
  await page.keyboard.press('d'); // close the map
  await expect(page.locator('.map-overlay')).toBeHidden({ timeout: 10_000 });
});