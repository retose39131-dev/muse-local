import { useMemo, useState } from "react";
import { Plug, RefreshCw } from "lucide-react";
import { SettingsSubpageHeader } from "../common/setting-row";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { useConnectors } from "../../hooks/use-connectors";
import { useMcpConnectors } from "../../hooks/use-mcp-connectors";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { ConnectorDirectory } from "../connectors/connector-directory";
import {
  buildConnectorDirectory,
  buildIntegrationRows,
  type ConnectorDirectoryTab,
} from "../connectors/connector-view-model";
import { GoogleConnectorCard, GoogleOAuthGuide } from "../connectors/google-oauth-card";
import { GooglePermissionsCard } from "../connectors/google-permissions-card";
import { McpConnectorPanel } from "../connectors/mcp-connector-panel";

type ConnectorsSubpage = "google" | "mcp";

export function ConnectorsView({ embedded = false }: { embedded?: boolean } = {}) {
  const { t } = useI18n();
  const {
    data, loading, clientId, setClientId, clientSecret, setClientSecret,
    redirectUri, setRedirectUri, busy, notice, load,
    handleSaveCredentials, handleDisconnect, handlePermissionChange,
  } = useConnectors();
  const mcp = useMcpConnectors();
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState<ConnectorDirectoryTab>("available");
  const [showAll, setShowAll] = useState(false);
  const [subpage, setSubpage] = useState<ConnectorsSubpage | null>(null);

  const connector = data?.connectors[0] ?? null;
  const permissions = data?.permissions ?? null;
  const googleConnected = connector?.status === "connected";

  const integrations = useMemo(
    () => buildIntegrationRows({ googleConnected, servers: mcp.servers, t }),
    [googleConnected, mcp.servers, t],
  );
  const directory = useMemo(
    () => buildConnectorDirectory(integrations, { search, tab, showAll }),
    [integrations, search, showAll, tab],
  );

  const handleSelectTarget = (target: string) => {
    if (embedded && target.startsWith("google-connector")) return setSubpage("google");
    if (embedded && target.startsWith("mcp-connector")) return setSubpage("mcp");
    document
      .querySelector(`[data-testid="${target}"]`)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  if (loading) {
    return (
      <div className="mx-auto flex w-full max-w-3xl items-center gap-3 px-5 py-16 text-subheadline text-text-secondary sm:px-8">
        <Spinner />
        {t("Loading connectors…")}
      </div>
    );
  }

  const showDirectory = !embedded || subpage === null;
  const showGoogle = !embedded || subpage === "google";
  const showMcp = !embedded || subpage === "mcp";

  return (
    <div
      data-testid="connectors-view"
      className={cn("relative", embedded ? "flex flex-col gap-5" : "min-h-full")}
    >
      <div
        className={cn(
          "relative mx-auto flex w-full flex-col gap-5",
          embedded ? "" : "animate-fade-up max-w-4xl px-5 pb-16 pt-10 sm:px-8 sm:pt-14",
        )}
      >
        {!embedded ? (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex size-11 items-center justify-center rounded-16 bg-fill-secondary-elevated text-text-primary">
                <Plug aria-hidden="true" className="size-5" strokeWidth={1.9} />
              </span>
              <h1 className="text-title-1-emphasized text-text-primary">
                {t("Connectors")}
              </h1>
              <Button
                type="button" variant="outline" size="sm"
                aria-label={t("Refresh connectors")}
                disabled={busy !== null}
                onClick={() => void load()}
                className="ml-auto"
              >
                <RefreshCw data-icon="inline-start" />
                {t("Refresh")}
              </Button>
            </div>
            <p className="max-w-2xl text-subheadline text-text-secondary">
              {t(
                "Connect Gmail and Google Calendar with your own Google Cloud OAuth client, or plug in any MCP server. Secrets stay encrypted in the Vault and every Connector action passes through Sentinel policy and audit.",
              )}
            </p>
          </div>
        ) : null}

        {embedded && subpage ? (
          <SettingsSubpageHeader
            title={t(subpage === "google" ? "Google Workspace" : "MCP Server")}
            backLabel={t("Back")}
            backTestId="connectors-subpage-back"
            onBack={() => setSubpage(null)}
          />
        ) : null}

        {notice ? (
          <AlertBanner tone={notice.kind} testId="connector-notice">
            {notice.text}
          </AlertBanner>
        ) : null}

        {showDirectory ? (
          <ConnectorDirectory
            search={search} onSearchChange={setSearch}
            tab={tab} onTabChange={setTab}
            showAll={showAll} onToggleShowAll={() => setShowAll((value) => !value)}
            busy={busy !== null}
            onRefresh={() => { void load(); void mcp.load(); }}
            directory={directory}
            onScrollToTarget={handleSelectTarget}
          />
        ) : null}

        {showGoogle ? (
          <>
            {connector ? (
              <GoogleConnectorCard connector={connector} busy={busy} onDisconnect={() => void handleDisconnect()} />
            ) : null}
            <GoogleOAuthGuide
              connector={connector} redirectUri={redirectUri}
              clientId={clientId} clientSecret={clientSecret} busy={busy}
              onClientIdChange={setClientId} onClientSecretChange={setClientSecret}
              onRedirectUriChange={setRedirectUri} onSubmit={handleSaveCredentials}
            />
            {permissions ? (
              <GooglePermissionsCard
                permissions={permissions} busy={busy}
                onPermissionChange={(service, access, effect) => void handlePermissionChange(service, access, effect)}
              />
            ) : null}
          </>
        ) : null}

        {showMcp ? <McpConnectorPanel controller={mcp} /> : null}
      </div>
    </div>
  );
}
