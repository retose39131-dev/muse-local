import { useState } from "react";
import { ChevronDown, Pause, Play, Radar, RefreshCw, Trash2 } from "lucide-react";
import type { EventHookDto, EventHookEventDto } from "@muse/shared";
import { translateError, useI18n } from "../../lib/i18n";
import { formatScheduleTime } from "../../lib/schedule";
import { cn } from "../../lib/utils";
import { AlertBanner } from "../ui/alert-banner";
import { Badge, type BadgeTone } from "../ui/badge";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";

export interface EventHookCardProps {
  hook: EventHookDto;
  ownerTimezone: string;
  threadLabel: string;
  busy: string | null;
  events?: EventHookEventDto[];
  eventsLoaded?: boolean;
  onCheckNow: (hook: EventHookDto) => void | Promise<void>;
  onToggleEnabled: (hook: EventHookDto) => void | Promise<void>;
  onDelete: (hook: EventHookDto) => void | Promise<void>;
  onExpandEvents?: (hookId: string) => void | Promise<void>;
}

function statusBadgeMeta(
  hook: EventHookDto,
  t: (key: string) => string,
): { label: string; tone: BadgeTone } {
  if (!hook.enabled) return { label: t("Paused"), tone: "warning" };
  if (hook.lastStatus === "waiting_approval") {
    return { label: t("Pending approval"), tone: "warning" };
  }
  if (hook.lastStatus === "failed" || hook.lastStatus === "blocked") {
    return { label: t("Attention needed"), tone: "danger" };
  }
  return { label: t("Active"), tone: "success" };
}

function formatEventDescription(
  ev: EventHookEventDto,
  t: (key: string, vars?: Record<string, string | number>) => string,
): string {
  if (ev.kind === "baseline_seeded") {
    return t("Baseline seeded ({count} items)", { count: ev.newItemCount });
  }
  if (ev.summary) return ev.summary;
  return t("{count} item(s)", { count: ev.newItemCount });
}

export function EventHookCard({
  hook,
  ownerTimezone,
  threadLabel,
  busy,
  events,
  eventsLoaded = false,
  onCheckNow,
  onToggleEnabled,
  onDelete,
  onExpandEvents,
}: EventHookCardProps) {
  const { t, locale } = useI18n();
  const [showEvents, setShowEvents] = useState(false);
  const checking = busy === `check-${hook.id}`;
  const isBusy =
    checking || busy === hook.id || busy === `delete-${hook.id}`;
  const effectiveTimezone = hook.timezone ?? ownerTimezone;
  const status = statusBadgeMeta(hook, t);
  const seeded = hook.baselineStatus === "seeded";

  const toggleHistory = () => {
    const next = !showEvents;
    setShowEvents(next);
    if (next && !eventsLoaded) {
      void onExpandEvents?.(hook.id);
    }
  };

  return (
    <article
      data-testid="event-hook-card"
      data-hook-id={hook.id}
      data-baseline-status={hook.baselineStatus}
      className="rounded-16 bg-fill-secondary-elevated p-4"
    >
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-10 bg-fill-primary text-text-primary">
              <Radar aria-hidden="true" className="size-4" />
            </span>
            <h3
              data-testid="event-hook-name"
              className="truncate text-body-emphasized text-text-primary"
            >
              {hook.name}
            </h3>
            <Badge tone={status.tone} framed data-testid="event-hook-status">
              {status.label}
            </Badge>
            <Badge
              tone={seeded ? "accent" : "neutral"}
              data-testid="event-hook-baseline"
            >
              {seeded ? t("Baseline seeded") : t("Awaiting baseline")}
            </Badge>
          </div>
          <p className="mt-1.5 break-all font-mono text-caption-1 text-text-secondary">
            {hook.method} {hook.url}
          </p>
          {hook.instruction ? (
            <p className="mt-1 text-subheadline text-text-secondary">
              {hook.instruction}
            </p>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="event-hook-check-now"
            disabled={isBusy}
            onClick={() => void onCheckNow(hook)}
          >
            {checking ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <RefreshCw data-icon="inline-start" />
            )}
            {t("Check now")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid={hook.enabled ? "event-hook-pause" : "event-hook-enable"}
            disabled={isBusy}
            onClick={() => void onToggleEnabled(hook)}
          >
            {hook.enabled ? (
              <Pause data-icon="inline-start" />
            ) : (
              <Play data-icon="inline-start" />
            )}
            {t(hook.enabled ? "Pause" : "Enable")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            data-testid="event-hook-delete"
            aria-label={t("Delete")}
            title={t("Delete")}
            disabled={isBusy}
            onClick={() => void onDelete(hook)}
          >
            <Trash2 />
          </Button>
        </div>
      </div>

      <dl className="mt-3 grid gap-2.5 text-caption-1 text-text-secondary sm:grid-cols-4">
        <div>
          <dt className="text-caption-1-emphasized text-text-tertiary">
            {t("Cron")}
          </dt>
          <dd className="mt-0.5 font-mono text-text-primary">
            {hook.cronExpression}
          </dd>
        </div>
        <div>
          <dt className="text-caption-1-emphasized text-text-tertiary">
            {t("Cursor / Triggers")}
          </dt>
          <dd className="mt-0.5 text-text-primary">
            {t("{seen} seen · {triggers} triggered", {
              seen: hook.seenCount,
              triggers: hook.triggerCount,
            })}
          </dd>
        </div>
        <div>
          <dt className="text-caption-1-emphasized text-text-tertiary">
            {t("Target Thread")}
          </dt>
          <dd className="mt-0.5 text-text-primary">{threadLabel}</dd>
        </div>
        <div>
          <dt className="text-caption-1-emphasized text-text-tertiary">
            {t("Next check")}
          </dt>
          <dd className="mt-0.5 text-text-primary">
            {formatScheduleTime(hook.nextCheckAt, locale, effectiveTimezone) ||
              "—"}
          </dd>
        </div>
      </dl>

      {onExpandEvents ? (
        <div className="mt-2.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="event-hook-history-toggle"
            onClick={toggleHistory}
          >
            {t("Recent hook events")}
            <ChevronDown
              data-icon="inline-end"
              className={cn("transition-transform", showEvents && "rotate-180")}
            />
          </Button>
          {showEvents ? (
            <div className="mt-2 flex flex-col gap-1.5 rounded-12 bg-fill-primary p-3 text-caption-1">
              {!events || events.length === 0 ? (
                <p className="text-text-tertiary">{t("No hook events yet.")}</p>
              ) : (
                events.map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-start justify-between gap-2 text-text-secondary"
                  >
                    <span className="min-w-0 flex-1 break-words">
                      <span className="font-mono text-text-primary">
                        [{ev.kind}]
                      </span>{" "}
                      {formatEventDescription(ev, t)}
                    </span>
                    <span className="shrink-0 text-text-tertiary">
                      {formatScheduleTime(ev.createdAt, locale, effectiveTimezone)}
                    </span>
                  </div>
                ))
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      {hook.lastError ? (
        <AlertBanner tone="error" testId="event-hook-last-error" className="mt-2">
          {translateError(hook.lastError)}
        </AlertBanner>
      ) : null}
    </article>
  );
}
