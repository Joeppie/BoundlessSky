// Bounded text fetch — used by the lazily-loaded data files (sales, ships,
// intro missions). Without a timeout a stalled or dead connection leaves the
// caller waiting forever (e.g. a phone on a flaky Tailscale path), so every
// call is bounded and rejections carry a clear message. Transient CDN
// hiccups are retried inside fetchWithRetry (src/util/net.ts).

import { contentUrl } from '../util/content';
import { fetchWithRetry } from '../util/net';

export const FETCH_TIMEOUT_MS = 8_000;

export async function fetchText(url: string, timeoutMs = FETCH_TIMEOUT_MS): Promise<string> {
  // Content-relative URLs resolve against the content base (the dev
  // middleware, or the pinned CDN on the Pages build); absolute URLs pass
  // through untouched.
  if (!/^https?:\/\//.test(url)) url = contentUrl(url);
  let response: Response;
  try {
    response = await fetchWithRetry(url, { timeoutMs });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error(`timed out loading ${url}`);
    }
    throw err;
  }
  if (!response.ok) throw new Error(`could not load ${url} (HTTP ${response.status})`);
  return await response.text();
}