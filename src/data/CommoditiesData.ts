// The commodity loader — fetches and parses the reference's "commodities.txt"
// (the single `trade` node at data/commodities.txt:14), the way the
// reference's Trade::Load does (endless-sky/source/Trade.cpp:26-56).
//
// The parse mirrors the reference exactly:
//   - `commodity "<name>" <low> <high>` — Size >= 4 is a RANGED commodity
//     (tradeable: the trading panel lists exactly these, TradingPanel.cpp:
//     :151 iterates GameData::Commodities()); low/high are the price range
//     the panel's "(very low)…(very high)" level bar reads (Trade.cpp:33,45-46).
//   - `commodity "<name>"` — Size < 4 isSpecial (Trade.cpp:33): the special
//     commodities carry no price range and are never traded; the reference
//     uses their item lists for `cargo random` mission cargo naming
//     (Mission.cpp:1596-1602), which this build does not model (the mission
//     cargo name is carried as-is — Mission.ts's cargoName note).
//   - Insertion order is kept (the reference inserts a new name at the list
//     end, Trade.cpp:35-40) — the trading panel's row order is the file order.
//   - `clear` empties the ranged list only (Trade.cpp:51-52); the pin's file
//     carries none.
//
// Reduction (documented): the per-commodity item lists (the indented alias
// strings — 1133 of them at the pin) are display/substitution fodder for the
// reference's cargo naming and are not parsed; nothing this build renders
// reads them.

import { parseData } from './DataParser';
import type { DataNode } from './DataNode';
import { fetchText } from './fetchText';

const COMMODITIES_URL = 'data/commodities.txt';

export interface Commodity {
  // The commodity name, e.g. "Food" — the key every trade line and the
  // trading panel read.
  name: string;
  // True when the node carries no price range (Size < 4, Trade.cpp:33):
  // never traded, no low/high.
  special: boolean;
  // The price range (ranged commodities only): the trading panel's level
  // bar spans low..high (TradingPanel.cpp:170-177).
  low: number;
  high: number;
}

// Pure parse: read a parsed commodities.txt root into the commodity lists,
// in file order. Exported for tests (the real-file oracle).
export function parseCommodities(root: DataNode, onWarn?: (message: string) => void): Commodity[] {
  const commodities: Commodity[] = [];
  for (const node of root.children) {
    if (node.tokenOr(0) !== 'trade') continue;
    for (const child of node.children) {
      const key = child.tokenOr(0);
      if (key === 'commodity' && child.getSize() >= 2) {
        const special = child.getSize() < 4;
        commodities.push({
          name: child.tokenOr(1),
          special,
          low: special ? 0 : child.value(2),
          high: special ? 0 : child.value(3),
        });
        // The item lists (child.children) are display fodder — not parsed
        // (header note).
      } else if (key === 'clear') {
        // The reference clears the ranged list (Trade.cpp:51-52); the pin's
        // file carries no `clear`, so this branch has no data to exercise.
        for (let i = commodities.length - 1; i >= 0; --i)
          if (!commodities[i].special) commodities.splice(i, 1);
      } else {
        onWarn?.(`commodities.txt: skipping unrecognized attribute "${key}" (line ${child.lineNumber})`);
      }
    }
  }
  return commodities;
}

let commoditiesPromise: Promise<Commodity[]> | null = null;

// Load the commodity registry — memoized like the other data loaders; a
// failed attempt does not poison later ones.
export function loadCommodities(onWarn?: (message: string) => void): Promise<Commodity[]> {
  if (!commoditiesPromise) {
    const promise = (async () => {
      const text = await fetchText(COMMODITIES_URL);
      return parseCommodities(parseData(text, { onWarn }), onWarn);
    })();
    promise.catch(() => { commoditiesPromise = null; });
    commoditiesPromise = promise;
  }
  return commoditiesPromise;
}