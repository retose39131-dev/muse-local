import { useState } from "react";
import { AlertBanner } from "../ui/alert-banner";
import { Select } from "../ui/select";
import {
  Check,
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
} from "lucide-react";
import {
  useBrowserSettings,
  useConnectorsSettings,
  usePermissionsSettings,
  useVaultSettings,
} from "../../hooks/use-settings-panels";
import { useI18n } from "../../lib/i18n";
import { RadioCardGroup } from "../ui/radio-card-group";
import { SegmentedControl } from "../ui/segmented-control";
import { ConfirmBar } from "../ui/confirm-bar";
import { Switch } from "../ui/switch";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle, SectionCard } from "../ui/card";
import { cn } from "../../lib/utils";
import { ConnectorsView } from "../views/connectors-view";
import { MemoryView } from "../views/memory-view";
import { MemorySettingsPanel } from "../views/memory-settings-panel";
import { NotificationSettingsPanel } from "../views/notification-settings-panel";
import { RoutinesView } from "../views/routines-view";
import { SandboxResetPanel } from "../views/sandbox-reset-panel";
import { SentinelView } from "../views/sentinel-view";

export function BrowserSettingsPanel() {
  const { t } = useI18n();
  const { values, setPermission } = useBrowserSettings();
  const items: Array<{ id: string; label: string; description: string }> = [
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
      <Card className="rounded-2xl border-0 bg-[var(--fill-secondary)] shadow-none dark:bg-white/[0.06]">
        <CardHeader className="flex-row items-center gap-3 p-4">
          <span className="inline-flex size-10 items-center justify-center rounded-xl bg-white text-[var(--text-primary)] shadow-sm dark:bg-white/10 dark:text-zinc-100">
            <Globe className="size-[18px]" />
          </span>
          <div className="min-w-0 flex-1">
            <CardTitle className="text-[14px]">
              {t("Live Browser")}
            </CardTitle>
            <CardDescription>
              {t("Watch the Sandbox browser in real time or Takeover when you need to type sensitive details.")}
            </CardDescription>
          </div>
          <CardFooter className="p-0">
            <button
              type="button"
              data-testid="settings-open-browser"
              onClick={() => {
                window.dispatchEvent(new CustomEvent("muse-open-browser"));
              }}
              className="inline-flex h-9 shrink-0 items-center rounded-full bg-[var(--accent)] px-4 text-[12px] font-semibold text-white transition hover:bg-[var(--accent-hover)]"
            >
              {t("Open Live Browser")}
            </button>
          </CardFooter>
        </CardHeader>
      </Card>

      <Card className="rounded-2xl border-0 bg-[var(--fill-secondary)] shadow-none dark:bg-white/[0.06]">
        <CardHeader className="p-4 pb-0">
          <CardTitle className="text-[13.5px]">
            {t("Browser permission matrix")}
          </CardTitle>
          <CardDescription>
            {t("Choose how browser actions are governed by Sentinel before Muse runs them.")}
          </CardDescription>
        </CardHeader>
        <CardContent className="p-4 pt-3">
        <div className="divide-y divide-[var(--fill-divider)] dark:divide-white/10">
          {items.map((item) => {
            const value = values[item.id] ?? (item.id === "visit" || item.id === "download" ? "allow" : "ask");
            return (
              <div key={item.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium text-[var(--text-primary)] dark:text-zinc-100">
                    {t(item.label)}
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-[var(--text-secondary)] dark:text-zinc-400">
                    {t(item.description)}
                  </p>
                </div>
                <Select
                  data-testid={`browser-permission-${item.id}`}
                  aria-label={t(item.label)}
                  value={value}
                  onChange={(event) => setPermission(item.id, event.target.value)}
                  className="h-8 rounded-lg border border-transparent bg-white px-2.5 text-[12px] text-[var(--text-primary)] shadow-sm outline-none dark:bg-zinc-900 dark:text-zinc-100"
                >
                  <option value="allow">{t("Allow")}</option>
                  <option value="ask">{t("Ask")}</option>
                  <option value="deny">{t("Deny")}</option>
                </Select>
              </div>
            );
          })}
        </div>
        </CardContent>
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

  return (
    <div data-testid="vault-panel" className="flex flex-col gap-5">
      <SectionCard>
        <div className="flex items-center gap-2">
          <Lock className="size-4 text-[var(--text-secondary)]" />
          <h3 className="text-[13.5px] font-semibold text-[var(--text-primary)] dark:text-zinc-100">
            {t("Stored credentials")}
          </h3>
          <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-medium text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
            <ShieldCheck className="size-3" />
            {t("AES-256-GCM")}
          </span>
        </div>
        <p className="mt-1 text-[12px] leading-5 text-[var(--text-secondary)] dark:text-zinc-400">
          {t("Secrets are encrypted in the Vault outside the Sandbox. Only masked identifiers are shown here.")}
        </p>
        <div className="mt-3 flex flex-col gap-2">
          {maskedKeys.map((item) => (
            <div
              key={item.id}
              data-testid="vault-credential-row"
              className="flex items-center gap-3 rounded-xl bg-white px-3 py-2.5 shadow-sm dark:bg-white/[0.05]"
            >
              <KeyRound className="size-3.5 text-[var(--text-tertiary)]" />
              <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-[var(--text-primary)] dark:text-zinc-100">
                {item.label}
              </span>
              <span className="font-mono text-[11.5px] text-[var(--text-secondary)] dark:text-zinc-400">
                {item.configured ? item.masked : t("No key stored")}
              </span>
            </div>
          ))}
          {connectors?.connectors.map((connector) => (
            <div
              key={connector.id}
              className="flex items-center gap-3 rounded-xl bg-white px-3 py-2.5 shadow-sm dark:bg-white/[0.05]"
            >
              <Plug className="size-3.5 text-[var(--text-tertiary)]" />
              <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-[var(--text-primary)] dark:text-zinc-100">
                Google Workspace
              </span>
              <span className="text-[11.5px] text-[var(--text-secondary)] dark:text-zinc-400">
                {connector.configured ? t("OAuth tokens in Vault") : t("Not configured")}
              </span>
            </div>
          ))}
          {mcp?.servers.map((server) => (
            <div
              key={server.id}
              className="flex items-center gap-3 rounded-xl bg-white px-3 py-2.5 shadow-sm dark:bg-white/[0.05]"
            >
              <Plug className="size-3.5 text-[var(--text-tertiary)]" />
              <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-[var(--text-primary)] dark:text-zinc-100">
                MCP · {server.name}
              </span>
              <span className="text-[11.5px] text-[var(--text-secondary)] dark:text-zinc-400">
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
        <h3 className="text-[13.5px] font-semibold text-[var(--text-primary)] dark:text-zinc-100">
          {t("Stand-in Tokens")}
        </h3>
        <p className="mt-1 text-[12px] leading-5 text-[var(--text-secondary)] dark:text-zinc-400">
          {t("Give the Sandbox harmless placeholder tokens. Sentinel swaps them for real Vault credentials only at the network boundary.")}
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
            className="h-9 rounded-xl border border-transparent bg-white px-3 text-[12.5px] text-[var(--text-primary)] outline-none ring-1 ring-black/[0.04] dark:bg-zinc-900 dark:text-zinc-100"
          />
          <input
            data-testid="standin-hosts-input"
            value={hosts}
            onChange={(event) => setHosts(event.target.value)}
            placeholder={t("Allowed hosts (comma separated)")}
            className="h-9 rounded-xl border border-transparent bg-white px-3 font-mono text-[12px] text-[var(--text-primary)] outline-none ring-1 ring-black/[0.04] dark:bg-zinc-900 dark:text-zinc-100"
          />
          <input
            data-testid="standin-scope-input"
            value={scope}
            onChange={(event) => setScope(event.target.value)}
            placeholder={t("Vault scope")}
            className="h-9 rounded-xl border border-transparent bg-white px-3 font-mono text-[12px] text-[var(--text-primary)] outline-none ring-1 ring-black/[0.04] dark:bg-zinc-900 dark:text-zinc-100"
          />
          <input
            data-testid="standin-name-input"
            value={vaultName}
            onChange={(event) => setVaultName(event.target.value)}
            placeholder={t("Vault secret name")}
            className="h-9 rounded-xl border border-transparent bg-white px-3 font-mono text-[12px] text-[var(--text-primary)] outline-none ring-1 ring-black/[0.04] dark:bg-zinc-900 dark:text-zinc-100"
          />
          <button
            type="submit"
            data-testid="standin-submit"
            disabled={busy}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-[12px] font-semibold text-white transition hover:bg-[var(--accent-hover)] sm:col-span-2"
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
              className="flex items-center gap-3 rounded-xl bg-white px-3 py-2.5 shadow-sm dark:bg-white/[0.05]"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12.5px] font-medium text-[var(--text-primary)] dark:text-zinc-100">
                  {token.label}
                </span>
                <span className="mt-0.5 block truncate font-mono text-[10.5px] text-[var(--text-secondary)] dark:text-zinc-400">
                  {token.tokenPrefix}… · {token.allowedHosts.join(", ")} · {token.vaultScope}/{token.vaultName}
                </span>
              </span>
              <button
                type="button"
                data-testid="standin-delete"
                aria-label={t("Delete")}
                onClick={() => void deleteToken(token)}
                className="inline-flex size-8 items-center justify-center rounded-lg text-[var(--text-tertiary)] hover:bg-red-50 hover:text-red-600"
              >
                <Trash2 className="size-3.5" />
              </button>
            </div>
          ))}
          {tokens.length === 0 ? (
            <p className="text-[11.5px] text-[var(--text-tertiary)]">{t("No Stand-in Tokens yet.")}</p>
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
      <h3 className="mb-2 px-1 text-[12px] font-medium text-[var(--text-secondary)] dark:text-zinc-400">
        {title}
      </h3>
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
      <p className="mt-1 px-1 text-[10.5px] text-[var(--text-tertiary)]">{description}</p>
    </section>
  );
}

export function PermissionsSettingsPanel() {
  const { t } = useI18n();
  const {
    connectorDefault,
    networkDefault,
    advancedOpen,
    setAdvancedOpen,
    proxyEnabled,
    setProxyEnabled,
    caEnabled,
    setCaEnabled,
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

  return (
    <div data-testid="settings-permissions-panel" className="flex flex-col gap-6">
      <div className="flex items-center gap-2">
        <ShieldCheck className="size-4 text-[var(--accent)]" />
        <h3 className="text-[15px] font-semibold text-[var(--text-primary)] dark:text-zinc-100">
          {t("Permissions")}
        </h3>
        <button
          type="button"
          data-testid="permissions-reset"
          onClick={() => setConfirmReset(true)}
          className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--fill-secondary)] px-3 text-[11.5px] font-medium text-[var(--text-secondary)] transition hover:bg-[var(--fill-divider)] dark:bg-white/[0.07] dark:text-zinc-300"
        >
          <RotateCcw className="size-3.5" />
          {t("Restore defaults")}
        </button>
      </div>

      <RadioGroupCard
        title={t("Connector presets")}
        description={t("Write actions default to Ask; reads default to Allow unless a Sentinel rule overrides them.")}
        value={connectorDefault}
        onChange={setConnector}
        testIdPrefix="connector-default"
      />
      <RadioGroupCard
        title={t("Network access presets")}
        description={t("Your data may be shared or the site is unfamiliar.")}
        value={networkDefault}
        onChange={setNetwork}
        testIdPrefix="network-default"
      />

      {notice ? (
        <AlertBanner tone={notice.kind} testId="permissions-notice">
          {notice.text}
        </AlertBanner>
      ) : null}

      {confirmReset ? (
        <ConfirmBar
          testId="permissions-reset-confirm"
          message={t("Restore default permission presets?")}
          confirmLabel={t("Restore")}
          cancelLabel={t("Cancel")}
          onConfirm={() => {
            resetDefaults();
            setConfirmReset(false);
          }}
          onCancel={() => setConfirmReset(false)}
        />
      ) : null}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {([
          ["Connectors", "connectors"],
          ["Allowed sites", "sites"],
          ["Scheduled tasks", "routines"],
          ["Audit log", "audit"],
        ] as Array<[string, string]>).map(([label, id]) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              document
                .querySelector('[data-testid="sentinel-view"]')
                ?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-[var(--fill-secondary)] text-[12px] font-medium text-[var(--text-secondary)] transition hover:bg-[var(--fill-divider)] dark:bg-white/[0.06] dark:text-zinc-300"
          >
            {t(label)}
            <ChevronRight className="size-3.5" />
          </button>
        ))}
      </div>

      <section className="overflow-hidden rounded-2xl bg-[var(--fill-secondary)] dark:bg-white/[0.06]">
        <button
          type="button"
          data-testid="advanced-network-toggle"
          aria-expanded={advancedOpen}
          onClick={() => setAdvancedOpen((value) => !value)}
          className="flex w-full items-center gap-2 px-4 py-3 text-left"
        >
          <Database className="size-4 text-[var(--text-secondary)]" />
          <span className="text-[13.5px] font-semibold text-[var(--text-primary)] dark:text-zinc-100">
            {t("Advanced network settings")}
          </span>
          <span className="ml-auto text-[11px] text-[var(--text-tertiary)]">
            {t("Sentinel proxy & CA")}
          </span>
          {advancedOpen ? (
            <ChevronDown className="size-4 text-[var(--text-tertiary)]" />
          ) : (
            <ChevronRight className="size-4 text-[var(--text-tertiary)]" />
          )}
        </button>
        {advancedOpen ? (
          <div
            data-testid="advanced-network-panel"
            className="flex flex-col gap-3 border-t border-[var(--fill-divider)] px-4 py-3 dark:border-white/10"
          >
            <div className="flex items-center gap-3 text-[12.5px] text-[var(--text-primary)] dark:text-zinc-300">
              <Switch
                testId="sentinel-proxy-toggle"
                ariaLabel={t("Route Sandbox outbound traffic through the Sentinel transparent proxy")}
                checked={proxyEnabled}
                onCheckedChange={setProxyEnabled}
              />
              <span>
                {t("Route Sandbox outbound traffic through the Sentinel transparent proxy")}
              </span>
            </div>
            <div className="flex items-center gap-3 text-[12.5px] text-[var(--text-primary)] dark:text-zinc-300">
              <Switch
                testId="sentinel-ca-toggle"
                ariaLabel={t("Inspect HTTPS with the internal Sentinel Certificate Authority")}
                checked={caEnabled}
                onCheckedChange={setCaEnabled}
              />
              <span>
                {t("Inspect HTTPS with the internal Sentinel Certificate Authority")}
              </span>
            </div>
            <div>
              <p className="text-[12px] font-medium text-[var(--text-primary)] dark:text-zinc-300">
                {t("Passthrough exceptions")}
              </p>
              <div className="mt-2 flex gap-2">
                <input
                  data-testid="passthrough-domain-input"
                  value={domainDraft}
                  onChange={(event) => setDomainDraft(event.target.value)}
                  placeholder="example.com"
                  className="h-8 min-w-0 flex-1 rounded-lg border border-transparent bg-white px-2.5 font-mono text-[11.5px] text-[var(--text-primary)] outline-none ring-1 ring-black/[0.04] dark:bg-zinc-900 dark:text-zinc-100"
                />
                <button
                  type="button"
                  data-testid="passthrough-domain-add"
                  disabled={busy || !domainDraft.trim()}
                  onClick={() => void addDomain()}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--accent)] px-3 text-[11.5px] font-semibold text-white disabled:opacity-50"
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
                    className="flex items-center gap-2 rounded-lg bg-white px-2.5 py-1.5 text-[11.5px] dark:bg-white/[0.05]"
                  >
                    <span className="min-w-0 flex-1 truncate font-mono">{domain.domain}</span>
                    <button
                      type="button"
                      data-testid="passthrough-domain-delete"
                      aria-label={t("Delete")}
                      onClick={() => void deleteDomain(domain.id)}
                      className="text-[var(--text-tertiary)] hover:text-red-600"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                ))}
                {domains.length === 0 ? (
                  <p className="text-[11px] text-[var(--text-tertiary)]">{t("No passthrough exceptions.")}</p>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
      </section>

      <div data-testid="sentinel-view">
        <SentinelView />
      </div>
    </div>
  );
}

export function NotificationsRoutinesPanel() {
  const { t } = useI18n();
  return (
    <div data-testid="settings-notifications-panel" className="flex flex-col gap-6">
      <section>
        <h3 className="mb-3 text-[13px] font-semibold uppercase tracking-[0.12em] text-[var(--text-secondary)]">
          {t("Notifications")}
        </h3>
        <NotificationSettingsPanel />
      </section>
      <section>
        <h3 className="mb-3 text-[13px] font-semibold uppercase tracking-[0.12em] text-[var(--text-secondary)]">
          {t("Scheduled Routines")}
        </h3>
        <RoutinesView />
      </section>
    </div>
  );
}

export function DataControlsPanel() {
  const { t } = useI18n();
  return (
    <div data-testid="settings-data-panel" className="flex flex-col gap-8">
      <section>
        <h3 className="mb-3 text-[13px] font-semibold uppercase tracking-[0.12em] text-[var(--text-secondary)]">
          {t("Memory & data export")}
        </h3>
        <div className="rounded-2xl bg-[var(--fill-secondary)] p-1 dark:bg-white/[0.04]">
          <MemoryView />
        </div>
      </section>
      <MemorySettingsPanel />
      <SandboxResetPanel />
    </div>
  );
}

export function ConnectorsSettingsPanel() {
  const { t } = useI18n();
  const { search, setSearch, tab, setTab, connectors, mcp } =
    useConnectorsSettings();
  const googleConnected = connectors?.connectors[0]?.status === "connected";
  const mcpConnected = (mcp?.servers.length ?? 0) > 0;
  const needle = search.trim().toLowerCase();
  const featured = [
    {
      id: "gmail",
      name: "Gmail",
      description: "Read, draft and send emails with your permission.",
      color: "from-rose-500 to-red-600",
      letter: "M",
      connected: googleConnected,
      target: "google-connector-card",
    },
    {
      id: "calendar",
      name: "Google Calendar",
      description: "Manage events, schedules and reminders.",
      color: "from-blue-500 to-indigo-600",
      letter: "31",
      connected: googleConnected,
      target: "google-connector-card",
    },
    {
      id: "mcp",
      name: "MCP Server",
      description: "Connect any remote HTTP/SSE or local stdio MCP service.",
      color: "from-emerald-500 to-teal-600",
      letter: "MCP",
      connected: mcpConnected,
      target: "mcp-connector-panel",
    },
  ].filter(
    (item) =>
      (tab === "available" ? !item.connected || true : item.connected) &&
      (!needle || `${item.name} ${item.description}`.toLowerCase().includes(needle)),
  );

  const listRows = [
    {
      id: "google-drive",
      name: "Google Workspace",
      description: "Gmail + Calendar OAuth connector",
      connected: googleConnected,
      target: "google-connector-card",
    },
  ].filter(
    (row) =>
      (!needle || row.name.toLowerCase().includes(needle)) &&
      (tab === "available" ? true : row.connected),
  );

  return (
    <div data-testid="settings-connectors-panel" className="flex flex-col gap-5">
      <section>
        <div className="relative">
          <input
            data-testid="connector-search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t("Search")}
            className="h-10 w-full rounded-full border border-transparent bg-[var(--fill-secondary)] pl-4 pr-4 text-[13px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)] focus:bg-white focus:ring-1 focus:ring-[var(--fill-divider)] dark:bg-white/[0.06] dark:text-zinc-100"
          />
        </div>
        <SegmentedControl
          className="mt-3"
          ariaLabel={t("Connectors")}
          value={tab}
          onChange={setTab}
          options={[
            {
              id: "available",
              label: t("Available"),
              testId: "connectors-tab-available",
            },
            {
              id: "connected",
              label: t("Connected"),
              testId: "connectors-tab-connected",
            },
          ]}
        />
      </section>

      <section>
        <h3 className="mb-2 text-[12px] font-medium text-[var(--text-secondary)]">{t("Featured")}</h3>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {featured.map((item) => (
            <div
              key={item.id}
              data-testid={`connector-featured-${item.id}`}
              className="rounded-2xl bg-[var(--fill-secondary)] p-3.5 dark:bg-white/[0.06]"
            >
              <span
                className={cn(
                  "inline-flex size-10 items-center justify-center rounded-xl bg-gradient-to-br text-[13px] font-bold text-white shadow-sm",
                  item.color,
                )}
              >
                {item.letter}
              </span>
              <p className="mt-3 text-[13px] font-semibold text-[var(--text-primary)] dark:text-zinc-100">
                {item.name}
              </p>
              <p className="mt-1 line-clamp-2 text-[11.5px] leading-5 text-[var(--text-secondary)] dark:text-zinc-400">
                {t(item.description)}
              </p>
              <button
                type="button"
                onClick={() =>
                  document
                    .querySelector(`[data-testid="${item.target}"]`)
                    ?.scrollIntoView({ behavior: "smooth", block: "start" })
                }
                className="mt-2 text-[12px] font-semibold text-[var(--accent)] hover:underline"
              >
                {item.connected ? t("Connected") : t("Connect")}
              </button>
            </div>
          ))}
        </div>
      </section>

      <section>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-[12px] font-medium text-[var(--text-secondary)]">{t("Productivity")}</h3>
          <span className="text-[11px] text-[var(--text-tertiary)]">{t("View all")}</span>
        </div>
        <div className="flex flex-col gap-1.5">
          {listRows.map((row) => (
            <div
              key={row.id}
              className="flex items-center gap-3 rounded-xl bg-[var(--fill-secondary)] px-3 py-2.5 dark:bg-white/[0.06]"
            >
              <span className="inline-flex size-8 items-center justify-center rounded-lg bg-white text-[11px] font-bold text-[var(--accent)] shadow-sm dark:bg-white/10">
                G
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[12.5px] font-medium text-[var(--text-primary)] dark:text-zinc-100">
                  {row.name}
                </span>
                <span className="block text-[11px] text-[var(--text-secondary)] dark:text-zinc-400">
                  {t(row.description)}
                </span>
              </span>
              <button
                type="button"
                onClick={() =>
                  document
                    .querySelector(`[data-testid="${row.target}"]`)
                    ?.scrollIntoView({ behavior: "smooth", block: "start" })
                }
                className="text-[12px] font-semibold text-[var(--accent)] hover:underline"
              >
                {row.connected ? t("Connected") : t("Connect")}
              </button>
            </div>
          ))}
        </div>
      </section>

      <ConnectorsView embedded />
    </div>
  );
}
