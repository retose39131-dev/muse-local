# Muse Local Bootstrap v10: Sentinel Brand & Injection-Egress Precision, Document Outline TOC, 8-Module + Orchestrator Decomposition & 29-Check Live Proof

**Status:** ready-for-agent
**Branch:** `feat/bootstrap-v10` (branched from merged `main` at `2c96c0e`)
**Skills:** .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/to-spec/SKILL.md, .agents/skills/to-tickets/SKILL.md, .agents/skills/software-factory/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/code-review/SKILL.md, .agents/skills/verify-muse/SKILL.md, .agents/skills/retro/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md

## 1. Strategic Objective

Build directly on merged `main` (`2c96c0e`) to eliminate legacy brand/query/i18n defects, add real Muse document outline navigation, decompose all 8 onboarded v10 targets plus `orchestrator.ts` Wave 3, and expand end-to-end live verification to 29 checks:

1. **Sentinel Brand Consistency, Injection-Specific Egress Reason & Query Hygiene (Ticket #01)**
   - Replace all legacy `"Phoenix"` copy in `approval-presenter.ts` with `"Muse"` and encode `[brand-consistency]` in `scripts/loop/check-guardrails.mjs`.
   - Eliminate the N+1 policy lookup in `ApprovalService.list()` and duplicate `threadDto()` query in `ThreadStore.markThreadRead()`.
   - Introduce `prompt_injection_egress_requires_approval` in `SENTINEL_REASON_CODES`/`SENTINEL_REASON_TEMPLATES` (with Simplified Chinese i18n) so Runs tainted solely by `prompt_injection_detected` display accurate prompt-injection egress approval copy instead of claiming private data was read.
2. **DocumentEditor Live Markdown Outline (TOC) & English Locale Cleanup (Ticket #02)**
   - Add pure heading parser `packages/web/src/lib/markdown-outline.ts` (H1–H3, ignoring fenced code blocks) and presentational `DocumentOutlinePopover` (`shadcn/ui`) wired into `DocumentEditor` (`document-toggle-outline`) to jump smoothly to any heading in visual or source mode.
   - Normalize all 16 Chinese-key `t(...)` calls inside `document-editor.tsx` to canonical English keys with full `zh-CN` mappings so English locale has zero Chinese leakage.
3. **Sandbox, Shared & Control Plane 6-Module Deep Decomposition (Ticket #03)**
   - Decompose 6 onboarded v10 backend/shared ratchet targets (`sandbox/src/a11y.ts`, `shared/src/sandbox.ts`, `auth/service.ts`, `connectors/mcp/http-transport.ts`, `connectors/tools.ts`, `sandbox/tools.ts`) with zero breaking export removals and tighten `ratchet-limits.json`.
4. **Web Library & Sidebar Decomposition + `orchestrator.ts` Wave 3 Slimming (Ticket #04)**
   - Decompose `library-view.tsx` (`568 -> <=280`) and `sidebar.tsx` (`537 -> <=280`) under strict `[isolation]` and `shadcn/ui` rules.
   - Slim `chat/orchestrator.ts` (`1730 -> <=1150`) by extracting cohesive run-lifecycle and assistant-status projection deep modules while preserving 100% public method compatibility.
5. **Live Verification Expansion to 29 Checks (Ticket #05)**
   - Upgrade `scripts/verify-muse.mjs` with `feature.prompt_injection_proxy_egress_guard` (malicious `/injected-article` -> `prompt_injection_detected` -> real `sandbox_run_command` hitting live Control Plane `SentinelProxy` -> `prompt_injection_egress_requires_approval` Chinese UI & real `ApprovalCard` deny) and `feature.document_editor_outline_navigation` (fullscreen editor outline popover, code-fence exclusion, heading jump, zero console/page errors), encode `[verify-proxy-injection]` / `[verify-document-outline]`, and update `.agents/skills/verify-muse/` docs.
6. **v10 Retrospective, Strict Ratchet Lock-In & v11 Onboarding (Ticket #06)**
   - Audit v10 into `.scratch/muse-bootstrap-v10/retro.md`, lock exact ceilings under `--strict-ratchet`, and onboard the next 8 495–545 line targets for v11.

## 2. Wave Plan & Dependency Graph

- **Wave 1 (Sentinel Precision/Hygiene + Document Outline & i18n)**: `01` -> `02`
- **Wave 2 (8 v10 Targets + Orchestrator Wave 3 Decomposition)**: `03` (blocked by `02`) -> `04` (blocked by `03`)
- **Wave 3 (29-Check Live Proof + Retro Self-Bootstrap)**: `05` (blocked by `01, 02, 03, 04`) -> `06` (blocked by `05`)

## 3. Non-Negotiable Architecture & Process Contracts

- Strictly adhere to `AGENTS.md`, `GLOSSARY.md`, `.agents/skills/shadcn/SKILL.md`, `.agents/skills/poteto-tdd/SKILL.md`, and `.agents/skills/codebase-design/SKILL.md`.
- Every non-merge commit includes a valid `Skills:` trailer; every wave clears remote Brake 1 + Brake 2 (`deepseek-v4.1-flash`, `max`) and local macOS Brake 3 (`pnpm test:browser` + `pnpm run verify:muse`).
