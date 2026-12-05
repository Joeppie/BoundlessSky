// Bounded retry for content fetches.
//
// The Pages build pulls data, images and sounds from a public CDN (jsDelivr
// serving the pinned reference tag). That CDN occasionally returns a poisoned
// cache entry — a transient 403 or 5xx that heals within minutes — so every
// fetch gets a few retries with backoff. A genuine 404 (a name the reference
// does not have) is not retried; the caller's own error stands.

const RETRY_STATUSES = new Set([403, 408, 425, 429, 500, 502, 503, 504]);
const BACKOFF_MS = [500, 1_500, 3_500];

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Connection-level failures (reset, DNS hiccup) are transient and retried. A
// timeout is NOT: it is our own bounded wait expiring, and the caller's error
// state must surface promptly — retrying would multiply the wait by the retry
// count instead of telling the user.
function isTransientError(err: unknown): boolean {
  return err instanceof TypeError;
}

// Fetch with bounded retries. A non-ok response that is not retryable — or
// the last attempt's response — is returned so the caller keeps its own error
// message; a failure that exhausts the retries throws the last error.
export async function fetchWithRetry(
  url: string,
  opts: { timeoutMs?: number } = {},
): Promise<Response> {
  let lastErr: unknown = new Error(`fetch ${url} failed`);
  for (let attempt = 0; attempt <= BACKOFF_MS.length; attempt += 1) {
    if (attempt > 0) await delay(BACKOFF_MS[attempt - 1]);
    let controller: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    if (opts.timeoutMs) {
      controller = new AbortController();
      timer = setTimeout(() => controller?.abort(), opts.timeoutMs);
    }
    try {
      const response = await fetch(url, { credentials: 'omit', signal: controller?.signal });
      if (response.ok || !RETRY_STATUSES.has(response.status) || attempt === BACKOFF_MS.length) {
        return response;
      }
      lastErr = new Error(`HTTP ${response.status} for ${url}`);
    } catch (err) {
      if (!isTransientError(err) || attempt === BACKOFF_MS.length) throw err;
      lastErr = err;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  throw lastErr;
}

// Load an image with the same bounded retries — poisoned cache entries hit
// <img> loads too. Resolves false only when every attempt failed; a lost
// sprite is not fatal, so the boolean keeps the caller's progress counting.
export function loadImageWithRetry(src: string): Promise<boolean> {
  return new Promise((resolve) => {
    const attempt = (n: number): void => {
      const img = new Image();
      img.onload = () => resolve(true);
      img.onerror = () => {
        if (n >= BACKOFF_MS.length) resolve(false);
        else setTimeout(() => attempt(n + 1), BACKOFF_MS[n]);
      };
      img.src = src;
    };
    attempt(0);
  });
}