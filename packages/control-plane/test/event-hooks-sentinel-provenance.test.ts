import { afterEach, describe, expect, it } from "vitest";
import {
  EVENT_HOOK_FETCH_TOOL_NAME,
  EVENT_HOOK_POLICY_DOMAIN,
  MAIN_THREAD_ID,
  approvalDecisionRequestSchema,
  type ApprovalResponse,
} from "@muse/shared";
import { openDatabase, type DatabaseHandle } from "../src/db/client.js";
import { routines, runs, threads } from "../src/db/schema.js";
import { evaluatePolicy } from "../src/sentinel/policy.js";
import { SentinelService } from "../src/sentinel/service.js";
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
import {
  ScriptedLlmGateway,
  streamText,
  streamToolCalls,
} from "./scripted-gateway.js";
import { createFakeClock, createGmailTool } from "./sentinel-helpers.js";

describe("Sentinel tool.hooks policy, approval provenance, and one-click deny", () => {
  const handles: DatabaseHandle[] = [];
  let temp: TempDir | null = null;
  let server: RunningServer | null = null;
  let cp: ControlPlane | null = null;

  afterEach(async () => {
    while (handles.length > 0) {
      handles.pop()!.close();
    }
    if (server) {
      await server.close();
      server = null;
    }
    if (cp) {
      cp.close();
      cp = null;
    }
    if (temp) {
      await temp.cleanup();
      temp = null;
    }
  });

  function createSentinel() {
    const handle = openDatabase({ dbPath: ":memory:" });
    handles.push(handle);
    const clock = createFakeClock("2026-05-01T10:00:00.000Z");
    const sentinel = new SentinelService(handle.db, { clock: clock.clock });
    return { handle, clock, sentinel };
  }

  it("requires approval by default for Event Hook HTTP fetches (client: hook) and allows site/exact policies", () => {
    const action = {
      kind: "http" as const,
      target: "api.bilibili.com",
      method: "GET",
      path: "/x/web-interface/nav",
      params: {
        url: "https://api.bilibili.com/x/web-interface/nav",
        operation: "event_hook",
        policyDomain: EVENT_HOOK_POLICY_DOMAIN,
      },
      access: "read" as const,
      client: "hook" as const,
    };

    const defaultDec = evaluatePolicy(action, []);
    expect(defaultDec.effect).toBe("ask");
    expect(defaultDec.reasonCode).toBe("hook_http_requires_approval");

    const { sentinel } = createSentinel();
    sentinel.policies.rememberSiteAllowRule("api.bilibili.com");
    const allowedBySite = evaluatePolicy(action, sentinel.policies.list());
    expect(allowedBySite.effect).toBe("allow");

    sentinel.policies.create({
      name: "Block bilibili",
      effect: "deny",
      host: "api.bilibili.com",
    });
    const denied = evaluatePolicy(action, sentinel.policies.list());
    expect(denied.effect).toBe("deny");

    const manageToolDecision = evaluatePolicy(
      {
        kind: "tool",
        target: "event_hook",
        method: "create",
        params: { name: "Bilibili watch" },
        access: "write",
      },
      [],
    );
    expect(manageToolDecision.effect).toBe("allow");
    expect(manageToolDecision.reasonCode).toBe("event_hook_tools_allowed");

    const scriptAction = {
      kind: "tool" as const,
      target: "event_hook_script",
      method: "event_hook_script",
      path: "hooks/scripts/check_price.py",
      params: {
        hookId: "hook-script-1",
        eventHookId: "hook-script-1",
        scriptPath: "hooks/scripts/check_price.py",
        scriptCommand: "python3",
      },
      access: "write" as const,
      client: "hook" as const,
    };
    const defaultScriptDec = evaluatePolicy(scriptAction, []);
    expect(defaultScriptDec.effect).toBe("ask");
    expect(defaultScriptDec.reasonCode).toBe("hook_http_requires_approval");

    const allowScriptRule = sentinel.policies.create({
      name: "Allow check_price script",
      effect: "allow",
      target: "event_hook_script",
      path: "hooks/scripts/check_price.py",
    });
    expect(evaluatePolicy(scriptAction, sentinel.policies.list()).effect).toBe("allow");
    expect(
      evaluatePolicy(
        { ...scriptAction, path: "hooks/scripts/other.py" },
        sentinel.policies.list(),
      ).effect,
    ).toBe("ask");
    sentinel.policies.delete(allowScriptRule.id);
  });

  it("projects Event Hook provenance, policyDomain tool.hooks, and contextual scheduled-task copy onto ApprovalDto", () => {
    const { sentinel, clock } = createSentinel();
    const now = clock.nowMs();

    const created = sentinel.approvals.create({
      runId: null,
      threadId: MAIN_THREAD_ID,
      toolCallId: null,
      toolName: EVENT_HOOK_FETCH_TOOL_NAME,
      action: {
        kind: "http",
        target: "api.bilibili.com",
        method: "GET",
        path: "/x/web-interface/nav",
        params: {
          url: "https://api.bilibili.com/x/web-interface/nav",
          operation: "event_hook",
          policyDomain: EVENT_HOOK_POLICY_DOMAIN,
        },
        access: "read",
        client: "hook",
      },
      policyDomain: EVENT_HOOK_POLICY_DOMAIN,
      sourceKind: "event_hook",
      sourceId: "hook-bili-15049360",
      sourceName: "Event Hook: bilibili 15049360 Watch",
      createdAt: now,
      expiresAt: now + 60_000,
    });

    expect(created.policyDomain).toBe("tool.hooks");
    expect(created.sourceKind).toBe("event_hook");
    expect(created.sourceId).toBe("hook-bili-15049360");
    expect(created.sourceName).toBe("Event Hook: bilibili 15049360 Watch");
    expect(created.humanTitle).toBe("允许 Muse 访问网页来完成这项定时任务？");
    expect(created.humanDescription).toContain("Event Hook: bilibili 15049360 Watch");

    const loaded = sentinel.approvals.get(created.id);
    expect(loaded).toMatchObject({
      policyDomain: "tool.hooks",
      sourceKind: "event_hook",
      sourceId: "hook-bili-15049360",
      sourceName: "Event Hook: bilibili 15049360 Watch",
    });
  });

  it("auto-resolves Routine provenance from runId when callers omit explicit source metadata", () => {
    const { handle, sentinel, clock } = createSentinel();
    const now = clock.nowMs();

    handle.db
      .insert(threads)
      .values({
        id: MAIN_THREAD_ID,
        kind: "main",
        title: "Main Chat",
        createdAt: now,
        updatedAt: now,
      })
      .run();
    handle.db
      .insert(routines)
      .values({
        id: "routine-morning-brief",
        name: "每日早报巡检",
        scheduleType: "cron",
        cronExpression: "0 8 * * *",
        instruction: "Fetch morning news",
        threadId: MAIN_THREAD_ID,
        enabled: true,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    handle.db
      .insert(runs)
      .values({
        id: "run-from-routine",
        threadId: MAIN_THREAD_ID,
        status: "running",
        title: "每日早报巡检",
        routineId: "routine-morning-brief",
        runKind: "routine",
        createdAt: now,
      })
      .run();

    const approval = sentinel.approvals.create({
      runId: "run-from-routine",
      threadId: MAIN_THREAD_ID,
      toolCallId: "call-1",
      toolName: "web_fetch",
      action: {
        kind: "http",
        target: "news.example.com",
        method: "GET",
        path: "/latest",
        params: { url: "https://news.example.com/latest", operation: "web_fetch" },
        access: "read",
      },
      createdAt: now,
      expiresAt: now + 60_000,
    });

    expect(approval.sourceKind).toBe("routine");
    expect(approval.sourceId).toBe("routine-morning-brief");
    expect(approval.sourceName).toBe("每日早报巡检");
    expect(approval.policyDomain).toBe("tool.web");
    expect(approval.humanTitle).toBe("允许 Muse 访问网页来完成这项定时任务？");
    expect(approval.humanDescription).toContain("每日早报巡检");
  });

  it("supports one-click deny without feedback while preserving optional custom feedback", async () => {
    expect(approvalDecisionRequestSchema.safeParse({ action: "deny" }).success).toBe(true);
    expect(
      approvalDecisionRequestSchema.safeParse({ action: "deny", feedback: "   " }).success,
    ).toBe(false);
    expect(
      approvalDecisionRequestSchema.safeParse({
        action: "deny",
        feedback: "Stop right there",
      }).success,
    ).toBe(true);

    temp = await createTempDir("event-hooks-sentinel");
    const clock = createFakeClock("2026-05-01T10:00:00.000Z");
    const emailCall = {
      id: "call_deny_one_click",
      name: "gmail_send_email",
      input: {
        to: "boss@example.com",
        subject: "Status",
        body: "Hello",
      },
    };
    const recorder = { calls: [] as Array<Record<string, unknown>> };
    const tool = createGmailTool(recorder);
    const gateway = new ScriptedLlmGateway();
    gateway.enqueue(
      streamToolCalls([emailCall]),
      streamText(["Understood, I did not send the email."]),
    );
    cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      clock: clock.clock,
      llmGateway: gateway,
      tools: [tool],
      approvalTimeoutMs: 60_000,
      approvalSweepIntervalMs: 0,
      routineSweepIntervalMs: 0,
      heartbeatSweepIntervalMs: 0,
    });
    server = await startHttpServer(cp.app);
    const setupRes = await fetch(`${server.url}/api/auth/setup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
    });
    const cookie = sessionCookieFrom(setupRes);
    await fetch(`${server.url}/api/settings/models/providers/anthropic`, {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ apiKey: "sk-ant-test-key-4321" }),
    });
    await fetch(`${server.url}/api/settings/models/routes/reasoning`, {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        provider: "anthropic",
        model: "claude-sonnet-4-5",
      }),
    });

    const sendRes = await fetch(`${server.url}/api/threads/main/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ content: "Send status email" }),
    });
    expect(sendRes.status).toBe(201);

    const sendBody = await readJson<{ run: { id: string } }>(sendRes);

    const pending = await new Promise<string>((resolve, reject) => {
      const deadline = Date.now() + 5_000;
      const poll = () => {
        const list = cp!.sentinel.listApprovals({ status: "pending" });
        if (list.length > 0) return resolve(list[0]!.id);
        if (Date.now() > deadline) return reject(new Error("Timed out waiting for approval"));
        setTimeout(poll, 15);
      };
      poll();
    });

    const denyRes = await fetch(
      `${server.url}/api/approvals/${pending}/decision`,
      {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ action: "deny" }),
      },
    );
    expect(denyRes.status).toBe(200);
    const body = await readJson<ApprovalResponse>(denyRes);
    expect(body.approval.status).toBe("denied");
    expect(body.approval.feedback).toBeNull();
    expect(recorder.calls).toHaveLength(0);

    await new Promise<void>((resolve, reject) => {
      const deadline = Date.now() + 5_000;
      const poll = () => {
        const run = cp!.chat.getRun(sendBody.run.id);
        if (run && run.status === "completed") return resolve();
        if (Date.now() > deadline) return reject(new Error("Timed out waiting for run completion"));
        setTimeout(poll, 15);
      };
      poll();
    });
  });
});
