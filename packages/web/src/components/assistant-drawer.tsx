import { useEffect, useState } from "react";
import {
  Bell,
  Clock,
  Fingerprint,
  ListTodo,
  Mail,
  ShieldCheck,
} from "lucide-react";
import type { AssistantStatusResponse } from "@muse/shared";
import { useAssistantDrawer } from "../hooks/use-assistant-drawer";
import { useI18n } from "../lib/i18n";
import {
  describeRoutineCadence,
  formatScheduleTime,
} from "../lib/schedule";
import { AssistantProfileHeader } from "./assistant/assistant-profile-header";
import { DrawerActivityTab } from "./assistant/drawer-activity-tab";
import { DrawerEmailTab } from "./assistant/drawer-email-tab";
import { DrawerIdentityTab } from "./assistant/drawer-identity-tab";
import { DrawerSentinelTab } from "./assistant/drawer-sentinel-tab";
import {
  ScheduledTasksDialog,
  type ScheduledTaskItem,
} from "./common/scheduled-tasks-dialog";
import { StatusDrawer, type StatusDrawerTab } from "./common/status-drawer";
import { TaskDetailModal } from "./task-detail-modal";
import { AlertBanner } from "./ui/alert-banner";

interface AssistantDrawerProps {
  open: boolean;
  onClose: () => void;
  overlay?: boolean;
  tabRequest?: { tab: 0 | 1 | 2 | 3; nonce: number } | null;
  onActiveTabChange?: (tab: 0 | 1 | 2 | 3) => void;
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
  onApprovalsChanged?: () => void;
}

export function AssistantDrawer({
  open,
  onClose,
  overlay = false,
  tabRequest = null,
  onActiveTabChange,
  onOpenThread,
  onOpenSettings,
  onOpenSystemFile,
  onSendPrompt,
  onStatusChange,
  onApprovalsChanged,
}: AssistantDrawerProps) {
  const { t, locale } = useI18n();
  const {
    tab, setTab, profile, routines, ownerTimezone, approvalHistory,
    soulUpdatedAt, memoryUpdatedAt,
    emailInbox, calendarAgenda, discussEmail, draftReplyEmail,
    routinesOpen, setRoutinesOpen, selectedRunId, setSelectedRunId,
    editingProfile, setEditingProfile, nameDraft, setNameDraft,
    profileBusy, profileNotice, drawerError, approvalBusyId, revokingId,
    denyAllBusy, stopBusyRunId, avatarInputRef, activityGroups,
    handleNameSubmit, handleAvatarFile, saveProfile, statusKind, statusLabel,
    sandboxOnline, handleStopActivity, decideApproval, revokeApproval,
    denyAllPending, runningActivity, requestRoutineEdit,
  } = useAssistantDrawer({ open, onStatusChange, onOpenSettings, onSendPrompt, onApprovalsChanged });
  const [scheduledTasksOpen, setScheduledTasksOpen] = useState(false);
  useEffect(() => { if (tabRequest) setTab(tabRequest.tab); }, [tabRequest?.nonce, tabRequest?.tab, setTab]);
  useEffect(() => { onActiveTabChange?.(tab); }, [onActiveTabChange, tab]);

  const tabs: StatusDrawerTab[] = [
    { id: 0, label: t("Activity and routines"), icon: ListTodo, testId: "assistant-tab-0" },
    {
      id: 1, label: t("Approvals and security"), icon: ShieldCheck, testId: "assistant-tab-1",
      badge: approvalHistory.pending.length > 0, badgeTestId: "assistant-approval-dot",
    },
    { id: 2, label: t("Identity and Memory"), icon: Fingerprint, testId: "assistant-tab-2" },
    { id: 3, label: t("Email and tools"), icon: Mail, testId: "assistant-tab-3" },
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
    <AssistantProfileHeader
      profile={profile}
      runningActivity={runningActivity}
      statusKind={statusKind}
      statusLabel={statusLabel}
      sandboxOnline={sandboxOnline}
      editingProfile={editingProfile}
      setEditingProfile={setEditingProfile}
      nameDraft={nameDraft}
      setNameDraft={setNameDraft}
      profileBusy={profileBusy}
      profileNotice={profileNotice}
      avatarInputRef={avatarInputRef}
      handleNameSubmit={handleNameSubmit}
      handleAvatarFile={handleAvatarFile}
      saveProfile={saveProfile}
    />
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
            {drawerError}
          </AlertBanner>
        ) : null}

        {tab === 0 ? (
          <DrawerActivityTab
            routines={routines}
            routinesOpen={routinesOpen}
            setRoutinesOpen={setRoutinesOpen}
            scheduledTasks={scheduledTasks}
            activityGroups={activityGroups}
            ownerTimezone={ownerTimezone}
            stopBusyRunId={stopBusyRunId}
            handleStopActivity={handleStopActivity}
            setSelectedRunId={setSelectedRunId}
            onOpenScheduledTasks={() => setScheduledTasksOpen(true)}
            onEditRoutine={requestRoutineEdit}
            onOpenSettings={onOpenSettings}
          />
        ) : null}

        {tab === 1 ? (
          <DrawerSentinelTab
            approvalHistory={approvalHistory}
            approvalBusyId={approvalBusyId}
            revokingId={revokingId}
            denyAllBusy={denyAllBusy}
            decideApproval={decideApproval}
            revokeApproval={revokeApproval}
            onDenyAll={denyAllPending}
            onOpenSettings={onOpenSettings}
          />
        ) : null}

        {tab === 3 ? (
          <DrawerEmailTab
            emailInbox={emailInbox} calendarAgenda={calendarAgenda} ownerTimezone={ownerTimezone}
            onOpenSettings={onOpenSettings} onSendPrompt={onSendPrompt}
            onDiscussEmail={discussEmail} onDraftReplyEmail={draftReplyEmail}
          />
        ) : null}

        {tab === 2 ? (
          <DrawerIdentityTab
            profileName={profile?.name ?? "Phoenix"}
            soulUpdatedAt={soulUpdatedAt}
            memoryUpdatedAt={memoryUpdatedAt}
            onOpenSystemFile={onOpenSystemFile}
          />
        ) : null}
      </StatusDrawer>

      <ScheduledTasksDialog
        open={scheduledTasksOpen}
        tasks={scheduledTasks}
        title={locale === "zh-CN" ? "预定任务" : t("Scheduled routines")}
        closeLabel={t("Close")} editLabel={t("Edit")} completedLabel={t("Completed")}
        onEditTask={(task) => { setScheduledTasksOpen(false); requestRoutineEdit(task.id); }}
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
