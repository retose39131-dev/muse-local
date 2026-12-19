import { useState, type ReactNode } from "react";
import { AlertCircle, Download, Eye, Maximize2, Minimize2, Music2, Trash2, X } from "lucide-react";
import type { ArtifactDto, ArtifactKind } from "@muse/shared";
import { useArtifactPreview } from "../hooks/use-artifact-preview";
import { artifactKindIcon } from "../lib/artifact-icons";
import { isHtmlArtifact } from "../lib/artifacts";
import { formatBytes } from "../lib/format";
import { useI18n, localeCode } from "../lib/i18n";
import { triggerDownload } from "../lib/download";
import { artifactContentUrl } from "../lib/urls";
import { cn } from "../lib/utils";
import { useContextMenu } from "../hooks/use-context-menu";
import { Button } from "./ui/button";
import { FloatingMenu } from "./ui/floating-menu";
import { ModalDialog } from "./ui/modal-dialog";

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

function formatTimestamp(iso: string): string {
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

function parseInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*)/g;
  let cursor = 0;
  let index = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > cursor) {
      nodes.push(text.slice(cursor, match.index));
    }
    const token = match[0];
    if (token.startsWith("`")) {
      nodes.push(
        <code
          key={`${keyPrefix}-${index}`}
          className="rounded bg-fill-secondary px-1 py-0.5 font-mono text-[0.9em] text-text-secondary"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else {
      nodes.push(
        <strong key={`${keyPrefix}-${index}`} className="font-semibold">
          {token.slice(2, -2)}
        </strong>,
      );
    }
    cursor = match.index + token.length;
    index += 1;
  }
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}

function MarkdownPreview({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let cursor = 0;
  let key = 0;
  while (cursor < lines.length) {
    const line = lines[cursor] ?? "";
    if (line.trim().startsWith("```")) {
      const codeLines: string[] = [];
      cursor += 1;
      while (cursor < lines.length && !(lines[cursor] ?? "").trim().startsWith("```")) {
        codeLines.push(lines[cursor] ?? "");
        cursor += 1;
      }
      cursor += 1;
      blocks.push(
        <pre
          key={`code-${key++}`}
          className="muse-scrollbar overflow-auto rounded-xl border border-fill-divider bg-fill-secondary p-3 font-mono text-[12px] leading-5 text-text-secondary"
        >
          {codeLines.join("\n")}
        </pre>,
      );
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      const level = heading[1]?.length ?? 1;
      const content = heading[2] ?? "";
      const className =
        level === 1
          ? "text-[22px] font-semibold tracking-[-0.03em]"
          : level === 2
            ? "text-[18px] font-semibold tracking-[-0.02em]"
            : "text-[15px] font-semibold";
      blocks.push(
        <p key={`h-${key++}`} className={cn("text-text-primary", className)}>
          {parseInline(content, `h-${key}`)}
        </p>,
      );
      cursor += 1;
      continue;
    }
    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (cursor < lines.length && /^\s*[-*]\s+/.test(lines[cursor] ?? "")) {
        items.push((lines[cursor] ?? "").replace(/^\s*[-*]\s+/, ""));
        cursor += 1;
      }
      blocks.push(
        <ul
          key={`ul-${key++}`}
          className="flex list-disc flex-col gap-1 pl-5 text-[13.5px] leading-6"
        >
          {items.map((item, itemIndex) => (
            <li key={itemIndex}>{parseInline(item, `li-${key}-${itemIndex}`)}</li>
          ))}
        </ul>,
      );
      continue;
    }
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (cursor < lines.length && /^\s*\d+\.\s+/.test(lines[cursor] ?? "")) {
        items.push((lines[cursor] ?? "").replace(/^\s*\d+\.\s+/, ""));
        cursor += 1;
      }
      blocks.push(
        <ol
          key={`ol-${key++}`}
          className="flex list-decimal flex-col gap-1 pl-5 text-[13.5px] leading-6"
        >
          {items.map((item, itemIndex) => (
            <li key={itemIndex}>{parseInline(item, `oli-${key}-${itemIndex}`)}</li>
          ))}
        </ol>,
      );
      continue;
    }
    if (line.trim() === "") {
      cursor += 1;
      continue;
    }
    const paragraph: string[] = [line];
    cursor += 1;
    while (
      cursor < lines.length &&
      (lines[cursor] ?? "").trim() !== "" &&
      !/^(#{1,6})\s+/.test(lines[cursor] ?? "") &&
      !/^\s*[-*]\s+/.test(lines[cursor] ?? "") &&
      !/^\s*\d+\.\s+/.test(lines[cursor] ?? "") &&
      !(lines[cursor] ?? "").trim().startsWith("```")
    ) {
      paragraph.push(lines[cursor] ?? "");
      cursor += 1;
    }
    blocks.push(
      <p key={`p-${key++}`} className="whitespace-pre-wrap text-[13.5px] leading-6">
        {parseInline(paragraph.join("\n"), `p-${key}`)}
      </p>,
    );
  }
  return <div className="flex flex-col gap-2.5 text-text-secondary">{blocks}</div>;
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const source = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index] ?? "";
    if (inQuotes) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((entries) => entries.some((entry) => entry.length > 0));
}

function CsvPreview({ text }: { text: string }) {
  const { t } = useI18n();
  const rows = parseCsvRows(text);
  if (rows.length === 0) {
    return <p className="text-xs text-text-tertiary">{t("This CSV file has no rows.")}</p>;
  }
  const [header, ...body] = rows;
  return (
    <div className="muse-scrollbar max-h-[60vh] overflow-auto rounded-xl border border-fill-divider">
      <table
        data-testid="artifact-preview-csv-table"
        className="w-full border-collapse text-left text-[12px]"
      >
        <thead className="bg-fill-secondary">
          <tr>
            {(header ?? []).map((cell, cellIndex) => (
              <th
                key={cellIndex}
                scope="col"
                className="whitespace-nowrap border-b border-fill-divider px-3 py-2 font-semibold text-text-secondary"
              >
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-fill-divider">
          {body.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {(header ?? []).map((_, cellIndex) => (
                <td key={cellIndex} className="px-3 py-1.5 text-text-secondary">
                  {row[cellIndex] ?? ""}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PreviewBody({
  artifact,
  text,
  loading,
  error,
  fullscreen = false,
}: {
  artifact: ArtifactDto;
  text: string | null;
  loading: boolean;
  error: string | null;
  fullscreen?: boolean;
}) {
  const { t } = useI18n();
  if (artifact.kind === "image") {
    return (
      <img
        data-testid="artifact-preview-image"
        src={artifactContentUrl(artifact.id)}
        alt={artifact.title}
        className="mx-auto max-h-[65vh] max-w-full rounded-xl object-contain"
      />
    );
  }
  if (artifact.kind === "audio") {
    return (
      <div
        data-testid="artifact-preview-audio"
        className="flex flex-col items-center gap-4 rounded-2xl border border-fill-divider bg-fill-secondary p-6"
      >
        <Music2 className="size-10 text-text-secondary" strokeWidth={1.5} />
        <audio
          controls
          preload="metadata"
          src={artifactContentUrl(artifact.id)}
          className="w-full max-w-xl"
        />
      </div>
    );
  }
  if (artifact.kind === "video") {
    return (
      <video
        data-testid="artifact-preview-video"
        controls
        preload="metadata"
        src={artifactContentUrl(artifact.id)}
        className="mx-auto max-h-[65vh] w-full rounded-xl bg-black"
      />
    );
  }
  if (artifact.kind === "pdf") {
    return (
      <iframe
        data-testid="artifact-preview-pdf"
        src={artifactContentUrl(artifact.id)}
        title={artifact.title}
        className="h-[65vh] w-full rounded-xl border border-fill-divider"
      />
    );
  }
  if (loading) {
    return (
      <div className="flex items-center gap-2 py-10 text-sm text-text-tertiary">
        <span className="size-4 animate-spin rounded-full border-2 border-fill-divider border-t-accent" />
        {t("Loading preview…")}
      </div>
    );
  }
  if (error) {
    return (
      <p
        role="alert"
        className="flex items-start gap-2 rounded-xl border border-[color-mix(in_srgb,var(--text-destructive)_25%,transparent)] bg-[color-mix(in_srgb,var(--text-destructive)_10%,transparent)] px-3 py-2.5 text-xs text-text-destructive"
      >
        <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
        {error}
      </p>
    );
  }
  if (isHtmlArtifact(artifact)) {
    return (
      <iframe
        data-testid="artifact-preview-html"
        sandbox="allow-scripts"
        srcDoc={text ?? ""}
        title={`${artifact.title} ${t("preview")}`}
        referrerPolicy="no-referrer"
        className={cn(
          "w-full rounded-xl border border-fill-divider bg-fill-primary",
          fullscreen ? "min-h-0 flex-1" : "h-[65vh]",
        )}
      />
    );
  }
  if (artifact.kind === "markdown") {
    return (
      <div
        data-testid="artifact-preview-markdown"
        className="muse-scrollbar max-h-[65vh] overflow-auto rounded-xl border border-fill-divider bg-fill-primary p-4"
      >
        <MarkdownPreview text={text ?? ""} />
      </div>
    );
  }
  if (artifact.kind === "csv") {
    return <CsvPreview text={text ?? ""} />;
  }
  if (artifact.kind === "code") {
    return (
      <pre
        data-testid="artifact-preview-code"
        className="muse-scrollbar max-h-[65vh] overflow-auto rounded-xl border border-fill-divider bg-fill-secondary p-4 font-mono text-[12px] leading-5 text-text-secondary"
      >
        <code>{text ?? ""}</code>
      </pre>
    );
  }
  return (
    <p className="py-8 text-center text-sm text-text-tertiary">
      {t("Preview is not available for this file type. Use download to open it locally.")}
    </p>
  );
}

export function ArtifactPreviewModal({
  artifact,
  onClose,
}: {
  artifact: ArtifactDto;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const { text, loading, error } = useArtifactPreview(artifact);
  const [fullscreen, setFullscreen] = useState(false);
  const isHtml = isHtmlArtifact(artifact);
  const fullscreenLabel = fullscreen ? t("Exit fullscreen") : t("Fullscreen");

  return (
    <ModalDialog
      title={`${artifact.title} ${t("preview")}`}
      onClose={onClose}
      testId="artifact-preview-modal"
      overlayClassName={cn(
        "z-50 bg-fill-inverted backdrop-blur-sm",
        fullscreen ? "p-1 sm:p-2" : "p-4 sm:p-4",
      )}
      panelClassName={cn(
        "flex flex-col overflow-hidden rounded-3xl border border-fill-divider shadow-2xl",
        fullscreen
          ? "h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] max-w-none"
          : "max-h-[88vh] max-w-3xl",
      )}
    >
      <header className="flex shrink-0 items-center gap-2 border-b border-fill-divider px-5 py-3.5">
        <span className="min-w-0 flex-1">
          <span
            data-testid="artifact-preview-title"
            className="block truncate text-[15px] font-semibold text-text-primary"
          >
            {artifact.title}
          </span>
          <span className="text-[11px] text-text-tertiary">
            {t(ARTIFACT_KIND_LABELS[artifact.kind])} · {formatBytes(artifact.size)} ·{" "}
            {artifact.fileName}
          </span>
        </span>
        {isHtml ? (
          <button
            type="button"
            data-testid="artifact-preview-fullscreen"
            aria-pressed={fullscreen}
            aria-label={fullscreenLabel}
            title={fullscreenLabel}
            onClick={() => setFullscreen((value) => !value)}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-fill-divider px-2.5 text-xs font-medium text-text-secondary transition hover:bg-fill-secondary"
          >
            {fullscreen ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
            {fullscreenLabel}
          </button>
        ) : null}
        <a
          data-testid="artifact-preview-download"
          href={artifactContentUrl(artifact.id, true)}
          download={artifact.fileName}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-fill-divider px-2.5 text-xs font-medium text-text-secondary transition hover:bg-fill-secondary"
        >
          <Download className="size-3.5" />
          {t("Download")}
        </a>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          data-testid="artifact-preview-close"
          aria-label={t("Close Artifact preview")}
          onClick={onClose}
          className="size-8"
        >
          <X className="size-4" />
        </Button>
      </header>
      <div
        className={cn(
          "muse-scrollbar min-h-0 flex-1",
          fullscreen && isHtml ? "flex flex-col overflow-hidden p-3" : "overflow-auto p-5",
        )}
      >
        <PreviewBody
          artifact={artifact}
          text={text}
          loading={loading}
          error={error}
          fullscreen={fullscreen}
        />
      </div>
    </ModalDialog>
  );
}
