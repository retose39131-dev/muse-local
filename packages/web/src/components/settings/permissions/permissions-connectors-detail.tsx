import { Calendar, ChevronRight, Mail, Plug, Server } from "lucide-react";
import type { PermissionOverviewItem } from "@muse/shared";
import { useI18n } from "../../../lib/i18n";
import { SettingRow } from "../../common/setting-row";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { EmptyState } from "../../ui/empty-state";
import {
  DetailRows,
  PermissionDetailPage,
  PermissionDetailSection,
  PermissionItemRow,
} from "./permissions-detail-page";
import type {
  PermissionsDetailCallbacks,
  PermissionsDetailData,
} from "./permissions-detail-types";
import {
  connectorTargetFromItem,
  effectLabel,
  overviewEffectTone,
  overviewItemDetail,
  overviewItemName,
} from "./permissions-view-model";

function ConnectorIcon({ item }: { item: PermissionOverviewItem }) {
  if (item.kind === "mcp") {
    return <Server className="size-4 text-text-secondary" aria-hidden="true" />;
  }
  if (item.referenceId === "gmail") {
    return <Mail className="size-4 text-text-secondary" aria-hidden="true" />;
  }
  if (item.referenceId === "calendar") {
    return (
      <Calendar className="size-4 text-text-secondary" aria-hidden="true" />
    );
  }
  return <Plug className="size-4 text-text-secondary" aria-hidden="true" />;
}

export function ConnectorsDetail({
  data,
  callbacks,
}: {
  data: PermissionsDetailData;
  callbacks: PermissionsDetailCallbacks;
}) {
  const { t } = useI18n();

  const handleOpenConnector = (item: PermissionOverviewItem) => {
    const target = connectorTargetFromItem(item);
    if (target && callbacks.onSelectConnector) {
      callbacks.onSelectConnector(target);
      return;
    }
    if (item.editable) {
      callbacks.onOpenPolicyEditor(
        "connectors",
        "edit",
        item.referenceId ?? item.id,
      );
      return;
    }
    callbacks.onOpenTab("connectors");
  };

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
      <PermissionDetailSection
        label={t("Connectors")}
        testId="permissions-detail-connectors"
      >
        {data.connectorItems.length === 0 ? (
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
                onClick={() => callbacks.onOpenTab("connectors")}
              >
                {t("Manage connectors")}
              </Button>
            }
          />
        ) : (
          <DetailRows>
            {data.connectorItems.map((item) => {
              const detail = overviewItemDetail(t, item);
              return (
                <SettingRow
                  key={item.id}
                  testId={`permissions-open-${item.id}`}
                  icon={<ConnectorIcon item={item} />}
                  label={overviewItemName(t, item)}
                  description={detail}
                  onClick={() => handleOpenConnector(item)}
                  control={
                    <span className="flex items-center gap-2">
                      {item.effect ? (
                        <Badge tone={overviewEffectTone(item.effect)}>
                          {effectLabel(t, item.effect)}
                        </Badge>
                      ) : null}
                      <ChevronRight
                        className="size-4 text-text-tertiary"
                        aria-hidden="true"
                      />
                    </span>
                  }
                />
              );
            })}
          </DetailRows>
        )}
      </PermissionDetailSection>

      {data.toolPolicyItems.length > 0 ? (
        <PermissionDetailSection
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
        >
          <DetailRows>
            {data.toolPolicyItems.map((item) => (
              <PermissionItemRow
                key={item.id}
                item={item}
                actionTestId={`permissions-edit-${item.id}`}
                actionLabel={t("Edit")}
                onAction={() =>
                  callbacks.onOpenPolicyEditor(
                    "connectors",
                    "edit",
                    item.referenceId ?? item.id,
                  )
                }
              />
            ))}
          </DetailRows>
        </PermissionDetailSection>
      ) : (
        <div className="flex items-center justify-between px-1 pt-1">
          <span className="text-footnote text-text-tertiary">
            {t("Custom tool policies")}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="permissions-new-tool-policy"
            onClick={() => callbacks.onOpenPolicyEditor("connectors", "new")}
          >
            {t("New policy")}
          </Button>
        </div>
      )}
    </PermissionDetailPage>
  );
}
