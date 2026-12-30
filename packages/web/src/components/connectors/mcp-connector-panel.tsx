import { RefreshCw } from "lucide-react";
import { useMcpConnectors } from "../../hooks/use-mcp-connectors";
import { useI18n } from "../../lib/i18n";
import { AlertBanner } from "../ui/alert-banner";
import { EmptyState } from "../ui/empty-state";
import { IconButton } from "../ui/icon-button";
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

export function McpConnectorPanelView({ controller }: { controller: McpConnectorsController }) {
  const { t } = useI18n();
  const {
    servers, loading, busy, editingId, notice,
    name, setName, transport, setTransport, url, setUrl,
    headersText, setHeadersText, command, setCommand, argsText, setArgsText,
    envText, setEnvText, editingHeaderNames, editingEnvNames,
    clearHeaders, setClearHeaders, clearEnv, setClearEnv,
    load, beginEdit, cancelEdit, handleCreate, handleUpdate,
    handleTest, handleToggle, handleRefresh, handleDelete, handlePolicyChange,
  } = controller;

  return (
    <section
      data-testid="mcp-connector-panel"
      aria-labelledby="mcp-connector-heading"
      className="flex flex-col gap-3"
    >
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2">
          <h2 id="mcp-connector-heading" className="text-subheadline-emphasized text-text-secondary">
            {t("MCP services & tool policy matrix")}
          </h2>
          <IconButton icon={RefreshCw} size={28} variant="plain" label={t("Refresh")} onClick={() => void load()} />
        </div>
        <p className="text-footnote text-text-secondary">
          {t(
            "Connect remote HTTP/SSE MCP servers or Control Plane-hosted local stdio MCP processes. Credentials are encrypted into the Vault and never enter the Sandbox. Every discovered tool is registered into the Agent orchestrator and governed by Sentinel.",
          )}
        </p>
      </div>

      {notice ? <AlertBanner tone={notice.kind} testId="mcp-notice">{notice.text}</AlertBanner> : null}

      <McpServerForm
        editingId={editingId}
        busy={busy}
        form={{
          name, onNameChange: setName, transport, onTransportChange: setTransport,
          url, onUrlChange: setUrl, headersText, onHeadersTextChange: setHeadersText,
          command, onCommandChange: setCommand, argsText, onArgsTextChange: setArgsText,
          envText, onEnvTextChange: setEnvText, editingHeaderNames, editingEnvNames,
          clearHeaders, onClearHeadersChange: setClearHeaders,
          clearEnv, onClearEnvChange: setClearEnv,
        }}
        onSubmit={editingId ? handleUpdate : handleCreate}
        onCancelEdit={cancelEdit}
      />

      <div data-testid="mcp-server-list" className="flex flex-col gap-3">
        {loading ? (
          <p className="text-footnote text-text-secondary">{t("Loading MCP servers…")}</p>
        ) : servers.length === 0 ? (
          <EmptyState
            className="rounded-16 bg-fill-secondary-elevated py-6"
            description={t(
              "No MCP servers configured yet. Add a remote HTTP/SSE endpoint or a local stdio MCP process above.",
            )}
          />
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
