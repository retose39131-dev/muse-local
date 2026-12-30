import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type {
  ConnectorListResponse,
  McpServerListResponse,
  ModelSettingsResponse,
  StandInTokenDto,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { translateError, useI18n } from "../lib/i18n";

export function useVaultSettings() {
  const { t } = useI18n();
  const [models, setModels] = useState<ModelSettingsResponse | null>(null);
  const [connectors, setConnectors] = useState<ConnectorListResponse | null>(
    null,
  );
  const [mcp, setMcp] = useState<McpServerListResponse | null>(null);
  const [tokens, setTokens] = useState<StandInTokenDto[]>([]);
  const [label, setLabel] = useState("");
  const [hosts, setHosts] = useState("");
  const [scope, setScope] = useState("vault");
  const [vaultName, setVaultName] = useState("");
  const [busy, setBusy] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);
  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const tokensSeqRef = useRef(0);
  const createdTokensRef = useRef<StandInTokenDto[]>([]);
  const deletedTokenIdsRef = useRef<Set<string>>(new Set());
  const busyRef = useRef(false);

  const load = useCallback(async () => {
    const requestId = ++loadSeqRef.current;
    try {
      const [modelResult, connectorResult, mcpResult, tokenResult] =
        await Promise.all([
          api.modelSettings(),
          api.connectors(),
          api.mcpServers(),
          api.standInTokens(),
        ]);
      if (!mountedRef.current || requestId !== loadSeqRef.current) return;
      setModels(modelResult);
      setConnectors(connectorResult);
      setMcp(mcpResult);
      if (tokensSeqRef.current === 0) {
        setTokens(tokenResult.standInTokens);
      } else {
        const deleted = deletedTokenIdsRef.current;
        const base = tokenResult.standInTokens.filter(
          (item) => !deleted.has(item.id),
        );
        const seen = new Set(base.map((item) => item.id));
        const extra = createdTokensRef.current.filter(
          (item) => !deleted.has(item.id) && !seen.has(item.id),
        );
        setTokens([...base, ...extra]);
      }
    } catch (error) {
      if (
        !mountedRef.current ||
        requestId !== loadSeqRef.current ||
        tokensSeqRef.current > 0
      ) {
        return;
      }
      setNotice({ kind: "error", text: translateError(errorMessage(error)) });
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void load();
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
    };
  }, [load]);

  const createToken = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (busyRef.current) return false;
      const allowedHosts = hosts
        .split(/[\n,]/)
        .map((value) => value.trim())
        .filter(Boolean);
      if (
        !label.trim() ||
        allowedHosts.length === 0 ||
        !scope.trim() ||
        !vaultName.trim()
      ) {
        setNotice({
          kind: "error",
          text: t("Label, host, Vault scope and secret name are required."),
        });
        return false;
      }
      busyRef.current = true;
      setBusy(true);
      setNotice(null);
      try {
        const result = await api.createStandInToken({
          label: label.trim(),
          allowedHosts,
          vaultScope: scope.trim(),
          vaultName: vaultName.trim(),
        });
        if (!mountedRef.current) return false;
        tokensSeqRef.current += 1;
        const { token: _secretToken, ...createdMeta } = result.standInToken;
        createdTokensRef.current = [...createdTokensRef.current, createdMeta];
        setTokens((current) => [...current, createdMeta]);
        setLabel("");
        setHosts("");
        setVaultName("");
        setNotice({
          kind: "ok",
          text: t(
            "Stand-in Token created ({prefix}…). Copy it now; only the hash is stored.",
            { prefix: result.standInToken.tokenPrefix },
          ),
        });
        return true;
      } catch (error) {
        if (!mountedRef.current) return false;
        setNotice({ kind: "error", text: translateError(errorMessage(error)) });
        return false;
      } finally {
        busyRef.current = false;
        if (mountedRef.current) setBusy(false);
      }
    },
    [hosts, label, scope, t, vaultName],
  );

  const deleteToken = useCallback(
    async (token: StandInTokenDto) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      setDeletingId(token.id);
      setNotice(null);
      try {
        await api.deleteStandInToken(token.id);
        if (!mountedRef.current) return;
        tokensSeqRef.current += 1;
        deletedTokenIdsRef.current.add(token.id);
        createdTokensRef.current = createdTokensRef.current.filter(
          (item) => item.id !== token.id,
        );
        setTokens((current) => current.filter((item) => item.id !== token.id));
        setNotice({ kind: "ok", text: t("Stand-in Token removed.") });
      } catch (error) {
        if (!mountedRef.current) return;
        setNotice({ kind: "error", text: translateError(errorMessage(error)) });
      } finally {
        busyRef.current = false;
        if (mountedRef.current) {
          setBusy(false);
          setDeletingId(null);
        }
      }
    },
    [t],
  );

  const maskedKeys = useMemo(() => {
    if (!models) return [];
    return models.providers.map((provider) => ({
      id: provider.id,
      label: provider.label,
      masked: provider.keyMasked,
      configured: provider.configured,
    }));
  }, [models]);

  return {
    connectors,
    mcp,
    tokens,
    label,
    setLabel,
    hosts,
    setHosts,
    scope,
    setScope,
    vaultName,
    setVaultName,
    busy,
    deletingId,
    notice,
    setNotice,
    createToken,
    deleteToken,
    maskedKeys,
  };
}
