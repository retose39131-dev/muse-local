import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_OWNER_TIMEZONE,
  isActiveRunStatus,
  type ActivitiesResponse,
  type ActivityDto,
  type ApprovalDto,
  type AssistantProfileDto,
  type AssistantStatusResponse,
  type PolicyDto,
  type RoutineDto,
  type RunDto,
  type RunStepDto,
  type SubagentDto,
  type SystemOverviewResponse,
} from "@muse/shared";
import { ApiError, api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { useI18n } from "../lib/i18n";
import {
  statusPhraseForStep,
  statusPhraseForSubagent,
} from "../lib/activity-status";
import { dateKeyInTimeZone } from "../lib/schedule";
import { useApprovalHistory } from "./use-approval-history";
import { useCalendarAgenda } from "./use-calendar-agenda";
import { useEmailInbox } from "./use-email-inbox";
import { useRealtimeEvents } from "./use-realtime-events";
import { queueRoutineEditDraft } from "../lib/routine-edit-draft";

export type DrawerTab = 0 | 1 | 2 | 3;

type DrawerSettingsTab =
  | "general"
  | "models"
  | "browser"
  | "connectors"
  | "vault"
  | "permissions"
  | "notifications"
  | "data";

interface AssistantDrawerOptions {
  open: boolean;
  onStatusChange?: (status: AssistantStatusResponse | null) => void;
  onOpenSettings?: (tab?: DrawerSettingsTab) => void;
}

export function useAssistantDrawer({
  open,
  onStatusChange,
  onOpenSettings,
}: AssistantDrawerOptions) {
  const { t } = useI18n();
  const [tab, setTab] = useState<DrawerTab>(0);
  const [status, setStatus] = useState<AssistantStatusResponse | null>(null);
  const [routines, setRoutines] = useState<RoutineDto[]>([]);
  const [ownerTimezone, setOwnerTimezone] = useState(DEFAULT_OWNER_TIMEZONE);
  const [activities, setActivities] = useState<ActivitiesResponse | null>(null);
  const approvalHistory = useApprovalHistory();
  const [policies, setPolicies] = useState<PolicyDto[]>([]);
  const [overview, setOverview] = useState<SystemOverviewResponse | null>(null);
  const [soulUpdatedAt, setSoulUpdatedAt] = useState<string | null>(null);
  const [memoryUpdatedAt, setMemoryUpdatedAt] = useState<string | null>(null);
  const [routinesOpen, setRoutinesOpen] = useState(true);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [editingProfile, setEditingProfile] = useState(false);
  const editingProfileRef = useRef(false);
  const [nameDraft, setNameDraft] = useState("");
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileNotice, setProfileNotice] = useState<string | null>(null);
  const [drawerError, setDrawerError] = useState<string | null>(null);
  const [approvalBusyId, setApprovalBusyId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [stopBusyRunId, setStopBusyRunId] = useState<string | null>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const emailInbox = useEmailInbox({ enabled: open && tab === 3 });
  const calendarAgenda = useCalendarAgenda({ enabled: open && tab === 3 });

  useEffect(() => {
    editingProfileRef.current = editingProfile;
  }, [editingProfile]);

  const loadCore = useCallback(async () => {
    try {
      const [statusResult, routineResult, activityResult, systemFilesResult, ownerResult] =
        await Promise.all([
          api.assistantStatus(),
          api.routines(),
          api.activities({ limit: 30 }),
          open ? api.systemFiles().catch(() => null) : Promise.resolve(null),
          api.ownerSettings().catch(() => null),
        ]);
      setStatus(statusResult);
      onStatusChange?.(statusResult);
      setRoutines(routineResult.routines);
      if (ownerResult?.timezone) setOwnerTimezone(ownerResult.timezone);
      setActivities(activityResult);
      if (systemFilesResult) {
        const coreUpdatedAt = (name: string) =>
          systemFilesResult.files.find((file) => file.name === name)?.updatedAt ?? null;
        setSoulUpdatedAt(coreUpdatedAt("SOUL.md"));
        setMemoryUpdatedAt(coreUpdatedAt("MEMORY.md"));
      }
      setNameDraft((current) => (editingProfileRef.current ? current : statusResult.profile.name));
      setDrawerError(null);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return;
      setDrawerError(errorMessage(error));
    }
  }, [onStatusChange, open]);

  const loadSentinel = useCallback(async () => {
    try {
      const policyResult = await api.sentinelPolicies();
      setPolicies(policyResult.policies);
    } catch {
      // optional summary
    }
  }, []);

  const loadSystem = useCallback(async () => {
    try {
      setOverview(await api.systemOverview());
    } catch {
      // optional summary
    }
  }, []);

  useEffect(() => {
    void loadCore();
    void loadSentinel();
    void loadSystem();
    void approvalHistory.refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadCore, loadSentinel, loadSystem]);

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

  useRealtimeEvents(
    [
      "system_file.updated",
      "routine.created",
      "routine.updated",
      "routine.deleted",
      "run.updated",
      "run.subagent",
      "run.step",
      "activity.updated",
      "approval.created",
      "approval.updated",
    ],
    (event) => {
      if (event.type === "approval.created" || event.type === "approval.updated") {
        void approvalHistory.refresh();
        return;
      }
      if (event.type === "system_file.updated") {
        const path = typeof event.path === "string" ? event.path : null;
        if (path === "SOUL.md" || path === "MEMORY.md" || path === "IDENTITY.md") {
          void loadCore();
        }
        return;
      }
      if (event.type === "routine.created" && event.routine) {
        const routine = event.routine as RoutineDto;
        setRoutines((current) => [
          routine,
          ...current.filter((item) => item.id !== routine.id),
        ]);
        return;
      }
      if (event.type === "routine.updated" && event.routine) {
        const routine = event.routine as RoutineDto;
        setRoutines((current) =>
          current.some((item) => item.id === routine.id)
            ? current.map((item) => (item.id === routine.id ? routine : item))
            : [routine, ...current],
        );
        return;
      }
      if (event.type === "routine.deleted" && typeof event.routineId === "string") {
        const routineId = event.routineId;
        setRoutines((current) => current.filter((item) => item.id !== routineId));
        return;
      }
      if (event.type === "activity.updated" && event.activity) {
        upsertActivity(event.activity as ActivityDto);
        return;
      }
      if (event.type === "run.updated" && event.run) {
        const run = event.run as RunDto;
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
        return;
      }
      if (event.type === "run.subagent" && event.subagent) {
        const subagent = event.subagent as unknown as SubagentDto;
        const runId = typeof event.runId === "string" ? event.runId : null;
        const phrase = statusPhraseForSubagent(subagent);
        if (runId && phrase) patchActivityPhrase(runId, phrase);
        return;
      }
      if (event.type === "run.step" && event.step) {
        const runId = typeof event.runId === "string" ? event.runId : null;
        const step = event.step as unknown as RunStepDto;
        const phrase = statusPhraseForStep(step);
        if (runId && phrase) patchActivityPhrase(runId, phrase);
      }
    },
  );

  useEffect(() => {
    if (!open) return;
    void loadCore();
    void loadSentinel();
    void loadSystem();
    void approvalHistory.refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, loadCore, loadSentinel, loadSystem]);

  const profile: AssistantProfileDto | null = status?.profile ?? null;

  const activityGroups = useMemo(() => {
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
  const firstActivityGroupDate = activityGroups[0]?.date ?? null;

  const saveProfile = async (
    patch: Parameters<typeof api.updateAssistantProfile>[0],
  ) => {
    setProfileBusy(true);
    setProfileNotice(null);
    try {
      const result = await api.updateAssistantProfile(patch);
      setStatus((current) => (current ? { ...current, profile: result.profile } : current));
      setNameDraft(result.profile.name);
      setProfileNotice(t("Saved"));
      return true;
    } catch (error) {
      setProfileNotice(t(errorMessage(error)));
      return false;
    } finally {
      setProfileBusy(false);
    }
  };

  const handleNameSubmit = async () => {
    const trimmed = nameDraft.trim();
    if (!trimmed || profileBusy) return;
    if (profile && trimmed === profile.name) {
      setEditingProfile(false);
      return;
    }
    const saved = await saveProfile({ name: trimmed });
    if (saved) setEditingProfile(false);
  };

  const handleAvatarFile = (file: File | undefined) => {
    if (!file || profileBusy) return;
    if (file.size > 2 * 1024 * 1024) {
      setProfileNotice(t("Avatar image must be 2 MB or smaller."));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const value = typeof reader.result === "string" ? reader.result : null;
      if (!value) return;
      void saveProfile({ avatarDataUrl: value });
    };
    reader.readAsDataURL(file);
  };

  const statusKind = status?.status ?? "connected";
  const statusLabel =
    statusKind === "connected"
      ? t("Connected")
      : statusKind === "warming"
        ? t("Warming up")
        : t("Working");
  const statusDot =
    statusKind === "connected"
      ? "bg-text-success"
      : statusKind === "warming"
        ? "bg-text-warning"
        : "bg-accent";

  const sandboxOnline =
    overview?.sandbox.status === "online"
      ? { label: t("Sandbox online"), dot: "bg-text-success" }
      : overview?.sandbox.status === "unreachable"
        ? {
            label: t("Sandbox unreachable"),
            dot: "bg-text-warning",
          }
        : { label: t("Sandbox not connected"), dot: "bg-text-tertiary" };

  const handleStopActivity = async (activity: ActivityDto) => {
    if (stopBusyRunId) return;
    setStopBusyRunId(activity.runId);
    try {
      await api.cancelRun(activity.runId);
      await loadCore();
    } catch (error) {
      setDrawerError(errorMessage(error));
    } finally {
      setStopBusyRunId(null);
    }
  };

  const decideApproval = async (approval: ApprovalDto, action: "approve" | "deny") => {
    if (approvalBusyId) return;
    setApprovalBusyId(approval.id);
    try {
      const ok = await approvalHistory.decide(
        approval.id,
        action === "approve"
          ? { action: "approve", remember: false }
          : { action: "deny", feedback: t("Denied by Owner") },
      );
      if (!ok) setDrawerError(t("Unable to record approval decision"));
      await loadCore();
      await loadSentinel();
    } catch (error) {
      setDrawerError(errorMessage(error));
    } finally {
      setApprovalBusyId(null);
    }
  };

  const revokeApproval = async (approvalId: string) => {
    if (revokingId) return;
    setRevokingId(approvalId);
    try {
      const ok = await approvalHistory.revoke(approvalId);
      if (!ok) setDrawerError(t("Unable to revoke approval"));
      await loadSentinel();
    } finally {
      setRevokingId(null);
    }
  };

  const requestRoutineEdit = useCallback(
    (routineId: string) => {
      queueRoutineEditDraft(routineId);
      onOpenSettings?.("notifications");
    },
    [onOpenSettings],
  );

  const runningActivity =
    activities?.groups
      .flatMap((group) => group.activities)
      .find((activity) => activity.status === "running" || activity.status === "queued") ?? null;

  return {
    tab,
    setTab,
    status,
    profile,
    routines,
    ownerTimezone,
    approvalHistory,
    policies,
    soulUpdatedAt,
    memoryUpdatedAt,
    emailInbox,
    calendarAgenda,
    routinesOpen,
    setRoutinesOpen,
    selectedRunId,
    setSelectedRunId,
    editingProfile,
    setEditingProfile,
    nameDraft,
    setNameDraft,
    profileBusy,
    profileNotice,
    drawerError,
    approvalBusyId,
    revokingId,
    stopBusyRunId,
    avatarInputRef,
    activityGroups,
    handleNameSubmit,
    handleAvatarFile,
    saveProfile,
    statusKind,
    statusLabel,
    statusDot,
    sandboxOnline,
    handleStopActivity,
    requestRoutineEdit,
    decideApproval,
    revokeApproval,
    runningActivity,
  };
}
