import type {
  BrowserStateDto,
  RunDetailResponse,
  RunDto,
  RunStepDetailDto,
} from "@muse/shared";

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export class TaskDetailFakeWebSocket {
  static instances: TaskDetailFakeWebSocket[] = [];
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;

  constructor(_url: string) {
    TaskDetailFakeWebSocket.instances.push(this);
    queueMicrotask(() => this.onopen?.());
  }

  close() {
    this.readyState = 3;
  }

  static emit(payload: unknown) {
    const data = JSON.stringify(payload);
    for (const socket of TaskDetailFakeWebSocket.instances) {
      if (socket.readyState !== 3) socket.onmessage?.({ data });
    }
  }

  static reset() {
    TaskDetailFakeWebSocket.instances = [];
  }
}

export const UNAVAILABLE_EMPTY_BROWSER: BrowserStateDto = {
  available: false,
  availability: "browser_error",
  activeRunId: null,
  activeThreadId: null,
  url: "",
  title: "",
  takeoverLocked: false,
  takeoverThreadId: null,
  takeoverRunId: null,
  tabs: [],
  vncPath: "/api/browser/vnc",
  detail: "Sandbox browser is not available right now.",
};

export function makeFailedRun(overrides: Partial<RunDto> = {}): RunDto {
  return {
    id: "run-fail-1",
    threadId: "main",
    title: "处理：ni shi shiu",
    activitySummary: null,
    statusPhrase: "正在思考…",
    summary: null,
    status: "failed",
    triggerMessageId: 373,
    routineId: null,
    runKind: "chat",
    error: "Tool result is missing for tool call call_ad1203eb0e244e9f9d36753c.",
    inputTokens: 0,
    outputTokens: 0,
    createdAt: "2026-12-30T09:32:23.000Z",
    startedAt: "2026-12-30T09:32:23.000Z",
    completedAt: "2026-12-30T09:32:23.100Z",
    steps: [],
    ...overrides,
  };
}

export function makeFailedModelStep(
  overrides: Partial<RunStepDetailDto> = {},
): RunStepDetailDto {
  return {
    id: 316,
    runId: "run-fail-1",
    stepIndex: 0,
    kind: "model",
    status: "failed",
    provider: "openai",
    model: "deepseek-v4.1-flash",
    toolName: null,
    inputTokens: null,
    outputTokens: null,
    detail: null,
    output: null,
    error: "Tool result is missing for tool call call_ad1203eb0e244e9f9d36753c.",
    durationMs: 46,
    subagentIndex: null,
    subagentLabel: null,
    iconKind: "model",
    startedAt: "2026-12-30T09:32:23.020Z",
    completedAt: "2026-12-30T09:32:23.066Z",
    artifacts: [],
    browserSnapshot: null,
    reasoning: null,
    summaryText: null,
    toolCallSummary: null,
    toolCalls: [],
    hasVisibleContent: false,
    isEmptyModelTurn: false,
    ...overrides,
  };
}

export function makeRunDetailFixture(
  overrides: Partial<RunDetailResponse> = {},
): RunDetailResponse {
  const run = overrides.run ?? makeFailedRun();
  return {
    run,
    runId: run.id,
    threadId: run.threadId,
    title: run.title,
    activitySummary: run.activitySummary,
    statusPhrase: run.statusPhrase,
    summary: run.summary,
    status: run.status,
    routineId: run.routineId,
    runKind: run.runKind,
    inputTokens: run.inputTokens,
    outputTokens: run.outputTokens,
    createdAt: run.createdAt,
    startedAt: run.startedAt,
    completedAt: run.completedAt,
    mainSteps: [makeFailedModelStep({ runId: run.id })],
    subagents: [],
    artifacts: [],
    browser: UNAVAILABLE_EMPTY_BROWSER,
    ...overrides,
  };
}
