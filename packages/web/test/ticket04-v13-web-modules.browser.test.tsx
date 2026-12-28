import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  GmailInboxResponse,
  GmailMessageDetailResponse,
} from "@muse/shared";
import { LocaleProvider } from "../src/lib/i18n";
import { useDrawerEmail } from "../src/hooks/use-drawer-email";
import { useAssistantDrawer } from "../src/hooks/use-assistant-drawer";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function wrapper({ children }: { children: ReactNode }) {
  return <LocaleProvider>{children}</LocaleProvider>;
}

const INBOX_MESSAGE = {
  id: "msg-1",
  threadId: "thread-1",
  sender: "Alice <alice@example.com>",
  subject: "季度计划确认",
  snippet: "请确认下周三的季度计划会议时间与参会人。",
  date: "2026-12-27T08:00:00.000Z",
};

const INBOX: GmailInboxResponse = {
  connected: true,
  accountEmail: "owner@example.com",
  messages: [INBOX_MESSAGE],
};

const REDACTION_NOTICE = "安全过滤：已脱敏邮件中的敏感内容（一次性验证码）。";
const FULL_BODY =
  "完整正文：请确认下周三的季度计划会议时间与参会人，并回复确认。\n\n安全提示：[已脱敏验证码]";

const DETAIL: GmailMessageDetailResponse = {
  message: {
    id: INBOX_MESSAGE.id,
    threadId: INBOX_MESSAGE.threadId,
    sender: INBOX_MESSAGE.sender,
    to: "owner@example.com",
    cc: "bob@example.com",
    subject: INBOX_MESSAGE.subject,
    snippet: INBOX_MESSAGE.snippet,
    body: FULL_BODY,
    date: INBOX_MESSAGE.date,
    redacted: true,
    redactionNotice: REDACTION_NOTICE,
  },
};

function stubEmailFetch(options: {
  onDetail: (messageId: string) => Promise<Response> | Response;
}) {
  const detailCalls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("/api/connectors/gmail/inbox")) {
        return jsonResponse(INBOX);
      }
      if (url.startsWith("/api/connectors/calendar/events")) {
        return jsonResponse({ connected: false, accountEmail: null, events: [] });
      }
      const match = url.match(/^\/api\/connectors\/gmail\/messages\/([^?]+)$/);
      if (match?.[1]) {
        const messageId = decodeURIComponent(match[1]);
        detailCalls.push(messageId);
        return await options.onDetail(messageId);
      }
      return jsonResponse({ error: { message: "not found" } }, 404);
    }),
  );
  return detailCalls;
}

function stubAssistantFetch(options: {
  onDetail: (messageId: string) => Promise<Response> | Response;
}) {
  const detailCalls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/assistant/status") {
        return jsonResponse({
          status: "connected",
          profile: {
            name: "Muse",
            avatar: { kind: "preset", preset: "phoenix", url: null },
            updatedAt: "2026-12-27T08:00:00.000Z",
          },
          activeRunCount: 0,
          pendingApprovalCount: 0,
          updatedAt: "2026-12-27T08:00:00.000Z",
        });
      }
      if (url === "/api/routines") return jsonResponse({ routines: [] });
      if (url.startsWith("/api/activities")) {
        return jsonResponse({ groups: [] });
      }
      if (url === "/api/system-files") return jsonResponse({ files: [] });
      if (url === "/api/settings/owner") {
        return jsonResponse({
          timezone: "UTC",
          updatedAt: "2026-12-27T08:00:00.000Z",
        });
      }
      if (url === "/api/sentinel/policies") return jsonResponse({ policies: [] });
      if (url === "/api/system/overview") {
        return jsonResponse({
          service: "control-plane",
          version: "1.0.0",
          owner: { id: 1, createdAt: "2026-12-27T08:00:00.000Z" },
          vault: { unlocked: true, algorithm: "aes-256-gcm" },
          sandbox: { status: "online", version: "1", latencyMs: 1 },
          assistant: { status: "connected", profile: null },
        });
      }
      if (url.startsWith("/api/approvals")) {
        return jsonResponse({ approvals: [] });
      }
      if (url.startsWith("/api/connectors/gmail/inbox")) {
        return jsonResponse(INBOX);
      }
      if (url.startsWith("/api/connectors/calendar/events")) {
        return jsonResponse({ connected: false, accountEmail: null, events: [] });
      }
      const match = url.match(/^\/api\/connectors\/gmail\/messages\/([^?]+)$/);
      if (match?.[1]) {
        const messageId = decodeURIComponent(match[1]);
        detailCalls.push(messageId);
        return await options.onDetail(messageId);
      }
      return jsonResponse({ error: { message: "not found" } }, 404);
    }),
  );
  return detailCalls;
}

beforeEach(() => {
  window.localStorage.setItem("muse.locale", "zh-CN");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("Ticket 04 v13 decomposed Gmail drawer hooks", () => {
  it("loads Gmail inbox, caches redacted detail and composes discuss/draft-reply prompts", async () => {
    const detailCalls = stubEmailFetch({ onDetail: () => jsonResponse(DETAIL) });
    const onSendPrompt = vi.fn();
    const { result, unmount } = renderHook(
      () => useDrawerEmail({ enabled: true, onSendPrompt }),
      { wrapper },
    );

    await waitFor(() =>
      expect(result.current.emailInbox.messages).toHaveLength(1),
    );
    expect(result.current.emailInbox.connected).toBe(true);
    expect(result.current.emailInbox.messages[0]?.subject).toBe(
      "季度计划确认",
    );

    await act(async () => {
      await result.current.emailInbox.loadMessageDetail("msg-1");
    });
    const detailed = result.current.emailInbox.messages[0]!;
    expect(detailed.body).toBe(FULL_BODY);
    expect(detailed.redacted).toBe(true);
    expect(detailed.redactionNotice).toBe(REDACTION_NOTICE);
    expect(detailCalls).toEqual(["msg-1"]);

    await act(async () => {
      await result.current.emailInbox.loadMessageDetail("msg-1");
    });
    expect(detailCalls).toEqual(["msg-1"]);

    act(() => {
      result.current.discussEmail(detailed);
    });
    expect(onSendPrompt).toHaveBeenCalledTimes(1);
    const discussPrompt = onSendPrompt.mock.calls[0]?.[0] as string;
    expect(discussPrompt).toContain("季度计划确认");
    expect(discussPrompt).toContain("Alice");
    expect(discussPrompt).toContain("完整正文");
    expect(discussPrompt).toContain("帮我查看并讨论");

    act(() => {
      result.current.draftReplyEmail(detailed);
    });
    expect(onSendPrompt).toHaveBeenCalledTimes(2);
    const draftPrompt = onSendPrompt.mock.calls[1]?.[0] as string;
    expect(draftPrompt).toContain("季度计划确认");
    expect(draftPrompt).toContain("完整正文");
    expect(draftPrompt).toContain("帮我起草");

    unmount();
  });

  it("exposes Gmail inbox actions through useAssistantDrawer and is safe across unmount races", async () => {
    let releaseDetail: ((response: Response) => void) | null = null;
    const detailPromise = new Promise<Response>((resolve) => {
      releaseDetail = resolve;
    });
    const detailCalls = stubAssistantFetch({ onDetail: () => detailPromise });
    const onSendPrompt = vi.fn();
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { result, unmount } = renderHook(
      () => useAssistantDrawer({ open: true, onSendPrompt }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.profile?.name).toBe("Muse"));
    act(() => result.current.setTab(3));
    await waitFor(() =>
      expect(result.current.emailInbox.messages).toHaveLength(1),
    );

    const item = result.current.emailInbox.messages[0]!;
    act(() => result.current.discussEmail(item));
    expect(onSendPrompt).toHaveBeenCalledTimes(1);
    expect(onSendPrompt.mock.calls[0]?.[0]).toContain("季度计划确认");
    act(() => result.current.draftReplyEmail(item));
    expect(onSendPrompt).toHaveBeenCalledTimes(2);

    let pendingDetail: Promise<void> | null = null;
    act(() => {
      pendingDetail = result.current.emailInbox.loadMessageDetail("msg-1");
    });
    expect(detailCalls).toEqual(["msg-1"]);

    unmount();
    await act(async () => {
      releaseDetail?.(jsonResponse(DETAIL));
      await detailPromise;
      await pendingDetail;
    });

    expect(onSendPrompt).toHaveBeenCalledTimes(2);
    expect(errorSpy).not.toHaveBeenCalled();
  });
});
