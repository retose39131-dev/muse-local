# Muse Local Bootstrap v26: 8-Module Deep Decomposition (v26 Targets), Web Component Reuse & Decoupling, 67-Check Live Proof (`/status` Card & Message Context Menu) & Retro Bootstrap

**Status:** ready-for-agent
**Branch:** `feat/bootstrap-v26` (branched from merged `main` at `09ad466`)
**Skills:** .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/to-spec/SKILL.md, .agents/skills/to-tickets/SKILL.md, .agents/skills/software-factory/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/code-review/SKILL.md, .agents/skills/verify-muse/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/retro/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/writing-for-agents/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md

## 1. Strategic Objective

Build directly on merged `main` (`09ad466`) as Loop 1 of the 5-loop consolidation campaign (`v26 -> v30`) to deeply decompose all 8 onboarded v26 ratchet targets across Control Plane, Sandbox, and Web with strict component reuse and UI/business decoupling, expand live real-browser verification to **67 checks** covering Cloud Muse `/clear`, `/status` two-column card, and right-click/`⋯` message context menu (`共享页面`, `查看来源`, selected-text copy), encode structural guardrails preventing regressions, lock exact strict ratchets, and onboard the next 8 largest production modules for `v27`:

1. **Control Plane & Sandbox Five-Module Deep Decomposition (v26 Targets) (Ticket #01)**
   - Deeply decompose `packages/control-plane/src/connectors/mcp/stdio-transport.ts` (`291 -> <= 240`), `packages/control-plane/src/assistant/assistant-avatar.ts` (`290 -> <= 240`), `packages/control-plane/src/web/providers.ts` (`285 -> <= 240`), and `packages/sandbox/src/a11y-sensitive-eval.ts` (`285 -> <= 250`, preserving strict `[sandbox-page-evaluate]` self-containment), and verify `packages/control-plane/src/sentinel/security-overview-helpers.ts` (`<= 220`) stays clean and cohesive.
   - Preserve every public export, zero circular ESM imports (`[esm-no-cycles]`), zero cross-package relative imports (`[workspace-package-boundary]`), and full `[avatar-atomicity-and-remaining-no-store]` & `[sandbox-page-evaluate]` compliance.
   - Back with zero-`as` Red->Green TDD seam tests (`packages/control-plane/test/ticket01-v26-control-plane-modules.test.ts` and `packages/sandbox/test/ticket01-v26-a11y-sensitive-eval.test.ts`) clean under `[control-plane-test-typecheck]`, and tighten their ceilings in `scripts/loop/ratchet-limits.json`.
2. **Web Three-Module Deep Decomposition, Component Reuse & `shadcn/ui` Alignment (v26 Targets) (Ticket #02)**
   - Deeply decompose `packages/web/src/components/views/live-browser-panel.tsx` (`276 -> <= 220`), `packages/web/src/lib/html-to-markdown.ts` (`289 -> <= 240`), and `packages/web/src/components/common/document-editable-surface.tsx` (`288 -> <= 230`).
   - Extract reusable presentational UI subcomponents (e.g. `packages/web/src/components/common/live-browser-toolbar.tsx`) and focused pure DOM/Markdown helpers (`packages/web/src/lib/html-to-markdown-helpers.ts`, `packages/web/src/lib/document-surface-selection.ts`) strictly observing `AGENTS.md` UI/business isolation (`[isolation]`), `shadcn/ui` rules (`Button`, `IconButton`, `Badge`, `Separator`, semantic tokens, no raw hex / `space-y-*`), `[escape-html]`, and `[html-to-markdown-and-paste-security]`.
   - Back with zero-`as` unit + `@vitest/browser-playwright` tests (`packages/web/test/ticket02-v26-web-modules.test.tsx` and `packages/web/test/ticket02-v26-web-modules.browser.test.tsx`) clean under `[web-test-typecheck]`, and tighten their ceilings in `scripts/loop/ratchet-limits.json`.
3. **Live Verification Expansion to 67 Checks (`/status` Card & Message Context Menu) (Ticket #03)**
   - Expand `scripts/verify-muse.mjs` with Check 67 (`feature.status_card_and_message_context_menu_live`, screenshot `63-status-card-and-message-context-menu.png`) proving live Cloud Muse `/clear` transcript preservation, `/status` two-column card (`slash-status-card` with breakdown rows), right-click/`⋯` message context menu (`message-more-menu`, timestamp, 6 quick reactions + `+` expander, rounded 20px surface, selected-text copy, `共享页面` Share dialog, and `查看来源` View Sources dialog) with `pageErrors = 0` and `consoleErrors = 0`.
   - Encode `[verify-status-and-message-context-menu]` in `scripts/loop/check-guardrails.mjs` and synchronize `.agents/skills/verify-muse/**/*.md` & `.agents/skills/muse-bootstrap-loop/SKILL.md` under bidirectional `[verify-doc-sync]` and `[guard-doc-sync]`.
4. **v26 Retrospective, `[message-context-and-status-hygiene]` Structural Guardrail, Strict Ratchet Lock-In (182 Controlled Files) & v27 Target Onboarding (Ticket #04)**
   - Audit `muse-bootstrap-v26` into `.scratch/muse-bootstrap-v26/retro.md` (portable repo-relative paths only).
   - Encode `[message-context-and-status-hygiene]` in `scripts/loop/check-guardrails.mjs` enforcing: `MessageContextMenu` uses `@radix-ui/react-dropdown-menu` + `IconButton` + valid `rounded-[20px]`, `RichMessageContent` gates `SlashStatusCard` behind `allowStatusCard`, `lib/message-sources.ts` imports URL sanitization from `lib/` (never `components/ui/`), and `lib/dom-selection.ts` checks both `anchorNode` and `focusNode` containment.
   - Lock exact `--strict-ratchet` ceilings across all existing 174 controlled files and onboard the top 8 largest unratcheted production modules (`ownerTicket: "27"`) for **182 controlled files total**, sync skill docs, and record a fresh **67/67** zero-error local macOS Brake 3 proof.

## 2. Wave Plan & Dependency Graph

- **Wave 1 (v26 8-Module Deep Decomposition & Web Component Reuse)**: `01` -> `02`
- **Wave 2 (67-Check Live Proof + v26 Retro & Structural Guardrail Bootstrap)**: `03` (blocked by `02`) -> `04` (blocked by `03`)

## 3. Non-Negotiable Architecture & Process Contracts

- Strictly follow `AGENTS.md`, `GLOSSARY.md` (`Owner`, `Thread`, `Run`, `Routine`/`常规任务`, `Policy`/`策略`), `.agents/skills/shadcn/SKILL.md`, `.agents/skills/poteto-tdd/SKILL.md`, and `.agents/skills/codebase-design/SKILL.md`.
- Every non-merge commit includes a valid `Skills:` trailer; every ticket clears remote Brake 1 + Brake 2 (`opencode-go/deepseek-v4.1-flash`, `xhigh` via Rex on `192.168.101.225`) and local macOS Brake 3 (`pnpm test:browser` + `pnpm run verify:muse`).
