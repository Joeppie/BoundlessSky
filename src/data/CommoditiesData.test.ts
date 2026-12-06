// The commodity registry and the per-system trade lines — the economy loop's
// data side, against the real reference files (the JobBoard/Cargo pattern):
//
//   - data/commodities.txt's single `trade` node (Trade.cpp:26-56): the 22
//     commodities, the isSpecial split (Size < 4, Trade.cpp:33) — the 10
//     ranged (tradeable, the price ranges the trading panel's level bar
//     reads) and the 12 special (never traded), in file order.
//   - the `trade "<commodity>" <base>` lines of map systems.txt (System.cpp:
//     421-422 → Price::SetBase, :1297-1301): 480 of the 685 systems carry
//     them (4800 lines, measured 2026-12-06 — every trading system carries
//     its 10 ranged commodities), spot values against "1 Axis"
//     (map systems.txt:99-126).

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from './DataParser.ts';
import { parseCommodities } from './CommoditiesData.ts';
import { parseSystem } from '../game/System.ts';

const COMMODITIES_FILE = 'endless-sky/data/commodities.txt';
const SYSTEMS_FILE = 'endless-sky/data/map systems.txt';

const commoditiesRoot = parseData(readFileSync(COMMODITIES_FILE, 'utf8'));
const systemsRoot = parseData(readFileSync(SYSTEMS_FILE, 'utf8'));

describe('the commodity registry (data/commodities.txt, Trade::Load)', () => {
  const commodities = parseCommodities(commoditiesRoot);

  it('parses all 22 commodities', () => {
    expect(commodities).toHaveLength(22);
  });

  it('splits the 10 ranged from the 12 special (isSpecial = Size < 4)', () => {
    const ranged = commodities.filter(c => !c.special);
    const special = commodities.filter(c => c.special);
    expect(ranged).toHaveLength(10);
    expect(special).toHaveLength(12);
    // The file order is the trading panel's row order (Trade.cpp inserts at
    // the list end).
    expect(ranged.map(c => c.name)).toEqual([
      'Food', 'Clothing', 'Metal', 'Plastic', 'Equipment',
      'Medical', 'Industrial', 'Electronics', 'Heavy Metals', 'Luxury Goods',
    ]);
    expect(special.map(c => c.name)).toEqual([
      'Garbage', 'Construction', 'Illegal Substances', 'Highly Illegal Substances',
      'Illegal Cargo', 'Highly Illegal Cargo', 'void sprite parts', 'Military',
      'Ship Systems', 'Ship Alloys', 'frozen aid', 'flames aid',
    ]);
  });

  it('reads the price ranges (Food 100-600 … Luxury Goods 920-1520)', () => {
    const byName = new Map(commodities.map(c => [c.name, c]));
    expect(byName.get('Food')).toMatchObject({ low: 100, high: 600 });
    expect(byName.get('Clothing')).toMatchObject({ low: 140, high: 440 });
    expect(byName.get('Metal')).toMatchObject({ low: 190, high: 590 });
    expect(byName.get('Plastic')).toMatchObject({ low: 240, high: 540 });
    expect(byName.get('Equipment')).toMatchObject({ low: 330, high: 730 });
    expect(byName.get('Medical')).toMatchObject({ low: 430, high: 930 });
    expect(byName.get('Industrial')).toMatchObject({ low: 520, high: 920 });
    expect(byName.get('Electronics')).toMatchObject({ low: 590, high: 890 });
    expect(byName.get('Heavy Metals')).toMatchObject({ low: 610, high: 1310 });
    expect(byName.get('Luxury Goods')).toMatchObject({ low: 920, high: 1520 });
    // The specials carry no range.
    for (const special of commodities.filter(c => c.special)) {
      expect(special.low).toBe(0);
      expect(special.high).toBe(0);
    }
  });
});

describe('the per-system trade lines (map systems.txt, System.cpp:421-422)', () => {
  it('480 of the 685 systems carry trade lines — 4800 in all', () => {
    const systems = systemsRoot.children.filter(n => n.tokenOr(0) === 'system');
    expect(systems).toHaveLength(685);
    let tradingSystems = 0;
    let tradeLines = 0;
    for (const node of systems) {
      const lines = node.children.filter(c => c.tokenOr(0) === 'trade');
      if (lines.length) tradingSystems += 1;
      tradeLines += lines.length;
    }
    expect(tradingSystems).toBe(480);
    expect(tradeLines).toBe(4800);
  });

  it('every trading system carries all 10 ranged commodities', () => {
    const ranged = parseCommodities(commoditiesRoot).filter(c => !c.special).map(c => c.name);
    for (const node of systemsRoot.children) {
      if (node.tokenOr(0) !== 'system') continue;
      const lines = node.children.filter(c => c.tokenOr(0) === 'trade');
      if (!lines.length) continue;
      expect(lines.map(l => l.tokenOr(1)).sort()).toEqual([...ranged].sort());
    }
  });

  it('parses "1 Axis"\'s bases (map systems.txt:117-126)', () => {
    const node = systemsRoot.children.find(
      n => n.tokenOr(0) === 'system' && n.tokenOr(1) === '1 Axis',
    )!;
    const system = parseSystem(node);
    const byCommodity = new Map(system.trade.map(t => [t.commodity, t.base]));
    expect(byCommodity.get('Clothing')).toBe(251);
    expect(byCommodity.get('Electronics')).toBe(831);
    expect(byCommodity.get('Equipment')).toBe(469);
    expect(byCommodity.get('Food')).toBe(231);
    expect(byCommodity.get('Heavy Metals')).toBe(1241);
    expect(byCommodity.get('Industrial')).toBe(767);
    expect(byCommodity.get('Luxury Goods')).toBe(1135);
    expect(byCommodity.get('Medical')).toBe(777);
    expect(byCommodity.get('Metal')).toBe(520);
    expect(byCommodity.get('Plastic')).toBe(384);
  });

  it('a system\'s parsed trade lines match its file lines (Rutilicus, :28572)', () => {
    // Rutilicus — the intro's home system, an unquoted name (the file
    // carries 151 quoted + 534 unquoted system names). The parse must agree
    // with the file's line count, and the trading systems all carry their
    // 10 ranged commodities.
    const node = systemsRoot.children.find(
      n => n.tokenOr(0) === 'system' && n.tokenOr(1) === 'Rutilicus',
    )!;
    const system = parseSystem(node);
    const fileLines = node.children.filter(c => c.tokenOr(0) === 'trade').length;
    expect(fileLines).toBe(10);
    expect(system.trade.length).toBe(fileLines);
    expect(system.trade.map(t => t.commodity)).toContain('Food');
  });

  it('a repeated commodity resets its base (the reference\'s map assignment)', () => {
    const root = parseData(`
system Test
	trade Food 231
	trade "Heavy Metals" 1241
	trade Food 300
`);
    const system = parseSystem(root.children[0]!);
    expect(system.trade).toEqual([
      { commodity: 'Food', base: 300 },
      { commodity: 'Heavy Metals', base: 1241 },
    ]);
  });

  it('a trade line shorter than three tokens is skipped silently', () => {
    // System.cpp:421's `child.Size() >= 3` condition simply does not match.
    const root = parseData('system Test\n\ttrade Food\n');
    const warnings: string[] = [];
    const system = parseSystem(root.children[0]!, { onWarn: (m) => warnings.push(m) });
    expect(system.trade).toEqual([]);
    expect(warnings).toEqual([]);
  });
});