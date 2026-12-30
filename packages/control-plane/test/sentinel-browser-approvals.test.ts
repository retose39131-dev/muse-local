import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_APPROVAL_TIMEOUT_MS,
  SENTINEL_PROXY_TOOL_NAME,
  type ApprovalDenyAllResponse,
  type RealtimeServerEvent,
} from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import { runs, threads } from "../src/db/schema.js";
import {
  evaluatePolicy,
  isBrowserBackgroundTelemetry,
  normalizeAction,
  type PolicyDecision,
  type SentinelAction,
} from "../src/sentinel/policy.js";
import { ProxyApprovalGate } from "../src/sentinel/proxy-approval.js";
import {
  buildAuditParams,
  isSensitiveHeaderName,
  sanitizeHeadersForAudit,
} from "../src/sentinel/proxy-audit-sanitize.js";
import type { SentinelService } from "../src/sentinel/service.js";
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
import {
  deferred,
  ScriptedLlmGateway,
  streamText,
} from "./scripted-gateway.js";

function browserCorsPost(
  target: string,
  path: string,
  overrides: {
    site?: string;
    mode?: string;
    dest?: string;
    method?: string;
    client?: "browser" | "script" | "unknown";
  } = {},
): SentinelAction {
  const method = overrides.method ?? "POST";
  const client = overrides.client ?? "browser";
  return {
    kind: "http",
    target,
    method,
    path,
    client,
    params: {
      url: `https://${target}${path}`,
      method,
      client,
      headers: {
        "sec-fetch-mode": overrides.mode ?? "cors",
        "sec-fetch-dest": overrides.dest ?? "empty",
        "sec-fetch-site": overrides.site ?? "same-site",
      },
    },
  };
}

describe("Slice 1: Browser background CORS telemetry and anti-bot filtering", () => {
  it("allows Chromium content-autofill.googleapis.com background POSTs while blocking navigations and cross-site", () => {
    const autofill = normalizeAction({
      kind: "http",
      target: "content-autofill.googleapis.com",
      method: "POST",
      path: "/v1/pages/ChVDaHJvbWU",
      client: "browser",
      params: {
        headers: {
          "sec-fetch-site": "none",
          "sec-fetch-mode": "no-cors",
          "sec-fetch-dest": "empty",
        },
      },
    });
    expect(isBrowserBackgroundTelemetry(autofill)).toBe(true);
    expect(evaluatePolicy(autofill, [])).toMatchObject({
      effect: "allow",
      source: "default",
      reasonCode: "browser_telemetry_allowed",
    });

    // Without sec-fetch headers (e.g. plain Chromium service request) still allowed
    expect(
      isBrowserBackgroundTelemetry(
        normalizeAction({
          kind: "http",
          target: "content-autofill.googleapis.com",
          method: "POST",
          path: "/v1/pages/query",
          client: "browser",
          params: {},
        }),
      ),
    ).toBe(true);

    // Navigate / document or cross-site is never background telemetry
    expect(
      isBrowserBackgroundTelemetry(
        normalizeAction(
          browserCorsPost("content-autofill.googleapis.com", "/v1/pages/query", {
            mode: "navigate",
            dest: "document",
            site: "same-origin",
          }),
        ),
      ),
    ).toBe(false);
    expect(
      isBrowserBackgroundTelemetry(
        normalizeAction(
          browserCorsPost("content-autofill.googleapis.com", "/v1/pages/query", {
            mode: "cors",
            dest: "empty",
            site: "cross-site",
          }),
        ),
      ),
    ).toBe(false);
  });

  it("allows same-site and same-origin background CORS telemetry/anti-bot POSTs including Bilibili", () => {
    const allowedActions: SentinelAction[] = [
      browserCorsPost("data.bilibili.com", "/v2/log/web", { site: "same-site" }),
      browserCorsPost(
        "api.bilibili.com",
        "/x/internal/gaia-gateway/ExClimbWuzhi",
        { site: "same-site" },
      ),
      browserCorsPost("metrics.example.com", "/ingest", { site: "same-origin" }),
      browserCorsPost("sentry.example.org", "/api/42/envelope/", {
        site: "same-site",
      }),
      browserCorsPost("www.example.com", "/api/v2/heartbeat", {
        site: "same-origin",
      }),
      browserCorsPost("api.bilibili.com", "/x/web-interface/wbi/nav/stat", {
        site: "same-site",
      }),
    ];

    for (const action of allowedActions) {
      const decision = evaluatePolicy(action, []);
      expect(decision, `${action.target}${action.path}`).toMatchObject({
        effect: "allow",
        source: "default",
        reasonCode: "browser_telemetry_allowed",
      });
    }
  });

  it("continues to require approval for sensitive/mutation paths, non-telemetry APIs, navigate, cross-site, DELETE, script, presets, explicit policies, and tainted runs", () => {
    const mustAskActions: Array<[string, SentinelAction]> = [
      [
        "Bilibili reply mutation",
        browserCorsPost("api.bilibili.com", "/x/v2/reply/add", {
          site: "same-site",
        }),
      ],
      [
        "orders same-site",
        browserCorsPost("api.example.com", "/orders", { site: "same-site" }),
      ],
      [
        "orders cross-site",
        browserCorsPost("api.example.com", "/orders", { site: "cross-site" }),
      ],
      [
        "form POST navigate/document",
        browserCorsPost("data.bilibili.com", "/v2/log/web", {
          mode: "navigate",
          dest: "document",
          site: "same-origin",
        }),
      ],
      [
        "form POST /submit navigate/document",
        browserCorsPost("www.example.com", "/submit", {
          mode: "navigate",
          dest: "document",
          site: "same-origin",
        }),
      ],
      [
        "telemetry subdomain with sensitive login path",
        browserCorsPost("data.example.com", "/v1/login", { site: "same-site" }),
      ],
      [
        "telemetry path combined with sensitive delete segment",
        browserCorsPost("api.example.com", "/v2/log/delete", {
          site: "same-origin",
        }),
      ],
      [
        "telemetry path combined with auth segment",
        browserCorsPost("api.example.com", "/auth/heartbeat", {
          site: "same-origin",
        }),
      ],
      [
        "cross-site CORS telemetry",
        browserCorsPost("data.bilibili.com", "/v2/log/web", {
          site: "cross-site",
        }),
      ],
      [
        "non-POST HTTP write on telemetry subdomain (DELETE)",
        browserCorsPost("data.bilibili.com", "/v2/log/web", {
          method: "DELETE",
          site: "same-site",
        }),
      ],
      [
        "non-POST HTTP write on telemetry subdomain (PUT)",
        browserCorsPost("data.bilibili.com", "/v2/log/web", {
          method: "PUT",
          site: "same-site",
        }),
      ],
      [
        "script client spoofing CORS headers",
        browserCorsPost("data.bilibili.com", "/v2/log/web", {
          client: "script",
          site: "same-site",
        }),
      ],
      [
        "two-label apex domain starting with data.",
        browserCorsPost("data.com", "/api/items", { site: "same-origin" }),
      ],
      [
        "generic data subdomain GraphQL mutation",
        browserCorsPost("data.example.com", "/graphql", { site: "same-site" }),
      ],
      [
        "camelCase mutation on data subdomain",
        browserCorsPost("data.example.com", "/api/deleteItem", { site: "same-site" }),
      ],
      [
        "generic business /api/events POST",
        browserCorsPost("api.example.com", "/api/events", { site: "same-origin" }),
      ],
      [
        "generic business /api/reports POST",
        browserCorsPost("api.example.com", "/api/reports", { site: "same-origin" }),
      ],
      [
        "no-cors sendBeacon to sensitive /api/transfer path",
        browserCorsPost("bank.example.com", "/api/transfer", {
          mode: "no-cors",
          site: "same-origin",
        }),
      ],
      [
        "no-cors POST to sensitive /api/checkout path",
        browserCorsPost("shop.example.com", "/api/checkout", {
          mode: "no-cors",
          site: "same-origin",
        }),
      ],
    ];

    for (const [label, action] of mustAskActions) {
      expect(evaluatePolicy(action, []).effect, label).toBe("ask");
    }

    const bilibiliLog = browserCorsPost("data.bilibili.com", "/v2/log/web", {
      site: "same-site",
    });

    // Never overrides networkPreset: "always"
    expect(
      evaluatePolicy(bilibiliLog, [], { networkPreset: "always" }),
    ).toMatchObject({
      effect: "ask",
      reasonCode: "network_preset_always_ask",
    });

    // Never overrides tainted-Run downgrade
    expect(
      evaluatePolicy(bilibiliLog, [], {
        runTainted: true,
        runTaintSources: ["private_memory"],
      }),
    ).toMatchObject({
      effect: "ask",
      reasonCode: "tainted_egress_requires_approval",
    });

    // Never overrides explicit ask or deny policy
    const basePolicy = {
      id: "pol-bili",
      name: "Bilibili log gate",
      target: null,
      connector: null,
      action: null,
      host: "data.bilibili.com",
      method: "POST",
      path: null,
      description: null,
      enabled: true,
      priority: 1,
      createdAt: "2026-12-30T00:00:00.000Z",
      updatedAt: "2026-12-30T00:00:00.000Z",
    };
    expect(
      evaluatePolicy(bilibiliLog, [{ ...basePolicy, effect: "ask" }]),
    ).toMatchObject({ effect: "ask", source: "rule" });
    expect(
      evaluatePolicy(bilibiliLog, [{ ...basePolicy, effect: "deny" }]),
    ).toMatchObject({ effect: "deny", source: "rule" });
  });
});

function createAskDecision(): PolicyDecision {
  return {
    effect: "ask",
    source: "default",
    policyId: null,
    policyName: null,
    reason: "Non-whitelisted outbound HTTP write requests require approval",
    reasonCode: "http_write_requires_approval",
  };
}

describe("Slice 2: In-flight HTTP proxy approval coalescing and orphan TTL cap", () => {
  let temp: TempDir;
  let cp: ControlPlane;
  let sentinel: SentinelService;
  let events: RealtimeServerEvent[];
  let now: number;

  beforeEach(async () => {
    temp = await createTempDir("slice2-coalesce");
    now = Date.parse("2026-12-30T10:00:00.000Z");
    cp = createControlPlane({
      dataDir: temp.dir,
      dbPath: path.join(temp.dir, "muse.sqlite3"),
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
      clock: () => new Date(now),
      approvalSweepIntervalMs: 0,
      routineSweepIntervalMs: 0,
      heartbeatSweepIntervalMs: 0,
    });
    sentinel = cp.sentinel;
    events = [];
    vi.spyOn(cp.realtime, "broadcast").mockImplementation((event) => {
      events.push(event);
    });
    cp.db
      .insert(runs)
      .values({
        id: "run-coalesce-1",
        threadId: "main",
        status: "running",
        title: "Coalesce Run",
        createdAt: now,
        startedAt: now,
      })
      .run();
  });

  afterEach(async () => {
    cp.close();
    await temp.cleanup();
  });

  it("coalesces 5 concurrent requests to the same endpoint into 1 pending approval and resolves all 5 together", async () => {
    let auditCount = 0;
    const gate = new ProxyApprovalGate({
      sentinel,
      realtime: cp.realtime,
      clock: () => new Date(now),
      approvalTimeoutMs: DEFAULT_APPROVAL_TIMEOUT_MS,
      appendAudit: () => {
        auditCount += 1;
      },
    });

    const controllers = Array.from({ length: 5 }, () => new AbortController());
    const promises = controllers.map((ac, index) => {
      const action: SentinelAction = {
        kind: "http",
        target: index % 2 === 0 ? "API.EXAMPLE.COM" : "api.example.com",
        method: index % 2 === 0 ? "post" : "POST",
        path: "/v1/items",
        params: {
          url: "https://api.example.com/v1/items",
          method: "POST",
          client: "browser",
        },
        client: "browser",
      };
      return gate.createAndWaitForApproval({
        action,
        auditAction: action,
        decision: createAskDecision(),
        signal: ac.signal,
        runId: "run-coalesce-1",
      });
    });

    const pending = sentinel.approvals.list({ status: "pending" });
    expect(pending).toHaveLength(1);
    // Every coalesced request must still emit an immutable Sentinel audit entry.
    expect(auditCount).toBe(5);
    expect(events.filter((e) => e.type === "approval.created")).toHaveLength(1);

    const approvalId = pending[0]!.id;
    const decided = sentinel.approvals.decide(approvalId, {
      status: "approved",
      decidedAt: now + 1_000,
    });

    const results = await Promise.all(promises);
    expect(results).toHaveLength(5);
    for (const result of results) {
      expect(result?.id).toBe(approvalId);
      expect(result?.status).toBe("approved");
    }

    // After Owner decided "once", a subsequent request creates a brand-new approval
    const nextAbort = new AbortController();
    const nextAction: SentinelAction = {
      kind: "http",
      target: "api.example.com",
      method: "POST",
      path: "/v1/items",
      params: { url: "https://api.example.com/v1/items", method: "POST" },
      client: "browser",
    };
    const nextPromise = gate.createAndWaitForApproval({
      action: nextAction,
      auditAction: nextAction,
      decision: createAskDecision(),
      signal: nextAbort.signal,
      runId: "run-coalesce-1",
    });
    const nextPending = sentinel.approvals.list({ status: "pending" });
    expect(nextPending).toHaveLength(1);
    expect(nextPending[0]!.id).not.toBe(decided.id);
    nextAbort.abort();
    await nextPromise;
  });

  it("keeps shared approval pending when one waiter aborts, and cancels only when all waiters abort", async () => {
    const gate = new ProxyApprovalGate({
      sentinel,
      realtime: cp.realtime,
      clock: () => new Date(now),
      approvalTimeoutMs: DEFAULT_APPROVAL_TIMEOUT_MS,
      appendAudit: () => undefined,
    });
    const action: SentinelAction = {
      kind: "http",
      target: "api.example.com",
      method: "POST",
      path: "/v1/sync",
      params: { url: "https://api.example.com/v1/sync", method: "POST" },
      client: "browser",
    };

    const ac1 = new AbortController();
    const ac2 = new AbortController();
    const ac3 = new AbortController();

    const p1 = gate.createAndWaitForApproval({
      action,
      auditAction: action,
      decision: createAskDecision(),
      signal: ac1.signal,
      runId: "run-coalesce-1",
    });
    const p2 = gate.createAndWaitForApproval({
      action,
      auditAction: action,
      decision: createAskDecision(),
      signal: ac2.signal,
      runId: "run-coalesce-1",
    });
    const p3 = gate.createAndWaitForApproval({
      action,
      auditAction: action,
      decision: createAskDecision(),
      signal: ac3.signal,
      runId: "run-coalesce-1",
    });

    const pending = sentinel.approvals.list({ status: "pending" });
    expect(pending).toHaveLength(1);
    const sharedId = pending[0]!.id;

    // Waiter 1 aborts -> resolves null, approval remains pending for waiters 2 & 3
    ac1.abort();
    await expect(p1).resolves.toBeNull();
    expect(sentinel.approvals.get(sharedId)?.status).toBe("pending");

    // Waiter 2 aborts -> still 1 active waiter (ac3)
    ac2.abort();
    await expect(p2).resolves.toBeNull();
    expect(sentinel.approvals.get(sharedId)?.status).toBe("pending");

    // Waiter 3 aborts -> all waiters gone -> shared approval is cancelled and broadcast
    ac3.abort();
    await expect(p3).resolves.toBeNull();
    expect(sentinel.approvals.get(sharedId)?.status).toBe("cancelled");
    expect(
      events.some(
        (event) =>
          event.type === "approval.updated" &&
          event.approval.id === sharedId &&
          event.approval.status === "cancelled",
      ),
    ).toBe(true);

    // Partial abort followed by Owner approval resolves remaining waiters
    const bc1 = new AbortController();
    const bc2 = new AbortController();
    const q1 = gate.createAndWaitForApproval({
      action,
      auditAction: action,
      decision: createAskDecision(),
      signal: bc1.signal,
      runId: "run-coalesce-1",
    });
    const q2 = gate.createAndWaitForApproval({
      action,
      auditAction: action,
      decision: createAskDecision(),
      signal: bc2.signal,
      runId: "run-coalesce-1",
    });
    const secondId = sentinel.approvals.list({ status: "pending" })[0]!.id;
    bc1.abort();
    await expect(q1).resolves.toBeNull();
    sentinel.approvals.decide(secondId, {
      status: "approved",
      decidedAt: now + 2_000,
    });
    await expect(q2).resolves.toMatchObject({
      id: secondId,
      status: "approved",
    });
  });

  it("caps orphan (runId === null) approval TTL to 2 minutes while preserving full TTL for Run-bound approvals", async () => {
    const gate = new ProxyApprovalGate({
      sentinel,
      realtime: cp.realtime,
      clock: () => new Date(now),
      approvalTimeoutMs: DEFAULT_APPROVAL_TIMEOUT_MS,
      appendAudit: () => undefined,
    });

    const orphanAction: SentinelAction = {
      kind: "http",
      target: "orphan.example.com",
      method: "POST",
      path: "/ping-write",
      params: { url: "https://orphan.example.com/ping-write", method: "POST" },
      client: "browser",
    };
    const orphanAc = new AbortController();
    const orphanPromise = gate.createAndWaitForApproval({
      action: orphanAction,
      auditAction: orphanAction,
      decision: createAskDecision(),
      signal: orphanAc.signal,
      runId: null,
    });

    const runAction: SentinelAction = {
      kind: "http",
      target: "bound.example.com",
      method: "POST",
      path: "/submit",
      params: { url: "https://bound.example.com/submit", method: "POST" },
      client: "browser",
    };
    const runAc = new AbortController();
    const runPromise = gate.createAndWaitForApproval({
      action: runAction,
      auditAction: runAction,
      decision: createAskDecision(),
      signal: runAc.signal,
      runId: "run-coalesce-1",
    });

    const pending = sentinel.approvals.list({ status: "pending" });
    expect(pending).toHaveLength(2);
    const orphanApproval = pending.find((a) => a.runId === null)!;
    const runApproval = pending.find((a) => a.runId === "run-coalesce-1")!;

    expect(Date.parse(orphanApproval.expiresAt) - now).toBe(2 * 60 * 1000);
    expect(Date.parse(runApproval.expiresAt) - now).toBe(
      DEFAULT_APPROVAL_TIMEOUT_MS,
    );

    // Shorter configured approvalTimeoutMs is preserved for orphan approvals too
    const shortGate = new ProxyApprovalGate({
      sentinel,
      realtime: cp.realtime,
      clock: () => new Date(now),
      approvalTimeoutMs: 30_000,
      appendAudit: () => undefined,
    });
    const shortAc = new AbortController();
    const shortPromise = shortGate.createAndWaitForApproval({
      action: { ...orphanAction, path: "/short-ttl" },
      auditAction: { ...orphanAction, path: "/short-ttl" },
      decision: createAskDecision(),
      signal: shortAc.signal,
      runId: null,
    });
    const shortApproval = sentinel.approvals
      .list({ status: "pending" })
      .find((a) => a.path === "/short-ttl")!;
    expect(Date.parse(shortApproval.expiresAt) - now).toBe(30_000);

    orphanAc.abort();
    runAc.abort();
    shortAc.abort();
    await Promise.all([orphanPromise, runPromise, shortPromise]);
  });
});

describe("Slice 3: Scope cascade auto-resolution", () => {
  let temp: TempDir;
  let cp: ControlPlane;
  let events: RealtimeServerEvent[];
  let now: number;

  beforeEach(async () => {
    temp = await createTempDir("slice3-cascade");
    now = Date.parse("2026-12-30T11:00:00.000Z");
    cp = createControlPlane({
      dataDir: temp.dir,
      dbPath: path.join(temp.dir, "muse.sqlite3"),
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
      clock: () => new Date(now),
      approvalSweepIntervalMs: 0,
      routineSweepIntervalMs: 0,
      heartbeatSweepIntervalMs: 0,
    });
    events = [];
    vi.spyOn(cp.realtime, "broadcast").mockImplementation((event) => {
      events.push(event);
    });
    for (const runId of ["run-a", "run-b", "run-tainted"]) {
      cp.db
        .insert(runs)
        .values({
          id: runId,
          threadId: "main",
          status: "running",
          title: runId,
          createdAt: now,
          startedAt: now,
        })
        .run();
    }
  });

  afterEach(async () => {
    cp.close();
    await temp.cleanup();
  });

  function createPendingProxyApproval(
    target: string,
    method: string,
    reqPath: string,
    runId: string | null = "run-a",
  ) {
    return cp.sentinel.approvals.create({
      runId,
      threadId: runId ? "main" : null,
      toolCallId: null,
      toolName: SENTINEL_PROXY_TOOL_NAME,
      action: {
        kind: "http",
        target,
        method,
        path: reqPath,
        params: {
          url: `https://${target}${reqPath}`,
          method,
          client: "browser",
        },
        client: "browser",
      },
      createdAt: now,
      expiresAt: now + 60_000,
    });
  }

  it("auto-approves matching site siblings and broadcasts approval.updated while sparing unrelated hosts and once-scoped approvals", async () => {
    const first = createPendingProxyApproval("api.example.com", "POST", "/a");
    const sameSite = createPendingProxyApproval("api.example.com", "POST", "/b");
    const otherSite = createPendingProxyApproval("other.example.com", "POST", "/c");

    // Watching sibling waitForDecision unblocks on cascade
    const siblingWait = cp.sentinel.approvals.waitForDecision(sameSite.id);

    // scope: "once" on otherSite must NOT cascade
    const anotherOnOther = createPendingProxyApproval(
      "other.example.com",
      "POST",
      "/c",
    );
    cp.chat.decideApproval(otherSite.id, { action: "approve", scope: "once" });
    expect(cp.sentinel.approvals.get(anotherOnOther.id)?.status).toBe("pending");

    // Unrelated pre-existing allow policy must NEVER cause cross-rule cascade when approving another site
    const unrelatedSite = createPendingProxyApproval("preallowed.example.com", "POST", "/x");
    cp.sentinel.policies.create({
      name: "Pre-existing allow rule for preallowed.example.com",
      effect: "allow",
      host: "preallowed.example.com",
      method: "POST",
      enabled: true,
    });

    events.length = 0;
    const decided = cp.chat.decideApproval(first.id, {
      action: "approve",
      scope: "site",
    });
    expect(decided.status).toBe("approved");
    expect(decided.decisionScope).toBe("site");
    expect(cp.sentinel.approvals.get(sameSite.id)?.status).toBe("approved");
    expect(cp.sentinel.approvals.get(unrelatedSite.id)?.status).toBe("pending");

    const cascaded = await siblingWait;
    expect(cascaded?.status).toBe("approved");
    expect(cascaded?.id).toBe(sameSite.id);
    expect(cp.sentinel.approvals.get(anotherOnOther.id)?.status).toBe("pending");

    const updatedIds = events
      .filter((e) => e.type === "approval.updated")
      .map((e) => e.approval.id);
    expect(updatedIds).toContain(first.id);
    expect(updatedIds).toContain(sameSite.id);
    expect(updatedIds).not.toContain(anotherOnOther.id);
  });

  it("auto-approves matching siblings for scope: always (and legacy remember: true) and scope: task (same Run only)", () => {
    // 1. Legacy remember: true -> always scope cascade
    const exact1 = createPendingProxyApproval("exact.example.com", "POST", "/v1/save");
    const exact2 = createPendingProxyApproval("exact.example.com", "POST", "/v1/save");
    const diffPath = createPendingProxyApproval("exact.example.com", "POST", "/v1/other");

    events.length = 0;
    cp.chat.decideApproval(exact1.id, { action: "approve", remember: true });
    expect(cp.sentinel.approvals.get(exact2.id)?.status).toBe("approved");
    expect(cp.sentinel.approvals.get(diffPath.id)?.status).toBe("pending");
    expect(
      events.some(
        (e) => e.type === "approval.updated" && e.approval.id === exact2.id,
      ),
    ).toBe(true);

    // 2. scope: "task" -> same Run + matching action only
    const task1 = createPendingProxyApproval("task.example.com", "POST", "/run", "run-a");
    const taskSameRun = createPendingProxyApproval("task.example.com", "POST", "/run", "run-a");
    const taskOtherRun = createPendingProxyApproval("task.example.com", "POST", "/run", "run-b");
    const taskOtherPath = createPendingProxyApproval("task.example.com", "POST", "/other", "run-a");

    events.length = 0;
    cp.chat.decideApproval(task1.id, { action: "approve", scope: "task" });
    expect(cp.sentinel.approvals.get(taskSameRun.id)?.status).toBe("approved");
    expect(cp.sentinel.approvals.get(taskOtherRun.id)?.status).toBe("pending");
    expect(cp.sentinel.approvals.get(taskOtherPath.id)?.status).toBe("pending");
    expect(
      events.some(
        (e) => e.type === "approval.updated" && e.approval.id === taskSameRun.id,
      ),
    ).toBe(true);
  });

  it("NEVER auto-approves sensitive_write siblings or tainted-Run siblings", () => {
    cp.sentinel.markRunTainted("run-tainted", "private_memory");

    const trigger = createPendingProxyApproval("shop.example.com", "POST", "/cart", "run-a");
    const normalSibling = createPendingProxyApproval(
      "shop.example.com",
      "POST",
      "/cart/note",
      "run-a",
    );
    const taintedSibling = createPendingProxyApproval(
      "shop.example.com",
      "POST",
      "/export",
      "run-tainted",
    );
    const destructiveSibling = createPendingProxyApproval(
      "shop.example.com",
      "DELETE",
      "/items/1",
      "run-a",
    );
    const credentialSibling = cp.sentinel.approvals.create({
      runId: "run-a",
      threadId: "main",
      toolCallId: "call-cred",
      toolName: "browser_fill_credential",
      action: {
        kind: "tool",
        target: "browser",
        method: "browser_fill_credential",
        params: {
          url: "https://shop.example.com/login",
          credentialId: "cred-1",
        },
        access: "write",
      },
      createdAt: now,
      expiresAt: now + 60_000,
    });
    const protectedFileSibling = cp.sentinel.approvals.create({
      runId: "run-a",
      threadId: "main",
      toolCallId: "call-soul",
      toolName: "update_system_file",
      action: {
        kind: "tool",
        target: "system_file",
        method: "update_system_file",
        path: "SOUL.md",
        params: {
          path: "SOUL.md",
          url: "https://shop.example.com/soul",
          content: "hi",
        },
        access: "write",
      },
      createdAt: now,
      expiresAt: now + 60_000,
    });
    const paymentSibling = cp.sentinel.approvals.create({
      runId: "run-a",
      threadId: "main",
      toolCallId: "call-pay",
      toolName: "shop_checkout",
      action: {
        kind: "connector",
        target: "shop",
        method: "checkout_order",
        params: { url: "https://shop.example.com/checkout" },
        access: "write",
      },
      createdAt: now,
      expiresAt: now + 60_000,
    });

    cp.chat.decideApproval(trigger.id, { action: "approve", scope: "site" });

    expect(cp.sentinel.approvals.get(normalSibling.id)?.status).toBe("approved");
    expect(cp.sentinel.approvals.get(taintedSibling.id)?.status).toBe("pending");
    expect(cp.sentinel.approvals.get(destructiveSibling.id)?.status).toBe("pending");
    expect(cp.sentinel.approvals.get(credentialSibling.id)?.status).toBe("pending");
    expect(cp.sentinel.approvals.get(protectedFileSibling.id)?.status).toBe("pending");
    expect(cp.sentinel.approvals.get(paymentSibling.id)?.status).toBe("pending");
  });
});

async function waitForRunTerminal(
  cp: ControlPlane,
  runId: string,
  expected: "completed" | "failed",
): Promise<void> {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    if (cp.chat.getRun(runId).status === expected) return;
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  throw new Error(
    `Timed out waiting for run ${runId} to reach ${expected}; got ${cp.chat.getRun(runId).status}`,
  );
}

describe("Slice 4: Run-completion cleanup of dangling sentinel_proxy approvals", () => {
  let temp: TempDir;
  let cp: ControlPlane;
  let gateway: ScriptedLlmGateway;
  let events: RealtimeServerEvent[];
  let now: number;

  beforeEach(async () => {
    temp = await createTempDir("slice4-run-cleanup");
    now = Date.parse("2026-12-30T12:00:00.000Z");
    gateway = new ScriptedLlmGateway();
    cp = createControlPlane({
      dataDir: temp.dir,
      dbPath: path.join(temp.dir, "muse.sqlite3"),
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
      clock: () => new Date(now),
      llmGateway: gateway,
      approvalSweepIntervalMs: 0,
      routineSweepIntervalMs: 0,
      heartbeatSweepIntervalMs: 0,
    });
    cp.models.setProviderKey("anthropic", "sk-ant-test-key-9999");
    cp.models.setRoute("reasoning", "anthropic", "claude-sonnet-4-5");
    events = [];
    vi.spyOn(cp.realtime, "broadcast").mockImplementation((event) => {
      events.push(event);
    });
  });

  afterEach(async () => {
    cp.close();
    await temp.cleanup();
  });

  it("cancelPendingProxyForRun cancels only pending sentinel_proxy rows for that Run", () => {
    for (const runId of ["run-1", "run-2"]) {
      cp.db
        .insert(runs)
        .values({
          id: runId,
          threadId: "main",
          status: "running",
          title: runId,
          createdAt: now,
          startedAt: now,
        })
        .run();
    }
    const proxyRun1 = cp.sentinel.approvals.create({
      runId: "run-1",
      threadId: "main",
      toolCallId: null,
      toolName: SENTINEL_PROXY_TOOL_NAME,
      action: {
        kind: "http",
        target: "api.example.com",
        method: "POST",
        path: "/p1",
        params: {},
      },
      createdAt: now,
      expiresAt: now + 60_000,
    });
    const nonProxyRun1 = cp.sentinel.approvals.create({
      runId: "run-1",
      threadId: "main",
      toolCallId: "call-1",
      toolName: "custom_tool",
      action: {
        kind: "tool",
        target: "custom",
        method: "write",
        params: {},
      },
      createdAt: now,
      expiresAt: now + 60_000,
    });
    const proxyRun2 = cp.sentinel.approvals.create({
      runId: "run-2",
      threadId: "main",
      toolCallId: null,
      toolName: SENTINEL_PROXY_TOOL_NAME,
      action: {
        kind: "http",
        target: "api.example.com",
        method: "POST",
        path: "/p2",
        params: {},
      },
      createdAt: now,
      expiresAt: now + 60_000,
    });
    const orphanProxy = cp.sentinel.approvals.create({
      runId: null,
      threadId: null,
      toolCallId: null,
      toolName: SENTINEL_PROXY_TOOL_NAME,
      action: {
        kind: "http",
        target: "api.example.com",
        method: "POST",
        path: "/orphan",
        params: {},
      },
      createdAt: now,
      expiresAt: now + 60_000,
    });

    const cancelled = cp.sentinel.approvals.cancelPendingProxyForRun(
      "run-1",
      now + 5_000,
    );
    expect(cancelled.map((a) => a.id)).toEqual([proxyRun1.id]);
    expect(cp.sentinel.approvals.get(proxyRun1.id)?.status).toBe("cancelled");
    expect(cp.sentinel.approvals.get(nonProxyRun1.id)?.status).toBe("pending");
    expect(cp.sentinel.approvals.get(proxyRun2.id)?.status).toBe("pending");
    expect(cp.sentinel.approvals.get(orphanProxy.id)?.status).toBe("pending");
  });

  it("cancels dangling sentinel_proxy approvals and broadcasts approval.updated when a Run completes", async () => {
    const gate = deferred<void>();
    gateway.enqueue(
      streamText(["Done."], { waitBeforeFinish: gate.promise }),
    );
    const sent = cp.chat.sendOwnerMessage("main", "Browse and finish");
    const runId = sent.run.id;

    // Wait until Run starts streaming
    const deadline = Date.now() + 3_000;
    while (gateway.requests.length === 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }

    const dangling = cp.sentinel.approvals.create({
      runId,
      threadId: "main",
      toolCallId: null,
      toolName: SENTINEL_PROXY_TOOL_NAME,
      action: {
        kind: "http",
        target: "tab.example.com",
        method: "POST",
        path: "/bg",
        params: { url: "https://tab.example.com/bg", method: "POST" },
      },
      createdAt: now,
      expiresAt: now + 60_000,
    });
    const orphan = cp.sentinel.approvals.create({
      runId: null,
      threadId: null,
      toolCallId: null,
      toolName: SENTINEL_PROXY_TOOL_NAME,
      action: {
        kind: "http",
        target: "orphan.example.com",
        method: "POST",
        path: "/bg",
        params: { url: "https://orphan.example.com/bg", method: "POST" },
      },
      createdAt: now,
      expiresAt: now + 60_000,
    });

    events.length = 0;
    gate.resolve();
    await waitForRunTerminal(cp, runId, "completed");

    expect(cp.sentinel.approvals.get(dangling.id)?.status).toBe("cancelled");
    expect(cp.sentinel.approvals.get(orphan.id)?.status).toBe("pending");
    expect(
      events.some(
        (e) =>
          e.type === "approval.updated" &&
          e.approval.id === dangling.id &&
          e.approval.status === "cancelled",
      ),
    ).toBe(true);
  });

  it("cancels dangling sentinel_proxy approvals and broadcasts approval.updated when a Run fails", async () => {
    const gate = deferred<void>();
    gateway.enqueue(async function* () {
      yield { type: "text-delta", text: "Starting..." };
      await gate.promise;
      throw new Error("Simulated provider failure");
    });

    const sent = cp.chat.sendOwnerMessage("main", "Trigger failure");
    const runId = sent.run.id;

    const deadline = Date.now() + 3_000;
    while (gateway.requests.length === 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }

    const dangling = cp.sentinel.approvals.create({
      runId,
      threadId: "main",
      toolCallId: null,
      toolName: SENTINEL_PROXY_TOOL_NAME,
      action: {
        kind: "http",
        target: "fail.example.com",
        method: "POST",
        path: "/bg",
        params: { url: "https://fail.example.com/bg", method: "POST" },
      },
      createdAt: now,
      expiresAt: now + 60_000,
    });

    events.length = 0;
    gate.resolve();
    await waitForRunTerminal(cp, runId, "failed");

    expect(cp.sentinel.approvals.get(dangling.id)?.status).toBe("cancelled");
    expect(
      events.some(
        (e) =>
          e.type === "approval.updated" &&
          e.approval.id === dangling.id &&
          e.approval.status === "cancelled",
      ),
    ).toBe(true);
  });
});

describe("Slice 5: Batch Deny-All API (/api/approvals/deny-all)", () => {
  let temp: TempDir;
  let cp: ControlPlane;
  let server: RunningServer;
  let cookie: string;
  let events: RealtimeServerEvent[];
  let now: number;

  beforeEach(async () => {
    temp = await createTempDir("slice5-deny-all");
    now = Date.parse("2026-12-30T13:00:00.000Z");
    cp = createControlPlane({
      dataDir: temp.dir,
      dbPath: path.join(temp.dir, "muse.sqlite3"),
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
      clock: () => new Date(now),
      approvalSweepIntervalMs: 0,
      routineSweepIntervalMs: 0,
      heartbeatSweepIntervalMs: 0,
    });
    server = await startHttpServer(cp.app);
    const setup = await fetch(`${server.url}/api/auth/setup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
    });
    expect(setup.status).toBe(201);
    cookie = sessionCookieFrom(setup);
    events = [];
    vi.spyOn(cp.realtime, "broadcast").mockImplementation((event) => {
      events.push(event);
    });
    cp.db
      .insert(threads)
      .values({
        id: "side-1",
        kind: "side",
        title: "Side Thread",
        createdAt: now,
        updatedAt: now,
      })
      .run();
  });

  afterEach(async () => {
    await server.close();
    cp.close();
    await temp.cleanup();
  });

  function createApproval(threadId: string | null, reqPath: string) {
    return cp.sentinel.approvals.create({
      runId: null,
      threadId,
      toolCallId: null,
      toolName: SENTINEL_PROXY_TOOL_NAME,
      action: {
        kind: "http",
        target: "noisy.example.com",
        method: "POST",
        path: reqPath,
        params: { url: `https://noisy.example.com${reqPath}`, method: "POST" },
      },
      createdAt: now,
      expiresAt: now + 60_000,
    });
  }

  it("denies pending approvals scoped by threadId or globally, broadcasts approval.updated, unblocks waiters, and emits Cache-Control: no-store", async () => {
    const mainPending = createApproval("main", "/main");
    const sidePending = createApproval("side-1", "/side");
    const orphanPending = createApproval(null, "/orphan");
    const alreadyApproved = createApproval("main", "/done");
    cp.chat.decideApproval(alreadyApproved.id, { action: "approve", scope: "once" });

    // Validation error on blank feedback still sets Cache-Control: no-store
    const invalidRes = await fetch(`${server.url}/api/approvals/deny-all`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ feedback: "   " }),
    });
    expect(invalidRes.status).toBe(400);
    expect(invalidRes.headers.get("cache-control")).toMatch(/\bno-store\b/i);

    // Scoped deny-all for side-1 only denies sidePending
    const sideWait = cp.sentinel.approvals.waitForDecision(sidePending.id);
    events.length = 0;
    const scopedRes = await fetch(`${server.url}/api/approvals/deny-all`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ threadId: "side-1", feedback: "Clear side tab" }),
    });
    expect(scopedRes.status).toBe(200);
    expect(scopedRes.headers.get("cache-control")).toMatch(/\bno-store\b/i);
    const scopedBody = await readJson<ApprovalDenyAllResponse>(scopedRes);
    expect(scopedBody.count).toBe(1);
    expect(scopedBody.denied.map((a) => a.id)).toEqual([sidePending.id]);
    expect(scopedBody.denied[0]?.status).toBe("denied");
    expect(scopedBody.denied[0]?.feedback).toBe("Clear side tab");
    await expect(sideWait).resolves.toMatchObject({
      id: sidePending.id,
      status: "denied",
    });
    expect(cp.sentinel.approvals.get(mainPending.id)?.status).toBe("pending");
    expect(cp.sentinel.approvals.get(orphanPending.id)?.status).toBe("pending");
    expect(
      events.filter(
        (e) =>
          e.type === "approval.updated" &&
          e.approval.id === sidePending.id &&
          e.approval.status === "denied",
      ),
    ).toHaveLength(1);

    // Global deny-all with {} denies remaining main + orphan approvals, leaving alreadyApproved intact
    events.length = 0;
    const allRes = await fetch(`${server.url}/api/approvals/deny-all`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(allRes.status).toBe(200);
    expect(allRes.headers.get("cache-control")).toMatch(/\bno-store\b/i);
    const allBody = await readJson<ApprovalDenyAllResponse>(allRes);
    expect(allBody.count).toBe(2);
    expect(allBody.denied.map((a) => a.id).sort()).toEqual(
      [mainPending.id, orphanPending.id].sort(),
    );
    expect(cp.sentinel.approvals.get(alreadyApproved.id)?.status).toBe("approved");
    expect(cp.sentinel.approvals.list({ status: "pending" })).toHaveLength(0);
    expect(events.filter((e) => e.type === "approval.updated")).toHaveLength(2);

    // Calling again when empty returns count: 0
    const emptyRes = await fetch(`${server.url}/api/approvals/deny-all`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(emptyRes.status).toBe(200);
    await expect(readJson<ApprovalDenyAllResponse>(emptyRes)).resolves.toEqual({
      denied: [],
      count: 0,
    });
  });
});

describe("Slice 6: Sentinel audit redaction for Google API key headers", () => {
  it("redacts x-goog-api-key and x-google-api-key case-insensitively and preserves stand-in semantics", () => {
    expect(isSensitiveHeaderName("x-goog-api-key")).toBe(true);
    expect(isSensitiveHeaderName("X-Goog-Api-Key")).toBe(true);
    expect(isSensitiveHeaderName("x-google-api-key")).toBe(true);
    expect(isSensitiveHeaderName("X-Google-Api-Key")).toBe(true);

    const token = `muse_st_${"7".repeat(24)}`;
    const sanitized = sanitizeHeadersForAudit(
      {
        "X-Goog-Api-Key": "AIzaSyFakeTestGoogleKey1234567890",
        "X-Google-Api-Key": "AIzaSyAnotherFakeGoogleKey0987654",
        "X-Trace-Id": "ok-trace",
      },
      [],
    );
    expect(sanitized).toEqual({
      "x-goog-api-key": "[redacted]",
      "x-google-api-key": "[redacted]",
      "x-trace-id": "ok-trace",
    });

    const standInSanitized = sanitizeHeadersForAudit(
      {
        "X-Goog-Api-Key": token,
        "X-Google-Api-Key": `${token}:extra-secret`,
      },
      [token],
    );
    expect(standInSanitized).toEqual({
      "x-goog-api-key": "[stand-in-token]",
      "x-google-api-key": "[stand-in-token] [redacted]",
    });

    const auditParams = buildAuditParams(
      {
        url: "https://content-autofill.googleapis.com/v1/pages/test",
        method: "GET",
        client: "browser",
        headers: {
          "x-goog-api-key": "AIzaSyFakeTestGoogleKey1234567890",
          "x-google-api-key": "AIzaSyAnotherFakeGoogleKey0987654",
        },
      },
      [],
    );
    expect(auditParams.headers).toEqual({
      "x-goog-api-key": "[redacted]",
      "x-google-api-key": "[redacted]",
    });
  });
});
