# Feedback log

Failure evidence: escaped bugs, gate misses, reviewer false negatives,
rule misfires, critical-path misses, mutation survivors.
Format: date | stage | what failed | evidence | fed into | status
Updates to the standard are reviewed changes, never automatic writes.

## Entries

2026-12-07 | intake | the changeset carried no .gitignore entries for the mutation tool's dirs | .stryker-tmp/ and reports/ would dirty the tree on every mutation run | .gitignore gained both entries; recorded in the stack's shaping-log.md too | resolved

2026-12-07 | gates | the first mutation run failed on config: stryker.conf.json mutate was {glob: [...]}; Stryker 10.1.1 requires an array of glob strings | run output at stack pin 8e90bed; shape verified against stryker-schema.json in @stryker-mutator/core 10.1.1 | stack config fixed (stack commit e1c073c), re-copied here | resolved; the re-run passed

2026-12-07 | gates | first mutation run on src/game/Depreciation.ts: 24 mutants, 20 killed, 4 survived, score 83.33% (tooling-verification run, not a change-set gate) | run output; report under reports/mutation (gitignored) | the four survivors are test gaps, kept as fix seeds: line 33 the age <= grace-period boundary, line 35 the max-age sum, line 36 the age >= maxAge boundary, line 51 the null purchase-record branch | open — triage deferred to the first real change set; the gate is report-only until the owner confirms the threshold