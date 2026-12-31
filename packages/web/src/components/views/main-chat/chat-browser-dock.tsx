import type { BrowserStateDto } from "@muse/shared";
import type { BrowserTaskState } from "../../../lib/browser-activity";
import { useI18n } from "../../../lib/i18n";
import { cn } from "../../../lib/utils";
import { BrowserTaskCard } from "../../common/browser-task-card";
import { LiveBrowserPanel } from "../live-browser-panel";

export interface ChatBrowserTaskCardProps {
  task: BrowserTaskState;
  thumbnail: {
    src: string;
    failed: boolean;
    onError: () => void;
  };
  onOpen: () => void;
  inline?: boolean;
}

function browserHostSuffix(task: BrowserTaskState): string {
  return task.host ? ` · ${task.host}` : "";
}

export function ChatBrowserTaskCard({
  task,
  thumbnail,
  onOpen,
  inline = false,
}: ChatBrowserTaskCardProps) {
  const { t } = useI18n();
  if (!task.visible) return null;
  const subtitle = task.unavailable
    ? t("Browser unavailable")
    : task.takeover
      ? `${t("Manual takeover in progress")}${browserHostSuffix(task)}`
      : task.active
        ? `${t("Working")}${browserHostSuffix(task)}`
        : task.actionTitle || t("Browser");
  return (
    <div
      data-placement={inline ? "inline" : "dock"}
      className={cn(!inline && "mt-4")}
    >
      <BrowserTaskCard
        title={t("Browser")}
        subtitle={subtitle}
        openLabel={t("Open browser")}
        thumbnailSrc={thumbnail.failed ? undefined : thumbnail.src}
        thumbnailFailed={thumbnail.failed}
        onThumbnailError={thumbnail.onError}
        unavailable={task.unavailable}
        availability={task.availability}
        detail={task.detail}
        onOpen={onOpen}
      />
    </div>
  );
}

export interface ChatBrowserPanelProps {
  show: boolean;
  task: BrowserTaskState;
  browser: BrowserStateDto | null;
  modal: boolean;
  actionPending: boolean;
  error: string | null;
  runTitle: string | null;
  onToggleModal: () => void;
  onClose: () => void;
  onTakeover: () => Promise<boolean>;
  onRelease: () => Promise<boolean>;
  onRetry: () => void;
  onStop?: () => void;
  stopDisabled?: boolean;
}

export function ChatBrowserPanel({
  show,
  task,
  browser,
  modal,
  actionPending,
  error,
  runTitle,
  onToggleModal,
  onClose,
  onTakeover,
  onRelease,
  onRetry,
  onStop,
  stopDisabled = false,
}: ChatBrowserPanelProps) {
  const { t } = useI18n();
  if (!show) return null;
  const hostSuffix = browserHostSuffix(task);
  const subtitle = task.unavailable
    ? t("Browser unavailable")
    : task.takeover
      ? `${t("Manual takeover in progress")}${hostSuffix}`
      : task.active
        ? `${t("Working")}${hostSuffix}`
        : `${t("Ready")}${hostSuffix}`;
  return (
    <LiveBrowserPanel
      browser={browser}
      modal={modal}
      actionPending={actionPending}
      error={error}
      onToggleModal={onToggleModal}
      onClose={onClose}
      onTakeover={onTakeover}
      onRelease={onRelease}
      onRetry={onRetry}
      runTitle={runTitle}
      subtitle={subtitle}
      host={task.host || undefined}
      onStop={onStop}
      stopLabel={t("Stop Run")}
      stopDisabled={stopDisabled}
    />
  );
}
