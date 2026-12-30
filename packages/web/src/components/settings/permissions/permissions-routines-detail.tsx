import { useI18n } from "../../../lib/i18n";
import { Button } from "../../ui/button";
import { PermissionDetailPage } from "./permissions-detail-page";
import { PermissionItemsSection } from "./permissions-detail-sections";
import type {
  PermissionsDetailCallbacks,
  PermissionsDetailData,
} from "./permissions-detail-types";

export function RoutinesDetail({
  data,
  callbacks,
}: {
  data: PermissionsDetailData;
  callbacks: PermissionsDetailCallbacks;
}) {
  const { t } = useI18n();
  return (
    <PermissionDetailPage
      title={t("Scheduled tasks")}
      notice={data.notice}
      onBack={callbacks.onBack}
      action={
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="permissions-manage-routines"
          onClick={() => callbacks.onOpenTab("notifications")}
        >
          {t("Manage routines")}
        </Button>
      }
    >
      <PermissionItemsSection
        label={t("Scheduled tasks")}
        testId="permissions-detail-routines"
        items={data.routineItems}
        emptyTestId="permissions-empty-routines"
        emptyTitle={t("No scheduled tasks yet")}
        emptyActionLabel={t("Manage routines")}
        emptyActionTestId="permissions-empty-action-routines"
        onEmptyAction={() => callbacks.onOpenTab("notifications")}
        rowActionLabel={t("Manage")}
        rowActionTestId={(item) => `permissions-open-${item.id}`}
        onRowAction={(item) => {
          if (item.referenceId && callbacks.onEditRoutine) {
            callbacks.onEditRoutine(item.referenceId);
            return;
          }
          callbacks.onOpenTab("notifications");
        }}
      />
    </PermissionDetailPage>
  );
}
