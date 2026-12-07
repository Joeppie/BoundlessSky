# Feedback log

Failure evidence: escaped bugs, gate misses, reviewer false negatives,
rule misfires, critical-path misses, mutation survivors.
Format: date | stage | what failed | evidence | fed into | status
Updates to the standard are reviewed changes, never automatic writes.

## Entries

2026-12-07 | intake | the changeset carried no .gitignore entries for the mutation tool's dirs | .stryker-tmp/ and reports/ would dirty the tree on every mutation run | .gitignore gained both entries; recorded in the stack's shaping-log.md too | resolved

2026-12-07 | gates | the first mutation run failed on config: stryker.conf.json mutate was {glob: [...]}; Stryker 10.1.1 requires an array of glob strings | run output at stack pin 8e90bed; shape verified against stryker-schema.json in @stryker-mutator/core 10.1.1 | stack config fixed (stack commit e1c073c), re-copied here | resolved; the re-run passed

2026-12-07 | gates | first mutation run on src/game/Depreciation.ts: 24 mutants, 20 killed, 4 survived, score 83.33% (tooling-verification run, not a change-set gate) | run output; report under reports/mutation (gitignored) | triaged in change/depreciation-survivors. Line 33 (age <= grace → <) and line 36 (age >= maxAge → >) are EQUIVALENT mutants: at the boundary the formula's own value coincides exactly — effectiveAge 0 gives daily 1 and linear 1, so the fraction is 1; effectiveAge MAX_AGE gives linear 0, so the fraction is MIN. Measured: 0 differing outputs across the whole age domain. Recorded here so they are not re-triaged. Line 35 (max-age sum + → −) and line 51 (null-record branch → false) were genuine test gaps, killed by the two fix-seed tests added here (specs/0002-depreciation.md REQ-0002.3, REQ-0002.5) | resolved — score 91.67% (22/24); the two remaining survivors are recorded equivalents; the gate stays report-only until the owner confirms the threshold