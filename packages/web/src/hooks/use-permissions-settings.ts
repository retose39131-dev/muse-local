import { useCallback, useEffect, useRef, useState } from "react";
import type { PermissionOverviewGroup, PermissionPresetValue } from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { useI18n } from "../lib/i18n";
import { usePassthroughDomains } from "./use-passthrough-domains";

export function usePermissionsSettings() {
  const { t } = useI18n();
  const [connectorDefault, setConnectorDefault] =
    useState<PermissionPresetValue>("partial");
  const [networkDefault, setNetworkDefault] =
    useState<PermissionPresetValue>("partial");
  const [groups, setGroups] = useState<PermissionOverviewGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);
  const mountedRef = useRef(true);
  const busyRef = useRef(false);
  const connectorSeqRef = useRef(0);
  const networkSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadOverview = useCallback(async () => {
    try {
      const result = await api.permissionsOverview();
      if (!mountedRef.current) return;
      setGroups(result.groups);
    } catch (error) {
      if (!mountedRef.current) return;
      setNotice({ kind: "error", text: errorMessage(error) });
    }
  }, []);

  const passthrough = usePassthroughDomains({
    onMutated: loadOverview,
    onNotice: setNotice,
  });
  const { setDomains } = passthrough;

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const [presets, domainResult, overview] = await Promise.all([
          api.permissionPresets(),
          api.passthroughDomains(),
          api.permissionsOverview(),
        ]);
        if (cancelled || !mountedRef.current) return;
        setConnectorDefault(presets.presets.connectorDefault);
        setNetworkDefault(presets.presets.networkDefault);
        setDomains(domainResult.passthroughDomains);
        setGroups(overview.groups);
      } catch (error) {
        if (!cancelled && mountedRef.current) {
          setNotice({ kind: "error", text: errorMessage(error) });
        }
      } finally {
        if (!cancelled && mountedRef.current) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [setDomains]);

  const setConnector = useCallback(
    async (value: PermissionPresetValue) => {
      const seq = ++connectorSeqRef.current;
      const previous = connectorDefault;
      setConnectorDefault(value);
      setNotice(null);
      try {
        const result = await api.updatePermissionPresets({
          connectorDefault: value,
        });
        if (!mountedRef.current || seq !== connectorSeqRef.current) return;
        setConnectorDefault(result.presets.connectorDefault);
        await loadOverview();
      } catch (error) {
        if (!mountedRef.current || seq !== connectorSeqRef.current) return;
        setConnectorDefault(previous);
        setNotice({ kind: "error", text: errorMessage(error) });
      }
    },
    [connectorDefault, loadOverview],
  );

  const setNetwork = useCallback(
    async (value: PermissionPresetValue) => {
      const seq = ++networkSeqRef.current;
      const previous = networkDefault;
      setNetworkDefault(value);
      setNotice(null);
      try {
        const result = await api.updatePermissionPresets({
          networkDefault: value,
        });
        if (!mountedRef.current || seq !== networkSeqRef.current) return;
        setNetworkDefault(result.presets.networkDefault);
        await loadOverview();
      } catch (error) {
        if (!mountedRef.current || seq !== networkSeqRef.current) return;
        setNetworkDefault(previous);
        setNotice({ kind: "error", text: errorMessage(error) });
      }
    },
    [loadOverview, networkDefault],
  );

  const resetDefaults = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setNotice(null);
    try {
      const result = await api.resetPermissions();
      if (!mountedRef.current) return;
      setConnectorDefault(result.presets.connectorDefault);
      setNetworkDefault(result.presets.networkDefault);
      await loadOverview();
      const domainResult = await api.passthroughDomains();
      if (!mountedRef.current) return;
      setDomains(domainResult.passthroughDomains);
      setNotice({ kind: "ok", text: t("Approval defaults restored.") });
    } catch (error) {
      if (!mountedRef.current) return;
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  }, [loadOverview, setDomains, t]);

  return {
    connectorDefault,
    networkDefault,
    groups,
    loading,
    domains: passthrough.domains,
    domainDraft: passthrough.domainDraft,
    setDomainDraft: passthrough.setDomainDraft,
    domainDescriptionDraft: passthrough.domainDescriptionDraft,
    setDomainDescriptionDraft: passthrough.setDomainDescriptionDraft,
    busy: busy || passthrough.busy,
    addingDomain: passthrough.adding,
    notice,
    setConnector,
    setNetwork,
    resetDefaults,
    refreshOverview: loadOverview,
    addDomain: passthrough.addDomain,
    toggleDomain: passthrough.toggleDomain,
    deleteDomain: passthrough.deleteDomain,
  };
}
