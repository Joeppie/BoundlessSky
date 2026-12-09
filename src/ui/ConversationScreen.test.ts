// The conversation done guard (issue #46 / SPEC-0016) — the done endpoint
// fires once per conversation. The vitest environment has no DOM (the
// repo's headless idiom — PointerBlur.test.ts's header), so the race is
// pinned at the class-behavior level: the one-shot latch the screen's
// finish() and its keyboard done path ride, plus the wiring pins (the
// SaveSlotsWiring.test.ts source idiom) that keep the screen riding it.
// What these tests do NOT measure: the rendered disabled button and the
// real double-click timing — the owner's eyes / an e2e would pin those.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { DoneLatch } from './ConversationScreen';

describe('the done race (issue #46)', () => {
  it('a second done click during a pending accept cannot re-run the accept', async () => {
    // The issue's shape: onDone is async inside — Game.finishMission awaits
    // acceptOfferedMission (the deadline resolve and the planet-index load)
    // before showScreen replaces the screen — so the accept is still
    // pending when the next activation arrives.
    const latch = new DoneLatch();
    let accepts = 0;
    let release!: () => void;
    const acceptPending = new Promise<void>(resolve => { release = resolve; });

    // The screen's finish() on an accepting offer conversation: claim the
    // latch, then report the endpoint.
    const finish = (): void => {
      if (!latch.claim()) return;
      accepts += 1;
      void (async () => { await acceptPending; })(); // the accept's async half
    };

    finish(); // the first click — the accept starts and stays pending
    finish(); // the fast double-click — blocked by the latch
    expect(accepts).toBe(1);

    release();
    await acceptPending;
    expect(accepts).toBe(1);
  });

  it('the latch is one-way — later activations are ignored, keyboard included', () => {
    const latch = new DoneLatch();
    expect(latch.claim()).toBe(true);
    // A second mouse click.
    expect(latch.claim()).toBe(false);
    // The keyboard done path (Enter / d / D / Space via handleKey).
    expect(latch.claim()).toBe(false);
    expect(latch.claim()).toBe(false);
  });
});

describe('the screen wiring', () => {
  const src = readFileSync('src/ui/ConversationScreen.ts', 'utf8');

  it('finish() claims the latch, disables the button, then reports once', () => {
    const start = src.indexOf('private finish(): void {');
    expect(start).toBeGreaterThan(-1);
    const body = src.slice(start, start + 600);
    const claimAt = body.indexOf('this.doneLatch.claim()');
    const disableAt = body.indexOf('this.doneButton.disabled = true');
    const reportAt = body.indexOf('this.onDone(this.endpoint)');
    expect(claimAt).toBeGreaterThan(-1);
    expect(disableAt).toBeGreaterThan(-1);
    expect(reportAt).toBeGreaterThan(-1);
    // The claim gates the report, and the button is disabled before the
    // async accept starts.
    expect(claimAt).toBeLessThan(disableAt);
    expect(disableAt).toBeLessThan(reportAt);
  });

  it('the keyboard done path rides the same guarded finish', () => {
    // handleKey's done branch (Enter / d / D / Space) calls finish() — it
    // never reports the endpoint directly.
    const start = src.indexOf('handleKey(event: KeyboardEvent): boolean {');
    expect(start).toBeGreaterThan(-1);
    const branch = src.slice(start, start + 400);
    const doneAt = branch.indexOf('if (this.done) {');
    expect(doneAt).toBeGreaterThan(-1);
    const doneBranch = branch.slice(doneAt, doneAt + 300);
    expect(doneBranch).toContain('this.finish();');
    expect(doneBranch).not.toContain('this.onDone(');
  });
});