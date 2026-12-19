import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  BROWSER_PERMISSION_DEFAULTS,
  type BrowserPermissionEffect,
  type BrowserStateDto,
  type BrowserPermissionKey,
  type BrowserPermissionMatrix,
  type BrowserPermissionsUpdateRequest,
  type ConnectorListResponse,
  type McpServerListResponse,
  type ModelSettingsResponse,
  type PassthroughDomainDto,
  type PermissionOverviewGroup,
  type PermissionPresetValue,
  type StandInTokenDto,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { useI18n } from "../lib/i18n";

export function useBrowserSettings() {
  const { t } = useI18n();
  const [values, setValues] = useState<BrowserPermissionMatrix>(() => ({
    ...BROWSER_PERMISSION_DEFAULTS,
  }));
  const [loading, setLoading] = useState(true);
  const [browser, setBrowser] = useState<BrowserStateDto | null>(null);
  const [clearing, setClearing] = useState(false);
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .browserPermissions()
      .then((result) => {
        if (!cancelled) setValues({ ...result.permissions });
      })
      .catch((error) => {
        if (!cancelled) {
          setNotice({ kind: "error", text: errorMessage(error) });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .browserState()
      .then((result) => {
        if (!cancelled) setBrowser(result.browser);
      })
      .catch(() => {
        if (!cancelled) setBrowser(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const setPermission = useCallback(
    async (key: BrowserPermissionKey, value: BrowserPermissionEffect) => {
      const previous = values[key];
      setValues((current) => ({ ...current, [key]: value }));
      setNotice(null);
      try {
        const patch: BrowserPermissionsUpdateRequest = { [key]: value };
        const result = await api.updateBrowserPermissions(patch);
        setValues({ ...result.permissions });
      } catch (error) {
        setValues((current) => ({ ...current, [key]: previous }));
        setNotice({ kind: "error", text: errorMessage(error) });
      }
    },
    [values],
  );

  const clearCookies = useCallback(async () => {
    if (clearing) return;
    setClearing(true);
    setNotice(null);
    try {
      await api.clearBrowserCookies();
      setNotice({
        kind: "ok",
        text: t("Browser cookies and site storage cleared. Sandbox workspace is untouched."),
      });
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setClearing(false);
    }
  }, [clearing, t]);

  return {
    values,
    setPermission,
    loading,
    browser,
    clearing,
    notice,
    clearCookies,
  };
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
  const [connectorDefault, setConnectorDefault] =
    useState<PermissionPresetValue>("partial");
  const [networkDefault, setNetworkDefault] =
    useState<PermissionPresetValue>("partial");
  const [groups, setGroups] = useState<PermissionOverviewGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [domains, setDomains] = useState<PassthroughDomainDto[]>([]);
  const [domainDraft, setDomainDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  const loadOverview = useCallback(async () => {
    try {
      const result = await api.permissionsOverview();
      setGroups(result.groups);
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const [presets, domainResult, overview] = await Promise.all([
          api.permissionPresets(),
          api.passthroughDomains(),
          api.permissionsOverview(),
        ]);
        if (cancelled) return;
        setConnectorDefault(presets.presets.connectorDefault);
        setNetworkDefault(presets.presets.networkDefault);
        setDomains(domainResult.passthroughDomains);
        setGroups(overview.groups);
      } catch (error) {
        if (!cancelled) {
          setNotice({ kind: "error", text: errorMessage(error) });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const setConnector = useCallback(
    async (value: PermissionPresetValue) => {
      const previous = connectorDefault;
      setConnectorDefault(value);
      setNotice(null);
      try {
        const result = await api.updatePermissionPresets({
          connectorDefault: value,
        });
        setConnectorDefault(result.presets.connectorDefault);
        await loadOverview();
      } catch (error) {
        setConnectorDefault(previous);
        setNotice({ kind: "error", text: errorMessage(error) });
      }
    },
    [connectorDefault, loadOverview],
  );

  const setNetwork = useCallback(
    async (value: PermissionPresetValue) => {
      const previous = networkDefault;
      setNetworkDefault(value);
      setNotice(null);
      try {
        const result = await api.updatePermissionPresets({
          networkDefault: value,
        });
        setNetworkDefault(result.presets.networkDefault);
        await loadOverview();
      } catch (error) {
        setNetworkDefault(previous);
        setNotice({ kind: "error", text: errorMessage(error) });
      }
    },
    [networkDefault, loadOverview],
  );

  const resetDefaults = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const result = await api.resetPermissions();
      setConnectorDefault(result.presets.connectorDefault);
      setNetworkDefault(result.presets.networkDefault);
      await loadOverview();
      const domainResult = await api.passthroughDomains();
      setDomains(domainResult.passthroughDomains);
      setNotice({ kind: "ok", text: t("Approval defaults restored.") });
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }, [busy, loadOverview, t]);

  const addDomain = useCallback(async () => {
    const domain = domainDraft.trim();
    if (!domain || busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const result = await api.createPassthroughDomain({ domain });
      setDomains((current) => [...current, result.passthroughDomain]);
      setDomainDraft("");
      await loadOverview();
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }, [busy, domainDraft, loadOverview]);

  const deleteDomain = useCallback(
    async (id: string) => {
      if (busy) return;
      setBusy(true);
      try {
        await api.deletePassthroughDomain(id);
        setDomains((current) => current.filter((item) => item.id !== id));
        await loadOverview();
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusy(false);
      }
    },
    [busy, loadOverview],
  );

  return {
    connectorDefault,
    networkDefault,
    groups,
    loading,
    advancedOpen,
    setAdvancedOpen,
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
