import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { LocaleProvider } from "../src/lib/i18n";
import { useAuthScreen, useAuthSession } from "../src/hooks/use-auth";
import { useLiveBrowser } from "../src/hooks/use-live-browser";
import { useMcpConnectors } from "../src/hooks/use-mcp-connectors";
import { useMemorySettings } from "../src/hooks/use-memory-settings";
import {
  useBrowserSettings,
  usePermissionsSettings,
  useVaultSettings,
} from "../src/hooks/use-settings-panels";
import { useApprovalCard } from "../src/hooks/use-approval-card";
import { useTaskDetail } from "../src/hooks/use-task-detail";
import { useAssistantDrawer } from "../src/hooks/use-assistant-drawer";
import { useAttachmentUpload } from "../src/hooks/use-attachments";
import type { ApprovalDto, BrowserStateDto } from "@muse/shared";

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
      calls.push({ method, url, body: typeof init?.body === "string" ? init.body : undefined });
      const response = await route(url, init ?? {});
      return response ?? jsonResponse({ error: { message: "not found" } }, 404);
    }),
  );
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

const SESSION = {
  authenticated: true as const,
  owner: { id: 1, createdAt: "2026-01-01T00:00:00.000Z" },
};

describe("useAuth", () => {
  it("loads the session, exposes the ready phase and signs out", async () => {
    const calls = stubFetch((url, init) => {
      if (url === "/api/auth/status") return jsonResponse({ setupRequired: false, authenticated: true });
      if (url === "/api/auth/me") return jsonResponse(SESSION);
      if (url === "/api/auth/logout" && init.method === "POST") return jsonResponse(null);
      return undefined;
    });
    const { result } = renderHook(() => useAuthSession(), { wrapper });
    await waitFor(() => expect(result.current.phase.kind).toBe("ready"));
    expect(result.current.phase.kind === "ready" && result.current.phase.session.owner.id).toBe(1);
    await act(async () => {
      await result.current.handleSignOut();
    });
    expect(result.current.phase.kind).toBe("auth");
    expect(calls.some((call) => call.method === "POST" && call.url === "/api/auth/logout")).toBe(true);
  });

  it("validates setup passphrases and logs in with a passphrase", async () => {
    const onSuccess = vi.fn();
    const mismatch = renderHook(
      () => useAuthScreen({ mode: "setup", onSuccess }),
      { wrapper },
    );
    act(() => {
      mismatch.result.current.setPassword("short");
    });
    await act(async () => {
      await mismatch.result.current.handleSubmit({ preventDefault: vi.fn() } as never);
    });
    expect(mismatch.result.current.error).toBeTruthy();

    stubFetch((url, init) => {
      if (url === "/api/auth/login" && init.method === "POST") return jsonResponse(SESSION);
      return undefined;
    });
    const login = renderHook(
      () =>
        useAuthScreen({
          mode: "login",
          onSuccess: (session) => onSuccess(session),
        }),
      { wrapper },
    );
    act(() => login.result.current.setPassword("correct passphrase"));
    await act(async () => {
      await login.result.current.handleSubmit({ preventDefault: vi.fn() } as never);
    });
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onSuccess.mock.calls[0]?.[0]).toEqual(SESSION);
  });
});

class FakeRfb {
  static instances: FakeRfb[] = [];
  viewOnly = true;
  clipboard: string[] = [];
  listeners = new Map<string, () => void>();
  disconnected = false;
  constructor(
    public target: HTMLElement,
    public url: string,
  ) {
    FakeRfb.instances.push(this);
  }
  addEventListener(name: string, callback: () => void) {
    this.listeners.set(name, callback);
  }
  emit(name: string) {
    this.listeners.get(name)?.();
  }
  clipboardPasteFrom(text: string) {
    this.clipboard.push(text);
  }
  disconnect() {
    this.disconnected = true;
  }
}

vi.mock("@novnc/novnc", () => ({ default: FakeRfb }));

describe("useLiveBrowser", () => {
  it("connects to the Sandbox VNC stream, tracks takeover and pastes IME text when locked", async () => {
    const browser: BrowserStateDto = {
      available: true,
      activeRunId: "run-1",
      activeThreadId: "main",
      url: "https://example.com",
      title: "Example",
      takeoverLocked: false,
      takeoverThreadId: null,
      takeoverRunId: null,
      tabs: [],
      vncPath: "/api/browser/vnc",
    };
    FakeRfb.instances = [];
    const { result, rerender } = renderHook(
      ({ state }) => {
        const live = useLiveBrowser(state);
        return live;
      },
      { initialProps: { state: browser }, wrapper },
    );
    result.current.targetRef.current = document.createElement("div");
    rerender({ state: browser });
    // Effects run with a null ref before assignment; use a mounted probe to attach it.
    function Probe({ state }: { state: BrowserStateDto }) {
      const live = useLiveBrowser(state);
      return <div ref={live.targetRef} data-testid="vnc-target" data-status={live.vncStatus} />;
    }
    render(<Probe state={browser} />, { wrapper });
    await waitFor(() => expect(FakeRfb.instances.length).toBeGreaterThan(0));
    const rfb = FakeRfb.instances[FakeRfb.instances.length - 1]!;
    expect(rfb.viewOnly).toBe(true);
    act(() => rfb.emit("connect"));
    await waitFor(() =>
      expect(screen.getByTestId("vnc-target").getAttribute("data-status")).toBe("connected"),
    );

    const locked = renderHook(
      () => {
        const live = useLiveBrowser({ ...browser, takeoverLocked: true });
        return live;
      },
      { wrapper },
    );
    act(() => locked.result.current.setImeText("你好"));
    await act(async () => {
      locked.result.current.handleImeSubmit({ preventDefault: vi.fn() } as never);
    });
    expect(locked.result.current.imeText).toBe("");
  });

  it("skips VNC connections while unavailable and reconnects when available", async () => {
    const unavailable: BrowserStateDto = {
      available: false,
      availability: "sandbox_not_configured",
      activeRunId: null,
      activeThreadId: null,
      url: "",
      title: "",
      takeoverLocked: false,
      takeoverThreadId: null,
      takeoverRunId: null,
      tabs: [],
      vncPath: "/api/browser/vnc",
    };
    const available: BrowserStateDto = {
      ...unavailable,
      available: true,
      availability: "ready",
    };
    FakeRfb.instances = [];
    function Probe({ state }: { state: BrowserStateDto }) {
      const live = useLiveBrowser(state);
      return <div ref={live.targetRef} data-testid="vnc-target" data-status={live.vncStatus} />;
    }
    const view = render(<Probe state={unavailable} />, { wrapper });
    await waitFor(() =>
      expect(screen.getByTestId("vnc-target").getAttribute("data-status")).toBe(
        "unavailable",
      ),
    );
    expect(FakeRfb.instances).toHaveLength(0);
    view.rerender(<Probe state={available} />);
    await waitFor(() => expect(FakeRfb.instances.length).toBeGreaterThan(0));
  });
});

describe("useMcpConnectors and useMemorySettings", () => {
  it("loads MCP servers and toggles one", async () => {
    const server = {
      id: "m1",
      name: "Files",
      transport: "http" as const,
      url: "https://mcp.example.com",
      command: null,
      args: [],
      headerNames: [],
      envNames: [],
      enabled: true,
      status: "connected" as const,
      lastError: null,
      tools: [],
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    let servers = [server];
    stubFetch((url, init) => {
      if (url === "/api/connectors/mcp") return jsonResponse({ servers });
      if (url === "/api/connectors/mcp/m1/disable" && init.method === "POST") {
        servers = [{ ...server, enabled: false }];
        return jsonResponse({ server: servers[0] });
      }
      return undefined;
    });
    const { result } = renderHook(() => useMcpConnectors(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.servers).toHaveLength(1);
    await act(async () => {
      await result.current.handleToggle(server as never);
    });
    expect(result.current.servers[0]?.enabled).toBe(false);
  });

  it("loads Memory settings and toggles automatic extraction", async () => {
    let settings = {
      autoExtract: true,
      embedding: { configured: false, provider: null, model: null },
    };
    stubFetch((url, init) => {
      if (url === "/api/settings/memory" && init.method === "PUT") {
        settings = { ...settings, autoExtract: false };
        return jsonResponse(settings);
      }
      if (url === "/api/settings/memory") return jsonResponse(settings);
      if (url === "/api/settings/models") {
        return jsonResponse({
          providers: [{ id: "openai", supportsEmbedding: true }],
          routes: {},
        });
      }
      return undefined;
    });
    const { result } = renderHook(() => useMemorySettings(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.embeddingProviders).toEqual(["openai"]);
    await act(async () => {
      await result.current.handleToggleAuto();
    });
    expect(result.current.settings?.autoExtract).toBe(false);
  });
});

describe("useSettingsPanels hooks", () => {
  it("persists browser permissions and resets permission presets through the backend", async () => {
    const permissionsState = {
      visit: "allow",
      form: "ask",
      download: "allow",
      upload: "ask",
      credentials: "ask",
    };
    let presets = { connectorDefault: "partial", networkDefault: "partial" };
    const calls = stubFetch((url, init) => {
      if (url === "/api/settings/browser-permissions" && init.method === "PUT") {
        const patch = JSON.parse(String(init.body ?? "{}")) as Record<string, string>;
        Object.assign(permissionsState, patch);
        return jsonResponse({ permissions: { ...permissionsState } });
      }
      if (url === "/api/settings/browser-permissions") {
        return jsonResponse({ permissions: { ...permissionsState } });
      }
      if (url === "/api/settings/permission-presets" && init.method === "PUT") {
        const patch = JSON.parse(String(init.body ?? "{}")) as Partial<typeof presets>;
        presets = { ...presets, ...patch };
        return jsonResponse({ presets: { ...presets } });
      }
      if (url === "/api/settings/permission-presets") {
        return jsonResponse({ presets: { ...presets } });
      }
      if (url === "/api/sentinel/passthrough") {
        return jsonResponse({ passthroughDomains: [] });
      }
      if (url === "/api/settings/permissions-overview") {
        return jsonResponse({ groups: [] });
      }
      if (url === "/api/settings/permissions/reset" && init.method === "POST") {
        permissionsState.visit = "allow";
        permissionsState.form = "ask";
        presets = { connectorDefault: "partial", networkDefault: "partial" };
        return jsonResponse({
          permissions: { ...permissionsState },
          presets: { ...presets },
          policiesRemoved: 0,
        });
      }
      return undefined;
    });
    const browser = renderHook(() => useBrowserSettings(), { wrapper });
    await waitFor(() => expect(browser.result.current.loading).toBe(false));
    await act(async () => {
      await browser.result.current.setPermission("visit", "ask");
    });
    expect(browser.result.current.values.visit).toBe("ask");
    expect(window.localStorage.getItem("muse.browser.permissions")).toBeNull();
    expect(
      calls.some(
        (call) =>
          call.method === "PUT" &&
          call.url === "/api/settings/browser-permissions",
      ),
    ).toBe(true);

    const permissions = renderHook(() => usePermissionsSettings(), { wrapper });
    await waitFor(() => expect(permissions.result.current.loading).toBe(false));
    await act(async () => {
      await permissions.result.current.setConnector("always");
    });
    expect(permissions.result.current.connectorDefault).toBe("always");
    await act(async () => {
      await permissions.result.current.resetDefaults();
    });
    expect(permissions.result.current.connectorDefault).toBe("partial");
    expect(permissions.result.current.notice?.kind).toBe("ok");
    expect(
      calls.some(
        (call) =>
          call.method === "POST" &&
          call.url === "/api/settings/permissions/reset",
      ),
    ).toBe(true);
  });

  it("loads Vault credentials and creates a Stand-in Token", async () => {
    const token = {
      id: "t1",
      label: "Sandbox",
      tokenPrefix: "muse_ab",
      allowedHosts: ["example.com"],
      vaultScope: "vault",
      vaultName: "secret",
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    let tokens: typeof token[] = [];
    stubFetch((url, init) => {
      if (url === "/api/settings/models") return jsonResponse({ providers: [], routes: {} });
      if (url === "/api/connectors") return jsonResponse({ connectors: [], permissions: {} });
      if (url === "/api/connectors/mcp") return jsonResponse({ servers: [] });
      if (url === "/api/sentinel/standin-tokens" && init.method === "POST") {
        tokens = [token];
        return jsonResponse({ standInToken: token });
      }
      if (url === "/api/sentinel/standin-tokens") return jsonResponse({ standInTokens: tokens });
      return undefined;
    });
    const { result } = renderHook(() => useVaultSettings(), { wrapper });
    await waitFor(() => expect(result.current.tokens).toEqual([]));
    act(() => {
      result.current.setLabel("Sandbox");
      result.current.setHosts("example.com");
      result.current.setVaultName("secret");
    });
    await act(async () => {
      await result.current.createToken({ preventDefault: vi.fn() } as never);
    });
    expect(result.current.tokens).toHaveLength(1);
    expect(result.current.notice?.kind).toBe("ok");
  });
});

describe("useApprovalCard and useTaskDetail", () => {
  const approval: ApprovalDto = {
    id: "approval-1",
    runId: "run-1",
    threadId: "main",
    toolCallId: "call-1",
    toolName: "web_fetch",
    actionKind: "http",
    target: "example.com",
    method: "GET",
    path: "/",
    params: { query: "test" },
    editedParams: null,
    status: "pending",
    decisionKind: "pending",
    decision: null,
    decisionScope: "once",
    riskLevel: "normal",
    riskCategory: null,
    canAlwaysAllow: true,
    site: "example.com",
    feedback: null,
    remember: false,
    policyId: null,
    policyRevoked: false,
    humanTitle: "Fetch example.com",
    humanDescription: "Muse wants to fetch example.com",
    iconKind: "web",
    createdAt: "2026-01-01T00:00:00.000Z",
    expiresAt: "2026-01-02T00:00:00.000Z",
    decidedAt: null,
  };

  it("approves with HITL scopes and validates edited JSON parameters", async () => {
    const onDecide = vi.fn(async () => true);
    const { result } = renderHook(() => useApprovalCard(approval, onDecide), { wrapper });
    act(() => result.current.handleApproveTask());
    await waitFor(() =>
      expect(onDecide).toHaveBeenCalledWith("approval-1", {
        action: "approve",
        scope: "task",
      }),
    );
    onDecide.mockClear();
    act(() => result.current.handleApprove());
    await waitFor(() =>
      expect(onDecide).toHaveBeenCalledWith("approval-1", {
        action: "approve",
        scope: "once",
      }),
    );
    act(() => result.current.setEditText("not-json"));
    await waitFor(() => expect(result.current.editText).toBe("not-json"));
    act(() => result.current.handleEditSubmit());
    await waitFor(() => expect(result.current.localError).toBeTruthy());
    expect(result.current.isPending).toBe(true);
    act(() => result.current.updateEditParam("query", "next"));
    expect(result.current.editString("query")).toBe("next");
  });

  it("loads Run details and hides empty model turns by default", async () => {
    const step = (id: number, kind: "model" | "tool", empty = false) => ({
      id,
      runId: "run-1",
      kind,
      status: "completed" as const,
      title: `${kind} ${id}`,
      summary: null,
      toolName: kind === "tool" ? "bash" : null,
      toolCallId: null,
      iconKind: "terminal" as const,
      isEmptyModelTurn: empty,
      browserSnapshot: null,
      output: null,
      options: [],
      createdAt: "2026-01-01T00:00:00.000Z",
      completedAt: "2026-01-01T00:00:00.000Z",
    });
    stubFetch((url) => {
      if (url === "/api/runs/run-1/detail") {
        return jsonResponse({
          id: "run-1",
          threadId: "main",
          title: "Run detail",
          status: "completed",
          mainSteps: [step(1, "model", true), step(2, "tool")],
          subagents: [],
          artifacts: [],
          browser: null,
        });
      }
      return undefined;
    });
    const { result } = renderHook(() => useTaskDetail("run-1"), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.detail?.mainSteps).toHaveLength(2);
    expect(result.current.visibleMainSteps.map((item) => item.id)).toEqual([2]);
    act(() => result.current.setShowModelTurns(true));
    expect(result.current.visibleMainSteps).toHaveLength(2);
  });
});

describe("useAssistantDrawer and useAttachmentUpload", () => {
  it("loads assistant profile, system health and updates the profile name", async () => {
    let profile = {
      name: "Phoenix",
      avatar: { kind: "preset" as const, preset: "phoenix", url: null },
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    const onStatusChange = vi.fn();
    stubFetch((url, init) => {
      if (url === "/api/assistant/status") {
        return jsonResponse({
          status: "connected",
          profile,
          activeRunCount: 0,
          pendingApprovalCount: 0,
          updatedAt: profile.updatedAt,
        });
      }
      if (url === "/api/assistant/profile" && init.method === "PATCH") {
        const body = JSON.parse(String(init.body));
        profile = { ...profile, name: body.name };
        return jsonResponse({ profile });
      }
      if (url === "/api/assistant/profile") return jsonResponse({ profile });
      if (url === "/api/routines") return jsonResponse({ routines: [] });
      if (url.startsWith("/api/activities")) return jsonResponse({ groups: [] });
      if (url === "/api/assistant/soul") {
        return jsonResponse({ soulMarkdown: "# SOUL", updatedAt: "2026-01-01T00:00:00.000Z" });
      }
      if (url === "/api/sentinel/policies") return jsonResponse({ policies: [] });
      if (url === "/api/system/overview") {
        return jsonResponse({
          service: "control-plane",
          version: "1.0.0",
          owner: { id: 1, createdAt: "2026-01-01T00:00:00.000Z" },
          vault: { unlocked: true, algorithm: "aes-256-gcm" },
          sandbox: { status: "online", version: "1", latencyMs: 1 },
          assistant: { status: "connected", profile },
        });
      }
      if (url === "/api/connectors") return jsonResponse({ connectors: [], permissions: {} });
      if (url === "/api/connectors/mcp") return jsonResponse({ servers: [] });
      if (url === "/api/browser/state") {
        return jsonResponse({
          browser: {
            available: false,
            activeRunId: null,
            activeThreadId: "main",
            url: "",
            title: "",
            takeoverLocked: false,
            takeoverThreadId: null,
            takeoverRunId: null,
            tabs: [],
            vncPath: "/api/browser/vnc",
          },
        });
      }
      if (url.startsWith("/api/approvals")) return jsonResponse({ approvals: [] });
      return undefined;
    });
    const { result } = renderHook(
      () => useAssistantDrawer({ open: true, onStatusChange }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.profile?.name).toBe("Phoenix"));
    expect(result.current.sandboxOnline.dot).toBe("bg-text-success");
    expect(onStatusChange).toHaveBeenCalled();
    act(() => result.current.setNameDraft("小凤凰"));
    await act(async () => {
      await result.current.handleNameSubmit();
    });
    await waitFor(() => expect(result.current.profile?.name).toBe("小凤凰"));
    expect(result.current.profileNotice).toBeTruthy();
  });

  it("uploads pending attachments for a Thread", async () => {
    stubFetch((url, init) => {
      if (url === "/api/threads/main/attachments" && init.method === "POST") {
        return jsonResponse({
          attachment: {
            id: "att-1",
            threadId: "main",
            messageId: null,
            name: "notes.txt",
            workspacePath: "workspace/notes.txt",
            mimeType: "text/plain",
            size: 5,
            createdAt: "2026-01-01T00:00:00.000Z",
          },
        });
      }
      return undefined;
    });
    const { result } = renderHook(() => useAttachmentUpload("main"), { wrapper });
    const file = new File(["hello"], "notes.txt", { type: "text/plain" });
    await act(async () => {
      await result.current.uploadFiles([file]);
    });
    expect(result.current.pendingAttachments).toHaveLength(1);
    expect(result.current.pendingAttachments[0]?.name).toBe("notes.txt");
    expect(result.current.uploading).toBe(false);
  });
});
