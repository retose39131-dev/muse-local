import { useCallback, useEffect, useRef, useState } from "react";
import {
  DEFAULT_OWNER_TIMEZONE,
  type ActivityDto,
  type ApprovalDto,
  type AssistantStatusResponse,
  type PolicyDto,
  type RoutineDto,
  type SystemOverviewResponse,
} from "@muse/shared";
import { ApiError, api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { useI18n } from "../lib/i18n";
import { queueRoutineEditDraft } from "../lib/routine-edit-draft";
import { useApprovalHistory } from "./use-approval-history";
import { useDrawerActivity } from "./use-drawer-activity";
import { useDrawerEmail } from "./use-drawer-email";
import { useDrawerProfile } from "./use-drawer-profile";
import { useDrawerRealtime } from "./use-drawer-realtime";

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
  onSendPrompt?: (prompt: string) => void;
}

export function useAssistantDrawer({
  open,
  onStatusChange,
  onOpenSettings,
  onSendPrompt,
}: AssistantDrawerOptions) {
  const { t } = useI18n();
  const [tab, setTab] = useState<DrawerTab>(0);
  const [status, setStatus] = useState<AssistantStatusResponse | null>(null);
  const [routines, setRoutines] = useState<RoutineDto[]>([]);
  const [ownerTimezone, setOwnerTimezone] = useState(DEFAULT_OWNER_TIMEZONE);
  const approvalHistory = useApprovalHistory();
  const [policies, setPolicies] = useState<PolicyDto[]>([]);
  const [overview, setOverview] = useState<SystemOverviewResponse | null>(null);
  const [soulUpdatedAt, setSoulUpdatedAt] = useState<string | null>(null);
  const [memoryUpdatedAt, setMemoryUpdatedAt] = useState<string | null>(null);
  const [routinesOpen, setRoutinesOpen] = useState(true);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [drawerError, setDrawerError] = useState<string | null>(null);
  const [approvalBusyId, setApprovalBusyId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [stopBusyRunId, setStopBusyRunId] = useState<string | null>(null);
  const openRef = useRef(open);
  openRef.current = open;
  const mountedRef = useRef(true);
  const hasLoadedRef = useRef(false);
  const coreSeqRef = useRef(0);
  const sentinelSeqRef = useRef(0);
  const systemSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const {
    emailInbox,
    calendarAgenda,
    discussEmail,
    draftReplyEmail,
  } = useDrawerEmail({ enabled: open && tab === 3, onSendPrompt });
  const {
    setActivities,
    activityGroups,
    runningActivity,
    upsertActivity,
    patchActivityPhrase,
    applyRunUpdate,
  } = useDrawerActivity({ ownerTimezone });
  const {
    profile,
    editingProfile,
    setEditingProfile,
    nameDraft,
    setNameDraft,
    profileBusy,
    profileNotice,
    avatarInputRef,
    syncNameDraft,
    saveProfile,
    handleNameSubmit,
    handleAvatarFile,
  } = useDrawerProfile({ status, setStatus });

  const loadCore = useCallback(async () => {
    const seq = ++coreSeqRef.current;
    try {
      const [statusResult, routineResult, activityResult, systemFilesResult, ownerResult] =
        await Promise.all([
          api.assistantStatus(),
          api.routines(),
          api.activities({ limit: 30 }),
          openRef.current ? api.systemFiles().catch(() => null) : Promise.resolve(null),
          api.ownerSettings().catch(() => null),
        ]);
      if (!mountedRef.current || seq !== coreSeqRef.current) return;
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
      syncNameDraft(statusResult.profile.name);
      setDrawerError(null);
    } catch (error) {
      if (!mountedRef.current || seq !== coreSeqRef.current) return;
      if (error instanceof ApiError && error.status === 401) return;
      setDrawerError(errorMessage(error));
    }
  }, [onStatusChange, setActivities, syncNameDraft]);

  const loadSentinel = useCallback(async () => {
    const seq = ++sentinelSeqRef.current;
    try {
      const policyResult = await api.sentinelPolicies();
      if (mountedRef.current && seq === sentinelSeqRef.current) setPolicies(policyResult.policies);
    } catch {
      // optional summary
    }
  }, []);

  const loadSystem = useCallback(async () => {
    const seq = ++systemSeqRef.current;
    try {
      const next = await api.systemOverview();
      if (mountedRef.current && seq === systemSeqRef.current) setOverview(next);
    } catch {
      // optional summary
    }
  }, []);

  useEffect(() => {
    if (hasLoadedRef.current && !open) return;
    hasLoadedRef.current = true;
    void loadCore();
    void loadSentinel();
    void loadSystem();
    void approvalHistory.refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, loadCore, loadSentinel, loadSystem]);

  useDrawerRealtime({
    onApprovalChanged: () => {
      void approvalHistory.refresh();
    },
    onSystemFileUpdated: (path) => {
      if (path === "SOUL.md" || path === "MEMORY.md" || path === "IDENTITY.md") {
        void loadCore();
      }
    },
    onRoutineCreated: (routine) => {
      setRoutines((current) => [
        routine,
        ...current.filter((item) => item.id !== routine.id),
      ]);
    },
    onRoutineUpdated: (routine) => {
      setRoutines((current) =>
        current.some((item) => item.id === routine.id)
          ? current.map((item) => (item.id === routine.id ? routine : item))
          : [routine, ...current],
      );
    },
    onRoutineDeleted: (routineId) => {
      setRoutines((current) => current.filter((item) => item.id !== routineId));
    },
    onActivityUpdated: upsertActivity,
    onRunUpdated: applyRunUpdate,
    onStatusPhrase: (runId, phrase) => {
      if (runId && phrase) patchActivityPhrase(runId, phrase);
    },
  });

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
      if (mountedRef.current) await loadCore();
    } catch (error) {
      if (mountedRef.current) setDrawerError(errorMessage(error));
    } finally {
      if (mountedRef.current) setStopBusyRunId(null);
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
      if (!mountedRef.current) return;
      if (!ok) setDrawerError(t("Unable to record approval decision"));
      await Promise.all([loadCore(), loadSentinel()]);
    } catch (error) {
      if (mountedRef.current) setDrawerError(errorMessage(error));
    } finally {
      if (mountedRef.current) setApprovalBusyId(null);
    }
  };

  const revokeApproval = async (approvalId: string) => {
    if (revokingId) return;
    setRevokingId(approvalId);
    try {
      const ok = await approvalHistory.revoke(approvalId);
      if (!mountedRef.current) return;
      if (!ok) setDrawerError(t("Unable to revoke approval"));
      await loadSentinel();
    } catch (error) {
      if (mountedRef.current) setDrawerError(errorMessage(error));
    } finally {
      if (mountedRef.current) setRevokingId(null);
    }
  };

  const requestRoutineEdit = useCallback(
    (routineId: string) => {
      queueRoutineEditDraft(routineId);
      onOpenSettings?.("notifications");
    },
    [onOpenSettings],
  );

  return {
    tab, setTab, status, profile, routines, ownerTimezone, approvalHistory,
    policies, soulUpdatedAt, memoryUpdatedAt, emailInbox, calendarAgenda,
    discussEmail, draftReplyEmail, routinesOpen, setRoutinesOpen,
    selectedRunId, setSelectedRunId, editingProfile, setEditingProfile,
    nameDraft, setNameDraft, profileBusy, profileNotice, drawerError,
    approvalBusyId, revokingId, stopBusyRunId, avatarInputRef, activityGroups,
    handleNameSubmit, handleAvatarFile, saveProfile, statusKind, statusLabel,
    statusDot, sandboxOnline, handleStopActivity, requestRoutineEdit,
    decideApproval, revokeApproval, runningActivity,
  };
}
