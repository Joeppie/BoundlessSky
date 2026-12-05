// Device capability detection for the touch controls.
//
// The on-screen flight controls show on coarse-pointer devices (phones and
// tablets) and can be forced for testing: ?touch=1 in the URL, or the
// localStorage flag the e2e suite and the cheat panel set. A desktop mouse
// never sees them by accident.

const FORCE_KEY = 'boundless-sky:touch-controls';

export function coarsePointer(): boolean {
  return window.matchMedia?.('(pointer: coarse)').matches ?? false;
}

export function touchControlsForced(): boolean {
  try {
    if (new URLSearchParams(window.location.search).has('touch')) return true;
    return localStorage.getItem(FORCE_KEY) === '1';
  } catch {
    return false;
  }
}

export function showTouchControls(): boolean {
  return coarsePointer() || touchControlsForced();
}