// The harvesting minables loader — fetches and parses the reference's
// "harvesting.txt": the sprite of each minable (e.g. copper →
// "asteroid/gold/spin"), its hull and payload definitions (Minable.cpp:
// 90-127 — the hull lines and the `payload "<Outfit>"` drops the mining
// chain reads, src/game/Harvest.ts), and the harvest OUTFITS the file
// defines alongside them ("Lead", "Silicon", ... — the items flotsam
// carries; measured 2026-12-06: 16 of them, the require gates'
// Silicon/Lead among them). The system file lists minables by name; placing
// them in the flight view needs the sprite. The file is static world data,
// so the parsed file is memoized.

import { parseData } from './DataParser';
import type { DataNode } from './DataNode';
import { fetchText } from './fetchText';

const MINABLES_URL = 'data/harvesting.txt';

// One `payload "<Outfit>" [minDrops] [maxDrops]` line (Minable.cpp:39-68) —
// what a minable drops when its hull goes below 0 (Minable::Move,
// Minable.cpp:265-283): the outfit, the drop-count bounds and the rate the
// binomial draw reads. The defaults are the reference's member initializers
// (Minable.h:47-53): minDrops 0, maxDrops 1, dropRate 0.25, toughness 1.
export interface MinablePayload {
  outfit: string;
  minDrops: number;
  maxDrops: number;
  dropRate: number;
  toughness: number;
}

export interface MinableInfo {
  // The sprite name (e.g. "asteroid/gold/spin").
  sprite: string;
  // The `hull` line (Minable.cpp:103-104); 0 when unset — the placement
  // default (1000) is applied when the instance is created
  // (Minable.cpp:225-226), not at parse.
  hull: number;
  // The `"random hull"` line (Minable.cpp:105-106): the random hull the
  // placement adds on top (Random::Real() × randomHull).
  randomHull: number;
  // The payload lines, in file order.
  payloads: MinablePayload[];
}

// One harvest outfit the file defines (e.g. "Silicon", harvesting.txt:178) —
// the lightweight record the flotsam/cargo path reads: the mass the cargo
// tonnage charges (Outfit::Mass, Flotsam::UnitSize Flotsam.cpp:180-183), the
// cost the trading panel's sell values at (FleetDepreciation().Value,
// TradingPanel.cpp:344-358 — Silicon 400, Lead 900), the optional flotsam
// sprite (Flotsam.cpp:88-93 — the field that usually defines a secondary
// weapon's icon) and the "minable" attribute the trading panel's sell filter
// reads (TradingPanel.cpp:344-350). The full outfit record (description,
// category, ...) is not parsed here — nothing in this build's mining path
// reads them (documented reduction).
export interface HarvestOutfit {
  name: string;
  mass: number;
  cost: number;
  flotsamSprite: string;
  minable: boolean;
}

let minablesPromise: Promise<DataNode> | null = null;

function loadHarvestingFile(onWarn?: (message: string) => void): Promise<DataNode> {
  if (!minablesPromise) {
    const promise = (async () => {
      const text = await fetchText(MINABLES_URL);
      return parseData(text, { onWarn });
    })();
    promise.catch(() => { if (minablesPromise === promise) minablesPromise = null; });
    minablesPromise = promise;
  }
  return minablesPromise;
}

// Pure parse: read one `payload` node (Minable.cpp:39-68). Exported for tests.
export function parseMinablePayload(node: DataNode): MinablePayload {
  const payload: MinablePayload = {
    outfit: node.tokenOr(1),
    minDrops: 0,
    maxDrops: 1,
    dropRate: 0.25,
    toughness: 1,
  };
  if (node.getSize() >= 4) {
    payload.minDrops = Math.max(0, node.value(2));
    payload.maxDrops = Math.max(1, node.value(3));
  } else if (node.getSize() === 3) {
    payload.maxDrops = Math.max(1, node.value(2));
  }
  for (const child of node.children) {
    const key = child.tokenOr(0);
    if (child.getSize() < 2) continue;
    if (key === 'min drops') payload.minDrops = Math.max(0, child.value(1));
    else if (key === 'max drops') payload.maxDrops = Math.max(1, child.value(1));
    else if (key === 'drop rate') payload.dropRate = Math.max(0, Math.min(child.value(1), 1));
    else if (key === 'toughness') payload.toughness = Math.max(1, child.value(1));
  }
  return payload;
}

// Pure parse: collect the sprite, hull and payloads of every `minable`
// block. Exported for tests.
export function parseMinables(root: DataNode): Map<string, MinableInfo> {
  const minables = new Map<string, MinableInfo>();
  for (const node of root.children) {
    if (node.tokenOr(0) !== 'minable') continue;
    const name = node.tokenOr(1);
    if (!name) continue;
    const info: MinableInfo = { sprite: '', hull: 0, randomHull: 0, payloads: [] };
    for (const child of node.children) {
      const key = child.tokenOr(0);
      if (key === 'sprite') {
        const sprite = child.tokenOr(1);
        if (sprite) info.sprite = sprite;
      } else if (key === 'hull') {
        info.hull = child.value(1);
      } else if (key === 'random hull') {
        info.randomHull = child.value(1);
      } else if (key === 'payload') {
        info.payloads.push(parseMinablePayload(child));
      }
    }
    minables.set(name, info);
  }
  return minables;
}

// Pure parse: collect the harvest outfits the file defines. Exported for
// tests.
export function parseHarvestOutfits(root: DataNode): Map<string, HarvestOutfit> {
  const outfits = new Map<string, HarvestOutfit>();
  for (const node of root.children) {
    if (node.tokenOr(0) !== 'outfit') continue;
    const name = node.tokenOr(1);
    if (!name) continue;
    const outfit: HarvestOutfit = { name, mass: 0, cost: 0, flotsamSprite: '', minable: false };
    for (const child of node.children) {
      const key = child.tokenOr(0);
      if (key === 'mass') outfit.mass = child.value(1);
      else if (key === 'cost') outfit.cost = child.value(1);
      else if (key === 'flotsam sprite') outfit.flotsamSprite = child.tokenOr(1);
      else if (key === 'minable') outfit.minable = child.value(1) > 0;
    }
    outfits.set(name, outfit);
  }
  return outfits;
}

// Load the minables registry — an async function so it can be called from the
// load paths (like stars.txt and planets.txt).
export async function loadMinables(
  onWarn?: (message: string) => void,
): Promise<Map<string, MinableInfo>> {
  const root = await loadHarvestingFile(onWarn);
  return parseMinables(root);
}

// Load the harvest-outfit registry (the same memoized file).
export async function loadHarvestOutfits(
  onWarn?: (message: string) => void,
): Promise<Map<string, HarvestOutfit>> {
  const root = await loadHarvestingFile(onWarn);
  return parseHarvestOutfits(root);
}