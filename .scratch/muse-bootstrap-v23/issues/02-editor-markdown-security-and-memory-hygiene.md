# Ticket #02: DocumentEditor Strict Markdown URL/Image Sanitization, `useMemory` Concurrency & Localized Errors, and `MemoryView` `<Skeleton />` / Busy A11y

**Status:** resolved
**Blocked by:** 01
**Spec:** `.scratch/muse-bootstrap-v23/spec.md`
**Skills:** .agents/skills/shadcn/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **Strict Markdown Editor URL & Image Sanitization (`packages/web/src/lib/markdown-editor.ts`)**:
   - Currently `sanitizeMarkdownUrl()` in `packages/web/src/lib/markdown-editor.ts` (ratchet `<= 192` lines) uses a loose prefix check that returns the uncleaned `trimmed` string, allows protocol-relative URLs (`//evil.com`, `/\evil.com`) because of `lower.startsWith("/")`, and allows `mailto:` / `#fragment` inside `<img src="...">`.
   - Harden `sanitizeMarkdownUrl(raw: string): string | null` and export `sanitizeMarkdownImageUrl(raw: string): string | null` (keep `markdown-editor.ts <= 192` lines and keep `escapeHtml` defined once in `markdown-editor.ts` per `[escape-html]`):
     - Reject empty strings, ASCII control characters (`[\u0000-\u001F\u007F]`), and internal whitespace (`/\s/`) after trimming;
     - Reject protocol-relative paths starting with `//` or `/\` (including `//evil.com` and `/\evil.com`);
     - Permit safe relative paths matching `/^\/(?![/\\])/` or `./` or `../`, plus `#...` for links only (NOT images);
     - For absolute URLs, validate via `new URL(trimmed)`:
       - `sanitizeMarkdownUrl`: permit `http:`/`https:` (with non-empty `hostname`) and `mailto:` (with non-empty recipient not starting with `//`), returning `trimmed` when valid (preserving backward compatibility with `sanitizeMarkdownUrl("http://example.com") === "http://example.com"` in `ticket04-v16-web-modules.test.ts`);
       - `sanitizeMarkdownImageUrl`: permit ONLY `http:`/`https:` (with non-empty `hostname`) or safe relative paths (`/^\/(?![/\\])/`, `./`, `../`), explicitly rejecting `mailto:`, `#fragment`, `javascript:`, `data:`, `file:`, `blob:`, `//evil.com`, and `/\evil.com`;
     - In `markdownToHtml()`'s inline renderer, validate `![alt](url)` with `sanitizeMarkdownImageUrl(url)` (unescaping `&amp;` if needed before validation or sanitizing raw URL before HTML attribute escaping) and validate `[label](url)` with `sanitizeMarkdownUrl(url)`, escaping the returned URL via `escapeHtml()` before placing it in `src="..."` / `href="..."` (and rendering safe plain text `alt` / `label` when rejected).
2. **`useMemory` Concurrency & Localized Single-Translated Error Notices (`packages/web/src/hooks/use-memory.ts`)**:
   - Keep `packages/web/src/hooks/use-memory.ts <= 316` lines (ahead of Wave 2 decomposition in Ticket #04):
     - Add StrictMode-safe `mountedRef` (`useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, [])`);
     - Add `loadSeqRef` inside `load()` so stale initial or `memory.updated` realtime fetches never overwrite fresher state or clear `loading` after unmount;
     - Add synchronous `busyRef` locking across `handleCreate`, `handleSaveEdit`, `handleTogglePin`, `handleDelete`, `handleExport`, `importMarkdown`, and `handleImportFile` (acquiring `busyRef` synchronously *before* `await file.text()` in `handleImportFile` so double-clicks cannot trigger duplicate imports);
     - Localize all caught errors once at the hook boundary via `translateError(locale, error)` (from `../lib/i18n`) instead of raw `errorMessage(error)`, preserving `[no-double-translated-notice]`.
3. **`MemoryView` `<Skeleton />` Loading & Busy A11y (`packages/web/src/components/views/memory-view.tsx`)**:
   - Keep `packages/web/src/components/views/memory-view.tsx <= 222` lines:
     - Replace the raw `<p>` loading indicator with accessible `<Skeleton />` placeholders wrapped in a container with `data-testid="memory-loading"` and `aria-busy="true"`;
     - Add `aria-busy={busy}` on `memory-export` and the refresh button, and mark decorative `<Brain />` icon `aria-hidden="true"`.
4. **Structural Guardrail & TDD Unit + Browser Tests**:
   - Encode `[editor-markdown-and-memory-hygiene]` in `scripts/loop/check-guardrails.mjs` (and document in `.agents/skills/muse-bootstrap-loop/SKILL.md`):
     - Verify `markdown-editor.ts` exports `sanitizeMarkdownUrl` and `sanitizeMarkdownImageUrl`, rejects ASCII control chars, rejects protocol-relative `//`, validates absolute URLs via `new URL(`, and wires `![...]` through `sanitizeMarkdownImageUrl(`;
     - Verify `use-memory.ts` enforces `mountedRef`, `loadSeqRef`, synchronous `busyRef` (acquired before `await file.text()`), and `translateError(` with zero raw `errorMessage(` calls;
     - Verify `memory-view.tsx` renders `<Skeleton` inside `data-testid="memory-loading"` with `aria-busy="true"`.
   - Write TDD unit tests (`packages/web/test/ticket02-v23-editor-markdown-and-memory.test.tsx`) and real Playwright browser tests (`packages/web/test/ticket02-v23-editor-markdown-and-memory.browser.test.tsx`) — strictly clean under `[web-test-typecheck]` — verifying protocol-relative/control-char/mailto-image blocking in `markdownToHtml`, `useMemory` stale-load/double-import blocking & localized Chinese errors, and `MemoryView` `<Skeleton />` loading state.

## Acceptance Criteria

- [x] `markdown-editor.ts` (`<= 192` lines) exports `sanitizeMarkdownUrl` & `sanitizeMarkdownImageUrl`, blocks protocol-relative `//` / `/\`, control chars, and `mailto:`/`#` images, and escapes attribute output while keeping existing v16 tests green.
- [x] `use-memory.ts` (`<= 316` lines) enforces `mountedRef`, `loadSeqRef`, synchronous `busyRef` (before `await file.text()`), and `translateError(locale, error)`.
- [x] `memory-view.tsx` (`<= 222` lines) renders `<Skeleton />` (`data-testid="memory-loading"`, `aria-busy="true"`) and busy `aria-busy` attributes.
- [x] `[editor-markdown-and-memory-hygiene]` is encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] Unit + `@vitest/browser-playwright` tests pass cleanly under `[web-test-typecheck]`, plus full workspace `typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, and `check:traceability`.

## Resolution
- [2026-12-29T23:00:58.973Z] Integrated at 945f558 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
