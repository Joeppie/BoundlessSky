// The stars loader — fetches and parses the reference's "stars.txt" for the
// mass of stars and planets (the mass of a star is the orbital period of every
// planet in its system; the mass of a planet is the orbital period of its
// moons). The result is memoized — the file is static world data.
//
// The reference's universe data has two relevant sections:
//   star "star/g5"        — with a "mass" line (star mass)
//   "planet mass" 60295.185 — followed by a list of "planet/..." sprite lines
//     (planet masses).
// Both feed StellarObjectSpriteData::Mass() in the reference.

import { parseData } from './DataParser';
import type { DataNode } from './DataNode';
import { fetchText } from './fetchText';

const STARS_URL = '/content/data/stars.txt';

export interface StarMasses {
  // Sprite name → mass (e.g. "star/g5" → 3906.25). Both stars and planets.
  masses: Map<string, number>;
}

let starsPromise: Promise<DataNode> | null = null;

function loadStarsFile(onWarn?: (message: string) => void): Promise<DataNode> {
  if (!starsPromise) {
    const promise = (async () => {
      const text = await fetchText(STARS_URL);
      return parseData(text, { onWarn });
    })();
    promise.catch(() => { if (starsPromise === promise) starsPromise = null; });
    starsPromise = promise;
  }
  return starsPromise;
}

// Parse the masses out of a stars.txt root node. Pure — exported for tests.
export function parseStarMasses(root: DataNode): StarMasses {
  const masses = new Map<string, number>();
  for (const node of root.children) {
    const key = node.tokenOr(0);
    if (key === 'star') {
      const sprite = node.tokenOr(1);
      if (!sprite) continue;
      let mass: number | null = null;
      for (const child of node.children) {
        const childKey = child.tokenOr(0);
        if (childKey === 'mass') {
          const n = Number(child.tokenOr(1));
          if (Number.isFinite(n) && n > 0) mass = n;
        }
      }
      if (mass !== null) masses.set(sprite, mass);
    } else if (key === 'planet mass') {
      const n = Number(node.tokenOr(1));
      if (!Number.isFinite(n) || n <= 0) continue;
      for (const child of node.children) {
        const sprite = child.tokenOr(0);
        if (sprite && !sprite.startsWith('//')) masses.set(sprite, n);
      }
    }
  }
  return { masses };
}

export async function loadStarMasses(onWarn?: (message: string) => void): Promise<StarMasses> {
  const root = await loadStarsFile(onWarn);
  return parseStarMasses(root);
}
