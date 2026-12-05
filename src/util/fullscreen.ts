// Fullscreen toggling for the mobile chrome.
//
// The Fullscreen API is absent on iOS Safari for anything but video, so
// toggleFullscreen reports 'unsupported' there and the button explains the
// Add-to-Home-Screen route instead of failing silently.

export type FullscreenResult = 'enabled' | 'disabled' | 'unsupported';

export function isFullscreen(): boolean {
  return document.fullscreenElement != null;
}

export async function toggleFullscreen(): Promise<FullscreenResult> {
  const root = document.documentElement;
  if (typeof root.requestFullscreen !== 'function') return 'unsupported';
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return 'disabled';
    }
    await root.requestFullscreen();
    return 'enabled';
  } catch {
    return 'unsupported';
  }
}