import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import type { PermissionPresetValue } from "@muse/shared";
import { useI18n } from "../../../lib/i18n";
import { AlertBanner } from "../../ui/alert-banner";
import { ConfirmBar } from "../../ui/confirm-bar";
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
    <section className="flex flex-col">
      <h3 className="mb-1.5 text-subheadline-emphasized text-text-secondary">
        {title}
      </h3>
      <div className="rounded-16 bg-fill-secondary-elevated p-1.5">
        <RadioCardGroup
          divided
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
  onOpenSentinel,
  onResetDefaults,
  busy = false,
}: {
  connectorDefault: PermissionPresetValue;
  networkDefault: PermissionPresetValue;
  onConnectorDefaultChange: (value: PermissionPresetValue) => void;
  onNetworkDefaultChange: (value: PermissionPresetValue) => void;
  notice: PermissionNotice | null;
  loading: boolean;
  rows: PermissionManagementRow[];
  onOpenDetail: (id: PermissionDetailId) => void;
  onOpenSentinel?: () => void;
  onResetDefaults?: () => void;
  busy?: boolean;
}) {
  const { t } = useI18n();
  const [confirmingReset, setConfirmingReset] = useState(false);
  return (
    <>
      <div
        data-testid="permission-preset-settings"
        className="flex flex-col gap-6"
      >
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
          {notice.text}
        </AlertBanner>
      ) : null}

      <SettingsGroup
        label={t("Manage permissions")}
        divided
        testId="permissions-overview"
      >
        {rows.map((row) => (
          <SettingRow
            key={row.id}
            testId={`permissions-group-${row.id}`}
            label={row.label}
            disclosure="chevron"
            control={
              <span
                data-testid={`permissions-count-${row.id}`}
                className="text-subheadline text-text-secondary"
              >
                {loading ? "…" : row.count}
              </span>
            }
            onClick={() => onOpenDetail(row.id)}
          />
        ))}
      </SettingsGroup>

      {onOpenSentinel ? (
        <SettingsGroup
          label={t("Sentinel")}
          testId="permissions-sentinel-group"
        >
          <SettingRow
            testId="permissions-open-sentinel"
            icon={
              <ShieldCheck
                className="text-text-secondary"
                aria-hidden="true"
              />
            }
            label={t("Audit log & policy simulator")}
            description={t(
              "Review Sentinel decisions, export logs, and dry-run policies",
            )}
            disclosure="chevron"
            onClick={onOpenSentinel}
          />
        </SettingsGroup>
      ) : null}

      {onResetDefaults ? (
        confirmingReset ? (
          <ConfirmBar
            testId="permissions-reset-confirm"
            message={t(
              "Reset all approval policies, connector overrides, and presets to defaults?",
            )}
            confirmLabel={t("Reset to defaults")}
            cancelLabel={t("Cancel")}
            busy={busy}
            tone="danger"
            onConfirm={() => {
              setConfirmingReset(false);
              onResetDefaults();
            }}
            onCancel={() => setConfirmingReset(false)}
          />
        ) : (
          <SettingsGroup>
            <SettingRow
              testId="permissions-reset-defaults"
              label={t("Reset approval grants to defaults")}
              danger
              disabled={busy}
              onClick={() => setConfirmingReset(true)}
            />
          </SettingsGroup>
        )
      ) : null}
    </>
  );
}
