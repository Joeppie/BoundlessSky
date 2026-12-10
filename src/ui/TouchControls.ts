// The on-screen flight controls for touch devices: a hold-to-fire button,
// the Approach button (issue #61 / SPEC-0027 — fly to the locked target and
// hold firing range), the targeting row, and the Fire button's lock ring —
// over a map you steer by holding (the map's own gesture, in FlightScreen).
// Everything else already has a touch path: the header's Map button, the
// bottom bar's Land/Jump/Abort, and the planet taps.

export interface TouchControlsOptions {
  onFireStart: () => void;
  onFireEnd: () => void;
  onTargetNext: () => void;
  onTargetNearest: () => void;
  onTargetEnemy: () => void;
  onApproach: () => void;
  // The board command's touch path (SPEC-0030 REQ-0030.14): the Board
  // button routes through the same activateBoard the key and the orders
  // cluster's Board button share.
  onBoard: () => void;
}

// The Fire button's lock-ring state (SPEC-0027 REQ-0027.14): no ring
// without a lock, a ring while the lock is outside the firing reach, a bright
// solid ring while inside it.
export type LockRingState = 'none' | 'out' | 'in';

export class TouchControls {
  readonly element: HTMLDivElement;
  private readonly fireButton: HTMLButtonElement;
  private lastLockState: LockRingState | null = null;

  constructor(options: TouchControlsOptions) {
    const root = document.createElement('div');
    root.className = 'flight-touch';

    const targets = document.createElement('div');
    targets.className = 'flight-touch-targets';
    for (const [label, action] of [
      ['Next', options.onTargetNext],
      ['Nearest', options.onTargetNearest],
      ['Enemy', options.onTargetEnemy],
    ] as const) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'flight-touch-target';
      button.textContent = label;
      button.addEventListener('click', action);
      targets.appendChild(button);
    }

    // The Approach button (SPEC-0027): always visible above the Fire
    // button — the touch path to the Approach action (Space on desktop).
    // It toggles: engaging it again cancels (FlightScreen.toggleApproach).
    const approach = document.createElement('button');
    approach.type = 'button';
    approach.className = 'flight-touch-approach';
    approach.textContent = 'Approach';
    approach.setAttribute(
      'aria-label',
      'Approach target — fly to the locked target and hold firing range',
    );
    approach.addEventListener('click', options.onApproach);
    // The browser's long-press menu must never eat the tap.
    approach.addEventListener('contextmenu', (event) => event.preventDefault());

    // The Board button (SPEC-0030 REQ-0030.14): the touch path to the
    // board command — the locked ship's board order or a locked rock's
    // panel, the same decision the 'b' key and the orders cluster's Board
    // button share (activateBoard). Above the Approach button.
    const board = document.createElement('button');
    board.type = 'button';
    board.className = 'flight-touch-board';
    board.textContent = 'Board';
    board.setAttribute(
      'aria-label',
      'Board — board the locked ship or open a locked rock\'s panel',
    );
    board.addEventListener('click', options.onBoard);
    board.addEventListener('contextmenu', (event) => event.preventDefault());

    const fire = document.createElement('button');
    fire.type = 'button';
    fire.className = 'flight-touch-fire';
    fire.textContent = 'Fire';
    fire.setAttribute('aria-label', 'Fire weapons — hold to keep firing');
    // Hold to fire: the press starts, the release ends. Pointer capture keeps
    // the release arriving even if the thumb slides off the button.
    fire.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      try {
        fire.setPointerCapture(event.pointerId);
      } catch {
        // Synthetic events (tests) carry no active pointer — fine to skip.
      }
      fire.classList.add('is-held');
      options.onFireStart();
    });
    const release = (event: Event): void => {
      event.preventDefault();
      fire.classList.remove('is-held');
      options.onFireEnd();
    };
    fire.addEventListener('pointerup', release);
    fire.addEventListener('pointercancel', release);
    // The browser's long-press menu must never eat the gesture.
    fire.addEventListener('contextmenu', (event) => event.preventDefault());
    this.fireButton = fire;

    root.append(targets, approach, board, fire);
    this.element = root;
  }

  // The Fire button's lock ring (REQ-0027.14). Change-detected: the classes
  // ride only when the state changes.
  setLockState(state: LockRingState): void {
    if (state === this.lastLockState) return;
    this.lastLockState = state;
    this.fireButton.classList.toggle('is-lock-out', state === 'out');
    this.fireButton.classList.toggle('is-lock-in', state === 'in');
  }

  // The star map covers the whole screen while it is open — hide the controls
  // under it rather than letting a thumb fire at glass.
  setMapOpen(open: boolean): void {
    this.element.classList.toggle('is-map-open', open);
  }
}