import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  AuditLogEntryDto,
  OwnerSettingsResponse,
  ThreadDto,
} from "@muse/shared";
import { LocaleProvider } from "../src/lib/i18n";
import { AssistantDrawer } from "../src/components/assistant-drawer";
import { CommandPalette } from "../src/components/command-palette";
import { TaskDetailModal } from "../src/components/task-detail-modal";
import { SentinelView } from "../src/components/views/sentinel-view";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function renderLocale(node: React.ReactNode) {
  return render(<LocaleProvider>{node}</LocaleProvider>);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("Ticket 01 QA closure", () => {
  it("renders legacy Activity records with a concise title and single-line summary", async () => {
    const longRawTitle =
      "主聊天只做分诊（triage）。规则：1) 新话题第 1 轮先在主聊天确认；2) 若预计要聊超过 2 轮、要动手做活、或要产出文件/视频/页面，则由我自动新建一个旁聊，把上下文带过去继续，主聊天只保留一行迁移标题。";
    const longSummary =
      "已存入长期记忆（规则类，已固定）✅ 以后我按这个处理：\n- 新话题第 1 轮留在主聊天确认\n- 判断要聊超过 2 轮 / 要动手做活 / 要出文件、视频、页面 → 自动建旁聊\n- 一句话的小事、等不起的活 → 留在主聊天\n- 主人说「就在这聊」→ 不迁移\n这是很长很长的补充说明，确保超过一百六十个字符的截断边界测试能够覆盖历史原始消息截断问题，避免直接把整段原始内容暴露到活动列表里造成阅读负担和泄露隐私风险，继续补充文字直到足够长，嗯还需要再多写一些内容才能超过边界条件，这样测试更有说服力。";
    const profile = {
      name: "Phoenix",
      locale: "zh-CN",
      avatar: { kind: "preset", preset: "phoenix", url: null },
      updatedAt: "2026-05-20T10:00:00.000Z",
    };
    vi.stubGlobal("WebSocket", undefined);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/assistant/status") {
          return jsonResponse({
            status: "connected",
            profile,
            activeRunCount: 0,
            pendingApprovalCount: 0,
            updatedAt: profile.updatedAt,
          });
        }
        if (url === "/api/routines") return jsonResponse({ routines: [] });
        if (url.startsWith("/api/activities")) {
          return jsonResponse({
            groups: [
              {
                date: "2026-05-20",
                activities: [
                  {
                    runId: "legacy-run",
                    threadId: "main",
                    threadTitle: "主聊天",
                    title: longRawTitle,
                    activitySummary: null,
                    statusPhrase: null,
                    summary: longSummary,
                    status: "completed",
                    routineId: null,
                    runKind: "chat",
                    inputTokens: 10,
                    outputTokens: 5,
                    createdAt: "2026-05-20T11:57:00.000Z",
                    startedAt: "2026-05-20T11:56:00.000Z",
                    completedAt: "2026-05-20T11:58:00.000Z",
                  },
                ],
              },
            ],
          });
        }
        if (url === "/api/settings/owner") {
          const response: OwnerSettingsResponse = {
            timezone: "Asia/Shanghai",
            updatedAt: "2026-05-20T00:00:00.000Z",
          };
          return jsonResponse(response);
        }
        if (url === "/api/system-files") return jsonResponse({ files: [] });
        if (url === "/api/assistant/soul") {
          return jsonResponse({ soulMarkdown: "", updatedAt: profile.updatedAt });
        }
        if (url === "/api/sentinel/policies") return jsonResponse({ policies: [] });
        if (url.startsWith("/api/approvals")) return jsonResponse({ approvals: [] });
        if (url === "/api/system/overview") {
          return jsonResponse({ version: "test", sandbox: { status: "online" } });
        }
        if (url === "/api/connectors") {
          return jsonResponse({ connectors: [], permissions: {} });
        }
        if (url === "/api/connectors/mcp") return jsonResponse({ servers: [] });
        if (url.startsWith("/api/browser/state")) {
          return jsonResponse({ browser: { available: false } });
        }
        if (url === "/api/system/activity") {
          return jsonResponse({ pendingApprovals: 0, activeRuns: [] });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    renderLocale(<AssistantDrawer open onClose={() => undefined} />);
    const card = await screen.findByTestId("activity-card");
    const text = card.textContent ?? "";
    expect(text).toContain("主聊天只做分诊");
    expect(text).not.toContain("则由我自动新建一个旁聊");
    expect(text).not.toContain("\n");
    expect(text).toContain("已存入长期记忆");
    expect(text).not.toContain("这样测试更有说服力。");
    expect(Array.from(text).length).toBeLessThan(240);
  });

  it("renders legacy Task Detail title and activity summary through display normalization", async () => {
    const longRawTitle =
      "主聊天只做分诊（triage）。规则：1) 新话题第 1 轮先在主聊天确认；2) 若预计要聊超过 2 轮、要动手做活、或要产出文件/视频/页面，则由我自动新建一个旁聊，把上下文带过去继续，主聊天只保留一行迁移标题。";
    const longSummary =
      "已存入长期记忆（规则类，已固定）✅ 以后我按这个处理：\n- 新话题第 1 轮留在主聊天确认\n- 判断要聊超过 2 轮 / 要动手做活 / 要出文件、视频、页面 → 自动建旁聊\n- 一句话的小事、等不起的活 → 留在主聊天\n- 主人说「就在这聊」→ 不迁移\n这是很长很长的补充说明，确保超过一百六十个字符的截断边界测试能够覆盖历史原始消息截断问题，避免直接把整段原始内容暴露到活动列表里造成阅读负担和泄露隐私风险，继续补充文字直到足够长，嗯还需要再多写一些内容才能超过边界条件，这样测试更有说服力。";
    const detail = {
      run: {
        id: "run-legacy",
        threadId: "main",
        title: longRawTitle,
        activitySummary: longSummary,
        statusPhrase: null,
        summary: null,
        status: "completed",
        triggerMessageId: null,
        routineId: null,
        runKind: "chat",
        error: null,
        inputTokens: 0,
        outputTokens: 0,
        createdAt: "2026-05-20T11:57:00.000Z",
        startedAt: "2026-05-20T11:56:00.000Z",
        completedAt: "2026-05-20T11:58:00.000Z",
        steps: [],
      },
      runId: "run-legacy",
      threadId: "main",
      title: longRawTitle,
      activitySummary: longSummary,
      statusPhrase: null,
      summary: null,
      status: "completed",
      routineId: null,
      runKind: "chat",
      inputTokens: 0,
      outputTokens: 0,
      createdAt: "2026-05-20T11:57:00.000Z",
      startedAt: "2026-05-20T11:56:00.000Z",
      completedAt: "2026-05-20T11:58:00.000Z",
      mainSteps: [],
      subagents: [],
      artifacts: [],
      browser: null,
    };
    vi.stubGlobal("WebSocket", undefined);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === "/api/runs/run-legacy/detail") {
          return jsonResponse(detail);
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    renderLocale(<TaskDetailModal runId="run-legacy" onClose={() => undefined} />);
    const summary = await screen.findByTestId("task-detail-summary-markdown");
    const modalText = screen.getByTestId("task-detail-modal").textContent ?? "";
    expect(modalText).toContain("主聊天只做分诊");
    expect(modalText).not.toContain("则由我自动新建一个旁聊");
    expect(summary.textContent).toContain("已存入长期记忆");
    expect(summary.textContent).not.toContain("这样测试更有说服力。");
  });

  it("shows localized Main Chat in Command Palette recent and search results", async () => {
    vi.stubGlobal("WebSocket", undefined);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/artifacts") return jsonResponse({ artifacts: [] });
        if (url === "/api/goals") return jsonResponse({ goals: [] });
        if (url === "/api/system-files") return jsonResponse({ files: [] });
        if (url === "/api/memories") return jsonResponse({ memories: [] });
        if (url === "/api/routines") return jsonResponse({ routines: [] });
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    const mainThread: ThreadDto = {
      id: "main",
      kind: "main",
      title: "Main Chat",
      pinned: false,
      titleManuallySet: false,
      archived: false,
      lastReadAt: null,
      unreadCount: 0,
      createdAt: "2026-03-01T00:00:00.000Z",
      updatedAt: "2026-03-15T00:00:00.000Z",
      preview: "最新摘要",
    };
    renderLocale(
      <CommandPalette
        open
        onClose={() => undefined}
        threads={[mainThread]}
        onSelectThread={vi.fn()}
        onOpenSystemFile={vi.fn()}
        onOpenArtifact={vi.fn()}
        onOpenGoal={vi.fn()}
        onOpenRoutine={vi.fn()}
        onOpenMemory={vi.fn()}
      />,
    );
    const recent = await screen.findByTestId("command-palette-result");
    expect(recent.textContent).toContain("主聊天");
    expect(recent.textContent).not.toContain("Main Chat");

    fireEvent.change(screen.getByTestId("command-palette-input"), {
      target: { value: "主聊天" },
    });
    await waitFor(() => {
      const results = screen.getAllByTestId("command-palette-result");
      expect(results[0]?.textContent).toContain("主聊天");
      expect(results[0]?.textContent).not.toContain("Main Chat");
    });
  });

  it("localizes structured and legacy Sentinel audit reasons in Simplified Chinese", async () => {
    const baseEntry: Omit<AuditLogEntryDto, "id" | "reason" | "reasonCode" | "reasonParams"> = {
      createdAt: "2026-05-20T10:00:00.000Z",
      threadId: "main",
      runId: "run-audit",
      toolCallId: null,
      toolName: "memory_save",
      actionKind: "tool",
      target: "memory",
      method: "memory_save",
      path: null,
      params: {},
      decision: "allow",
      source: "default",
      policyId: null,
      policyName: null,
      approvalId: null,
      approvalStatus: null,
      approvalFeedback: null,
    };
    const entries: AuditLogEntryDto[] = [
      {
        ...baseEntry,
        id: 1,
        reason: "Default: Built-in memory tools are allowed",
        reasonCode: "builtin_tools_allowed",
        reasonParams: { target: "memory" },
      },
      {
        ...baseEntry,
        id: 2,
        reason: "Default: Built-in memory tools are allowed",
        reasonCode: null,
        reasonParams: null,
      },
      {
        ...baseEntry,
        id: 3,
        decision: "deny",
        source: "rule",
        actionKind: "http",
        target: "blocked.example.com",
        method: "GET",
        reason: 'Deny rule "禁止访问" matched',
        reasonCode: null,
        reasonParams: null,
      },
      {
        ...baseEntry,
        id: 4,
        actionKind: "tool",
        target: "system_file",
        method: "update_system_file",
        reason: "Default: Updating HEARTBEAT.md is allowed and audited",
        reasonCode: null,
        reasonParams: null,
      },
      {
        ...baseEntry,
        id: 5,
        decision: "ask",
        actionKind: "connector",
        target: "gmail",
        method: "send_email",
        reason:
          "Sensitive Write (email_send) requires Owner approval and cannot use Always allow",
        reasonCode: "sensitive_write_requires_approval",
        reasonParams: { category: "email_send" },
      },
      {
        ...baseEntry,
        id: 6,
        reason: "Stored legacy reason without params",
        reasonCode: "builtin_tools_allowed",
        reasonParams: null,
      },
    ];
    vi.stubGlobal("WebSocket", undefined);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/sentinel/policies") {
          return jsonResponse({ policies: [] });
        }
        if (url.startsWith("/api/sentinel/audit")) {
          return jsonResponse({ entries, total: entries.length });
        }
        if (url.startsWith("/api/approvals")) {
          return jsonResponse({ approvals: [] });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    renderLocale(<SentinelView />);
    await screen.findByTestId("audit-list");
    await waitFor(() =>
      expect(screen.getAllByTestId("audit-entry")).toHaveLength(entries.length),
    );
    const text = screen.getByTestId("audit-list").textContent ?? "";
    expect(text).toContain("默认：允许内置记忆工具");
    expect(text).toContain("拒绝规则“禁止访问”已命中");
    expect(text).toContain("默认：允许更新 HEARTBEAT.md，并记录审计");
    expect(text).toContain(
      "敏感写入（发送邮件）需要主人审批，且无法使用“始终放行”",
    );
    expect(text).not.toContain("Default:");
    expect(text).not.toContain("Deny rule");
    expect(text).not.toContain("Built-in");
    expect(text).not.toContain("Sensitive Write");
    expect(text).toContain("Stored legacy reason without params");
    expect(text).not.toContain("{target}");
  });
});
