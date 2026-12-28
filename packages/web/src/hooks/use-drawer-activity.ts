import { useMemo, useState } from "react";
import {
  isActiveRunStatus,
  type ActivitiesResponse,
  type ActivityDto,
  type RunDto,
} from "@muse/shared";
import { dateKeyInTimeZone } from "../lib/schedule";

export interface DrawerActivityGroup {
  date: string;
  activities: ActivityDto[];
}

export interface DrawerActivityController {
  setActivities: (activities: ActivitiesResponse | null) => void;
  activityGroups: DrawerActivityGroup[];
  runningActivity: ActivityDto | null;
  upsertActivity: (activity: ActivityDto) => void;
  patchActivityPhrase: (runId: string, phrase: string) => void;
  applyRunUpdate: (run: RunDto) => void;
}

export function useDrawerActivity({
  ownerTimezone,
}: {
  ownerTimezone: string;
}): DrawerActivityController {
  const [activities, setActivities] = useState<ActivitiesResponse | null>(null);

  const updateActivityList = (
    transform: (flat: ActivityDto[]) => ActivityDto[],
  ) => {
    setActivities((current) => {
      const flat = (current?.groups ?? []).flatMap((group) => group.activities);
      const next = transform(flat);
      const date = next[0]?.createdAt.slice(0, 10) ?? "1970-01-01";
      return { groups: [{ date, activities: next }] };
    });
  };

  const upsertActivity = (activity: ActivityDto) => {
    updateActivityList((flat) => {
      const existing = flat.find((item) => item.runId === activity.runId);
      if (existing) {
        return flat.map((item) =>
          item.runId === activity.runId ? { ...existing, ...activity } : item,
        );
      }
      return [activity, ...flat];
    });
  };

  const patchActivityPhrase = (runId: string, phrase: string) => {
    updateActivityList((flat) =>
      flat.map((activity) =>
        activity.runId === runId && isActiveRunStatus(activity.status)
          ? { ...activity, statusPhrase: phrase }
          : activity,
      ),
    );
  };

  const applyRunUpdate = (run: RunDto) => {
    updateActivityList((flat) => {
      const existing = flat.find((item) => item.runId === run.id);
      const nextActivity: ActivityDto = {
        runId: run.id,
        threadId: run.threadId,
        threadTitle: existing?.threadTitle ?? null,
        title: run.title,
        activitySummary: run.activitySummary,
        statusPhrase: run.statusPhrase,
        summary: run.summary ?? existing?.summary ?? null,
        status: run.status,
        routineId: run.routineId,
        runKind: run.runKind,
        inputTokens: run.inputTokens,
        outputTokens: run.outputTokens,
        createdAt: run.createdAt,
        startedAt: run.startedAt,
        completedAt: run.completedAt,
      };
      return existing
        ? flat.map((item) => (item.runId === run.id ? nextActivity : item))
        : [nextActivity, ...flat];
    });
  };

  const activityGroups = useMemo<DrawerActivityGroup[]>(() => {
    const grouped = new Map<string, ActivityDto[]>();
    for (const group of activities?.groups ?? []) {
      for (const activity of group.activities) {
        const key = dateKeyInTimeZone(activity.createdAt, ownerTimezone);
        const bucket = grouped.get(key);
        if (bucket) bucket.push(activity);
        else grouped.set(key, [activity]);
      }
    }
    return [...grouped.entries()]
      .sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0))
      .map(([date, items]) => ({ date, activities: items }));
  }, [activities, ownerTimezone]);

  const runningActivity =
    activities?.groups
      .flatMap((group) => group.activities)
      .find(
        (activity) => activity.status === "running" || activity.status === "queued",
      ) ?? null;

  return {
    setActivities,
    activityGroups,
    runningActivity,
    upsertActivity,
    patchActivityPhrase,
    applyRunUpdate,
  };
}
