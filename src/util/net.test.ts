import { describe, it, expect } from 'vitest';
import { mirrorUrl } from './net';

// mirrorUrl is the mirror-fallback key (src/util/net.ts): it decides which
// URLs get the raw.githubusercontent.com second chance when the CDN's cache
// stays poisoned. The network paths themselves are verified by the live
// smoke test, not here.

describe('mirrorUrl', () => {
  it('maps a jsDelivr content URL of the reference repo to raw.githubusercontent.com', () => {
    expect(
      mirrorUrl('https://cdn.jsdelivr.net/gh/endless-sky/endless-sky@v0.11.4/data/map systems.txt'),
    ).toBe('https://raw.githubusercontent.com/endless-sky/endless-sky/v0.11.4/data/map systems.txt');
  });

  it('keeps the tag carried by the CDN URL', () => {
    expect(
      mirrorUrl('https://cdn.jsdelivr.net/gh/endless-sky/endless-sky@v0.11.3/images/ship/x.png'),
    ).toBe('https://raw.githubusercontent.com/endless-sky/endless-sky/v0.11.3/images/ship/x.png');
  });

  it('returns null for the dev middleware, other repos, and other hosts', () => {
    expect(mirrorUrl('/content/data/starts.txt')).toBeNull();
    expect(mirrorUrl('http://127.0.0.1:8899/content/data/starts.txt')).toBeNull();
    expect(mirrorUrl('https://cdn.jsdelivr.net/gh/other/repo@v1/file.png')).toBeNull();
    expect(mirrorUrl('https://example.com/file.png')).toBeNull();
  });
});