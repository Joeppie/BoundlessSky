// The on-screen flight controls for touch devices: a hold-to-fire button,
// a hold-to-thrust button and the action row (Thrust, Land, Approach, Board)
// above the targeting row (SPEC-0032 — the owner's phone report: "We must
// have a button to thrust", "No land button"), the Fire button's lock ring —
// over a map you steer by holding (the map's own gesture, in FlightScreen).
// Everything else already has a touch path: the header's Map button, the
// bottom bar's Jump/Abort, and the planet taps.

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
  // The thrust hold (SPEC-0032 REQ-0032.1): the press starts the FORWARD
  // command, the release ends it — the touch path to the thrust key, riding
  // the Fire button's hold idiom.
  onThrustStart: () => void;
  onThrustEnd: () => void;
  // The land command's touch path (SPEC-0032 REQ-0032.2): the same
  // engageLand the L key and the bar's Land button command.
  onLand: () => void;
}

// The Fire button's lock-ring state (SPEC-0027 REQ-0027.14): no ring
// without a lock, a ring while the lock is outside the firing reach, a bright
// solid ring while inside it.
export type LockRingState = 'none' | 'out' | 'in';

export class TouchControls {
  readonly element: HTMLDivElement;
  private readonly fireButton: HTMLButtonElement;
  private readonly landButton: HTMLButtonElement;
  private lastLockState: LockRingState | null = null;
  private lastLandEnabled: boolean | null = null;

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

    // The action row (SPEC-0032 REQ-0032.4): Thrust, Land, Approach, Board
    // above the targeting row on the left — the right column above Fire
    // stays clear of the corner HUD's fixed top-right block in landscape.
    const actions = document.createElement('div');
    actions.className = 'flight-touch-actions';

    // The Thrust hold (SPEC-0032 REQ-0032.1): the Fire button's hold idiom
    // on the FORWARD command — the press thrusts along the facing, the
    // release coasts. Pointer capture keeps the release arriving even if
    // the thumb slides off the pill.
    const thrust = document.createElement('button');
    thrust.type = 'button';
    thrust.className = 'flight-touch-thrust';
    thrust.textContent = 'Thrust';
    thrust.setAttribute('aria-label', 'Thrust — hold to thrust along the facing');
    thrust.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      try {
        thrust.setPointerCapture(event.pointerId);
      } catch {
        // Synthetic events (tests) carry no active pointer — fine to skip.
      }
      thrust.classList.add('is-held');
      options.onThrustStart();
    });
    const thrustRelease = (event: Event): void => {
      event.preventDefault();
      thrust.classList.remove('is-held');
      options.onThrustEnd();
    };
    thrust.addEventListener('pointerup', thrustRelease);
    thrust.addEventListener('pointercancel', thrustRelease);
    // The browser's long-press menu must never eat the gesture.
    thrust.addEventListener('contextmenu', (event) => event.preventDefault());

    // The Land button (SPEC-0032 REQ-0032.2): the touch path to engageLand
    // — the same command the L key and the bar's Land button run. It is
    // actionable with nothing targeted (the nearest landable planet); the
    // flight view syncs its enabled state and title per change (setLandEnabled).
    const land = document.createElement('button');
    land.type = 'button';
    land.className = 'flight-touch-land';
    land.textContent = 'Land';
    land.setAttribute(
      'aria-label',
      'Land — fly to the nearest planet and land, or land on the targeted one',
    );
    land.addEventListener('click', options.onLand);
    land.addEventListener('contextmenu', (event) => event.preventDefault());
    this.landButton = land;

    // The Approach button (SPEC-0027): the touch path to the Approach
    // action (Space on desktop). It toggles: engaging it again cancels
    // (FlightScreen.toggleApproach).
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
    // button share (activateBoard).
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

    actions.append(thrust, land, approach, board);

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

    root.append(targets, actions, fire);
    this.element = root;
  }

  // The Land button's enabled state and title (SPEC-0032 REQ-0032.2),
  // synced from the flight view's refreshControls change-detection: the
  // button commands the landing autopilot, so it is disabled only while a
  // landing or a jump already runs — with nothing targeted it lands on the
  // nearest planet (engageLand's bare-L rule). Change-detected like the
  // bar's buttons — the loop runs 60×/sec and these writes land once per
  // change.
  setLandEnabled(enabled: boolean, title: string): void {
    if (enabled === this.lastLandEnabled && title === this.landButton.title) return;
    this.landButton.disabled = !enabled;
    this.landButton.title = title;
    this.lastLandEnabled = enabled;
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