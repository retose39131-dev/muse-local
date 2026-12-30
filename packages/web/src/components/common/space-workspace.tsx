import { useState, type RefObject } from "react";
import {
  AlertCircle,
  Maximize2,
  MoreHorizontal,
  PanelLeft,
  X,
} from "lucide-react";
import type { ArtifactDto } from "@muse/shared";
import type { SpaceSaveStatus } from "../../hooks/use-space-state";
import { useI18n } from "../../lib/i18n";
import { buildSpaceMenuItems } from "../../lib/space-menu-items";
import { cn } from "../../lib/utils";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import { FloatingMenu, menuPositionFromTrigger } from "../ui/floating-menu";
import { Spinner } from "../ui/spinner";
import { Toast } from "../ui/toast";

export interface SpaceWorkspaceProps {
  artifact: ArtifactDto;
  srcDoc: string;
  loading: boolean;
  error: string | null;
  saveStatus: SpaceSaveStatus;
  iframeRef: RefObject<HTMLIFrameElement | null>;
  sideChatOpen: boolean;
  toastMessage?: string | null;
  onToggleSideChat: () => void;
  onClose: () => void;
  onIterate?: () => void;
  onShare?: () => void;
  onDownload?: () => void;
  onRename?: () => void;
  onChangeIcon?: () => void;
  onTogglePin?: () => void;
  onDelete?: () => void;
}

/**
 * Pure presentational full-canvas Space workspace matching real Meta Muse
 * `/library/artifacts/<slug>`:
 * - 60px minimal header: left [PanelLeft / Maximize2] + plain title,
 *   right [...] menu + [×] close button.
 * - Edge-to-edge interactive sandboxed iframe with zero outer padding/border.
 */
export function SpaceWorkspace({
  artifact,
  srcDoc,
  loading,
  error,
  saveStatus,
  iframeRef,
  sideChatOpen,
  toastMessage = null,
  onToggleSideChat,
  onClose,
  onIterate,
  onShare,
  onDownload,
  onRename,
  onChangeIcon,
  onTogglePin,
  onDelete,
}: SpaceWorkspaceProps) {
  const { t } = useI18n();
  const [menuPos, setMenuPos] = useState<{ x: number; y: number } | null>(null);

  const toggleLabel = sideChatOpen ? t("Maximize") : t("Open side-by-side chat");
  const menuItems = buildSpaceMenuItems({
    t,
    pinned: artifact.pinned !== false,
    testIdPrefix: "space-menu",
    includeIterate: Boolean(onIterate),
    includeShare: Boolean(onShare),
    includeRename: Boolean(onRename),
    includeChangeIcon: Boolean(onChangeIcon),
    includeTogglePin: Boolean(onTogglePin),
    includeDownload: Boolean(onDownload),
    includeDelete: Boolean(onDelete),
  });

  return (
    <section
      data-testid="space-workspace"
      data-artifact-id={artifact.id}
      aria-label={artifact.title}
      className="flex h-full min-h-0 flex-1 flex-col bg-bg-primary"
    >
      <header className="flex h-[60px] shrink-0 items-center justify-between gap-3 bg-bg-primary px-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            data-testid="space-toggle-side-chat"
            aria-label={toggleLabel}
            aria-pressed={sideChatOpen}
            title={toggleLabel}
            onClick={onToggleSideChat}
            className="text-text-secondary hover:text-text-primary"
          >
            {sideChatOpen ? (
              <Maximize2 strokeWidth={1.7} />
            ) : (
              <PanelLeft strokeWidth={1.7} />
            )}
          </Button>
          <h1
            data-testid="space-workspace-title"
            className="truncate text-body-emphasized text-text-primary"
          >
            {artifact.title}
          </h1>
          {saveStatus === "error" ? (
            <span
              data-testid="space-save-status"
              role="status"
              className="inline-flex shrink-0 items-center gap-1 text-caption-1 text-text-destructive"
            >
              <AlertCircle className="size-3.5" aria-hidden="true" />
              {t("Save failed")}
            </span>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            data-testid="space-workspace-more"
            aria-label={t("More options")}
            aria-haspopup="menu"
            aria-expanded={Boolean(menuPos)}
            title={t("More options")}
            onClick={(event) => {
              const trigger = event.currentTarget;
              setMenuPos((current) =>
                current ? null : menuPositionFromTrigger(trigger, 260),
              );
            }}
            className={cn(
              "text-text-secondary hover:text-text-primary",
              menuPos && "bg-fill-secondary text-text-primary",
            )}
          >
            <MoreHorizontal strokeWidth={1.75} />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            data-testid="space-workspace-close"
            aria-label={t("Close")}
            title={t("Close")}
            onClick={onClose}
            className="text-text-secondary hover:text-text-primary"
          >
            <X strokeWidth={1.75} />
          </Button>
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-fill-primary">
        {loading ? (
          <div className="flex flex-1 items-center justify-center gap-2 text-subheadline text-text-secondary">
            <Spinner />
            {t("Loading preview…")}
          </div>
        ) : error ? (
          <div className="p-6">
            <AlertBanner tone="error">{error}</AlertBanner>
          </div>
        ) : (
          <iframe
            ref={iframeRef}
            data-testid="artifact-preview-html"
            sandbox="allow-scripts allow-forms"
            srcDoc={srcDoc}
            title={`${artifact.title} ${t("preview")}`}
            referrerPolicy="no-referrer"
            className="size-full flex-1 border-0 bg-fill-primary"
          />
        )}
      </div>

      <FloatingMenu
        position={menuPos}
        width={260}
        testId="space-workspace-menu"
        onClose={() => setMenuPos(null)}
        items={menuItems}
        onSelect={(id) => {
          setMenuPos(null);
          if (id === "iterate") onIterate?.();
          else if (id === "share") onShare?.();
          else if (id === "rename") onRename?.();
          else if (id === "icon") onChangeIcon?.();
          else if (id === "pin") onTogglePin?.();
          else if (id === "download") onDownload?.();
          else if (id === "delete") onDelete?.();
        }}
      />

      <Toast message={toastMessage} testId="space-workspace-toast" />
    </section>
  );
}
