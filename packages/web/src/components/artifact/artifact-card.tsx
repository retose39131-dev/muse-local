import { Download, Eye, Trash2 } from "lucide-react";
import type { ArtifactDto, ArtifactKind } from "@muse/shared";
import { useContextMenu } from "../../hooks/use-context-menu";
import { artifactKindIcon } from "../../lib/artifact-icons";
import { triggerDownload } from "../../lib/download";
import { formatBytes } from "../../lib/format";
import { localeCode, useI18n } from "../../lib/i18n";
import { artifactContentUrl } from "../../lib/urls";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { FloatingMenu } from "../ui/floating-menu";

export const ARTIFACT_KIND_LABELS: Record<ArtifactKind, string> = {
  markdown: "Markdown",
  image: "Image",
  audio: "Audio",
  video: "Video",
  pdf: "PDF",
  csv: "CSV",
  code: "Code",
  other: "File",
};

export function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(localeCode(), {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function ArtifactCard({
  artifact,
  onOpen,
  onDelete,
  deleting = false,
  testId = "artifact-card",
}: {
  artifact: ArtifactDto;
  onOpen: () => void;
  onDelete?: () => void;
  deleting?: boolean;
  testId?: string;
}) {
  const { t } = useI18n();
  const Icon = artifactKindIcon(artifact.kind);
  const isImage = artifact.kind === "image";
  const menu = useContextMenu();
  return (
    <article
      data-testid={testId}
      data-artifact-id={artifact.id}
      data-kind={artifact.kind}
      data-mime={artifact.mimeType}
      onContextMenu={(event) => menu.openAt(event)}
      className={cn(
        "relative min-w-0 rounded-2xl border border-border bg-background/90 p-2.5 shadow-sm backdrop-blur transition-all duration-150 hover:border-fill-divider hover:bg-background",
        isImage
          ? "flex w-[268px] max-w-full flex-col items-stretch gap-2"
          : "flex items-center gap-2",
      )}
    >
      {isImage ? (
        <button
          type="button"
          data-testid={`${testId}-thumbnail`}
          onClick={onOpen}
          className="block w-full overflow-hidden rounded-xl border border-border bg-muted"
        >
          <img
            src={artifactContentUrl(artifact.id)}
            alt={artifact.title}
            className="h-40 w-full object-cover transition-transform duration-300 hover:scale-[1.02]"
          />
        </button>
      ) : null}
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          data-testid={`${testId}-open`}
          onClick={onOpen}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-1 py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          {!isImage ? (
            <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
              <Icon className="size-4" />
            </span>
          ) : null}
          <span className="min-w-0 flex-1">
            <span
              data-testid={`${testId}-title`}
              className="block truncate text-[13px] font-semibold text-text-primary"
            >
              {artifact.title}
            </span>
            <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-text-tertiary">
              <span>{t(ARTIFACT_KIND_LABELS[artifact.kind])}</span>
              <span>{formatBytes(artifact.size)}</span>
              {artifact.threadId ? (
                <span className="truncate font-mono">
                  {t("Thread")} {artifact.threadId}
                </span>
              ) : null}
              {artifact.runId ? (
                <span className="font-mono">
                  {t("Run")} {artifact.runId.slice(0, 8)}
                </span>
              ) : null}
              <span>{formatTimestamp(artifact.createdAt)}</span>
            </span>
          </span>
        </button>
        <div className="flex shrink-0 items-center gap-1">
          <a
            data-testid={`${testId}-download`}
            href={artifactContentUrl(artifact.id, true)}
            download={artifact.fileName}
            aria-label={`${t("Download")} ${artifact.title}`}
            title={t("Download")}
            className="inline-flex size-8 items-center justify-center rounded-lg text-text-secondary transition-colors duration-150 hover:bg-fill-secondary hover:text-text-primary"
          >
            <Download className="size-3.5" />
          </a>
          {onDelete ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              data-testid={`${testId}-delete`}
              aria-label={`${t("Delete")} ${artifact.title}`}
              title={t("Delete Artifact")}
              disabled={deleting}
              onClick={onDelete}
              className="size-8 text-text-secondary hover:text-text-destructive"
            >
              <Trash2 className="size-3.5" />
            </Button>
          ) : null}
        </div>
      </div>
      <FloatingMenu
        position={menu.menu?.position ?? null}
        onClose={menu.close}
        items={[
          { id: "preview", label: t("预览"), icon: Eye, testId: "artifact-menu-preview" },
          {
            id: "download",
            label: t("下载"),
            icon: Download,
            testId: "artifact-menu-download",
          },
          ...(onDelete
            ? [
                {
                  id: "delete",
                  label: t("删除"),
                  icon: Trash2,
                  danger: true,
                  testId: "artifact-menu-delete",
                },
              ]
            : []),
        ]}
        onSelect={(id) => {
          menu.close();
          if (id === "preview") onOpen();
          else if (id === "download") {
            triggerDownload(artifactContentUrl(artifact.id, true), artifact.fileName);
          } else if (id === "delete") onDelete?.();
        }}
      />
    </article>
  );
}
