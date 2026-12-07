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
//   - `raid "<fleet>" [min attraction] [max attraction]` — the raid fleets
//     (RaidFleet.cpp:34), sent when the government is the player's enemy;
//   - the four hail phrase keys (`"friendly hail"` and friends,
//     Government.cpp:505-512), `language` (:521-522) and `send untranslated
//     hails` (:523-524) — the hail pools and their gates, read by
//     src/game/Hails.ts.

import { parseData } from './DataParser';
import type { DataNode } from './DataNode';
import { fetchText } from './fetchText';

// One raid-fleet entry: the fleet, and the attraction band it spawns in
// (the reference's defaults apply only to an absent token: min 2, max 0 —
// RaidFleet.cpp:45-47; a max of 0 means no ceiling, PlayerInfo.cpp:1569).
export interface RaidFleetDef {
  name: string;
  minAttraction: number;
  maxAttraction: number;
}

export interface GovernmentInfo {
  name: string;
  // The name shown to the player (the government's own name when unset).
  displayName: string;
  initialPlayerReputation: number;
  defaultAttitude: number;
  attitudeToward: Map<string, number>;
  raidFleets: RaidFleetDef[];
  // The four hail phrase names (Government.cpp:505-512 — `"friendly hail"`,
  // `"friendly disabled hail"`, `"hostile hail"`, `"hostile disabled hail"`):
  // the government's ambient/direct hail pools. Government::GetHail
  // (Government.cpp:705-716) picks one by Politics::IsEnemy and the ship's
  // disabled state, and renders it ("" when the government states none).
  // Optional so the test fixtures that build GovernmentInfo literals need not
  // carry them; parseGovernmentNode always sets them.
  friendlyHail?: string;
  friendlyDisabledHail?: string;
  hostileHail?: string;
  hostileDisabledHail?: string;
  // The government's language (Government.cpp:521-522, `language "X"`) — the
  // gate HailPanel.cpp:63 and CanSendHail (Ship.cpp:2020-2021) consult: a
  // ship whose government speaks a language the player does not know cannot
  // communicate (unless the government sends untranslated hails).
  language?: string;
  // `send untranslated hails` (Government.cpp:471-472, :523-524): the
  // government's hail reaches the player even across the language gate —
  // CanSendHail's allowUntranslated arm (Ship.cpp:2020-2021), the ambient
  // path's rule (Engine.cpp:2163).
  sendUntranslatedHails?: boolean;
}

const GOVERNMENTS_URL = 'data/governments.txt';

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
      // The first number is the minimum attraction, the second the maximum
      // (RaidFleet.cpp:45-47); the defaults — min 2, max 0 — apply only to
      // an absent token, a stated value is used as-is, and a non-numeric
      // token reads as 0 (DataNode.cpp:121-131).
      const attraction = (index: number, fallback: number): number => {
        if (child.getSize() <= index) return fallback;
        const token = child.tokenOr(index);
        const value = Number(token);
        if (!Number.isFinite(value)) {
          onWarn?.(`government "${gov.name}": raid "${name}" attraction "${token}" is not a number (line ${child.lineNumber}); reading 0`);
          return 0;
        }
        return value;
      };
      gov.raidFleets.push({
        name,
        minAttraction: attraction(2, 2),
        maxAttraction: attraction(3, 0),
      });
    } else if (key === 'friendly hail') {
      // The four hail phrase names (Government.cpp:505-512) — the reference
      // resolves each through GameData::Phrases().Get at load; the phrase
      // registry (src/data/PhraseData.ts) holds the whole tree, so the name
      // resolves there when a hail is drawn (src/game/Hails.ts).
      gov.friendlyHail = child.tokenOr(1);
    } else if (key === 'friendly disabled hail') {
      gov.friendlyDisabledHail = child.tokenOr(1);
    } else if (key === 'hostile hail') {
      gov.hostileHail = child.tokenOr(1);
    } else if (key === 'hostile disabled hail') {
      gov.hostileDisabledHail = child.tokenOr(1);
    } else if (key === 'language') {
      gov.language = child.tokenOr(1);
    } else if (key === 'send untranslated hails') {
      gov.sendUntranslatedHails = true;
    }
    // swizzle / color / confusion / fine / bribe / the bribe- and tribute-
    // hail keys: not read (no bribery, fines or tribute in this milestone —
    // docs/LIMITS.md).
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