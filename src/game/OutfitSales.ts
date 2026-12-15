// The trading screen's sell-the-hold flows — the reference's TradingPanel
// split, sell execution and confirm message, as pure functions over the
// player (SPEC-0043):
//
//   - the split (TradingPanel.cpp:126-127 — the hold's MinablesSizePrecise /
//     OutfitsSizePrecise): the carried outfits mass by mass, divided by the
//     harvesting.txt "minable" attribute;
//   - SellOutfitsOrMinables (TradingPanel.cpp:344-358): every carried outfit
//     of the chosen kind goes — the depreciated value lands in the account,
//     the units move to the buy-back stock with their record days (the
//     reference prices through FleetDepreciation().Value; our cargo entries
//     carry the acquisition day, so each entry prices at its own day,
//     src/game/Depreciation.ts), and the hold loses them;
//   - OutfitSalesMessage (TradingPanel.cpp:360-408), reduced to plain text:
//     one kind of item reads "Sell N units of <name> for <credits>?"; several
//     kinds read the tons line plus one line per kind (the reference lists at
//     most 15 and folds the rest).
//
// The screen (src/ui/TradingScreen.ts) renders and keys these; the mass
// lookup is the app's injected outfitMassOf with the harvest registry behind
// it, the same fallback the screen carried before the extraction.

import type { PlayerInfo } from './PlayerInfo';
import type { HarvestOutfit } from '../data/MinablesData';
import { CreditString, MassString } from '../util/Format';
import { sellValue } from './Depreciation';

// The mass one unit of the outfit carries — the app's injected lookup first,
// the harvest registry behind it (the reference's outfit mass, Outfit::Mass).
function massOf(player: PlayerInfo, harvestOutfits: Map<string, HarvestOutfit>, name: string): number {
  return player.outfitMassOf?.(name) ?? harvestOutfits.get(name)?.mass ?? 0;
}

// The hold's minable / non-minable outfit totals (TradingPanel.cpp:126-127):
// the carried count × mass of every outfit name, divided by the "minable"
// attribute of the harvest registry.
export function outfitCargoSplit(
  player: PlayerInfo,
  harvestOutfits: Map<string, HarvestOutfit>,
): { minables: number; outfits: number } {
  let minables = 0;
  let outfits = 0;
  for (const [name, entries] of player.cargo.serialize()) {
    const count = entries.reduce((sum, e) => sum + e.count, 0);
    if (!count) continue;
    const mass = massOf(player, harvestOutfits, name);
    if (harvestOutfits.get(name)?.minable) minables += count * mass;
    else outfits += count * mass;
  }
  return { minables, outfits };
}

// SellOutfitsOrMinables (TradingPanel.cpp:344-358): every carried outfit of
// the chosen kind goes — the depreciated value (each entry at its own
// acquisition day) lands in the account, the units move to the buy-back
// stock with their record days, the hold loses them.
export function sellOutfitsOrMinables(
  player: PlayerInfo,
  harvestOutfits: Map<string, HarvestOutfit>,
  sellMinables: boolean,
): void {
  const day = player.today();
  const manifest = player.cargo.serialize();
  for (const [name, entries] of manifest) {
    const isMinable = harvestOutfits.get(name)?.minable ?? false;
    if (sellMinables !== isMinable) continue;
    const count = entries.reduce((sum, e) => sum + e.count, 0);
    if (!count) continue;
    const cost = harvestOutfits.get(name)?.cost ?? 0;
    let value = 0;
    for (const entry of entries) {
      if (!entry.count) continue;
      value += sellValue(cost, entry.boughtDay, day) * entry.count;
      player.addStock(name, entry.count, entry.boughtDay);
    }
    player.cargo.remove(name, count);
    player.account.credits += value;
  }
}

// OutfitSalesMessage (TradingPanel.cpp:360-408), reduced to plain text: one
// kind of item reads "Sell N units of <name> for <credits>?"; several kinds
// read the tons line plus one line per kind (the reference lists at most 15
// and folds the rest). Null when the hold carries nothing of the kind.
export function salesMessage(
  player: PlayerInfo,
  harvestOutfits: Map<string, HarvestOutfit>,
  sellMinables: boolean,
): string | null {
  const day = player.today();
  const kinds: { name: string; count: number; value: number; tons: number }[] = [];
  for (const [name, entries] of player.cargo.serialize()) {
    const isMinable = harvestOutfits.get(name)?.minable ?? false;
    if (sellMinables !== isMinable) continue;
    const count = entries.reduce((sum, e) => sum + e.count, 0);
    if (!count) continue;
    const cost = harvestOutfits.get(name)?.cost ?? 0;
    let value = 0;
    for (const entry of entries) value += sellValue(cost, entry.boughtDay, day) * entry.count;
    kinds.push({ name, count, value, tons: count * massOf(player, harvestOutfits, name) });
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