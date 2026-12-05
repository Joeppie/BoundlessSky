// The global fullscreen switch — a fixed button in the top-right corner on
// touch devices, on every screen. iOS Safari has no Fullscreen API for pages,
// so there the tap explains the Add-to-Home-Screen route (which does give a
// fullscreen app) instead of doing nothing.

import { toggleFullscreen, isFullscreen } from '../util/fullscreen';
import { touchControlsForced } from '../util/device';

// Four corners, in and out — drawn as inline SVG so every device font has
// something to show.
const ICON_ENTER =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">' +
  '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg>';
const ICON_EXIT =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">' +
  '<path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5"/></svg>';

const HINT_TEXT = 'This browser has no page fullscreen. On iPhone: Share, then Add to Home Screen — the game then runs fullscreen.';

export class FullscreenButton {
  readonly element: HTMLButtonElement;
  private hintEl: HTMLDivElement | null = null;
  private hintTimer = 0;

  constructor() {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'fs-button';
    button.innerHTML = ICON_ENTER;
    if (touchControlsForced()) button.classList.add('is-forced');
    button.addEventListener('click', () => { void this.toggle(button); });
    document.addEventListener('fullscreenchange', () => this.refresh(button));
    this.element = button;
    this.refresh(button);
    // Forced mode (testing) shows the button on desktop too — the flight
    // header reserves its corner under the same condition.
    if (touchControlsForced()) document.body.classList.add('touch-forced');
  }

  private async toggle(button: HTMLButtonElement): Promise<void> {
    const result = await toggleFullscreen();
    if (result === 'unsupported') this.showHint();
    this.refresh(button);
  }

  private refresh(button: HTMLButtonElement): void {
    const full = isFullscreen();
    button.innerHTML = full ? ICON_EXIT : ICON_ENTER;
    button.setAttribute('aria-label', full ? 'Exit fullscreen' : 'Enter fullscreen');
    button.title = full ? 'Exit fullscreen' : 'Enter fullscreen';
  }

  private showHint(): void {
    if (!this.hintEl) {
      const hint = document.createElement('div');
      hint.className = 'fs-button-hint';
      hint.setAttribute('role', 'status');
      hint.textContent = HINT_TEXT;
      document.body.appendChild(hint);
      this.hintEl = hint;
    }
    this.hintEl.classList.add('is-visible');
    window.clearTimeout(this.hintTimer);
    this.hintTimer = window.setTimeout(() => this.hintEl?.classList.remove('is-visible'), 5000);
  }
}