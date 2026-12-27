# Ticket #02: DocumentEditor Live Markdown Outline (TOC) & English Locale Key Normalization

**Status:** resolved
**Blocked by:** 01
**Skills:** .agents/skills/shadcn/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

Real Muse's fullscreen document editor supports quick structured outline navigation across long system/memory documents (`SOUL.md`, `MEMORY.md`, `HEARTBEAT.md`). In addition, `packages/web/src/components/common/document-editor.tsx` currently passes 16 Simplified Chinese strings as `t(...)` keys (e.g. `t("下载")`, `t("保存")`, `t("还原")`, `t("删除")`, `t("粗体")`, `t("已保存")`, `t("返回系统文件")`, `t("打开并排聊天")`), which causes Chinese text to leak directly in English locale because `translateText("en", key)` returns the key unchanged.

## Implementation Scope

1. **Pure Markdown Outline Parser (`packages/web/src/lib/markdown-outline.ts`)**
   - Export `MarkdownHeadingItem` (`{ id: string; level: 1 | 2 | 3; text: string; line: number; occurrence: number }`) and `extractMarkdownOutline(markdown: string): MarkdownHeadingItem[]`:
     - Parses ATX headings `#`, `##`, `###` (strips trailing `#` markers and basic inline formatting like `` ` ``, `**`, `*`, `[label](url)` -> `label`).
     - Ignores `#` lines inside fenced code blocks (`` ``` `` or `~~~`).
     - Produces deterministic unique IDs even when two headings share identical text.
   - Add unit tests `packages/web/test/markdown-outline.test.ts` covering nested H1–H3 headings, fenced code block exclusion, duplicate heading disambiguation, and empty documents.
2. **Presentational `DocumentOutlinePopover` (`packages/web/src/components/common/document-outline-popover.tsx`)**
   - Pure presentational `shadcn/ui` component (zero `api.*`/`fetch` calls) built on `AnchoredPopover`, `Button`, `EmptyState`, and `lucide-react` icons:
     - Renders heading list indented by level (`level 1 / 2 / 3`), each item tagged `data-testid="document-outline-item"` with `data-level={item.level}`.
     - Empty state (`data-testid="document-outline-empty"`) when the document has no H1–H3 headings.
     - Clicking an item invokes `onSelectHeading(item)` and closes the popover cleanly.
3. **Wire Outline Toggle & Normalize English Keys in `DocumentEditor` (`packages/web/src/components/common/document-editor.tsx`)**
   - Add a header outline toggle button (`data-testid="document-toggle-outline"`, `IconButton` with `ListTree` icon, accessible label `t("Document outline")`) opening `DocumentOutlinePopover`.
   - Selecting a heading smoothly scrolls & focuses the matching heading element in visual mode (`surfaceRef` `h1,h2,h3` match by occurrence) OR sets selection/scroll to the heading line in source mode (`sourceRef` textarea).
   - **Normalize ALL 16 Chinese `t(...)` keys in `document-editor.tsx`** to canonical English keys (`Back to system files`, `Open side chat`, `Bold`, `Italic`, `Bulleted list`, `Numbered list`, `Saving…`, `Unsaved`, `Saved`, `Save`, `More actions`, `Close`, `Download`, `Revert`, `Delete`, `About this file`) and ensure every one has an exact Simplified Chinese translation in `packages/web/src/lib/i18n-zh-extra.ts` (preserving exact Chinese UI strings like `"打开并排聊天"`, `"保存"`, `"已保存"`, etc. so zero Chinese UI or `verify-muse` assertions regress!).
   - **Important:** keep `document-editor.tsx` clean and well-structured (`<= 520` lines; extract helper/popover cleanly rather than bloating it).
4. **Tests & Guardrail Verification**
   - Add Playwright browser tests `packages/web/test/ticket02-v10-document-outline.browser.test.tsx` verifying:
     - Outline popover displays H1–H3 headings, ignores `#` inside fenced code blocks, and jumps cleanly in both visual and source modes.
     - Switching `DocumentEditor` to English locale (`en`) renders zero Chinese characters in its header, toolbar, save status, and menu items, while `zh-CN` renders complete Simplified Chinese labels.
   - Verify `packages/web/test/i18n-coverage.test.ts` passes cleanly.

## Acceptance Criteria

- [x] `extractMarkdownOutline()` accurately parses H1–H3 headings, skips fenced code blocks, handles duplicate titles, and is unit-tested in `packages/web/test/markdown-outline.test.ts`.
- [x] `DocumentOutlinePopover` is a pure presentational `shadcn/ui` component wired to `data-testid="document-toggle-outline"` in `DocumentEditor`, supporting heading navigation in both visual and source modes.
- [x] Zero Chinese strings remain as `t(...)` keys in `document-editor.tsx`; both `en` and `zh-CN` locales render accurately with zero Chinese leakage in `en` and zero regression in `zh-CN`.
- [x] `packages/web/test/ticket02-v10-document-outline.browser.test.tsx` verifies outline navigation and dual-locale rendering in Playwright Chromium.
- [x] All Brake 1 gates (`typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, `check:traceability`) pass.

## Resolution
- [2026-12-27T16:19:41.077Z] Integrated at b764fb8 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
