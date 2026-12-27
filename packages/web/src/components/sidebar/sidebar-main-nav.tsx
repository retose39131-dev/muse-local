import { Activity } from "lucide-react";
import type { ActiveRunSummary } from "@muse/shared";
import { activeRunPhrase } from "../../lib/activity-status";
import { useI18n } from "../../lib/i18n";
import type { ViewId } from "../../lib/navigation";
import { cn } from "../../lib/utils";
import { activeRunLabel } from "./sidebar-thread-list";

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
  const mainRunPhrase = mainRun ? activeRunPhrase(mainRun) : null;
  return (
    <div className="mt-1 flex flex-col gap-0.5">
      <button
        type="button"
        data-testid="nav-main"
        data-active-run={mainRun ? "true" : "false"}
        onClick={onSelectMain}
        aria-current={
          activeView === "main" && activeThreadId === "main"
            ? "page"
            : undefined
        }
        className={cn(
          "flex h-9 w-full items-center gap-2 rounded-12 px-2 text-left text-subheadline-medium transition-colors duration-150",
          activeView === "main" && activeThreadId === "main"
            ? "bg-fill-secondary-elevated text-text-primary"
            : "text-text-primary hover:bg-fill-secondary",
        )}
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
              <Activity className="size-3.5 animate-pulse-soft" />
            </span>
          </span>
        ) : null}
      </button>
    </div>
  );
}
