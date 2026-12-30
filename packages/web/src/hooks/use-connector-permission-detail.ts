import { useCallback, useEffect, useRef, useState } from "react";
import type {
  BrowserPermissionEffect,
  ConnectorAccess,
  McpServerDto,
} from "@muse/shared";
import type {
  ConnectorPermissionTarget,
  PermissionNotice,
} from "../components/settings/permissions/permissions-view-model";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { translateError, useI18n } from "../lib/i18n";

export function useConnectorPermissionDetail(options: {
  target: ConnectorPermissionTarget;
  onMutated: () => Promise<void> | void;
}) {
  const { target, onMutated } = options;
  const targetKind = target.kind;
  const targetId = target.kind === "mcp" ? target.serverId : target.service;
  const targetKey = `${targetKind}:${targetId}`;
  const { t } = useI18n();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [mcpServer, setMcpServer] = useState<McpServerDto | null>(null);
  const [googlePerms, setGooglePerms] = useState<{
    read: BrowserPermissionEffect;
    write: BrowserPermissionEffect;
  } | null>(null);
  const [search, setSearch] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<PermissionNotice | null>(null);

  const mountedRef = useRef(true);
  const targetKeyRef = useRef(targetKey);
  const loadSeqRef = useRef(0);
  const mutationSeqRef = useRef(0);
  const busyRef = useRef(false);

  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    const opTargetKey = targetKey;
    setLoading(true);
    setLoadError(false);
    setNotice(null);
    try {
      if (targetKind === "mcp") {
        const result = await api.mcpServers();
        if (
          !mountedRef.current ||
          seq !== loadSeqRef.current ||
          targetKeyRef.current !== opTargetKey
        ) {
          return;
        }
        const matched =
          result.servers.find((item) => item.id === targetId) ?? null;
        setMcpServer(matched);
        setGooglePerms(null);
      } else {
        const result = await api.connectors();
        if (
          !mountedRef.current ||
          seq !== loadSeqRef.current ||
          targetKeyRef.current !== opTargetKey
        ) {
          return;
        }
        const servicePerms =
          targetId === "gmail"
            ? result.permissions.gmail
            : result.permissions.calendar;
        setGooglePerms(servicePerms);
        setMcpServer(null);
      }
    } catch (error) {
      if (
        !mountedRef.current ||
        seq !== loadSeqRef.current ||
        targetKeyRef.current !== opTargetKey
      ) {
        return;
      }
      setLoadError(true);
      setNotice({ kind: "error", text: translateError(errorMessage(error)) });
    } finally {
      if (
        mountedRef.current &&
        seq === loadSeqRef.current &&
        targetKeyRef.current === opTargetKey
      ) {
        setLoading(false);
      }
    }
  }, [targetId, targetKey, targetKind]);

  useEffect(() => {
    mountedRef.current = true;
    targetKeyRef.current = targetKey;
    mutationSeqRef.current += 1;
    busyRef.current = false;
    setBusyKey(null);
    setSearch("");
    setMcpServer(null);
    setGooglePerms(null);
    setLoadError(false);
    void load();
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
      mutationSeqRef.current += 1;
      busyRef.current = false;
    };
  }, [load, targetKey]);

  const runMutation = useCallback(
    async <T,>(
      key: string,
      execute: () => Promise<T>,
      applyResult: (result: T) => void,
    ) => {
      if (busyRef.current) return;
      const opTargetKey = targetKeyRef.current;
      const mutSeq = ++mutationSeqRef.current;
      // Supersede any older in-flight load so it cannot clobber the mutation.
      loadSeqRef.current += 1;
      busyRef.current = true;
      setBusyKey(key);
      setNotice(null);

      const isCurrent = () =>
        mountedRef.current &&
        targetKeyRef.current === opTargetKey &&
        mutationSeqRef.current === mutSeq;

      try {
        const result = await execute();
        if (isCurrent()) {
          applyResult(result);
        }
        // Always refresh parent overview once the backend write succeeds, even
        // if the user clicked Back while the request was in flight.
        await onMutated();
        if (isCurrent()) {
          setNotice({ kind: "ok", text: t("Saved") });
        }
      } catch (error) {
        if (isCurrent()) {
          setNotice({
            kind: "error",
            text: translateError(errorMessage(error)),
          });
        }
      } finally {
        if (mutationSeqRef.current === mutSeq) {
          busyRef.current = false;
          if (mountedRef.current && targetKeyRef.current === opTargetKey) {
            setBusyKey(null);
          }
        }
      }
    },
    [onMutated, t],
  );

  const updateMcpTool = useCallback(
    async (toolId: string, effect: BrowserPermissionEffect) => {
      if (targetKind !== "mcp") return;
      await runMutation(
        toolId,
        () => api.updateMcpToolPolicy(targetId, toolId, effect),
        (res) => setMcpServer(res.server),
      );
    },
    [runMutation, targetId, targetKind],
  );

  const updateAllMcpTools = useCallback(
    async (effect: BrowserPermissionEffect) => {
      if (targetKind !== "mcp") return;
      await runMutation(
        `bulk:${effect}`,
        () => api.updateMcpServerPolicy(targetId, effect),
        (res) => setMcpServer(res.server),
      );
    },
    [runMutation, targetId, targetKind],
  );

  const updateGoogleAccess = useCallback(
    async (access: ConnectorAccess, effect: BrowserPermissionEffect) => {
      if (targetKind !== "google") return;
      const service = targetId === "gmail" ? "gmail" : "calendar";
      const payload =
        service === "gmail"
          ? { gmail: { [access]: effect } }
          : { calendar: { [access]: effect } };
      await runMutation(
        access,
        () => api.updateConnectorPermissions(payload),
        (res) => setGooglePerms(res.permissions[service]),
      );
    },
    [runMutation, targetId, targetKind],
  );

  return {
    loading,
    loadError,
    mcpServer,
    googlePerms,
    search,
    setSearch,
    busyKey,
    notice,
    reload: load,
    updateMcpTool,
    updateAllMcpTools,
    updateGoogleAccess,
  };
}
