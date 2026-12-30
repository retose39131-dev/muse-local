import { Fragment } from "react";
import { KeyRound, Plug, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { useVaultSettings } from "../../hooks/use-settings-panels";
import { useWebsiteCredentials } from "../../hooks/use-website-credentials";
import { useI18n } from "../../lib/i18n";
import { SettingRow, SettingsGroup } from "../common/setting-row";
import { AlertBanner } from "../ui/alert-banner";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { FieldGroup, FormField } from "../ui/form-field";
import { Input } from "../ui/input";
import { Separator } from "../ui/separator";
import { Spinner } from "../ui/spinner";
import { SecureCredentialStorage } from "./secure-credential-storage";

/** Settings panel for encrypted Vault credentials and Sentinel Stand-in Tokens. */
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
    deletingId,
    notice,
    createToken,
    deleteToken,
    maskedKeys,
  } = useVaultSettings();
  const creating = busy && deletingId === null;
  const websiteCredentials = useWebsiteCredentials();

  const storedRows = [
    ...maskedKeys.map((item) => (
      <SettingRow
        key={`key-${item.id}`}
        testId="vault-credential-row"
        icon={
          <KeyRound
            aria-hidden="true"
            className="size-4 text-text-secondary"
          />
        }
        label={item.label}
        control={
          <span className="font-mono text-footnote text-text-secondary">
            {item.configured ? item.masked : t("No key stored")}
          </span>
        }
      />
    )),
    ...(connectors?.connectors ?? []).map((connector) => (
      <SettingRow
        key={`conn-${connector.id}`}
        icon={
          <Plug aria-hidden="true" className="size-4 text-text-secondary" />
        }
        label={t("Google Workspace")}
        control={
          <span className="text-footnote text-text-secondary">
            {connector.configured
              ? t("OAuth tokens in Vault")
              : t("Not configured")}
          </span>
        }
      />
    )),
    ...(mcp?.servers ?? []).map((server) => (
      <SettingRow
        key={`mcp-${server.id}`}
        icon={
          <Plug aria-hidden="true" className="size-4 text-text-secondary" />
        }
        label={`MCP · ${server.name}`}
        control={
          <span className="text-footnote text-text-secondary">
            {server.headerNames.length + server.envNames.length > 0
              ? t("{count} Vault secrets", {
                  count: server.headerNames.length + server.envNames.length,
                })
              : t("No Vault secret")}
          </span>
        }
      />
    )),
  ];

  return (
    <div data-testid="vault-panel" className="flex flex-col gap-6">
      <SecureCredentialStorage
        credentials={websiteCredentials.credentials}
        loading={websiteCredentials.loading}
        form={websiteCredentials.form}
        editingId={websiteCredentials.editingId}
        showFormPassword={websiteCredentials.showFormPassword}
        busy={websiteCredentials.busy}
        revealingId={websiteCredentials.revealingId}
        copyingId={websiteCredentials.copyingId}
        revealed={websiteCredentials.revealed}
        notice={websiteCredentials.notice}
        onFieldChange={websiteCredentials.setField}
        onToggleShowFormPassword={websiteCredentials.toggleShowFormPassword}
        onSubmit={websiteCredentials.submit}
        onCancelEdit={websiteCredentials.cancelEdit}
        onEdit={websiteCredentials.startEdit}
        onDelete={websiteCredentials.remove}
        onToggleReveal={websiteCredentials.toggleReveal}
        onCopyPassword={websiteCredentials.copyPassword}
      />

      <SettingsGroup
        label={t("Stored credentials")}
        action={
          <Badge tone="success" size="sm">
            <ShieldCheck />
            {t("AES-256-GCM")}
          </Badge>
        }
        footer={t(
          "Secrets are encrypted in the Vault outside the Sandbox. Only masked identifiers are shown here.",
        )}
        divided
      >
        {storedRows.length > 0 ? (
          storedRows
        ) : (
          <p className="px-3 py-2.5 text-footnote text-text-secondary">
            {t("No key stored")}
          </p>
        )}
      </SettingsGroup>

      <SettingsGroup
        label={t("Stand-in Tokens")}
        footer={t(
          "Give the Sandbox harmless placeholder tokens. Sentinel swaps them for real Vault credentials only at the network boundary.",
        )}
      >
        <form
          data-testid="standin-token-form"
          onSubmit={(event) => void createToken(event)}
          className="flex flex-col gap-3 p-2.5"
        >
          <FieldGroup columns={2}>
            <FormField label={t("Label")} htmlFor="standin-label-input">
              <Input
                id="standin-label-input"
                data-testid="standin-label-input"
                value={label}
                onChange={(event) => setLabel(event.target.value)}
                placeholder={t("Label")}
                className="bg-fill-primary"
              />
            </FormField>
            <FormField label={t("Allowed hosts")} htmlFor="standin-hosts-input">
              <Input
                id="standin-hosts-input"
                data-testid="standin-hosts-input"
                value={hosts}
                onChange={(event) => setHosts(event.target.value)}
                placeholder={t("Allowed hosts (comma separated)")}
                className="bg-fill-primary font-mono"
              />
            </FormField>
            <FormField label={t("Vault scope")} htmlFor="standin-scope-input">
              <Input
                id="standin-scope-input"
                data-testid="standin-scope-input"
                value={scope}
                onChange={(event) => setScope(event.target.value)}
                placeholder={t("Vault scope")}
                className="bg-fill-primary font-mono"
              />
            </FormField>
            <FormField
              label={t("Vault secret name")}
              htmlFor="standin-name-input"
            >
              <Input
                id="standin-name-input"
                data-testid="standin-name-input"
                value={vaultName}
                onChange={(event) => setVaultName(event.target.value)}
                placeholder={t("Vault secret name")}
                className="bg-fill-primary font-mono"
              />
            </FormField>
          </FieldGroup>
          <Button
            type="submit"
            size="sm"
            data-testid="standin-submit"
            aria-busy={creating}
            disabled={busy}
            className="w-full"
          >
            {creating ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <Plus data-icon="inline-start" />
            )}
            {t("Create Stand-in Token")}
          </Button>
        </form>

        {notice ? (
          <div className="px-2.5 pb-2.5">
            <AlertBanner tone={notice.kind} testId="vault-notice">
              {notice.text}
            </AlertBanner>
          </div>
        ) : null}

        <Separator className="mx-3 w-auto" />

        {tokens.length === 0 ? (
          <p className="px-3 py-2.5 text-footnote text-text-secondary">
            {t("No Stand-in Tokens yet.")}
          </p>
        ) : (
          <div className="flex flex-col">
            {tokens.map((token, index) => (
              <Fragment key={token.id}>
                {index > 0 ? <Separator className="mx-3 w-auto" /> : null}
                <SettingRow
                  testId="standin-token-row"
                  label={token.label}
                  description={
                    <span className="block truncate font-mono text-caption-1 text-text-secondary">
                      {token.tokenPrefix}… · {token.allowedHosts.join(", ")} ·{" "}
                      {token.vaultScope}/{token.vaultName}
                    </span>
                  }
                  control={
                    <Button
                      type="button"
                      variant="ghost-destructive"
                      size="icon-sm"
                      data-testid="standin-delete"
                      aria-label={t("Delete")}
                      aria-busy={deletingId === token.id}
                      disabled={busy}
                      onClick={() => void deleteToken(token)}
                    >
                      {deletingId === token.id ? (
                        <Spinner data-icon="inline-start" />
                      ) : (
                        <Trash2 />
                      )}
                    </Button>
                  }
                />
              </Fragment>
            ))}
          </div>
        )}
      </SettingsGroup>
    </div>
  );
}
