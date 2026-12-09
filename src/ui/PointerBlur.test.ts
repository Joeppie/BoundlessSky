// The pointer-activation blur (issue #24 / SPEC-0014) — the tracker's
// decision table, driven headless: the vitest environment has no DOM (the
// split FlightScreen.test.ts's header states), so the module's environment
// is injected and these fakes stand in for document, the buttons and the
// focus state. The observable behaviour — a pointer-clicked flight-view
// button does not re-press on stray Space — is pinned by the e2e
// stray-space.spec.ts.
import { describe, expect, it, vi, type Mock } from 'vitest';
import { installPointerBlur, type PointerBlurEnv } from './PointerBlur';

type Listener = (event: { target: unknown }) => void;

// The fake host: records the listeners, replays events, owns the focus state.
class FakeEnv implements PointerBlurEnv {
  readonly listeners: Array<{ type: string; listener: Listener; capture: boolean }> = [];
  active: unknown = null;

  addEventListener(type: string, listener: Listener, capture = false): void {
    this.listeners.push({ type, listener, capture });
  }

  // Capture-aware: a removeEventListener that passes the wrong capture
  // phase does not remove the listener (the real DOM's rule — the mutation
  // gate's uninstall mutants hinge on it).
  removeEventListener(type: string, listener: Listener, capture = false): void {
    const index = this.listeners.findIndex(
      (l) => l.type === type && l.listener === listener && l.capture === capture,
    );
    if (index >= 0) this.listeners.splice(index, 1);
  }

  activeElement(): unknown {
    return this.active;
  }

  emit(type: string, target: unknown): void {
    for (const l of [...this.listeners]) if (l.type === type) l.listener({ target });
  }
}

// The fakes stand in for DOM nodes: they share the closest() surface the
// tracker resolves through; buttons additionally record their blur() calls.
interface FakeNode {
  closest(selector: string): FakeNode | null;
}

interface FakeButton extends FakeNode {
  blur: Mock;
}

function fakeButton(): FakeButton {
  const button: FakeButton = {
    closest(selector: string): FakeNode | null {
      return selector === 'button' ? button : null;
    },
    blur: vi.fn(),
  };
  return button;
}

// A child inside a button (the fullscreen button's SVG, the map Done
// button's key hint): resolves up to its button, is not one itself.
function fakeChildOf(button: FakeButton): FakeNode {
  return {
    closest(selector: string): FakeNode | null {
      return selector === 'button' ? button : null;
    },
  };
}

// Any element that is not inside a button (the map surface, a panel div).
function fakeNonButton(): FakeNode {
  return {
    closest(): FakeNode | null {
      return null;
    },
  };
}

// The whole pointer activation of a button: press, release, click.
function pointerActivate(env: FakeEnv, button: FakeButton): void {
  env.emit('pointerdown', button);
  env.emit('pointerup', button);
  env.emit('click', button);
}

describe('installPointerBlur (SPEC-0014)', () => {
  it('blurs the button a pointer press activated', () => {
    const env = new FakeEnv();
    installPointerBlur(env);
    const button = fakeButton();
    env.active = button;

    pointerActivate(env, button);

    expect(button.blur).toHaveBeenCalledTimes(1);
  });

  it('blurs through a child target — the fullscreen button\'s SVG', () => {
    const env = new FakeEnv();
    installPointerBlur(env);
    const button = fakeButton();
    const child = fakeChildOf(button);
    env.active = button;

    env.emit('pointerdown', child);
    env.emit('pointerup', child);
    env.emit('click', child);

    expect(button.blur).toHaveBeenCalledTimes(1);
  });

  it('consumes the mark — a second click without a new press does not blur', () => {
    const env = new FakeEnv();
    installPointerBlur(env);
    const button = fakeButton();
    env.active = button;

    pointerActivate(env, button);
    env.emit('click', button);

    expect(button.blur).toHaveBeenCalledTimes(1);
  });

  it('keeps focus for a keyboard activation — no pointer press preceded it', () => {
    const env = new FakeEnv();
    installPointerBlur(env);
    const button = fakeButton();
    env.active = button;

    env.emit('click', button);

    expect(button.blur).not.toHaveBeenCalled();
  });

  it('keeps focus when a keypress invalidates a stale pointer mark', () => {
    const env = new FakeEnv();
    installPointerBlur(env);
    const button = fakeButton();
    env.active = button;

    // A press that never completed, interrupted by a keypress: the click
    // that follows is a keyboard activation.
    env.emit('pointerdown', button);
    env.emit('keydown', null);
    env.emit('click', button);

    expect(button.blur).not.toHaveBeenCalled();
  });

  it('does not blur a press that dragged away from the button', () => {
    const env = new FakeEnv();
    installPointerBlur(env);
    const button = fakeButton();
    env.active = button;

    env.emit('pointerdown', button);
    env.emit('pointerup', fakeNonButton());
    env.emit('click', button);

    expect(button.blur).not.toHaveBeenCalled();
  });

  it('does not blur a pointercancelled press that ended elsewhere', () => {
    const env = new FakeEnv();
    installPointerBlur(env);
    const button = fakeButton();
    env.active = button;

    env.emit('pointerdown', button);
    env.emit('pointercancel', fakeNonButton());
    env.emit('click', button);

    expect(button.blur).not.toHaveBeenCalled();
  });

  it('leaves the focus alone when the button does not hold it', () => {
    const env = new FakeEnv();
    installPointerBlur(env);
    const button = fakeButton();
    env.active = fakeNonButton(); // something else holds the focus

    pointerActivate(env, button);

    expect(button.blur).not.toHaveBeenCalled();
  });

  it('ignores clicks outside any button', () => {
    const env = new FakeEnv();
    installPointerBlur(env);
    const elsewhere = fakeNonButton();

    env.emit('pointerdown', elsewhere);
    env.emit('pointerup', elsewhere);
    env.emit('click', elsewhere);

    expect(env.listeners.length).toBeGreaterThan(0); // the install survives
  });

  it('ignores targets that are not elements — no crash, no blur', () => {
    const env = new FakeEnv();
    installPointerBlur(env);
    const button = fakeButton();
    env.active = button;

    // The tracker resolves through closest(); a target without it (an
    // event on the document, a stale null) must resolve to nothing rather
    // than throw or blur.
    for (const target of [undefined, null, {}]) {
      expect(() => {
        env.emit('pointerdown', target);
        env.emit('pointerup', target);
        env.emit('click', target);
      }).not.toThrow();
    }

    expect(button.blur).not.toHaveBeenCalled();
  });

  it('uninstalls every listener', () => {
    const env = new FakeEnv();
    const uninstall = installPointerBlur(env);
    const button = fakeButton();
    env.active = button;
    expect(env.listeners).toHaveLength(5);

    uninstall();

    expect(env.listeners).toHaveLength(0);
    pointerActivate(env, button);
    expect(button.blur).not.toHaveBeenCalled();
  });

  it('listens at capture phase — stopPropagation screens still blur', () => {
    const env = new FakeEnv();
    installPointerBlur(env);

    // The trading and save-slot buttons stopPropagation on click; a
    // bubble-phase listener would never see them. Every listener must be
    // capture.
    expect(env.listeners.every((l) => l.capture)).toBe(true);
  });

  it('the default environment drives the document wiring', () => {
    // The production install (main.ts) passes no environment: the module's
    // own document adapter is the default. Stub the document surface the
    // adapter reads and drive one full pointer activation through it —
    // install, activate, uninstall.
    const listeners: Array<{ type: string; listener: Listener; capture: boolean }> = [];
    let active: unknown = null;
    const doc = {
      addEventListener: (type: string, listener: Listener, capture: boolean): void => {
        listeners.push({ type, listener, capture });
      },
      removeEventListener: (type: string, listener: Listener): void => {
        const index = listeners.findIndex((l) => l.type === type && l.listener === listener);
        if (index >= 0) listeners.splice(index, 1);
      },
      get activeElement(): unknown {
        return active;
      },
    };
    vi.stubGlobal('document', doc);
    try {
      const uninstall = installPointerBlur();
      const button = fakeButton();
      active = button;

      expect(listeners).toHaveLength(5);
      expect(listeners.every((l) => l.capture)).toBe(true);

      const emit = (type: string, target: unknown): void => {
        for (const l of listeners) if (l.type === type) l.listener({ target });
      };
      emit('pointerdown', button);
      emit('pointerup', button);
      emit('click', button);
      expect(button.blur).toHaveBeenCalledTimes(1);

      uninstall();
      expect(listeners).toHaveLength(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});