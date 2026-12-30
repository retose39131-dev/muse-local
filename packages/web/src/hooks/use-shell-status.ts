import { useCallback, useEffect, useRef, useState } from "react";
import { isActiveRunStatus } from "@muse/shared";
import type {
  ActivityDto,
  AssistantStatusResponse,
  RunDto,
  RunStepDto,
  SubagentDto,
  SystemOverviewResponse,
} from "@muse/shared";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import {
  statusPhraseForStep,
  statusPhraseForSubagent,
} from "../lib/activity-status";
import { useRealtimeEvents } from "./use-realtime-events";

export function useShellStatus(locale: string) {
  const { t } = useI18n();
  const [assistantStatus, setAssistantStatus] =
    useState<AssistantStatusResponse | null>(null);
  const [overview, setOverview] = useState<SystemOverviewResponse | null>(null);
  const [liveStatusPhrase, setLiveStatusPhrase] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const statusSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refreshAssistantStatus = useCallback(async () => {
    const seq = ++statusSeqRef.current;
    try {
      const next = await api.assistantStatus();
      if (!mountedRef.current || seq !== statusSeqRef.current) return;
      setAssistantStatus(next);
      if (next.status !== "working") {
        setLiveStatusPhrase(null);
      }
    } catch {
      // keep last known status on transient network failure
    }
  }, []);

  useRealtimeEvents(
    ["run.updated", "run.subagent", "run.step", "activity.updated"],
    (event) => {
      if (event.type === "run.updated" && event.run) {
        const run = event.run as RunDto;
        if (isActiveRunStatus(run.status)) {
          statusSeqRef.current += 1;
          setLiveStatusPhrase(
            run.statusPhrase ??
              (run.status === "queued" ? t("Queued…") : run.title),
          );
          setAssistantStatus((current) =>
            current
              ? {
                  ...current,
                  status: run.status === "queued" ? "warming" : "working",
                }
              : current,
          );
        } else {
          setLiveStatusPhrase(null);
          setAssistantStatus((current) =>
            current && current.activeRunCount <= 1
              ? { ...current, status: "connected", activeRunCount: 0 }
              : current,
          );
          void refreshAssistantStatus();
        }
        return;
      }
      if (event.type === "run.subagent" && event.subagent) {
        const phrase = statusPhraseForSubagent(
          event.subagent as unknown as SubagentDto,
        );
        if (phrase) setLiveStatusPhrase(phrase);
        return;
      }
      if (event.type === "run.step" && event.step) {
        const phrase = statusPhraseForStep(
          event.step as unknown as RunStepDto,
        );
        if (phrase) setLiveStatusPhrase(phrase);
        return;
      }
      if (event.type === "activity.updated" && event.activity) {
        const activity = event.activity as ActivityDto;
        if (isActiveRunStatus(activity.status)) {
          if (activity.statusPhrase) {
            setLiveStatusPhrase(activity.statusPhrase);
          }
        } else {
          setLiveStatusPhrase(null);
          setAssistantStatus((current) =>
            current && current.activeRunCount <= 1
              ? { ...current, status: "connected", activeRunCount: 0 }
              : current,
          );
          void refreshAssistantStatus();
        }
      }
    },
  );

  useEffect(() => {
    let cancelled = false;
    api
      .systemOverview()
      .then((result) => {
        if (!cancelled) setOverview(result);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const seq = ++statusSeqRef.current;
    api
      .assistantStatus()
      .then((result) => {
        if (!cancelled && seq === statusSeqRef.current) {
          setAssistantStatus(result);
        }
      })
      .catch(() =>
        api
          .assistantProfile()
          .then((result) => {
            if (cancelled || seq !== statusSeqRef.current) return;
            setAssistantStatus((current) =>
              current
                ? { ...current, profile: result.profile }
                : {
                    status: "connected",
                    profile: result.profile,
                    activeRunCount: 0,
                    pendingApprovalCount: 0,
                    updatedAt: result.profile.updatedAt,
                  },
            );
          })
          .catch(() => undefined),
      );
    return () => {
      cancelled = true;
    };
  }, [locale]);

  return { assistantStatus, setAssistantStatus, overview, liveStatusPhrase };
}
