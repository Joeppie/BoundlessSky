// The trading screen's sell-the-hold flows (SPEC-0043) — the reference's
// TradingPanel split (:126-127), SellOutfitsOrMinables execution (:344-358)
// and OutfitSalesMessage (:360-408), walked headless against the real data:
// harvesting.txt for the minable side (Silicon — mass 1, cost 400, the
// minable tag), human/outfits.txt for a non-minable outfit (Small Bunk
// Room — mass 3, cost 20000).

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import { parseHarvestOutfits } from '../data/MinablesData.ts';
import { PlayerInfo } from './PlayerInfo.ts';
import { outfitCargoSplit, sellOutfitsOrMinables, salesMessage } from './OutfitSales.ts';
import { sellValue } from './Depreciation.ts';
import { CreditString, MassString } from '../util/Format.ts';

// The real harvesting.txt's outfits — the minable tag's source.
const HARVESTING = parseHarvestOutfits(parseData(readFileSync('endless-sky/data/harvesting.txt', 'utf8')));
const SILICON = HARVESTING.get('Silicon')!;

function freshPlayer(): PlayerInfo {
  // No date: today() reads 0, so an entry bought "today" prices at full
  // value (the depreciation grace period).
  const player = new PlayerInfo();
  player.outfitMassOf = (name) => HARVESTING.get(name)?.mass ?? 0;
  return player;
}

describe('outfitCargoSplit (TradingPanel.cpp:126-127)', () => {
  it('divides the carried mass by the minable attribute', () => {
    const player = freshPlayer();
    player.cargo.add('Silicon', 3, 0);
    // Small Bunk Room is not in the harvest registry — the outfits side.
    player.outfitMassOf = (name) => name === 'Small Bunk Room' ? 3 : HARVESTING.get(name)?.mass ?? 0;
    player.cargo.add('Small Bunk Room', 1, 0);

    expect(outfitCargoSplit(player, HARVESTING)).toEqual({ minables: 3, outfits: 3 });
  });

  it('reads zero for an empty hold', () => {
    expect(outfitCargoSplit(freshPlayer(), HARVESTING)).toEqual({ minables: 0, outfits: 0 });
  });
});

describe('sellOutfitsOrMinables (TradingPanel.cpp:344-358)', () => {
  it('sells the minables at their depreciated value into the buy-back stock', () => {
    const player = freshPlayer();
    player.cargo.add('Silicon', 3, 0);
    player.outfitMassOf = (name) => HARVESTING.get(name)?.mass ?? 0;

    sellOutfitsOrMinables(player, HARVESTING, true);

    expect(player.account.credits).toBe(sellValue(SILICON.cost, 0, 0) * 3);
    expect(player.stockCount('Silicon')).toBe(3);
    expect(player.stock.get('Silicon')).toEqual([0, 0, 0]);
    expect(player.cargo.get('Silicon')).toBe(0);
  });

  it('leaves the other kind alone', () => {
    const player = freshPlayer();
    player.cargo.add('Silicon', 2, 0);
    player.outfitMassOf = (name) => name === 'Small Bunk Room' ? 3 : HARVESTING.get(name)?.mass ?? 0;
    player.cargo.add('Small Bunk Room', 1, 0);

    sellOutfitsOrMinables(player, HARVESTING, true);

    expect(player.cargo.get('Silicon')).toBe(0);
    expect(player.cargo.get('Small Bunk Room')).toBe(1);
    expect(player.stockCount('Small Bunk Room')).toBe(0);

    sellOutfitsOrMinables(player, HARVESTING, false);

    expect(player.cargo.get('Small Bunk Room')).toBe(0);
    expect(player.stockCount('Small Bunk Room')).toBe(1);
  });
});

describe('salesMessage (TradingPanel.cpp:360-408)', () => {
  it('reads one kind as a unit line', () => {
    const player = freshPlayer();
    player.cargo.add('Silicon', 3, 0);
    const message = salesMessage(player, HARVESTING, true);
    expect(message).toBe(
      `Sell 3 units of Silicon for ${CreditString(sellValue(SILICON.cost, 0, 0) * 3)}?`,
    );
  });

  it('reads several kinds as the tons line plus one line per kind', () => {
    const player = freshPlayer();
    player.cargo.add('Silicon', 3, 0);
    player.cargo.add('Iron', 2, 0);
    const message = salesMessage(player, HARVESTING, true);
    const lines = message!.split('\n');
    const total = (sellValue(SILICON.cost, 0, 0) * 3) + (sellValue(HARVESTING.get('Iron')!.cost, 0, 0) * 2);
    expect(lines[0]).toBe(
      `Sell ${MassString(5)} of special commodities for ${CreditString(total)}?`,
    );
    // The lines list the kinds by count, highest value first.
    expect(lines.slice(1).sort()).toEqual(['2 Iron', '3 Silicon'].sort());
  });

  it('reads null when the hold carries nothing of the kind', () => {
    const player = freshPlayer();
    player.cargo.add('Silicon', 1, 0);
    expect(salesMessage(player, HARVESTING, false)).toBeNull();
    expect(salesMessage(freshPlayer(), HARVESTING, true)).toBeNull();
  });
});