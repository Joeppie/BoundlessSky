// The outfitter — the planet's outfit shop (New Boston's "Basic Outfits"
// and "Ammo South"): the reference's OutfitterPanel flow at this milestone's
// scope — the category-organized grid (Guns / Turrets / Ammunition / Systems /
// Power ...) with thumbnails, the selected outfit's details, and the
// "your ships" panel.
//
// Buy and sell work: Buy installs the selected outfit on the selected ship
// for its buy-back price (the reference's 'b' — Shop → Ship; an outfit in the
// buy-back stock prices at the day it was sold here, general stock at full
// price); Sell removes one installed outfit and pays its depreciated value
// (the reference's 's' — Ship → Shop; "Can sell anything to the shop that can
// be removed from elsewhere", so selling needs no stock). The install/sell
// checks are the reference's (src/game/OutfitShop.ts), messages included.
//
// The cargo moves: Uninstall moves one installed outfit out of the ship into
// the fleet cargo hold — the reference's 'u' (Ship → Cargo; the hold takes it
// while it has room for the mass, the reference overflowing into the
// planet's storage when it does not, OutfitterPanel.cpp:864-875); Install
// moves one back from the fleet hold or the storage (the reference's 'i' —
// Cargo → Ship first, Storage → Ship when cargo holds none,
// :1473-1478); 's' sells from cargo, then storage, then the ship, the
// reference's key order (OutfitterPanel::HandleShortcuts, :1449-1456). The
// quantity stepper is the reference's dropdown (ShopPanel.cpp:103-120:
// 1/10/100/1000) — every move applies up to the quantity, per the reference's
// howManyPer loops (OutfitterPanel.cpp:730-980).
//
// License gating is the reference's (CanMoveOutfit Shop → Ship,
// OutfitterPanel.cpp:512-531, over ShopPanel::LicenseCost:738-761): the
// outfit's own price first, then the license cost, then license availability,
// then the install check — the refusal messages verbatim; the licenses are
// paid and recorded before the outfit itself (DoMoveOutfit:737-743).
//
// The services-closed state (accessDenied) is the reference's
// Politics::CanUseServices gate (PlanetPanel.cpp:212-235, 305-316): the
// reference hides the outfitter button when the planet's government does not
// allow the player's reputation to use its services and shows no message; this
// UI has no dialog for it, so the screen opens on a labeled status line
// instead (docs/LIMITS.md).
//
// Not modeled (Milestone 3+): the reference's 'c' (load into cargo from
// storage or the shop) and 'r' (store) buttons — the fleet cargo half of the
// move flows covers the uninstall/install/sell paths (the Cargo location
// itself, PlayerInfo.cargo, is live). Planetary storage works; the
// Cargo/Storage cross-moves have no buttons here.

import { createScreen } from './Panel';
import type { Audio } from '../audio/Audio';
import type { PlayerInfo } from '../game/PlayerInfo';
import { licenseRoot } from '../game/PlayerInfo';
import type { Outfit } from '../game/Outfit';
import type { Planet } from '../game/Planet';
import type { OwnedShip } from '../game/PlayerInfo';
import { resolveOwnedOutfits, type InstalledOutfit } from '../game/ShipInfo';
import { checkCanBuyAndInstall, checkCanInstall, checkCanSell, creditString } from '../game/OutfitShop';
import { licenseCost, OUTFIT_LICENSE_REFUSAL, outfitLicenseMoneyMessage } from '../game/Licenses';
import { sellValue } from '../game/Depreciation';
import { contentUrl } from '../util/content';

export interface OutfitterScreenOptions {
  audio: Audio;
  player: PlayerInfo;
  // The landing planet — the shop's stock comes from this planet's own
  // outfitters, never from a hardcoded list.
  planet: Planet;
  // A fresh load each call, like the other lazily-loaded screens.
  loadStock: () => Promise<Map<string, Outfit[]>>;
  // The outfit catalog (memoized) — installed outfits are resolved and priced
  // from it.
  loadCatalog: () => Promise<Map<string, Outfit>>;
  // Set when the planet's services are closed to the player (the reference's
  // Politics::CanUseServices gate — docs/LIMITS.md): the screen opens on the
  // refusal status line instead of the stock.
  accessDenied?: string | null;
  // After a purchase or a sale — the corner HUD follows the credits.
  onPurchase?: () => void;
  onBack: () => void;
}

export class OutfitterScreen {
  readonly element: HTMLElement;
  private audio: Audio;
  private player: PlayerInfo;
  private planet: Planet;
  private loadStock: () => Promise<Map<string, Outfit[]>>;
  private loadCatalog: () => Promise<Map<string, Outfit>>;
  private accessDenied: string | null;
  private onPurchase: (() => void) | undefined;
  private onBack: () => void;

  private stock: Map<string, Outfit[]> | null = null;
  private catalog: Map<string, Outfit> | null = null;
  private loading = true;
  private failure: string | null = null;
  private destroyed = false;
  private selectedIndex = 0;
  // The selected ship (the install/sell target — the reference's playerShip,
  // defaulting to the flagship) and the outfit selected from the selected
  // ship's installed list (null: the grid selection).
  private selectedShipIndex = 0;
  private selectedInstalledName: string | null = null;
  // The outfit selected from the current planet's storage list (null: not a
  // storage selection). Mutually exclusive with the installed selection.
  private selectedStorageName: string | null = null;
  // The move quantity (the reference's selectedQuantity dropdown,
  // ShopPanel.cpp:103-120 — options 1/10/100/1000): every move applies up to
  // this many outfits, the reference's howManyPer (OutfitterPanel.cpp:730-731).
  private quantity = 1;
  // A transaction's message (the reference shows the reason as a dialog when
  // a key presses an inactive button; here it is inline, verbatim). Cleared
  // on the next selection or transaction.
  private status: string | null = null;

  private listEl: HTMLElement;
  private detailEl: HTMLElement;
  private shipsEl: HTMLElement;

  constructor(options: OutfitterScreenOptions) {
    this.audio = options.audio;
    this.player = options.player;
    this.planet = options.planet;
    this.loadStock = options.loadStock;
    this.loadCatalog = options.loadCatalog;
    this.accessDenied = options.accessDenied ?? null;
    this.onPurchase = options.onPurchase;
    this.onBack = options.onBack;

    this.element = createScreen('outfitter-screen');
    const inner = document.createElement('div');
    inner.className = 'outfitter-inner';

    const header = document.createElement('div');
    header.className = 'outfitter-header';
    const kicker = document.createElement('div');
    kicker.className = 'outfitter-kicker';
    kicker.textContent = `${this.planet.name} — Outfitter`;
    const title = document.createElement('h1');
    title.className = 'outfitter-title';
    title.textContent = 'Install outfits';
    this.listEl = document.createElement('div');
    this.listEl.className = 'outfitter-list';
    this.detailEl = document.createElement('div');
    this.detailEl.className = 'outfitter-detail';
    this.shipsEl = document.createElement('div');
    this.shipsEl.className = 'outfitter-ships';

    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'outfitter-back';
    back.innerHTML = '<span class="menu-key">Esc</span> Back';
    back.addEventListener('mouseenter', () => this.audio.play('soft'));
    back.addEventListener('click', () => { this.audio.play('normal'); this.onBack(); });

    const headerRow = document.createElement('div');
    headerRow.className = 'outfitter-header-row';
    headerRow.append(header, back);

    const body = document.createElement('div');
    body.className = 'outfitter-body';
    body.append(this.listEl, this.detailEl, this.shipsEl);

    inner.append(headerRow, body);
    this.element.appendChild(inner);

    // The services-closed state (the reference's CanUseServices gate hides the
    // button; here the screen opens on a labeled status line — docs/LIMITS.md)
    // skips the stock load entirely.
    if (this.accessDenied) this.renderDenied();
    else this.load();
  }

  // The services-closed state: one labeled status line, no stock. The Back
  // button and Escape act (handleKey).
  private renderDenied(): void {
    this.loading = false;
    this.listEl.innerHTML = '';
    const denied = document.createElement('div');
    denied.className = 'outfitter-denied';
    denied.textContent = this.accessDenied ?? '';
    this.listEl.appendChild(denied);
    this.detailEl.innerHTML = '';
    this.shipsEl.innerHTML = '';
  }

  // (Re)load the stock and the catalog from scratch.
  private load(): void {
    if (this.destroyed) return;
    this.loading = true;
    this.failure = null;
    this.stock = null;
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
        console.warn('outfitter stock failed to load', err);
        this.failure = `Could not load the outfitter stock — ${err instanceof Error ? err.message : 'try again'}`;
        this.loading = false;
        this.render();
      });
  }

  private flatList(): Outfit[] {
    if (!this.stock) return [];
    const outfits: Outfit[] = [];
    for (const [, list] of this.gridSections()) outfits.push(...list);
    return outfits;
  }

  private selectedOutfit(): Outfit | null {
    const list = this.flatList();
    if (list.length === 0) return null;
    if (this.selectedIndex >= list.length) this.selectedIndex = 0;
    return list[this.selectedIndex];
  }

  // The selected ship (the install/sell target), or null with no fleet.
  private selectedShip(): OwnedShip | null {
    const ships = this.player.ships;
    if (ships.length === 0) return null;
    if (this.selectedShipIndex >= ships.length) this.selectedShipIndex = 0;
    return ships[this.selectedShipIndex];
  }

  // The selected ship's installed outfits, resolved against the catalog
  // (entries with the same name merged — the reference's Ship::outfits).
  private installedOnSelectedShip(): InstalledOutfit[] {
    const ship = this.selectedShip();
    if (!ship || !this.catalog) return [];
    return resolveOwnedOutfits(ship.outfits, ship.model.name, this.catalog, (m) => console.warn(m));
  }

  // The current planet's storage entries, resolved against the catalog and
  // merged by name (the reference's Storage() hold listings,
  // OutfitterPanel.cpp:170-175, 258-259).
  private storedOutfits(): { outfit: Outfit; count: number }[] {
    if (!this.catalog) return [];
    const merged = new Map<string, { outfit: Outfit; count: number }>();
    for (const [name, entries] of this.player.storage().serialize()) {
      const outfit = this.catalog.get(name);
      if (!outfit) {
        console.warn(`outfitter: storage outfit "${name}" not in the catalog — skipped`);
        continue;
      }
      merged.set(name, { outfit, count: entries.reduce((sum, e) => sum + e.count, 0) });
    }
    return [...merged.values()];
  }

  // The refund one stored outfit sells for — the newest unit first (the
  // reference's Storage → Shop sale prices with the fleet record walking
  // newest-first, OutfitterPanel.cpp:946-953 + Depreciation.cpp:320-357; our
  // storage entries carry the days). Null when the storage holds none.
  private storageSellRefund(outfit: Outfit): number | null {
    const hold = this.player.storage();
    if (hold.get(outfit.name) <= 0) return null;
    const entries = hold.serialize().find(([name]) => name === outfit.name)?.[1] ?? [];
    const newest = entries.reduce((max, e) => Math.max(max, e.boughtDay), -Infinity);
    return sellValue(outfit.cost, newest, this.player.today());
  }

  // The button's one-unit refund for a fleet-cargo unit — the same newest-day
  // pricing as storageSellRefund (the reference's sale prices at
  // FleetDepreciation().Value, OutfitterPanel.cpp:955).
  private cargoSellRefund(outfit: Outfit): number | null {
    const hold = this.player.cargo;
    if (hold.get(outfit.name) <= 0) return null;
    const entries = hold.serialize().find(([name]) => name === outfit.name)?.[1] ?? [];
    const newest = entries.reduce((max, e) => Math.max(max, e.boughtDay), -Infinity);
    return sellValue(outfit.cost, newest, this.player.today());
  }

  // The outfit the detail pane shows: the installed-list selection when set,
  // else the storage-list selection, else the grid selection.
  private currentOutfit(): Outfit | null {
    if (this.selectedInstalledName) {
      const installed = this.installedOnSelectedShip();
      const found = installed.find(i => i.outfit.name === this.selectedInstalledName);
      if (found) return found.outfit;
      // The selection fell through (the ship changed or the outfit sold out).
      this.selectedInstalledName = null;
    }
    if (this.selectedStorageName) {
      const stored = this.storedOutfits().find(s => s.outfit.name === this.selectedStorageName);
      if (stored) return stored.outfit;
      // The selection fell through (the outfit was installed or sold).
      this.selectedStorageName = null;
    }
    return this.selectedOutfit();
  }

  private inStock(name: string): boolean {
    if (!this.stock) return false;
    for (const list of this.stock.values()) {
      if (list.some(o => o.name === name)) return true;
    }
    return false;
  }

  // The reference's LicenseCost for an outfit (ShopPanel.cpp:738-761): the
  // credits its licenses add to the price, or -1 when a required license
  // cannot be obtained here (the buy is refused). 0 when the outfit needs no
  // licenses. The availability test reads this screen's own stock — the
  // planet's outfitters, the same source the reference reads
  // (player.GetPlanet()->OutfitterStock()).
  private outfitLicenseCost(outfit: Outfit): number {
    if (outfit.licenses.length === 0 || !this.catalog) return 0;
    const planetStock = new Set<string>();
    for (const list of this.stock?.values() ?? []) {
      for (const o of list) planetStock.add(o.name);
    }
    return licenseCost(outfit.licenses, {
      hasLicense: (name) => this.player.hasLicense(name),
      catalog: this.catalog,
      planetStock,
    });
  }

  private render(): void {
    // The services-closed state renders once (renderDenied) and never loads.
    if (this.accessDenied) return;

    if (this.loading || !this.stock || !this.catalog) {
      this.listEl.innerHTML = '';
      const status = document.createElement('div');
      status.className = this.failure ? 'outfitter-error' : 'outfitter-loading';
      status.textContent = this.failure ?? 'Loading the outfitter…';
      this.listEl.appendChild(status);
      if (this.failure) {
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'outfitter-retry';
        retry.innerHTML = '<span class="menu-key">R</span> Retry';
        retry.addEventListener('mouseenter', () => this.audio.play('soft'));
        retry.addEventListener('click', () => { this.audio.play('normal'); this.load(); });
        this.listEl.appendChild(retry);
      }
      this.detailEl.innerHTML = '';
      this.shipsEl.innerHTML = '';
      return;
    }

    this.renderGrid();
    this.renderDetail();
    this.renderShipsColumn();
  }

  // The grid's categories: the planet's stock, then the buy-back stock the
  // planet does not carry — the reference's list shows those too (HasItem's
  // showForSale && Stock > 0, OutfitterPanel.cpp:163-164: an outfit you sold
  // here stays listed so you can buy it back).
  private gridSections(): [string, Outfit[]][] {
    const sections: [string, Outfit[]][] = [...this.stock!].map(([category, list]) => [category, [...list]]);
    if (!this.catalog) return sections;
    const inPlanetStock = new Set<string>();
    for (const list of this.stock!.values())
      for (const outfit of list) inPlanetStock.add(outfit.name);
    const extra = new Map<string, Outfit[]>();
    for (const name of this.player.stock.keys()) {
      if (inPlanetStock.has(name)) continue;
      const outfit = this.catalog.get(name);
      if (!outfit) continue;
      const category = outfit.category || 'Other';
      if (!extra.has(category)) extra.set(category, []);
      extra.get(category)!.push(outfit);
    }
    for (const [category, outfits] of extra) {
      const existing = sections.find(([c]) => c === category);
      if (existing) existing[1].push(...outfits);
      else sections.push([category, outfits]);
    }
    return sections;
  }

  // Left: the category-organized stock grid.
  private renderGrid(): void {
    this.listEl.innerHTML = '';
    const inPlanetStock = new Set<string>();
    for (const list of this.stock!.values())
      for (const outfit of list) inPlanetStock.add(outfit.name);
    const ship = this.selectedShip();
    for (const [category, outfits] of this.gridSections()) {
      const section = document.createElement('div');
      section.className = 'outfitter-section';
      const heading = document.createElement('div');
      heading.className = 'outfitter-section-header';
      heading.textContent = category;
      section.appendChild(heading);
      const grid = document.createElement('div');
      grid.className = 'outfitter-section-grid';
      for (const outfit of outfits) {
        const index = this.flatList().findIndex(o => o.name === outfit.name);
        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'outfitter-cell';
        if (index === this.selectedIndex && !this.selectedInstalledName && !this.selectedStorageName) cell.classList.add('is-selected');
        cell.addEventListener('mouseenter', () => { this.audio.play('soft'); });
        cell.addEventListener('click', () => {
          this.selectedIndex = index;
          this.selectedInstalledName = null;
          this.selectedStorageName = null;
          this.status = null;
          this.audio.play('soft');
          this.render();
          // On narrow screens the detail pane stacks below the (tall) outfit
          // list, so a tap would update it off-screen; bring it into view so
          // the selection is visible (mobile usability). Scroll the body
          // directly — scrollIntoView() walks every scrollable ancestor and
          // can drag the panel off the viewport on mobile.
          if (window.matchMedia('(max-width: 880px)').matches) {
            const body = this.detailEl.parentElement;
            if (body) {
              const delta = this.detailEl.getBoundingClientRect().top - body.getBoundingClientRect().top;
              body.scrollTo({ top: body.scrollTop + delta - 8, behavior: 'smooth' });
            }
          }
        });
        if (outfit.thumbnail) {
          const img = document.createElement('img');
          img.className = 'outfitter-cell-image';
          img.src = contentUrl(`images/${outfit.thumbnail}.png`);
          img.alt = '';
          img.addEventListener('error', () => { img.style.display = 'none'; });
          cell.appendChild(img);
        }
        const name = document.createElement('div');
        name.className = 'outfitter-cell-name';
        name.textContent = outfit.name;
        cell.appendChild(name);
        // The reference's tile labels (OutfitterPanel.cpp:255-280): the
        // installed / in-cargo / in-storage / in-stock counts on the tile.
        // The "in stock" count only when the planet does not stock the
        // outfit (the reference's unlimited stock shows no amount, :253-256);
        // the cargo count reads player.Cargo().Get (:258) — the reference
        // combines the parts into its message forms ("cargo+stored: …"), this
        // grid joins them in the reference's order.
        const parts: string[] = [];
        const installedCount = ship ? this.player.outfitCount(ship, outfit.name) : 0;
        if (installedCount > 0) parts.push(`installed: ${installedCount}`);
        const cargoCount = this.player.cargo.get(outfit.name);
        if (cargoCount > 0) parts.push(`in cargo: ${cargoCount}`);
        const storedCount = this.player.storage().get(outfit.name);
        if (storedCount > 0) parts.push(`in storage: ${storedCount}`);
        const stockCount = this.player.stockCount(outfit.name);
        if (!inPlanetStock.has(outfit.name) && stockCount > 0) parts.push(`in stock: ${stockCount}`);
        if (parts.length > 0) {
          const label = document.createElement('div');
          label.className = 'outfitter-cell-label';
          label.textContent = parts.join(', ');
          cell.appendChild(label);
        }
        grid.appendChild(cell);
      }
      section.appendChild(grid);
      this.listEl.appendChild(section);
    }
  }

  // Middle: the selected outfit's details + the buy/sell actions.
  private renderDetail(): void {
    this.detailEl.innerHTML = '';
    const outfit = this.currentOutfit();
    if (!outfit) return;

    const detail = document.createElement('div');
    detail.className = 'outfitter-detail-inner';
    const detailImg = document.createElement('img');
    detailImg.className = 'outfitter-detail-image';
    if (outfit.thumbnail) {
      detailImg.src = contentUrl(`images/${outfit.thumbnail}.png`);
      detailImg.alt = outfit.name;
      detailImg.addEventListener('error', () => { detailImg.style.display = 'none'; });
    }
    const detailName = document.createElement('h2');
    detailName.className = 'outfitter-detail-name';
    detailName.textContent = outfit.name;
    const detailCategory = document.createElement('div');
    detailCategory.className = 'outfitter-detail-category';
    detailCategory.textContent = outfit.category;
    const desc = document.createElement('div');
    desc.className = 'outfitter-detail-description';
    desc.textContent = outfit.description;

    const stats = document.createElement('div');
    stats.className = 'outfitter-detail-stats';
    const statRows = buildStatRows(outfit);
    for (const [label, value] of statRows) {
      const row = document.createElement('div');
      row.className = 'outfitter-detail-stat';
      const l = document.createElement('div');
      l.className = 'outfitter-detail-stat-label';
      l.textContent = label;
      const v = document.createElement('div');
      v.className = 'outfitter-detail-stat-value';
      v.textContent = value;
      row.append(l, v);
      stats.appendChild(row);
    }

    detail.append(detailImg, detailName, detailCategory, desc, stats);
    detail.append(this.buildActions(outfit));
    this.detailEl.appendChild(detail);
  }

  // The action area: the quantity stepper and the moves the reference's
  // buttons and keys drive — 'b' buy & install (Shop → Ship), 'u' uninstall
  // (Ship → Storage), 's' sell (Storage → Shop first, then Ship → Shop — the
  // reference's key order, OutfitterPanel::HandleShortcuts), 'i' install
  // (Storage → Ship).
  private buildActions(outfit: Outfit): HTMLElement {
    const area = document.createElement('div');
    area.className = 'outfitter-actions';

    if (this.status) area.appendChild(this.buildStatus(this.status));

    area.appendChild(this.buildQuantityStepper());

    const ship = this.selectedShip();
    const root = licenseRoot(outfit.name);
    const installedCount = ship ? this.player.outfitCount(ship, outfit.name) : 0;
    const cargoCount = this.player.cargo.get(outfit.name);
    const storedCount = this.player.storage().get(outfit.name);
    const inStock = this.inStock(outfit.name);
    const inBuyBackStock = this.player.stockCount(outfit.name) > 0;

    // --- buy (the reference's 'b': Shop → Ship) ---
    // Buyable from the planet's stock or from the buy-back stock
    // (CanMoveOutfit's Shop source: outfitter.Has || Stock > 0,
    // OutfitterPanel.cpp:490). The price is the reference's
    // StockDepreciation().Value (:513): a buy-back unit prices at the day it
    // was sold here, general stock at full price.
    if (inStock || inBuyBackStock) {
      const price = root !== null ? outfit.cost : this.player.stockPrice(outfit);
      const buy = document.createElement('button');
      buy.type = 'button';
      buy.className = 'outfitter-buy';
      let disabled = false;
      let reason: string | null = null;

      if (root !== null) {
        // The reference's license special case: a license is never installed
        // on a ship; buying records the "license: <root>" condition.
        buy.innerHTML = `<span class="menu-key">B</span> Buy license — ${outfit.cost.toLocaleString('en-US')} credits`;
        if (this.player.conditions.has(`license: ${root}`)) {
          disabled = true;
          reason = 'You already have one of these licenses, so there is no reason to buy another.';
        }
      } else if (!ship) {
        buy.innerHTML = `<span class="menu-key">B</span> Buy &amp; install — ${price.toLocaleString('en-US')} credits`;
        disabled = true;
        reason = 'No ship selected.';
      } else {
        buy.innerHTML = `<span class="menu-key">B</span> Buy &amp; install — ${price.toLocaleString('en-US')} credits`;
        // The reference's check order (CanMoveOutfit Shop → Ship,
        // OutfitterPanel.cpp:512-531): the outfit's own price, then the
        // license cost, then license availability, then the install check.
        const credits = this.player.account.credits;
        const licCost = this.outfitLicenseCost(outfit);
        if (price > credits) {
          disabled = true;
          reason = `You don't have enough money to buy this outfit. You need a further ${creditString(price - credits)}.`;
        } else if (licCost >= 0 && price + licCost > credits) {
          disabled = true;
          reason = outfitLicenseMoneyMessage(price, licCost, credits);
        } else if (licCost < 0) {
          disabled = true;
          reason = OUTFIT_LICENSE_REFUSAL;
        } else {
          const check = checkCanBuyAndInstall(ship.model, this.installedOnSelectedShip(), outfit, price, credits);
          disabled = !check.ok;
          reason = check.ok ? null : check.errors.join('\n');
        }
      }

      buy.disabled = disabled;
      buy.classList.toggle('is-disabled', disabled);
      buy.addEventListener('mouseenter', () => this.audio.play('soft'));
      buy.addEventListener('click', () => this.doBuy(outfit));
      area.appendChild(buy);
      if (reason) area.appendChild(this.buildStatus(reason));
    } else if (root === null && (installedCount > 0 || storedCount > 0)) {
      // The reference's "shown because you already have one" case
      // (CanMoveOutfit's Shop source, OutfitterPanel.cpp:490-495): the outfit
      // is listed (installed / stored / buy-back) but the planet does not
      // sell it and the buy-back stock is empty.
      const buy = document.createElement('button');
      buy.type = 'button';
      buy.className = 'outfitter-buy';
      buy.innerHTML = `<span class="menu-key">B</span> Buy &amp; install — ${outfit.cost.toLocaleString('en-US')} credits`;
      buy.disabled = true;
      buy.classList.add('is-disabled');
      area.appendChild(buy);
      area.appendChild(this.buildStatus(`You cannot buy this outfit here. It is only being shown in the list because you already have one, but this ${planetNoun(this.planet)} does not sell them.`));
    }

    // --- the counts the reference labels (ShopPanel.cpp:240, tile labels) ---
    if (ship && installedCount > 0) {
      const installedLabel = document.createElement('div');
      installedLabel.className = 'outfitter-installed-label';
      installedLabel.textContent = `installed: ${installedCount}`;
      area.appendChild(installedLabel);
    }
    // The cargo count rides the same labels (the reference's tile message
    // reads player.Cargo().Get, OutfitterPanel.cpp:258 — "in cargo: N").
    if (cargoCount > 0) {
      const cargoLabel = document.createElement('div');
      cargoLabel.className = 'outfitter-installed-label';
      cargoLabel.textContent = `in cargo: ${cargoCount}`;
      area.appendChild(cargoLabel);
    }
    if (storedCount > 0) {
      const storedLabel = document.createElement('div');
      storedLabel.className = 'outfitter-installed-label';
      storedLabel.textContent = `in storage: ${storedCount}`;
      area.appendChild(storedLabel);
    }

    // --- sell (the reference's 's': Cargo → Shop first, then Storage, then
    // Ship — HandleShortcuts :1449-1456) ---
    if (root !== null && (cargoCount > 0 || installedCount > 0 || storedCount > 0)) {
      // The reference: "You cannot sell licenses. Once you obtain one, it is
      // yours permanently." (licenses are never installed or stored here, but
      // a save could carry one.)
      const sell = document.createElement('button');
      sell.type = 'button';
      sell.className = 'outfitter-sell';
      sell.innerHTML = '<span class="menu-key">S</span> Sell one';
      sell.disabled = true;
      sell.classList.add('is-disabled');
      area.appendChild(sell);
      area.appendChild(this.buildStatus('You cannot sell licenses. Once you obtain one, it is yours permanently.'));
    } else if (cargoCount > 0) {
      // The cargo-first sale (MoveOutfit(Cargo → Shop),
      // OutfitterPanel.cpp:951-958): no bound checks — the hold carries no
      // attributes.
      const refund = this.cargoSellRefund(outfit);
      const sell = document.createElement('button');
      sell.type = 'button';
      sell.className = 'outfitter-sell';
      sell.innerHTML = `<span class="menu-key">S</span> Sell — ${refund !== null ? refund.toLocaleString('en-US') : '0'} credits`;
      sell.addEventListener('mouseenter', () => this.audio.play('soft'));
      sell.addEventListener('click', () => this.doSell(outfit));
      area.appendChild(sell);
    } else if (storedCount > 0) {
      // The storage-first sale (OutfitterPanel.cpp:946-953): no bound checks —
      // the hold carries no attributes.
      const refund = this.storageSellRefund(outfit);
      const sell = document.createElement('button');
      sell.type = 'button';
      sell.className = 'outfitter-sell';
      sell.innerHTML = `<span class="menu-key">S</span> Sell — ${refund !== null ? refund.toLocaleString('en-US') : '0'} credits`;
      sell.addEventListener('mouseenter', () => this.audio.play('soft'));
      sell.addEventListener('click', () => this.doSell(outfit));
      area.appendChild(sell);
    } else if (ship && installedCount > 0) {
      const refund = this.player.outfitSellValue(ship, outfit);
      const sell = document.createElement('button');
      sell.type = 'button';
      sell.className = 'outfitter-sell';
      sell.innerHTML = `<span class="menu-key">S</span> Sell one — ${refund !== null ? refund.toLocaleString('en-US') : '0'} credits`;
      const check = checkCanSell(ship.model, this.installedOnSelectedShip(), outfit);
      sell.disabled = !check.ok;
      sell.classList.toggle('is-disabled', !check.ok);
      sell.addEventListener('mouseenter', () => this.audio.play('soft'));
      sell.addEventListener('click', () => this.doSell(outfit));
      area.appendChild(sell);
      if (!check.ok) area.appendChild(this.buildStatus(check.errors.join('\n')));
    }

    // --- uninstall (the reference's 'u': Ship → Cargo) ---
    // The fleet hold takes the unit while it has room for its mass, the
    // reference overflowing into planetary storage when it does not
    // (OutfitterPanel.cpp:864-875) — the destination decision rides inside
    // PlayerInfo.uninstallOutfit, including the largest-hold gate
    // (:680-700). The bound check is the ship-removal check with the verb
    // swapped (CanMoveOutfit's Ship source: ShipCanRemove, :415-475).
    if (ship && installedCount > 0 && root === null) {
      const check = checkCanSell(ship.model, this.installedOnSelectedShip(), outfit, 'uninstall');
      const uninstall = document.createElement('button');
      uninstall.type = 'button';
      uninstall.className = 'outfitter-sell';
      uninstall.innerHTML = '<span class="menu-key">U</span> Uninstall';
      uninstall.disabled = !check.ok;
      uninstall.classList.toggle('is-disabled', !check.ok);
      uninstall.addEventListener('mouseenter', () => this.audio.play('soft'));
      uninstall.addEventListener('click', () => this.doUninstall(outfit));
      area.appendChild(uninstall);
      if (!check.ok) area.appendChild(this.buildStatus(check.errors.join('\n')));
    }

    // --- install (the reference's 'i': Cargo → Ship first, then Storage —
    // HandleShortcuts :1473-1478) ---
    // No money moves (the reference's money check lives in the Shop source
    // case, :511-530); the destination check is the ship install check.
    if ((cargoCount > 0 || storedCount > 0) && root === null) {
      const install = document.createElement('button');
      install.type = 'button';
      install.className = 'outfitter-buy';
      install.innerHTML = '<span class="menu-key">I</span> Install';
      let disabled = false;
      let reason: string | null = null;
      if (!ship) {
        disabled = true;
        reason = 'No ship selected.';
      } else {
        const check = checkCanInstall(ship.model, this.installedOnSelectedShip(), outfit, this.player.account.credits);
        disabled = !check.ok;
        reason = check.ok ? null : check.errors.join('\n');
      }
      install.disabled = disabled;
      install.classList.toggle('is-disabled', disabled);
      install.addEventListener('mouseenter', () => this.audio.play('soft'));
      install.addEventListener('click', () => this.doInstall(outfit));
      area.appendChild(install);
      if (reason) area.appendChild(this.buildStatus(reason));
    }

    return area;
  }

  // The quantity stepper — the reference's selectedQuantity dropdown
  // (ShopPanel.cpp:103-120): options 1/10/100/1000. Every move applies up to
  // the quantity, the reference's howManyPer loops (OutfitterPanel.cpp:730-980).
  private buildQuantityStepper(): HTMLElement {
    const row = document.createElement('div');
    row.className = 'outfitter-quantity';
    const label = document.createElement('span');
    label.className = 'outfitter-quantity-label';
    label.textContent = 'Quantity';
    row.appendChild(label);
    for (const option of [1, 10, 100, 1000]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'outfitter-quantity-option';
      if (option === this.quantity) button.classList.add('is-selected');
      button.textContent = String(option);
      button.addEventListener('mouseenter', () => this.audio.play('soft'));
      button.addEventListener('click', () => {
        this.quantity = option;
        this.status = null;
        this.audio.play('soft');
        this.render();
      });
      row.appendChild(button);
    }
    return row;
  }

  private buildStatus(text: string): HTMLElement {
    const el = document.createElement('div');
    el.className = 'outfitter-status';
    el.textContent = text;
    return el;
  }

  // Right column: your ships (selectable — the install/sell target), the
  // selected ship's installed outfits, and the credits.
  private renderShipsColumn(): void {
    this.shipsEl.innerHTML = '';
    const fleet = document.createElement('div');
    fleet.className = 'outfitter-fleet';
    const fleetHeader = document.createElement('div');
    fleetHeader.className = 'outfitter-fleet-header';
    fleetHeader.textContent = 'Your ships';
    fleet.appendChild(fleetHeader);
    if (this.player.ships.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'outfitter-fleet-empty';
      empty.textContent = 'No ships yet — buy one from the shipyard.';
      fleet.appendChild(empty);
    }
    this.player.ships.forEach((ship, i) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'outfitter-ship-row outfitter-ship-row--select';
      if (i === this.selectedShipIndex) row.classList.add('is-selected');
      row.addEventListener('mouseenter', () => this.audio.play('soft'));
      row.addEventListener('click', () => {
        this.selectedShipIndex = i;
        this.selectedInstalledName = null;
        this.status = null;
        this.audio.play('soft');
        this.render();
      });
      const img = document.createElement('img');
      img.className = 'outfitter-ship-image';
      if (ship.model.thumbnail) img.src = contentUrl(`images/${ship.model.thumbnail}.png`);
      img.alt = '';
      img.addEventListener('error', () => { img.style.display = 'none'; });
      const label = document.createElement('div');
      label.className = 'outfitter-ship-label';
      const name = document.createElement('div');
      name.className = 'outfitter-ship-name';
      name.textContent = i === 0 ? `${ship.givenName} (flagship)` : ship.givenName;
      const model = document.createElement('div');
      model.className = 'outfitter-ship-model';
      model.textContent = `${ship.model.name} — ${ship.model.category}`;
      label.append(name, model);
      row.append(img, label);
      fleet.appendChild(row);
    });

    // The selected ship's installed outfits — clicking one selects it in the
    // detail pane (the reference's "Show outfits installed" list): outfits
    // the shop does not stock can still be sold from here.
    const ship = this.selectedShip();
    if (ship) {
      const installedHeader = document.createElement('div');
      installedHeader.className = 'outfitter-fleet-header outfitter-installed-header';
      installedHeader.textContent = `Installed — ${ship.givenName}`;
      fleet.appendChild(installedHeader);

      const installed = this.installedOnSelectedShip();
      if (installed.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'outfitter-fleet-empty';
        empty.textContent = 'No outfits installed.';
        fleet.appendChild(empty);
      }
      for (const { outfit, count } of installed) {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'outfitter-installed-row';
        if (outfit.name === this.selectedInstalledName) row.classList.add('is-selected');
        row.addEventListener('mouseenter', () => this.audio.play('soft'));
        row.addEventListener('click', () => {
          this.selectedInstalledName = outfit.name;
          this.selectedStorageName = null;
          this.status = null;
          this.audio.play('soft');
          this.render();
        });
        const name = document.createElement('div');
        name.className = 'outfitter-installed-name';
        name.textContent = count > 1 ? `${outfit.name} ×${count}` : outfit.name;
        const price = document.createElement('div');
        price.className = 'outfitter-installed-price';
        const refund = this.player.outfitSellValue(ship, outfit);
        price.textContent = refund !== null ? `sells for ${refund.toLocaleString('en-US')}` : '';
        row.append(name, price);
        fleet.appendChild(row);
      }
    }

    // The current planet's storage — clicking one selects it in the detail
    // pane (the reference's "in storage" listings, OutfitterPanel.cpp:170-
    // 175): the install/sell source for outfits stored on this planet.
    const storedHeader = document.createElement('div');
    storedHeader.className = 'outfitter-fleet-header outfitter-installed-header';
    storedHeader.textContent = `Storage — ${this.planet.name}`;
    fleet.appendChild(storedHeader);

    const stored = this.storedOutfits();
    if (stored.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'outfitter-fleet-empty';
      empty.textContent = 'Nothing in storage.';
      fleet.appendChild(empty);
    }
    for (const { outfit, count } of stored) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'outfitter-installed-row';
      if (outfit.name === this.selectedStorageName) row.classList.add('is-selected');
      row.addEventListener('mouseenter', () => this.audio.play('soft'));
      row.addEventListener('click', () => {
        this.selectedStorageName = outfit.name;
        this.selectedInstalledName = null;
        this.status = null;
        this.audio.play('soft');
        this.render();
      });
      const name = document.createElement('div');
      name.className = 'outfitter-installed-name';
      name.textContent = count > 1 ? `${outfit.name} ×${count}` : outfit.name;
      const price = document.createElement('div');
      price.className = 'outfitter-installed-price';
      const refund = this.storageSellRefund(outfit);
      price.textContent = refund !== null ? `sells for ${refund.toLocaleString('en-US')}` : '';
      row.append(name, price);
      fleet.appendChild(row);
    }

    const credits = document.createElement('div');
    credits.className = 'outfitter-credits';
    credits.textContent = `You have: ${this.player.account.credits.toLocaleString('en-US')} credits`;
    fleet.appendChild(credits);
    this.shipsEl.appendChild(fleet);
  }

  // --- transactions ----------------------------------------------------------

  // Buy & install (or buy a license) — the reference's 'b'. The buy applies
  // up to the quantity (the reference's Shop → Ship loop, OutfitterPanel.cpp:
  // 766-790): each unit re-checks stock availability, affordability and the
  // install check (the reference's GetShipsToOutfit(true) — ShipCanAdd on the
  // updated attributes), and the loop stops at the first unit that fails.
  private doBuy(outfit: Outfit): void {
    if (this.destroyed || !this.catalog) return;
    const ship = this.selectedShip();
    const root = licenseRoot(outfit.name);

    if (root !== null) {
      if (this.player.conditions.has(`license: ${root}`)) {
        this.status = 'You already have one of these licenses, so there is no reason to buy another.';
        this.audio.play('failure');
        this.render();
        return;
      }
      if (!this.player.buyLicense(outfit)) {
        this.status = `You don't have enough money to buy this outfit. You need a further ${creditString(outfit.cost - this.player.account.credits)}.`;
        this.audio.play('failure');
        this.render();
        return;
      }
      this.audio.play('target');
      this.status = null;
      this.onPurchase?.();
      this.render();
      return;
    }

    if (!ship) {
      this.status = 'No ship selected.';
      this.audio.play('failure');
      this.render();
      return;
    }
    if (!(this.inStock(outfit.name) || this.player.stockCount(outfit.name) > 0)) {
      // The reference's refusal (CanMoveOutfit's Shop source,
      // OutfitterPanel.cpp:490-495).
      this.status = `You cannot buy this outfit here. It is only being shown in the list because you already have one, but this ${planetNoun(this.planet)} does not sell them.`;
      this.audio.play('failure');
      this.render();
      return;
    }
    // The reference's check order (CanMoveOutfit Shop → Ship,
    // OutfitterPanel.cpp:512-531): the outfit's own price (the buy-back
    // stock prices at the day it was sold here — StockDepreciation().Value,
    // :513), then the license cost, then license availability — then the
    // install check.
    const price = this.player.stockPrice(outfit);
    const credits = this.player.account.credits;
    const licCost = this.outfitLicenseCost(outfit);
    if (price > credits) {
      this.status = `You don't have enough money to buy this outfit. You need a further ${creditString(price - credits)}.`;
      this.audio.play('failure');
      this.render();
      return;
    }
    if (licCost >= 0 && price + licCost > credits) {
      this.status = outfitLicenseMoneyMessage(price, licCost, credits);
      this.audio.play('failure');
      this.render();
      return;
    }
    if (licCost < 0) {
      this.status = OUTFIT_LICENSE_REFUSAL;
      this.audio.play('failure');
      this.render();
      return;
    }
    const check = checkCanBuyAndInstall(ship.model, this.installedOnSelectedShip(), outfit, price, credits);
    if (!check.ok) {
      this.status = check.errors.join('\n');
      this.audio.play('failure');
      this.render();
      return;
    }
    // The reference's license step (DoMoveOutfit, OutfitterPanel.cpp:737-743):
    // the licenses are paid and recorded before the outfit itself — once, not
    // per unit.
    if (licCost > 0 && !this.player.buyLicenses(outfit.licenses, licCost)) {
      this.status = outfitLicenseMoneyMessage(price, licCost, this.player.account.credits);
      this.audio.play('failure');
      this.render();
      return;
    }
    // The quantity loop: the reference re-prices each unit
    // (StockDepreciation().Value, :786) and stops when the stock or the
    // money runs out (:771-776).
    let bought = 0;
    for (let i = this.quantity; i > 0; --i) {
      if (!(this.inStock(outfit.name) || this.player.stockCount(outfit.name) > 0)) break;
      const unitPrice = this.player.stockPrice(outfit);
      if (unitPrice > this.player.account.credits) break;
      const unitCheck = checkCanBuyAndInstall(ship.model, this.installedOnSelectedShip(), outfit, unitPrice, this.player.account.credits);
      if (!unitCheck.ok) break;
      if (!this.player.buyOutfit(ship, outfit)) break;
      ++bought;
    }
    if (bought === 0) {
      // Unreachable after the checks above (the state cannot change between
      // them in one tick); the reference's money message stands in.
      this.status = `You don't have enough money to buy this outfit. You need a further ${creditString(this.player.stockPrice(outfit) - this.player.account.credits)}.`;
      this.audio.play('failure');
      this.render();
      return;
    }
    // The reference's purchase is silent and the panel stays open.
    this.audio.play('target');
    this.status = null;
    this.onPurchase?.();
    this.render();
  }

  // Sell — the reference's 's' key order (OutfitterPanel::HandleShortcuts,
  // :1449-1456): cargo, then storage, then the ships. The cargo sale applies
  // up to the quantity (the reference's Cargo → Shop move,
  // OutfitterPanel.cpp:951-958); the ship sale likewise (the reference's
  // Ship → Shop loop, :856-862), re-checking the removal bounds each unit
  // (GetShipsToOutfit() — ShipCanRemove).
  private doSell(outfit: Outfit): void {
    if (this.destroyed || !this.catalog) return;
    if (licenseRoot(outfit.name) !== null) {
      this.status = 'You cannot sell licenses. Once you obtain one, it is yours permanently.';
      this.audio.play('failure');
      this.render();
      return;
    }
    // The cargo-first sale (HandleShortcuts' 's': MoveOutfit(Cargo → Shop)
    // first — the Cargo source refusal at :537-543 falls through to storage
    // and then the ships, so a hold with none of the outfit moves on).
    if (this.player.cargo.get(outfit.name) > 0) {
      const refund = this.player.sellFromCargo(outfit, this.quantity);
      if (refund === null) {
        this.status = `You don't have any ${outfit.name}s in cargo to sell.`;
        this.audio.play('failure');
        this.render();
        return;
      }
      // The sale is silent and the panel stays open (the reference's flow).
      this.audio.play('target');
      this.status = null;
      this.onPurchase?.();
      this.render();
      return;
    }
    // The storage sale (OutfitterPanel.cpp:951-958, the Storage source): no
    // bound checks — the hold carries no attributes.
    if (this.player.storage().get(outfit.name) > 0) {
      const refund = this.player.sellFromStorage(outfit, this.quantity);
      if (refund === null) {
        this.status = `You don't have any ${outfit.name}s in storage to sell.`;
        this.audio.play('failure');
        this.render();
        return;
      }
      // The sale is silent and the panel stays open (the reference's flow).
      this.audio.play('target');
      this.status = null;
      if (this.selectedStorageName === outfit.name && this.player.storage().get(outfit.name) === 0)
        this.selectedStorageName = null;
      this.onPurchase?.();
      this.render();
      return;
    }
    const ship = this.selectedShip();
    if (!ship) {
      this.status = 'No ship selected.';
      this.audio.play('failure');
      this.render();
      return;
    }
    let sold = 0;
    for (let i = this.quantity; i > 0; --i) {
      const check = checkCanSell(ship.model, this.installedOnSelectedShip(), outfit);
      if (!check.ok) {
        // The first unit's failure is the sale's refusal (the button is
        // gated by the same check); later units stop the loop silently — the
        // reference's shipsToOutfit-empty break (OutfitterPanel.cpp:841-845).
        if (sold === 0) {
          this.status = check.errors.join('\n');
          this.audio.play('failure');
          this.render();
          return;
        }
        break;
      }
      const refund = this.player.sellOutfit(ship, outfit);
      if (refund === null) {
        if (sold === 0) {
          this.status = `You don't have any ${outfit.name}s to sell.`;
          this.audio.play('failure');
          this.render();
          return;
        }
        break;
      }
      ++sold;
    }
    if (sold === 0) return;
    this.audio.play('target');
    this.status = null;
    if (this.selectedInstalledName === outfit.name && this.player.outfitCount(ship, outfit.name) === 0)
      this.selectedInstalledName = null;
    this.onPurchase?.();
    this.render();
  }

  // Uninstall — the reference's 'u' (HandleShortcuts, :1480-1488):
  // MoveOutfit(Ship → Cargo) — the fleet hold takes the units while it has
  // room for their mass, overrunning into planetary storage when it does not
  // (OutfitterPanel.cpp:864-875), and an outfit heavier than every hold goes
  // straight to storage (the Cargo placement gate, :680-700 — the destination
  // decision rides inside PlayerInfo.uninstallOutfit). Up to the quantity,
  // re-checking the removal bounds each unit.
  private doUninstall(outfit: Outfit): void {
    if (this.destroyed || !this.catalog) return;
    const ship = this.selectedShip();
    if (!ship) {
      this.status = 'No ship selected.';
      this.audio.play('failure');
      this.render();
      return;
    }
    let moved = 0;
    for (let i = this.quantity; i > 0; --i) {
      const check = checkCanSell(ship.model, this.installedOnSelectedShip(), outfit, 'uninstall');
      if (!check.ok) {
        if (moved === 0) {
          this.status = check.errors.join('\n');
          this.audio.play('failure');
          this.render();
          return;
        }
        break;
      }
      if (!this.player.uninstallOutfit(ship, outfit)) break;
      ++moved;
    }
    if (moved === 0) return;
    // The uninstall is silent and the panel stays open (the reference's flow).
    this.audio.play('target');
    this.status = null;
    if (this.selectedInstalledName === outfit.name && this.player.outfitCount(ship, outfit.name) === 0)
      this.selectedInstalledName = null;
    this.onPurchase?.();
    this.render();
  }

  // Install — the reference's 'i' (HandleShortcuts, :1473-1478):
  // MoveOutfit(Cargo → Ship) first; when cargo holds none of the outfit (the
  // Cargo source gate's canSource, :537-543) the Storage move runs instead
  // (:1476-1477 — the reference's `!result.canSource` test). Up to the
  // quantity, re-checking the install check each unit (GetShipsToOutfit(true),
  // OutfitterPanel.cpp:960-981); a cargo source that runs out mid-quantity
  // stops the move (the reference's `hold.Get` loop bound, :961 — the
  // storage move only runs when cargo could not source at all).
  private doInstall(outfit: Outfit): void {
    if (this.destroyed || !this.catalog) return;
    const ship = this.selectedShip();
    if (!ship) {
      this.status = 'No ship selected.';
      this.audio.play('failure');
      this.render();
      return;
    }
    const fromCargo = this.player.cargo.get(outfit.name) > 0;
    if (!fromCargo && this.player.storage().get(outfit.name) <= 0) {
      // The reference's Storage-source refusal (CanMoveOutfit,
      // OutfitterPanel.cpp:545-553) — the last move the shortcut tries.
      this.status = `You don't have any ${outfit.name}s in storage to install.`;
      this.audio.play('failure');
      this.render();
      return;
    }
    let installed = 0;
    for (let i = this.quantity; i > 0; --i) {
      const check = checkCanInstall(ship.model, this.installedOnSelectedShip(), outfit, this.player.account.credits);
      if (!check.ok) {
        if (installed === 0) {
          this.status = check.errors.join('\n');
          this.audio.play('failure');
          this.render();
          return;
        }
        break;
      }
      const moved = fromCargo
        ? this.player.installFromCargo(ship, outfit)
        : this.player.installFromStorage(ship, outfit);
      if (!moved) break;
      ++installed;
    }
    if (installed === 0) return;
    this.audio.play('target');
    this.status = null;
    if (!fromCargo && this.selectedStorageName === outfit.name && this.player.storage().get(outfit.name) === 0)
      this.selectedStorageName = null;
    this.onPurchase?.();
    this.render();
  }

  // --- keyboard + lifecycle ──────────────────────────────────────────────

  handleKey(event: KeyboardEvent): boolean {
    if (this.accessDenied) {
      // The services-closed state acts on the back key only.
      if (event.key === 'Escape') {
        this.audio.play('normal');
        this.onBack();
        return true;
      }
      return false;
    }
    if (event.key === 'Escape') {
      this.audio.play('normal');
      this.onBack();
      return true;
    }
    if (this.failure && (event.key === 'r' || event.key === 'R')) {
      this.audio.play('normal');
      this.load();
      return true;
    }
    if (this.stock && !this.failure && this.catalog) {
      const canonical = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      // The reference's outfitter keys (OutfitterPanel::HandleShortcuts):
      // 'b' buys and installs, 'u' uninstalls (fleet cargo, overflowing into
      // storage), 's' sells (cargo, then storage, then the ships), 'i'
      // installs (cargo, then storage). The reference's 'c' (load into
      // cargo) and 'r' (store) moves stay unimplemented — this build's cargo
      // half covers the uninstall/install/sell paths; 'r' stays the failure
      // state's Retry key.
      if (canonical === 'b') {
        const outfit = this.currentOutfit();
        if (outfit) this.doBuy(outfit);
        return true;
      }
      if (canonical === 'u') {
        const outfit = this.currentOutfit();
        if (outfit) this.doUninstall(outfit);
        return true;
      }
      if (canonical === 's') {
        const outfit = this.currentOutfit();
        if (outfit) this.doSell(outfit);
        return true;
      }
      if (canonical === 'i') {
        const outfit = this.currentOutfit();
        if (outfit) this.doInstall(outfit);
        return true;
      }
      const flat = this.flatList();
      if (flat.length === 0) return false;
      if (event.key === 'ArrowDown' || event.key === 'ArrowRight' || event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
        event.preventDefault();
        const delta = (event.key === 'ArrowDown' || event.key === 'ArrowRight') ? 1 : -1;
        this.selectedIndex = (this.selectedIndex + delta + flat.length) % flat.length;
        this.selectedInstalledName = null;
        this.selectedStorageName = null;
        this.audio.play('soft');
        this.render();
        return true;
      }
      if (event.key === 'Enter' || event.key === ' ') {
        // Enter buys and installs (this UI's primary action, like the
        // shipyard's). The key is prevented so a focused button does not also
        // fire its click — the same one-shot pattern the shipyard's name
        // panel uses.
        event.preventDefault();
        const outfit = this.currentOutfit();
        if (outfit) this.doBuy(outfit);
        return true;
      }
    }
    return false;
  }

  mount(): void {
    requestAnimationFrame(() => this.element.classList.add('is-visible'));
  }

  unmount(): void {
    this.destroyed = true;
    this.element.classList.remove('is-visible');
  }
}

// The planet's noun descriptor (the reference's Planet::Noun, Planet.cpp:517-
// 526): "moon"/"station" when the planet carries the attribute, "planet"
// otherwise (wormholes are not modeled here). The reference's "you already
// have one" refusal message uses it (OutfitterPanel.cpp:493-495).
function planetNoun(planet: Planet): string {
  for (const attribute of planet.attributes)
    if (attribute === 'moon' || attribute === 'station') return attribute;
  return 'planet';
}

// Friendly stat rows for the selected outfit — only the attributes the file
// actually defines.
function buildStatRows(outfit: Outfit): [string, string][] {
  const rows: [string, string][] = [['cost', `${outfit.cost.toLocaleString('en-US')} credits`]];
  const attrLabels: Record<string, string> = {
    'mass': 'mass',
    'outfit space': 'outfit space',
    'weapon capacity': 'weapon capacity',
    'engine capacity': 'engine capacity',
    'cargo space': 'cargo space',
    'fuel capacity': 'fuel capacity',
    'gun ports': 'gun ports',
    'turret mounts': 'turret mounts',
    'cooling': 'cooling',
    'heat dissipation': 'heat dissipation',
    'shield generation': 'shield generation',
    'shield energy': 'shield energy',
    'energy': 'energy',
    'heat': 'heat',
    'escape velocity': 'escape velocity',
    'thrust': 'thrust',
  };
  for (const [key, value] of Object.entries(outfit.attributes)) {
    rows.push([attrLabels[key] ?? key, String(value)]);
  }
  const weaponLabels: Record<string, string> = {
    'velocity': 'velocity',
    'inaccuracy': 'inaccuracy',
    'range': 'range',
    'reload': 'reload',
    'shield damage': 'shield damage / shot',
    'hull damage': 'hull damage / shot',
    'firing energy': 'firing energy / shot',
    'firing heat': 'firing heat / shot',
    'ammo': 'ammunition',
  };
  for (const [key, value] of Object.entries(outfit.weapon)) {
    rows.push([weaponLabels[key] ?? `weapon: ${key}`, String(value)]);
  }
  // Deduplicate labels (a weapon key colliding with an attribute key).
  const seen = new Set<string>();
  return rows.filter(([label]) => {
    if (seen.has(label)) return false;
    seen.add(label);
    return true;
  });
}