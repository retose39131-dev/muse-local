import { Fragment, useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { WebsiteCredentialDto } from "@muse/shared";
import { useVaultSettings } from "../../hooks/use-settings-panels";
import { useWebsiteCredentials } from "../../hooks/use-website-credentials";
import { useI18n } from "../../lib/i18n";
import {
  SettingRow,
  SettingsGroup,
  SettingsSubpageHeader,
} from "../common/setting-row";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import { Separator } from "../ui/separator";
import { Spinner } from "../ui/spinner";
import { SecureCredentialStorage } from "./secure-credential-storage";
import {
  VaultStandInTokenFormView,
  VaultStoredCredentialsGroup,
} from "./vault-subviews";

type VaultSubpage = "website-form" | "standin-form";

/** Settings panel for encrypted Vault credentials and Sentinel Stand-in Tokens. */
export function VaultSettingsPanel() {
  const { t } = useI18n();
  const [subpage, setSubpage] = useState<VaultSubpage | null>(null);
  const [tokenCountOnOpen, setTokenCountOnOpen] = useState(0);
  const [standInSubmitted, setStandInSubmitted] = useState(false);
  const [websitePendingClose, setWebsitePendingClose] = useState(false);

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

  if (
    subpage === "standin-form" &&
    standInSubmitted &&
    tokens.length > tokenCountOnOpen
  ) {
    setStandInSubmitted(false);
    setSubpage(null);
  }

  if (
    subpage === "website-form" &&
    websitePendingClose &&
    !websiteCredentials.busy &&
    !websiteCredentials.editingId &&
    !websiteCredentials.form.url &&
    !websiteCredentials.form.name &&
    !websiteCredentials.form.username &&
    websiteCredentials.notice?.kind === "ok"
  ) {
    setWebsitePendingClose(false);
    setSubpage(null);
  }

  const openAddWebsite = () => {
    setWebsitePendingClose(false);
    if (websiteCredentials.editingId) websiteCredentials.cancelEdit();
    setSubpage("website-form");
  };

  const openEditWebsite = (credential: WebsiteCredentialDto) => {
    setWebsitePendingClose(false);
    websiteCredentials.startEdit(credential);
    setSubpage("website-form");
  };

  const closeWebsiteForm = () => {
    setWebsitePendingClose(false);
    websiteCredentials.cancelEdit();
    setSubpage(null);
  };

  const handleWebsiteSubmit = (event: FormEvent<HTMLFormElement>) => {
    const { url, name, username } = websiteCredentials.form;
    setWebsitePendingClose(
      url.trim().length > 0 && name.trim().length > 0 && username.trim().length > 0,
    );
    void websiteCredentials.submit(event);
  };

  const openStandInForm = () => {
    setStandInSubmitted(false);
    setTokenCountOnOpen(tokens.length);
    setSubpage("standin-form");
  };

  const handleStandInSubmit = (event: FormEvent<HTMLFormElement>) => {
    setTokenCountOnOpen(tokens.length);
    setStandInSubmitted(true);
    void createToken(event);
  };

  const credentialStorageProps = {
    credentials: websiteCredentials.credentials,
    loading: websiteCredentials.loading,
    form: websiteCredentials.form,
    editingId: websiteCredentials.editingId,
    showFormPassword: websiteCredentials.showFormPassword,
    busy: websiteCredentials.busy,
    revealingId: websiteCredentials.revealingId,
    copyingId: websiteCredentials.copyingId,
    revealed: websiteCredentials.revealed,
    notice: websiteCredentials.notice,
    onFieldChange: websiteCredentials.setField,
    onToggleShowFormPassword: websiteCredentials.toggleShowFormPassword,
    onSubmit: handleWebsiteSubmit,
    onCancelEdit: closeWebsiteForm,
    onEdit: openEditWebsite,
    onDelete: websiteCredentials.remove,
    onToggleReveal: websiteCredentials.toggleReveal,
    onCopyPassword: websiteCredentials.copyPassword,
  };

  if (subpage === "website-form") {
    return (
      <div data-testid="vault-panel" className="flex flex-col gap-5">
        <SettingsSubpageHeader
          title={t(
            websiteCredentials.editingId
              ? "Edit website credential"
              : "Add website credential",
          )}
          backLabel={t("Back")}
          backTestId="vault-subpage-back"
          onBack={closeWebsiteForm}
        />
        <SecureCredentialStorage view="form" {...credentialStorageProps} />
      </div>
    );
  }

  if (subpage === "standin-form") {
    return (
      <div data-testid="vault-panel" className="flex flex-col gap-5">
        <VaultStandInTokenFormView
          label={label}
          setLabel={setLabel}
          hosts={hosts}
          setHosts={setHosts}
          scope={scope}
          setScope={setScope}
          vaultName={vaultName}
          setVaultName={setVaultName}
          busy={busy}
          creating={creating}
          notice={notice}
          onSubmit={handleStandInSubmit}
          onBack={() => {
            setStandInSubmitted(false);
            setSubpage(null);
          }}
        />
      </div>
    );
  }

  return (
    <div data-testid="vault-panel" className="flex flex-col gap-6">
      <SecureCredentialStorage
        view="list"
        onOpenForm={openAddWebsite}
        {...credentialStorageProps}
      />

      <VaultStoredCredentialsGroup
        maskedKeys={maskedKeys}
        connectors={connectors}
        mcp={mcp}
      />

      <SettingsGroup
        label={t("Stand-in Tokens")}
        action={
          <Button
            type="button"
            variant="link"
            size="sm"
            data-testid="standin-open-add"
            disabled={busy}
            onClick={openStandInForm}
            className="h-auto py-0"
          >
            <Plus data-icon="inline-start" aria-hidden="true" />
            {t("Add")}
          </Button>
        }
        footer={t(
          "Give the Sandbox harmless placeholder tokens. Sentinel swaps them for real Vault credentials only at the network boundary.",
        )}
      >
        {notice ? (
          <div className="px-2.5 pt-2.5">
            <AlertBanner tone={notice.kind} testId="vault-notice">
              {notice.text}
            </AlertBanner>
          </div>
        ) : null}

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
