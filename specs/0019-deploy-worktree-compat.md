# SPEC-0019 — Pages deploy works from a git worktree

Status: proposed
Pin: agentic-stack@14240c0 (docs/STACK.md's recorded pin).

Parity rows: none — this spec covers the deploy tool
(`scripts/deploy-pages.mjs`), which has no row in docs/PARITY.md; the
behavior is tooling behavior, recorded under Deviations.

Reference: none — the reference has no deploy script. The behavior comes
from git plumbing: `GIT_INDEX_FILE` plus `git rev-parse
--absolute-git-dir`, which names a directory in both checkout layouts.

## Requirements

- REQ-0019.1 WHEN scripts/deploy-pages.mjs stages the orphan release
  commit THE SYSTEM SHALL place the temporary index under the git
  directory reported by `git rev-parse --absolute-git-dir`, not at a
  hardcoded `.git/deploy-index`, so the plumbing steps (read-tree,
  update-index, write-tree, commit-tree) work in a regular checkout and
  in a linked git worktree, where `.git` is a gitdir pointer file, not a
  directory.
- REQ-0019.2 WHEN the deploy script finishes the release-commit step
  THE SYSTEM SHALL remove the temporary index at the derived path, so no
  leftover file remains in the git directory.
- REQ-0019.3 WHEN the script runs in a regular checkout THE SYSTEM SHALL
  behave as before: the derived index path resolves inside the
  repository's `.git` directory, and the build, the release commit and
  the ref update are unchanged.

## Scenarios

- Scenario: deploy from a linked worktree (REQ-0019.1, REQ-0019.2;
  verification run: `node scripts/deploy-pages.mjs --no-push` in the
  worktree that found the bug, 2026-12-09)
  GIVEN a git worktree whose `.git` is a gitdir pointer file
  WHEN the deploy script runs with --no-push
  THEN read-tree succeeds against the derived index path, the release
  branch updates locally, the temporary index is removed afterwards, and
  nothing is pushed.
- Scenario: regular checkout unchanged (REQ-0019.3; verification run:
  the same --no-push run in a plain checkout of the branch)
  GIVEN a regular checkout whose `.git` is a directory
  WHEN the deploy script runs with --no-push
  THEN the derived index path is `<repo>/.git/deploy-index` — the same
  location the hardcoded path used — and the deploy behaves as before.

## Tasks

- [ ] specs/0019-deploy-worktree-compat.md: this spec (REQ-0019.1-3).
- [ ] scripts/deploy-pages.mjs: derive the temporary index path from
  `git rev-parse --absolute-git-dir` and remove it at the derived path
  (REQ-0019.1, REQ-0019.2, REQ-0019.3).

## Tests

No unit test: the script is a flat top-level runner, and the only
behavior here is path derivation around git plumbing — a unit test would
have to stub the build and a real repository to observe it. The two
verification runs above execute the real script end to end with
--no-push (the worktree run and the plain-checkout run). What they do
NOT measure: an actual Pages publish — --no-push stops before `git
push`, so the pushed state and GitHub Pages' serving are not exercised;
publishing is a separate, owner-timed decision.

## Deviations

none against the reference (the reference has no deploy script). The
change from the script's prior behavior: the temporary index path moves
from the hardcoded `.git/deploy-index` (cwd-relative) to
`$(git rev-parse --absolute-git-dir)/deploy-index` (absolute). In a
regular checkout run from the repo root — the documented usage — the two
name the same file. Who confirmed: the task instruction of 2026-12-09 —
the deploy session verified the derivation approach end to end before
reverting its shim.