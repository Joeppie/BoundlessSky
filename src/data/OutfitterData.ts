// The outfitter loader — fetches and parses the outfit/shop data for the
// given outfitters (whatever the landing planet names — the planet's own
// `outfitters` list is the source of truth, never a hardcoded shop).
//
// The outfit catalog (outfits.txt, weapons.txt, engines.txt, power.txt — the
// files the reference's outfitter sells), the outfitter's stock (from
// sales.txt), and the category order (categories.txt). Buying installs the
// outfit on the owned ship (src/game/PlayerInfo.ts buyOutfit); selling pays
// the depreciated value (src/game/Depreciation.ts).

import { parseData } from './DataParser';
import type { DataNode } from './DataNode';
import { fetchText } from './fetchText';
import { parseOutfit, type Outfit } from '../game/Outfit';
import { isEdenOutfitter } from '../game/Eden';

// The pinned fallback order — the categories.txt "outfit" list at the pinned
// reference (v0.11.4, data/categories.txt:41-53). The real source is the file
// (loadOutfitCategories below); this only stands in if the fetch fails.
export const OUTFIT_CATEGORIES = ['Guns', 'Turrets', 'Secondary Weapons', 'Ammunition', 'Systems', 'Power', 'Engines', 'Hand to Hand', 'Unique', 'Minerals', 'Special', 'Licenses'];

const CATEGORIES_URL = 'data/categories.txt';

let categoriesPromise: Promise<string[]> | null = null;

// The outfit category display order — categories.txt (the reference's outfit
// CategoryList). Memoized; the pinned fallback above stands in on failure.
export function loadOutfitCategories(onWarn?: (message: string) => void): Promise<string[]> {
  if (!categoriesPromise) {
    const promise = (async () => {
      try {
        const text = await fetchText(CATEGORIES_URL);
        const root = parseData(text, { onWarn });
        for (const node of root.children) {
          if (node.tokenOr(0) !== 'category' || node.tokenOr(1) !== 'outfit') continue;
          const names = node.children.map(child => child.tokenOr(0)).filter(Boolean);
          if (names.length > 0) return names;
        }
        onWarn?.('categories.txt has no "outfit" category node — using pinned order');
      } catch (err) {
        onWarn?.(`categories.txt failed to load — using pinned order (${err instanceof Error ? err.message : err})`);
      }
      return [...OUTFIT_CATEGORIES];
    })();
    // A failed attempt must not poison later attempts — the next call refetches.
    promise.catch(() => { categoriesPromise = null; });
    categoriesPromise = promise;
  }
  return categoriesPromise;
}

// Parse one sales.txt root node into a stock set of bare outfit names for the
// outfitters named in `names`. Throws a clear error when a name is missing.
export function parseOutfitterStockSet(salesNode: DataNode, names: string[]): Set<string> {
  const stockSet = new Set<string>();
  for (const name of names) {
    const node = salesNode.children.find(n => n.tokenOr(0) === 'outfitter' && n.tokenOr(1) === name);
    if (!node) throw new Error(`outfitter "${name}" not found in sales.txt`);
    for (const entry of node.children) {
      if (entry.getSize() !== 1) continue;
      stockSet.add(entry.tokens[0]);
    }
  }
  return stockSet;
}

// Group a catalog by category for the given stock names, in the categories.txt
// display order (Guns → Licenses), with unlisted categories after.
export function groupStockByCategory(
  catalog: Map<string, Outfit>,
  stockSet: Set<string>,
  categories: string[] = OUTFIT_CATEGORIES,
): Map<string, Outfit[]> {
  const grouped = new Map<string, Outfit[]>();
  for (const outfit of catalog.values()) {
    if (!stockSet.has(outfit.name)) continue;
    const category = outfit.category || 'Other';
    if (!grouped.has(category)) grouped.set(category, []);
    grouped.get(category)!.push(outfit);
  }
  const ordered = new Map<string, Outfit[]>();
  for (const category of categories) {
    if (grouped.has(category)) ordered.set(category, grouped.get(category)!);
  }
  for (const [category, outfits] of grouped) {
    if (!ordered.has(category)) ordered.set(category, outfits);
  }
  return ordered;
}

const OUTFIT_URLS = [
  'data/human/outfits.txt',
  'data/human/weapons.txt',
  'data/human/engines.txt',
  'data/human/power.txt',
];
const SALES_URL = 'data/human/sales.txt';

let catalogPromise: Promise<Map<string, Outfit>> | null = null;

// The same memoized catalog the outfitter loads (all four outfit files).
export function loadOutfitCatalog(onWarn?: (message: string) => void): Promise<Map<string, Outfit>> {
  return loadCatalog(onWarn);
}

async function loadCatalog(onWarn?: (message: string) => void): Promise<Map<string, Outfit>> {
  if (!catalogPromise) {
    const promise = (async () => {
      const texts = await Promise.all(OUTFIT_URLS.map(u => fetchText(u)));
      const catalog = new Map<string, Outfit>();
      for (const [text, url] of texts.map((t, i) => [t, OUTFIT_URLS[i]] as const)) {
        const root = parseData(text, { onWarn });
        for (const node of root.children) {
          if (node.tokenOr(0) !== 'outfit') continue;
          const outfit = parseOutfit(node, onWarn);
          if (!outfit.name) continue;
          if (catalog.has(outfit.name)) {
            onWarn?.(`duplicate outfit "${outfit.name}" in ${url} — skipped`);
            continue;
          }
          catalog.set(outfit.name, outfit);
        }
      }
      return catalog;
    })();
    promise.catch(() => { if (catalogPromise === promise) catalogPromise = null; });
    catalogPromise = promise;
  }
  return catalogPromise;
}

async function loadSales(onWarn?: (message: string) => void): Promise<DataNode> {
  const text = await fetchText(SALES_URL);
  return parseData(text, { onWarn });
}

// Resolve the outfitters named in `names` to their outfits (union, in
// category order, deduped). Throws a clear error when a name is missing.
//
// Eden Outfitter (SPEC-0047) resolves ahead of the sales.txt lookup: the
// debug test world's outfitter sells the entire outfit catalog, which no
// sales.txt entry carries.
export async function loadOutfitterStock(
  outfitterNames: string[],
  onWarn?: (message: string) => void,
): Promise<Map<string, Outfit[]>> {
  if (outfitterNames.some(isEdenOutfitter)) return loadEdenOutfitStock(onWarn);
  const [catalog, salesNode, categories] = await Promise.all([
    loadCatalog(onWarn),
    loadSales(onWarn),
    loadOutfitCategories(onWarn),
  ]);
  const stockSet = parseOutfitterStockSet(salesNode, outfitterNames);
  return groupStockByCategory(catalog, stockSet, categories);
}

// The Eden Outfitter's stock (SPEC-0047 REQ-0047.3): the entire outfit
// catalog, in catalog order grouped by category — the stock IS the catalog,
// mirroring the shipyard's full-catalog stock (buildEdenShipyardStock,
// src/game/Eden.ts). The loader lives here, not in Eden.ts, because the stock
// builds from this module's catalog and category machinery; the name and
// predicate stay in Eden.ts.
export async function loadEdenOutfitStock(
  onWarn?: (message: string) => void,
): Promise<Map<string, Outfit[]>> {
  const [catalog, categories] = await Promise.all([
    loadCatalog(onWarn),
    loadOutfitCategories(onWarn),
  ]);
  return groupStockByCategory(catalog, new Set(catalog.keys()), categories);
}
