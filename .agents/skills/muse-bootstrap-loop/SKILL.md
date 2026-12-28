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
  - **Docs & ratchets**: required steering/domain docs and ADRs stay present and non-empty (`[docs]`); `scripts/loop/ratchet-limits.json` file-line ceilings match exact `countLines()` values and are hard-checked in both directions across all controlled files, including the onboarded v10 targets (`packages/sandbox/src/a11y.ts`, `packages/shared/src/sandbox.ts`, `packages/control-plane/src/auth/service.ts`, `packages/control-plane/src/connectors/mcp/http-transport.ts`, `packages/web/src/components/views/library-view.tsx`, `packages/control-plane/src/connectors/tools.ts`, `packages/control-plane/src/sandbox/tools.ts`, `packages/web/src/components/sidebar.tsx`) (`[ratchet]`); `rawHexAllowlist` caps are exact.
  - **i18n**: `SENTINEL_REASON_TEMPLATES` stays locale-neutral English (`[i18n-sentinel]`); Chinese copy lives in Web i18n.
  - **Brand consistency**: user-facing approval copy in `packages/control-plane/src/` and `packages/web/src/` addresses the agent as `Muse`; legacy `Phoenix 想要` / `Phoenix wants` approval strings fail (`[brand-consistency]`).
  - **shadcn/Radix**: `components.json` stays aligned (`[shadcn]`); no `space-x-*`/`space-y-*`; no manual z-index on Radix overlays; no raw `animate-spin` outside `components/ui/spinner.tsx` — render `<Spinner />` (`[shadcn-spinner]`); no raw `bg-black/*` or `bg-white/*` backdrops — use semantic scrim tokens (`[shadcn-backdrop]`); no raw `type="checkbox"` outside `components/ui/checkbox.tsx` — render `<Checkbox />` (`[shadcn-checkbox]`); `FieldGroup`/`FormField` stay exported and connector forms render no raw `<label>` (`[shadcn-field-group]`); `escapeHtml` has one shared definition in `lib/markdown-editor.ts` (`[escape-html]`); `artifact-preview.tsx` renders Markdown artifacts through shared `<MarkdownContent>` and defines no duplicate `MarkdownPreview`/`parseInline` renderer (`[artifact-markdown-single-source]`); Radix `Tabs` renders matching `TabsPrimitive.Content` and never attaches `onClick` to `TabsPrimitive.Trigger` (`[shadcn-tabs]`); `ModalDialog` renders `DialogPrimitive.Overlay` and `DialogPrimitive.Description`, and Settings permissions surfaces render inline without nested `ModalDialog` (`[shadcn-dialog]`).
  - **Events & isolation**: every dispatched `CustomEvent` has a live listener and global Escape handlers honor `event.defaultPrevented` (`[event-contract]`); modules under `packages/web/src/components` (excluding tests) never call `api.*`/`fetch`/`new WebSocket` or import `lib/api` — data and mutations live in hooks/containers (`[isolation]`); Brake 1 defaults `RUN_BROWSER_TESTS=1` and includes `pnpm test:browser` (`[gate]`).
  - **Sentinel boundaries**: proxy run identity uses validated server-side active runs (`resolveActiveRunId`, `isRunActive`, `resolveProxyActiveRunId`) and strips `x-muse-run-id` before forwarding; `resolveProxyRunId()` fails closed by default and legacy `x-muse-run-id` fallback requires explicit `allowLegacyHeaderFallback === true`, which production never enables (`[sentinel-proxy]`); per-Run proxy tokens are minted, parsed, and revoked in `sentinel/proxy-run-auth.ts`, validated with `isRunActive()`, prioritized by `resolveProxyRunId()`, and `Proxy-Authorization` is hop-by-hop stripped before forwarding/audit (`[sentinel-per-run-proxy]`); loopback trust parses IPv4 octets via `isLoopbackIpv4Literal` instead of a `127.*` prefix match (`[sentinel-loopback]`); Control Plane Gmail inbox and full-message reads call `sanitizeGmailSummary` / `sanitizeGmailDetail` from `sentinel/email-filter.ts` and expose `redacted` / `redactionNotice` on full detail responses (`[gmail-sanitize]`); untrusted external tool outputs pass through `sentinel/prompt-injection.ts` (`detectPromptInjection`, `isUntrustedOutputTool`, `wrapUntrustedToolOutput`), `SENTINEL_REASON_CODES` / `RUN_TAINT_SOURCES` include `prompt_injection_detected`, and `chat/tool-execution.ts` detects, fences, and taints detected output (`[sentinel-prompt-injection]`); Google Calendar agenda reads exist at `GET /api/connectors/calendar/events` and redact invite text through `sanitizeCalendarEvent` in `sentinel/email-filter.ts` (`[calendar-agenda]`).
  - **Verification & docs**: `scripts/verify-muse.mjs` asserts `runtime.no_page_errors` with `pageErrors.length === 0 && consoleErrors.length === 0` across the 29-check live suite (`[verify-console]`); it drives `sandbox_run_command` egress through the running Control Plane's own `SentinelProxy` with no standalone in-harness proxy (`[verify-live-proxy]`), exercises sanitized Gmail full-body detail rendering through `email-detail-body`, `email-detail-redacted-notice`, Discuss, and Draft Reply (`[verify-email-detail]`), proves `/injected-article` indirect prompt-injection detection/fencing/taint escalation (`[verify-prompt-injection]`), proves a fresh injection-only Run whose single `browser_navigate` snapshot scan fences output and whose subsequent live `SentinelProxy` `sandbox_run_command` request to `/verify-pi-proxy-egress` pauses with `prompt_injection_egress_requires_approval` (not `tainted_egress_requires_approval`) and is denied through the real `ApprovalCard` UI without reaching upstream (`[verify-proxy-injection]`), proves fullscreen DocumentEditor outline navigation lists H1–H3 `document-outline-item` entries while excluding fenced code comments and jumps cleanly to a selected heading (`[verify-document-outline]`), and proves the Right Drawer Calendar agenda list/detail/Discuss/Prepare flow (`[verify-calendar-agenda]`); `verify-muse` and `muse-bootstrap-loop` skill docs describe current state instead of ticket-changelog phrasing (`[docs-current-state]`); every guard ID emitted by `check-guardrails.mjs` is documented in this Hard Guards section so an operator who sees `[guard-id]` can find its rule (`[guard-doc-sync]`).
- `pnpm run check:traceability`: spec/ticket/retro `**Skills:**` paths, `decisions.tsv` Skill references, and non-merge commit `Skills:` trailers must resolve; decision evidence must resolve commit SHAs, repo paths, `path@sha`, cache artifact patterns, or existing absolute artifact paths.
- Retro lesson placement: mechanical lessons become a rule in `scripts/loop/check-guardrails.mjs` or `scripts/loop/verify-traceability.mjs`; only judgement calls stay in written standards/comments.

## Running on Remote Host via Rex

```bash
# Dry-run frontier inspection
bash scripts/loop/bootstrap-loop.sh --feature muse-bootstrap-v9 --dry-run

# Run next N frontier tickets with deepseek-v4.1-flash max
bash scripts/loop/bootstrap-loop.sh \
  --feature muse-bootstrap-v9 \
  --model opencode-go/deepseek-v4.1-flash \
  --thinking max \
  --max-tickets 2
```
