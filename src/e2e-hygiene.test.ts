// Repo-hygiene gate — not a parity test. SPEC-0028 (specs/0028-e2e-tier-laws.md).
//
// Why this file exists: the e2e tier is the minutes-scale piece of the
// verification layer (the full-suite-on-every-merge shape is the mitigation
// record in archean-blueprint-tools/docs/TEST-PYRAMID.md, adopted here as
// SPEC-0028). The laws that keep the tier from re-inflating are review-checked
// in general, but four of them have a mechanical shape, and this test is that
// shape — it rides the two gates every change set already must pass:
// `npx vitest run` before committing, conformance R2 before merging.
//
// What it enforces (the spec's own scenario list):
//   REQ-0028.1  every e2e test carries a `// e2e-tier because:` comment.
//   REQ-0028.4  no default device matrix across specs; the device-usage
//               count outside e2e/mobile.spec.ts ratchets down.
//   REQ-0028.5  the fixed-wait count per spec file ratchets down against the
//               baseline docs/E2E-INVENTORY.md records.
//   REQ-0028.6  the inventory lists every spec file and every test; no stale
//               entry names a file that does not exist.
//   REQ-0028.7  tier tags are valid and match the inventory; `npm run
//               e2e:fast` exists; the Playwright config and the conformance
//               script copy carry no narrowing of `npx playwright test`.
//
// What it does NOT enforce (the process half, review-checked): REQ-0028.2
// (flakes migrate, not heal), REQ-0028.3 (retirement lands with its
// replacement), REQ-0028.11 (the debug accessor stays typed). The R9
// hash-lock of scripts/conformance.sh against the stack copy is conformance
// itself; this test only checks the repo-side half — that no narrowing was
// added around the bare `npx playwright test` call.
//
// Honest limits: the ratchets count text, not intent — a fixed wait hidden
// behind a helper still counts, and a device pattern inside a string still
// counts. Both failure modes are visible in the named file and are fixed by
// editing the code or, for a legitimate premise gate, the inventory number
// in the same commit (the ratchet only goes down).

import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const E2E_DIR = join(ROOT, 'e2e');
const INVENTORY = join(ROOT, 'docs', 'E2E-INVENTORY.md');

// The mutation sandbox (.stryker-tmp) may hold neither e2e/ nor docs/; the
// checks skip there instead of failing the run (the specs-numbering shape).
const hasTree = (() => {
  try {
    return readdirSync(E2E_DIR).length > 0 && existsSync(INVENTORY);
  } catch {
    return false;
  }
})();

function specFiles(): string[] {
  return readdirSync(E2E_DIR).filter((f) => f.endsWith('.spec.ts')).sort();
}

// The test titles in a spec file, in order, with their preceding line (the
// placement of the `// e2e-tier because:` comment is checked against it).
function testEntries(text: string): { title: string; prev: string }[] {
  const lines = text.split('\n');
  const out: { title: string; prev: string }[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const m = lines[i].match(/^\s*test\('((?:[^'\\]|\\.)*)'/);
    if (!m) continue;
    out.push({ title: m[1].replace(/\\'/g, "'"), prev: i > 0 ? lines[i - 1].trim() : '' });
  }
  return out;
}

function countFixedWaits(text: string): number {
  return (text.match(/waitForTimeout\(/g) ?? []).length + (text.match(/setTimeout\(resolve/g) ?? []).length;
}

const DEVICE_PATTERNS = ['hasTouch', 'isMobile', 'devices[', 'setViewportSize', 'viewport:', 'touch-controls'];
function countDeviceUses(text: string): number {
  let n = 0;
  for (const line of text.split('\n')) {
    if (line.trimStart().startsWith('//')) continue; // comments are not uses
    for (const p of DEVICE_PATTERNS) {
      let i = 0;
      while ((i = line.indexOf(p, i)) !== -1) {
        n += 1;
        i += p.length;
      }
    }
  }
  return n;
}

// The inventory's tier-map rows: file -> {tier, tests, waits, device}.
function inventoryRows(): Map<string, { tier: string; tests: number; waits: number; device: number }> {
  const rows = new Map<string, { tier: string; tests: number; waits: number; device: number }>();
  for (const line of readFileSync(INVENTORY, 'utf8').split('\n')) {
    const m = line.match(/^\| (\S+\.spec\.ts) \| (fast|full) \| (\d+) \| (\d+) \| (\d+) \| .+ \|$/);
    if (m) rows.set(m[1], { tier: m[2], tests: Number(m[3]), waits: Number(m[4]), device: Number(m[5]) });
  }
  return rows;
}

describe.skipIf(!hasTree)('e2e hygiene (SPEC-0028)', () => {
  it('every e2e test carries a // e2e-tier because: comment (REQ-0028.1)', () => {
    const missing: string[] = [];
    for (const f of specFiles()) {
      for (const { title, prev } of testEntries(readFileSync(join(E2E_DIR, f), 'utf8'))) {
        if (!prev.includes('// e2e-tier because:')) missing.push(`${f}: "${title}"`);
      }
    }
    expect(missing, 'every test names the property that binds it to a browser').toEqual([]);
  });

  it('the inventory lists every spec file, every test, and no stale entry (REQ-0028.6)', () => {
    const inventory = readFileSync(INVENTORY, 'utf8');
    const rows = inventoryRows();
    const files = specFiles();
    const unlisted = files.filter((f) => !rows.has(f));
    const stale = [...rows.keys()].filter((f) => !files.includes(f));
    expect(unlisted, 'spec files missing from the tier map').toEqual([]);
    expect(stale, 'tier-map rows naming files that do not exist').toEqual([]);
    const missingTitles: string[] = [];
    for (const f of files) {
      for (const { title } of testEntries(readFileSync(join(E2E_DIR, f), 'utf8'))) {
        if (!inventory.includes(title)) missingTitles.push(`${f}: "${title}"`);
      }
    }
    expect(missingTitles, 'tests missing from the inventory').toEqual([]);
  });

  it('tier tags are valid, match the inventory, and e2e:fast exists (REQ-0028.7)', () => {
    const rows = inventoryRows();
    const errors: string[] = [];
    const fastFiles: string[] = [];
    for (const f of specFiles()) {
      const first = readFileSync(join(E2E_DIR, f), 'utf8').split('\n', 1)[0].trim();
      if (first !== '// tier: fast' && first !== '// tier: full') {
        errors.push(`${f}: first line reads "${first}" — expected "// tier: fast" or "// tier: full"`);
        continue;
      }
      const tier = first === '// tier: fast' ? 'fast' : 'full';
      if (tier === 'fast') fastFiles.push(f);
      const row = rows.get(f);
      if (!row) continue; // the completeness check above names it
      if (row.tier !== tier) errors.push(`${f}: tagged ${tier} but the inventory tier map says ${row.tier}`);
      const actual = testEntries(readFileSync(join(E2E_DIR, f), 'utf8')).length;
      if (row.tests !== actual) errors.push(`${f}: the inventory says ${row.tests} tests, the file holds ${actual}`);
    }
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
    const fast = pkg.scripts['e2e:fast'];
    if (!fast || !fast.includes('playwright test') || !fast.includes('// tier: fast')) {
      errors.push('package.json has no "e2e:fast" script selecting the "// tier: fast" tag');
    }
    expect(errors).toEqual([]);
    expect(fastFiles.length, 'at least one fast-tier spec').toBeGreaterThan(0);
  });

  it('the fixed-wait ratchet holds against the inventory baselines (REQ-0028.5)', () => {
    const rows = inventoryRows();
    const errors: string[] = [];
    for (const f of specFiles()) {
      const row = rows.get(f);
      if (!row) continue;
      const actual = countFixedWaits(readFileSync(join(E2E_DIR, f), 'utf8'));
      if (actual > row.waits) {
        errors.push(
          `${f}: ${actual} fixed waits, baseline ${row.waits} — poll the evidence instead, ` +
            'or mark the wait a premise gate by raising the inventory number in the same commit',
        );
      } else if (actual < row.waits) {
        errors.push(`${f}: ${actual} fixed waits, baseline ${row.waits} — lower the inventory number (the ratchet only goes down)`);
      }
    }
    expect(errors).toEqual([]);
  });

  it('no default device matrix; device usage outside mobile.spec.ts ratchets down (REQ-0028.4)', () => {
    const config = readFileSync(join(ROOT, 'playwright.config.ts'), 'utf8');
    const narrowing: string[] = [];
    if (/projects\s*:/.test(config)) narrowing.push('playwright.config.ts defines a projects matrix');
    if (/devices/.test(config)) narrowing.push('playwright.config.ts references playwright devices');
    expect(narrowing, 'the config never narrows the suite to a device matrix').toEqual([]);

    const rows = inventoryRows();
    const errors: string[] = [];
    for (const f of specFiles()) {
      if (f === 'mobile.spec.ts') continue; // the device-law spec carries the device assertions
      const row = rows.get(f);
      if (!row) continue;
      const actual = countDeviceUses(readFileSync(join(E2E_DIR, f), 'utf8'));
      if (actual > row.device) {
        errors.push(`${f}: ${actual} device uses, baseline ${row.device} — device usage outside e2e/mobile.spec.ts only goes down; a new device assertion belongs to the spec that owns the device-specific law (REQ-0028.4)`);
      } else if (actual < row.device) {
        errors.push(`${f}: ${actual} device uses, baseline ${row.device} — lower the inventory number (the ratchet only goes down)`);
      }
    }
    expect(errors).toEqual([]);
  });

  it('the merge gate stays whole repo-side (REQ-0028.7, REQ-0028.10)', () => {
    const conformance = readFileSync(join(ROOT, 'scripts', 'conformance.sh'), 'utf8');
    const narrowed = conformance
      .split('\n')
      .filter((line) => line.includes('playwright test') && /--grep|--project|--filter|\.spec\.ts/.test(line));
    expect(narrowed, "R3 stays a bare `npx playwright test` — narrowing is the stack track's change (REQ-0028.10)").toEqual([]);
  });
});
