# Muse Local Bootstrap v9: Indirect Prompt Injection Defense, Google Calendar Agenda, 8-Module Decomposition & Live Proof

**Status:** ready-for-agent
**Branch:** `feat/bootstrap-v9` (branched from merged `main` at `015e699`)
**Skills:** .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/to-spec/SKILL.md, .agents/skills/to-tickets/SKILL.md, .agents/skills/software-factory/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/code-review/SKILL.md, .agents/skills/verify-muse/SKILL.md, .agents/skills/retro/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md

## 1. Strategic Objective

Build directly on merged `main` (`015e699`) to close high-leverage security, real-Muse productivity, architectural modularity, and live verification gaps:

1. **Indirect Prompt Injection Defense & Taint Escalation (Ticket #01)**
   - Introduce a deterministic Sentinel prompt-injection scanner and untrusted-content boundary wrapper (`packages/control-plane/src/sentinel/prompt-injection.ts`) covering untrusted external tool outputs (`browser_snapshot`, `browser_read`, `web_fetch`, `web_search`, Gmail reads, external `mcp_*` tools).
   - Extend `RUN_TAINT_SOURCES` with `prompt_injection_detected`, add locale-neutral English `SENTINEL_REASON_TEMPLATES.prompt_injection_detected` plus Chinese Web i18n, emit `source: "security"` audit entries, escalate the active Run to tainted egress (forcing Owner approval on subsequent outbound HTTP / `browser_navigate` / `SentinelProxy` traffic), and encode `[sentinel-prompt-injection]` in `scripts/loop/check-guardrails.mjs`.
2. **Google Calendar Agenda API & Right Drawer Collaboration Panel (Ticket #02)**
   - Expose `GET /api/connectors/calendar/events` in Control Plane backed by `GoogleWorkspaceConnectorService.listCalendarEvents`, applying Sentinel sensitive-content redaction to event text fields.
   - Build a cleanly isolated `useCalendarAgenda` hook + pure presentational `CalendarAgendaPanel` (`shadcn/ui`) and integrate a segmented `Email` / `Calendar` switcher in `DrawerEmailTab` (preserving all existing Gmail inbox selectors and default tab behavior), with Discuss and Prepare-Agenda actions that send rich event context into chat.
3. **Control Plane 5-Engine Deep-Module Decomposition (Ticket #03)**
   - Decompose all 5 Control Plane v9 ratchet targets (`connectors/service.ts` `798 -> <=420`, `llm/settings.ts` `730 -> <=380`, `sentinel/approval-service.ts` `639 -> <=380`, `chat/thread-store.ts` `623 -> <=360`, `connectors/google-api.ts` `621 -> <=360`) with zero breaking export removals and tighten `ratchet-limits.json`.
4. **Web 3-Panel Decomposition, Badge Convergence & Single Markdown Renderer (Ticket #04)**
   - Decompose all 3 Web v9 ratchet targets (`mcp-connector-panel.tsx` `676 -> <=320`, `routines-view.tsx` `644 -> <=300`, `artifact-preview.tsx` `624 -> <=280`), replace hand-rolled MCP status/effect badges with `<Badge>`, remove the duplicate `parseInline`/`MarkdownPreview` implementation in `artifact-preview.tsx` in favor of shared `<MarkdownContent>`, and encode `[artifact-markdown-single-source]`.
5. **Live Verification Expansion to 27 Checks (Ticket #05)**
   - Upgrade `scripts/verify-muse.mjs` with `feature.prompt_injection_taint_guard` (real malicious webpage `/injected-article` -> `prompt_injection_detected` security audit + Run taint -> `SentinelProxy`/`browser_navigate` approval interception + real UI deny) and `feature.drawer_calendar_agenda_view` (Right Drawer Calendar tab empty state, agenda list, event detail, Discuss action, zero console/page errors), encode `[verify-prompt-injection]` / `[verify-calendar-agenda]`, and update `.agents/skills/verify-muse/` docs.
6. **v9 Retrospective, Strict Ratchet Lock-In & v10 Onboarding (Ticket #06)**
   - Audit v9 execution into `.scratch/muse-bootstrap-v9/retro.md`, lock exact ceilings across all controlled files under `--strict-ratchet`, and onboard the next 8 530–860 line targets for v10.

## 2. Wave Plan & Dependency Graph

- **Wave 1 (Security Depth + Calendar Productivity)**: `01` -> `02`
- **Wave 2 (8-Target Deep-Module Decomposition & UI Unification)**: `03` (blocked by `02`) -> `04` (blocked by `03`)
- **Wave 3 (27-Check Live Proof + Retro Self-Bootstrap)**: `05` (blocked by `01, 02, 03, 04`) -> `06` (blocked by `05`)

## 3. Non-Negotiable Architecture & Process Contracts

- Strictly adhere to `AGENTS.md`, `GLOSSARY.md`, `.agents/skills/shadcn/SKILL.md`, `.agents/skills/poteto-tdd/SKILL.md`, and `.agents/skills/codebase-design/SKILL.md`.
- Every non-merge commit includes a valid `Skills:` trailer; every wave clears remote Brake 1 + Brake 2 (`deepseek-v4.1-flash`, `max`) and local macOS Brake 3 (`pnpm test:browser` + `pnpm run verify:muse`).
