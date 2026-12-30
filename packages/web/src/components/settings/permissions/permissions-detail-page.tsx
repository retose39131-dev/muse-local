import type { ReactNode } from "react";
import type { PermissionOverviewItem } from "@muse/shared";
import { useI18n } from "../../../lib/i18n";
import { AlertBanner } from "../../ui/alert-banner";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import {
  SettingRow,
  SettingsGroup,
  SettingsSubpageHeader,
} from "../../common/setting-row";
import {
  effectLabel,
  overviewEffectTone,
  overviewItemDetail,
  type PermissionNotice,
} from "./permissions-view-model";

export function PermissionsPanelFrame({ children }: { children: ReactNode }) {
  return (
    <div data-testid="settings-permissions-panel" className="flex flex-col gap-6">
      {children}
    </div>
  );
}

export function PermissionDetailPage({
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
  notice: PermissionNotice | null;
  onBack: () => void;
  testId?: string;
  backTestId?: string;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div data-testid={testId} className="flex flex-col gap-5">
      <SettingsSubpageHeader
        title={title}
        backLabel={t("Back")}
        onBack={onBack}
        action={action}
        backTestId={backTestId}
        titleTestId={`${testId}-title`}
      />
      {notice ? (
        <AlertBanner tone={notice.kind} testId="permissions-notice">
          {notice.text}
        </AlertBanner>
      ) : null}
      {children}
    </div>
  );
}

export function PermissionDetailSection({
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
    <SettingsGroup label={label} action={action} testId={testId}>
      {children}
    </SettingsGroup>
  );
}

export function PermissionItemRow({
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

export function DetailRows({ children }: { children: ReactNode }) {
  return <div className="flex flex-col divide-y divide-fill-divider">{children}</div>;
}
