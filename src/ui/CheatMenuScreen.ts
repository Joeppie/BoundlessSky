// The cheats menu — a testing overlay (docs/LIMITS.md: a testing tool, not
// reference behavior; nothing in the reference opens a panel like it). Opened
// with F2 from any screen — Game.handleGlobalKey routes it before the screen
// stack, and F2 collides with no screen's keys (FlightScreen: m/Escape/j/l/t/
// h/r/x/z/+/-/wasd/arrows; MenuScreen: Enter/s/l/q; the planet menu: i/s/o/d/
// r; the shops: b/s/arrows/Enter/Escape/L).
//
// It is an overlay, not a screen: the element lives on the body next to the
// corner HUD, so the game keeps running behind it and the current screen is
// never replaced. While it is open it takes the keyboard — no screen underneath
// hears a key typed into one of its fields.
//
// The actions are src/game/Cheats.ts applyCheat — pure functions the unit
// tests call without a DOM:
//   - add credits (any integer; a negative amount drains the account),
//   - set reputation with any government (name + number),
//   - grant or revoke a license (name),
//   - add a ship of any model name (resolved against the ship catalog),
//   - report what the current system's raiding fleets will roll. The raid
//     action reports rather than spawns: the live sky belongs to the flight
//     view (src/ui/FlightScreen.ts — no public entry point reaches it from
//     here), and a raid fires on the next system entry once a raiding
//     government's reputation is driven below zero (Cheats.ts).

import type { Audio } from '../audio/Audio';
import type { PlayerInfo } from '../game/PlayerInfo';
import type { Politics } from '../game/Politics';
import type { GovernmentInfo } from '../data/GovernmentData';
import type { Ship } from '../game/Ship';
import { applyCheat, raidStatus } from '../game/Cheats';

export interface CheatMenuScreenOptions {
  audio: Audio;
  player: PlayerInfo;
  // The live politics (Game's) — the reputation action reads/writes it, and
  // the service gate consults it.
  ensurePolitics: () => Promise<Politics>;
  // The governments map — the reputation action updates its seed so future
  // Politics instances inherit the cheat.
  ensureGovernments: () => Promise<Map<string, GovernmentInfo>>;
  // The ship catalog for the add-ship action (every file that defines ships).
  loadShips: () => Promise<Map<string, Ship>>;
}

export class CheatMenuScreen {
  readonly element: HTMLElement;
  private audio: Audio;
  private player: PlayerInfo;
  private ensurePolitics: () => Promise<Politics>;
  private ensureGovernments: () => Promise<Map<string, GovernmentInfo>>;
  private loadShips: () => Promise<Map<string, Ship>>;

  private shown = false;
  private busy = false;

  // DOM
  private creditsInput: HTMLInputElement;
  private govInput: HTMLInputElement;
  private repInput: HTMLInputElement;
  private licenseInput: HTMLInputElement;
  private shipInput: HTMLInputElement;
  private statusEl: HTMLElement;

  constructor(options: CheatMenuScreenOptions) {
    this.audio = options.audio;
    this.player = options.player;
    this.ensurePolitics = options.ensurePolitics;
    this.ensureGovernments = options.ensureGovernments;
    this.loadShips = options.loadShips;

    this.element = document.createElement('div');
    this.element.className = 'cheat-menu';
    this.element.setAttribute('role', 'dialog');
    this.element.setAttribute('aria-label', 'Cheats (testing)');

    const inner = document.createElement('div');
    inner.className = 'cheat-menu-inner';

    const header = document.createElement('div');
    header.className = 'cheat-menu-header';
    const title = document.createElement('span');
    title.className = 'cheat-menu-title';
    title.textContent = 'Cheats — testing tool';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'cheat-menu-close';
    close.innerHTML = '<span class="menu-key">F2</span> Close';
    close.addEventListener('mouseenter', () => this.audio.play('soft'));
    close.addEventListener('click', () => this.close());
    header.append(title, close);

    const note = document.createElement('p');
    note.className = 'cheat-menu-note';
    note.textContent = 'Not reference behavior (docs/LIMITS.md). F2 or Esc closes; the game keeps running behind.';

    inner.append(header, note);

    // --- credits ---
    this.creditsInput = this.numberInput('1000000');
    inner.append(this.section('Credits', [
      this.creditsInput,
      this.actionButton('Add credits', () => this.addCredits()),
    ]));

    // --- reputation ---
    this.govInput = this.textInput('Government name, e.g. Republic');
    this.repInput = this.numberInput('10');
    inner.append(this.section('Reputation', [
      this.govInput,
      this.repInput,
      this.actionButton('Set reputation', () => this.setReputation()),
    ]));

    // --- license ---
    this.licenseInput = this.textInput('License, e.g. Navy or Navy License');
    inner.append(this.section('License', [
      this.licenseInput,
      this.actionButton('Grant', () => this.setLicense(true)),
      this.actionButton('Revoke', () => this.setLicense(false)),
    ]));

    // --- ship ---
    this.shipInput = this.textInput('Ship model, e.g. Shuttle');
    inner.append(this.section('Ship', [
      this.shipInput,
      this.actionButton('Add ship', () => this.addShip()),
    ]));

    // --- raiding parties ---
    inner.append(this.section('Raiding parties', [
      this.actionButton('Check the current system', () => this.checkRaids()),
    ]));

    this.statusEl = document.createElement('div');
    this.statusEl.className = 'cheat-menu-status';
    inner.appendChild(this.statusEl);

    this.element.appendChild(inner);
  }

  // --- DOM helpers ----------------------------------------------------------

  private section(label: string, controls: HTMLElement[]): HTMLElement {
    const section = document.createElement('div');
    section.className = 'cheat-menu-section';
    const heading = document.createElement('div');
    heading.className = 'cheat-menu-section-label';
    heading.textContent = label;
    section.appendChild(heading);
    const row = document.createElement('div');
    row.className = 'cheat-menu-row';
    row.append(...controls);
    section.appendChild(row);
    return section;
  }

  private textInput(placeholder: string): HTMLInputElement {
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'cheat-menu-input';
    input.placeholder = placeholder;
    input.autocomplete = 'off';
    input.spellcheck = false;
    return input;
  }

  private numberInput(value: string): HTMLInputElement {
    const input = document.createElement('input');
    input.type = 'number';
    input.className = 'cheat-menu-input cheat-menu-input--num';
    input.value = value;
    return input;
  }

  private actionButton(label: string, action: () => void): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cheat-menu-button';
    button.textContent = label;
    button.addEventListener('mouseenter', () => this.audio.play('soft'));
    button.addEventListener('click', action);
    return button;
  }

  // --- open / close ---------------------------------------------------------

  isOpen(): boolean {
    return this.shown;
  }

  open(): void {
    if (this.shown) return;
    this.shown = true;
    this.element.classList.add('is-open');
    this.setStatus('');
    requestAnimationFrame(() => this.creditsInput.focus());
  }

  close(): void {
    if (!this.shown) return;
    this.shown = false;
    this.element.classList.remove('is-open');
    this.audio.play('soft');
  }

  // While open, the menu takes the keyboard: F2 and Escape close it, and every
  // other key is consumed so the screens underneath never hear a key typed
  // into one of its fields. Character keys are not prevented — the inputs keep
  // their native typing.
  handleKey(event: KeyboardEvent): boolean {
    if (!this.shown) return false;
    if (event.key === 'F2' || event.key === 'Escape') {
      event.preventDefault();
      this.close();
      return true;
    }
    const target = event.target;
    const typing = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
    if (!typing && (event.key === ' ' || event.key.startsWith('Arrow'))) event.preventDefault();
    return true;
  }

  // --- actions ---------------------------------------------------------------

  private setStatus(text: string, ok = true): void {
    this.statusEl.textContent = text;
    this.statusEl.classList.toggle('is-error', !ok);
  }

  private report(result: { ok: boolean; message: string }): void {
    this.setStatus(result.message, result.ok);
    this.audio.play(result.ok ? 'target' : 'failure');
  }

  private addCredits(): void {
    const amount = Number(this.creditsInput.value);
    if (!Number.isFinite(amount)) {
      this.setStatus('Enter a number of credits.', false);
      this.audio.play('failure');
      return;
    }
    void this.withPolitics((politics) =>
      this.report(applyCheat(this.player, politics, { kind: 'credits', amount })));
  }

  private setReputation(): void {
    const value = Number(this.repInput.value);
    if (!Number.isFinite(value)) {
      this.setStatus('Enter a reputation number.', false);
      this.audio.play('failure');
      return;
    }
    void this.withPolitics((politics, governments) =>
      this.report(applyCheat(this.player, politics, {
        kind: 'reputation',
        government: this.govInput.value,
        value,
      }, governments)));
  }

  private setLicense(grant: boolean): void {
    void this.withPolitics((politics) =>
      this.report(applyCheat(this.player, politics, {
        kind: 'license',
        license: this.licenseInput.value,
        grant,
      })));
  }

  private addShip(): void {
    const name = this.shipInput.value.trim();
    if (!name) {
      this.setStatus('Name a ship model.', false);
      this.audio.play('failure');
      return;
    }
    if (this.busy) return;
    this.busy = true;
    void this.loadShips()
      .then((catalog) => {
        const model = catalog.get(name);
        if (!model) {
          this.setStatus(`Ship model "${name}" is not in the catalog.`, false);
          this.audio.play('failure');
          return;
        }
        // The ship action does not touch the politics; the menu's loaded one
        // (or a fresh load) satisfies the signature.
        void this.ensurePolitics().then((politics) =>
          this.report(applyCheat(this.player, politics, { kind: 'ship', model, givenName: '' })));
      })
      .catch((err) => {
        console.warn('cheat menu: ship catalog failed to load', err);
        this.setStatus('The ship catalog failed to load — try again.', false);
        this.audio.play('failure');
      })
      .finally(() => { this.busy = false; });
  }

  private checkRaids(): void {
    if (this.busy) return;
    this.busy = true;
    void Promise.all([this.ensurePolitics(), this.ensureGovernments()])
      .then(([politics, governments]) => raidStatus(this.player, politics, governments))
      .then((lines) => {
        this.setStatus(lines.join('\n'));
        this.audio.play('target');
      })
      .catch((err) => {
        console.warn('cheat menu: raid check failed', err);
        this.setStatus('The raid check failed to load — try again.', false);
        this.audio.play('failure');
      })
      .finally(() => { this.busy = false; });
  }

  // Every action runs against the lazily-loaded politics (the same memoized
  // instance the service gate uses): credits/ships do not touch it, reputation
  // and licenses write through it, and the reputation action also updates the
  // governments seed so future Politics instances inherit the cheat.
  private withPolitics(fn: (politics: Politics, governments: Map<string, GovernmentInfo>) => void): void {
    if (this.busy) return;
    this.busy = true;
    void Promise.all([this.ensurePolitics(), this.ensureGovernments()])
      .then(([politics, governments]) => fn(politics, governments))
      .catch((err) => {
        console.warn('cheat menu: politics failed to load', err);
        this.setStatus('The politics data failed to load — try again.', false);
        this.audio.play('failure');
      })
      .finally(() => { this.busy = false; });
  }
}
