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
// Sell Hull, the reference's third button (ShipyardPanel.cpp:203, keys
// 'r'/'u' → Sell(storeOutfits = true), :305-328): the hull alone sells and
// the ship's outfits move to the planet's storage (PlayerInfo::SellShip's
// storeOutfits branch, PlayerInfo.cpp:1396-1402). The reference gates it on
// the planet having an outfitter — without one the outfits could not be
// retrieved, so the move downgrades to the plain sale with a warning
// (ShipyardPanel.cpp:412-417); planetHasOutfitter carries the gate.
//
// License gating is the reference's (ShipyardPanel::CanDoBuyButton:333-372,
// BuyShip:474-483 over ShopPanel::LicenseCost:738-761): a ship whose licenses
// cannot be obtained here is refused with the reference's message verbatim;
// buyable licenses join the price and are paid with the purchase (the name
// panel carries the reference's note). docs/LIMITS.md records what is absent.
//
// The services-closed state (accessDenied) is the reference's
// Politics::CanUseServices gate (PlanetPanel.cpp:212-235, 305-316): the
// reference hides the shipyard button when the planet's government does not
// allow the player's reputation to use its services and shows no message; this
// UI has no dialog for it, so the screen opens on a labeled status line
// instead (docs/LIMITS.md).
//
// Milestone-scoped: no quantity stepper (the shipyard's buy moves one ship;
// the reference's quantity dropdown applies to the ship lists too).
//
// SPEC-0048 (the owner's ask, 2026-12-16): the buy list hides every ship
// that fails the departure flight check on its default outfits (ShipyardFilter
// .ts — shipFlightCheck itself, one source of truth with the departure gate);
// a search field filters the list by name/description; double-click, Enter
// and the footer button all open the reference-shaped buy confirmation
// ("Buy the {name} for {credits}?" — the sell dialog's shape, ShipyardPanel
// ::Sell:461-469) whose OK steps into the reference's naming dialog
// (DoBuyButton:384-399); the detail pane carries the ship's description
// (DrawDetails:154-179, plain text). The spec records what stays reduced.

import { createScreen } from './Panel';
import type { Audio } from '../audio/Audio';
import type { PlayerInfo } from '../game/PlayerInfo';
import type { Ship } from '../game/Ship';
import type { Outfit } from '../game/Outfit';
import type { Planet } from '../game/Planet';
import { planetHasOutfitter } from '../game/Planet';
import type { Shipyard } from '../data/ShipyardData';
import type { PhraseRegistry } from '../game/Phrase';
import {
  licenseCost,
  SHIP_LICENSE_REFUSAL,
  shipLicenseNote,
  shipLicenseTippingPointMessage,
} from '../game/Licenses';
import { buyConfirmMessage, filterShipyardStock } from '../game/ShipyardFilter';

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
  // The landing planet's outfitter stock — the reference's LicenseCost
  // availability test reads it (ShopPanel.cpp:749-757): a required license is
  // buyable only when its "<name> License" outfit is in the planet's
  // outfitters. Absent (or failing) → no stock here → every license-requiring
  // ship is refused, the reference's behavior for a port without an outfitter.
  loadOutfitterStock?: () => Promise<Map<string, Outfit[]>>;
  // The phrase registry — a blank ship name draws the reference's default,
  // the "civilian" phrase (ShipyardPanel.cpp:487-491). Absent (or failing) →
  // the model name, the pre-phrase fallback.
  loadPhrases?: () => Promise<PhraseRegistry | null>;
  // Set when the planet's services are closed to the player (the reference's
  // Politics::CanUseServices gate — docs/LIMITS.md): the screen opens on the
  // refusal status line instead of the stock.
  accessDenied?: string | null;
  onBuy: (model: Ship, givenName: string) => void;
  // After any fleet change (buy or sell) — the corner HUD follows the fleet.
  onFleetChanged?: () => void;
  onLeave: () => void;
}

type Mode = 'buy' | 'sell';

// The reference's default ship name (ShipyardPanel.cpp:487-491 —
// GameData::Phrases().Get("civilian")->Get(), drawn when the buy carries no
// name). An empty draw (the phrase renders empty) or a registry that does
// not know the phrase falls back to the given name — the reference's display
// fallback for an empty given name (Engine.cpp:126-131), folded in here.
// Exported pure so the tests can walk it against the real name phrases.
export function shipyardDefaultName(phrases: PhraseRegistry | null, fallback: string): string {
  const phrase = phrases?.find('civilian');
  const name = phrase ? phrase.get() : '';
  return name || fallback;
}

export class ShipyardScreen {
  readonly element: HTMLElement;
  private audio: Audio;
  private player: PlayerInfo;
  private planet: Planet;
  private loadStock: () => Promise<Shipyard>;
  private loadCatalog: () => Promise<Map<string, Outfit>>;
  private loadOutfitterStock: (() => Promise<Map<string, Outfit[]>>) | undefined;
  private loadPhrases: (() => Promise<PhraseRegistry | null>) | undefined;
  private phrases: PhraseRegistry | null = null;
  private accessDenied: string | null;
  private stock: Shipyard | null = null;
  private catalog: Map<string, Outfit> | null = null;
  // The landing planet's outfitter stock, by outfit name — the LicenseCost
  // availability test (ShopPanel.cpp:749-757).
  private licenseStock: Set<string> = new Set();
  private onBuy: (model: Ship, givenName: string) => void;
  private onFleetChanged: (() => void) | undefined;
  private onLeave: () => void;

  private mode: Mode = 'buy';
  private selected = 0;
  private sellSelected = 0;
  private naming = false;
  private confirmingSell = false;
  // SPEC-0048: the buy confirmation (the reference's sell-dialog shape on
  // the buy — "Buy the {name} for {credits}?", ShipyardPanel::Sell:461-469)
  // and the buy list's search query (name/description substring, REQ-0048.5).
  private confirmingBuy = false;
  private searchQuery = '';
  // The buy list's rows — the flyable ships matching the query, in stock
  // order (filterShipyardStock; refreshed on load and on every search edit).
  private buyListCache: Ship[] = [];
  // The confirmation is for the hull-only sale (the reference's Sell Hull):
  // the outfits move to planetary storage instead of selling with the hull.
  private sellHull = false;
  private confirmed = false;
  private destroyed = false;
  private nameInputValue = '';
  private failure: string | null = null;
  private loading = true;

  // DOM
  private listEl: HTMLElement;
  private detailEl: HTMLElement;
  private searchRow: HTMLElement;
  private searchInput: HTMLInputElement;
  private creditsEl: HTMLElement;
  private modesEl: HTMLElement;
  private buyModeButton: HTMLButtonElement;
  private sellModeButton: HTMLButtonElement;
  private namePanel: HTMLElement;
  private nameInput: HTMLInputElement;
  private nameHintEl: HTMLElement;
  private nameErrorEl: HTMLElement;
  private confirmPanel: HTMLElement;
  private confirmTextEl: HTMLElement;
  private buyButton: HTMLButtonElement;
  private sellHullButton: HTMLButtonElement;

  constructor(options: ShipyardScreenOptions) {
    this.audio = options.audio;
    this.player = options.player;
    this.planet = options.planet;
    this.loadStock = options.loadStock;
    this.loadCatalog = options.loadCatalog;
    this.loadOutfitterStock = options.loadOutfitterStock;
    this.loadPhrases = options.loadPhrases;
    this.accessDenied = options.accessDenied ?? null;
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

    // The search field (SPEC-0048, REQ-0048.5) — filters the buy list by
    // name/description, plain case-insensitive substring. Buy mode only
    // (render); the router hears nothing while it has focus (handleKey's
    // target guard — the fields own their keys). Enter blurs, so the next
    // Enter reaches the screen's own path (the keyboard stays end to end).
    this.searchRow = document.createElement('div');
    this.searchRow.className = 'shipyard-search-row';
    const searchLabel = document.createElement('label');
    searchLabel.className = 'shipyard-search-label';
    searchLabel.textContent = 'Search';
    this.searchInput = document.createElement('input');
    this.searchInput.className = 'shipyard-search';
    this.searchInput.type = 'text';
    this.searchInput.autocomplete = 'off';
    this.searchInput.spellcheck = false;
    this.searchInput.placeholder = 'Filter by name or description';
    this.searchInput.addEventListener('input', () => {
      this.searchQuery = this.searchInput.value;
      this.refreshBuyList();
      this.selected = 0;
      this.confirmingBuy = false;
      this.audio.play('soft');
      this.render();
    });
    this.searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault();
        this.searchInput.blur();
      }
    });
    searchLabel.append(this.searchInput);
    this.searchRow.appendChild(searchLabel);

    this.listEl = document.createElement('div');
    this.listEl.className = 'shipyard-list';
    // The double-click buy (SPEC-0048 REQ-0048.3) — delegated to the list,
    // which survives the re-renders: a click replaces the cards between the
    // two clicks, and a per-card listener would miss the second click's
    // dblclick (its target node changed). The closest() lookup picks the
    // row; the index is its position among the list's children.
    this.listEl.addEventListener('dblclick', (e) => {
      if (this.mode !== 'buy' || this.naming || this.confirmingBuy) return;
      const card = (e.target as HTMLElement | null)?.closest('.shipyard-card');
      if (!card) return;
      const index = Array.prototype.indexOf.call(this.listEl.children, card);
      if (index < 0 || index >= this.buyListCache.length) return;
      this.selected = index;
      this.buyFromList();
    });

    this.detailEl = document.createElement('div');
    this.detailEl.className = 'shipyard-detail';

    this.namePanel = document.createElement('div');
    this.namePanel.className = 'shipyard-name';
    this.namePanel.style.display = 'none';
    const nameKicker = document.createElement('div');
    nameKicker.className = 'shipyard-name-kicker';
    nameKicker.textContent = 'Name your ship';
    this.nameHintEl = document.createElement('div');
    this.nameHintEl.className = 'shipyard-name-hint';
    this.nameHintEl.textContent = 'Leave blank for a default name';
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
    this.namePanel.append(nameKicker, this.nameHintEl, this.nameInput, this.nameErrorEl, nameActions);

    // The confirmation dialog — the reference's DialogPanel shape: a message
    // with OK / Cancel (a non-mission dialog's buttons are OK / Cancel,
    // DialogPanel.cpp:305-311). Sell: "Sell the {name} for {credits}?"
    // (ShipyardPanel::Sell:461-469). Buy (SPEC-0048, the owner's ask): the
    // same shape turned on the buy — "Buy the {name} for {credits}?" — the
    // reference's sell-dialog pattern; the reference's own buy gate is the
    // name dialog (DoBuyButton:376-400), which this steps into on OK.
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
    sellOkButton.addEventListener('click', () => this.confirmPrimary());
    const sellCancelButton = document.createElement('button');
    sellCancelButton.type = 'button';
    sellCancelButton.className = 'shipyard-confirm-cancel';
    sellCancelButton.innerHTML = '<span class="menu-key">Esc</span> Cancel';
    sellCancelButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    sellCancelButton.addEventListener('click', () => this.cancelPrimary());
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
    // The reference's "Sell Hull" button (ShipyardPanel.cpp:203): the hull
    // alone sells, the outfits move to planetary storage. Shown in sell mode
    // only (render); hidden in the services-closed state (renderDenied). Its
    // own class — the e2e suites select .shipyard-buy and rely on it being
    // unique — styled with the buy button (style.css).
    this.sellHullButton = document.createElement('button');
    this.sellHullButton.type = 'button';
    this.sellHullButton.className = 'shipyard-sell-hull';
    this.sellHullButton.innerHTML = '<span class="menu-key">U</span> Sell hull';
    this.sellHullButton.style.display = 'none';
    this.sellHullButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    this.sellHullButton.addEventListener('click', () => this.sellSelectedShip(true));
    const leaveButton = document.createElement('button');
    leaveButton.type = 'button';
    leaveButton.className = 'shipyard-leave';
    // Plain "Leave" — the old "no ship, no quest" suffix was a legacy-model
    // invention: after a purchase you do have a ship, and the intro quest is
    // offered from the planet menu, so the suffix was simply wrong.
    leaveButton.innerHTML = '<span class="menu-key">L</span> Leave';
    leaveButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    leaveButton.addEventListener('click', () => { this.audio.play('normal'); this.onLeave(); });
    footer.append(this.buyButton, this.sellHullButton, leaveButton);

    inner.append(header, this.modesEl, this.searchRow, this.listEl, this.detailEl, this.namePanel, this.confirmPanel, footer);
    this.element.appendChild(inner);

    // The stock loads lazily; render the skeleton first, then resolve it. The
    // services-closed state (the reference's CanUseServices gate — the
    // reference hides the button; here the screen opens on a labeled status
    // line, docs/LIMITS.md) skips the load entirely.
    if (this.accessDenied) this.renderDenied();
    else this.startLoad();
  }

  // The services-closed state: one labeled status line, no stock, the buy
  // button inert. Only the leave keys act (handleKey).
  private renderDenied(): void {
    this.loading = false;
    // The Buy/Sell toggle has nothing to act on here.
    this.buyModeButton.style.display = 'none';
    this.sellModeButton.style.display = 'none';
    this.searchRow.style.display = 'none';
    this.listEl.innerHTML = '';
    const denied = document.createElement('div');
    denied.className = 'shipyard-denied';
    denied.textContent = this.accessDenied ?? '';
    this.listEl.appendChild(denied);
    this.detailEl.innerHTML = '';
    this.buyButton.textContent = 'Unavailable';
    this.buyButton.disabled = true;
    this.buyButton.classList.add('is-disabled');
    this.sellHullButton.style.display = 'none';
    this.namePanel.style.display = 'none';
    this.confirmPanel.style.display = 'none';
  }

  // (Re)load the stock, the outfit catalog and the planet's outfitter stock
  // from scratch. A failure renders an error state with a Retry button — never
  // a silent "Loading…" that never resolves. The catalog prices a sold ship's
  // outfits (the reference's FleetDepreciation values them by their live cost);
  // the outfitter stock is the LicenseCost availability test (ShopPanel.cpp:
  // 749-757).
  private startLoad(): void {
    if (this.destroyed) return;
    this.loading = true;
    this.failure = null;
    this.render();
    // A planet whose outfitters cannot be resolved sells no licenses here —
    // the reference's port without an outfitter (ShopPanel.cpp:756 refuses the
    // purchase), so a failed outfitter-stock load degrades to an empty set
    // with a warning rather than breaking the shipyard.
    const outfitterStock = this.loadOutfitterStock
      ? this.loadOutfitterStock().catch((err) => {
          console.warn('shipyard: outfitter stock failed to load — licenses unavailable here', err);
          return new Map<string, Outfit[]>();
        })
      : Promise.resolve(new Map<string, Outfit[]>());
    // The phrase registry for the default ship name (the reference's
    // "civilian" phrase, ShipyardPanel.cpp:487-491); a failed load degrades
    // to the model-name fallback rather than breaking the shipyard.
    const phrases = this.loadPhrases
      ? this.loadPhrases().catch((err) => {
          console.warn('shipyard: phrase registry failed to load — default ship names fall back to the model name', err);
          return null;
        })
      : Promise.resolve(null);
    Promise.all([this.loadStock(), this.loadCatalog(), outfitterStock, phrases])
      .then(([stock, catalog, outfitterByCategory, phrases]) => {
        if (this.destroyed) return;
        this.stock = stock;
        this.catalog = catalog;
        this.phrases = phrases;
        this.licenseStock = new Set();
        for (const list of outfitterByCategory.values()) {
          for (const outfit of list) this.licenseStock.add(outfit.name);
        }
        this.refreshBuyList();
        this.selected = Math.min(this.selected, Math.max(0, this.buyListCache.length - 1));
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

  // The reference's LicenseCost for a ship (ShopPanel.cpp:738-761 via
  // ShipyardPanel.cpp:341): the credits its licenses add to the price, or -1
  // when a required license cannot be obtained here (the buy is refused). 0
  // when the ship needs no licenses.
  private shipLicenseCost(ship: Ship): number {
    if (ship.licenses.length === 0 || !this.catalog) return 0;
    return licenseCost(ship.licenses, {
      hasLicense: (name) => this.player.hasLicense(name),
      catalog: this.catalog,
      planetStock: this.licenseStock,
    });
  }

  private renderCredits(): void {
    this.creditsEl.innerHTML = `Credits: <strong>${this.player.account.credits.toLocaleString('en-US')}</strong>`;
    this.creditsEl.title = `Credits: ${this.player.account.credits.toLocaleString('en-US')}`;
  }

  // The selected buy-list row — null when the filtered list is empty (the
  // render paths guard; the buy paths return early).
  private current(): Ship | null {
    return this.buyListCache[this.selected] ?? null;
  }

  private currentOwned() {
    return this.player.ships[this.sellSelected] ?? null;
  }

  private setMode(mode: Mode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    this.naming = false;
    this.confirmingSell = false;
    this.confirmingBuy = false;
    this.sellHull = false;
    this.nameInputValue = '';
    this.audio.play('soft');
    this.render();
  }

  // The buy list's rows — the flyable ships matching the search (SPEC-0048
  // REQ-0048.2/.5): filterShipyardStock over the stock, refreshed on load
  // and on every search edit.
  private refreshBuyList(): void {
    this.buyListCache = (this.stock && this.catalog)
      ? filterShipyardStock(this.stock.ships, this.catalog, this.searchQuery)
      : [];
  }

  private confirmPrimary(): void {
    if (this.confirmingBuy) this.confirmBuy();
    else this.confirmSell();
  }

  private cancelPrimary(): void {
    if (this.confirmingBuy) this.cancelBuy();
    else this.cancelSell();
  }

  // The footer button's action per mode.
  private primaryAction(): void {
    if (this.mode === 'buy') this.buyFromList();
    else this.sellSelectedShip();
  }

  private render(): void {
    // The services-closed state renders once (renderDenied) and never loads.
    if (this.accessDenied) return;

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
      this.searchRow.style.display = 'none';
      return;
    }

    if (this.mode === 'buy') this.renderBuyMode();
    else this.renderSellMode();

    this.namePanel.style.display = this.naming ? '' : 'none';
    if (this.naming) {
      this.nameInput.value = this.nameInputValue;
      // The reference's name-dialog wording (ShipyardPanel::DoBuyButton:
      // 384-395): the license note when the licenses join the price, and
      // the "(Or leave it blank...)" parenthetical on both branches.
      const ship = this.current();
      const licCost = ship ? this.shipLicenseCost(ship) : 0;
      this.nameHintEl.textContent = ship
        ? ((licCost > 0 ? shipLicenseNote(licCost, ship.name) : `Enter a name for your brand new ${ship.name}!`)
            + ' (Or leave it blank to use a randomly chosen name.)')
        : '';
      this.nameErrorEl.style.display = this.failure ? '' : 'none';
      this.nameErrorEl.textContent = this.failure ?? '';
      requestAnimationFrame(() => this.nameInput.focus());
    }
    const confirming = this.confirmingBuy || this.confirmingSell;
    this.confirmPanel.style.display = confirming ? '' : 'none';
    if (this.confirmingBuy) {
      // The buy confirmation (SPEC-0048): the reference's sell-dialog
      // shape turned on the buy — the full price the purchase pays (chassis
      // + default outfits + any buyable licenses).
      const ship = this.current();
      const licCost = ship ? this.shipLicenseCost(ship) : 0;
      const cost = (ship && this.catalog)
        ? this.player.shipCost(ship, this.catalog) + Math.max(0, licCost)
        : 0;
      this.confirmTextEl.textContent = ship ? buyConfirmMessage(ship, cost) : '';
      requestAnimationFrame(() => this.confirmPanel.scrollIntoView({ block: 'nearest' }));
    } else if (this.confirmingSell) {
      const owned = this.currentOwned();
      if (this.sellHull && owned && planetHasOutfitter(this.planet)) {
        // The reference's Sell-Hull confirmation (ShipyardPanel::Sell:421-435,
        // 463-466): the hull alone sells, the outfits go to storage.
        this.confirmTextEl.textContent = `Sell the hull of the ${owned.givenName} for ${this.player.shipHullSellValue(owned).toLocaleString('en-US')} credits? Any outfits will be placed in storage.`;
      } else if (this.sellHull && owned) {
        // The reference's downgrade (ShipyardPanel.cpp:412-417): a planet
        // without an outfitter cannot retain the stored outfits, so the hull
        // move becomes the plain sale with the warning.
        this.confirmTextEl.textContent = `WARNING: This planet has no Outfitter. There is no way to retain the outfits in storage.\nSell the ${owned.givenName} for ${this.player.shipSellValue(owned, this.catalog).toLocaleString('en-US')} credits?`;
      } else {
        this.confirmTextEl.textContent = owned
          ? `Sell the ${owned.givenName} for ${this.player.shipSellValue(owned, this.catalog).toLocaleString('en-US')} credits?`
          : '';
      }
      requestAnimationFrame(() => this.confirmPanel.scrollIntoView({ block: 'nearest' }));
    }
    // The Sell Hull button belongs to sell mode (the reference's third
    // shipyard button, ShipyardPanel.cpp:203); the search field to buy mode
    // (the sell list is the pilot's own fleet — the owner's ask filters the
    // buy list).
    this.sellHullButton.style.display = this.mode === 'sell' ? '' : 'none';
    this.searchRow.style.display = this.mode === 'buy' ? '' : 'none';
  }

  // --- buy mode (SPEC-0048: the flyable + search-filtered list, the
  // double-click / Enter / footer buy path, the description in the pane) ---

  private renderBuyMode(): void {
    this.listEl.innerHTML = '';
    const ships = this.buyListCache;
    if (ships.length === 0) {
      // The list's own empty state: a search that matches nothing, or a
      // stock whose every ship fails the flight check (REQ-0048.2 — the
      // served data never hits it; the FlightCheck.test.ts sweep proves
      // every default-outfit ship flies).
      const empty = document.createElement('div');
      empty.className = 'shipyard-loading';
      empty.textContent = this.searchQuery.trim()
        ? 'No ships match your search.'
        : 'This shipyard sells no ship that can fly.';
      this.listEl.appendChild(empty);
    }
    ships.forEach((ship, i) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'shipyard-card';
      if (i === this.selected) card.classList.add('is-selected');
      if (this.naming && i !== this.selected) card.classList.add('is-dimmed');
      // A single click selects; the buy opens on the double-click (the
      // delegated listener below), on Enter and on the footer button. A
      // click that changes nothing does not re-render — the cards stay put
      // between the two clicks of a double-click (a replaced node between
      // the clicks is the classic dblclick killer).
      card.addEventListener('click', () => {
        if (this.selected === i && !this.confirmingBuy) return;
        this.selected = i;
        this.confirmingBuy = false;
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
      // A ship whose licenses cannot be obtained here is refused on buy (the
      // reference's CanDoBuyButton, ShipyardPanel.cpp:340-344) — marked so the
      // list says so before the selection does.
      if (this.shipLicenseCost(ship) < 0) price.textContent += ' — license required';

      card.append(nameRow, stats, price);
      this.listEl.appendChild(card);
    });

    this.detailEl.innerHTML = '';
    const ship = this.current();
    if (!ship) {
      const hint = document.createElement('div');
      hint.className = 'shipyard-detail-meta';
      hint.textContent = this.searchQuery.trim()
        ? 'Nothing to buy — widen the search.'
        : 'Nothing to buy here.';
      this.detailEl.appendChild(hint);
      this.buyButton.textContent = 'Unavailable';
      this.buyButton.disabled = true;
      this.buyButton.classList.add('is-disabled');
      return;
    }

    // The reference's license gate (CanDoBuyButton, ShipyardPanel.cpp:
    // 340-344): a ship whose licenses cannot be obtained here is refused;
    // buyable licenses join the price.
    const licCost = this.shipLicenseCost(ship);
    const licenseBlocked = licCost < 0;
    const cost = this.player.shipCost(ship, this.catalog!) + Math.max(0, licCost);
    const afford = this.player.account.credits >= cost;
    const detailName = document.createElement('div');
    detailName.className = 'shipyard-detail-name';
    detailName.textContent = ship.name;
    const detailMeta = document.createElement('div');
    detailMeta.className = 'shipyard-detail-meta';
    detailMeta.textContent = licenseBlocked
      ? SHIP_LICENSE_REFUSAL
      : afford
        ? (licCost > 0
          ? `${ship.category} — ${cost.toLocaleString('en-US')} credits including ${licCost.toLocaleString('en-US')} for the required licenses, leaves ${(this.player.account.credits - cost).toLocaleString('en-US')}`
          : `${ship.category} — ${cost.toLocaleString('en-US')} credits, leaves ${(this.player.account.credits - cost).toLocaleString('en-US')}`)
        : `Not enough credits — you have ${this.player.account.credits.toLocaleString('en-US')} but need ${cost.toLocaleString('en-US')}`;
    detailMeta.classList.toggle('is-denied', licenseBlocked || !afford);
    this.detailEl.append(detailName, detailMeta);
    // The description (REQ-0048.7 — the reference's DrawDetails description
    // field, ShipyardPanel.cpp:154-179, reduced to plain text: no collapse).
    const description = ship.description.trim();
    if (description) {
      const detailDesc = document.createElement('div');
      detailDesc.className = 'shipyard-detail-desc';
      detailDesc.textContent = description;
      this.detailEl.appendChild(detailDesc);
    }
    const shipLine = document.createElement('div');
    shipLine.className = 'shipyard-detail-ship';
    shipLine.textContent = `${ship.name} — ${ship.category}`;
    this.detailEl.appendChild(shipLine);

    // Footer button label.
    this.buyButton.textContent = licenseBlocked ? 'License required' : afford ? 'Buy — Enter' : 'Not affordable';
    this.buyButton.disabled = licenseBlocked || !afford;
    this.buyButton.classList.toggle('is-disabled', licenseBlocked || !afford);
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
        this.sellHull = false;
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
      // The hull-only value (the reference's Sell Hull price, ShipyardPanel.cpp
      // :459: FleetDepreciation().Value(toSell, day, chassisOnly)) and where
      // its outfits would go.
      const hullLine = document.createElement('div');
      hullLine.className = 'shipyard-detail-ship';
      hullLine.textContent = planetHasOutfitter(this.planet)
        ? `Hull only: ${this.player.shipHullSellValue(owned).toLocaleString('en-US')} credits — outfits go to storage`
        : `Hull only: ${this.player.shipHullSellValue(owned).toLocaleString('en-US')} credits — no outfitter here, outfits cannot be retained`;
      this.detailEl.append(detailName, detailMeta, shipLine, hullLine);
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

  // The buy path from the list — the footer button, Enter and the
  // double-click all ride it (SPEC-0048 REQ-0048.1/.3/.4): the reference's
  // CanDoBuyButton gates first (ShipyardPanel.cpp:333-372 — the license
  // refusal and the credit messages verbatim), then the confirmation dialog
  // opens; its OK steps into the naming panel (the reference's
  // ShipNameDialogPanel, DoBuyButton:397-399).
  private buyFromList(): void {
    if (this.naming || this.confirmingBuy || !this.stock || !this.catalog) return;
    const ship = this.current();
    if (!ship) return;
    const licCost = this.shipLicenseCost(ship);
    if (licCost < 0) {
      // The reference's refusal (ShipyardPanel.cpp:342-344), verbatim.
      this.failure = SHIP_LICENSE_REFUSAL;
      this.audio.play('failure');
      this.render();
      return;
    }
    const cost = this.player.shipCost(ship, this.catalog) + Math.max(0, licCost);
    if (this.player.account.credits < cost) {
      // The reference's license tipping-point message when the licenses are
      // the difference (ShipyardPanel.cpp:361-366).
      this.failure = (licCost > 0 && this.player.account.credits >= this.player.shipCost(ship, this.catalog))
        ? shipLicenseTippingPointMessage(licCost)
        : `You need ${cost.toLocaleString('en-US')} credits to buy a ${ship.name}.`;
      this.audio.play('failure');
      this.render();
      return;
    }
    this.confirmingBuy = true;
    this.failure = null;
    this.audio.play('soft');
    this.render();
  }

  // The buy confirmation's buttons (SPEC-0048): OK steps into the naming
  // panel; Cancel returns to the list. (confirmPrimary/cancelPrimary dispatch
  // on the open dialog — the guards here re-check the state, not the flag
  // the dispatcher already read.)
  private confirmBuy(): void {
    if (this.destroyed || !this.stock || !this.catalog) return;
    this.confirmingBuy = false;
    this.naming = true;
    this.nameInputValue = '';
    this.audio.play('soft');
    this.render();
  }

  private cancelBuy(): void {
    if (!this.confirmingBuy) return;
    this.confirmingBuy = false;
    this.audio.play('soft');
    this.render();
  }

  // The reference's default ship name (ShipyardPanel.cpp:487-491): the
  // "civilian" phrase's draw. An empty draw (the phrase renders empty) or a
  // registry that does not know the phrase falls back to the model name —
  // the reference's display fallback for an empty given name
  // (Engine.cpp:126-131), folded in here.
  private defaultShipName(ship: Ship): string {
    return shipyardDefaultName(this.phrases, ship.name);
  }

  private confirmName(): void {
    // The name panel is a one-shot action — guard against double-firing (a
    // keydown may bubble through the global router after navigation starts).
    if (this.destroyed || this.confirmed) return;
    this.confirmed = true;
    if (!this.stock || !this.catalog) return;
    const ship = this.current();
    // The one-shot guard re-arms when there is nothing to buy — the filtered
    // list emptied under an open name panel (a search edit cannot happen
    // while the name field holds focus, but the guard costs nothing).
    if (!ship) {
      this.confirmed = false;
      this.naming = false;
      return;
    }
    // A blank name draws the reference's default: the "civilian" phrase
    // (ShipyardPanel.cpp:487-491 — GameData::Phrases().Get("civilian")->Get(),
    // drawn at purchase). The registry loads the whole tree
    // (src/data/PhraseData.ts header); a name it does not define — or a
    // "civilian" that renders empty — falls back to the model name, the
    // pre-phrase behavior this screen had before the phrase loader.
    const givenName = this.nameInputValue.trim() || this.defaultShipName(ship);
    const licCost = this.shipLicenseCost(ship);
    // A failure re-arms the panel: the one-shot guard exists for navigation,
    // and a refused purchase navigates nowhere.
    if (licCost < 0) {
      this.confirmed = false;
      this.failure = SHIP_LICENSE_REFUSAL;
      this.audio.play('failure');
      this.render();
      return;
    }
    // The reference pays the licenses first (ShipyardPanel::BuyShip:476-483),
    // then the hull.
    if (licCost > 0 && !this.player.buyLicenses(ship.licenses, licCost)) {
      this.confirmed = false;
      this.failure = shipLicenseTippingPointMessage(licCost);
      this.audio.play('failure');
      this.render();
      return;
    }
    if (!this.player.buyShip(ship, givenName, this.catalog)) {
      this.confirmed = false;
      const cost = this.player.shipCost(ship, this.catalog);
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

  // The sell buttons: open the reference's confirmation dialog. The hull
  // button (storeHull) confirms the Sell-Hull move — the reference's
  // ShipyardPanel::Sell(storeOutfits), ShipyardPanel.cpp:404-469.
  private sellSelectedShip(storeHull = false): void {
    if (this.confirmingSell || !this.catalog) return;
    const owned = this.currentOwned();
    if (!owned) return;
    this.confirmingSell = true;
    this.sellHull = storeHull;
    this.audio.play('soft');
    this.render();
  }

  private confirmSell(): void {
    if (this.destroyed || !this.catalog) return;
    const owned = this.currentOwned();
    if (!owned) { this.cancelSell(); return; }
    // The reference's Sell-Hull downgrade (ShipyardPanel.cpp:412-417): a
    // planet without an outfitter cannot retain the stored outfits, so the
    // hull move becomes the plain sale (the confirmation already says so).
    const storeOutfits = this.sellHull && planetHasOutfitter(this.planet);
    const proceeds = storeOutfits
      ? this.player.sellShipHull(owned)
      : this.player.sellShip(owned, this.catalog);
    if (proceeds === null) {
      // The ship is no longer in the fleet (it cannot happen without a fleet
      // change from elsewhere — the reference revalidates its selection the
      // same way, ShopPanel::ValidateSelectedShips).
      this.cancelSell();
      return;
    }
    this.audio.play('target');
    this.confirmingSell = false;
    this.sellHull = false;
    this.onFleetChanged?.();
    // The reference's sale is silent and the panel stays open; the selection
    // moves to the first ship still in the system (ShipyardPanel::SellShip).
    this.renderCredits();
    this.render();
  }

  private cancelSell(): void {
    this.confirmingSell = false;
    this.sellHull = false;
    this.audio.play('soft');
    this.render();
  }

  private cycle(delta: number): void {
    if (this.mode === 'buy') {
      const count = this.buyListCache.length;
      if (count === 0) return;
      this.selected = (this.selected + delta + count) % count;
      this.confirmingBuy = false;
    } else {
      const count = this.player.ships.length;
      if (count === 0) return;
      this.sellSelected = (this.sellSelected + delta + count) % count;
      this.confirmingSell = false;
      this.sellHull = false;
    }
    this.audio.play('soft');
    this.render();
  }

  // --- keyboard ───────────────────────────────────────────────────────────

  handleKey(event: KeyboardEvent): boolean {
    if (this.accessDenied) {
      // The services-closed state acts on the leave keys only.
      if (event.key === 'Escape' || event.key === 'l' || event.key === 'L') {
        this.audio.play('normal');
        this.onLeave();
        return true;
      }
      return false;
    }
    if (this.naming) {
      // The name input handles Enter/Escape itself — let those through.
      return false;
    }
    // The search field owns its keys (SPEC-0048): the window router hears
    // the keystrokes too, and typing must never trip the screen's
    // shortcuts ('s' would switch mode, 'l' would leave the shipyard).
    if (event.target === this.searchInput) return true;
    if (this.confirmingBuy) {
      // The buy confirmation takes Enter (OK → the naming panel) and
      // Escape (Cancel) — the same dialog shape as the sell one.
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        this.confirmBuy();
        return true;
      }
      if (event.key === 'Escape') {
        this.cancelBuy();
        return true;
      }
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
    // The reference's Sell-Hull keys ('r'/'u', ShipyardPanel.cpp:321-326):
    // in sell mode they open the hull confirmation — the reference's
    // dialog flow, as above.
    if ((canonical === 'u' || canonical === 'r') && this.mode === 'sell') {
      this.sellSelectedShip(true);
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
    this.confirmingBuy = false;
    this.sellHull = false;
    this.element.classList.remove('is-visible');
  }
}