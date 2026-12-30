import { AlertCircle, Check, CheckCircle2, Circle, FileText } from "lucide-react";
import type { RunDetailResponse, RunStepDetailDto } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { stepDisplayTitle } from "../../lib/activity-status";
import { iconForStep, statusPill, stepStatusLabel } from "../../lib/task-detail";
import { cn } from "../../lib/utils";
import { EmptyState } from "../ui/empty-state";
import { Separator } from "../ui/separator";
import { Switch } from "../ui/switch";

export function TaskDetailTimeline({
  detail,
  visibleMainSteps,
  selectedId,
  onSelectId,
  showModelTurns,
  onShowModelTurnsChange,
}: {
  detail: RunDetailResponse;
  visibleMainSteps: RunStepDetailDto[];
  selectedId: string;
  onSelectId: (id: string) => void;
  showModelTurns: boolean;
  onShowModelTurnsChange: (value: boolean) => void;
}) {
  const { t } = useI18n();
  const terminalPill = statusPill(detail.status);
  return (
            <aside
              data-testid="task-timeline"
              className="muse-scrollbar min-h-0 overflow-y-auto border-b border-fill-divider bg-bg-secondary px-4 py-4 md:border-b-0 md:border-r"
            >
              <button
                type="button"
                data-testid="task-summary-select"
                onClick={() => onSelectId("summary")}
                className={cn(
                  "mb-3 flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left transition",
                  selectedId === "summary"
                    ? "bg-[var(--fill-divider)]/80 text-text-primary shadow-sm"
                    : "text-text-secondary hover:bg-fill-secondary-elevated-hover",
                )}
              >
                <span className="inline-flex size-6 items-center justify-center rounded-full bg-fill-primary text-text-primary ring-1 ring-fill-divider">
                  <FileText className="size-3.5" />
                </span>
                <span className="text-[13px] font-medium">{t("Summary")}</span>
              </button>

              <div className="relative">
                <span
                  aria-hidden="true"
                  className="absolute bottom-3 left-[15px] top-3 w-px bg-[var(--fill-divider)]"
                />
                {visibleMainSteps.length === 0 ? (
                  <EmptyState
                    variant="subtle"
                    description={t("No steps yet.")}
                    className="px-2 py-3"
                  />
                ) : (
                  <ul className="relative flex flex-col gap-0.5">
                    {visibleMainSteps.map((step) => (
                      <TimelineStepButton
                        key={step.id}
                        step={step}
                        selected={selectedId === `main-${step.id}`}
                        onClick={() => onSelectId(`main-${step.id}`)}
                      />
                    ))}
                    <li
                      data-testid="task-timeline-terminal"
                      data-status={detail.status}
                      data-tone={terminalPill.tone}
                      className="flex items-center gap-2.5 px-2.5 py-2 text-[12px] text-text-secondary"
                    >
                      <span
                        className={cn(
                          "z-10 inline-flex size-6 items-center justify-center rounded-full bg-fill-primary ring-1",
                          terminalPill.tone === "success"
                            ? "text-text-success ring-fill-divider"
                            : terminalPill.tone === "danger"
                              ? "text-text-destructive ring-[color-mix(in_srgb,var(--text-destructive)_25%,transparent)]"
                              : terminalPill.tone === "warning"
                                ? "text-text-warning ring-fill-divider"
                                : terminalPill.tone === "accent"
                                  ? "text-accent ring-fill-divider"
                                  : "text-text-secondary ring-fill-divider",
                        )}
                      >
                        {terminalPill.tone === "success" ? (
                          <Check className="size-3.5" />
                        ) : terminalPill.tone === "danger" ||
                          terminalPill.tone === "warning" ? (
                          <AlertCircle className="size-3.5" />
                        ) : (
                          <Circle className="size-3" />
                        )}
                      </span>
                      {t(terminalPill.label)}
                    </li>
                  </ul>
                )}
              </div>

              {detail.subagents.map((agent) => (
                <section
                  key={agent.index}
                  data-testid="task-subagent-group"
                  data-subagent-index={agent.index}
                  className="mt-5"
                >
                  <Separator className="mb-4" />
                  <div className="mb-2 flex items-center gap-2 px-2">
                    <h3 className="text-[12.5px] font-semibold text-text-primary">
                      {t("Sub-agent")} {agent.number}
                    </h3>
                    <span className="text-[10.5px] text-text-tertiary">
                      {agent.label}
                    </span>
                  </div>
                  <p className="mb-2 line-clamp-2 px-2 text-[11.5px] leading-5 text-text-secondary">
                    {agent.task}
                  </p>
                  {agent.statusPhrase ? (
                    <p
                      data-testid="task-subagent-phrase"
                      data-subagent-index={agent.index}
                      className="mb-2 truncate px-2 text-[11px] leading-4 text-accent"
                    >
                      {agent.statusPhrase}
                    </p>
                  ) : null}
                  <ul className="relative flex flex-col gap-0.5">
                    {agent.steps
                      .filter(
                        (step) =>
                          showModelTurns ||
                          !(step.kind === "model" && step.isEmptyModelTurn),
                      )
                      .map((step) => (
                        <TimelineStepButton
                          key={step.id}
                          step={step}
                          selected={selectedId === `sub-${agent.index}-${step.id}`}
                          onClick={() =>
                            onSelectId(`sub-${agent.index}-${step.id}`)
                          }
                        />
                      ))}
                  </ul>
                  {agent.summary ? (
                    <p className="mt-2 rounded-xl bg-fill-primary px-3 py-2 text-[11.5px] leading-5 text-text-secondary ring-1 ring-[var(--fill-divider)]">
                      {agent.summary}
                    </p>
                  ) : null}
                </section>
              ))}

              <div className="mt-5 flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[11.5px] font-medium text-text-secondary transition-colors duration-150 hover:bg-fill-secondary-elevated-hover hover:text-text-primary">
                <Switch
                  checked={showModelTurns}
                  onCheckedChange={onShowModelTurnsChange}
                  ariaLabel={t("Show model turns")}
                  testId="task-toggle-model-turns"
                  size="sm"
                />
                <span>{t("Show model turns")}</span>
              </div>
            </aside>
  );
}

function TimelineStepButton({
  step,
  selected,
  onClick,
}: {
  step: RunStepDetailDto;
  selected: boolean;
  onClick: () => void;
}) {
  const { t } = useI18n();
  const Icon = iconForStep(step.iconKind, step.toolName);
  const done = step.status === "completed";
  const failed = step.status === "failed" || step.status === "denied";
  return (
    <li>
      <button
        type="button"
        data-testid="task-timeline-step"
        data-step-id={step.id}
        data-icon-kind={step.iconKind}
        data-status={step.status}
        onClick={onClick}
        className={cn(
          "relative flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left transition",
          selected
            ? "bg-[var(--fill-divider)]/80 text-text-primary shadow-sm"
            : "text-text-secondary hover:bg-fill-secondary-elevated-hover",
        )}
      >
        <span
          className={cn(
            "z-10 mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-fill-primary ring-1",
            done
              ? "text-text-success ring-fill-divider"
              : failed
                ? "text-text-destructive ring-[color-mix(in_srgb,var(--text-destructive)_25%,transparent)]"
                : "text-text-secondary ring-[var(--fill-divider)]",
          )}
        >
          {done ? (
            <CheckCircle2 className="size-3.5" />
          ) : (
            <Icon className="size-3.5" />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block break-words text-[12.5px] leading-5 font-medium">
            {stepDisplayTitle(step, t)}
          </span>
          <span className="mt-0.5 block text-[10.5px] text-text-tertiary">
            {t(stepStatusLabel(step.status))}
          </span>
        </span>
      </button>
    </li>
  );
}
