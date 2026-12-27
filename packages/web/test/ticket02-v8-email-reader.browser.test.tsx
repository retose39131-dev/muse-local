import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GmailInboxResponse, GmailMessageDetailResponse } from "@muse/shared";
import { LocaleProvider } from "../src/lib/i18n";
import { DrawerEmailTab } from "../src/components/assistant/drawer-email-tab";
import { useEmailInbox } from "../src/hooks/use-email-inbox";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function EmailReaderHarness({
  onSendPrompt,
}: {
  onSendPrompt: (prompt: string) => void;
}) {
  const emailInbox = useEmailInbox({ enabled: true });
  return (
    <DrawerEmailTab emailInbox={emailInbox} onSendPrompt={onSendPrompt} />
  );
}

function stubEmailFetch(options: {
  inbox: GmailInboxResponse;
  onDetail: (messageId: string) => Promise<Response> | Response;
}) {
  const detailCalls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("/api/connectors/gmail/inbox")) {
        return jsonResponse(options.inbox);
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

const INBOX_MESSAGE = {
  id: "msg-1",
  threadId: "thread-1",
  sender: "Alice <alice@example.com>",
  subject: "季度计划确认",
  snippet: "请确认下周三的季度计划会议时间与参会人。",
  date: "2026-12-27T08:00:00.000Z",
};

const FULL_BODY =
  "完整正文：请确认下周三的季度计划会议时间与参会人，并回复确认。\n\n安全提示：[已脱敏验证码]";
const REDACTION_NOTICE =
  "安全过滤：已脱敏邮件中的敏感内容（一次性验证码）。";

const FULL_DETAIL: GmailMessageDetailResponse = {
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

beforeEach(() => {
  window.localStorage.setItem("muse.locale", "zh-CN");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("Ticket 02 v8 Gmail sanitized email reader", () => {
  it("loads the full sanitized body with a redaction notice, caches it and passes it into discuss/draft prompts", async () => {
    let releaseDetail: ((response: Response) => void) | null = null;
    const detailResponsePromise = new Promise<Response>((resolve) => {
      releaseDetail = resolve;
    });
    const detailCalls = stubEmailFetch({
      inbox: {
        connected: true,
        accountEmail: "owner@example.com",
        messages: [INBOX_MESSAGE],
      },
      onDetail: () => detailResponsePromise,
    });
    const onSendPrompt = vi.fn();
    render(
      <LocaleProvider>
        <EmailReaderHarness onSendPrompt={onSendPrompt} />
      </LocaleProvider>,
    );

    const item = await screen.findByTestId("email-inbox-item");
    fireEvent.click(item);
    expect(screen.getByTestId("email-inbox-detail")).toBeTruthy();
    expect(screen.getByTestId("email-detail-sender").textContent).toContain(
      "Alice <alice@example.com>",
    );
    expect(screen.getByTestId("email-detail-subject").textContent).toContain(
      "季度计划确认",
    );
    expect(screen.getByTestId("email-detail-body").textContent).toContain(
      INBOX_MESSAGE.snippet,
    );
    expect(screen.getByTestId("email-detail-loading")).toBeTruthy();
    expect(detailCalls).toEqual(["msg-1"]);

    await act(async () => {
      releaseDetail?.(jsonResponse(FULL_DETAIL));
      await detailResponsePromise;
      await Promise.resolve();
    });

    await waitFor(() =>
      expect(screen.getByTestId("email-detail-body").textContent).toContain(
        "完整正文",
      ),
    );
    expect(screen.queryByTestId("email-detail-loading")).toBeNull();
    const body = screen.getByTestId("email-detail-body");
    expect(body.textContent).toContain(FULL_BODY);
    expect(body.className).toContain("whitespace-pre-wrap");
    expect(body.className).toContain("break-words");
    expect(getComputedStyle(body).whiteSpace).toBe("pre-wrap");
    expect(getComputedStyle(body).overflowWrap).toBe("break-word");
    const notice = screen.getByTestId("email-detail-redacted-notice");
    expect(notice.textContent).toContain(REDACTION_NOTICE);
    const recipients = screen.getByTestId("email-detail-to");
    expect(recipients.textContent).toContain("owner@example.com");
    expect(recipients.textContent).toContain("bob@example.com");

    fireEvent.click(screen.getByTestId("email-detail-discuss"));
    expect(onSendPrompt).toHaveBeenCalledTimes(1);
    const discussPrompt = onSendPrompt.mock.calls[0]?.[0] as string;
    expect(discussPrompt).toContain("季度计划确认");
    expect(discussPrompt).toContain("Alice");
    expect(discussPrompt).toContain("完整正文");
    expect(discussPrompt).toContain("并回复确认");
    expect(discussPrompt).toContain("[已脱敏验证码]");

    fireEvent.click(screen.getByTestId("email-detail-draft-reply"));
    expect(onSendPrompt).toHaveBeenCalledTimes(2);
    const draftPrompt = onSendPrompt.mock.calls[1]?.[0] as string;
    expect(draftPrompt).toContain("季度计划确认");
    expect(draftPrompt).toContain("完整正文");
    expect(draftPrompt).toContain("[已脱敏验证码]");
    expect(draftPrompt).toContain("起草");

    fireEvent.click(screen.getByTestId("email-detail-back"));
    await waitFor(() =>
      expect(screen.queryByTestId("email-inbox-detail")).toBeNull(),
    );
    fireEvent.click(screen.getByTestId("email-inbox-item"));
    await waitFor(() =>
      expect(screen.getByTestId("email-detail-body").textContent).toContain(
        "完整正文",
      ),
    );
    expect(screen.queryByTestId("email-detail-loading")).toBeNull();
    expect(
      screen.getByTestId("email-detail-redacted-notice").textContent,
    ).toContain(REDACTION_NOTICE);
    expect(detailCalls).toEqual(["msg-1"]);
  });

  it("falls back to the snippet and shows an error banner when the detail fetch fails", async () => {
    const detailCalls = stubEmailFetch({
      inbox: {
        connected: true,
        accountEmail: "owner@example.com",
        messages: [
          {
            ...INBOX_MESSAGE,
            id: "msg-error",
            subject: "失败邮件",
            snippet: "仅摘要内容",
          },
        ],
      },
      onDetail: () =>
        jsonResponse(
          {
            error: {
              code: "GMAIL_MESSAGE_FAILED",
              message: "upstream failed",
            },
          },
          502,
        ),
    });
    const onSendPrompt = vi.fn();
    render(
      <LocaleProvider>
        <EmailReaderHarness onSendPrompt={onSendPrompt} />
      </LocaleProvider>,
    );

    const item = await screen.findByTestId("email-inbox-item");
    fireEvent.click(item);
    expect(screen.getByTestId("email-inbox-detail").textContent).toContain(
      "仅摘要内容",
    );
    const errorBanner = await screen.findByTestId("email-detail-error");
    expect(errorBanner.textContent).toContain("无法加载完整邮件");
    expect(errorBanner.textContent).toContain("upstream failed");
    expect(screen.getByTestId("email-detail-body").textContent).toContain(
      "仅摘要内容",
    );
    expect(screen.queryByTestId("email-detail-redacted-notice")).toBeNull();

    fireEvent.click(screen.getByTestId("email-detail-discuss"));
    expect(onSendPrompt).toHaveBeenCalledTimes(1);
    expect(onSendPrompt.mock.calls[0]?.[0]).toContain("仅摘要内容");
    expect(detailCalls).toEqual(["msg-error"]);
  });

  it("protects against stale detail responses when the Owner switches messages quickly", async () => {
    let releaseFirst: ((response: Response) => void) | null = null;
    const firstDetailPromise = new Promise<Response>((resolve) => {
      releaseFirst = resolve;
    });
    const secondMessage = {
      ...INBOX_MESSAGE,
      id: "msg-2",
      threadId: "thread-2",
      sender: "Bob <bob@example.com>",
      subject: "第二封邮件",
      snippet: "第二封摘要",
    };
    const detailCalls = stubEmailFetch({
      inbox: {
        connected: true,
        accountEmail: "owner@example.com",
        messages: [INBOX_MESSAGE, secondMessage],
      },
      onDetail: (messageId) => {
        if (messageId === "msg-1") return firstDetailPromise;
        return jsonResponse({
          message: {
            ...FULL_DETAIL.message,
            id: "msg-2",
            threadId: "thread-2",
            sender: secondMessage.sender,
            subject: secondMessage.subject,
            snippet: secondMessage.snippet,
            body: "第二封完整正文",
            redacted: false,
            redactionNotice: null,
          },
        } satisfies GmailMessageDetailResponse);
      },
    });
    const onSendPrompt = vi.fn();
    render(
      <LocaleProvider>
        <EmailReaderHarness onSendPrompt={onSendPrompt} />
      </LocaleProvider>,
    );

    const items = await screen.findAllByTestId("email-inbox-item");
    fireEvent.click(items[0]!);
    expect(screen.getByTestId("email-detail-loading")).toBeTruthy();
    expect(detailCalls).toEqual(["msg-1"]);

    fireEvent.click(screen.getByTestId("email-detail-back"));
    await waitFor(() =>
      expect(screen.queryByTestId("email-inbox-detail")).toBeNull(),
    );
    fireEvent.click(screen.getAllByTestId("email-inbox-item")[1]!);
    await waitFor(() =>
      expect(screen.getByTestId("email-detail-body").textContent).toContain(
        "第二封完整正文",
      ),
    );
    expect(screen.getByTestId("email-detail-subject").textContent).toContain(
      "第二封邮件",
    );
    expect(detailCalls).toEqual(["msg-1", "msg-2"]);

    await act(async () => {
      releaseFirst?.(
        jsonResponse({
          message: {
            ...FULL_DETAIL.message,
            body: "第一封完整正文",
          },
        } satisfies GmailMessageDetailResponse),
      );
      await firstDetailPromise;
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(screen.getByTestId("email-detail-subject").textContent).toContain(
      "第二封邮件",
    );
    expect(screen.getByTestId("email-detail-body").textContent).toContain(
      "第二封完整正文",
    );
    expect(screen.getByTestId("email-detail-body").textContent).not.toContain(
      "第一封完整正文",
    );
    expect(screen.queryByTestId("email-detail-error")).toBeNull();

    fireEvent.click(screen.getByTestId("email-detail-back"));
    await waitFor(() =>
      expect(screen.queryByTestId("email-inbox-detail")).toBeNull(),
    );
    fireEvent.click(screen.getAllByTestId("email-inbox-item")[0]!);
    await waitFor(() =>
      expect(screen.getByTestId("email-detail-body").textContent).toContain(
        "第一封完整正文",
      ),
    );
    expect(detailCalls).toEqual(["msg-1", "msg-2"]);
  });
});
