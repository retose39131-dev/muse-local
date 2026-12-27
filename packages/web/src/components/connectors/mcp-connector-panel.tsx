import { RefreshCw } from "lucide-react";
import { useMcpConnectors } from "../../hooks/use-mcp-connectors";
import { useI18n } from "../../lib/i18n";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import { McpServerCard } from "./mcp-server-card";
import { McpServerForm } from "./mcp-server-form";

export type McpConnectorsController = ReturnType<typeof useMcpConnectors>;

export function McpConnectorPanel({
  controller,
}: { controller?: McpConnectorsController } = {}) {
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

export function McpConnectorPanelView({
  controller,
}: {
  controller: McpConnectorsController;
}) {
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

      <McpServerForm
        editingId={editingId}
        busy={busy}
        name={name}
        onNameChange={setName}
        transport={transport}
        onTransportChange={setTransport}
        url={url}
        onUrlChange={setUrl}
        headersText={headersText}
        onHeadersTextChange={setHeadersText}
        command={command}
        onCommandChange={setCommand}
        argsText={argsText}
        onArgsTextChange={setArgsText}
        envText={envText}
        onEnvTextChange={setEnvText}
        onSubmit={editingId ? handleUpdate : handleCreate}
        onCancelEdit={cancelEdit}
      />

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
            <McpServerCard
              key={server.id}
              server={server}
              busy={busy}
              onEdit={beginEdit}
              onTest={handleTest}
              onRefresh={handleRefresh}
              onToggle={handleToggle}
              onDelete={handleDelete}
              onPolicyChange={handlePolicyChange}
            />
          ))
        )}
      </div>
    </section>
  );
}
