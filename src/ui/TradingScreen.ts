// The trading screen — this model's TradingPanel (endless-sky/source/
// TradingPanel.cpp). The commodity table (the reference's Draw, :146-213):
// one row per ranged commodity (GameData::Commodities() — the 10 the trade
// node defines with a price range, data/commodities.txt), each showing the
// system's live price (:153 system.Trade), the price-level bar's word
// (TRADE_LEVEL, :46-52 + :170-177), the profit over the cost basis when the
// hold carries the commodity (:163-168) and the tons in hold (:190-194); a
// system that does not trade the commodity shows "----" / "(not for sale)"
// (:183-187). The header carries the free cargo space (:123) and the
// modifier's multiplier (:120-121).
//
// The flows mirror TradingPanel::Buy (:311-340) and the key handlers
// (:217-276):
//   - buy/sell the selected row (the click columns, :290-303; '='/'+'/Enter/
//     Space buy 1, '-'/'Backspace'/'Delete' sell 1, :228-232), each amount
//     scaled by Panel::Modifier (Panel.cpp:282-294 — shift ×5, ctrl/gui ×20,
//     alt ×500);
//   - 'u' buys the maximum (Buy(1000000000), :233-234 — the clamp is the
//     free space and the credits);
//   - 'e' sells every commodity the system trades that the hold carries
//     (:235-250);
//   - 'n' sells the hold's minable outfits and 'f' sells the rest
//     (SellOutfitsOrMinables, :344-358 — the depreciated value, the buy-back
//     stock, the account), each behind the reference's confirm dialog (the
//     "Confirm selling minables/outfits" preferences default true,
//     Preferences.cpp:245-246; the confirm here is the screen's own overlay
//     with the reference's OutfitSalesMessage text, :360-408);
//   - 'r' stores the hold's non-minable outfits in the planet's storage
//     (StoreOutfitsFromCargo, :421-433 — minables stay for the sell path).
// The button visibility conditions are the reference's (:197-208): sell
// minables when the hold carries minables, sell/store outfits when it carries
// outfits AND the planet has an outfitter.
//
// Reductions (documented): the reference's per-row buy/sell COLUMNS are
// click zones (:290-303); this screen carries explicit per-row Buy/Sell
// buttons. The confirm overlay stands in for the pushed DialogPanel. The
// sell message's CargoString/SimplePluralization forms are carried as plain
// text (src/util/Format). The traffic side of harvesting (AI::DoHarvesting)
// has no counterpart — see src/game/Harvest.ts's header.

import { createScreen, type Panel } from './Panel';
import type { Audio } from '../audio/Audio';
import type { PlayerInfo } from '../game/PlayerInfo';
import type { Economy } from '../game/Economy';
import type { Commodity } from '../data/CommoditiesData';
import type { HarvestOutfit } from '../data/MinablesData';
import { CreditString, MassString } from '../util/Format';
import { sellValue } from '../game/Depreciation';

export interface TradingScreenOptions {
  audio: Audio;
  player: PlayerInfo;
  // The system the player trades in (the reference's TradingPanel holds the
  // player's current system, TradingPanel.cpp:59-60).
  systemName: string;
  economy: Economy;
  // The ranged commodity registry, in file order (the reference's row order).
  commodities: Commodity[];
  // Whether the landing planet has an outfitter — the sell/store-outfits
  // gate (TradingPanel.cpp:197-199).
  planetHasOutfitter: boolean;
  // The harvest outfits the hold's entries resolve against (the "minable"
  // attribute splits the sell paths, TradingPanel.cpp:347).
  harvestOutfits: Map<string, HarvestOutfit>;
  onBack: () => void;
}

// The reference's TRADE_LEVEL words (TradingPanel.cpp:46-52).
const TRADE_LEVEL = ['(very low)', '(low)', '(medium)', '(high)', '(very high)'];

// Panel::Modifier (Panel.cpp:282-294): alt ×500, ctrl/gui ×20, shift ×5.
function modifierOf(event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean }): number {
  let modifier = 1;
  if (event.altKey) modifier *= 500;
  if (event.ctrlKey || event.metaKey) modifier *= 20;
  if (event.shiftKey) modifier *= 5;
  return modifier;
}

export class TradingScreen implements Panel {
  readonly element: HTMLElement;
  private audio: Audio;
  private player: PlayerInfo;
  private systemName: string;
  private economy: Economy;
  private commodities: Commodity[];
  private planetHasOutfitter: boolean;
  private harvestOutfits: Map<string, HarvestOutfit>;
  private onBack: () => void;

  // The selected row (the reference's selection iterator, player.SetMapColoring
  // — TradingPanel.cpp:225-226).
  private selectedIndex = 0;
  private destroyed = false;
  // The confirm overlay's pending action (null = no overlay).
  private pendingConfirm: { message: string; run: () => void } | null = null;

  // DOM
  private headerEl: HTMLElement;
  private tableEl: HTMLElement;
  private footerEl: HTMLElement;
  private overlayEl: HTMLElement | null = null;

  constructor(options: TradingScreenOptions) {
    this.audio = options.audio;
    this.player = options.player;
    this.systemName = options.systemName;
    this.economy = options.economy;
    this.commodities = options.commodities.filter(c => !c.special);
    this.planetHasOutfitter = options.planetHasOutfitter;
    this.harvestOutfits = options.harvestOutfits;
    this.onBack = options.onBack;

    this.element = createScreen('trading-screen');
    const inner = document.createElement('div');
    inner.className = 'trading-inner';

    this.headerEl = document.createElement('div');
    this.headerEl.className = 'trading-header';

    this.tableEl = document.createElement('div');
    this.tableEl.className = 'trading-table';

    this.footerEl = document.createElement('div');
    this.footerEl.className = 'trading-footer';

    inner.append(this.headerEl, this.tableEl, this.footerEl);
    this.element.appendChild(inner);
    this.render();
  }

  // --- the trade flows (TradingPanel::Buy and the key handlers) -------------

  // Buy the selected row's commodity — the reference's Buy(amount) positive
  // branch (:311-330): the price gates (0 = not for sale), the amount scales
  // by the modifier, and the hold/account/deferred-purchase moves are the
  // player's (PlayerInfo.buyCommodity).
  private buySelected(amount: number): void {
    const commodity = this.commodities[this.selectedIndex];
    if (!commodity) return;
    this.player.buyCommodity(this.economy, this.systemName, commodity.name, amount);
    this.render();
  }

  private sellSelected(amount: number): void {
    const commodity = this.commodities[this.selectedIndex];
    if (!commodity) return;
    this.player.sellCommodity(this.economy, this.systemName, commodity.name, amount);
    this.render();
  }

  // 'e' — sell every commodity the system trades that the hold carries
  // (TradingPanel.cpp:235-250).
  private sellAllCommodities(): void {
    for (const [name, tons] of [...this.player.commodities]) {
      if (!tons) continue;
      this.player.sellCommodity(this.economy, this.systemName, name, tons);
    }
    this.render();
  }

  // The hold's minable / non-minable outfit totals (the reference's
  // MinablesSizePrecise / OutfitsSizePrecise split, TradingPanel.cpp:126-127).
  private cargoOutfitSplit(): { minables: number; outfits: number } {
    let minables = 0;
    let outfits = 0;
    for (const [name, entries] of this.player.cargo.serialize()) {
      const count = entries.reduce((sum, e) => sum + e.count, 0);
      if (!count) continue;
      const mass = this.player.outfitMassOf?.(name) ?? this.harvestOutfits.get(name)?.mass ?? 0;
      if (this.harvestOutfits.get(name)?.minable) minables += count * mass;
      else outfits += count * mass;
    }
    return { minables, outfits };
  }

  // SellOutfitsOrMinables (TradingPanel.cpp:344-358): every carried outfit
  // of the chosen kind goes — the depreciated value lands in the account,
  // the units move to the buy-back stock with their record days, and the
  // hold loses them. The reference prices through FleetDepreciation().Value;
  // our cargo entries carry the acquisition day (CargoHold.ts), so each
  // entry prices at its own day (src/game/Depreciation.ts).
  private sellOutfitsOrMinables(sellMinables: boolean): void {
    const day = this.player.today();
    const manifest = this.player.cargo.serialize();
    for (const [name, entries] of manifest) {
      const isMinable = this.harvestOutfits.get(name)?.minable ?? false;
      if (sellMinables !== isMinable) continue;
      const count = entries.reduce((sum, e) => sum + e.count, 0);
      if (!count) continue;
      const outfit = this.harvestOutfits.get(name);
      const cost = outfit?.cost ?? 0;
      let value = 0;
      for (const entry of entries) {
        if (!entry.count) continue;
        value += sellValue(cost, entry.boughtDay, day) * entry.count;
        this.player.addStock(name, entry.count, entry.boughtDay);
      }
      this.player.cargo.remove(name, count);
      this.player.account.credits += value;
    }
    this.render();
  }

  // StoreOutfitsFromCargo (TradingPanel.cpp:421-433): the hold's
  // non-minable outfits move to the planet's storage; minables stay for the
  // sell path.
  private storeOutfits(): void {
    const storage = this.player.storage();
    for (const [name, entries] of this.player.cargo.serialize()) {
      if (this.harvestOutfits.get(name)?.minable) continue;
      for (const entry of entries) {
        if (!entry.count) continue;
        storage.add(name, entry.count, entry.boughtDay);
        this.player.cargo.remove(name, entry.count);
      }
    }
    this.render();
  }

  // The confirm overlay (the reference pushes a DialogPanel with the
  // OutfitSalesMessage text, TradingPanel.cpp:253-267 — the confirm
  // preferences default true, Preferences.cpp:245-246).
  private confirmSell(sellMinables: boolean): void {
    const message = this.salesMessage(sellMinables);
    if (!message) return;
    this.pendingConfirm = {
      message,
      run: () => this.sellOutfitsOrMinables(sellMinables),
    };
    this.render();
  }

  // OutfitSalesMessage (TradingPanel.cpp:360-408), reduced to plain text:
  // one kind of item reads "Sell N units of <name> for <credits>?"; several
  // kinds read the tons line plus one line per kind (the reference lists at
  // most 15 and folds the rest).
  private salesMessage(sellMinables: boolean): string | null {
    const day = this.player.today();
    const kinds: { name: string; count: number; value: number; tons: number }[] = [];
    for (const [name, entries] of this.player.cargo.serialize()) {
      const isMinable = this.harvestOutfits.get(name)?.minable ?? false;
      if (sellMinables !== isMinable) continue;
      const count = entries.reduce((sum, e) => sum + e.count, 0);
      if (!count) continue;
      const cost = this.harvestOutfits.get(name)?.cost ?? 0;
      let value = 0;
      for (const entry of entries) value += sellValue(cost, entry.boughtDay, day) * entry.count;
      const mass = this.player.outfitMassOf?.(name) ?? this.harvestOutfits.get(name)?.mass ?? 0;
      kinds.push({ name, count, value, tons: count * mass });
    }
    if (!kinds.length) return null;
    let total = 0;
    let tons = 0;
    for (const kind of kinds) { total += kind.value; tons += kind.tons; }
    if (kinds.length === 1) {
      const kind = kinds[0];
      return `Sell ${kind.count} ${kind.count === 1 ? 'unit' : 'units'} of ${kind.name} for ${CreditString(kind.value)}?`;
    }
    const lines = [`Sell ${MassString(tons)} of ${sellMinables ? 'special commodities' : 'outfits'} for ${CreditString(total)}?`];
    kinds.sort((a, b) => b.value - a.value);
    for (const kind of kinds.slice(0, 15))
      lines.push(`${kind.count} ${kind.name}`);
    if (kinds.length > 15) lines.push(`and ${kinds.length - 15} more.`);
    return lines.join('\n');
  }

  // --- rendering -------------------------------------------------------------

  private render(): void {
    // The header: the system, the multiplier and the free space (the
    // reference's info strings, TradingPanel.cpp:120-143).
    this.headerEl.innerHTML = '';
    const kicker = document.createElement('div');
    kicker.className = 'trading-kicker';
    kicker.textContent = `Trading in ${this.systemName}`;
    const title = document.createElement('h1');
    title.className = 'trading-title';
    title.textContent = 'Trade';
    const multiplier = document.createElement('div');
    multiplier.className = 'trading-multiplier';
    multiplier.textContent = `x 1  (shift ×5, ctrl ×20, alt ×500)`;
    this.headerEl.append(kicker, title, multiplier);

    // The commodity table.
    this.tableEl.innerHTML = '';
    const head = document.createElement('div');
    head.className = 'trading-row trading-row--head';
    for (const label of ['Commodity', 'Price', 'Level', 'Profit', 'Buy', 'Sell', 'In Hold']) {
      const cell = document.createElement('div');
      cell.className = `trading-cell trading-cell--${label.split(' ')[0].toLowerCase()}`;
      cell.textContent = label;
      head.appendChild(cell);
    }
    this.tableEl.appendChild(head);

    this.commodities.forEach((commodity, index) => {
      const price = this.economy.trade(this.systemName, commodity.name);
      const hold = this.player.getCommodity(commodity.name);
      const row = document.createElement('div');
      row.className = 'trading-row' + (index === this.selectedIndex ? ' is-selected' : '');
      row.addEventListener('click', () => {
        this.selectedIndex = index;
        this.audio.play('soft');
        this.render();
      });

      const name = document.createElement('div');
      name.className = 'trading-cell trading-cell--name';
      name.textContent = commodity.name;

      const priceCell = document.createElement('div');
      priceCell.className = 'trading-cell trading-cell--price';
      const levelCell = document.createElement('div');
      levelCell.className = 'trading-cell trading-cell--level';
      if (price) {
        priceCell.textContent = String(price);
        // The level bar's word (TradingPanel.cpp:170-177).
        const span = commodity.high - commodity.low;
        let level = price - commodity.low;
        if (level < 0) level = 0;
        else if (level >= span) level = 4;
        else level = Math.floor((5 * level) / span);
        levelCell.textContent = TRADE_LEVEL[level];
      } else {
        priceCell.textContent = '----';
        levelCell.textContent = '(not for sale)';
      }

      const profitCell = document.createElement('div');
      profitCell.className = 'trading-cell trading-cell--profit';
      const basis = this.player.getBasis(commodity.name);
      if (basis && basis !== price && hold)
        profitCell.textContent = String(price - basis);

      const buyCell = document.createElement('div');
      buyCell.className = 'trading-cell trading-cell--buy';
      const sellCell = document.createElement('div');
      sellCell.className = 'trading-cell trading-cell--sell';
      if (price) {
        const buy = document.createElement('button');
        buy.type = 'button';
        buy.className = 'trading-trade-button';
        buy.textContent = 'Buy';
        buy.addEventListener('click', (event) => {
          event.stopPropagation();
          this.audio.play('normal');
          this.buySelected(1 * modifierOf(event));
        });
        const sell = document.createElement('button');
        sell.type = 'button';
        sell.className = 'trading-trade-button';
        sell.textContent = 'Sell';
        sell.addEventListener('click', (event) => {
          event.stopPropagation();
          this.audio.play('normal');
          this.sellSelected(1 * modifierOf(event));
        });
        buyCell.append(buy);
        sellCell.append(sell);
      }

      const holdCell = document.createElement('div');
      holdCell.className = 'trading-cell trading-cell--hold';
      holdCell.textContent = hold ? String(hold) : '';

      row.append(name, priceCell, levelCell, profitCell, buyCell, sellCell, holdCell);
      this.tableEl.appendChild(row);
    });

    // The footer: the other-cargo line, the free space and the action
    // buttons (TradingPanel.cpp:123-143 + interfaces.txt:2263-2297).
    this.footerEl.innerHTML = '';
    const split = this.cargoOutfitSplit();
    const free = this.player.freeSpace();
    const info = document.createElement('div');
    info.className = 'trading-info';
    const cargoParts: string[] = [];
    if (split.minables) cargoParts.push(`${MassString(split.minables)} of minables`);
    if (split.outfits) cargoParts.push(`${MassString(split.outfits)} of outfits`);
    const missionCargo = this.player.missionCargoSize();
    if (missionCargo) cargoParts.push(`${MassString(missionCargo)} of mission cargo`);
    info.textContent = cargoParts.length
      ? `Other cargo: ${cargoParts.join(', ')}.  Free: ${MassString(free)}`
      : `Free: ${MassString(free)}`;
    this.footerEl.appendChild(info);

    const buttons = document.createElement('div');
    buttons.className = 'trading-buttons';
    const canBuy = this.commodities.some((c, i) =>
      i === this.selectedIndex && this.economy.trade(this.systemName, c.name) > 0 && free > 0);
    const canSell = this.commodities.some((c, i) =>
      i === this.selectedIndex && this.economy.trade(this.systemName, c.name) > 0
      && this.player.getCommodity(c.name) > 0);
    const addButton = (label: string, key: string, enabled: boolean, run: () => void): void => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'trading-button' + (enabled ? '' : ' is-disabled');
      button.innerHTML = `<span class="menu-key">${key}</span> ${label}`;
      button.disabled = !enabled;
      button.addEventListener('mouseenter', () => this.audio.play('soft'));
      button.addEventListener('click', () => {
        if (!enabled) return;
        this.audio.play('normal');
        run();
      });
      buttons.appendChild(button);
    };
    addButton('Sell Minables', 'n', split.minables > 0, () => this.confirmSell(true));
    addButton('Sell Outfits', 'f', split.outfits > 0 && this.planetHasOutfitter, () => this.confirmSell(false));
    addButton('Store Outfits', 'r', split.outfits > 0 && this.planetHasOutfitter, () => this.storeOutfits());
    addButton('Buy All', 'u', canBuy, () => this.buySelected(1000000000));
    addButton('Sell All', 'e', canSell, () => this.sellAllCommodities());
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'trading-button trading-button--back';
    back.innerHTML = '<span class="menu-key">Esc</span> Back';
    back.addEventListener('mouseenter', () => this.audio.play('soft'));
    back.addEventListener('click', () => { this.audio.play('normal'); this.onBack(); });
    buttons.appendChild(back);
    this.footerEl.appendChild(buttons);

    // The confirm overlay.
    if (this.overlayEl) { this.overlayEl.remove(); this.overlayEl = null; }
    if (this.pendingConfirm) {
      const overlay = document.createElement('div');
      overlay.className = 'trading-confirm';
      const box = document.createElement('div');
      box.className = 'trading-confirm-box';
      const text = document.createElement('div');
      text.className = 'trading-confirm-text';
      text.textContent = this.pendingConfirm.message;
      const row = document.createElement('div');
      row.className = 'trading-confirm-buttons';
      const yes = document.createElement('button');
      yes.type = 'button';
      yes.className = 'trading-button';
      yes.innerHTML = '<span class="menu-key">y</span> Yes';
      yes.addEventListener('click', () => {
        const run = this.pendingConfirm?.run;
        this.pendingConfirm = null;
        this.audio.play('normal');
        run?.();
      });
      const no = document.createElement('button');
      no.type = 'button';
      no.className = 'trading-button';
      no.innerHTML = '<span class="menu-key">Esc</span> No';
      no.addEventListener('click', () => {
        this.pendingConfirm = null;
        this.audio.play('normal');
        this.render();
      });
      row.append(yes, no);
      box.append(text, row);
      overlay.appendChild(box);
      this.element.appendChild(overlay);
      this.overlayEl = overlay;
    }
  }

  // --- keyboard + lifecycle ---------------------------------------------------

  handleKey(event: KeyboardEvent): boolean {
    const canonical = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    // The confirm overlay takes the keyboard first (the reference's
    // DialogPanel): y/Enter confirms, Esc declines.
    if (this.pendingConfirm) {
      if (canonical === 'y' || event.key === 'Enter') {
        const run = this.pendingConfirm.run;
        this.pendingConfirm = null;
        this.audio.play('normal');
        run();
        return true;
      }
      if (event.key === 'Escape') {
        this.pendingConfirm = null;
        this.audio.play('normal');
        this.render();
        return true;
      }
      return true;
    }
    // The reference's trading keys (TradingPanel.cpp:217-276).
    if (event.key === 'ArrowUp') {
      this.selectedIndex = Math.max(0, this.selectedIndex - 1);
      this.render();
      return true;
    }
    if (event.key === 'ArrowDown') {
      this.selectedIndex = Math.min(this.commodities.length - 1, this.selectedIndex + 1);
      this.render();
      return true;
    }
    const modifier = modifierOf(event);
    if (event.key === '=' || event.key === '+' || event.key === 'Enter' || event.key === ' ') {
      this.audio.play('normal');
      this.buySelected(1 * modifier);
      return true;
    }
    if (event.key === '-' || event.key === 'Backspace' || event.key === 'Delete') {
      this.audio.play('normal');
      this.sellSelected(1 * modifier);
      return true;
    }
    if (canonical === 'u' || (canonical === 'b' && event.shiftKey)) {
      this.audio.play('normal');
      this.buySelected(1000000000 * modifier);
      return true;
    }
    if (canonical === 'e' || (canonical === 's' && event.shiftKey)) {
      this.audio.play('normal');
      this.sellAllCommodities();
      return true;
    }
    if ((canonical === 'n' || (canonical === 'm' && event.shiftKey)) && this.cargoOutfitSplit().minables > 0) {
      this.audio.play('normal');
      this.confirmSell(true);
      return true;
    }
    const split = this.cargoOutfitSplit();
    if ((canonical === 'f' || (canonical === 'o' && event.shiftKey)) && split.outfits > 0 && this.planetHasOutfitter) {
      this.audio.play('normal');
      this.confirmSell(false);
      return true;
    }
    if (canonical === 'r' && split.outfits > 0 && this.planetHasOutfitter) {
      this.audio.play('normal');
      this.storeOutfits();
      return true;
    }
    if (event.key === 'Escape') {
      this.audio.play('normal');
      this.onBack();
      return true;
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