#!/usr/bin/env bash
# Append a skill-traceable decision row to .scratch/<feature>/decisions.tsv
# Wraps .agents/skills/show-me-your-work/scripts/log.sh so every row stays compliant.
# Usage: scripts/loop/log-decision.sh <feature> <phase> <decision> <why_with_skill> <evidence> <result>
set -euo pipefail

if [ "$#" -ne 6 ]; then
  printf 'usage: %s <feature> <phase> <decision> <why_with_skill> <evidence> <result>\n' "$0" >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
FEATURE="$1"
PHASE="$2"
DECISION="$3"
WHY="$4"
EVIDENCE="$5"
RESULT="$6"

if ! printf '%s %s' "$WHY" "$EVIDENCE" | grep -qE '\.agents/skills/[a-zA-Z0-9._/-]+\.(md|sh|ts|mjs|tsv)'; then
  printf 'ERROR: decision row must cite at least one real .agents/skills/... path in why or evidence.\n' >&2
  exit 1
fi

LOGFILE="${REPO_ROOT}/.scratch/${FEATURE}/decisions.tsv"
bash "${REPO_ROOT}/.agents/skills/show-me-your-work/scripts/log.sh" \
  "$LOGFILE" "$PHASE" "$DECISION" "$WHY" "$EVIDENCE" "$RESULT"
