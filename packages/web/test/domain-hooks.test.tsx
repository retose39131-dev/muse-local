import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import type { ArtifactDto } from "@muse/shared";
import { LocaleProvider } from "../src/lib/i18n";
import { useModelProviders } from "../src/hooks/use-model-providers";
import { useSentinel } from "../src/hooks/use-sentinel";
import { useConnectors } from "../src/hooks/use-connectors";
import { useMemory } from "../src/hooks/use-memory";
import { useRoutines } from "../src/hooks/use-routines";
import { emptyGoalForm, useGoals } from "../src/hooks/use-goals";
import { useUsage } from "../src/hooks/use-usage";
import { useNotifications } from "../src/hooks/use-notifications";
import { usePasskeys } from "../src/hooks/use-passkeys";
import { useLibrary } from "../src/hooks/use-library";
import { useArtifactPreview } from "../src/hooks/use-artifact-preview";
import { useFeed } from "../src/hooks/use-feed";
import { useSandboxReset } from "../src/hooks/use-sandbox-reset";
import { useCommandPalette } from "../src/hooks/use-command-palette";
import { useShellStatus } from "../src/hooks/use-shell-status";

function wrapper({ children }: { children: ReactNode }) {
  return <LocaleProvider>{children}</LocaleProvider>;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

type Route = (url: string, init: RequestInit) => Response | Promise<Response> | undefined;

function stubFetch(route: Route) {
  const calls: Array<{ method: string; url: string; body?: string }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      calls.push({
        method,
        url,
        body: typeof init?.body === "string" ? init.body : undefined,
      });
      const response = await route(url, init ?? {});
      if (!response) return jsonResponse({ error: { message: "not found" } }, 404);
      return response;
    }),
  );
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

const PROVIDER = {
  id: "anthropic",
  kind: "builtin" as const,
  label: "Anthropic",
  protocol: "anthropic" as const,
  baseUrl: null,
  configured: false,
  keyMasked: null,
  headerNames: [],
  updatedAt: null,
  models: ["claude-sonnet-4"],
  defaultModel: "claude-sonnet-4",
  supportsEmbedding: false,
};

function modelSettings(configured = false) {
  return {
    providers: [{ ...PROVIDER, configured, keyMasked: configured ? "sk-***" : null }],
    routes: {
      reasoning: { role: "reasoning", provider: null, model: null, configured: false },
      vision: { role: "vision", provider: null, model: null, configured: false },
      memory: { role: "memory", provider: null, model: null, configured: false },
    },
  };
}

describe("useModelProviders", () => {
  it("loads model settings and saves a provider key", async () => {
    let configured = false;
    const calls = stubFetch((url, init) => {
      if (url === "/api/settings/models") {
        return jsonResponse(modelSettings(configured));
      }
      if (url === "/api/settings/models/providers/anthropic" && init.method === "PUT") {
        configured = true;
        return jsonResponse({ provider: { ...PROVIDER, configured: true } });
      }
      return undefined;
    });
    const { result } = renderHook(() => useModelProviders(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.settings?.providers[0]?.id).toBe("anthropic");

    act(() => result.current.setKeyDrafts({ anthropic: "sk-test" }));
    await act(async () => {
      await result.current.handleSaveKey("anthropic");
    });
    expect(
      calls.some(
        (call) =>
          call.method === "PUT" &&
          call.url === "/api/settings/models/providers/anthropic" &&
          call.body?.includes("sk-test"),
      ),
    ).toBe(true);
    expect(result.current.notice?.kind).toBe("ok");
  });
});

describe("useSentinel", () => {
  it("loads policies and creates a policy", async () => {
    const existing = {
      id: "p1",
      name: "Existing",
      effect: "ask",
      target: null,
      connector: null,
      action: null,
      host: "example.com",
      method: null,
      path: null,
      description: null,
      enabled: true,
      priority: 1,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    let policies = [existing];
    stubFetch((url, init) => {
      if (url === "/api/sentinel/policies" && init.method === "POST") {
        const created = { ...existing, id: "p2", name: "New policy", effect: "allow" };
        policies = [...policies, created];
        return jsonResponse({ policy: created });
      }
      if (url === "/api/sentinel/policies") return jsonResponse({ policies });
      if (url.startsWith("/api/sentinel/audit")) return jsonResponse({ entries: [], total: 0 });
      if (url.startsWith("/api/approvals")) return jsonResponse({ approvals: [] });
      return undefined;
    });
    const { result } = renderHook(() => useSentinel(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.policies).toHaveLength(1);

    act(() =>
      result.current.setForm({
        name: "New policy",
        effect: "allow",
        target: "",
        connector: "",
        action: "",
        host: "example.com",
        method: "",
        path: "",
        description: "",
        enabled: true,
      }),
    );
    await act(async () => {
      await result.current.handleSubmit({ preventDefault: vi.fn() } as never);
    });
    await waitFor(() => expect(result.current.policies).toHaveLength(2));
    expect(result.current.notice?.kind).toBe("ok");
  });
});

describe("useConnectors", () => {
  it("loads connectors and updates permissions", async () => {
    const connector = {
      id: "google",
      status: "connected",
      redirectUri: "/api/connectors/google/callback",
      configured: true,
    };
    let permissions = { gmail: { read: "allow", send: "ask" } };
    stubFetch((url, init) => {
      if (url === "/api/connectors") {
        return jsonResponse({ connectors: [connector], permissions });
      }
      if (url === "/api/connectors/google/permissions" && init.method === "PUT") {
        permissions = { gmail: { read: "allow", send: "allow" } };
        return jsonResponse({ permissions });
      }
      return undefined;
    });
    const { result } = renderHook(() => useConnectors(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data?.connectors[0]?.status).toBe("connected");
    await act(async () => {
      await result.current.handlePermissionChange("gmail", "send", "allow");
    });
    expect(result.current.data?.permissions).toEqual({
      gmail: { read: "allow", send: "allow" },
    });
    expect(result.current.notice?.kind).toBe("ok");
  });
});

describe("useMemory", () => {
  it("filters, creates, pins and deletes memories", async () => {
    const m1 = {
      id: 1,
      content: "Likes coffee",
      category: "preference",
      pinned: false,
      sourceThreadId: null,
      sourceRunId: null,
      hasEmbedding: false,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    let memories = [m1];
    stubFetch((url, init) => {
      if (url.startsWith("/api/memories") && !url.includes("settings") && (init.method ?? "GET") === "GET") {
        return jsonResponse({ memories });
      }
      if (url === "/api/settings/memory") {
        return jsonResponse({
          autoExtract: false,
          embedding: { configured: false, provider: null, model: null },
        });
      }
      if (url === "/api/memories" && init.method === "POST") {
        const created = { ...m1, id: 2, content: "New fact", category: "fact" };
        memories = [created, ...memories];
        return jsonResponse({ memory: created });
      }
      if (url === "/api/memories/1" && init.method === "PUT") {
        memories = memories.map((item) =>
          item.id === 1 ? { ...item, pinned: true } : item,
        );
        return jsonResponse({ memory: memories.find((item) => item.id === 1) });
      }
      if (url === "/api/memories/1" && init.method === "DELETE") {
        memories = memories.filter((item) => item.id !== 1);
        return jsonResponse(null);
      }
      return undefined;
    });
    const { result } = renderHook(() => useMemory(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.visible).toHaveLength(1);

    act(() => result.current.setSearch("coffee"));
    expect(result.current.visible).toHaveLength(1);
    act(() => result.current.setSearch("something else"));
    expect(result.current.visible).toHaveLength(0);
    act(() => result.current.setSearch(""));

    act(() => result.current.setCreateContent("New fact"));
    act(() => result.current.setCreateCategory("fact"));
    await act(async () => {
      await result.current.handleCreate({ preventDefault: vi.fn() } as never);
    });
    expect(result.current.memories).toHaveLength(2);

    await act(async () => {
      await result.current.handleTogglePin(m1 as never);
    });
    expect(result.current.memories.find((item) => item.id === 1)?.pinned).toBe(true);

    await act(async () => {
      await result.current.handleDelete(m1 as never);
    });
    expect(result.current.memories.some((item) => item.id === 1)).toBe(false);
  });
});

describe("useRoutines", () => {
  it("loads, creates and pauses routines", async () => {
    const routine = {
      id: "r1",
      name: "Morning brief",
      cronExpression: "0 8 * * *",
      instruction: "Brief me",
      threadId: "main",
      enabled: true,
      consecutiveFailures: 0,
      failureThreshold: 3,
      pausedReason: null,
      lastRunId: null,
      lastRunAt: null,
      lastStatus: null,
      lastError: null,
      nextRunAt: "2026-01-02T08:00:00.000Z",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    let routines = [routine];
    stubFetch((url, init) => {
      if (url === "/api/routines" && init.method === "POST") {
        const created = { ...routine, id: "r2", name: "New routine" };
        routines = [created, ...routines];
        return jsonResponse({ routine: created });
      }
      if (url === "/api/routines") return jsonResponse({ routines });
      if (url.startsWith("/api/threads")) return jsonResponse({ threads: [] });
      if (url === "/api/routines/r1/pause" && init.method === "POST") {
        routine.enabled = false;
        return jsonResponse({ routine });
      }
      return undefined;
    });
    const { result } = renderHook(() => useRoutines(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => {
      result.current.setName("New routine");
      result.current.setInstruction("Do it");
    });
    await act(async () => {
      await result.current.handleCreate({ preventDefault: vi.fn() } as never);
    });
    expect(result.current.routines.map((item) => item.id)).toEqual(["r2", "r1"]);
    await act(async () => {
      await result.current.handleToggleEnabled(routine as never);
    });
    expect(result.current.routines.find((item) => item.id === "r1")?.enabled).toBe(false);
  });
});

describe("useGoals", () => {
  it("loads and creates a goal then toggles status", async () => {
    const goal = {
      id: "g1",
      title: "Run 5k",
      description: null,
      kind: "goal" as const,
      category: "health" as const,
      status: "active" as const,
      checkInCron: null,
      routineId: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    let goals = [goal];
    stubFetch((url, init) => {
      if (url === "/api/goals" && init.method === "POST") {
        const created = { ...goal, id: "g2", title: "Read more" };
        goals = [created, ...goals];
        return jsonResponse({ goal: created });
      }
      if (url === "/api/goals") return jsonResponse({ goals });
      if (url === "/api/goals/g1" && init.method === "PATCH") {
        const updated = { ...goal, status: "completed" as const };
        goals = goals.map((item) => (item.id === "g1" ? updated : item));
        return jsonResponse({ goal: updated });
      }
      if (url === "/api/routines") return jsonResponse({ routines: [] });
      return undefined;
    });
    const { result } = renderHook(() => useGoals(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => result.current.setForm({ ...emptyGoalForm(), title: "Read more" }));
    await act(async () => {
      await result.current.handleSubmit({ preventDefault: vi.fn() } as never);
    });
    expect(result.current.goals.some((item) => item.title === "Read more")).toBe(true);
    await waitFor(() => expect(result.current.busyId).toBeNull());
    await act(async () => {
      await result.current.toggleStatus(goal as never);
    });
    await waitFor(() =>
      expect(result.current.goals.find((item) => item.id === "g1")?.status).toBe(
        "completed",
      ),
    );
  });
});

describe("useUsage", () => {
  it("validates budget drafts and saves valid thresholds", async () => {
    const overview = {
      budget: {
        maxStepsPerRun: 20,
        maxCostPerRunUsd: 1,
        dailyBudgetUsd: 5,
        monthlyBudgetUsd: 50,
      },
      totals: {},
      today: {},
      month: {},
      byDay: [],
      byModel: [],
      byRole: [],
      byThread: [],
      byRoutine: [],
    };
    const calls = stubFetch((url, init) => {
      if (url === "/api/usage/overview") return jsonResponse(overview);
      if (url === "/api/usage/budgets" && init.method === "PUT") {
        return jsonResponse(overview.budget);
      }
      return undefined;
    });
    const { result } = renderHook(() => useUsage(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.draft?.maxStepsPerRun).toBe("20");

    act(() => result.current.setDraft({ ...result.current.draft!, monthlyBudgetUsd: "-1" }));
    await act(async () => {
      await result.current.handleSaveBudgets({ preventDefault: vi.fn() } as never);
    });
    expect(result.current.notice?.kind).toBe("error");
    expect(calls.some((call) => call.method === "PUT")).toBe(false);

    act(() => result.current.setDraft({ ...result.current.draft!, monthlyBudgetUsd: "99" }));
    await act(async () => {
      await result.current.handleSaveBudgets({ preventDefault: vi.fn() } as never);
    });
    await waitFor(() => expect(result.current.notice?.kind).toBe("ok"));
    expect(calls.some((call) => call.method === "PUT" && call.body?.includes("99"))).toBe(true);
  });
});

describe("useNotifications", () => {
  it("loads notification settings and updates them", async () => {
    const settings = {
      enabled: true,
      webPushEnabled: false,
      webhookEnabled: false,
      events: {
        approvalCreated: true,
        waitingTakeover: true,
        budgetExceeded: true,
        runCompleted: true,
        routinePaused: true,
      },
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    let response = { settings, vapidPublicKey: "BOrKey" };
    stubFetch((url, init) => {
      if (url === "/api/notifications/settings" && init.method === "PUT") {
        response = { ...response, settings: { ...settings, webPushEnabled: true } };
        return jsonResponse(response);
      }
      if (url === "/api/notifications/settings") return jsonResponse(response);
      if (url === "/api/notifications/webhooks") return jsonResponse({ webhooks: [] });
      if (url.startsWith("/api/notifications/logs")) return jsonResponse({ logs: [] });
      return undefined;
    });
    const { result } = renderHook(() => useNotifications(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.settings?.settings.enabled).toBe(true);
    await act(async () => {
      await result.current.updateSettings({ webPushEnabled: true }, "updated");
    });
    expect(result.current.settings?.settings.webPushEnabled).toBe(true);
    expect(result.current.notice?.kind).toBe("ok");
  });
});

describe("usePasskeys", () => {
  it("loads, renames and deletes passkeys", async () => {
    const passkey = {
      id: "pk1",
      name: "Laptop",
      transports: ["internal"],
      deviceType: "singleDevice" as const,
      backedUp: false,
      createdAt: "2026-01-01T00:00:00.000Z",
      lastUsedAt: null,
    };
    let passkeys = [passkey];
    stubFetch((url, init) => {
      if (url === "/api/auth/passkeys" && (init.method ?? "GET") === "GET") {
        return jsonResponse({ passkeys });
      }
      if (url === "/api/auth/passkeys/pk1" && init.method === "PATCH") {
        passkeys = [{ ...passkey, name: "Renamed" }];
        return jsonResponse({ passkey: passkeys[0] });
      }
      if (url === "/api/auth/passkeys/pk1" && init.method === "DELETE") {
        passkeys = [];
        return jsonResponse(null);
      }
      return undefined;
    });
    const { result } = renderHook(() => usePasskeys(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => result.current.startRename(passkey as never));
    act(() => result.current.setRenameDraft("Renamed"));
    await waitFor(() => expect(result.current.renameDraft).toBe("Renamed"));
    await act(async () => {
      await result.current.commitRename(passkey as never);
    });
    expect(result.current.passkeys[0]?.name).toBe("Renamed");
    await act(async () => {
      await result.current.handleDelete(passkeys[0] as never);
    });
    expect(result.current.passkeys).toHaveLength(0);
  });
});

const artifactFixture: ArtifactDto = {
  id: "a1",
  title: "Report",
  fileName: "report.md",
  kind: "markdown",
  mimeType: "text/markdown",
  size: 42,
  threadId: "main",
  runId: "run-1",
  createdAt: "2026-01-01T00:00:00.000Z",
};

describe("useLibrary and useArtifactPreview", () => {
  it("filters artifacts by section and deletes them", async () => {
    let artifacts = [
      artifactFixture,
      { ...artifactFixture, id: "a2", title: "Photo", fileName: "photo.png", kind: "image" as const, mimeType: "image/png" },
    ];
    stubFetch((url, init) => {
      if (url.startsWith("/api/artifacts") && (init.method ?? "GET") === "GET") {
        return jsonResponse({ artifacts });
      }
      if (url === "/api/artifacts/a1" && init.method === "DELETE") {
        artifacts = artifacts.filter((item) => item.id !== "a1");
        return jsonResponse(null);
      }
      return undefined;
    });
    const { result } = renderHook(() => useLibrary("documents"), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.visible.map((item) => item.id)).toEqual(["a1"]);
    await act(async () => {
      await result.current.handleDelete(artifactFixture);
    });
    expect(result.current.visible).toHaveLength(0);
    expect(result.current.notice?.kind).toBe("ok");
  });

  it("loads text previews for text artifacts and skips images", async () => {
    stubFetch((url) => {
      if (url === "/api/artifacts/a1/content") {
        return new Response("# Report\nBody", {
          status: 200,
          headers: { "content-type": "text/markdown" },
        });
      }
      return undefined;
    });
    const { result } = renderHook(() => useArtifactPreview(artifactFixture), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.text).toContain("# Report");

    const imageHook = renderHook(
      () => useArtifactPreview({ ...artifactFixture, id: "a2", kind: "image", mimeType: "image/png" }),
      { wrapper },
    );
    expect(imageHook.result.current.needsText).toBe(false);
    expect(imageHook.result.current.loading).toBe(false);
  });
});

describe("useFeed", () => {
  it("loads persistent feed posts and guidance, persists guidance through the API", async () => {
    let guidance = "根据我的兴趣生成动态。";
    const post = {
      id: "feed-1",
      title: "晨间动态",
      content: "**重点**内容",
      summary: null,
      url: null,
      source: "每日简报",
      category: "人工智能",
      tags: ["本地优先"],
      threadId: null,
      runId: null,
      liked: false,
      createdAt: "2026-01-01T08:00:00.000Z",
    };
    const calls = stubFetch((url, init) => {
      if (url === "/api/feed/settings" && init.method === "PUT") {
        const body = JSON.parse(String(init.body)) as { guidance: string };
        guidance = body.guidance;
        return jsonResponse({
          settings: { guidance, updatedAt: "2026-01-01T09:00:00.000Z" },
        });
      }
      if (url === "/api/feed/settings") {
        return jsonResponse({ settings: { guidance, updatedAt: null } });
      }
      if (url.startsWith("/api/feed")) return jsonResponse({ posts: [post] });
      return undefined;
    });
    const { result } = renderHook(() => useFeed(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.posts).toHaveLength(1);
    expect(result.current.posts[0]?.liked).toBe(false);
    expect(result.current.prompt).toBe(guidance);
    act(() => result.current.setPromptDraft("关注 AI 与本地工具"));
    await waitFor(() =>
      expect(result.current.promptDraft).toBe("关注 AI 与本地工具"),
    );
    await act(async () => {
      await result.current.savePrompt();
    });
    expect(result.current.prompt).toBe("关注 AI 与本地工具");
    expect(
      calls.some(
        (call) => call.method === "PUT" && call.url === "/api/feed/settings",
      ),
    ).toBe(true);
  });
});

describe("useSandboxReset", () => {
  it("resets the Sandbox workspace and reports the result", async () => {
    const calls = stubFetch((url, init) => {
      if (url === "/api/sandbox/reset" && init.method === "POST") {
        return jsonResponse({
          cleared: true,
          browserProfileCleared: true,
          artifactsPreserved: true,
        });
      }
      return undefined;
    });
    const { result } = renderHook(() => useSandboxReset(), { wrapper });
    act(() => result.current.setClearBrowserProfile(true));
    await act(async () => {
      await result.current.handleReset();
    });
    expect(result.current.notice?.kind).toBe("ok");
    expect(calls[0]?.body).toContain('"clearBrowserProfile":true');
  });
});

describe("useCommandPalette and useShellStatus", () => {
  it("searches real records across Threads, Artifacts, Goals, System Files, Memory and Routines", async () => {
    const onOpenArtifact = vi.fn();
    const onOpenSystemFile = vi.fn();
    const onOpenMemory = vi.fn();
    const onOpenRoutine = vi.fn();
    const onOpenGoal = vi.fn();
    const onClose = vi.fn();
    stubFetch((url) => {
      if (url === "/api/artifacts") return jsonResponse({ artifacts: [artifactFixture] });
      if (url === "/api/goals") {
        return jsonResponse({
          goals: [
            {
              id: "g1",
              title: "Goal Alpha",
              description: "goal detail",
              kind: "goal",
              category: "other",
              status: "active",
              checkInCron: null,
              routineId: null,
              progress: 0,
              lastCheckInAt: null,
              createdAt: "2026-01-01T00:00:00.000Z",
              updatedAt: "2026-01-01T00:00:00.000Z",
            },
          ],
        });
      }
      if (url === "/api/system-files") {
        return jsonResponse({
          files: [
            {
              name: "SOUL.md",
              path: "SOUL.md",
              kind: "file",
              size: 12,
              updatedAt: "2026-01-01T00:00:00.000Z",
              description: "Identity",
              editable: true,
              isCore: true,
            },
          ],
        });
      }
      if (url === "/api/memories") {
        return jsonResponse({
          memories: [
            {
              id: 1,
              content: "Owner memory alpha",
              category: "fact",
              pinned: false,
              sourceThreadId: null,
              sourceRunId: null,
              hasEmbedding: false,
              createdAt: "2026-01-01T00:00:00.000Z",
              updatedAt: "2026-01-01T00:00:00.000Z",
            },
          ],
        });
      }
      if (url === "/api/routines") {
        return jsonResponse({
          routines: [
            {
              id: "r1",
              name: "Routine alpha",
              scheduleType: "cron",
              cronExpression: "0 8 * * *",
              runAt: null,
              timezone: null,
              instruction: "Daily brief",
              threadId: "main",
              enabled: true,
              consecutiveFailures: 0,
              failureThreshold: 3,
              pausedReason: null,
              lastRunId: null,
              lastRunAt: null,
              lastStatus: null,
              lastError: null,
              nextRunAt: null,
              completedAt: null,
              createdAt: "2026-01-01T00:00:00.000Z",
              updatedAt: "2026-01-01T00:00:00.000Z",
            },
          ],
        });
      }
      return undefined;
    });
    const { result } = renderHook(
      () =>
        useCommandPalette({
          open: true,
          threads: [
            {
              id: "main",
              kind: "main",
              title: "Main Chat",
              pinned: false,
              titleManuallySet: false,
              archived: false,
              lastReadAt: null,
              unreadCount: 0,
              createdAt: "2026-01-01T00:00:00.000Z",
              updatedAt: "2026-02-01T00:00:00.000Z",
              preview: "Recent preview",
            },
          ],
          onClose,
          onSelectThread: vi.fn(),
          onOpenSystemFile,
          onOpenArtifact,
          onOpenGoal,
          onOpenRoutine,
          onOpenMemory,
        }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.results.length).toBeGreaterThan(0));
    expect(result.current.results[0]).toMatchObject({
      kind: "thread",
      title: "主聊天",
      subtitle: "Recent preview",
    });
    expect(result.current.results[0]?.timeLabel).toBeTruthy();

    act(() => result.current.setQuery("主聊天"));
    await waitFor(() =>
      expect(
        result.current.results.some(
          (item) => item.kind === "thread" && item.title === "主聊天",
        ),
      ).toBe(true),
    );

    act(() => result.current.setQuery("Report"));
    await waitFor(() =>
      expect(result.current.results.some((item) => item.kind === "artifact")).toBe(true),
    );
    act(() => result.current.results.find((item) => item.kind === "artifact")?.action());
    expect(onOpenArtifact).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();

    act(() => result.current.setQuery("alpha"));
    await waitFor(() => {
      const kinds = new Set(result.current.results.map((item) => item.kind));
      expect(kinds.has("goal")).toBe(true);
      expect(kinds.has("memory")).toBe(true);
      expect(kinds.has("routine")).toBe(true);
    });
    act(() => result.current.results.find((item) => item.kind === "goal")?.action());
    expect(onOpenGoal).toHaveBeenCalledWith("g1");
    act(() => result.current.results.find((item) => item.kind === "memory")?.action());
    expect(onOpenMemory).toHaveBeenCalledTimes(1);
    act(() => result.current.results.find((item) => item.kind === "routine")?.action());
    expect(onOpenRoutine).toHaveBeenCalledWith("r1");
    expect(onClose).toHaveBeenCalled();

    act(() => result.current.setQuery("SOUL"));
    await waitFor(() =>
      expect(result.current.results[0]?.kind).toBe("system_file"),
    );
    act(() => result.current.results[0]?.action());
    expect(onOpenSystemFile).toHaveBeenCalledWith("SOUL.md");

    act(() => result.current.setQuery("zzzz-missing"));
    expect(result.current.results).toEqual([]);
  });

  it("loads shell overview and assistant profile", async () => {
    stubFetch((url) => {
      if (url === "/api/system/overview") {
        return jsonResponse({
          service: "control-plane",
          version: "1.0.0",
          owner: { name: "Owner" },
          vault: { unlocked: true, algorithm: "aes-256-gcm" },
          sandbox: { status: "online" },
          assistant: { status: "connected", profile: { name: "Phoenix" } },
        });
      }
      if (url === "/api/assistant/profile") {
        return jsonResponse({
          profile: {
            name: "Phoenix",
            avatar: { kind: "preset", preset: "phoenix", url: null },
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
        });
      }
      return undefined;
    });
    const { result } = renderHook(() => useShellStatus("en"), { wrapper });
    await waitFor(() => expect(result.current.overview?.version).toBe("1.0.0"));
    await waitFor(() =>
      expect(result.current.assistantStatus?.profile.name).toBe("Phoenix"),
    );
  });
});
