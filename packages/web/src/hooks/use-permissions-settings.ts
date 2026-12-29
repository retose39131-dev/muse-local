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
  const loadSeqRef = useRef(0);
  const overviewSeqRef = useRef(0);
  const connectorSeqRef = useRef(0);
  const networkSeqRef = useRef(0);
  const connectorCommittedRef = useRef<PermissionPresetValue>("partial");
  const connectorCommittedSeqRef = useRef(0);
  const networkCommittedRef = useRef<PermissionPresetValue>("partial");
  const networkCommittedSeqRef = useRef(0);

  const loadOverview = useCallback(async () => {
    const seq = ++overviewSeqRef.current;
    try {
      const result = await api.permissionsOverview();
      if (!mountedRef.current || seq !== overviewSeqRef.current) return;
      setGroups(result.groups);
    } catch (error) {
      if (!mountedRef.current || seq !== overviewSeqRef.current) return;
      setNotice({ kind: "error", text: errorMessage(error) });
    }
  }, []);

  const passthrough = usePassthroughDomains({
    onMutated: loadOverview,
    onNotice: setNotice,
  });
  const { setDomains } = passthrough;

  useEffect(() => {
    mountedRef.current = true;
    const loadSeq = ++loadSeqRef.current;
    const overviewSeq = ++overviewSeqRef.current;
    const load = async () => {
      try {
        const [presets, domainResult, overview] = await Promise.all([
          api.permissionPresets(),
          api.passthroughDomains(),
          api.permissionsOverview(),
        ]);
        if (!mountedRef.current || loadSeq !== loadSeqRef.current) return;
        connectorCommittedRef.current = presets.presets.connectorDefault;
        networkCommittedRef.current = presets.presets.networkDefault;
        setConnectorDefault(presets.presets.connectorDefault);
        setNetworkDefault(presets.presets.networkDefault);
        setDomains(domainResult.passthroughDomains);
        if (overviewSeq === overviewSeqRef.current) {
          setGroups(overview.groups);
        }
      } catch (error) {
        if (!mountedRef.current || loadSeq !== loadSeqRef.current) return;
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        if (mountedRef.current && loadSeq === loadSeqRef.current) {
          setLoading(false);
        }
      }
    };
    void load();
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
    };
  }, [setDomains]);

  const setConnector = useCallback(
    async (value: PermissionPresetValue) => {
      loadSeqRef.current += 1;
      const seq = ++connectorSeqRef.current;
      setConnectorDefault(value);
      setNotice(null);
      try {
        const result = await api.updatePermissionPresets({
          connectorDefault: value,
        });
        if (!mountedRef.current) return;
        const confirmed = result.presets.connectorDefault;
        if (seq > connectorCommittedSeqRef.current) {
          connectorCommittedSeqRef.current = seq;
          connectorCommittedRef.current = confirmed;
        }
        if (seq !== connectorSeqRef.current) return;
        setConnectorDefault(confirmed);
        setLoading(false);
        await loadOverview();
      } catch (error) {
        if (!mountedRef.current || seq !== connectorSeqRef.current) return;
        setConnectorDefault(connectorCommittedRef.current);
        setLoading(false);
        setNotice({ kind: "error", text: errorMessage(error) });
      }
    },
    [loadOverview],
  );

  const setNetwork = useCallback(
    async (value: PermissionPresetValue) => {
      loadSeqRef.current += 1;
      const seq = ++networkSeqRef.current;
      setNetworkDefault(value);
      setNotice(null);
      try {
        const result = await api.updatePermissionPresets({
          networkDefault: value,
        });
        if (!mountedRef.current) return;
        const confirmed = result.presets.networkDefault;
        if (seq > networkCommittedSeqRef.current) {
          networkCommittedSeqRef.current = seq;
          networkCommittedRef.current = confirmed;
        }
        if (seq !== networkSeqRef.current) return;
        setNetworkDefault(confirmed);
        setLoading(false);
        await loadOverview();
      } catch (error) {
        if (!mountedRef.current || seq !== networkSeqRef.current) return;
        setNetworkDefault(networkCommittedRef.current);
        setLoading(false);
        setNotice({ kind: "error", text: errorMessage(error) });
      }
    },
    [loadOverview],
  );

  const resetDefaults = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setNotice(null);
    loadSeqRef.current += 1;
    const resetConnectorSeq = ++connectorSeqRef.current;
    const resetNetworkSeq = ++networkSeqRef.current;
    try {
      const result = await api.resetPermissions();
      if (!mountedRef.current) return;
      if (resetConnectorSeq === connectorSeqRef.current) {
        connectorCommittedSeqRef.current = resetConnectorSeq;
        connectorCommittedRef.current = result.presets.connectorDefault;
        setConnectorDefault(result.presets.connectorDefault);
      }
      if (resetNetworkSeq === networkSeqRef.current) {
        networkCommittedSeqRef.current = resetNetworkSeq;
        networkCommittedRef.current = result.presets.networkDefault;
        setNetworkDefault(result.presets.networkDefault);
      }
      setLoading(false);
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
