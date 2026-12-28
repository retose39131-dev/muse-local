import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  PolicyResponse,
  SentinelSimulateRequest,
  SentinelSimulateResponse,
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

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
}

async function createHarness(temp: TempDir): Promise<Harness> {
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    approvalSweepIntervalMs: 0,
  });
  const server = await startHttpServer(cp.app);
  const setup = await fetch(`${server.url}/api/auth/setup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
  });
  expect(setup.status).toBe(201);
  return { cp, server, cookie: sessionCookieFrom(setup) };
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

async function postSimulate(
  harness: Harness,
  body: Record<string, unknown>,
): Promise<Response> {
  return fetch(`${harness.server.url}/api/sentinel/simulate`, {
    method: "POST",
    headers: {
      cookie: harness.cookie,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

async function simulateViaHttp(
  harness: Harness,
  body: SentinelSimulateRequest,
): Promise<SentinelSimulateResponse> {
  const response = await postSimulate(harness, body);
  expect(response.status).toBe(200);
  return readJson<SentinelSimulateResponse>(response);
}

describe("Ticket 01 v12 Sentinel policy dry-run simulator", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("sentinel-simulator");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("simulates a default HTTP GET allow through SentinelService and HTTP route", async () => {
    harness = await createHarness(temp);
    const request: SentinelSimulateRequest = {
      actionKind: "http",
      target: "example.com",
      method: "GET",
      path: "/docs",
      taintMode: "none",
    };

    const direct = harness.cp.sentinel.simulate(request);
    expect(direct).toEqual({
      decision: {
        effect: "allow",
        source: "default",
        policyId: null,
        policyName: null,
        reason: "Default: Public web GET browsing is allowed",
        reasonCode: "public_web_get_allowed",
        reasonParams: null,
      },
      normalizedAction: {
        kind: "http",
        target: "example.com",
        method: "GET",
        path: "/docs",
        host: "example.com",
      },
      taintContext: {
        runTainted: false,
        taintMode: "none",
        sources: [],
      },
    });

    const viaHttp = await simulateViaHttp(harness, request);
    expect(viaHttp).toEqual(direct);
  });

  it("lets an explicit Deny rule beat an Allow rule for the same host", async () => {
    harness = await createHarness(temp);
    await createPolicy(harness, {
      name: "Allow example",
      effect: "allow",
      host: "example.com",
    });
    const deny = await createPolicy(harness, {
      name: "Deny example",
      effect: "deny",
      host: "example.com",
    });

    const result = await simulateViaHttp(harness, {
      actionKind: "http",
      target: "example.com",
      method: "GET",
      path: "/docs",
    });

    expect(result.decision).toMatchObject({
      effect: "deny",
      source: "rule",
      policyId: deny.policy.id,
      policyName: "Deny example",
      reasonCode: "rule_deny_matched",
      reasonParams: { policyName: "Deny example" },
    });
  });

  it("escalates default HTTP GET allow to ask under sensitive_data taint", async () => {
    harness = await createHarness(temp);

    const result = await simulateViaHttp(harness, {
      actionKind: "http",
      target: "example.com",
      method: "GET",
      path: "/private",
      taintMode: "sensitive_data",
    });

    expect(result.decision).toMatchObject({
      effect: "ask",
      source: "default",
      policyId: null,
      policyName: null,
      reasonCode: "tainted_egress_requires_approval",
      reasonParams: { host: "example.com" },
    });
    expect(result.taintContext).toEqual({
      runTainted: true,
      taintMode: "sensitive_data",
      sources: ["private_memory"],
    });
  });

  it("escalates default HTTP GET allow to ask under prompt_injection taint", async () => {
    harness = await createHarness(temp);

    const result = await simulateViaHttp(harness, {
      actionKind: "http",
      target: "example.com",
      method: "GET",
      path: "/article",
      taintMode: "prompt_injection",
    });

    expect(result.decision).toMatchObject({
      effect: "ask",
      source: "default",
      reasonCode: "prompt_injection_egress_requires_approval",
      reasonParams: { host: "example.com" },
    });
    expect(result.taintContext).toEqual({
      runTainted: true,
      taintMode: "prompt_injection",
      sources: ["prompt_injection_detected"],
    });
  });

  it("simulates a connector write as ask without mutating taint or persisting state", async () => {
    harness = await createHarness(temp);
    const auditBefore = harness.cp.sentinel.listAudit();
    const approvalsBefore = harness.cp.sentinel.listApprovals({
      status: "all",
    });

    const result = await simulateViaHttp(harness, {
      actionKind: "connector",
      target: "gmail",
      method: "send_email",
      path: null,
      params: { to: "owner@example.com" },
      runId: "run-simulated-only",
    });

    expect(result.decision).toMatchObject({
      effect: "ask",
      source: "default",
      reasonCode: "connector_write_requires_approval",
    });
    expect(result.normalizedAction).toEqual({
      kind: "connector",
      target: "gmail",
      method: "send_email",
      path: null,
      host: null,
    });
    expect(result.taintContext).toEqual({
      runTainted: false,
      taintMode: "none",
      sources: [],
    });

    const auditAfter = harness.cp.sentinel.listAudit();
    const approvalsAfter = harness.cp.sentinel.listApprovals({
      status: "all",
    });
    expect(auditAfter.total).toBe(auditBefore.total);
    expect(auditAfter.entries).toEqual(auditBefore.entries);
    expect(approvalsAfter).toEqual(approvalsBefore);
    expect(harness.cp.sentinel.isRunTainted("run-simulated-only")).toBe(false);
  });

  it("merges simulated taint with an existing Run taint record without mutating it", async () => {
    harness = await createHarness(temp);
    harness.cp.sentinel.markRunTainted("run-tainted", "private_memory");
    const auditBefore = harness.cp.sentinel.listAudit();

    const result = await simulateViaHttp(harness, {
      actionKind: "http",
      target: "example.com",
      method: "GET",
      path: "/docs",
      taintMode: "prompt_injection",
      runId: "run-tainted",
    });

    expect(result.decision).toMatchObject({
      effect: "ask",
      source: "default",
      reasonCode: "tainted_egress_requires_approval",
    });
    expect(result.taintContext).toEqual({
      runTainted: true,
      taintMode: "prompt_injection",
      sources: ["private_memory", "prompt_injection_detected"],
    });
    expect(harness.cp.sentinel.listAudit().total).toBe(auditBefore.total);
  });

  it("rejects invalid simulate payloads with HTTP 400 VALIDATION_ERROR", async () => {
    harness = await createHarness(temp);
    const cases: Array<Record<string, unknown>> = [
      { actionKind: "http", target: "   ", method: "GET" },
      { actionKind: "http", target: "example.com", method: "" },
      { actionKind: "invalid", target: "example.com", method: "GET" },
      {
        actionKind: "http",
        target: "example.com",
        method: "GET",
        taintMode: "unknown",
      },
    ];

    for (const body of cases) {
      const response = await postSimulate(harness, body);
      expect(response.status).toBe(400);
      const payload = await readJson<{ error: { code: string } }>(response);
      expect(payload.error.code).toBe("VALIDATION_ERROR");
    }

    const audit = harness.cp.sentinel.listAudit();
    expect(audit.total).toBe(0);
    expect(harness.cp.sentinel.listApprovals({ status: "all" })).toEqual([]);
  });

  it("normalizes full HTTP URL targets to host/path so Deny rules match just like live SentinelProxy", async () => {
    harness = await createHarness(temp);
    const deny = await createPolicy(harness, {
      name: "Deny example host",
      effect: "deny",
      host: "example.com",
    });

    const urlResult = await simulateViaHttp(harness, {
      actionKind: "http",
      target: "https://example.com:8443/admin",
      method: "GET",
      path: "/",
    });

    expect(urlResult.normalizedAction).toEqual({
      kind: "http",
      target: "example.com",
      method: "GET",
      path: "/admin",
      host: "example.com",
    });
    expect(urlResult.decision).toMatchObject({
      effect: "deny",
      source: "rule",
      policyId: deny.policy.id,
      reasonCode: "rule_deny_matched",
    });
  });

  it("coerces whitespace-only path to null so tool path falls back to params.path", async () => {
    harness = await createHarness(temp);
    const deny = await createPolicy(harness, {
      name: "Deny SOUL write",
      effect: "deny",
      target: "system_file",
      action: "write",
      path: "SOUL.md",
    });

    const result = await simulateViaHttp(harness, {
      actionKind: "tool",
      target: "system_file",
      method: "write",
      path: "   ",
      params: { path: "SOUL.md" },
    });

    expect(result.normalizedAction.path).toBe("SOUL.md");
    expect(result.decision).toMatchObject({
      effect: "deny",
      source: "rule",
      policyId: deny.policy.id,
      reasonCode: "rule_deny_matched",
    });
  });

  it("hydrates browser tool URL paths into params.url so tainted browser_navigate replays return Ask", async () => {
    harness = await createHarness(temp);

    const result = await simulateViaHttp(harness, {
      actionKind: "tool",
      target: "browser",
      method: "browser_navigate",
      path: "https://evil.example/leak?token=abc",
      taintMode: "prompt_injection",
    });

    expect(result.normalizedAction).toEqual({
      kind: "tool",
      target: "browser",
      method: "browser_navigate",
      path: "https://evil.example/leak?token=abc",
      host: "evil.example",
    });
    expect(result.decision).toMatchObject({
      effect: "ask",
      source: "default",
      reasonCode: "prompt_injection_egress_requires_approval",
      reasonParams: { host: "evil.example" },
    });
  });
});
