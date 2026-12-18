import { useState } from "react";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Fingerprint,
  ListTodo,
  Loader2,
  Mail,
  Monitor,
  Pencil,
  ShieldCheck,
  Sparkles,
  Square,
  Upload,
  X,
  Zap,
} from "lucide-react";
import {
  ASSISTANT_AVATAR_PRESETS,
  type ActivityDto,
  type AssistantStatusResponse,
} from "@muse/shared";
import { useAssistantDrawer } from "../hooks/use-assistant-drawer";
import { useI18n, localeCode, type Locale } from "../lib/i18n";
import { cn } from "../lib/utils";
import { ApprovalHistoryItem } from "./common/approval-history-item";
import {
  ActivityRow,
  ScheduledTaskRow,
} from "./common/activity-row";
import { EmailInboxPanel } from "./common/email-inbox-panel";
import { IdentityGradientCard } from "./common/identity-gradient-card";
import {
  ScheduledTasksDialog,
  type ScheduledTaskItem,
} from "./common/scheduled-tasks-dialog";
import { StatusDrawer, type StatusDrawerTab } from "./common/status-drawer";
import { AssistantAvatar } from "./assistant-avatar";
import { SoulEditorModal } from "./soul-editor-modal";
import { TaskDetailModal } from "./task-detail-modal";
import { MemoryView } from "./views/memory-view";
import { AlertBanner } from "./ui/alert-banner";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { ModalDialog } from "./ui/modal-dialog";

interface AssistantDrawerProps {
  open: boolean;
  onClose: () => void;
  onOpenThread?: (threadId: string) => void;
  onOpenSettings?: (
    tab?:
      | "general"
      | "models"
      | "browser"
      | "connectors"
      | "vault"
      | "permissions"
      | "notifications"
      | "data",
  ) => void;
  onOpenBrowser?: () => void;
  onStatusChange?: (status: AssistantStatusResponse | null) => void;
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString(localeCode(), {
    hour: "2-digit",
    minute: "2-digit",
  });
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

function activityStatusLabel(status: ActivityDto["status"]): string {
  switch (status) {
    case "running":
    case "queued":
      return "Running";
    case "completed":
      return "Completed";
    case "failed":
      return "Failed";
    case "waiting_approval":
      return "Pending approval";
    case "waiting_takeover":
      return "Waiting for takeover";
    case "budget_exceeded":
      return "Budget exceeded";
    case "paused":
      return "Paused";
    case "cancelled":
      return "Cancelled";
  }
}

export function AssistantDrawer({
  open,
  onClose,
  onOpenThread,
  onOpenSettings,
  onOpenBrowser,
  onStatusChange,
}: AssistantDrawerProps) {
  const { t, locale } = useI18n();
  const {
    tab,
    setTab,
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
    sandboxOnline,
    handleStopActivity,
    decideApproval,
    revokeApproval,
    browserLocked,
    handleBrowserTakeover,
    handleBrowserRelease,
    updatedDate,
    runningActivity,
  } = useAssistantDrawer({ open, onStatusChange });
  const [scheduledTasksOpen, setScheduledTasksOpen] = useState(false);

  const tabs: StatusDrawerTab[] = [
    {
      id: 0,
      label: t("Activity and routines"),
      icon: ListTodo,
      testId: "assistant-tab-0",
    },
    {
      id: 1,
      label: t("Approvals and security"),
      icon: ShieldCheck,
      testId: "assistant-tab-1",
      badge: approvalHistory.pending.length > 0,
      badgeTestId: "assistant-approval-dot",
    },
    {
      id: 2,
      label: t("Identity and Memory"),
      icon: Fingerprint,
      testId: "assistant-tab-2",
    },
    {
      id: 3,
      label: t("Email and tools"),
      icon: Mail,
      testId: "assistant-tab-3",
    },
  ];

  const scheduledTasks: ScheduledTaskItem[] = routines.map((routine) => ({
    id: routine.id,
    title: routine.name,
    relative: formatSchedule(routine.nextRunAt, locale),
    cadence: routine.cronExpression,
    icon: Clock,
  }));

  const header = (
    <>
      <span data-testid="security-status" className="sr-only">
        {t("Vault unlocked")} · {sandboxOnline.label}
      </span>
      <div className="flex shrink-0 flex-col items-center px-4 pb-7 pt-7">
        <button
          type="button"
          data-testid="assistant-avatar-edit"
          aria-label={t("Edit profile")}
          onClick={() => setEditingProfile((value) => !value)}
          className="group relative block"
        >
          <AssistantAvatar
            avatar={profile?.avatar}
            className="size-32 shadow-elevation-1 ring-1 ring-fill-divider"
          />
          <span className="absolute bottom-0.5 right-0 inline-flex size-8 items-center justify-center rounded-full bg-fill-primary text-text-primary shadow-elevation-1 transition-transform duration-150 group-hover:scale-105">
            <Pencil className="size-[15px]" />
          </span>
        </button>
        <h2
          data-testid="assistant-name"
          className="mt-2.5 max-w-full truncate text-title-2-medium text-text-primary"
        >
          {profile?.name ?? "Phoenix"}
        </h2>
        {runningActivity ? (
          <p
            data-testid="assistant-live-task"
            className="mt-1 inline-flex max-w-full items-center gap-1.5 text-body-muse text-text-secondary"
          >
            <span className="size-2 shrink-0 animate-pulse-soft rounded-full bg-accent" />
            <span className="truncate">⚡ {runningActivity.title}</span>
          </p>
        ) : (
          <p
            data-testid="assistant-status"
            data-status={statusKind}
            className={cn(
              "mt-1 inline-flex items-center gap-1.5 text-body-muse",
              statusKind === "connected"
                ? "text-text-success"
                : "text-text-secondary",
            )}
          >
            {statusKind === "connected" ? (
              <Zap className="size-4 fill-current" aria-hidden />
            ) : (
              <span className="size-2 rounded-full bg-text-warning" />
            )}
            {statusLabel}
          </p>
        )}
      </div>

      {editingProfile ? (
        <div
          data-testid="assistant-profile-editor"
          className="mx-4 mb-3 shrink-0 rounded-16 bg-fill-secondary-elevated p-3"
        >
          <div className="flex items-center gap-2">
            <Input
              data-testid="assistant-name-input"
              aria-label={t("Assistant name")}
              value={nameDraft}
              maxLength={60}
              onChange={(event) => setNameDraft(event.target.value)}
              placeholder={t("Assistant name")}
              inputSize="sm"
              className="bg-fill-primary"
            />
            <Button
              type="button"
              size="sm"
              data-testid="assistant-profile-save"
              disabled={profileBusy || !nameDraft.trim()}
              onClick={() => void handleNameSubmit()}
              className="h-8 px-3"
            >
              {profileBusy ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Check className="size-3.5" />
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
                  "size-9 rounded-full ring-2 transition",
                  profile?.avatar.kind === "preset" &&
                    profile.avatar.preset === preset
                    ? "ring-text-primary"
                    : "ring-transparent hover:ring-fill-secondary",
                )}
              >
                <AssistantAvatar
                  avatar={{ kind: "preset", preset, url: null }}
                  className="size-full"
                />
              </button>
            ))}
            <button
              type="button"
              data-testid="assistant-avatar-upload"
              onClick={() => avatarInputRef.current?.click()}
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-fill-primary px-2.5 text-caption-1 text-text-secondary transition-colors duration-150 hover:text-text-primary"
            >
              <Upload className="size-3" />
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
              className="ml-auto text-caption-1 text-text-tertiary hover:text-text-primary"
            >
              {t("Done")}
            </button>
          </div>
          {profileNotice ? (
            <p className="mt-1.5 text-caption-1 text-text-secondary">
              {profileNotice}
            </p>
          ) : null}
        </div>
      ) : null}
    </>
  );

  return (
    <>
      <StatusDrawer
        open={open}
        onClose={onClose}
        ariaLabel={t("Assistant")}
        dataTab={tab}
        header={header}
        tabs={tabs}
        activeTab={tab}
        onTabChange={(next) => setTab(next as 0 | 1 | 2 | 3)}
        closeLabel={t("Close assistant panel")}
      >
        {drawerError ? (
          <AlertBanner tone="error" className="mb-3">
            {t(drawerError)}
          </AlertBanner>
        ) : null}

        {tab === 0 ? (
          <div data-testid="assistant-activities-panel">
            <section>
              <button
                type="button"
                data-testid="drawer-routines-toggle"
                aria-expanded={routinesOpen}
                onClick={() => setRoutinesOpen((value) => !value)}
                className="flex h-[30px] w-full items-center gap-2 text-left"
              >
                <span className="text-body-medium-muse text-text-primary">
                  {locale === "zh-CN"
                    ? `${routines.length}项预定任务`
                    : `${routines.length} scheduled routines`}
                </span>
                {routinesOpen ? (
                  <ChevronDown className="ml-auto size-4 text-text-secondary" />
                ) : (
                  <ChevronRight className="ml-auto size-4 text-text-secondary" />
                )}
              </button>
              {routinesOpen ? (
                <div
                  data-testid="drawer-routines-list"
                  className="flex flex-col pb-1"
                >
                  {routines.length === 0 ? (
                    <button
                      type="button"
                      onClick={() => onOpenSettings?.("notifications")}
                      className="w-full rounded-12 bg-fill-secondary px-3 py-4 text-left text-footnote text-text-secondary transition-colors duration-150 hover:bg-fill-secondary-elevated"
                    >
                      {t("No scheduled routines yet")}
                    </button>
                  ) : (
                    routines.slice(0, 4).map((routine) => (
                      <ScheduledTaskRow
                        key={routine.id}
                        title={routine.name}
                        relative={formatSchedule(routine.nextRunAt, locale)}
                        cadence={routine.cronExpression}
                        icon={<Clock className="size-[18px]" />}
                        onClick={() => onOpenSettings?.("notifications")}
                      />
                    ))
                  )}
                </div>
              ) : null}
            </section>

            <section className="mt-4">
              <button
                type="button"
                data-testid="drawer-activity-toggle"
                aria-expanded={activityOpen}
                onClick={() => setActivityOpen((value) => !value)}
                className="flex h-[30px] w-full items-center gap-2 text-left"
              >
                <span className="text-body-medium-muse text-text-primary">
                  {firstActivityGroupDate
                    ? activityGroupLabel(firstActivityGroupDate, locale)
                    : t("Today")}
                </span>
                {activityOpen ? (
                  <ChevronDown className="ml-auto size-4 text-text-secondary" />
                ) : (
                  <ChevronRight className="ml-auto size-4 text-text-secondary" />
                )}
              </button>
              {activityOpen ? (
                <div
                  data-testid="drawer-activity-list"
                  className="flex flex-col gap-1 pb-2"
                >
                  {activityGroups.length === 0 ? (
                    <p className="rounded-12 bg-fill-secondary px-3 py-5 text-center text-footnote text-text-secondary">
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
                          <button
                            type="button"
                            className="flex h-[30px] w-full items-center gap-2 text-left"
                          >
                            <span className="text-body-medium-muse text-text-primary">
                              {activityGroupLabel(group.date, locale)}
                            </span>
                            <ChevronDown className="ml-auto size-4 text-text-secondary" />
                          </button>
                        ) : null}
                        <div className="flex flex-col">
                          {group.activities.map((activity) => {
                            const running =
                              activity.status === "running" ||
                              activity.status === "queued";
                            return (
                              <ActivityRow
                                key={activity.runId}
                                testId="activity-card"
                                dataRunId={activity.runId}
                                dataStatus={activity.status}
                                highlight={running}
                                onClick={() => setSelectedRunId(activity.runId)}
                                icon={
                                  activity.status === "completed" ? (
                                    <CheckCircle2 className="size-[18px]" />
                                  ) : (
                                    <Sparkles className="size-[18px]" />
                                  )
                                }
                                title={activity.title}
                                meta={
                                  activity.summary ||
                                  t("Tap to view steps and outputs")
                                }
                                timestamp={`${formatTime(activity.createdAt)} · ${t(activityStatusLabel(activity.status))}`}
                                trailing={
                                  running ? (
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
                                      className="mr-1 inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-fill-primary text-text-primary shadow-elevation-1 transition-colors duration-150 hover:bg-fill-secondary"
                                    >
                                      <Square className="size-3 fill-current" />
                                    </button>
                                  ) : undefined
                                }
                              />
                            );
                          })}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              ) : null}
            </section>

            <button
              type="button"
              data-testid="drawer-view-all-routines"
              onClick={() => setScheduledTasksOpen(true)}
              className="mt-1 flex h-9 w-full items-center justify-center rounded-full text-subheadline-medium text-text-primary transition-colors duration-150 hover:bg-fill-secondary"
            >
              {t("View all scheduled routines")}
            </button>
          </div>
        ) : null}

        {tab === 1 ? (
          <div data-testid="assistant-sentinel-panel" className="flex flex-col gap-5">
            {approvalHistory.pending.length > 0 ? (
              <section>
                <div className="flex items-center gap-2">
                  <h3 className="text-body-medium-muse text-text-primary">
                    {t("Pending approval")}
                  </h3>
                  <span className="rounded-full bg-status-success-tint px-2 py-0.5 text-caption-2 font-medium text-text-warning">
                    {approvalHistory.pending.length}
                  </span>
                </div>
                <div className="mt-2 flex flex-col gap-2">
                  {approvalHistory.pending.map((approval) => (
                    <div
                      key={approval.id}
                      data-testid="drawer-approval-item"
                      className="rounded-16 bg-fill-secondary-elevated p-3"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenSettings?.("permissions")}
                        className="block w-full text-left"
                      >
                        <span className="block truncate text-footnote-medium text-text-primary">
                          {approval.humanTitle}
                        </span>
                        <span className="mt-0.5 line-clamp-2 block text-caption-1 leading-4 text-text-secondary">
                          {approval.humanDescription}
                        </span>
                      </button>
                      <div className="mt-2 flex gap-1.5">
                        <button
                          type="button"
                          data-testid="drawer-approval-deny"
                          disabled={approvalBusyId === approval.id}
                          onClick={() => void decideApproval(approval, "deny")}
                          className="h-7 flex-1 rounded-full bg-fill-primary text-caption-1 font-medium text-text-primary shadow-elevation-1"
                        >
                          {t("Deny")}
                        </button>
                        <button
                          type="button"
                          data-testid="drawer-approval-approve"
                          disabled={approvalBusyId === approval.id}
                          onClick={() => void decideApproval(approval, "approve")}
                          className="h-7 flex-1 rounded-full bg-[var(--accent-action)] text-caption-1 font-semibold text-white"
                        >
                          {t("Allow")}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            <section>
              <h3 className="mb-1 text-body-medium-muse text-text-primary">
                {t("Approval history")}
              </h3>
              {approvalHistory.error ? (
                <AlertBanner tone="error" className="mb-2">
                  {t(approvalHistory.error)}
                </AlertBanner>
              ) : null}
              {approvalHistory.loading && approvalHistory.history.length === 0 ? (
                <p className="rounded-12 bg-fill-secondary px-3 py-4 text-footnote text-text-secondary">
                  {t("Loading…")}
                </p>
              ) : approvalHistory.history.length === 0 ? (
                <p className="rounded-12 bg-fill-secondary px-3 py-4 text-footnote text-text-secondary">
                  {t("No approval history yet")}
                </p>
              ) : (
                <div
                  data-testid="approval-history-list"
                  className="flex flex-col"
                >
                  {approvalHistory.history.map((approval) => (
                    <ApprovalHistoryItem
                      key={approval.id}
                      approval={approval}
                      revoking={revokingId === approval.id}
                      onRevoke={(approvalId) => void revokeApproval(approvalId)}
                    />
                  ))}
                </div>
              )}
              <Button
                type="button"
                size="sm"
                data-testid="drawer-open-sentinel"
                variant="secondary"
                onClick={() => onOpenSettings?.("permissions")}
                className="mt-3 h-9 w-full"
              >
                <ShieldCheck className="size-3.5" />
                {t("Open Sentinel")}
              </Button>
            </section>

            <section>
              <h3 className="text-body-medium-muse text-text-primary">
                {t("Policies")}
              </h3>
              <div className="mt-2 flex flex-wrap gap-2">
                {(["allow", "ask", "deny"] as const).map((effect) => {
                  const count = policies.filter(
                    (policy) => policy.effect === effect,
                  ).length;
                  return (
                    <span
                      key={effect}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-caption-1 font-medium",
                        effect === "allow"
                          ? "bg-status-success-tint text-text-success"
                          : effect === "ask"
                            ? "bg-[color-mix(in_srgb,var(--text-warning)_10%,transparent)] text-text-warning"
                            : "bg-[color-mix(in_srgb,var(--text-destructive)_9%,transparent)] text-text-destructive",
                      )}
                    >
                      {t(
                        effect === "allow"
                          ? "Allow"
                          : effect === "ask"
                            ? "Ask"
                            : "Deny",
                      )}
                      <span className="font-mono">{count}</span>
                    </span>
                  );
                })}
              </div>
            </section>
          </div>
        ) : null}

        {tab === 3 ? (
          <div data-testid="assistant-computer-panel" className="flex flex-col gap-5">
            <EmailInboxPanel
              title={t("Inbox")}
              settingsLabel={t("Email settings")}
              loading
              emptyTitle={t("No messages yet")}
              onOpenSettings={() => onOpenSettings?.("notifications")}
            />

            <section className="rounded-16 bg-fill-secondary-elevated p-3">
              <div className="flex items-center gap-2">
                <Monitor className="size-4 text-text-secondary" />
                <h3 className="text-footnote-medium text-text-primary">
                  {t("Cloud computer")}
                </h3>
                <span className="ml-auto inline-flex items-center gap-1.5 text-caption-1 text-text-secondary">
                  <span
                    className={cn(
                      "size-1.5 rounded-full",
                      sandboxOnline.dot,
                    )}
                  />
                  {sandboxOnline.label}
                </span>
              </div>
              <div className="mt-3 rounded-12 bg-fill-primary p-3">
                <p className="text-caption-1 font-medium text-text-primary">
                  {browser?.title || t("No active page")}
                </p>
                <p className="mt-0.5 truncate font-mono text-caption-2 text-text-tertiary">
                  {browser?.url || "about:blank"}
                </p>
                <div className="mt-2 flex items-center gap-2">
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-caption-2 font-medium",
                      browserLocked
                        ? "bg-[color-mix(in_srgb,var(--text-warning)_10%,transparent)] text-text-warning"
                        : "bg-status-success-tint text-text-success",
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
                      className="ml-auto h-7 rounded-full bg-text-primary px-3 text-caption-1 font-medium text-fill-primary"
                    >
                      {t("Hand back to Muse")}
                    </button>
                  ) : (
                    <button
                      type="button"
                      data-testid="drawer-browser-takeover"
                      disabled={browserBusy}
                      onClick={() => void handleBrowserTakeover()}
                      className="ml-auto h-7 rounded-full bg-text-primary px-3 text-caption-1 font-semibold text-fill-primary"
                    >
                      {t("Takeover")}
                    </button>
                  )}
                </div>
              </div>
              {browserError ? (
                <p className="mt-2 text-caption-1 text-text-destructive">
                  {browserError}
                </p>
              ) : null}
              <button
                type="button"
                data-testid="drawer-open-browser"
                onClick={() => {
                  if (onOpenBrowser) onOpenBrowser();
                  else window.dispatchEvent(new CustomEvent("muse-open-browser"));
                  onClose();
                }}
                className="mt-3 flex w-full items-center gap-2 rounded-12 bg-fill-primary px-3 py-2.5 text-left text-footnote-medium text-text-primary transition-colors duration-150 hover:bg-fill-secondary"
              >
                <Monitor className="size-3.5" />
                {t("Open Live Browser")}
                <ChevronRight className="ml-auto size-3.5 text-text-secondary" />
              </button>
            </section>

            <section className="rounded-16 bg-fill-secondary-elevated p-3">
              <div className="flex items-center gap-2">
                <h3 className="text-footnote-medium text-text-primary">
                  {t("Connectors")}
                </h3>
                <button
                  type="button"
                  data-testid="drawer-open-connectors"
                  onClick={() => onOpenSettings?.("connectors")}
                  className="ml-auto text-caption-1 font-medium text-accent"
                >
                  {t("Manage")}
                </button>
              </div>
              <p className="mt-2 text-caption-1 leading-5 text-text-secondary">
                {t("Google Workspace")}:{" "}
                {connectors?.connectors[0]?.status === "connected"
                  ? t("Connected")
                  : t("Not connected")}{" "}
                · MCP {mcpServers?.servers.length ?? 0}
              </p>
            </section>
          </div>
        ) : null}

        {tab === 2 ? (
          <div data-testid="assistant-identity-panel" className="flex flex-col gap-3">
            <div className="rounded-16 bg-fill-secondary-elevated p-3">
              <div className="flex items-center gap-2">
                <span className="text-body-medium-muse text-text-primary">
                  {profile?.name ?? "Phoenix"}
                </span>
              </div>
              <button
                type="button"
                data-testid="identity-edit-profile"
                onClick={() => setEditingProfile(true)}
                className="mt-2 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-full bg-fill-secondary-elevated-hover text-subheadline-medium text-text-primary transition-colors duration-150 hover:bg-fill-secondary-elevated-pressed"
              >
                <Pencil className="size-4" />
                {t("Edit")}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <IdentityGradientCard
                variant="soul"
                testId="identity-soul-card"
                title={locale === "zh-CN" ? "人设" : "SOUL"}
                subtitle={locale === "zh-CN" ? "请谨慎访问" : "ACCESS WITH CARE"}
                dateLabel={shortcutDate(
                  soulUpdatedAt ?? profile?.updatedAt ?? null,
                )}
                onClick={() => setSoulEditorOpen(true)}
              />
              <IdentityGradientCard
                variant="memory"
                testId="identity-memory-card"
                title={locale === "zh-CN" ? "记忆" : "MEMORY"}
                subtitle={locale === "zh-CN" ? "请谨慎访问" : "ACCESS WITH CARE"}
                dateLabel={updatedDate}
                onClick={() => setMemoryOpen(true)}
              />
            </div>
            <p className="text-caption-1 leading-4 text-text-secondary">
              {t(
                "SOUL shapes persona and boundaries. Memory stores what Muse remembers across every Thread.",
              )}
            </p>
          </div>
        ) : null}
      </StatusDrawer>

      <ScheduledTasksDialog
        open={scheduledTasksOpen}
        tasks={scheduledTasks}
        title={locale === "zh-CN" ? "预定任务" : t("Scheduled routines")}
        closeLabel={t("Close")}
        onClose={() => setScheduledTasksOpen(false)}
      />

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
        <ModalDialog
          title={t("Memory")}
          size="lg"
          onClose={() => setMemoryOpen(false)}
          testId="memory-modal"
          panelClassName="flex max-h-[88vh] max-w-4xl flex-col overflow-hidden p-0"
        >
          <header className="flex shrink-0 items-center gap-3 border-b border-fill-divider px-5 py-3.5">
            <span className="text-body-emphasized text-text-primary">
              {t("Memory")}
            </span>
            <button
              type="button"
              data-testid="memory-modal-close"
              aria-label={t("Close")}
              onClick={() => setMemoryOpen(false)}
              className="ml-auto inline-flex size-8 items-center justify-center rounded-full bg-fill-secondary text-text-secondary hover:text-text-primary"
            >
              <X className="size-4" />
            </button>
          </header>
          <div className="muse-scrollbar min-h-0 flex-1 overflow-y-auto p-1">
            <MemoryView />
          </div>
        </ModalDialog>
      ) : null}
    </>
  );
}
