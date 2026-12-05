// The governments — the reference's Government (endless-sky/source/
// Government.cpp/.h) parsed from `data/governments.txt`: the display name,
// the player's initial reputation with it, its attitude toward the other
// governments (the attitude matrix behind Politics::IsEnemy), and the raid
// fleets it sends when the player is its enemy.
//
// What a government node carries (Government.cpp Load):
//   - `"display name"` — the name shown to the player;
//   - `"player reputation"` — the player's initial reputation with it
//     (Politics::Reset seeds every government from this; "Pirate" is -10, so
//     a fresh pilot is its enemy from the first day);
//   - `"attitude toward"` — a block of `"Government" value` lines, the
//     attitude matrix;
//   - `default attitude` — the attitude used where the matrix is silent;
//   - `raid "<fleet>" [max attraction] [min attraction]` — the raid fleets
//     (RaidFleet.cpp:34), sent when the government is the player's enemy.

import { parseData } from './DataParser';
import type { DataNode } from './DataNode';
import { fetchText } from './fetchText';

// One raid-fleet entry: the fleet, and the attraction band it spawns in
// (the reference's defaults: max 2, min 0 — RaidFleet.cpp:45-47).
export interface RaidFleetDef {
  name: string;
  maxAttraction: number;
  minAttraction: number;
}

export interface GovernmentInfo {
  name: string;
  // The name shown to the player (the government's own name when unset).
  displayName: string;
  initialPlayerReputation: number;
  defaultAttitude: number;
  attitudeToward: Map<string, number>;
  raidFleets: RaidFleetDef[];
}

const GOVERNMENTS_URL = '/content/data/governments.txt';

// Pure parse: one `government` node. Exported so tests can feed the real file
// in.
export function parseGovernmentNode(node: DataNode, onWarn?: (message: string) => void): GovernmentInfo {
  const gov: GovernmentInfo = {
    name: node.tokenOr(1),
    displayName: node.tokenOr(1),
    initialPlayerReputation: 0,
    defaultAttitude: 0,
    attitudeToward: new Map(),
    raidFleets: [],
  };
  for (const child of node.children) {
    const key = child.tokenOr(0);
    if (key === 'display name') {
      gov.displayName = child.tokenOr(1) || gov.name;
    } else if (key === 'player reputation') {
      const n = Number(child.tokenOr(1));
      if (Number.isFinite(n)) gov.initialPlayerReputation = n;
    } else if (key === 'default attitude') {
      const n = Number(child.tokenOr(1));
      if (Number.isFinite(n)) gov.defaultAttitude = n;
    } else if (key === 'attitude toward') {
      for (const grand of child.children) {
        const target = grand.tokenOr(0);
        const value = Number(grand.tokenOr(1));
        if (!target || !Number.isFinite(value)) {
          onWarn?.(`government "${gov.name}": bad attitude line (line ${grand.lineNumber})`);
          continue;
        }
        gov.attitudeToward.set(target, value);
      }
    } else if (key === 'raid') {
      const name = child.tokenOr(1);
      if (!name) {
        onWarn?.(`government "${gov.name}": raid line with no fleet (line ${child.lineNumber})`);
        continue;
      }
      const maxAttraction = child.getSize() >= 3 ? Number(child.tokenOr(2)) || 2 : 2;
      const minAttraction = child.getSize() >= 4 ? Number(child.tokenOr(3)) || 0 : 0;
      gov.raidFleets.push({ name, maxAttraction, minAttraction });
    }
    // swizzle / color / confusion / fine / bribe / hails: not read (no bribery,
    // fines or hail phrases in this milestone).
  }
  return gov;
}

let governmentsPromise: Promise<Map<string, GovernmentInfo>> | null = null;

// Load every government, memoized; a failed attempt does not poison later
// ones (the same bounded-fetch pattern as the other loaders).
export function loadGovernments(onWarn?: (message: string) => void): Promise<Map<string, GovernmentInfo>> {
  if (!governmentsPromise) {
    const promise = (async () => {
      const text = await fetchText(GOVERNMENTS_URL);
      const root = parseData(text, { onWarn });
      const governments = new Map<string, GovernmentInfo>();
      for (const node of root.children) {
        if (node.tokenOr(0) !== 'government') continue;
        const gov = parseGovernmentNode(node, onWarn);
        if (gov.name) governments.set(gov.name, gov);
      }
      return governments;
    })();
    promise.catch(() => { if (governmentsPromise === promise) governmentsPromise = null; });
    governmentsPromise = promise;
  }
  return governmentsPromise;
}