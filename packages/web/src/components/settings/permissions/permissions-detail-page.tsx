import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import type { PermissionOverviewItem } from "@muse/shared";
import { useI18n } from "../../../lib/i18n";
import { AlertBanner } from "../../ui/alert-banner";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { SettingRow, SettingsGroup } from "../../common/setting-row";
import {
  effectLabel,
  overviewEffectTone,
  overviewItemDetail,
  type PermissionNotice,
} from "./permissions-view-model";

export function PermissionsPanelFrame({ children }: { children: ReactNode }) {
  return (
    <div data-testid="settings-permissions-panel" className="flex flex-col gap-5">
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
    <div data-testid={testId} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          data-testid={backTestId}
          onClick={onBack}
        >
          <ArrowLeft data-icon="inline-start" />
          {t("Back")}
        </Button>
        <h3
          data-testid={`${testId}-title`}
          className="min-w-0 flex-1 truncate text-[16px] font-semibold text-text-primary"
        >
          {title}
        </h3>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
      {notice ? (
        <AlertBanner tone={notice.kind} testId="permissions-notice">
          {t(notice.text)}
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
    <section className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 px-1">
        <h4 className="min-w-0 flex-1 text-subheadline-medium text-text-secondary">
          {label}
        </h4>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
      <SettingsGroup testId={testId}>{children}</SettingsGroup>
    </section>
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
