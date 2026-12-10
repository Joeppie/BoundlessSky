# Review summary — SPEC-0028 Phase 0 + the REQ-0028.4 amendment (change/e2e-phase0)

Date: 2026-12-10
Reviewer: OpenChamber subagent session — independent of the producer: did
not write the diff; every claim below was re-verified against the tree.
Model independence: the producer's and this review's sessions run the same
model pack (basalt), fresh context; the session separation (did not write
the diff, re-verified every claim) is the recorded independence — the
target-lock review's precedent. This diff carries no behavior change, so
the lane-C owner read is about the spec and the tier laws, not shipped code.

Read: the repo's AGENTS.md; specs/0028-e2e-tier-laws.md (whole file, as
amended); docs/E2E-INVENTORY.md (whole file); src/e2e-hygiene.test.ts
(whole file); the full diff (`git diff origin/main...HEAD`, all 22 files,
every hunk of e2e/ read line by line); both commits' messages and `Spec:`
trailers; the AGENTS.md Tests section; package.json's scripts;
scripts/conformance.sh (the R5/R7 check shapes, read-only); the existing
review artifact reviews/change-target-lock-assist.md (house format). I did
not read the producer's session output; the commit messages' claims were
treated as claims to verify, and every one I could check reproduces
(except where noted under findings).

Merge base: `2d214b2` (origin/main at review start). Branch commits:
`a67ff74` (SPEC-0028 Phase 0), `af3579e` (REQ-0028.4 amendment). Working
tree clean at review start (HEAD af3579e).

Changed files (22): AGENTS.md, docs/E2E-INVENTORY.md (new), the 17
e2e/*.spec.ts files (comment-only, +65 lines, zero behavior change),
package.json (+1 script), specs/0028-e2e-tier-laws.md, src/e2e-hygiene.test.ts
(new, 206 lines). scripts/conformance.sh: untouched (empty diff).
endless-sky/: untouched (empty diff).

## Criteria checked

### 1. Phase 0 delivered what the spec's task list promises

- AGENTS.md Tests section: the laws' short form landed, citing
  REQ-0028.1..7 (five bullets: lowest tier, flakes migrate, device laws,
  evidence waits, tiers + R3 semantics). Matches the spec's requirement
  text in substance.
- docs/E2E-INVENTORY.md: every one of the 17 spec files is in the tier map
  (tier, tests, waits, device, verdict); every one of the 48 tests has a
  per-test law table row with its binding (the `// e2e-tier because:`
  comment text) and verdict; the fixed-wait and device baselines are
  recorded; the totals line reads "17 spec files, 48 tests: 10 fast (30
  tests), 7 full (18 tests)" — all four numbers reproduce against the
  tree (below).
- Tier tags + `npm run e2e:fast`: all 17 spec files carry a first-line
  `// tier: fast|full` tag; the script selects the tagged subset; R3's
  full-suite semantics are untouched (scripts/conformance.sh empty diff;
  playwright.config.ts not in the diff; the hygiene test pins both).
- src/e2e-hygiene.test.ts: enforces REQ-0028.1 (comment on every test),
  .4 (no device matrix; device ratchet outside mobile.spec.ts), .5
  (fixed-wait ratchet, both directions), .6 (inventory completeness, no
  stale entries), .7 (tags valid, match the inventory, e2e:fast exists,
  conformance copy not narrowed repo-side). Six tests, all green; the
  negative check is recorded in the spec's Progress log.
- Baselines in the Progress log: the Phase 0 entry and the amendment entry
  record the measured numbers (vitest 1523, fast tier 30 tests / 2 m 32 s,
  the 49→48 test-count correction with its cause).

### 2. The REQ-0028.4 amendment is coherent across the four artifacts

- specs/0028: REQ-0028.4 amended in place with the amendment marker
  (owner direction, 2026-12-10); the Progress log carries the amendment
  entry and the measured fast-tier/full-suite numbers.
- docs/E2E-INVENTORY.md: the deviations note is rewritten as the amendment
  note — corner-hud (touch placement), flight-info (narrow-viewport wraps)
  and target-lock (touch scheme) keep their device laws, counts ratcheted
  in the tier map (corner-hud 2, flight-info 2, target-lock 1, mobile 5
  exempt).
- AGENTS.md: the device-laws bullet reads "ride the spec that owns the
  device-specific law", aligned with the amended REQ.
- src/e2e-hygiene.test.ts: the header comment and the ratchet failure
  message both name "the spec that owns the device-specific law"; the
  enforcement (ratchet outside mobile.spec.ts, no config matrix) is
  unchanged and correct under the amendment.

One stale line survives the alignment — finding 1 below.

### 3. Repo rules

- Credential sweep (mine, before committing this artifact):
  `git diff origin/main...HEAD | grep -inE "api_key|password|secret|token|BEGIN.*KEY"`
  — 0 matches; conformance R5 PASS on the tree.
- Tests green before commit: my re-runs below; R7 PASS (tip commit carries
  a `Spec:` trailer; both commits do).
- Spec-number uniqueness: 0028 is claimed once in specs/;
  src/specs-numbering.test.ts rides the green vitest run.
- Submodule read-only: endless-sky/ has an empty diff; R4 PASS.
- TypeScript only: the new machinery is .ts (src/e2e-hygiene.test.ts);
  the npm script is a shell line in package.json, not a new script file.

### 4. Scope discipline

The diff carries only what Phase 0 + the amendment promise. Every added
line in the 17 e2e files is a comment: verified mechanically — filtering
the diff's added e2e lines for anything that is not `// tier:` or
`// e2e-tier because:` returns zero matches. The remaining files are
exactly AGENTS.md, the inventory, the hygiene test, package.json (+1
line), and the spec. No behavior change anywhere; no stray edits.

## Checks run (measured on HEAD af3579e, 2026-12-10)

- `npm run typecheck` (tsc --noEmit): green.
- `npx vitest run`: 80 files, 1523/1523 passed (1.97 s). The hygiene test
  alone re-run: 6/6 passed (not skipped — the worktree has e2e/ and the
  inventory, so `hasTree` is true).
- `npm run conformance` (fast): fails=0, warnings=2 — R10 (no review
  artifact; this artifact fixes it) and R11 (unmerged change/* branches;
  the recorded persistent single-track warning). R8's hint prints lane C
  for the branch (keyword match on the diff's vocabulary); the diff
  carries no behavior, so the lane-C read is the owner's spec read.
- Comment/tag counts: `grep -c "e2e-tier because:" e2e/*.spec.ts` totals
  48 (per file: 3,2,5,2,10,2,2,3,2,1,1,1,4,1,2,6,1); `test(` declaration
  count totals 48; every file's first line is a tier tag (17/17).
- Inventory match: 17 files; fast = 10 files / 30 tests (2+5+2+10+2+3+2+1+
  1+2), full = 7 files / 18 tests (3+2+1+1+4+6+1) — the inventory's
  "10 fast (30 tests), 7 full (18 tests)" and the spec's preliminary tier
  map (flight corrected to 10) both reproduce. The hygiene test pins the
  per-file waits/device counts exactly (both directions error), so its
  green run is the inventory-vs-tree proof for those columns.
- `npm run e2e:fast` exists in package.json and selects the tagged
  subset: `grep -l '// tier: fast' e2e/*.spec.ts` returns 10 files. The
  script itself was NOT executed — a full/fast e2e run is in flight on
  this machine and the parent session owns e2e verification; the hygiene
  test pins the script's shape (contains `playwright test` and
  `// tier: fast`).
- scripts/conformance.sh: `git diff origin/main...HEAD --
  scripts/conformance.sh` is empty.
- Credential sweep over the diff: 0 matches (command above).

## Findings

Blocking: none.

Non-blocking:

1. **The spec's Tests section keeps the pre-amendment summary of
   REQ-0028.4.** specs/0028-e2e-tier-laws.md, Tests section: "REQ-0028.4
   (device assertions only in mobile.spec.ts)" — that is the old
   placement rule. The amendment moved the rule to "the spec that owns the
   device-specific law", and the hygiene test enforces a ratchet outside
   mobile.spec.ts, not "mobile only". The alignment pass (commit af3579e)
   updated the REQ text, the Progress log, the inventory note, the
   AGENTS.md bullet and the hygiene test's message, but missed this
   one-line summary. Fix: reword to the amended rule (e.g. "device
   assertions ride the owning spec; usage outside mobile.spec.ts
   ratchets down"). Doc-only; the normative text and the machinery are
   correct.
2. **The promised full-suite re-measurement has not landed yet (record).**
   The amendment's Progress log entry says the clean full-suite re-run's
   numbers "land in the next commit on this branch (REQ-0028.8)"; at
   review time there are only the two commits, and the re-run was in
   flight on this machine. Not a gap in what was reviewed — the fast-tier
   baseline (30 tests / 2 m 32 s) is recorded — but the number must land
   before merge or the entry updated, or REQ-0028.8's record stays
   half-open.

Record notes (not findings):

- The Phase 0 Progress entry records "3 expected warnings (R7/R10/R11)";
  the current tip measures 2 (R7 PASS — R7 checks the tip commit's trailer,
  and af3579e carries one). The entry is a historical measurement of its
  own commit; the amendment entry's "2 expected warnings (R10/R11)"
  matches the tree as it stands.
- The e2e:fast script's `$(grep -l ...)` expansion runs empty if every
  fast tag were removed (bare `playwright test` would then run the full
  suite). The hygiene test's "at least one fast-tier spec" check reds that
  case in the unit suite, so the failure is caught before the run wastes
  minutes; noted only so the shape is on record.
- The 49→48 correction (flight.spec.ts's `.test(` regex call read as a
  test declaration) is verified: flight.spec.ts holds 10 `test(`
  declarations, and the suite total is 48 on both the grep count and the
  hygiene test's own count.

## Verdict

approve.

Phase 0 delivers every task the spec lists, the amendment is coherent
across the spec, the inventory, AGENTS.md and the hygiene test (finding 1
is one stale summary line), the scope discipline holds exactly (the e2e
diff is comment-only, mechanically verified), and every gate reproduces:
typecheck green, 1523/1523 unit including the six hygiene tests,
conformance fails=0 with the two expected warnings. The two non-blocking
findings are doc-only and should ride the next commit on the branch (the
full-suite number's landing is the natural carrier); neither holds the
merge.