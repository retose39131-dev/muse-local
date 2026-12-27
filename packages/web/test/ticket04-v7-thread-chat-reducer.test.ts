import { describe, expect, it } from "vitest";
import type {
  ApprovalDto,
  ChatMessageDto,
  MainChatStateResponse,
  RunDto,
  RunStepDto,
  ThreadDto,
} from "@muse/shared";
import {
  applyHttpRunUpdate,
  applyRun,
  applyStep,
  applyThreadRealtimeEvent,
  findExistingRun,
  isActiveStatus,
  isTerminalStatus,
  mergeStep,
  shouldAcceptHttpRunUpdate,
  sortMessages,
  upsertApproval,
  upsertMessage,
} from "../src/lib/thread-chat-reducer";

const NOW = "2026-12-18T10:00:00.000Z";

const THREAD: ThreadDto = {
  id: "main",
  kind: "main",
  title: "主聊天",
  pinned: false,
  titleManuallySet: false,
  archived: false,
  lastReadAt: null,
  unreadCount: 0,
  createdAt: NOW,
  updatedAt: NOW,
};

function message(overrides: Partial<ChatMessageDto> = {}): ChatMessageDto {
  return {
    id: 1,
    threadId: "main",
    role: "owner",
    content: "你好",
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
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function step(overrides: Partial<RunStepDto> = {}): RunStepDto {
  return {
    id: 1,
    runId: "run-1",
    stepIndex: 0,
    kind: "tool",
    status: "running",
    provider: null,
    model: null,
    toolName: "web_search",
    inputTokens: null,
    outputTokens: null,
    detail: "搜索",
    output: null,
    error: null,
    durationMs: null,
    subagentIndex: null,
    subagentLabel: null,
    iconKind: "search",
    startedAt: NOW,
    completedAt: null,
    ...overrides,
  };
}

function run(overrides: Partial<RunDto> = {}): RunDto {
  return {
    id: "run-1",
    threadId: "main",
    title: "调研",
    activitySummary: null,
    statusPhrase: null,
    summary: null,
    status: "running",
    triggerMessageId: 1,
    routineId: null,
    runKind: "chat",
    error: null,
    inputTokens: 0,
    outputTokens: 0,
    createdAt: NOW,
    startedAt: NOW,
    completedAt: null,
    steps: [],
    ...overrides,
  };
}

function approval(overrides: Partial<ApprovalDto> = {}): ApprovalDto {
  return {
    id: "approval-1",
    runId: "run-1",
    threadId: "main",
    toolCallId: "call-1",
    toolName: "gmail_send_email",
    actionKind: "connector",
    target: "gmail",
    method: "send_email",
    path: null,
    params: {},
    editedParams: null,
    status: "pending",
    decisionKind: "pending",
    decision: "pending",
    decisionScope: "once",
    riskLevel: "normal",
    riskCategory: null,
    canAlwaysAllow: true,
    site: null,
    feedback: null,
    remember: false,
    policyId: null,
    policyRevoked: false,
    humanTitle: "Send email",
    humanDescription: "Phoenix wants to send an email.",
    iconKind: "gmail",
    createdAt: NOW,
    expiresAt: "2026-12-19T10:00:00.000Z",
    decidedAt: null,
    ...overrides,
  };
}

function chatState(
  overrides: Partial<MainChatStateResponse> = {},
): MainChatStateResponse {
  return {
    thread: THREAD,
    messages: [],
    activeRun: null,
    latestRun: null,
    approvals: [],
    artifacts: [],
    ...overrides,
  };
}

describe("Ticket 04 v7 thread chat reducer status reconciliation", () => {
  it("classifies active and terminal Run statuses", () => {
    for (const status of ["queued", "running", "waiting_takeover"] as const) {
      expect(isActiveStatus(status)).toBe(true);
      expect(isTerminalStatus(status)).toBe(false);
    }
    for (const status of [
      "paused",
      "completed",
      "failed",
      "cancelled",
    ] as const) {
      expect(isActiveStatus(status)).toBe(false);
      expect(isTerminalStatus(status)).toBe(true);
    }
    expect(isTerminalStatus("budget_exceeded")).toBe(false);
  });

  it("rejects out-of-order HTTP Run updates once a terminal or active state is reached", () => {
    const running = run({ status: "running" });
    expect(shouldAcceptHttpRunUpdate(null, running)).toBe(true);
    expect(shouldAcceptHttpRunUpdate(run({ id: "run-old" }), running)).toBe(true);
    expect(
      shouldAcceptHttpRunUpdate(run({ status: "completed" }), run({ status: "running" })),
    ).toBe(false);
    expect(
      shouldAcceptHttpRunUpdate(run({ status: "completed" }), run({ status: "failed" })),
    ).toBe(false);
    expect(
      shouldAcceptHttpRunUpdate(run({ status: "running" }), run({ status: "completed" })),
    ).toBe(true);
    expect(
      shouldAcceptHttpRunUpdate(run({ status: "queued" }), run({ status: "running" })),
    ).toBe(true);
    expect(
      shouldAcceptHttpRunUpdate(
        run({ status: "waiting_takeover" }),
        run({ status: "running" }),
      ),
    ).toBe(true);
    expect(
      shouldAcceptHttpRunUpdate(run({ status: "running" }), run({ status: "queued" })),
    ).toBe(false);
    expect(
      shouldAcceptHttpRunUpdate(
        run({ status: "budget_exceeded" }),
        run({ status: "queued" }),
      ),
    ).toBe(false);
    expect(
      shouldAcceptHttpRunUpdate(
        run({ status: "budget_exceeded" }),
        run({ status: "queued" }),
        true,
      ),
    ).toBe(true);
    expect(
      shouldAcceptHttpRunUpdate(
        run({ status: "budget_exceeded" }),
        run({ status: "running" }),
        true,
      ),
    ).toBe(true);
    expect(
      shouldAcceptHttpRunUpdate(run({ status: "running" }), run({ status: "running" })),
    ).toBe(true);
  });

  it("applies accepted HTTP updates monotonically without clearing unrelated active Runs", () => {
    const running = run({ status: "running" });
    const completed = run({ status: "completed" });
    const state = chatState({ activeRun: running, latestRun: running });

    const rejected = applyHttpRunUpdate(state, run({ status: "queued" }));
    expect(rejected).toBe(state);

    const applied = applyHttpRunUpdate(state, completed);
    expect(applied.activeRun).toBeNull();
    expect(applied.latestRun).toEqual(completed);

    const otherActive = chatState({
      activeRun: run({ id: "run-2", status: "running" }),
      latestRun: running,
    });
    const finishedOther = applyHttpRunUpdate(
      otherActive,
      run({ id: "run-1", status: "completed" }),
    );
    expect(finishedOther.activeRun?.id).toBe("run-2");
    expect(finishedOther.latestRun?.status).toBe("completed");
  });

  it("finds the existing Run in latestRun first, then activeRun", () => {
    const latest = run({ id: "run-1", status: "completed" });
    const active = run({ id: "run-2", status: "running" });
    const state = chatState({ latestRun: latest, activeRun: active });
    expect(findExistingRun(state, "run-1")).toBe(latest);
    expect(findExistingRun(state, "run-2")).toBe(active);
    expect(findExistingRun(state, "missing")).toBeNull();
  });

  it("keeps the newest latestRun by createdAt and clears activeRun only for the matching Run", () => {
    const older = run({ id: "run-old", createdAt: "2026-12-18T09:00:00.000Z", status: "completed" });
    const newer = run({ id: "run-new", createdAt: "2026-12-18T11:00:00.000Z", status: "running" });
    const state = chatState({ activeRun: newer, latestRun: newer });

    expect(applyRun(state, older).latestRun).toBe(newer);

    const olderState = chatState({ activeRun: older, latestRun: older });
    const promoted = applyRun(olderState, newer);
    expect(promoted.activeRun).toBe(newer);
    expect(promoted.latestRun).toBe(newer);

    const cleared = applyRun(
      chatState({ activeRun: newer, latestRun: newer }),
      { ...newer, status: "cancelled" },
    );
    expect(cleared.activeRun).toBeNull();
    expect(cleared.latestRun?.status).toBe("cancelled");
  });
});

describe("Ticket 04 v7 thread chat reducer step reconciliation", () => {
  it("merges out-of-order steps by stepIndex then id without mutating the source Run", () => {
    const original = run({
      steps: [step({ id: 10, stepIndex: 2 })],
    });
    const merged = mergeStep(original, step({ id: 1, stepIndex: 0 }));
    const withLateMiddle = mergeStep(merged, step({ id: 5, stepIndex: 1 }));
    expect(withLateMiddle.steps.map((item) => item.id)).toEqual([1, 5, 10]);
    expect(original.steps.map((item) => item.id)).toEqual([10]);

    const updated = mergeStep(withLateMiddle, step({ id: 5, stepIndex: 1, status: "completed" }));
    expect(updated.steps.map((item) => item.id)).toEqual([1, 5, 10]);
    expect(updated.steps[1]?.status).toBe("completed");
  });

  it("applies a step to both activeRun and latestRun when their ids match, and ignores others", () => {
    const shared = run({ id: "run-1", steps: [] });
    const state = chatState({ activeRun: shared, latestRun: shared });
    const next = applyStep(state, "run-1", step({ id: 2, stepIndex: 1 }));
    expect(next.activeRun?.steps).toHaveLength(1);
    expect(next.latestRun?.steps).toHaveLength(1);
    expect(next.activeRun).not.toBe(state.activeRun);

    const untouched = applyStep(state, "run-2", step({ id: 3, stepIndex: 0 }));
    expect(untouched.activeRun).toBe(state.activeRun);
    expect(untouched.latestRun).toBe(state.latestRun);
  });
});

describe("Ticket 04 v7 thread chat reducer messages and approvals", () => {
  it("sorts messages by id and upserts without mutating the input array", () => {
    const messages = [message({ id: 3 }), message({ id: 1 })];
    const sorted = sortMessages(messages);
    expect(sorted.map((item) => item.id)).toEqual([1, 3]);
    expect(messages.map((item) => item.id)).toEqual([3, 1]);

    const inserted = upsertMessage(messages, message({ id: 2, content: "middle" }));
    expect(inserted.map((item) => item.id)).toEqual([1, 2, 3]);
    expect(messages.map((item) => item.id)).toEqual([3, 1]);

    const updated = upsertMessage(inserted, message({ id: 2, content: "updated" }));
    expect(updated.map((item) => item.id)).toEqual([1, 2, 3]);
    expect(updated.find((item) => item.id === 2)?.content).toBe("updated");
    expect(inserted.find((item) => item.id === 2)?.content).toBe("middle");
  });

  it("upserts approvals sorted by createdAt and updates existing entries in place", () => {
    const earlier = approval({ id: "approval-a", createdAt: "2026-12-18T09:00:00.000Z" });
    const later = approval({ id: "approval-b", createdAt: "2026-12-18T11:00:00.000Z" });
    const middle = approval({ id: "approval-c", createdAt: "2026-12-18T10:00:00.000Z" });

    const inserted = upsertApproval([later, earlier], middle);
    expect(inserted.map((item) => item.id)).toEqual([
      "approval-a",
      "approval-c",
      "approval-b",
    ]);

    const decided = approval({
      id: "approval-c",
      status: "approved",
      decision: "approved_once",
      createdAt: "2026-12-18T10:00:00.000Z",
    });
    const updated = upsertApproval(inserted, decided);
    expect(updated.map((item) => item.id)).toEqual([
      "approval-a",
      "approval-c",
      "approval-b",
    ]);
    expect(updated.find((item) => item.id === "approval-c")?.status).toBe("approved");
    expect(inserted.find((item) => item.id === "approval-c")?.status).toBe("pending");
  });
});

describe("Ticket 04 v7 thread chat realtime event patches", () => {
  it("patches streamed messages, reactions, deletions and artifacts immutably", () => {
    const base = chatState({
      messages: [message({ id: 1, content: "Hello" })],
      artifacts: [],
    });

    const streamed = applyThreadRealtimeEvent(base, {
      type: "thread.message.delta",
      messageId: 1,
      delta: " world",
    });
    expect(streamed.messages[0]?.content).toBe("Hello world");
    expect(streamed.messages[0]?.status).toBe("streaming");
    expect(base.messages[0]?.content).toBe("Hello");

    const reacted = applyThreadRealtimeEvent(streamed, {
      type: "message.reaction.updated",
      messageId: 1,
      reactions: [{ emoji: "👍", createdAt: NOW }],
    });
    expect(reacted.messages[0]?.reactions).toHaveLength(1);

    const created = applyThreadRealtimeEvent(reacted, {
      type: "thread.message.created",
      message: message({ id: 2, content: "Second" }),
    });
    expect(created.messages.map((item) => item.id)).toEqual([1, 2]);

    const deleted = applyThreadRealtimeEvent(created, {
      type: "thread.message.deleted",
      messageId: 1,
    });
    expect(deleted.messages.map((item) => item.id)).toEqual([2]);

    const withArtifact = applyThreadRealtimeEvent(deleted, {
      type: "artifact.published",
      artifact: {
        id: "artifact-1",
        title: "Report",
        fileName: "report.md",
        kind: "document",
        mimeType: "text/markdown",
        size: 10,
        threadId: "main",
        runId: "run-1",
        createdAt: NOW,
      },
    });
    expect(withArtifact.artifacts?.[0]?.id).toBe("artifact-1");

    const updatedArtifact = applyThreadRealtimeEvent(withArtifact, {
      type: "artifact.updated",
      artifact: {
        ...withArtifact.artifacts![0]!,
        title: "Updated Report",
      },
    });
    expect(updatedArtifact.artifacts?.[0]?.title).toBe("Updated Report");

    const removedArtifact = applyThreadRealtimeEvent(updatedArtifact, {
      type: "artifact.deleted",
      artifactId: "artifact-1",
    });
    expect(removedArtifact.artifacts).toEqual([]);
  });

  it("applies Run and step events and ignores malformed or unknown events", () => {
    const state = chatState({
      activeRun: run({ id: "run-1", steps: [] }),
      latestRun: run({ id: "run-1", steps: [] }),
    });

    const withStep = applyThreadRealtimeEvent(state, {
      type: "run.step",
      runId: "run-1",
      step: step({ id: 4, stepIndex: 1 }),
    });
    expect(withStep.activeRun?.steps).toHaveLength(1);

    const completed = applyThreadRealtimeEvent(withStep, {
      type: "run.updated",
      run: run({ id: "run-1", status: "completed", steps: withStep.activeRun!.steps }),
    });
    expect(completed.activeRun).toBeNull();
    expect(completed.latestRun?.status).toBe("completed");

    expect(applyThreadRealtimeEvent(completed, { type: "unknown.event" })).toBe(completed);
    expect(applyThreadRealtimeEvent(completed, { type: "run.step" })).toBe(completed);
    expect(applyThreadRealtimeEvent(completed, { type: "run.updated" })).toBe(completed);
    expect(
      applyThreadRealtimeEvent(completed, { type: "thread.message.delta", messageId: 1 }),
    ).toBe(completed);
  });
});
