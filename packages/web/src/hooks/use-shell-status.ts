import { useEffect, useState } from "react";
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
import {
  statusPhraseForStep,
  statusPhraseForSubagent,
} from "../lib/activity-status";
import { useRealtimeEvents } from "./use-realtime-events";

export function useShellStatus(locale: string) {
  const [assistantStatus, setAssistantStatus] =
    useState<AssistantStatusResponse | null>(null);
  const [overview, setOverview] = useState<SystemOverviewResponse | null>(null);
  const [liveStatusPhrase, setLiveStatusPhrase] = useState<string | null>(null);

  useRealtimeEvents(
    ["run.updated", "run.subagent", "run.step", "activity.updated"],
    (event) => {
      if (event.type === "run.updated" && event.run) {
        const run = event.run as RunDto;
        if (isActiveRunStatus(run.status)) {
          setLiveStatusPhrase(
            run.statusPhrase ??
              (run.status === "queued" ? "排队中…" : run.title),
          );
        } else {
          setLiveStatusPhrase(null);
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
    api
      .assistantProfile()
      .then((result) => {
        if (cancelled) return;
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
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [locale]);

  return { assistantStatus, setAssistantStatus, overview, liveStatusPhrase };
}
