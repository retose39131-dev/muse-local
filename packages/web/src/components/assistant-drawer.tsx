import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Bell,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Fingerprint,
  Heart,
  ListTodo,
  Loader2,
  Monitor,
  Pencil,
  ShieldCheck,
  Sparkles,
  Square,
  Upload,
  X,
} from "lucide-react";
import {
  ASSISTANT_AVATAR_PRESETS,
  type ActivitiesResponse,
  type ActivityDto,
  type ApprovalDto,
  type AssistantProfileDto,
  type AssistantStatusResponse,
  type BrowserStateDto,
  type ConnectorListResponse,
  type McpServerListResponse,
  type PolicyDto,
  type RoutineDto,
  type SystemOverviewResponse,
} from "@muse/shared";
import { ApiError, api } from "../lib/api";
import { useI18n, localeCode, type Locale } from "../lib/i18n";
import { cn } from "../lib/utils";
import { AssistantAvatar } from "./assistant-avatar";
import { SoulEditorModal } from "./soul-editor-modal";
import { TaskDetailModal } from "./task-detail-modal";
import { MemoryView } from "./views/memory-view";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

interface AssistantDrawerProps {
  open: boolean;
  onClose: () => void;
  onOpenThread?: (threadId: string) => void;
  onOpenSettings?: (tab?: "general" | "models" | "browser" | "connectors" | "vault" | "permissions" | "notifications" | "data") => void;
  onStatusChange?: (status: AssistantStatusResponse | null) => void;
}

type DrawerTab = 0 | 1 | 2 | 3;

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString(localeCode(), { hour: "2-digit", minute: "2-digit" });
}

function formatSchedule(iso: string, locale: Locale): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(locale === "zh-CN" ? "zh-CN" : "en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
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

function dateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function activityGroupLabel(date: string, locale: Locale): string {
  const today = dateKey(new Date());
  const yesterdayDate = new Date();
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  if (date === today) return locale === "zh-CN" ? "今天" : "Today";
  if (date === dateKey(yesterdayDate)) {
    return locale === "zh-CN" ? "昨天" : "Yesterday";
  }
  const parsed = new Date(`${date}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return date;
  return parsed.toLocaleDateString(locale === "zh-CN" ? "zh-CN" : "en-US", {
    month: "short",
    day: "numeric",
  });
}

function activityStatusLabel(status: ActivityDto["status"]): {
  label: string;
  dot: string;
} {
  switch (status) {
    case "running":
    case "queued":
      return { label: "Running", dot: "bg-sky-500" };
    case "completed":
      return { label: "Completed", dot: "bg-emerald-500" };
    case "failed":
      return { label: "Failed", dot: "bg-red-500" };
    case "waiting_approval":
      return { label: "Pending approval", dot: "bg-amber-500" };
    case "waiting_takeover":
      return { label: "Waiting for takeover", dot: "bg-amber-500" };
    case "budget_exceeded":
      return { label: "Budget exceeded", dot: "bg-amber-500" };
    case "paused":
      return { label: "Paused", dot: "bg-zinc-400" };
    case "cancelled":
      return { label: "Cancelled", dot: "bg-zinc-400" };
  }
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "Something went wrong";
}

export function AssistantDrawer({
  open,
  onClose,
  onOpenThread,
  onOpenSettings,
  onStatusChange,
}: AssistantDrawerProps) {
  const { t, locale } = useI18n();
  const [tab, setTab] = useState<DrawerTab>(0);
  const [status, setStatus] = useState<AssistantStatusResponse | null>(null);
  const [routines, setRoutines] = useState<RoutineDto[]>([]);
  const [activities, setActivities] = useState<ActivitiesResponse | null>(null);
  const [pendingApprovals, setPendingApprovals] = useState<ApprovalDto[]>([]);
  const [policies, setPolicies] = useState<PolicyDto[]>([]);
  const [overview, setOverview] = useState<SystemOverviewResponse | null>(null);
  const [connectors, setConnectors] = useState<ConnectorListResponse | null>(null);
  const [mcpServers, setMcpServers] = useState<McpServerListResponse | null>(null);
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
  const [stopBusyRunId, setStopBusyRunId] = useState<string | null>(null);
  const [soulEditorOpen, setSoulEditorOpen] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const loadCore = useCallback(async () => {
    try {
      const [statusResult, routineResult, activityResult, approvalResult, soulResult] =
        await Promise.all([
          api.assistantStatus(),
          api.routines(),
          api.activities({ limit: 30 }),
          api.approvals({ status: "pending" }),
          api.assistantSoul().catch(() => null),
        ]);
      setStatus(statusResult);
      onStatusChange?.(statusResult);
      setRoutines(routineResult.routines);
      setActivities(activityResult);
      setPendingApprovals(approvalResult.approvals);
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
      const [policyResult, approvalResult] = await Promise.all([
        api.sentinelPolicies(),
        api.approvals({ status: "pending" }),
      ]);
      setPolicies(policyResult.policies);
      setPendingApprovals(approvalResult.approvals);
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
    const timer = window.setInterval(() => void loadCore(), 20_000);
    return () => window.clearInterval(timer);
  }, [loadCore, loadSentinel, loadSystem, loadBrowser]);

  useEffect(() => {
    if (!open) return;
    void loadCore();
    void loadSentinel();
    void loadSystem();
    if (tab === 2) void loadBrowser();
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

  const decideApproval = async (approval: ApprovalDto, action: "approve" | "deny") => {
    if (approvalBusyId) return;
    setApprovalBusyId(approval.id);
    try {
      await api.decideApproval(
        approval.id,
        action === "approve"
          ? { action: "approve", remember: false }
          : { action: "deny", feedback: t("Denied by Owner") },
      );
      await loadCore();
      await loadSentinel();
    } catch (error) {
      setDrawerError(errorMessage(error));
    } finally {
      setApprovalBusyId(null);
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

  return (
    <>
      <aside
        data-testid="assistant-drawer"
        data-open={open ? "true" : "false"}
        data-tab={tab}
        aria-label={t("Assistant")}
        aria-hidden={!open}
        className={cn(
          "muse-drawer fixed inset-y-0 right-0 z-40 flex h-dvh w-[min(340px,94vw)] flex-col border-l border-[#E5E7EB] bg-white text-[#111827] shadow-[-18px_0_50px_-30px_rgba(17,24,39,0.22)] dark:border-white/10 dark:bg-[#18181B] dark:text-zinc-50",
          open
            ? "pointer-events-auto translate-x-0 opacity-100"
            : "pointer-events-none translate-x-full opacity-0",
        )}
      >
        <span data-testid="security-status" className="sr-only">
          {t("Vault unlocked")} · {sandboxOnline.label}
        </span>
        <div className="flex shrink-0 items-center justify-end px-3 pt-3">
          <button
            type="button"
            data-testid="assistant-drawer-close"
            aria-label={t("Close assistant panel")}
            onClick={onClose}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#6B7280] transition hover:bg-[#F3F4F6] hover:text-[#111827] dark:hover:bg-white/10"
          >
            <X className="h-[18px] w-[18px]" />
          </button>
        </div>

        <div className="flex shrink-0 flex-col items-center px-5 pb-3">
          <button
            type="button"
            data-testid="assistant-avatar-edit"
            aria-label={t("Edit profile")}
            onClick={() => setEditingProfile((value) => !value)}
            className="group relative block"
          >
            <AssistantAvatar
              avatar={profile?.avatar}
              className="h-[88px] w-[88px] shadow-[0_10px_30px_-12px_rgba(17,24,39,0.25)]"
            />
            <span className="absolute bottom-0.5 right-0 inline-flex h-7 w-7 items-center justify-center rounded-full bg-white text-[#111827] shadow-md ring-1 ring-black/[0.06] transition group-hover:scale-105 dark:bg-zinc-800 dark:text-white dark:ring-white/10">
              <Pencil className="h-3.5 w-3.5" />
            </span>
          </button>
          <h2
            data-testid="assistant-name"
            className="mt-2.5 max-w-full truncate text-[19px] font-semibold tracking-[-0.02em] text-[#111827] dark:text-zinc-50"
          >
            {profile?.name ?? "Phoenix"}
          </h2>
          <p
            data-testid="assistant-status"
            data-status={statusKind}
            className="mt-1 inline-flex items-center gap-1.5 text-[12px] text-[#6B7280] dark:text-zinc-400"
          >
            <span className={cn("h-2 w-2 rounded-full", statusDot)} />
            {statusLabel}
          </p>
        </div>

        {editingProfile ? (
          <div
            data-testid="assistant-profile-editor"
            className="mx-4 mb-3 shrink-0 rounded-2xl bg-[#F3F4F6] p-3 dark:bg-white/[0.06]"
          >
            <div className="flex items-center gap-2">
              <Input
                data-testid="assistant-name-input"
                aria-label={t("Assistant name")}
                value={nameDraft}
                maxLength={60}
                onChange={(event) => setNameDraft(event.target.value)}
                placeholder={t("Assistant name")}
                className="h-8 rounded-lg bg-white text-[12.5px] dark:bg-zinc-900"
              />
              <Button
                type="button"
                size="sm"
                data-testid="assistant-profile-save"
                disabled={profileBusy || !nameDraft.trim()}
                onClick={() => void handleNameSubmit()}
                className="h-8 rounded-lg px-2.5 text-[11.5px]"
              >
                {profileBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Check className="h-3.5 w-3.5" />
                )}
                {t("Save")}
              </Button>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              {ASSISTANT_AVATAR_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  data-testid={`assistant-avatar-preset-${preset}`}
                  aria-label={`${t("Avatar")} ${preset}`}
                  aria-pressed={profile?.avatar.preset === preset}
                  onClick={() => void saveProfile({ avatarPreset: preset })}
                  className={cn(
                    "h-9 w-9 rounded-full ring-2 transition",
                    profile?.avatar.kind === "preset" &&
                      profile.avatar.preset === preset
                      ? "ring-[#111827]"
                      : "ring-transparent hover:ring-zinc-300",
                  )}
                >
                  <AssistantAvatar
                    avatar={{ kind: "preset", preset, url: null }}
                    className="h-full w-full"
                  />
                </button>
              ))}
              <button
                type="button"
                data-testid="assistant-avatar-upload"
                onClick={() => avatarInputRef.current?.click()}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-2 text-[11px] text-[#4B5563] transition hover:bg-[#F9FAFB] dark:border-white/10 dark:bg-white/[0.04]"
              >
                <Upload className="h-3 w-3" />
                {t("Upload")}
              </button>
              <input
                ref={avatarInputRef}
                data-testid="assistant-avatar-file"
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="sr-only"
                onChange={(event) => {
                  handleAvatarFile(event.target.files?.[0]);
                  event.target.value = "";
                }}
              />
              <button
                type="button"
                onClick={() => setEditingProfile(false)}
                className="ml-auto text-[11px] text-[#9CA3AF] hover:text-[#111827]"
              >
                {t("Done")}
              </button>
            </div>
            {profileNotice ? (
              <p className="mt-1.5 text-[11px] text-[#6B7280]">{profileNotice}</p>
            ) : null}
          </div>
        ) : null}

        <div className="shrink-0 px-4">
          <div
            role="tablist"
            aria-label={t("Assistant")}
            className="grid grid-cols-4 gap-1 rounded-full bg-[#F3F4F6] p-1 dark:bg-white/[0.07]"
          >
            {(
              [
                { id: 0, icon: ListTodo, label: t("Activity and routines") },
                { id: 1, icon: ShieldCheck, label: t("Approvals and security") },
                { id: 2, icon: Monitor, label: t("Computer and browser") },
                { id: 3, icon: Fingerprint, label: t("Identity and Memory") },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-label={item.label}
                  data-testid={`assistant-tab-${item.id}`}
                  onClick={() => setTab(item.id)}
                  className={cn(
                    "relative inline-flex h-9 items-center justify-center rounded-full transition",
                    active
                      ? "bg-white text-[#111827] shadow-sm dark:bg-zinc-800 dark:text-white"
                      : "text-[#8B919B] hover:text-[#111827] dark:hover:text-zinc-200",
                  )}
                >
                  <Icon className="h-[18px] w-[18px]" strokeWidth={1.8} />
                  {item.id === 1 && pendingApprovals.length > 0 ? (
                    <span
                      data-testid="assistant-approval-dot"
                      className="absolute right-2.5 top-1.5 h-2 w-2 rounded-full bg-red-500 ring-2 ring-white dark:ring-zinc-900"
                    />
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>

        <div className="muse-scrollbar min-h-0 flex-1 overflow-y-auto px-4 pb-8 pt-4">
          {drawerError ? (
            <p className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[11.5px] text-red-700">
              {t(drawerError)}
            </p>
          ) : null}

          {tab === 0 ? (
            <div data-testid="assistant-activities-panel">
              <section>
                <button
                  type="button"
                  data-testid="drawer-routines-toggle"
                  aria-expanded={routinesOpen}
                  onClick={() => setRoutinesOpen((value) => !value)}
                  className="flex w-full items-center gap-2 pb-1 pt-1 text-left"
                >
                  <span className="text-[13.5px] font-semibold text-[#111827] dark:text-zinc-50">
                    {locale === "zh-CN"
                      ? `${routines.length} 项预定任务`
                      : `${routines.length} scheduled routines`}
                  </span>
                  {routinesOpen ? (
                    <ChevronDown className="ml-auto h-4 w-4 text-[#9CA3AF]" />
                  ) : (
                    <ChevronRight className="ml-auto h-4 w-4 text-[#9CA3AF]" />
                  )}
                </button>
                {routinesOpen ? (
                  <div data-testid="drawer-routines-list" className="space-y-1 pb-1">
                    {routines.length === 0 ? (
                      <button
                        type="button"
                        onClick={() => onOpenSettings?.("notifications")}
                        className="w-full rounded-2xl border border-dashed border-[#E5E7EB] px-3 py-4 text-left text-[12px] text-[#9CA3AF] transition hover:border-[#D1D5DB] hover:text-[#6B7280]"
                      >
                        {t("No scheduled routines yet")}
                      </button>
                    ) : (
                      routines.slice(0, 4).map((routine) => (
                        <button
                          key={routine.id}
                          type="button"
                          data-testid="drawer-routine-item"
                          onClick={() => onOpenSettings?.("notifications")}
                          className="flex w-full items-start gap-3 rounded-2xl px-1 py-2 text-left transition hover:bg-[#F3F4F6] dark:hover:bg-white/[0.05]"
                        >
                          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-[#4B5563] shadow-sm ring-1 ring-black/[0.04] dark:bg-white/10 dark:text-zinc-300">
                            {!routine.enabled ? (
                              <Bell className="h-3.5 w-3.5" />
                            ) : (
                              <Clock className="h-3.5 w-3.5" />
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[12.5px] font-medium text-[#111827] dark:text-zinc-100">
                              {routine.name}
                            </span>
                            <span className="mt-0.5 block truncate text-[11px] text-[#6B7280] dark:text-zinc-400">
                              {formatSchedule(routine.nextRunAt, locale)}
                            </span>
                            <span className="mt-0.5 block truncate text-[10.5px] text-[#9CA3AF]">
                              {routine.cronExpression}
                            </span>
                          </span>
                        </button>
                      ))
                    )}
                    <button
                      type="button"
                      data-testid="drawer-view-all-routines"
                      onClick={() => onOpenSettings?.("notifications")}
                      className="flex w-full items-center justify-center gap-1 rounded-xl py-2 text-[12px] font-medium text-[#4B5563] transition hover:bg-[#F3F4F6] hover:text-[#111827] dark:text-zinc-300 dark:hover:bg-white/[0.05]"
                    >
                      {t("View all scheduled routines")}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : null}
              </section>

              <section className="mt-4">
                <button
                  type="button"
                  data-testid="drawer-activity-toggle"
                  aria-expanded={activityOpen}
                  onClick={() => setActivityOpen((value) => !value)}
                  className="flex w-full items-center gap-2 pb-1 pt-1 text-left"
                >
                  <span className="text-[13.5px] font-semibold text-[#111827] dark:text-zinc-50">
                    {firstActivityGroupDate
                      ? activityGroupLabel(firstActivityGroupDate, locale)
                      : t("Today")}
                  </span>
                  {activityOpen ? (
                    <ChevronDown className="ml-auto h-4 w-4 text-[#9CA3AF]" />
                  ) : (
                    <ChevronRight className="ml-auto h-4 w-4 text-[#9CA3AF]" />
                  )}
                </button>
                {activityOpen ? (
                  <div data-testid="drawer-activity-list" className="space-y-3 pb-2">
                    {activityGroups.length === 0 ? (
                      <p className="rounded-2xl border border-dashed border-[#E5E7EB] px-3 py-5 text-center text-[12px] text-[#9CA3AF]">
                        {t("No activity yet")}
                      </p>
                    ) : (
                      activityGroups.map((group) => (
                        <div
                          key={group.date}
                          data-testid="drawer-activity-group"
                          data-date={group.date}
                        >
                          {group.date !== firstActivityGroupDate ? (
                            <p className="mb-1.5 text-[10.5px] font-medium text-[#9CA3AF]">
                              {activityGroupLabel(group.date, locale)}
                            </p>
                          ) : null}
                          <div className="space-y-1">
                            {group.activities.map((activity) => {
                              const status = activityStatusLabel(activity.status);
                              const running =
                                activity.status === "running" ||
                                activity.status === "queued";
                              return (
                                <div
                                  key={activity.runId}
                                  className="group relative flex items-start gap-0.5"
                                >
                                  <button
                                    type="button"
                                    data-testid="activity-card"
                                    data-run-id={activity.runId}
                                    data-status={activity.status}
                                    onClick={() => setSelectedRunId(activity.runId)}
                                    className={cn(
                                      "flex min-w-0 flex-1 items-start gap-3 rounded-2xl px-1.5 py-2.5 text-left transition hover:bg-[#F3F4F6] dark:hover:bg-white/[0.05]",
                                      running && "bg-[#F3F4F6] dark:bg-white/[0.05]",
                                    )}
                                  >
                                    <span className="relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-[#4B5563] shadow-sm ring-1 ring-black/[0.04] dark:bg-white/10 dark:text-zinc-300">
                                      <Sparkles className="h-3.5 w-3.5" />
                                      <span
                                        className={cn(
                                          "absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-white dark:ring-zinc-900",
                                          status.dot,
                                        )}
                                      />
                                    </span>
                                    <span className="min-w-0 flex-1">
                                      <span className="block truncate text-[12.5px] font-medium text-[#111827] dark:text-zinc-100">
                                        {activity.title}
                                      </span>
                                      <span className="mt-0.5 line-clamp-2 block text-[11px] leading-4 text-[#6B7280] dark:text-zinc-400">
                                        {activity.summary ||
                                          t("Tap to view steps and outputs")}
                                      </span>
                                      <span className="mt-1 block text-[10.5px] text-[#9CA3AF]">
                                        {formatTime(activity.createdAt)}
                                        {locale === "zh-CN"
                                          ? ` · ${t(status.label)}`
                                          : ` · ${t(status.label)}`}
                                      </span>
                                    </span>
                                  </button>
                                  {running ? (
                                    <button
                                      type="button"
                                      data-testid="activity-stop"
                                      aria-label={t("Stop running task")}
                                      title={t("Stop running task")}
                                      disabled={stopBusyRunId === activity.runId}
                                      onClick={(event) => {
                                        event.stopPropagation();
                                        void handleStopActivity(activity);
                                      }}
                                      className="mr-1 mt-2.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white text-[#111827] shadow-sm ring-1 ring-black/[0.06] transition hover:bg-[#F9FAFB] dark:bg-white dark:text-zinc-950"
                                    >
                                      <Square className="h-3 w-3 fill-current" />
                                    </button>
                                  ) : null}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                ) : null}
              </section>
            </div>
          ) : null}

          {tab === 1 ? (
            <div data-testid="assistant-sentinel-panel" className="space-y-5">
              <section>
                <div className="flex items-center gap-2">
                  <h3 className="text-[13.5px] font-semibold text-[#111827] dark:text-zinc-50">
                    {t("Pending approvals")}
                  </h3>
                  <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-medium text-amber-700">
                    {pendingApprovals.length}
                  </span>
                </div>
                {pendingApprovals.length === 0 ? (
                  <p className="mt-2 rounded-2xl border border-dashed border-[#E5E7EB] px-3 py-4 text-[12px] text-[#9CA3AF]">
                    {t("No pending approvals")}
                  </p>
                ) : (
                  <div className="mt-2 space-y-2">
                    {pendingApprovals.map((approval) => (
                      <div
                        key={approval.id}
                        data-testid="drawer-approval-item"
                        className="rounded-2xl bg-[#F3F4F6] px-3 py-2.5 dark:bg-white/[0.06]"
                      >
                        <button
                          type="button"
                          onClick={() => onOpenSettings?.("permissions")}
                          className="block w-full text-left"
                        >
                          <span className="block truncate font-mono text-[11.5px] font-medium text-[#111827] dark:text-zinc-100">
                            {approval.target}:{approval.method}
                          </span>
                          <span className="mt-0.5 block truncate text-[10.5px] text-[#6B7280] dark:text-zinc-400">
                            {approval.actionKind} · {t("Pending approval")}
                          </span>
                        </button>
                        <div className="mt-2 flex gap-1.5">
                          <button
                            type="button"
                            data-testid="drawer-approval-deny"
                            disabled={approvalBusyId === approval.id}
                            onClick={() => void decideApproval(approval, "deny")}
                            className="h-7 flex-1 rounded-full bg-white text-[11px] font-medium text-[#4B5563] shadow-sm dark:bg-white/10 dark:text-zinc-200"
                          >
                            {t("Deny")}
                          </button>
                          <button
                            type="button"
                            data-testid="drawer-approval-approve"
                            disabled={approvalBusyId === approval.id}
                            onClick={() => void decideApproval(approval, "approve")}
                            className="h-7 flex-1 rounded-full bg-[var(--accent)] text-[11px] font-semibold text-white"
                          >
                            {t("Allow")}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                <Button
                  type="button"
                  size="sm"
                  data-testid="drawer-open-sentinel"
                  onClick={() => onOpenSettings?.("permissions")}
                  className="mt-3 h-9 w-full rounded-full bg-[#111827] text-[12px] text-white hover:bg-black dark:bg-white dark:text-zinc-950"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {t("Open Sentinel")}
                </Button>
              </section>

              <section>
                <h3 className="text-[13.5px] font-semibold text-[#111827] dark:text-zinc-50">
                  {t("Policies")}
                </h3>
                <div className="mt-2 flex flex-wrap gap-2">
                  {(["allow", "ask", "deny"] as const).map((effect) => {
                    const count = policies.filter((policy) => policy.effect === effect).length;
                    return (
                      <span
                        key={effect}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium",
                          effect === "allow"
                            ? "bg-emerald-50 text-emerald-700"
                            : effect === "ask"
                              ? "bg-amber-50 text-amber-700"
                              : "bg-red-50 text-red-700",
                        )}
                      >
                        {t(effect === "allow" ? "Allow" : effect === "ask" ? "Ask" : "Deny")}
                        <span className="font-mono">{count}</span>
                      </span>
                    );
                  })}
                </div>
              </section>
            </div>
          ) : null}

          {tab === 2 ? (
            <div data-testid="assistant-computer-panel" className="space-y-4">
              <section className="rounded-2xl bg-[#F3F4F6] p-3.5 dark:bg-white/[0.06]">
                <div className="flex items-center gap-2">
                  <Monitor className="h-4 w-4 text-[#6B7280]" />
                  <h3 className="text-[13px] font-semibold text-[#111827] dark:text-zinc-50">
                    {t("Cloud computer")}
                  </h3>
                  <span className="ml-auto inline-flex items-center gap-1.5 text-[11px] text-[#4B5563] dark:text-zinc-300">
                    <span className={cn("h-1.5 w-1.5 rounded-full", sandboxOnline.dot)} />
                    {sandboxOnline.label}
                  </span>
                </div>
                <div className="mt-3 rounded-xl bg-white p-3 text-[11.5px] shadow-sm dark:bg-white/[0.05]">
                  <p className="font-medium text-[#111827] dark:text-zinc-100">
                    {browser?.title || t("No active page")}
                  </p>
                  <p className="mt-0.5 truncate font-mono text-[10.5px] text-[#9CA3AF]">
                    {browser?.url || "about:blank"}
                  </p>
                  <div className="mt-2 flex items-center gap-2">
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[10.5px] font-medium",
                        browserLocked
                          ? "bg-amber-50 text-amber-700"
                          : "bg-emerald-50 text-emerald-700",
                      )}
                    >
                      {browserLocked ? t("Takeover active") : t("View only")}
                    </span>
                    {browserLocked ? (
                      <button
                        type="button"
                        data-testid="drawer-browser-release"
                        disabled={browserBusy}
                        onClick={() => void handleBrowserRelease()}
                        className="ml-auto h-7 rounded-full bg-[#111827] px-3 text-[11px] font-medium text-white dark:bg-white dark:text-zinc-950"
                      >
                        {t("Hand back to Muse")}
                      </button>
                    ) : (
                      <button
                        type="button"
                        data-testid="drawer-browser-takeover"
                        disabled={browserBusy}
                        onClick={() => void handleBrowserTakeover()}
                        className="ml-auto h-7 rounded-full bg-amber-500 px-3 text-[11px] font-semibold text-white"
                      >
                        {t("Takeover")}
                      </button>
                    )}
                  </div>
                </div>
                {browserError ? (
                  <p className="mt-2 text-[11px] text-red-600">{browserError}</p>
                ) : null}
                <button
                  type="button"
                  data-testid="drawer-open-browser"
                  onClick={() => {
                    window.dispatchEvent(new CustomEvent("muse-open-browser"));
                    onClose();
                  }}
                  className="mt-3 flex w-full items-center gap-2 rounded-xl bg-white px-3 py-2.5 text-left text-[12px] font-medium text-[#111827] shadow-sm transition hover:bg-[#F9FAFB] dark:bg-white/[0.05] dark:text-zinc-100"
                >
                  <Monitor className="h-3.5 w-3.5" />
                  {t("Open Live Browser")}
                  <ChevronRight className="ml-auto h-3.5 w-3.5 text-[#9CA3AF]" />
                </button>
              </section>

              <section className="rounded-2xl border border-[#E5E7EB] p-3.5 dark:border-white/10">
                <div className="flex items-center gap-2">
                  <h3 className="text-[12.5px] font-semibold text-[#111827] dark:text-zinc-50">
                    {t("Connectors")}
                  </h3>
                  <button
                    type="button"
                    data-testid="drawer-open-connectors"
                    onClick={() => onOpenSettings?.("connectors")}
                    className="ml-auto text-[11.5px] font-medium text-[var(--accent)]"
                  >
                    {t("Manage")}
                  </button>
                </div>
                <p className="mt-2 text-[11.5px] leading-5 text-[#6B7280] dark:text-zinc-400">
                  {t("Google Workspace")}:{" "}
                  {connectors?.connectors[0]?.status === "connected"
                    ? t("Connected")
                    : t("Not connected")}{" "}
                  · MCP {mcpServers?.servers.length ?? 0}
                </p>
              </section>
            </div>
          ) : null}

          {tab === 3 ? (
            <div data-testid="assistant-identity-panel" className="space-y-3">
              <div className="flex items-center gap-2">
                <span className="text-[13px] font-medium text-[#4B5563] dark:text-zinc-300">
                  {profile?.name ?? "Phoenix"}
                </span>
                <button
                  type="button"
                  data-testid="identity-edit-profile"
                  onClick={() => setEditingProfile(true)}
                  className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-full bg-[#F3F4F6] px-3 text-[11.5px] font-medium text-[#4B5563] transition hover:bg-[#E5E7EB] dark:bg-white/[0.07] dark:text-zinc-200"
                >
                  <Pencil className="h-3 w-3" />
                  {t("Edit profile")}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  data-testid="identity-soul-card"
                  onClick={() => setSoulEditorOpen(true)}
                  className="relative flex aspect-[3/4] w-full flex-col overflow-hidden rounded-2xl bg-[linear-gradient(155deg,#FB7185_0%,#E11D48_52%,#991B1B_100%)] p-3 text-left text-white shadow-[0_12px_30px_-16px_rgba(225,29,72,0.7)] transition hover:-translate-y-0.5"
                >
                  <span className="text-[13px] font-semibold tracking-[0.01em]">SOUL</span>
                  <span className="mt-0.5 text-[8px] font-medium uppercase tracking-[0.14em] text-white/70">
                    {locale === "zh-CN" ? "谨慎访问" : "ACCESS WITH CARE"}
                  </span>
                  <span className="mt-auto flex items-center justify-between text-[10px] font-medium text-white/85">
                    <span>{shortcutDate(soulUpdatedAt ?? profile?.updatedAt ?? null)}</span>
                    <Heart className="h-3.5 w-3.5 fill-white/90 text-white/90" />
                  </span>
                </button>
                <button
                  type="button"
                  data-testid="identity-memory-card"
                  onClick={() => setMemoryOpen(true)}
                  className="relative flex aspect-[3/4] w-full flex-col overflow-hidden rounded-2xl bg-[linear-gradient(155deg,#60A5FA_0%,#3B82F6_42%,#4338CA_100%)] p-3 text-left text-white shadow-[0_12px_30px_-16px_rgba(67,56,202,0.7)] transition hover:-translate-y-0.5"
                >
                  <span className="text-[13px] font-semibold tracking-[0.01em]">MEMORY</span>
                  <span className="mt-0.5 text-[8px] font-medium uppercase tracking-[0.14em] text-white/70">
                    {locale === "zh-CN" ? "谨慎访问" : "ACCESS WITH CARE"}
                  </span>
                  <span className="mt-auto flex items-center justify-between text-[10px] font-medium text-white/85">
                    <span>{updatedDate}</span>
                    <Heart className="h-3.5 w-3.5 fill-white/90 text-white/90" />
                  </span>
                </button>
              </div>
              <p className="text-[10.5px] leading-4 text-[#9CA3AF]">
                {t("SOUL shapes persona and boundaries. Memory stores what Muse remembers across every Thread.")}
              </p>
            </div>
          ) : null}
        </div>
      </aside>

      {selectedRunId ? (
        <TaskDetailModal
          runId={selectedRunId}
          onClose={() => setSelectedRunId(null)}
          onOpenThread={(threadId) => {
            setSelectedRunId(null);
            onOpenThread?.(threadId);
            onClose();
          }}
        />
      ) : null}
      {soulEditorOpen ? (
        <SoulEditorModal onClose={() => setSoulEditorOpen(false)} />
      ) : null}
      {memoryOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t("Memory")}
          data-testid="memory-modal"
          className="fixed inset-0 z-[65] flex items-center justify-center bg-black/30 p-3 backdrop-blur-[2px] sm:p-6"
          onClick={(event) => {
            if (event.target === event.currentTarget) setMemoryOpen(false);
          }}
        >
          <section className="muse-modal-card flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-[#E5E7EB] bg-white shadow-2xl dark:border-white/10 dark:bg-[#18181B]">
            <header className="flex shrink-0 items-center gap-3 border-b border-[#E5E7EB] px-5 py-3.5 dark:border-white/10">
              <span className="text-[15px] font-semibold text-[#111827] dark:text-zinc-100">
                {t("Memory")}
              </span>
              <button
                type="button"
                data-testid="memory-modal-close"
                aria-label={t("Close")}
                onClick={() => setMemoryOpen(false)}
                className="ml-auto inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#F3F4F6] text-[#6B7280] hover:text-[#111827] dark:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </header>
            <div className="muse-scrollbar min-h-0 flex-1 overflow-y-auto p-1">
              <MemoryView />
            </div>
          </section>
        </div>
      ) : null}
    </>
  );
}
