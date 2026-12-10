// Repo-hygiene gate — not a parity test, not ported from the reference.
//
// Why this file exists (docs/feedback-log.md, 2026-12-10): three duplicate
// spec numbers reached commit in two days — 0020 (boarding-parley vs
// stop-order), 0022 (stop-order vs cornerhud-css), 0025 (flight-info vs
// target-lock). The colliding files carry different names, so git merges
// them cleanly — no conflict, no error — and no machine check looked:
// conformance has no spec-uniqueness rule, and the suite had no
// specs-hygiene test. A reviewer caught all three; the machinery caught
// none, and each catch cost a renumber that rippled through every
// citation (REQ ids, code comments, tests, DESIGN/PARITY rows, the review
// artifact, e2e) and left a renumber commit on main.
//
// This test is the machinery. It rides the two gates every change set
// already must pass — `npx vitest run` before committing, conformance R2
// (`npm run conformance:full`) before merging to main — so a tree holding
// two specs under one number is red before it can merge. All three
// historical collisions were visible in the committing tree (each second
// branch already had main's file in its history — git ls-tree of 11041df,
// 2102028 and a873bc2 shows both files of the pair); the merge-collision
// check below adds the shape that is not yet visible in-tree: a stale
// branch adding a number main took in the meantime.
//
// Honest limits: the test red-flags a duplicate tree when the suite runs;
// it cannot stop a merge performed without running the gates (this repo
// has no server-side CI), and it does not see a number merely claimed by
// a sibling unmerged branch — the AGENTS.md allocation rule (check main
// AND open PRs when picking a number) is that half.

import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SPECS_DIR = join(ROOT, 'specs');
const SPEC_FILE = /^\d{4}-[a-z0-9-]+\.md$/;

function git(args: string[]): string | null {
  try {
    return execFileSync('git', args, {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  } catch {
    // Not a repo, or the ref is missing (mutation sandbox): the
    // git-backed check below skips there, visibly, never silently.
    return null;
  }
}

function specFiles(): string[] {
  return readdirSync(SPECS_DIR).filter((f) => SPEC_FILE.test(f));
}

function byNumber(files: string[]): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const f of files) {
    const n = f.slice(0, 4);
    const list = m.get(n);
    if (list) list.push(f);
    else m.set(n, [f]);
  }
  return m;
}

// The mutation sandbox (.stryker-tmp) may hold neither specs/ nor a .git;
// the checks that need them skip there instead of failing the run.
const hasSpecs = (() => {
  try {
    readdirSync(SPECS_DIR);
    return true;
  } catch {
    return false;
  }
})();
const mainRef = ['main', 'origin/main'].find((r) =>
  git(['rev-parse', '--verify', '-q', r]),
);

describe('spec numbering (repo hygiene)', () => {
  it.skipIf(!hasSpecs)('no two spec files claim the same number', () => {
    const claims = [...byNumber(specFiles())].filter(([, fs]) => fs.length > 1);
    expect(claims.map(([n, fs]) => `SPEC-${n}: ${fs.join(' + ')}`)).toEqual([]);
  });

  it.skipIf(!hasSpecs || !mainRef)(
    'a number main already holds is not reused by a file this branch adds',
    () => {
      // -r is load-bearing: without it, ls-tree prints the tree entry
      // ("specs") instead of the files under it, and the check would
      // silently compare against nothing.
      const mainFiles = (git(['ls-tree', '-r', '--name-only', mainRef!, '--', 'specs']) ?? '')
        .split('\n')
        .map((p) => p.replace(/^specs\//, ''))
        .filter((f) => SPEC_FILE.test(f));
      const mainByNumber = byNumber(mainFiles);
      const mainPaths = new Set(mainFiles);
      const collisions: string[] = [];
      for (const f of specFiles()) {
        if (mainPaths.has(f)) continue; // editing main's file in place, not introducing it
        const holders = mainByNumber.get(f.slice(0, 4)) ?? [];
        if (holders.length > 0) {
          collisions.push(
            `${f} — main already holds ${f.slice(0, 4)} as ${holders.join(', ')}; ` +
              'merging would put two files under one number',
          );
        }
      }
      expect(collisions).toEqual([]);
    },
  );

  it.skipIf(!hasSpecs)("each spec file's SPEC-NNNN header matches its file number", () => {
    const wrong: string[] = [];
    for (const f of specFiles()) {
      const first = readFileSync(join(SPECS_DIR, f), 'utf8').split('\n', 1)[0];
      const m = first.match(/SPEC-(\d{4})/);
      if (!m || m[1] !== f.slice(0, 4)) {
        wrong.push(`${f}: first line reads "${first.trim()}"`);
      }
    }
    expect(wrong).toEqual([]);
  });
});