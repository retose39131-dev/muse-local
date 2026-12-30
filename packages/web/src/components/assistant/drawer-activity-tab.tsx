import { useState, type Dispatch, type SetStateAction } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Clock,
  Square,
} from "lucide-react";
import type { ActivityDto, RoutineDto } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import {
  displayActivitySummary,
  displayActivityTitle,
} from "../../lib/activity-status";
import {
  formatActivityDateLabel,
  formatActivityTime,
} from "../../lib/schedule";
import { cn } from "../../lib/utils";
import { ActivityRow, ScheduledTaskRow } from "../common/activity-row";
import { Button } from "../ui/button";
import { EmptyState } from "../ui/empty-state";
import { Spinner } from "../ui/spinner";
import type { ScheduledTaskItem } from "../common/scheduled-tasks-dialog";

export interface DrawerActivityGroup {
  date: string;
  activities: ActivityDto[];
}

export interface DrawerActivityTabProps {
  routines: RoutineDto[];
  routinesOpen: boolean;
  setRoutinesOpen: Dispatch<SetStateAction<boolean>>;
  scheduledTasks: ScheduledTaskItem[];
  activityGroups: DrawerActivityGroup[];
  ownerTimezone: string;
  stopBusyRunId: string | null;
  handleStopActivity: (activity: ActivityDto) => void | Promise<void>;
  setSelectedRunId: Dispatch<SetStateAction<string | null>>;
  onOpenScheduledTasks: () => void;
  onEditRoutine?: (routineId: string) => void;
  onOpenSettings?: (tab?: "notifications") => void;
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

export function DrawerActivityTab({
  routines,
  routinesOpen,
  setRoutinesOpen,
  scheduledTasks,
  activityGroups,
  ownerTimezone,
  stopBusyRunId,
  handleStopActivity,
  setSelectedRunId,
  onOpenScheduledTasks,
  onEditRoutine,
  onOpenSettings,
}: DrawerActivityTabProps) {
  const { t, locale } = useI18n();
  const [collapsedActivityDates, setCollapsedActivityDates] = useState<
    Record<string, boolean>
  >({});
  return (
          <div data-testid="assistant-activities-panel">
            <section>
              <ActivityGroupHeader
                label={
                  locale === "zh-CN"
                    ? `${routines.length}项预定任务`
                    : `${routines.length} scheduled routines`
                }
                collapsed={!routinesOpen}
                testId="drawer-routines-toggle"
                onToggle={() => setRoutinesOpen((value) => !value)}
              />
              {routinesOpen ? (
                <div
                  data-testid="drawer-routines-list"
                  className="flex flex-col pb-1"
                >
                  {routines.length === 0 ? (
                    <EmptyState
                      variant="subtle"
                      testId="drawer-routines-empty"
                      description={t("No scheduled routines yet")}
                      className="items-center rounded-12 bg-fill-secondary px-3 py-4 text-center"
                      action={
                        onOpenSettings ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => onOpenSettings("notifications")}
                          >
                            {t("Manage routines")}
                          </Button>
                        ) : undefined
                      }
                    />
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
                          onClick={() =>
                            onEditRoutine
                              ? onEditRoutine(task.id)
                              : onOpenSettings?.("notifications")
                          }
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
              onClick={onOpenScheduledTasks}
              className="mt-1.5 flex h-9 w-full items-center justify-center rounded-full text-[14px] font-semibold leading-5 text-text-primary transition-colors duration-150 hover:bg-fill-secondary"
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
                                <Spinner size="lg" />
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
                  <EmptyState
                    variant="subtle"
                    description={t("No activity yet")}
                    className="items-center rounded-12 bg-fill-secondary px-3 py-5 text-center"
                  />
                </section>
              ) : null}
            </div>
          </div>
  );
}
