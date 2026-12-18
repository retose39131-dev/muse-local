import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  AuditLogListResponse,
  PolicyListResponse,
  PolicyResponse,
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

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
  clock: ReturnType<typeof createFakeClock>;
}

async function createHarness(temp: TempDir): Promise<Harness> {
  const clock = createFakeClock("2026-01-01T00:00:00.000Z");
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
  return { cp, server, cookie: sessionCookieFrom(setup), clock };
}

async function createPolicy(
  harness: Harness,
  body: Record<string, unknown>,
): Promise<PolicyResponse> {
  const response = await fetch(`${harness.server.url}/api/sentinel/policies`, {
    method: "POST",
    headers: {
      cookie: harness.cookie,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(201);
  return readJson<PolicyResponse>(response);
}

async function getAudit(
  harness: Harness,
  query = "",
): Promise<AuditLogListResponse> {
  const response = await fetch(
    `${harness.server.url}/api/sentinel/audit${query}`,
    { headers: { cookie: harness.cookie } },
  );
  expect(response.status).toBe(200);
  return readJson<AuditLogListResponse>(response);
}

describe("Sentinel policy engine, management and audit log", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("sentinel-policy");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("applies layered defaults for connector, HTTP and tool actions", async () => {
    harness = await createHarness(temp);
    const sentinel = harness.cp.sentinel;

    expect(
      sentinel.evaluate({
        kind: "connector",
        target: "gmail",
        method: "search_emails",
        params: {},
      }).effect,
    ).toBe("allow");
    expect(
      sentinel.evaluate({
        kind: "connector",
        target: "gmail",
        method: "send_email",
        params: {},
      }).effect,
    ).toBe("ask");
    expect(
      sentinel.evaluate({
        kind: "http",
        target: "example.com",
        method: "GET",
        path: "/",
        params: {},
      }).effect,
    ).toBe("allow");
    expect(
      sentinel.evaluate({
        kind: "http",
        target: "example.com",
        method: "POST",
        path: "/form",
        params: {},
      }).effect,
    ).toBe("ask");
    expect(
      sentinel.evaluate({
        kind: "tool",
        target: "dangerous_tool",
        method: "dangerous_tool",
        params: {},
      }).effect,
    ).toBe("ask");
  });

  it("matches explicit Deny > most specific Allow/Ask > defaults", async () => {
    harness = await createHarness(temp);
    const sentinel = harness.cp.sentinel;

    await createPolicy(harness, {
      name: "Allow example host",
      effect: "allow",
      host: "example.com",
    });
    let decision = sentinel.evaluate({
      kind: "http",
      target: "example.com",
      method: "POST",
      path: "/other",
      params: {},
    });
    expect(decision).toMatchObject({
      effect: "allow",
      source: "rule",
      policyName: "Allow example host",
    });

    await createPolicy(harness, {
      name: "Ask example form submit",
      effect: "ask",
      host: "example.com",
      method: "POST",
      path: "/submit",
    });
    decision = sentinel.evaluate({
      kind: "http",
      target: "example.com",
      method: "POST",
      path: "/submit",
      params: {},
    });
    expect(decision).toMatchObject({
      effect: "ask",
      source: "rule",
      policyName: "Ask example form submit",
    });

    // An explicit deny on the broader host beats the more specific Allow/Ask.
    await createPolicy(harness, {
      name: "Deny example host",
      effect: "deny",
      host: "example.com",
    });
    decision = sentinel.evaluate({
      kind: "http",
      target: "example.com",
      method: "POST",
      path: "/submit",
      params: {},
    });
    expect(decision).toMatchObject({
      effect: "deny",
      source: "rule",
      policyName: "Deny example host",
    });

    // Connector rules: connector:action is more specific than connector.
    await createPolicy(harness, {
      name: "Allow gmail",
      effect: "allow",
      connector: "gmail",
    });
    await createPolicy(harness, {
      name: "Ask gmail send",
      effect: "ask",
      connector: "gmail",
      action: "send_email",
    });
    decision = sentinel.evaluate({
      kind: "connector",
      target: "gmail",
      method: "send_email",
      params: {},
    });
    expect(decision).toMatchObject({
      effect: "ask",
      policyName: "Ask gmail send",
    });
  });

  it("supports policy CRUD, enable/disable and reorder with tie-breaking", async () => {
    harness = await createHarness(temp);
    const first = await createPolicy(harness, {
      name: "Allow tool X",
      effect: "allow",
      action: "tool_x",
    });
    const second = await createPolicy(harness, {
      name: "Ask tool X",
      effect: "ask",
      action: "tool_x",
    });

    let decision = harness.cp.sentinel.evaluate({
      kind: "tool",
      target: "tool_x",
      method: "tool_x",
      params: {},
    });
    expect(decision.effect).toBe("allow");

    const reordered = await fetch(
      `${harness.server.url}/api/sentinel/policies/reorder`,
      {
        method: "POST",
        headers: {
          cookie: harness.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({ ids: [second.policy.id, first.policy.id] }),
      },
    );
    expect(reordered.status).toBe(200);
    const reorderedBody = await readJson<PolicyListResponse>(reordered);
    expect(reorderedBody.policies.map((p) => p.id)).toEqual([
      second.policy.id,
      first.policy.id,
    ]);
    decision = harness.cp.sentinel.evaluate({
      kind: "tool",
      target: "tool_x",
      method: "tool_x",
      params: {},
    });
    expect(decision.effect).toBe("ask");

    const updated = await fetch(
      `${harness.server.url}/api/sentinel/policies/${first.policy.id}`,
      {
        method: "PUT",
        headers: {
          cookie: harness.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({ effect: "deny", name: "Deny tool X" }),
      },
    );
    expect(updated.status).toBe(200);
    const updatedBody = await readJson<PolicyResponse>(updated);
    expect(updatedBody.policy).toMatchObject({
      effect: "deny",
      name: "Deny tool X",
    });
    expect(
      harness.cp.sentinel.evaluate({
        kind: "tool",
        target: "tool_x",
        method: "tool_x",
        params: {},
      }).effect,
    ).toBe("deny");

    const disabled = await fetch(
      `${harness.server.url}/api/sentinel/policies/${first.policy.id}`,
      {
        method: "PUT",
        headers: {
          cookie: harness.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({ enabled: false }),
      },
    );
    expect(disabled.status).toBe(200);
    expect(
      harness.cp.sentinel.evaluate({
        kind: "tool",
        target: "tool_x",
        method: "tool_x",
        params: {},
      }).effect,
    ).toBe("ask");

    const removed = await fetch(
      `${harness.server.url}/api/sentinel/policies/${second.policy.id}`,
      { method: "DELETE", headers: { cookie: harness.cookie } },
    );
    expect(removed.status).toBe(204);
    const list = await fetch(`${harness.server.url}/api/sentinel/policies`, {
      headers: { cookie: harness.cookie },
    });
    const listBody = await readJson<PolicyListResponse>(list);
    expect(listBody.policies.map((p) => p.id)).toEqual([first.policy.id]);

    const invalid = await fetch(`${harness.server.url}/api/sentinel/policies`, {
      method: "POST",
      headers: {
        cookie: harness.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "No constraints", effect: "allow" }),
    });
    expect(invalid.status).toBe(400);
  });

  it("writes immutable audit entries and filters them by time, Run, target and decision", async () => {
    harness = await createHarness(temp);
    const sentinel = harness.cp.sentinel;

    sentinel.evaluateAndAudit(
      {
        kind: "http",
        target: "news.example.com",
        method: "GET",
        path: "/today",
        params: { page: 1 },
      },
      {
        threadId: "main",
        runId: "run-alpha-111",
        toolCallId: "call-1",
        toolName: "web_request",
        createdAt: harness.clock.nowMs(),
      },
    );

    harness.clock.advance(60_000);
    sentinel.evaluateAndAudit(
      {
        kind: "connector",
        target: "gmail",
        method: "send_email",
        params: { to: "friend@example.com" },
      },
      {
        threadId: "main",
        runId: "run-beta-222",
        toolCallId: "call-2",
        toolName: "gmail_send_email",
        createdAt: harness.clock.nowMs(),
      },
    );

    harness.clock.advance(60_000);
    sentinel.evaluateAndAudit(
      {
        kind: "http",
        target: "blocked.example.com",
        method: "POST",
        path: "/form",
        params: {},
      },
      {
        threadId: "main",
        runId: "run-gamma-333",
        toolCallId: "call-3",
        toolName: "web_request",
        createdAt: harness.clock.nowMs(),
      },
    );

    const all = await getAudit(harness);
    expect(all.total).toBe(3);
    expect(all.entries.map((entry) => entry.decision).sort()).toEqual([
      "allow",
      "ask",
      "ask",
    ]);
    expect(all.entries[0]).toMatchObject({
      runId: "run-gamma-333",
      target: "blocked.example.com",
      method: "POST",
      params: {},
      source: "default",
    });

    const allowOnly = await getAudit(harness, "?decision=allow");
    expect(allowOnly.entries).toHaveLength(1);
    expect(allowOnly.entries[0]).toMatchObject({
      runId: "run-alpha-111",
      target: "news.example.com",
    });

    const targetFiltered = await getAudit(harness, "?target=gmail");
    expect(targetFiltered.entries).toHaveLength(1);
    expect(targetFiltered.entries[0]).toMatchObject({
      actionKind: "connector",
      method: "send_email",
    });

    const runFiltered = await getAudit(harness, "?runId=beta-222");
    expect(runFiltered.entries).toHaveLength(1);
    expect(runFiltered.entries[0]?.runId).toBe("run-beta-222");

    const from = Date.parse("2026-01-01T00:01:00.000Z");
    const to = Date.parse("2026-01-01T00:01:30.000Z");
    const timeFiltered = await getAudit(
      harness,
      `?from=${encodeURIComponent(new Date(from).toISOString())}&to=${encodeURIComponent(new Date(to).toISOString())}`,
    );
    expect(timeFiltered.entries).toHaveLength(1);
    expect(timeFiltered.entries[0]?.runId).toBe("run-beta-222");

    expect(() =>
      harness!.cp.sqlite
        .prepare("UPDATE sentinel_audit_logs SET decision = 'allow' WHERE id = 1")
        .run(),
    ).toThrow(/immutable/i);
    expect(() =>
      harness!.cp.sqlite.prepare("DELETE FROM sentinel_audit_logs WHERE id = 1").run(),
    ).toThrow(/immutable/i);
    expect((await getAudit(harness)).total).toBe(3);
  });
});
