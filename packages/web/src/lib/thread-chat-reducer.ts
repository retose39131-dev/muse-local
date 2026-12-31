import {
  ACTIVE_RUN_STATUSES,
  type ApprovalDto,
  type ArtifactDto,
  type BrowserStateDto,
  type ChatMessageDto,
  type ChatWidgetDto,
  type MainChatStateResponse,
  type MessageReactionDto,
  type RunDto,
  type RunStatus,
  type RunStepDto,
  type ThreadCommandResponse,
} from "@muse/shared";

export interface ThreadRealtimeEvent {
  type?: string;
  threadId?: string;
  message?: ChatMessageDto;
  messageId?: number;
  clearedAfterMessageId?: number;
  clearedAt?: string;
  delta?: string;
  run?: RunDto;
  runId?: string;
  step?: RunStepDto;
  approval?: ApprovalDto;
  browser?: BrowserStateDto;
  artifact?: ArtifactDto;
  artifactId?: string;
  widget?: ChatWidgetDto;
  widgetId?: string;
  reactions?: MessageReactionDto[];
}

export function isActiveStatus(status: RunStatus): boolean {
  return ACTIVE_RUN_STATUSES.includes(status);
}

export function isTerminalStatus(status: RunStatus): boolean {
  return (
    status === "paused" ||
    status === "completed" ||
    status === "failed" ||
    status === "cancelled"
  );
}

export function shouldAcceptHttpRunUpdate(
  existing: RunDto | null,
  incoming: RunDto,
  allowBudgetResume = false,
): boolean {
  if (!existing || existing.id !== incoming.id) return true;
  if (existing.status === incoming.status) return true;
  if (isTerminalStatus(existing.status)) return false;
  if (incoming.status === "queued") {
    return allowBudgetResume && existing.status === "budget_exceeded";
  }
  if (incoming.status === "running") {
    return (
      existing.status === "queued" ||
      existing.status === "waiting_takeover" ||
      (allowBudgetResume && existing.status === "budget_exceeded")
    );
  }
  return true;
}

export function findExistingRun(
  state: MainChatStateResponse,
  runId: string,
): RunDto | null {
  if (state.latestRun?.id === runId) return state.latestRun;
  if (state.activeRun?.id === runId) return state.activeRun;
  return null;
}

export function sortMessages(messages: ChatMessageDto[]): ChatMessageDto[] {
  return [...messages].sort((a, b) => a.id - b.id);
}

export function upsertMessage(
  messages: ChatMessageDto[],
  message: ChatMessageDto,
): ChatMessageDto[] {
  const index = messages.findIndex((item) => item.id === message.id);
  if (index === -1) {
    return sortMessages([...messages, message]);
  }
  const next = [...messages];
  next[index] = message;
  return next;
}

export function upsertApproval(
  approvals: ApprovalDto[],
  approval: ApprovalDto,
): ApprovalDto[] {
  const index = approvals.findIndex((item) => item.id === approval.id);
  if (index === -1) {
    return [...approvals, approval].sort((a, b) =>
      a.createdAt.localeCompare(b.createdAt),
    );
  }
  const next = [...approvals];
  next[index] = approval;
  return next;
}

export function mergeStep(run: RunDto, step: RunStepDto): RunDto {
  const index = run.steps.findIndex((item) => item.id === step.id);
  const steps =
    index === -1
      ? [...run.steps, step]
      : run.steps.map((item) => (item.id === step.id ? step : item));
  steps.sort((a, b) => a.stepIndex - b.stepIndex || a.id - b.id);
  return { ...run, steps };
}

function isRunVisibleAfterClearBoundary(
  run: RunDto,
  clearedAfterMessageId: number,
  clearedAtMs: number,
): boolean {
  if (isActiveStatus(run.status)) return true;
  if (run.triggerMessageId !== null) {
    return run.triggerMessageId > clearedAfterMessageId;
  }
  return Number.isFinite(clearedAtMs) && Date.parse(run.createdAt) > clearedAtMs;
}

function isWidgetVisibleAfterClearBoundary(
  widget: ChatWidgetDto,
  clearedAfterMessageId: number,
  clearedAtMs: number,
  survivingRunIds: ReadonlySet<string>,
): boolean {
  if (typeof widget.messageId === "number") {
    return widget.messageId > clearedAfterMessageId;
  }
  if (widget.runId && survivingRunIds.has(widget.runId)) {
    return true;
  }
  if (!Number.isFinite(clearedAtMs)) return false;
  const createdMs = Date.parse(widget.createdAt);
  return Number.isFinite(createdMs) && createdMs > clearedAtMs;
}

export function applyRun(
  state: MainChatStateResponse,
  incoming: RunDto,
): MainChatStateResponse {
  const activeRun = isActiveStatus(incoming.status)
    ? incoming
    : state.activeRun?.id === incoming.id
      ? null
      : state.activeRun;

  const clearedId = state.clearedAfterMessageId ?? null;
  const clearedAtMs = state.clearedAt ? Date.parse(state.clearedAt) : Number.NaN;
  if (
    clearedId !== null &&
    !isRunVisibleAfterClearBoundary(incoming, clearedId, clearedAtMs)
  ) {
    const latestRun =
      state.latestRun?.id === incoming.id ? null : state.latestRun;
    return { ...state, activeRun, latestRun };
  }

  let latestRun = state.latestRun;
  if (!latestRun || latestRun.id === incoming.id) {
    latestRun = incoming;
  } else if (incoming.createdAt >= latestRun.createdAt) {
    latestRun = incoming;
  }

  return { ...state, activeRun, latestRun };
}

export function applyHttpRunUpdate(
  state: MainChatStateResponse,
  incoming: RunDto,
  allowBudgetResume = false,
): MainChatStateResponse {
  const existing = findExistingRun(state, incoming.id);
  if (!shouldAcceptHttpRunUpdate(existing, incoming, allowBudgetResume)) {
    return state;
  }
  return applyRun(state, incoming);
}

export function applyStep(
  state: MainChatStateResponse,
  runId: string,
  step: RunStepDto,
): MainChatStateResponse {
  const activeRun =
    state.activeRun?.id === runId
      ? mergeStep(state.activeRun, step)
      : state.activeRun;
  const latestRun =
    state.latestRun?.id === runId
      ? mergeStep(state.latestRun, step)
      : state.latestRun;
  return { ...state, activeRun, latestRun };
}

export function applyThreadCleared(
  state: MainChatStateResponse,
  clearedAfterMessageId: number,
  clearedAt?: string,
): MainChatStateResponse {
  if (
    typeof state.clearedAfterMessageId === "number" &&
    clearedAfterMessageId < state.clearedAfterMessageId
  ) {
    return state;
  }
  const nextClearedAt = clearedAt ?? state.clearedAt ?? null;
  const clearedAtMs = nextClearedAt ? Date.parse(nextClearedAt) : Number.NaN;
  const messages = state.messages.filter(
    (message) => message.id > clearedAfterMessageId,
  );
  const survivingRunIds = new Set<string>();
  for (const message of messages) {
    if (message.runId) survivingRunIds.add(message.runId);
  }
  if (state.activeRun) survivingRunIds.add(state.activeRun.id);
  const widgets = (state.widgets ?? []).filter((widget) =>
    isWidgetVisibleAfterClearBoundary(
      widget,
      clearedAfterMessageId,
      clearedAtMs,
      survivingRunIds,
    ),
  );
  let latestRun = state.latestRun;
  if (
    latestRun &&
    latestRun.id !== state.activeRun?.id &&
    !isRunVisibleAfterClearBoundary(latestRun, clearedAfterMessageId, clearedAtMs)
  ) {
    latestRun = null;
  }
  return {
    ...state,
    messages,
    latestRun,
    widgets,
    clearedAfterMessageId,
    clearedAt: nextClearedAt,
  };
}

export function applyThreadCommandResponse(
  state: MainChatStateResponse,
  response: ThreadCommandResponse,
): MainChatStateResponse {
  if (response.cleared) {
    const boundary =
      response.clearedAfterMessageId ??
      Math.max(0, ...response.messages.map((message) => message.id));
    const clearedAt =
      response.messages[response.messages.length - 1]?.createdAt;
    return applyThreadCleared(state, boundary, clearedAt);
  }
  let messages = state.messages;
  for (const message of response.messages) {
    messages = upsertMessage(messages, message);
  }
  return { ...state, messages };
}

export function applyThreadRealtimeEvent(
  state: MainChatStateResponse,
  event: ThreadRealtimeEvent,
): MainChatStateResponse {
  switch (event.type) {
    case "thread.cleared": {
      if (typeof event.clearedAfterMessageId !== "number") return state;
      return applyThreadCleared(
        state,
        event.clearedAfterMessageId,
        event.clearedAt,
      );
    }
    case "thread.message.created":
    case "thread.message.updated": {
      if (!event.message) return state;
      if (
        typeof state.clearedAfterMessageId === "number" &&
        event.message.id <= state.clearedAfterMessageId
      ) {
        return state;
      }
      return {
        ...state,
        messages: upsertMessage(state.messages, event.message),
      };
    }
    case "message.reaction.updated": {
      if (typeof event.messageId !== "number" || !event.reactions) {
        return state;
      }
      return {
        ...state,
        messages: state.messages.map((message) =>
          message.id === event.messageId
            ? { ...message, reactions: event.reactions! }
            : message,
        ),
      };
    }
    case "thread.message.deleted": {
      if (typeof event.messageId !== "number") return state;
      return {
        ...state,
        messages: state.messages.filter(
          (message) => message.id !== event.messageId,
        ),
      };
    }
    case "thread.message.delta": {
      if (
        typeof event.messageId !== "number" ||
        typeof event.delta !== "string"
      ) {
        return state;
      }
      let found = false;
      const messages = state.messages.map((message) => {
        if (message.id !== event.messageId) return message;
        found = true;
        return {
          ...message,
          content: message.content + event.delta,
          status: "streaming" as const,
        };
      });
      return found ? { ...state, messages } : state;
    }
    case "run.updated": {
      if (!event.run) return state;
      return applyRun(state, event.run);
    }
    case "run.step": {
      if (!event.runId || !event.step) return state;
      return applyStep(state, event.runId, event.step);
    }
    case "approval.created":
    case "approval.updated": {
      if (!event.approval) return state;
      return {
        ...state,
        approvals: upsertApproval(state.approvals ?? [], event.approval),
      };
    }
    case "artifact.published":
    case "artifact.updated": {
      if (!event.artifact) return state;
      const artifacts = state.artifacts ?? [];
      const index = artifacts.findIndex(
        (item) => item.id === event.artifact!.id,
      );
      const next =
        index === -1
          ? [event.artifact, ...artifacts]
          : artifacts.map((item, itemIndex) =>
              itemIndex === index ? event.artifact! : item,
            );
      return { ...state, artifacts: next };
    }
    case "artifact.deleted": {
      if (!event.artifactId) return state;
      return {
        ...state,
        artifacts: (state.artifacts ?? []).filter(
          (item) => item.id !== event.artifactId,
        ),
      };
    }
    case "widget.created": {
      if (!event.widget) return state;
      if (typeof state.clearedAfterMessageId === "number") {
        const survivingRunIds = new Set<string>();
        for (const message of state.messages) {
          if (message.runId) survivingRunIds.add(message.runId);
        }
        if (state.activeRun) survivingRunIds.add(state.activeRun.id);
        const clearedAtMs = state.clearedAt
          ? Date.parse(state.clearedAt)
          : Number.NaN;
        if (
          !isWidgetVisibleAfterClearBoundary(
            event.widget,
            state.clearedAfterMessageId,
            clearedAtMs,
            survivingRunIds,
          )
        ) {
          return state;
        }
      }
      const widgets = state.widgets ?? [];
      const index = widgets.findIndex((item) => item.id === event.widget!.id);
      const next =
        index === -1
          ? [...widgets, event.widget]
          : widgets.map((item, itemIndex) =>
              itemIndex === index ? event.widget! : item,
            );
      return { ...state, widgets: next };
    }
    case "widget.deleted": {
      if (!event.widgetId) return state;
      return {
        ...state,
        widgets: (state.widgets ?? []).filter(
          (item) => item.id !== event.widgetId,
        ),
      };
    }
    default:
      return state;
  }
}
