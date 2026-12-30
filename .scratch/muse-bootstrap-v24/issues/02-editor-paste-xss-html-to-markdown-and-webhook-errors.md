# Ticket #02: DocumentEditor Paste XSS Defense, Inert `DOMParser` & URL/Element Sanitization in `htmlToMarkdown`, and `useNotificationWebhooks` Localized Errors

**Status:** resolved
**Blocked by:** 01
**Spec:** `.scratch/muse-bootstrap-v24/spec.md`
**Skills:** .agents/skills/shadcn/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **Shared Zero-Dependency Markdown URL Sanitizer (`packages/web/src/lib/markdown-url.ts` & `markdown-editor.ts`)**:
   - Extract `sanitizeMarkdownUrl()` and `sanitizeMarkdownImageUrl()` (with identical strict rules: reject ASCII control chars `\u0000-\u001F`/`\u007F`/`\uE000`/`\uE001`, internal whitespace, protocol-relative `//` & `/\`, validate absolute URLs via `new URL()`, disallow `mailto:`/`#` for images, preserve `sanitizeMarkdownUrl("http://example.com") === "http://example.com"`) into a zero-dependency pure module `packages/web/src/lib/markdown-url.ts`.
   - Re-export `sanitizeMarkdownUrl` and `sanitizeMarkdownImageUrl` from `packages/web/src/lib/markdown-editor.ts` (keeping `markdown-editor.ts <= 190` lines, zero breaking export removals, zero circular ESM imports under `[esm-no-cycles]`, and keeping `escapeHtml` defined once in `markdown-editor.ts` per `[escape-html]`).
   - Update `[editor-markdown-and-memory-hygiene]` in `scripts/loop/check-guardrails.mjs` and `.agents/skills/muse-bootstrap-loop/SKILL.md` to verify `markdown-url.ts` implements the strict checks and `markdown-editor.ts` re-exports and invokes them in `renderInline()` (without weakening any assertion).
2. **Inert `DOMParser` & Active-Element / Unsafe-URL Stripping in `htmlToMarkdown()` (`packages/web/src/lib/html-to-markdown.ts`)**:
   - Replace live `document.createElement("div"); container.innerHTML = html;` with inert `new DOMParser().parseFromString(html, "text/html").body` (with safe fallback when `DOMParser` is unavailable), preventing active image loads or inline event execution during HTML parsing.
   - Explicitly drop dangerous/non-content tags (`script`, `style`, `noscript`, `iframe`, `object`, `embed`, `svg`, `template`) in both `blockMarkdown` and `inlineMarkdown` (returning `""` instead of leaking script/style text into Markdown).
   - Validate `<img src>` via `sanitizeMarkdownImageUrl(src)` (from `./markdown-url`): when rejected, degrade safely to plain `alt` text (never emit `![](javascript:...)`, `![](data:...)`, `![](mailto:...)`, or `![](//evil.com)`).
   - Validate `<a href>` via `sanitizeMarkdownUrl(href)` (from `./markdown-url`): when rejected, degrade safely to plain `inner` text (never emit `[label](javascript:...)` or `[label](//evil.com)`).
3. **`DocumentEditableSurface` Paste XSS Sanitization (`packages/web/src/components/common/document-editable-surface.tsx`)**:
   - Add an `onPaste` handler on the `contentEditable` surface (`data-testid="document-editor-content"`):
     - Prevent default raw clipboard HTML insertion (`event.preventDefault()`);
     - When `event.clipboardData` carries `text/html`, sanitize it through `htmlToMarkdown(rawHtml)` -> `markdownToHtml(cleanMarkdown)` (or fall back to `text/plain` escaped as text when `text/html` is empty), insert the sanitized fragment at the current selection range (updating the DOM cleanly without `document.execCommand` or raw untrusted `innerHTML`), and invoke `onInput(htmlToMarkdown(editor.innerHTML))` + `onSelectionChange()`.
     - Ensure pasting `<img src=x onerror="window.__xss=1">`, `<script>window.__xss=2</script>`, `<a href="javascript:alert(1)">bad</a>`, or `<a href="https://example.com/ok">ok</a>` never inserts `<script>`, `[onerror]`, or `javascript:` `href` into the live `contentEditable` DOM while preserving safe text and safe links.
4. **Localize `useNotificationWebhooks` Mutation Errors (`packages/web/src/hooks/use-notification-webhooks.ts`)**:
   - Keep `packages/web/src/hooks/use-notification-webhooks.ts <= 308` lines (ahead of Wave 2 decomposition): wrap `errorMessage(error)` in `translateError(errorMessage(error))` inside `runMutation` so webhook create/update/toggle/delete errors render localized Chinese notices in `zh-CN` instead of raw English strings.
5. **Structural Guardrail & TDD Unit + Browser Tests**:
   - Encode `[html-to-markdown-and-paste-security]` in `scripts/loop/check-guardrails.mjs` (and document in `.agents/skills/muse-bootstrap-loop/SKILL.md`):
     - Verify `html-to-markdown.ts` uses `DOMParser`, drops `script`/`style`/`iframe`/`svg` tags, imports and calls `sanitizeMarkdownImageUrl` and `sanitizeMarkdownUrl` from `./markdown-url`, and omits live `container.innerHTML = html`;
     - Verify `document-editable-surface.tsx` handles `onPaste` with `event.preventDefault()` and sanitizes pasted HTML through `htmlToMarkdown` + `markdownToHtml` without raw clipboard HTML injection;
     - Verify `use-notification-webhooks.ts` translates mutation errors via `translateError(`.
   - Write TDD unit tests (`packages/web/test/ticket02-v24-editor-paste-and-webhooks.test.tsx`) and `@vitest/browser-playwright` tests (`packages/web/test/ticket02-v24-editor-paste-and-webhooks.browser.test.tsx`) — strictly clean under `[web-test-typecheck]` — covering inert `htmlToMarkdown` stripping (`<script>`, `<style>`, `<iframe>`, `javascript:` links, `data:`/`mailto:`/`//evil.com` images), `DocumentEditableSurface` paste XSS defense in jsdom & real Chromium, and localized Chinese webhook errors.

## Acceptance Criteria

- [x] `markdown-url.ts` + `markdown-editor.ts` (`<= 190` lines) share zero-cycle strict URL/image sanitization with zero removed public exports.
- [x] `html-to-markdown.ts` uses inert `DOMParser`, strips active elements (`script`/`style`/`iframe`/`object`/`embed`/`svg`/`template`), and sanitizes `<img>`/`<a>` URLs.
- [x] `DocumentEditableSurface` intercepts `onPaste`, blocks malicious HTML/XSS injection, and emits sanitized Markdown.
- [x] `use-notification-webhooks.ts` (`<= 308` lines) translates mutation errors via `translateError()`.
- [x] `[html-to-markdown-and-paste-security]` is encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] Unit + `@vitest/browser-playwright` tests pass cleanly under `[web-test-typecheck]`, plus full workspace `typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, and `check:traceability`.

## Resolution
- [2026-12-30T02:36:54.144Z] Integrated at 53671c7 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
