# BoundlessSky — AGENTS.md

A faithful re-implementation of **Endless Sky v0.11.4** in TypeScript. See
[README.md](README.md) and [docs/DESIGN.md](docs/DESIGN.md).

## Commands

- `npm run dev` — dev server on 0.0.0.0:5173 (served to the owner over Tailscale)
- `npm run typecheck` — `tsc --noEmit`
- `npx vitest run` — unit tests (Vitest)
- `npm run build` — production build

## Branch discipline

One architecture per milestone: do not build a parallel copy of a screen or the
flight view in a separate branch. If main has moved, port the useful bits onto
main's architecture (see `docs/RECONCILIATION.md`) — do not force-merge two
architectures. New code is verified against main before it merges.

New work gets a new session — fresh context, not a new branch on the previous
session's worktree. A worktree is for isolated work, not milestone tracking.
Stale branches are archived (`archive/<name>`), never left looking live.

One PR per unrelated GitHub issue; unrelated issues never share one.
Two issues may share when they cluster favorably — the same spec area
and the same nature of change (conformance R8 prints the critical-path
areas a diff touches; R11 warns on a second active change branch).
When in doubt, separate PRs.

The repo is not held under a lock — there is no concurrent actor to wait for. If
the base moves between reading and writing, work by **optimistic concurrency**,
not by freezing: branch off the latest main, make the change, and treat the push
as the version check. On a rejected push, fetch, rebase onto the new main, re-run
the gates (typecheck, tests, conformance), and push again. Never defer work on
the theory that someone else holds the repo.

A PR is never merged on a stale base. Immediately before the merge, the
session owning the branch — or a build task dispatched for it — fetches,
rebases onto the latest main, re-runs the gates (typecheck, tests,
conformance) on the new base, and pushes with `--force-with-lease`; then
the PR merges. The rebase is where base drift and conflicts get resolved,
never the merge button: in principle the merge is conflict-less, and the
tree the gates passed on is the tree that lands. A PR that conflicts at
merge time, or whose gates last ran against an older main, is a procedure
failure — record it, don't smooth it over. Standing rule in
`docs/RECONCILIATION.md` § "Rebase before merge", generalising the
conflict-rebase rule below from conflict-only to always.

An open PR that goes CONFLICTING against main is rebased onto main by the
session owning the branch, or a build task dispatched for it — the issue timer
flags it but never touches branches. Resolution is mechanical, per the standing
rule in `docs/RECONCILIATION.md` § "Rebasing a PR branch that conflicts with
main": conceptual duplication takes main's approach, orthogonal changes keep
both intents in main's mechanism, and a PR the rebase leaves meaningless is
closed without escalation. Only a genuine design decision beyond that rule
escalates.

## Hard rules

- **Credential sweep before committing.** Nothing that shouldn't be committed
  may land in the repository: no API keys, tokens, passwords, private keys
  (`*.pem`, `*.key`), `.env` files or secrets directories, and no credential
  material pasted into source, docs or tests. Before committing, sweep the
  diff with a grep for these and for anything that smells like a secret
  (tokens, `api_key`, `password`, `secret`, `token`, `BEGIN/END ... KEY`); if
  anything is found, stop and handle it instead of committing.
- **Run the TypeScript unit tests before committing.** `npx vitest run` must
  pass (together with `npm run typecheck`). Do not commit red tests.
- **Spec numbers are unique — allocate against main and open branches, and
  let the suite check.** One file per number (`NNNN-slug.md`); a number is
  never reused; the next free number is the highest across main's specs and
  every open PR's/branch's specs — a gap left by a renumber is held by an
  in-flight branch, not free. `src/specs-numbering.test.ts` fails the suite
  when two specs in the tree claim one number, or a branch adds a number
  main already holds under another name; the pre-commit test rule and the
  conformance R2 merge gate then stand between a duplicate and main. Main
  is canon: on collision the in-flight branch renumbers before merging
  (three duplicates in two days were caught only by reviewers —
  docs/feedback-log.md, 2026-12-10).
- **The endless-sky/ submodule is read-only.** Never edit it in place —
  content, data, images and sounds are served from it via the dev-server
  `/content/*` middleware and are never copied into this repo.
- **TypeScript only — no Python.**
- **Milestone 1 scope** (see docs/SCAFFOLD.md): parsing → dialogue → ship
  selection → planet menu. World/ships/planets are out of scope.
- **No privilege escalation, no touching system services** — the desktop is the
  owner's; workspace only.

## Tests

Behavior is verified against the reference implementation, not by feel:

- `src/**/*.test.ts` (Vitest) — ported from the reference's `tests/unit/src/*.cpp`
  (see the "Tests mirror" notes in each file). Keep tests at the class
  behavior level: state, fields, conditions — not trivial internals.
- The reference data file (`endless-sky/data/starts.txt`) is the expected-output
  oracle for the start flow tests. Load it, don't invent scenarios.

E2E tier laws (SPEC-0028; the record is docs/E2E-INVENTORY.md, the machinery
src/e2e-hygiene.test.ts):

- Lowest tier (REQ-0028.1): a law a lower tier can state (pure logic, DOM/state
  wiring) does not ride e2e; every e2e test carries a one-line
  `// e2e-tier because:` comment naming the browser-bound property.
- Flakes migrate, not heal (REQ-0028.2/.3): an intermittent e2e failure moves
  the claim to the lowest tier that can state it in the same session — the
  replacement lands with the retirement, coverage never shrinks silently;
  lengthening a wait is never the fix.
- Device laws (REQ-0028.4): device-conditional assertions ride the spec that
  owns the device-specific law — the phone control scheme in
  e2e/mobile.spec.ts — their device-usage counts ratchet down in the
  inventory, and a default device matrix across specs is never added.
- Evidence waits (REQ-0028.5): poll the DOM or a state condition; a fixed
  timeout is a premise gate only (app boot, scenario open), and the per-file
  fixed-wait count ratchets down against the inventory baseline.
- Tiers (REQ-0028.6/.7): every spec file is tagged `// tier: fast` or
  `// tier: full`; `npm run e2e:fast` runs the fast tier for per-change
  iteration. The merge gate (conformance R3) keeps full-suite semantics until
  the stack track (REQ-0028.10) lands; the repo never narrows R3 through the
  Playwright config.

## Deploy

The Pages deploy should happen — not merely be allowed — when main is in a good
state: build and conformance green, e2e passed, no severe or game-breaking bug
known — and no recent deploy already contains the latest main. The `release`
branch's tip names the source it was built from (`Pages release build of <sha>`);
when that sha is not current main, deploy: `npm run deploy:pages` (builds with
the jsDelivr content base, pushes the orphan commit; the site is
https://joeppie.github.io/BoundlessSky/).

## Agentic stack

Way of working: /home/joep/Source/agentic-stack/WAY-OF-WORKING.md
(pin recorded in docs/STACK.md).

Before any behavior change:

- the spec is edited first (`specs/`, template at `specs/TEMPLATE.md`);
  the commit cites the requirement (`Spec:` trailer);
- run `npm run conformance` before review, `npm run conformance:full`
  before merging to main; mutation score per the stack's gates/mutation.md;
- every change is a reviewed branch (`change/<slug>`), pushed to
  origin when it is created and opened as a draft PR while the work is
  in flight; one active change branch at a time; merges run through
  the GitHub PR (merge commit, branch history preserved) — there is no
  direct-to-main path for any author, enforced by main's protection
  since 2026-12-07;
- the reviewer is a separate session that did not write the diff; a
  degraded review is recorded as such;
- review records are PR comments — the stack's short review-summary
  shape — never `reviews/*.md` files (owner ruling 2026-12-09, issue
  #38; R10 retired, stack pin d384092);
- critical paths (the stack's critical-path.md) route to lane C: no
  auto-merge, owner reads the spec diff and the escalations.

Logs: `docs/feedback-log.md` (failure evidence); `docs/review-log.md` is
deprecated — do not add entries (issue #13).
