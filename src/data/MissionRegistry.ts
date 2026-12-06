// The whole-tree mission and conversation registry — the gap-#8 loader.
//
// The reference loads every data/**/*.txt at startup and dispatches each
// top-level node by key into global registries (UniverseObjects.cpp:37-77,
// 364-741): `mission` nodes into GameData::Missions() (:497-502), `conversation`
// nodes into GameData::Conversations() (:417-422); an `overwrite` node clears
// the next node's prior definition (:390-394, :738-739); `disable mission`
// marks names for NeverOffer() (:116-127, :718-735). Every mission and
// conversation in every file is resident for the whole game.
//
// This build's reduction, measured (2026-12-06, the #8 report): the tree
// carries 204 .txt files, but only 85 of them hold a top-level `mission`
// (83 files, 2347 missions) or a named `conversation` (18 files, 54 stock
// defs) node; the manifest below is that union plus data/substitutions.txt —
// the global text-replacement file (no mission/conversation nodes, but its
// top-level `substitutions` node feeds the merged map the reference builds,
// UniverseObjects.cpp:675-679). The other 118 files hold keys the registries
// do not dispatch (ships, outfits, systems, planets, phrases, fleets, news,
// events, ...), which load through their own loaders. The registry loads the
// 86, memoized like the other data loaders; the reference's whole-tree scan
// is the superset, and nothing it reads from a mission/conversation file is
// missed.
//
// The nodes are held raw (DataNode) and the missions are parsed per run —
// the pool's existing pattern (MissionData.ts: the condition sets bind to the
// player's live conditions store, so a new pilot or a restored save re-parses).
// Parse memoization is the fetch+parse of the files; the per-run pass walks
// the resident nodes.

import { parseData } from './DataParser';
import type { DataNode } from './DataNode';
import { fetchText } from './fetchText';

// The files the registry dispatches — the measured union of the 83 mission
// files and the 18 conversation files (header above), plus the global
// substitutions.txt. Sorted, the order the reference's recursive listing
// yields; later files override earlier ones the way the reference's load
// order does (UniverseObjects.cpp:50-61).
export const REGISTRY_FILES = [
  'data/_deprecated/deprecated events.txt',
  'data/_deprecated/deprecated outfits.txt',
  'data/_ui/flight checks.txt',
  'data/avgi/avgi 0 first contact.txt',
  'data/avgi/avgi culture conversations.txt',
  'data/avgi/avgi events.txt',
  'data/avgi/avgi jobs.txt',
  'data/avgi/avgi side missions.txt',
  'data/avgi/windjammers.txt',
  'data/bunrodea/bunrodea missions.txt',
  'data/coalition/coalition culture conversations.txt',
  'data/coalition/coalition jobs.txt',
  'data/coalition/coalition missions.txt',
  'data/coalition/heliarch intro.txt',
  'data/coalition/lunarium intro.txt',
  'data/drak/drak culture conversations.txt',
  'data/drak/drak missions.txt',
  'data/gegno/gegno I corroboration.txt',
  'data/gegno/gegno intro missions.txt',
  'data/gegno/gegno jobs.txt',
  'data/globals.txt',
  'data/hai/hai culture conversations.txt',
  'data/hai/hai jobs.txt',
  'data/hai/hai missions.txt',
  'data/hai/unfettered 0 prologue.txt',
  'data/hai/unfettered jobs.txt',
  'data/hai/unfettered side missions.txt',
  'data/human/boarding missions.txt',
  'data/human/campaign events.txt',
  'data/human/culture conversations.txt',
  'data/human/deep jobs.txt',
  'data/human/deep missions.txt',
  'data/human/dirt belt jobs.txt',
  'data/human/far north jobs.txt',
  'data/human/free worlds 0 prologue.txt',
  'data/human/free worlds 1 start.txt',
  'data/human/free worlds 2 middle.txt',
  'data/human/free worlds 3 checkmate.txt',
  'data/human/free worlds 3 reconciliation.txt',
  'data/human/free worlds 4 epilogue.txt',
  'data/human/free worlds side plots.txt',
  'data/human/free worlds war jobs.txt',
  'data/human/frontier jobs.txt',
  'data/human/human missions.txt',
  'data/human/intro missions.txt',
  'data/human/jobs.txt',
  'data/human/kestrel.txt',
  'data/human/message buoys.txt',
  'data/human/near earth jobs.txt',
  'data/human/paradise world jobs.txt',
  'data/human/pirate jobs.txt',
  'data/human/post-war reactions.txt',
  'data/human/rim jobs.txt',
  'data/human/south jobs.txt',
  'data/human/syndicate jobs.txt',
  'data/incipias/incipias first contact.txt',
  'data/incipias/tace mesa.txt',
  'data/kahet/aberrant missions.txt',
  'data/kahet/kahet missions.txt',
  'data/korath/korath culture conversations.txt',
  'data/korath/korath jobs.txt',
  'data/korath/korath missions.txt',
  'data/pug/pug missions.txt',
  'data/quarg/quarg missions.txt',
  'data/quarg/quarg.txt',
  'data/remnant/remnant 1 introduction.txt',
  'data/remnant/remnant 2 cognizance.txt',
  'data/remnant/remnant 2 side missions.txt',
  'data/remnant/remnant events.txt',
  'data/remnant/remnant jobs.txt',
  'data/rulei/rulei.txt',
  'data/sheragi/archaeology missions.txt',
  'data/starts.txt',
  'data/substitutions.txt',
  'data/successors/successor 1 prologue.txt',
  'data/successors/successor 2 ghosts aqrabe.txt',
  'data/successors/successor 2 ghosts myurej.txt',
  'data/successors/successor 2 ghosts.txt',
  'data/successors/successor culture conversations.txt',
  'data/successors/successor jobs.txt',
  'data/successors/successor side missions.txt',
  'data/wanderer/wanderer jobs.txt',
  'data/wanderer/wanderer missions.txt',
  'data/wanderer/wanderers middle.txt',
  'data/wanderer/wanderers start.txt',
  'data/wanderer/wanderers.txt',
];

// The resident registry: the raw nodes the per-run pool parses from.
export interface MissionRegistry {
  // name → the mission's node, in load order. The reference's Set is a
  // std::map — iteration is by name (byte order), and the registry's readers
  // (CreateMissions, PlayerInfo.cpp:4849) iterate in that order; the pool
  // orders by name at build (buildMissionPool sorts).
  missions: Map<string, DataNode>;
  // The stock conversations, by name (the 54 named defs across the 18 files
  // measured). A mission action's `conversation "<name>"` resolves here
  // tree-wide (MissionAction.cpp:94-97).
  conversations: Map<string, DataNode>;
  // `disable mission "<name>"` (UniverseObjects.cpp:718-735) — the names
  // NeverOffer() is called on after loading (:122-124).
  neverOffer: Set<string>;
  // The top-level `substitutions` nodes of every file, in load order — the
  // reference merges them into one GameData text-replacement map
  // (UniverseObjects.cpp:675-679; TextReplacements). The pool evaluates their
  // conditional variants per run, like the intro file's today.
  substitutionNodes: DataNode[];
}

// Pure parse: dispatch one parsed file's top-level nodes into the registry.
// The `overwrite` flag governs the next node only (UniverseObjects.cpp:390-394,
// 738-739). A mission name loaded twice without overwrite is the reference's
// "Duplicate definition" case (Mission.cpp:155-163): the first definition
// stands, the second warns and is skipped. A conversation name loaded twice
// has no duplicate guard in the reference (Conversation::Load appends) — no
// data duplicate exists at this pin (measured: 54 names, 0 dups); this build
// keeps the first and warns, the pool's prior behavior.
export function parseRegistryFile(root: DataNode, registry: MissionRegistry, onWarn?: (message: string) => void): void {
  let overwrite = false;
  for (const node of root.children) {
    const key = node.tokenOr(0);
    if (key === 'overwrite') {
      overwrite = true;
      continue;
    }
    const hasValue = node.getSize() >= 2;
    if (key === 'mission' && hasValue) {
      const name = node.token(1);
      if (registry.missions.has(name) && !overwrite) {
        onWarn?.(`duplicate definition of mission "${name}" (line ${node.lineNumber}) — first definition kept`);
      } else {
        registry.missions.set(name, node);
      }
    } else if (key === 'conversation' && hasValue) {
      const name = node.token(1);
      if (registry.conversations.has(name) && !overwrite) {
        onWarn?.(`duplicate conversation "${name}" (line ${node.lineNumber}) — first definition kept`);
      } else {
        registry.conversations.set(name, node);
      }
    } else if (key === 'disable' && node.getSize() >= 2) {
      // `disable mission "<name>"...` (UniverseObjects.cpp:718-735): the
      // names on the line (from token 2) and in child nodes. The other
      // disableable classes (event, person) are valid keywords but have no
      // registry here — skipped silently; anything else is the reference's
      // "invalid use" trace.
      const category = node.token(1);
      if (category === 'mission') {
        if (overwrite) registry.neverOffer.clear();
        for (let i = 2; i < node.getSize(); ++i) registry.neverOffer.add(node.token(i));
        for (const child of node.children)
          if (child.getSize() >= 1) registry.neverOffer.add(child.token(0));
      } else if (category !== 'event' && category !== 'person') {
        onWarn?.(`invalid use of keyword "disable" for class "${category}" (line ${node.lineNumber})`);
      }
    } else if (key === 'substitutions' && node.hasChildren()) {
      if (overwrite) registry.substitutionNodes.length = 0;
      registry.substitutionNodes.push(node);
    }
    // Every other top-level key belongs to another registry (ships, outfits,
    // systems, planets, phrases, ...) or is skipped by the reference too.
    overwrite = false;
  }
}

// Pure parse: build a registry from parsed file roots, in the given order.
export function buildMissionRegistry(roots: DataNode[], onWarn?: (message: string) => void): MissionRegistry {
  const registry: MissionRegistry = {
    missions: new Map(),
    conversations: new Map(),
    neverOffer: new Set(),
    substitutionNodes: [],
  };
  for (const root of roots) parseRegistryFile(root, registry, onWarn);
  return registry;
}

let registryPromise: Promise<MissionRegistry> | null = null;

// Load the whole-tree registry, memoized: the 85 manifest files are fetched
// and parsed once; a failed attempt does not poison later ones (the pattern
// the other data loaders use).
export function loadMissionRegistry(onWarn?: (message: string) => void): Promise<MissionRegistry> {
  if (!registryPromise) {
    const promise = (async () => {
      const roots: DataNode[] = [];
      const texts = await Promise.all(REGISTRY_FILES.map(url => fetchText(url)));
      for (const text of texts) roots.push(parseData(text, { onWarn }));
      return buildMissionRegistry(roots, onWarn);
    })();
    promise.catch(() => { if (registryPromise === promise) registryPromise = null; });
    registryPromise = promise;
  }
  return registryPromise;
}