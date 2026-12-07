# Feedback log

Failure evidence: escaped bugs, gate misses, reviewer false negatives,
rule misfires, critical-path misses, mutation survivors.
Format: date | stage | what failed | evidence | fed into | status
Updates to the standard are reviewed changes, never automatic writes.

## Entries

2026-12-07 | intake | the changeset carried no .gitignore entries for the mutation tool's dirs | .stryker-tmp/ and reports/ would dirty the tree on every mutation run | .gitignore gained both entries; recorded in the stack's shaping-log.md too | resolved

2026-12-07 | gates | the first mutation run failed on config: stryker.conf.json mutate was {glob: [...]}; Stryker 10.1.1 requires an array of glob strings | run output at stack pin 8e90bed; shape verified against stryker-schema.json in @stryker-mutator/core 10.1.1 | stack config fixed (stack commit e1c073c), re-copied here | resolved; the re-run passed

2026-12-07 | gates | first mutation run on src/game/Depreciation.ts: 24 mutants, 20 killed, 4 survived, score 83.33% (tooling-verification run, not a change-set gate) | run output; report under reports/mutation (gitignored) | triaged in change/depreciation-survivors, then re-triaged after the owner-directed taper fix (see the spec/parity entry below). Line 33 (age <= grace → <) is an EQUIVALENT mutant: at the grace boundary the formula's own value is exactly 1 (effectiveAge 0 gives daily 1 and linear 1). Recorded here so it is not re-triaged. Line 36 (age >= maxAge → >) was equivalent only under the pre-fix taper (the port's linear term hit zero at effectiveAge 1000); under the corrected MaxAge taper it differs at age 1007 and is killed by the existing "reaches the minimum at max age" test. Line 35 (max-age sum + → −) and line 51 (null-record branch → false) were genuine test gaps, killed by the two fix-seed tests (specs/0002-depreciation.md REQ-0002.3, REQ-0002.5) | resolved — score 95.83% (23/24) after the taper fix; one recorded equivalent (line 33) remains; the gate stays report-only until the owner confirms the threshold

2026-12-07 | spec/parity | the port's sale taper (Depreciation.ts:40) divided by DEPRECIATION_MAX_AGE (1000) where the reference (Depreciation.cpp:373) divides by MaxAge() (1000 + 7 = 1007); sale values ran systematically below the reference (worst fraction divergence 6.4e-4 at age 340; a 100000-credit ship at age 500 paid 33645 vs the reference's 33703) | verified independently: the port pays less at every taper age; the mutation gate could not catch it (its honest limit: the suite pinned the port's own formula) — the retroactive SPEC-0002 parity check found it in review round 1 | fixed on change/depreciation-survivors per the owner's escalation decision: the taper now uses MaxAge (1007); the formula test re-anchored to the reference; REQ-0002.3 clarified; the line-36 survivor above is no longer equivalent | resolved