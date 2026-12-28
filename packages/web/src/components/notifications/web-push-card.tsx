import { Bell, Send } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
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
    <div className="rounded-2xl border border-fill-divider bg-fill-primary p-4 backdrop-blur">
      <h3 className="text-[13.5px] font-semibold text-text-primary">
        {t("Browser Web Push (PWA)")}
      </h3>
      <p className="mt-1 text-[11.5px] leading-5 text-text-secondary">
        {t(
          "VAPID keys are generated and persisted automatically. Subscribe this browser to receive desktop and installed PWA notifications even when Muse is closed.",
        )}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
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
        {!pushSupported ? (
          <span className="text-[10.5px] text-text-warning">
            {t("Web Push unavailable in this browser context")}
          </span>
        ) : null}
      </div>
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
      <p className="mt-3 break-all font-mono text-[10px] text-text-tertiary">
        {t("VAPID public key")}: {vapidPublicKey.slice(0, 24)}…
      </p>
    </div>
  );
}
