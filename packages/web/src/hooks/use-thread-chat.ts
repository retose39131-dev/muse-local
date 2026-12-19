import { useCallback, useEffect, useRef, useState } from "react";
import {
  ACTIVE_RUN_STATUSES,
  type ApprovalDecisionRequest,
  type ApprovalDto,
  type ArtifactDto,
  type BrowserStateDto,
  type ChatMessageDto,
  type MainChatStateResponse,
  type MessageReactionDto,
  type RunDto,
  type RunStatus,
  type RunStepDto,
  type ThreadSessionCommand,
} from "@muse/shared";
import { api } from "../lib/api";
import { browserIsAvailable } from "../lib/browser-activity";
import { errorMessage } from "../lib/errors";

export type ConnectionState = "connecting" | "online" | "reconnecting";

function isActiveStatus(status: RunStatus): boolean {
  return ACTIVE_RUN_STATUSES.includes(status);
}

function isTerminalStatus(status: RunStatus): boolean {
  return (
    status === "paused" ||
    status === "completed" ||
    status === "failed" ||
    status === "cancelled"
  );
}

function shouldAcceptHttpRunUpdate(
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

function findExistingRun(
  state: MainChatStateResponse,
  runId: string,
): RunDto | null {
  if (state.latestRun?.id === runId) return state.latestRun;
  if (state.activeRun?.id === runId) return state.activeRun;
  return null;
}

function sortMessages(messages: ChatMessageDto[]): ChatMessageDto[] {
  return [...messages].sort((a, b) => a.id - b.id);
}

function upsertMessage(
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

function upsertApproval(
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

function mergeStep(run: RunDto, step: RunStepDto): RunDto {
  const index = run.steps.findIndex((item) => item.id === step.id);
  const steps =
    index === -1
      ? [...run.steps, step]
      : run.steps.map((item) => (item.id === step.id ? step : item));
  steps.sort((a, b) => a.stepIndex - b.stepIndex || a.id - b.id);
  return { ...run, steps };
}

function applyRun(state: MainChatStateResponse, incoming: RunDto): MainChatStateResponse {
  const run = incoming;

  const activeRun = isActiveStatus(run.status)
    ? run
    : state.activeRun?.id === run.id
      ? null
      : state.activeRun;

  let latestRun = state.latestRun;
  if (!latestRun || latestRun.id === run.id) {
    latestRun = run;
  } else if (run.createdAt >= latestRun.createdAt) {
    latestRun = run;
  }

  return { ...state, activeRun, latestRun };
}

function applyStep(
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

export interface ThreadChatController {
  state: MainChatStateResponse | null;
  loading: boolean;
  error: string | null;
  connection: ConnectionState;
  sending: boolean;
  commandBusy: boolean;
  actionPending: "pause" | "cancel" | "relax" | null;
  approvalPendingId: string | null;
  browser: BrowserStateDto | null;
  browserLoaded: boolean;
  browserActionPending: boolean;
  takeoverBrowser: () => Promise<boolean>;
  releaseBrowser: () => Promise<boolean>;
  refreshBrowser: () => Promise<void>;
  sendMessage: (
    content: string,
    attachmentIds?: string[],
    replyToMessageId?: number | null,
  ) => Promise<boolean>;
  sendThreadCommand: (
    command: ThreadSessionCommand,
    usageDisplay?: boolean,
  ) => Promise<boolean>;
  answerQuickOption: (messageId: number, option: string) => Promise<boolean>;
  toggleReaction: (messageId: number, emoji: string) => Promise<boolean>;
  deleteMessage: (messageId: number) => Promise<boolean>;
  pauseActiveRun: () => Promise<void>;
  cancelActiveRun: () => Promise<void>;
  stopRun: (runId: string, action: "pause" | "cancel") => Promise<void>;
  relaxRunBudget: (runId: string) => Promise<void>;
  decideApproval: (
    approvalId: string,
    request: ApprovalDecisionRequest,
  ) => Promise<boolean>;
  deleteArtifact: (artifactId: string) => Promise<boolean>;
  refresh: () => Promise<void>;
}

export function useThreadChat(threadId: string): ThreadChatController {
  const [state, setState] = useState<MainChatStateResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [connection, setConnection] = useState<ConnectionState>("connecting");
  const [sending, setSending] = useState(false);
  const [commandBusy, setCommandBusy] = useState(false);
  const [actionPending, setActionPending] = useState<
    "pause" | "cancel" | "relax" | null
  >(null);
  const [approvalPendingId, setApprovalPendingId] = useState<string | null>(
    null,
  );
  const [browser, setBrowser] = useState<BrowserStateDto | null>(null);
  const [browserLoaded, setBrowserLoaded] = useState(false);
  const [browserActionPending, setBrowserActionPending] = useState(false);
  const mountedRef = useRef(true);
  const stateRef = useRef(state);
  stateRef.current = state;
  const optionPendingRef = useRef<number | null>(null);
  const reactionPendingRef = useRef<Set<string>>(new Set());
  const deletePendingRef = useRef<Set<number>>(new Set());

  const refreshBrowser = useCallback(async () => {
    try {
      const response = await api.browserState(threadId);
      if (mountedRef.current) setBrowser(response.browser);
    } catch {
      // Browser state is optional; ignore unavailable Sandbox responses here.
    } finally {
      if (mountedRef.current) setBrowserLoaded(true);
    }
  }, [threadId]);

  const browserAlive = browserIsAvailable(browser);
  useEffect(() => {
    if (!browserAlive) return;
    const timer = window.setInterval(() => {
      void refreshBrowser();
    }, 5_000);
    return () => window.clearInterval(timer);
  }, [browserAlive, refreshBrowser]);

  const refresh = useCallback(async () => {
    try {
      const next = await api.threadState(threadId);
      if (!mountedRef.current) return;
      setState(next);
      setError(null);
    } catch (caught) {
      if (!mountedRef.current) return;
      setError(errorMessage(caught, "Unable to load Thread"));
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [threadId]);

  useEffect(() => {
    mountedRef.current = true;
    setState(null);
    setLoading(true);
    setError(null);
    setBrowserLoaded(false);
    let disposed = false;
    let socket: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let attempt = 0;

    const handleEvent = (payload: unknown) => {
      if (!payload || typeof payload !== "object") return;
      const event = payload as {
        type?: string;
        threadId?: string;
        message?: ChatMessageDto;
        messageId?: number;
        delta?: string;
        run?: RunDto;
        runId?: string;
        step?: RunStepDto;
        approval?: ApprovalDto;
        browser?: BrowserStateDto;
        artifact?: ArtifactDto;
        artifactId?: string;
        reactions?: MessageReactionDto[];
      };
      if (event.type === "browser.updated") {
        if (event.browser) setBrowser(event.browser);
        return;
      }
      if (event.threadId !== undefined && event.threadId !== threadId) {
        return;
      }
      setState((current) => {
        if (!current) return current;
        switch (event.type) {
          case "thread.message.created":
          case "thread.message.updated": {
            if (!event.message) return current;
            return {
              ...current,
              messages: upsertMessage(current.messages, event.message),
            };
          }
          case "message.reaction.updated": {
            if (typeof event.messageId !== "number" || !event.reactions) {
              return current;
            }
            return {
              ...current,
              messages: current.messages.map((message) =>
                message.id === event.messageId
                  ? { ...message, reactions: event.reactions! }
                  : message,
              ),
            };
          }
          case "thread.message.deleted": {
            if (typeof event.messageId !== "number") return current;
            return {
              ...current,
              messages: current.messages.filter(
                (message) => message.id !== event.messageId,
              ),
            };
          }
          case "thread.message.delta": {
            if (
              typeof event.messageId !== "number" ||
              typeof event.delta !== "string"
            ) {
              return current;
            }
            let found = false;
            const messages = current.messages.map((message) => {
              if (message.id !== event.messageId) return message;
              found = true;
              return {
                ...message,
                content: message.content + event.delta,
                status: "streaming" as const,
              };
            });
            return found ? { ...current, messages } : current;
          }
          case "run.updated": {
            if (!event.run) return current;
            return applyRun(current, event.run);
          }
          case "run.step": {
            if (!event.runId || !event.step) return current;
            return applyStep(current, event.runId, event.step);
          }
          case "approval.created":
          case "approval.updated": {
            if (!event.approval) return current;
            return {
              ...current,
              approvals: upsertApproval(current.approvals ?? [], event.approval),
            };
          }
          case "artifact.published":
          case "artifact.updated": {
            if (!event.artifact) return current;
            const artifacts = current.artifacts ?? [];
            const index = artifacts.findIndex(
              (item) => item.id === event.artifact!.id,
            );
            const next =
              index === -1
                ? [event.artifact, ...artifacts]
                : artifacts.map((item, itemIndex) =>
                    itemIndex === index ? event.artifact! : item,
                  );
            return { ...current, artifacts: next };
          }
          case "artifact.deleted": {
            if (!event.artifactId) return current;
            return {
              ...current,
              artifacts: (current.artifacts ?? []).filter(
                (item) => item.id !== event.artifactId,
              ),
            };
          }
          default:
            return current;
        }
      });
    };

    const connect = () => {
      if (disposed) return;
      setConnection(attempt === 0 ? "connecting" : "reconnecting");
      const protocol = window.location.protocol === "https:" ? "wss" : "ws";
      socket = new WebSocket(`${protocol}://${window.location.host}/api/ws`);
      socket.onopen = () => {
        if (disposed) return;
        attempt = 0;
        setConnection("online");
        void refresh();
        void refreshBrowser();
      };
      socket.onmessage = (messageEvent) => {
        try {
          handleEvent(JSON.parse(String(messageEvent.data)));
        } catch {
          // Ignore malformed frames.
        }
      };
      socket.onerror = () => {
        socket?.close();
      };
      socket.onclose = () => {
        if (disposed) return;
        setConnection("reconnecting");
        const delay = Math.min(3_000, 400 * 2 ** Math.min(attempt, 3));
        attempt += 1;
        reconnectTimer = window.setTimeout(connect, delay);
      };
    };

    void refresh();
    void refreshBrowser();
    connect();

    return () => {
      disposed = true;
      mountedRef.current = false;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, [refresh, refreshBrowser, threadId]);

  const sendMessage = useCallback(
    async (
      content: string,
      attachmentIds?: string[],
      replyToMessageId?: number | null,
    ): Promise<boolean> => {
      const trimmed = content.trim();
      if (!trimmed) return false;
      setSending(true);
      setError(null);
      try {
        const response = await api.sendThreadMessage(
          threadId,
          trimmed,
          attachmentIds,
          replyToMessageId,
        );
        setState((current) => {
          if (!current) return current;
          const withMessage = {
            ...current,
            messages: upsertMessage(current.messages, response.message),
          };
          const existing = findExistingRun(withMessage, response.run.id);
          if (!shouldAcceptHttpRunUpdate(existing, response.run)) {
            return withMessage;
          }
          return applyRun(withMessage, response.run);
        });
        return true;
      } catch (caught) {
        setError(errorMessage(caught, "Unable to send message"));
        return false;
      } finally {
        setSending(false);
      }
    },
    [threadId],
  );

  const sendThreadCommand = useCallback(
    async (
      command: ThreadSessionCommand,
      usageDisplay?: boolean,
    ): Promise<boolean> => {
      if (commandBusy) return false;
      setCommandBusy(true);
      setError(null);
      try {
        const response = await api.threadCommand(threadId, {
          command,
          ...(usageDisplay !== undefined ? { usageDisplay } : {}),
        });
        setState((current) => {
          if (!current) return current;
          let messages = current.messages;
          for (const message of response.messages) {
            messages = upsertMessage(messages, message);
          }
          return { ...current, messages };
        });
        return true;
      } catch (caught) {
        setError(errorMessage(caught, "Unable to run the command"));
        return false;
      } finally {
        setCommandBusy(false);
      }
    },
    [commandBusy, threadId],
  );

  const answerQuickOption = useCallback(
    async (messageId: number, option: string): Promise<boolean> => {
      const current = stateRef.current;
      const target = current?.messages.find((message) => message.id === messageId);
      if (!target || target.options.length === 0) return false;
      if (target.selectedOption) return false;
      if (optionPendingRef.current !== null) return false;
      optionPendingRef.current = messageId;
      setError(null);
      setState((value) =>
        value
          ? {
              ...value,
              messages: value.messages.map((message) =>
                message.id === messageId
                  ? { ...message, selectedOption: option }
                  : message,
              ),
            }
          : value,
      );
      try {
        const response = await api.selectThreadOption(
          threadId,
          messageId,
          option,
        );
        setState((value) =>
          value
            ? {
                ...value,
                messages: upsertMessage(value.messages, response.message),
              }
            : value,
        );
        if (!response.selected) return false;
        return await sendMessage(option);
      } catch (caught) {
        setError(errorMessage(caught, "Unable to select the quick option"));
        setState((value) =>
          value
            ? {
                ...value,
                messages: value.messages.map((message) =>
                  message.id === messageId ? target : message,
                ),
              }
            : value,
        );
        return false;
      } finally {
        optionPendingRef.current = null;
      }
    },
    [sendMessage, threadId],
  );

  const toggleReaction = useCallback(
    async (messageId: number, emoji: string): Promise<boolean> => {
      const key = `${messageId}:${emoji}`;
      if (reactionPendingRef.current.has(key)) return false;
      reactionPendingRef.current.add(key);
      setError(null);
      try {
        const message = stateRef.current?.messages.find(
          (item) => item.id === messageId,
        );
        const active = message?.reactions.some((reaction) => reaction.emoji === emoji) ?? false;
        const response = active
          ? await api.removeMessageReaction(threadId, messageId, emoji)
          : await api.addMessageReaction(threadId, messageId, emoji);
        setState((value) =>
          value
            ? {
                ...value,
                messages: upsertMessage(value.messages, response.message),
              }
            : value,
        );
        return true;
      } catch (caught) {
        setError(errorMessage(caught, "Unable to update reaction"));
        return false;
      } finally {
        reactionPendingRef.current.delete(key);
      }
    },
    [threadId],
  );

  const deleteMessage = useCallback(
    async (messageId: number): Promise<boolean> => {
      if (deletePendingRef.current.has(messageId)) return false;
      deletePendingRef.current.add(messageId);
      setError(null);
      try {
        await api.deleteThreadMessage(threadId, messageId);
        setState((value) =>
          value
            ? {
                ...value,
                messages: value.messages.filter(
                  (message) => message.id !== messageId,
                ),
              }
            : value,
        );
        return true;
      } catch (caught) {
        setError(errorMessage(caught, "Unable to delete message"));
        return false;
      } finally {
        deletePendingRef.current.delete(messageId);
      }
    },
    [threadId],
  );

  const stopRun = useCallback(
    async (runId: string, action: "pause" | "cancel") => {
      if (actionPending) return;
      setActionPending(action);
      setError(null);
      try {
        const updated =
          action === "pause"
            ? await api.pauseRun(runId)
            : await api.cancelRun(runId);
        setState((current) => {
          if (!current) return current;
          const existing = findExistingRun(current, updated.id);
          return shouldAcceptHttpRunUpdate(existing, updated)
            ? applyRun(current, updated)
            : current;
        });
      } catch (caught) {
        setError(
          errorMessage(
            caught,
            action === "pause"
              ? "Unable to pause the Run"
              : "Unable to cancel the Run",
          ),
        );
      } finally {
        setActionPending(null);
      }
    },
    [actionPending],
  );

  const relaxRunBudget = useCallback(
    async (runId: string) => {
      if (actionPending) return;
      setActionPending("relax");
      setError(null);
      try {
        const updated = await api.relaxRunBudget(runId);
        setState((current) => {
          if (!current) return current;
          const existing = findExistingRun(current, updated.id);
          return shouldAcceptHttpRunUpdate(existing, updated, true)
            ? applyRun(current, updated)
            : current;
        });
      } catch (caught) {
        setError(errorMessage(caught, "Unable to raise the Run budget"));
      } finally {
        setActionPending(null);
      }
    },
    [actionPending],
  );

  const pauseActiveRun = useCallback(async () => {
    const run = state?.activeRun;
    if (!run) return;
    await stopRun(run.id, "pause");
  }, [state?.activeRun, stopRun]);

  const cancelActiveRun = useCallback(async () => {
    const run = state?.activeRun;
    if (!run) return;
    await stopRun(run.id, "cancel");
  }, [state?.activeRun, stopRun]);

  const decideApproval = useCallback(
    async (
      approvalId: string,
      request: ApprovalDecisionRequest,
    ): Promise<boolean> => {
      if (approvalPendingId) return false;
      setApprovalPendingId(approvalId);
      setError(null);
      try {
        const response = await api.decideApproval(approvalId, request);
        setState((current) =>
          current
            ? {
                ...current,
                approvals: upsertApproval(
                  current.approvals ?? [],
                  response.approval,
                ),
              }
            : current,
        );
        return true;
      } catch (caught) {
        setError(errorMessage(caught, "Unable to record approval decision"));
        return false;
      } finally {
        setApprovalPendingId(null);
      }
    },
    [approvalPendingId],
  );

  const takeoverBrowser = useCallback(async (): Promise<boolean> => {
    if (browserActionPending) return false;
    setBrowserActionPending(true);
    setError(null);
    try {
      const response = await api.takeoverBrowser({ threadId });
      setBrowser(response.browser);
      if (response.run) {
        const incoming = response.run;
        setState((current) => {
          if (!current) return current;
          const existing = findExistingRun(current, incoming.id);
          return shouldAcceptHttpRunUpdate(existing, incoming)
            ? applyRun(current, incoming)
            : current;
        });
      }
      return true;
    } catch (caught) {
      setError(errorMessage(caught, "Unable to start browser Takeover"));
      return false;
    } finally {
      setBrowserActionPending(false);
    }
  }, [browserActionPending, threadId]);

  const releaseBrowser = useCallback(async (): Promise<boolean> => {
    if (browserActionPending) return false;
    setBrowserActionPending(true);
    setError(null);
    try {
      const response = await api.releaseBrowser({ threadId });
      setBrowser(response.browser);
      if (response.run) {
        const incoming = response.run;
        setState((current) => {
          if (!current) return current;
          const existing = findExistingRun(current, incoming.id);
          return shouldAcceptHttpRunUpdate(existing, incoming)
            ? applyRun(current, incoming)
            : current;
        });
      }
      return true;
    } catch (caught) {
      setError(errorMessage(caught, "Unable to hand the browser back to Muse"));
      return false;
    } finally {
      setBrowserActionPending(false);
    }
  }, [browserActionPending, threadId]);

  const deleteArtifact = useCallback(async (artifactId: string): Promise<boolean> => {
    try {
      await api.deleteArtifact(artifactId);
      setState((current) =>
        current
          ? {
              ...current,
              artifacts: (current.artifacts ?? []).filter(
                (item) => item.id !== artifactId,
              ),
            }
          : current,
      );
      return true;
    } catch (caught) {
      setError(errorMessage(caught, "Unable to delete Artifact"));
      return false;
    }
  }, []);

  return {
    state,
    loading,
    error,
    connection,
    sending,
    commandBusy,
    actionPending,
    approvalPendingId,
    browser,
    browserLoaded,
    browserActionPending,
    takeoverBrowser,
    releaseBrowser,
    refreshBrowser,
    sendMessage,
    sendThreadCommand,
    answerQuickOption,
    toggleReaction,
    deleteMessage,
    pauseActiveRun,
    cancelActiveRun,
    stopRun,
    relaxRunBudget,
    decideApproval,
    deleteArtifact,
    refresh,
  };
}
