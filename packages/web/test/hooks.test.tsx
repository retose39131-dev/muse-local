import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SystemFileEntryDto } from "@muse/shared";
import { useSystemFiles } from "../src/hooks/use-system-files";
import { useApprovalHistory } from "../src/hooks/use-approval-history";

const CORE: SystemFileEntryDto = {
  name: "HEARTBEAT.md",
  path: "HEARTBEAT.md",
  kind: "file",
  size: 12,
  updatedAt: "2026-12-18T05:00:00.000Z",
  description: "巡检清单",
  editable: true,
  isCore: true,
};

const FOLDER: SystemFileEntryDto = {
  name: "workspace",
  path: "workspace",
  kind: "directory",
  size: null,
  updatedAt: null,
  description: "Sandbox 工作区目录",
  editable: false,
  isCore: false,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("useSystemFiles", () => {
  it("lists folders first, opens and saves editable System Files", async () => {
    const calls: Array<{ method: string; url: string; body?: string }> = [];
    let savedContent = "# HEARTBEAT\n\nInitial";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        const body = typeof init?.body === "string" ? init.body : undefined;
        calls.push({ method, url, body });
        if (url === "/api/system-files") {
          return jsonResponse({ files: [CORE, FOLDER] });
        }
        if (url.startsWith("/api/system-files/content") && method === "GET") {
          return jsonResponse({
            name: "HEARTBEAT.md",
            path: "HEARTBEAT.md",
            kind: "file",
            content: savedContent,
            isBinary: false,
            mimeType: "text/markdown",
            size: savedContent.length,
            truncated: false,
            updatedAt: CORE.updatedAt,
            description: CORE.description,
            editable: true,
            isCore: true,
          });
        }
        if (url === "/api/system-files/content" && method === "PUT") {
          savedContent = JSON.parse(body ?? "{}").content;
          return jsonResponse({
            name: "HEARTBEAT.md",
            path: "HEARTBEAT.md",
            kind: "file",
            content: savedContent,
            isBinary: false,
            mimeType: "text/markdown",
            size: savedContent.length,
            truncated: false,
            updatedAt: CORE.updatedAt,
            description: CORE.description,
            editable: true,
            isCore: true,
          });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const { result } = renderHook(() => useSystemFiles());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.entries.map((entry) => entry.name)).toEqual([
      "workspace",
      "HEARTBEAT.md",
    ]);

    await act(async () => {
      await result.current.openEntry(CORE);
    });
    expect(result.current.document?.path).toBe("HEARTBEAT.md");
    expect(result.current.draft).toBe("# HEARTBEAT\n\nInitial");

    act(() => {
      result.current.setDraft("# HEARTBEAT\n\nUpdated");
    });
    expect(result.current.dirty).toBe(true);
    await act(async () => {
      await result.current.save();
    });
    expect(savedContent).toBe("# HEARTBEAT\n\nUpdated");
    expect(result.current.dirty).toBe(false);
    expect(
      calls.some(
        (call) =>
          call.method === "PUT" &&
          call.url === "/api/system-files/content" &&
          call.body?.includes("Updated"),
      ),
    ).toBe(true);
  });

  it("opens image files without putting binary content into the editor", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/system-files") {
          return jsonResponse({
            files: [
              {
                ...CORE,
                name: "baidu_home.png",
                path: "baidu_home.png",
                isCore: false,
                description: null,
              },
            ],
          });
        }
        if (url.startsWith("/api/system-files/content")) {
          return jsonResponse({
            name: "baidu_home.png",
            path: "baidu_home.png",
            kind: "file",
            content: "",
            isBinary: true,
            mimeType: "image/png",
            size: 2048,
            truncated: false,
            updatedAt: null,
            description: null,
            editable: false,
            isCore: false,
          });
        }
        return jsonResponse({}, 404);
      }),
    );
    const { result } = renderHook(() => useSystemFiles());
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => {
      await result.current.openEntry({
        ...CORE,
        name: "baidu_home.png",
        path: "baidu_home.png",
        isCore: false,
      });
    });
    expect(result.current.document?.isBinary).toBe(true);
    expect(result.current.document?.mimeType).toBe("image/png");
    expect(result.current.isEditing).toBe(false);
  });
});

describe("useApprovalHistory", () => {
  it("splits pending approvals from resolved history and revokes persistent policies", async () => {
    let approvals = [
      {
        id: "a-pending",
        status: "pending",
        decisionKind: "pending",
        humanTitle: "待办审批",
        createdAt: "2026-12-18T10:00:00.000Z",
        decidedAt: null,
      },
      {
        id: "a-done",
        status: "approved",
        decisionKind: "approved_always",
        humanTitle: "已完成审批",
        policyId: "policy-1",
        policyRevoked: false,
        createdAt: "2026-12-17T10:00:00.000Z",
        decidedAt: "2026-12-17T10:01:00.000Z",
      },
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url.startsWith("/api/approvals") && method === "GET") {
          return jsonResponse({ approvals });
        }
        if (url === "/api/approvals/a-done/revoke" && method === "POST") {
          approvals = approvals.map((item) =>
            item.id === "a-done" ? { ...item, policyRevoked: true } : item,
          );
          return jsonResponse({
            approval: approvals.find((item) => item.id === "a-done"),
            policyId: "policy-1",
            revoked: true,
          });
        }
        return jsonResponse({}, 404);
      }),
    );
    const { result } = renderHook(() => useApprovalHistory());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.pending.map((item) => item.id)).toEqual(["a-pending"]);
    expect(result.current.history.map((item) => item.id)).toEqual(["a-done"]);

    await act(async () => {
      await result.current.revoke("a-done");
    });
    expect(result.current.history[0]?.policyRevoked).toBe(true);
  });
});
