import { Fragment } from "react";
import type { GoogleWorkspaceConnectorDto } from "@muse/shared";
import { ExternalLink, Trash2 } from "lucide-react";
import { localeCode, translateError, useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { AlertBanner } from "../ui/alert-banner";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Separator } from "../ui/separator";
import { Spinner } from "../ui/spinner";
import { GoogleOAuthGuide, type GoogleOAuthBusy, type GoogleOAuthGuideProps } from "./google-oauth-guide";

export { GoogleOAuthGuide, type GoogleOAuthBusy, type GoogleOAuthGuideProps };

function formatTimestamp(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString(localeCode());
}

function statusBadge(status: string): { label: string; tone: "success" | "warning" | "neutral" } {
  if (status === "connected") return { label: "Connected", tone: "success" };
  if (status === "needs_reauth") return { label: "Needs reauthorization", tone: "warning" };
  return { label: "Not connected", tone: "neutral" };
}

export interface GoogleConnectorCardProps {
  connector: GoogleWorkspaceConnectorDto;
  busy: GoogleOAuthBusy;
  onDisconnect: () => void;
}

export function GoogleConnectorCard({ connector, busy, onDisconnect }: GoogleConnectorCardProps) {
  const { t } = useI18n();
  const badge = statusBadge(connector.status);
  const detailRows = [
    {
      label: t("OAuth client"),
      value: connector.configured
        ? (connector.clientIdMasked ?? t("Configured in Vault"))
        : t("Not configured"),
      mono: true,
    },
    { label: t("Google account"), value: connector.accountEmail ?? "—", mono: true, testId: "google-account-email" },
    { label: t("Access token expires"), value: formatTimestamp(connector.accessTokenExpiresAt), mono: false },
    { label: t("Last automatic refresh"), value: formatTimestamp(connector.lastRefreshAt), mono: false },
  ];

  return (
    <section
      data-testid="google-connector-card"
      data-status={connector.status}
      className="flex flex-col"
    >
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <h2 className="text-subheadline-emphasized text-text-secondary">
          {t("Google Workspace")}
        </h2>
        <span data-testid="google-connector-status">
          <Badge tone={badge.tone} framed>
            <span
              className={cn(
                "size-1.5 rounded-full",
                connector.status === "connected"
                  ? "bg-text-success"
                  : connector.status === "needs_reauth"
                    ? "bg-text-warning"
                    : "bg-text-tertiary",
              )}
            />
            {t(badge.label)}
          </Badge>
        </span>
      </div>
      <div className="flex flex-col rounded-16 bg-fill-secondary-elevated p-1.5">
        <div className="flex flex-wrap items-center gap-3 px-3 py-2.5">
          <p className="min-w-0 flex-1 text-subheadline text-text-secondary">
            {t("Gmail + Google Calendar · tokens stored in the Vault outside the Sandbox.")}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {connector.configured ? (
              <Button asChild size="sm">
                <a data-testid="google-connect" href="/api/connectors/google/authorize">
                  <ExternalLink data-icon="inline-start" />
                  {t(
                    connector.connected
                      ? "Reconnect Google"
                      : connector.needsReauth
                        ? "Reauthorize Google"
                        : "Connect Google",
                  )}
                </a>
              </Button>
            ) : (
              <Button type="button" size="sm" disabled>
                {t("Connect Google")}
              </Button>
            )}
            {connector.status !== "disconnected" ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="google-disconnect"
                aria-busy={busy === "disconnect"}
                disabled={busy !== null}
                onClick={onDisconnect}
              >
                {busy === "disconnect" ? (
                  <Spinner data-icon="inline-start" />
                ) : (
                  <Trash2 data-icon="inline-start" />
                )}
                {t("Disconnect & revoke")}
              </Button>
            ) : null}
          </div>
        </div>
        {connector.needsReauth ? (
          <div data-testid="google-needs-reauth" className="px-3 pb-2.5">
            <AlertBanner tone="warning">
              <span className="font-semibold">
                {t("Google Workspace needs reauthorization")}
              </span>
              <span className="mt-0.5 block">
                {connector.lastError
                  ? translateError(connector.lastError)
                  : t(
                      "The refresh token could not renew access. Reconnect Google to restore Gmail and Calendar tools.",
                    )}
              </span>
            </AlertBanner>
          </div>
        ) : null}
        <dl className="flex flex-col">
          {detailRows.map((row) => (
            <Fragment key={row.label}>
              <Separator className="mx-3 w-auto" />
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                <dt className="text-subheadline text-text-secondary">{row.label}</dt>
                <dd
                  data-testid={row.testId}
                  className={cn(
                    "text-subheadline text-text-primary",
                    row.mono && "font-mono text-footnote",
                  )}
                >
                  {row.value}
                </dd>
              </div>
            </Fragment>
          ))}
        </dl>
      </div>
    </section>
  );
}
