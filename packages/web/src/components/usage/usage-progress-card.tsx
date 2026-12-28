import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Badge } from "../ui/badge";
import { Progress } from "../ui/progress";
import { formatPercent, formatTokens, formatUsd } from "./usage-format";

export interface UsageProgressCardProps {
  testId: string;
  title: string;
  subtitle: string;
  spentUsd: number;
  limitUsd: number;
  ratio: number;
  exceeded: boolean;
  inputTokens: number;
  outputTokens: number;
  calls: number;
}

/** Presentational daily/monthly usage progress card. */
export function UsageProgressCard({
  testId,
  title,
  subtitle,
  spentUsd,
  limitUsd,
  ratio,
  exceeded,
  inputTokens,
  outputTokens,
  calls,
}: UsageProgressCardProps) {
  const { t } = useI18n();
  const percent = Math.max(0, Math.min(100, Math.round(ratio * 100)));
  return (
    <div
      data-testid={testId}
      data-exceeded={exceeded ? "true" : "false"}
      className={cn(
        "rounded-2xl border bg-fill-primary p-4 backdrop-blur",
        exceeded
          ? "border-[color-mix(in_srgb,var(--text-warning)_25%,transparent)]"
          : "border-fill-divider",
      )}
    >
      <div className="flex items-start gap-2">
        <div>
          <h2 className="text-[13.5px] font-semibold text-text-primary">
            {title}
          </h2>
          <p className="mt-0.5 text-[11.5px] text-text-tertiary">
            {subtitle}
          </p>
        </div>
        <Badge
          tone={exceeded ? "warning" : "success"}
          framed
          className="ml-auto"
        >
          {t(exceeded ? "Hard stop reached" : "Within budget")}
        </Badge>
      </div>

      <div className="mt-3 flex items-baseline gap-2">
        <span className="font-mono text-[22px] font-semibold tracking-[-0.03em] text-text-primary">
          {formatUsd(spentUsd)}
        </span>
        <span className="text-[12px] text-text-tertiary">
          {t("of")} {formatUsd(limitUsd)}
        </span>
        <span className="ml-auto font-mono text-[11.5px] text-text-secondary">
          {formatPercent(ratio)}
        </span>
      </div>

      <Progress
        value={percent}
        label={title}
        tone={exceeded ? "warning" : "default"}
        className="mt-2.5"
      />

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-text-secondary">
        <span>
          {t("{count} input tokens", { count: formatTokens(inputTokens) })}
        </span>
        <span>
          {t("{count} output tokens", { count: formatTokens(outputTokens) })}
        </span>
        <span>{t("{count} calls", { count: calls })}</span>
      </div>
    </div>
  );
}
