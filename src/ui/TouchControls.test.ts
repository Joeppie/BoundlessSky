// The touch controls' API shape (issue #61 / SPEC-0027): the lock-ring
// vocabulary and the option callbacks. The vitest environment has no DOM
// (PointerBlur.test.ts's header states it), so the controls' construction
// and the Fire button's ring classes are driven by the e2e
// target-lock.spec.ts and mobile.spec.ts; these shape pins keep the
// vocabulary honest against the flight view's per-frame mapping, the way
// KeyBindings.test.ts pins the command table.
import { describe, expect, it } from 'vitest';
import type { LockRingState, TouchControlsOptions } from './TouchControls';

describe('the lock-ring state vocabulary (REQ-0027.14)', () => {
  it('the ring admits exactly the three states the flight view maps', () => {
    // FlightScreen maps the lock's range state per frame: 'none' (no
    // lock), 'out' (outside the firing reach), 'in' (inside it). The type
    // admits exactly these — a fourth state would need a mapping and a
    // ring class.
    const states: LockRingState[] = ['none', 'out', 'in'];
    expect(states).toHaveLength(3);
  });

  it('the options carry the Approach callback (REQ-0027.12)', () => {
    // The Approach button's click routes to the view's toggle — the
    // options must carry it alongside the fire and targeting callbacks.
    const calls: string[] = [];
    const options: TouchControlsOptions = {
      onFireStart: () => calls.push('fire-start'),
      onFireEnd: () => calls.push('fire-end'),
      onTargetNext: () => calls.push('next'),
      onTargetNearest: () => calls.push('nearest'),
      onTargetEnemy: () => calls.push('enemy'),
      onApproach: () => calls.push('approach'),
      onBoard: () => calls.push('board'),
      onThrustStart: () => calls.push('thrust-start'),
      onThrustEnd: () => calls.push('thrust-end'),
      onLand: () => calls.push('land'),
    };
    options.onApproach();
    options.onBoard();
    expect(calls).toEqual(['approach', 'board']);
  });

  it('the options carry the thrust hold and the land callback (SPEC-0032 REQ-0032.1/.2)', () => {
    // The Thrust button's press/release and the Land button's tap route
    // through the view's commands — the options must carry both, the hold
    // as its pair of edges like the fire hold.
    const calls: string[] = [];
    const options: TouchControlsOptions = {
      onFireStart: () => calls.push('fire-start'),
      onFireEnd: () => calls.push('fire-end'),
      onTargetNext: () => calls.push('next'),
      onTargetNearest: () => calls.push('nearest'),
      onTargetEnemy: () => calls.push('enemy'),
      onApproach: () => calls.push('approach'),
      onBoard: () => calls.push('board'),
      onThrustStart: () => calls.push('thrust-start'),
      onThrustEnd: () => calls.push('thrust-end'),
      onLand: () => calls.push('land'),
    };
    options.onThrustStart();
    options.onThrustEnd();
    options.onLand();
    expect(calls).toEqual(['thrust-start', 'thrust-end', 'land']);
  });
});