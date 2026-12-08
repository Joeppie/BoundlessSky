# SPEC-0004 — The starfield-density skip literal

Status: proposed — the owner's decision 2026-12-07 ("Fix — own change
set") authorized this change set; the status flips at merge per the
template.
Pin: agentic-stack@15b6920 (template unchanged since its re-copy at
c1672be; verified unchanged on the stack's change/github-pr-flow).

Parity: the reduction is intended and recorded — the flight view draws a
static decorative starfield (docs/LIMITS.md, "Flight-view map overlays"),
and docs/feedback-log.md's 2026-12-07 drift entry names the reduction
("the flight view draws no starfield density — the reduction itself is
intended"). This spec fixes the literal that made the intended reduction
not fire. Note: `docs/PARITY.md`'s Renderer row points at "DESIGN.md
§10", but §10's deviation table carries no starfield row — a broken
pointer since b7eccc0, flagged for owner routing (add the §10 row or
re-point PARITY.md's row); this spec does not rely on it.

Reference: `source/System.cpp` — the remove branch resets the density to
the default (:158-159, `starfieldDensity = 1.`); `System::Load` reads the
quoted two-word key (:419-420, `else if(key == "starfield density")
starfieldDensity = child.Value(valueIndex)`); the getter (:1001-1003);
`source/System.h` (:264: the default `starfieldDensity = 1.`). The
reference's consumer: `source/shader/StarField.cpp` (:188:
`double density = system ? system->StarfieldDensity() : 1.;` — the
starfield shader modulates by the system's density). Data:
`data/map systems.txt` — the quoted two-word key `"starfield density"`
on 23 systems (E-4183, E-9182, G-6183, G-719, G-819, H-8188, H-9187,
Kella-Uoasa, L-118, L-6181, Luue-Saqru, M-1188, MC-42, MS-219,
Maspa-Cavaasa, Maspa-Mavra, Maspa-Raaqa, Mosaa-Iyra, O-3184,
Osolaa-Uuoru, U-5188, V-2189, W-3197; one line each, :10948 et al.);
the one-word form `starfield` carries no shipped line. Port:
`src/game/System.ts` (the system-level skip chain, :336-343);
`src/render/Background.ts` (the port's backdrop — consumes no density).

## Requirements

- REQ-0004.1 WHEN a `system` node carries the quoted key `"starfield
  density"` THE SYSTEM SHALL skip it silently, as the skip chain intends
  (the port's starfield background consumes no per-system density — the
  recorded reduction), emitting no warning.
- REQ-0004.2 WHEN a `system` node carries a bare one-word `starfield`
  key THE SYSTEM SHALL treat it as an unrecognized key (the form matches
  no shipped line), warning per the port's discipline.

## Scenarios

- Scenario: the quoted key skips silently (REQ-0004.1; test
  `src/data/SystemData.test.ts` — "skips the system-level facts the
  flight view does not show, silently", the starfield entry in the data's
  real quoted form)
  GIVEN a system node carrying `"starfield density" .2`
  WHEN the node parses
  THEN no warning fires, like the chain's other keys.
- Scenario: the one-word form warns (REQ-0004.2; test
  `src/data/SystemData.test.ts` — "the one-word starfield form warns —
  it matches no shipped line")
  GIVEN a system node carrying a bare `starfield` key
  WHEN the node parses
  THEN the unrecognized-key warning fires (the form carries no shipped
  line; the chain skips only the quoted form).

## Tasks

- [x] Fix the skip-chain literal: `'starfield'` → `'starfield density'`
  (REQ-0004.1).
- [x] Update the skip-chain test's starfield entry to the data's quoted
  form; pin the one-word fall-through (REQ-0004.1, REQ-0004.2).
- [x] Record the decision in `docs/feedback-log.md` (the starfield entry
  moves from escalated to resolved).

## Tests

`src/data/SystemData.test.ts` — the system-level-keys describe (the
quoted-form entry, REQ-0004.1) and the one-word pin (REQ-0004.2). The
wave-2 no-sink warning test covers the unrecognized-key path's sink
discipline.

## Deviations

none — the fix restores the skip chain's stated intent ("System-level
facts the flight view does not show — skipped deliberately"). The
underlying reduction (the port consuming no starfield density) is the
Renderer row's recorded deviation, not new behavior.