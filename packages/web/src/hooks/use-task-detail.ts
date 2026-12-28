import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  RunDetailResponse,
  RunDto,
  RunStepDto,
  SubagentDetailDto,
  SubagentDto,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { useI18n } from "../lib/i18n";
import {
  enrichStep,
  mergeSteps,
  upsertSubagent,
  type TimelineItem,
} from "../lib/task-detail-parser";
import { useRealtimeEvents } from "./use-realtime-events";

export type { TimelineItem } from "../lib/task-detail-parser";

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
