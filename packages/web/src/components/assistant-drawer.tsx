import { useEffect, useState } from "react";
import {
  AlertCircle,
  Bell,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Clock,
  Fingerprint,
  ListTodo,
  Loader2,
  Mail,
  Pencil,
  ShieldCheck,
  Square,
  Upload,
  Zap,
} from "lucide-react";
import {
  ASSISTANT_AVATAR_PRESETS,
  type AssistantStatusResponse,
} from "@muse/shared";
import { useAssistantDrawer } from "../hooks/use-assistant-drawer";
import { useI18n } from "../lib/i18n";
import { displayActivitySummary, displayActivityTitle } from "../lib/activity-status";
import {
  describeRoutineCadence,
  formatActivityDateLabel,
  formatActivityTime,
  formatScheduleTime,
} from "../lib/schedule";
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
import { TaskDetailModal } from "./task-detail-modal";
import { AlertBanner } from "./ui/alert-banner";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

interface AssistantDrawerProps {
  open: boolean;
  onClose: () => void;
  overlay?: boolean;
  tabRequest?: { tab: 0 | 1 | 2 | 3; nonce: number } | null;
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
  onOpenSystemFile?: (path: string) => void;
  onSendPrompt?: (prompt: string) => void;
  onStatusChange?: (status: AssistantStatusResponse | null) => void;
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


function ActivityGroupHeader({
  label,
  collapsed,
  onToggle,
  testId,
  date,
}: {
  label: string;
  collapsed: boolean;
  onToggle?: () => void;
  testId: string;
  date?: string;
}) {
  const content = (
    <>
      <span className="text-body-medium-muse text-text-primary">{label}</span>
      {collapsed ? (
        <ChevronRight className="ml-auto size-4 text-text-secondary" />
      ) : (
        <ChevronDown className="ml-auto size-4 text-text-secondary" />
      )}
    </>
  );
  if (!onToggle) {
    return (
      <div className="flex h-[30px] w-full items-center gap-2 text-left">
        {content}
      </div>
    );
  }
  return (
    <button
      type="button"
      data-testid={testId}
      data-date={date}
      aria-expanded={!collapsed}
      onClick={onToggle}
      className="flex h-[30px] w-full items-center gap-2 text-left"
    >
      {content}
    </button>
  );
}

export function AssistantDrawer({
  open,
  onClose,
  overlay = false,
  tabRequest = null,
  onOpenThread,
  onOpenSettings,
  onOpenSystemFile,
  onSendPrompt,
  onStatusChange,
}: AssistantDrawerProps) {
  const { t, locale } = useI18n();
  const {
    tab,
    setTab,
    profile,
    routines,
    ownerTimezone,
    approvalHistory,
    policies,
    soulUpdatedAt,
    memoryUpdatedAt,
    emailInbox,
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
    sandboxOnline,
    handleStopActivity,
    decideApproval,
    revokeApproval,
    runningActivity,
    requestRoutineEdit,
  } = useAssistantDrawer({ open, onStatusChange, onOpenSettings });
  const [scheduledTasksOpen, setScheduledTasksOpen] = useState(false);
  useEffect(() => {
    if (!tabRequest) return;
    setTab(tabRequest.tab);
  }, [tabRequest?.nonce, tabRequest?.tab, setTab]);
  const [collapsedActivityDates, setCollapsedActivityDates] = useState<
    Record<string, boolean>
  >({});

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

  const scheduledTasks: ScheduledTaskItem[] = routines.map((routine) => {
    const isOnce = routine.scheduleType === "once";
    return {
      id: routine.id,
      title: routine.name,
      relative: formatScheduleTime(
        routine.nextRunAt ?? routine.runAt,
        locale,
        routine.timezone ?? ownerTimezone
      ),
      cadence: describeRoutineCadence(
        routine.scheduleType,
        routine.cronExpression,
        locale
      ),
      icon: isOnce ? Bell : Clock,
      scheduleType: routine.scheduleType,
      completed: Boolean(routine.completedAt),
    };
  });

  const header = (
    <>
      <span data-testid="security-status" className="sr-only">
        {t("Vault unlocked")} · {sandboxOnline.label}
      </span>
      <div
        data-testid="assistant-drawer-header"
        className="flex shrink-0 flex-col items-center px-4 pb-10 pt-[70px]"
      >
        <button
          type="button"
          data-testid="assistant-avatar-edit"
          aria-label={t("Edit profile")}
          onClick={() => setEditingProfile((value) => !value)}
          className="group relative block size-32 leading-none"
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
            data-status-phrase={runningActivity.statusPhrase ?? ""}
            className="mt-1 inline-flex max-w-full items-center gap-1.5 text-body-muse text-text-secondary"
          >
            <span className="size-2 shrink-0 animate-pulse-soft rounded-full bg-accent" />
            <span className="truncate">
              ⚡ {runningActivity.statusPhrase ?? runningActivity.title}
            </span>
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
        overlay={overlay}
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
                    scheduledTasks.slice(0, 3).map((task) => {
                      const Icon = task.icon ?? Clock;
                      return (
                        <ScheduledTaskRow
                          key={task.id}
                          title={task.title}
                          relative={task.relative}
                          cadence={task.cadence}
                          icon={<Icon className="size-[18px]" />}
                          scheduleType={task.scheduleType}
                          onClick={() => onOpenSettings?.("notifications")}
                        />
                      );
                    })
                  )}
                </div>
              ) : null}
            </section>

            <button
              type="button"
              data-testid="drawer-view-all-routines"
              onClick={() => setScheduledTasksOpen(true)}
              className="mt-1 flex h-9 w-full items-center justify-center rounded-full bg-fill-secondary text-subheadline-medium text-text-primary transition-colors duration-150 hover:bg-fill-secondary-elevated"
            >
              {t("View all scheduled routines")}
            </button>

            <div data-testid="drawer-activity-list" className="flex flex-col">
              {activityGroups.map((group, groupIndex) => {
              const collapsed = Boolean(collapsedActivityDates[group.date]);
              const label = formatActivityDateLabel(
                group.date,
                locale,
                ownerTimezone,
              );
              return (
                <section
                  key={group.date}
                  className={cn(groupIndex === 0 ? "mt-4" : "mt-3")}
                  data-testid="drawer-activity-group"
                  data-date={group.date}
                >
                  <ActivityGroupHeader
                    label={label}
                    collapsed={collapsed}
                    testId={
                      groupIndex === 0
                        ? "drawer-activity-toggle"
                        : "drawer-activity-group-toggle"
                    }
                    date={group.date}
                    onToggle={() =>
                      setCollapsedActivityDates((current) => ({
                        ...current,
                        [group.date]: !current[group.date],
                      }))
                    }
                  />
                  {!collapsed ? (
                    <div className="flex flex-col gap-1 pb-2">
                      {group.activities.map((activity) => {
                        const running =
                          activity.status === "running" ||
                          activity.status === "queued";
                        const failed = activity.status === "failed";
                        return (
                          <ActivityRow
                            key={activity.runId}
                            testId="activity-card"
                            dataRunId={activity.runId}
                            dataStatus={activity.status}
                            dataRunKind={activity.runKind}
                            highlight={running}
                            onClick={() => setSelectedRunId(activity.runId)}
                            icon={
                              running ? (
                                <Loader2 className="size-[18px] animate-spin" />
                              ) : activity.status === "completed" ? (
                                <CheckCircle2 className="size-[18px]" />
                              ) : failed ? (
                                <AlertCircle className="size-[18px] text-text-destructive" />
                              ) : (
                                <Circle className="size-[18px]" />
                              )
                            }
                            title={
                              activity.runKind === "heartbeat"
                                ? `${t("Heartbeat")} · ${displayActivityTitle(activity.title, t("Untitled task"))}`
                                : displayActivityTitle(activity.title, t("Untitled task"))
                            }
                            meta={
                              displayActivitySummary(activity.activitySummary, running ? activity.statusPhrase : null, activity.summary) ??
                              t("Tap to view steps and outputs")
                            }
                            timestamp={formatActivityTime(
                              activity.createdAt,
                              locale,
                              ownerTimezone,
                            )}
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
                  ) : null}
                </section>
              );
              })}
              {activityGroups.length === 0 ? (
                <section className="mt-4" data-testid="drawer-activity-empty">
                  <ActivityGroupHeader
                    label={t("Today")}
                    collapsed={false}
                    testId="drawer-activity-empty-header"
                  />
                  <p className="rounded-12 bg-fill-secondary px-3 py-5 text-center text-footnote text-text-secondary">
                    {t("No activity yet")}
                  </p>
                </section>
              ) : null}
            </div>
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
          <div data-testid="assistant-email-panel" className="flex flex-col gap-3">
            <EmailInboxPanel
              title={t("Inbox")}
              settingsLabel={t("Email settings")}
              loading={emailInbox.loading}
              refreshing={emailInbox.refreshing}
              connected={emailInbox.connected}
              items={emailInbox.messages}
              error={emailInbox.error}
              emptyTitle={
                emailInbox.error
                  ? t("Unable to load Gmail inbox")
                  : emailInbox.connected
                    ? t("No messages yet")
                    : t("Gmail inbox not connected")
              }
              emptyDescription={t(
                "Connect Gmail to see recent messages here and click one to discuss it with Muse.",
              )}
              connectLabel={t("Connect Gmail")}
              refreshLabel={t("Refresh inbox")}
              onRefresh={() => void emailInbox.refresh()}
              onConnect={() => onOpenSettings?.("connectors")}
              onOpenSettings={() => onOpenSettings?.("connectors")}
              onSelect={(item) => {
                onSendPrompt?.(
                  t(
                    "Help me review and discuss this email: {subject} (from {sender})\n\n{preview}",
                    {
                      subject: item.subject,
                      sender: item.sender,
                      preview: item.preview,
                    },
                  ),
                );
              }}
            />
          </div>
        ) : null}

        {tab === 2 ? (
          <div data-testid="assistant-identity-panel" className="flex flex-col gap-3">
            <div
              data-testid="identity-gradient-grid"
              className="grid w-full min-w-0 grid-cols-2 gap-3"
            >
              <IdentityGradientCard
                variant="soul"
                testId="identity-soul-card"
                title={locale === "zh-CN" ? "人设" : "SOUL"}
                subtitle={locale === "zh-CN" ? "请谨慎访问" : "ACCESS WITH CARE"}
                dateLabel={shortcutDate(soulUpdatedAt)}
                onClick={() => onOpenSystemFile?.("SOUL.md")}
              />
              <IdentityGradientCard
                variant="memory"
                testId="identity-memory-card"
                title={locale === "zh-CN" ? "记忆" : "MEMORY"}
                subtitle={locale === "zh-CN" ? "请谨慎访问" : "ACCESS WITH CARE"}
                dateLabel={shortcutDate(memoryUpdatedAt)}
                onClick={() => onOpenSystemFile?.("MEMORY.md")}
              />
            </div>
            <Button
              type="button"
              variant="secondary"
              data-testid="identity-edit-identity"
              onClick={() => onOpenSystemFile?.("IDENTITY.md")}
              className="h-10 w-full"
            >
              <Pencil data-icon="inline-start" />
              {t("Edit identity")}
            </Button>
          </div>
        ) : null}
      </StatusDrawer>

      <ScheduledTasksDialog
        open={scheduledTasksOpen}
        tasks={scheduledTasks}
        title={locale === "zh-CN" ? "预定任务" : t("Scheduled routines")}
        closeLabel={t("Close")}
        editLabel={t("Edit")}
        completedLabel={t("Completed")}
        onEditTask={(task) => {
          setScheduledTasksOpen(false);
          requestRoutineEdit(task.id);
        }}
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
    </>
  );
}
