import type { FormEvent } from "react";
import type { GoogleWorkspaceConnectorDto } from "@muse/shared";
import { ShieldCheck } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { SettingsGroup } from "../common/setting-row";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import { FieldGroup, FormField } from "../ui/form-field";
import { Input } from "../ui/input";
import { Spinner } from "../ui/spinner";

export type GoogleOAuthBusy = "credentials" | "disconnect" | "permissions" | null;

export interface GoogleOAuthGuideProps {
  connector: GoogleWorkspaceConnectorDto | null;
  redirectUri: string;
  clientId: string;
  clientSecret: string;
  busy: GoogleOAuthBusy;
  onClientIdChange: (value: string) => void;
  onClientSecretChange: (value: string) => void;
  onRedirectUriChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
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
}: GoogleOAuthGuideProps) {
  const { t } = useI18n();
  return (
    <SettingsGroup
      testId="google-oauth-guide"
      label={t("Bring your own Google Cloud OAuth client")}
    >
      <div className="flex flex-col gap-4 p-2.5">
        <ol className="flex flex-col gap-2.5 text-footnote text-text-secondary">
          <li className="flex gap-2.5">
            <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-fill-inverted text-caption-2 font-semibold text-fill-primary">
              1
            </span>
            <span>
              {t("In Google Cloud Console open")} <strong>{t("APIs & Services")}</strong>{" "}
              {t("and enable the")} <strong>{t("Gmail API")}</strong> {t("and")}{" "}
              <strong>{t("Google Calendar API")}</strong> {t("for your project.")}
            </span>
          </li>
          <li className="flex gap-2.5">
            <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-fill-inverted text-caption-2 font-semibold text-fill-primary">
              2
            </span>
            <span>
              {t("Configure the")} <strong>{t("OAuth consent screen")}</strong>{" "}
              {t("as External (or Internal for Workspace) and add the scopes")}{" "}
              <code className="font-mono text-caption-1">gmail.modify</code>,{" "}
              <code className="font-mono text-caption-1">gmail.send</code> {t("and")}{" "}
              <code className="font-mono text-caption-1">calendar</code>.
            </span>
          </li>
          <li className="flex gap-2.5">
            <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-fill-inverted text-caption-2 font-semibold text-fill-primary">
              3
            </span>
            <span>
              {t("Create an")} <strong>{t("OAuth client ID")}</strong>{" "}
              {t("of type Web application and add this Authorized redirect URI:")}
              <code
                data-testid="google-redirect-uri-display"
                className="mt-1 block break-all rounded-8 bg-fill-primary px-2.5 py-1.5 font-mono text-caption-1 text-text-secondary"
              >
                {connector?.redirectUri ?? redirectUri}
              </code>
            </span>
          </li>
          <li className="flex gap-2.5">
            <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-fill-inverted text-caption-2 font-semibold text-fill-primary">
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
                className="bg-fill-primary font-mono"
                inputSize="lg"
              />
            </FormField>
            <FormField
              label={t("Google OAuth Client Secret")}
              htmlFor="google-client-secret"
            >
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
                className="bg-fill-primary font-mono"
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
              className="bg-fill-primary font-mono text-footnote"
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
    </SettingsGroup>
  );
}
