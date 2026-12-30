import { Bell, Send } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Spinner } from "../ui/spinner";

export interface WebPushCardProps {
  vapidPublicKey: string;
  subscribed: boolean;
  pushSupported: boolean;
  busy: string | null;
  onToggleSubscription: () => void;
  onSendTest: () => void;
}

/** Presentational Browser Web Push (PWA) subscription card. */
export function WebPushCard({
  vapidPublicKey,
  subscribed,
  pushSupported,
  busy,
  onToggleSubscription,
  onSendTest,
}: WebPushCardProps) {
  const { t } = useI18n();
  return (
    <Card variant="grouped" className="p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-body-emphasized text-text-primary">
          {t("Browser Web Push (PWA)")}
        </h3>
        <Badge
          data-testid="web-push-status"
          data-subscribed={subscribed ? "true" : "false"}
          tone={subscribed ? "success" : "neutral"}
          size="sm"
        >
          <span
            aria-hidden="true"
            className={cn(
              "size-1.5 rounded-full",
              subscribed ? "bg-text-success" : "bg-text-tertiary",
            )}
          />
          {t(subscribed ? "Subscribed" : "Not subscribed")}
        </Badge>
      </div>
      <p className="mt-1 text-footnote text-text-secondary">
        {t(
          "VAPID keys are generated and persisted automatically. Subscribe this browser to receive desktop and installed PWA notifications even when Muse is closed.",
        )}
      </p>
      {!pushSupported ? (
        <p className="mt-2 text-caption-1 text-text-warning">
          {t("Web Push unavailable in this browser context")}
        </p>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          data-testid="web-push-toggle"
          disabled={busy !== null}
          onClick={onToggleSubscription}
        >
          {busy === "push" ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <Bell data-icon="inline-start" />
          )}
          {t(subscribed ? "Disable Web Push" : "Enable Web Push")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          data-testid="web-push-test"
          disabled={busy !== null}
          onClick={onSendTest}
        >
          {busy === "test-push" ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <Send data-icon="inline-start" />
          )}
          {t("Send test push")}
        </Button>
      </div>
      <p className="mt-3 break-all font-mono text-caption-2 text-text-tertiary">
        {t("VAPID public key")}: {vapidPublicKey.slice(0, 24)}…
      </p>
    </Card>
  );
}
