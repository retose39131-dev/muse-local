import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import type {
  ApprovalListResponse,
  ApprovalResponse,
  ApprovalRevokeResponse,
  AuditLogListResponse,
  PolicyListResponse,
  PolicyResponse,
} from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import type { AgentTool } from "../src/agent/tools.js";
import type { SentinelAction } from "../src/sentinel/policy.js";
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

const customAskTool: AgentTool = {
  name: "custom_ask",
  description: "Non-sensitive custom ask tool",
  paramsSchema: z.object({
    path: z.string().optional(),
    note: z.string().optional(),
  }),
  buildAction(params): SentinelAction {
    return {
      kind: "tool",
      target: "custom_write",
      method: "write_thing",
      path: typeof params.path === "string" ? params.path : null,
      params,
      access: "write",
    };
  },
  async execute() {
    return { ok: true };
  },
};

async function createHarness(
  temp: TempDir,
  options: { tools?: AgentTool[] } = {},
): Promise<Harness> {
  const clock = createFakeClock("2026-05-01T09:00:00.000Z");
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    clock: clock.clock,
    approvalTimeoutMs: 86_400_000,
    approvalSweepIntervalMs: 0,
    routineSweepIntervalMs: 0,
    heartbeatSweepIntervalMs: 0,
    ...(options.tools ? { tools: options.tools } : {}),
  });
  const server = await startHttpServer(cp.app);
  const response = await fetch(`${server.url}/api/auth/setup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
  });
  expect(response.status).toBe(201);
  return { cp, server, cookie: sessionCookieFrom(response), clock };
}

async function jsonFetch<T>(
  harness: Harness,
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<{ status: number; body: T }> {
  const response = await fetch(`${harness.server.url}${path}`, {
    method: init.method ?? "GET",
    headers: {
      cookie: harness.cookie,
      ...(init.body !== undefined
        ? { "content-type": "application/json" }
        : {}),
    },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
  return {
    status: response.status,
    body:
      response.status === 204
        ? (undefined as T)
        : await readJson<T>(response),
  };
}

function addRun(cp: ControlPlane, runId: string): void {
  cp.sqlite
    .prepare(
      `INSERT INTO runs (id, thread_id, status, title, input_tokens, output_tokens, created_at)
       VALUES (?, 'main', 'waiting_approval', '', 0, 0, ?)`,
    )
    .run(runId, Date.now());
}

function approvalRisk(
  cp: ControlPlane,
  action: SentinelAction,
): { riskLevel: string; riskCategory: string | null; canAlwaysAllow: boolean } {
  const approval = cp.sentinel.approvals.create({
    runId: null,
    threadId: null,
    toolCallId: "call-risk",
    toolName: "risk_probe",
    action,
    createdAt: 1_000,
    expiresAt: Date.parse("2027-01-01T00:00:00.000Z"),
  });
  return {
    riskLevel: approval.riskLevel,
    riskCategory: approval.riskCategory,
    canAlwaysAllow: approval.canAlwaysAllow,
  };
}

describe("Followup v3 Ticket 02 balanced Sentinel policy", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("followup02-policy");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("allows local built-in tools including deletes while keeping external Sensitive Write categories", async () => {
    harness = await createHarness(temp, { tools: [customAskTool] });
    const sentinel = harness.cp.sentinel;

    const localAllowed: SentinelAction[] = [
      {
        kind: "tool",
        target: "sandbox",
        method: "sandbox_delete_file",
        path: "old.txt",
        params: { path: "old.txt" },
        access: "write",
      },
      {
        kind: "tool",
        target: "sandbox",
        method: "sandbox_write_file",
        path: "notes.md",
        params: { path: "notes.md", content: "x" },
        access: "write",
      },
      {
        kind: "tool",
        target: "sandbox",
        method: "sandbox_run_command",
        params: { command: "echo hi" },
        access: "write",
      },
      {
        kind: "tool",
        target: "routine",
        method: "delete",
        params: { routineId: "r-1" },
        access: "write",
      },
      {
        kind: "tool",
        target: "routine",
        method: "create",
        params: { name: "Morning" },
        access: "write",
      },
      {
        kind: "tool",
        target: "routine",
        method: "run",
        params: { routineId: "r-1" },
        access: "write",
      },
      {
        kind: "tool",
        target: "thread",
        method: "delete_thread",
        params: { threadId: "side-1" },
        access: "write",
      },
      {
        kind: "tool",
        target: "memory",
        method: "memory_forget",
        params: { id: 1 },
        access: "write",
      },
      {
        kind: "tool",
        target: "goal",
        method: "delete_goal",
        params: { goalId: "g-1" },
        access: "write",
      },
      {
        kind: "tool",
        target: "feed",
        method: "delete_feed_post",
        params: { postId: "p-1" },
        access: "write",
      },
      {
        kind: "tool",
        target: "idea",
        method: "delete_idea",
        params: { ideaId: "i-1" },
        access: "write",
      },
      {
        kind: "tool",
        target: "artifact",
        method: "delete_artifact",
        params: { artifactId: "a-1" },
        access: "write",
      },
      {
        kind: "tool",
        target: "system_file",
        method: "update_system_file",
        path: "HEARTBEAT.md",
        params: { path: "HEARTBEAT.md", content: "- [ ] check" },
        access: "write",
      },
      {
        kind: "tool",
        target: "browser",
        method: "browser_navigate",
        params: { url: "https://example.com" },
        access: "write",
      },
    ];
    for (const action of localAllowed) {
      expect(sentinel.evaluate(action), `${action.target}:${action.method}`).toMatchObject({
        effect: "allow",
        source: "default",
      });
    }

    const localDeletes = [
      {
        kind: "tool" as const,
        target: "sandbox",
        method: "sandbox_delete_file",
        path: "old.txt",
        params: { path: "old.txt" },
        access: "write" as const,
      },
      {
        kind: "tool" as const,
        target: "routine",
        method: "delete",
        params: { routineId: "r-1" },
        access: "write" as const,
      },
      {
        kind: "tool" as const,
        target: "artifact",
        method: "delete_artifact",
        params: { artifactId: "a-1" },
        access: "write" as const,
      },
    ];
    for (const action of localDeletes) {
      expect(approvalRisk(harness.cp, action)).toEqual({
        riskLevel: "normal",
        riskCategory: null,
        canAlwaysAllow: true,
      });
    }

    const sensitiveCases: Array<{
      action: SentinelAction;
      category: string;
      effect: "ask" | "allow";
    }> = [
      {
        action: {
          kind: "tool",
          target: "browser",
          method: "browser_fill_credential",
          params: { credentialId: "cred-1" },
          access: "write",
        },
        category: "credential_fill",
        effect: "ask",
      },
      {
        action: {
          kind: "tool",
          target: "system_file",
          method: "update_system_file",
          path: "SOUL.md",
          params: { path: "SOUL.md", content: "changed" },
          access: "write",
        },
        category: "protected_system_file",
        effect: "ask",
      },
      {
        action: {
          kind: "connector",
          target: "gmail",
          method: "send_email",
          params: {},
        },
        category: "email_send",
        effect: "ask",
      },
      {
        action: {
          kind: "connector",
          target: "gmail",
          method: "delete_message",
          params: {},
        },
        category: "destructive_delete",
        effect: "ask",
      },
      {
        action: {
          kind: "connector",
          target: "calendar",
          method: "delete_event",
          params: {},
        },
        category: "destructive_delete",
        effect: "ask",
      },
      {
        action: {
          kind: "http",
          target: "api.example.com",
          method: "DELETE",
          path: "/items/1",
          params: {},
        },
        category: "destructive_delete",
        effect: "ask",
      },
      {
        action: {
          kind: "connector",
          target: "shop",
          method: "checkout_order",
          params: {},
          access: "write",
        },
        category: "payment_submit",
        effect: "ask",
      },
    ];
    for (const item of sensitiveCases) {
      const risk = approvalRisk(harness.cp, item.action);
      expect(risk, item.action.method).toMatchObject({
        riskLevel: "sensitive_write",
        riskCategory: item.category,
        canAlwaysAllow: false,
      });
      expect(sentinel.evaluate(item.action).effect, item.action.method).toBe(
        item.effect,
      );
      expect(() =>
        sentinel.policies.rememberAllowRule(item.action),
      ).toThrow(/Sensitive Write/);
    }

    expect(
      sentinel.evaluate({
        kind: "tool",
        target: "unknown_tool_target",
        method: "write_thing",
        params: {},
        access: "write",
      }).effect,
    ).toBe("ask");
  });

  it("allows browser background telemetry POSTs while form POSTs and script requests still Ask", async () => {
    harness = await createHarness(temp);
    const sentinel = harness.cp.sentinel;

    const googleTelemetry: SentinelAction = {
      kind: "http",
      target: "update.googleapis.com",
      method: "POST",
      path: "/service/update2/json",
      client: "browser",
      params: {
        url: "https://update.googleapis.com/service/update2/json",
        method: "POST",
        client: "browser",
        headers: {
          "sec-fetch-mode": "no-cors",
          "sec-fetch-dest": "empty",
          "sec-fetch-site": "none",
          "content-type": "application/json",
        },
      },
    };
    expect(sentinel.evaluate(googleTelemetry)).toMatchObject({
      effect: "allow",
      source: "default",
      reason: expect.stringContaining("telemetry"),
    });

    const baiduTelemetry: SentinelAction = {
      kind: "http",
      target: "mbd.baidu.com",
      method: "POST",
      path: "/ztbox",
      client: "browser",
      params: {
        url: "https://mbd.baidu.com/ztbox",
        method: "POST",
        origin: "https://www.baidu.com",
        headers: {
          "Sec-Fetch-Mode": "no-cors",
          "Sec-Fetch-Dest": "empty",
          "Sec-Fetch-Site": "same-site",
        },
      },
    };
    expect(sentinel.evaluate(baiduTelemetry).effect).toBe("allow");

    const sameOriginFlatHeaders: SentinelAction = {
      kind: "http",
      target: "accounts.google.com",
      method: "POST",
      path: "/ListAccounts",
      client: "browser",
      params: {
        url: "https://accounts.google.com/ListAccounts",
        method: "POST",
        "sec-fetch-mode": "no-cors",
        "sec-fetch-dest": "empty",
        "sec-fetch-site": "same-origin",
      },
    };
    expect(sentinel.evaluate(sameOriginFlatHeaders).effect).toBe("allow");

    const navigateFormPost: SentinelAction = {
      kind: "http",
      target: "shop.example.com",
      method: "POST",
      path: "/checkout",
      client: "browser",
      params: {
        url: "https://shop.example.com/checkout",
        method: "POST",
        client: "browser",
        headers: {
          "sec-fetch-mode": "navigate",
          "sec-fetch-dest": "document",
          "sec-fetch-site": "same-origin",
        },
      },
    };
    expect(sentinel.evaluate(navigateFormPost).effect).toBe("ask");

    const missingHeadersPost: SentinelAction = {
      kind: "http",
      target: "shop.example.com",
      method: "POST",
      path: "/checkout",
      client: "browser",
      params: { url: "https://shop.example.com/checkout", method: "POST" },
    };
    expect(sentinel.evaluate(missingHeadersPost).effect).toBe("ask");

    const crossSiteTelemetry: SentinelAction = {
      ...googleTelemetry,
      params: {
        ...googleTelemetry.params,
        headers: {
          "sec-fetch-mode": "no-cors",
          "sec-fetch-dest": "empty",
          "sec-fetch-site": "cross-site",
        },
      },
    };
    expect(sentinel.evaluate(crossSiteTelemetry).effect).toBe("ask");

    const scriptOutbound: SentinelAction = {
      ...googleTelemetry,
      client: "script",
      params: { ...googleTelemetry.params, client: "script" },
    };
    expect(sentinel.evaluate(scriptOutbound)).toMatchObject({
      effect: "ask",
      source: "default",
      reason: expect.stringContaining("Non-whitelisted"),
    });

    // Explicit Ask/Deny rules still take precedence over the telemetry default.
    const askRule = await jsonFetch<PolicyResponse>(
      harness,
      "/api/sentinel/policies",
      {
        method: "POST",
        body: {
          name: "Ask update POST",
          effect: "ask",
          host: "update.googleapis.com",
          method: "POST",
        },
      },
    );
    expect(askRule.status).toBe(201);
    expect(sentinel.evaluate(googleTelemetry)).toMatchObject({
      effect: "ask",
      source: "rule",
      policyName: "Ask update POST",
    });

    const denyRule = await jsonFetch<PolicyResponse>(
      harness,
      "/api/sentinel/policies",
      {
        method: "POST",
        body: {
          name: "Deny update POST",
          effect: "deny",
          host: "update.googleapis.com",
          method: "POST",
        },
      },
    );
    expect(denyRule.status).toBe(201);
    expect(sentinel.evaluate(googleTelemetry)).toMatchObject({
      effect: "deny",
      source: "rule",
      policyName: "Deny update POST",
    });

    // Explicit Allow wins for normal form POSTs too.
    await jsonFetch(harness, "/api/sentinel/policies", {
      method: "POST",
      body: {
        name: "Allow shop checkout",
        effect: "allow",
        host: "shop.example.com",
        method: "POST",
        path: "/checkout",
      },
    });
    expect(sentinel.evaluate(navigateFormPost)).toMatchObject({
      effect: "allow",
      source: "rule",
    });

    // The Always ask network preset keeps interrupting even telemetry.
    harness.clock.advance(1_000);
    await jsonFetch(harness, "/api/settings/permission-presets", {
      method: "PUT",
      body: { networkDefault: "always" },
    });
    const googleFresh: SentinelAction = {
      ...googleTelemetry,
      target: "update2.googleapis.com",
      params: {
        ...googleTelemetry.params,
        headers: {
          "sec-fetch-mode": "no-cors",
          "sec-fetch-dest": "empty",
          "sec-fetch-site": "none",
        },
      },
    };
    expect(sentinel.evaluate(googleFresh)).toMatchObject({
      effect: "ask",
      source: "default",
      reason: expect.stringContaining("Always ask before network access"),
    });
  });

  it("binds explicit and remembered tool policies to target, action and exact path idempotently", async () => {
    harness = await createHarness(temp, { tools: [customAskTool] });
    const cp = harness.cp;
    const sentinel = cp.sentinel;

    const created = await jsonFetch<PolicyResponse>(
      harness,
      "/api/sentinel/policies",
      {
        method: "POST",
        body: {
          name: "Allow sandbox delete old.txt",
          effect: "allow",
          target: "Sandbox",
          action: "sandbox_delete_file",
          path: "old.txt",
        },
      },
    );
    expect(created.status).toBe(201);
    expect(created.body.policy).toMatchObject({
      target: "sandbox",
      action: "sandbox_delete_file",
      path: "old.txt",
    });
    expect(
      sentinel.evaluate({
        kind: "tool",
        target: "sandbox",
        method: "sandbox_delete_file",
        path: "old.txt",
        params: { path: "old.txt" },
        access: "write",
      }),
    ).toMatchObject({ effect: "allow", source: "rule" });
    expect(
      sentinel.evaluate({
        kind: "tool",
        target: "other",
        method: "sandbox_delete_file",
        path: "old.txt",
        params: { path: "old.txt" },
        access: "write",
      }).effect,
    ).toBe("ask");
    expect(
      sentinel.evaluate({
        kind: "tool",
        target: "sandbox",
        method: "sandbox_delete_file",
        path: "new.txt",
        params: { path: "new.txt" },
        access: "write",
      }).effect,
    ).toBe("allow");

    const updated = await jsonFetch<PolicyResponse>(
      harness,
      `/api/sentinel/policies/${created.body.policy.id}`,
      { method: "PUT", body: { target: "routine" } },
    );
    expect(updated.status).toBe(200);
    expect(updated.body.policy.target).toBe("routine");
    await jsonFetch(harness, `/api/sentinel/policies/${created.body.policy.id}`, {
      method: "DELETE",
    });

    // Legacy action-only rules without a target still match across targets.
    const legacy = await jsonFetch<PolicyResponse>(
      harness,
      "/api/sentinel/policies",
      {
        method: "POST",
        body: {
          name: "Legacy action only",
          effect: "allow",
          action: "write_thing",
          path: "docs/a.md",
        },
      },
    );
    expect(legacy.body.policy.target).toBeNull();
    expect(
      sentinel.evaluate(customAskTool.buildAction({ path: "docs/a.md" })).effect,
    ).toBe("allow");
    expect(
      sentinel.evaluate({
        kind: "tool",
        target: "other_target",
        method: "write_thing",
        path: "docs/a.md",
        params: { path: "docs/a.md" },
        access: "write",
      }).effect,
    ).toBe("allow");

    // A target-bound rule is more specific than an action-only rule.
    await jsonFetch(harness, "/api/sentinel/policies", {
      method: "POST",
      body: {
        name: "Ask action only",
        effect: "ask",
        action: "write_thing",
        path: "docs/b.md",
      },
    });
    await jsonFetch(harness, "/api/sentinel/policies", {
      method: "POST",
      body: {
        name: "Allow custom_write exact",
        effect: "allow",
        target: "custom_write",
        action: "write_thing",
        path: "docs/b.md",
      },
    });
    expect(
      sentinel.evaluate(customAskTool.buildAction({ path: "docs/b.md" })).effect,
    ).toBe("allow");
    expect(
      sentinel.evaluate({
        kind: "tool",
        target: "other_target",
        method: "write_thing",
        path: "docs/b.md",
        params: { path: "docs/b.md" },
        access: "write",
      }).effect,
    ).toBe("ask");

    // Remembered tool rules bind target + action + exact path, dedupe safely and reject wildcards.
    const action = customAskTool.buildAction({ path: "docs/c.md" });
    const remembered = sentinel.policies.rememberAllowRule(action);
    expect(remembered).toMatchObject({
      effect: "allow",
      target: "custom_write",
      action: "write_thing",
      path: "docs/c.md",
      host: null,
    });
    const repeated = sentinel.policies.rememberAllowRule(action);
    expect(repeated.id).toBe(remembered.id);
    expect(
      sentinel.policies
        .list()
        .filter(
          (policy) =>
            policy.target === "custom_write" &&
            policy.action === "write_thing" &&
            policy.path === "docs/c.md",
        ),
    ).toHaveLength(1);

    const otherTarget = sentinel.policies.rememberAllowRule({
      kind: "tool",
      target: "second_write",
      method: "write_thing",
      path: "docs/c.md",
      params: { path: "docs/c.md" },
      access: "write",
    });
    expect(otherTarget.id).not.toBe(remembered.id);
    expect(otherTarget.target).toBe("second_write");
    expect(
      sentinel.evaluate({
        kind: "tool",
        target: "other_target",
        method: "write_thing",
        path: "docs/c.md",
        params: { path: "docs/c.md" },
        access: "write",
      }).effect,
    ).toBe("ask");

    expect(() =>
      sentinel.policies.rememberAllowRule({
        kind: "tool",
        target: "custom_write",
        method: "write_thing",
        path: "docs/*.md",
        params: { path: "docs/*.md" },
        access: "write",
      }),
    ).toThrow(/exact path without wildcards/);

    const targetOnly = await jsonFetch<PolicyResponse>(
      harness,
      "/api/sentinel/policies",
      {
        method: "POST",
        body: { name: "Target only", effect: "ask", target: "sandbox" },
      },
    );
    expect(targetOnly.status).toBe(201);
    const noConstraints = await jsonFetch<{ error: { code: string } }>(
      harness,
      "/api/sentinel/policies",
      { method: "POST", body: { name: "Empty", effect: "allow" } },
    );
    expect(noConstraints.status).toBe(400);
  });

  it("creates task-scoped approved_task decisions that match editedParams only within the same Run", async () => {
    harness = await createHarness(temp, { tools: [customAskTool] });
    const cp = harness.cp;
    addRun(cp, "run-task");
    addRun(cp, "run-other");

    const originalAction = customAskTool.buildAction({ path: "docs/original.md" });
    const approval = cp.sentinel.approvals.create({
      runId: "run-task",
      threadId: "main",
      toolCallId: "call-task-edit",
      toolName: "custom_ask",
      action: originalAction,
      createdAt: 1_000,
      expiresAt: Date.parse("2027-01-01T00:00:00.000Z"),
    });
    const decided = cp.chat.decideApproval(approval.id, {
      action: "edit_approve",
      params: { path: "docs/edited.md", note: "scoped" },
      scope: "task",
    });
    expect(decided).toMatchObject({
      status: "edited",
      decisionKind: "approved_task",
      decisionScope: "task",
      remember: true,
      policyId: null,
      editedParams: { path: "docs/edited.md", note: "scoped" },
    });
    const history = await jsonFetch<ApprovalListResponse>(
      harness,
      "/api/approvals?status=approved_task",
    );
    expect(history.body.approvals.map((item) => item.id)).toEqual([approval.id]);

    const editedAction = customAskTool.buildAction({ path: "docs/edited.md" });
    expect(cp.sentinel.evaluate(editedAction, { runId: "run-task" })).toMatchObject({
      effect: "allow",
      reason: expect.stringContaining("Task-scoped approval"),
    });
    expect(cp.sentinel.evaluate(originalAction, { runId: "run-task" }).effect).toBe(
      "ask",
    );
    expect(cp.sentinel.evaluate(editedAction, { runId: "run-other" }).effect).toBe(
      "ask",
    );
    expect(
      cp.sentinel.evaluate(
        customAskTool.buildAction({ path: "docs/later.md" }),
        { runId: "run-task" },
      ).effect,
    ).toBe("ask");
    expect(
      cp.sentinel.evaluate(
        {
          kind: "tool",
          target: "other_target",
          method: "write_thing",
          path: "docs/edited.md",
          params: { path: "docs/edited.md" },
          access: "write",
        },
        { runId: "run-task" },
      ).effect,
    ).toBe("ask");
    expect(
      cp.sentinel.evaluate(editedAction, { runId: "run-task" }).source,
    ).toBe("default");
  });

  it("revokes site-scoped allow policies with an audit entry", async () => {
    harness = await createHarness(temp);
    const cp = harness.cp;
    addRun(cp, "run-site-revoke");
    const action: SentinelAction = {
      kind: "http",
      target: "site.example.com",
      method: "POST",
      path: "/submit",
      params: { url: "https://site.example.com/submit", method: "POST" },
    };
    const approval = cp.sentinel.approvals.create({
      runId: "run-site-revoke",
      threadId: "main",
      toolCallId: "call-site-revoke",
      toolName: "web_request",
      action,
      createdAt: 1_000,
      expiresAt: Date.parse("2027-01-01T00:00:00.000Z"),
    });
    const decided = cp.chat.decideApproval(approval.id, {
      action: "approve",
      scope: "site",
    });
    expect(decided).toMatchObject({
      status: "approved",
      decisionKind: "approved_site",
      decisionScope: "site",
    });
    expect(decided.policyId).toBeTruthy();
    const policy = cp.sentinel.policies.get(decided.policyId!);
    expect(policy).toMatchObject({ effect: "allow", host: "site.example.com" });
    expect(cp.sentinel.evaluate(action).effect).toBe("allow");

    const revoked = await jsonFetch<ApprovalRevokeResponse>(
      harness,
      `/api/approvals/${approval.id}/revoke`,
      { method: "POST" },
    );
    expect(revoked.status).toBe(200);
    expect(revoked.body).toMatchObject({
      policyId: decided.policyId,
      revoked: true,
      approval: {
        id: approval.id,
        policyId: decided.policyId,
        policyRevoked: true,
      },
    });
    expect(cp.sentinel.policies.get(decided.policyId!)).toBeNull();
    expect(cp.sentinel.evaluate(action).effect).toBe("ask");

    const audit = await jsonFetch<AuditLogListResponse>(
      harness,
      "/api/sentinel/audit",
    );
    const revocationEntry = audit.body.entries.find(
      (entry) =>
        entry.policyId === decided.policyId &&
        entry.approvalId === approval.id,
    );
    expect(revocationEntry).toMatchObject({
      decision: "deny",
      source: "rule",
      reason: expect.stringContaining("revoked"),
    });
  });

  it("reuses the persistent site policy across repeated site-scoped approvals", async () => {
    harness = await createHarness(temp);
    const cp = harness.cp;
    addRun(cp, "run-site-1");
    addRun(cp, "run-site-2");
    const action: SentinelAction = {
      kind: "http",
      target: "repeat.example.com",
      method: "POST",
      path: "/submit",
      params: { url: "https://repeat.example.com/submit", method: "POST" },
    };
    const firstApproval = cp.sentinel.approvals.create({
      runId: "run-site-1",
      threadId: "main",
      toolCallId: "call-site-1",
      toolName: "web_request",
      action,
      createdAt: 1_000,
      expiresAt: Date.parse("2027-01-01T00:00:00.000Z"),
    });
    const first = cp.chat.decideApproval(firstApproval.id, {
      action: "approve",
      scope: "site",
    });
    const secondApproval = cp.sentinel.approvals.create({
      runId: "run-site-2",
      threadId: "main",
      toolCallId: "call-site-2",
      toolName: "web_request",
      action,
      createdAt: 1_100,
      expiresAt: Date.parse("2027-01-01T00:00:00.000Z"),
    });
    const second = cp.chat.decideApproval(secondApproval.id, {
      action: "approve",
      scope: "site",
    });
    expect(first.policyId).toBeTruthy();
    expect(second.policyId).toBe(first.policyId);
    expect(
      cp.sentinel.policies
        .list()
        .filter((policy) => policy.host === "repeat.example.com"),
    ).toHaveLength(1);
    expect(cp.sentinel.evaluate(action).effect).toBe("allow");
  });
});
