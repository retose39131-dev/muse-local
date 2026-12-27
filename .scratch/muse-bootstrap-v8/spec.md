# Muse Local Bootstrap v8: Complete shadcn Hygiene, Gmail Full-Body Reader, 8-Engine Decomposition & Live Control-Plane Proxy Proof

**Status:** ready-for-agent
**Branch:** `feat/bootstrap-v8` (branched from merged `main` at `72aecf3`)
**Skills:** .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/to-spec/SKILL.md, .agents/skills/to-tickets/SKILL.md, .agents/skills/software-factory/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/code-review/SKILL.md, .agents/skills/verify-muse/SKILL.md, .agents/skills/retro/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md

## 1. Strategic Objective

Build directly on merged `main` (`72aecf3`) to close the remaining high-leverage architectural, UI-standard, functional, and live-proof gaps:

1. **Zero Remaining Extracted `shadcn/ui` Violations & Naming Hygiene (Ticket #01)**
   - Clean up all carried-over `shadcn/ui` debt flagged by the v7 cross-model Standards review in `connectors/*`, `sentinel/*`, `permissions/*`, `email-inbox-panel.tsx`, and `document-editor.tsx` (`FieldGroup` + `FormField`, `<Checkbox>`, `<Badge>`, `<EmptyState>`, icon-sizing/button rules, rename `PermissionsPolicyEditorModal` -> `PermissionsPolicyEditorPage`, remove dead `onSelect` & duplicate `escapeHtml`).
   - Encode `[shadcn-checkbox]` into `scripts/loop/check-guardrails.mjs`.
2. **Gmail Full-Body Inline Reader with Mandatory Sentinel Redaction (Ticket #02)**
   - Add `GET /api/connectors/gmail/messages/:messageId` in Control Plane that fetches the full message body via `GoogleWorkspaceConnectorService` and enforces `sentinel/email-filter.ts` OTP/reset-link redaction before returning to the Web drawer.
   - Upgrade `use-email-inbox.ts`, `EmailInboxPanel`, and `DrawerEmailTab` to load, cache, and display full sanitized email bodies (with loading state, redaction notice banner, and graceful fallback to `snippet`).
3. **Sandbox & Sentinel Low-Level Engines Deep-Module Decomposition (Ticket #03)**
   - Decompose the first 4 onboarded v8 backend monoliths in `ratchet-limits.json`: `packages/sandbox/src/workspace.ts` (`1105 -> <=500`), `packages/sandbox/src/browser.ts` (`893 -> <=450`), `packages/control-plane/src/sandbox/client.ts` (`928 -> <=420`), and `packages/control-plane/src/sentinel/policy.ts` (`890 -> <=450`).
4. **Control Plane Business Engines Deep-Module Decomposition (Ticket #04)**
   - Decompose the remaining 4 onboarded v8 backend monoliths in `ratchet-limits.json`: `connectors/mcp/service.ts` (`1149 -> <=520`), `memory/service.ts` (`1001 -> <=480`), `routines/service.ts` (`974 -> <=480`), and `usage/service.ts` (`814 -> <=420`).
5. **Real Running Control-Plane `SentinelProxy` + `sandbox_run_command` Live Proof & Fail-Closed Proxy Default (Ticket #05)**
   - Make `resolveProxyRunId()` fail-closed by default when `resolveActiveRunId` is omitted (no silent trust of legacy `x-muse-run-id` without explicit test opt-in).
   - Upgrade `scripts/verify-muse.mjs` so `feature.per_run_proxy_taint_isolation` routes real `sandbox_run_command` egress through the **running Control Plane's own `SentinelProxy`** across two live concurrent Runs (eliminating the second in-process proxy), and upgrades `feature.drawer_email_detail_view` to exercise full sanitized body loading and redaction notice rendering.
6. **v8 Retrospective, Strict Ratchet Lock-In & v9 Onboarding (Ticket #06)**
   - Audit v8 execution into `.scratch/muse-bootstrap-v8/retro.md`, encode new mechanical invariants, pass `--strict-ratchet`, and onboard the next 600–800 line modules for v9.

## 2. Wave Plan & Dependency Graph

- **Wave 1 (UI Standard Cleanup + Gmail Full-Body Feature)**: `01` -> `02`
- **Wave 2 (8-Engine Backend Deep-Module Decomposition)**: `03` -> `04` (blocked by `03`)
- **Wave 3 (Real Live Control-Plane Proxy Proof + Retro Self-Bootstrap)**: `05` (blocked by `01, 02, 03, 04`) -> `06` (blocked by `05`)

## 3. Non-Negotiable Architecture & Process Contracts

- Strictly adhere to `AGENTS.md`, `GLOSSARY.md`, `.agents/skills/shadcn/SKILL.md`, `.agents/skills/poteto-tdd/SKILL.md`, and `.agents/skills/codebase-design/SKILL.md`.
- Every commit includes a valid `Skills:` trailer; every wave clears remote Brake 1 + Brake 2 (`deepseek-v4.1-flash`, `max`) and local macOS Brake 3 (`pnpm test:browser` + `pnpm run verify:muse`).
