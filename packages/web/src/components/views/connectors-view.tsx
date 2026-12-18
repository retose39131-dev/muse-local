import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  ExternalLink,
  KeyRound,
  Plug,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import type {
  ConnectorAccess,
  ConnectorListResponse,
  ConnectorPermissionsUpdateRequest,
  ConnectorServiceId,
  PolicyEffect,
} from "@muse/shared";
import { ApiError, api } from "../../lib/api";
import {  translateError, useI18n, localeCode  } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { McpConnectorPanel } from "../connectors/mcp-connector-panel";

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return translateError(error.message);
  if (error instanceof Error) return translateError(error.message);
  return translateError("Something went wrong");
}

function formatTimestamp(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString(localeCode());
}

function statusBadge(status: string): { label: string; className: string } {
  switch (status) {
    case "connected":
      return {
        label: "Connected",
        className:
          "border-emerald-200/80 bg-emerald-50 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300",
      };
    case "needs_reauth":
      return {
        label: "Needs reauthorization",
        className:
          "border-amber-200/80 bg-amber-50 text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300",
      };
    default:
      return {
        label: "Not connected",
        className:
          "border-zinc-200/80 bg-zinc-100 text-zinc-600 dark:border-white/10 dark:bg-white/[0.06] dark:text-zinc-300",
      };
  }
}

const SERVICE_LABELS: Record<ConnectorServiceId, { title: string; description: string }> = {
  gmail: {
    title: "Gmail",
    description:
      "List, search and read messages; create drafts, send, archive, star or delete mail.",
  },
  calendar: {
    title: "Google Calendar",
    description:
      "Read schedules and free/busy windows; create, update or cancel events.",
  },
};

const EFFECT_LABELS: Record<PolicyEffect, string> = {
  allow: "Allow",
  ask: "Ask",
  deny: "Deny",
};

const EFFECT_OPTIONS: PolicyEffect[] = ["allow", "ask", "deny"];

export function ConnectorsView({ embedded = false }: { embedded?: boolean } = {}) {
  const { t } = useI18n();
  const [data, setData] = useState<ConnectorListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [redirectUri, setRedirectUri] = useState("");
  const [busy, setBusy] = useState<"credentials" | "disconnect" | "permissions" | null>(
    null,
  );
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await api.connectors();
      setData(next);
      setRedirectUri(next.connectors[0]?.redirectUri ?? "");
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setLoading(false);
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
        text: translateError(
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
  }, [load]);

  const connector = data?.connectors[0] ?? null;
  const permissions = data?.permissions ?? null;

  const handleSaveCredentials = async (event: FormEvent<HTMLFormElement>) => {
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
      setData({ connectors: [result.connector], permissions: result.permissions });
      setRedirectUri(result.connector.redirectUri);
      setClientId("");
      setClientSecret("");
      setNotice({
        kind: "ok",
        text: t("Google OAuth client credentials encrypted into the Vault."),
      });
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  };

  const handleDisconnect = async () => {
    if (busy) return;
    setBusy("disconnect");
    setNotice(null);
    try {
      const result = await api.disconnectGoogle();
      setData({ connectors: [result.connector], permissions: result.permissions });
      setNotice({
        kind: "ok",
        text: t("Google Workspace disconnected and stored tokens revoked."),
      });
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  };

  const handlePermissionChange = async (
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
      setData((current) =>
        current ? { ...current, permissions: result.permissions } : current,
      );
      setNotice({
        kind: "ok",
        text: t("{service} {access} actions now use {effect}.", {
          service: t(SERVICE_LABELS[service].title),
          access: t(access),
          effect: t(EFFECT_LABELS[effect]),
        }),
      });
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto flex w-full max-w-3xl items-center gap-3 px-5 py-16 text-sm text-zinc-500 sm:px-8 dark:text-zinc-400">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-zinc-300 border-t-zinc-800 dark:border-zinc-700 dark:border-t-zinc-200" />
        {t("Loading connectors…")}
      </div>
    );
  }

  return (
    <div className="relative min-h-full" data-testid="connectors-view">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[300px] overflow-hidden"
      >
        <div className="absolute left-1/2 top-[-260px] h-[460px] w-[700px] -translate-x-1/2 rounded-full bg-gradient-to-br from-emerald-200/30 via-sky-100/20 to-transparent blur-3xl dark:from-emerald-700/10 dark:via-sky-800/8" />
      </div>

      <div
        className={cn(
          "relative mx-auto w-full",
          embedded ? "" : "animate-fade-up max-w-4xl px-5 pb-16 pt-10 sm:px-8 sm:pt-14",
        )}
      >
        {!embedded ? (
          <>
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-zinc-200/80 bg-white text-zinc-700 shadow-sm dark:border-white/10 dark:bg-white/[0.05] dark:text-zinc-200">
            <Plug className="h-5 w-5" strokeWidth={1.9} />
          </span>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-400 dark:text-zinc-500">
              {t("External capabilities under Sentinel")}
            </p>
            <h1 className="text-[28px] font-semibold tracking-[-0.035em] text-zinc-950 sm:text-[34px] dark:text-white">
              {t("Connectors")}
            </h1>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={t("Refresh connectors")}
            disabled={busy !== null}
            onClick={() => void load()}
            className="ml-auto h-9 rounded-xl"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {t("Refresh")}
          </Button>
        </div>

        <p className="mt-3 max-w-2xl text-[14px] leading-6 text-zinc-500 dark:text-zinc-400">
          {t("Connect Gmail and Google Calendar with your own Google Cloud OAuth client, or plug in any MCP server. Secrets stay encrypted in the Vault and every Connector action passes through Sentinel policy and audit.")}
        </p>
          </>
        ) : null}

        {notice ? (
          <p
            role={notice.kind === "error" ? "alert" : "status"}
            data-testid="connector-notice"
            className={cn(
              "mt-4 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-[12.5px]",
              notice.kind === "ok"
                ? "border-emerald-200/80 bg-emerald-50/80 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300"
                : "border-red-200/80 bg-red-50/80 text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300",
            )}
          >
            {notice.kind === "ok" ? (
              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            ) : (
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            )}
            {t(notice.text)}
          </p>
        ) : null}

        {connector ? (
          <section
            data-testid="google-connector-card"
            data-status={connector.status}
            className="mt-6 rounded-3xl border border-zinc-200/80 bg-white/80 p-5 shadow-sm backdrop-blur dark:border-white/[0.08] dark:bg-white/[0.03]"
          >
            <div className="flex flex-wrap items-start gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-[17px] font-semibold tracking-[-0.01em] text-zinc-950 dark:text-white">
                    Google Workspace
                  </h2>
                  <span
                    data-testid="google-connector-status"
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium",
                      statusBadge(connector.status).className,
                    )}
                  >
                    <span
                      className={cn(
                        "h-1.5 w-1.5 rounded-full",
                        connector.status === "connected"
                          ? "bg-emerald-500"
                          : connector.status === "needs_reauth"
                            ? "bg-amber-500"
                            : "bg-zinc-400",
                      )}
                    />
                    {t(statusBadge(connector.status).label)}
                  </span>
                </div>
                <p className="mt-1 text-[12.5px] leading-5 text-zinc-500 dark:text-zinc-400">
                  {t("Gmail + Google Calendar · tokens stored in the Vault outside the Sandbox.")}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {connector.configured ? (
                  <Button asChild size="sm" className="h-9 rounded-xl">
                    <a data-testid="google-connect" href="/api/connectors/google/authorize">
                      <ExternalLink className="h-3.5 w-3.5" />
                      {t(
                        connector.connected
                          ? "Reconnect Google"
                          : connector.needsReauth
                            ? "Reauthorize Google"
                            : "Connect Google",
                      )}
                    </a>
                  </Button>
                ) : (
                  <Button type="button" size="sm" disabled className="h-9 rounded-xl">
                    {t("Connect Google")}
                  </Button>
                )}
                {connector.status !== "disconnected" ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid="google-disconnect"
                    disabled={busy !== null}
                    onClick={() => void handleDisconnect()}
                    className="h-9 rounded-xl text-zinc-600 dark:text-zinc-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {t("Disconnect & revoke")}
                  </Button>
                ) : null}
              </div>
            </div>

            {connector.needsReauth ? (
              <div
                role="alert"
                data-testid="google-needs-reauth"
                className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-200/80 bg-amber-50/80 px-3.5 py-3 text-[12.5px] leading-5 text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-semibold">
                    {t("Google Workspace needs reauthorization")}
                  </p>
                  <p className="mt-0.5">
                    {connector.lastError
                      ? translateError(connector.lastError)
                      : t("The refresh token could not renew access. Reconnect Google to restore Gmail and Calendar tools.")}
                  </p>
                </div>
              </div>
            ) : null}

            <dl className="mt-4 grid gap-2 text-[12px] sm:grid-cols-2">
              <div className="rounded-xl border border-zinc-200/70 bg-zinc-50/60 px-3 py-2 dark:border-white/[0.06] dark:bg-white/[0.02]">
                <dt className="text-[10.5px] uppercase tracking-[0.12em] text-zinc-400 dark:text-zinc-500">
                  {t("OAuth client")}
                </dt>
                <dd className="mt-0.5 font-mono text-zinc-700 dark:text-zinc-200">
                  {connector.configured
                    ? connector.clientIdMasked ?? t("Configured in Vault")
                    : t("Not configured")}
                </dd>
              </div>
              <div className="rounded-xl border border-zinc-200/70 bg-zinc-50/60 px-3 py-2 dark:border-white/[0.06] dark:bg-white/[0.02]">
                <dt className="text-[10.5px] uppercase tracking-[0.12em] text-zinc-400 dark:text-zinc-500">
                  {t("Google account")}
                </dt>
                <dd
                  data-testid="google-account-email"
                  className="mt-0.5 font-mono text-zinc-700 dark:text-zinc-200"
                >
                  {connector.accountEmail ?? "—"}
                </dd>
              </div>
              <div className="rounded-xl border border-zinc-200/70 bg-zinc-50/60 px-3 py-2 dark:border-white/[0.06] dark:bg-white/[0.02]">
                <dt className="text-[10.5px] uppercase tracking-[0.12em] text-zinc-400 dark:text-zinc-500">
                  {t("Access token expires")}
                </dt>
                <dd className="mt-0.5 text-zinc-700 dark:text-zinc-200">
                  {formatTimestamp(connector.accessTokenExpiresAt)}
                </dd>
              </div>
              <div className="rounded-xl border border-zinc-200/70 bg-zinc-50/60 px-3 py-2 dark:border-white/[0.06] dark:bg-white/[0.02]">
                <dt className="text-[10.5px] uppercase tracking-[0.12em] text-zinc-400 dark:text-zinc-500">
                  {t("Last automatic refresh")}
                </dt>
                <dd className="mt-0.5 text-zinc-700 dark:text-zinc-200">
                  {formatTimestamp(connector.lastRefreshAt)}
                </dd>
              </div>
            </dl>
          </section>
        ) : null}

        <section
          data-testid="google-oauth-guide"
          className="mt-6 rounded-3xl border border-zinc-200/80 bg-white/75 p-5 backdrop-blur dark:border-white/[0.08] dark:bg-white/[0.03]"
        >
          <div className="flex flex-wrap items-center gap-2">
            <KeyRound className="h-4 w-4 text-zinc-400" />
            <h2 className="text-[14px] font-semibold text-zinc-900 dark:text-zinc-100">
              {t("Bring your own Google Cloud OAuth client")}
            </h2>
          </div>

          <ol className="mt-3 space-y-2.5 text-[12.5px] leading-5 text-zinc-600 dark:text-zinc-300">
            <li className="flex gap-2.5">
              <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-[10.5px] font-semibold text-white dark:bg-white dark:text-zinc-950">
                1
              </span>
              <span>
                {t("In Google Cloud Console open")} <strong>{t("APIs & Services")}</strong> {t("and enable the")}{" "}
                <strong>{t("Gmail API")}</strong> {t("and")}{" "}
                <strong>{t("Google Calendar API")}</strong> {t("for your project.")}
              </span>
            </li>
            <li className="flex gap-2.5">
              <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-[10.5px] font-semibold text-white dark:bg-white dark:text-zinc-950">
                2
              </span>
              <span>
                {t("Configure the")} <strong>{t("OAuth consent screen")}</strong> {t("as External (or Internal for Workspace) and add the scopes")}{" "}
                <code className="font-mono text-[11px]">gmail.modify</code>,{" "}
                <code className="font-mono text-[11px]">gmail.send</code> {t("and")}{" "}
                <code className="font-mono text-[11px]">calendar</code>.
              </span>
            </li>
            <li className="flex gap-2.5">
              <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-[10.5px] font-semibold text-white dark:bg-white dark:text-zinc-950">
                3
              </span>
              <span>
                {t("Create an")} <strong>{t("OAuth client ID")}</strong> {t("of type Web application and add this Authorized redirect URI:")}
                <code
                  data-testid="google-redirect-uri-display"
                  className="mt-1 block break-all rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 font-mono text-[11.5px] text-zinc-700 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-200"
                >
                  {connector?.redirectUri ?? redirectUri}
                </code>
              </span>
            </li>
            <li className="flex gap-2.5">
              <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-[10.5px] font-semibold text-white dark:bg-white dark:text-zinc-950">
                4
              </span>
              <span>
                {t("Paste the Client ID and Client Secret below and save them into the encrypted Vault, then click")}{" "}
                <strong>{t("Connect Google")}</strong>{" "}
                {t("to grant offline access.")}
              </span>
            </li>
          </ol>

          <div
            data-testid="google-testing-mode-warning"
            className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-200/80 bg-amber-50/80 px-3.5 py-3 text-[12px] leading-5 text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              <strong>{t("Testing-mode refresh token notice:")}</strong>{" "}
              {t("Google Cloud OAuth apps still in")} <em>{t("Testing")}</em>{" "}
              {t("mode issue refresh tokens that expire after 7 days. For long-lived background access, switch the app to Production (unverified is fine for personal use) or reauthorize from this page when the 7-day token expires.")}
            </p>
          </div>

          <form className="mt-4 grid gap-3" onSubmit={handleSaveCredentials}>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="google-client-id"
                  className="block text-[11.5px] font-medium text-zinc-600 dark:text-zinc-300"
                >
                  {t("Google OAuth Client ID")}
                </label>
                <Input
                  id="google-client-id"
                  data-testid="google-client-id-input"
                  autoComplete="off"
                  spellCheck={false}
                  value={clientId}
                  disabled={busy !== null}
                  onChange={(event) => setClientId(event.target.value)}
                  placeholder="1234567890-abc.apps.googleusercontent.com"
                  className="mt-1 h-10 rounded-xl font-mono text-[12.5px]"
                />
              </div>
              <div>
                <label
                  htmlFor="google-client-secret"
                  className="block text-[11.5px] font-medium text-zinc-600 dark:text-zinc-300"
                >
                  {t("Google OAuth Client Secret")}
                </label>
                <Input
                  id="google-client-secret"
                  data-testid="google-client-secret-input"
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  value={clientSecret}
                  disabled={busy !== null}
                  onChange={(event) => setClientSecret(event.target.value)}
                  placeholder="GOCSPX-…"
                  className="mt-1 h-10 rounded-xl font-mono text-[12.5px]"
                />
              </div>
            </div>
            <div>
              <label
                htmlFor="google-redirect-uri"
                className="block text-[11.5px] font-medium text-zinc-600 dark:text-zinc-300"
              >
                {t("Authorized redirect URI")}
              </label>
              <Input
                id="google-redirect-uri"
                data-testid="google-redirect-uri-input"
                value={redirectUri}
                disabled={busy !== null}
                onChange={(event) => setRedirectUri(event.target.value)}
                placeholder="https://your-host/api/connectors/google/callback"
                className="mt-1 h-10 rounded-xl font-mono text-[12px]"
              />
              <p className="mt-1 text-[11px] text-zinc-400 dark:text-zinc-500">
                {t("Leave this as the URI shown above unless you front Muse Local with a custom public domain.")}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="submit"
                size="sm"
                data-testid="google-save-credentials"
                disabled={busy !== null}
                className="h-9 rounded-xl"
              >
                {busy === "credentials" ? (
                  <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
                ) : (
                  <ShieldCheck className="h-3.5 w-3.5" />
                )}
                {t("Save credentials to Vault")}
              </Button>
              <span className="text-[11.5px] text-zinc-400 dark:text-zinc-500">
                {t("Client Secret is never shown again once saved.")}
              </span>
            </div>
          </form>
        </section>

        {permissions ? (
          <section
            data-testid="connector-permissions"
            className="mt-6 rounded-3xl border border-zinc-200/80 bg-white/75 p-5 backdrop-blur dark:border-white/[0.08] dark:bg-white/[0.03]"
          >
            <div className="flex flex-wrap items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-zinc-400" />
              <h2 className="text-[14px] font-semibold text-zinc-900 dark:text-zinc-100">
                {t("Read / write Sentinel policies")}
              </h2>
            </div>
            <p className="mt-1.5 text-[12px] leading-5 text-zinc-500 dark:text-zinc-400">
              {t("Read actions default to Allow and write actions default to Ask. Each service can be tuned independently; explicit Sentinel rules still take precedence over these defaults.")}
            </p>
            <div className="mt-4 grid gap-3">
              {(Object.keys(SERVICE_LABELS) as ConnectorServiceId[]).map(
                (service) => (
                  <div
                    key={service}
                    className="rounded-2xl border border-zinc-200/80 bg-zinc-50/50 p-4 dark:border-white/[0.07] dark:bg-white/[0.02]"
                  >
                    <div>
                      <h3 className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
                        {t(SERVICE_LABELS[service].title)}
                      </h3>
                      <p className="mt-0.5 text-[11.5px] leading-5 text-zinc-500 dark:text-zinc-400">
                        {t(SERVICE_LABELS[service].description)}
                      </p>
                    </div>
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      {(["read", "write"] as ConnectorAccess[]).map((access) => (
                        <div key={access}>
                          <label
                            htmlFor={`connector-permission-${service}-${access}`}
                            className="block text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-400 dark:text-zinc-500"
                          >
                            {service} {t(access)}
                          </label>
                          <select
                            id={`connector-permission-${service}-${access}`}
                            data-testid={`connector-permission-${service}-${access}`}
                            value={permissions[service][access]}
                            disabled={busy !== null}
                            onChange={(event) =>
                              void handlePermissionChange(
                                service,
                                access,
                                event.target.value as PolicyEffect,
                              )
                            }
                            className="mt-1 flex h-9 w-full rounded-xl border border-zinc-200 bg-white px-3 text-[12.5px] text-zinc-900 shadow-sm outline-none focus:border-violet-400 focus:ring-4 focus:ring-violet-500/10 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100"
                          >
                            {EFFECT_OPTIONS.map((effect) => (
                              <option key={effect} value={effect}>
                                {t(EFFECT_LABELS[effect])}
                              </option>
                            ))}
                          </select>
                        </div>
                      ))}
                    </div>
                  </div>
                ),
              )}
            </div>
          </section>
        ) : null}

        <McpConnectorPanel />
      </div>
    </div>
  );
}
