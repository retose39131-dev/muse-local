import { ArrowDown, ArrowUp, Pencil, Trash2 } from "lucide-react";
import type { PolicyDto } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import {
  effectBadgeTone,
  policyMatchSummary,
  sentinelEffectLabel,
} from "./sentinel-view-model";

export interface SentinelPolicyRowProps {
  policy: PolicyDto;
  index: number;
  totalCount: number;
  busy: boolean;
  onEdit: (policy: PolicyDto) => void;
  onDelete: (policy: PolicyDto) => void;
  onMove: (index: number, direction: -1 | 1) => void;
  onToggleEnabled: (policy: PolicyDto) => void;
}

export function SentinelPolicyRow({
  policy,
  index,
  totalCount,
  busy,
  onEdit,
  onDelete,
  onMove,
  onToggleEnabled,
}: SentinelPolicyRowProps) {
  const { t } = useI18n();

  return (
    <Card variant="glass" asChild>
      <div
        data-testid="policy-card"
        data-policy-id={policy.id}
        data-effect={policy.effect}
        className={cn("p-3.5 shadow-sm", !policy.enabled && "opacity-60")}
      >
        <div className="flex flex-wrap items-start gap-2">
          <Badge tone={effectBadgeTone(policy.effect)} framed>
            {t(sentinelEffectLabel(policy.effect))}
          </Badge>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13.5px] font-semibold text-text-primary">
              {policy.name}
            </p>
            <p className="mt-0.5 break-all font-mono text-[11px] text-text-secondary">
              {policyMatchSummary(policy)}
            </p>
          </div>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t("Move policy up")}
              data-testid="policy-move-up"
              disabled={busy || index === 0}
              onClick={() => onMove(index, -1)}
            >
              <ArrowUp />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t("Move policy down")}
              data-testid="policy-move-down"
              disabled={busy || index === totalCount - 1}
              onClick={() => onMove(index, 1)}
            >
              <ArrowDown />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t("Edit policy")}
              data-testid="policy-edit"
              disabled={busy}
              onClick={() => onEdit(policy)}
            >
              <Pencil />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t("Delete policy")}
              data-testid="policy-delete"
              disabled={busy}
              onClick={() => onDelete(policy)}
              className="text-text-destructive"
            >
              <Trash2 />
            </Button>
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[10.5px] text-text-tertiary">
          <span>{t("Priority order #{order}", { order: index + 1 })}</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="policy-toggle-enabled"
            disabled={busy}
            onClick={() => onToggleEnabled(policy)}
            className="h-6 rounded-full px-2 text-caption-2"
          >
            {t(policy.enabled ? "Enabled" : "Disabled")}
          </Button>
        </div>
      </div>
    </Card>
  );
}
