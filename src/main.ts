// The app entry point — boots the game.
//
// main.ts renders nothing into the page; the Game does. It also starts a
// global keyboard route from every key press.

import '@fontsource/press-start-2p';
import '@fontsource/vt323';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';

import './style.css';
import { Game } from './app/Game';
import { FullscreenButton } from './ui/FullscreenButton';
import { installPointerBlur } from './ui/PointerBlur';

const app = document.getElementById('app');

function scheduleShootingStar(): void {
  const shooting = document.getElementById('shooting');
  if (!shooting) return;
  const spawn = () => {
    const el = document.createElement('div');
    el.className = 'streak';
    const angle = 150 + Math.random() * 30; // degrees
    el.style.setProperty('--angle', `${angle}deg`);
    el.style.left = `${Math.random() * 70}%`;
    el.style.top = `${Math.random() * 45}%`;
    shooting.appendChild(el);
    window.setTimeout(() => el.remove(), 1300);
    window.setTimeout(spawn, 5000 + Math.random() * 9000);
  };
  window.setTimeout(spawn, 1500 + Math.random() * 3000);
}

async function boot(): Promise<void> {
  if (!app) throw new Error('#app element not found');

  // The browser's long-press chrome — selection handles, the context menu —
  // over a game is dead weight (the CSS already kills selection outside the
  // name fields). Suppress both inside the app root; a right-click on an
  // input keeps its menu.
  const noChrome = (event: Event): void => {
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
    event.preventDefault();
  };
  app.addEventListener('contextmenu', noChrome);
  app.addEventListener('selectstart', noChrome);

  // Issue #24 / SPEC-0014 — a button whose activation came from a pointer
  // loses focus, so a stray Space cannot re-press it; keyboard activation
  // keeps focus. One document-level listener set covers every button, the
  // fullscreen chrome included (it lives on document.body, outside #app).
  installPointerBlur();

  const game = new Game(app);

  // The global fullscreen switch (touch devices): fixed chrome over every
  // screen, outside the Game's screen stack.
  const fullscreenButton = new FullscreenButton();
  document.body.appendChild(fullscreenButton.element);

  // Read-only debug/test handle for the e2e suite — never used by the game itself.
  (window as unknown as Record<string, unknown>).__boundlessSky = game;

  window.addEventListener('keydown', (event) => game.handleGlobalKey(event));

  scheduleShootingStar();

  await game.start();
}

void boot();
