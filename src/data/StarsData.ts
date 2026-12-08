// The stars loader — fetches and parses the reference's "stars.txt" for the
// mass of stars and planets (the mass of a star is the orbital period of every
// planet in its system; the mass of a planet is the orbital period of its
// moons) and the habitable distance of the star sprites (the reference's
// StellarObjectSpriteData::HabitableDistance — a system's habitable distance
// sums its star sprites', which feeds the hyperspace extra arrival distance,
// SPEC-0005). The result is memoized — the file is static world data.
//
// The reference's universe data has two relevant sections:
//   star "star/g5"        — with a "mass" line (star mass) and a "habitable"
//     line (the star sprite's habitable distance)
//   "planet mass" 60295.185 — followed by a list of "planet/..." sprite lines
//     (planet masses).
// Both feed StellarObjectSpriteData in the reference (Mass() and
// HabitableDistance()); only the star nodes carry a habitable line, so a
// planet sprite's habitable distance is 0.

import { parseData } from './DataParser';
import type { DataNode } from './DataNode';
import { fetchText } from './fetchText';

const STARS_URL = 'data/stars.txt';

export interface StarMasses {
  // Sprite name → mass (e.g. "star/g5" → 3906.25). Both stars and planets.
  masses: Map<string, number>;
  // Star sprite name → habitable distance (e.g. "star/g5" → 625). Only the
  // star nodes of stars.txt carry one; a sprite absent from this map has a
  // habitable distance of 0 (the reference's StellarObjectSpriteData default).
  habitable: Map<string, number>;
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

// Parse the masses and star-sprite habitable distances out of a stars.txt
// root node. Pure — exported for tests.
export function parseStarMasses(root: DataNode): StarMasses {
  const masses = new Map<string, number>();
  const habitable = new Map<string, number>();
  for (const node of root.children) {
    const key = node.tokenOr(0);
    if (key === 'star') {
      const sprite = node.tokenOr(1);
      if (!sprite) continue;
      let mass: number | null = null;
      let habitableDistance: number | null = null;
      for (const child of node.children) {
        const childKey = child.tokenOr(0);
        if (childKey === 'mass') {
          const n = Number(child.tokenOr(1));
          if (Number.isFinite(n) && n > 0) mass = n;
        } else if (childKey === 'habitable') {
          // The reference reads the raw value with no positivity guard
          // (StellarObjectSpriteData.cpp:47-48); a non-numeric token reads 0,
          // which the map simply does not store (an absent sprite is 0).
          const n = Number(child.tokenOr(1));
          if (Number.isFinite(n)) habitableDistance = n;
        }
      }
      if (mass !== null) masses.set(sprite, mass);
      if (habitableDistance !== null) habitable.set(sprite, habitableDistance);
    } else if (key === 'planet mass') {
      const n = Number(node.tokenOr(1));
      if (!Number.isFinite(n) || n <= 0) continue;
      for (const child of node.children) {
        const sprite = child.tokenOr(0);
        if (sprite && !sprite.startsWith('//')) masses.set(sprite, n);
      }
    }
  }
  return { masses, habitable };
}

export async function loadStarMasses(onWarn?: (message: string) => void): Promise<StarMasses> {
  const root = await loadStarsFile(onWarn);
  return parseStarMasses(root);
}
