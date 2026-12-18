import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  AlertCircle,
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
import type {
  ConnectorListResponse,
  McpServerListResponse,
  ModelSettingsResponse,
  PassthroughDomainDto,
  StandInTokenDto,
} from "@muse/shared";
import { ApiError, api } from "../../lib/api";
import { translateError, useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { ConnectorsView } from "../views/connectors-view";
import { MemoryView } from "../views/memory-view";
import { MemorySettingsPanel } from "../views/memory-settings-panel";
import { NotificationSettingsPanel } from "../views/notification-settings-panel";
import { RoutinesView } from "../views/routines-view";
import { SandboxResetPanel } from "../views/sandbox-reset-panel";
import { SentinelView } from "../views/sentinel-view";

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return translateError(error.message);
  if (error instanceof Error) return translateError(error.message);
  return translateError("Something went wrong");
}

function readStored(key: string, fallback: string): string {
  if (typeof window === "undefined") return fallback;
  try {
    return window.localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function storeValue(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // best effort
  }
}

export function BrowserSettingsPanel() {
  const { t } = useI18n();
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
  const [values, setValues] = useState<Record<string, string>>(() => {
    const raw = readStored("muse.browser.permissions", "");
    if (!raw) return {};
    try {
      return JSON.parse(raw) as Record<string, string>;
    } catch {
      return {};
    }
  });

  const setPermission = (id: string, value: string) => {
    setValues((current) => {
      const next = { ...current, [id]: value };
      storeValue("muse.browser.permissions", JSON.stringify(next));
      return next;
    });
  };

  return (
    <div data-testid="settings-browser-panel" className="space-y-5">
      <section className="rounded-2xl bg-[#F3F4F6] p-4 dark:bg-white/[0.06]">
        <div className="flex items-center gap-3">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-white text-[#111827] shadow-sm dark:bg-white/10 dark:text-zinc-100">
            <Globe className="h-[18px] w-[18px]" />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="text-[14px] font-semibold text-[#111827] dark:text-zinc-100">
              {t("Live Browser")}
            </h3>
            <p className="mt-0.5 text-[12px] text-[#6B7280] dark:text-zinc-400">
              {t("Watch the Sandbox browser in real time or Takeover when you need to type sensitive details.")}
            </p>
          </div>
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
        </div>
      </section>

      <section className="rounded-2xl bg-[#F3F4F6] p-4 dark:bg-white/[0.06]">
        <h3 className="text-[13.5px] font-semibold text-[#111827] dark:text-zinc-100">
          {t("Browser permission matrix")}
        </h3>
        <p className="mt-1 text-[12px] leading-5 text-[#6B7280] dark:text-zinc-400">
          {t("Choose how browser actions are governed by Sentinel before Muse runs them.")}
        </p>
        <div className="mt-3 divide-y divide-[#E5E7EB] dark:divide-white/10">
          {items.map((item) => {
            const value = values[item.id] ?? (item.id === "visit" || item.id === "download" ? "allow" : "ask");
            return (
              <div key={item.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium text-[#111827] dark:text-zinc-100">
                    {t(item.label)}
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-[#6B7280] dark:text-zinc-400">
                    {t(item.description)}
                  </p>
                </div>
                <select
                  data-testid={`browser-permission-${item.id}`}
                  aria-label={t(item.label)}
                  value={value}
                  onChange={(event) => setPermission(item.id, event.target.value)}
                  className="h-8 rounded-lg border border-transparent bg-white px-2.5 text-[12px] text-[#111827] shadow-sm outline-none dark:bg-zinc-900 dark:text-zinc-100"
                >
                  <option value="allow">{t("Allow")}</option>
                  <option value="ask">{t("Ask")}</option>
                  <option value="deny">{t("Deny")}</option>
                </select>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

export function VaultSettingsPanel() {
  const { t } = useI18n();
  const [models, setModels] = useState<ModelSettingsResponse | null>(null);
  const [connectors, setConnectors] = useState<ConnectorListResponse | null>(null);
  const [mcp, setMcp] = useState<McpServerListResponse | null>(null);
  const [tokens, setTokens] = useState<StandInTokenDto[]>([]);
  const [label, setLabel] = useState("");
  const [hosts, setHosts] = useState("");
  const [scope, setScope] = useState("vault");
  const [vaultName, setVaultName] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const [modelResult, connectorResult, mcpResult, tokenResult] = await Promise.all([
        api.modelSettings(),
        api.connectors(),
        api.mcpServers(),
        api.standInTokens(),
      ]);
      setModels(modelResult);
      setConnectors(connectorResult);
      setMcp(mcpResult);
      setTokens(tokenResult.standInTokens);
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const createToken = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const allowedHosts = hosts
      .split(/[\n,]/)
      .map((value) => value.trim())
      .filter(Boolean);
    if (!label.trim() || allowedHosts.length === 0 || !scope.trim() || !vaultName.trim()) {
      setNotice({ kind: "error", text: t("Label, host, Vault scope and secret name are required.") });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const result = await api.createStandInToken({
        label: label.trim(),
        allowedHosts,
        vaultScope: scope.trim(),
        vaultName: vaultName.trim(),
      });
      setTokens((current) => [...current, result.standInToken]);
      setLabel("");
      setHosts("");
      setVaultName("");
      setNotice({
        kind: "ok",
        text: t("Stand-in Token created ({prefix}…). Copy it now; only the hash is stored.", {
          prefix: result.standInToken.tokenPrefix,
        }),
      });
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  };

  const deleteToken = async (token: StandInTokenDto) => {
    if (busy) return;
    setBusy(true);
    try {
      await api.deleteStandInToken(token.id);
      setTokens((current) => current.filter((item) => item.id !== token.id));
      setNotice({ kind: "ok", text: t("Stand-in Token removed.") });
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  };

  const maskedKeys = useMemo(() => {
    if (!models) return [];
    return models.providers.map((provider) => ({
      id: provider.id,
      label: provider.label,
      masked: provider.keyMasked,
      configured: provider.configured,
    }));
  }, [models]);

  return (
    <div data-testid="vault-panel" className="space-y-5">
      <section className="rounded-2xl bg-[#F3F4F6] p-4 dark:bg-white/[0.06]">
        <div className="flex items-center gap-2">
          <Lock className="h-4 w-4 text-[#6B7280]" />
          <h3 className="text-[13.5px] font-semibold text-[#111827] dark:text-zinc-100">
            {t("Stored credentials")}
          </h3>
          <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-medium text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
            <ShieldCheck className="h-3 w-3" />
            {t("AES-256-GCM")}
          </span>
        </div>
        <p className="mt-1 text-[12px] leading-5 text-[#6B7280] dark:text-zinc-400">
          {t("Secrets are encrypted in the Vault outside the Sandbox. Only masked identifiers are shown here.")}
        </p>
        <div className="mt-3 space-y-2">
          {maskedKeys.map((item) => (
            <div
              key={item.id}
              data-testid="vault-credential-row"
              className="flex items-center gap-3 rounded-xl bg-white px-3 py-2.5 shadow-sm dark:bg-white/[0.05]"
            >
              <KeyRound className="h-3.5 w-3.5 text-[#9CA3AF]" />
              <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-[#111827] dark:text-zinc-100">
                {item.label}
              </span>
              <span className="font-mono text-[11.5px] text-[#6B7280] dark:text-zinc-400">
                {item.configured ? item.masked : t("No key stored")}
              </span>
            </div>
          ))}
          {connectors?.connectors.map((connector) => (
            <div
              key={connector.id}
              className="flex items-center gap-3 rounded-xl bg-white px-3 py-2.5 shadow-sm dark:bg-white/[0.05]"
            >
              <Plug className="h-3.5 w-3.5 text-[#9CA3AF]" />
              <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-[#111827] dark:text-zinc-100">
                Google Workspace
              </span>
              <span className="text-[11.5px] text-[#6B7280] dark:text-zinc-400">
                {connector.configured ? t("OAuth tokens in Vault") : t("Not configured")}
              </span>
            </div>
          ))}
          {mcp?.servers.map((server) => (
            <div
              key={server.id}
              className="flex items-center gap-3 rounded-xl bg-white px-3 py-2.5 shadow-sm dark:bg-white/[0.05]"
            >
              <Plug className="h-3.5 w-3.5 text-[#9CA3AF]" />
              <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-[#111827] dark:text-zinc-100">
                MCP · {server.name}
              </span>
              <span className="text-[11.5px] text-[#6B7280] dark:text-zinc-400">
                {server.headerNames.length + server.envNames.length > 0
                  ? t("{count} Vault secrets", {
                      count: server.headerNames.length + server.envNames.length,
                    })
                  : t("No Vault secret")}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl bg-[#F3F4F6] p-4 dark:bg-white/[0.06]">
        <h3 className="text-[13.5px] font-semibold text-[#111827] dark:text-zinc-100">
          {t("Stand-in Tokens")}
        </h3>
        <p className="mt-1 text-[12px] leading-5 text-[#6B7280] dark:text-zinc-400">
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
            className="h-9 rounded-xl border border-transparent bg-white px-3 text-[12.5px] text-[#111827] outline-none ring-1 ring-black/[0.04] dark:bg-zinc-900 dark:text-zinc-100"
          />
          <input
            data-testid="standin-hosts-input"
            value={hosts}
            onChange={(event) => setHosts(event.target.value)}
            placeholder={t("Allowed hosts (comma separated)")}
            className="h-9 rounded-xl border border-transparent bg-white px-3 font-mono text-[12px] text-[#111827] outline-none ring-1 ring-black/[0.04] dark:bg-zinc-900 dark:text-zinc-100"
          />
          <input
            data-testid="standin-scope-input"
            value={scope}
            onChange={(event) => setScope(event.target.value)}
            placeholder={t("Vault scope")}
            className="h-9 rounded-xl border border-transparent bg-white px-3 font-mono text-[12px] text-[#111827] outline-none ring-1 ring-black/[0.04] dark:bg-zinc-900 dark:text-zinc-100"
          />
          <input
            data-testid="standin-name-input"
            value={vaultName}
            onChange={(event) => setVaultName(event.target.value)}
            placeholder={t("Vault secret name")}
            className="h-9 rounded-xl border border-transparent bg-white px-3 font-mono text-[12px] text-[#111827] outline-none ring-1 ring-black/[0.04] dark:bg-zinc-900 dark:text-zinc-100"
          />
          <button
            type="submit"
            data-testid="standin-submit"
            disabled={busy}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-[12px] font-semibold text-white transition hover:bg-[var(--accent-hover)] sm:col-span-2"
          >
            <Plus className="h-3.5 w-3.5" />
            {t("Create Stand-in Token")}
          </button>
        </form>
        {notice ? (
          <p
            role={notice.kind === "error" ? "alert" : "status"}
            data-testid="vault-notice"
            className={cn(
              "mt-3 rounded-xl px-3 py-2 text-[11.5px]",
              notice.kind === "ok"
                ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
                : "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300",
            )}
          >
            {notice.text}
          </p>
        ) : null}
        <div className="mt-3 space-y-2">
          {tokens.map((token) => (
            <div
              key={token.id}
              data-testid="standin-token-row"
              className="flex items-center gap-3 rounded-xl bg-white px-3 py-2.5 shadow-sm dark:bg-white/[0.05]"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12.5px] font-medium text-[#111827] dark:text-zinc-100">
                  {token.label}
                </span>
                <span className="mt-0.5 block truncate font-mono text-[10.5px] text-[#6B7280] dark:text-zinc-400">
                  {token.tokenPrefix}… · {token.allowedHosts.join(", ")} · {token.vaultScope}/{token.vaultName}
                </span>
              </span>
              <button
                type="button"
                data-testid="standin-delete"
                aria-label={t("Delete")}
                onClick={() => void deleteToken(token)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#9CA3AF] hover:bg-red-50 hover:text-red-600"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          {tokens.length === 0 ? (
            <p className="text-[11.5px] text-[#9CA3AF]">{t("No Stand-in Tokens yet.")}</p>
          ) : null}
        </div>
      </section>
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
      <h3 className="mb-2 px-1 text-[12px] font-medium text-[#6B7280] dark:text-zinc-400">
        {title}
      </h3>
      <div
        role="radiogroup"
        aria-label={title}
        className="overflow-hidden rounded-2xl bg-[#F3F4F6] dark:bg-white/[0.06]"
      >
        {options.map((option, index) => {
          const active = value === option.id;
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={active}
              data-testid={`${testIdPrefix}-${option.id}`}
              onClick={() => onChange(option.id)}
              className={cn(
                "flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-white/50 dark:hover:bg-white/[0.04]",
                index > 0 && "border-t border-[#E5E7EB] dark:border-white/10",
              )}
            >
              <span className="min-w-0 flex-1">
                <span className="block text-[13.5px] font-medium text-[#111827] dark:text-zinc-100">
                  {option.title}
                </span>
                <span className="mt-0.5 block text-[11.5px] text-[#6B7280] dark:text-zinc-400">
                  {option.subtitle}
                </span>
              </span>
              {active ? (
                <Check className="h-4 w-4 shrink-0 text-[#111827] dark:text-white" />
              ) : null}
            </button>
          );
        })}
      </div>
      <p className="mt-1 px-1 text-[10.5px] text-[#9CA3AF]">{description}</p>
    </section>
  );
}

export function PermissionsSettingsPanel() {
  const { t } = useI18n();
  const [connectorDefault, setConnectorDefault] = useState<"partial" | "always">(
    () => readStored("muse.permission.connectors", "partial") as "partial" | "always",
  );
  const [networkDefault, setNetworkDefault] = useState<"partial" | "always">(
    () => readStored("muse.permission.network", "partial") as "partial" | "always",
  );
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [proxyEnabled, setProxyEnabled] = useState(true);
  const [caEnabled, setCaEnabled] = useState(true);
  const [domains, setDomains] = useState<PassthroughDomainDto[]>([]);
  const [domainDraft, setDomainDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    api
      .passthroughDomains()
      .then((result) => setDomains(result.passthroughDomains))
      .catch(() => undefined);
  }, []);

  const setConnector = (value: "partial" | "always") => {
    setConnectorDefault(value);
    storeValue("muse.permission.connectors", value);
  };
  const setNetwork = (value: "partial" | "always") => {
    setNetworkDefault(value);
    storeValue("muse.permission.network", value);
  };
  const resetDefaults = () => {
    setConnector("partial");
    setNetwork("partial");
    setNotice({ kind: "ok", text: t("Approval defaults restored.") });
  };
  const addDomain = async () => {
    const domain = domainDraft.trim();
    if (!domain || busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const result = await api.createPassthroughDomain({ domain });
      setDomains((current) => [...current, result.passthroughDomain]);
      setDomainDraft("");
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  };
  const deleteDomain = async (id: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await api.deletePassthroughDomain(id);
      setDomains((current) => current.filter((item) => item.id !== id));
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-testid="settings-permissions-panel" className="space-y-6">
      <div className="flex items-center gap-2">
        <ShieldCheck className="h-4 w-4 text-[var(--accent)]" />
        <h3 className="text-[15px] font-semibold text-[#111827] dark:text-zinc-100">
          {t("Permissions")}
        </h3>
        <button
          type="button"
          data-testid="permissions-reset"
          onClick={resetDefaults}
          className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-full bg-[#F3F4F6] px-3 text-[11.5px] font-medium text-[#4B5563] transition hover:bg-[#E5E7EB] dark:bg-white/[0.07] dark:text-zinc-300"
        >
          <RotateCcw className="h-3.5 w-3.5" />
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
        <p
          role="status"
          data-testid="permissions-notice"
          className={cn(
            "rounded-xl px-3 py-2 text-[11.5px]",
            notice.kind === "ok"
              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
              : "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300",
          )}
        >
          {notice.text}
        </p>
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
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-[#F3F4F6] text-[12px] font-medium text-[#4B5563] transition hover:bg-[#E5E7EB] dark:bg-white/[0.06] dark:text-zinc-300"
          >
            {t(label)}
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        ))}
      </div>

      <section className="overflow-hidden rounded-2xl bg-[#F3F4F6] dark:bg-white/[0.06]">
        <button
          type="button"
          data-testid="advanced-network-toggle"
          aria-expanded={advancedOpen}
          onClick={() => setAdvancedOpen((value) => !value)}
          className="flex w-full items-center gap-2 px-4 py-3 text-left"
        >
          <Database className="h-4 w-4 text-[#6B7280]" />
          <span className="text-[13.5px] font-semibold text-[#111827] dark:text-zinc-100">
            {t("Advanced network settings")}
          </span>
          <span className="ml-auto text-[11px] text-[#9CA3AF]">
            {t("Sentinel proxy & CA")}
          </span>
          {advancedOpen ? (
            <ChevronDown className="h-4 w-4 text-[#9CA3AF]" />
          ) : (
            <ChevronRight className="h-4 w-4 text-[#9CA3AF]" />
          )}
        </button>
        {advancedOpen ? (
          <div
            data-testid="advanced-network-panel"
            className="space-y-3 border-t border-[#E5E7EB] px-4 py-3 dark:border-white/10"
          >
            <label className="flex items-center gap-3 text-[12.5px] text-[#374151] dark:text-zinc-300">
              <input
                type="checkbox"
                data-testid="sentinel-proxy-toggle"
                checked={proxyEnabled}
                onChange={(event) => setProxyEnabled(event.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--accent)]"
              />
              {t("Route Sandbox outbound traffic through the Sentinel transparent proxy")}
            </label>
            <label className="flex items-center gap-3 text-[12.5px] text-[#374151] dark:text-zinc-300">
              <input
                type="checkbox"
                data-testid="sentinel-ca-toggle"
                checked={caEnabled}
                onChange={(event) => setCaEnabled(event.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--accent)]"
              />
              {t("Inspect HTTPS with the internal Sentinel Certificate Authority")}
            </label>
            <div>
              <p className="text-[12px] font-medium text-[#374151] dark:text-zinc-300">
                {t("Passthrough exceptions")}
              </p>
              <div className="mt-2 flex gap-2">
                <input
                  data-testid="passthrough-domain-input"
                  value={domainDraft}
                  onChange={(event) => setDomainDraft(event.target.value)}
                  placeholder="example.com"
                  className="h-8 min-w-0 flex-1 rounded-lg border border-transparent bg-white px-2.5 font-mono text-[11.5px] text-[#111827] outline-none ring-1 ring-black/[0.04] dark:bg-zinc-900 dark:text-zinc-100"
                />
                <button
                  type="button"
                  data-testid="passthrough-domain-add"
                  disabled={busy || !domainDraft.trim()}
                  onClick={() => void addDomain()}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--accent)] px-3 text-[11.5px] font-semibold text-white disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {t("Add")}
                </button>
              </div>
              <div className="mt-2 space-y-1">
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
                      className="text-[#9CA3AF] hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
                {domains.length === 0 ? (
                  <p className="text-[11px] text-[#9CA3AF]">{t("No passthrough exceptions.")}</p>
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
    <div data-testid="settings-notifications-panel" className="space-y-6">
      <section>
        <h3 className="mb-3 text-[13px] font-semibold uppercase tracking-[0.12em] text-[#6B7280]">
          {t("Notifications")}
        </h3>
        <NotificationSettingsPanel />
      </section>
      <section>
        <h3 className="mb-3 text-[13px] font-semibold uppercase tracking-[0.12em] text-[#6B7280]">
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
    <div data-testid="settings-data-panel" className="space-y-8">
      <section>
        <h3 className="mb-3 text-[13px] font-semibold uppercase tracking-[0.12em] text-[#6B7280]">
          {t("Memory & data export")}
        </h3>
        <div className="rounded-2xl bg-[#F3F4F6] p-1 dark:bg-white/[0.04]">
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
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState<"available" | "connected">("available");
  const [connectors, setConnectors] = useState<ConnectorListResponse | null>(null);
  const [mcp, setMcp] = useState<McpServerListResponse | null>(null);

  const load = useCallback(async () => {
    try {
      const [connectorResult, mcpResult] = await Promise.all([
        api.connectors(),
        api.mcpServers(),
      ]);
      setConnectors(connectorResult);
      setMcp(mcpResult);
    } catch {
      // detailed panels below surface errors
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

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
    <div data-testid="settings-connectors-panel" className="space-y-5">
      <section>
        <div className="relative">
          <input
            data-testid="connector-search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t("Search")}
            className="h-10 w-full rounded-full border border-transparent bg-[#F3F4F6] pl-4 pr-4 text-[13px] text-[#111827] outline-none placeholder:text-[#9CA3AF] focus:bg-white focus:ring-1 focus:ring-[#E5E7EB] dark:bg-white/[0.06] dark:text-zinc-100"
          />
        </div>
        <div className="mt-3 flex rounded-full bg-[#F3F4F6] p-1 dark:bg-white/[0.06]">
          {(
            [
              ["available", t("Available")],
              ["connected", t("Connected")],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              data-testid={`connectors-tab-${id}`}
              aria-pressed={tab === id}
              onClick={() => setTab(id)}
              className={cn(
                "h-8 flex-1 rounded-full text-[12.5px] font-medium transition",
                tab === id
                  ? "bg-[#9CA3AF]/40 text-[#111827] shadow-sm dark:bg-white/15 dark:text-white"
                  : "text-[#6B7280]",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      <section>
        <h3 className="mb-2 text-[12px] font-medium text-[#6B7280]">{t("Featured")}</h3>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {featured.map((item) => (
            <div
              key={item.id}
              data-testid={`connector-featured-${item.id}`}
              className="rounded-2xl bg-[#F3F4F6] p-3.5 dark:bg-white/[0.06]"
            >
              <span
                className={cn(
                  "inline-flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br text-[13px] font-bold text-white shadow-sm",
                  item.color,
                )}
              >
                {item.letter}
              </span>
              <p className="mt-3 text-[13px] font-semibold text-[#111827] dark:text-zinc-100">
                {item.name}
              </p>
              <p className="mt-1 line-clamp-2 text-[11.5px] leading-5 text-[#6B7280] dark:text-zinc-400">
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
          <h3 className="text-[12px] font-medium text-[#6B7280]">{t("Productivity")}</h3>
          <span className="text-[11px] text-[#9CA3AF]">{t("View all")}</span>
        </div>
        <div className="space-y-1.5">
          {listRows.map((row) => (
            <div
              key={row.id}
              className="flex items-center gap-3 rounded-xl bg-[#F3F4F6] px-3 py-2.5 dark:bg-white/[0.06]"
            >
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white text-[11px] font-bold text-[var(--accent)] shadow-sm dark:bg-white/10">
                G
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[12.5px] font-medium text-[#111827] dark:text-zinc-100">
                  {row.name}
                </span>
                <span className="block text-[11px] text-[#6B7280] dark:text-zinc-400">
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
