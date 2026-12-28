# Ticket #04: Web 5-Module Deep Decomposition, `shadcn/ui` Alignment & Document Word Stats / Active Outline

**Status:** resolved
**Blocked by:** 03
**Skills:** .agents/skills/shadcn/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

`scripts/loop/ratchet-limits.json` tracks five Web modules for v11 (`ownerTicket: "11"`):
- `packages/web/src/components/views/notification-settings-panel.tsx` (533 lines -> target `<= 320`)
- `packages/web/src/components/views/memory-view.tsx` (522 lines -> target `<= 320`)
- `packages/web/src/components/views/usage-view.tsx` (507 lines -> target `<= 320`)
- `packages/web/src/hooks/use-notifications.ts` (496 lines -> target `<= 320`)
- `packages/web/src/components/common/document-editor.tsx` (477 lines -> target `<= 320`)

These files also retain legacy non-`shadcn` markup (hand-rolled status badge `<span>`s, raw `<button>` toggle pills, custom search icon overlays, raw `<label>` form grids, hand-rolled error/empty divs, and `<Spinner size=...>` / inline icon `size-*` overrides). Simultaneously, `DocumentEditor` lacks lightweight word/reading-time stats and active outline section highlighting.

## Implementation Scope

1. **Decompose `notification-settings-panel.tsx` (`533 -> <= 240`) & `use-notifications.ts` (`496 -> <= 260`)**
   - Extract pure helper `packages/web/src/lib/web-push-client.ts` (Base64URL converters, browser push support/subscribe/unsubscribe helpers, `parseHeadersInput`) and webhook state/actions sub-hook `packages/web/src/hooks/use-notification-webhooks.ts`. Keep `useNotifications()` returning the exact same public API contract.
   - Extract pure presentational components under `packages/web/src/components/notifications/`:
     - `web-push-card.tsx`, `delivery-preferences-card.tsx`, `webhook-section-card.tsx`, `notification-logs-card.tsx`.
   - Upgrade legacy markup in these extracted components to `shadcn/ui`: use `<Badge>` for push/webhook/log status pills, `<Button>` for delivery toggle pills (preserving `data-testid="notification-toggle-*"` and `data-enabled`), `<AlertBanner>` for error fallback, `<EmptyState>` for empty logs, `FieldGroup`/`FormField` where labeled, and `<Spinner data-icon="inline-start" />` without `size` props or button-icon `size-*` overrides. Preserve every existing `data-testid`!
2. **Decompose `memory-view.tsx` (`522 -> <= 240`)**
   - Extract pure presentational components under `packages/web/src/components/memory/`:
     - `memory-import-panel.tsx`, `memory-create-form.tsx`, `memory-card.tsx` (view + inline edit mode).
   - Upgrade legacy markup to `shadcn/ui`: use `<Badge>` for summary pills, category tags, and pinned tags; `<InputGroup>` + `<InputGroupAddon>` + `<InputGroupInput>` for `memory-search`; `<EmptyState>` for empty memory list; `<Button>` instead of raw close `<button>`. Preserve all existing `data-testid` attributes.
3. **Decompose `usage-view.tsx` (`507 -> <= 240`)**
   - Extract `packages/web/src/components/usage/usage-format.ts` (`formatUsd`, `formatTokens`, `formatPercent`), `usage-progress-card.tsx`, `usage-budget-form.tsx`, and `usage-breakdown-card.tsx`.
   - Upgrade legacy markup to `shadcn/ui`: use `<Badge>` for budget status, `FieldGroup` + `FormField` for budget thresholds, `<AlertBanner>` for load failure, `<EmptyState>` for empty breakdown rows, and `<Spinner data-icon="inline-start" />` without `size` overrides. Preserve all existing `data-testid` attributes.
4. **Decompose `document-editor.tsx` (`477 -> <= 280`) + Document Stats & Active Outline Highlighting**
   - Extract pure utility `packages/web/src/lib/document-stats.ts` exporting `computeDocumentStats(markdown: string): { words: number; characters: number; readingMinutes: number }` (strips fenced-code delimiters/syntax noise, counts CJK ideographs individually plus Latin/numeric word runs, and computes `Math.max(1, Math.ceil(words / 220))` when `words > 0`, else `0`).
   - Extract `packages/web/src/hooks/use-document-selection-quote.ts` (selection-quote floating button positioning & listeners) and presentational `packages/web/src/components/common/document-editor-header.tsx` (sticky 60px header, toolbar, save status, compact `data-testid="document-word-stats"` indicator, outline/save/more/close buttons, outline popover, and floating menu).
   - Extend `DocumentOutlinePopover` with optional `activeHeadingId?: string | null` (`aria-current="location"` + subtle active highlight class on the active heading item), updated when selecting an outline heading or tracking visible headings in `DocumentEditor`.
   - Keep every `DocumentEditor` `data-testid` intact (`document-editor`, `document-editor-header`, `document-toggle-side-chat`, `document-toggle-outline`, `document-outline-popover`, `document-outline-item`, `document-more-menu`, `document-save-status`, `document-selection-discuss`, `document-word-stats`, etc.) and keep all keys canonical English with `zh-CN` translations in `packages/web/src/lib/i18n-zh-extra.ts`.
5. **Tighten Ratchet Baselines & Add Tests**
   - Update `maxLines` in `scripts/loop/ratchet-limits.json` for all 5 Web targets to their exact new `countLines()` values (`<= 240`, `<= 240`, `<= 240`, `<= 260`, `<= 280`).
   - Add `packages/web/test/document-stats.test.ts` testing `computeDocumentStats` across empty, English, Chinese, mixed CJK+English, and Markdown code/link text.
   - Add `packages/web/test/ticket04-v11-web-modules.browser.test.tsx` (`@vitest/browser-playwright`) verifying decomposed NotificationSettingsPanel, MemoryView, UsageView, and DocumentEditor (`document-word-stats` + active outline `aria-current="location"`) render and interact cleanly under both `zh-CN` and `en`.

## Acceptance Criteria

- [x] Line counts meet targets with exact updated `maxLines` in `scripts/loop/ratchet-limits.json`: `notification-settings-panel.tsx <= 240`, `memory-view.tsx <= 240`, `usage-view.tsx <= 240`, `use-notifications.ts <= 260`, `document-editor.tsx <= 280`.
- [x] All newly extracted components strictly obey `[isolation]` (zero `api.*`/`fetch`/`WebSocket` inside `components/`), `[i18n-keys]` (zero CJK keys), and `shadcn/ui` rules (`<Badge>`, `<Button>`, `<AlertBanner>`, `<EmptyState>`, `<InputGroup>`, `FieldGroup`/`FormField`, `<Spinner>` without `size` overrides).
- [x] `DocumentEditor` renders `document-word-stats` accurately for mixed Chinese/English Markdown and highlights the active outline heading (`aria-current="location"`).
- [x] New unit & `@vitest/browser-playwright` tests pass along with all existing suites and Brake 1 gates.

## Resolution
- [2026-12-28T05:13:49.936Z] Integrated at e7dd6c0 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
