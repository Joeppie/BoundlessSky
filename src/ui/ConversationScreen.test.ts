// The conversation done guard (issue #46 / SPEC-0016) — the done endpoint
// fires once per conversation. The vitest environment has no DOM (the
// repo's headless idiom — PointerBlur.test.ts's header), so the race is
// pinned at the class-behavior level: the one-shot latch the screen's
// finish() and its keyboard done path ride, plus the wiring pinned at the
// behavior level — a fake document is injected (the PointerBlur.test.ts
// idiom) and the screen's own click listener and handleKey drive the real
// finish(). The wiring was first pinned by reading the source's statement
// forms; Stryker's sandbox serves an instrumented copy of the module in
// mutation scope and the instrumenter rewrites those forms, which aborts
// the mutation gate's dry run (PR #47 review finding 1) — behavior-level
// pins survive any instrumentation.
// What these tests do NOT measure: the rendered disabled button and the
// real double-click timing — the owner's eyes / an e2e would pin those.
import { describe, expect, it, vi } from 'vitest';
import { Audio } from '../audio/Audio';
import { PlayerInfo, createShipHold } from '../game/PlayerInfo';
import { Ship } from '../game/Ship';
import { ConversationScreen, DoneLatch, scenePngFallback } from './ConversationScreen';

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

// The fake DOM surface: the screen's constructor and its done state touch
// plain properties, listeners and no-op tree ops, nothing else. Every
// created element is recorded so the test can find the done button by its
// class name.
interface FakeElement {
  className: string;
  textContent: string;
  innerHTML: string;
  type: string;
  alt: string;
  autocomplete: string;
  spellcheck: boolean;
  placeholder: string;
  disabled: boolean;
  style: Record<string, string>;
  classList: { add(name: string): void; remove(name: string): void };
  appendChild(child: FakeElement): void;
  append(...children: FakeElement[]): void;
  setAttribute(name: string, value: string): void;
  addEventListener(type: string, listener: (event: unknown) => void): void;
  dispatch(type: string): void;
}

function fakeElement(): FakeElement {
  const listeners = new Map<string, Array<(event: unknown) => void>>();
  return {
    className: '',
    textContent: '',
    innerHTML: '',
    type: '',
    alt: '',
    autocomplete: '',
    spellcheck: true,
    placeholder: '',
    disabled: false,
    style: {},
    classList: { add: () => {}, remove: () => {} },
    appendChild: () => {},
    append: () => {},
    setAttribute: () => {},
    addEventListener: (type, listener) => {
      const list = listeners.get(type) ?? [];
      list.push(listener);
      listeners.set(type, list);
    },
    dispatch: (type) => {
      for (const listener of listeners.get(type) ?? []) listener(undefined);
    },
  };
}

// One screen in the done state: an empty conversation (conversationNode
// null) starts done — the [ done ] state. The screen is driven through its
// real wiring: the click listener recorded on the done button is the
// screen's own, and handleKey is the screen's own. `state.reports` logs
// the endpoints onDone receives; `state.disabledAtReport` records the done
// button's disabled state at the moment onDone fires — the claim → disable
// → report order, observed.
function doneStateScreen(): {
  screen: ConversationScreen;
  doneButton: FakeElement;
  state: { reports: number[]; disabledAtReport: boolean | null };
} {
  const state = { reports: [] as number[], disabledAtReport: null as boolean | null };
  const created: FakeElement[] = [];
  vi.stubGlobal('document', {
    createElement: (): FakeElement => {
      const el = fakeElement();
      created.push(el);
      return el;
    },
  });
  let doneButton: FakeElement | null = null;
  try {
    const screen = new ConversationScreen(new Audio(), new PlayerInfo(), {
      mode: 'mission',
      conversationNode: null,
      onDone: (endpoint: number): void => {
        state.disabledAtReport = doneButton ? doneButton.disabled : null;
        state.reports.push(endpoint);
      },
    });
    doneButton = created.find((el) => el.className === 'conversation-done') ?? null;
    if (!doneButton) throw new Error('the screen created no done button');
    return { screen, doneButton, state };
  } finally {
    vi.unstubAllGlobals();
  }
}

describe('the screen wiring (behavior level)', () => {
  // handleKey reads event.key in the done branch; the fake stands in for
  // the keyboard event surface (the vitest environment has no DOM).
  const keyEvent = (key: string): KeyboardEvent => ({ key } as KeyboardEvent);

  it('the click path claims the latch, disables the button, then reports once', () => {
    const { doneButton, state } = doneStateScreen();

    // The done button's own click listener → the screen's real finish().
    doneButton.dispatch('click');

    expect(state.reports).toHaveLength(1);
    // The button is already disabled when the report fires: claim →
    // disable → report, observed (REQ-0016.2).
    expect(state.disabledAtReport).toBe(true);
    expect(doneButton.disabled).toBe(true);

    // The fast double-click: the latch swallows the second activation
    // (REQ-0016.1, REQ-0016.3).
    doneButton.dispatch('click');
    expect(state.reports).toHaveLength(1);
  });

  it('the keyboard done path rides the same guarded finish', () => {
    // Enter / d / D / Space each activate the screen's own handleKey done
    // branch — the same one-shot path, never a direct report.
    for (const key of ['Enter', 'd', 'D', ' ']) {
      const { screen, state } = doneStateScreen();
      expect(screen.handleKey(keyEvent(key))).toBe(true);
      expect(state.reports).toHaveLength(1);
      expect(state.disabledAtReport).toBe(true);
      // A later activation is consumed but ignored: the latch already
      // fired (REQ-0016.1, REQ-0016.3).
      expect(screen.handleKey(keyEvent('d'))).toBe(true);
      expect(state.reports).toHaveLength(1);
    }
  });

  it('an unbound key in the done state neither reports nor consumes', () => {
    const { screen, state } = doneStateScreen();
    expect(screen.handleKey(keyEvent('x'))).toBe(false);
    expect(state.reports).toHaveLength(0);
    expect(state.disabledAtReport).toBe(null);
  });
});

// SPEC-0042's presentation half: the flight check conversation names the
// checked ship over the flagship's (ConversationPanel.cpp:84-87), and the
// scene image falls back to its .png sibling (the served tree's bunk room
// scene is .png). Behavior level, the same fake-document idiom: the real
// substitutions() layering and the real scene fallback function.
describe('the flight check presentation (SPEC-0042)', () => {
  it('scenePngFallback swaps a .jpg spelling for its .png sibling', () => {
    expect(scenePngFallback('/content/images/outfit/bunk room.jpg'))
      .toBe('/content/images/outfit/bunk room.png');
    // A .png (or any other) spelling has no fallback — the scene hides.
    expect(scenePngFallback('/content/images/outfit/bunk room.png')).toBeNull();
    expect(scenePngFallback('/content/images/scene/engine2.jpeg')).toBeNull();
  });

  it('the checked ship names itself over the flagship', () => {
    const player = new PlayerInfo();
    const model = new Ship();
    model.name = 'Model A';
    player.ships = [{ model, givenName: 'Boss', outfits: [], boughtDay: 0, hold: createShipHold(model), crew: Math.max(1, model.requiredCrew) }];
    player.firstName = 'Joep';

    const build = (shipOverride?: { givenName: string; modelName: string }): Map<string, string> => {
      vi.stubGlobal('document', { createElement: () => fakeElement() });
      try {
        const screen = new ConversationScreen(new Audio(), player, {
          mode: 'mission',
          conversationNode: null,
          shipOverride,
          onDone: () => {},
        });
        return (screen as unknown as { substitutions(): Map<string, string> }).substitutions();
      } finally {
        vi.unstubAllGlobals();
      }
    };

    // Without the override the flagship's names stand (the reserved set).
    const plain = build();
    expect(plain.get('<ship>')).toBe('Boss');
    expect(plain.get('<model>')).toBe('Model A');
    // With it, the checked ship — the one that blocked the departure — names
    // itself over the flagship's.
    const checked = build({ givenName: 'Escort', modelName: 'Model B' });
    expect(checked.get('<ship>')).toBe('Escort');
    expect(checked.get('<model>')).toBe('Model B');
  });
});