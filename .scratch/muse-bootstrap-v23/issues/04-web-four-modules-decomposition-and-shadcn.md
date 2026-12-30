# Ticket #04: Web Four-Module Deep Decomposition & `shadcn/ui` Alignment (v23 Targets)

**Status:** resolved
**Blocked by:** 03
**Spec:** `.scratch/muse-bootstrap-v23/spec.md`
**Skills:** .agents/skills/shadcn/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/principle-minimize-reader-load/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

Decompose the 4 Web onboarded v23 ratchet targets into deep, cohesive, independently testable modules while reducing every target to `<= 260` lines (strictly enforcing `[isolation]`, `[shadcn-button-icon]`, `[shadcn-spinner]`, `[no-double-translated-notice]`, `[editor-markdown-and-memory-hygiene]`, `[esm-no-cycles]`, and preserving every existing `data-testid` and exported symbol):

1. **`packages/web/src/lib/command-palette-results.ts` (`318 -> <= 260` lines)**:
   - Use `import type { LucideIcon } from "lucide-react"` instead of `typeof Search` for the `PaletteResult["icon"]` type;
   - Deduplicate the repeated thread `PaletteResult` construction between the recent and query branches and extract domain-specific result builders/matchers (e.g. `packages/web/src/lib/command-palette-builders.ts`) while re-exporting all existing public types and functions from `command-palette-results.ts`.
2. **`packages/web/src/hooks/use-thread-message-actions.ts` (`317 -> <= 260` lines)**:
   - Extract cohesive action sub-hooks or pure optimistic-update/pending-ref helpers (e.g. `packages/web/src/hooks/use-thread-message-mutations.ts` for reaction/delete/quick-option mutations or `packages/web/src/lib/thread-message-action-helpers.ts`) while keeping `ThreadMessageActions`, `UseThreadMessageActionsOptions`, and `useThreadMessageActions` exported with identical behavior and per-thread concurrency guards.
3. **`packages/web/src/hooks/use-memory.ts` (`316 -> <= 260` lines)**:
   - Extract pure/isolated memory import/export helpers (e.g. `packages/web/src/hooks/use-memory-import-export.ts` or `packages/web/src/lib/memory-download.ts`) while keeping `useMemory` exported with identical return contract, StrictMode-safe `mountedRef`, `loadSeqRef`, synchronous `busyRef`, and localized `translateError(locale, error)` notices.
   - If any guarded token (`busyRef`, `file.text()`, `translateError(`) moves to an extracted sibling, update `[editor-markdown-and-memory-hygiene]` in `scripts/loop/check-guardrails.mjs` and `.agents/skills/muse-bootstrap-loop/SKILL.md` so both `use-memory.ts` and the sibling remain strictly enforced without weakening coverage.
4. **`packages/web/src/components/views/main-chat/chat-message-bubble.tsx` (`314 -> <= 260` lines)**:
   - Extract cohesive presentational sub-components (e.g. `chat-message-actions.tsx` for hover/toolbar reactions/reply/delete actions, or `chat-message-attachments.tsx` / `chat-message-reply-preview.tsx`) into pure sibling components under `packages/web/src/components/views/main-chat/`, keeping `ChatMessageBubbleProps`, `ChatMessageBubble`, and every `data-testid` intact while complying with `shadcn/ui`, `[isolation]`, and `[shadcn-button-icon]`.
5. **Tighten Ratchet Limits & TDD Unit + Browser Tests**:
   - Update `scripts/loop/ratchet-limits.json` `maxLines` and `targetLines` for all 4 decomposed files to their exact new `countLines()` values (`<= 260`).
   - Add unit tests (`packages/web/test/ticket04-v23-web-modules.test.tsx`) and `@vitest/browser-playwright` tests (`packages/web/test/ticket04-v23-web-modules.browser.test.tsx`) — strictly type-clean under `[web-test-typecheck]` — covering deduplicated command palette results, thread message action concurrency/optimistic rollback, memory hook CRUD + import/export locking, and `ChatMessageBubble` reactions/reply/attachments/delete rendering.

## Acceptance Criteria

- [x] All 4 target files (`command-palette-results.ts`, `use-thread-message-actions.ts`, `use-memory.ts`, `chat-message-bubble.tsx`) are `<= 260` lines with zero removed public exports and tightened `scripts/loop/ratchet-limits.json` ceilings.
- [x] All extracted components are pure presentational (`[isolation]`), `shadcn/ui` compliant (`[shadcn-button-icon]`, `[shadcn-spinner]`, `[no-double-translated-notice]`), and zero circular ESM imports (`[esm-no-cycles]`).
- [x] Unit + `@vitest/browser-playwright` tests pass cleanly under `[web-test-typecheck]`, plus full workspace `typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, and `check:traceability`.

## Resolution
- [2026-12-30T00:08:34.674Z] Integrated at ba5d7cf via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
