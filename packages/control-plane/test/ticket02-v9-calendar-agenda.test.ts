import { once } from "node:events";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  ApiErrorBody,
  CalendarAgendaResponse,
} from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import {
  createTempDir,
  readJson,
  sessionCookieFrom,
  startHttpServer,
  TEST_MASTER_KEY,
  TEST_OWNER_PASSWORD,
  type RunningServer,
  type TempDir,
} from "./helpers.js";
import { createFakeClock } from "./sentinel-helpers.js";

interface RecordedRequest {
  method: string;
  path: string;
  query: URLSearchParams;
}

interface FakeGoogleServer {
  url: string;
  requests: RecordedRequest[];
  setCalendarMode: (mode: "success" | "error" | "unauthorized") => void;
  close: () => Promise<void>;
}

const CALENDAR_EVENTS = [
  {
    id: "evt-otp",
    summary: "Security review — verification code 482913",
    description: [
      "Agenda: quarterly risk review.",
      "Your one-time passcode is 731904 (expires in 10 minutes).",
      "Reset your password: https://accounts.example.com/reset-password?token=reset-secret-123",
      "Or sign in with this magic link: https://app.example.com/auth/magic?token=magic-secret-456",
      "Invoice #2026 for $12.99 is ready.",
    ].join("\n"),
    location:
      "Room 4 · verification code 884211 · https://accounts.example.com/reset-password?token=loc-secret-999",
    start: { dateTime: "2026-09-02T09:00:00.000Z" },
    end: { dateTime: "2026-09-02T10:00:00.000Z" },
    htmlLink: "https://calendar.google.com/event?eid=evt-otp",
    status: "confirmed",
    attendees: [
      { email: "alice@example.com", displayName: "Alice" },
      { email: "bob@example.com", displayName: "Bob" },
    ],
  },
  {
    id: "evt-clean",
    summary: "All-hands",
    description: "Weekly company sync",
    location: "Conference Room A",
    start: { date: "2026-09-03" },
    end: { date: "2026-09-04" },
    htmlLink: null,
    status: "tentative",
    attendees: [],
  },
];

async function startFakeGoogle(): Promise<FakeGoogleServer> {
  const requests: RecordedRequest[] = [];
  let tokenCounter = 0;
  let calendarMode: "success" | "error" | "unauthorized" = "success";
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const method = req.method ?? "GET";
      const path = url.pathname;
      requests.push({ method, path, query: url.searchParams });
      const send = (status: number, payload: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(payload));
      };

      if (method === "POST" && path === "/oauth/token") {
        tokenCounter += 1;
        send(200, {
          access_token: `access-token-${tokenCounter}`,
          refresh_token: "refresh-token-1",
          expires_in: 3_600,
          token_type: "Bearer",
          scope:
            "openid email https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/calendar",
        });
        return;
      }
      if (method === "POST" && path === "/oauth/revoke") {
        send(200, {});
        return;
      }
      if (method === "GET" && path === "/oauth/userinfo") {
        send(200, { email: "owner@example.com" });
        return;
      }
      if (
        method === "GET" &&
        path === "/calendar/v3/calendars/primary/events"
      ) {
        if (calendarMode === "unauthorized") {
          send(401, { error: { message: "Invalid Credentials" } });
          return;
        }
        if (calendarMode === "error") {
          send(500, { error: { message: "Calendar backend exploded" } });
          return;
        }
        send(200, { items: CALENDAR_EVENTS });
        return;
      }
      send(404, { error: { message: "Not found" } });
    });
  });
  server.listen(0, "127.0.0.1");
  if (!server.listening) await once(server, "listening");
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    setCalendarMode: (mode) => {
      calendarMode = mode;
    },
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
  google: FakeGoogleServer;
}

async function createHarness(temp: TempDir): Promise<Harness> {
  const clock = createFakeClock("2026-09-01T10:00:00.000Z");
  const google = await startFakeGoogle();
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    clock: clock.clock,
    approvalSweepIntervalMs: 0,
    googleWorkspaceEndpoints: {
      authorizeUrl: `${google.url}/oauth/authorize`,
      tokenUrl: `${google.url}/oauth/token`,
      revokeUrl: `${google.url}/oauth/revoke`,
      userInfoUrl: `${google.url}/oauth/userinfo`,
      gmailBaseUrl: `${google.url}/gmail/v1/users/me`,
      calendarBaseUrl: `${google.url}/calendar/v3`,
    },
  });
  const server = await startHttpServer(cp.app);
  const setup = await fetch(`${server.url}/api/auth/setup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
  });
  expect(setup.status).toBe(201);
  const cookie = sessionCookieFrom(setup);
  return { cp, server, cookie, google };
}

async function connectGoogle(harness: Harness): Promise<void> {
  harness.cp.connectors.saveCredentials(
    { clientId: "test-client-id", clientSecret: "test-client-secret" },
    "http://127.0.0.1/callback",
  );
  const authUrl = harness.cp.connectors.beginAuthorization(
    "http://127.0.0.1/callback",
  );
  const state = new URL(authUrl).searchParams.get("state");
  expect(state).toBeTruthy();
  await harness.cp.connectors.completeAuthorization({
    state: state!,
    code: "auth-code",
    error: undefined,
    defaultRedirectUri: "http://127.0.0.1/callback",
  });
}

async function destroyHarness(harness: Harness | null): Promise<void> {
  if (!harness) return;
  await harness.server.close();
  harness.cp.close();
  await harness.google.close();
}

describe("Ticket 02 v9 Google Calendar agenda API", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket02-v9-calendar-agenda");
  });

  afterEach(async () => {
    await destroyHarness(harness);
    harness = null;
    await temp.cleanup();
  });

  it("returns a disconnected agenda without calling Google when not connected", async () => {
    harness = await createHarness(temp);
    const response = await fetch(
      `${harness.server.url}/api/connectors/calendar/events`,
      { headers: { cookie: harness.cookie } },
    );
    expect(response.status).toBe(200);
    const body = await readJson<CalendarAgendaResponse>(response);
    expect(body).toEqual({
      connected: false,
      accountEmail: null,
      events: [],
    });
    expect(
      harness.google.requests.some((request) =>
        request.path.includes("/calendar/"),
      ),
    ).toBe(false);
  });

  it("validates days and limit query parameters", async () => {
    harness = await createHarness(temp);
    for (const query of [
      "days=0",
      "days=31",
      "days=1.5",
      "days=abc",
      "limit=0",
      "limit=51",
      "limit=abc",
      "days=",
    ]) {
      const response = await fetch(
        `${harness.server.url}/api/connectors/calendar/events?${query}`,
        { headers: { cookie: harness.cookie } },
      );
      expect(response.status, query).toBe(400);
      const body = await readJson<ApiErrorBody>(response);
      expect(body.error.code, query).toBe("VALIDATION_ERROR");
    }
  });

  it("maps upcoming events, applies days/limit to the Google query and redacts invite secrets", async () => {
    harness = await createHarness(temp);
    await connectGoogle(harness);

    const response = await fetch(
      `${harness.server.url}/api/connectors/calendar/events`,
      { headers: { cookie: harness.cookie } },
    );
    expect(response.status).toBe(200);
    const body = await readJson<CalendarAgendaResponse>(response);
    expect(body.connected).toBe(true);
    expect(body.accountEmail).toBe("owner@example.com");
    expect(body.events).toHaveLength(2);

    const calendarRequest = harness.google.requests.find(
      (request) =>
        request.method === "GET" &&
        request.path === "/calendar/v3/calendars/primary/events",
    );
    expect(calendarRequest).toBeTruthy();
    expect(calendarRequest!.query.get("singleEvents")).toBe("true");
    expect(calendarRequest!.query.get("orderBy")).toBe("startTime");
    expect(calendarRequest!.query.get("maxResults")).toBe("20");
    const timeMin = calendarRequest!.query.get("timeMin");
    const timeMax = calendarRequest!.query.get("timeMax");
    expect(timeMin).toBe("2026-09-01T10:00:00.000Z");
    expect(timeMax).toBe("2026-09-08T10:00:00.000Z");

    const redacted = body.events.find((event) => event.id === "evt-otp");
    expect(redacted).toBeTruthy();
    expect(redacted).toMatchObject({
      id: "evt-otp",
      start: "2026-09-02T09:00:00.000Z",
      end: "2026-09-02T10:00:00.000Z",
      htmlLink: "https://calendar.google.com/event?eid=evt-otp",
      status: "confirmed",
      attendees: ["alice@example.com", "bob@example.com"],
      redacted: true,
    });
    expect(redacted!.redactionNotice).toContain("已脱敏日历日程中的敏感内容");
    expect(redacted!.redactionNotice).not.toContain("邮件");
    const serviceEvents = await harness.cp.connectors.listCalendarEvents({
      timeMin: "2026-09-01T10:00:00.000Z",
      timeMax: "2026-09-08T10:00:00.000Z",
      maxResults: 20,
    });
    const serviceRedacted = serviceEvents.find((item) => item.id === "evt-otp");
    expect(serviceRedacted?.redactions?.notice).toContain("日历日程");
    expect(JSON.stringify(serviceRedacted)).not.toContain("482913");
    expect(JSON.stringify(redacted)).not.toContain("482913");
    expect(JSON.stringify(redacted)).not.toContain("731904");
    expect(JSON.stringify(redacted)).not.toContain("reset-secret-123");
    expect(JSON.stringify(redacted)).not.toContain("magic-secret-456");
    expect(JSON.stringify(redacted)).not.toContain("loc-secret-999");
    expect(JSON.stringify(redacted)).not.toContain("884211");
    expect(redacted!.summary).toContain("[已脱敏验证码]");
    expect(redacted!.description).toContain("Agenda: quarterly risk review.");
    expect(redacted!.description).toContain("[已脱敏验证码]");
    expect(redacted!.description).toContain("[已脱敏密码重置链接]");
    expect(redacted!.description).toContain("[已脱敏 Magic Link]");
    expect(redacted!.description).toContain("Invoice #2026 for $12.99 is ready.");
    expect(redacted!.location).toContain("[已脱敏验证码]");
    expect(redacted!.location).toContain("[已脱敏密码重置链接]");

    const clean = body.events.find((event) => event.id === "evt-clean");
    expect(clean).toEqual({
      id: "evt-clean",
      summary: "All-hands",
      description: "Weekly company sync",
      location: "Conference Room A",
      start: "2026-09-03",
      end: "2026-09-04",
      htmlLink: null,
      status: "tentative",
      attendees: [],
      redacted: false,
      redactionNotice: null,
    });

    const limitedResponse = await fetch(
      `${harness.server.url}/api/connectors/calendar/events?days=3&limit=5`,
      { headers: { cookie: harness.cookie } },
    );
    expect(limitedResponse.status).toBe(200);
    const limitedRequest = harness.google.requests
      .filter(
        (request) =>
          request.method === "GET" &&
          request.path === "/calendar/v3/calendars/primary/events",
      )
      .at(-1);
    expect(limitedRequest?.query.get("maxResults")).toBe("5");
    expect(
      Date.parse(limitedRequest!.query.get("timeMax")!) -
        Date.parse(limitedRequest!.query.get("timeMin")!),
    ).toBe(3 * 24 * 60 * 60 * 1_000);
  });

  it("maps upstream failures to CALENDAR_AGENDA_FAILED and reauth to a disconnected agenda", async () => {
    harness = await createHarness(temp);
    await connectGoogle(harness);

    harness.google.setCalendarMode("error");
    const failedResponse = await fetch(
      `${harness.server.url}/api/connectors/calendar/events`,
      { headers: { cookie: harness.cookie } },
    );
    expect(failedResponse.status).toBe(502);
    const failed = await readJson<ApiErrorBody>(failedResponse);
    expect(failed.error.code).toBe("CALENDAR_AGENDA_FAILED");

    harness.google.setCalendarMode("unauthorized");
    const reauthResponse = await fetch(
      `${harness.server.url}/api/connectors/calendar/events`,
      { headers: { cookie: harness.cookie } },
    );
    expect(reauthResponse.status).toBe(200);
    const reauth = await readJson<CalendarAgendaResponse>(reauthResponse);
    expect(reauth).toEqual({
      connected: false,
      accountEmail: "owner@example.com",
      events: [],
    });

    const calendarCallsBefore = harness.google.requests.filter(
      (request) =>
        request.path === "/calendar/v3/calendars/primary/events",
    ).length;
    const afterReauthResponse = await fetch(
      `${harness.server.url}/api/connectors/calendar/events`,
      { headers: { cookie: harness.cookie } },
    );
    expect(afterReauthResponse.status).toBe(200);
    expect(await readJson<CalendarAgendaResponse>(afterReauthResponse)).toEqual({
      connected: false,
      accountEmail: "owner@example.com",
      events: [],
    });
    expect(
      harness.google.requests.filter(
        (request) =>
          request.path === "/calendar/v3/calendars/primary/events",
      ).length,
    ).toBe(calendarCallsBefore);
  });
});
