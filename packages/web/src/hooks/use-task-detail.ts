import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  BrowserSnapshotDto,
  RunDetailResponse,
  RunDto,
  RunStepDetailDto,
  RunStepDto,
  SubagentDetailDto,
  SubagentDto,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { useI18n } from "../lib/i18n";
import { useRealtimeEvents } from "./use-realtime-events";

export interface TimelineItem {
  id: string;
  step: RunStepDetailDto;
  subagentLabel?: string;
}

function parseModelDetail(raw: string | null | undefined): {
  reasoning: string | null;
  summaryText: string | null;
  toolCalls: RunStepDetailDto["toolCalls"];
  toolCallSummary: string | null;
  hasVisibleContent: boolean;
} {
  if (!raw) {
    return {
      reasoning: null,
      summaryText: null,
      toolCalls: [],
      toolCallSummary: null,
      hasVisibleContent: false,
    };
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("invalid");
    }
    const reasoning =
      typeof parsed.reasoning === "string" && parsed.reasoning.trim().length > 0
        ? parsed.reasoning
        : null;
    const summaryText =
      typeof parsed.textPreview === "string" &&
      parsed.textPreview.trim().length > 0
        ? parsed.textPreview
        : null;
    const toolCalls: RunStepDetailDto["toolCalls"] = [];
    if (Array.isArray(parsed.toolCalls)) {
      for (const item of parsed.toolCalls) {
        if (!item || typeof item !== "object" || Array.isArray(item)) continue;
        const record = item as Record<string, unknown>;
        if (typeof record.name !== "string") continue;
        toolCalls.push({
          name: record.name,
          argumentsSummary:
            typeof record.argumentsSummary === "string"
              ? record.argumentsSummary
              : "",
        });
      }
    }
    const toolCallSummary =
      toolCalls.length > 0
        ? toolCalls
            .map((call) =>
              call.argumentsSummary
                ? `${call.name} ${call.argumentsSummary}`
                : call.name,
            )
            .join("\n")
        : null;
    return {
      reasoning,
      summaryText,
      toolCalls,
      toolCallSummary,
      hasVisibleContent: parsed.hasVisibleContent === true,
    };
  } catch {
    return {
      reasoning: null,
      summaryText: null,
      toolCalls: [],
      toolCallSummary: null,
      hasVisibleContent: false,
    };
  }
}

function parseBrowserSnapshot(
  output: string | null | undefined,
): BrowserSnapshotDto | null {
  if (!output) return null;
  try {
    const parsed = JSON.parse(output) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    if (typeof parsed.url !== "string" || typeof parsed.title !== "string") {
      return null;
    }
    return {
      url: parsed.url,
      title: parsed.title,
      text: typeof parsed.text === "string" ? parsed.text : null,
    };
  } catch {
    return null;
  }
}

function enrichStep(step: RunStepDto): RunStepDetailDto {
  const incoming = step as RunStepDto & Partial<RunStepDetailDto>;
  const model = step.kind === "model" ? parseModelDetail(step.detail) : null;
  const reasoning = model?.reasoning ?? incoming.reasoning ?? null;
  const summaryText = model?.summaryText ?? incoming.summaryText ?? null;
  const toolCalls =
    model && model.toolCalls.length > 0
      ? model.toolCalls
      : (incoming.toolCalls ?? []);
  const toolCallSummary =
    model?.toolCallSummary ?? incoming.toolCallSummary ?? null;
  const hasVisibleContent =
    model?.hasVisibleContent === true || incoming.hasVisibleContent === true;
  const browserSnapshot =
    (step.iconKind === "browser"
      ? parseBrowserSnapshot(step.output)
      : null) ??
    incoming.browserSnapshot ??
    null;
  return {
    ...step,
    iconKind: step.iconKind ?? "tool",
    artifacts: incoming.artifacts ?? [],
    browserSnapshot,
    reasoning,
    summaryText,
    toolCallSummary,
    toolCalls,
    hasVisibleContent,
    isEmptyModelTurn:
      incoming.isEmptyModelTurn ??
      (step.kind === "model" &&
        step.status === "completed" &&
        !reasoning &&
        !hasVisibleContent &&
        !summaryText),
  };
}

function mergeStepDetail(
  existing: RunStepDetailDto | undefined,
  incoming: RunStepDto,
): RunStepDetailDto {
  const enriched = enrichStep(incoming);
  if (!existing) return enriched;
  const reasoning = enriched.reasoning ?? existing.reasoning;
  const summaryText = enriched.summaryText ?? existing.summaryText;
  const toolCalls =
    enriched.toolCalls.length > 0 ? enriched.toolCalls : existing.toolCalls;
  const hasVisibleContent =
    enriched.hasVisibleContent || existing.hasVisibleContent;
  return {
    ...existing,
    ...incoming,
    iconKind: incoming.iconKind ?? existing.iconKind,
    artifacts:
      enriched.artifacts.length > 0 ? enriched.artifacts : existing.artifacts,
    browserSnapshot:
      enriched.browserSnapshot ?? existing.browserSnapshot,
    reasoning,
    summaryText,
    toolCallSummary:
      enriched.toolCallSummary ?? existing.toolCallSummary,
    toolCalls,
    hasVisibleContent,
    isEmptyModelTurn:
      incoming.kind === "model" &&
      incoming.status === "completed" &&
      !reasoning &&
      !hasVisibleContent &&
      !summaryText,
  };
}

function mergeSteps(
  existing: RunStepDetailDto[],
  incoming: RunStepDto[],
): RunStepDetailDto[] {
  const merged = new Map(existing.map((step) => [step.id, step]));
  for (const step of incoming) {
    merged.set(step.id, mergeStepDetail(merged.get(step.id), step));
  }
  return [...merged.values()].sort(
    (a, b) => a.stepIndex - b.stepIndex || a.id - b.id,
  );
}

function upsertSubagent(
  existing: SubagentDetailDto[],
  incoming: SubagentDto,
): SubagentDetailDto[] {
  const current = existing.find((agent) => agent.index === incoming.index);
  const next: SubagentDetailDto = current
    ? { ...current, ...incoming, steps: current.steps }
    : { ...incoming, steps: [] };
  const others = existing.filter((agent) => agent.index !== incoming.index);
  return [...others, next].sort((a, b) => a.index - b.index);
}

export function useTaskDetail(runId: string) {
  const { t } = useI18n();
  const [detail, setDetail] = useState<RunDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string>("summary");
  const [showModelTurns, setShowModelTurns] = useState(false);
  const [browserBusy, setBrowserBusy] = useState(false);
  const [browserError, setBrowserError] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    api
      .runDetail(runId)
      .then((response) => setDetail(response))
      .catch((caught) => setError(errorMessage(caught)))
      .finally(() => setLoading(false));
  }, [runId]);

  useEffect(() => {
    load();
  }, [load]);

  useRealtimeEvents(
    [
      "run.step",
      "run.subagent",
      "run.updated",
      "browser.updated",
    ],
    (event) => {
      if (event.type === "run.step" && event.step) {
        const step = event.step as RunStepDto;
        const eventRunId =
          typeof event.runId === "string" ? event.runId : step.runId;
        if (eventRunId !== runId) return;
        setDetail((current) => {
          if (!current) return current;
          if (step.subagentIndex === null || step.subagentIndex === undefined) {
            return {
              ...current,
              mainSteps: mergeSteps(current.mainSteps, [step]),
            };
          }
          const subagentIndex = step.subagentIndex;
          const existingAgent = current.subagents.find(
            (agent) => agent.index === subagentIndex,
          );
          if (!existingAgent) {
            const number = String(subagentIndex).padStart(2, "0");
            const stub: SubagentDetailDto = {
              index: subagentIndex,
              number,
              label: step.subagentLabel ?? `子智能体 ${number}`,
              task: "",
              status: "running",
              statusPhrase: null,
              summary: null,
              inputTokens: 0,
              outputTokens: 0,
              startedAt: step.startedAt,
              completedAt: null,
              steps: [enrichStep(step)],
            };
            return {
              ...current,
              subagents: [...current.subagents, stub].sort(
                (a, b) => a.index - b.index,
              ),
            };
          }
          return {
            ...current,
            subagents: current.subagents.map((agent) =>
              agent.index === subagentIndex
                ? { ...agent, steps: mergeSteps(agent.steps, [step]) }
                : agent,
            ),
          };
        });
        return;
      }
      if (event.type === "run.subagent" && event.subagent) {
        const subagent = event.subagent as SubagentDto;
        const eventRunId = typeof event.runId === "string" ? event.runId : null;
        if (eventRunId !== runId) return;
        setDetail((current) => {
          if (!current) return current;
          return {
            ...current,
            subagents: upsertSubagent(current.subagents, subagent),
          };
        });
        return;
      }
      if (event.type === "run.updated" && event.run) {
        const run = event.run as RunDto;
        if (run.id !== runId) return;
        setDetail((current) => {
          if (!current) return current;
          const mainIncoming = run.steps.filter(
            (step) => step.subagentIndex === null,
          );
          const grouped = new Map<number, RunStepDto[]>();
          for (const step of run.steps) {
            if (step.subagentIndex === null) continue;
            const bucket = grouped.get(step.subagentIndex);
            if (bucket) bucket.push(step);
            else grouped.set(step.subagentIndex, [step]);
          }
          const subagents = current.subagents.map((agent) => {
            const incomingSteps = grouped.get(agent.index);
            return incomingSteps
              ? { ...agent, steps: mergeSteps(agent.steps, incomingSteps) }
              : agent;
          });
          return {
            ...current,
            run,
            title: run.title,
            summary: run.summary ?? current.summary,
            activitySummary: run.activitySummary,
            statusPhrase: run.statusPhrase,
            status: run.status,
            inputTokens: run.inputTokens,
            outputTokens: run.outputTokens,
            completedAt: run.completedAt,
            startedAt: run.startedAt,
            mainSteps: mergeSteps(current.mainSteps, mainIncoming),
            subagents,
          };
        });
        return;
      }
      if (event.type === "browser.updated" && event.browser) {
        const browser = event.browser as NonNullable<
          RunDetailResponse["browser"]
        >;
        setDetail((current) => {
          if (!current) return current;
          const eventThreadId =
            typeof event.threadId === "string" ? event.threadId : null;
          if (eventThreadId && eventThreadId !== current.threadId) {
            return current;
          }
          return { ...current, browser };
        });
      }
    },
  );

  const timeline = useMemo<TimelineItem[]>(() => {
    if (!detail) return [];
    const main = detail.mainSteps.map((step) => ({
      id: `main-${step.id}`,
      step,
    }));
    const sub = detail.subagents.flatMap((agent) =>
      agent.steps.map((step) => ({
        id: `sub-${agent.index}-${step.id}`,
        step,
        subagentLabel: `${t("Sub-agent")} ${agent.number}`,
      })),
    );
    return [...main, ...sub];
  }, [detail, t]);

  const visibleMainSteps = useMemo(
    () =>
      detail
        ? detail.mainSteps.filter(
            (step) =>
              showModelTurns ||
              !(step.kind === "model" && step.isEmptyModelTurn),
          )
        : [],
    [detail, showModelTurns],
  );

  const selectedStep = timeline.find((item) => item.id === selectedId) ?? null;

  useEffect(() => {
    if (
      !showModelTurns &&
      selectedStep?.step.kind === "model" &&
      selectedStep.step.isEmptyModelTurn
    ) {
      setSelectedId("summary");
    }
  }, [showModelTurns, selectedStep]);

  const handleTakeover = async () => {
    if (browserBusy || !detail) return;
    setBrowserBusy(true);
    setBrowserError(null);
    try {
      const response = await api.takeoverBrowser({
        runId: detail.runId,
        threadId: detail.threadId,
      });
      setDetail((current) =>
        current ? { ...current, browser: response.browser } : current,
      );
    } catch (caught) {
      setBrowserError(errorMessage(caught));
    } finally {
      setBrowserBusy(false);
    }
  };

  const handleRelease = async () => {
    if (browserBusy || !detail) return;
    setBrowserBusy(true);
    setBrowserError(null);
    try {
      const response = await api.releaseBrowser({
        runId: detail.runId,
        threadId: detail.threadId,
      });
      setDetail((current) =>
        current ? { ...current, browser: response.browser } : current,
      );
    } catch (caught) {
      setBrowserError(errorMessage(caught));
    } finally {
      setBrowserBusy(false);
    }
  };

  return {
    detail,
    loading,
    error,
    load,
    selectedId,
    setSelectedId,
    showModelTurns,
    setShowModelTurns,
    browserBusy,
    browserError,
    timeline,
    visibleMainSteps,
    selectedStep,
    handleTakeover,
    handleRelease,
  };
}
