import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { McpServerDto, McpTransportKind } from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { translateError, useI18n } from "../lib/i18n";
import {
  buildMcpServerCreateRequest,
  buildMcpServerUpdateRequest,
  validateMcpServerDraft,
} from "../lib/mcp-connector-draft";

export {
  parseMcpArgsInput as parseArgsInput,
  parseMcpEnvInput as parseEnvInput,
  parseMcpHeadersInput as parseHeadersInput,
} from "../lib/mcp-connector-draft";

export function mcpEffectLabel(effect: "allow" | "ask" | "deny"): string {
  return effect === "allow" ? "Allow" : effect === "ask" ? "Ask" : "Deny";
}

export function useMcpConnectors() {
  const { t } = useI18n();
  const [servers, setServers] = useState<McpServerDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  const [name, setName] = useState("");
  const [transport, setTransport] = useState<McpTransportKind>("http");
  const [url, setUrl] = useState("");
  const [headersText, setHeadersTextState] = useState("");
  const [command, setCommand] = useState("");
  const [argsText, setArgsText] = useState("");
  const [envText, setEnvTextState] = useState("");
  const [editingHeaderNames, setEditingHeaderNames] = useState<string[]>([]);
  const [editingEnvNames, setEditingEnvNames] = useState<string[]>([]);
  const [clearHeaders, setClearHeaders] = useState(false);
  const [clearEnv, setClearEnv] = useState(false);

  const setHeadersText = useCallback((value: string) => {
    setHeadersTextState(value);
    if (value.trim().length > 0) setClearHeaders(false);
  }, []);

  const setEnvText = useCallback((value: string) => {
    setEnvTextState(value);
    if (value.trim().length > 0) setClearEnv(false);
  }, []);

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

  const upsertServer = useCallback((server: McpServerDto) => {
    setServers((current) => {
      const exists = current.some((item) => item.id === server.id);
      return exists
        ? current.map((item) => (item.id === server.id ? server : item))
        : [server, ...current];
    });
  }, []);

  const resetForm = useCallback(() => {
    setName("");
    setTransport("http");
    setUrl("");
    setHeadersTextState("");
    setCommand("");
    setArgsText("");
    setEnvTextState("");
    setEditingHeaderNames([]);
    setEditingEnvNames([]);
    setClearHeaders(false);
    setClearEnv(false);
  }, []);

  const beginEdit = useCallback((server: McpServerDto) => {
    setEditingId(server.id);
    setName(server.name);
    setTransport(server.transport);
    setUrl(server.url ?? "");
    setHeadersTextState("");
    setCommand(server.command ?? "");
    setArgsText(server.args.join("\n"));
    setEnvTextState("");
    setEditingHeaderNames(server.headerNames);
    setEditingEnvNames(server.envNames);
    setClearHeaders(false);
    setClearEnv(false);
    setNotice(null);
  }, []);

  const cancelEdit = useCallback(() => {
    setEditingId(null);
    resetForm();
    setNotice(null);
  }, [resetForm]);

  const handleCreate = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (busy) return;
      const validation = validateMcpServerDraft(
        {
          name,
          transport,
          url,
          headersText,
          command,
          argsText,
          envText,
          clearHeaders,
          clearEnv,
        },
        t,
      );
      if (!validation.ok) {
        setNotice({ kind: "error", text: validation.errorText });
        return;
      }
      setBusy("create");
      setNotice(null);
      try {
        const result = await api.createMcpServer(
          buildMcpServerCreateRequest(validation),
        );
        upsertServer(result.server);
        resetForm();
        setNotice({
          kind: result.server.status === "connected" ? "ok" : "error",
          text:
            result.server.status === "connected"
              ? t('MCP server "{name}" connected with {count} discovered tool(s).', {
                  name: result.server.name,
                  count: result.server.tools.length,
                })
              : t('MCP server "{name}" saved but connection failed: {error}', {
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
    },
    [
      argsText,
      busy,
      clearEnv,
      clearHeaders,
      command,
      envText,
      headersText,
      name,
      resetForm,
      t,
      transport,
      upsertServer,
      url,
    ],
  );

  const handleUpdate = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (busy || !editingId) return;
      const validation = validateMcpServerDraft(
        {
          editingId,
          name,
          transport,
          url,
          headersText,
          command,
          argsText,
          envText,
          clearHeaders,
          clearEnv,
        },
        t,
      );
      if (!validation.ok) {
        setNotice({ kind: "error", text: validation.errorText });
        return;
      }
      setBusy("update");
      setNotice(null);
      try {
        const result = await api.updateMcpServer(
          editingId,
          buildMcpServerUpdateRequest(validation),
        );
        upsertServer(result.server);
        setEditingId(null);
        resetForm();
        setNotice({
          kind: "ok",
          text: t('MCP server "{name}" updated.', { name: result.server.name }),
        });
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusy(null);
      }
    },
    [
      argsText,
      busy,
      clearEnv,
      clearHeaders,
      command,
      editingId,
      envText,
      headersText,
      name,
      resetForm,
      t,
      transport,
      upsertServer,
      url,
    ],
  );

  const handleTest = useCallback(
    async (server: McpServerDto) => {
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
    },
    [busy, t, upsertServer],
  );

  const handleToggle = useCallback(
    async (server: McpServerDto) => {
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
            ? t('MCP server "{name}" enabled.', { name: result.server.name })
            : t('MCP server "{name}" disabled and its tools unregistered.', {
                name: result.server.name,
              }),
        });
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusy(null);
      }
    },
    [busy, t, upsertServer],
  );

  const handleRefresh = useCallback(
    async (server: McpServerDto) => {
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
              ? t('MCP server "{name}" refreshed with {count} tool(s).', {
                  name: result.server.name,
                  count: result.server.tools.length,
                })
              : t('MCP server "{name}" refresh failed: {error}', {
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
    },
    [busy, t, upsertServer],
  );

  const handleDelete = useCallback(
    async (server: McpServerDto) => {
      if (busy) return;
      setBusy(`delete:${server.id}`);
      setNotice(null);
      try {
        await api.deleteMcpServer(server.id);
        setServers((current) => current.filter((item) => item.id !== server.id));
        setEditingId((current) => (current === server.id ? null : current));
        setNotice({
          kind: "ok",
          text: t('MCP server "{name}" removed and its Vault secrets deleted.', {
            name: server.name,
          }),
        });
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusy(null);
      }
    },
    [busy, t],
  );

  const handlePolicyChange = useCallback(
    async (server: McpServerDto, toolRef: string, effect: "allow" | "ask" | "deny") => {
      if (busy) return;
      setBusy(`policy:${server.id}:${toolRef}`);
      setNotice(null);
      try {
        const result = await api.updateMcpToolPolicy(server.id, toolRef, effect);
        upsertServer(result.server);
        setNotice({
          kind: "ok",
          text: t("Policy for {tool} set to {effect}.", {
            tool: result.tool.name,
            effect: t(mcpEffectLabel(result.tool.effect)),
          }),
        });
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusy(null);
      }
    },
    [busy, t, upsertServer],
  );

  return {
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
    editingHeaderNames,
    editingEnvNames,
    clearHeaders,
    setClearHeaders,
    clearEnv,
    setClearEnv,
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
  };
}
