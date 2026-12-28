import type { McpServerDto, McpServerTestResponse } from "@muse/shared";
import { translateError, type Translate } from "./i18n";

export interface McpConnectorNotice {
  kind: "ok" | "error";
  text: string;
}

export function mcpEffectLabel(effect: "allow" | "ask" | "deny"): string {
  return effect === "allow" ? "Allow" : effect === "ask" ? "Ask" : "Deny";
}

export function upsertMcpServerList(
  servers: McpServerDto[],
  server: McpServerDto,
): McpServerDto[] {
  const exists = servers.some((item) => item.id === server.id);
  return exists
    ? servers.map((item) => (item.id === server.id ? server : item))
    : [server, ...servers];
}

export function removeMcpServerFromList(
  servers: McpServerDto[],
  serverId: string,
): McpServerDto[] {
  return servers.filter((item) => item.id !== serverId);
}

export function formatMcpCreateNotice(
  server: McpServerDto,
  t: Translate,
): McpConnectorNotice {
  return {
    kind: server.status === "connected" ? "ok" : "error",
    text:
      server.status === "connected"
        ? t('MCP server "{name}" connected with {count} discovered tool(s).', {
            name: server.name,
            count: server.tools.length,
          })
        : t('MCP server "{name}" saved but connection failed: {error}', {
            name: server.name,
            error: server.lastError
              ? translateError(server.lastError)
              : t("unknown error"),
          }),
  };
}

export function formatMcpUpdateNotice(
  server: McpServerDto,
  t: Translate,
): McpConnectorNotice {
  return {
    kind: "ok",
    text: t('MCP server "{name}" updated.', { name: server.name }),
  };
}

export function formatMcpTestNotice(
  result: Pick<McpServerTestResponse, "ok" | "tools" | "error">,
  t: Translate,
): McpConnectorNotice {
  return {
    kind: result.ok ? "ok" : "error",
    text: result.ok
      ? t("Connection test succeeded · {count} tool(s) discovered.", {
          count: result.tools.length,
        })
      : t("Connection test failed: {error}", {
          error: result.error
            ? translateError(result.error)
            : t("unknown error"),
        }),
  };
}

export function formatMcpToggleNotice(
  server: McpServerDto,
  t: Translate,
): McpConnectorNotice {
  return {
    kind: "ok",
    text: server.enabled
      ? t('MCP server "{name}" enabled.', { name: server.name })
      : t('MCP server "{name}" disabled and its tools unregistered.', {
          name: server.name,
        }),
  };
}

export function formatMcpRefreshNotice(
  server: McpServerDto,
  t: Translate,
): McpConnectorNotice {
  return {
    kind: server.status === "connected" ? "ok" : "error",
    text:
      server.status === "connected"
        ? t('MCP server "{name}" refreshed with {count} tool(s).', {
            name: server.name,
            count: server.tools.length,
          })
        : t('MCP server "{name}" refresh failed: {error}', {
            name: server.name,
            error: server.lastError
              ? translateError(server.lastError)
              : t("unknown error"),
          }),
  };
}

export function formatMcpDeleteNotice(
  serverName: string,
  t: Translate,
): McpConnectorNotice {
  return {
    kind: "ok",
    text: t('MCP server "{name}" removed and its Vault secrets deleted.', {
      name: serverName,
    }),
  };
}

export function formatMcpPolicyNotice(
  tool: { name: string; effect: "allow" | "ask" | "deny" },
  t: Translate,
): McpConnectorNotice {
  const effectText =
    tool.effect === "allow"
      ? t("Allow")
      : tool.effect === "ask"
        ? t("Ask")
        : t("Deny");
  return {
    kind: "ok",
    text: t("Policy for {tool} set to {effect}.", {
      tool: tool.name,
      effect: effectText,
    }),
  };
}
