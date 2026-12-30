import { Bell, RefreshCw } from "lucide-react";
import type { NotificationLogDto } from "@muse/shared";
import { translateError, useI18n } from "../../lib/i18n";
import { Badge, type BadgeTone } from "../ui/badge";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { EmptyState } from "../ui/empty-state";

export interface NotificationLogsCardProps {
  logs: NotificationLogDto[];
  onRefresh: () => void;
}

function statusTone(status: NotificationLogDto["status"]): BadgeTone {
  if (status === "sent") return "success";
  if (status === "failed") return "danger";
  return "neutral";
}

/** Presentational recent notification delivery log card. */
export function NotificationLogsCard({
  logs,
  onRefresh,
}: NotificationLogsCardProps) {
  const { t } = useI18n();
  return (
    <Card variant="grouped" className="p-4">
      <div className="flex items-center gap-2">
        <h3 className="text-body-emphasized text-text-primary">
          {t("Recent notification deliveries")}
        </h3>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          data-testid="notification-logs-refresh"
          onClick={onRefresh}
          className="ml-auto"
        >
          <RefreshCw data-icon="inline-start" />
          {t("Refresh")}
        </Button>
      </div>
      {logs.length === 0 ? (
        <EmptyState
          icon={Bell}
          description={t("No notifications dispatched yet.")}
          className="py-6"
        />
      ) : (
        <ul className="mt-2.5 flex flex-col gap-1.5" data-testid="notification-log-list">
          {logs.map((log) => (
            <li
              key={log.id}
              data-testid="notification-log"
              data-status={log.status}
              data-channel={log.channel}
              className="flex flex-wrap items-center gap-2 rounded-12 border border-fill-divider bg-fill-primary px-3 py-2 text-caption-1"
            >
              <Badge tone={statusTone(log.status)} size="sm">
                {t(log.status)}
              </Badge>
              <span className="font-mono text-caption-2 text-text-secondary">
                {log.channel}
              </span>
              <span className="font-medium text-text-primary">
                {t(log.event)}
              </span>
              <span className="text-text-tertiary">
                {log.createdAt.slice(11, 19)}
              </span>
              {log.error ? (
                <span className="w-full break-words text-text-destructive">
                  {translateError(log.error)}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
