import { useI18n } from "../../../lib/i18n";
import { Button } from "../../ui/button";
import { PermissionDetailPage } from "./permissions-detail-page";
import { PermissionItemsSection } from "./permissions-detail-sections";
import type {
  PermissionsDetailCallbacks,
  PermissionsDetailData,
} from "./permissions-detail-types";

export function SpacesDetail({
  data,
  callbacks,
}: {
  data: PermissionsDetailData;
  callbacks: PermissionsDetailCallbacks;
}) {
  const { t } = useI18n();
  return (
    <PermissionDetailPage
      title={t("Spaces")}
      notice={data.notice}
      onBack={callbacks.onBack}
    >
      <PermissionItemsSection
        label={t("Spaces")}
        testId="permissions-detail-spaces"
        action={
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="permissions-open-library"
            onClick={callbacks.onOpenLibrary}
          >
            {t("Open Library")}
          </Button>
        }
        items={data.spaceItems}
        emptyTestId="permissions-empty-spaces"
        emptyTitle={t("No space artifacts yet")}
        emptyActionLabel={t("Open Library")}
        emptyActionTestId="permissions-empty-action-spaces"
        onEmptyAction={callbacks.onOpenLibrary}
        rowActionLabel={t("Open")}
        rowActionTestId={(item) => `permissions-open-${item.id}`}
        onRowAction={(item) => {
          if (item.referenceId && callbacks.onOpenSpaceById) {
            callbacks.onOpenSpaceById(item.referenceId);
          } else {
            callbacks.onOpenLibrary();
          }
        }}
      />
    </PermissionDetailPage>
  );
}
