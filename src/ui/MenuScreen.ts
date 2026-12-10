// The main menu — the first screen after loading.
//
// Shows the title, a credits marquee (from the reference's credits.txt), the
// pilot card (hidden until a pilot is loaded) and four actions:
//   - NEW PILOT — start the new-pilot flow (StartConditionsPanel); the new
//     pilot plays in its own save slot (src/game/SaveLoad.ts allocateSlot)
//   - CONTINUE — the in-memory pilot when one is loaded (today's behavior:
//     the planet menu, the pilot's start state), else the most recently
//     saved slot (the reference's recent.txt, PlayerInfo.cpp:624, :649)
//   - SAVE GAME — write the running game to the CURRENT slot (enabled when a
//     pilot is loaded; the takeoff auto-save rides the same slot)
//   - LOAD GAME — open the save-slot screen (src/ui/SaveSlotsScreen.ts):
//     one row per slot with Load / Download / Delete, plus Upload
//   - OPTIONS — open the options screen (src/ui/OptionsScreen.ts): the
//     Controls page rebinds the game's keys (issue #27, SPEC-0012)

import { createScreen } from './Panel';
import type { Audio } from '../audio/Audio';
import type { PlayerInfo } from '../game/PlayerInfo';
import { listSlots } from '../game/SaveLoad';
import { contentUrl } from '../util/content';
import { fetchWithRetry } from '../util/net';

const CREDITS_URL = 'credits.txt';

const IDLE_CREDITS = [
  'Welcome to Endless Sky!',
  'Please give feedback on the project.',
  'Support us on Steam.',
];

export class MenuScreen {
  readonly element: HTMLElement;
  private title: HTMLElement;
  private pilotCard: HTMLElement;
  private pilotName: HTMLElement;
  private pilotDetail: HTMLElement;
  private newPilotButton: HTMLButtonElement;
  private continueButton: HTMLButtonElement;
  private saveButton: HTMLButtonElement;
  private loadButton: HTMLButtonElement;
  private optionsButton: HTMLButtonElement;
  private menuStatus: HTMLElement;
  private creditsViewport: HTMLElement;
  private creditsTrack: HTMLElement;
  private audio: Audio;
  private onNewPilot: () => void;
  private onContinue: () => void;
  private onQuit: () => void;
  // Save writes the running game to the current slot and returns the refusal
  // message when it did not land (null when it did — the menu says "Game
  // saved."); the warp refusal of issue #30 / SPEC-0026 rides this return.
  // Load opens the save-slot screen (the app swaps this screen out);
  // ContinueRecent loads the most recently saved slot and returns a status
  // message on failure (null when the game resumed — the menu is replaced);
  // Options opens the options screen (the app swaps this screen out).
  private onSave: () => string | null;
  private onLoad: () => void;
  private onContinueRecent: () => Promise<string | null>;
  private onOptions: () => void;
  private player: PlayerInfo | null = null;

  constructor(
    audio: Audio,
    onNewPilot: () => void,
    onContinue: () => void,
    onQuit: () => void,
    onSave: () => string | null,
    onLoad: () => void,
    onContinueRecent: () => Promise<string | null>,
    onOptions: () => void,
  ) {
    this.audio = audio;
    this.onNewPilot = onNewPilot;
    this.onContinue = onContinue;
    this.onQuit = onQuit;
    this.onSave = onSave;
    this.onLoad = onLoad;
    this.onContinueRecent = onContinueRecent;
    this.onOptions = onOptions;

    this.element = createScreen('menu-screen');

    // Left column — the title and the marquee.
    const left = document.createElement('div');
    left.className = 'menu-left';

    const kicker = document.createElement('div');
    kicker.className = 'menu-kicker';
    kicker.textContent = 'The 2D re-implementation';

    this.title = document.createElement('h1');
    this.title.className = 'menu-title';
    this.title.innerHTML = 'BOUND<span class="menu-title-glow">LESS</span><br>SKY';

    const tagline = document.createElement('p');
    tagline.className = 'menu-tagline';
    tagline.textContent = 'The same space adventure, built again — TypeScript, sprites, and dialogue you can actually play.';

    const marquee = document.createElement('div');
    marquee.className = 'menu-marquee';
    this.creditsViewport = document.createElement('div');
    this.creditsViewport.className = 'menu-marquee-viewport';
    this.creditsTrack = document.createElement('div');
    this.creditsTrack.className = 'menu-marquee-track';
    this.creditsViewport.appendChild(this.creditsTrack);

    marquee.appendChild(this.creditsViewport);

    left.append(kicker, this.title, tagline, marquee);

    // Right column — the pilot card and the actions.
    const right = document.createElement('div');
    right.className = 'menu-right';

    this.pilotCard = document.createElement('div');
    this.pilotCard.className = 'menu-pilot';
    const pilotKicker = document.createElement('div');
    pilotKicker.className = 'menu-pilot-kicker';
    pilotKicker.textContent = 'Pilot';
    this.pilotName = document.createElement('div');
    this.pilotName.className = 'menu-pilot-name';
    this.pilotName.textContent = 'No Pilot Loaded';
    this.pilotDetail = document.createElement('div');
    this.pilotDetail.className = 'menu-pilot-detail';
    this.pilotDetail.textContent = 'Press NEW PILOT to begin.';
    this.pilotCard.append(pilotKicker, this.pilotName, this.pilotDetail);

    this.newPilotButton = this.makeButton('New Pilot', 'primary', () => this.clickNewPilot(), 'NEW');
    this.continueButton = this.makeButton('Continue', 'normal', () => this.clickContinue(), 'ENTER');
    this.continueButton.disabled = true;

    // Save / Load — the slot persistence (src/game/SaveLoad.ts). Save is
    // enabled when a pilot is loaded; Load opens the slot screen when any
    // slot exists — a saved game loads into a fresh page too.
    this.saveButton = this.makeButton('Save Game', 'save', () => this.clickSave(), 'S');
    this.saveButton.disabled = true;
    this.loadButton = this.makeButton('Load Game', 'load', () => this.clickLoad(), 'L');
    this.loadButton.disabled = true;

    // Options — the options screen (issue #27, SPEC-0012): the Controls
    // page rebinds the game's keys. The reference reaches its Preferences
    // panel from the main menu the same way. Its own variant, as Save and
    // Load each carry their role.
    this.optionsButton = this.makeButton('Options', 'options', () => this.clickOptions(), 'O');

    this.menuStatus = document.createElement('div');
    this.menuStatus.className = 'menu-status';

    const footer = document.createElement('div');
    footer.className = 'menu-footer';
    // A tappable quit button — everything tappable is a button.
    const quitButton = document.createElement('button');
    quitButton.type = 'button';
    quitButton.className = 'menu-quit';
    quitButton.innerHTML = '<span class="menu-key">Q</span> Quit';
    quitButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    quitButton.addEventListener('click', () => { this.audio.play('normal'); this.onQuit(); });
    const hintRow = document.createElement('div');
    hintRow.className = 'menu-hint';
    hintRow.innerHTML = '<span class="menu-key">Enter</span> confirm &nbsp;·&nbsp; <span class="menu-key">Esc</span> menu';
    footer.append(quitButton, hintRow);

    right.append(this.pilotCard, this.newPilotButton, this.continueButton, this.saveButton, this.loadButton, this.optionsButton, this.menuStatus, footer);

    this.element.append(left, right);

    this.refreshPilotCard();
    void this.loadCredits();
  }

  private makeButton(label: string, variant: 'primary' | 'normal' | 'save' | 'load' | 'options', onClick: () => void, keyHint: string): HTMLButtonElement {
    const button = document.createElement('button');
    button.className = `menu-button menu-button--${variant}`;
    button.innerHTML = `<span class="menu-button-label">${label}</span><span class="menu-button-key">${keyHint}</span>`;
    button.addEventListener('mouseenter', () => this.audio.play('soft'));
    button.addEventListener('click', () => {
      this.audio.play('normal');
      onClick();
    });
    return button;
  }

  setPlayer(player: PlayerInfo | null): void {
    this.player = player;
    this.refreshPilotCard();
  }

  private refreshPilotCard(): void {
    const player = this.player;
    const hasPilot = player?.isLoaded();
    // Any slot at all keeps Continue and Load alive — the most recent slot
    // plays even with no pilot in memory.
    const hasSlots = listSlots().length > 0;
    if (hasPilot && player) {
      const name = [player.firstName, player.lastName].filter(Boolean).join(' ') || '(Unnamed pilot)';
      this.pilotName.textContent = name;
      const detailParts = [player.systemName, player.planetName].filter(Boolean);
      this.pilotDetail.textContent = detailParts.join(' · ');
      this.newPilotButton.disabled = true;
      this.newPilotButton.classList.add('menu-button--dimmed');
    } else {
      this.pilotName.textContent = 'No Pilot Loaded';
      this.pilotDetail.textContent = hasSlots
        ? 'Press CONTINUE to resume your most recent save.'
        : 'Press NEW PILOT to begin.';
      this.newPilotButton.disabled = false;
      this.newPilotButton.classList.remove('menu-button--dimmed');
    }
    // Continue: the in-memory pilot when one is loaded, else the most recent
    // slot; Load needs a slot — independent of the pilot.
    this.continueButton.disabled = !(hasPilot || hasSlots);
    this.saveButton.disabled = !hasPilot;
    this.loadButton.disabled = !hasSlots;
  }

  private clickNewPilot(): void {
    if (this.newPilotButton.disabled) return;
    this.onNewPilot();
  }

  private clickContinue(): void {
    if (this.continueButton.disabled) return;
    // The in-memory pilot keeps today's behavior (the planet menu, the
    // pilot's start state); with no pilot in memory, Continue resumes the
    // most recently saved slot.
    if (this.player?.isLoaded()) {
      this.onContinue();
      return;
    }
    void this.runContinueRecent();
  }

  private async runContinueRecent(): Promise<void> {
    this.continueButton.disabled = true;
    const message = await this.onContinueRecent();
    // A resumed game replaces this screen; the status only shows on failure.
    if (message) {
      this.setStatus(message);
      this.refreshPilotCard();
    }
  }

  private clickSave(): void {
    if (this.saveButton.disabled) return;
    // The app returns the refusal message when the save did not land (null
    // when it did) — the warp refusal of issue #30 / SPEC-0026 reads here.
    const refusal = this.onSave();
    this.setStatus(refusal ?? 'Game saved.');
    // A landed save makes the slot list available right away.
    this.loadButton.disabled = listSlots().length === 0;
  }

  private clickLoad(): void {
    if (this.loadButton.disabled) return;
    // The app swaps this screen for the save-slot screen.
    this.onLoad();
  }

  private clickOptions(): void {
    // The app swaps this screen for the options screen.
    this.onOptions();
  }

  // A status line from outside — the app reports e.g. a full slot registry
  // when the new-pilot flow cannot bind a slot.
  noteStatus(message: string): void {
    this.setStatus(message);
  }

  private setStatus(message: string): void {
    this.menuStatus.textContent = message;
  }

  private async loadCredits(): Promise<void> {
    try {
      const response = await fetchWithRetry(contentUrl(CREDITS_URL), { timeoutMs: 15_000 });
      if (!response.ok) throw new Error(String(response.status));
      const text = await response.text();
      // Skip the first few lines (welcome + version), keep the credits.
      const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 0 && !l.startsWith('Welcome') && !l.startsWith('version'));
      this.creditsLines = lines;
      this.fillMarquee();
    } catch {
      this.creditsLines = IDLE_CREDITS;
      this.fillMarquee();
    }
  }

  private creditsLines: string[] = IDLE_CREDITS;

  private fillMarquee(): void {
    const lines = [...this.creditsLines, ...this.creditsLines]; // loop seamlessly
    this.creditsTrack.innerHTML = '';
    for (const line of lines) {
      const row = document.createElement('div');
      row.className = 'menu-marquee-line';
      row.textContent = line;
      this.creditsTrack.appendChild(row);
    }
    // One measurement at fill time (not per frame): one period of the track
    // (one copy of the lines) scrolls at ~21 px/s, the same speed the old
    // JS marquee used. The browser animates it via the compositor.
    const trackHeight = this.creditsTrack.scrollHeight;
    const onePeriod = trackHeight > 0 ? trackHeight / 2 : 2000;
    const duration = Math.max(30, onePeriod / 21);
    this.creditsTrack.style.animation = `menuMarquee ${duration.toFixed(1)}s linear infinite`;
  }

  mount(): void {
    requestAnimationFrame(() => this.element.classList.add('is-visible'));
  }

  unmount(): void {
    this.element.classList.remove('is-visible');
  }

  handleKey(event: KeyboardEvent): boolean {
    if (event.key === 'Enter') {
      if (!this.newPilotButton.disabled) { this.clickNewPilot(); return true; }
      if (!this.continueButton.disabled) { this.clickContinue(); return true; }
    }
    if ((event.key === 's' || event.key === 'S') && !this.saveButton.disabled) {
      this.audio.play('normal');
      this.clickSave();
      return true;
    }
    if ((event.key === 'l' || event.key === 'L') && !this.loadButton.disabled) {
      this.audio.play('normal');
      this.clickLoad();
      return true;
    }
    if (event.key === 'o' || event.key === 'O') {
      this.audio.play('normal');
      this.clickOptions();
      return true;
    }
    if (event.key === 'q' || event.key === 'Q') {
      this.audio.play('normal');
      this.onQuit();
      return true;
    }
    return false;
  }
}
