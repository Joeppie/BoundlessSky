// The fleet cargo screen — an owner-requested surface (2026-12-06): the
// reference has NO dedicated fleet-cargo panel. Its cargo surfaces are the
// TradingPanel's hold column (TradingPanel.cpp:190-194 — tons per commodity,
// only where the system trades), the OutfitterPanel's fleet-space checks
// (OutfitterPanel.cpp:682/:806/:831) and PlanetPanel's distribution dialogs
// (PlanetPanel.cpp:449). This screen assembles the same data this build
// keeps — the pooled fleet hold (PlayerInfo.commodities + PlayerInfo.cargo,
// the #2 reduction: commodities and spare outfits ride one pooled hold, the
// ships never split it) and every owned ship's hold (OwnedShip.hold, the
// mission cargo and passengers accept places there, PlayerInfo.cpp:2130-2155)
// — into one readable list: what the fleet carries, and what rides each ship.
//
// The data assembly (buildFleetCargo) is pure and exported for tests; the
// screen renders it in the project's panel idiom (the trading/mission panel
// shape: kicker + title over a scrolling body, a footer line and a Back
// button). The memorable element is the per-ship capacity bar: the hold's
// used space against its cargo space, one bar per ship.

import { createScreen, type Panel } from './Panel';
import type { Audio } from '../audio/Audio';
import type { PlayerInfo } from '../game/PlayerInfo';
import type { HarvestOutfit } from '../data/MinablesData';
import { MassString } from '../util/Format';

// --- the data assembly (pure, testable) -------------------------------------

// One commodity the pooled hold carries (PlayerInfo.commodities — the
// reference's CargoHold commodities map, CargoHold.h:125).
export interface CommodityCargoRow {
  name: string;
  tons: number;
}

// One outfit kind the pooled hold carries (PlayerInfo.cargo.serialize()'s
// entries summed per name): the units, their tonnage at the mass lookup, and
// whether the harvest registry tags it minable (TradingPanel.cpp:347's split).
export interface OutfitCargoRow {
  name: string;
  count: number;
  tons: number;
  minable: boolean;
}

// One mission reservation the fleet keeps (PlayerInfo.missionCargo /
// missionPassengers — the FULL fleet-level record, PlayerInfo.ts:237-241):
// the mission's title (resolved by the caller), the cargo's commodity name
// (null when the mission carries none) and the tons; the passenger variant
// carries the count.
export interface MissionCargoRow {
  mission: string;
  commodity: string | null;
  tons: number;
}

export interface MissionPassengerRow {
  mission: string;
  count: number;
}

// One owned ship's hold (OwnedShip.hold): the name and model, the capacity
// math (cargo space, used, free — the reference's CargoHold Size/Used/Free,
// CargoHold.cpp:167-178, :191-194), the bunk math (BunksFree, :306-309) and
// the mission cargo and passengers the hold carries (missionCargoEntries /
// passengerEntries — the placement accept made, PlayerInfo.cpp:2130-2155).
export interface ShipCargoRow {
  name: string;
  model: string;
  capacity: number;
  used: number;
  free: number;
  bunks: number;
  bunksFree: number;
  passengers: number;
  missionCargo: MissionCargoRow[];
  passengerRows: MissionPassengerRow[];
}

// The whole fleet view: the pooled hold's contents, the mission reservations,
// every ship's hold, and the fleet capacity totals (cargoSpace / bunkSpace,
// PlayerInfo.ts:2250-2260 — the reference's UpdateCargoCapacities sum,
// PlayerInfo.cpp:1696-1712).
export interface FleetCargoView {
  commodities: CommodityCargoRow[];
  outfits: OutfitCargoRow[];
  minablesTons: number;
  outfitsTons: number;
  missionCargo: MissionCargoRow[];
  missionPassengers: MissionPassengerRow[];
  passengers: number;
  ships: ShipCargoRow[];
  capacity: number;
  used: number;
  free: number;
  bunkSpace: number;
  bunkFree: number;
  // Whether the fleet carries nothing at all (the empty state's gate).
  isEmpty: boolean;
}

export interface FleetCargoOptions {
  // The harvest registry (harvesting.txt) — the minable tag splits the
  // outfits the way the trading screen's sell paths do.
  harvestOutfits: Map<string, HarvestOutfit>;
  // The mission-name → title resolver (the mission pool; the fallback is the
  // raw name — the screen never shows a bare key when the data has a title).
  missionTitle: (missionName: string) => string;
}

// Assemble the fleet view. The mass lookup is the player's injected one
// (outfitMassOf — harvest minerals first, then the catalog, Game.ts
// injectOutfitMassLookup); null reads 0, the same skip the holds do.
export function buildFleetCargo(player: PlayerInfo, options: FleetCargoOptions): FleetCargoView {
  const massOf = player.outfitMassOf ?? (() => 0);
  const title = options.missionTitle;

  // The pooled commodities — zero-ton entries skipped (the reference's
  // CommoditiesSize sums the map, CargoHold.cpp:203-210; a zero row reads
  // noise).
  const commodities: CommodityCargoRow[] = [];
  for (const [name, tons] of player.commodities)
    if (tons > 0) commodities.push({ name, tons });

  // The pooled hold's outfits — the manifest's entries summed per name; the
  // minable split is the harvest registry's tag (TradingPanel.cpp:126-127).
  const outfits: OutfitCargoRow[] = [];
  let minablesTons = 0;
  let outfitsTons = 0;
  for (const [name, entries] of player.cargo.serialize()) {
    const count = entries.reduce((sum, e) => sum + e.count, 0);
    if (!count) continue;
    const tons = count * massOf(name);
    const minable = options.harvestOutfits.get(name)?.minable ?? false;
    outfits.push({ name, count, tons, minable });
    if (minable) minablesTons += tons;
    else outfitsTons += tons;
  }

  // The fleet's mission reservations (the gating record — the FULL share per
  // mission; the ships' holds carry the placed shares).
  const missionCargo: MissionCargoRow[] = [];
  for (const [name, entry] of player.missionCargo)
    missionCargo.push({ mission: title(name), commodity: entry.commodity, tons: entry.size });
  const missionPassengers: MissionPassengerRow[] = [];
  for (const [name, count] of player.missionPassengers)
    if (count > 0) missionPassengers.push({ mission: title(name), count });

  // Every owned ship's hold.
  const ships: ShipCargoRow[] = player.ships.map(ship => {
    const hold = ship.hold;
    const shipMissionCargo: MissionCargoRow[] = hold.missionCargoEntries().map(([name, tons]) => ({
      mission: title(name),
      commodity: player.missionCargo.get(name)?.commodity ?? null,
      tons,
    }));
    const shipPassengers: MissionPassengerRow[] = hold.passengerEntries()
      .filter(([, count]) => count > 0)
      .map(([name, count]) => ({ mission: title(name), count }));
    return {
      name: ship.givenName,
      model: ship.model.name,
      capacity: hold.size,
      used: hold.used(massOf),
      free: hold.free(massOf),
      bunks: hold.bunks,
      bunksFree: hold.bunksFree(),
      passengers: hold.passengersCount(),
      missionCargo: shipMissionCargo,
      passengerRows: shipPassengers,
    };
  });

  const capacity = player.cargoSpace();
  const used = player.commoditiesSize() + player.cargo.outfitsSize(massOf)
    + player.missionCargoSize();
  const bunkSpace = player.bunkSpace();
  const passengers = player.missionPassengerCount();
  const isEmpty = commodities.length === 0 && outfits.length === 0
    && missionCargo.length === 0 && missionPassengers.length === 0
    && ships.every(s => s.used === 0 && s.passengers === 0);

  return {
    commodities,
    outfits,
    minablesTons,
    outfitsTons,
    missionCargo,
    missionPassengers,
    passengers,
    ships,
    capacity,
    used,
    free: capacity - used,
    bunkSpace,
    bunkFree: bunkSpace - passengers,
    isEmpty,
  };
}

// --- the screen --------------------------------------------------------------

export interface CargoScreenOptions {
  audio: Audio;
  player: PlayerInfo;
  harvestOutfits: Map<string, HarvestOutfit>;
  missionTitle: (missionName: string) => string;
  onBack: () => void;
}

export class CargoScreen implements Panel {
  readonly element: HTMLElement;
  private audio: Audio;
  private player: PlayerInfo;
  private harvestOutfits: Map<string, HarvestOutfit>;
  private missionTitle: (missionName: string) => string;
  private onBack: () => void;

  private destroyed = false;

  // DOM
  private headerEl: HTMLElement;
  private bodyEl: HTMLElement;
  private footerEl: HTMLElement;

  constructor(options: CargoScreenOptions) {
    this.audio = options.audio;
    this.player = options.player;
    this.harvestOutfits = options.harvestOutfits;
    this.missionTitle = options.missionTitle;
    this.onBack = options.onBack;

    this.element = createScreen('cargo-screen');
    const inner = document.createElement('div');
    inner.className = 'cargo-inner';

    this.headerEl = document.createElement('div');
    this.headerEl.className = 'cargo-header';

    this.bodyEl = document.createElement('div');
    this.bodyEl.className = 'cargo-body';

    this.footerEl = document.createElement('div');
    this.footerEl.className = 'cargo-footer';

    inner.append(this.headerEl, this.bodyEl, this.footerEl);
    this.element.appendChild(inner);
    this.render();
  }

  private render(): void {
    if (this.destroyed) return;
    const view = buildFleetCargo(this.player, {
      harvestOutfits: this.harvestOutfits,
      missionTitle: this.missionTitle,
    });

    // The header: the kicker, the title and the capacity totals.
    this.headerEl.innerHTML = '';
    const kicker = document.createElement('div');
    kicker.className = 'cargo-kicker';
    kicker.textContent = 'Cargo';
    const title = document.createElement('h1');
    title.className = 'cargo-title';
    title.textContent = 'Fleet Cargo';
    const meta = document.createElement('div');
    meta.className = 'cargo-meta';
    meta.textContent = view.ships.length
      ? `${MassString(view.used)} used of ${MassString(view.capacity)} · ${MassString(view.free)} free · ${view.passengers} of ${view.bunkSpace} bunks`
      : 'No ships yet — the shipyard sells your first.';
    this.headerEl.append(kicker, title, meta);

    // The body: the pooled hold on the left, the ships' holds on the right.
    this.bodyEl.innerHTML = '';
    this.bodyEl.append(this.buildFleetColumn(view), this.buildShipsColumn(view));

    // The footer: the pooling note and the Back button.
    this.footerEl.innerHTML = '';
    const info = document.createElement('div');
    info.className = 'cargo-info';
    info.textContent = 'Commodities and spare outfits ride one pooled hold; '
      + 'each ship\'s hold carries its missions\' cargo and passengers.';
    const buttons = document.createElement('div');
    buttons.className = 'cargo-buttons';
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'cargo-button';
    back.innerHTML = '<span class="menu-key">Esc</span> Back';
    back.addEventListener('mouseenter', () => this.audio.play('soft'));
    back.addEventListener('click', () => { this.audio.play('normal'); this.onBack(); });
    buttons.appendChild(back);
    this.footerEl.append(info, buttons);
  }

  // The pooled hold: commodities, outfits, the mission reservations.
  private buildFleetColumn(view: FleetCargoView): HTMLElement {
    const column = document.createElement('div');
    column.className = 'cargo-col cargo-col--fleet';

    const header = document.createElement('div');
    header.className = 'cargo-col-header';
    header.textContent = 'The fleet\'s hold';
    column.appendChild(header);

    const empty = view.commodities.length === 0 && view.outfits.length === 0;
    if (empty && view.missionCargo.length === 0 && view.missionPassengers.length === 0) {
      const note = document.createElement('div');
      note.className = 'cargo-empty';
      note.textContent = 'The hold is empty. Buy at a trading port, or harvest flotsam.';
      column.appendChild(note);
      return column;
    }

    if (view.commodities.length) {
      column.appendChild(this.section('Commodities'));
      const table = document.createElement('div');
      table.className = 'cargo-table';
      const head = this.row(['Commodity', 'Tons'], 'cargo-row--head');
      table.appendChild(head);
      for (const item of view.commodities) {
        const row = this.row([item.name, String(Math.round(item.tons))]);
        row.classList.add('cargo-row--data');
        table.appendChild(row);
      }
      column.appendChild(table);
    }

    if (view.outfits.length) {
      column.appendChild(this.section('Outfits'));
      const table = document.createElement('div');
      table.className = 'cargo-table';
      const head = this.row(['Outfit', 'Units', 'Tons'], 'cargo-row--head');
      table.appendChild(head);
      for (const item of view.outfits) {
        const row = this.row([item.name, String(item.count), String(Math.round(item.tons))]);
        row.classList.add('cargo-row--data');
        if (item.minable) {
          const tag = document.createElement('span');
          tag.className = 'cargo-tag';
          tag.textContent = 'minable';
          row.firstChild?.appendChild(tag);
        }
        table.appendChild(row);
      }
      column.appendChild(table);
    }

    if (view.missionCargo.length || view.missionPassengers.length) {
      column.appendChild(this.section('Mission cargo'));
      const list = document.createElement('div');
      list.className = 'cargo-mission-list';
      for (const entry of view.missionCargo) {
        const line = document.createElement('div');
        line.className = 'cargo-mission-line';
        const what = entry.commodity
          ? `${MassString(entry.tons)} of ${entry.commodity}`
          : 'cargo aboard';
        line.textContent = `${entry.mission}: ${what}`;
        list.appendChild(line);
      }
      for (const entry of view.missionPassengers) {
        const line = document.createElement('div');
        line.className = 'cargo-mission-line';
        line.textContent = `${entry.mission}: ${entry.count} passenger${entry.count === 1 ? '' : 's'}`;
        list.appendChild(line);
      }
      column.appendChild(list);
    }

    return column;
  }

  // The ships: one card per owned ship — the capacity bar, the bunk line and
  // the hold's mission rows.
  private buildShipsColumn(view: FleetCargoView): HTMLElement {
    const column = document.createElement('div');
    column.className = 'cargo-col cargo-col--ships';

    const header = document.createElement('div');
    header.className = 'cargo-col-header';
    header.textContent = 'Ships';
    column.appendChild(header);

    if (!view.ships.length) {
      const note = document.createElement('div');
      note.className = 'cargo-empty';
      note.textContent = 'You own no ships.';
      column.appendChild(note);
      return column;
    }

    for (const ship of view.ships) {
      const card = document.createElement('div');
      card.className = 'cargo-ship';

      const head = document.createElement('div');
      head.className = 'cargo-ship-head';
      const name = document.createElement('div');
      name.className = 'cargo-ship-name';
      name.textContent = ship.name;
      const model = document.createElement('div');
      model.className = 'cargo-ship-model';
      model.textContent = ship.model;
      head.append(name, model);
      card.appendChild(head);

      // The capacity bar — the screen's memorable element: the hold's used
      // space against its cargo space.
      const bar = document.createElement('div');
      bar.className = 'cargo-bar';
      const fill = document.createElement('div');
      fill.className = 'cargo-bar-fill';
      const pct = ship.capacity > 0 ? Math.min(100, (ship.used / ship.capacity) * 100) : 0;
      fill.style.width = `${pct}%`;
      bar.appendChild(fill);
      card.appendChild(bar);

      const stats = document.createElement('div');
      stats.className = 'cargo-ship-stats';
      stats.textContent = `${MassString(ship.used)} of ${MassString(ship.capacity)} tons`
        + (ship.bunks > 0 ? ` · ${ship.passengers} of ${ship.bunks} bunks` : '');
      card.appendChild(stats);

      const holds = document.createElement('div');
      holds.className = 'cargo-ship-holds';
      if (!ship.missionCargo.length && !ship.passengerRows.length) {
        const empty = document.createElement('div');
        empty.className = 'cargo-empty';
        empty.textContent = 'Empty hold.';
        holds.appendChild(empty);
      }
      for (const entry of ship.missionCargo) {
        const line = document.createElement('div');
        line.className = 'cargo-mission-line';
        const what = entry.commodity
          ? `${MassString(entry.tons)} of ${entry.commodity}`
          : 'cargo aboard';
        line.textContent = `${entry.mission}: ${what}`;
        holds.appendChild(line);
      }
      for (const entry of ship.passengerRows) {
        const line = document.createElement('div');
        line.className = 'cargo-mission-line';
        line.textContent = `${entry.mission}: ${entry.count} passenger${entry.count === 1 ? '' : 's'}`;
        holds.appendChild(line);
      }
      card.appendChild(holds);

      column.appendChild(card);
    }

    return column;
  }

  private section(label: string): HTMLElement {
    const header = document.createElement('div');
    header.className = 'cargo-section-header';
    header.textContent = label;
    return header;
  }

  private row(cells: string[], extraClass = ''): HTMLElement {
    const row = document.createElement('div');
    row.className = `cargo-row ${extraClass}`.trim();
    for (const cell of cells) {
      const el = document.createElement('div');
      el.className = 'cargo-cell';
      el.textContent = cell;
      row.appendChild(el);
    }
    return row;
  }

  // --- keyboard + lifecycle ---------------------------------------------------

  handleKey(event: KeyboardEvent): boolean {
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