import type {
  ActivitiesResponse,
  AttachmentListResponse,
  AttachmentResponse,
  BudgetRelaxRequest,
  MainChatStateResponse,
  MessageReactionResponse,
  SelectMessageOptionResponse,
  RunDetailResponse,
  RunDto,
  SendMessageResponse,
  ThreadCommandRequest,
  ThreadCommandResponse,
  ThreadListResponse,
  ThreadResponse,
  ThreadUpdateRequest,
} from "@muse/shared";
import { fetchWithError, request } from "./http";

export const chatApi = {
  activities: (params: { threadId?: string; limit?: number } = {}) => {
    const query = new URLSearchParams();
    if (params.threadId) query.set("threadId", params.threadId);
    if (params.limit) query.set("limit", String(params.limit));
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return request<ActivitiesResponse>(`/api/activities${suffix}`);
  },
  runDetail: (runId: string) =>
    request<RunDetailResponse>(`/api/runs/${encodeURIComponent(runId)}/detail`),
  mainChatState: () =>
    request<MainChatStateResponse>("/api/threads/main"),
  sendMainMessage: (content: string) =>
    request<SendMessageResponse>("/api/threads/main/messages", {
      method: "POST",
      body: JSON.stringify({ content }),
    }),
  threads: (
    params: {
      q?: string;
      archived?: "active" | "archived" | "all";
      kind?: "main" | "side";
    } = {},
  ) => {
    const query = new URLSearchParams();
    if (params.q) query.set("q", params.q);
    if (params.archived) query.set("archived", params.archived);
    if (params.kind) query.set("kind", params.kind);
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return request<ThreadListResponse>(`/api/threads${suffix}`);
  },
  createThread: (title?: string) =>
    request<ThreadResponse>("/api/threads", {
      method: "POST",
      body: JSON.stringify(title ? { title } : {}),
    }),
  updateThread: (threadId: string, body: ThreadUpdateRequest) =>
    request<ThreadResponse>(
      `/api/threads/${encodeURIComponent(threadId)}`,
      {
        method: "PATCH",
        body: JSON.stringify(body),
      },
    ),
  deleteThread: (threadId: string) =>
    request<void>(`/api/threads/${encodeURIComponent(threadId)}`, {
      method: "DELETE",
    }),
  threadState: (threadId: string) =>
    request<MainChatStateResponse>(
      `/api/threads/${encodeURIComponent(threadId)}`,
    ),
  sendThreadMessage: (
    threadId: string,
    content: string,
    attachmentIds?: string[],
    replyToMessageId?: number | null,
  ) =>
    request<SendMessageResponse>(
      `/api/threads/${encodeURIComponent(threadId)}/messages`,
      {
        method: "POST",
        body: JSON.stringify({
          content,
          ...(attachmentIds && attachmentIds.length > 0
            ? { attachmentIds }
            : {}),
          ...(replyToMessageId ? { replyToMessageId } : {}),
        }),
      },
    ),
  threadCommand: (threadId: string, body: ThreadCommandRequest) =>
    request<ThreadCommandResponse>(
      `/api/threads/${encodeURIComponent(threadId)}/commands`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    ),
  markThreadRead: (threadId: string) =>
    request<ThreadResponse>(
      `/api/threads/${encodeURIComponent(threadId)}/read`,
      { method: "POST" },
    ),
  selectThreadOption: (
    threadId: string,
    messageId: number,
    option: string,
  ) =>
    request<SelectMessageOptionResponse>(
      `/api/threads/${encodeURIComponent(threadId)}/messages/${messageId}/selected-option`,
      { method: "POST", body: JSON.stringify({ option }) },
    ),
  addMessageReaction: (threadId: string, messageId: number, emoji: string) =>
    request<MessageReactionResponse>(
      `/api/threads/${encodeURIComponent(threadId)}/messages/${messageId}/reactions`,
      { method: "POST", body: JSON.stringify({ emoji }) },
    ),
  removeMessageReaction: (
    threadId: string,
    messageId: number,
    emoji: string,
  ) =>
    request<MessageReactionResponse>(
      `/api/threads/${encodeURIComponent(threadId)}/messages/${messageId}/reactions?emoji=${encodeURIComponent(emoji)}`,
      { method: "DELETE" },
    ),
  deleteThreadMessage: (threadId: string, messageId: number) =>
    request<void>(
      `/api/threads/${encodeURIComponent(threadId)}/messages/${messageId}`,
      { method: "DELETE" },
    ),
  threadAttachments: (threadId: string) =>
    request<AttachmentListResponse>(
      `/api/threads/${encodeURIComponent(threadId)}/attachments`,
    ),
  uploadAttachment: (threadId: string, file: File) => {
    const form = new FormData();
    form.append("file", file, file.name);
    return fetchWithError<AttachmentResponse>(
      `/api/threads/${encodeURIComponent(threadId)}/attachments`,
      {
        method: "POST",
        body: form,
        headers: { accept: "application/json" },
      },
    );
  },
  pauseRun: (runId: string) =>
    request<RunDto>(`/api/runs/${encodeURIComponent(runId)}/pause`, {
      method: "POST",
    }),
  cancelRun: (runId: string) =>
    request<RunDto>(`/api/runs/${encodeURIComponent(runId)}/cancel`, {
      method: "POST",
    }),
  relaxRunBudget: (runId: string, body: BudgetRelaxRequest = {}) =>
    request<RunDto>(
      `/api/runs/${encodeURIComponent(runId)}/budget/relax`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    ),
};
