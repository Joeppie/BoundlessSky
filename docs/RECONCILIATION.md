# Reconciliation — the archived branch `archive/feat-planet-menu-loop` vs. main

Date: 2026-11-24/25. This document is the record of what happened when the
the unmerged work on the archived branch `archive/feat-planet-menu-loop` was reconciled with main, and it is
the standing rule for the next time.

## What happened

Local main (`80dbe18`, three commits ahead of origin/main) had been advanced
in parallel by another session: "Fill the reference screens" (`9ffabdc`) plus
the limits doc (`80dbe18`). That work replaced the architecture this branch
was built on — a 3D persistent `FlightView` (`src/render/FlightScene.ts`,
`src/ui/FlightView.ts`) — with main's SVG `FlightScreen`, `CornerHud`,
`PlayerInfoScreen`, `FlightSim`, a browsing-only `OutfitterScreen`, and a
screen-per-view flow.

The two never met. The branch at `archive/feat-planet-menu-loop` carried its own
flight view, fight, mining, four planet-loop panels, a save system, and its
own e2e/docs — ~9k lines across ~55 files, including paths that both sides
modified (`Game.ts`, `style.css`, `ShipyardScreen.ts`, `PlanetMenuScreen.ts`,
`OutfitterScreen.ts`, `Ship.ts`, `Date.ts`, `PlayerInfo.ts`, `Account.ts`,
`Audio.ts`, `MenuScreen.ts`, `Panel.ts`, `Background.ts`, `e2e/*.spec.ts`,
`src/ui/ArrivalScreen.ts` (deleted on the branch — main kept it)). A naive
merge would have produced two flight views and ~20 conflicting files.

## What was NOT ported and why

Everything below is intentionally left out of main. It is not a bug or a
shortcoming to fix here — it is a scope/architecture call.

- **The 3D persistent flight view** (`FlightView`/`FlightScene`) — main
  deliberately uses an SVG flight view (`src/ui/FlightScreen.ts`) because the
  reference has no continuous in-system flight mode and Milestone 2 uses a
  simplified model on top of the same data. Bringing three "flight view"
  implementations together would be a worse port than the worktree had.
- **Fight / mining laser / asteroid mining loop** — main has no weapons and no
  ammo model (documented in `docs/LIMITS.md`). Fight/harvest is a Milestone 3
  concern, not a merge artifact.
- **Planet-loop panels** (Bank / Trade / Port / Job Board / Hire Crew / Info) —
  main hides these deliberately ("Unimplemented panels are hidden"); the
  worktree implemented them with a full credit economy, which is a scope
  expansion, not a parity fix. Worktrees changes here belong to that milestone,
  not to a merge.
- **Save / load** — main deliberately persists nothing across reloads
  (`docs/LIMITS.md`). The save system is a deliberate milestone-2+ feature,
  not a fix.
- **Outfitter category groups** — main's outfitter is already category-organized
  with details (`docs/LIMITS.md`: browsing only, no install button). The
  worktree's grouping was a duplicate of what main already does.
- **Static-sprite fallback** — not applicable. Main's flight view and outfitter
  show **thumbnails** (`thumbnail/<name>.png`) and a mirrored `ship`
  sprite shape, never the `=N.png` frame convention of the reference — so the
  worktree's static-sprite bug does not exist on main.
- **Background-loop pause while flying** — not applicable. Main's background
  (900-star loop) is the designed ambience behind the menu/flight view; the
  worktree's problem (two full-screen canvases) does not exist in main (SVG
  scene over one background). Measured: ~16.6 ms average frame, headless
  Chromium, 5 s window — nothing hot.
- **Performance doc (numbers)** — not portable. The numbers describe the
  worktree's 3D view, not main's SVG view. Main's own measurement is in this
  document (16.6 ms avg, 16.7 p50, 16.9 p95, 301 samples, headless Chromium,
  real screen after the report below).
- **`package.json` dev address / `--strictPort`** — ported (see below).

## What WAS ported to main

- `--strictPort` on the dev and preview servers (fail loudly rather than
  silently fall to a different port over Tailscale, where the URL must not
  move).
- The measurement discipline: numbers over vibes. Main's flight view measures
  ~16.6 ms average / ~16.7 ms p50 / ~16.9 ms p95 / ~18.2 ms max over a 5 s
  window, 301 frames, headless Chromium, real flow (menu → picker → naming →
  conversation → arrival → shipyard → quest → planet menu → Depart). Nothing
  in the flight view approaches the headless vsync cap — the view is cheap.
  A real-GPU measurement on the owner's box remains unverifiable from here;
  if you see jank, the suspects are the 900-star loop + the SVG repaint, not
  the plane/SVG math.
- The commit record (this document) so the branch trap is documented the next
  time it occurs.

## How to prevent this (standing rule)

The trap is this shape: a session lives in a worktree, gets a branch, builds
a parallel architecture, and main advances without it. The next session finds
a 55-file, ~9k-line divergence that cannot be merged mechanically.
Prevention, in order:

1. **New work = new session.** New features, new screens, new architecture —
   give it its own session with fresh context, not a new branch on this
   session's worktree. The owner wants new sessions to carry the new work.
2. **Worktrees are for isolated work, not milestone tracking.** A worktree is
   for parallel/isolated tasks that must not disturb the checked-out
   architecture. A whole milestone is not that. The worktree is the
   exception; main's checkout is the default.
3. **One architecture per milestone.** If main has moved, port the useful
   bits onto main's architecture (this document's method) — never a parallel
   rebuild that then needs reconciliation.
4. **Never silently force-merge two architectures.** If a branch cannot merge
   cleanly: re-port the useful bits, or stop and ask.
5. **Archive stale branches visibly.** A branch built on a stale checkout is
   renamed (`archive/<name>`), not left as if it were live. The archived
   branch keeps the commits as a record; nothing is lost, but it cannot
   pretend to be the next branch.

## Standing rule

One architecture per milestone. New work lands on main (or on a branch that
re-verifies against main before merging); it does NOT get built in a parallel
architecture that then needs a 60-file reconciliation. If a branch cannot
merge cleanly, either re-implement the useful bits on main (this document's
method) or, at minimum, stop and ask. Do not silently force-merge.

## Rebasing a PR branch that conflicts with main — standing rule (2026-12-09)

Owner decision of 2026-12-09, after PR #40 went CONFLICTING against main
and froze the issue queue: the timer's conflict rule is file-scoped —
while #40's files are in flight, nothing else may be dispatched onto
them — and no run owned the rebase that would have unfrozen it. The rule
below is standing: a conflicting PR is rebased, and the resolution
decisions are mechanical — not escalations.

**Trigger.** An open PR reports `CONFLICTING` against main (the timer's
triage prints the conflict map every run), or its base has drifted far
enough that the diff no longer applies.

**Who rebases.** The session that owns the branch, or a build task
dispatched for it. The issue timer — the scheduled automation agent for
this repo (`~/.config/opencode/agents/timer.md`) — never touches
branches: its triage entry point is a single fixed read-only script, per
the owner direction recorded in `~/.config/opencode/logs/timer-grants.log`,
and a branch is not its own to rewrite.

**Resolution rule, per conflict:**

1. **Conceptual duplication — both sides did the same thing — take
   main's approach**, unless there is a good reason not to. Main defines
   the architecture the branch must now speak.
2. **Orthogonal changes to the same region — keep both intents**, the
   branch's expressed through main's mechanism: main's mechanism wins the
   form, the branch wins its own purpose.
3. **A PR the rebase leaves meaningless — reject it.** When main already
   does what the PR asked, or an owner decision on main contradicts the
   PR's purpose, close the PR and record the rejection on the issue.
   This is routine — automated, not escalated.

The only escalation: a conflict needing a design decision beyond this
rule — two changes genuinely incompatible in intent, where neither
main's approach nor keeping both yields something coherent.

**After the rebase.** Re-run the gates (typecheck, unit tests,
conformance, e2e), push with `--force-with-lease`, and record on the PR:
what was rebased onto what, how each conflict resolved, the gate results,
and any behaviour delta the rebase introduced. A review that predates the
rebase is noted as such on the PR.

**Worked example — PR #40 (issue #28, escape → ships menu) vs main's #27
(key bindings, PR #34).** Both rewrote the same three regions of
`src/ui/FlightScreen.ts`. Resolutions: the import block — keep both
(different imports, both needed); the control-button construction —
main's `makeKeyButton` mechanism carrying the branch's Ships-button
semantics (the branch's hand-built innerHTML button would break main's
text-nodes-only invariant); the key dispatch — main's `bindingMatches`
structure carrying the branch's ships-menu keyboard gate and Esc
destination (the hardcoded key checks lost to the live bindings, rule 1).
The PR stayed meaningful — main had no ships menu at the time — so it
was rebased, not rejected. Disclosed behaviour delta: the ships menu now
follows the live 'abort' binding (SPEC-0012); rebinding 'abort' moves the
key, clearing it leaves the key inert.

## Rebase before merge — standing rule (2026-12-10)

Owner direction of 2026-12-10, after the spec-number collisions reached
main: a PR is never merged on a stale base. Immediately before the
merge, the session owning the branch — or a build task dispatched for it
(the issue timer never touches branches, per the rule above) — fetches,
rebases onto the latest main, re-runs the gates (typecheck, unit tests,
conformance; e2e where the diff touches it) on the new base, and pushes
with `--force-with-lease`. Then the PR merges.

This generalises the rule above from "a conflicting PR is rebased" to
"every PR is rebased before it merges": the trigger is no longer a
CONFLICTING report, it is the merge itself. In principle the merge is
conflict-less — any drift is resolved on the branch (by the conflict
rule above when the rebase conflicts), and the merge button is pressed
only on a tree the gates passed on. A PR that conflicts at merge time,
or whose gates last ran against an older main, is a procedure failure to
record in the feedback log, not a merge to smooth over.

Why it matters beyond conflicts: a stale merge is where semantic
collisions hide. The 2026-12-10 spec-number duplicates (0020, 0022,
0025 — docs/feedback-log.md) were clean in git's eyes because the
colliding files had different names, and nothing between branch and main
compared them. A branch rebased onto main before merge carries main's
state into the gates, so the checks that compare against main
(`src/specs-numbering.test.ts`'s merge-collision check, the conformance
change-set rules) run against the true merge result: the merge result is
the checked result.

GitHub-side state (checked 2026-12-10): main's protection requires a PR
but no status checks and no strict mode; the repo disables the "Update
branch" button (`allow_update_branch: false`), so a branch is brought
up to date by rebase, not by merging main into it. Mechanically blocking
stale merges — a minimal required check plus "require branches to be up
to date before merging" — is an owner decision (it touches the
in-flight draft PRs) and is not part of this rule.

## Known gaps kept deliberately

- No weapons / ammo / mining — Milestone 3+.
- No full main-menu panel on Escape — `Escape` in flight opens the ships
  menu (SPEC-0015); the reference's full MenuPanel remains a later milestone.
- Real-GPU performance still unmeasured; headless numbers only.
