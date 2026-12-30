import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { McpServerDto, McpTransportKind } from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { translateError, useI18n } from "../lib/i18n";
import {
  buildMcpServerCreateRequest,
  buildMcpServerUpdateRequest,
  validateMcpServerDraft,
} from "../lib/mcp-connector-draft";
import {
  formatMcpCreateNotice,
  formatMcpDeleteNotice,
  formatMcpPolicyNotice,
  formatMcpRefreshNotice,
  formatMcpTestNotice,
  formatMcpToggleNotice,
  formatMcpUpdateNotice,
  removeMcpServerFromList,
  upsertMcpServerList,
  type McpConnectorNotice,
} from "../lib/mcp-connector-status";

export {
  parseMcpArgsInput as parseArgsInput,
  parseMcpEnvInput as parseEnvInput,
  parseMcpHeadersInput as parseHeadersInput,
} from "../lib/mcp-connector-draft";
export { mcpEffectLabel } from "../lib/mcp-connector-status";

export function useMcpConnectors() {
  const { t } = useI18n();
  const [servers, setServers] = useState<McpServerDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<McpConnectorNotice | null>(null);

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

  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const busyRef = useRef<string | null>(null);
  const editingIdRef = useRef<string | null>(null);
  editingIdRef.current = editingId;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
    };
  }, []);

  const setHeadersText = useCallback((value: string) => {
    setHeadersTextState(value);
    if (value.trim().length > 0) setClearHeaders(false);
  }, []);
  const setEnvText = useCallback((value: string) => {
    setEnvTextState(value);
    if (value.trim().length > 0) setClearEnv(false);
  }, []);
  const load = useCallback(async () => {
    const requestId = ++loadSeqRef.current;
    try {
      const result = await api.mcpServers();
      if (!mountedRef.current || requestId !== loadSeqRef.current) return;
      setServers(result.servers);
    } catch (error) {
      if (!mountedRef.current || requestId !== loadSeqRef.current) return;
      setNotice({ kind: "error", text: translateError(errorMessage(error)) });
    } finally {
      if (mountedRef.current && requestId === loadSeqRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  const upsertServer = useCallback((server: McpServerDto) => {
    loadSeqRef.current += 1;
    setServers((current) => upsertMcpServerList(current, server));
  }, []);
  const resetForm = useCallback(() => {
    setName(""); setTransport("http"); setUrl(""); setHeadersTextState("");
    setCommand(""); setArgsText(""); setEnvTextState("");
    setEditingHeaderNames([]); setEditingEnvNames([]);
    setClearHeaders(false); setClearEnv(false);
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

  const runMutation = useCallback(
    async (busyKey: string, task: () => Promise<void>) => {
      if (busyRef.current) return;
      busyRef.current = busyKey;
      setBusy(busyKey);
      setNotice(null);
      try {
        await task();
      } catch (error) {
        if (mountedRef.current) {
          setNotice({ kind: "error", text: translateError(errorMessage(error)) });
        }
      } finally {
        busyRef.current = null;
        if (mountedRef.current) setBusy(null);
      }
    },
    [],
  );

  const handleCreate = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (busyRef.current) return;
      const validation = validateMcpServerDraft(
        { name, transport, url, headersText, command, argsText, envText, clearHeaders, clearEnv },
        t,
      );
      if (!validation.ok) {
        setNotice({ kind: "error", text: validation.errorText });
        return;
      }
      await runMutation("create", async () => {
        const result = await api.createMcpServer(buildMcpServerCreateRequest(validation));
        if (!mountedRef.current) return;
        upsertServer(result.server);
        resetForm();
        setNotice(formatMcpCreateNotice(result.server, t));
      });
    },
    [argsText, clearEnv, clearHeaders, command, envText, headersText, name, resetForm, runMutation, t, transport, upsertServer, url],
  );

  const handleUpdate = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (busyRef.current || !editingId) return;
      const validation = validateMcpServerDraft(
        { editingId, name, transport, url, headersText, command, argsText, envText, clearHeaders, clearEnv },
        t,
      );
      if (!validation.ok) {
        setNotice({ kind: "error", text: validation.errorText });
        return;
      }
      await runMutation("update", async () => {
        const result = await api.updateMcpServer(editingId, buildMcpServerUpdateRequest(validation));
        if (!mountedRef.current) return;
        upsertServer(result.server);
        setEditingId(null);
        resetForm();
        setNotice(formatMcpUpdateNotice(result.server, t));
      });
    },
    [argsText, clearEnv, clearHeaders, command, editingId, envText, headersText, name, resetForm, runMutation, t, transport, upsertServer, url],
  );

  const handleTest = useCallback(
    (server: McpServerDto) =>
      runMutation(`test:${server.id}`, async () => {
        const result = await api.testMcpServer(server.id);
        if (!mountedRef.current) return;
        upsertServer(result.server);
        setNotice(formatMcpTestNotice(result, t));
      }),
    [runMutation, t, upsertServer],
  );

  const handleToggle = useCallback(
    (server: McpServerDto) =>
      runMutation(`toggle:${server.id}`, async () => {
        const result = server.enabled
          ? await api.disableMcpServer(server.id)
          : await api.enableMcpServer(server.id);
        if (!mountedRef.current) return;
        upsertServer(result.server);
        setNotice(formatMcpToggleNotice(result.server, t));
      }),
    [runMutation, t, upsertServer],
  );

  const handleRefresh = useCallback(
    (server: McpServerDto) =>
      runMutation(`refresh:${server.id}`, async () => {
        const result = await api.refreshMcpServer(server.id);
        if (!mountedRef.current) return;
        upsertServer(result.server);
        setNotice(formatMcpRefreshNotice(result.server, t));
      }),
    [runMutation, t, upsertServer],
  );

  const handleDelete = useCallback(
    (server: McpServerDto) =>
      runMutation(`delete:${server.id}`, async () => {
        await api.deleteMcpServer(server.id);
        if (!mountedRef.current) return;
        loadSeqRef.current += 1;
        setServers((current) => removeMcpServerFromList(current, server.id));
        if (editingIdRef.current === server.id) {
          setEditingId(null);
          resetForm();
        }
        setNotice(formatMcpDeleteNotice(server.name, t));
      }),
    [resetForm, runMutation, t],
  );

  const handlePolicyChange = useCallback(
    (server: McpServerDto, toolRef: string, effect: "allow" | "ask" | "deny") =>
      runMutation(`policy:${server.id}:${toolRef}`, async () => {
        const result = await api.updateMcpToolPolicy(server.id, toolRef, effect);
        if (!mountedRef.current) return;
        upsertServer(result.server);
        setNotice(formatMcpPolicyNotice(result.tool, t));
      }),
    [runMutation, t, upsertServer],
  );

  return {
    servers, loading, busy, editingId, notice,
    name, setName, transport, setTransport, url, setUrl,
    headersText, setHeadersText, command, setCommand,
    argsText, setArgsText, envText, setEnvText,
    editingHeaderNames, editingEnvNames,
    clearHeaders, setClearHeaders, clearEnv, setClearEnv,
    load, beginEdit, cancelEdit,
    handleCreate, handleUpdate, handleTest, handleToggle,
    handleRefresh, handleDelete, handlePolicyChange,
  };
}
