// Issue #24 / SPEC-0014 — a stray Space re-pressed the last-clicked button.
// Browsers keep DOM focus on a <button> after a pointer click and fire
// `click` on it when Space is released, and no screen consumes Space
// outside the conversation/dialog screens (SPEC-0006: FlightScreen.handleKey
// returns false for ' ' — keys.txt binds no SDLK_SPACE), so a stray Space
// re-fired whatever HUD button the player last clicked: zoom, Land, Jump,
// the map button, the fullscreen chrome.
//
// The fix (the issue's first option): a button whose activation came from a
// pointer loses focus the moment it fires — a stray Space afterwards finds
// no focused button to re-press, matching the reference, where a stray
// Space does nothing. Keyboard activation keeps focus: Tab to a button,
// Space/Enter to fire it — the native keyboard behaviour stays.
//
// One document-level listener set, installed once from main.ts — no screen
// (FlightScreen, MapScreen, TouchControls, FullscreenButton) is touched,
// and every button in the app is covered, including the fullscreen chrome,
// which lives on document.body outside #app.
//
// Capture phase throughout: the trading and save-slot screens stop click
// propagation on their buttons, and a bubble-phase listener would never
// see those activations. The blur runs before the button's own click
// handler — no handler here reads focus during activation, and a handler
// that moves focus elsewhere (a panel's input) owns the focus afterwards.
//
// The environment is injected: the vitest environment has no DOM (the
// split FlightScreen.ts / FlightScreen.test.ts states), so the unit tests
// drive the tracker with fakes and production installs it on document.

// The minimal element surface this module needs: resolve a target up to
// its button, and drop the button's focus. Internal — the environment
// interface below never names it; consumers meet it structurally.
interface PointerBlurButton {
  closest(selector: 'button'): PointerBlurButton | null;
  blur(): void;
}

// The minimal host surface: listen, unlisten, read the focused element.
export interface PointerBlurEnv {
  addEventListener(type: string, listener: (event: { target: unknown }) => void, capture?: boolean): void;
  removeEventListener(type: string, listener: (event: { target: unknown }) => void, capture?: boolean): void;
  activeElement(): unknown;
}

// Install the pointer-activation blur. Returns the uninstaller.
export function installPointerBlur(env: PointerBlurEnv = documentPointerBlurEnv()): () => void {
  // The button a pointer press is currently on — the activation candidate.
  // Set on pointerdown, kept only while the press stays on the same button,
  // consumed by the click that follows, voided by a drag-away or a keypress.
  let marked: PointerBlurButton | null = null;

  const buttonUnder = (target: unknown): PointerBlurButton | null => {
    // Duck-typed: every DOM element (SVG included) answers closest(), and
    // so do the unit fakes; a target without it (document, window) is not
    // inside a button.
    if (typeof target !== 'object' || target === null) return null;
    const maybe = target as { closest?: (selector: string) => unknown };
    if (typeof maybe.closest !== 'function') return null;
    return (maybe.closest('button') as PointerBlurButton | null) ?? null;
  };

  const onPointerDown = (event: { target: unknown }): void => {
    marked = buttonUnder(event.target);
  };

  const onPointerEnd = (event: { target: unknown }): void => {
    // A press that ended on a different element — a drag away, a cancel —
    // never activated the marked button; void the mark so a later keyboard
    // activation of it keeps focus.
    if (buttonUnder(event.target) !== marked) marked = null;
  };

  const onKeyDown = (): void => {
    // A keypress invalidates any pending pointer pairing: the click that
    // follows a keydown is a keyboard activation, which keeps focus.
    marked = null;
  };

  const onClick = (event: { target: unknown }): void => {
    const button = buttonUnder(event.target);
    if (button === null || button !== marked) return;
    marked = null;
    // Pointer activation: drop the focus so a stray Space cannot re-press
    // it (issue #24). Only while the button still holds it — a handler
    // that moved focus elsewhere owns the focus.
    if (env.activeElement() === button) button.blur();
  };

  env.addEventListener('pointerdown', onPointerDown, true);
  env.addEventListener('pointerup', onPointerEnd, true);
  env.addEventListener('pointercancel', onPointerEnd, true);
  env.addEventListener('keydown', onKeyDown, true);
  env.addEventListener('click', onClick, true);

  return () => {
    env.removeEventListener('pointerdown', onPointerDown, true);
    env.removeEventListener('pointerup', onPointerEnd, true);
    env.removeEventListener('pointercancel', onPointerEnd, true);
    env.removeEventListener('keydown', onKeyDown, true);
    env.removeEventListener('click', onClick, true);
    marked = null;
  };
}

// The production environment: document-level listeners (the fullscreen
// chrome lives on document.body, outside #app) and the live focus state.
function documentPointerBlurEnv(): PointerBlurEnv {
  return {
    addEventListener: (type, listener, capture) => {
      document.addEventListener(type, listener as EventListener, capture);
    },
    removeEventListener: (type, listener, capture) => {
      document.removeEventListener(type, listener as EventListener, capture);
    },
    activeElement: () => document.activeElement,
  };
}