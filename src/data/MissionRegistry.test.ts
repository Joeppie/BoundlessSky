// The whole-tree mission and conversation registry (gap #8) — the loader that
// replaces the intro pool's source with the reference's GameData::Missions() /
// GameData::Conversations() registries (UniverseObjects.cpp:40-77, 364-741).
//
// The counts here are the measured load (2026-12-06): the tree carries 204
// .txt files, but only 85 hold a top-level `mission` (83 files, 2347 missions)
// or a named `conversation` (18 files, 54 stock defs) node; the manifest adds
// the global substitutions.txt (no mission/conversation nodes, but its
// top-level `substitutions` feeds the merged text-replacement map). The
// registry parses those 86 with zero warnings — no duplicate mission or
// conversation name, no invalid `disable` — the data's integrity signal.
//
// The synthetic cases pin the semantics the data never exercises (measured:
// zero `overwrite`, zero `disable mission`, zero duplicate names at this pin):
// overwrite, disable, the duplicate keep-first rule, and the invalidity
// validation a dangling stock-conversation reference triggers.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from './DataParser';
import type { DataNode } from './DataNode';
import {
  REGISTRY_FILES, buildMissionRegistry, parseRegistryFile,
  type MissionRegistry,
} from './MissionRegistry';
import { buildMissionPool } from './MissionData';
import { ConditionsStore } from '../game/ConditionsStore';

// The real registry, parsed once for the counting tests (the 86 manifest
// files read from the read-only submodule, the way every data test reads it).
function realRegistry(): { registry: MissionRegistry; warnings: string[] } {
  const roots = REGISTRY_FILES.map(f => parseData(readFileSync('endless-sky/' + f, 'utf8')));
  const warnings: string[] = [];
  return { registry: buildMissionRegistry(roots, (m) => warnings.push(m)), warnings };
}

function emptyRegistry(): MissionRegistry {
  return buildMissionRegistry([]);
}

function parse(text: string): DataNode {
  return parseData(text);
}

describe('The whole-tree registry — the measured load', () => {
  const { registry, warnings } = realRegistry();

  it('loads the 86-file manifest with zero parse warnings', () => {
    // The manifest is the union of the 83 mission files and the 18 conversation
    // files plus the global substitutions.txt.
    expect(REGISTRY_FILES.length).toBe(86);
    // A duplicate mission/conversation name, an invalid `disable` or an
    // unrecognized registry node would warn here; the data tree has none.
    expect(warnings).toEqual([]);
  });

  it('holds every mission of the tree, uniquely named', () => {
    expect(registry.missions.size).toBe(2347);
    // The reference's Set is a std::map — unique keys. Every mission node
    // carried a distinct name (a double definition would have warned and kept
    // the first, shrinking the map below the node count).
    expect(registry.missions.size).toBe(2347);
  });

  it('holds the 54 named stock conversations', () => {
    expect(registry.conversations.size).toBe(54);
  });

  it('spreads the missions across the four offer locations', () => {
    const loc: Record<string, number> = {};
    for (const [, node] of registry.missions) {
      let location = 'landing';
      for (const child of node.children) {
        const k = child.tokenOr(0);
        if (k === 'job') location = 'job';
        else if (k === 'shipyard') location = 'shipyard';
        else if (k === 'outfitter') location = 'outfitter';
      }
      loc[location] = (loc[location] ?? 0) + 1;
    }
    expect(loc).toEqual({ landing: 1594, job: 748, shipyard: 4, outfitter: 1 });
  });

  it('carries the government filters the job gates ride on', () => {
    // The source/destination LocationFilter forms: the government gates the
    // 748 job blocks' offers key on (the #6 measurement). Every government
    // filter parses into the registry's missions' filters.
    let srcGov = 0, dstGov = 0, srcFilter = 0, dstFilter = 0;
    for (const [, node] of registry.missions) {
      for (const child of node.children) {
        const k = child.tokenOr(0);
        if (k === 'source' && child.hasChildren()) {
          srcFilter++;
          if ([...child.children].some(c => c.tokenOr(0) === 'government')) srcGov++;
        } else if (k === 'destination' && child.hasChildren()) {
          dstFilter++;
          if ([...child.children].some(c => c.tokenOr(0) === 'government')) dstGov++;
        }
      }
    }
    expect(srcGov).toBe(787);
    expect(dstGov).toBe(414);
    expect(srcFilter).toBe(1216);
    expect(dstFilter).toBe(589);
  });

  it('collects the three files with top-level substitutions', () => {
    // human/intro missions.txt, korath/korath missions.txt and the global
    // substitutions.txt — the reference merges them into one GameData
    // text-replacement map (UniverseObjects.cpp:675-679).
    expect(registry.substitutionNodes.length).toBe(3);
  });

  it('marks nothing never-offer (the data uses no `disable mission`)', () => {
    expect(registry.neverOffer.size).toBe(0);
  });
});

describe('The registry build — overwrite, disable, duplicates', () => {
  // The synthetic semantics the data never exercises (measured: zero
  // overwrite/disable/duplicate at this pin), pinned against the reference's
  // UniverseObjects.cpp load path.

  it('keeps the first of a duplicate mission name and warns', () => {
    const registry = emptyRegistry();
    const warnings: string[] = [];
    // Mission.cpp:155-163 — "Duplicate definition": the second warns, the
    // first stands.
    parseRegistryFile(parse(`
mission "Test"
	source "A"
mission "Test"
	source "B"
`), registry, (m) => warnings.push(m));
    expect(registry.missions.size).toBe(1);
    expect(warnings.length).toBe(1);
    expect(warnings[0]).toContain('duplicate definition of mission "Test"');
    // The first definition's node is the one resident (source "A", not "B").
    const node = registry.missions.get('Test')!;
    const source = node.children.find(c => c.tokenOr(0) === 'source');
    expect(source?.tokenOr(1)).toBe('A');
  });

  it('overwrite replaces the prior definition', () => {
    const registry = emptyRegistry();
    const warnings: string[] = [];
    // UniverseObjects.cpp:390-394, :738-739 — `overwrite` clears the next
    // node's prior definition.
    parseRegistryFile(parse(`
mission "Test"
	source "A"
overwrite
mission "Test"
	source "B"
`), registry, (m) => warnings.push(m));
    expect(registry.missions.size).toBe(1);
    expect(warnings).toEqual([]);
    // The overwritten definition is the resident one (source "B").
    const node = registry.missions.get('Test')!;
    const source = node.children.find(c => c.tokenOr(0) === 'source');
    expect(source?.tokenOr(1)).toBe('B');
  });

  it('disable mission marks the name never-offer', () => {
    const registry = emptyRegistry();
    // UniverseObjects.cpp:718-735 — `disable mission "<name>"...` marks names
    // for NeverOffer() (Mission.cpp:604-607).
    parseRegistryFile(parse(`
disable mission "Test A" "Test B"
`), registry);
    expect(registry.neverOffer.has('Test A')).toBe(true);
    expect(registry.neverOffer.has('Test B')).toBe(true);
  });

  it('disable of a non-mission class is skipped, an unknown class warns', () => {
    const registry = emptyRegistry();
    const warnings: string[] = [];
    // `disable event` / `disable person` are valid keywords with no registry
    // here — skipped silently; anything else is the reference's "invalid use".
    parseRegistryFile(parse(`
disable event "Some Event"
disable person "Some Person"
disable widget "Thing"
`), registry, (m) => warnings.push(m));
    expect(registry.neverOffer.size).toBe(0);
    expect(warnings.length).toBe(1);
    expect(warnings[0]).toContain('widget');
  });

  it('keeps the first of a duplicate conversation name and warns', () => {
    const registry = emptyRegistry();
    const warnings: string[] = [];
    parseRegistryFile(parse(`
conversation "Test Conv"
	\`first\`
conversation "Test Conv"
	\`second\`
`), registry, (m) => warnings.push(m));
    expect(registry.conversations.size).toBe(1);
    expect(warnings.length).toBe(1);
    expect(warnings[0]).toContain('duplicate conversation "Test Conv"');
  });
});

describe('buildMissionPool — the per-run parse of the registry', () => {
  it('parses every mission in byte order and binds conditions to the store', () => {
    const registry = emptyRegistry();
    parseRegistryFile(parse(`
mission "Zulu"
	source "A"
mission "Alpha"
	source "B"
mission "Mike"
	source "C"
`), registry);
    const conditions = new ConditionsStore();
    const pool = buildMissionPool(registry, conditions);
    // The reference's std::map iterates by name (byte order); the pool orders
    // by name at build (buildMissionPool sorts).
    expect(pool.missions.map(m => m.name)).toEqual(['Alpha', 'Mike', 'Zulu']);
    // The mission's source filter parsed (the gap-#8 LocationFilter port).
    const alpha = pool.missions.find(m => m.name === 'Alpha')!;
    expect(alpha.source).toBe('B');
  });

  it('applies the neverOffer flag from `disable mission`', () => {
    const registry = emptyRegistry();
    parseRegistryFile(parse(`
mission "Disabled One"
	source "A"
mission "Enabled One"
	source "B"
disable mission "Disabled One"
`), registry);
    const pool = buildMissionPool(registry, new ConditionsStore());
    const disabled = pool.missions.find(m => m.name === 'Disabled One')!;
    const enabled = pool.missions.find(m => m.name === 'Enabled One')!;
    expect(disabled.neverOffer).toBe(true);
    expect(enabled.neverOffer).toBe(false);
    // A never-offer mission passes canOfferAt as false.
    const conditions = new ConditionsStore();
    expect(disabled.canOfferAt('A', { conditions, hasSpace: () => true, meetsRequirements: () => true })).toBe(false);
  });

  it('evaluates the merged substitutions per run', () => {
    const registry = emptyRegistry();
    parseRegistryFile(parse(`
substitutions
	"<greeting>" "hello"
	"<greeting>" "hi"
		not "formal"
mission "Test"
	source "A"
`), registry);
    const conditions = new ConditionsStore();
    const pool = buildMissionPool(registry, conditions);
    // Later matches override earlier ones (the reference's merge order); the
    // conditional variant applies when it tests. Neither condition is set, so
    // the unconditional "<greeting>" "hello" stands, then the conditional one
    // (not "formal" → true) overrides it with "hi".
    expect(pool.substitutions.get('<greeting>')).toBe('hi');
  });
});

describe('Invalidity validation — the dangling stock-conversation reference', () => {
  // MissionAction.cpp:192-196 — a stock-conversation name the registry does
  // not define validates as "stock conversation", which makes the mission
  // invalid (Mission.cpp:719-721). An invalid mission is never offered (the
  // reference's load path drops it, PlayerInfo.cpp:3966-3970).

  it('a mission whose on-offer conversation dangles is invalid', () => {
    const registry = emptyRegistry();
    parseRegistryFile(parse(`
mission "Dangling Offer"
	source "A"
	on offer
		conversation "Does Not Exist"
`), registry);
    const conditions = new ConditionsStore();
    const pool = buildMissionPool(registry, conditions);
    const mission = pool.missions.find(m => m.name === 'Dangling Offer')!;
    expect(mission.invalidReason).toBe('stock conversation');
    // The invalid mission is not offered.
    expect(mission.canOfferAt('A', { conditions, hasSpace: () => true, meetsRequirements: () => true })).toBe(false);
  });

  it('a mission whose on-complete conversation dangles is invalid', () => {
    const registry = emptyRegistry();
    parseRegistryFile(parse(`
mission "Dangling Complete"
	source "A"
	destination "B"
	on complete
		conversation "Also Missing"
`), registry);
    const pool = buildMissionPool(registry, new ConditionsStore());
    const mission = pool.missions.find(m => m.name === 'Dangling Complete')!;
    expect(mission.invalidReason).toBe('stock conversation');
  });

  it('a named conversation the registry defines is valid', () => {
    const registry = emptyRegistry();
    parseRegistryFile(parse(`
conversation "Real Conversation"
	\`hello\`
mission "Valid Offer"
	source "A"
	on offer
		conversation "Real Conversation"
`), registry);
    const pool = buildMissionPool(registry, new ConditionsStore());
    const mission = pool.missions.find(m => m.name === 'Valid Offer')!;
    expect(mission.invalidReason).toBeNull();
    // The stock name resolves through the registry's conversation map.
    expect(mission.onOfferConversation).toBe('Real Conversation');
  });

  it('an inline conversation is always valid (no registry lookup)', () => {
    const registry = emptyRegistry();
    parseRegistryFile(parse(`
mission "Inline Offer"
	source "A"
	on offer
		conversation
			\`inline text\`
`), registry);
    const pool = buildMissionPool(registry, new ConditionsStore());
    const mission = pool.missions.find(m => m.name === 'Inline Offer')!;
    expect(mission.invalidReason).toBeNull();
    expect(mission.onOfferConversation).toBeNull();
    expect(mission.onOfferConversationNode).not.toBeNull();
  });

  it('the real tree validates every mission (no dangling references)', () => {
    // Measured 2026-12-06: zero dangling named conversation references
    // tree-wide — the registry's 54 conversations cover every stock name the
    // 2347 missions cite.
    const { registry } = realRegistry();
    const pool = buildMissionPool(registry, new ConditionsStore());
    const invalid = pool.missions.filter(m => m.invalidReason !== null);
    expect(invalid.map(m => m.name)).toEqual([]);
  });
});

describe('Conversation dispatch — inline vs stock, nested references', () => {
  it('an on-offer stock name and an inline node dispatch to their forms', () => {
    const registry = emptyRegistry();
    parseRegistryFile(parse(`
conversation "Stock Greeting"
	\`stock text\`
mission "Stock"
	source "A"
	on offer
		conversation "Stock Greeting"
mission "Inline"
	source "B"
	on offer
		conversation
			\`inline text\`
`), registry);
    const pool = buildMissionPool(registry, new ConditionsStore());
    const stock = pool.missions.find(m => m.name === 'Stock')!;
    const inline = pool.missions.find(m => m.name === 'Inline')!;
    // The stock form carries the name (resolved tree-wide at display); the
    // inline form carries the node.
    expect(stock.onOfferConversation).toBe('Stock Greeting');
    expect(stock.onOfferConversationNode).toBeNull();
    expect(pool.conversationNodes.get('Stock Greeting')).toBeDefined();
    expect(inline.onOfferConversation).toBeNull();
    expect(inline.onOfferConversationNode).not.toBeNull();
  });

  it('a stock conversation defined in one file dispatches to a mission in another', () => {
    // The registry merges every file's top-level nodes into one map, so a
    // mission's stock-conversation reference resolves across files (the
    // reference's GameData::Conversations() is one tree-wide registry,
    // UniverseObjects.cpp:417-422). Only TOP-LEVEL `conversation "<name>"`
    // nodes register — a nested `conversation` child is part of its parent's
    // structure, not a separate entry (the data's every stock reference is a
    // top-level definition; measured: zero dangling).
    const fileOne = parse(`
conversation "Cross File"
	\`the stock text\`
`);
    const fileTwo = parse(`
mission "Cross Mission"
	source "A"
	on offer
		conversation "Cross File"
`);
    const registry = buildMissionRegistry([fileOne, fileTwo]);
    expect(registry.conversations.has('Cross File')).toBe(true);
    const pool = buildMissionPool(registry, new ConditionsStore());
    const mission = pool.missions.find(m => m.name === 'Cross Mission')!;
    expect(mission.invalidReason).toBeNull();
    expect(mission.onOfferConversation).toBe('Cross File');
    // The display layer resolves the name through the registry's map.
    expect(pool.conversationNodes.get('Cross File')).toBeDefined();
  });

  it('a conversation carrying nested structure registers as one entry', () => {
    // A stock conversation with labels, choices and a nested `conversation`
    // child is ONE registry entry (the nested child is structure, not a
    // separate name) — the mission referencing it resolves to the whole.
    const registry = emptyRegistry();
    parseRegistryFile(parse(`
conversation "Rich"
	\`intro\`
	label "start"
	choice
		\`branch one\`
		conversation "Rich Inner"
		accept
mission "Rich Mission"
	source "A"
	on offer
		conversation "Rich"
`), registry);
    expect(registry.conversations.has('Rich')).toBe(true);
    // "Rich Inner" is a nested child — not a top-level registry entry.
    expect(registry.conversations.has('Rich Inner')).toBe(false);
    const pool = buildMissionPool(registry, new ConditionsStore());
    const mission = pool.missions.find(m => m.name === 'Rich Mission')!;
    expect(mission.invalidReason).toBeNull();
    expect(mission.onOfferConversation).toBe('Rich');
  });
});