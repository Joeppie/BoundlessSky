#!/usr/bin/env bash
# Conformance gate for the agentic stack — rules.md R1..R8.
# Read-only against the target repo: it runs checks and writes nothing
# tracked. (Playwright writes test-results/, which the target repo ignores.)
# Usage: conformance.sh [repo-path] [fast|full]   (defaults: . fast)
# Exit: 0 when no rule failed (warnings do not block during ramp), 1 otherwise.
set -uo pipefail

REPO="${1:-.}"
MODE="${2:-fast}"
cd "$REPO" || { echo "conformance: cannot enter $REPO"; exit 2; }

# Change-set base: on a branch, everything that would land on merge (the
# diff against the merge base with main, plus uncommitted and untracked
# work). On main, the working tree (dirty-tree mode).
branch=$(git symbolic-ref --quiet --short HEAD 2>/dev/null || echo "")
base=""
if [ -n "$branch" ] && [ "$branch" != "main" ] && git rev-parse --verify -q main >/dev/null 2>&1; then
  base=$(git merge-base main HEAD 2>/dev/null || echo "")
fi
if [ -n "$base" ]; then
  diffbase="$base"
  changed=$( { git diff --name-only "$base"; git status --porcelain 2>/dev/null | cut -c4- | sed 's/.* -> //'; } | sort -u )
else
  diffbase="HEAD"
  changed=$(git status --porcelain 2>/dev/null | cut -c4- | sed 's/.* -> //')
fi

# Stack-repo mode: the standards repo has no npm project or reference
# submodule; the rules that need them report n/a, the rest run. The
# identity is the target repo's own layout (convention: the stack keeps
# gates/, consumers keep scripts/conformance.sh), checked after the cd.
# The script's own path is NOT the identity: the stack script is
# legitimately run against consumer targets (baseline repeats), and it
# must be target mode there.
stack_mode=0
[ -f gates/conformance.sh ] && stack_mode=1

FAIL=0
WARN=0
report() { printf '%-34s %s\n' "$1" "$2"; }
fail() { report "$1" "FAIL  $2"; FAIL=$((FAIL+1)); }
warn() { report "$1" "WARN  $2"; WARN=$((WARN+1)); }
pass() { report "$1" "PASS"; }

# --- R1 typecheck -----------------------------------------------------------
if [ "$stack_mode" -eq 1 ]; then
  report "R1 typecheck" "n/a (stack repo)"
elif npm run typecheck --silent >/dev/null 2>&1; then
  pass "R1 typecheck"
else
  fail "R1 typecheck" "$(npm run typecheck --silent 2>&1 | grep -E 'error TS' | head -3 | tr '\n' ' ')"
fi

# --- R2 unit suite (full) ----------------------------------------------------
if [ "$stack_mode" -eq 1 ]; then
  report "R2 unit suite" "n/a (stack repo)"
elif [ "$MODE" = "full" ]; then
  # The default reporter: `--reporter=basic` was removed with Vitest 4.0
  # (release v4.0.0, PR #7884) and fails to load on Vitest 5.1 (R2 failed on
  # a green suite until 2026-12-07, feedback-log). The failure detail comes
  # from the reporter's FAIL lines and the Tests summary line — the grep
  # pattern matches both (lowercase "failed" in the summary; the pattern's
  # capital-F alternative never matched anything and is corrected here).
  if npx vitest run >/dev/null 2>&1; then
    pass "R2 unit suite"
  else
    fail "R2 unit suite" "$(npx vitest run 2>&1 | grep -E 'Tests .*failed|FAIL' | head -3 | tr '\n' ' ')"
  fi
fi

# --- R3 e2e suite (full) -----------------------------------------------------
if [ "$stack_mode" -eq 1 ]; then
  report "R3 e2e suite" "n/a (stack repo)"
elif [ "$MODE" = "full" ]; then
  if npx playwright test >/dev/null 2>&1; then
    pass "R3 e2e suite"
  else
    fail "R3 e2e suite" "$(npx playwright test 2>&1 | grep -E '[0-9]+ failed' | head -1)"
  fi
fi

# --- R4 submodule integrity --------------------------------------------------
if [ "$stack_mode" -eq 1 ]; then
  report "R4 submodule integrity" "n/a (stack repo)"
else
  sub_issues=""
  if [ -d endless-sky ]; then
    sub_dirty=$(git -C endless-sky status --porcelain 2>/dev/null | wc -l)
    [ "$sub_dirty" -ne 0 ] && sub_issues="endless-sky tree dirty ($sub_dirty files)"
    drift=$(git submodule status 2>/dev/null | grep -c '^+' || true)
    [ "$drift" -ne 0 ] && sub_issues="${sub_issues:+$sub_issues; }pin drifted ($drift)"
  else
    sub_issues="no endless-sky submodule"
  fi
  if [ -z "$sub_issues" ]; then pass "R4 submodule integrity"; else fail "R4 submodule integrity" "$sub_issues"; fi
fi

# --- R5 credential sweep (change set) ----------------------------------------
# Scans added lines of tracked changes plus full content of untracked files.
# Reports file and pattern only, never matched text.
secret_patterns=(
  "private-key-block|BEGIN [A-Z ]*PRIVATE KEY"
  "token-prefix|(sk|ghp|gho|github_pat|xox[baprs]|AKIA)[A-Za-z0-9_-]{12,}"
  "secret-assignment|(api[_-]?key|password|passwd|secret|token)[[:space:]]*[:=][[:space:]]*[\"'][A-Za-z0-9+/_-]{8,}[\"']"
)
secret_files=""
r5_hits=""
while IFS= read -r f; do
  [ -z "$f" ] && continue
  case "$f" in
    *.env|*.pem|*.key|*id_rsa*) r5_hits="${r5_hits:+$r5_hits; }$f: secret file name" ;;
  esac
  [ -f "$f" ] || continue
  size=$(stat -c %s -- "$f" 2>/dev/null || echo 0)
  [ "$size" -gt 1000000 ] && continue
  if git ls-files --error-unmatch "$f" >/dev/null 2>&1; then
    content=$(git diff "$diffbase" -U0 -- "$f" 2>/dev/null | grep '^+' | grep -v '^+++' | sed 's/^+//')
  else
    content=$(cat -- "$f" 2>/dev/null)
  fi
  [ -z "$content" ] && continue
  for entry in "${secret_patterns[@]}"; do
    name="${entry%%|*}"; pat="${entry#*|}"
    if printf '%s\n' "$content" | grep -qEI -- "$pat"; then
      r5_hits="${r5_hits:+$r5_hits; }$f: $name"
    fi
  done
done <<< "$changed"
if [ -z "$r5_hits" ]; then pass "R5 credential sweep"; else fail "R5 credential sweep" "$r5_hits"; fi

# --- R6 no new untested public export (warning while tuning) -----------------
# Added exports from tracked changes AND untracked new files (git diff alone
# never sees untracked files). Test files are excluded from the scan.
added_exports=$(
  {
    git diff "$diffbase" -U0 -- src ':!src/**/*.test.ts' 2>/dev/null \
      | grep '^+' | grep -v '^+++'
    git ls-files --others --exclude-standard -- src 2>/dev/null \
      | grep -v '\.test\.ts$' \
      | while IFS= read -r uf; do
          [ -f "$uf" ] && sed 's/^/+/' -- "$uf"
        done
  } | grep -E '^\+[[:space:]]*export (default )?(async )?(function|class|const|let|var|abstract|type|interface|enum) ' \
    | sed -E 's/^\+[[:space:]]*export (default )?(async )?(function|class|const|let|var|abstract|type|interface|enum) //; s/[[:space:]]*[<(=:].*//' \
    | grep -E '^[A-Za-z_][A-Za-z0-9_]*$' | sort -u || true)
r6_misses=""
if [ -n "$added_exports" ]; then
  while IFS= read -r name; do
    [ -z "$name" ] && continue
    found=0
    grep -rqE "\\b${name}\\b" --include='*.test.ts' src 2>/dev/null && found=1
    [ "$found" -eq 0 ] && grep -rqE "\\b${name}\\b" e2e 2>/dev/null && found=1
    [ "$found" -eq 0 ] && [ -d specs ] && grep -rqE "\\b${name}\\b" specs 2>/dev/null && found=1
    [ "$found" -eq 0 ] && r6_misses="${r6_misses:+$r6_misses; }$name"
  done <<< "$added_exports"
fi
if [ -z "$r6_misses" ]; then pass "R6 new exports tested"; else warn "R6 new exports tested" "uncited: $r6_misses (heuristic; tune against real diffs)"; fi

# --- R7 commit cites a requirement (warning while tuning) --------------------
if git log -1 --format=%B 2>/dev/null | grep -qE '^Spec:'; then
  pass "R7 commit cites requirement"
else
  warn "R7 commit cites requirement" "tip commit has no Spec: trailer; behavior-change commits must add it"
fi

# --- R8 triage hint ----------------------------------------------------------
lane="B"
hits=""
match_area() { # $1 = regex, $2 = area name
  if printf '%s\n' "$changed" | grep -qiE -- "$1"; then hits="${hits:+$hits; }$2"; lane="C"; fi
}
match_area '(account|save)' "save schema"
match_area '(flight|physics)' "movement/physics"
match_area '(src/data|parser|datafile)' "content parsing"
match_area '(vite\.config|src/util/(content|net)|scripts/|package\.json)' "pin/delivery"
match_area '(shop|license|reputation|politics)' "gating"
match_area '(gates/|rules\.md|constitution\.md|critical-path\.md|reviewer-brief|review\.md|triage\.md|WAY-OF-WORKING|gating\.md|feedback-log\.md|shaping-log\.md|stryker\.conf|STACK\.md)' "standards/gates"
if [ "$lane" = "B" ] && [ -n "$changed" ]; then
  nondocs=$(printf '%s\n' "$changed" | grep -vE '\.(md|txt)$|\.test\.ts$|^e2e/' || true)
  [ -z "$nondocs" ] && lane="A candidate"
fi
report "R8 triage hint" "lane $lane${hits:+; critical: $hits}"

# --- R9 gate integrity (hard fail) --------------------------------------------
# The anti-lowering floor (gating.md). Gate-path files committed and
# unmodified; in a target repo, the conformance script copy hash-matches
# the stack's committed version. Stack-repo mode: the standards check
# themselves against HEAD.
STACK="${STACK_REPO:-/home/joep/Source/agentic-stack}"
r9_issues=""
if [ "$stack_mode" -eq 1 ]; then
  for gf in gates/conformance.sh rules.md constitution.md critical-path.md \
            templates/reviewer-brief.md templates/standards-reviewer-brief.md \
            review.md triage.md WAY-OF-WORKING.md gating.md \
            feedback-log.md shaping-log.md; do
    [ -n "$(git status --porcelain -- "$gf" 2>/dev/null)" ] && r9_issues="${r9_issues:+$r9_issues; }$gf modified"
  done
else
  for gf in scripts/conformance.sh stryker.conf.json; do
    [ -n "$(git status --porcelain -- "$gf" 2>/dev/null)" ] && r9_issues="${r9_issues:+$r9_issues; }$gf modified"
  done
  if [ -f scripts/conformance.sh ] && [ -d "$STACK/.git" ]; then
    want=$(git -C "$STACK" show HEAD:gates/conformance.sh 2>/dev/null | sha256sum | cut -d' ' -f1)
    have=$(sha256sum -- scripts/conformance.sh 2>/dev/null | cut -d' ' -f1)
    [ -n "$want" ] && [ -n "$have" ] && [ "$want" != "$have" ] \
      && r9_issues="${r9_issues:+$r9_issues; }script copy drifted from the stack (re-copy through the update path)"
  fi
fi
if [ -z "$r9_issues" ]; then pass "R9 gate integrity"; else fail "R9 gate integrity" "$r9_issues"; fi

# --- R10 review artifact (warning while tuning) --------------------------------
# A branch change set carries the reviewer's summary (gating.md). On main
# (dirty-tree mode) there is no branch to name an artifact after, so the
# rule does not fire. The existence check is the point; consistency
# checks tune in the ramp.
r10=""
if [ -n "$base" ] && [ -n "$changed" ]; then
  slug=$(printf '%s' "$branch" | tr '/' '-')
  [ ! -f "reviews/$slug.md" ] && r10="no reviews/$slug.md on branch $branch (the reviewer's summary artifact)"
fi
if [ -z "$r10" ]; then pass "R10 review artifact"; else warn "R10 review artifact" "$r10"; fi

# --- R11 single-track (warning while tuning) ----------------------------------
# One person, one active change branch at a time (review.md): parallel
# branches are a multi-contributor pattern. R11 counts unmerged change/*
# branches; a recorded deliberate choice lives in the shaping log and
# the warning persists until the branch is merged, archived, or deleted.
r11=""
nbranches=$(git branch --list 'change/*' --no-merged main 2>/dev/null | wc -l)
[ "$nbranches" -gt 1 ] && r11="$nbranches unmerged change/* branches (single-track: one at a time; merge, archive, or delete; a recorded choice lives in the shaping log and the warning persists)"
if [ -z "$r11" ]; then pass "R11 single-track"; else warn "R11 single-track" "$r11"; fi

# --- summary -----------------------------------------------------------------
echo "---"
echo "mode=$MODE fails=$FAIL warnings=$WARN"
[ "$FAIL" -eq 0 ] && exit 0 || exit 1