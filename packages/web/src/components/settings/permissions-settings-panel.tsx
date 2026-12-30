import { useRef, useState } from "react";
import { usePermissionsSettings } from "../../hooks/use-settings-panels";
import { useI18n } from "../../lib/i18n";
import { queueRoutineEditDraft } from "../../lib/routine-edit-draft";
import type { SettingsTab } from "./settings-modal";
import { PermissionsConnectorDrilldown } from "./permissions/permissions-connector-drilldown";
import { PermissionsPanelFrame } from "./permissions/permissions-detail-page";
import {
  PermissionsDetailView,
  type PermissionsDetailCallbacks,
  type PermissionsDetailData,
} from "./permissions/permissions-detail-pages";
import { PermissionsOverview } from "./permissions/permissions-overview";
import { PermissionsPolicyEditorPage } from "./permissions/permissions-policy-editor-page";
import {
  buildManagementRows,
  policyEditorPageProps,
  type ConnectorPermissionTarget,
  type PermissionDetailId,
  type PolicyEditorState,
  type PolicyEditorTarget,
} from "./permissions/permissions-view-model";

export function PermissionsSettingsPanel({
  onOpenTab = () => undefined,
  onOpenLibrary = () => undefined,
  onOpenSpaceById,
}: {
  onOpenTab?: (tab: SettingsTab) => void;
  onOpenLibrary?: () => void;
  onOpenSpaceById?: (spaceId: string) => void;
} = {}) {
  const { t } = useI18n();
  const permissions = usePermissionsSettings();
  const { connectorDefault, networkDefault, groups, loading, notice, setConnector, setNetwork, refreshOverview, resetDefaults, busy } = permissions;
  const [detail, setDetail] = useState<PermissionDetailId | null>(null);
  const [selectedConnector, setSelectedConnector] = useState<ConnectorPermissionTarget | null>(null);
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

  const detailData: PermissionsDetailData = {
    connectorItems: connectorsGroup?.items ?? [],
    toolPolicyItems: toolPoliciesGroup?.items ?? [],
    websiteItems: websitesGroup?.items ?? [],
    spaceItems: spacesGroup?.items ?? [],
    routineItems: routinesGroup?.items ?? [],
    domains: permissions.domains,
    domainDraft: permissions.domainDraft,
    domainDescriptionDraft: permissions.domainDescriptionDraft,
    busy: permissions.busy,
    addingDomain: permissions.addingDomain,
    notice: permissions.notice,
    domainInputRef,
  };
  const managementRows = buildManagementRows(t, {
    connectors: (connectorsGroup?.count ?? 0) + (toolPoliciesGroup?.count ?? 0),
    websites: websitesGroup?.count ?? 0,
    spaces: spacesGroup?.count ?? 0,
    routines: routinesGroup?.count ?? 0,
    directNetwork: directNetworkGroup?.count ?? 0,
  });

  const openPolicyEditor = (target: PolicyEditorTarget, mode: "edit" | "new", policyId?: string) => {
    prefillNonceRef.current += 1;
    setEditor({ target, prefill: { nonce: prefillNonceRef.current, mode, ...(policyId ? { policyId } : {}) } });
  };
  const selectDetail = (id: PermissionDetailId | null) => {
    setEditor(null);
    setSelectedConnector(null);
    setDetail(id);
  };
  const closePolicyEditor = () => { setEditor(null); void refreshOverview(); };

  if (editor) {
    return (
      <PermissionsPanelFrame>
        <PermissionsPolicyEditorPage {...policyEditorPageProps(t, editor)} onClose={closePolicyEditor} />
      </PermissionsPanelFrame>
    );
  }

  if (selectedConnector) {
    return (
      <PermissionsPanelFrame>
        <PermissionsConnectorDrilldown
          target={selectedConnector}
          connectorDefault={connectorDefault}
          onMutated={refreshOverview}
          onBack={() => setSelectedConnector(null)}
          onManageConnectors={() => onOpenTab("connectors")}
        />
      </PermissionsPanelFrame>
    );
  }

  if (detail) {
    const callbacks: PermissionsDetailCallbacks = {
      onBack: () => selectDetail(null), onOpenTab, onOpenLibrary, onOpenSpaceById,
      onEditRoutine: (routineId) => { queueRoutineEditDraft(routineId); onOpenTab("notifications"); },
      onSelectConnector: setSelectedConnector, onOpenPolicyEditor: openPolicyEditor,
      onDomainDraftChange: permissions.setDomainDraft,
      onDomainDescriptionDraftChange: permissions.setDomainDescriptionDraft,
      onAddDomain: () => void permissions.addDomain(),
      onToggleDomain: (domain, enabled) => void permissions.toggleDomain(domain, enabled),
      onDeleteDomain: (id) => void permissions.deleteDomain(id),
    };
    return (
      <PermissionsPanelFrame>
        <PermissionsDetailView detail={detail} data={detailData} callbacks={callbacks} />
      </PermissionsPanelFrame>
    );
  }

  return (
    <PermissionsPanelFrame>
      <PermissionsOverview
        connectorDefault={connectorDefault} networkDefault={networkDefault}
        onConnectorDefaultChange={(value) => void setConnector(value)}
        onNetworkDefaultChange={(value) => void setNetwork(value)}
        notice={notice} loading={loading} rows={managementRows}
        onOpenDetail={selectDetail}
        onOpenSentinel={() => setEditor({ target: "sentinel", prefill: null })}
        onResetDefaults={() => void resetDefaults()} busy={busy}
      />
    </PermissionsPanelFrame>
  );
}
