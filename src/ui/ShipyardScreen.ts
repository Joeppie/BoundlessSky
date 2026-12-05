// The shipyard — opens over the planet menu at game start for a pilot with no
// ships: buy a ship with the credits you started with, then continue (the
// reference: OnConversationEnd pushes a ShipyardPanel when the player has no
// ships; the intro mission is offered once the player lands with a ship).
//
// Buy and sell, the reference's ShipyardPanel flow: the stock list buys (a
// silent purchase, the panel stays open — you can buy again); the sell list
// shows the fleet and sells a ship at its depreciated value behind the
// reference's confirmation dialog ("Sell the {name} for {credits}?" —
// ShipyardPanel::Sell pushes DialogPanel::CallFunctionIfOk with OK/Cancel).
// The reference has no guard against selling the flagship or the last ship —
// neither do we; the confirmation dialog is the guard against misclicks.
//
// Milestone-scoped: no quantity stepper, no licenses, no "Sell Hull" (the
// reference stores a sold ship's outfits in planetary storage; there is no
// storage here, so a sold ship always sells with its outfits — the reference's
// plain "Sell").

import { createScreen } from './Panel';
import type { Audio } from '../audio/Audio';
import type { PlayerInfo } from '../game/PlayerInfo';
import type { Ship } from '../game/Ship';
import type { Outfit } from '../game/Outfit';
import type { Planet } from '../game/Planet';
import type { Shipyard } from '../data/ShipyardData';

export interface ShipyardScreenOptions {
  audio: Audio;
  player: PlayerInfo;
  // The landing planet — the stock comes from this planet's own shipyards,
  // never from a hardcoded list.
  planet: Planet;
  // Fresh-load the stock — each call refetches (never returns a cached failure).
  loadStock: () => Promise<Shipyard>;
  // The outfit catalog — a sold ship's outfits are priced from it (the
  // reference's FleetDepreciation values outfits by their live cost).
  loadCatalog: () => Promise<Map<string, Outfit>>;
  onBuy: (model: Ship, givenName: string) => void;
  // After any fleet change (buy or sell) — the corner HUD follows the fleet.
  onFleetChanged?: () => void;
  onLeave: () => void;
}

type Mode = 'buy' | 'sell';

export class ShipyardScreen {
  readonly element: HTMLElement;
  private audio: Audio;
  private player: PlayerInfo;
  private planet: Planet;
  private loadStock: () => Promise<Shipyard>;
  private loadCatalog: () => Promise<Map<string, Outfit>>;
  private stock: Shipyard | null = null;
  private catalog: Map<string, Outfit> | null = null;
  private onBuy: (model: Ship, givenName: string) => void;
  private onFleetChanged: (() => void) | undefined;
  private onLeave: () => void;

  private mode: Mode = 'buy';
  private selected = 0;
  private sellSelected = 0;
  private naming = false;
  private confirmingSell = false;
  private confirmed = false;
  private destroyed = false;
  private nameInputValue = '';
  private failure: string | null = null;
  private loading = true;

  // DOM
  private listEl: HTMLElement;
  private detailEl: HTMLElement;
  private creditsEl: HTMLElement;
  private modesEl: HTMLElement;
  private buyModeButton: HTMLButtonElement;
  private sellModeButton: HTMLButtonElement;
  private namePanel: HTMLElement;
  private nameInput: HTMLInputElement;
  private nameErrorEl: HTMLElement;
  private confirmPanel: HTMLElement;
  private confirmTextEl: HTMLElement;
  private buyButton: HTMLButtonElement;

  constructor(options: ShipyardScreenOptions) {
    this.audio = options.audio;
    this.player = options.player;
    this.planet = options.planet;
    this.loadStock = options.loadStock;
    this.loadCatalog = options.loadCatalog;
    this.onBuy = options.onBuy;
    this.onFleetChanged = options.onFleetChanged;
    this.onLeave = options.onLeave;

    this.element = createScreen('shipyard-screen');

    const inner = document.createElement('div');
    inner.className = 'shipyard-inner';

    const header = document.createElement('div');
    header.className = 'shipyard-header';
    const kicker = document.createElement('div');
    kicker.className = 'shipyard-kicker';
    kicker.textContent = `${this.planet.name} — Shipyard`;
    const title = document.createElement('h1');
    title.className = 'shipyard-title';
    title.textContent = 'Buy your ship';
    const sub = document.createElement('div');
    sub.className = 'shipyard-sub';
    sub.textContent = 'Pick a model, name it, and buy.';
    this.creditsEl = document.createElement('div');
    this.creditsEl.className = 'shipyard-credits';
    this.renderCredits();
    header.append(kicker, title, sub, this.creditsEl);

    // The mode toggle — the reference's Buy / Sell buttons (the reference's
    // "Sell Hull" needs planetary storage; there is none here).
    this.modesEl = document.createElement('div');
    this.modesEl.className = 'shipyard-modes';
    this.buyModeButton = document.createElement('button');
    this.buyModeButton.type = 'button';
    this.buyModeButton.className = 'shipyard-mode';
    this.buyModeButton.innerHTML = '<span class="menu-key">B</span> Buy ships';
    this.buyModeButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    this.buyModeButton.addEventListener('click', () => this.setMode('buy'));
    this.sellModeButton = document.createElement('button');
    this.sellModeButton.type = 'button';
    this.sellModeButton.className = 'shipyard-mode';
    this.sellModeButton.innerHTML = '<span class="menu-key">S</span> Sell ships';
    this.sellModeButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    this.sellModeButton.addEventListener('click', () => this.setMode('sell'));
    this.modesEl.append(this.buyModeButton, this.sellModeButton);

    this.listEl = document.createElement('div');
    this.listEl.className = 'shipyard-list';

    this.detailEl = document.createElement('div');
    this.detailEl.className = 'shipyard-detail';

    this.namePanel = document.createElement('div');
    this.namePanel.className = 'shipyard-name';
    this.namePanel.style.display = 'none';
    const nameKicker = document.createElement('div');
    nameKicker.className = 'shipyard-name-kicker';
    nameKicker.textContent = 'Name your ship';
    const nameHint = document.createElement('div');
    nameHint.className = 'shipyard-name-hint';
    nameHint.textContent = 'Leave blank for a default name';
    this.nameInput = document.createElement('input');
    this.nameInput.className = 'shipyard-name-input';
    this.nameInput.autocomplete = 'off';
    this.nameInput.spellcheck = false;
    this.nameInput.maxLength = 30;
    this.nameInput.placeholder = 'e.g. Watchful';
    this.nameInput.addEventListener('input', () => {
      this.nameInputValue = this.nameInput.value;
    });
    this.nameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.confirmName();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.cancelNaming();
      }
    });
    this.nameErrorEl = document.createElement('div');
    this.nameErrorEl.className = 'shipyard-name-error';
    this.nameErrorEl.style.display = 'none';
    // Buttons — everything tappable is a button.
    const confirmButton = document.createElement('button');
    confirmButton.type = 'button';
    confirmButton.className = 'shipyard-name-confirm';
    confirmButton.innerHTML = '<span class="menu-key">Enter</span> Name &amp; buy';
    confirmButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    confirmButton.addEventListener('click', () => this.confirmName());
    const cancelButton = document.createElement('button');
    cancelButton.type = 'button';
    cancelButton.className = 'shipyard-name-cancel';
    cancelButton.innerHTML = '<span class="menu-key">Esc</span> Cancel';
    cancelButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    cancelButton.addEventListener('click', () => this.cancelNaming());
    const nameActions = document.createElement('div');
    nameActions.className = 'shipyard-name-actions';
    nameActions.append(confirmButton, cancelButton);
    this.namePanel.append(nameKicker, nameHint, this.nameInput, this.nameErrorEl, nameActions);

    // The sell confirmation — the reference's dialog: "Sell the {name} for
    // {credits}?" with OK / Cancel (DialogPanel::CallFunctionIfOk; a
    // non-mission dialog's buttons are OK / Cancel, DialogPanel.cpp:305-311).
    // The buttons carry their own classes — the e2e suite selects the name
    // panel's `.shipyard-name-confirm` and relies on it being unique.
    this.confirmPanel = document.createElement('div');
    this.confirmPanel.className = 'shipyard-confirm';
    this.confirmPanel.style.display = 'none';
    this.confirmTextEl = document.createElement('div');
    this.confirmTextEl.className = 'shipyard-confirm-text';
    const confirmActions = document.createElement('div');
    confirmActions.className = 'shipyard-name-actions';
    const sellOkButton = document.createElement('button');
    sellOkButton.type = 'button';
    sellOkButton.className = 'shipyard-confirm-ok';
    sellOkButton.innerHTML = '<span class="menu-key">Enter</span> OK';
    sellOkButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    sellOkButton.addEventListener('click', () => this.confirmSell());
    const sellCancelButton = document.createElement('button');
    sellCancelButton.type = 'button';
    sellCancelButton.className = 'shipyard-confirm-cancel';
    sellCancelButton.innerHTML = '<span class="menu-key">Esc</span> Cancel';
    sellCancelButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    sellCancelButton.addEventListener('click', () => this.cancelSell());
    confirmActions.append(sellOkButton, sellCancelButton);
    this.confirmPanel.append(this.confirmTextEl, confirmActions);

    const footer = document.createElement('div');
    footer.className = 'shipyard-footer';
    this.buyButton = document.createElement('button');
    this.buyButton.type = 'button';
    this.buyButton.className = 'shipyard-buy';
    this.buyButton.textContent = 'Buy — Enter';
    this.buyButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    this.buyButton.addEventListener('click', () => this.primaryAction());
    const leaveButton = document.createElement('button');
    leaveButton.type = 'button';
    leaveButton.className = 'shipyard-leave';
    // Plain "Leave" — the old "no ship, no quest" suffix was a legacy-model
    // invention: after a purchase you do have a ship, and the intro quest is
    // offered from the planet menu, so the suffix was simply wrong.
    leaveButton.innerHTML = '<span class="menu-key">L</span> Leave';
    leaveButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    leaveButton.addEventListener('click', () => { this.audio.play('normal'); this.onLeave(); });
    footer.append(this.buyButton, leaveButton);

    inner.append(header, this.modesEl, this.listEl, this.detailEl, this.namePanel, this.confirmPanel, footer);
    this.element.appendChild(inner);

    // The stock loads lazily; render the skeleton first, then resolve it.
    this.startLoad();
  }

  // (Re)load the stock and the outfit catalog from scratch. A failure renders
  // an error state with a Retry button — never a silent "Loading…" that never
  // resolves. The catalog prices a sold ship's outfits (the reference's
  // FleetDepreciation values them by their live cost).
  private startLoad(): void {
    if (this.destroyed) return;
    this.loading = true;
    this.failure = null;
    this.render();
    Promise.all([this.loadStock(), this.loadCatalog()])
      .then(([stock, catalog]) => {
        if (this.destroyed) return;
        this.stock = stock;
        this.catalog = catalog;
        this.loading = false;
        this.render();
      })
      .catch((err) => {
        if (this.destroyed) return;
        console.warn('shipyard stock failed to load', err);
        this.failure = `Could not load the shipyard stock — ${err instanceof Error ? err.message : 'try again'}`;
        this.loading = false;
        this.render();
      });
  }

  private renderCredits(): void {
    this.creditsEl.innerHTML = `Credits: <strong>${this.player.account.credits.toLocaleString('en-US')}</strong>`;
    this.creditsEl.title = `Credits: ${this.player.account.credits.toLocaleString('en-US')}`;
  }

  private current(): Ship {
    if (!this.stock) throw new Error('shipyard stock not loaded');
    return this.stock.ships[this.selected];
  }

  private currentOwned() {
    return this.player.ships[this.sellSelected] ?? null;
  }

  private setMode(mode: Mode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    this.naming = false;
    this.confirmingSell = false;
    this.nameInputValue = '';
    this.audio.play('soft');
    this.render();
  }

  // The footer button's action per mode.
  private primaryAction(): void {
    if (this.mode === 'buy') this.buySelected();
    else this.sellSelectedShip();
  }

  private render(): void {
    // The mode toggle state.
    this.buyModeButton.classList.toggle('is-active', this.mode === 'buy');
    this.sellModeButton.classList.toggle('is-active', this.mode === 'sell');

    if (this.loading || !this.stock || !this.catalog) {
      this.listEl.innerHTML = '';
      if (this.failure) {
        const error = document.createElement('div');
        error.className = 'shipyard-error';
        error.textContent = this.failure;
        this.listEl.appendChild(error);
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'shipyard-retry';
        retry.innerHTML = '<span class="menu-key">R</span> Retry';
        retry.addEventListener('mouseenter', () => this.audio.play('soft'));
        retry.addEventListener('click', () => { this.audio.play('normal'); this.startLoad(); });
        this.listEl.appendChild(retry);
      } else {
        const loading = document.createElement('div');
        loading.className = 'shipyard-loading';
        loading.textContent = 'Loading shipyard stock…';
        this.listEl.appendChild(loading);
      }
      this.detailEl.innerHTML = '';
      this.buyButton.textContent = this.failure ? 'Unavailable' : 'Loading…';
      this.buyButton.disabled = true;
      this.buyButton.classList.add('is-disabled');
      this.namePanel.style.display = 'none';
      this.confirmPanel.style.display = 'none';
      return;
    }

    if (this.mode === 'buy') this.renderBuyMode();
    else this.renderSellMode();

    this.namePanel.style.display = this.naming ? '' : 'none';
    if (this.naming) {
      this.nameInput.value = this.nameInputValue;
      this.nameErrorEl.style.display = this.failure ? '' : 'none';
      this.nameErrorEl.textContent = this.failure ?? '';
      requestAnimationFrame(() => this.nameInput.focus());
    }
    this.confirmPanel.style.display = this.confirmingSell ? '' : 'none';
    if (this.confirmingSell) {
      const owned = this.currentOwned();
      this.confirmTextEl.textContent = owned
        ? `Sell the ${owned.givenName} for ${this.player.shipSellValue(owned, this.catalog).toLocaleString('en-US')} credits?`
        : '';
      requestAnimationFrame(() => this.confirmPanel.scrollIntoView({ block: 'nearest' }));
    }
  }

  // --- buy mode (unchanged flow) --------------------------------------------

  private renderBuyMode(): void {
    this.listEl.innerHTML = '';
    this.stock!.ships.forEach((ship, i) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'shipyard-card';
      if (i === this.selected) card.classList.add('is-selected');
      if (this.naming && i !== this.selected) card.classList.add('is-dimmed');
      card.addEventListener('click', () => {
        this.selected = i;
        this.render();
      });

      const nameRow = document.createElement('div');
      nameRow.className = 'shipyard-card-name';
      const name = document.createElement('span');
      name.className = 'shipyard-card-title';
      name.textContent = ship.name;
      const cat = document.createElement('span');
      cat.className = 'shipyard-card-category';
      cat.textContent = ship.category;
      nameRow.append(name, cat);

      const stats = document.createElement('div');
      stats.className = 'shipyard-card-stats';
      stats.textContent =
        `Hull ${ship.hull} · Shields ${ship.shields} · Bunks ${ship.bunks} · Crew ${ship.requiredCrew} · Cargo ${ship.cargoSpace}`;

      const price = document.createElement('div');
      price.className = 'shipyard-card-price';
      // The reference's price: the chassis plus the default outfits' value
      // (what BuyShip charges and ShipInfoDisplay shows as "cost").
      const cost = this.player.shipCost(ship, this.catalog!);
      price.textContent = `${cost.toLocaleString('en-US')} credits`;
      if (!this.player.canAffordShip(ship, this.catalog!)) price.classList.add('is-unaffordable');

      card.append(nameRow, stats, price);
      this.listEl.appendChild(card);
    });

    const ship = this.current();
    const afford = this.player.canAffordShip(ship, this.catalog!);
    const cost = this.player.shipCost(ship, this.catalog!);
    this.detailEl.innerHTML = '';
    const detailName = document.createElement('div');
    detailName.className = 'shipyard-detail-name';
    detailName.textContent = ship.name;
    const detailMeta = document.createElement('div');
    detailMeta.className = 'shipyard-detail-meta';
    detailMeta.textContent = afford
      ? `${ship.category} — ${cost.toLocaleString('en-US')} credits, leaves ${(this.player.account.credits - cost).toLocaleString('en-US')}`
      : `Not enough credits — you have ${this.player.account.credits.toLocaleString('en-US')} but need ${cost.toLocaleString('en-US')}`;
    detailMeta.classList.toggle('is-denied', !afford);
    const shipLine = document.createElement('div');
    shipLine.className = 'shipyard-detail-ship';
    shipLine.textContent = `${ship.name} — ${ship.category}`;
    this.detailEl.append(detailName, detailMeta, shipLine);

    // Footer button label.
    this.buyButton.textContent = afford ? 'Buy — Enter' : 'Not affordable';
    this.buyButton.disabled = !afford;
    this.buyButton.classList.toggle('is-disabled', !afford);
  }

  // --- sell mode -------------------------------------------------------------

  private renderSellMode(): void {
    const ships = this.player.ships;
    if (this.sellSelected >= ships.length) this.sellSelected = Math.max(0, ships.length - 1);

    this.listEl.innerHTML = '';
    if (ships.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'shipyard-loading';
      empty.textContent = 'No ships yet — buy one from the shipyard.';
      this.listEl.appendChild(empty);
    }
    ships.forEach((owned, i) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'shipyard-card';
      if (i === this.sellSelected) card.classList.add('is-selected');
      card.addEventListener('click', () => {
        this.sellSelected = i;
        this.confirmingSell = false;
        this.render();
      });

      const nameRow = document.createElement('div');
      nameRow.className = 'shipyard-card-name';
      const name = document.createElement('span');
      name.className = 'shipyard-card-title';
      name.textContent = owned.givenName;
      const cat = document.createElement('span');
      cat.className = 'shipyard-card-category';
      cat.textContent = i === 0 ? 'flagship' : owned.model.category;
      nameRow.append(name, cat);

      const stats = document.createElement('div');
      stats.className = 'shipyard-card-stats';
      stats.textContent = `${owned.model.name} — ${owned.model.category}`;

      const price = document.createElement('div');
      price.className = 'shipyard-card-price';
      price.textContent = `Sells for ${this.player.shipSellValue(owned, this.catalog!).toLocaleString('en-US')} credits`;

      card.append(nameRow, stats, price);
      this.listEl.appendChild(card);
    });

    this.detailEl.innerHTML = '';
    const owned = this.currentOwned();
    if (owned) {
      const detailName = document.createElement('div');
      detailName.className = 'shipyard-detail-name';
      detailName.textContent = owned.givenName;
      const detailMeta = document.createElement('div');
      detailMeta.className = 'shipyard-detail-meta';
      detailMeta.textContent = `${owned.model.name} — ${owned.model.category}`;
      const shipLine = document.createElement('div');
      shipLine.className = 'shipyard-detail-ship';
      const value = this.player.shipSellValue(owned, this.catalog!);
      shipLine.textContent = `Sale value: ${value.toLocaleString('en-US')} credits (hull + outfits)`;
      this.detailEl.append(detailName, detailMeta, shipLine);
    } else {
      const empty = document.createElement('div');
      empty.className = 'shipyard-detail-meta';
      empty.textContent = 'Sell a ship to the shipyard — it pays its depreciated value.';
      this.detailEl.appendChild(empty);
    }

    this.buyButton.textContent = ships.length > 0 ? 'Sell — Enter' : 'No ships to sell';
    this.buyButton.disabled = ships.length === 0;
    this.buyButton.classList.toggle('is-disabled', ships.length === 0);
  }

  // --- interactions ───────────────────────────────────────────────────────

  private buySelected(): void {
    if (this.naming || !this.stock || !this.catalog) return;
    const ship = this.current();
    const cost = this.player.shipCost(ship, this.catalog);
    if (!this.player.canAffordShip(ship, this.catalog)) {
      this.failure = `You need ${cost.toLocaleString('en-US')} credits to buy a ${ship.name}.`;
      this.audio.play('failure');
      this.render();
      return;
    }
    this.naming = true;
    this.nameInputValue = '';
    this.failure = null;
    this.audio.play('soft');
    this.render();
  }

  private confirmName(): void {
    // The name panel is a one-shot action — guard against double-firing (a
    // keydown may bubble through the global router after navigation starts).
    if (this.destroyed || this.confirmed) return;
    this.confirmed = true;
    if (!this.stock) return;
    const ship = this.current();
    // A blank name falls back to the model's name (the reference uses a random
    // name here; the reference's weighted-phrase generator is out of scope).
    const givenName = this.nameInputValue.trim() || ship.name;
    if (!this.catalog || !this.player.buyShip(ship, givenName, this.catalog)) {
      const cost = this.catalog ? this.player.shipCost(ship, this.catalog) : ship.cost;
      this.failure = `You need ${cost.toLocaleString('en-US')} credits to buy a ${ship.name}.`;
      this.audio.play('failure');
      this.render();
      return;
    }
    this.audio.play('target');
    this.onBuy(ship, givenName);
    this.onFleetChanged?.();
    // The reference's purchase is silent and the shipyard stays open (you can
    // buy again); the intro conversation is offered from the planet panel once
    // you leave. Close the name panel and refresh the stock/credits in place.
    this.naming = false;
    this.confirmed = false;
    this.nameInputValue = '';
    this.renderCredits();
    this.render();
  }

  private cancelNaming(): void {
    this.naming = false;
    this.nameInputValue = '';
    this.failure = null;
    this.audio.play('soft');
    this.render();
  }

  // The sell button: open the reference's confirmation dialog.
  private sellSelectedShip(): void {
    if (this.confirmingSell || !this.catalog) return;
    const owned = this.currentOwned();
    if (!owned) return;
    this.confirmingSell = true;
    this.audio.play('soft');
    this.render();
  }

  private confirmSell(): void {
    if (this.destroyed || !this.catalog) return;
    const owned = this.currentOwned();
    if (!owned) { this.cancelSell(); return; }
    const proceeds = this.player.sellShip(owned, this.catalog);
    if (proceeds === null) {
      // The ship is no longer in the fleet (it cannot happen without a fleet
      // change from elsewhere — the reference revalidates its selection the
      // same way, ShopPanel::ValidateSelectedShips).
      this.cancelSell();
      return;
    }
    this.audio.play('target');
    this.confirmingSell = false;
    this.onFleetChanged?.();
    // The reference's sale is silent and the panel stays open; the selection
    // moves to the first ship still in the system (ShipyardPanel::SellShip).
    this.renderCredits();
    this.render();
  }

  private cancelSell(): void {
    this.confirmingSell = false;
    this.audio.play('soft');
    this.render();
  }

  private cycle(delta: number): void {
    if (this.mode === 'buy') {
      if (!this.stock) return;
      const count = this.stock.ships.length;
      if (count === 0) return;
      this.selected = (this.selected + delta + count) % count;
    } else {
      const count = this.player.ships.length;
      if (count === 0) return;
      this.sellSelected = (this.sellSelected + delta + count) % count;
      this.confirmingSell = false;
    }
    this.audio.play('soft');
    this.render();
  }

  // --- keyboard ───────────────────────────────────────────────────────────

  handleKey(event: KeyboardEvent): boolean {
    if (this.naming) {
      // The name input handles Enter/Escape itself — let those through.
      return false;
    }
    if (this.confirmingSell) {
      // The confirmation dialog takes Enter (OK) and Escape (Cancel) — the
      // reference's dialog buttons.
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        this.confirmSell();
        return true;
      }
      if (event.key === 'Escape') {
        this.cancelSell();
        return true;
      }
      return false;
    }

    if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
      this.cycle(-1);
      return true;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
      this.cycle(1);
      return true;
    }
    const canonical = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    // The reference's shipyard keys (ShipyardPanel::HandleShortcuts): 'b'
    // buys, 's' sells. Here they switch the list — the sell itself goes
    // through the confirmation dialog (Enter), the reference's flow.
    if (canonical === 'b') {
      this.setMode('buy');
      return true;
    }
    if (canonical === 's') {
      this.setMode('sell');
      return true;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      if (!this.stock) return false;
      event.preventDefault();
      this.primaryAction();
      return true;
    }
    if (this.failure && (event.key === 'r' || event.key === 'R')) {
      this.audio.play('normal');
      this.startLoad();
      return true;
    }
    if (event.key === 'Escape' || event.key === 'l' || event.key === 'L') {
      this.audio.play('normal');
      this.onLeave();
      return true;
    }
    return false;
  }

  // --- lifecycle ──────────────────────────────────────────────────────────

  mount(): void {
    requestAnimationFrame(() => this.element.classList.add('is-visible'));
  }

  unmount(): void {
    this.destroyed = true;
    this.naming = false;
    this.confirmingSell = false;
    this.element.classList.remove('is-visible');
  }
}