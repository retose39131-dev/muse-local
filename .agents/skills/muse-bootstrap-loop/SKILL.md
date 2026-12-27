---
name: muse-bootstrap-loop
description: Self-bootstrapping autonomous development loop for Muse Local combining Matt Pocock skills, Poteto mode playbooks, shadcn rules, and remote pi (deepseek-v4.1-flash, max) scheduling via Rex.
---

# Muse Bootstrap Loop

Drives **Muse Local** continuously toward real Meta Muse parity across **Architecture**, **Functionality**, and **UI**, while keeping every artifact, decision, and commit traceable back to repository skills.

## Core Lineage (Skill Traceability)

- **Workflow & Autonomy**: `.agents/skills/figure-it-out/SKILL.md`, `.agents/skills/software-factory/SKILL.md`, `.agents/skills/implement-spec/SKILL.md`, `.agents/skills/poteto-mode/playbooks/autonomous-run.md`
- **Specs & Vertical Slices**: `.agents/skills/to-spec/SKILL.md`, `.agents/skills/to-tickets/SKILL.md`, `.agents/skills/domain-modeling/SKILL.md`
- **Architecture & Deep Modules**: `.agents/skills/improve-codebase-architecture/SKILL.md`, `.agents/skills/codebase-design/SKILL.md`, `.agents/skills/principle-redesign-from-first-principles/SKILL.md`, `.agents/skills/principle-minimize-reader-load/SKILL.md`
- **Implementation Discipline**: `.agents/skills/poteto-tdd/SKILL.md`, `.agents/skills/shadcn/SKILL.md`, `.agents/skills/poteto-mode/worker.md`
- **Three Brakes & Self-Bootstrap**: `.agents/skills/code-review/SKILL.md`, `.agents/skills/verify-muse/SKILL.md`, `.agents/skills/maintain-verification-skill/SKILL.md`, `.agents/skills/show-me-your-work/SKILL.md`, `.agents/skills/retro/SKILL.md`, `.agents/skills/principle-encode-lessons-in-structure/SKILL.md`

## Loop State Machine (Per Frontier Ticket)

1. **Frontier Selection**: Scan `.scratch/<feature>/issues/*.md`, pick the lowest-numbered unresolved ticket whose `Blocked by` edges are all `resolved`.
2. **Isolated Worktree**: Create/reset an isolated git worktree (`../muse-bootstrap-wt-<feature>/tNN`) on branch `loop/<feature>/tNN` (`principle-separate-before-serializing-shared-state`).
3. **Implementer Run**: Dispatch fresh `pi --model opencode-go/deepseek-v4.1-flash --thinking max --no-mcp --session-dir ... --approve -p ...` with `poteto-mode/worker.md` as line 1, `AGENTS.md`, `GLOSSARY.md`, spec, ticket, and every referenced skill.
4. **Brake 1 (Deterministic Gates)**: Independently execute `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails && pnpm run check:traceability -- --feature <feature> --base <base>`. Never trust worker self-reports (`principle-prove-it-works`). Browser tests are on by default.
5. **Brake 2 (Cold Dual-Axis Code Review)**: Dispatch a separate cold-start `pi` following `.agents/skills/code-review/SKILL.md` (`## Standards` + `## Spec`). Fail triggers fresh rework (capped at `--max-retries 3`, else escalate to `ready-for-human`).
6. **Serial Integration & Audit Trail**: Single writer merges into integration branch, marks ticket `resolved` (checking off verified criteria), updates `spec.md` to `resolved` when the full graph finishes, appends a chronologically ordered skill-cited row to `.scratch/<feature>/decisions.tsv` via `scripts/loop/log-decision.sh`, and cleans up the worktree.
7. **Brake 3 & Retro Bootstrap**: Run local `pnpm test:browser` + `pnpm run verify:muse` (require 0 pageErrors / 0 consoleErrors and record the `.cache/verify-muse/<runId>/report.json` path in `decisions.tsv`), then run the Retro ticket with `node scripts/loop/check-guardrails.mjs --strict-ratchet` to lock exact `scripts/loop/ratchet-limits.json` baselines and update `.agents/skills/verify-muse/` so the next wave starts strictly stronger.

## Hard Guards (do not bypass)

- `pnpm run check:guardrails` (add `--strict-ratchet` for Retro lock-in):
  - **Ratchets**: `scripts/loop/ratchet-limits.json` file-line ceilings are exact and hard-checked in both directions across all controlled files (including the next-batch targets `proxy.ts`, `notifications/service.ts`, `browser-tools.ts`, `permissions-settings-panel.tsx`, `use-thread-chat.ts`); `rawHexAllowlist` caps are exact.
  - **i18n**: `SENTINEL_REASON_TEMPLATES` stays locale-neutral English (`[i18n-sentinel]`); Chinese copy lives in Web i18n.
  - **shadcn/Radix**: `components.json` stays aligned; no `space-x-*`/`space-y-*`; no manual z-index on Radix overlays; Radix `Tabs` must render matching `TabsPrimitive.Content` and never attach `onClick` to `TabsPrimitive.Trigger` (`[shadcn-tabs]`); `ModalDialog` renders `DialogPrimitive.Overlay` and `DialogPrimitive.Description` (`[shadcn-dialog]`).
  - **Events & isolation**: every dispatched `CustomEvent` has a live listener; global Escape handlers honor `event.defaultPrevented`; shared UI (`components/ui`, `components/common`) never calls `api.*`/`fetch`/`WebSocket`; Brake 1 defaults `RUN_BROWSER_TESTS=1` and includes `pnpm test:browser`.
  - **Sentinel boundaries**: the proxy resolves run identity from validated server-side active runs (`resolveActiveRunId`, `isRunActive`, `resolveProxyActiveRunId`), strips `x-muse-run-id` before forwarding (`[sentinel-proxy]`); loopback trust parses IPv4 octets via `isLoopbackIpv4Literal` instead of a `127.*` prefix match (`[sentinel-loopback]`).
  - **Verification & docs**: `scripts/verify-muse.mjs` asserts `runtime.no_page_errors` with `pageErrors.length === 0 && consoleErrors.length === 0` (`[verify-console]`); `verify-muse` and `muse-bootstrap-loop` skill docs describe current state instead of ticket changelog phrasing (`[docs-current-state]`).
- `pnpm run check:traceability`: spec/ticket/retro `**Skills:**` paths, `decisions.tsv` Skill references, and non-merge commit `Skills:` trailers must resolve; decision evidence must resolve commit SHAs, repo paths, `path@sha`, cache artifact patterns, or existing absolute artifact paths.
- Retro lesson placement: mechanical lessons become a rule in `scripts/loop/check-guardrails.mjs` or `scripts/loop/verify-traceability.mjs`; only judgement calls stay in written standards/comments.

## Running on Remote Host via Rex

```bash
# Dry-run frontier inspection
bash scripts/loop/bootstrap-loop.sh --feature muse-bootstrap-v6 --dry-run

# Run next N frontier tickets with deepseek-v4.1-flash max
bash scripts/loop/bootstrap-loop.sh \
  --feature muse-bootstrap-v6 \
  --model opencode-go/deepseek-v4.1-flash \
  --thinking max \
  --max-tickets 2
```
