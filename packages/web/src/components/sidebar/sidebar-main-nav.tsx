import { Activity } from "lucide-react";
import type { ActiveRunSummary } from "@muse/shared";
import { activeRunLabel, activeRunPhrase } from "../../lib/activity-status";
import { useI18n } from "../../lib/i18n";
import type { ViewId } from "../../lib/navigation";
import { Button } from "../ui/button";

export interface SidebarMainNavProps {
  activeView: ViewId;
  activeThreadId: string;
  mainRun: ActiveRunSummary | null;
  onSelectMain: () => void;
}

export function SidebarMainNav({
  activeView,
  activeThreadId,
  mainRun,
  onSelectMain,
}: SidebarMainNavProps) {
  const { t } = useI18n();
  const isActive = activeView === "main" && activeThreadId === "main";
  const mainRunPhrase = mainRun ? activeRunPhrase(mainRun) : null;
  return (
    <div className="mt-1 flex flex-col gap-0.5">
      <Button
        type="button"
        variant={isActive ? "secondary" : "ghost"}
        size="default"
        data-testid="nav-main"
        data-active-run={mainRun ? "true" : "false"}
        onClick={onSelectMain}
        aria-current={isActive ? "page" : undefined}
        className="h-9 w-full justify-start gap-2 rounded-[12px] px-2.5 text-left text-subheadline-medium text-text-primary"
      >
        <span className="truncate">{t("Main chat")}</span>
        {mainRun ? (
          <span className="ml-auto flex min-w-0 items-center gap-1">
            <span
              data-testid="main-active-run-phrase"
              className="max-w-[98px] truncate text-caption-1 text-accent"
            >
              {mainRunPhrase}
            </span>
            <span
              data-testid="main-active-run"
              data-run-status={mainRun.status}
              data-status-phrase={mainRunPhrase ?? ""}
              title={`${t("Activity")} · ${mainRunPhrase ?? ""} · ${activeRunLabel(mainRun.status, t)}`}
              className="inline-flex size-4 shrink-0 items-center justify-center rounded-full"
            >
              <Activity data-icon="inline-start" className="animate-pulse-soft" />
            </span>
          </span>
        ) : null}
      </Button>
    </div>
  );
}
