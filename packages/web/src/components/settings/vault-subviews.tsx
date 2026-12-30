import type { FormEvent } from "react";
import { KeyRound, Plug, Plus, ShieldCheck } from "lucide-react";
import type { ConnectorListResponse, McpServerListResponse } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import {
  SettingRow,
  SettingsGroup,
  SettingsSubpageHeader,
} from "../common/setting-row";
import { AlertBanner } from "../ui/alert-banner";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { EmptyState } from "../ui/empty-state";
import { FieldGroup, FormField } from "../ui/form-field";
import { Input } from "../ui/input";
import { Spinner } from "../ui/spinner";

export interface VaultMaskedKey {
  id: string;
  label: string;
  masked: string | null;
  configured: boolean;
}

export interface VaultStoredCredentialsGroupProps {
  maskedKeys: VaultMaskedKey[];
  connectors: ConnectorListResponse | null;
  mcp: McpServerListResponse | null;
}

/** Compact divided summary of Vault-encrypted provider, OAuth, and MCP secrets. */
export function VaultStoredCredentialsGroup({
  maskedKeys,
  connectors,
  mcp,
}: VaultStoredCredentialsGroupProps) {
  const { t } = useI18n();

  const storedRows = [
    ...maskedKeys.map((item) => (
      <SettingRow
        key={`key-${item.id}`}
        testId="vault-credential-row"
        icon={
          <KeyRound aria-hidden="true" className="size-4 text-text-secondary" />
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
        icon={<Plug aria-hidden="true" className="size-4 text-text-secondary" />}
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
        icon={<Plug aria-hidden="true" className="size-4 text-text-secondary" />}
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
        <EmptyState variant="subtle" description={t("No key stored")} />
      )}
    </SettingsGroup>
  );
}

export interface VaultStandInTokenFormViewProps {
  label: string;
  setLabel: (value: string) => void;
  hosts: string;
  setHosts: (value: string) => void;
  scope: string;
  setScope: (value: string) => void;
  vaultName: string;
  setVaultName: (value: string) => void;
  busy: boolean;
  creating: boolean;
  notice: { kind: "ok" | "error"; text: string } | null;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onBack: () => void;
}

/** Drill-down subview for creating a new Sentinel Stand-in Token. */
export function VaultStandInTokenFormView({
  label,
  setLabel,
  hosts,
  setHosts,
  scope,
  setScope,
  vaultName,
  setVaultName,
  busy,
  creating,
  notice,
  onSubmit,
  onBack,
}: VaultStandInTokenFormViewProps) {
  const { t } = useI18n();

  return (
    <>
      <SettingsSubpageHeader
        title={t("Create Stand-in Token")}
        backLabel={t("Back")}
        backTestId="vault-subpage-back"
        onBack={onBack}
      />
      <SettingsGroup
        footer={t(
          "Give the Sandbox harmless placeholder tokens. Sentinel swaps them for real Vault credentials only at the network boundary.",
        )}
      >
        <form
          data-testid="standin-token-form"
          onSubmit={onSubmit}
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
      </SettingsGroup>
    </>
  );
}
