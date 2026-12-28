import { useState } from "react";
import { Cookie, Globe, KeyRound, Lock, Plug, Plus, ShieldCheck, Trash2 } from "lucide-react";
import type { BrowserPermissionEffect, BrowserPermissionKey } from "@muse/shared";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle, SectionCard } from "../ui/card";
import { ConfirmBar } from "../ui/confirm-bar";
import { FieldGroup, FormField } from "../ui/form-field";
import { Input } from "../ui/input";
import { Select } from "../ui/select";
import { Spinner } from "../ui/spinner";
import { useBrowserSettings, useVaultSettings } from "../../hooks/use-settings-panels";
import { useWebsiteCredentials } from "../../hooks/use-website-credentials";
import { useI18n } from "../../lib/i18n";
import { browserIsAvailable } from "../../lib/browser-activity";
import { BrowserAvailabilityNotice } from "../common/browser-availability-notice";
import { SecureCredentialStorage } from "./secure-credential-storage";
import { NotificationSettingsPanel } from "../views/notification-settings-panel";
import { RoutinesView } from "../views/routines-view";

export function BrowserSettingsPanel() {
  const { t } = useI18n();
  const { values, setPermission, loading, browser, clearing, notice, clearCookies } =
    useBrowserSettings();
  const [confirmClearCookies, setConfirmClearCookies] = useState(false);
  const items: Array<{
    id: BrowserPermissionKey;
    label: string;
    description: string;
  }> = [
    {
      id: "visit",
      label: "Visit websites",
      description: "Open pages and read their content inside the Sandbox browser.",
    },
    {
      id: "form",
      label: "Submit forms",
      description: "Submit forms, place orders or send messages on a page.",
    },
    {
      id: "download",
      label: "Download files",
      description: "Download remote files into the Sandbox workspace.",
    },
    {
      id: "upload",
      label: "Upload files",
      description: "Upload workspace files to a website.",
    },
    {
      id: "credentials",
      label: "Fill credentials",
      description: "Fill passwords or payment details. Takeover is always recommended.",
    },
  ];

  return (
    <div data-testid="settings-browser-panel" className="flex flex-col gap-5">
      <Card className="rounded-2xl border-0 bg-fill-secondary shadow-none">
        <CardHeader className="flex-row items-center gap-3 p-4">
          <span className="inline-flex size-10 items-center justify-center rounded-xl bg-fill-primary text-text-primary shadow-sm">
            <Globe className="size-[18px]" />
          </span>
          <div className="min-w-0 flex-1">
            <CardTitle className="text-[14px]">{t("Live Browser")}</CardTitle>
            <CardDescription>
              {t(
                "Watch the Sandbox browser in real time or Takeover when you need to type sensitive details.",
              )}
            </CardDescription>
            {browser && !browserIsAvailable(browser) ? (
              <BrowserAvailabilityNotice
                compact
                testId="settings-browser-availability"
                availability={browser.availability}
                detail={browser.detail}
                className="mt-1"
              />
            ) : null}
          </div>
          <CardFooter className="p-0">
            <Button
              type="button"
              size="sm"
              data-testid="settings-open-browser"
              onClick={() => {
                window.dispatchEvent(new CustomEvent("muse-open-browser"));
              }}
            >
              {t("Open Live Browser")}
            </Button>
          </CardFooter>
        </CardHeader>
      </Card>

      <Card className="rounded-2xl border-0 bg-fill-secondary shadow-none">
        <CardHeader className="p-4 pb-0">
          <CardTitle className="text-[13.5px]">{t("Browser permission matrix")}</CardTitle>
          <CardDescription>
            {t("Choose how browser actions are governed by Sentinel before Muse runs them.")}
          </CardDescription>
        </CardHeader>
        <CardContent className="p-4 pt-3">
          <div className="divide-y divide-fill-divider">
            {items.map((item) => {
              const value = values[item.id] ?? "ask";
              return (
                <div key={item.id} className="flex flex-wrap items-center gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-medium text-text-primary">{t(item.label)}</p>
                    <p className="mt-0.5 text-[11.5px] text-text-secondary">
                      {t(item.description)}
                    </p>
                  </div>
                  <Select
                    data-testid={`browser-permission-${item.id}`}
                    aria-label={t(item.label)}
                    value={value}
                    disabled={loading}
                    onChange={(event) =>
                      void setPermission(item.id, event.target.value as BrowserPermissionEffect)
                    }
                    className="h-8 rounded-lg border border-transparent bg-fill-primary px-2.5 text-[12px] text-text-primary shadow-sm outline-none"
                  >
                    <option value="allow">{t("Allow")}</option>
                    <option value="ask">{t("Ask")}</option>
                    <option value="deny">{t("Deny")}</option>
                  </Select>
                </div>
              );
            })}
          </div>
          {notice ? (
            <AlertBanner tone={notice.kind} testId="browser-settings-notice" className="mt-3">
              {t(notice.text)}
            </AlertBanner>
          ) : null}
        </CardContent>
      </Card>

      <Card className="rounded-2xl border-0 bg-fill-secondary shadow-none">
        <CardHeader className="flex-row items-center gap-3 p-4">
          <span className="inline-flex size-10 items-center justify-center rounded-xl bg-fill-primary text-text-primary shadow-sm">
            <Cookie className="size-[18px]" />
          </span>
          <div className="min-w-0 flex-1">
            <CardTitle className="text-[14px]">{t("Clear browser cookies")}</CardTitle>
            <CardDescription>
              {t("Wipe cookies and site storage without resetting the Sandbox workspace.")}
            </CardDescription>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            data-testid="browser-clear-cookies"
            disabled={clearing}
            onClick={() => setConfirmClearCookies(true)}
            className="rounded-full"
          >
            {t("Clear cookies")}
          </Button>
        </CardHeader>
        {confirmClearCookies ? (
          <CardContent className="pt-0">
            <ConfirmBar
              testId="browser-clear-cookies-confirm"
              message={t(
                "Clear all browser cookies and site storage? Sandbox files and Artifacts stay.",
              )}
              confirmLabel={clearing ? t("Clearing…") : t("Clear cookies")}
              cancelLabel={t("Cancel")}
              onConfirm={() => {
                void clearCookies();
                setConfirmClearCookies(false);
              }}
              onCancel={() => setConfirmClearCookies(false)}
            />
          </CardContent>
        ) : null}
      </Card>
    </div>
  );
}

export function VaultSettingsPanel() {
  const { t } = useI18n();
  const {
    connectors,
    mcp,
    tokens,
    label,
    setLabel,
    hosts,
    setHosts,
    scope,
    setScope,
    vaultName,
    setVaultName,
    busy,
    notice,
    createToken,
    deleteToken,
    maskedKeys,
  } = useVaultSettings();
  const websiteCredentials = useWebsiteCredentials();

  return (
    <div data-testid="vault-panel" className="flex flex-col gap-5">
      <SecureCredentialStorage
        credentials={websiteCredentials.credentials}
        loading={websiteCredentials.loading}
        form={websiteCredentials.form}
        editingId={websiteCredentials.editingId}
        showFormPassword={websiteCredentials.showFormPassword}
        busy={websiteCredentials.busy}
        revealingId={websiteCredentials.revealingId}
        revealed={websiteCredentials.revealed}
        notice={websiteCredentials.notice}
        onFieldChange={websiteCredentials.setField}
        onToggleShowFormPassword={websiteCredentials.toggleShowFormPassword}
        onSubmit={websiteCredentials.submit}
        onCancelEdit={websiteCredentials.cancelEdit}
        onEdit={websiteCredentials.startEdit}
        onDelete={websiteCredentials.remove}
        onToggleReveal={websiteCredentials.toggleReveal}
      />

      <SectionCard>
        <div className="flex items-center gap-2">
          <Lock className="size-4 text-text-secondary" />
          <h3 className="text-[13.5px] font-semibold text-text-primary">
            {t("Stored credentials")}
          </h3>
          <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-status-success-tint px-2 py-0.5 text-[10.5px] font-medium text-text-success">
            <ShieldCheck className="size-3" />
            {t("AES-256-GCM")}
          </span>
        </div>
        <p className="mt-1 text-[12px] leading-5 text-text-secondary">
          {t(
            "Secrets are encrypted in the Vault outside the Sandbox. Only masked identifiers are shown here.",
          )}
        </p>
        <div className="mt-3 flex flex-col gap-2">
          {maskedKeys.map((item) => (
            <div
              key={item.id}
              data-testid="vault-credential-row"
              className="flex items-center gap-3 rounded-xl bg-fill-primary px-3 py-2.5 shadow-sm"
            >
              <KeyRound className="size-3.5 text-text-tertiary" />
              <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-text-primary">
                {item.label}
              </span>
              <span className="font-mono text-[11.5px] text-text-secondary">
                {item.configured ? item.masked : t("No key stored")}
              </span>
            </div>
          ))}
          {connectors?.connectors.map((connector) => (
            <div
              key={connector.id}
              className="flex items-center gap-3 rounded-xl bg-fill-primary px-3 py-2.5 shadow-sm"
            >
              <Plug className="size-3.5 text-text-tertiary" />
              <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-text-primary">
                Google Workspace
              </span>
              <span className="text-[11.5px] text-text-secondary">
                {connector.configured ? t("OAuth tokens in Vault") : t("Not configured")}
              </span>
            </div>
          ))}
          {mcp?.servers.map((server) => (
            <div
              key={server.id}
              className="flex items-center gap-3 rounded-xl bg-fill-primary px-3 py-2.5 shadow-sm"
            >
              <Plug className="size-3.5 text-text-tertiary" />
              <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-text-primary">
                MCP · {server.name}
              </span>
              <span className="text-[11.5px] text-text-secondary">
                {server.headerNames.length + server.envNames.length > 0
                  ? t("{count} Vault secrets", {
                      count: server.headerNames.length + server.envNames.length,
                    })
                  : t("No Vault secret")}
              </span>
            </div>
          ))}
        </div>
      </SectionCard>

      <SectionCard>
        <h3 className="text-[13.5px] font-semibold text-text-primary">{t("Stand-in Tokens")}</h3>
        <p className="mt-1 text-[12px] leading-5 text-text-secondary">
          {t(
            "Give the Sandbox harmless placeholder tokens. Sentinel swaps them for real Vault credentials only at the network boundary.",
          )}
        </p>
        <form
          data-testid="standin-token-form"
          onSubmit={(event) => void createToken(event)}
          className="mt-3 flex flex-col gap-3"
        >
          <FieldGroup columns={2}>
            <FormField label={t("Label")} htmlFor="standin-label-input">
              <Input
                id="standin-label-input"
                data-testid="standin-label-input"
                value={label}
                onChange={(event) => setLabel(event.target.value)}
                placeholder={t("Label")}
              />
            </FormField>
            <FormField label={t("Allowed hosts")} htmlFor="standin-hosts-input">
              <Input
                id="standin-hosts-input"
                data-testid="standin-hosts-input"
                value={hosts}
                onChange={(event) => setHosts(event.target.value)}
                placeholder={t("Allowed hosts (comma separated)")}
                className="font-mono"
              />
            </FormField>
            <FormField label={t("Vault scope")} htmlFor="standin-scope-input">
              <Input
                id="standin-scope-input"
                data-testid="standin-scope-input"
                value={scope}
                onChange={(event) => setScope(event.target.value)}
                placeholder={t("Vault scope")}
                className="font-mono"
              />
            </FormField>
            <FormField label={t("Vault secret name")} htmlFor="standin-name-input">
              <Input
                id="standin-name-input"
                data-testid="standin-name-input"
                value={vaultName}
                onChange={(event) => setVaultName(event.target.value)}
                placeholder={t("Vault secret name")}
                className="font-mono"
              />
            </FormField>
          </FieldGroup>
          <Button
            type="submit"
            size="sm"
            data-testid="standin-submit"
            aria-busy={busy}
            disabled={busy}
            className="w-full"
          >
            {busy ? <Spinner data-icon="inline-start" /> : <Plus data-icon="inline-start" />}
            {t("Create Stand-in Token")}
          </Button>
        </form>
        {notice ? (
          <AlertBanner tone={notice.kind} testId="vault-notice" className="mt-3">
            {t(notice.text)}
          </AlertBanner>
        ) : null}
        <div className="mt-3 flex flex-col gap-2">
          {tokens.map((token) => (
            <div
              key={token.id}
              data-testid="standin-token-row"
              className="flex items-center gap-3 rounded-xl bg-fill-primary px-3 py-2.5 shadow-sm"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12.5px] font-medium text-text-primary">
                  {token.label}
                </span>
                <span className="mt-0.5 block truncate font-mono text-[10.5px] text-text-secondary">
                  {token.tokenPrefix}… · {token.allowedHosts.join(", ")} · {token.vaultScope}/
                  {token.vaultName}
                </span>
              </span>
              <Button
                type="button"
                variant="ghost-destructive"
                size="icon-sm"
                data-testid="standin-delete"
                aria-label={t("Delete")}
                disabled={busy}
                onClick={() => void deleteToken(token)}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
          {tokens.length === 0 ? (
            <p className="text-[11.5px] text-text-tertiary">{t("No Stand-in Tokens yet.")}</p>
          ) : null}
        </div>
      </SectionCard>
    </div>
  );
}

export function NotificationsRoutinesPanel() {
  const { t } = useI18n();
  return (
    <div data-testid="settings-notifications-panel" className="flex flex-col gap-6">
      <section>
        <h3 className="mb-3 text-[13px] font-semibold uppercase tracking-[0.12em] text-text-secondary">
          {t("Notifications")}
        </h3>
        <NotificationSettingsPanel />
      </section>
      <section>
        <h3 className="mb-3 text-[13px] font-semibold uppercase tracking-[0.12em] text-text-secondary">
          {t("Scheduled Routines")}
        </h3>
        <RoutinesView />
      </section>
    </div>
  );
}
