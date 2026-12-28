#!/usr/bin/env bash
# Muse Local Self-Bootstrapping Loop Runner
# Traceable to:
#   - .agents/skills/figure-it-out/SKILL.md
#   - .agents/skills/software-factory/SKILL.md
#   - .agents/skills/implement-spec/SKILL.md
#   - .agents/skills/poteto-mode/playbooks/autonomous-run.md
#   - .agents/skills/poteto-mode/worker.md
#   - .agents/skills/poteto-tdd/SKILL.md
#   - .agents/skills/code-review/SKILL.md
#   - .agents/skills/show-me-your-work/SKILL.md
#   - .agents/skills/principle-make-operations-idempotent/SKILL.md
#   - .agents/skills/principle-separate-before-serializing-shared-state/SKILL.md
set -euo pipefail

export PATH="$HOME/.local/share/mise/shims:$HOME/.local/bin:$HOME/.pi/agent/bin:$PATH"
if [ -z "${AGY_ACP_CLI:-}" ] && [ -x "$HOME/.local/bin/agy" ]; then
  export AGY_ACP_CLI="$HOME/.local/bin/agy"
fi

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

# Default feature when --feature is omitted; CLI flags below override it.
FEATURE="muse-bootstrap-v14"
MODEL="antigravity-acp-cli/gemini-pro-orchestrator-neon"
THINKING="max"
MAX_TICKETS=0
MAX_RETRIES=3
TARGET_TICKET=""
DRY_RUN=0
RUN_BROWSER_TESTS=1

while [ "$#" -gt 0 ]; do
  case "$1" in
    --feature) FEATURE="$2"; shift 2 ;;
    --model) MODEL="$2"; shift 2 ;;
    --thinking) THINKING="$2"; shift 2 ;;
    --max-tickets) MAX_TICKETS="$2"; shift 2 ;;
    --max-retries) MAX_RETRIES="$2"; shift 2 ;;
    --ticket) TARGET_TICKET="$2"; shift 2 ;;
    --browser-tests) RUN_BROWSER_TESTS=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    *)
      printf 'Unknown flag: %s\n' "$1" >&2
      exit 2
      ;;
  esac
done

SPEC_REL=".scratch/${FEATURE}/spec.md"
ISSUES_DIR="${REPO_ROOT}/.scratch/${FEATURE}/issues"
LOG_ROOT="${REPO_ROOT}/.cache/loop/${FEATURE}"
WT_ROOT="$(dirname "$REPO_ROOT")/muse-bootstrap-wt-${FEATURE}"
mkdir -p "${LOG_ROOT}/prompts" "${LOG_ROOT}/logs" "${LOG_ROOT}/reviews" "${LOG_ROOT}/sessions"

log_decision() {
  bash "${REPO_ROOT}/scripts/loop/log-decision.sh" "$FEATURE" "$@"
}

# Compute next ready frontier ticket using node for deterministic parsing.
next_frontier_json() {
  node - "$ISSUES_DIR" "$TARGET_TICKET" <<'NODE'
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const [issuesDir, targetNum] = process.argv.slice(2);
const files = readdirSync(issuesDir).filter((f) => f.endsWith(".md")).sort();

const tickets = files.map((file) => {
  const full = path.join(issuesDir, file);
  const text = readFileSync(full, "utf8");
  const numMatch = file.match(/^(\d+)-/);
  const num = numMatch ? numMatch[1] : file;
  const titleMatch = text.match(/^#\s+(.+)$/m);
  const statusMatch = text.match(/^\*\*Status:\*\*\s*(\S+)/m);
  const blockedMatch = text.match(/^\*\*Blocked by:\*\*\s*(.+)$/m);
  const skillsMatch = text.match(/^\*\*Skills:\*\*\s*(.+)$/m);
  const blockedRaw = blockedMatch ? blockedMatch[1].trim() : "None";
  const blockers = /^none\b/i.test(blockedRaw)
    ? []
    : (blockedRaw.match(/\b\d{2}\b/g) ?? []);
  return {
    num,
    file,
    relPath: `.scratch/${path.basename(path.dirname(issuesDir))}/issues/${file}`,
    title: titleMatch ? titleMatch[1].trim() : file,
    status: statusMatch ? statusMatch[1].trim() : "unknown",
    blockers,
    skills: skillsMatch ? skillsMatch[1].trim() : "",
  };
});

const resolvedSet = new Set(
  tickets.filter((t) => t.status === "resolved").map((t) => t.num),
);

const frontier = tickets.filter((t) => {
  if (t.status === "resolved" || t.status === "ready-for-human" || t.status === "wontfix") {
    return false;
  }
  return t.blockers.every((b) => resolvedSet.has(b));
});

let picked = null;
if (targetNum) {
  picked = frontier.find((t) => t.num === targetNum) ?? null;
} else {
  picked = frontier[0] ?? null;
}

console.log(JSON.stringify({
  total: tickets.length,
  resolved: resolvedSet.size,
  frontier: frontier.map((t) => ({ num: t.num, title: t.title, status: t.status })),
  picked,
}, null, 2));
NODE
}

update_ticket_status() {
  local ticket_file="$1"
  local new_status="$2"
  local note="${3:-}"
  node - "$ticket_file" "$new_status" "$note" <<'NODE'
import { readFileSync, writeFileSync } from "node:fs";
const [file, status, note] = process.argv.slice(2);
let text = readFileSync(file, "utf8");
text = text.replace(/^\*\*Status:\*\*\s*\S+/m, `**Status:** ${status}`);
if (status === "resolved") {
  text = text.replace(/^- \[ \] /gm, "- [x] ");
}
if (note) {
  const stamp = new Date().toISOString();
  if (!text.includes("## Resolution")) {
    text = `${text.trimEnd()}\n\n## Resolution\n`;
  }
  text = `${text.trimEnd()}\n- [${stamp}] ${note}\n`;
}
writeFileSync(file, text, "utf8");
NODE
}

sync_spec_status_if_complete() {
  node - "$ISSUES_DIR" "${REPO_ROOT}/${SPEC_REL}" <<'NODE'
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const [issuesDir, specPath] = process.argv.slice(2);
if (!existsSync(issuesDir) || !existsSync(specPath)) process.exit(0);
const files = readdirSync(issuesDir).filter((f) => f.endsWith(".md"));
if (files.length === 0) process.exit(0);
const allResolved = files.every((file) => {
  const text = readFileSync(path.join(issuesDir, file), "utf8");
  return /^\*\*Status:\*\*\s*resolved\s*$/m.test(text);
});
if (!allResolved) process.exit(0);
const specText = readFileSync(specPath, "utf8");
const nextSpec = specText.replace(/^\*\*Status:\*\*\s*\S+/m, "**Status:** resolved");
if (nextSpec !== specText) {
  writeFileSync(specPath, nextSpec, "utf8");
}
NODE
}

dedupe_skills_csv() {
  node - "$@" <<'NODE'
const seen = new Set();
const out = [];
for (const arg of process.argv.slice(2)) {
  for (const part of arg.split(",")) {
    const skill = part.trim();
    if (skill && !seen.has(skill)) {
      seen.add(skill);
      out.push(skill);
    }
  }
}
process.stdout.write(out.join(", "));
NODE
}

sort_decisions_chronologically() {
  local decisions_file="$1"
  node - "$decisions_file" <<'NODE'
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const [file] = process.argv.slice(2);
if (!existsSync(file)) process.exit(0);
const lines = readFileSync(file, "utf8").split(/\r?\n/).filter((l) => l.length > 0);
if (lines.length <= 2) process.exit(0);
const [header, ...rows] = lines;
const seen = new Set();
const uniqueRows = [];
for (const row of rows) {
  if (seen.has(row)) continue;
  seen.add(row);
  uniqueRows.push(row);
}
uniqueRows.sort((a, b) => {
  const tsA = a.split("\t")[0] ?? "";
  const tsB = b.split("\t")[0] ?? "";
  return tsA.localeCompare(tsB);
});
writeFileSync(file, `${[header, ...uniqueRows].join("\n")}\n`, "utf8");
NODE
}

run_brake1_gates() {
  local wt_dir="$1"
  local base_sha="$2"
  local gate_log="$3"
  {
    echo "=== BRAKE 1: DETERMINISTIC GATES ($(date -u +%Y-%m-%dT%H:%M:%SZ)) ==="
    cd "$wt_dir"
    if [ -n "$(git status --porcelain)" ]; then
      echo "ERROR: worktree has uncommitted changes:"
      git status --short
      return 1
    fi
    local ahead
    ahead="$(git rev-list --count "${base_sha}..HEAD")"
    if [ "$ahead" -lt 1 ]; then
      echo "ERROR: branch has 0 commits ahead of base ${base_sha}"
      return 1
    fi
    echo "--- pnpm --filter @muse/shared build ---"
    pnpm --filter @muse/shared build
    echo "--- pnpm typecheck ---"
    pnpm typecheck
    echo "--- pnpm build ---"
    pnpm build
    echo "--- pnpm test ---"
    pnpm test
    if [ "$RUN_BROWSER_TESTS" -eq 1 ]; then
      echo "--- pnpm test:browser ---"
      pnpm test:browser
    fi
    echo "--- pnpm run check:guardrails ---"
    pnpm run check:guardrails
    echo "--- pnpm run check:traceability -- --feature ${FEATURE} --base ${base_sha} ---"
    pnpm run check:traceability -- --feature "$FEATURE" --base "$base_sha"
    echo "=== BRAKE 1 PASSED ==="
  } > "$gate_log" 2>&1
}

run_brake2_review() {
  local wt_dir="$1"
  local base_sha="$2"
  local ticket_rel="$3"
  local review_log="$4"
  local gate_log="$5"
  local ticket_num="$6"
  local attempt_num="$7"
  local prompt_file="${LOG_ROOT}/prompts/t${ticket_num}-review-${attempt_num}.md"

  cat > "$prompt_file" <<EOF
Read ${wt_dir}/.agents/skills/poteto-mode/worker.md before anything else.

You are a cold-start independent two-axis Code Reviewer following ${wt_dir}/.agents/skills/code-review/SKILL.md.
Review the diff between ${base_sha} and HEAD in ${wt_dir}. Do NOT edit any files.

1. Read ${wt_dir}/AGENTS.md, ${wt_dir}/GLOSSARY.md, ${wt_dir}/.agents/skills/code-review/SKILL.md, ${wt_dir}/.agents/skills/shadcn/SKILL.md, ${wt_dir}/${SPEC_REL}, and ${wt_dir}/${ticket_rel}.
2. Read the freshly verified Brake 1 deterministic gate output at ${gate_log} instead of re-running the full test suite (all build, typecheck, unit tests, guardrails, and traceability already passed on HEAD).
3. Inspect the commit list: git log ${base_sha}..HEAD --oneline
4. Inspect the diff: git diff --stat ${base_sha}..HEAD and git diff ${base_sha}..HEAD
5. Evaluate BOTH axes separately:
   - \`## Standards\`: adherence to AGENTS.md, GLOSSARY.md, shadcn rules, UI/business isolation, Fowler smell baseline, and valid Skills: commit trailers.
   - \`## Spec\`: every acceptance criterion in ${ticket_rel} checked against real code and behavior tests (missing/partial items, scope creep, wrong behavior).
6. Only fail for real blocking violations: missing/broken acceptance criteria, broken isolation/security invariants, untested behavior claims, or missing skill traceability. Ignore nitpicks.
7. End your reply with ONE exact final line:
   REVIEW_VERDICT: PASS
   or
   REVIEW_VERDICT: FAIL
EOF

  (
    cd "$wt_dir"
    pi --model "$MODEL" --thinking "$THINKING" --no-mcp --session-dir "${LOG_ROOT}/sessions" --approve -p "$(cat "$prompt_file")" < /dev/null
  ) > "$review_log" 2>&1 || true

  if grep -qE '^REVIEW_VERDICT:[[:space:]]*PASS[[:space:]]*$' "$review_log"; then
    return 0
  fi
  return 1
}

build_impl_prompt() {
  local wt_dir="$1"
  local base_sha="$2"
  local ticket_rel="$3"
  local ticket_skills="$4"
  local prompt_out="$5"
  local feedback_file="${6:-}"

  cat > "$prompt_out" <<EOF
Read ${wt_dir}/.agents/skills/poteto-mode/worker.md before anything else.

## Goal
Implement ticket \`${ticket_rel}\` in worktree \`${wt_dir}\` (base commit \`${base_sha}\`), following project rules and Matt/Poteto skills so every decision and commit is traceable back to its skills.

## Mandatory Reading Before Editing
1. ${wt_dir}/AGENTS.md
2. ${wt_dir}/GLOSSARY.md
3. ${wt_dir}/${SPEC_REL}
4. ${wt_dir}/${ticket_rel}
5. Every skill listed in the ticket's **Skills:** line: ${ticket_skills}

## Mandatory Execution Rules
- Follow \`.agents/skills/poteto-tdd/SKILL.md\` (Red -> Green vertical slices at public seams, testing observable behavior not internal details).
- Follow \`.agents/skills/shadcn/SKILL.md\` and AGENTS.md UI/business isolation whenever touching \`packages/web/\`.
- Follow \`.agents/skills/codebase-design/SKILL.md\` for deep modules and clean seams.
- Do NOT edit \`.scratch/${FEATURE}/issues/*.md\` status (the orchestrator updates ticket status after merge).
- Do NOT spawn nested \`code-review\` subagents inside this implementer turn; commit as soon as all deterministic gates below pass, because the outer loop automatically runs an isolated cold-start dual-axis \`code-review\` (Brake 2) right after you finish.
- Before finishing, run and verify ALL of:
  - \`pnpm --filter @muse/shared build\`
  - \`pnpm typecheck\`
  - \`pnpm build\`
  - \`pnpm test\`
  - \`pnpm test:browser\`
  - \`pnpm run check:guardrails\`
  - \`pnpm run check:traceability -- --feature ${FEATURE} --base ${base_sha}\`
- Commit all changes cleanly on the current worktree branch with a conventional commit title and a \`Skills:\` trailer listing the exact \`.agents/skills/...\` files used, e.g.:
  \`\`\`
  feat(scope): concise summary

  Skills: ${ticket_skills}
  \`\`\`
- Leave \`git status\` completely clean. Do NOT push to any remote.
EOF

  if [ -n "$feedback_file" ] && [ -s "$feedback_file" ]; then
    {
      printf '\n## Prior Attempt Failure / Review Feedback (MUST FIX ALL)\n\n```text\n'
      tail -n 220 "$feedback_file"
      printf '\n```\n'
    } >> "$prompt_out"
  fi
}

echo "=== Muse Local Bootstrap Loop ==="
echo "Repo:      ${REPO_ROOT}"
echo "Feature:   ${FEATURE}"
echo "Model:     ${MODEL} (thinking=${THINKING})"
echo "MaxRetry:  ${MAX_RETRIES}"

cd "$REPO_ROOT"
INTEGRATION_BRANCH="$(git rev-parse --abbrev-ref HEAD)"
echo "Branch:    ${INTEGRATION_BRANCH}"

PROCESSED=0

while true; do
  STATE_JSON="$(next_frontier_json)"
  PICKED_NUM="$(printf '%s' "$STATE_JSON" | jq -r '.picked.num // empty')"

  if [ -z "$PICKED_NUM" ]; then
    echo "No more ready frontier tickets."
    printf '%s\n' "$STATE_JSON"
    break
  fi

  PICKED_REL="$(printf '%s' "$STATE_JSON" | jq -r '.picked.relPath')"
  PICKED_TITLE="$(printf '%s' "$STATE_JSON" | jq -r '.picked.title')"
  PICKED_SKILLS="$(printf '%s' "$STATE_JSON" | jq -r '.picked.skills')"
  PICKED_ABS="${REPO_ROOT}/${PICKED_REL}"

  echo ""
  echo ">>> Frontier Ticket #${PICKED_NUM}: ${PICKED_TITLE}"
  echo "    File:   ${PICKED_REL}"
  echo "    Skills: ${PICKED_SKILLS}"

  if [ "$DRY_RUN" -eq 1 ]; then
    echo "[dry-run] Would create worktree ${WT_ROOT}/t${PICKED_NUM} on branch loop/${FEATURE}/t${PICKED_NUM} and invoke pi (${MODEL}, ${THINKING})."
    break
  fi

  if [ -n "$(git status --porcelain)" ]; then
    echo "ERROR: Integration worktree ${REPO_ROOT} is dirty; refusing to start ticket #${PICKED_NUM}." >&2
    exit 1
  fi

  BASE_SHA="$(git rev-parse HEAD)"
  BRANCH_NAME="loop/${FEATURE}/t${PICKED_NUM}"
  WT_DIR="${WT_ROOT}/t${PICKED_NUM}"

  # Idempotent worktree preparation (separate-before-serializing-shared-state).
  mkdir -p "$WT_ROOT"
  if [ -d "$WT_DIR" ]; then
    git worktree remove --force "$WT_DIR" >/dev/null 2>&1 || rm -rf "$WT_DIR"
  fi
  git worktree prune
  if git show-ref --verify --quiet "refs/heads/${BRANCH_NAME}"; then
    git branch -D "$BRANCH_NAME" >/dev/null 2>&1 || true
  fi
  git worktree add -b "$BRANCH_NAME" "$WT_DIR" "$BASE_SHA"

  # Ensure workspace node_modules exist inside isolated worktree.
  echo "[t${PICKED_NUM}] Installing workspace dependencies in worktree..."
  (
    cd "$WT_DIR"
    pnpm install --offline --frozen-lockfile >/dev/null 2>&1 || pnpm install --frozen-lockfile >/dev/null 2>&1
  )

  update_ticket_status "$PICKED_ABS" "claimed"
  log_decision "t${PICKED_NUM}-claim" \
    "Claimed ticket #${PICKED_NUM} in isolated worktree ${BRANCH_NAME}" \
    "Isolated worktree avoids shared mutable state per .agents/skills/principle-separate-before-serializing-shared-state/SKILL.md and .agents/skills/implement-spec/SKILL.md" \
    "${PICKED_REL}@${BASE_SHA:0:8}" \
    "claimed"

  ATTEMPT=1
  FEEDBACK_FILE=""
  SUCCESS=0

  while [ "$ATTEMPT" -le "$MAX_RETRIES" ]; do
    echo "[t${PICKED_NUM}] Attempt ${ATTEMPT}/${MAX_RETRIES} via pi (${MODEL}, thinking=${THINKING})..."
    PROMPT_FILE="${LOG_ROOT}/prompts/t${PICKED_NUM}-attempt-${ATTEMPT}.md"
    IMPL_LOG="${LOG_ROOT}/logs/t${PICKED_NUM}-attempt-${ATTEMPT}.log"
    GATE_LOG="${LOG_ROOT}/logs/t${PICKED_NUM}-gate-${ATTEMPT}.log"
    REVIEW_LOG="${LOG_ROOT}/reviews/t${PICKED_NUM}-review-${ATTEMPT}.md"

    build_impl_prompt "$WT_DIR" "$BASE_SHA" "$PICKED_REL" "$PICKED_SKILLS" "$PROMPT_FILE" "$FEEDBACK_FILE"

    (
      cd "$WT_DIR"
      pi --model "$MODEL" --thinking "$THINKING" --no-mcp --session-dir "${LOG_ROOT}/sessions" --approve -p "$(cat "$PROMPT_FILE")" < /dev/null
    ) > "$IMPL_LOG" 2>&1 || true

    if ! run_brake1_gates "$WT_DIR" "$BASE_SHA" "$GATE_LOG"; then
      echo "[t${PICKED_NUM}] Brake 1 FAILED on attempt ${ATTEMPT}. See ${GATE_LOG}"
      log_decision "t${PICKED_NUM}-brake1" \
        "Brake 1 deterministic gates failed on attempt ${ATTEMPT}" \
        "Refusing to advance without green gates per .agents/skills/principle-prove-it-works/SKILL.md and .agents/skills/software-factory/SKILL.md" \
        ".cache/loop/${FEATURE}/logs/t${PICKED_NUM}-gate-${ATTEMPT}.log" \
        "retry"
      FEEDBACK_FILE="$GATE_LOG"
      ATTEMPT=$((ATTEMPT + 1))
      continue
    fi

    echo "[t${PICKED_NUM}] Brake 1 PASSED. Running Brake 2 cold dual-axis Code Review..."
    if ! run_brake2_review "$WT_DIR" "$BASE_SHA" "$PICKED_REL" "$REVIEW_LOG" "$GATE_LOG" "$PICKED_NUM" "$ATTEMPT"; then
      echo "[t${PICKED_NUM}] Brake 2 Code Review FAILED on attempt ${ATTEMPT}. See ${REVIEW_LOG}"
      log_decision "t${PICKED_NUM}-brake2" \
        "Cold two-axis Code Review requested rework on attempt ${ATTEMPT}" \
        "Independent Standards+Spec review caught blocking findings per .agents/skills/code-review/SKILL.md" \
        ".cache/loop/${FEATURE}/reviews/t${PICKED_NUM}-review-${ATTEMPT}.md" \
        "rework"
      FEEDBACK_FILE="$REVIEW_LOG"
      ATTEMPT=$((ATTEMPT + 1))
      continue
    fi

    echo "[t${PICKED_NUM}] Brake 2 Code Review PASSED!"
    SUCCESS=1
    break
  done

  if [ "$SUCCESS" -ne 1 ]; then
    cd "$REPO_ROOT"
    echo "[t${PICKED_NUM}] Exceeded max retries (${MAX_RETRIES}). Escalating to ready-for-human."
    update_ticket_status "$PICKED_ABS" "ready-for-human" "Stopped after ${MAX_RETRIES} attempts; inspect branch ${BRANCH_NAME} and logs under .cache/loop/${FEATURE}/"
    log_decision "t${PICKED_NUM}-escalate" \
      "Escalated ticket #${PICKED_NUM} to ready-for-human after ${MAX_RETRIES} failed rounds" \
      "Cap loop retries before human review per .agents/skills/software-factory/SKILL.md" \
      ".cache/loop/${FEATURE}/logs/t${PICKED_NUM}-gate-${MAX_RETRIES}.log" \
      "ready-for-human"
    git add "$PICKED_ABS" "${REPO_ROOT}/.scratch/${FEATURE}/decisions.tsv"
    git commit -m "chore(loop): mark ticket ${PICKED_NUM} ready-for-human after ${MAX_RETRIES} attempts

Skills: .agents/skills/software-factory/SKILL.md, .agents/skills/show-me-your-work/SKILL.md"
    exit 1
  fi

  # Serial merge into integration branch by single writer.
  echo "[t${PICKED_NUM}] Merging ${BRANCH_NAME} into ${INTEGRATION_BRANCH}..."
  cd "$REPO_ROOT"
  # Preserve any unstaged rows appended to decisions.tsv during claim/retries so
  # retro tickets that also append to decisions.tsv never abort git merge.
  DECISIONS_REL=".scratch/${FEATURE}/decisions.tsv"
  PENDING_DECISIONS_ROWS="$(git diff -- "$DECISIONS_REL" | grep -E '^\+[0-9]{4}-' | sed 's/^+//' || true)"
  git checkout -- "$PICKED_ABS" "$DECISIONS_REL" >/dev/null 2>&1 || true
  MERGE_SKILLS="$(dedupe_skills_csv "$PICKED_SKILLS" ".agents/skills/implement-spec/SKILL.md" ".agents/skills/code-review/SKILL.md")"
  git merge --no-ff "$BRANCH_NAME" -m "merge(${FEATURE}): integrate ticket ${PICKED_NUM} (${PICKED_TITLE})

Skills: ${MERGE_SKILLS}"

  if [ -n "$PENDING_DECISIONS_ROWS" ]; then
    printf '%s\n' "$PENDING_DECISIONS_ROWS" >> "${REPO_ROOT}/${DECISIONS_REL}"
  fi

  MERGED_SHA="$(git rev-parse --short HEAD)"
  update_ticket_status "$PICKED_ABS" "resolved" "Integrated at ${MERGED_SHA} via ${MODEL} (${THINKING}); Brake 1 gates & Brake 2 dual-axis review passed."
  sync_spec_status_if_complete
  log_decision "t${PICKED_NUM}-integrated" \
    "Integrated ticket #${PICKED_NUM} (${PICKED_TITLE}) on ${INTEGRATION_BRANCH}" \
    "Passed TDD gates and cold dual-axis review per .agents/skills/implement-spec/SKILL.md and .agents/skills/code-review/SKILL.md" \
    "commit ${MERGED_SHA}, ${PICKED_REL}" \
    "resolved"
  sort_decisions_chronologically "${REPO_ROOT}/${DECISIONS_REL}"

  git add "$PICKED_ABS" "${REPO_ROOT}/${DECISIONS_REL}" "${REPO_ROOT}/${SPEC_REL}"
  git commit -m "docs(loop): mark ticket ${PICKED_NUM} resolved and log audit trail

Skills: .agents/skills/show-me-your-work/SKILL.md, .agents/skills/implement-spec/SKILL.md"

  # Cleanup worktree after successful integration.
  git worktree remove --force "$WT_DIR" >/dev/null 2>&1 || rm -rf "$WT_DIR"
  git worktree prune
  git branch -D "$BRANCH_NAME" >/dev/null 2>&1 || true

  # Post-merge sanity check on integration branch.
  pnpm run check:guardrails
  pnpm run check:traceability -- --feature "$FEATURE"

  PROCESSED=$((PROCESSED + 1))
  echo ">>> Ticket #${PICKED_NUM} RESOLVED and integrated at ${MERGED_SHA}."

  if [ -n "$TARGET_TICKET" ]; then
    break
  fi
  if [ "$MAX_TICKETS" -gt 0 ] && [ "$PROCESSED" -ge "$MAX_TICKETS" ]; then
    echo "Reached --max-tickets ${MAX_TICKETS}; stopping cleanly."
    break
  fi
done

echo "=== Bootstrap loop finished (processed=${PROCESSED}) ==="
