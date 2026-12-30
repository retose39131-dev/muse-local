import { useCallback, useEffect, useRef, useState } from "react";
import {
  DEFAULT_OWNER_TIMEZONE,
  isActiveRunStatus,
  type ActivityDto,
  type ApprovalDecisionRequest,
  type AssistantStatusResponse,
  type RoutineDto,
  type SystemOverviewResponse,
} from "@muse/shared";
import { ApiError, api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { useI18n } from "../lib/i18n";
import { queueRoutineEditDraft } from "../lib/routine-edit-draft";
import { useApprovalHistory } from "./use-approval-history";
import {
  assistantStatusDotClass,
  deriveSandboxOnlineStatus,
  formatAssistantStatusLabel,
  prependUniqueRoutine,
  resolveAssistantStatusKind,
  upsertRoutineItem,
} from "./drawer-status-model";
import { useDrawerActivity } from "./use-drawer-activity";
import { useDrawerEmail } from "./use-drawer-email";
import { useDrawerProfile } from "./use-drawer-profile";
import { useDrawerRealtime } from "./use-drawer-realtime";

export type DrawerTab = 0 | 1 | 2 | 3;

type DrawerSettingsTab =
  | "general" | "models" | "browser" | "connectors"
  | "vault" | "permissions" | "notifications" | "data";

interface AssistantDrawerOptions {
  open: boolean;
  onStatusChange?: (status: AssistantStatusResponse | null) => void;
  onOpenSettings?: (tab?: DrawerSettingsTab) => void;
  onSendPrompt?: (prompt: string) => void;
  onApprovalsChanged?: () => void;
}

export function useAssistantDrawer({
  open,
  onStatusChange,
  onOpenSettings,
  onSendPrompt,
  onApprovalsChanged,
}: AssistantDrawerOptions) {
  const { t } = useI18n();
  const [tab, setTab] = useState<DrawerTab>(0);
  const [status, setStatus] = useState<AssistantStatusResponse | null>(null);
  const [routines, setRoutines] = useState<RoutineDto[]>([]);
  const [ownerTimezone, setOwnerTimezone] = useState(DEFAULT_OWNER_TIMEZONE);
  const approvalHistory = useApprovalHistory();
  const [overview, setOverview] = useState<SystemOverviewResponse | null>(null);
  const [soulUpdatedAt, setSoulUpdatedAt] = useState<string | null>(null);
  const [memoryUpdatedAt, setMemoryUpdatedAt] = useState<string | null>(null);
  const [routinesOpen, setRoutinesOpen] = useState(true);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [drawerError, setDrawerError] = useState<string | null>(null);
  const [approvalBusyId, setApprovalBusyId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [denyAllBusy, setDenyAllBusy] = useState(false);
  const denyAllBusyRef = useRef(false);
  const [stopBusyRunId, setStopBusyRunId] = useState<string | null>(null);
  const openRef = useRef(open);
  openRef.current = open;
  const mountedRef = useRef(true);
  const hasLoadedRef = useRef(false);
  const coreSeqRef = useRef(0);
  const statusSeqRef = useRef(0);
  const systemSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const { emailInbox, calendarAgenda, discussEmail, draftReplyEmail } =
    useDrawerEmail({ enabled: open && tab === 3, onSendPrompt });
  const { setActivities, activityGroups, runningActivity, upsertActivity, patchActivityPhrase, applyRunUpdate } =
    useDrawerActivity({ ownerTimezone });
  const {
    profile, editingProfile, setEditingProfile, nameDraft, setNameDraft,
    profileBusy, profileNotice, avatarInputRef, syncNameDraft, saveProfile,
    handleNameSubmit, handleAvatarFile,
  } = useDrawerProfile({ status, setStatus });

  const loadCore = useCallback(async () => {
    const seq = ++coreSeqRef.current;
    const statusSeq = ++statusSeqRef.current;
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
      if (statusSeq === statusSeqRef.current) {
        setStatus(statusResult);
        onStatusChange?.(statusResult);
      }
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

  const refreshStatus = useCallback(async () => {
    const seq = ++statusSeqRef.current;
    try {
      const next = await api.assistantStatus();
      if (!mountedRef.current || seq !== statusSeqRef.current) return;
      setStatus(next);
      onStatusChange?.(next);
    } catch {
      // ignore transient realtime status sync errors
    }
  }, [onStatusChange]);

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
    void loadSystem();
    void approvalHistory.refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, loadCore, loadSystem]);

  useDrawerRealtime({
    onApprovalChanged: () => {
      void approvalHistory.refresh();
      void refreshStatus();
    },
    onSystemFileUpdated: (path) => {
      if (path === "SOUL.md" || path === "MEMORY.md" || path === "IDENTITY.md") void loadCore();
    },
    onRoutineCreated: (routine) => setRoutines((cur) => prependUniqueRoutine(cur, routine)),
    onRoutineUpdated: (routine) => setRoutines((cur) => upsertRoutineItem(cur, routine)),
    onRoutineDeleted: (id) => setRoutines((cur) => cur.filter((item) => item.id !== id)),
    onActivityUpdated: (activity) => {
      upsertActivity(activity);
      void refreshStatus();
    },
    onRunUpdated: (run) => {
      applyRunUpdate(run);
      if (!isActiveRunStatus(run.status)) {
        setStatus((cur) => (cur && cur.activeRunCount <= 1 ? { ...cur, status: "connected", activeRunCount: 0 } : cur));
      }
      void refreshStatus();
    },
    onStatusPhrase: (runId, phrase) => {
      if (runId && phrase) patchActivityPhrase(runId, phrase);
    },
  });

  const statusKind = resolveAssistantStatusKind(status);
  const statusLabel = formatAssistantStatusLabel(t, status);
  const statusDot = assistantStatusDotClass(statusKind);
  const sandboxOnline = deriveSandboxOnlineStatus(t, overview);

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

  const decideApproval = async (approvalId: string, request: ApprovalDecisionRequest): Promise<boolean> => {
    if (approvalBusyId === approvalId) return false;
    setApprovalBusyId(approvalId);
    try {
      const ok = await approvalHistory.decide(approvalId, request);
      if (!mountedRef.current) return ok;
      if (!ok) { setDrawerError(t("Unable to record approval decision")); return false; }
      onApprovalsChanged?.();
      await loadCore();
      return true;
    } catch (error) {
      if (mountedRef.current) setDrawerError(errorMessage(error));
      return false;
    } finally {
      if (mountedRef.current) setApprovalBusyId((cur) => (cur === approvalId ? null : cur));
    }
  };

  const revokeApproval = async (approvalId: string) => {
    if (revokingId) return;
    setRevokingId(approvalId);
    try {
      const ok = await approvalHistory.revoke(approvalId);
      if (!mountedRef.current) return;
      if (!ok) setDrawerError(t("Unable to revoke approval"));
      else onApprovalsChanged?.();
    } catch (error) {
      if (mountedRef.current) setDrawerError(errorMessage(error));
    } finally {
      if (mountedRef.current) setRevokingId(null);
    }
  };

  const denyAllPending = async (): Promise<boolean> => {
    if (denyAllBusyRef.current) return false;
    denyAllBusyRef.current = true;
    setDenyAllBusy(true);
    try {
      await api.denyAllApprovals();
      if (!mountedRef.current) return true;
      onApprovalsChanged?.();
      await Promise.all([approvalHistory.refresh(), loadCore()]);
      setDrawerError(null);
      return true;
    } catch (error) {
      if (mountedRef.current) setDrawerError(errorMessage(error));
      return false;
    } finally {
      denyAllBusyRef.current = false;
      if (mountedRef.current) setDenyAllBusy(false);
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
    soulUpdatedAt, memoryUpdatedAt, emailInbox, calendarAgenda,
    discussEmail, draftReplyEmail, routinesOpen, setRoutinesOpen,
    selectedRunId, setSelectedRunId, editingProfile, setEditingProfile,
    nameDraft, setNameDraft, profileBusy, profileNotice, drawerError,
    approvalBusyId, revokingId, denyAllBusy, stopBusyRunId, avatarInputRef,
    activityGroups, handleNameSubmit, handleAvatarFile, saveProfile, statusKind,
    statusLabel, statusDot, sandboxOnline, handleStopActivity, requestRoutineEdit,
    decideApproval, revokeApproval, denyAllPending, runningActivity,
  };
}
