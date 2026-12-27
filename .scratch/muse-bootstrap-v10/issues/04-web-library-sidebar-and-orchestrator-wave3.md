# Ticket #04: Web Library & Sidebar Decomposition + Control Plane `orchestrator.ts` Wave 3 Slimming

**Status:** resolved
**Blocked by:** 03
**Skills:** .agents/skills/shadcn/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/principle-minimize-reader-load/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

Two remaining Web v10 ratchet targets (`packages/web/src/components/views/library-view.tsx` at 568 lines and `packages/web/src/components/sidebar.tsx` at 537 lines) still bundle grid cards/toolbars/thread lists in monolithic components. Meanwhile, `packages/control-plane/src/chat/orchestrator.ts` remains the single largest production file in the entire repository at `1,730` lines (already reduced from `5,555` in v5 -> `3,462` in v6 -> `1,729` in v7). Extracting its remaining separable subsystems drops `orchestrator.ts` below `1,150` lines and cleans up the dense constructor wiring line (`orchestrator.ts:275`) flagged in v9 retro.

## Implementation Scope

1. **`packages/web/src/components/views/library-view.tsx` (`568 -> <=280`)**
   - Extract pure presentational subcomponents under `packages/web/src/components/library/`:
     - `artifact-grid-card.tsx` (`ArtifactGridCard`, `formatDate`) using `shadcn/ui` `<Button>` / `<Badge>` / `<FloatingMenu>` with `data-icon` and proper `aria-label` on icon-only actions.
     - `library-toolbar.tsx` (search input, kind filter chips, sort selector, refresh control) with zero `api.*`/`fetch` calls (`[isolation]`).
   - Keep `LibraryView` concise (`<= 280` lines) and preserve all existing `data-testid` attributes.
2. **`packages/web/src/components/sidebar.tsx` (`537 -> <=280`)**
   - Extract pure presentational subcomponents under `packages/web/src/components/sidebar/`:
     - `sidebar-header.tsx` (workspace brand/controls, search/new-chat actions).
     - `sidebar-thread-list.tsx` (pinned/recent thread rows, active run badges, context menu actions).
   - Keep `Sidebar` concise (`<= 280` lines), zero `api.*`/`fetch` calls, zero `shadcn` violations, preserving all existing `data-testid` attributes and keyboard navigation.
3. **`packages/control-plane/src/chat/orchestrator.ts` Wave 3 Slimming (`1730 -> <=1150`)**
   - Extract 2–3 focused deep modules under `packages/control-plane/src/chat/`:
     - `chat/activity-projector.ts` (activity feed grouping, assistant status summary projection, active run status aggregation — cleanly decoupling read-side projections from the live execution loop).
     - `chat/run-queue-manager.ts` (or `chat/run-lifecycle.ts`: Run creation/enqueueing, cancellation/pause/resume state transitions, abort controller registry, run-level cleanup including proxy token revocation & approval cancellation).
   - Cleanly format the `ToolExecutionService` constructor wiring (resolving the dense single-line packing noted in v9 retro) while keeping `orchestrator.ts <= 1,150` lines and 100% compatible with all existing `ChatOrchestrator` methods and exports.
   - Ensure `[sentinel-prompt-injection]` (`audit: this.sentinel.audit` in `orchestrator.ts`) stays intact.
4. **Ratchet Tightening & Tests**
   - Tighten `maxLines` in `scripts/loop/ratchet-limits.json` for `library-view.tsx`, `sidebar.tsx`, and `orchestrator.ts` to their exact post-split line counts.
   - Add Playwright browser tests `packages/web/test/ticket04-v10-web-views.browser.test.tsx` covering `LibraryView` filtering/sorting/card actions and `Sidebar` thread list/search/selection, plus Control Plane unit tests `packages/control-plane/test/ticket04-v10-orchestrator-modules.test.ts` covering extracted projection & lifecycle modules.

## Acceptance Criteria

- [x] `library-view.tsx` <= 280 lines, `sidebar.tsx` <= 280 lines, `orchestrator.ts` <= 1,150 lines.
- [x] Zero `[isolation]`, `[shadcn-*]`, or `[sentinel-prompt-injection]` guardrail violations; all extracted Web components follow `shadcn/ui` icon/button/empty-state/alert conventions.
- [x] `scripts/loop/ratchet-limits.json` is tightened to exact post-split line counts for all 3 files.
- [x] New unit & Playwright browser tests cover extracted Control Plane and Web modules cleanly.
- [x] All Brake 1 gates (`typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, `check:traceability`) pass.

## Resolution
- [2026-12-27T17:44:48.483Z] Integrated at af561e4 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
