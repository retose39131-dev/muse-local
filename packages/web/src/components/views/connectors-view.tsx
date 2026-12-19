import { useMemo, useState, type ComponentType } from "react";
import { AlertBanner } from "../ui/alert-banner";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card, SectionCard } from "../ui/card";
import { EmptyState } from "../ui/empty-state";
import { Input } from "../ui/input";
import { SegmentedControl } from "../ui/segmented-control";
import { Select } from "../ui/select";
import {
  Calendar,
  Check,
  ExternalLink,
  KeyRound,
  Mail,
  Plug,
  RefreshCw,
  Server,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import type { ConnectorAccess, ConnectorServiceId, PolicyEffect } from "@muse/shared";
import { useConnectors } from "../../hooks/use-connectors";
import { useMcpConnectors } from "../../hooks/use-mcp-connectors";
import { translateError, useI18n, localeCode } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { McpConnectorPanel } from "../connectors/mcp-connector-panel";

function formatTimestamp(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString(localeCode());
}

function statusBadge(status: string): { label: string; tone: "success" | "warning" | "neutral" } {
  switch (status) {
    case "connected":
      return { label: "Connected", tone: "success" };
    case "needs_reauth":
      return { label: "Needs reauthorization", tone: "warning" };
    default:
      return { label: "Not connected", tone: "neutral" };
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
    description: "Read schedules and free/busy windows; create, update or cancel events.",
  },
};

const EFFECT_LABELS: Record<PolicyEffect, string> = {
  allow: "Allow",
  ask: "Ask",
  deny: "Deny",
};

const EFFECT_OPTIONS: PolicyEffect[] = ["allow", "ask", "deny"];

function mcpStatusLabel(status: string, t: (key: string) => string): string {
  switch (status) {
    case "connected":
      return t("Connected");
    case "starting":
      return t("Starting");
    case "error":
      return t("Error");
    default:
      return t("Not connected");
  }
}

interface IntegrationRow {
  id: string;
  name: string;
  description: string;
  category: string;
  connected: boolean;
  featured: boolean;
  target: string;
  icon: ComponentType<{ className?: string }>;
}

export function ConnectorsView({ embedded = false }: { embedded?: boolean } = {}) {
  const { t } = useI18n();
  const {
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
  } = useConnectors();
  const mcp = useMcpConnectors();
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState<"available" | "connected">("available");
  const [showAll, setShowAll] = useState(false);

  const connector = data?.connectors[0] ?? null;
  const permissions = data?.permissions ?? null;
  const googleConnected = connector?.status === "connected";
  const mcpConnected = mcp.servers.length > 0;

  const integrations = useMemo<IntegrationRow[]>(() => {
    const rows: IntegrationRow[] = [
      {
        id: "gmail",
        name: "Gmail",
        description: t("Read, draft and send emails with your permission."),
        category: t("Productivity"),
        connected: googleConnected,
        featured: true,
        target: "google-connector-card",
        icon: Mail,
      },
      {
        id: "calendar",
        name: "Google Calendar",
        description: t("Manage events, schedules and reminders."),
        category: t("Productivity"),
        connected: googleConnected,
        featured: true,
        target: "google-connector-card",
        icon: Calendar,
      },
      {
        id: "mcp",
        name: "MCP Server",
        description: t("Connect any remote HTTP/SSE or local stdio MCP service."),
        category: t("Developer"),
        connected: mcpConnected,
        featured: true,
        target: "mcp-connector-panel",
        icon: Plug,
      },
      {
        id: "google-workspace",
        name: "Google Workspace",
        description: t("Gmail + Google Calendar OAuth connector"),
        category: t("Productivity"),
        connected: googleConnected,
        featured: false,
        target: "google-connector-card",
        icon: Plug,
      },
      ...mcp.servers.map<IntegrationRow>((server) => ({
        id: `mcp-server-${server.id}`,
        name: server.name,
        description: `${t("Custom MCP")} · ${server.transport} · ${mcpStatusLabel(server.status, t)}`,
        category: t("Custom MCP"),
        connected: server.enabled && server.status === "connected",
        featured: false,
        target: "mcp-connector-panel",
        icon: Server,
      })),
    ];
    return rows;
  }, [googleConnected, mcp.servers, mcpConnected, t]);

  const needle = search.trim().toLowerCase();
  const filtered = integrations.filter((item) => {
    if (
      needle &&
      !`${item.name} ${item.description} ${item.category}`.toLowerCase().includes(needle)
    ) {
      return false;
    }
    return tab === "connected" ? item.connected : !item.connected;
  });
  const featured = filtered.filter((item) => item.featured);
  const nonFeatured = filtered.filter((item) => !item.featured);
  const visibleRows = showAll ? nonFeatured : nonFeatured.slice(0, 1);
  const hiddenCount = Math.max(0, nonFeatured.length - 1);
  const groupedVisible = new Map<string, IntegrationRow[]>();
  for (const row of visibleRows) {
    const group = groupedVisible.get(row.category) ?? [];
    group.push(row);
    groupedVisible.set(row.category, group);
  }

  const scrollToTarget = (target: string) => {
    document
      .querySelector(`[data-testid="${target}"]`)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  if (loading) {
    return (
      <div className="mx-auto flex w-full max-w-3xl items-center gap-3 px-5 py-16 text-subheadline text-text-secondary sm:px-8">
        <span className="size-4 animate-spin rounded-full border-2 border-fill-divider border-t-text-primary" />
        {t("Loading connectors…")}
      </div>
    );
  }

  return (
    <div
      data-testid="connectors-view"
      className={cn("relative", embedded ? "flex flex-col gap-5" : "min-h-full")}
    >
      <div
        className={cn(
          "relative mx-auto w-full",
          embedded ? "" : "animate-fade-up max-w-4xl px-5 pb-16 pt-10 sm:px-8 sm:pt-14",
        )}
      >
        {!embedded ? (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex size-11 items-center justify-center rounded-16 border border-fill-divider bg-fill-primary text-text-secondary shadow-elevation-1">
                <Plug className="size-5" strokeWidth={1.9} />
              </span>
              <div>
                <p className="text-caption-1 font-semibold uppercase tracking-[0.18em] text-text-tertiary">
                  {t("External capabilities under Sentinel")}
                </p>
                <h1 className="text-title-1-emphasized text-text-primary">{t("Connectors")}</h1>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label={t("Refresh connectors")}
                disabled={busy !== null}
                onClick={() => void load()}
                className="ml-auto"
              >
                <RefreshCw data-icon="inline-start" />
                {t("Refresh")}
              </Button>
            </div>
            <p className="mt-3 max-w-2xl text-subheadline leading-6 text-text-secondary">
              {t(
                "Connect Gmail and Google Calendar with your own Google Cloud OAuth client, or plug in any MCP server. Secrets stay encrypted in the Vault and every Connector action passes through Sentinel policy and audit.",
              )}
            </p>
          </>
        ) : null}

        {notice ? (
          <AlertBanner tone={notice.kind} testId="connector-notice" className="mt-3">
            {t(notice.text)}
          </AlertBanner>
        ) : null}

        <section data-testid="connector-catalog" className="mt-4 flex flex-col gap-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <Input
              data-testid="connector-search"
              variant="search"
              aria-label={t("Search")}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t("Search")}
              className="h-10"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={t("Refresh connectors")}
              disabled={busy !== null}
              onClick={() => {
                void load();
                void mcp.load();
              }}
              className="shrink-0"
            >
              <RefreshCw data-icon="inline-start" />
              {t("Refresh")}
            </Button>
          </div>
          <SegmentedControl
            ariaLabel={t("Connectors")}
            value={tab}
            onChange={setTab}
            options={[
              {
                id: "available",
                label: t("Available"),
                testId: "connectors-tab-available",
              },
              {
                id: "connected",
                label: t("Connected"),
                testId: "connectors-tab-connected",
              },
            ]}
          />

          <div>
            <h2 className="mb-2 text-subheadline-medium text-text-secondary">{t("Featured")}</h2>
            {featured.length === 0 ? (
              <EmptyState
                icon={Plug}
                title={t(
                  tab === "connected"
                    ? "No connected integrations match."
                    : "No available integrations match.",
                )}
                className="rounded-16 bg-fill-secondary-elevated py-6"
              />
            ) : (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                {featured.map((item) => {
                  const Icon = item.icon;
                  return (
                    <Card
                      key={item.id}
                      data-testid={`connector-featured-${item.id}`}
                      variant="grouped"
                      className="flex flex-col rounded-16 p-3.5"
                    >
                      <span className="inline-flex size-10 items-center justify-center rounded-12 bg-fill-primary text-accent shadow-elevation-1">
                        <Icon className="size-[18px]" />
                      </span>
                      <p className="mt-3 text-body-emphasized text-text-primary">{item.name}</p>
                      <p className="mt-1 line-clamp-2 text-footnote leading-5 text-text-secondary">
                        {item.description}
                      </p>
                      <div className="mt-3 flex items-center gap-2">
                        <Button
                          type="button"
                          variant="link"
                          size="sm"
                          className="px-0"
                          onClick={() => scrollToTarget(item.target)}
                        >
                          {item.connected ? t("Connected") : t("Connect")}
                        </Button>
                        {item.connected ? (
                          <Badge tone="success">
                            <Check className="size-3" />
                            {t("Connected")}
                          </Badge>
                        ) : null}
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="text-subheadline-medium text-text-secondary">
                {t("All integrations")}
              </h2>
              {nonFeatured.length > 1 ? (
                <button
                  type="button"
                  data-testid="connector-view-all"
                  aria-expanded={showAll}
                  onClick={() => setShowAll((value) => !value)}
                  className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-footnote-medium text-accent transition-colors hover:bg-accent-soft"
                >
                  {showAll ? t("Show less") : t("View all")}
                  {!showAll && hiddenCount > 0 ? (
                    <span className="text-footnote text-text-tertiary">({hiddenCount})</span>
                  ) : null}
                </button>
              ) : null}
            </div>
            {visibleRows.length === 0 ? (
              <EmptyState
                icon={Plug}
                title={t("No integrations in this filter.")}
                className="rounded-16 bg-fill-secondary-elevated py-5"
              />
            ) : (
              <div className="flex flex-col gap-3">
                {[...groupedVisible.entries()].map(([category, rows]) => (
                  <div key={category} className="flex flex-col gap-1.5">
                    {groupedVisible.size > 1 ? (
                      <h3 className="px-1 text-caption-1 font-semibold uppercase tracking-[0.12em] text-text-tertiary">
                        {category}
                      </h3>
                    ) : null}
                    {rows.map((row) => {
                      const Icon = row.icon;
                      return (
                        <div
                          key={row.id}
                          data-testid="connector-catalog-row"
                          data-connected={row.connected ? "true" : "false"}
                          className="flex items-center gap-3 rounded-12 bg-fill-secondary-elevated px-3 py-2.5"
                        >
                          <span className="inline-flex size-8 items-center justify-center rounded-10 bg-fill-primary text-accent shadow-elevation-1">
                            <Icon className="size-4" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-footnote-medium text-text-primary">
                              {row.name}
                            </span>
                            <span className="block truncate text-caption-1 text-text-secondary">
                              {row.description}
                            </span>
                          </span>
                          <Button
                            type="button"
                            variant="link"
                            size="sm"
                            onClick={() => scrollToTarget(row.target)}
                          >
                            {row.connected ? t("Connected") : t("Connect")}
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {connector ? (
          <section
            data-testid="google-connector-card"
            data-status={connector.status}
            className="mt-5 rounded-16 bg-fill-secondary-elevated p-4"
          >
            <div className="flex flex-wrap items-start gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-body-emphasized text-text-primary">Google Workspace</h2>
                  <span data-testid="google-connector-status">
                    <Badge tone={statusBadge(connector.status).tone} framed>
                      <span
                        className={cn(
                          "size-1.5 rounded-full",
                          connector.status === "connected"
                            ? "bg-text-success"
                            : connector.status === "needs_reauth"
                              ? "bg-text-warning"
                              : "bg-text-tertiary",
                        )}
                      />
                      {t(statusBadge(connector.status).label)}
                    </Badge>
                  </span>
                </div>
                <p className="mt-1 text-footnote leading-5 text-text-secondary">
                  {t("Gmail + Google Calendar · tokens stored in the Vault outside the Sandbox.")}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {connector.configured ? (
                  <Button asChild size="sm">
                    <a data-testid="google-connect" href="/api/connectors/google/authorize">
                      <ExternalLink data-icon="inline-start" />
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
                  <Button type="button" size="sm" disabled>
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
                  >
                    <Trash2 data-icon="inline-start" />
                    {t("Disconnect & revoke")}
                  </Button>
                ) : null}
              </div>
            </div>

            {connector.needsReauth ? (
              <div role="alert" data-testid="google-needs-reauth" className="mt-4">
                <AlertBanner tone="warning">
                  <span className="font-semibold">
                    {t("Google Workspace needs reauthorization")}
                  </span>
                  <span className="mt-0.5 block">
                    {connector.lastError
                      ? translateError(connector.lastError)
                      : t(
                          "The refresh token could not renew access. Reconnect Google to restore Gmail and Calendar tools.",
                        )}
                  </span>
                </AlertBanner>
              </div>
            ) : null}

            <dl className="mt-4 grid gap-2 text-footnote sm:grid-cols-2">
              {[
                {
                  label: t("OAuth client"),
                  value: connector.configured
                    ? (connector.clientIdMasked ?? t("Configured in Vault"))
                    : t("Not configured"),
                  mono: true,
                  testId: undefined,
                },
                {
                  label: t("Google account"),
                  value: connector.accountEmail ?? "—",
                  mono: true,
                  testId: "google-account-email",
                },
                {
                  label: t("Access token expires"),
                  value: formatTimestamp(connector.accessTokenExpiresAt),
                  mono: false,
                  testId: undefined,
                },
                {
                  label: t("Last automatic refresh"),
                  value: formatTimestamp(connector.lastRefreshAt),
                  mono: false,
                  testId: undefined,
                },
              ].map((row) => (
                <div key={row.label} className="rounded-12 bg-fill-primary px-3 py-2">
                  <dt className="text-caption-2 uppercase tracking-[0.12em] text-text-tertiary">
                    {row.label}
                  </dt>
                  <dd
                    data-testid={row.testId}
                    className={cn("mt-0.5 text-text-secondary", row.mono && "font-mono")}
                  >
                    {row.value}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ) : null}

        <SectionCard
          data-testid="google-oauth-guide"
          className="mt-5"
          title={t("Bring your own Google Cloud OAuth client")}
          icon={<KeyRound className="size-[18px]" />}
        >
          <div className="flex flex-col gap-4 px-2.5 pb-2.5">
            <ol className="flex flex-col gap-2.5 text-footnote leading-5 text-text-secondary">
              <li className="flex gap-2.5">
                <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-fill-inverted text-[10.5px] font-semibold text-fill-primary">
                  1
                </span>
                <span>
                  {t("In Google Cloud Console open")} <strong>{t("APIs & Services")}</strong>{" "}
                  {t("and enable the")} <strong>{t("Gmail API")}</strong> {t("and")}{" "}
                  <strong>{t("Google Calendar API")}</strong> {t("for your project.")}
                </span>
              </li>
              <li className="flex gap-2.5">
                <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-fill-inverted text-[10.5px] font-semibold text-fill-primary">
                  2
                </span>
                <span>
                  {t("Configure the")} <strong>{t("OAuth consent screen")}</strong>{" "}
                  {t("as External (or Internal for Workspace) and add the scopes")}{" "}
                  <code className="font-mono text-[11px]">gmail.modify</code>,{" "}
                  <code className="font-mono text-[11px]">gmail.send</code> {t("and")}{" "}
                  <code className="font-mono text-[11px]">calendar</code>.
                </span>
              </li>
              <li className="flex gap-2.5">
                <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-fill-inverted text-[10.5px] font-semibold text-fill-primary">
                  3
                </span>
                <span>
                  {t("Create an")} <strong>{t("OAuth client ID")}</strong>{" "}
                  {t("of type Web application and add this Authorized redirect URI:")}
                  <code
                    data-testid="google-redirect-uri-display"
                    className="mt-1 block break-all rounded-8 bg-fill-primary px-2.5 py-1.5 font-mono text-[11.5px] text-text-secondary"
                  >
                    {connector?.redirectUri ?? redirectUri}
                  </code>
                </span>
              </li>
              <li className="flex gap-2.5">
                <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-fill-inverted text-[10.5px] font-semibold text-fill-primary">
                  4
                </span>
                <span>
                  {t(
                    "Paste the Client ID and Client Secret below and save them into the encrypted Vault, then click",
                  )}{" "}
                  <strong>{t("Connect Google")}</strong> {t("to grant offline access.")}
                </span>
              </li>
            </ol>

            <div data-testid="google-testing-mode-warning">
              <AlertBanner tone="warning">
                <p>
                  <strong>{t("Testing-mode refresh token notice:")}</strong>{" "}
                  {t("Google Cloud OAuth apps still in")} <em>{t("Testing")}</em>{" "}
                  {t(
                    "mode issue refresh tokens that expire after 7 days. For long-lived background access, switch the app to Production (unverified is fine for personal use) or reauthorize from this page when the 7-day token expires.",
                  )}
                </p>
              </AlertBanner>
            </div>

            <form className="grid gap-3" onSubmit={handleSaveCredentials}>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block text-caption-1 font-medium text-text-secondary">
                    {t("Google OAuth Client ID")}
                  </span>
                  <Input
                    id="google-client-id"
                    data-testid="google-client-id-input"
                    autoComplete="off"
                    spellCheck={false}
                    value={clientId}
                    disabled={busy !== null}
                    onChange={(event) => setClientId(event.target.value)}
                    placeholder="1234567890-abc.apps.googleusercontent.com"
                    className="font-mono"
                    inputSize="lg"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-caption-1 font-medium text-text-secondary">
                    {t("Google OAuth Client Secret")}
                  </span>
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
                    className="font-mono"
                    inputSize="lg"
                  />
                </label>
              </div>
              <label className="block">
                <span className="mb-1 block text-caption-1 font-medium text-text-secondary">
                  {t("Authorized redirect URI")}
                </span>
                <Input
                  id="google-redirect-uri"
                  data-testid="google-redirect-uri-input"
                  value={redirectUri}
                  disabled={busy !== null}
                  onChange={(event) => setRedirectUri(event.target.value)}
                  placeholder="https://your-host/api/connectors/google/callback"
                  className="font-mono text-footnote"
                  inputSize="lg"
                />
                <span className="mt-1 block text-caption-1 text-text-tertiary">
                  {t(
                    "Leave this as the URI shown above unless you front Muse Local with a custom public domain.",
                  )}
                </span>
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="submit"
                  size="sm"
                  data-testid="google-save-credentials"
                  disabled={busy !== null}
                >
                  {busy === "credentials" ? (
                    <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
                  ) : (
                    <ShieldCheck data-icon="inline-start" />
                  )}
                  {t("Save credentials to Vault")}
                </Button>
                <span className="text-caption-1 text-text-tertiary">
                  {t("Client Secret is never shown again once saved.")}
                </span>
              </div>
            </form>
          </div>
        </SectionCard>

        {permissions ? (
          <SectionCard
            data-testid="connector-permissions"
            className="mt-5"
            title={t("Read / write Sentinel policies")}
            description={t(
              "Read actions default to Allow and write actions default to Ask. Each service can be tuned independently; explicit Sentinel rules still take precedence over these defaults.",
            )}
            icon={<ShieldCheck className="size-[18px]" />}
          >
            <div className="grid gap-3 px-2.5 pb-2.5">
              {(Object.keys(SERVICE_LABELS) as ConnectorServiceId[]).map((service) => (
                <div key={service} className="rounded-12 bg-fill-primary p-4">
                  <div>
                    <h3 className="text-body-emphasized text-text-primary">
                      {t(SERVICE_LABELS[service].title)}
                    </h3>
                    <p className="mt-0.5 text-footnote leading-5 text-text-secondary">
                      {t(SERVICE_LABELS[service].description)}
                    </p>
                  </div>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    {(["read", "write"] as ConnectorAccess[]).map((access) => (
                      <label key={access} className="block">
                        <span className="block text-caption-2 font-semibold uppercase tracking-[0.12em] text-text-tertiary">
                          {service} {t(access)}
                        </span>
                        <Select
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
                          className="mt-1 w-full"
                        >
                          {EFFECT_OPTIONS.map((effect) => (
                            <option key={effect} value={effect}>
                              {t(EFFECT_LABELS[effect])}
                            </option>
                          ))}
                        </Select>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </SectionCard>
        ) : null}

        <div className="mt-5">
          <McpConnectorPanel controller={mcp} />
        </div>
      </div>
    </div>
  );
}
