import { ChevronRight } from "lucide-react";
import type { PermissionPresetValue } from "@muse/shared";
import { useI18n } from "../../../lib/i18n";
import { AlertBanner } from "../../ui/alert-banner";
import { RadioCardGroup } from "../../ui/radio-card-group";
import { SettingRow, SettingsGroup } from "../../common/setting-row";
import type {
  PermissionDetailId,
  PermissionManagementRow,
  PermissionNotice,
} from "./permissions-view-model";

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

export function PermissionsOverview({
  connectorDefault,
  networkDefault,
  onConnectorDefaultChange,
  onNetworkDefaultChange,
  notice,
  loading,
  rows,
  onOpenDetail,
}: {
  connectorDefault: PermissionPresetValue;
  networkDefault: PermissionPresetValue;
  onConnectorDefaultChange: (value: PermissionPresetValue) => void;
  onNetworkDefaultChange: (value: PermissionPresetValue) => void;
  notice: PermissionNotice | null;
  loading: boolean;
  rows: PermissionManagementRow[];
  onOpenDetail: (id: PermissionDetailId) => void;
}) {
  const { t } = useI18n();
  return (
    <>
      <div data-testid="permission-preset-settings" className="flex flex-col gap-5">
        <PermissionPresetCard
          title={t("Connector default settings")}
          partialSubtitle={t(
            "Before actions that may share your information or make an important change",
          )}
          alwaysSubtitle={t("Before any action")}
          value={connectorDefault}
          onChange={onConnectorDefaultChange}
          testIdPrefix="connector-default"
        />
        <PermissionPresetCard
          title={t("Web access default settings")}
          partialSubtitle={t(
            "When your information may be shared, or when visiting unfamiliar websites",
          )}
          alwaysSubtitle={t("Ask before visiting any website")}
          value={networkDefault}
          onChange={onNetworkDefaultChange}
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
          {rows.map((row) => (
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
              onClick={() => onOpenDetail(row.id)}
            />
          ))}
        </div>
      </SettingsGroup>
    </>
  );
}
