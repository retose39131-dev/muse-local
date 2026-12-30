import { useEffect, useRef, useState, type RefObject } from "react";
import {
  AlertCircle,
  Download,
  Globe,
  LayoutGrid,
  Maximize2,
  MoreHorizontal,
  PanelLeft,
  Pencil,
  Pin,
  Sparkles,
  Sticker,
  Trash2,
  X,
} from "lucide-react";
import type { ArtifactDto } from "@muse/shared";
import type { SpaceSaveStatus } from "../../hooks/use-space-state";
import { triggerDownload } from "../../lib/download";
import { useI18n } from "../../lib/i18n";
import { artifactContentUrl } from "../../lib/urls";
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
  onToggleSideChat: () => void;
  onClose: () => void;
  onIterate?: () => void;
  onRename?: () => void;
  onChangeIcon?: () => void;
  onTogglePin?: () => void;
  onDelete?: () => void;
}

/**
 * Pure presentational full-canvas Space workspace matching real Meta Muse
 * `/library/artifacts/<slug>`:
 * - 60px minimal white header: left [PanelLeft / Maximize2] + plain title,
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
  onToggleSideChat,
  onClose,
  onIterate,
  onRename,
  onChangeIcon,
  onTogglePin,
  onDelete,
}: SpaceWorkspaceProps) {
  const { t } = useI18n();
  const [menuPos, setMenuPos] = useState<{ x: number; y: number } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
    };
  }, []);

  const handleCopyLink = () => {
    const url =
      typeof window !== "undefined"
        ? `${window.location.origin}/?space=${encodeURIComponent(artifact.id)}`
        : `/?space=${encodeURIComponent(artifact.id)}`;
    const showCopied = () => {
      setToast(t("Link copied"));
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
        toastTimerRef.current = null;
      }, 2200);
    };
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(url).then(showCopied).catch(() => undefined);
    }
  };

  const toggleLabel = sideChatOpen ? t("Maximize") : t("Open side-by-side chat");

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
            sandbox="allow-scripts"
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
        items={[
          ...(onIterate
            ? [
                {
                  id: "iterate",
                  label: t("Edit with Muse"),
                  icon: Sparkles,
                  testId: "space-menu-iterate",
                },
              ]
            : []),
          {
            id: "share",
            label: t("Share link"),
            icon: Globe,
            testId: "space-menu-share",
          },
          ...(onRename
            ? [
                {
                  id: "rename",
                  label: t("Rename"),
                  icon: Pencil,
                  testId: "space-menu-rename",
                },
              ]
            : []),
          ...(onChangeIcon
            ? [
                {
                  id: "icon",
                  label: t("Change icon"),
                  icon: Sticker,
                  testId: "space-menu-icon",
                },
              ]
            : []),
          ...(onTogglePin
            ? [
                {
                  id: "pin",
                  label:
                    artifact.pinned !== false
                      ? t("Move to Library")
                      : t("Pin to sidebar"),
                  icon: artifact.pinned !== false ? LayoutGrid : Pin,
                  testId: "space-menu-pin",
                },
              ]
            : []),
          {
            id: "download",
            label: t("Download"),
            icon: Download,
            testId: "space-menu-download",
          },
          ...(onDelete
            ? [
                {
                  id: "delete",
                  label: t("Delete"),
                  icon: Trash2,
                  danger: true,
                  separatorBefore: true,
                  testId: "space-menu-delete",
                },
              ]
            : []),
        ]}
        onSelect={(id) => {
          setMenuPos(null);
          if (id === "iterate") onIterate?.();
          else if (id === "share") handleCopyLink();
          else if (id === "rename") onRename?.();
          else if (id === "icon") onChangeIcon?.();
          else if (id === "pin") onTogglePin?.();
          else if (id === "download") {
            triggerDownload(
              artifactContentUrl(artifact.id, true),
              artifact.fileName,
            );
          } else if (id === "delete") onDelete?.();
        }}
      />

      <Toast message={toast} testId="space-workspace-toast" />
    </section>
  );
}
