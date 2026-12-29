# Ticket #04: Chat Storage/Model, Sandbox Browser Actions & Web Thread Actions Four-Module Deep Decomposition

**Status:** resolved
**Blocked by:** 03
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/principle-minimize-reader-load/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Problem

The remaining four onboarded v17 ratchet targets (`389–391` lines) span Control Plane, Sandbox, and Web and combine multiple responsibilities in single files:
1. `packages/control-plane/src/chat/thread-message-store.ts` (`391` lines): mixes message read/search/unread projections with message append, reactions, option selection, deletion, and provisional side-thread title updates.
2. `packages/control-plane/src/chat/run-model.ts` (`390` lines): mixes DB-row-to-DTO mappers (`toThreadDto`, `toMessageDto`, `toStepDto`, `toSubagentDto`), abortable stream helpers (`nextWithAbort`), and tool/model step-detail serialization (`buildModelStepDetail`, `parseModelStepDetail`, `parseToolCalls`).
3. `packages/sandbox/src/browser-actions.ts` (`389` lines): combines target resolution & snapshot/read/navigate/screenshot/thumbnail operations with interactive click/fill/scroll/back/wait/keyboard/tabs actions.
4. `packages/web/src/hooks/use-thread-actions.ts` (`390` lines): combines chat send/retry/cancel/edit-message actions with option selection, reactions, archive/rename/delete thread mutations, and reply/quote state orchestration.

## Scope & Implementation Plan

Decompose all 4 remaining v17 targets into cohesive, acyclic deep modules with zero breaking export removals:

1. **`packages/control-plane/src/chat/thread-message-store.ts` (`391 → ≤260` lines)**:
   - Extract cohesive message metadata/mutation helpers (e.g. `packages/control-plane/src/chat/thread-message-mutations.ts` or `thread-message-queries.ts`) while keeping `ThreadMessageStore` and `ThreadMessageStoreOptions` exported identically with zero behavior regressions.
2. **`packages/control-plane/src/chat/run-model.ts` (`390 → ≤260` lines)**:
   - Extract tool/model step-detail serialization & parsing (e.g. `packages/control-plane/src/chat/run-step-detail.ts`: `normalizeArguments`, `parseToolCalls`, `serializeToolResult`, `clampStoredOutput`, `toolStepDetail`, `buildModelStepDetail`, `parseModelStepDetail`), re-exporting every symbol from `run-model.ts`.
3. **`packages/sandbox/src/browser-actions.ts` (`389 → ≤260` lines)**:
   - Extract cohesive browser navigation/capture or interaction action helpers (e.g. `packages/sandbox/src/browser-interaction-actions.ts` or `browser-capture-actions.ts`), keeping all exported functions and input interfaces re-exported identically from `browser-actions.ts`.
4. **`packages/web/src/hooks/use-thread-actions.ts` (`390 → ≤260` lines)**:
   - Extract pure payload/optimistic-update helpers or cohesive message-interaction mutations (e.g. `packages/web/src/hooks/use-thread-message-actions.ts`), preserving `ThreadChatActions` and `useThreadChatActions` exports, unmount/concurrency safety, and `[isolation]` / `[i18n-keys]` compliance.
5. **Ratchet & Tests**:
   - Tighten `maxLines` and `targetLines` for all 4 modules in `scripts/loop/ratchet-limits.json` to exact post-decomposition `countLines()` values (`<= 260` each).
   - Add behavior tests and acyclic ESM import checks across all three packages:
     - `packages/control-plane/test/ticket04-v17-chat-store-and-run-model.test.ts`
     - `packages/sandbox/test/ticket04-v17-browser-actions-modules.test.ts`
     - `packages/web/test/ticket04-v17-thread-actions-modules.test.ts`

## Acceptance Criteria

- [x] All 4 v17 targets drop to `<= 260` lines (`thread-message-store.ts`, `run-model.ts`, `sandbox/src/browser-actions.ts`, `use-thread-actions.ts`) with exact ceilings tightened in `scripts/loop/ratchet-limits.json`.
- [x] Zero breaking export removals and zero circular ESM imports across Control Plane, Sandbox, and Web.
- [x] Behavior tests and acyclic ESM checks pass across all three packages.
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails` all pass.

## Resolution
- [2026-12-29T02:51:54.199Z] Integrated at 7e94704 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
