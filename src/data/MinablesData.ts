// The harvesting minables loader — fetches and parses the reference's
// "harvesting.txt" for the sprite of each minable (e.g. copper →
// "asteroid/gold/spin"). The system file lists minables by name; placing them
// in the flight view needs the sprite. The file is static world data, so the
// parsed file is memoized.

import { parseData } from './DataParser';
import type { DataNode } from './DataNode';
import { fetchText } from './fetchText';

const MINABLES_URL = '/content/data/harvesting.txt';

export interface MinableInfo {
  // The sprite name (e.g. "asteroid/gold/spin").
  sprite: string;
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

// Pure parse: collect the sprite of every `minable` block. Exported for tests.
export function parseMinables(root: DataNode): Map<string, MinableInfo> {
  const minables = new Map<string, MinableInfo>();
  for (const node of root.children) {
    if (node.tokenOr(0) !== 'minable') continue;
    const name = node.tokenOr(1);
    if (!name) continue;
    for (const child of node.children) {
      if (child.tokenOr(0) === 'sprite') {
        const sprite = child.tokenOr(1);
        if (sprite) minables.set(name, { sprite });
        break;
      }
    }
  }
  return minables;
}

// Load the minables registry — an async function so it can be called from the
// load paths (like stars.txt and planets.txt).
export async function loadMinables(
  onWarn?: (message: string) => void,
): Promise<Map<string, MinableInfo>> {
  const root = await loadHarvestingFile(onWarn);
  return parseMinables(root);
}
