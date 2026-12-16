// tier: fast
import { test, expect, type Page } from '@playwright/test';

// The missed click snaps to the nearest targetable (SPEC-0036): a click ~80 px
// off the debug-spawned ship — inside the ~100 px reach, outside the sprite —
// targets it. The pick math and the camera inversion are unit-pinned
// (FlightScreen.test.ts); this proves the click plumbing on a real browser.

async function bootToFlight(page: Page): Promise<void> {
  await page.goto('/');
  await page.locator('.menu-screen .menu-button--primary').click();
  await page.locator('.startconditions-row').first().click();
  await page.locator('.startconditions-button--start').click();
  await page.locator('.conversation-name-input').first().fill('Order');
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

  // The intro quest conversation is offered over the planet menu — the same
  // premise flight.spec's start walk states: wait for the offer as evidence,
  // then walk it (issue #44's shape — a blind fixed wait reads "not rendered
  // yet" as "no offer" and leaves the next click waiting behind the
  // conversation). Done visible → click, else the first choice; the 150 ms
  // wait only spaces the polls.
  const conversation = page.locator('.screen.is-visible.conversation-screen');
  await expect(conversation.first()).toBeVisible({ timeout: 15_000 });
  let finished = false;
  for (let i = 0; i < 20 && !finished; i += 1) {
    const done = conversation.locator('.conversation-done');
    if ((await done.count()) > 0 && (await done.last().isVisible().catch(() => false))) {
      await done.last().click();
      finished = true;
      break;
    }
    const choices = conversation.locator('.conversation-choice');
    if ((await choices.count()) > 0) {
      await choices.first().click();
      continue;
    }
    await page.waitForTimeout(150); // neither is up yet — the next node has not rendered
  }
  expect(finished, 'the quest conversation never reached [done]').toBe(true);

  // Back on the planet menu — depart for the flight view.
  await expect(page.locator('.planet-menu-screen:not(.is-leaving)')).toBeVisible({ timeout: 15_000 });
  await page.locator('.planet-menu-depart').click();
  await page.locator('.flight-screen').waitFor({ timeout: 30_000 });
  // The HUD is the evidence the view is live; the status reads coasting only
  // once the ship scene is loaded and the key handling takes input (the
  // flight.spec departToFlight premise — the stop below must not fire during
  // "Loading ship…", the 2026-12-13 probe's finding). The fleet tick and the
  // catalog load behind it — spawnTarget's poll is the catalog's evidence.
  await expect(page.locator('.flight-hud')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.flight-status')).toHaveText('coasting', { timeout: 15_000 });

  // One zoom step out: the spawn sits 450 u behind the player at the
  // random takeoff heading, so at the default zoom a near-vertical heading
  // (|sin| > ~0.96, ~18% of runs) puts the target's 80 px pull-back point in
  // the header/footer band and the click never reaches the map (the
  // 2026-12-13 flake — the probe caught the click landing on
  // .flight-header/.flight-hud-group). At 70% the 450 u spawn reads 315 px
  // from the centre — clear of both bands at every heading — and the
  // screen-px claims are zoom-invariant (the 80 px offset, the 100 px reach).
  await page.locator('.flight-zoom-row button').first().click();
  await expect(page.locator('.flight-zoom-readout')).toHaveText('70%');
}

// Spawn one debug target (the retry pattern target-status.spec.ts uses — the
// catalog can lag the flight view's first frames). The test does NOT target
// it by name: the click under test is what must do the targeting.
async function spawnTarget(page: Page): Promise<string> {
  let name: string | null = null;
  for (let i = 0; i < 20 && name === null; i += 1) {
    name = await page.evaluate(
      () => (window as never as { __boundlessSky: { debugSpawnOrderTarget(g: string, o: unknown): string | null } }).__boundlessSky.debugSpawnOrderTarget('Pirate', {}),
    );
    if (name === null) await page.waitForTimeout(500);
  }
  expect(name, 'the debug target spawned').not.toBeNull();
  return name!;
}

// e2e-tier because: the snap's click plumbing — a real click on the SVG, the camera transform in the browser — is browser-bound; the pick math is unit-pinned.
test('a click just off a ship targets it', async ({ page }) => {
  await bootToFlight(page);
  // Stop before spawn: the sampled screen position becomes a static premise
  // — a coasting player and the target's decayed velocity would otherwise
  // let the geometry move between the position read and the click. (The
  // band-intercept mode the probe caught is bootToFlight's zoom step; the
  // stop closes the moving-geometry variable with it.)
  await page.keyboard.down('Shift');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.up('Shift');
  await expect(page.locator('.flight-status')).toHaveText('stopped', { timeout: 20_000 });
  const name = await spawnTarget(page);

  // The click point: 80 px from the ship — inside the 100 px reach, outside
  // the sprite. The centre side is the empty side of the field, so it is the
  // first candidate; the perpendiculars and the far side follow. A candidate
  // is rejected when it leaves the map, sits on a targetable's sprite, or
  // has another targetable closer than the ship within the drift margin: an
  // asteroid inside the reach wins the nearest-targetable search (the
  // reference's rule, REQ-0036.1) and the ship is never targeted — the
  // scenario's premise, measured on the DOM (the 2026-12-13 flake: a rock
  // 49 px from the point out-snapped the ship's 80 px). One deterministic
  // pass — no retry band.
  const point = await page.evaluate((n) => {
    const pos = (window as never as { __boundlessSky: { debugShipScreenPosition(n: string): { x: number; y: number } | null } }).__boundlessSky.debugShipScreenPosition(n!);
    const svg = document.querySelector('.flight-map') as SVGSVGElement;
    const rect = svg.getBoundingClientRect();
    const toCentre = { x: rect.width / 2 - pos!.x, y: rect.height / 2 - pos!.y };
    const len = Math.hypot(toCentre.x, toCentre.y) || 1;
    const c = { x: toCentre.x / len, y: toCentre.y / len };
    const dirs = [c, { x: -c.y, y: c.x }, { x: c.y, y: -c.x }, { x: -c.x, y: -c.y }];
    for (const d of dirs) {
      const p = { x: pos!.x + d.x * 80, y: pos!.y + d.y * 80 };
      if (p.x < 4 || p.y < 4 || p.x > rect.width - 4 || p.y > rect.height - 4) continue;
      const vx = rect.left + p.x;
      const vy = rect.top + p.y;
      const el = document.elementFromPoint(vx, vy);
      if (el?.closest('[data-planet-name], [data-ship], [data-asteroid]')) continue;
      let clear = true;
      for (const other of document.querySelectorAll('.flight-asteroid, .flight-minable, [data-ship]')) {
        const r = other.getBoundingClientRect();
        const ox = r.x + r.width / 2;
        const oy = r.y + r.height / 2;
        // The spawned ship's own sprite sits at the 80 px distance by
        // construction — skip it; every other targetable inside the reach
        // plus the drift margin disqualifies the direction.
        if (Math.hypot(ox - (rect.left + pos!.x), oy - (rect.top + pos!.y)) < 2) continue;
        if (Math.hypot(ox - vx, oy - vy) < 100) { clear = false; break; }
      }
      if (clear) return { x: vx, y: vy };
    }
    throw new Error('no empty 80 px candidate around the target — the field crowds every side');
  }, name);
  await page.mouse.click(point.x, point.y);

  // The ship's own click path ran: the status cluster shows while the ship is
  // locked, carrying its name (the poll reads the group's display — the
  // cluster's show/hide mechanism).
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const g = document.querySelector('.flight-target-status');
          return g ? getComputedStyle(g).display !== 'none' : false;
        }),
      { timeout: 5_000, message: 'the snap targeted the ship — the cluster shows' },
    )
    .toBe(true);
  await expect(page.locator('.flight-target-status-name')).toHaveText(name);
});

// e2e-tier because: the defect lives in the browser's layout — the handler reads the live rect, the camera the cached one (issue #86 / SPEC-0039); the mismatch is created in the page's layout.
test('the click inversion follows the rect the camera drew, not the live rect', async ({ page }) => {
  await bootToFlight(page);
  // Stop before probing: the camera transform tracks the flagship
  // (updateCamera), so a coasting ship rewrites it every frame — the stop
  // freezes the geometry the premise compares (the nearest-click test
  // above stops for the same reason).
  await page.keyboard.down('Shift');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.up('Shift');
  await expect(page.locator('.flight-status')).toHaveText('stopped', { timeout: 20_000 });

  // The probe: the world point the snap handler's inversion computes for a
  // client point — debugClickWorldPoint runs the handler's own path
  // (clickWorldPoint, SPEC-0039).
  const invert = (dx: number, dy: number) =>
    page.evaluate(
      ([dx, dy]) => {
        const svg = document.querySelector('.flight-map') as SVGSVGElement;
        const rect = svg.getBoundingClientRect();
        return (window as never as {
          __boundlessSky: { debugClickWorldPoint(x: number, y: number): { x: number; y: number } | null };
        }).__boundlessSky.debugClickWorldPoint(rect.left + dx, rect.top + dy);
      },
      [dx, dy] as const,
    );
  // The camera transform's centre — the rect-derived part of the drawn
  // transform (translate(mapRect/2) …); the flagship's translate trails it
  // with micro-drift even stopped, so the premise compares the centre only.
  const cameraCenter = () =>
    page.evaluate(() => {
      const t = document.querySelector('.flight-world')?.getAttribute('transform') ?? '';
      const m = t.match(/^translate\(([^,]+), ([^)]+)\)/);
      return m ? { x: Number(m[1]), y: Number(m[2]) } : null;
    });
  const liveSize = () =>
    page.evaluate(() => {
      const r = (document.querySelector('.flight-map') as SVGSVGElement).getBoundingClientRect();
      return { width: r.width, height: r.height };
    });

  const before = await invert(300, 200);
  expect(before, 'the probe answers on the live flight view').not.toBeNull();
  const centerBefore = await cameraCenter();
  const sizeBefore = await liveSize();

  // The mismatch: inline styles shrink the element's live rect WITHOUT a
  // window resize — the camera's cached rect has only two update paths (the
  // scene build, the resize listener), so it stays stale. This is the issue
  // #86 premise: the two rects disagree.
  await page.evaluate(() => {
    const svg = document.querySelector('.flight-map') as SVGSVGElement;
    const r = svg.getBoundingClientRect();
    svg.style.width = `${r.width - 120}px`;
    svg.style.height = `${r.height - 60}px`;
  });
  // One real frame between the shrink and the premise reads — the wait is
  // the browser's own frame event, never a fixed timeout (REQ-0028.5).
  await page.evaluate(() => new Promise<boolean>((r) => requestAnimationFrame(() => r(true))));

  // The premises, measured: the live rect moved, and after a frame the
  // camera still draws the same cached centre.
  expect(await liveSize(), 'the premise: the live rect moved').not.toEqual(sizeBefore);
  expect(await cameraCenter(), 'the premise: the camera still draws against the cache').toEqual(centerBefore);

  // The inversion rides the camera's rect: the same client point inverts to
  // the same world point — the live-rect inversion (the defect) shifts it by
  // the rect delta over the zoom (~86 units at this zoom), while the stopped
  // ship's micro-drift between the two reads stays ~1e-5. Precision 3
  // separates the two by four orders of magnitude.
  const after = await invert(300, 200);
  expect(after!.x, 'the inversion follows the camera rect, not the live rect').toBeCloseTo(before!.x, 3);
  expect(after!.y, 'the inversion follows the camera rect, not the live rect').toBeCloseTo(before!.y, 3);
});