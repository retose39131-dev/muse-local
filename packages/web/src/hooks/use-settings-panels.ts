import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import type {
  ConnectorListResponse,
  McpServerListResponse,
  ModelSettingsResponse,
  PassthroughDomainDto,
  StandInTokenDto,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { useI18n } from "../lib/i18n";

function readStored(key: string, fallback: string): string {
  if (typeof window === "undefined") return fallback;
  try {
    return window.localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function storeValue(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // best effort
  }
}

export function useBrowserSettings() {
  const [values, setValues] = useState<Record<string, string>>(() => {
    const raw = readStored("muse.browser.permissions", "");
    if (!raw) return {};
    try {
      return JSON.parse(raw) as Record<string, string>;
    } catch {
      return {};
    }
  });

  const setPermission = useCallback((id: string, value: string) => {
    setValues((current) => {
      const next = { ...current, [id]: value };
      storeValue("muse.browser.permissions", JSON.stringify(next));
      return next;
    });
  }, []);

  return { values, setPermission };
}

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
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  const load = useCallback(async () => {
    try {
      const [modelResult, connectorResult, mcpResult, tokenResult] =
        await Promise.all([
          api.modelSettings(),
          api.connectors(),
          api.mcpServers(),
          api.standInTokens(),
        ]);
      setModels(modelResult);
      setConnectors(connectorResult);
      setMcp(mcpResult);
      setTokens(tokenResult.standInTokens);
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const createToken = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (busy) return;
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
        return;
      }
      setBusy(true);
      setNotice(null);
      try {
        const result = await api.createStandInToken({
          label: label.trim(),
          allowedHosts,
          vaultScope: scope.trim(),
          vaultName: vaultName.trim(),
        });
        setTokens((current) => [...current, result.standInToken]);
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
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusy(false);
      }
    },
    [busy, hosts, label, scope, t, vaultName],
  );

  const deleteToken = useCallback(
    async (token: StandInTokenDto) => {
      if (busy) return;
      setBusy(true);
      try {
        await api.deleteStandInToken(token.id);
        setTokens((current) => current.filter((item) => item.id !== token.id));
        setNotice({ kind: "ok", text: t("Stand-in Token removed.") });
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusy(false);
      }
    },
    [busy, t],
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
    notice,
    createToken,
    deleteToken,
    maskedKeys,
  };
}

export function usePermissionsSettings() {
  const { t } = useI18n();
  const [connectorDefault, setConnectorDefault] = useState<"partial" | "always">(
    () =>
      readStored(
        "muse.permission.connectors",
        "partial",
      ) as "partial" | "always",
  );
  const [networkDefault, setNetworkDefault] = useState<"partial" | "always">(
    () =>
      readStored("muse.permission.network", "partial") as "partial" | "always",
  );
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [proxyEnabled, setProxyEnabled] = useState(true);
  const [caEnabled, setCaEnabled] = useState(true);
  const [domains, setDomains] = useState<PassthroughDomainDto[]>([]);
  const [domainDraft, setDomainDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    api
      .passthroughDomains()
      .then((result) => setDomains(result.passthroughDomains))
      .catch(() => undefined);
  }, []);

  const setConnector = useCallback((value: "partial" | "always") => {
    setConnectorDefault(value);
    storeValue("muse.permission.connectors", value);
  }, []);

  const setNetwork = useCallback((value: "partial" | "always") => {
    setNetworkDefault(value);
    storeValue("muse.permission.network", value);
  }, []);

  const resetDefaults = useCallback(() => {
    setConnector("partial");
    setNetwork("partial");
    setNotice({ kind: "ok", text: t("Approval defaults restored.") });
  }, [setConnector, setNetwork, t]);

  const addDomain = useCallback(async () => {
    const domain = domainDraft.trim();
    if (!domain || busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const result = await api.createPassthroughDomain({ domain });
      setDomains((current) => [...current, result.passthroughDomain]);
      setDomainDraft("");
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }, [busy, domainDraft]);

  const deleteDomain = useCallback(
    async (id: string) => {
      if (busy) return;
      setBusy(true);
      try {
        await api.deletePassthroughDomain(id);
        setDomains((current) => current.filter((item) => item.id !== id));
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusy(false);
      }
    },
    [busy],
  );

  return {
    connectorDefault,
    networkDefault,
    advancedOpen,
    setAdvancedOpen,
    proxyEnabled,
    setProxyEnabled,
    caEnabled,
    setCaEnabled,
    domains,
    domainDraft,
    setDomainDraft,
    busy,
    notice,
    setConnector,
    setNetwork,
    resetDefaults,
    addDomain,
    deleteDomain,
  };
}

export function useConnectorsSettings() {
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState<"available" | "connected">("available");
  const [connectors, setConnectors] = useState<ConnectorListResponse | null>(
    null,
  );
  const [mcp, setMcp] = useState<McpServerListResponse | null>(null);

  const load = useCallback(async () => {
    try {
      const [connectorResult, mcpResult] = await Promise.all([
        api.connectors(),
        api.mcpServers(),
      ]);
      setConnectors(connectorResult);
      setMcp(mcpResult);
    } catch {
      // detailed panels below surface errors
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return { search, setSearch, tab, setTab, connectors, mcp };
}
