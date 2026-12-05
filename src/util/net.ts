// Bounded retry + mirror fallback for content fetches.
//
// The Pages build pulls data, images and sounds from a public CDN (jsDelivr
// serving the pinned reference tag). That CDN occasionally returns a poisoned
// cache entry — a 403 or 5xx that may outlive any retry budget. So every
// fetch gets a few retries with backoff, and when those exhaust on a
// transient failure, one attempt at the mirror: the same pinned tree served
// straight from GitHub (raw), which has not been through the CDN cache.
//
// A timeout is never retried and never mirrored: the bounded wait expiring
// is the signal the error states are built on (the shipyard's error +
// Retry), and prolonging it would hide the failure instead of reporting it.
// A genuine 404 is not retried either — the mirror would agree.

const RETRY_STATUSES = new Set([403, 408, 425, 429, 500, 502, 503, 504]);
const BACKOFF_MS = [500, 1_500, 3_500];

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Connection-level failures (reset, DNS hiccup) are transient and retried;
// a timeout is the caller's own bounded wait expiring and is not.
function isTransientError(err: unknown): boolean {
  return err instanceof TypeError;
}

// The reference repo straight from GitHub — the mirror of last resort. Only
// jsDelivr URLs of this repo map to it; anything else returns null.
const CDN_URL = /^https:\/\/cdn\.jsdelivr\.net\/gh\/endless-sky\/endless-sky@([^/]+)\/(.*)$/;

export function mirrorUrl(url: string): string | null {
  const m = CDN_URL.exec(url);
  return m ? `https://raw.githubusercontent.com/endless-sky/endless-sky/${m[1]}/${m[2]}` : null;
}

function makeTimeout(timeoutMs?: number): {
  controller: AbortController | null;
  timer: ReturnType<typeof setTimeout> | null;
} {
  if (!timeoutMs) return { controller: null, timer: null };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return { controller, timer };
}

// Fetch with bounded retries, then the mirror. A non-ok response that is not
// retryable is returned as-is (the caller keeps its own error message). A
// non-ok response that exhausts the retry budget is mirrored once; if the
// mirror cannot be reached, the primary's last response stands.
export async function fetchWithRetry(
  url: string,
  opts: { timeoutMs?: number } = {},
): Promise<Response> {
  let lastResponse: Response | null = null;
  let lastErr: unknown = null;
  for (let attempt = 0; attempt <= BACKOFF_MS.length; attempt += 1) {
    if (attempt > 0) await delay(BACKOFF_MS[attempt - 1]);
    const { controller, timer } = makeTimeout(opts.timeoutMs);
    try {
      const response = await fetch(url, { credentials: 'omit', signal: controller?.signal });
      if (response.ok || !RETRY_STATUSES.has(response.status)) return response;
      lastResponse = response;
      lastErr = null;
    } catch (err) {
      if (!isTransientError(err)) throw err;
      lastErr = err;
      lastResponse = null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  // The retry budget is exhausted on transient failures. One attempt at the
  // mirror decides; if it cannot be reached, the primary's last failure stands.
  const mirror = mirrorUrl(url);
  if (mirror) {
    const { controller, timer } = makeTimeout(opts.timeoutMs);
    try {
      return await fetch(mirror, { credentials: 'omit', signal: controller?.signal });
    } catch {
      // Mirror unreachable — fall through to the primary's last failure.
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  if (lastResponse) return lastResponse;
  throw lastErr ?? new Error(`fetch ${url} failed`);
}

// Load an image with the same bounded retries and mirror fallback. Resolves
// false only when every attempt failed; a lost sprite is not fatal, so the
// boolean keeps the caller's progress counting.
export function loadImageWithRetry(src: string): Promise<boolean> {
  return new Promise((resolve) => {
    const attempt = (n: number): void => {
      const img = new Image();
      img.onload = () => resolve(true);
      img.onerror = () => {
        if (n < BACKOFF_MS.length) {
          setTimeout(() => attempt(n + 1), BACKOFF_MS[n]);
          return;
        }
        const mirror = mirrorUrl(src);
        if (!mirror) {
          resolve(false);
          return;
        }
        const fallback = new Image();
        fallback.onload = () => resolve(true);
        fallback.onerror = () => resolve(false);
        fallback.src = mirror;
      };
      img.src = src;
    };
    attempt(0);
  });
}