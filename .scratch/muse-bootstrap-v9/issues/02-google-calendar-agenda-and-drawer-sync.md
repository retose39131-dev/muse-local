# Ticket #02: Google Calendar Agenda API & Right Drawer Email/Calendar Collaboration Switcher

**Status:** resolved
**Blocked by:** 01
**Skills:** .agents/skills/shadcn/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

`GoogleWorkspaceConnectorService` and `GoogleApiClient` already implement full Google Calendar methods (`listCalendarEvents`, `getCalendarFreeBusy`, `createCalendarEvent`, `updateCalendarEvent`, `deleteCalendarEvent`), yet Control Plane exposes no HTTP read endpoint for upcoming events and the Right Status Drawer Tab 3 ("Email and tools") only renders Gmail messages. Real Muse pairs Inbox + Upcoming Calendar Agenda in the assistant drawer so the Owner can inspect upcoming meetings and launch "Discuss with Muse" or "Prepare meeting agenda" directly into chat.

## Implementation Scope

1. **Shared DTOs (`packages/shared/src/connectors.ts`)**
   - Export `CalendarAgendaEventDto`:
     - `id: string`, `summary: string`, `description: string | null`, `location: string | null`, `start: string | null`, `end: string | null`, `htmlLink: string | null`, `status: string | null`, `attendees: string[]`, `redacted: boolean`, `redactionNotice: string | null`.
   - Export `CalendarAgendaResponse`:
     - `connected: boolean`, `accountEmail: string | null`, `events: CalendarAgendaEventDto[]`.
2. **Control Plane Calendar Agenda Route (`packages/control-plane/src/http/routes/connectors-routes.ts`)**
   - Add `GET /api/connectors/calendar/events`:
     - Query params: `days` (integer `1..30`, default `7`), `limit` (integer `1..50`, default `20`).
     - If Google Workspace is disconnected or `needsReauth`, return HTTP 200 `{ connected: false, accountEmail: status.accountEmail, events: [] }` (mirroring `/api/connectors/gmail/inbox`).
     - Otherwise call `connectors.listCalendarEvents({ timeMin: nowIso, timeMax: plusDaysIso, maxResults: limit })`.
     - Run each event's `summary`, `description`, and `location` through `sanitizeEmailText` (or a dedicated `sanitizeCalendarEvent` exported from `sentinel/email-filter.ts`) so OTP codes, meeting passcodes/reset links embedded in calendar invites cannot leak, setting `redacted` and `redactionNotice`.
     - Map `ConnectorError` (`GOOGLE_NOT_CONNECTED` / `GOOGLE_REAUTH_REQUIRED`) gracefully to `{ connected: false, accountEmail, events: [] }` and unexpected upstream failures to `502 CALENDAR_AGENDA_FAILED`.
3. **Web API & Business Hook (`packages/web/src/lib/api/connectors.ts`, `packages/web/src/hooks/use-calendar-agenda.ts`, `packages/web/src/hooks/use-assistant-drawer.ts`)**
   - Add `calendarEvents(options?: { days?: number; limit?: number })` in `lib/api/connectors.ts`.
   - Create `useCalendarAgenda({ enabled })` mirroring `useEmailInbox`: loads upcoming events when enabled, supports `refresh()`, resets cleanly when disconnected or account switches, exposes `{ loading, refreshing, connected, accountEmail, events, error, refresh }`.
   - Wire `calendarAgenda = useCalendarAgenda({ enabled: open && tab === 3 })` in `use-assistant-drawer.ts` and pass `calendarAgenda` from `assistant-drawer.tsx` to `DrawerEmailTab` (**CRITICAL:** `assistant-drawer.tsx` has `maxLines: 272` and currently sits at `271` lines — keep `assistant-drawer.tsx` `<= 272` lines!).
4. **Pure Presentational Calendar Panel & Drawer Switcher (`packages/web/src/components/common/calendar-agenda-panel.tsx`, `packages/web/src/components/assistant/drawer-email-tab.tsx`)**
   - Create `CalendarAgendaPanel` (strictly presentational, zero `api.*`/`fetch` calls, built with `shadcn/ui` `<Button>`, `<Badge>`, `<EmptyState>`, `<Spinner>`, `<AlertBanner>`):
     - Disconnected empty state (`data-testid="calendar-agenda-disconnected"`) with Connect Calendar CTA.
     - Connected list view (`data-testid="calendar-agenda-panel"`, items `data-testid="calendar-agenda-item"`) showing event title, formatted time range, location/attendee count badge.
     - Inline event detail view (`data-testid="calendar-agenda-detail"`) with Back (`data-testid="calendar-detail-back"`), time range, location, attendees list, full description (`data-testid="calendar-detail-description"`), redaction notice (`data-testid="calendar-detail-redacted-notice"` when `redacted`), and two action buttons:
       - Discuss with Muse (`data-testid="calendar-detail-discuss"`)
       - Prepare agenda (`data-testid="calendar-detail-prepare"`)
   - Update `DrawerEmailTab` to render a compact `<SegmentedControl>` at the top switching between **Inbox** (`data-testid="drawer-tools-tab-email"`, default active so all existing Gmail drawer tests & `verify-muse` assertions keep working unchanged) and **Calendar** (`data-testid="drawer-tools-tab-calendar"`), plus Simplified Chinese translations in `i18n-zh-extra.ts`.
5. **Encode Guardrail (`scripts/loop/check-guardrails.mjs`)**
   - Add `[calendar-agenda]` verifying `/api/connectors/calendar/events` exists in `connectors-routes.ts` and invokes calendar sanitization so sensitive tokens in calendar invites are redacted.

## Acceptance Criteria

- [x] `GET /api/connectors/calendar/events` returns `{ connected: false, events: [] }` when disconnected/needsReauth, validates `days`/`limit`, returns upcoming events when connected, and redacts OTP/reset-link secrets in event descriptions with `redacted` + `redactionNotice`.
- [x] `useCalendarAgenda` owns all data fetching and refresh state; `CalendarAgendaPanel` is a pure presentational `shadcn/ui` component with zero `api.*`/`fetch` calls.
- [x] `DrawerEmailTab` defaults to the Inbox view (zero regression to existing Gmail tests) and switches cleanly via `<SegmentedControl>` to the Calendar Agenda view, supporting list -> detail -> Back -> Discuss / Prepare agenda prompts.
- [x] `assistant-drawer.tsx` remains `<= 272` lines and all existing ratchets hold.
- [x] New Control Plane unit tests (`packages/control-plane/test/ticket02-v9-calendar-agenda.test.ts`) and Playwright browser tests (`packages/web/test/ticket02-v9-calendar-agenda.browser.test.tsx`) verify the API, redaction, disconnected state, detail view, and Discuss/Prepare actions.
- [x] All Brake 1 gates (`typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, `check:traceability`) pass.

## Resolution
- [2026-12-27T12:59:52.649Z] Integrated at bcc4bc1 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
