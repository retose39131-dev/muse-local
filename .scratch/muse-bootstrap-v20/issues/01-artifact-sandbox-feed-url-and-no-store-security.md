# Ticket #01: Artifact Sandbox Download Headers, Feed Backend URL Scheme Defense & Sensitive Route `Cache-Control: no-store` Unification

**Status:** resolved
**Blocked by:** None
**Spec:** `.scratch/muse-bootstrap-v20/spec.md`
**Skills:** .agents/skills/poteto-tdd/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/code-review/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md

## Scope & Requirements

1. **Shared Safe Content Download Headers (`GET /api/artifacts/:artifactId/content` & `GET /api/sandbox/files/raw`)**:
   - Create `packages/control-plane/src/http/content-headers.ts` exporting `ACTIVE_CONTENT_MIME_TYPES` (`text/html`, `application/xhtml+xml`, `image/svg+xml`, `application/xml`, `text/xml`), `isActiveContentDownload(fileName, mimeType)` (checking MIME type case-insensitively before `;` params and extensions `.html`, `.htm`, `.xhtml`, `.svg`, `.xml`), and `buildSafeDownloadHeaders({ fileName, mimeType, byteLength, download })`.
   - `buildSafeDownloadHeaders()` must always emit:
     - `content-type` (appending `; charset=utf-8` for `text/*`, `application/json`, `image/svg+xml`, `application/xml`, `application/xhtml+xml` when charset is absent),
     - `content-length`,
     - `content-disposition` (`attachment` whenever `download === true` OR `isActiveContentDownload(fileName, mimeType)` is true; `inline` only for safe non-active inline types when `download` is false),
     - `x-content-type-options: nosniff`,
     - `content-security-policy: sandbox; default-src 'none'`,
     - `cache-control: no-store`.
   - Wire both `GET /api/artifacts/:artifactId/content` (`packages/control-plane/src/http/routes/workspace-routes.ts`, staying `<= 442` lines) and `GET /api/sandbox/files/raw` (`packages/control-plane/src/http/routes/sandbox-file-routes.ts`) to `buildSafeDownloadHeaders()`.
2. **Feed Backend URL Scheme Defense-in-Depth**:
   - Export `isSafeFeedHttpUrl(raw)` and `normalizeSafeFeedUrl(raw)` from `packages/shared/src/feed.ts` (and re-export via `@muse/shared`): blank/nullish values normalize to `null`; non-blank strings must parse with `new URL()` and use `http:` or `https:` protocol, otherwise invalid.
   - Enforce `http:`/`https:` validation in `feedPostCreateRequestSchema` so `POST /api/feed` rejects `javascript:`, `data:`, `vbscript:`, `file:`, and malformed URLs with HTTP `400` `VALIDATION_ERROR`, while accepting `null`, `""` (normalized to `null`), and valid `http://` / `https://` URLs.
   - Enforce the same check inside `FeedService.create()` (`packages/control-plane/src/feed/service.ts`), throwing `AppError(400, "VALIDATION_ERROR", ...)` on any unsafe non-empty URL so internal tools (`publish_feed_post`) and direct callers cannot persist dangerous links.
   - Update `packages/web/src/components/common/feed-post-meta.tsx` to reuse `normalizeSafeFeedUrl` / `isSafeFeedHttpUrl` from `@muse/shared` while preserving the exported `safeFeedHttpUrl()` signature.
3. **Unified Post-`next()` `Cache-Control: no-store` Middleware on Secret & Sensitive Config Routes**:
   - Create `packages/control-plane/src/http/no-store.ts` exporting `createNoStoreMiddleware()` and `registerNoStorePaths(app, paths)` setting `Cache-Control: no-store` both before and after `await next()` (so even `4xx`/`5xx` or thrown `AppError` responses remain uncached).
   - Register `no-store` middleware before routes in:
     - `packages/control-plane/src/http/routes/auth-routes.ts` (`/api/auth/*`, keeping existing explicit `c.header("Cache-Control", "no-store")` checks compatible with `[auth-session-security]`),
     - `packages/control-plane/src/http/routes/llm-settings-routes.ts` (`/api/settings/models`, `/api/settings/models/*`),
     - `packages/control-plane/src/http/routes/owner-settings-routes.ts` (`/api/settings/search`, `/api/settings/search/*`),
     - `packages/control-plane/src/http/routes/mcp-connector-routes.ts` (`/api/connectors/mcp`, `/api/connectors/mcp/*`),
     - `packages/control-plane/src/http/routes/google-connector-routes.ts` (`/api/connectors/google`, `/api/connectors/google/*`, keeping `<= 253` lines per `ratchet-limits.json`),
     - `packages/control-plane/src/http/routes/notification-settings-routes.ts` (`/api/notifications/webhooks`, `/api/notifications/webhooks/*`, `/api/webhooks`, `/api/webhooks/*`).
4. **Structural Guardrail (`[content-and-feed-security]`) & TDD Tests**:
   - Add `[content-and-feed-security]` in `scripts/loop/check-guardrails.mjs` (verifying `content-headers.ts` usage in both `workspace-routes.ts` and `sandbox-file-routes.ts`, `normalizeSafeFeedUrl` enforcement in `packages/shared/src/feed.ts` and `packages/control-plane/src/feed/service.ts`, and `no-store.ts` registration across all 6 route files) and document `[content-and-feed-security]` in `.agents/skills/muse-bootstrap-loop/SKILL.md` (`[guard-doc-sync]`).
   - Write TDD unit/integration tests covering HTML/SVG/XML/PNG/PDF Artifact & Sandbox download headers, `POST /api/feed` & `FeedService.create()` URL scheme rejections/acceptances (including mixed-case `JaVaScRiPt:` and whitespace), and `Cache-Control: no-store` on both `200`/`201` and `400`/`404` responses across all covered routes.

## Acceptance Criteria

- [x] `GET /api/artifacts/:artifactId/content` and `GET /api/sandbox/files/raw` share `buildSafeDownloadHeaders()` and enforce `nosniff`, `sandbox; default-src 'none'`, `no-store`, and forced `attachment` on `.html`/`.htm`/`.xhtml`/`.svg`/`.xml` and active MIME types.
- [x] `POST /api/feed`, `feedPostCreateRequestSchema`, and `FeedService.create()` reject non-`http:`/`https:` URLs with `400 VALIDATION_ERROR` and normalize blank URLs to `null`; `FeedPostMeta` reuses the shared validator.
- [x] `/api/auth/*`, `/api/settings/models*`, `/api/settings/search*`, `/api/connectors/mcp*`, `/api/connectors/google*`, `/api/notifications/webhooks*`, and `/api/webhooks*` all return `Cache-Control: no-store` on success and error responses via `http/no-store.ts`.
- [x] `[content-and-feed-security]` guardrail passes and is documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`; all existing ratchet ceilings (`workspace-routes.ts <= 442`, `google-connector-routes.ts <= 253`) remain satisfied.
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails` all pass.

## Resolution
- [2026-12-29T11:33:19.383Z] Integrated at 3455e70 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
