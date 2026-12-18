import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  ActivitiesResponse,
  ActivityDto,
  ApprovalDto,
  AssistantProfileDto,
  AssistantStatusResponse,
  BrowserStateDto,
  ConnectorListResponse,
  McpServerListResponse,
  PolicyDto,
  RoutineDto,
  SystemOverviewResponse,
} from "@muse/shared";
import { ApiError, api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { useApprovalHistory } from "./use-approval-history";

export type DrawerTab = 0 | 1 | 2 | 3;

interface AssistantDrawerOptions {
  open: boolean;
  onStatusChange?: (status: AssistantStatusResponse | null) => void;
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "Something went wrong";
}

function dateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function shortcutDate(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const year = String(date.getFullYear()).slice(2);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${month}.${day}.${year}`;
}

export function useAssistantDrawer({
  open,
  onStatusChange,
}: AssistantDrawerOptions) {
  const { t } = useI18n();
  const [tab, setTab] = useState<DrawerTab>(0);
  const [status, setStatus] = useState<AssistantStatusResponse | null>(null);
  const [routines, setRoutines] = useState<RoutineDto[]>([]);
  const [activities, setActivities] = useState<ActivitiesResponse | null>(null);
  const approvalHistory = useApprovalHistory();
  const [policies, setPolicies] = useState<PolicyDto[]>([]);
  const [overview, setOverview] = useState<SystemOverviewResponse | null>(null);
  const [connectors, setConnectors] =
    useState<ConnectorListResponse | null>(null);
  const [mcpServers, setMcpServers] = useState<McpServerListResponse | null>(
    null,
  );
  const [browser, setBrowser] = useState<BrowserStateDto | null>(null);
  const [browserBusy, setBrowserBusy] = useState(false);
  const [browserError, setBrowserError] = useState<string | null>(null);
  const [soulUpdatedAt, setSoulUpdatedAt] = useState<string | null>(null);
  const [routinesOpen, setRoutinesOpen] = useState(true);
  const [activityOpen, setActivityOpen] = useState(true);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [editingProfile, setEditingProfile] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileNotice, setProfileNotice] = useState<string | null>(null);
  const [drawerError, setDrawerError] = useState<string | null>(null);
  const [approvalBusyId, setApprovalBusyId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [stopBusyRunId, setStopBusyRunId] = useState<string | null>(null);
  const [soulEditorOpen, setSoulEditorOpen] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const loadCore = useCallback(async () => {
    try {
      const [statusResult, routineResult, activityResult, soulResult] =
        await Promise.all([
          api.assistantStatus(),
          api.routines(),
          api.activities({ limit: 30 }),
          api.assistantSoul().catch(() => null),
        ]);
      setStatus(statusResult);
      onStatusChange?.(statusResult);
      setRoutines(routineResult.routines);
      setActivities(activityResult);
      if (soulResult) setSoulUpdatedAt(soulResult.updatedAt);
      setNameDraft((current) =>
        editingProfile ? current : statusResult.profile.name,
      );
      setDrawerError(null);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return;
      setDrawerError(errorMessage(error));
    }
  }, [editingProfile, onStatusChange]);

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
      const [overviewResult, connectorResult, mcpResult] = await Promise.all([
        api.systemOverview(),
        api.connectors(),
        api.mcpServers(),
      ]);
      setOverview(overviewResult);
      setConnectors(connectorResult);
      setMcpServers(mcpResult);
    } catch {
      // optional summary
    }
  }, []);

  const loadBrowser = useCallback(async () => {
    try {
      const result = await api.browserState();
      setBrowser(result.browser);
      setBrowserError(null);
    } catch {
      // browser may be unavailable
    }
  }, []);

  useEffect(() => {
    void loadCore();
    void loadSentinel();
    void loadSystem();
    void loadBrowser();
    void approvalHistory.refresh();
    const timer = window.setInterval(() => {
      void loadCore();
      void approvalHistory.refresh();
    }, 20_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadCore, loadSentinel, loadSystem, loadBrowser]);

  useEffect(() => {
    if (!open) return;
    void loadCore();
    void loadSentinel();
    void loadSystem();
    void approvalHistory.refresh();
    if (tab === 3) void loadBrowser();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, tab, loadCore, loadSentinel, loadSystem, loadBrowser]);

  const profile: AssistantProfileDto | null = status?.profile ?? null;

  const activityGroups = useMemo(() => {
    const grouped = new Map<string, ActivityDto[]>();
    for (const group of activities?.groups ?? []) {
      for (const activity of group.activities) {
        const key = dateKey(new Date(activity.createdAt));
        const bucket = grouped.get(key);
        if (bucket) bucket.push(activity);
        else grouped.set(key, [activity]);
      }
    }
    return [...grouped.entries()]
      .sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0))
      .map(([date, items]) => ({ date, activities: items }));
  }, [activities]);
  const firstActivityGroupDate = activityGroups[0]?.date ?? null;

  const saveProfile = async (
    patch: Parameters<typeof api.updateAssistantProfile>[0],
  ) => {
    setProfileBusy(true);
    setProfileNotice(null);
    try {
      const result = await api.updateAssistantProfile(patch);
      setStatus((current) =>
        current ? { ...current, profile: result.profile } : current,
      );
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
      ? "bg-emerald-500"
      : statusKind === "warming"
        ? "bg-amber-400"
        : "bg-sky-500";

  const sandboxOnline =
    overview?.sandbox.status === "online"
      ? { label: t("Sandbox online"), dot: "bg-emerald-500" }
      : overview?.sandbox.status === "unreachable"
        ? { label: t("Sandbox unreachable"), dot: "bg-amber-500" }
        : { label: t("Sandbox not connected"), dot: "bg-zinc-400" };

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

  const decideApproval = async (
    approval: ApprovalDto,
    action: "approve" | "deny",
  ) => {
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

  const browserLocked = browser?.takeoverLocked ?? false;
  const handleBrowserTakeover = async () => {
    if (browserBusy) return;
    setBrowserBusy(true);
    setBrowserError(null);
    try {
      const result = await api.takeoverBrowser({});
      setBrowser(result.browser);
    } catch (error) {
      setBrowserError(errorMessage(error));
    } finally {
      setBrowserBusy(false);
    }
  };
  const handleBrowserRelease = async () => {
    if (browserBusy) return;
    setBrowserBusy(true);
    setBrowserError(null);
    try {
      const result = await api.releaseBrowser({});
      setBrowser(result.browser);
    } catch (error) {
      setBrowserError(errorMessage(error));
    } finally {
      setBrowserBusy(false);
    }
  };

  const updatedDate = shortcutDate(profile?.updatedAt ?? null);
  const runningActivity =
    activities?.groups
      .flatMap((group) => group.activities)
      .find(
        (activity) =>
          activity.status === "running" || activity.status === "queued",
      ) ?? null;

  return {
    tab,
    setTab,
    status,
    profile,
    routines,
    approvalHistory,
    policies,
    connectors,
    mcpServers,
    browser,
    browserBusy,
    browserError,
    soulUpdatedAt,
    routinesOpen,
    setRoutinesOpen,
    activityOpen,
    setActivityOpen,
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
    soulEditorOpen,
    setSoulEditorOpen,
    memoryOpen,
    setMemoryOpen,
    avatarInputRef,
    activityGroups,
    firstActivityGroupDate,
    handleNameSubmit,
    handleAvatarFile,
    saveProfile,
    statusKind,
    statusLabel,
    statusDot,
    sandboxOnline,
    handleStopActivity,
    decideApproval,
    revokeApproval,
    browserLocked,
    handleBrowserTakeover,
    handleBrowserRelease,
    updatedDate,
    runningActivity,
  };
}
