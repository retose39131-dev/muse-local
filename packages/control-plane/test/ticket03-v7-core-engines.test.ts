import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Readable } from "node:stream";
import type { IncomingMessage } from "node:http";
import {
  MAIN_THREAD_ID,
  type SandboxBrowserA11yNode,
} from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import { openDatabase } from "../src/db/client.js";
import { runs } from "../src/db/schema.js";
import {
  AntiNoiseGate,
  isNoActionSummary,
  isWithinQuietHours,
  type AntiNoiseSettings,
} from "../src/notifications/anti-noise.js";
import {
  describeError,
  flattenAccessibilityElements,
  formatSnapshot,
  truncateSnapshotElements,
  truncateSnapshotText,
} from "../src/sandbox/browser-snapshot-format.js";
import { SandboxRpcError } from "../src/sandbox/client.js";
import {
  BodyTooLargeError,
  buildAuditParams,
  detectClient,
  filterResponseHeaders,
  formatHostForUrl,
  isPayloadTooLarge,
  isBrowserRequest,
  normalizeOutgoingHeaders,
  parseAuthority,
  readRequestBody,
  RUN_ID_HEADER,
  sanitizeHeadersForAudit,
  stripControlHeaders,
  toHeaderMapIncoming,
  toHeaderMapRecord,
} from "../src/sentinel/proxy-headers.js";
import {
  extractStandInTokens,
  replaceStandInTokens,
  substituteStandInTokens,
  validateStandInTokens,
} from "../src/sentinel/proxy-standin.js";
import type { StandInTokenRecord } from "../src/sentinel/standin-service.js";
import {
  createTempDir,
  sessionCookieFrom,
  startHttpServer,
  TEST_MASTER_KEY,
  TEST_OWNER_PASSWORD,
  type RunningServer,
  type TempDir,
} from "./helpers.js";
import { createFakeClock, type FakeClock } from "./sentinel-helpers.js";
import { connectRealtime } from "./ws-helpers.js";

interface OrchestratorHarness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
  clock: FakeClock;
}

async function createOrchestratorHarness(temp: TempDir): Promise<OrchestratorHarness> {
  const clock = createFakeClock("2026-08-01T10:00:00.000Z");
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    clock: clock.clock,
    approvalSweepIntervalMs: 0,
  });
  const server = await startHttpServer(cp.app);
  const setup = await fetch(`${server.url}/api/auth/setup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
  });
  expect(setup.status).toBe(201);
  const cookie = sessionCookieFrom(setup);
  return { cp, server, cookie, clock };
}

describe("Ticket 03 orchestration smell closure", () => {
  let temp: TempDir;
  let harness: OrchestratorHarness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket03-v7-orchestrator");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("cancelRun delegates pending approval cancellation so the Approval becomes cancelled, broadcasts approval.updated and resolves decision waiters", async () => {
    harness = await createOrchestratorHarness(temp);
    harness.cp.chat.ensureMainThread();
    const runId = "run-stop-approval";
    const now = harness.clock.nowMs();
    harness.cp.db
      .insert(runs)
      .values({
        id: runId,
        threadId: MAIN_THREAD_ID,
        status: "waiting_approval",
        title: "Waiting for approval",
        activitySummary: null,
        statusPhrase: null,
        summary: null,
        triggerMessageId: null,
        routineId: null,
        runKind: "chat",
        error: null,
        inputTokens: 0,
        outputTokens: 0,
        createdAt: now,
        startedAt: now,
        completedAt: null,
      })
      .run();
    const approval = harness.cp.sentinel.approvals.create({
      runId,
      threadId: MAIN_THREAD_ID,
      toolCallId: "call-stop-approval",
      toolName: "gmail_send_email",
      action: {
        kind: "connector",
        target: "gmail",
        method: "send_email",
        params: { to: "owner@example.com" },
      },
      createdAt: now,
      expiresAt: now + 60_000,
    });
    const decisionWait = harness.cp.sentinel.approvals.waitForDecision(approval.id);
    const socket = await connectRealtime(harness.server.url, harness.cookie);
    try {
      const cancelled = harness.cp.chat.cancelRun(runId);
      expect(cancelled.status).toBe("cancelled");
      expect(harness.cp.chat.getRun(runId).status).toBe("cancelled");

      expect(
        harness.cp.sentinel
          .listApprovals({ runId, status: "cancelled" })
          .map((item) => item.id),
      ).toEqual([approval.id]);
      await expect(decisionWait).resolves.toMatchObject({
        id: approval.id,
        status: "cancelled",
      });
      await socket.waitFor(
        (event) =>
          event.type === "approval.updated" &&
          event.approval.id === approval.id &&
          event.approval.status === "cancelled",
      );
    } finally {
      await socket.close();
    }
  });

  it("serves identical assistant status from system overview and assistant settings routes", async () => {
    harness = await createOrchestratorHarness(temp);
    const overview = await fetch(`${harness.server.url}/api/system/overview`, {
      headers: { cookie: harness.cookie },
    });
    expect(overview.status).toBe(200);
    const overviewBody = (await overview.json()) as {
      assistant: { status: string; profile: { name: string } };
    };
    const statusResponse = await fetch(
      `${harness.server.url}/api/assistant/status`,
      { headers: { cookie: harness.cookie } },
    );
    expect(statusResponse.status).toBe(200);
    const statusBody = (await statusResponse.json()) as {
      status: string;
      profile: { name: string };
    };
    expect(overviewBody.assistant.status).toBe(statusBody.status);
    expect(overviewBody.assistant.profile).toEqual(statusBody.profile);
    expect(overviewBody.assistant.profile.name).toBe(statusBody.profile.name);
  });
});

describe("Ticket 03 browser snapshot formatting", () => {
  const nodes: SandboxBrowserA11yNode[] = [
    {
      role: "heading",
      name: "Sign in",
      value: null,
      ref: null,
      states: {},
      children: [
        {
          role: "textbox",
          name: "Email",
          value: "owner@example.com",
          ref: "e1",
          states: {},
          children: [],
        },
      ],
    },
    {
      role: "textbox",
      name: "Password",
      value: "[redacted]",
      ref: "e2",
      states: { required: true },
      children: [],
    },
    {
      role: "button",
      name: "Sign in",
      value: null,
      ref: "e3",
      states: { disabled: false },
      children: [],
    },
  ];

  it("flattens nested accessibility nodes and omits empty states and null values", () => {
    expect(flattenAccessibilityElements(nodes)).toEqual([
      {
        ref: "e1",
        role: "textbox",
        name: "Email",
        value: "owner@example.com",
      },
      {
        ref: "e2",
        role: "textbox",
        name: "Password",
        value: "[redacted]",
        states: { required: true },
      },
      {
        ref: "e3",
        role: "button",
        name: "Sign in",
        states: { disabled: false },
      },
    ]);
  });

  it("formats snapshot JSON with accessibility snapshot and elements when present", () => {
    const withA11y = JSON.parse(
      formatSnapshot({
        runId: "run-1",
        url: "https://example.com/signin",
        title: "Sign in",
        text: "Page text",
        status: 200,
        accessibility: {
          nodes,
          text: '- textbox "Email" [ref=e1]: owner@example.com',
        },
      }),
    ) as Record<string, unknown>;
    expect(withA11y).toMatchObject({
      runId: "run-1",
      url: "https://example.com/signin",
      title: "Sign in",
      text: "Page text",
      status: 200,
      snapshot: '- textbox "Email" [ref=e1]: owner@example.com',
    });
    expect(withA11y.elements).toEqual(flattenAccessibilityElements(nodes));

    const withoutA11y = JSON.parse(
      formatSnapshot({
        runId: "run-2",
        url: "https://example.com",
        title: "Example",
        text: "Only text",
        status: 200,
      }),
    ) as Record<string, unknown>;
    expect(withoutA11y).toMatchObject({
      runId: "run-2",
      text: "Only text",
    });
    expect(withoutA11y).not.toHaveProperty("snapshot");
    expect(withoutA11y).not.toHaveProperty("elements");
  });

  it("describes Sandbox RPC errors, coded errors and plain errors", () => {
    expect(
      describeError(
        new SandboxRpcError("BROWSER_TAKEOVER_LOCKED", "Owner locked the page", 423),
      ),
    ).toBe("BROWSER_TAKEOVER_LOCKED: Owner locked the page");
    const coded = Object.assign(new Error("missing selector"), {
      code: "ELEMENT_NOT_FOUND",
    });
    expect(describeError(coded)).toBe("ELEMENT_NOT_FOUND: missing selector");
    expect(describeError(new Error("plain failure"))).toBe("plain failure");
    expect(describeError("raw failure")).toBe("raw failure");
  });

  it("truncates oversized snapshot text and element lists with explicit markers", () => {
    expect(truncateSnapshotText("short", 10)).toBe("short");
    expect(truncateSnapshotText("0123456789abcdef", 10)).toBe(
      "0123456789\n…[snapshot truncated]",
    );
    expect(truncateSnapshotElements([1, 2, 3], 2)).toEqual([1, 2]);
    expect(truncateSnapshotElements([1, 2], 2)).toEqual([1, 2]);
  });
});

describe("Ticket 03 proxy-headers edge cases", () => {
  it("parses authorities including bracketed IPv6, default ports and invalid inputs", () => {
    expect(parseAuthority("Example.COM:8443")).toEqual({
      host: "example.com",
      port: 8443,
    });
    expect(parseAuthority("example.com")).toEqual({
      host: "example.com",
      port: 443,
    });
    expect(parseAuthority("[2001:DB8::1]:443")).toEqual({
      host: "2001:db8::1",
      port: 443,
    });
    expect(parseAuthority("[::1]")).toEqual({ host: "::1", port: 443 });
    expect(parseAuthority("[::1")).toBeNull();
    expect(parseAuthority("example.com:0")).toBeNull();
    expect(parseAuthority("example.com:70000")).toBeNull();
    expect(parseAuthority("example.com:abc")).toBeNull();
    expect(parseAuthority("  ")).toBeNull();
    expect(parseAuthority(undefined)).toBeNull();
    expect(formatHostForUrl("2001:DB8::1")).toBe("[2001:db8::1]");
    expect(formatHostForUrl("Example.COM")).toBe("example.com");
  });

  it("normalizes outgoing headers by dropping hop-by-hop and connection-listed fields", () => {
    expect(
      normalizeOutgoingHeaders(
        {
          host: "internal.example",
          "content-length": "999",
          connection: "keep-alive, x-custom-hop",
          "x-custom-hop": "drop-me",
          "transfer-encoding": "chunked",
          "proxy-authorization": "Basic secret",
          "x-keep": "yes",
        },
        "GET",
        0,
        new URL("https://api.example.com/v1"),
      ),
    ).toEqual({
      host: "api.example.com",
      "content-length": "0",
      "x-keep": "yes",
    });

    expect(
      normalizeOutgoingHeaders(
        {},
        "POST",
        0,
        new URL("http://example.com:8080/submit"),
      ),
    ).toEqual({ host: "example.com:8080", "content-length": "0" });

    expect(
      normalizeOutgoingHeaders(
        { "content-length": "12", "x-keep": "ok" },
        "PUT",
        5,
        new URL("https://example.com/api"),
      ),
    ).toEqual({
      host: "example.com",
      "x-keep": "ok",
      "content-length": "5",
    });
  });

  it("filters response headers and redacts sensitive or stand-in material in audit params", () => {
    expect(
      filterResponseHeaders({
        "Content-Type": "application/json",
        connection: "close, x-hop",
        "x-hop": "drop-me",
        "Transfer-Encoding": "chunked",
        "Content-Encoding": "gzip",
        "Set-Cookie": ["a=1", "b=2"],
      }),
    ).toEqual({
      "content-type": "application/json",
      "content-encoding": "gzip",
      "set-cookie": ["a=1", "b=2"],
    });

    const token = `muse_st_${"a".repeat(24)}`;
    const sanitized = sanitizeHeadersForAudit(
      {
        authorization: "Bearer secret",
        cookie: "session=abc",
        "x-custom": `token ${token} ok`,
        "proxy-authorization": `Basic ${token}`,
        "x-long": "x".repeat(600),
      },
      [token],
    );
    expect(sanitized.authorization).toBe("[redacted]");
    expect(sanitized.cookie).toBe("[redacted]");
    expect(sanitized["x-custom"]).toBe("token [stand-in-token] ok");
    expect(sanitized["proxy-authorization"]).toBe("Basic [stand-in-token]");
    expect(sanitized["x-long"]).toBe(`${"x".repeat(512)}…`);

    expect(
      buildAuditParams(
        {
          url: "https://api.example.com/v1",
          method: "POST",
          headers: { authorization: "Bearer secret" },
          body: "b".repeat(600),
          passthrough: true,
        },
        [],
      ),
    ).toEqual({
      url: "https://api.example.com/v1",
      method: "POST",
      client: "unknown",
      headers: { authorization: "[redacted]" },
      body: `${"b".repeat(512)}…`,
      passthrough: true,
    });
  });

  it("detects browser requests and strips internal control headers without mutating input", () => {
    expect(RUN_ID_HEADER).toBe("x-muse-run-id");
    expect(
      isBrowserRequest({
        "user-agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120 Safari/537.36",
      }),
    ).toBe(true);
    expect(isBrowserRequest({ "user-agent": "curl/8.0" })).toBe(false);
    expect(
      isBrowserRequest({ "user-agent": "curl/8.0", "sec-fetch-mode": "navigate" }),
    ).toBe(true);
    expect(detectClient({ "user-agent": "curl/8.0" })).toBe("script");
    expect(
      detectClient({ "user-agent": "Mozilla/5.0 Firefox/125" }),
    ).toBe("browser");

    const raw = {
      "x-muse-run-id": "spoofed",
      "proxy-authorization": "Basic abc",
      "x-keep": "yes",
    };
    expect(stripControlHeaders(raw)).toEqual({ "x-keep": "yes" });
    expect(raw["x-muse-run-id"]).toBe("spoofed");

    expect(
      toHeaderMapIncoming({ "X-Test": ["a", "b"], Y: undefined, Z: "c" }),
    ).toEqual({ "x-test": "a, b", z: "c" });
    expect(toHeaderMapRecord({ A: "x", B: 42, C: "y" })).toEqual({
      a: "x",
      c: "y",
    });
  });

  it("reads request bodies within the limit and rejects oversized payloads", async () => {
    const okReq = Readable.from([
      Buffer.from("hello "),
      Buffer.from("world"),
    ]) as unknown as IncomingMessage;
    await expect(readRequestBody(okReq, 64)).resolves.toEqual(
      Buffer.from("hello world"),
    );

    const bigReq = Readable.from([
      Buffer.alloc(8),
      Buffer.alloc(8),
    ]) as unknown as IncomingMessage;
    const failure = await readRequestBody(bigReq, 10).catch((error) => error);
    expect(failure).toBeInstanceOf(BodyTooLargeError);
    expect(isPayloadTooLarge(failure)).toBe(true);
    expect((failure as BodyTooLargeError).message).toContain(
      "Sentinel limit of 10 bytes",
    );
  });
});

describe("Ticket 03 proxy-standin edge cases", () => {
  const unknownToken = `muse_st_${"z".repeat(24)}`;
  const token = `muse_st_${"a".repeat(24)}`;
  const wildcardToken = `muse_st_${"b".repeat(24)}`;
  const record: StandInTokenRecord = {
    id: "st-1",
    label: "GitHub API",
    tokenPrefix: token.slice(0, 16),
    allowedHosts: ["api.github.com"],
    allowedMethods: ["GET", "POST"],
    vaultScope: "connector_github",
    vaultName: "token",
    createdAt: "2026-01-01T00:00:00.000Z",
  };
  const wildcardRecord: StandInTokenRecord = {
    ...record,
    id: "st-2",
    label: "Wildcard API",
    tokenPrefix: wildcardToken.slice(0, 16),
    allowedHosts: ["*.example.com"],
    allowedMethods: null,
    vaultScope: "connector_wildcard",
    vaultName: "token",
  };
  const registry = {
    findByToken(candidate: string) {
      if (candidate === token) return record;
      if (candidate === wildcardToken) return wildcardRecord;
      return null;
    },
  };

  it("extracts deduplicated stand-in tokens across headers and replaces overlapping tokens longest-first", () => {
    const shortToken = `muse_st_${"a".repeat(16)}`;
    const longToken = `${shortToken}BBBB`;
    expect(
      extractStandInTokens({
        authorization: `Bearer ${token}`,
        "x-extra": `${token} other ${wildcardToken} ${token}`,
        "x-short": `short not-a-token`,
      }),
    ).toEqual([token, wildcardToken]);
    expect(extractStandInTokens({}).length).toBe(0);

    expect(
      replaceStandInTokens(
        { authorization: `A ${shortToken} B ${longToken}` },
        new Map([
          [shortToken, "SHORT"],
          [longToken, "LONG"],
        ]),
      ),
    ).toEqual({ authorization: "A SHORT B LONG" });
    const original = { authorization: `Bearer ${token}` };
    const copy = replaceStandInTokens(original, new Map());
    expect(copy).toEqual(original);
    expect(copy).not.toBe(original);
  });

  it("validates unknown tokens, cross-domain leaks, unbound methods and wildcard hosts", () => {
    const allowed = validateStandInTokens([token], "api.github.com", "get", registry);
    expect(allowed.ok).toBe(true);
    if (allowed.ok) {
      expect(allowed.bindings).toEqual([{ token, record }]);
    }

    const unknown = validateStandInTokens(
      [unknownToken],
      "api.github.com",
      "GET",
      registry,
    );
    expect(unknown).toMatchObject({
      ok: false,
      reasonCode: "security_standin_token_unknown",
      details: {
        severity: "high",
        event: "standin_token_binding_violation",
        reason: "unknown_token",
        host: "api.github.com",
        method: "GET",
        tokenPrefix: unknownToken.slice(0, 16),
      },
    });

    const crossDomain = validateStandInTokens(
      [token],
      "evil.example.com",
      "GET",
      registry,
    );
    expect(crossDomain).toMatchObject({
      ok: false,
      reasonCode: "security_standin_token_cross_domain",
      details: {
        severity: "high",
        reason: "cross_domain_leak_attempt",
        host: "evil.example.com",
        tokenLabel: "GitHub API",
        boundHosts: ["api.github.com"],
      },
    });

    const unboundMethod = validateStandInTokens(
      [token],
      "api.github.com",
      "DELETE",
      registry,
    );
    expect(unboundMethod).toMatchObject({
      ok: false,
      reasonCode: "security_standin_token_unbound_method",
      details: {
        severity: "high",
        reason: "unbound_method",
        method: "DELETE",
        boundMethods: ["GET", "POST"],
      },
    });

    expect(
      validateStandInTokens(
        [wildcardToken],
        "sub.example.com",
        "PATCH",
        registry,
      ).ok,
    ).toBe(true);
    expect(
      validateStandInTokens(
        [wildcardToken],
        "example.com",
        "GET",
        registry,
      ),
    ).toMatchObject({ ok: false, reasonCode: "security_standin_token_cross_domain" });
  });

  it("substitutes valid tokens with Vault secrets and fails closed when a secret is unavailable", () => {
    const headers = {
      authorization: `Bearer ${token}`,
      "x-keep": "yes",
    };
    const success = substituteStandInTokens(
      headers,
      "api.github.com",
      "GET",
      {
        tokens: registry,
        getSecret: (scope, name) =>
          scope === "connector_github" && name === "token" ? "real-secret" : null,
      },
    );
    expect(success).toEqual({
      ok: true,
      headers: { authorization: "Bearer real-secret", "x-keep": "yes" },
      tokens: [token],
    });

    const missingSecret = substituteStandInTokens(
      headers,
      "api.github.com",
      "GET",
      { tokens: registry, getSecret: () => null },
    );
    expect(missingSecret).toMatchObject({
      ok: false,
      status: 500,
      code: "STANDIN_SECRET_UNAVAILABLE",
      tokens: [token],
      decision: {
        effect: "deny",
        source: "security",
        policyName: "Stand-in Token binding",
        reasonCode: "security_standin_secret_unavailable",
        reasonParams: {
          vaultScope: "connector_github",
          vaultName: "token",
          tokenLabel: "GitHub API",
        },
      },
      security: {
        severity: "high",
        event: "standin_secret_unavailable",
        host: "api.github.com",
        method: "GET",
      },
    });

    const bindingViolation = substituteStandInTokens(
      {
        authorization: `Bearer ${unknownToken}`,
      },
      "api.github.com",
      "GET",
      { tokens: registry, getSecret: () => "should-not-be-read" },
    );
    expect(bindingViolation).toMatchObject({
      ok: false,
      status: 403,
      code: "STANDIN_TOKEN_BINDING_VIOLATION",
      tokens: [unknownToken],
      decision: {
        effect: "deny",
        source: "security",
        reasonCode: "security_standin_token_unknown",
      },
      params: {
        url: "api.github.com",
        method: "GET",
      },
    });

    const noTokens = substituteStandInTokens(
      { "x-keep": "yes" },
      "api.github.com",
      "GET",
      { tokens: registry, getSecret: () => null },
    );
    expect(noTokens).toEqual({
      ok: true,
      headers: { "x-keep": "yes" },
      tokens: [],
    });
  });
});

describe("Ticket 03 AntiNoiseGate", () => {
  const quietWindow: AntiNoiseSettings = {
    quietHoursEnabled: true,
    quietStart: "23:00",
    quietEnd: "08:00",
    dedupWindowMinutes: 5,
  };
  const noQuietHours: AntiNoiseSettings = {
    ...quietWindow,
    quietHoursEnabled: false,
  };
  let handle: ReturnType<typeof openDatabase>;
  let now: number;
  let timezone: string;

  const createGate = () =>
    new AntiNoiseGate({
      db: handle.db,
      clock: () => new Date(now),
      getOwnerTimezone: () => timezone,
    });

  beforeEach(() => {
    handle = openDatabase({ dbPath: ":memory:" });
    now = Date.parse("2026-03-15T16:00:00.000Z"); // 00:00 Asia/Shanghai
    timezone = "Asia/Shanghai";
  });

  afterEach(() => {
    handle.close();
  });

  it("evaluates quiet hours wrapping midnight across Owner timezones and lets urgent events bypass", () => {
    const gate = createGate();
    expect(
      isWithinQuietHours(
        new Date("2026-03-15T16:00:00.000Z"),
        "Asia/Shanghai",
        "23:00",
        "08:00",
      ),
    ).toBe(true);
    expect(
      isWithinQuietHours(
        new Date("2026-03-16T00:00:00.000Z"),
        "Asia/Shanghai",
        "23:00",
        "08:00",
      ),
    ).toBe(false);

    expect(
      gate.shouldSuppressDispatch(
        { event: "run_completed", title: "Run completed", body: "Night summary" },
        quietWindow,
      ),
    ).toBe("quiet_hours");
    expect(
      gate.shouldSuppressDispatch(
        {
          event: "approval_created",
          title: "Approval needed",
          body: "Urgent approval",
          approvalId: "approval-night",
          runId: "run-night",
        },
        quietWindow,
      ),
    ).toBeNull();

    // 08:00 Asia/Shanghai ends the 23:00-08:00 wrap-around window.
    now = Date.parse("2026-03-16T00:00:00.000Z");
    expect(
      gate.shouldSuppressDispatch(
        { event: "run_completed", title: "Run completed", body: "Day summary" },
        quietWindow,
      ),
    ).toBeNull();

    // Same UTC instant can be quiet in another Owner timezone.
    timezone = "America/New_York";
    now = Date.parse("2026-01-15T06:30:00.000Z"); // 01:30 EST
    expect(
      gate.shouldSuppressDispatch(
        { event: "routine_paused", title: "Routine paused", body: "Paused" },
        { ...quietWindow, quietStart: "01:00", quietEnd: "02:00" },
      ),
    ).toBe("quiet_hours");
  });

  it("suppresses empty and [NO_ACTION] background summaries only for routine and heartbeat Runs", () => {
    const gate = createGate();
    expect(isNoActionSummary("[NO_ACTION]")).toBe(true);
    expect(isNoActionSummary("No actionable findings.")).toBe(true);
    expect(isNoActionSummary("无需处理。")).toBe(true);
    expect(isNoActionSummary("Found two bills due tomorrow.")).toBe(false);

    expect(
      gate.shouldSuppressBackgroundSummary({
        summary: "[NO_ACTION]",
        routineId: "routine-1",
        runKind: "routine",
      }),
    ).toBe(true);
    expect(
      gate.shouldSuppressBackgroundSummary({
        summary: "   ",
        runKind: "heartbeat",
      }),
    ).toBe(true);
    expect(
      gate.shouldSuppressBackgroundSummary({
        summary: "Found two bills due tomorrow.",
        routineId: "routine-1",
        runKind: "routine",
      }),
    ).toBe(false);
    expect(
      gate.shouldSuppressBackgroundSummary({
        summary: "[NO_ACTION]",
        runKind: "chat",
      }),
    ).toBe(false);
  });

  it("deduplicates repeated dispatches within the cooldown window and allows them after it expires", () => {
    const gate = createGate();
    const dispatch = {
      event: "run_completed" as const,
      title: "Run completed",
      body: "Substantive progress update",
      threadId: "main",
    };

    expect(gate.shouldSuppressDispatch(dispatch, noQuietHours)).toBeNull();
    expect(gate.shouldSuppressDispatch(dispatch, noQuietHours)).toBe("duplicate");

    now += 5 * 60_000 - 1;
    expect(gate.shouldSuppressDispatch(dispatch, noQuietHours)).toBe("duplicate");
    now += 1;
    expect(gate.shouldSuppressDispatch(dispatch, noQuietHours)).toBeNull();

    expect(
      gate.shouldSuppressDispatch(dispatch, {
        ...noQuietHours,
        dedupWindowMinutes: 0,
      }),
    ).toBeNull();

    const urgent = {
      event: "approval_created" as const,
      title: "Approval needed",
      body: "Approve the action",
    };
    expect(
      gate.shouldSuppressDispatch(
        { ...urgent, approvalId: "approval-1", runId: "run-1" },
        noQuietHours,
      ),
    ).toBeNull();
    expect(
      gate.shouldSuppressDispatch(
        { ...urgent, approvalId: "approval-2", runId: "run-2" },
        noQuietHours,
      ),
    ).toBeNull();
    expect(
      gate.shouldSuppressDispatch(
        { ...urgent, approvalId: "approval-1", runId: "run-1" },
        noQuietHours,
      ),
    ).toBe("duplicate");
  });
});
