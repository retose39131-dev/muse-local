# Ticket #02: Web Three-Module Deep Decomposition, Component Reuse & `shadcn/ui` Alignment (v26 Targets)

**Status:** resolved
**Blocked by:** 01
**Spec:** `.scratch/muse-bootstrap-v26/spec.md`
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **Deeply decompose the 3 Web onboarded v26 ratchet targets** while strictly enforcing `AGENTS.md` component reuse and UI/business-logic separation (`[isolation]`), `shadcn/ui` rules, and zero breaking exports:
   - `packages/web/src/components/views/live-browser-panel.tsx` (`276 -> <= 220` lines): extract pure presentational browser chrome (header/status toolbar and/or takeover status banner) into reusable common UI component(s) under `packages/web/src/components/common/` (e.g. `live-browser-toolbar.tsx`), receiving only typed `props` and callbacks with zero `api.*` or WebSocket coupling, using `shadcn/ui` `Button`, `IconButton`, `Badge`, semantic tokens, and `aria-busy`/`Spinner` where appropriate.
   - `packages/web/src/lib/html-to-markdown.ts` (`289 -> <= 240` lines): extract pure markdown escaping, bracket/paren encoding, fallback HTML stripping, and table serialization helpers into `packages/web/src/lib/html-to-markdown-helpers.ts`, preserving inert `new DOMParser().parseFromString(..., "text/html")`, `inlineMarkdown`, `blockMarkdown`, dropped dangerous tags, and `sanitizeMarkdownImageUrl`/`sanitizeMarkdownUrl` imports directly inside `html-to-markdown.ts` so `[html-to-markdown-and-paste-security]` passes 100%.
   - `packages/web/src/components/common/document-editable-surface.tsx` (`288 -> <= 230` lines): extract pure DOM selection/range inspection and sanitized fragment insertion helpers (`isMeaningfulBlock`, `isInsideInlineBlock`, `isInsideCodeBlock`, `findTopLevelBlock`, `getEditorRange`, `buildHtmlPasteFragment`, `buildPlainTextFragment`, `insertSanitizedFragment`) into `packages/web/src/lib/document-surface-selection.ts`, keeping `onPaste`/`onDrop` with `event.preventDefault()`, `htmlToMarkdown()`, and `markdownToHtml()` directly in `document-editable-surface.tsx` so `[html-to-markdown-and-paste-security]` and `[isolation]` pass 100%.
2. **TDD Unit & `@vitest/browser-playwright` Tests + Ratchet Tightening**:
   - Add zero-`as` unit tests in `packages/web/test/ticket02-v26-web-modules.test.tsx` covering `htmlToMarkdown` (tables, links, images, dangerous tag stripping, unsafe URL neutralization) and `document-surface-selection` helpers.
   - Add zero-`as` `@vitest/browser-playwright` tests in `packages/web/test/ticket02-v26-web-modules.browser.test.tsx` verifying `LiveBrowserPanel` toolbar/takeover/close props behavior and `DocumentEditableSurface` paste/drop XSS sanitization in real Chromium.
   - Both test files must pass strictly under `[web-test-typecheck]`.
   - Tighten `maxLines` and `targetLines` for all 3 Web targets in `scripts/loop/ratchet-limits.json` to match their exact new line counts.

## Acceptance Criteria

- [x] `live-browser-panel.tsx <= 220`, `html-to-markdown.ts <= 240`, and `document-editable-surface.tsx <= 230` lines with zero removed exports.
- [x] All extracted common UI components are pure presentational (`props`-only, zero `api.*`/`fetch`/`WebSocket`), follow `shadcn/ui` rules, and pass `[isolation]`, `[html-to-markdown-and-paste-security]`, `[escape-html]`, `[esm-no-cycles]`, and `[web-test-typecheck]`.
- [x] `packages/web/test/ticket02-v26-web-modules.test.tsx` and `packages/web/test/ticket02-v26-web-modules.browser.test.tsx` pass alongside full workspace `typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, and `check:traceability`.
- [x] `scripts/loop/ratchet-limits.json` ceilings for the 3 Web targets are tightened to exact line counts.

## Resolution
- [2026-12-31T13:35:23.254Z] Integrated at db81b92 via opencode-go/deepseek-v4.1-flash (xhigh); Brake 1 gates & Brake 2 dual-axis review passed.
