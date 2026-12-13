// The departure flight check conversations — data/_ui/flight checks.txt, the
// five conversations PlanetPanel::TakeOffIfReady pops when a ship blocks the
// takeoff ("flight check: " + the check — Ship.cpp:1650-1690's error strings;
// ConversationPanel.cpp:84-87 substitutes the checked ship's <ship>/<model>).
//
// The memoized loader follows MissionData.ts's file-load pattern: a failed
// attempt must not poison later ones — the next call refetches.

import { parseData } from './DataParser';
import type { DataNode } from './DataNode';
import { fetchText } from './fetchText';

const FLIGHT_CHECKS_URL = 'data/_ui/flight checks.txt';

let flightChecksPromise: Promise<Map<string, DataNode>> | null = null;

// Pure parse: every top-level `conversation` node, keyed by its name.
// Exported so tests can feed the real file in.
export function parseFlightCheckConversations(root: DataNode): Map<string, DataNode> {
  const conversations = new Map<string, DataNode>();
  for (const node of root.children) {
    if (node.tokenOr(0) !== 'conversation') continue;
    const name = node.tokenOr(1);
    if (name) conversations.set(name, node);
  }
  return conversations;
}

export async function loadFlightCheckConversations(
  onWarn?: (message: string) => void,
): Promise<Map<string, DataNode>> {
  if (!flightChecksPromise) {
    const promise = (async () => {
      const text = await fetchText(FLIGHT_CHECKS_URL);
      return parseFlightCheckConversations(parseData(text, { onWarn }));
    })();
    promise.catch(() => {
      if (flightChecksPromise === promise) flightChecksPromise = null;
    });
    flightChecksPromise = promise;
  }
  return flightChecksPromise;
}