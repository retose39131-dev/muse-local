import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  formatSentinelReason,
  type AuditLogListResponse,
  type AuditLogSummaryDto,
  type PolicyResponse,
} from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import type { AuditService } from "../src/sentinel/audit-service.js";
import type { PolicyDecision } from "../src/sentinel/policy.js";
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

async function getAuditResponse(
  harness: Harness,
  query = "",
): Promise<Response> {
  return fetch(`${harness.server.url}/api/sentinel/audit${query}`, {
    headers: { cookie: harness.cookie },
  });
}

async function getAudit(
  harness: Harness,
  query = "",
): Promise<AuditLogListResponse> {
  const response = await getAuditResponse(harness, query);
  expect(response.status).toBe(200);
  return readJson<AuditLogListResponse>(response);
}

function appendSecurityEntry(
  audit: AuditService,
  input: {
    createdAt: number;
    runId: string;
    decision: PolicyDecision;
  },
): void {
  audit.append(
    {
      kind: "tool",
      target: "browser",
      method: "browser_read",
      path: null,
      params: { url: "https://injected.example/article" },
    },
    input.decision,
    {
      threadId: "main",
      runId: input.runId,
      toolCallId: `call-${input.runId}`,
      toolName: "browser_read",
      createdAt: input.createdAt,
    },
  );
}

async function seedMixedAudit(harness: Harness): Promise<void> {
  const sentinel = harness.cp.sentinel;
  await createPolicy(harness, {
    name: "Deny blocked host",
    effect: "deny",
    host: "blocked.example.com",
  });

  sentinel.evaluateAndAudit(
    {
      kind: "http",
      target: "news.example.com",
      method: "GET",
      path: "/today",
      params: {},
    },
    {
      threadId: "main",
      runId: "run-allow-default",
      toolCallId: "call-allow",
      toolName: "web_request",
      createdAt: harness.clock.nowMs(),
    },
  );
  harness.clock.advance(1_000);

  sentinel.evaluateAndAudit(
    {
      kind: "http",
      target: "example.com",
      method: "POST",
      path: "/form",
      params: {},
    },
    {
      threadId: "main",
      runId: "run-ask-default",
      toolCallId: "call-ask",
      toolName: "web_request",
      createdAt: harness.clock.nowMs(),
    },
  );
  harness.clock.advance(1_000);

  sentinel.evaluateAndAudit(
    {
      kind: "http",
      target: "blocked.example.com",
      method: "GET",
      path: "/secret",
      params: {},
    },
    {
      threadId: "main",
      runId: "run-deny-rule",
      toolCallId: "call-deny",
      toolName: "web_request",
      createdAt: harness.clock.nowMs(),
    },
  );
  harness.clock.advance(1_000);

  const injectionParams = {
    source: "browser_read",
    categories: "instruction_override",
  };
  appendSecurityEntry(sentinel.audit, {
    createdAt: harness.clock.nowMs(),
    runId: "run-security-detected",
    decision: {
      effect: "ask",
      source: "security",
      policyId: null,
      policyName: null,
      reason: formatSentinelReason("prompt_injection_detected", injectionParams),
      reasonCode: "prompt_injection_detected",
      reasonParams: injectionParams,
    },
  });
  harness.clock.advance(1_000);

  const egressParams = { host: "outbound.example.com" };
  appendSecurityEntry(sentinel.audit, {
    createdAt: harness.clock.nowMs(),
    runId: "run-default-injection-egress",
    decision: {
      effect: "ask",
      source: "default",
      policyId: null,
      policyName: null,
      reason: formatSentinelReason(
        "prompt_injection_egress_requires_approval",
        egressParams,
      ),
      reasonCode: "prompt_injection_egress_requires_approval",
      reasonParams: egressParams,
    },
  });
}

const ALL_SUMMARY: AuditLogSummaryDto = {
  total: 5,
  allow: 1,
  ask: 3,
  deny: 1,
  security: 1,
  promptInjection: 2,
};

describe("Ticket 01 v11 Sentinel audit SQL summary and filters", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("sentinel-audit-filter");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("aggregates posture summary in SQL across all matching rows even when paginated", async () => {
    harness = await createHarness(temp);
    await seedMixedAudit(harness);

    const page = harness.cp.sentinel.listAudit({ limit: 2, offset: 0 });
    expect(page.entries).toHaveLength(2);
    expect(page.total).toBe(5);
    expect(page.summary).toEqual(ALL_SUMMARY);
  });

  it("filters by source and reasonCode through AuditService.list()", async () => {
    harness = await createHarness(temp);
    await seedMixedAudit(harness);

    const securityOnly = harness.cp.sentinel.listAudit({ source: "security" });
    expect(securityOnly.entries).toHaveLength(1);
    expect(securityOnly.entries[0]).toMatchObject({
      runId: "run-security-detected",
      source: "security",
      reasonCode: "prompt_injection_detected",
    });
    expect(securityOnly.total).toBe(1);
    expect(securityOnly.summary).toEqual({
      total: 1,
      allow: 0,
      ask: 1,
      deny: 0,
      security: 1,
      promptInjection: 1,
    });

    const ruleDeny = harness.cp.sentinel.listAudit({
      source: "rule",
      reasonCode: "rule_deny_matched",
    });
    expect(ruleDeny.entries).toHaveLength(1);
    expect(ruleDeny.entries[0]).toMatchObject({
      runId: "run-deny-rule",
      source: "rule",
      decision: "deny",
      reasonCode: "rule_deny_matched",
    });
    expect(ruleDeny.summary).toEqual({
      total: 1,
      allow: 0,
      ask: 0,
      deny: 1,
      security: 0,
      promptInjection: 0,
    });

    const injectionEgress = harness.cp.sentinel.listAudit({
      reasonCode: "prompt_injection_egress_requires_approval",
    });
    expect(injectionEgress.entries).toHaveLength(1);
    expect(injectionEgress.entries[0]).toMatchObject({
      runId: "run-default-injection-egress",
      source: "default",
      reasonCode: "prompt_injection_egress_requires_approval",
    });
    expect(injectionEgress.summary).toEqual({
      total: 1,
      allow: 0,
      ask: 1,
      deny: 0,
      security: 0,
      promptInjection: 1,
    });
  });

  it("validates and applies source and reasonCode filters over GET /api/sentinel/audit", async () => {
    harness = await createHarness(temp);
    await seedMixedAudit(harness);

    const all = await getAudit(harness);
    expect(all.total).toBe(5);
    expect(all.summary).toEqual(ALL_SUMMARY);

    const security = await getAudit(harness, "?source=security");
    expect(security.total).toBe(1);
    expect(security.summary).toMatchObject({
      total: 1,
      ask: 1,
      security: 1,
      promptInjection: 1,
    });
    expect(security.entries.map((entry) => entry.source)).toEqual(["security"]);

    const promptInjection = await getAudit(
      harness,
      "?reasonCode=prompt_injection_detected",
    );
    expect(promptInjection.total).toBe(1);
    expect(promptInjection.entries.map((entry) => entry.reasonCode)).toEqual([
      "prompt_injection_detected",
    ]);
    expect(promptInjection.summary).toMatchObject({
      total: 1,
      security: 1,
      promptInjection: 1,
    });

    const invalidSource = await getAuditResponse(harness, "?source=unknown");
    expect(invalidSource.status).toBe(400);
    expect(await readJson<{ error: { code: string } }>(invalidSource)).toMatchObject({
      error: { code: "VALIDATION_ERROR" },
    });

    const invalidReason = await getAuditResponse(
      harness,
      "?reasonCode=not_a_reason",
    );
    expect(invalidReason.status).toBe(400);
    expect(await readJson<{ error: { code: string } }>(invalidReason)).toMatchObject({
      error: { code: "VALIDATION_ERROR" },
    });
  });

  it("returns zeroed SQL summary counts on an empty audit table or zero-match filter", async () => {
    harness = await createHarness(temp);
    const empty = harness.cp.sentinel.listAudit({});
    expect(empty.entries).toEqual([]);
    expect(empty.total).toBe(0);
    expect(empty.summary).toEqual({
      total: 0,
      allow: 0,
      ask: 0,
      deny: 0,
      security: 0,
      promptInjection: 0,
    });

    await seedMixedAudit(harness);
    const zeroMatch = await getAudit(harness, "?source=security&decision=deny");
    expect(zeroMatch.entries).toEqual([]);
    expect(zeroMatch.total).toBe(0);
    expect(zeroMatch.summary).toEqual({
      total: 0,
      allow: 0,
      ask: 0,
      deny: 0,
      security: 0,
      promptInjection: 0,
    });
  });
});
