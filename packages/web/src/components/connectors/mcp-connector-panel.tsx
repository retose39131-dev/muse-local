import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertCircle,
  Check,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Server,
  Trash2,
  Wrench,
} from "lucide-react";
import type {
  McpServerDto,
  McpTransportKind,
} from "@muse/shared";
import { ApiError, api } from "../../lib/api";
import { translateError, useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Input } from "../ui/input";

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return translateError(error.message);
  if (error instanceof Error) return translateError(error.message);
  return translateError("Something went wrong");
}

function parseHeadersInput(raw: string): Record<string, string> {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  if (trimmed.startsWith("{")) {
    const parsed: unknown = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(translateError("Headers JSON must be an object"));
    }
    const result: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value !== "string") {
        throw new Error(translateError("Header {key} must be a string", { key }));
      }
      result[key] = value;
    }
    return result;
  }
  const result: Record<string, string> = {};
  for (const line of trimmed.split("\n")) {
    const separator = line.indexOf(":");
    if (separator === -1) continue;
    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim();
    if (key) result[key] = value;
  }
  return result;
}

function parseEnvInput(raw: string): Record<string, string> {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  if (trimmed.startsWith("{")) {
    const parsed: unknown = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(translateError("Environment JSON must be an object"));
    }
    const result: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value !== "string") {
        throw new Error(translateError("Environment value for {key} must be a string", { key }));
      }
      result[key] = value;
    }
    return result;
  }
  const result: Record<string, string> = {};
  for (const line of trimmed.split("\n")) {
    const separator = line.indexOf("=");
    if (separator === -1) continue;
    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1);
    if (key) result[key] = value;
  }
  return result;
}

function parseArgsInput(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith("[")) {
    const parsed: unknown = JSON.parse(trimmed);
    if (!Array.isArray(parsed) || parsed.some((item) => typeof item !== "string")) {
      throw new Error(translateError("Arguments JSON must be an array of strings"));
    }
    return parsed as string[];
  }
  return trimmed
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function statusBadge(status: McpServerDto["status"]): string {
  switch (status) {
    case "connected":
      return "border-emerald-200/80 bg-emerald-50 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300";
    case "error":
      return "border-red-200/80 bg-red-50 text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300";
    case "starting":
      return "border-amber-200/80 bg-amber-50 text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300";
    default:
      return "border-zinc-200/80 bg-zinc-50 text-zinc-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-300";
  }
}

function effectLabel(effect: "allow" | "ask" | "deny"): string {
  return effect === "allow" ? "Allow" : effect === "ask" ? "Ask" : "Deny";
}

function effectBadge(effect: "allow" | "ask" | "deny"): string {
  switch (effect) {
    case "allow":
      return "border-emerald-200/80 bg-emerald-50 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300";
    case "deny":
      return "border-red-200/80 bg-red-50 text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300";
    default:
      return "border-amber-200/80 bg-amber-50 text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300";
  }
}

export function McpConnectorPanel() {
  const { t } = useI18n();
  const [servers, setServers] = useState<McpServerDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  const [name, setName] = useState("");
  const [transport, setTransport] = useState<McpTransportKind>("http");
  const [url, setUrl] = useState("");
  const [headersText, setHeadersText] = useState("");
  const [command, setCommand] = useState("");
  const [argsText, setArgsText] = useState("");
  const [envText, setEnvText] = useState("");

  const load = useCallback(async () => {
    try {
      const result = await api.mcpServers();
      setServers(result.servers);
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const upsertServer = (server: McpServerDto) => {
    setServers((current) => {
      const exists = current.some((item) => item.id === server.id);
      return exists
        ? current.map((item) => (item.id === server.id ? server : item))
        : [server, ...current];
    });
  };

  const resetForm = () => {
    setName("");
    setTransport("http");
    setUrl("");
    setHeadersText("");
    setCommand("");
    setArgsText("");
    setEnvText("");
  };

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy("create");
    setNotice(null);
    try {
      const trimmedName = name.trim();
      if (!trimmedName) {
        throw new Error(translateError("Name is required."));
      }
      const payload =
        transport === "stdio"
          ? {
              name: trimmedName,
              transport,
              command: command.trim(),
              args: parseArgsInput(argsText),
              env: parseEnvInput(envText),
            }
          : {
              name: trimmedName,
              transport,
              url: url.trim(),
              headers: parseHeadersInput(headersText),
            };
      const result = await api.createMcpServer(payload);
      upsertServer(result.server);
      resetForm();
      setNotice({
        kind: result.server.status === "connected" ? "ok" : "error",
        text:
          result.server.status === "connected"
            ? t("MCP server \"{name}\" connected with {count} discovered tool(s).", {
                name: result.server.name,
                count: result.server.tools.length,
              })
            : t("MCP server \"{name}\" saved but connection failed: {error}", {
                name: result.server.name,
                error: result.server.lastError
                  ? translateError(result.server.lastError)
                  : t("unknown error"),
              }),
      });
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  };

  const handleTest = async (server: McpServerDto) => {
    if (busy) return;
    setBusy(`test:${server.id}`);
    setNotice(null);
    try {
      const result = await api.testMcpServer(server.id);
      upsertServer(result.server);
      setNotice({
        kind: result.ok ? "ok" : "error",
        text: result.ok
          ? t("Connection test succeeded · {count} tool(s) discovered.", {
              count: result.tools.length,
            })
          : t("Connection test failed: {error}", {
              error: result.error ? translateError(result.error) : t("unknown error"),
            }),
      });
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  };

  const handleToggle = async (server: McpServerDto) => {
    if (busy) return;
    setBusy(`toggle:${server.id}`);
    setNotice(null);
    try {
      const result = server.enabled
        ? await api.disableMcpServer(server.id)
        : await api.enableMcpServer(server.id);
      upsertServer(result.server);
      setNotice({
        kind: "ok",
        text: result.server.enabled
          ? t("MCP server \"{name}\" enabled.", { name: result.server.name })
          : t("MCP server \"{name}\" disabled and its tools unregistered.", {
              name: result.server.name,
            }),
      });
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  };

  const handleRefresh = async (server: McpServerDto) => {
    if (busy) return;
    setBusy(`refresh:${server.id}`);
    setNotice(null);
    try {
      const result = await api.refreshMcpServer(server.id);
      upsertServer(result.server);
      setNotice({
        kind: result.server.status === "connected" ? "ok" : "error",
        text:
          result.server.status === "connected"
            ? t("MCP server \"{name}\" refreshed with {count} tool(s).", {
                name: result.server.name,
                count: result.server.tools.length,
              })
            : t("MCP server \"{name}\" refresh failed: {error}", {
                name: result.server.name,
                error: result.server.lastError
                  ? translateError(result.server.lastError)
                  : t("unknown error"),
              }),
      });
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  };

  const handleDelete = async (server: McpServerDto) => {
    if (busy) return;
    setBusy(`delete:${server.id}`);
    setNotice(null);
    try {
      await api.deleteMcpServer(server.id);
      setServers((current) => current.filter((item) => item.id !== server.id));
      setNotice({
        kind: "ok",
        text: t("MCP server \"{name}\" removed and its Vault secrets deleted.", {
          name: server.name,
        }),
      });
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  };

  const handlePolicyChange = async (
    server: McpServerDto,
    toolRef: string,
    effect: "allow" | "ask" | "deny",
  ) => {
    if (busy) return;
    setBusy(`policy:${server.id}:${toolRef}`);
    setNotice(null);
    try {
      const result = await api.updateMcpToolPolicy(
        server.id,
        toolRef,
        effect,
      );
      upsertServer(result.server);
      setNotice({
        kind: "ok",
        text: t("Policy for {tool} set to {effect}.", {
          tool: result.tool.name,
          effect: t(effectLabel(result.tool.effect)),
        }),
      });
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section
      data-testid="mcp-connector-panel"
      aria-labelledby="mcp-connector-heading"
      className="mt-10"
    >
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-400 dark:text-zinc-500">
            {t("Generic MCP Connector")}
          </p>
          <h2
            id="mcp-connector-heading"
            className="mt-1 text-[22px] font-semibold tracking-[-0.03em] text-zinc-950 dark:text-white"
          >
            {t("MCP services & tool policy matrix")}
          </h2>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="ml-auto h-9 rounded-xl"
          onClick={() => void load()}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          {t("Refresh")}
        </Button>
      </div>
      <p className="mt-2 max-w-2xl text-[13.5px] leading-6 text-zinc-500 dark:text-zinc-400">
        {t("Connect remote HTTP/SSE MCP servers or Control Plane-hosted local stdio MCP processes. Credentials are encrypted into the Vault and never enter the Sandbox. Every discovered tool is registered into the Agent orchestrator and governed by Sentinel.")}
      </p>

      {notice ? (
        <p
          role="status"
          data-testid="mcp-notice"
          className={cn(
            "mt-4 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-[12.5px]",
            notice.kind === "ok"
              ? "border-emerald-200/80 bg-emerald-50/80 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300"
              : "border-red-200/80 bg-red-50/80 text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300",
          )}
        >
          {notice.kind === "ok" ? (
            <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          ) : (
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          )}
          {t(notice.text)}
        </p>
      ) : null}

      <form
        data-testid="mcp-server-form"
        onSubmit={handleCreate}
        className="mt-6 rounded-2xl border border-zinc-200/80 bg-white/75 p-4 shadow-sm backdrop-blur dark:border-white/[0.08] dark:bg-white/[0.03]"
      >
        <div className="flex items-center gap-2">
          <Plus className="h-3.5 w-3.5 text-zinc-400" />
          <h3 className="text-[12.5px] font-semibold text-zinc-800 dark:text-zinc-100">
            {t("Add MCP server")}
          </h3>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
              {t("Name")}
            </span>
            <Input
              data-testid="mcp-name-input"
              aria-label={t("MCP server name")}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={t("Local Notes MCP")}
              className="h-9 rounded-xl"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
              {t("Transport")}
            </span>
            <select
              data-testid="mcp-transport-select"
              aria-label={t("MCP transport")}
              value={transport}
              onChange={(event) =>
                setTransport(event.target.value as McpTransportKind)
              }
              className="flex h-9 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-900 outline-none focus:border-violet-400 focus:ring-4 focus:ring-violet-500/10 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100"
            >
              <option value="http">{t("Remote HTTP (Streamable HTTP)")}</option>
              <option value="sse">{t("Remote HTTP/SSE (legacy SSE)")}</option>
              <option value="stdio">{t("Local stdio (Control Plane managed)")}</option>
            </select>
          </label>
          {transport === "stdio" ? (
            <>
              <label className="block">
                <span className="mb-1 block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  {t("Command")}
                </span>
                <Input
                  data-testid="mcp-command-input"
                  aria-label={t("MCP stdio command")}
                  value={command}
                  onChange={(event) => setCommand(event.target.value)}
                  placeholder="node"
                  className="h-9 rounded-xl font-mono text-[12.5px]"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  {t("Arguments (one per line or JSON array)")}
                </span>
                <textarea
                  data-testid="mcp-args-input"
                  aria-label={t("MCP stdio arguments")}
                  value={argsText}
                  onChange={(event) => setArgsText(event.target.value)}
                  rows={2}
                  placeholder="/path/to/mcp-server.mjs"
                  className="muse-scrollbar w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 font-mono text-[12px] text-zinc-900 outline-none focus:border-violet-400 focus:ring-4 focus:ring-violet-500/10 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100"
                />
              </label>
              <label className="block sm:col-span-2">
                <span className="mb-1 block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  {t("Environment secrets (KEY=VALUE per line, encrypted in Vault)")}
                </span>
                <textarea
                  data-testid="mcp-env-input"
                  aria-label={t("MCP stdio environment")}
                  value={envText}
                  onChange={(event) => setEnvText(event.target.value)}
                  rows={2}
                  placeholder="MCP_API_TOKEN=secret-value"
                  className="muse-scrollbar w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 font-mono text-[12px] text-zinc-900 outline-none focus:border-violet-400 focus:ring-4 focus:ring-violet-500/10 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100"
                />
              </label>
            </>
          ) : (
            <>
              <label className="block">
                <span className="mb-1 block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  {t("Endpoint URL")}
                </span>
                <Input
                  data-testid="mcp-url-input"
                  aria-label={t("MCP server URL")}
                  value={url}
                  onChange={(event) => setUrl(event.target.value)}
                  placeholder="https://mcp.example.com/mcp"
                  className="h-9 rounded-xl font-mono text-[12.5px]"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  {t("Auth headers (Name: Value per line, encrypted in Vault)")}
                </span>
                <textarea
                  data-testid="mcp-headers-input"
                  aria-label={t("MCP auth headers")}
                  value={headersText}
                  onChange={(event) => setHeadersText(event.target.value)}
                  rows={2}
                  placeholder="Authorization: Bearer secret-token"
                  className="muse-scrollbar w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 font-mono text-[12px] text-zinc-900 outline-none focus:border-violet-400 focus:ring-4 focus:ring-violet-500/10 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100"
                />
              </label>
            </>
          )}
        </div>
        <div className="mt-3 flex items-center justify-end">
          <Button
            type="submit"
            size="sm"
            data-testid="mcp-submit"
            disabled={busy !== null}
            className="h-8 rounded-lg"
          >
            {t("Add MCP server")}
          </Button>
        </div>
      </form>

      <div data-testid="mcp-server-list" className="mt-5 flex flex-col gap-3">
        {loading ? (
          <p className="text-xs text-zinc-400">{t("Loading MCP servers…")}</p>
        ) : servers.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-200 px-4 py-5 text-[12.5px] text-zinc-400 dark:border-white/10 dark:text-zinc-500">
            {t("No MCP servers configured yet. Add a remote HTTP/SSE endpoint or a local stdio MCP process above.")}
          </div>
        ) : (
          servers.map((server) => (
            <article
              key={server.id}
              data-testid="mcp-server-card"
              data-server-id={server.id}
              data-status={server.status}
              data-transport={server.transport}
              className={cn(
                "rounded-2xl border border-zinc-200/80 bg-white/75 p-4 shadow-sm backdrop-blur dark:border-white/[0.08] dark:bg-white/[0.03]",
                !server.enabled && "opacity-75",
              )}
            >
              <div className="flex flex-wrap items-start gap-2">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-zinc-200/80 bg-white text-zinc-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-300">
                  <Server className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="truncate text-[14px] font-semibold text-zinc-900 dark:text-zinc-100">
                      {server.name}
                    </h3>
                    <span className="rounded-full border border-zinc-200 px-2 py-0.5 font-mono text-[10px] uppercase text-zinc-500 dark:border-white/10 dark:text-zinc-400">
                      {server.transport}
                    </span>
                    <span
                      className={cn(
                        "inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                        statusBadge(server.status),
                      )}
                    >
                      {t(server.status)}
                    </span>
                    {!server.enabled ? (
                      <span className="rounded-full border border-zinc-200 px-2 py-0.5 text-[10px] font-medium text-zinc-500 dark:border-white/10 dark:text-zinc-400">
                        {t("Disabled")}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 break-all font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                    {server.transport === "stdio"
                      ? [server.command, ...server.args].filter(Boolean).join(" ")
                      : server.url}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10.5px] text-zinc-400 dark:text-zinc-500">
                    {server.serverName ? (
                      <span>
                        {server.serverName}
                        {server.serverVersion ? ` v${server.serverVersion}` : ""}
                      </span>
                    ) : null}
                    {server.protocolVersion ? (
                      <span>{t("protocol")} {server.protocolVersion}</span>
                    ) : null}
                    {server.headerNames.length > 0 ? (
                      <span data-testid="mcp-vault-header-names">
                        {t("Vault headers:")} {server.headerNames.join(", ")}
                      </span>
                    ) : null}
                    {server.envNames.length > 0 ? (
                      <span data-testid="mcp-vault-env-names">
                        {t("Vault env:")} {server.envNames.join(", ")}
                      </span>
                    ) : null}
                    {server.restartCount > 0 ? (
                      <span>{t("restarts")}: {server.restartCount}</span>
                    ) : null}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid="mcp-server-test"
                    disabled={busy !== null}
                    onClick={() => void handleTest(server)}
                    className="h-8 rounded-lg"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    {t("Test")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid="mcp-server-refresh"
                    disabled={busy !== null}
                    onClick={() => void handleRefresh(server)}
                    className="h-8 rounded-lg"
                  >
                    {t("Refresh")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid="mcp-server-toggle"
                    disabled={busy !== null}
                    onClick={() => void handleToggle(server)}
                    className="h-8 rounded-lg"
                  >
                    {server.enabled ? (
                      <Pause className="h-3.5 w-3.5" />
                    ) : (
                      <Play className="h-3.5 w-3.5" />
                    )}
                    {t(server.enabled ? "Disable" : "Enable")}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    data-testid="mcp-server-delete"
                    disabled={busy !== null}
                    onClick={() => void handleDelete(server)}
                    className="h-8 rounded-lg text-red-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {t("Remove")}
                  </Button>
                </div>
              </div>

              {server.lastError ? (
                <p
                  role="alert"
                  data-testid="mcp-server-error"
                  className="mt-3 flex items-start gap-2 rounded-xl border border-red-200/80 bg-red-50/80 px-3 py-2 text-[11.5px] text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300"
                >
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  {translateError(server.lastError)}
                </p>
              ) : null}

              <div className="mt-4">
                <div className="flex items-center gap-2">
                  <Wrench className="h-3.5 w-3.5 text-zinc-400" />
                  <h4 className="text-[11.5px] font-semibold uppercase tracking-[0.12em] text-zinc-500 dark:text-zinc-400">
                    {t("Tool policy matrix")}
                  </h4>
                  <span className="ml-auto text-[10.5px] text-zinc-400 dark:text-zinc-500">
                    {t("{count} tool(s)", { count: server.tools.length })}
                  </span>
                </div>
                {server.tools.length === 0 ? (
                  <p className="mt-2 rounded-xl border border-dashed border-zinc-200 px-3 py-3 text-[11.5px] text-zinc-400 dark:border-white/10 dark:text-zinc-500">
                    {t("No tools discovered. Test the connection or refresh after enabling this server.")}
                  </p>
                ) : (
                  <div className="mt-2 flex flex-col gap-2">
                    {server.tools.map((tool) => (
                      <div
                        key={tool.id}
                        data-testid="mcp-tool-row"
                        data-tool-name={tool.name}
                        data-effect={tool.effect}
                        className="rounded-xl border border-zinc-200/80 bg-zinc-50/60 p-3 dark:border-white/[0.07] dark:bg-white/[0.025]"
                      >
                        <div className="flex flex-wrap items-start gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <code className="text-[12px] font-semibold text-zinc-800 dark:text-zinc-100">
                                {tool.name}
                              </code>
                              <span
                                className={cn(
                                  "rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase",
                                  effectBadge(tool.effect),
                                )}
                              >
                                {t(effectLabel(tool.effect))}
                              </span>
                              <span className="rounded-full border border-zinc-200 px-2 py-0.5 text-[10px] text-zinc-500 dark:border-white/10 dark:text-zinc-400">
                                {t(tool.readOnly ? "Read-only hint" : "Write / unknown")}
                              </span>
                              {tool.isOverride ? (
                                <span className="rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[10px] font-medium text-violet-700 dark:border-violet-500/20 dark:bg-violet-500/10 dark:text-violet-300">
                                  {t("Overridden (default {effect})", {
                                    effect: t(effectLabel(tool.defaultEffect)),
                                  })}
                                </span>
                              ) : null}
                            </div>
                            <p className="mt-1 text-[11.5px] leading-5 text-zinc-500 dark:text-zinc-400">
                              {tool.description ?? t("No description provided.")}
                            </p>
                            <p className="mt-1 font-mono text-[10.5px] text-zinc-400 dark:text-zinc-500">
                              {t("Agent tool")}: {tool.agentToolName}
                            </p>
                          </div>
                          <label className="block shrink-0">
                            <span className="mb-1 block text-[10.5px] font-medium text-zinc-500 dark:text-zinc-400">
                              {t("Policy")}
                            </span>
                            <select
                              data-testid="mcp-tool-policy"
                              aria-label={`${t("Policy")} · ${tool.name}`}
                              value={tool.effect}
                              disabled={busy !== null}
                              onChange={(event) =>
                                void handlePolicyChange(
                                  server,
                                  tool.id,
                                  event.target.value as "allow" | "ask" | "deny",
                                )
                              }
                              className="flex h-8 w-28 rounded-lg border border-zinc-200 bg-white px-2 text-[12px] text-zinc-900 outline-none focus:border-violet-400 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100"
                            >
                              <option value="allow">{t("Allow")}</option>
                              <option value="ask">{t("Ask")}</option>
                              <option value="deny">{t("Deny")}</option>
                            </select>
                          </label>
                        </div>
                        <details className="mt-2">
                          <summary className="cursor-pointer text-[10.5px] font-medium text-zinc-500 dark:text-zinc-400">
                            {t("Input schema")}
                          </summary>
                          <pre
                            data-testid="mcp-tool-schema"
                            className="muse-scrollbar mt-1.5 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-white px-2.5 py-1.5 font-mono text-[10.5px] leading-4 text-zinc-600 dark:bg-white/[0.03] dark:text-zinc-300"
                          >
                            {JSON.stringify(tool.inputSchema, null, 2)}
                          </pre>
                        </details>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </article>
          ))
        )}
      </div>
    </section>
  );
}
