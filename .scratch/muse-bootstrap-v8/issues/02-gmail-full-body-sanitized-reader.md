# Ticket #02: Gmail Full-Body Sanitized Reader (Control Plane + Right Drawer)

**Status:** resolved
**Blocked by:** None
**Skills:** .agents/skills/poteto-tdd/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/domain-modeling/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

In v7, Ticket #05 upgraded the Right Drawer Email tab (`EmailInboxPanel` + `DrawerEmailTab`) into an inline detail reader with Back, Discuss, and Draft Reply actions. However, `GET /api/connectors/gmail/inbox` only returns message summaries (`snippet`), and there is no endpoint to fetch a message's full body—so opening an email in the Right Drawer always fell back to the truncated `snippet`. Furthermore, any email body returned by Control Plane to the UI or agent flows must pass through Sentinel's deterministic OTP / verification-code / password-reset-link filter (`packages/control-plane/src/sentinel/email-filter.ts`) so sensitive account-recovery secrets are never exposed unsanitized.

## Architecture & Implementation Scope

1. **Shared Contract (`packages/shared/src/connectors.ts`)**
   - Define `GmailMessageDetailDto` and `GmailMessageDetailResponse` (with fields: `id`, `threadId`, `sender`, `to`, `cc`, `subject`, `snippet`, `body`, `date`, `redacted: boolean`, `redactionNotice: string | null`).
   - Export cleanly from `@muse/shared`.
2. **Control Plane Route with Mandatory Sentinel Email Redaction (`packages/control-plane/src/http/routes/connectors-routes.ts`, `connectors/service.ts`)**
   - Add `GET /api/connectors/gmail/messages/:messageId`:
     - Validate `messageId` (non-empty safe identifier; return 400 on invalid ID).
     - Return 404/409 or clear `ConnectorError` when Google is not connected / needs reauth (matching `/api/connectors/gmail/inbox` error discipline).
     - Fetch the full message via `connectors.getGmailMessage(messageId)` (reusing existing `GoogleWorkspaceConnectorService` + `google-api.ts` method without duplicating Gmail HTTP code).
     - Run the fetched message (`subject`, `snippet`, `body`) through Sentinel's deterministic email filter (`packages/control-plane/src/sentinel/email-filter.ts`) so OTP codes, password reset links, and magic links are deterministically redacted before the HTTP response is returned, populating `redacted` and `redactionNotice`.
   - Also apply the same email filter to `GET /api/connectors/gmail/inbox` snippets/subjects so OTP codes in inbox previews cannot leak through the inbox list endpoint either!
3. **Web API Client, Controller Hook & Pure Presentation (`packages/web/src/lib/api/connectors.ts`, `lib/email-inbox.ts`, `hooks/use-email-inbox.ts`, `components/common/email-inbox-panel.tsx`, `components/assistant/drawer-email-tab.tsx`)**
   - `lib/api/connectors.ts`: add `gmailMessage(messageId: string): Promise<GmailMessageDetailResponse>`.
   - `lib/email-inbox.ts`: extend `EmailInboxItem` with optional `to?: string`, `cc?: string`, `redacted?: boolean`, `redactionNotice?: string | null`.
   - `hooks/use-email-inbox.ts`: add on-demand `loadMessageDetail(messageId: string)` with per-message in-memory cache, `loadingDetailId: string | null`, `detailError: string | null`, and safe cancellation/race protection if the Owner switches messages quickly.
   - `components/common/email-inbox-panel.tsx` (100% pure presentational, zero `api.*`/`fetch`):
     - Accept optional `selectedId`, `detailLoading`, `detailError`, `onSelectItem` (controlled or uncontrolled fallback cleanly without dead props).
     - When viewing an email detail (`email-inbox-detail`), render:
       - Loading `<Spinner />` (or `<Skeleton />`) while full body is loading (while still showing sender/subject/snippet immediately).
       - Optional recipient metadata (`to`) when present.
       - Sentinel redaction notice `<AlertBanner tone="info">` (`data-testid="email-detail-redacted-notice"`) when `item.redacted` is true.
       - Full body text (`data-testid="email-detail-body"`, preserving paragraphs via `whitespace-pre-wrap break-words`), falling back cleanly to `item.preview` if body is absent or detail fetch failed.
       - `email-detail-discuss` and `email-detail-draft-reply` buttons pass the loaded sanitized body (falling back to preview) into the structured prompt.
   - Add any new Chinese UI labels to `packages/web/src/lib/i18n-zh-extra.ts`.

## Acceptance Criteria

- [x] `GET /api/connectors/gmail/messages/:messageId` returns full sanitized message details (`body`, `to`, `cc`, `redacted`, `redactionNotice`) via `sentinel/email-filter.ts`, and `GET /api/connectors/gmail/inbox` also sanitizes OTP/reset links in subjects/snippets.
- [x] Clicking an email in the Right Drawer loads and displays the full sanitized body (`data-testid="email-detail-body"`), displays a Sentinel redaction notice (`data-testid="email-detail-redacted-notice"`) when secrets were redacted, caches the fetched detail, and falls back gracefully to `snippet` on fetch error.
- [x] Clicking `email-detail-discuss` or `email-detail-draft-reply` uses the full sanitized body when loaded.
- [x] `EmailInboxPanel` remains 100% pure presentational (`check:guardrails` `[isolation]` green) and uses shared `<Spinner />` / `<AlertBanner />` / `<Button />` primitives.
- [x] New TDD tests verify: (a) `packages/control-plane/test/ticket02-v8-gmail-detail.test.ts` testing full body retrieval, OTP/reset-link redaction on both inbox list and detail endpoints, and disconnected/error handling; (b) `packages/web/test/ticket02-v8-email-reader.browser.test.tsx` verifying detail loading, caching, redaction notice banner, error fallback, and discuss/draft prompt generation in real Playwright Chromium.
- [x] Full `pnpm typecheck`, `pnpm build`, `pnpm test`, `pnpm test:browser`, `pnpm run check:guardrails`, and `pnpm run check:traceability` pass cleanly.

## Resolution
- [2026-12-27T09:08:27.728Z] Integrated at d736ddf via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
