import { AlertBanner } from "../ui/alert-banner";
import { Textarea } from "../ui/textarea";
import { Select } from "../ui/select";
import {
  AlertCircle,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Server,
  Trash2,
  Wrench,
} from "lucide-react";
import type { McpServerDto, McpTransportKind } from "@muse/shared";
import { mcpEffectLabel, useMcpConnectors } from "../../hooks/use-mcp-connectors";
import { translateError, useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Input } from "../ui/input";

function statusBadge(status: McpServerDto["status"]): string {
  switch (status) {
    case "connected":
      return "border-transparent bg-status-success-tint text-text-success";
    case "error":
      return "border-[color-mix(in_srgb,var(--text-destructive)_25%,transparent)] bg-[color-mix(in_srgb,var(--text-destructive)_10%,transparent)] text-text-destructive";
    case "starting":
      return "border-[color-mix(in_srgb,var(--text-warning)_25%,transparent)] bg-[color-mix(in_srgb,var(--text-warning)_10%,transparent)] text-text-warning";
    default:
      return "border-fill-divider bg-fill-secondary text-text-secondary";
  }
}

const effectLabel = mcpEffectLabel;

function effectBadge(effect: "allow" | "ask" | "deny"): string {
  switch (effect) {
    case "allow":
      return "border-transparent bg-status-success-tint text-text-success";
    case "deny":
      return "border-[color-mix(in_srgb,var(--text-destructive)_25%,transparent)] bg-[color-mix(in_srgb,var(--text-destructive)_10%,transparent)] text-text-destructive";
    default:
      return "border-[color-mix(in_srgb,var(--text-warning)_25%,transparent)] bg-[color-mix(in_srgb,var(--text-warning)_10%,transparent)] text-text-warning";
  }
}

export type McpConnectorsController = ReturnType<typeof useMcpConnectors>;

export function McpConnectorPanel({ controller }: { controller?: McpConnectorsController } = {}) {
  return controller ? (
    <McpConnectorPanelView controller={controller} />
  ) : (
    <McpConnectorPanelConnected />
  );
}

function McpConnectorPanelConnected() {
  const controller = useMcpConnectors();
  return <McpConnectorPanelView controller={controller} />;
}

export function McpConnectorPanelView({ controller }: { controller: McpConnectorsController }) {
  const { t } = useI18n();
  const {
    servers,
    loading,
    busy,
    editingId,
    notice,
    name,
    setName,
    transport,
    setTransport,
    url,
    setUrl,
    headersText,
    setHeadersText,
    command,
    setCommand,
    argsText,
    setArgsText,
    envText,
    setEnvText,
    load,
    beginEdit,
    cancelEdit,
    handleCreate,
    handleUpdate,
    handleTest,
    handleToggle,
    handleRefresh,
    handleDelete,
    handlePolicyChange,
  } = controller;

  return (
    <section
      data-testid="mcp-connector-panel"
      aria-labelledby="mcp-connector-heading"
      className="mt-10"
    >
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-text-tertiary">
            {t("Generic MCP Connector")}
          </p>
          <h2
            id="mcp-connector-heading"
            className="mt-1 text-[22px] font-semibold tracking-[-0.03em] text-text-primary"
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
          <RefreshCw className="size-3.5" />
          {t("Refresh")}
        </Button>
      </div>
      <p className="mt-2 max-w-2xl text-[13.5px] leading-6 text-text-secondary">
        {t(
          "Connect remote HTTP/SSE MCP servers or Control Plane-hosted local stdio MCP processes. Credentials are encrypted into the Vault and never enter the Sandbox. Every discovered tool is registered into the Agent orchestrator and governed by Sentinel.",
        )}
      </p>

      {notice ? (
        <AlertBanner tone={notice.kind} testId="mcp-notice">
          {t(notice.text)}
        </AlertBanner>
      ) : null}

      <form
        data-testid="mcp-server-form"
        data-editing={editingId ? "true" : "false"}
        onSubmit={editingId ? handleUpdate : handleCreate}
        className="mt-6 rounded-2xl border border-fill-divider bg-fill-primary p-4 shadow-sm backdrop-blur"
      >
        <div className="flex items-center gap-2">
          <Plus className="size-3.5 text-text-tertiary" />
          <h3 className="text-[12.5px] font-semibold text-text-primary">
            {t(editingId ? "Edit MCP server" : "Add MCP server")}
          </h3>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-[11px] font-medium text-text-secondary">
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
            <span className="mb-1 block text-[11px] font-medium text-text-secondary">
              {t("Transport")}
            </span>
            <Select
              data-testid="mcp-transport-select"
              aria-label={t("MCP transport")}
              value={transport}
              onChange={(event) => setTransport(event.target.value as McpTransportKind)}
              className="flex h-9 w-full rounded-xl border border-fill-divider bg-fill-primary px-3 text-sm text-text-primary outline-none focus:border-accent focus:ring-2 focus:ring-accent/25"
            >
              <option value="http">{t("Remote HTTP (Streamable HTTP)")}</option>
              <option value="sse">{t("Remote HTTP/SSE (legacy SSE)")}</option>
              <option value="stdio">{t("Local stdio (Control Plane managed)")}</option>
            </Select>
          </label>
          {transport === "stdio" ? (
            <>
              <label className="block">
                <span className="mb-1 block text-[11px] font-medium text-text-secondary">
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
                <span className="mb-1 block text-[11px] font-medium text-text-secondary">
                  {t("Arguments (one per line or JSON array)")}
                </span>
                <Textarea
                  data-testid="mcp-args-input"
                  aria-label={t("MCP stdio arguments")}
                  value={argsText}
                  onChange={(event) => setArgsText(event.target.value)}
                  rows={2}
                  placeholder="/path/to/mcp-server.mjs"
                  className="muse-scrollbar w-full rounded-xl border border-fill-divider bg-fill-primary px-3 py-2 font-mono text-[12px] text-text-primary outline-none focus:border-accent focus:ring-2 focus:ring-accent/25"
                />
              </label>
              <label className="block sm:col-span-2">
                <span className="mb-1 block text-[11px] font-medium text-text-secondary">
                  {t("Environment secrets (KEY=VALUE per line, encrypted in Vault)")}
                </span>
                <Textarea
                  data-testid="mcp-env-input"
                  aria-label={t("MCP stdio environment")}
                  value={envText}
                  onChange={(event) => setEnvText(event.target.value)}
                  rows={2}
                  placeholder="MCP_API_TOKEN=secret-value"
                  className="muse-scrollbar w-full rounded-xl border border-fill-divider bg-fill-primary px-3 py-2 font-mono text-[12px] text-text-primary outline-none focus:border-accent focus:ring-2 focus:ring-accent/25"
                />
              </label>
            </>
          ) : (
            <>
              <label className="block">
                <span className="mb-1 block text-[11px] font-medium text-text-secondary">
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
                <span className="mb-1 block text-[11px] font-medium text-text-secondary">
                  {t("Auth headers (Name: Value per line, encrypted in Vault)")}
                </span>
                <Textarea
                  data-testid="mcp-headers-input"
                  aria-label={t("MCP auth headers")}
                  value={headersText}
                  onChange={(event) => setHeadersText(event.target.value)}
                  rows={2}
                  placeholder="Authorization: Bearer secret-token"
                  className="muse-scrollbar w-full rounded-xl border border-fill-divider bg-fill-primary px-3 py-2 font-mono text-[12px] text-text-primary outline-none focus:border-accent focus:ring-2 focus:ring-accent/25"
                />
              </label>
            </>
          )}
        </div>
        <div className="mt-3 flex items-center justify-end gap-2">
          {editingId ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-testid="mcp-edit-cancel"
              disabled={busy !== null}
              onClick={cancelEdit}
              className="h-8 rounded-lg"
            >
              {t("Cancel")}
            </Button>
          ) : null}
          <Button
            type="submit"
            size="sm"
            data-testid="mcp-submit"
            disabled={busy !== null}
            className="h-8 rounded-lg"
          >
            {t(editingId ? "Save changes" : "Add MCP server")}
          </Button>
        </div>
      </form>

      <div data-testid="mcp-server-list" className="mt-5 flex flex-col gap-3">
        {loading ? (
          <p className="text-xs text-text-tertiary">{t("Loading MCP servers…")}</p>
        ) : servers.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-fill-divider px-4 py-5 text-[12.5px] text-text-tertiary">
            {t(
              "No MCP servers configured yet. Add a remote HTTP/SSE endpoint or a local stdio MCP process above.",
            )}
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
                "rounded-2xl border border-fill-divider bg-fill-primary p-4 shadow-sm backdrop-blur",
                !server.enabled && "opacity-75",
              )}
            >
              <div className="flex flex-wrap items-start gap-2">
                <span className="inline-flex size-8 items-center justify-center rounded-xl border border-fill-divider bg-fill-primary text-text-secondary">
                  <Server className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="truncate text-[14px] font-semibold text-text-primary">
                      {server.name}
                    </h3>
                    <span className="rounded-full border border-fill-divider px-2 py-0.5 font-mono text-[10px] uppercase text-text-secondary">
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
                      <span className="rounded-full border border-fill-divider px-2 py-0.5 text-[10px] font-medium text-text-secondary">
                        {t("Disabled")}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 break-all font-mono text-[11px] text-text-secondary">
                    {server.transport === "stdio"
                      ? [server.command, ...server.args].filter(Boolean).join(" ")
                      : server.url}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10.5px] text-text-tertiary">
                    {server.serverName ? (
                      <span>
                        {server.serverName}
                        {server.serverVersion ? ` v${server.serverVersion}` : ""}
                      </span>
                    ) : null}
                    {server.protocolVersion ? (
                      <span>
                        {t("protocol")} {server.protocolVersion}
                      </span>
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
                      <span>
                        {t("restarts")}: {server.restartCount}
                      </span>
                    ) : null}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid="mcp-server-edit"
                    disabled={busy !== null}
                    onClick={() => beginEdit(server)}
                    className="h-8 rounded-lg"
                  >
                    <Pencil className="size-3.5" />
                    {t("Edit")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid="mcp-server-test"
                    disabled={busy !== null}
                    onClick={() => void handleTest(server)}
                    className="h-8 rounded-lg"
                  >
                    <RefreshCw className="size-3.5" />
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
                      <Pause className="size-3.5" />
                    ) : (
                      <Play className="size-3.5" />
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
                    className="h-8 rounded-lg text-text-destructive"
                  >
                    <Trash2 className="size-3.5" />
                    {t("Remove")}
                  </Button>
                </div>
              </div>

              {server.lastError ? (
                <p
                  role="alert"
                  data-testid="mcp-server-error"
                  className="mt-3 flex items-start gap-2 rounded-xl border border-[color-mix(in_srgb,var(--text-destructive)_25%,transparent)] bg-[color-mix(in_srgb,var(--text-destructive)_10%,transparent)] px-3 py-2 text-[11.5px] text-text-destructive"
                >
                  <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                  {translateError(server.lastError)}
                </p>
              ) : null}

              <div className="mt-4">
                <div className="flex items-center gap-2">
                  <Wrench className="size-3.5 text-text-tertiary" />
                  <h4 className="text-[11.5px] font-semibold uppercase tracking-[0.12em] text-text-secondary">
                    {t("Tool policy matrix")}
                  </h4>
                  <span className="ml-auto text-[10.5px] text-text-tertiary">
                    {t("{count} tool(s)", { count: server.tools.length })}
                  </span>
                </div>
                {server.tools.length === 0 ? (
                  <p className="mt-2 rounded-xl border border-dashed border-fill-divider px-3 py-3 text-[11.5px] text-text-tertiary">
                    {t(
                      "No tools discovered. Test the connection or refresh after enabling this server.",
                    )}
                  </p>
                ) : (
                  <div className="mt-2 flex flex-col gap-2">
                    {server.tools.map((tool) => (
                      <div
                        key={tool.id}
                        data-testid="mcp-tool-row"
                        data-tool-name={tool.name}
                        data-effect={tool.effect}
                        className="rounded-xl border border-fill-divider bg-fill-secondary p-3"
                      >
                        <div className="flex flex-wrap items-start gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <code className="text-[12px] font-semibold text-text-primary">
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
                              <span className="rounded-full border border-fill-divider px-2 py-0.5 text-[10px] text-text-secondary">
                                {t(tool.readOnly ? "Read-only hint" : "Write / unknown")}
                              </span>
                              {tool.isOverride ? (
                                <span className="rounded-full border border-accent bg-accent-soft px-2 py-0.5 text-[10px] font-medium text-accent">
                                  {t("Overridden (default {effect})", {
                                    effect: t(effectLabel(tool.defaultEffect)),
                                  })}
                                </span>
                              ) : null}
                            </div>
                            <p className="mt-1 text-[11.5px] leading-5 text-text-secondary">
                              {tool.description ?? t("No description provided.")}
                            </p>
                            <p className="mt-1 font-mono text-[10.5px] text-text-tertiary">
                              {t("Agent tool")}: {tool.agentToolName}
                            </p>
                          </div>
                          <label className="block shrink-0">
                            <span className="mb-1 block text-[10.5px] font-medium text-text-secondary">
                              {t("Policy")}
                            </span>
                            <Select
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
                              className="flex h-8 w-28 rounded-lg border border-fill-divider bg-fill-primary px-2 text-[12px] text-text-primary outline-none focus:border-accent"
                            >
                              <option value="allow">{t("Allow")}</option>
                              <option value="ask">{t("Ask")}</option>
                              <option value="deny">{t("Deny")}</option>
                            </Select>
                          </label>
                        </div>
                        <details className="mt-2">
                          <summary className="cursor-pointer text-[10.5px] font-medium text-text-secondary">
                            {t("Input schema")}
                          </summary>
                          <pre
                            data-testid="mcp-tool-schema"
                            className="muse-scrollbar mt-1.5 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-fill-primary px-2.5 py-1.5 font-mono text-[10.5px] leading-4 text-text-secondary"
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
