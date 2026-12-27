# Ticket #04: Web 3-Panel Decomposition, MCP Badge Convergence & Single Markdown Renderer

**Status:** resolved
**Blocked by:** 03
**Skills:** .agents/skills/shadcn/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

`scripts/loop/ratchet-limits.json` onboarded the final 3 Web UI 620–680 line modules as v9 targets:
- `packages/web/src/components/connectors/mcp-connector-panel.tsx` (676 lines) — also still contains 6 hand-rolled `rounded-full border px-2 py-0.5` status/policy badge `<span>`s instead of shared `<Badge>`.
- `packages/web/src/components/views/routines-view.tsx` (644 lines) — mixes routine creation/edit form, card rendering, pause/resume controls, and run history list in one view component.
- `packages/web/src/components/artifact-preview.tsx` (624 lines) — mixes `ArtifactCard`, CSV parsing/preview, modal shell, AND duplicates a custom `parseInline` + `MarkdownPreview` renderer instead of reusing the shared `<MarkdownContent>` component (`packages/web/src/components/ui/markdown-content.tsx`).

## Implementation Scope

Decompose all 3 files while strictly enforcing `AGENTS.md` UI/business isolation (`[isolation]` bans `api.*`/`fetch`/`WebSocket`/`lib/api` under `packages/web/src/components/`):

1. **`packages/web/src/components/connectors/mcp-connector-panel.tsx` (`676 -> <=320`)**
   - Extract `packages/web/src/components/connectors/mcp-tool-policy-matrix.tsx` (`McpToolPolicyMatrix`, `McpToolDescription`, `effectCounts`).
   - Extract `packages/web/src/components/connectors/mcp-server-form.tsx` (create/edit server form built on `FieldGroup` + `FormField`).
   - Extract `packages/web/src/components/connectors/mcp-server-card.tsx` (server card header, status/transport/tool badges, action controls, embedded `McpToolPolicyMatrix`).
   - Replace ALL 6 hand-rolled `rounded-full border px-2 py-0.5` status/effect/transport/override `<span>` badges with shared `<Badge tone="..." framed>` from `components/ui/badge.tsx`! Remove local `statusBadge()` and `effectBadge()` Tailwind string helpers in favor of `BadgeTone` mapping helpers.
   - Preserve all existing `data-testid` attributes and exports (`McpConnectorPanel`, `McpConnectorsController`).
2. **`packages/web/src/components/views/routines-view.tsx` (`644 -> <=300`)**
   - Extract pure presentational subcomponents under `packages/web/src/components/routines/`:
     - `routine-form-card.tsx` (create/edit routine form using `FieldGroup`/`FormField`/`Button`/`Select`/`Input`/`Textarea`).
     - `routine-card.tsx` (routine summary card with `<Badge>` status/pause pills and run/pause/edit/delete controls).
     - `routine-history-panel.tsx` (expanded run history list for a routine).
   - Keep `RoutinesView` clean and under `300` lines; preserve all `data-testid` attributes and behaviors.
3. **`packages/web/src/components/artifact-preview.tsx` (`624 -> <=280`)**
   - Extract `packages/web/src/components/artifact/artifact-card.tsx` (`ArtifactCard`, `formatTimestamp`) and `packages/web/src/components/artifact/csv-preview.tsx` (`parseCsvRows`, `CsvPreview`).
   - **Eliminate duplicate Markdown rendering:** delete local `parseInline` and `MarkdownPreview` inside `artifact-preview.tsx` and render Markdown artifacts with the shared `<MarkdownContent content={text} />` from `components/ui/markdown-content.tsx`!
   - Re-export `ArtifactCard` and `ArtifactPreviewModal` from `packages/web/src/components/artifact-preview.tsx` so all existing imports keep working unchanged.
4. **Encode Structural Guardrail & Tighten Ratchets**
   - Add `[artifact-markdown-single-source]` in `scripts/loop/check-guardrails.mjs` verifying `packages/web/src/components/artifact-preview.tsx` uses `MarkdownContent` and does not define a duplicate `MarkdownPreview` or `parseInline`.
   - Tighten `maxLines` in `scripts/loop/ratchet-limits.json` for `mcp-connector-panel.tsx`, `routines-view.tsx`, and `artifact-preview.tsx` to their exact post-split line counts.
   - Add Playwright browser tests `packages/web/test/ticket04-v9-web-modules.browser.test.tsx` covering MCP `<Badge>` rendering & tool matrix expansion, `RoutinesView` create/pause/history UI, and `ArtifactPreviewModal` rendering Markdown via `<MarkdownContent>` + CSV table preview.

## Acceptance Criteria

- [x] `mcp-connector-panel.tsx` <= 320 lines, `routines-view.tsx` <= 300 lines, `artifact-preview.tsx` <= 280 lines.
- [x] All MCP status, transport, read-only, override, and effect pills render via shared `<Badge>` with zero hand-rolled `rounded-full` status spans remaining in `components/connectors/`.
- [x] `artifact-preview.tsx` renders Markdown artifacts using shared `<MarkdownContent>` and contains no duplicate `parseInline` / `MarkdownPreview`.
- [x] Zero `[isolation]`, `[shadcn-*]`, or `[ratchet]` violations; `scripts/loop/ratchet-limits.json` is tightened for all 3 files.
- [x] `packages/web/test/ticket04-v9-web-modules.browser.test.tsx` verifies all 3 decomposed UI surfaces in Playwright Chromium.
- [x] All Brake 1 gates (`typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, `check:traceability`) pass.

## Resolution
- [2026-12-27T14:05:22.431Z] Integrated at d99272e via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
