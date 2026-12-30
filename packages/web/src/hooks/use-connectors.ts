import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type {
  ConnectorAccess,
  ConnectorListResponse,
  ConnectorPermissionsUpdateRequest,
  ConnectorServiceId,
  PolicyEffect,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { translateError, useI18n } from "../lib/i18n";

const SERVICE_TITLES: Record<ConnectorServiceId, string> = {
  gmail: "Gmail",
  calendar: "Google Calendar",
};

const EFFECT_LABELS: Record<PolicyEffect, string> = {
  allow: "Allow",
  ask: "Ask",
  deny: "Deny",
};

export function useConnectors() {
  const { t } = useI18n();
  const [data, setData] = useState<ConnectorListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [redirectUri, setRedirectUri] = useState("");
  const [busy, setBusy] = useState<
    "credentials" | "disconnect" | "permissions" | null
  >(null);
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);
  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
    };
  }, []);

  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    try {
      const next = await api.connectors();
      if (!mountedRef.current || seq !== loadSeqRef.current) return;
      setData(next);
      setRedirectUri(next.connectors[0]?.redirectUri ?? "");
    } catch (error) {
      if (!mountedRef.current || seq !== loadSeqRef.current) return;
      setNotice({ kind: "error", text: translateError(errorMessage(error)) });
    } finally {
      if (mountedRef.current && seq === loadSeqRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const result = params.get("google");
    if (result === "connected") {
      setNotice({
        kind: "ok",
        text: t("Google Workspace connected. Tokens are encrypted in the Vault."),
      });
    } else if (result === "error") {
      setNotice({
        kind: "error",
        text: t(
          params.get("message") ??
            "Google authorization failed. Try connecting again.",
        ),
      });
    }
    if (result) {
      params.delete("google");
      params.delete("message");
      if (params.get("view") === "connectors") params.delete("view");
      const query = params.toString();
      const next = `${window.location.pathname}${query ? `?${query}` : ""}`;
      window.history.replaceState({}, "", next);
    }
    void load();
  }, [load, t]);

  const handleSaveCredentials = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (busy) return;
      if (!clientId.trim() || !clientSecret.trim()) {
        setNotice({
          kind: "error",
          text: t("Enter both your Google OAuth Client ID and Client Secret."),
        });
        return;
      }
      setBusy("credentials");
      setNotice(null);
      try {
        const result = await api.saveGoogleCredentials({
          clientId: clientId.trim(),
          clientSecret: clientSecret.trim(),
          redirectUri: redirectUri.trim(),
        });
        if (!mountedRef.current) return;
        loadSeqRef.current += 1;
        setData({
          connectors: [result.connector],
          permissions: result.permissions,
        });
        setRedirectUri(result.connector.redirectUri);
        setClientId("");
        setClientSecret("");
        setNotice({
          kind: "ok",
          text: t("Google OAuth client credentials encrypted into the Vault."),
        });
      } catch (error) {
        if (!mountedRef.current) return;
        setNotice({ kind: "error", text: translateError(errorMessage(error)) });
      } finally {
        if (mountedRef.current) setBusy(null);
      }
    },
    [busy, clientId, clientSecret, redirectUri, t],
  );

  const handleDisconnect = useCallback(async () => {
    if (busy) return;
    setBusy("disconnect");
    setNotice(null);
    try {
      const result = await api.disconnectGoogle();
      if (!mountedRef.current) return;
      loadSeqRef.current += 1;
      setData({
        connectors: [result.connector],
        permissions: result.permissions,
      });
      setNotice({
        kind: "ok",
        text: t("Google Workspace disconnected and stored tokens revoked."),
      });
    } catch (error) {
      if (!mountedRef.current) return;
      setNotice({ kind: "error", text: translateError(errorMessage(error)) });
    } finally {
      if (mountedRef.current) setBusy(null);
    }
  }, [busy, t]);

  const handlePermissionChange = useCallback(
    async (
      service: ConnectorServiceId,
      access: ConnectorAccess,
      effect: PolicyEffect,
    ) => {
      if (busy) return;
      setBusy("permissions");
      setNotice(null);
      try {
        const patch: ConnectorPermissionsUpdateRequest = {
          [service]: { [access]: effect },
        };
        const result = await api.updateConnectorPermissions(patch);
        if (!mountedRef.current) return;
        loadSeqRef.current += 1;
        setData((current) =>
          current ? { ...current, permissions: result.permissions } : current,
        );
        setNotice({
          kind: "ok",
          text: t("{service} {access} actions now use {effect}.", {
            service: t(SERVICE_TITLES[service]),
            access: t(access),
            effect: t(EFFECT_LABELS[effect]),
          }),
        });
      } catch (error) {
        if (!mountedRef.current) return;
        setNotice({ kind: "error", text: translateError(errorMessage(error)) });
      } finally {
        if (mountedRef.current) setBusy(null);
      }
    },
    [busy, t],
  );

  return {
    data,
    loading,
    clientId,
    setClientId,
    clientSecret,
    setClientSecret,
    redirectUri,
    setRedirectUri,
    busy,
    notice,
    load,
    handleSaveCredentials,
    handleDisconnect,
    handlePermissionChange,
  };
}
