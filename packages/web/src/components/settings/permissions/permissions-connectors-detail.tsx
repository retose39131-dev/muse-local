import { useI18n } from "../../../lib/i18n";
import { Button } from "../../ui/button";
import { PermissionDetailPage } from "./permissions-detail-page";
import { PermissionItemsSection } from "./permissions-detail-sections";
import type {
  PermissionsDetailCallbacks,
  PermissionsDetailData,
} from "./permissions-detail-types";

export function ConnectorsDetail({
  data,
  callbacks,
}: {
  data: PermissionsDetailData;
  callbacks: PermissionsDetailCallbacks;
}) {
  const { t } = useI18n();
  return (
    <PermissionDetailPage
      title={t("Connectors")}
      notice={data.notice}
      onBack={callbacks.onBack}
      action={
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="permissions-manage-connectors"
          onClick={() => callbacks.onOpenTab("connectors")}
        >
          {t("Manage connectors")}
        </Button>
      }
    >
      <PermissionItemsSection
        label={t("Connectors")}
        testId="permissions-detail-connectors"
        items={data.connectorItems}
        emptyTestId="permissions-empty-connectors"
        emptyTitle={t("No connectors configured yet")}
        emptyActionLabel={t("Manage connectors")}
        emptyActionTestId="permissions-empty-action-connectors"
        onEmptyAction={() => callbacks.onOpenTab("connectors")}
        rowActionLabel={t("Manage")}
        rowActionTestId={(item) => `permissions-open-${item.id}`}
        onRowAction={() => callbacks.onOpenTab("connectors")}
      />
      <PermissionItemsSection
        label={t("Tool policies")}
        testId="permissions-detail-tool-policies"
        action={
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="permissions-new-tool-policy"
            onClick={() => callbacks.onOpenPolicyEditor("connectors", "new")}
          >
            {t("New policy")}
          </Button>
        }
        items={data.toolPolicyItems}
        emptyTestId="permissions-empty-tool_policies"
        emptyTitle={t("No tool policies yet. Default policies apply.")}
        emptyActionLabel={t("New policy")}
        emptyActionTestId="permissions-empty-action-tool_policies"
        onEmptyAction={() => callbacks.onOpenPolicyEditor("connectors", "new")}
        rowActionLabel={t("Edit")}
        rowActionTestId={(item) => `permissions-edit-${item.id}`}
        onRowAction={(item) =>
          callbacks.onOpenPolicyEditor(
            "connectors",
            "edit",
            item.referenceId ?? item.id,
          )
        }
      />
    </PermissionDetailPage>
  );
}
