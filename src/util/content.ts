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