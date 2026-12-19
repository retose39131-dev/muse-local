import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { McpServerDto, McpTransportKind } from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { translateError, useI18n } from "../lib/i18n";

export function parseHeadersInput(raw: string): Record<string, string> {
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

export function parseEnvInput(raw: string): Record<string, string> {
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
        throw new Error(
          translateError("Environment value for {key} must be a string", {
            key,
          }),
        );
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

export function parseArgsInput(raw: string): string[] {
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
    setHeadersText("");
    setCommand("");
    setArgsText("");
    setEnvText("");
  }, []);

  const beginEdit = useCallback((server: McpServerDto) => {
    setEditingId(server.id);
    setName(server.name);
    setTransport(server.transport);
    setUrl(server.url ?? "");
    setHeadersText("");
    setCommand(server.command ?? "");
    setArgsText(server.args.join("\n"));
    setEnvText("");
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
      setBusy("update");
      setNotice(null);
      try {
        const trimmedName = name.trim();
        if (!trimmedName) {
          throw new Error(translateError("Name is required."));
        }
        const base = { name: trimmedName, transport };
        const payload =
          transport === "stdio"
            ? {
                ...base,
                command: command.trim(),
                args: parseArgsInput(argsText),
                ...(envText.trim() ? { env: parseEnvInput(envText) } : {}),
              }
            : {
                ...base,
                url: url.trim(),
                ...(headersText.trim() ? { headers: parseHeadersInput(headersText) } : {}),
              };
        const result = await api.updateMcpServer(editingId, payload);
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
