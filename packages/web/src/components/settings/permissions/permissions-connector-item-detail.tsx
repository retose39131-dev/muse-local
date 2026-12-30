import type {
  BrowserPermissionEffect,
  ConnectorAccess,
  McpServerDto,
  PermissionPresetValue,
} from "@muse/shared";
import { useI18n } from "../../../lib/i18n";
import { SettingRow, SettingsGroup } from "../../common/setting-row";
import { AlertBanner } from "../../ui/alert-banner";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { EmptyState } from "../../ui/empty-state";
import { Input } from "../../ui/input";
import { Select } from "../../ui/select";
import { Skeleton } from "../../ui/skeleton";
import { Spinner } from "../../ui/spinner";
import { DetailRows, PermissionDetailPage } from "./permissions-detail-page";
import {
  connectorTargetTitle,
  formatToolCount,
  mcpServerStatusLabel,
  mcpServerStatusTone,
  parsePermissionEffect,
  type ConnectorPermissionTarget,
  type PermissionNotice,
} from "./permissions-view-model";

export interface PermissionsConnectorItemDetailProps {
  target: ConnectorPermissionTarget;
  connectorDefault: PermissionPresetValue;
  loading: boolean;
  loadError: boolean;
  mcpServer: McpServerDto | null;
  googlePerms: {
    read: BrowserPermissionEffect;
    write: BrowserPermissionEffect;
  } | null;
  search: string;
  onSearchChange: (value: string) => void;
  busyKey: string | null;
  notice: PermissionNotice | null;
  onBack: () => void;
  onRetry: () => void;
  onManageConnectors: () => void;
  onUpdateMcpTool: (toolId: string, effect: BrowserPermissionEffect) => void;
  onUpdateAllMcpTools: (effect: BrowserPermissionEffect) => void;
  onUpdateGoogleAccess: (
    access: ConnectorAccess,
    effect: BrowserPermissionEffect,
  ) => void;
}

const BULK_ACTIONS: Array<{
  effect: BrowserPermissionEffect;
  label: string;
}> = [
  { effect: "allow", label: "All allow" },
  { effect: "ask", label: "All ask" },
  { effect: "deny", label: "All deny" },
];

function PolicyEffectSelect({
  testId,
  ariaLabel,
  value,
  disabled,
  onChange,
}: {
  testId: string;
  ariaLabel: string;
  value: BrowserPermissionEffect;
  disabled: boolean;
  onChange: (effect: BrowserPermissionEffect) => void;
}) {
  const { t } = useI18n();
  return (
    <Select
      data-testid={testId}
      aria-label={ariaLabel}
      value={value}
      disabled={disabled}
      onChange={(event) => {
        const next = parsePermissionEffect(event.target.value);
        if (next) onChange(next);
      }}
      className="h-8 w-24"
    >
      <option value="allow">{t("Allow")}</option>
      <option value="ask">{t("Ask")}</option>
      <option value="deny">{t("Deny")}</option>
    </Select>
  );
}

export function PermissionsConnectorItemDetail({
  target,
  connectorDefault,
  loading,
  loadError,
  mcpServer,
  googlePerms,
  search,
  onSearchChange,
  busyKey,
  notice,
  onBack,
  onRetry,
  onManageConnectors,
  onUpdateMcpTool,
  onUpdateAllMcpTools,
  onUpdateGoogleAccess,
}: PermissionsConnectorItemDetailProps) {
  const { t } = useI18n();
  const title = connectorTargetTitle(t, target);
  const query = search.trim().toLowerCase();
  const allTools = mcpServer?.tools ?? [];
  const filteredTools = allTools.filter((tool) => {
    if (!query) return true;
    return (
      tool.name.toLowerCase().includes(query) ||
      (tool.description?.toLowerCase().includes(query) ?? false)
    );
  });

  const toolsGroupLabel = query
    ? t("Showing {matched} of {total}", {
        matched: filteredTools.length,
        total: allTools.length,
      })
    : formatToolCount(t, allTools.length);

  return (
    <PermissionDetailPage
      title={title}
      notice={notice}
      onBack={onBack}
      testId="permissions-connector-detail"
      backTestId="permissions-connector-detail-back"
      action={
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onManageConnectors}
        >
          {t("Manage connectors")}
        </Button>
      }
    >
      {target.kind === "google" && connectorDefault === "always" ? (
        <AlertBanner tone="info" testId="connector-always-ask-banner">
          {t(
            "Connector preset is Always ask, so all Google actions currently prompt for approval. Saved preferences below apply when switched back to Ask before some actions.",
          )}
        </AlertBanner>
      ) : null}

      {loading ? (
        <SettingsGroup>
          <div className="flex flex-col gap-3 p-3">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        </SettingsGroup>
      ) : loadError ? (
        <SettingsGroup>
          <EmptyState
            testId="connector-detail-load-error"
            title={t("Unable to load connector permissions")}
            className="py-6"
            action={
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="connector-detail-retry"
                onClick={onRetry}
              >
                {t("Retry")}
              </Button>
            }
          />
        </SettingsGroup>
      ) : target.kind === "google" ? (
        !googlePerms ? (
          <SettingsGroup>
            <EmptyState
              testId="connector-detail-load-error"
              title={t("Unable to load connector permissions")}
              className="py-6"
              action={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="connector-detail-retry"
                  onClick={onRetry}
                >
                  {t("Retry")}
                </Button>
              }
            />
          </SettingsGroup>
        ) : (
          <SettingsGroup label={t("Permissions")}>
            <DetailRows>
              <SettingRow
                label={t("Read permission")}
                description={t(
                  "View emails, calendar events, and connector data",
                )}
                control={
                  <PolicyEffectSelect
                    testId="connector-google-select-read"
                    ariaLabel={t("Read permission")}
                    value={googlePerms.read}
                    disabled={busyKey !== null}
                    onChange={(effect) => onUpdateGoogleAccess("read", effect)}
                  />
                }
              />
              <SettingRow
                label={t("Write permission")}
                description={t(
                  "Send messages, modify items, or create changes",
                )}
                control={
                  <PolicyEffectSelect
                    testId="connector-google-select-write"
                    ariaLabel={t("Write permission")}
                    value={googlePerms.write}
                    disabled={busyKey !== null}
                    onChange={(effect) => onUpdateGoogleAccess("write", effect)}
                  />
                }
              />
            </DetailRows>
          </SettingsGroup>
        )
      ) : !mcpServer ? (
        <SettingsGroup>
          <EmptyState
            testId="connector-detail-not-found"
            title={t("Connector not found")}
            className="py-6"
            action={
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onManageConnectors}
              >
                {t("Manage connectors")}
              </Button>
            }
          />
        </SettingsGroup>
      ) : (
        <div className="flex flex-col gap-3">
          <div
            data-testid="connector-mcp-status"
            className="flex flex-wrap items-center gap-2 px-1"
          >
            <Badge tone={mcpServerStatusTone(mcpServer)}>
              {mcpServerStatusLabel(t, mcpServer)}
            </Badge>
            <span className="text-footnote text-text-secondary">
              {formatToolCount(t, allTools.length)}
            </span>
          </div>

          {mcpServer.lastError ? (
            <AlertBanner tone="error" testId="connector-mcp-last-error">
              {mcpServer.lastError}
            </AlertBanner>
          ) : null}

          {allTools.length === 0 ? (
            <SettingsGroup>
              <EmptyState
                testId="connector-tools-empty"
                title={t("No tools discovered yet")}
                className="py-6"
                action={
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={onManageConnectors}
                  >
                    {t("Manage connectors")}
                  </Button>
                }
              />
            </SettingsGroup>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  type="search"
                  inputSize="sm"
                  data-testid="connector-tools-search"
                  value={search}
                  onChange={(event) => onSearchChange(event.target.value)}
                  placeholder={t("Search tools…")}
                  aria-label={t("Search tools")}
                  className="min-w-[160px] flex-1"
                />
                <div className="flex flex-wrap items-center gap-1.5">
                  {BULK_ACTIONS.map((action) => {
                    const pending = busyKey === `bulk:${action.effect}`;
                    return (
                      <Button
                        key={action.effect}
                        type="button"
                        variant="outline"
                        size="sm"
                        data-testid={`connector-bulk-${action.effect}`}
                        aria-busy={pending}
                        disabled={busyKey !== null}
                        onClick={() => onUpdateAllMcpTools(action.effect)}
                      >
                        {pending ? <Spinner data-icon="inline-start" /> : null}
                        {t(action.label)}
                      </Button>
                    );
                  })}
                </div>
              </div>

              <SettingsGroup
                label={toolsGroupLabel}
                testId="connector-tools-list"
              >
                {filteredTools.length === 0 ? (
                  <EmptyState
                    title={t("No matching tools")}
                    className="py-6"
                  />
                ) : (
                  <DetailRows>
                    {filteredTools.map((tool) => (
                      <SettingRow
                        key={tool.id}
                        testId={`connector-tool-row-${tool.id}`}
                        label={tool.name}
                        description={
                          tool.description ? (
                            <span className="line-clamp-2">
                              {tool.description}
                            </span>
                          ) : undefined
                        }
                        control={
                          <PolicyEffectSelect
                            testId={`connector-tool-select-${tool.id}`}
                            ariaLabel={`${tool.name} · ${t("Policy")}`}
                            value={tool.effect}
                            disabled={busyKey !== null}
                            onChange={(effect) =>
                              onUpdateMcpTool(tool.id, effect)
                            }
                          />
                        }
                      />
                    ))}
                  </DetailRows>
                )}
              </SettingsGroup>
            </>
          )}
        </div>
      )}
    </PermissionDetailPage>
  );
}
