// The on-screen flight controls for touch devices: a hold-to-fire button and
// the targeting row, over a map you steer by holding (the map's own gesture,
// in FlightScreen). Everything else already has a touch path: the header's
// Map button, the bottom bar's Land/Jump/Abort, and the planet taps.

export interface TouchControlsOptions {
  onFireStart: () => void;
  onFireEnd: () => void;
  onTargetNext: () => void;
  onTargetNearest: () => void;
  onTargetEnemy: () => void;
}

export class TouchControls {
  readonly element: HTMLDivElement;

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

    root.append(targets, fire);
    this.element = root;
  }

  // The star map covers the whole screen while it is open — hide the controls
  // under it rather than letting a thumb fire at glass.
  setMapOpen(open: boolean): void {
    this.element.classList.toggle('is-map-open', open);
  }
}