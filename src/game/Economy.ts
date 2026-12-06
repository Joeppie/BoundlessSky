// The universe economy — the reference's GameData::StepEconomy (GameData.cpp:
// 422-457), the per-system trade state (System::Price, System.h:204-213) and
// the daily supply update (System::StepEconomy, System.cpp:1101-1110).
//
// The reference loads every system at startup, so every system's trade map
// (base + supply + exports + price per commodity) exists from day one; this
// module holds the same universe-wide state, built from the universe index's
// trade lines (src/data/UniverseData.ts) and stepped once per date advance —
// the reference's Engine::EnterSystem runs GameData::StepEconomy() right
// after GameData::SetDate(today) (Engine.cpp:1510-1511), and this build's
// date advance rides the same hook (src/app/Game.ts advanceDateWithDeadlineCheck).
//
// The three phases mirror GameData::StepEconomy in order:
//   1. Deferred purchases apply (GameData.cpp:425-433): each recorded purchase
//      subtracts its tons from the system's supply — SetSupply(name,
//      Supply(name) - tons). Only NEGATIVE tons are ever recorded
//      (GameData::AddPurchase, GameData.cpp:461-466: `if(tons < 0)`) — the
//      trading panel's sales (TradingPanel.cpp:339), so a deferred purchase
//      RAISES supply when it applies (supply - (-tons)). Buying records
//      nothing: the reference's prices do not move while you buy.
//   2. Every system generates goods (System.cpp:1101-1110): exports =
//      EXPORT(.10) × supply; supply = supply × KEEP(.89) + Random::Normal() ×
//      VOLUME(2000) — the drift is one normal draw per commodity per system
//      (Random.cpp:124-129, mean 0 / sigma 1); the price updates.
//   3. Neighbor redistribution (GameData.cpp:439-456), in a separate pass so
//      no system is supplied by another that already received: each system
//      with links adds Σ neighbor.Exports(commodity) / neighbor.Links().size()
//      to its supply. Exports are phase 2's values (pre-drift); a neighbor
//      without the commodity exports 0 (System.cpp: Exports).
//
// Prices (System.cpp:1305-1308): price = base + static_cast<int>(-100. ·
// erf(supply / LIMIT)), LIMIT = 20000 (System.cpp:47) — the truncating int
// cast and the erf are src/game/Erf.ts (validated against g++ there).
//
// The trading panel's deferred-purchase semantics (item 5 of the gap brief):
// TradingPanel::Buy (TradingPanel.cpp:311-340) prices at the CURRENT system
// price for both directions (:318), moves the hold (Cargo().Add) and the
// account, and hands GameData::AddPurchase the signed amount — the supply
// shift lands at the next day step, never mid-transaction. The cost-basis
// record behind the panel's profit column (PlayerInfo.cpp:1667-1688) lives on
// PlayerInfo (its cargo is the commodity store).

import { tradePrice } from './Erf';
import { randomNormal } from './Random';
import type { UniverseEntry } from '../data/UniverseData';
import type { Commodity } from '../data/CommoditiesData';

// The daily-update constants (System.cpp:42-45, anonymous namespace).
const KEEP = 0.89;
const EXPORT = 0.10;
const VOLUME = 2000.;

// One system's state for one commodity — the reference's System::Price
// (System.h:204-213): base (SetBase, System.cpp:1297-1301), the live price,
// the supply (double, tons) and the day's exports.
export interface TradeState {
  base: number;
  price: number;
  supply: number;
  exports: number;
}

// The serialized economy — the reference's save blocks: "purchases"
// (GameData.cpp:384-398: system, commodity, tons) and the per-system supply
// table (GameData.cpp:400-415: a header row of commodity names then one row
// per system with HasTrade, the supply as static_cast<int>). Our reduction
// carries both as flat arrays; supply is the truncated int like the
// reference's save.
export interface EconomySnapshot {
  // [system, [commodity, supply][]][] — trading systems only.
  supplies: [string, [string, number][]][];
  // [system, commodity, tons][] — the deferred (negative) purchases.
  purchases: [string, string, number][];
}

export class Economy {
  // system → commodity → state. Only systems carrying trade lines get an
  // entry (the reference's trade map is empty for the rest — System::
  // HasTrade, System.cpp:1291-1294).
  private systems = new Map<string, Map<string, TradeState>>();
  // system → neighbor names (the reference's System::Links() — every
  // hyperspace link, System.h:228).
  private links = new Map<string, string[]>();
  // The deferred purchases (phase 1's input): system → commodity → tons
  // (always negative — AddPurchase, GameData.cpp:461-466).
  private purchases = new Map<string, Map<string, number>>();
  // The ranged commodity names, in file order (GameData::Commodities() —
  // phases 2/3 iterate them; the specials are never traded).
  private readonly commodities: string[];

  constructor(commodities: Commodity[], universe: Map<string, UniverseEntry>) {
    this.commodities = commodities.filter(c => !c.special).map(c => c.name);
    for (const [name, entry] of universe) {
      if (!entry.trade.length) continue;
      const trade = new Map<string, TradeState>();
      for (const line of entry.trade) {
        trade.set(line.commodity, {
          base: line.base,
          price: line.base, // SetBase: price = base at supply 0 (erf(0) = 0).
          supply: 0,
          exports: 0,
        });
      }
      this.systems.set(name, trade);
      this.links.set(name, entry.links);
    }
  }

  // Whether the system trades at all (the reference's System::HasTrade —
  // the trading button's second gate, PlanetPanel.cpp:222/:295).
  hasTrade(system: string): boolean {
    return (this.systems.get(system)?.size ?? 0) > 0;
  }

  // The live price of a commodity in a system (the reference's System::Trade,
  // System.cpp:1283-1287): 0 when the system does not trade it.
  trade(system: string, commodity: string): number {
    return this.systems.get(system)?.get(commodity)?.price ?? 0;
  }

  // The supply (tons) of a commodity in a system (System::Supply).
  supply(system: string, commodity: string): number {
    return this.systems.get(system)?.get(commodity)?.supply ?? 0;
  }

  // The day's exports (System::Exports).
  exports(system: string, commodity: string): number {
    return this.systems.get(system)?.get(commodity)?.exports ?? 0;
  }

  // Set a system's supply and refresh its price (System::SetSupply,
  // System.cpp:1113-1121 — a commodity the system does not trade is a no-op).
  setSupply(system: string, commodity: string, tons: number): void {
    const state = this.systems.get(system)?.get(commodity);
    if (!state) return;
    state.supply = tons;
    state.price = tradePrice(state.base, state.supply);
  }

  // Record a purchase the player made — the reference's GameData::AddPurchase
  // (GameData.cpp:461-466): only negative tons (sales) are recorded; the
  // supply shift applies at the next step (phase 1).
  addPurchase(system: string, commodity: string, tons: number): void {
    if (tons >= 0) return;
    let perSystem = this.purchases.get(system);
    if (!perSystem) {
      perSystem = new Map();
      this.purchases.set(system, perSystem);
    }
    perSystem.set(commodity, (perSystem.get(commodity) ?? 0) + tons);
  }

  // The deferred purchases not yet applied (the save's "purchases" block).
  pendingPurchases(): [string, string, number][] {
    const out: [string, string, number][] = [];
    for (const [system, perCommodity] of this.purchases)
      for (const [commodity, tons] of perCommodity) out.push([system, commodity, tons]);
    return out;
  }

  // One day of the universe economy — GameData::StepEconomy (GameData.cpp:
  // 422-457), the three phases in order. `rand` is the injected uniform
  // source the normal draws read (the reference's global Random).
  step(rand: () => number): void {
    // Phase 1: the deferred purchases apply (supply - recorded tons; the
    // recorded tons are negative, so selling RAISES supply).
    for (const [system, perCommodity] of this.purchases) {
      for (const [commodity, tons] of perCommodity)
        this.setSupply(system, commodity, this.supply(system, commodity) - tons);
    }
    this.purchases.clear();

    // Phase 2: every system generates goods for local use and trade —
    // System::StepEconomy (System.cpp:1101-1110) over each system's own
    // trade map (the reference iterates `trade`, the system's entries).
    for (const trade of this.systems.values()) {
      for (const state of trade.values()) {
        state.exports = EXPORT * state.supply;
        state.supply = state.supply * KEEP + randomNormal(rand) * VOLUME;
        state.price = tradePrice(state.base, state.supply);
      }
    }

    // Phase 3: neighbor redistribution (GameData.cpp:439-456) — a separate
    // pass so no system is supplied by another that already received. Each
    // system with links takes Σ neighbor.Exports / neighbor.Links().size();
    // the reference iterates the ranged commodities (a system without one
    // reads/writes nothing — Supply/Exports/SetSupply's missing-entry paths).
    for (const [system, links] of this.links) {
      if (!links.length) continue;
      const trade = this.systems.get(system);
      if (!trade) continue;
      for (const commodity of this.commodities) {
        let supply = trade.get(commodity)?.supply ?? 0;
        for (const neighbor of links) {
          const scale = this.links.get(neighbor)?.length ?? 0;
          if (scale) supply += this.exports(neighbor, commodity) / scale;
        }
        const state = trade.get(commodity);
        if (state) {
          state.supply = supply;
          state.price = tradePrice(state.base, state.supply);
        }
      }
    }
  }

  // The snapshot for the save (see EconomySnapshot): the supplies of every
  // trading system (truncated ints, the reference's save cast) and the
  // pending purchases.
  snapshot(): EconomySnapshot {
    const supplies: [string, [string, number][]][] = [];
    for (const [system, trade] of this.systems) {
      const rows: [string, number][] = [];
      for (const [commodity, state] of trade)
        rows.push([commodity, Math.trunc(state.supply)]);
      supplies.push([system, rows]);
    }
    return { supplies, purchases: this.pendingPurchases() };
  }

  // Apply a snapshot (the save load): the supplies overwrite (SetSupply),
  // the purchases accumulate into the pending map (the reference's Load,
  // GameData.cpp:352-357: `purchases[...][commodity] += tons`).
  applySnapshot(snapshot: EconomySnapshot): void {
    for (const [system, rows] of snapshot.supplies)
      for (const [commodity, supply] of rows)
        this.setSupply(system, commodity, supply);
    for (const [system, commodity, tons] of snapshot.purchases)
      this.addPurchase(system, commodity, tons);
  }
}