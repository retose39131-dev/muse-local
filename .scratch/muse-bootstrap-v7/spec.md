# Muse Local Bootstrap v7: Per-Run Proxy Isolation, Deep Architecture Refactoring & Real-Muse Collaboration Parity

**Status:** ready-for-agent
**Branch:** `feat/bootstrap-v7` (branched from verified `feat/bootstrap-v6` at `1b492ca`; `main` untouched)
**Skills:** .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/to-spec/SKILL.md, .agents/skills/to-tickets/SKILL.md, .agents/skills/software-factory/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/code-review/SKILL.md, .agents/skills/verify-muse/SKILL.md, .agents/skills/retro/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md

## 1. Strategic Objective

Advance Muse Local from v6 into a deeper Meta Muse parity baseline across **Security Isolation**, **Modular Architecture**, **UI Standards Hygiene**, and **Document/Inbox Collaboration**:

1. **Cryptographic Per-Run Proxy Attribution & Shadow DOM A11y Redaction (Ticket #01)**
   - Eliminate concurrent-Run proxy attribution ambiguity by issuing unforgeable per-Run proxy auth tokens in Control Plane, injecting them strictly into per-command Sandbox shell `HTTP_PROXY`/`HTTPS_PROXY` URLs without leaking real Vault secrets, verifying and stripping `Proxy-Authorization` at `SentinelProxy`, and falling back fail-closed to server-side `resolveActiveRunId`.
   - Upgrade Sandbox `a11y.ts` sensitive field collection to traverse open Shadow DOM trees and resolve `aria-labelledby` label references so modern Web Component login/OTP widgets are reliably redacted.
2. **Global shadcn/ui Technical Debt Closure & Structural Guards (Ticket #02)**
   - Eliminate all remaining 16 files of hand-rolled `animate-spin` loaders in favor of `<Spinner />`, replace raw `bg-black/*` backdrops with semantic scrim tokens, and align remaining Settings, Approval, Assistant Drawer, TaskDetail, and DocumentEditor primitives with `packages/web/src/components/ui/`.
   - Encode `[shadcn-spinner]` and `[shadcn-backdrop]` into `scripts/loop/check-guardrails.mjs`.
3. **Control Plane Next-Generation Deep Module Decomposition (Ticket #03)**
   - Decompose the three largest remaining Control Plane engines already tracked in `ratchet-limits.json`: `sentinel/proxy.ts` (`1580 -> <=750`), `notifications/service.ts` (`1328 -> <=650`), and `sandbox/browser-tools.ts` (`906 -> <=450`).
   - Close v6 Retro smells: delegate `orchestrator.stopRun` approval cancellation to `ApprovalCoordinator.cancelPendingForRun` and remove cross-route coupling on `buildAssistantStatus`.
4. **Web Permissions, Thread Chat & Management Views Modularization (Ticket #04)**
   - Decompose `permissions-settings-panel.tsx` (`839 -> <=380`), `use-thread-chat.ts` (`804 -> <=400`, extracting pure testable `lib/thread-chat-reducer.ts` and `hooks/use-thread-realtime.ts`), `connectors-view.tsx` (`771 -> <=420`), and `sentinel-view.tsx` (`758 -> <=420`) under strict UI/business isolation.
5. **Real-Muse Collaborative Workflows & 25-Check Live Verification Suite (Ticket #05)**
   - Upgrade `DocumentEditor` & `EditorToolbar` with block formatting (blockquote, inline code, code block, horizontal rule), `⌘S` save shortcut, and text-selection "Discuss selection with Muse" straight into the 378px docked discussion pane with lossless Markdown round-tripping.
   - Upgrade Right Drawer Email Inbox (`EmailInboxPanel` + `DrawerEmailTab`) into an inline message reader with detail view, back navigation, "Discuss with Muse", and "Draft reply" actions while preserving pure UI isolation.
   - Expand `scripts/verify-muse.mjs` from 21 to 25+ live checks (keeping `pageErrors === 0 && consoleErrors === 0`), adding real running `SentinelProxy` concurrent Per-Run taint isolation, Shadow DOM + `aria-labelledby` A11y redaction, DocumentEditor selection discussion, and Drawer email reader verification.
6. **v7 Retrospective, Strict Ratchet Lock-In & Loop Evolution (Ticket #06)**
   - Audit all v7 gates, reviews, and live evidence into `.scratch/muse-bootstrap-v7/retro.md`, encode new mechanical findings into guardrails, lock all ceilings with `--strict-ratchet`, and onboard the next 800+ line v8 targets into `ratchet-limits.json`.

## 2. Wave Plan & Dependency Graph

- **Wave 1 (Parallel-Safe Security & UI Baseline, serial integration)**: `01` -> `02`
- **Wave 2 (Core Backend & Frontend Deep Modules)**: `03` (blocked by `01`) -> `04` (blocked by `02`)
- **Wave 3 (Real-Muse Collaboration, Live Harness & Retro Self-Bootstrap)**: `05` (blocked by `01, 02, 03, 04`) -> `06` (blocked by `05`)

## 3. Non-Negotiable Architecture & Process Contracts

- Every vertical slice follows `.agents/skills/poteto-tdd/SKILL.md` (Red -> Green -> Refactor at public behavior seams) and `.agents/skills/shadcn/SKILL.md`.
- Every commit carries a verified `Skills:` trailer pointing to existing `.agents/skills/...` files.
- Every wave runs remote Brake 1 (build, typecheck, unit tests, `@vitest/browser-playwright`, guardrails, traceability) + Brake 2 (cold dual-axis review via `deepseek-v4.1-flash`, `max`) + local Brake 3 live verification on macOS (`pnpm test:browser` + `pnpm run verify:muse`).
- Terminology strictly follows `GLOSSARY.md` (`Owner`, `Control Plane`, `Sandbox`, `Sentinel`, `Thread`, `Run`, `Routine`, `Artifact`, `System File`, `Vault`, `Stand-in Token`, `Policy`, `Approval`).
