// tier: fast
import { test, expect } from '@playwright/test';

// The phone control scheme. The controls are forced on with the localStorage
// flag (src/util/device.ts) so a desktop browser can drive them; the suite
// checks what a thumb needs: hold-to-fire, the one-finger-turn / two-finger-
// thrust view gestures, the targeting row, the header Map button, and a
// shipyard whose Leave/Buy stay reachable without hunting for the fold.

async function reachShipyard(page): Promise<void> {
  await page.goto('/');
  await page.locator('.menu-screen .menu-button--primary').click();
  await page.locator('.startconditions-row').first().click();
  await page.locator('.startconditions-button--start').click();
  await page.locator('.conversation-name-input').first().fill('Test');
  await page.locator('.conversation-name-input').nth(1).fill('Pilot');
  await page.locator('.conversation-name-confirm').click();
  await page.locator('.conversation-done').last().click();
  await page.locator('.shipyard-screen').waitFor({ timeout: 20_000 });
}

async function buyAndFly(page): Promise<void> {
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
  await page.locator('.flight-screen').waitFor({ timeout: 20_000 });
}

test.describe('mobile flight controls', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true });

  // e2e-tier because: pointer hold and tap gestures on the touch-control scheme — real pointer input a thumb provides.
  test('hold-to-fire, the targeting row and the Map button answer a thumb', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('boundless-sky:touch-controls', '1'));
    await reachShipyard(page);
    await buyAndFly(page);
    // Traffic seeds on the first engine step after the async fleet-data
    // loads resolve (FlightScreen.initTrafficFleet), and the arrival rolls
    // keep spawning after that — a fixed wait bets on the machine being
    // idle enough for the loads to finish in time (they outlast it under
    // parallel load). Wait for the first traffic ship to actually exist:
    // every ship in-system gets a sprite in .flight-traffic the moment it
    // spawns, so the targeting row below is asked with a ship present —
    // the feedback that answers is the "Targeted" message (the per-frame
    // status line would overwrite a "No ships" one before it can be read).
    await expect
      .poll(async () => page.locator('.flight-traffic [data-ship]').count(), {
        timeout: 45_000,
        message: 'a traffic ship spawns in-system',
      })
      .toBeGreaterThan(0);

    await expect(page.locator('.flight-touch-fire')).toBeVisible();
    await expect(page.locator('.flight-touch-target')).toHaveCount(3);

    // Geometry: the header stays at the top, and the controls sit above the
    // bottom bar — however tall the bar wraps in this orientation.
    const header = await page.locator('.flight-header').boundingBox();
    expect(header).not.toBeNull();
    // The leaving overlay screens and the view's entry settle within a few
    // hundred ms of the flight view mounting — a one-shot sample catches
    // the offset (the header measured 19px at coasting and 0 by +400ms,
    // with a leaving screen still mounted at the sample). Poll the
    // condition rather than the sample (REQ-0028.5).
    await expect
      .poll(async () => (await page.locator('.flight-header').boundingBox())?.y ?? -1, {
        timeout: 5_000,
        message: 'the header settles at the top',
      })
      .toBe(0);
    const hud = await page.locator('.flight-hud').boundingBox();
    expect(hud).not.toBeNull();
    for (const sel of ['.flight-touch-fire', '.flight-touch-targets']) {
      const box = await page.locator(sel).boundingBox();
      expect(box, sel).not.toBeNull();
      expect(box!.y + box!.height, sel).toBeLessThanOrEqual(hud!.y + 1);
    }

    // The hold: the press lights the button, the release clears it.
    const fire = page.locator('.flight-touch-fire');
    await fire.dispatchEvent('pointerdown');
    await expect(fire).toHaveClass(/is-held/);
    await fire.dispatchEvent('pointerup');
    await expect(fire).not.toHaveClass(/is-held/);

    // The Board button (SPEC-0030 REQ-0030.14): the touch path to the
    // board command — with no lock the hint names both targets.
    await page.locator('.flight-touch-board').click();
    await expect(page.locator('.flight-message')).toContainText('Target a ship or click an asteroid', { timeout: 10_000 });

    // The targeting row reports back — with a ship present (waited for
    // above), Nearest answers with the "Targeted" message.
    await page.locator('.flight-touch-target', { hasText: 'Nearest' }).click();
    const feedback =
      ((await page.locator('.flight-message').textContent()) ?? '') +
      ((await page.locator('.flight-status').textContent()) ?? '');
    expect(feedback).toMatch(/Targeted|No ships|politics/i);

    // With the row's ship locked, the tap carries the board order's own
    // CanBoard refusal over the touch path — the key path's gates are
    // e2e/ship-orders.spec.ts's, the button path's ride the orders cluster.
    await page.locator('.flight-touch-board').click();
    await expect(page.locator('.flight-message')).toContainText('cannot be boarded', { timeout: 10_000 });

    // The header Map button opens the star map; the controls hide under it.
    await page.locator('.flight-map-button').click();
    await expect(page.locator('.map-overlay')).toBeVisible();
    await expect(page.locator('.flight-touch')).toBeHidden();
    await page.locator('.map-overlay .map-button', { hasText: 'Done' }).click();
    await expect(page.locator('.flight-touch')).toBeVisible();
  });

  // e2e-tier because: multi-touch pointer gestures — one finger turns, two thrust; real pointer input.
  test('one finger turns, two fingers thrust: the gesture scheme answers a thumb', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('boundless-sky:touch-controls', '1'));
    await reachShipyard(page);
    await buyAndFly(page);
    await expect(page.locator('.flight-status')).toHaveText('coasting', { timeout: 15_000 });

    const speed = async (): Promise<number> => {
      const text = await page.locator('.flight-speed-current').textContent();
      return parseInt(text ?? '0', 10);
    };
    const before = await speed();
    expect(before).toBeGreaterThan(0);

    const view = page.locator('.flight-map');
    const box = (await view.boundingBox())!;

    // The gesture: finger 1 holds (turn only), finger 2 joins (thrust).
    // The asteroid field scatters rocks evenly and a press on one never
    // steers (defect 4 — rocks are click surfaces) — a press that lands
    // on a rock does not answer; lift, shift the press point and try
    // again (the field drifts too).
    const pressAt = async (pointerId: number, fx: number, fy: number): Promise<void> => {
      await view.dispatchEvent('pointerdown', {
        pointerId,
        isPrimary: pointerId === 1,
        pointerType: 'touch',
        clientX: box.x + box.width * fx,
        clientY: box.y + box.height * fy,
      });
    };
    const lift = async (): Promise<void> => {
      await view.dispatchEvent('pointerup', { pointerId: 1, pointerType: 'touch' });
      await view.dispatchEvent('pointerup', { pointerId: 2, pointerType: 'touch' });
    };

    let turned = before;
    let held = 0;
    const spots: [number, number][] = [[0.75, 0.5], [0.7, 0.35], [0.8, 0.65], [0.65, 0.5]];
    for (const [fx, fy] of spots) {
      // The single-finger hold (defect 3 — the old scheme thrust on it):
      // the press turns the ship toward the held point ONLY. Hold past
      // the tap threshold so the press activates as a steer, then check
      // the speed — coasting holds it (no drag while not thrusting).
      await pressAt(1, fx, fy);
      await page.waitForTimeout(400);
      turned = await speed();
      expect(Math.abs(turned - before)).toBeLessThanOrEqual(4);
      // The second finger: thrust along the facing (the ship still turns
      // toward the first finger — the owner's two-finger gesture). Poll
      // the speed instead of betting on one window — under a loaded
      // machine the engine loop (rAF) can run few steps per wall second,
      // and the climb is ~4 u/s per step (the keyboard thrust test's
      // numbers).
      await pressAt(2, fx, fy + 0.05);
      let rose = turned;
      for (let i = 0; i < 15 && rose <= turned + 30; i += 1) {
        await page.waitForTimeout(200);
        rose = await speed();
      }
      // The release of both fingers, then the readout — the speed at the
      // moment of release is what the coast holds (reading before the
      // release would catch the ship still climbing).
      await lift();
      held = await speed();
      if (held > turned + 30) break;
      // The press did not answer (a rock under it, most likely) — the
      // field drifted; try the next spot.
      await page.waitForTimeout(600);
    }
    expect(held).toBeGreaterThan(turned + 30);

    // Momentum — no drag while coasting, so the speed holds.
    await page.waitForTimeout(500);
    const coast = await speed();
    expect(Math.abs(coast - held)).toBeLessThanOrEqual(2);
    await expect(page.locator('.flight-status')).toHaveText('coasting');
  });

  // e2e-tier because: thumb hold and tap on the touch controls and the landing autopilot they command — real pointer input.
  test('the thrust hold and the land button answer a thumb (SPEC-0032)', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('boundless-sky:touch-controls', '1'));
    await reachShipyard(page);
    await buyAndFly(page);
    await expect(page.locator('.flight-status')).toHaveText('coasting', { timeout: 15_000 });

    // The thrust hold (REQ-0032.1): the press lights the pill, the hold
    // climbs the speed past the coast figure, the release clears the hold.
    // The climb is polled (the climb is ~4 u/s per step and the engine loop
    // can run few steps per wall second under load — the gesture test's
    // numbers), never a fixed wait.
    const thrust = page.locator('.flight-touch-thrust');
    await expect(thrust).toBeVisible();
    const speed = async (): Promise<number> =>
      parseInt((await page.locator('.flight-speed-current').textContent()) ?? '0', 10);
    const before = await speed();
    expect(before).toBeGreaterThan(0);
    await thrust.dispatchEvent('pointerdown');
    await expect(thrust).toHaveClass(/is-held/);
    await expect
      .poll(speed, { timeout: 10_000, message: 'the thrust hold climbs' })
      .toBeGreaterThan(before + 30);
    await thrust.dispatchEvent('pointerup');
    await expect(thrust).not.toHaveClass(/is-held/);

    // The land button (REQ-0032.2): the touch path to engageLand — with
    // nothing targeted it flies to the nearest planet. While the takeoff
    // grace holds (the ship has not drifted clear of the departure planet
    // yet) the tap re-posts the hint instead, so the poll taps again until
    // the nav line reads the engaged autopilot.
    await expect
      .poll(async () => {
        await page.locator('.flight-touch-land').click();
        return (await page.locator('.flight-nav').textContent()) ?? '';
      }, { timeout: 20_000, message: 'the landing autopilot engages' })
      .toContain('Landing on');

    // The held Thrust cancels the landing autopilot on the reference's
    // manual-cancel rule (REQ-0032.1): the nav line leaves "Landing on:"
    // while the pill is held — the cancel clause pinned, not just read
    // (review finding 4).
    await thrust.dispatchEvent('pointerdown');
    await expect(page.locator('.flight-nav')).not.toContainText('Landing on', { timeout: 10_000 });
    await thrust.dispatchEvent('pointerup');
  });

  // e2e-tier because: multi-touch pinch pointer gestures on the map — real pointer input.
  test('pinch zooms the map (SPEC-0032 REQ-0032.3)', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('boundless-sky:touch-controls', '1'));
    await reachShipyard(page);
    await buyAndFly(page);
    const readout = page.locator('.flight-zoom-readout');
    await expect(readout).toHaveText('100%');
    const view = page.locator('.flight-map');
    const box = (await view.boundingBox())!;
    // Spot pairs clear of the click surfaces (planets, ships, rocks — a
    // press on one never steers or pinches, the gesture test's defect-4
    // rule); a pair that lands on one simply does not answer, and the next
    // pair is tried.
    const spots: [[number, number], [number, number]][] = [
      [[0.25, 0.75], [0.45, 0.75]],
      [[0.55, 0.8], [0.75, 0.8]],
      [[0.3, 0.35], [0.5, 0.35]],
    ];
    const read = async (): Promise<string> => (await readout.textContent()) ?? '';
    const down = (pointerId: number, isPrimary: boolean, x: number, y: number) =>
      view.dispatchEvent('pointerdown', {
        pointerId, isPrimary, pointerType: 'touch', clientX: x, clientY: y,
      });
    const move = (pointerId: number, x: number, y: number) =>
      view.dispatchEvent('pointermove', { pointerId, pointerType: 'touch', clientX: x, clientY: y });
    const up = (pointerId: number) =>
      view.dispatchEvent('pointerup', { pointerId, pointerType: 'touch' });
    // Spread leg, per spot: first a zero-distance pair (two fingers on one
    // pixel) spread once — the guard re-anchors instead of dividing by zero
    // and snapping to the top step (review finding 2); then the pair spreads
    // past the threshold and the ladder steps UP to 200% (a 180px pair from
    // a 100px anchor: ratio 1.8, the nearest step). A spot that lands on a
    // click surface never tracks, reads 100% throughout, and is skipped.
    let spreadSpot: [[number, number], [number, number]] | null = null;
    for (const spot of spots) {
      const [a, b] = spot;
      const ax = box.x + box.width * a[0];
      const ay = box.y + box.height * a[1];
      const bx = box.x + box.width * b[0];
      await down(1, true, ax, ay);
      await down(2, false, ax, ay);
      await move(2, ax + 100, ay);
      if ((await read()) !== '100%') {
        await up(1);
        await up(2);
        continue;
      }
      await move(2, ax + 180, ay);
      const spread = await read();
      await up(1);
      await up(2);
      if (spread === '200%') {
        spreadSpot = spot;
        break;
      }
    }
    expect(spreadSpot, 'the spread steps the ladder to 200%').not.toBeNull();
    // Converge leg: a pair 200px apart closes to 150px (the anchor the
    // first move sets) and then to 75px — ratio 0.5 against the 200%
    // anchor, the ladder steps back DOWN to 100%. Direction pinned both
    // ways (review finding 1). Candidate x positions clear of the click
    // surfaces; a pair that lands on one never tracks and is skipped.
    let converged = '';
    for (const fx of [0.25, 0.5, 0.12]) {
      const px = box.x + box.width * fx;
      const py = box.y + box.height * 0.7;
      await down(1, true, px, py);
      await down(2, false, px + 200, py);
      await move(2, px + 150, py);
      await move(2, px + 75, py);
      converged = await read();
      await up(1);
      await up(2);
      if (converged === '100%') break;
    }
    expect(converged, 'the converge steps the ladder back down').toBe('100%');
  });

  // e2e-tier because: phone-landscape layout — the bar's row figure and the controls' clearance from the corner HUD are real geometry.
  test('the landscape bar leaves the map the screen and the corner HUD clear (SPEC-0032)', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('boundless-sky:touch-controls', '1'));
    await reachShipyard(page);
    await buyAndFly(page);
    // The bar settles once the ship's data lands (its loading row and the
    // live readouts change the bar's height); the figures below are only
    // meaningful on the settled layout.
    await expect(page.locator('.flight-status')).not.toHaveClass(/is-loading/, { timeout: 15_000 });
    // The bar is one unwrapped row at the compressed figure (REQ-0032.5):
    // the landscape phone's two-row bar was the owner's complaint.
    await expect
      .poll(async () => (await page.locator('.flight-hud').boundingBox())?.height ?? -1, {
        timeout: 5_000,
        message: 'the bar settles at one row',
      })
      .toBeLessThanOrEqual(48);
    // One pass, one instant — the boxes below are compared against each
    // other, so they must come from the same layout.
    const [hud, map, corner] = await Promise.all([
      page.locator('.flight-hud').boundingBox(),
      page.locator('.flight-map-wrap').boundingBox(),
      page.locator('.corner-hud').boundingBox(),
    ]);
    expect(hud).not.toBeNull();
    expect(map).not.toBeNull();
    expect(corner).not.toBeNull();
    // The map row (the grid's 1fr) takes every pixel the bar gives back —
    // within a few px of sub-pixel layout slack.
    expect(map!.y + map!.height).toBeGreaterThanOrEqual(hud!.y - 4);
    // No touch control sits on the corner HUD's fixed top-right block
    // (REQ-0032.4) — the old right-hand stack did.
    type Box = { x: number; y: number; width: number; height: number };
    const overlaps = (a: Box, b: Box): boolean =>
      !(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y);
    for (const sel of ['.flight-touch-actions', '.flight-touch-thrust', '.flight-touch-fire', '.flight-touch-targets']) {
      const box = (await page.locator(sel).boundingBox())!;
      expect(overlaps(box, corner), `${sel} clear of the corner HUD`).toBe(false);
      // Above the bar, however tall it wraps (the existing contract).
      expect(box.y + box.height, `${sel} above the bar`).toBeLessThanOrEqual(hud.y + 1);
    }
  });

  // e2e-tier because: phone-viewport layout — the footer stays reachable without hunting for the fold.
  test('the shipyard footer stays reachable on a phone', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('boundless-sky:touch-controls', '1'));
    await reachShipyard(page);
    await page.waitForTimeout(600);

    // Sticky and sealed: both actions sit inside the viewport without
    // scrolling the stock list to the fold.
    const viewport = page.viewportSize()!;
    for (const sel of ['.shipyard-buy', '.shipyard-leave']) {
      const box = await page.locator(sel).boundingBox();
      expect(box, sel).not.toBeNull();
      expect(box!.y + box!.height, sel).toBeLessThanOrEqual(viewport.height);
    }

    await page.locator('.shipyard-leave').click();
    await expect(page.locator('.planet-menu-screen')).toBeVisible();
  });
});