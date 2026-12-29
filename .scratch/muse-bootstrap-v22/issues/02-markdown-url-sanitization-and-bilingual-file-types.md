# Ticket #02: Strict Markdown URL/Image Sanitization, Bilingual System File Type Labels & Keyboard Focus-Visible A11y

**Status:** resolved
**Blocked by:** 01
**Spec:** `.scratch/muse-bootstrap-v22/spec.md`
**Skills:** .agents/skills/shadcn/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **Strict Markdown URL & Image Sanitization (`packages/web/src/components/ui/markdown/sanitize-url.ts` & `inline.tsx`)**:
   - Currently `sanitizeUrl(raw)` in `packages/web/src/components/ui/markdown/inline.tsx` strips control chars/whitespace only for a prefix check and then returns the **uncleaned** `trimmed` string, and allows `mailto:` inside `<img src={...}>`.
   - Extract a focused pure module `packages/web/src/components/ui/markdown/sanitize-url.ts` exporting:
     - `sanitizeMarkdownHref(raw: string): string | null`: trims input, rejects any embedded ASCII control characters (`[\u0000-\u001F\u007F]`), parses via `new URL()`, permits only `http:`, `https:` (requiring non-empty `hostname`), and `mailto:` (requiring a non-empty recipient/target after `mailto:`), and returns the canonical sanitized URL string (`parsed.toString()`). Rejects `javascript:`, `vbscript:`, `data:`, `file:`, `blob:`, protocol-relative `//evil.com`, and malformed URLs.
     - `sanitizeMarkdownImageSrc(raw: string): string | null`: trims input, rejects ASCII control characters, parses via `new URL()`, permits **only** `http:` and `https:` with non-empty `hostname` (explicitly rejecting `mailto:`, `javascript:`, `data:`, `file:`, `blob:`), and returns the canonical sanitized URL string.
   - Update `packages/web/src/components/ui/markdown/inline.tsx` (keeping `<= 323` lines ahead of Wave 2 decomposition):
     - Use `sanitizeMarkdownImageSrc(link.url)` for `link.isImage`; when rejected, render `<span key={key} data-testid="markdown-unsafe-image">{link.label}</span>` instead of `<img>` (preserving the alt label text safely);
     - Use `sanitizeMarkdownHref(...)` for Markdown links `[label](url)`, autolinks `<url>`, and bare `http(s)://` URLs.
2. **Bilingual System File Type Labels & Row Keyboard A11y (`packages/web/src/components/common/system-file-row.tsx`)**:
   - Localize `fileTypeLabel()` (`"Image"`, `"PDF"`, `"Binary"`, `"Text"`) through `t()` in `packages/web/src/components/common/system-file-row.tsx` so Chinese UI renders `"图片"`, `"PDF"`, `"二进制文件"`, `"文本"` and English UI renders `"Image"`, `"PDF"`, `"Binary"`, `"Text"`.
   - Add missing `"Binary": "二进制文件"` and `"Text": "文本"` entries to `packages/web/src/lib/i18n-zh-extra.ts` (keep existing `"Image"` and `"PDF"` entries), and update `packages/web/test/i18n-coverage.test.ts` (`// system-file-row`) plus `packages/web/test/presentational.test.tsx` (`SystemFileRow` test runs in default `zh-CN` locale -> assert localized `"文本"`).
   - Add `data-testid="system-file-type"` to the type `<td>` cell in `system-file-row.tsx`.
   - Add keyboard focus-visible styling (`focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent`) to `<tr tabIndex={0}>` and mark decorative `<Folder aria-hidden="true" />` / `<FileText aria-hidden="true" />` icons `aria-hidden="true"`.
   - Keep `system-file-row.tsx` compliant with `[attachment-avatar-and-api-no-store]`, `[no-double-translated-notice]`, `[i18n-keys]`, and `[isolation]`.
3. **Structural Guardrail & TDD Unit + Browser Tests**:
   - Encode `[markdown-url-and-file-row-hygiene]` in `scripts/loop/check-guardrails.mjs` (and document it in `.agents/skills/muse-bootstrap-loop/SKILL.md`):
     - Verify `packages/web/src/components/ui/markdown/sanitize-url.ts` exports `sanitizeMarkdownHref` and `sanitizeMarkdownImageSrc`, rejects ASCII control characters, validates via `new URL(`, and restricts images to `http:`/`https:`;
     - Verify `packages/web/src/components/ui/markdown/inline.tsx` imports and calls both `sanitizeMarkdownHref` and `sanitizeMarkdownImageSrc` and renders `data-testid="markdown-unsafe-image"`;
     - Verify `packages/web/src/components/common/system-file-row.tsx` passes `fileTypeLabel(` through `t(`, renders `data-testid="system-file-type"`, uses `focus-visible:` on the focusable row, and marks row icons `aria-hidden="true"`.
   - Write TDD unit tests (`packages/web/test/ticket02-v22-markdown-url-and-file-row.test.tsx`) and real Playwright browser tests (`packages/web/test/ticket02-v22-markdown-url-and-file-row.browser.test.tsx`) — strictly type-clean under `[web-test-typecheck]` — verifying:
     - Safe `https://`, `http://`, and `mailto:owner@example.com` links render as `[data-testid="markdown-link"]`;
     - `javascript:alert(1)`, `data:text/html,...`, control-char obfuscated `ht\ttp://evil.com`, `https://evil.com\nfoo`, empty `mailto:`, and protocol-relative `//evil.com` degrade safely to `[data-testid="markdown-unsafe-link"]` with zero `<a>` tags;
     - Safe `https://example.com/pic.png` images render `[data-testid="markdown-image"]`, while `![x](mailto:a@b.com)`, `![x](javascript:alert(1))`, `![x](data:image/svg+xml,...)`, and control-char URLs degrade to `[data-testid="markdown-unsafe-image"]` with zero `<img>` tags;
     - `SystemFileRow` renders `"文本"` / `"图片"` / `"PDF"` / `"二进制文件"` / `"文件夹"` in `zh-CN` and `"Text"` / `"Image"` / `"PDF"` / `"Binary"` / `"Folder"` in `en` with keyboard Enter/Space activation and visible focus-visible classes.

## Acceptance Criteria

- [x] `sanitize-url.ts` strictly validates Markdown href and image URLs with `new URL()`, rejecting control chars and non-HTTP image schemes; `inline.tsx` uses both (`inline.tsx <= 323` lines).
- [x] `system-file-row.tsx` localizes all file type labels in `zh-CN` & `en`, exposes `data-testid="system-file-type"`, adds `focus-visible:` ring, and marks decorative icons `aria-hidden="true"`.
- [x] `[markdown-url-and-file-row-hygiene]` is encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] Unit + `@vitest/browser-playwright` tests pass cleanly under `[web-test-typecheck]`, plus full workspace `typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, and `check:traceability`.

## Resolution
- [2026-12-29T19:38:30.199Z] Integrated at 3f47346 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
