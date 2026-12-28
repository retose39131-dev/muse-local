import { useI18n } from "../../../lib/i18n";
import { Button } from "../../ui/button";
import { PermissionDetailPage } from "./permissions-detail-page";
import { PermissionItemsSection } from "./permissions-detail-sections";
import type {
  PermissionsDetailCallbacks,
  PermissionsDetailData,
} from "./permissions-detail-types";

export function WebsitesDetail({
  data,
  callbacks,
}: {
  data: PermissionsDetailData;
  callbacks: PermissionsDetailCallbacks;
}) {
  const { t } = useI18n();
  return (
    <PermissionDetailPage
      title={t("Websites")}
      notice={data.notice}
      onBack={callbacks.onBack}
      action={
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="permissions-new-website-policy"
          onClick={() => callbacks.onOpenPolicyEditor("websites", "new")}
        >
          {t("New website policy")}
        </Button>
      }
    >
      <PermissionItemsSection
        label={t("Website policies")}
        testId="permissions-detail-websites"
        items={data.websiteItems}
        emptyTestId="permissions-empty-websites"
        emptyTitle={t("No website policies yet")}
        emptyActionLabel={t("New website policy")}
        emptyActionTestId="permissions-empty-action-websites"
        onEmptyAction={() => callbacks.onOpenPolicyEditor("websites", "new")}
        rowActionLabel={t("Edit")}
        rowActionTestId={(item) => `permissions-edit-${item.id}`}
        onRowAction={(item) =>
          callbacks.onOpenPolicyEditor(
            "websites",
            "edit",
            item.referenceId ?? item.id,
          )
        }
      />
    </PermissionDetailPage>
  );
}
