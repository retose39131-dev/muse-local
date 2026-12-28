import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  formatSentinelReason,
  type AuditLogListResponse,
  type AuditLogSummaryDto,
  type PolicyResponse,
} from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import {
  AUDIT_EXPORT_FORMATS,
  sanitizeCsvCell,
} from "../src/sentinel/audit-export.js";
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

async function getExportResponse(
  harness: Harness,
  query = "",
): Promise<Response> {
  return fetch(`${harness.server.url}/api/sentinel/audit/export${query}`, {
    headers: { cookie: harness.cookie },
  });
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

const CSV_HEADER =
  "id,createdAt,decision,source,actionKind,target,method,path,reasonCode,reason,policyName,runId,approvalId,approvalStatus";

describe("Ticket 01 v13 Sentinel audit replay export", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("sentinel-audit-export");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("ships only json and csv export formats", () => {
    expect(AUDIT_EXPORT_FORMATS).toEqual(["json", "csv"]);
  });

  it("neutralizes OWASP CSV formula triggers including leading whitespace/control bypasses and RFC 4180 quotes", () => {
    expect(sanitizeCsvCell("=HYPERLINK(\"http://evil\")")).toBe(
      "\"'=HYPERLINK(\"\"http://evil\"\")\"",
    );
    expect(sanitizeCsvCell("+cmd")).toBe("'+cmd");
    expect(sanitizeCsvCell("-1+1")).toBe("'-1+1");
    expect(sanitizeCsvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(sanitizeCsvCell("\t=1")).toBe("'\t=1");
    expect(sanitizeCsvCell("\r=1")).toBe("\"'\r=1\"");
    expect(sanitizeCsvCell("\n=1+1")).toBe("\"'\n=1+1\"");
    expect(sanitizeCsvCell(" =cmd|'/C calc'!A0")).toBe("' =cmd|'/C calc'!A0");
    expect(sanitizeCsvCell("  +cmd")).toBe("'  +cmd");
    expect(sanitizeCsvCell(" \t=1")).toBe("' \t=1");
    expect(sanitizeCsvCell("\u00A0+1")).toBe("'\u00A0+1");
    expect(sanitizeCsvCell("\v=1+1")).toBe("'\v=1+1");
    expect(sanitizeCsvCell("   ")).toBe("   ");
    expect(sanitizeCsvCell('plain,"quoted"')).toBe('"plain,""quoted"""');
    expect(sanitizeCsvCell(null)).toBe("");
    expect(sanitizeCsvCell(42)).toBe("42");
  });

  it("exports filtered audit JSON with attachment and no-store headers", async () => {
    harness = await createHarness(temp);
    await seedMixedAudit(harness);

    const response = await getExportResponse(harness);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(
      "application/json; charset=utf-8",
    );
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="sentinel-audit-export.json"',
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-audit-total")).toBe("5");
    expect(response.headers.get("x-audit-truncated")).toBe("false");
    const payload = await readJson<AuditLogListResponse>(response);
    expect(payload.total).toBe(5);
    expect(payload.summary).toEqual(ALL_SUMMARY);
    expect(payload.entries).toHaveLength(5);

    const filtered = await getExportResponse(
      harness,
      "?source=security&decision=ask&limit=10&offset=0",
    );
    expect(filtered.status).toBe(200);
    const filteredPayload = await readJson<AuditLogListResponse>(filtered);
    const liveFiltered = await getAudit(
      harness,
      "?source=security&decision=ask&limit=10&offset=0",
    );
    expect(filteredPayload).toEqual(liveFiltered);
    expect(filteredPayload.total).toBe(1);
    expect(filteredPayload.entries[0]?.runId).toBe("run-security-detected");

    const from = Date.parse("2026-01-01T00:00:01.000Z");
    const to = Date.parse("2026-01-01T00:00:03.000Z");
    const windowed = await getExportResponse(
      harness,
      `?runId=run-deny&target=blocked.example.com&from=${from}&to=${to}`,
    );
    expect(windowed.status).toBe(200);
    const windowedPayload = await readJson<AuditLogListResponse>(windowed);
    expect(windowedPayload.entries.map((entry) => entry.runId)).toEqual([
      "run-deny-rule",
    ]);
    expect(windowedPayload.entries[0]?.decision).toBe("deny");
  });

  it("exports filtered CSV with stable header and row data", async () => {
    harness = await createHarness(temp);
    await seedMixedAudit(harness);

    const response = await getExportResponse(
      harness,
      "?format=csv&source=security",
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="sentinel-audit-export.csv"',
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
    const lines = (await response.text()).split("\n");
    expect(lines[0]).toBe(CSV_HEADER);
    expect(lines).toHaveLength(2);
    const row = lines[1] ?? "";
    expect(row).toContain("run-security-detected");
    expect(row).toContain("prompt_injection_detected");
    expect(row).toContain("browser_read");
    expect(row).toContain("browser");
    expect(row).not.toContain("run-allow-default");
  });

  it("neutralizes formula injection in exported CSV cells", async () => {
    harness = await createHarness(temp);
    const targets = [
      '=HYPERLINK("http://evil")',
      "+cmd",
      "-1+1",
      "@SUM(A1)",
      "\t=1",
    ];
    for (let index = 0; index < targets.length; index += 1) {
      harness.cp.sentinel.audit.append(
        {
          kind: "http",
          target: targets[index] ?? "",
          method: "GET",
          path: "/",
          params: {},
        },
        {
          effect: "allow",
          source: "default",
          policyId: null,
          policyName: null,
          reason: "Default: Public web GET browsing is allowed",
          reasonCode: "public_web_get_allowed",
          reasonParams: null,
        },
        {
          threadId: "main",
          runId: `run-formula-${index}`,
          toolCallId: null,
          toolName: null,
          createdAt: harness.clock.nowMs() + index,
        },
      );
    }

    const response = await getExportResponse(harness, "?format=csv");
    expect(response.status).toBe(200);
    const lines = (await response.text()).split("\n");
    expect(lines).toHaveLength(6);
    const body = lines.slice(1).join("\n");
    expect(body).toContain("\"'=HYPERLINK(\"\"http://evil\"\")\"");
    expect(body).toContain("'+cmd");
    expect(body).toContain("'-1+1");
    expect(body).toContain("'@SUM(A1)");
    expect(body).toContain("'\t=1");
  });

  it("rejects invalid export format and audit filters with HTTP 400 VALIDATION_ERROR", async () => {
    harness = await createHarness(temp);
    const queries = [
      "?format=xml",
      "?source=unknown",
      "?reasonCode=not_a_reason",
      "?decision=maybe",
      "?limit=0",
      "?limit=1001",
      "?limit=1e2",
      "?limit=abc",
      "?offset=-1",
      "?offset=1e1",
      "?from=not-a-timestamp",
    ];
    for (const query of queries) {
      const response = await getExportResponse(harness, query);
      expect(response.status, query).toBe(400);
      const payload = await readJson<{ error: { code: string } }>(response);
      expect(payload.error.code, query).toBe("VALIDATION_ERROR");
    }

    const overListLimit = await fetch(
      `${harness.server.url}/api/sentinel/audit?limit=201`,
      { headers: { cookie: harness.cookie } },
    );
    expect(overListLimit.status).toBe(400);
    const overListPayload = await readJson<{ error: { code: string } }>(
      overListLimit,
    );
    expect(overListPayload.error.code).toBe("VALIDATION_ERROR");
  });

  it("bounds exportEntries to 1000 rows while keeping the SQL summary aggregate", async () => {
    harness = await createHarness(temp);
    const total = 1005;
    for (let index = 0; index < total; index += 1) {
      harness.cp.sentinel.audit.append(
        {
          kind: "http",
          target: `host-${index}.example.com`,
          method: "GET",
          path: "/",
          params: {},
        },
        {
          effect: "allow",
          source: "default",
          policyId: null,
          policyName: null,
          reason: "Default: Public web GET browsing is allowed",
          reasonCode: "public_web_get_allowed",
          reasonParams: null,
        },
        {
          threadId: "main",
          runId: `run-bounded-${index}`,
          toolCallId: null,
          toolName: null,
          createdAt: harness.clock.nowMs() + index,
        },
      );
    }

    const defaultExport = harness.cp.sentinel.audit.exportEntries();
    expect(defaultExport.entries).toHaveLength(1000);
    expect(defaultExport.total).toBe(total);
    expect(defaultExport.summary).toEqual({
      total,
      allow: total,
      ask: 0,
      deny: 0,
      security: 0,
      promptInjection: 0,
    });

    const capped = harness.cp.sentinel.audit.exportEntries({
      limit: 5000,
      offset: 0,
    });
    expect(capped.entries).toHaveLength(1000);
    expect(capped.total).toBe(total);

    const page = harness.cp.sentinel.audit.exportEntries({ limit: 2, offset: 1 });
    expect(page.entries).toHaveLength(2);
    expect(page.entries[0]?.runId).toBe("run-bounded-1003");
    expect(page.entries[1]?.runId).toBe("run-bounded-1002");

    const truncatedRoute = await getExportResponse(harness, "?format=json");
    expect(truncatedRoute.status).toBe(200);
    expect(truncatedRoute.headers.get("x-audit-total")).toBe(String(total));
    expect(truncatedRoute.headers.get("x-audit-truncated")).toBe("true");

    const route = await getExportResponse(
      harness,
      "?format=json&limit=1001",
    );
    expect(route.status).toBe(400);
  });
});
