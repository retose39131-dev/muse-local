import { useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ChevronRight, Trash2 } from "lucide-react";
import type {
  BrowserPermissionEffect,
  PermissionOverviewGroupId,
  PermissionOverviewItem,
  PermissionPresetValue,
} from "@muse/shared";
import { usePermissionsSettings } from "../../hooks/use-settings-panels";
import { useI18n } from "../../lib/i18n";
import { AlertBanner } from "../ui/alert-banner";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { EmptyState } from "../ui/empty-state";
import { Input } from "../ui/input";
import { RadioCardGroup } from "../ui/radio-card-group";
import { SettingRow, SettingsGroup } from "../common/setting-row";
import {
  SentinelView,
  type SentinelPolicyPrefill,
} from "../views/sentinel-view";
import type { SettingsTab } from "./settings-modal";

type PermissionDetailId = Exclude<
  PermissionOverviewGroupId,
  "browser_permissions" | "permission_presets" | "tool_policies"
>;

type PolicyEditorTarget = "connectors" | "websites";

interface PolicyEditorState {
  target: PolicyEditorTarget;
  prefill: SentinelPolicyPrefill;
}

function PermissionPresetCard({
  title,
  partialSubtitle,
  alwaysSubtitle,
  value,
  onChange,
  testIdPrefix,
}: {
  title: string;
  partialSubtitle: string;
  alwaysSubtitle: string;
  value: PermissionPresetValue;
  onChange: (value: PermissionPresetValue) => void;
  testIdPrefix: string;
}) {
  const { t } = useI18n();
  return (
    <section>
      <h3 className="mb-2 px-1 text-[13px] font-medium text-text-secondary">
        {title}
      </h3>
      <div className="rounded-16 bg-fill-secondary-elevated p-1.5">
        <RadioCardGroup
          ariaLabel={title}
          value={value}
          onValueChange={onChange}
          options={[
            {
              value: "partial",
              title: t("Ask before some actions"),
              description: partialSubtitle,
              testId: `${testIdPrefix}-partial`,
            },
            {
              value: "always",
              title: t("Always ask"),
              description: alwaysSubtitle,
              testId: `${testIdPrefix}-always`,
            },
          ]}
        />
      </div>
    </section>
  );
}

function overviewItemDetail(
  t: (text: string) => string,
  item: PermissionOverviewItem,
): string | null {
  if (!item.detail) return null;
  switch (item.detail) {
    case "Open pages and read their content inside the Sandbox browser.":
      return t("Open pages and read their content inside the Sandbox browser.");
    case "Submit forms, place orders or send messages on a page.":
      return t("Submit forms, place orders or send messages on a page.");
    case "Download remote files into the Sandbox workspace.":
      return t("Download remote files into the Sandbox workspace.");
    case "Upload workspace files to a website.":
      return t("Upload workspace files to a website.");
    case "Fill passwords or payment details. Takeover is always recommended.":
      return t(
        "Fill passwords or payment details. Takeover is always recommended.",
      );
    case "Ask before some actions":
      return t("Ask before some actions");
    case "Always ask":
      return t("Always ask");
    case "Custom override":
      return t("Custom override");
    case "Default permission":
      return t("Default permission");
    case "Preset: Always ask":
      return t("Preset: Always ask");
    default:
      return item.detail;
  }
}

function overviewEffectTone(
  effect: BrowserPermissionEffect,
): "success" | "warning" | "danger" {
  switch (effect) {
    case "allow":
      return "success";
    case "ask":
      return "warning";
    case "deny":
      return "danger";
  }
}

function effectLabel(t: (text: string) => string, effect: BrowserPermissionEffect): string {
  switch (effect) {
    case "allow":
      return t("Allow");
    case "ask":
      return t("Ask");
    case "deny":
      return t("Deny");
  }
}

function PermissionDetailPage({
  title,
  action,
  notice,
  onBack,
  testId = "permissions-detail",
  backTestId = "permissions-detail-back",
  children,
}: {
  title: string;
  action?: ReactNode;
  notice: { kind: "ok" | "error"; text: string } | null;
  onBack: () => void;
  testId?: string;
  backTestId?: string;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div data-testid={testId} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          data-testid={backTestId}
          onClick={onBack}
        >
          <ArrowLeft data-icon="inline-start" />
          {t("Back")}
        </Button>
        <h3
          data-testid={`${testId}-title`}
          className="min-w-0 flex-1 truncate text-[16px] font-semibold text-text-primary"
        >
          {title}
        </h3>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
      {notice ? (
        <AlertBanner tone={notice.kind} testId="permissions-notice">
          {t(notice.text)}
        </AlertBanner>
      ) : null}
      {children}
    </div>
  );
}

function PermissionDetailSection({
  label,
  action,
  testId,
  children,
}: {
  label: string;
  action?: ReactNode;
  testId: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 px-1">
        <h4 className="min-w-0 flex-1 text-subheadline-medium text-text-secondary">
          {label}
        </h4>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
      <SettingsGroup testId={testId}>{children}</SettingsGroup>
    </section>
  );
}

function PermissionItemRow({
  item,
  actionTestId,
  actionLabel,
  onAction,
}: {
  item: PermissionOverviewItem;
  actionTestId: string;
  actionLabel: string;
  onAction: () => void;
}) {
  const { t } = useI18n();
  const detail = overviewItemDetail(t, item);
  return (
    <SettingRow
      testId={`permissions-item-${item.id}`}
      label={item.name}
      description={detail}
      control={
        <span className="flex items-center gap-2">
          {item.effect ? (
            <Badge tone={overviewEffectTone(item.effect)}>
              {effectLabel(t, item.effect)}
            </Badge>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid={actionTestId}
            onClick={onAction}
          >
            {actionLabel}
          </Button>
        </span>
      }
    />
  );
}

function DetailRows({ children }: { children: ReactNode }) {
  return <div className="flex flex-col divide-y divide-fill-divider">{children}</div>;
}

function PermissionsPanelFrame({ children }: { children: ReactNode }) {
  return (
    <div data-testid="settings-permissions-panel" className="flex flex-col gap-5">
      {children}
    </div>
  );
}

export function PermissionsSettingsPanel({
  onOpenTab = () => undefined,
  onOpenLibrary = () => undefined,
}: {
  onOpenTab?: (tab: SettingsTab) => void;
  onOpenLibrary?: () => void;
} = {}) {
  const { t } = useI18n();
  const {
    connectorDefault,
    networkDefault,
    groups,
    loading,
    domains,
    domainDraft,
    setDomainDraft,
    busy,
    notice,
    setConnector,
    setNetwork,
    addDomain,
    deleteDomain,
    refreshOverview,
  } = usePermissionsSettings();
  const [detail, setDetail] = useState<PermissionDetailId | null>(null);
  const [editor, setEditor] = useState<PolicyEditorState | null>(null);
  const prefillNonceRef = useRef(0);
  const domainInputRef = useRef<HTMLInputElement | null>(null);

  const groupById = (id: string) => groups.find((group) => group.id === id);
  const connectorsGroup = groupById("connectors");
  const toolPoliciesGroup = groupById("tool_policies");
  const websitesGroup = groupById("websites");
  const spacesGroup = groupById("spaces");
  const routinesGroup = groupById("routines");
  const directNetworkGroup = groupById("direct_network");

  const connectorItems = connectorsGroup?.items ?? [];
  const toolPolicyItems = toolPoliciesGroup?.items ?? [];
  const websiteItems = websitesGroup?.items ?? [];
  const spaceItems = spacesGroup?.items ?? [];
  const routineItems = routinesGroup?.items ?? [];

  const managementRows: Array<{
    id: PermissionDetailId;
    label: string;
    count: number;
  }> = [
    {
      id: "connectors",
      label: t("Connectors"),
      count: (connectorsGroup?.count ?? 0) + (toolPoliciesGroup?.count ?? 0),
    },
    {
      id: "websites",
      label: t("Websites"),
      count: websitesGroup?.count ?? 0,
    },
    {
      id: "spaces",
      label: t("Spaces"),
      count: spacesGroup?.count ?? 0,
    },
    {
      id: "routines",
      label: t("Scheduled tasks"),
      count: routinesGroup?.count ?? 0,
    },
    {
      id: "direct_network",
      label: t("Direct network protocol"),
      count: directNetworkGroup?.count ?? 0,
    },
  ];

  const openPolicyEditor = (
    target: PolicyEditorTarget,
    mode: "edit" | "new",
    policyId?: string,
  ) => {
    prefillNonceRef.current += 1;
    setEditor({
      target,
      prefill: {
        nonce: prefillNonceRef.current,
        mode,
        ...(policyId ? { policyId } : {}),
      },
    });
  };

  const openDetail = (id: PermissionDetailId) => {
    setEditor(null);
    setDetail(id);
  };

  const closeDetail = () => {
    setEditor(null);
    setDetail(null);
  };

  const closePolicyEditor = () => {
    setEditor(null);
    void refreshOverview();
  };

  if (editor) {
    const editorTitle =
      editor.prefill.mode === "edit"
        ? t("Edit policy")
        : editor.target === "websites"
          ? t("New website policy")
          : t("New tool policy");
    return (
      <PermissionsPanelFrame>
        <PermissionDetailPage
          title={editorTitle}
          notice={null}
          onBack={closePolicyEditor}
          testId="permissions-policy-editor"
          backTestId="permissions-editor-back"
        >
          <SentinelView prefill={editor.prefill} />
        </PermissionDetailPage>
      </PermissionsPanelFrame>
    );
  }

  if (detail === "connectors") {
    return (
      <PermissionsPanelFrame>
        <PermissionDetailPage
          title={t("Connectors")}
          notice={notice}
          onBack={closeDetail}
          action={
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="permissions-manage-connectors"
              onClick={() => onOpenTab("connectors")}
            >
              {t("Manage connectors")}
            </Button>
          }
        >
          <PermissionDetailSection
            label={t("Connectors")}
            testId="permissions-detail-connectors"
          >
            {connectorItems.length === 0 ? (
              <EmptyState
                testId="permissions-empty-connectors"
                title={t("No connectors configured yet")}
                className="py-6"
                action={
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid="permissions-empty-action-connectors"
                    onClick={() => onOpenTab("connectors")}
                  >
                    {t("Manage connectors")}
                  </Button>
                }
              />
            ) : (
              <DetailRows>
                {connectorItems.map((item) => (
                  <PermissionItemRow
                    key={item.id}
                    item={item}
                    actionTestId={`permissions-open-${item.id}`}
                    actionLabel={t("Manage")}
                    onAction={() => onOpenTab("connectors")}
                  />
                ))}
              </DetailRows>
            )}
          </PermissionDetailSection>

          <PermissionDetailSection
            label={t("Tool policies")}
            testId="permissions-detail-tool-policies"
            action={
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="permissions-new-tool-policy"
                onClick={() => openPolicyEditor("connectors", "new")}
              >
                {t("New policy")}
              </Button>
            }
          >
            {toolPolicyItems.length === 0 ? (
              <EmptyState
                testId="permissions-empty-tool_policies"
                title={t("No tool policies yet. Default policies apply.")}
                className="py-6"
                action={
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid="permissions-empty-action-tool_policies"
                    onClick={() => openPolicyEditor("connectors", "new")}
                  >
                    {t("New policy")}
                  </Button>
                }
              />
            ) : (
              <DetailRows>
                {toolPolicyItems.map((item) => (
                  <PermissionItemRow
                    key={item.id}
                    item={item}
                    actionTestId={`permissions-edit-${item.id}`}
                    actionLabel={t("Edit")}
                    onAction={() =>
                      openPolicyEditor(
                        "connectors",
                        "edit",
                        item.referenceId ?? item.id,
                      )
                    }
                  />
                ))}
              </DetailRows>
            )}
          </PermissionDetailSection>
        </PermissionDetailPage>
      </PermissionsPanelFrame>
    );
  }

  if (detail === "websites") {
    return (
      <PermissionsPanelFrame>
        <PermissionDetailPage
          title={t("Websites")}
          notice={notice}
          onBack={closeDetail}
          action={
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="permissions-new-website-policy"
              onClick={() => openPolicyEditor("websites", "new")}
            >
              {t("New website policy")}
            </Button>
          }
        >
          <PermissionDetailSection
            label={t("Website policies")}
            testId="permissions-detail-websites"
          >
            {websiteItems.length === 0 ? (
              <EmptyState
                testId="permissions-empty-websites"
                title={t("No website policies yet")}
                className="py-6"
                action={
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid="permissions-empty-action-websites"
                    onClick={() => openPolicyEditor("websites", "new")}
                  >
                    {t("New website policy")}
                  </Button>
                }
              />
            ) : (
              <DetailRows>
                {websiteItems.map((item) => (
                  <PermissionItemRow
                    key={item.id}
                    item={item}
                    actionTestId={`permissions-edit-${item.id}`}
                    actionLabel={t("Edit")}
                    onAction={() =>
                      openPolicyEditor(
                        "websites",
                        "edit",
                        item.referenceId ?? item.id,
                      )
                    }
                  />
                ))}
              </DetailRows>
            )}
          </PermissionDetailSection>
        </PermissionDetailPage>
      </PermissionsPanelFrame>
    );
  }

  if (detail === "spaces") {
    return (
      <PermissionsPanelFrame>
        <PermissionDetailPage
          title={t("Spaces")}
          notice={notice}
          onBack={closeDetail}
        >
          <PermissionDetailSection
            label={t("Spaces")}
            testId="permissions-detail-spaces"
            action={
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="permissions-open-library"
                onClick={onOpenLibrary}
              >
                {t("Open Library")}
              </Button>
            }
          >
            {spaceItems.length === 0 ? (
              <EmptyState
                testId="permissions-empty-spaces"
                title={t("No space artifacts yet")}
                className="py-6"
                action={
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid="permissions-empty-action-spaces"
                    onClick={onOpenLibrary}
                  >
                    {t("Open Library")}
                  </Button>
                }
              />
            ) : (
              <DetailRows>
                {spaceItems.map((item) => (
                  <PermissionItemRow
                    key={item.id}
                    item={item}
                    actionTestId={`permissions-open-${item.id}`}
                    actionLabel={t("Open")}
                    onAction={onOpenLibrary}
                  />
                ))}
              </DetailRows>
            )}
          </PermissionDetailSection>
        </PermissionDetailPage>
      </PermissionsPanelFrame>
    );
  }

  if (detail === "routines") {
    return (
      <PermissionsPanelFrame>
        <PermissionDetailPage
          title={t("Scheduled tasks")}
          notice={notice}
          onBack={closeDetail}
          action={
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="permissions-manage-routines"
              onClick={() => onOpenTab("notifications")}
            >
              {t("Manage routines")}
            </Button>
          }
        >
          <PermissionDetailSection
            label={t("Scheduled tasks")}
            testId="permissions-detail-routines"
          >
            {routineItems.length === 0 ? (
              <EmptyState
                testId="permissions-empty-routines"
                title={t("No scheduled tasks yet")}
                className="py-6"
                action={
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid="permissions-empty-action-routines"
                    onClick={() => onOpenTab("notifications")}
                  >
                    {t("Manage routines")}
                  </Button>
                }
              />
            ) : (
              <DetailRows>
                {routineItems.map((item) => (
                  <PermissionItemRow
                    key={item.id}
                    item={item}
                    actionTestId={`permissions-open-${item.id}`}
                    actionLabel={t("Manage")}
                    onAction={() => onOpenTab("notifications")}
                  />
                ))}
              </DetailRows>
            )}
          </PermissionDetailSection>
        </PermissionDetailPage>
      </PermissionsPanelFrame>
    );
  }

  if (detail === "direct_network") {
    return (
      <PermissionsPanelFrame>
        <PermissionDetailPage
          title={t("Direct network protocol")}
          notice={notice}
          onBack={closeDetail}
        >
          <div
            data-testid="permissions-detail-direct-network"
            className="flex flex-col gap-2"
          >
            <PermissionDetailSection
              label={t("Passthrough exceptions")}
              testId="permissions-detail-direct-network-controls"
            >
              <form
                className="flex gap-2 p-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  void addDomain();
                }}
              >
                <Input
                  ref={domainInputRef}
                  data-testid="passthrough-domain-input"
                  value={domainDraft}
                  onChange={(event) => setDomainDraft(event.target.value)}
                  placeholder="example.com"
                  aria-label={t("Direct network domain")}
                  className="h-9 min-w-0 flex-1 font-mono text-[12px]"
                />
                <Button
                  type="submit"
                  size="sm"
                  data-testid="passthrough-domain-add"
                  disabled={busy || !domainDraft.trim()}
                >
                  {t("Add")}
                </Button>
              </form>
              {domains.length === 0 ? (
                <EmptyState
                  testId="permissions-empty-direct_network"
                  title={t("No direct network domains yet")}
                  className="py-6"
                  action={
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      data-testid="permissions-empty-action-direct_network"
                      onClick={() => domainInputRef.current?.focus()}
                    >
                      {t("Add direct network domain")}
                    </Button>
                  }
                />
              ) : (
                <DetailRows>
                  {domains.map((domain) => (
                    <div
                      key={domain.id}
                      data-testid="passthrough-domain-row"
                      className="flex min-h-[46px] items-center gap-2 px-3 py-2"
                    >
                      <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-text-primary">
                        {domain.domain}
                      </span>
                      {domain.description ? (
                        <span className="hidden max-w-[45%] truncate text-footnote text-text-secondary sm:block">
                          {domain.description}
                        </span>
                      ) : null}
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        data-testid="passthrough-domain-delete"
                        aria-label={t("Delete")}
                        disabled={busy}
                        onClick={() => void deleteDomain(domain.id)}
                      >
                        <Trash2 data-icon="inline-start" />
                      </Button>
                    </div>
                  ))}
                </DetailRows>
              )}
            </PermissionDetailSection>
          </div>
        </PermissionDetailPage>
      </PermissionsPanelFrame>
    );
  }

  return (
    <PermissionsPanelFrame>
      <div data-testid="permission-preset-settings" className="flex flex-col gap-5">
        <PermissionPresetCard
          title={t("Connector default settings")}
          partialSubtitle={t(
            "Before actions that may share your information or make an important change",
          )}
          alwaysSubtitle={t("Before any action")}
          value={connectorDefault}
          onChange={(value) => void setConnector(value)}
          testIdPrefix="connector-default"
        />
        <PermissionPresetCard
          title={t("Web access default settings")}
          partialSubtitle={t(
            "When your information may be shared, or when visiting unfamiliar websites",
          )}
          alwaysSubtitle={t("Ask before visiting any website")}
          value={networkDefault}
          onChange={(value) => void setNetwork(value)}
          testIdPrefix="network-default"
        />
      </div>

      {notice ? (
        <AlertBanner tone={notice.kind} testId="permissions-notice">
          {t(notice.text)}
        </AlertBanner>
      ) : null}

      <SettingsGroup
        label={t("Manage permissions")}
        testId="permissions-overview"
      >
        <div className="flex flex-col divide-y divide-fill-divider">
          {managementRows.map((row) => (
            <SettingRow
              key={row.id}
              testId={`permissions-group-${row.id}`}
              label={row.label}
              control={
                <span className="flex items-center gap-1 text-[13px] text-text-secondary">
                  <span data-testid={`permissions-count-${row.id}`}>
                    {loading ? "…" : row.count}
                  </span>
                  <ChevronRight className="size-4 text-text-tertiary" />
                </span>
              }
              onClick={() => openDetail(row.id)}
            />
          ))}
        </div>
      </SettingsGroup>
    </PermissionsPanelFrame>
  );
}
