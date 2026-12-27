import {
  AlertCircle,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  Server,
  Trash2,
} from "lucide-react";
import type { McpServerDto } from "@muse/shared";
import { translateError, useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Badge, type BadgeTone } from "../ui/badge";
import { Button } from "../ui/button";
import {
  McpToolPolicyMatrix,
  type McpPolicyChangeHandler,
} from "./mcp-tool-policy-matrix";

function statusBadgeTone(status: McpServerDto["status"]): BadgeTone {
  switch (status) {
    case "connected":
      return "success";
    case "error":
      return "danger";
    case "starting":
      return "warning";
    default:
      return "neutral";
  }
}

export interface McpServerCardProps {
  server: McpServerDto;
  busy: string | null;
  onEdit: (server: McpServerDto) => void;
  onTest: (server: McpServerDto) => void | Promise<void>;
  onRefresh: (server: McpServerDto) => void | Promise<void>;
  onToggle: (server: McpServerDto) => void | Promise<void>;
  onDelete: (server: McpServerDto) => void | Promise<void>;
  onPolicyChange: McpPolicyChangeHandler;
}

export function McpServerCard({
  server,
  busy,
  onEdit,
  onTest,
  onRefresh,
  onToggle,
  onDelete,
  onPolicyChange,
}: McpServerCardProps) {
  const { t } = useI18n();

  return (
    <article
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
            <Badge
              data-testid="mcp-server-transport-badge"
              tone="outline"
              framed
              className="font-mono uppercase"
            >
              {server.transport}
            </Badge>
            <Badge
              data-testid="mcp-server-status-badge"
              tone={statusBadgeTone(server.status)}
              framed
              className="uppercase"
            >
              {t(server.status)}
            </Badge>
            {!server.enabled ? (
              <Badge data-testid="mcp-server-disabled-badge" tone="warning" framed>
                {t("Disabled")}
              </Badge>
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
            onClick={() => onEdit(server)}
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
            onClick={() => void onTest(server)}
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
            onClick={() => void onRefresh(server)}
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
            onClick={() => void onToggle(server)}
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
            onClick={() => void onDelete(server)}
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

      <McpToolPolicyMatrix
        server={server}
        busy={busy}
        onPolicyChange={onPolicyChange}
      />
    </article>
  );
}
