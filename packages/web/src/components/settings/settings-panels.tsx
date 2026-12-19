import { useEffect, useRef, useState } from "react";
import { AlertBanner } from "../ui/alert-banner";
import { Select } from "../ui/select";
import {
  ChevronDown,
  ChevronRight,
  Database,
  Globe,
  KeyRound,
  Lock,
  Plug,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Cookie,
  ListChecks,
} from "lucide-react";
import {
  useBrowserSettings,
  usePermissionsSettings,
  useVaultSettings,
} from "../../hooks/use-settings-panels";
import { useWebsiteCredentials } from "../../hooks/use-website-credentials";
import { useI18n } from "../../lib/i18n";
import { browserIsAvailable } from "../../lib/browser-activity";
import { BrowserAvailabilityNotice } from "../common/browser-availability-notice";
import { RadioCardGroup } from "../ui/radio-card-group";
import { ConfirmBar } from "../ui/confirm-bar";
import type {
  BrowserPermissionEffect,
  BrowserPermissionKey,
  PermissionOverviewGroupId,
  PermissionOverviewItem,
  PermissionOverviewItemKind,
} from "@muse/shared";
import { Button } from "../ui/button";
import { Badge } from "../ui/badge";
import { SecureCredentialStorage } from "./secure-credential-storage";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  SectionCard,
} from "../ui/card";
import { NotificationSettingsPanel } from "../views/notification-settings-panel";
import { RoutinesView } from "../views/routines-view";
import {
  SentinelView,
  type SentinelPolicyPrefill,
} from "../views/sentinel-view";
import type { SettingsTab } from "./settings-modal";
import { EmptyState } from "../ui/empty-state";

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
            <button
              type="button"
              data-testid="settings-open-browser"
              onClick={() => {
                window.dispatchEvent(new CustomEvent("muse-open-browser"));
              }}
              className="inline-flex h-9 shrink-0 items-center rounded-full bg-accent px-4 text-[12px] font-semibold text-white transition hover:bg-accent-hover"
            >
              {t("Open Live Browser")}
            </button>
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
          className="mt-3 grid gap-2 sm:grid-cols-2"
        >
          <input
            data-testid="standin-label-input"
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            placeholder={t("Label")}
            className="h-9 rounded-xl border border-fill-divider bg-fill-primary px-3 text-[12.5px] text-text-primary outline-none"
          />
          <input
            data-testid="standin-hosts-input"
            value={hosts}
            onChange={(event) => setHosts(event.target.value)}
            placeholder={t("Allowed hosts (comma separated)")}
            className="h-9 rounded-xl border border-fill-divider bg-fill-primary px-3 font-mono text-[12px] text-text-primary outline-none"
          />
          <input
            data-testid="standin-scope-input"
            value={scope}
            onChange={(event) => setScope(event.target.value)}
            placeholder={t("Vault scope")}
            className="h-9 rounded-xl border border-fill-divider bg-fill-primary px-3 font-mono text-[12px] text-text-primary outline-none"
          />
          <input
            data-testid="standin-name-input"
            value={vaultName}
            onChange={(event) => setVaultName(event.target.value)}
            placeholder={t("Vault secret name")}
            className="h-9 rounded-xl border border-fill-divider bg-fill-primary px-3 font-mono text-[12px] text-text-primary outline-none"
          />
          <button
            type="submit"
            data-testid="standin-submit"
            disabled={busy}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full bg-accent px-4 text-[12px] font-semibold text-white transition hover:bg-accent-hover sm:col-span-2"
          >
            <Plus className="size-3.5" />
            {t("Create Stand-in Token")}
          </button>
        </form>
        {notice ? (
          <AlertBanner tone={notice.kind} testId="vault-notice">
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
                  {token.tokenPrefix}… · {token.allowedHosts.join(", ")} · {token.vaultScope}/
                  {token.vaultName}
                </span>
              </span>
              <button
                type="button"
                data-testid="standin-delete"
                aria-label={t("Delete")}
                onClick={() => void deleteToken(token)}
                className="inline-flex size-8 items-center justify-center rounded-lg text-text-tertiary hover:bg-[color-mix(in_srgb,var(--text-destructive)_10%,transparent)] hover:text-text-destructive"
              >
                <Trash2 className="size-3.5" />
              </button>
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

function RadioGroupCard({
  title,
  description,
  value,
  onChange,
  testIdPrefix,
}: {
  title: string;
  description: string;
  value: "partial" | "always";
  onChange: (value: "partial" | "always") => void;
  testIdPrefix: string;
}) {
  const { t } = useI18n();
  const options: Array<{ id: "partial" | "always"; title: string; subtitle: string }> = [
    {
      id: "partial",
      title: t("Ask before some actions"),
      subtitle: t("Before actions that may share your data or make an important change"),
    },
    {
      id: "always",
      title: t("Always ask"),
      subtitle: t("Before any action"),
    },
  ];
  return (
    <section>
      <h3 className="mb-2 px-1 text-[12px] font-medium text-text-secondary">{title}</h3>
      <div className="rounded-16 bg-fill-secondary-elevated p-1.5">
        <RadioCardGroup
          ariaLabel={title}
          value={value}
          onValueChange={onChange}
          options={options.map((option) => ({
            value: option.id,
            title: option.title,
            description: option.subtitle,
            testId: `${testIdPrefix}-${option.id}`,
          }))}
        />
      </div>
      <p className="mt-1 px-1 text-[10.5px] text-text-tertiary">{description}</p>
    </section>
  );
}

function overviewGroupLabel(
  t: (text: string) => string,
  id: PermissionOverviewGroupId,
): string {
  switch (id) {
    case "browser_permissions":
      return t("Browser permissions");
    case "permission_presets":
      return t("Permission presets");
    case "connectors":
      return t("Connectors");
    case "tool_policies":
      return t("Tool policies");
    case "websites":
      return t("Websites");
    case "spaces":
      return t("Spaces");
    case "routines":
      return t("Scheduled tasks");
    case "direct_network":
      return t("Direct network");
  }
}

function overviewGroupActionLabel(
  t: (text: string) => string,
  id: PermissionOverviewGroupId,
): string {
  switch (id) {
    case "browser_permissions":
      return t("Go to settings");
    case "permission_presets":
      return t("Adjust presets");
    case "connectors":
      return t("Manage connectors");
    case "tool_policies":
      return t("New policy");
    case "websites":
      return t("New website policy");
    case "spaces":
      return t("Open Library");
    case "routines":
      return t("Manage routines");
    case "direct_network":
      return t("Manage direct network");
  }
}

function overviewEmptyCopy(
  t: (text: string) => string,
  id: PermissionOverviewGroupId,
): { title: string; action: string } {
  switch (id) {
    case "browser_permissions":
      return {
        title: t("No browser permissions"),
        action: t("Go to settings"),
      };
    case "permission_presets":
      return {
        title: t("No permission presets"),
        action: t("Adjust presets"),
      };
    case "connectors":
      return {
        title: t("No connectors configured yet"),
        action: t("Manage connectors"),
      };
    case "tool_policies":
      return {
        title: t("No tool policies yet. Default policies apply."),
        action: t("New policy"),
      };
    case "websites":
      return {
        title: t("No website policies yet"),
        action: t("New website policy"),
      };
    case "spaces":
      return {
        title: t("No space artifacts yet"),
        action: t("Open Library"),
      };
    case "routines":
      return {
        title: t("No scheduled tasks yet"),
        action: t("Manage routines"),
      };
    case "direct_network":
      return {
        title: t("No direct network domains yet"),
        action: t("Add direct network domain"),
      };
  }
}

function overviewItemName(
  t: (text: string) => string,
  item: PermissionOverviewItem,
): string {
  if (item.kind === "browser" || item.kind === "preset") {
    switch (item.name) {
      case "Visit websites":
        return t("Visit websites");
      case "Submit forms":
        return t("Submit forms");
      case "Download files":
        return t("Download files");
      case "Upload files":
        return t("Upload files");
      case "Fill credentials":
        return t("Fill credentials");
      case "Connector presets":
        return t("Connector presets");
      case "Network access presets":
        return t("Network access presets");
    }
  }
  return item.name;
}

function overviewItemDetail(
  t: (text: string) => string,
  item: PermissionOverviewItem,
): string | null {
  if (!item.detail) return null;
  switch (item.detail) {
    case "Open pages and read their content inside the Sandbox browser.":
      return t("Open pages and read their content inside the Sandbox browser.");
    case "Submit forms, place orders or send messages on a page.":
      return t("Submit forms, place orders or send messages on a page.");
    case "Download remote files into the Sandbox workspace.":
      return t("Download remote files into the Sandbox workspace.");
    case "Upload workspace files to a website.":
      return t("Upload workspace files to a website.");
    case "Fill passwords or payment details. Takeover is always recommended.":
      return t(
        "Fill passwords or payment details. Takeover is always recommended.",
      );
    case "Ask before some actions":
      return t("Ask before some actions");
    case "Always ask":
      return t("Always ask");
    case "Custom override":
      return t("Custom override");
    case "Default permission":
      return t("Default permission");
    case "Preset: Always ask":
      return t("Preset: Always ask");
    default:
      return item.detail;
  }
}

function overviewItemActionLabel(
  t: (text: string) => string,
  kind: PermissionOverviewItemKind | undefined,
): string | null {
  switch (kind) {
    case "browser":
      return t("Go to settings");
    case "preset":
      return t("Adjust presets");
    case "connector":
    case "mcp":
      return t("Manage");
    case "tool_policy":
    case "website_policy":
      return t("Edit");
    case "space":
      return t("Open");
    case "routine":
    case "direct_network":
      return t("Manage");
    default:
      return null;
  }
}

function overviewEffectTone(
  effect: BrowserPermissionEffect,
): "success" | "warning" | "danger" {
  switch (effect) {
    case "allow":
      return "success";
    case "ask":
      return "warning";
    case "deny":
      return "danger";
  }
}

export function PermissionsSettingsPanel({
  onOpenTab = () => undefined,
  onOpenLibrary = () => undefined,
}: {
  onOpenTab?: (tab: SettingsTab) => void;
  onOpenLibrary?: () => void;
} = {}) {
  const { t } = useI18n();
  const {
    connectorDefault,
    networkDefault,
    groups,
    loading,
    advancedOpen,
    setAdvancedOpen,
    domains,
    domainDraft,
    setDomainDraft,
    busy,
    notice,
    setConnector,
    setNetwork,
    resetDefaults,
    addDomain,
    deleteDomain,
  } = usePermissionsSettings();
  const [confirmReset, setConfirmReset] = useState(false);
  const [policyPrefill, setPolicyPrefill] =
    useState<SentinelPolicyPrefill | null>(null);
  const prefillNonceRef = useRef(0);
  const presetSectionRef = useRef<HTMLDivElement | null>(null);
  const advancedSectionRef = useRef<HTMLElement | null>(null);
  const [advancedScrollSignal, setAdvancedScrollSignal] = useState(0);

  useEffect(() => {
    if (advancedScrollSignal === 0) return;
    advancedSectionRef.current?.scrollIntoView?.({
      behavior: "smooth",
      block: "start",
    });
    advancedSectionRef.current
      ?.querySelector<HTMLInputElement>(
        '[data-testid="passthrough-domain-input"]',
      )
      ?.focus();
  }, [advancedScrollSignal]);

  const scrollToPresets = () => {
    presetSectionRef.current?.scrollIntoView?.({
      behavior: "smooth",
      block: "start",
    });
    presetSectionRef.current
      ?.querySelector<HTMLButtonElement>(
        '[data-testid="connector-default-partial"]',
      )
      ?.focus();
  };

  const openAdvancedNetwork = () => {
    setAdvancedOpen(true);
    setAdvancedScrollSignal((value) => value + 1);
  };

  const triggerPolicyPrefill = (
    mode: "edit" | "new",
    policyId?: string,
  ) => {
    prefillNonceRef.current += 1;
    setPolicyPrefill({
      nonce: prefillNonceRef.current,
      mode,
      ...(policyId ? { policyId } : {}),
    });
  };

  const runGroupAction = (id: PermissionOverviewGroupId) => {
    switch (id) {
      case "browser_permissions":
        onOpenTab("browser");
        return;
      case "permission_presets":
        scrollToPresets();
        return;
      case "connectors":
        onOpenTab("connectors");
        return;
      case "tool_policies":
      case "websites":
        triggerPolicyPrefill("new");
        return;
      case "spaces":
        onOpenLibrary();
        return;
      case "routines":
        onOpenTab("notifications");
        return;
      case "direct_network":
        openAdvancedNetwork();
        return;
    }
  };

  const runItemAction = (item: PermissionOverviewItem) => {
    switch (item.kind) {
      case "browser":
        onOpenTab("browser");
        return;
      case "preset":
        scrollToPresets();
        return;
      case "connector":
      case "mcp":
        onOpenTab("connectors");
        return;
      case "tool_policy":
      case "website_policy":
        triggerPolicyPrefill("edit", item.referenceId ?? item.id);
        return;
      case "space":
        onOpenLibrary();
        return;
      case "routine":
        onOpenTab("notifications");
        return;
      case "direct_network":
        openAdvancedNetwork();
        return;
      default:
        return;
    }
  };

  return (
    <div data-testid="settings-permissions-panel" className="flex flex-col gap-6">
      <div className="flex items-center gap-2">
        <ShieldCheck className="size-4 text-accent" />
        <h3 className="text-[15px] font-semibold text-text-primary">{t("Permissions")}</h3>
        <button
          type="button"
          data-testid="permissions-reset"
          disabled={busy}
          onClick={() => setConfirmReset(true)}
          className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-full bg-fill-secondary px-3 text-[11.5px] font-medium text-text-secondary transition hover:bg-fill-divider disabled:opacity-50"
        >
          <RotateCcw className="size-3.5" />
          {t("Restore defaults")}
        </button>
      </div>

      <div
        ref={presetSectionRef}
        data-testid="permission-preset-settings"
        className="flex flex-col gap-6"
      >
        <RadioGroupCard
          title={t("Connector presets")}
          description={t(
            "Write actions default to Ask; reads default to Allow unless a Sentinel rule overrides them.",
          )}
          value={connectorDefault}
          onChange={(value) => void setConnector(value)}
          testIdPrefix="connector-default"
        />
        <RadioGroupCard
          title={t("Network access presets")}
          description={t("Your data may be shared or the site is unfamiliar.")}
          value={networkDefault}
          onChange={(value) => void setNetwork(value)}
          testIdPrefix="network-default"
        />
      </div>

      {notice ? (
        <AlertBanner tone={notice.kind} testId="permissions-notice">
          {t(notice.text)}
        </AlertBanner>
      ) : null}

      {confirmReset ? (
        <ConfirmBar
          testId="permissions-reset-confirm"
          message={t(
            "Restore default permissions? Custom Sentinel policies, connector overrides, browser permissions and presets will be reset.",
          )}
          confirmLabel={t("Restore")}
          cancelLabel={t("Cancel")}
          onConfirm={() => {
            void resetDefaults();
            setConfirmReset(false);
          }}
          onCancel={() => setConfirmReset(false)}
        />
      ) : null}

      <SectionCard
        data-testid="permissions-overview"
        title={t("管理权限")}
        description={t(
          "Effective permissions grouped by browser permissions, presets, connectors, tool policies, websites, spaces, scheduled tasks and direct network. Jump to a settings tab or edit a policy directly.",
        )}
        icon={<ListChecks className="size-4" />}
      >
        {loading ? (
          <p className="px-2.5 pb-2 text-footnote text-text-secondary">{t("Loading…")}</p>
        ) : (
          <div className="flex flex-col gap-2 p-1">
            {groups.map((group) => {
              const emptyCopy = overviewEmptyCopy(t, group.id);
              return (
                <section
                  key={group.id}
                  data-testid={`permissions-group-${group.id}`}
                  className="rounded-12 bg-fill-primary p-3"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-body-emphasized text-text-primary">
                      {overviewGroupLabel(t, group.id)}
                    </h4>
                    <Badge tone="neutral">{group.count}</Badge>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      data-testid={`permissions-group-action-${group.id}`}
                      onClick={() => runGroupAction(group.id)}
                      className="ml-auto h-7 rounded-lg px-2.5 text-[11.5px]"
                    >
                      {overviewGroupActionLabel(t, group.id)}
                    </Button>
                  </div>
                  {group.items.length === 0 ? (
                    <EmptyState
                      testId={`permissions-empty-${group.id}`}
                      title={emptyCopy.title}
                      className="py-4"
                      action={
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          data-testid={`permissions-empty-action-${group.id}`}
                          onClick={() => runGroupAction(group.id)}
                          className="h-7 rounded-lg px-2.5 text-[11.5px]"
                        >
                          {emptyCopy.action}
                        </Button>
                      }
                    />
                  ) : (
                    <ul className="mt-2 flex flex-col gap-1.5">
                      {group.items.map((item) => {
                        const editablePolicy =
                          item.editable === true &&
                          (item.kind === "tool_policy" ||
                            item.kind === "website_policy");
                        const actionLabel = editablePolicy
                          ? t("Edit")
                          : overviewItemActionLabel(t, item.kind);
                        const detail = overviewItemDetail(t, item);
                        return (
                          <li
                            key={item.id}
                            data-testid={`permissions-item-${group.id}`}
                            className="flex flex-wrap items-center gap-2 rounded-lg bg-fill-secondary px-2.5 py-2 text-footnote text-text-secondary sm:flex-nowrap"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-[12.5px] font-medium text-text-primary">
                                {overviewItemName(t, item)}
                              </p>
                              {detail ? (
                                <p className="mt-0.5 truncate text-[11px] text-text-secondary">
                                  {detail}
                                </p>
                              ) : null}
                            </div>
                            {item.presetValue ? (
                              <Badge
                                tone={
                                  item.presetValue === "always"
                                    ? "warning"
                                    : "neutral"
                                }
                              >
                                {t(
                                  item.presetValue === "always"
                                    ? "Always ask"
                                    : "Ask before some actions",
                                )}
                              </Badge>
                            ) : null}
                            {item.effect ? (
                              <Badge tone={overviewEffectTone(item.effect)}>
                                {t(
                                  item.effect === "allow"
                                    ? "Allow"
                                    : item.effect === "ask"
                                      ? "Ask"
                                      : "Deny",
                                )}
                              </Badge>
                            ) : null}
                            {actionLabel ? (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                data-testid={
                                  editablePolicy
                                    ? `permissions-edit-${item.id}`
                                    : `permissions-open-${item.id}`
                                }
                                onClick={() => runItemAction(item)}
                                className="h-7 rounded-lg px-2.5 text-[11px]"
                              >
                                {actionLabel}
                              </Button>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </SectionCard>

      <section
        ref={advancedSectionRef}
        className="overflow-hidden rounded-2xl bg-fill-secondary"
      >
        <button
          type="button"
          data-testid="advanced-network-toggle"
          aria-expanded={advancedOpen}
          onClick={() => setAdvancedOpen((value) => !value)}
          className="flex w-full items-center gap-2 px-4 py-3 text-left"
        >
          <Database className="size-4 text-text-secondary" />
          <span className="text-[13.5px] font-semibold text-text-primary">
            {t("Advanced network settings")}
          </span>
          <span className="ml-auto text-[11px] text-text-tertiary">
            {t("Sentinel passthrough")}
          </span>
          {advancedOpen ? (
            <ChevronDown className="size-4 text-text-tertiary" />
          ) : (
            <ChevronRight className="size-4 text-text-tertiary" />
          )}
        </button>
        {advancedOpen ? (
          <div
            data-testid="advanced-network-panel"
            className="flex flex-col gap-3 border-t border-fill-divider px-4 py-3"
          >
            <p className="text-[11.5px] leading-5 text-text-secondary">
              {t(
                "Domains listed here bypass Sentinel inspection when the Sandbox connects directly.",
              )}
            </p>
            <div>
              <p className="text-[12px] font-medium text-text-primary">
                {t("Passthrough exceptions")}
              </p>
              <div className="mt-2 flex gap-2">
                <input
                  data-testid="passthrough-domain-input"
                  value={domainDraft}
                  onChange={(event) => setDomainDraft(event.target.value)}
                  placeholder="example.com"
                  className="h-8 min-w-0 flex-1 rounded-lg border border-fill-divider bg-fill-primary px-2.5 font-mono text-[11.5px] text-text-primary outline-none"
                />
                <button
                  type="button"
                  data-testid="passthrough-domain-add"
                  disabled={busy || !domainDraft.trim()}
                  onClick={() => void addDomain()}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-accent px-3 text-[11.5px] font-semibold text-white disabled:opacity-50"
                >
                  <Plus className="size-3.5" />
                  {t("Add")}
                </button>
              </div>
              <div className="mt-2 flex flex-col gap-1">
                {domains.map((domain) => (
                  <div
                    key={domain.id}
                    data-testid="passthrough-domain-row"
                    className="flex items-center gap-2 rounded-lg bg-fill-primary px-2.5 py-1.5 text-[11.5px]"
                  >
                    <span className="min-w-0 flex-1 truncate font-mono">{domain.domain}</span>
                    <button
                      type="button"
                      data-testid="passthrough-domain-delete"
                      aria-label={t("Delete")}
                      onClick={() => void deleteDomain(domain.id)}
                      className="text-text-tertiary hover:text-text-destructive"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                ))}
                {domains.length === 0 ? (
                  <p className="text-[11px] text-text-tertiary">
                    {t("No passthrough exceptions.")}
                  </p>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
      </section>

      <div data-testid="sentinel-view">
        <SentinelView prefill={policyPrefill} />
      </div>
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
