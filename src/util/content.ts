// The base every content URL resolves against.
//
// Code URLs are content-relative ('data/...', 'images/...', 'sounds/...',
// 'credits.txt'). In dev and preview the vite middleware serves the pinned
// submodule at /content/, so the base is '/content'. The GitHub Pages release
// build sets VITE_CONTENT_BASE at build time to the same pinned content on
// jsDelivr (endless-sky/endless-sky at the submodule's tag), so one URL scheme
// reaches both hosts:
//
//   VITE_CONTENT_BASE=https://cdn.jsdelivr.net/gh/endless-sky/endless-sky@v0.11.4

export const CONTENT_BASE = (import.meta.env.VITE_CONTENT_BASE ?? '/content').replace(/\/+$/, '');

// Resolve a content-relative URL ('images/ship/freighter.png') against the base.
export function contentUrl(rel: string): string {
  return `${CONTENT_BASE}/${rel.replace(/^\/+/, '')}`;
}

// The natural pixel size of a content URL, resolved through an
// HTMLImageElement — the element that carries naturalWidth/naturalHeight. An
// SVG <image> element does not (SPEC-0050 finding 1: the flight view's
// load-time resize read those properties off the SVG image, always got
// undefined, and every body kept its nominal box). Cached per URL: the same
// family serves many elements (a traffic swarm of one hull), and the promise
// resolves {0, 0} on error so a caller keeps its stand-in.
const naturalSizeCache = new Map<string, Promise<{ w: number; h: number }>>();

export function naturalSpriteSize(url: string): Promise<{ w: number; h: number }> {
  let pending = naturalSizeCache.get(url);
  if (!pending) {
    pending = new Promise(resolve => {
      const img = new Image();
      img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
      img.onerror = () => resolve({ w: 0, h: 0 });
      img.src = url;
    });
    naturalSizeCache.set(url, pending);
  }
  return pending;
}

// The frame-0 file spellings of a sprite family, per category.
//
// The reference names a family's files with a blending-mode marker followed
// by the frame number (source/image/ImageFileData.cpp: '-', '=', '+', '^',
// '~'): a still sprite is one file "<name>.png", an animation's frame 0 is
// "<name><marker>0.<ext>" — families spell the frame number with one or two
// digits, and the marker varies per family. In the pinned tree (v0.11.4):
// ship families animate with '-00' (ayym, avgi, astral), '-0' (archon b) or
// '=0' (shuttle); star families beyond the stills are '+.png' (black holes),
// '+0.jpg' (magnetar, smoke ring) or '+.jpg' (black hole 3 and friends);
// animated planet families use '-0' (gateway-active) or '-00' (beryl,
// vajra); asteroid spin fields use '-00', minable flora '^00' (plant and
// friends), the water droplet '^0', and the integral trees are stills. The
// flight view draws frame 0, so each category tries its observed spellings
// in order; a family with none of them draws nothing, matching the reference
// (SpriteSet::Get of an unknown name yields an empty sprite).
//
// The returned paths are content-relative; wrap them with contentUrl().

export function shipSpriteFrame0(name: string): string[] {
  return [
    `images/${name}.png`,
    `images/${name}-00.png`,
    `images/${name}-0.png`,
    `images/${name}=0.png`,
  ];
}

// The thruster flare families (effect/ion flare/tiny and friends) animate
// with per-family markers and frame-0 spellings: '+' with one digit (ion
// flare/tiny+0.png), '+' with two (incipias flare/metallic hydrogen
// large+00.png), '^' (coalition flare/large^0.png). A still flare family
// carries the plain .png. The flight view draws frame 0 (SPEC-0050
// Deviations); the markers are the reference loader's set
// (source/image/ImageFileData.cpp).
export function flareSpriteFrame0(name: string): string[] {
  return [
    `images/${name}.png`,
    `images/${name}+0.png`,
    `images/${name}+00.png`,
    `images/${name}^0.png`,
  ];
}

export function starSpriteFrame0(name: string): string[] {
  return [
    `images/${name}.png`,
    `images/${name}+.png`,
    `images/${name}+0.jpg`,
    `images/${name}+.jpg`,
  ];
}

export function planetSpriteFrame0(name: string): string[] {
  return [
    `images/${name}.png`,
    `images/${name}-0.png`,
    `images/${name}-00.png`,
  ];
}

export function asteroidSpriteFrame0(name: string): string[] {
  return [
    `images/${name}-00.png`,
    `images/${name}.png`,
    `images/${name}^00.png`,
    `images/${name}^0.png`,
  ];
}