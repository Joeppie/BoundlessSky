# Agentic stack — what governs changes here

The way of working lives in the agentic-stack repo:
/home/joep/Source/agentic-stack (pin: d384092, recorded 2026-12-11).
The stack repo is local-only (owner decision 2026-12-07 — its remote
deferred): citations pointing at its artifacts from this repo's logs
are pointers into the local repo until it has one.
Update path: re-copy the files below from the pin and diff, on a change
branch like any other change.

Copies in this repo (the stack repo is the single source of truth):

- `scripts/conformance.sh` — rules R1–R11 (stack: rules.md)
- `specs/TEMPLATE.md`, `specs/` — spec before code (stack: templates/spec.md)
- `stryker.conf.json` — mutation gate (stack: gates/mutation.md)

Stays in the stack repo: constitution, critical-path list, gating,
review protocol, triage lanes, shaping-log. This repo's logs:
`docs/feedback-log.md`; `docs/review-log.md` is deprecated (issue #13).

Owner ruling 2026-12-09 (issue #38): review records are PR comments,
not repo files — pin d384092 retires R10 and reshapes the
review-summary template; `docs/review-log.md` stays deprecated, its
successor for findings and dispositions is the PR comment. The
feedback-log compactness rule (same pin) governs this repo's log
entries: one pipe-delimited line each, pointers instead of narrative.

Nothing gates until its line in the stack's shaping-log.md says
confirmed.