# Agentic stack — what governs changes here

The way of working lives in the agentic-stack repo:
/home/joep/Source/agentic-stack (pin: e1c073c, recorded at apply time).
Update path: re-copy the files below from the pin and diff.

Copies in this repo (the stack repo is the single source of truth):

- `scripts/conformance.sh` — rules R1–R8 (stack: rules.md)
- `specs/TEMPLATE.md`, `specs/` — spec before code (stack: templates/spec.md)
- `stryker.conf.json` — mutation gate (stack: gates/mutation.md)

Stays in the stack repo: constitution, critical-path list, review
protocol, triage lanes, shaping-log. This repo's logs:
`docs/review-log.md`, `docs/feedback-log.md`.

Nothing gates until its line in the stack's shaping-log.md says
confirmed.