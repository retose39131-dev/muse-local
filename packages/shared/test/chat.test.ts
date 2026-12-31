import { describe, expect, it } from "vitest";
import {
  ACTIVE_RUN_STATUSES,
  ACTIVITY_RUN_STATUSES,
  messageOptionSelectionRequestSchema,
  messageReactionRequestSchema,
  presentOptionsParamsSchema,
  RUN_KINDS,
  RUN_STATUSES,
  sendMessageRequestSchema,
  TERMINAL_RUN_STATUSES,
  THREAD_SESSION_COMMANDS,
  threadArchiveFilterSchema,
  threadCommandRequestSchema,
  threadCreateRequestSchema,
  threadUpdateRequestSchema,
  type AttachmentDto,
  type ChatMessageDto,
  type MainChatStateResponse,
  type RunDto,
  type ThreadDto,
} from "../src/index.js";

describe("Chat run statuses and DTOs", () => {
  it("keeps RUN_STATUSES unique and matches the canonical lifecycle states", () => {
    expect(new Set(RUN_STATUSES).size).toBe(RUN_STATUSES.length);
    expect([...RUN_STATUSES]).toEqual([
      "queued",
      "running",
      "waiting_approval",
      "waiting_takeover",
      "budget_exceeded",
      "paused",
      "completed",
      "failed",
      "cancelled",
    ]);
    expect([...RUN_KINDS]).toEqual([
      "chat",
      "routine",
      "event_hook",
      "heartbeat",
      "subagent",
    ]);
  });

  it("keeps active, terminal, and activity status subsets unique and valid", () => {
    const allowed = new Set<string>(RUN_STATUSES);
    for (const subset of [
      ACTIVE_RUN_STATUSES,
      TERMINAL_RUN_STATUSES,
      ACTIVITY_RUN_STATUSES,
    ]) {
      expect(new Set(subset).size).toBe(subset.length);
      for (const status of subset) {
        expect(allowed.has(status)).toBe(true);
      }
    }
    const activeSet = new Set<string>(ACTIVE_RUN_STATUSES);
    for (const status of TERMINAL_RUN_STATUSES) {
      expect(activeSet.has(status)).toBe(false);
    }
  });

  it("validates chat request schemas and keeps DTO exports type-compatible", () => {
    expect(
      sendMessageRequestSchema.safeParse({ content: "   " }).success,
    ).toBe(false);
    expect(
      sendMessageRequestSchema.parse({
        content: "  hello  ",
        attachmentIds: ["att-1"],
        replyToMessageId: 7,
      }),
    ).toEqual({
      content: "hello",
      attachmentIds: ["att-1"],
      replyToMessageId: 7,
    });

    expect(
      threadCreateRequestSchema.parse({ title: "  Side topic  " }),
    ).toEqual({ title: "Side topic" });
    expect(threadUpdateRequestSchema.safeParse({}).success).toBe(false);
    expect(threadUpdateRequestSchema.parse({ pinned: true })).toEqual({
      pinned: true,
    });
    expect(threadArchiveFilterSchema.parse(undefined)).toBe("active");

    expect(
      presentOptionsParamsSchema.safeParse({ options: [] }).success,
    ).toBe(false);
    expect(
      presentOptionsParamsSchema.safeParse({
        options: [{ label: "Yes", sendText: "Yes, proceed" }],
      }).success,
    ).toBe(true);
    expect(
      presentOptionsParamsSchema.safeParse({
        options: Array.from({ length: 13 }, (_, index) => ({
          label: `Option ${index}`,
          sendText: `Send ${index}`,
        })),
      }).success,
    ).toBe(false);

    expect(
      messageOptionSelectionRequestSchema.parse({ option: "  go  " }),
    ).toEqual({ option: "go" });
    expect(
      messageReactionRequestSchema.parse({ emoji: "  👍  " }),
    ).toEqual({ emoji: "👍" });

    expect([...THREAD_SESSION_COMMANDS]).toEqual([
      "/status",
      "/compact",
      "/clear",
    ]);
    expect(threadCommandRequestSchema.parse({ command: "status" })).toEqual({
      command: "/status",
    });
    expect(
      threadCommandRequestSchema.parse({ command: " /compact " }),
    ).toEqual({ command: "/compact" });
    expect(
      threadCommandRequestSchema.safeParse({ command: "/unknown" }).success,
    ).toBe(false);

    const thread: ThreadDto = {
      id: "main",
      kind: "main",
      title: null,
      pinned: false,
      titleManuallySet: false,
      archived: false,
      lastReadAt: null,
      unreadCount: 0,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    const attachment: AttachmentDto = {
      id: "att-1",
      threadId: "main",
      messageId: null,
      name: "notes.txt",
      workspacePath: "notes.txt",
      mimeType: "text/plain",
      size: 5,
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    const message: ChatMessageDto = {
      id: 1,
      threadId: "main",
      role: "owner",
      content: "hi",
      status: "complete",
      runId: null,
      inputTokens: 0,
      outputTokens: 0,
      options: [],
      selectedOption: null,
      selectedOptionAt: null,
      replyToMessageId: null,
      replyTo: null,
      reactions: [],
      attachments: [attachment],
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    const run: RunDto = {
      id: "run-1",
      threadId: "main",
      title: "Test",
      activitySummary: null,
      statusPhrase: null,
      summary: null,
      status: "queued",
      triggerMessageId: 1,
      routineId: null,
      runKind: "chat",
      error: null,
      inputTokens: 0,
      outputTokens: 0,
      createdAt: "2026-01-01T00:00:00.000Z",
      startedAt: null,
      completedAt: null,
      steps: [],
    };
    const state: MainChatStateResponse = {
      thread,
      messages: [message],
      activeRun: run,
      latestRun: run,
      approvals: [],
      artifacts: [],
    };
    expect(state.activeRun?.status).toBe("queued");
  });
});
