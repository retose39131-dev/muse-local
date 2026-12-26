import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  MAX_ACTIVITY_SUMMARY_LENGTH,
  MAX_ACTIVITY_TITLE_DISPLAY_LENGTH,
  type ActivitiesResponse,
  type AuditLogListResponse,
  type PolicyResponse,
  type RunDetailResponse,
  type RunDto,
  type SendMessageResponse,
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
import { ScriptedLlmGateway, streamText } from "./scripted-gateway.js";
import { createFakeClock, type FakeClock } from "./sentinel-helpers.js";

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
  clock: FakeClock;
  gateway: ScriptedLlmGateway;
}

async function putJson(
  baseUrl: string,
  cookie: string,
  path: string,
  body: unknown,
): Promise<void> {
  const response = await fetch(`${baseUrl}${path}`, {
    method: "PUT",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(200);
}

async function createHarness(
  temp: TempDir,
  options: { withModel?: boolean } = {},
): Promise<Harness> {
  const clock = createFakeClock("2026-05-20T08:30:00.000Z");
  const gateway = new ScriptedLlmGateway();
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    clock: clock.clock,
    llmGateway: gateway,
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
  if (options.withModel) {
    await putJson(server.url, cookie, "/api/settings/models/providers/anthropic", {
      apiKey: "sk-ant-test-key-4321",
    });
    await putJson(server.url, cookie, "/api/settings/models/routes/reasoning", {
      provider: "anthropic",
      model: "claude-sonnet-4-5",
    });
    await putJson(server.url, cookie, "/api/settings/memory", {
      autoExtract: false,
    });
  }
  return { cp, server, cookie, clock, gateway };
}

async function waitUntil<T>(
  check: () => Promise<T | null | undefined | false> | T | null | undefined | false,
  timeoutMs = 5_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last: unknown;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      last = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  throw new Error(`Timed out waiting for condition: ${String(last ?? "")}`);
}

async function waitForStatus(
  harness: Harness,
  runId: string,
  status: RunDto["status"],
): Promise<RunDto> {
  return waitUntil(async () => {
    const response = await fetch(
      `${harness.server.url}/api/runs/${runId}`,
      { headers: { cookie: harness.cookie } },
    );
    expect(response.status).toBe(200);
    const run = await readJson<RunDto>(response);
    return run.status === status ? run : null;
  });
}

describe("Ticket 01 QA closure: activity summaries and Sentinel reason codes", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket01-qa-closure");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("normalizes legacy Activity titles and backfills a concise single-line summary through the API", async () => {
    harness = await createHarness(temp);
    harness.cp.chat.ensureMainThread();
    const now = harness.clock.nowMs();
    const rawPrompt =
      "帮我整理 Apple Pay 礼品卡清单，并且核对所有补货链接、优惠码、各商店库存与价格，最后把结果发布到资源库，同时把重点摘要告诉主人。";
    const legacyTitle =
      "主聊天只做分诊（triage）。规则：1) 新话题第 1 轮先在主聊天确认；2) 若预计要聊超过 2 轮、要动手做活、或要产出文件/视频/页面，则由我自动新建一个旁聊，把上下文带过去继续，主聊天只保留一行迁移标题。";
    const longSummary =
      "已存入长期记忆（规则类，已固定）✅ 以后我按这个处理：\n- 新话题第 1 轮留在主聊天确认\n- 判断要聊超过 2 轮 / 要动手做活 / 要出文件、视频、页面 → 自动建旁聊\n- 一句话的小事、等不起的活 → 留在主聊天\n- 主人说「就在这聊」→ 不迁移\n这是很长很长的补充说明，确保超过一百六十个字符的截断边界测试能够覆盖历史原始消息截断问题，避免直接把整段原始内容暴露到活动列表里造成阅读负担和泄露隐私风险，继续补充文字直到足够长，嗯还需要再多写一些内容才能超过边界条件，这样测试更有说服力。";
    const insertMessage = harness.cp.sqlite
      .prepare(
        "INSERT INTO messages (thread_id, role, content, status, created_at, updated_at) VALUES ('main', 'owner', ?, 'complete', ?, ?) RETURNING id",
      )
      .get(rawPrompt, now, now) as { id: number };
    harness.cp.sqlite
      .prepare(
        "INSERT INTO runs (id, thread_id, status, title, activity_summary, summary, trigger_message_id, run_kind, created_at, completed_at) VALUES (?, 'main', 'completed', ?, NULL, ?, ?, 'chat', ?, ?)",
      )
      .run(
        "legacy-run",
        legacyTitle,
        longSummary,
        insertMessage.id,
        now,
        now + 1_000,
      );
    const longOwnerPrompt =
      "请帮我整理所有商店的 Apple Pay 礼品卡清单，核对补货链接、优惠码、库存、价格和限购数量，随后把结果发布到资源库并给出一份简洁的中文总结，同时标记出需要主人确认的高风险操作。";
    const rawSummaryMessage = harness.cp.sqlite
      .prepare(
        "INSERT INTO messages (thread_id, role, content, status, created_at, updated_at) VALUES ('main', 'owner', ?, 'complete', ?, ?) RETURNING id",
      )
      .get(longOwnerPrompt, now, now) as { id: number };
    harness.cp.sqlite
      .prepare(
        "INSERT INTO runs (id, thread_id, status, title, activity_summary, summary, trigger_message_id, run_kind, created_at, completed_at) VALUES (?, 'main', 'completed', ?, ?, ?, ?, 'chat', ?, ?)",
      )
      .run(
        "legacy-raw-summary",
        "整理礼品卡清单",
        `${longOwnerPrompt.slice(0, 100)}…`,
        "已完成清单整理并同步到资源库。",
        rawSummaryMessage.id,
        now + 2_000,
        now + 3_000,
      );
    harness.cp.sqlite
      .prepare(
        "INSERT INTO runs (id, thread_id, status, title, activity_summary, summary, trigger_message_id, run_kind, created_at, completed_at) VALUES (?, 'main', 'completed', ?, NULL, ?, NULL, 'chat', ?, ?)",
      )
      .run(
        "legacy-no-trigger",
        "1. 帮我整理 Apple Pay 礼品卡清单，并核对所有补货链接与库存。",
        "已整理并核对完成。",
        now + 4_000,
        now + 5_000,
      );

    const activitiesResponse = await fetch(
      `${harness.server.url}/api/activities`,
      { headers: { cookie: harness.cookie } },
    );
    expect(activitiesResponse.status).toBe(200);
    const activities = await readJson<ActivitiesResponse>(activitiesResponse);
    const activity = activities.groups
      .flatMap((group) => group.activities)
      .find((item) => item.runId === "legacy-run");
    expect(activity).toBeDefined();
    expect(activity?.title).not.toBe(legacyTitle);
    expect(Array.from(activity?.title ?? "").length).toBeLessThanOrEqual(
      MAX_ACTIVITY_TITLE_DISPLAY_LENGTH,
    );
    expect(activity?.title).not.toContain("\n");
    expect(activity?.title).toContain("整理");
    expect(activity?.activitySummary).toBeTruthy();
    expect(activity?.activitySummary).not.toBe(longSummary);
    expect(activity?.activitySummary).not.toContain("\n");
    expect(Array.from(activity?.activitySummary ?? "").length).toBeLessThanOrEqual(
      MAX_ACTIVITY_SUMMARY_LENGTH,
    );
    expect(activity?.activitySummary).toContain("已存入长期记忆");

    const detailResponse = await fetch(
      `${harness.server.url}/api/runs/legacy-run/detail`,
      { headers: { cookie: harness.cookie } },
    );
    expect(detailResponse.status).toBe(200);
    const detail = await readJson<RunDetailResponse>(detailResponse);
    expect(detail.title).toBe(activity?.title);
    expect(detail.activitySummary).toBe(activity?.activitySummary);
    expect(detail.run.title).toBe(activity?.title);
    expect(detail.run.activitySummary).toBe(activity?.activitySummary);

    const rawSummaryActivity = activities.groups
      .flatMap((group) => group.activities)
      .find((item) => item.runId === "legacy-raw-summary");
    expect(rawSummaryActivity?.activitySummary).toBe(
      "已完成清单整理并同步到资源库。",
    );
    expect(rawSummaryActivity?.activitySummary).not.toContain("Apple Pay 礼品卡清单");

    const noTriggerActivity = activities.groups
      .flatMap((group) => group.activities)
      .find((item) => item.runId === "legacy-no-trigger");
    expect(noTriggerActivity?.title.startsWith("整理")).toBe(true);
    expect(noTriggerActivity?.title).not.toContain("1. ");
    expect(Array.from(noTriggerActivity?.title ?? "").length).toBeLessThanOrEqual(
      MAX_ACTIVITY_TITLE_DISPLAY_LENGTH,
    );
    expect(noTriggerActivity?.activitySummary).toBe("已整理并核对完成。");
  });

  it("writes a concise Chinese title and one-line activitySummary when a new Run completes", async () => {
    harness = await createHarness(temp, { withModel: true });
    harness.gateway.enqueue(
      streamText(["已经为你整理好清单并发布到资源库。"], {
        usage: { inputTokens: 12, outputTokens: 6 },
      }),
    );
    const rawPrompt =
      "请帮我整理一下 Apple Pay 礼品卡清单，并且核对所有补货链接、优惠码、各商店库存与价格，最后把结果发布到资源库。";
    const sentResponse = await fetch(
      `${harness.server.url}/api/threads/main/messages`,
      {
        method: "POST",
        headers: { cookie: harness.cookie, "content-type": "application/json" },
        body: JSON.stringify({ content: rawPrompt }),
      },
    );
    expect(sentResponse.status).toBe(201);
    const sent = await readJson<SendMessageResponse>(sentResponse);
    await waitForStatus(harness, sent.run.id, "completed");
    await harness.cp.chat.waitForActivitySummaries();

    const runResponse = await fetch(
      `${harness.server.url}/api/runs/${sent.run.id}`,
      { headers: { cookie: harness.cookie } },
    );
    const run = await readJson<RunDto>(runResponse);
    expect(run.title).not.toBe(rawPrompt);
    expect(Array.from(run.title).length).toBeLessThanOrEqual(
      MAX_ACTIVITY_TITLE_DISPLAY_LENGTH,
    );
    expect(run.title).toContain("整理");
    expect(run.activitySummary).toBeTruthy();
    expect(run.activitySummary).not.toBe(rawPrompt);
    expect(run.activitySummary).not.toContain("\n");
    expect(Array.from(run.activitySummary ?? "").length).toBeLessThanOrEqual(
      MAX_ACTIVITY_SUMMARY_LENGTH,
    );

    const activitiesResponse = await fetch(
      `${harness.server.url}/api/activities`,
      { headers: { cookie: harness.cookie } },
    );
    const activities = await readJson<ActivitiesResponse>(activitiesResponse);
    const activity = activities.groups
      .flatMap((group) => group.activities)
      .find((item) => item.runId === sent.run.id);
    expect(activity).toMatchObject({
      title: run.title,
      activitySummary: run.activitySummary,
    });
  });

  it("persists structured Sentinel reason codes while keeping legacy audit rows readable", async () => {
    harness = await createHarness(temp);
    const sentinel = harness.cp.sentinel;
    const context = {
      threadId: "main",
      runId: "run-audit-1",
      toolCallId: "call-1",
      toolName: "memory_save",
      createdAt: harness.clock.nowMs(),
    };

    const defaultEvaluation = sentinel.evaluateAndAudit(
      { kind: "tool", target: "memory", method: "memory_save", params: {} },
      context,
    );
    expect(defaultEvaluation.decision).toMatchObject({
      effect: "allow",
      source: "default",
      reason: "Default: Built-in memory tools are allowed",
      reasonCode: "builtin_tools_allowed",
      reasonParams: { target: "memory" },
    });
    expect(defaultEvaluation.audit).toMatchObject({
      reason: "Default: Built-in memory tools are allowed",
      reasonCode: "builtin_tools_allowed",
      reasonParams: { target: "memory" },
    });

    const policyResponse = await fetch(
      `${harness.server.url}/api/sentinel/policies`,
      {
        method: "POST",
        headers: { cookie: harness.cookie, "content-type": "application/json" },
        body: JSON.stringify({
          name: "Allow example host",
          effect: "allow",
          host: "example.com",
        }),
      },
    );
    expect(policyResponse.status).toBe(201);
    await readJson<PolicyResponse>(policyResponse);
    const ruleEvaluation = sentinel.evaluateAndAudit(
      {
        kind: "http",
        target: "example.com",
        method: "GET",
        path: "/",
        params: {},
      },
      { ...context, toolCallId: "call-2", toolName: "web_fetch" },
    );
    expect(ruleEvaluation.decision).toMatchObject({
      effect: "allow",
      source: "rule",
      reason: 'Allow rule "Allow example host" matched',
      reasonCode: "rule_allow_matched",
      reasonParams: { policyName: "Allow example host" },
    });

    const riskEvaluation = sentinel.evaluate({
      kind: "tool",
      target: "browser",
      method: "browser_fill_credential",
      params: { credentialId: "c1" },
    });
    expect(riskEvaluation).toMatchObject({
      effect: "ask",
      reasonCode: "sensitive_write_always_requires_approval",
      reasonParams: { category: "credential_fill" },
    });

    harness.cp.sqlite
      .prepare(
        "INSERT INTO sentinel_audit_logs (created_at, action_kind, target, method, params, decision, source, reason) VALUES (?, 'tool', 'memory', 'memory_save', '{}', 'allow', 'default', ?)",
      )
      .run(
        harness.clock.nowMs() + 1_000,
        "Default: Built-in memory tools are allowed",
      );

    const auditResponse = await fetch(
      `${harness.server.url}/api/sentinel/audit`,
      { headers: { cookie: harness.cookie } },
    );
    expect(auditResponse.status).toBe(200);
    const audit = await readJson<AuditLogListResponse>(auditResponse);
    expect(audit.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          reason: "Default: Built-in memory tools are allowed",
          reasonCode: "builtin_tools_allowed",
          reasonParams: { target: "memory" },
        }),
        expect.objectContaining({
          reason: 'Allow rule "Allow example host" matched',
          reasonCode: "rule_allow_matched",
          reasonParams: { policyName: "Allow example host" },
        }),
        expect.objectContaining({
          reason: "Default: Built-in memory tools are allowed",
          reasonCode: null,
          reasonParams: null,
          runId: null,
        }),
      ]),
    );
  });
});
