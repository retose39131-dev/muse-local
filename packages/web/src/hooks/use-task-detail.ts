import { useEffect, useMemo, useState } from "react";
import type { RunDetailResponse, RunStepDetailDto } from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { useI18n } from "../lib/i18n";

export interface TimelineItem {
  id: string;
  step: RunStepDetailDto;
  subagentLabel?: string;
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

  const load = () => {
    setLoading(true);
    setError(null);
    api
      .runDetail(runId)
      .then((response) => setDetail(response))
      .catch((caught) => setError(errorMessage(caught)))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId]);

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
