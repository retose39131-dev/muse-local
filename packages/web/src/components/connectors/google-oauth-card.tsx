import type { FormEvent } from "react";
import type { GoogleWorkspaceConnectorDto } from "@muse/shared";
import { ExternalLink, KeyRound, ShieldCheck, Trash2 } from "lucide-react";
import { localeCode, translateError, useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { AlertBanner } from "../ui/alert-banner";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { SectionCard } from "../ui/card";
import { FieldGroup, FormField } from "../ui/form-field";
import { Input } from "../ui/input";
import { Spinner } from "../ui/spinner";

function formatTimestamp(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString(localeCode());
}

function statusBadge(status: string): {
  label: string;
  tone: "success" | "warning" | "neutral";
} {
  switch (status) {
    case "connected":
      return { label: "Connected", tone: "success" };
    case "needs_reauth":
      return { label: "Needs reauthorization", tone: "warning" };
    default:
      return { label: "Not connected", tone: "neutral" };
  }
}

export function GoogleConnectorCard({
  connector,
  busy,
  onDisconnect,
}: {
  connector: GoogleWorkspaceConnectorDto;
  busy: "credentials" | "disconnect" | "permissions" | null;
  onDisconnect: () => void;
}) {
  const { t } = useI18n();
  const badge = statusBadge(connector.status);
  const detailRows = [
    {
      label: t("OAuth client"),
      value: connector.configured
        ? (connector.clientIdMasked ?? t("Configured in Vault"))
        : t("Not configured"),
      mono: true,
      testId: undefined,
    },
    {
      label: t("Google account"),
      value: connector.accountEmail ?? "—",
      mono: true,
      testId: "google-account-email",
    },
    {
      label: t("Access token expires"),
      value: formatTimestamp(connector.accessTokenExpiresAt),
      mono: false,
      testId: undefined,
    },
    {
      label: t("Last automatic refresh"),
      value: formatTimestamp(connector.lastRefreshAt),
      mono: false,
      testId: undefined,
    },
  ];

  return (
    <section
      data-testid="google-connector-card"
      data-status={connector.status}
      className="mt-5 rounded-16 bg-fill-secondary-elevated p-4"
    >
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-body-emphasized text-text-primary">Google Workspace</h2>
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
          <p className="mt-1 text-footnote leading-5 text-text-secondary">
            {t("Gmail + Google Calendar · tokens stored in the Vault outside the Sandbox.")}
          </p>
        </div>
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
              disabled={busy !== null}
              onClick={onDisconnect}
            >
              <Trash2 data-icon="inline-start" />
              {t("Disconnect & revoke")}
            </Button>
          ) : null}
        </div>
      </div>

      {connector.needsReauth ? (
        <div role="alert" data-testid="google-needs-reauth" className="mt-4">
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

      <dl className="mt-4 grid gap-2 text-footnote sm:grid-cols-2">
        {detailRows.map((row) => (
          <div key={row.label} className="rounded-12 bg-fill-primary px-3 py-2">
            <dt className="text-caption-2 uppercase tracking-[0.12em] text-text-tertiary">
              {row.label}
            </dt>
            <dd
              data-testid={row.testId}
              className={cn("mt-0.5 text-text-secondary", row.mono && "font-mono")}
            >
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function GoogleOAuthGuide({
  connector,
  redirectUri,
  clientId,
  clientSecret,
  busy,
  onClientIdChange,
  onClientSecretChange,
  onRedirectUriChange,
  onSubmit,
}: {
  connector: GoogleWorkspaceConnectorDto | null;
  redirectUri: string;
  clientId: string;
  clientSecret: string;
  busy: "credentials" | "disconnect" | "permissions" | null;
  onClientIdChange: (value: string) => void;
  onClientSecretChange: (value: string) => void;
  onRedirectUriChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const { t } = useI18n();
  return (
    <SectionCard
      data-testid="google-oauth-guide"
      className="mt-5"
      title={t("Bring your own Google Cloud OAuth client")}
      icon={<KeyRound className="size-[18px]" />}
    >
      <div className="flex flex-col gap-4 px-2.5 pb-2.5">
        <ol className="flex flex-col gap-2.5 text-footnote leading-5 text-text-secondary">
          <li className="flex gap-2.5">
            <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-fill-inverted text-[10.5px] font-semibold text-fill-primary">
              1
            </span>
            <span>
              {t("In Google Cloud Console open")} <strong>{t("APIs & Services")}</strong>{" "}
              {t("and enable the")} <strong>{t("Gmail API")}</strong> {t("and")}{" "}
              <strong>{t("Google Calendar API")}</strong> {t("for your project.")}
            </span>
          </li>
          <li className="flex gap-2.5">
            <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-fill-inverted text-[10.5px] font-semibold text-fill-primary">
              2
            </span>
            <span>
              {t("Configure the")} <strong>{t("OAuth consent screen")}</strong>{" "}
              {t("as External (or Internal for Workspace) and add the scopes")}{" "}
              <code className="font-mono text-[11px]">gmail.modify</code>,{" "}
              <code className="font-mono text-[11px]">gmail.send</code> {t("and")}{" "}
              <code className="font-mono text-[11px]">calendar</code>.
            </span>
          </li>
          <li className="flex gap-2.5">
            <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-fill-inverted text-[10.5px] font-semibold text-fill-primary">
              3
            </span>
            <span>
              {t("Create an")} <strong>{t("OAuth client ID")}</strong>{" "}
              {t("of type Web application and add this Authorized redirect URI:")}
              <code
                data-testid="google-redirect-uri-display"
                className="mt-1 block break-all rounded-8 bg-fill-primary px-2.5 py-1.5 font-mono text-[11.5px] text-text-secondary"
              >
                {connector?.redirectUri ?? redirectUri}
              </code>
            </span>
          </li>
          <li className="flex gap-2.5">
            <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-fill-inverted text-[10.5px] font-semibold text-fill-primary">
              4
            </span>
            <span>
              {t(
                "Paste the Client ID and Client Secret below and save them into the encrypted Vault, then click",
              )}{" "}
              <strong>{t("Connect Google")}</strong> {t("to grant offline access.")}
            </span>
          </li>
        </ol>

        <div data-testid="google-testing-mode-warning">
          <AlertBanner tone="warning">
            <p>
              <strong>{t("Testing-mode refresh token notice:")}</strong>{" "}
              {t("Google Cloud OAuth apps still in")} <em>{t("Testing")}</em>{" "}
              {t(
                "mode issue refresh tokens that expire after 7 days. For long-lived background access, switch the app to Production (unverified is fine for personal use) or reauthorize from this page when the 7-day token expires.",
              )}
            </p>
          </AlertBanner>
        </div>

        <form className="flex flex-col gap-3" onSubmit={onSubmit}>
          <FieldGroup columns={2}>
            <FormField label={t("Google OAuth Client ID")} htmlFor="google-client-id">
              <Input
                id="google-client-id"
                data-testid="google-client-id-input"
                autoComplete="off"
                spellCheck={false}
                value={clientId}
                disabled={busy !== null}
                onChange={(event) => onClientIdChange(event.target.value)}
                placeholder="1234567890-abc.apps.googleusercontent.com"
                className="font-mono"
                inputSize="lg"
              />
            </FormField>
            <FormField label={t("Google OAuth Client Secret")} htmlFor="google-client-secret">
              <Input
                id="google-client-secret"
                data-testid="google-client-secret-input"
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={clientSecret}
                disabled={busy !== null}
                onChange={(event) => onClientSecretChange(event.target.value)}
                placeholder="GOCSPX-…"
                className="font-mono"
                inputSize="lg"
              />
            </FormField>
          </FieldGroup>
          <FormField
            label={t("Authorized redirect URI")}
            htmlFor="google-redirect-uri"
            description={t(
              "Leave this as the URI shown above unless you front Muse Local with a custom public domain.",
            )}
          >
            <Input
              id="google-redirect-uri"
              data-testid="google-redirect-uri-input"
              value={redirectUri}
              disabled={busy !== null}
              onChange={(event) => onRedirectUriChange(event.target.value)}
              placeholder="https://your-host/api/connectors/google/callback"
              className="font-mono text-footnote"
              inputSize="lg"
            />
          </FormField>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="submit"
              size="sm"
              data-testid="google-save-credentials"
              aria-busy={busy === "credentials"}
              disabled={busy !== null}
            >
              {busy === "credentials" ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <ShieldCheck data-icon="inline-start" />
              )}
              {t("Save credentials to Vault")}
            </Button>
            <span className="text-caption-1 text-text-tertiary">
              {t("Client Secret is never shown again once saved.")}
            </span>
          </div>
        </form>
      </div>
    </SectionCard>
  );
}
