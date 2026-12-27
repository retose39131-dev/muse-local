import { useRef, useState } from "react";
import { usePermissionsSettings } from "../../hooks/use-settings-panels";
import { useI18n } from "../../lib/i18n";
import type { SettingsTab } from "./settings-modal";
import {
  PermissionsPanelFrame,
} from "./permissions/permissions-detail-page";
import {
  PermissionsDetailView,
  type PermissionsDetailCallbacks,
  type PermissionsDetailData,
} from "./permissions/permissions-detail-pages";
import { PermissionsOverview } from "./permissions/permissions-overview";
import { PermissionsPolicyEditorModal } from "./permissions/permissions-policy-editor-modal";
import {
  buildManagementRows,
  type PermissionDetailId,
  type PolicyEditorState,
  type PolicyEditorTarget,
} from "./permissions/permissions-view-model";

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

  const detailData: PermissionsDetailData = {
    connectorItems: connectorsGroup?.items ?? [],
    toolPolicyItems: toolPoliciesGroup?.items ?? [],
    websiteItems: websitesGroup?.items ?? [],
    spaceItems: spacesGroup?.items ?? [],
    routineItems: routinesGroup?.items ?? [],
    domains,
    domainDraft,
    busy,
    notice,
    domainInputRef,
  };
  const managementRows = buildManagementRows(t, {
    connectors:
      (connectorsGroup?.count ?? 0) + (toolPoliciesGroup?.count ?? 0),
    websites: websitesGroup?.count ?? 0,
    spaces: spacesGroup?.count ?? 0,
    routines: routinesGroup?.count ?? 0,
    directNetwork: directNetworkGroup?.count ?? 0,
  });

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
    const title =
      editor.prefill.mode === "edit"
        ? t("Edit policy")
        : editor.target === "websites"
          ? t("New website policy")
          : t("New tool policy");
    return (
      <PermissionsPanelFrame>
        <PermissionsPolicyEditorModal
          title={title}
          prefill={editor.prefill}
          onClose={closePolicyEditor}
        />
      </PermissionsPanelFrame>
    );
  }

  if (detail) {
    const callbacks: PermissionsDetailCallbacks = {
      onBack: closeDetail,
      onOpenTab,
      onOpenLibrary,
      onOpenPolicyEditor: openPolicyEditor,
      onDomainDraftChange: setDomainDraft,
      onAddDomain: () => void addDomain(),
      onDeleteDomain: (id) => void deleteDomain(id),
    };
    return (
      <PermissionsPanelFrame>
        <PermissionsDetailView
          detail={detail}
          data={detailData}
          callbacks={callbacks}
        />
      </PermissionsPanelFrame>
    );
  }

  return (
    <PermissionsPanelFrame>
      <PermissionsOverview
        connectorDefault={connectorDefault}
        networkDefault={networkDefault}
        onConnectorDefaultChange={(value) => void setConnector(value)}
        onNetworkDefaultChange={(value) => void setNetwork(value)}
        notice={notice}
        loading={loading}
        rows={managementRows}
        onOpenDetail={openDetail}
      />
    </PermissionsPanelFrame>
  );
}
