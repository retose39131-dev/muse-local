import { KeyRound, Lock, Plug, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { useVaultSettings } from "../../hooks/use-settings-panels";
import { useWebsiteCredentials } from "../../hooks/use-website-credentials";
import { useI18n } from "../../lib/i18n";
import { AlertBanner } from "../ui/alert-banner";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { SectionCard } from "../ui/card";
import { FieldGroup, FormField } from "../ui/form-field";
import { Input } from "../ui/input";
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

      <SectionCard>
        <div className="flex items-center gap-2">
          <Lock className="size-4 text-text-secondary" />
          <h3 className="text-[13.5px] font-semibold text-text-primary">
            {t("Stored credentials")}
          </h3>
          <Badge tone="success" size="sm" className="ml-auto">
            <ShieldCheck />
            {t("AES-256-GCM")}
          </Badge>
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
                {connector.configured
                  ? t("OAuth tokens in Vault")
                  : t("Not configured")}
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
        <h3 className="text-[13.5px] font-semibold text-text-primary">
          {t("Stand-in Tokens")}
        </h3>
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
                className="font-mono"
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
          <AlertBanner tone={notice.kind} testId="vault-notice" className="mt-3">
            {notice.text}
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
                  {token.tokenPrefix}… · {token.allowedHosts.join(", ")} ·{" "}
                  {token.vaultScope}/{token.vaultName}
                </span>
              </span>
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
            </div>
          ))}
          {tokens.length === 0 ? (
            <p className="text-[11.5px] text-text-tertiary">
              {t("No Stand-in Tokens yet.")}
            </p>
          ) : null}
        </div>
      </SectionCard>
    </div>
  );
}
