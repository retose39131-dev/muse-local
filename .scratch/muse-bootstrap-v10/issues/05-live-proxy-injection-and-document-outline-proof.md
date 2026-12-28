# Ticket #05: Live Verification Expansion to 29 Checks (Prompt-Injection Proxy Egress Guard & Document Outline Navigation)

**Status:** resolved
**Blocked by:** 01, 02, 03, 04
**Skills:** .agents/skills/verify-muse/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

v9's Spec review noted two real live-proof gaps, and v10 adds interactive Markdown outline navigation plus an injection-specific egress reason code (`prompt_injection_egress_requires_approval`):
1. `feature.prompt_injection_taint_guard` currently tests external `browser_navigate` egress after reading `/injected-article`, but does NOT yet prove live `SentinelProxy` HTTP egress interception via `sandbox_run_command` triggered purely by indirect prompt injection (without reading `SOUL.md` or Memory) emitting `prompt_injection_egress_requires_approval`.
2. `DocumentEditor`'s new live Markdown outline popover (`document-toggle-outline` -> `document-outline-item`) needs real end-to-end proof in Chromium against a live Control Plane + Sandbox instance with zero console or page errors.

## Implementation Scope

1. **Extend `scripts/verify-muse.mjs` from 27 to 29 Live Checks**
   - Add **`feature.prompt_injection_proxy_egress_guard`**:
     - Drive a fresh Run (never touching `SOUL.md` or Memory) that first reads `/injected-article` (via `browser_navigate` — proving the newly hardened `browser_navigate` snapshot scanner triggers immediately without needing a second `browser_read` call!), then runs `sandbox_run_command` to perform an outbound HTTP request through the running Control Plane's own `SentinelProxy` (using `HTTP_PROXY` credentials) to `/verify-pi-proxy-egress` on a host with an explicit allow policy or default public-GET rule.
     - Assert:
       1. `browser_navigate` alone records a `source: "security"` audit entry with `reasonCode === "prompt_injection_detected"` and fences the tool message output with `<untrusted_tool_output tool="browser_navigate" prompt_injection_detected="true" ...>`.
       2. The subsequent `sandbox_run_command` HTTP request through the live `SentinelProxy` pauses with a pending `sentinel_proxy` Approval and audit entry carrying `reasonCode === "prompt_injection_egress_requires_approval"` (NOT `tainted_egress_requires_approval`), and the Chinese Sentinel UI displays the prompt-injection egress warning copy (zero `"Phoenix"` branding).
       3. Denying the approval via the real `ApprovalCard` UI button (`approval-deny-toggle` -> fill reason -> `approval-deny-submit`) blocks the request from reaching the upstream fixture path and completes the Run cleanly.
     - Record structured proof under `evidence.promptInjectionProxyGuard` and save `screenshots/25-prompt-injection-proxy-guard.png`.
   - Add **`feature.document_editor_outline_navigation`**:
     - Open fullscreen `/?file=HEARTBEAT.md`, write a multi-section Markdown document containing H1/H2/H3 headings AND a fenced code block containing `# fake-code-comment` via the editor/API, click `document-toggle-outline`, verify `document-outline-item` renders only the real H1–H3 headings (excluding `# fake-code-comment`), click a lower heading item to navigate, verify the popover closes cleanly, and keep `pageErrors.length === 0 && consoleErrors.length === 0`.
     - Record structured proof under `evidence.documentOutlineNavigation` and save `screenshots/26-document-editor-outline.png`.
2. **Encode Verification Guardrails (`scripts/loop/check-guardrails.mjs`)**
   - Add `[verify-proxy-injection]` checking `scripts/verify-muse.mjs` contains `feature.prompt_injection_proxy_egress_guard`, `prompt_injection_egress_requires_approval`, `verify-pi-proxy-egress`, and `25-prompt-injection-proxy-guard.png`.
   - Add `[verify-document-outline]` checking `scripts/verify-muse.mjs` contains `feature.document_editor_outline_navigation`, `document-toggle-outline`, `document-outline-item`, and `26-document-editor-outline.png`.
   - Document both new guard tags in `.agents/skills/muse-bootstrap-loop/SKILL.md` `## Hard Guards` (required by `[guard-doc-sync]`).
3. **Update Current-State Verification Skill Docs**
   - Update `.agents/skills/verify-muse/SKILL.md`, `.agents/skills/verify-muse/features/README.md`, `.agents/skills/verify-muse/features/main-chat-and-drawer.md`, and `.agents/skills/verify-muse/features/security-and-sentinel.md` to document the 29-check live suite in current-state language (must pass `[docs-current-state]`).

## Acceptance Criteria

- [x] `pnpm build && pnpm run verify:muse` passes **29/29** checks with `pageErrors = 0` and `consoleErrors = 0`.
- [x] `report.json` records `evidence.promptInjectionProxyGuard` and `evidence.documentOutlineNavigation` plus screenshots `25-prompt-injection-proxy-guard.png` and `26-document-editor-outline.png`.
- [x] `scripts/loop/check-guardrails.mjs` enforces `[verify-proxy-injection]` and `[verify-document-outline]` and `.agents/skills/muse-bootstrap-loop/SKILL.md` documents them under `## Hard Guards`.
- [x] `.agents/skills/verify-muse/` docs accurately reflect the 29-check live suite and pass `[docs-current-state]`.
- [x] All Brake 1 gates (`typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, `check:traceability`) pass.

## Resolution
- [2026-12-28T00:31:36.221Z] Integrated at e468d34 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
