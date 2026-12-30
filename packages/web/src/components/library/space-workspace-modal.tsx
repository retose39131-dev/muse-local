import { useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  Download,
  Globe,
  Maximize2,
  MessageSquare,
  Minimize2,
  Send,
  X,
} from "lucide-react";
import type { ArtifactDto } from "@muse/shared";
import { useSpaceState } from "../../hooks/use-space-state";
import { useI18n } from "../../lib/i18n";
import { injectSpaceRuntimeBridge } from "../../lib/space-bridge";
import { buildIterateSpacePrompt } from "../../lib/space-prompts";
import { artifactContentUrl } from "../../lib/urls";
import { cn } from "../../lib/utils";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import { ModalDialog } from "../ui/modal-dialog";
import { Spinner } from "../ui/spinner";
import { Textarea } from "../ui/textarea";

export interface SpaceWorkspaceModalProps {
  artifact: ArtifactDto;
  html: string | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
  onIterateSpace?: (prompt: string) => void;
}

export function SpaceWorkspaceModal({
  artifact,
  html,
  loading,
  error,
  onClose,
  onIterateSpace,
}: SpaceWorkspaceModalProps) {
  const { t } = useI18n();
  const [fullscreen, setFullscreen] = useState(false);
  const [discussOpen, setDiscussOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const { initialState, latestStateRef, stateReady, saveStatus } = useSpaceState(
    artifact.id,
    true,
    iframeRef,
  );
  const fullscreenLabel = fullscreen ? t("Exit fullscreen") : t("Fullscreen");

  const srcDoc = useMemo(() => {
    if (!html || !stateReady) return "";
    const seedState =
      Object.keys(latestStateRef.current).length > 0
        ? latestStateRef.current
        : initialState;
    return injectSpaceRuntimeBridge(html, artifact.id, seedState);
  }, [artifact.id, html, initialState, latestStateRef, stateReady]);

  const handleSendIteration = () => {
    const trimmed = draft.trim();
    if (!trimmed || !onIterateSpace) return;
    onIterateSpace(buildIterateSpacePrompt(t, artifact, trimmed));
    setDraft("");
    onClose();
  };

  return (
    <ModalDialog
      title={`${artifact.title} ${t("preview")}`}
      onClose={onClose}
      testId="artifact-preview-modal"
      overlayClassName="bg-fill-dialog-overlay backdrop-blur-sm"
      className={fullscreen ? "p-1 sm:p-2" : "p-3 sm:p-5"}
      panelClassName={cn(
        "flex flex-col overflow-hidden border border-fill-divider bg-bg-primary shadow-elevation-3",
        fullscreen
          ? "h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] max-w-none rounded-2xl"
          : "h-[86vh] w-[min(1160px,95vw)] max-w-none rounded-[28px]",
      )}
    >
      <header className="flex h-[58px] shrink-0 items-center gap-2.5 border-b border-fill-divider bg-bg-primary px-4">
        <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-10 bg-fill-secondary text-text-secondary">
          <Globe className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2
            data-testid="artifact-preview-title"
            className="truncate text-body-emphasized text-text-primary"
          >
            {artifact.title}
          </h2>
        </div>

        {saveStatus === "saving" ? (
          <span
            data-testid="space-save-status"
            className="inline-flex items-center gap-1 text-caption-1 text-text-secondary"
          >
            <Spinner className="size-3" />
            {t("Saving…")}
          </span>
        ) : saveStatus === "saved" ? (
          <span
            data-testid="space-save-status"
            className="inline-flex items-center gap-1 text-caption-1 text-text-success"
          >
            <Check className="size-3" aria-hidden="true" />
            {t("Saved")}
          </span>
        ) : saveStatus === "error" ? (
          <span
            data-testid="space-save-status"
            role="status"
            className="inline-flex items-center gap-1 text-caption-1 text-text-destructive"
          >
            <AlertCircle className="size-3" aria-hidden="true" />
            {t("Save failed")}
          </span>
        ) : null}

        {onIterateSpace ? (
          <Button
            type="button"
            variant={discussOpen ? "secondary" : "outline"}
            size="sm"
            data-testid="space-iterate-toggle"
            onClick={() => setDiscussOpen((value) => !value)}
            className="shrink-0"
          >
            <MessageSquare data-icon="inline-start" />
            {t("Edit with Muse")}
          </Button>
        ) : null}

        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="artifact-preview-fullscreen"
          aria-pressed={fullscreen}
          aria-label={fullscreenLabel}
          title={fullscreenLabel}
          onClick={() => setFullscreen((value) => !value)}
          className="shrink-0"
        >
          {fullscreen ? (
            <Minimize2 data-icon="inline-start" />
          ) : (
            <Maximize2 data-icon="inline-start" />
          )}
          {fullscreenLabel}
        </Button>

        <Button variant="outline" size="sm" asChild className="shrink-0">
          <a
            data-testid="artifact-preview-download"
            href={artifactContentUrl(artifact.id, true)}
            download={artifact.fileName}
          >
            <Download data-icon="inline-start" />
            {t("Download")}
          </a>
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          data-testid="artifact-preview-close"
          aria-label={t("Close Artifact preview")}
          onClick={onClose}
        >
          <X />
        </Button>
      </header>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {discussOpen && onIterateSpace ? (
          <aside
            data-testid="space-iterate-pane"
            className="flex w-[320px] shrink-0 flex-col gap-3 border-r border-fill-divider bg-bg-primary p-4"
          >
            <div className="flex flex-col gap-1">
              <p className="text-subheadline-medium text-text-primary">
                {t("Edit with Muse")}
              </p>
              <p className="text-footnote text-text-secondary">
                {t(
                  "Describe changes to layout, data, or features and Muse will update this Space.",
                )}
              </p>
            </div>
            <Textarea
              data-testid="space-iterate-input"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={t("e.g., Add a rollback checklist and export button…")}
              rows={5}
              onKeyDown={(event) => {
                if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                  event.preventDefault();
                  handleSendIteration();
                }
              }}
            />
            <Button
              type="button"
              size="sm"
              data-testid="space-iterate-submit"
              disabled={!draft.trim()}
              onClick={handleSendIteration}
              className="w-full"
            >
              <Send data-icon="inline-start" />
              {t("Update space")}
            </Button>
          </aside>
        ) : null}

        <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-fill-secondary/40 p-2 sm:p-3">
          {loading || !stateReady ? (
            <div className="flex flex-1 items-center justify-center gap-2 text-sm text-text-tertiary">
              <Spinner />
              {t("Loading preview…")}
            </div>
          ) : error ? (
            <div className="p-4">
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
              className="min-h-0 w-full flex-1 rounded-16 border border-fill-divider bg-fill-primary shadow-elevation-1"
            />
          )}
        </div>
      </div>
    </ModalDialog>
  );
}
