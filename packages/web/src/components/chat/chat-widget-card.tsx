import { useEffect, useMemo, useRef, useState } from "react";
import { Maximize2, Minimize2, Sparkles, Trash2 } from "lucide-react";
import {
  DEFAULT_CHAT_WIDGET_HEIGHT,
  MAX_CHAT_WIDGET_HEIGHT,
  MIN_CHAT_WIDGET_HEIGHT,
  type ChatWidgetDto,
} from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { injectWidgetRuntimeBridge } from "../../lib/space-bridge";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";

export interface ChatWidgetCardProps {
  widget: ChatWidgetDto;
  onDelete?: () => void;
  deleting?: boolean;
}

function clampWidgetHeight(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_CHAT_WIDGET_HEIGHT;
  return Math.min(
    MAX_CHAT_WIDGET_HEIGHT,
    Math.max(MIN_CHAT_WIDGET_HEIGHT, Math.round(value)),
  );
}

/**
 * Pure presentational card rendering an interactive HTML widget inline beneath
 * an assistant message inside a strictly sandboxed iframe.
 */
export function ChatWidgetCard({
  widget,
  onDelete,
  deleting = false,
}: ChatWidgetCardProps) {
  const { t } = useI18n();
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [contentHeight, setContentHeight] = useState<number>(() =>
    clampWidgetHeight(widget.height),
  );
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    setContentHeight(clampWidgetHeight(widget.height));
  }, [widget.id, widget.height]);

  useEffect(() => {
    setExpanded(false);
  }, [widget.id]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const frameWindow = iframeRef.current?.contentWindow;
      if (!frameWindow || event.source !== frameWindow) return;
      const data: unknown = event.data;
      if (typeof data !== "object" || data === null || Array.isArray(data)) {
        return;
      }
      const record = data as Record<string, unknown>;
      if (
        record.type !== "muse:widget-resize" ||
        record.widgetId !== widget.id ||
        typeof record.height !== "number" ||
        !Number.isFinite(record.height)
      ) {
        return;
      }
      setContentHeight(clampWidgetHeight(record.height));
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [widget.id]);

  const srcDoc = useMemo(
    () => injectWidgetRuntimeBridge(widget.html, widget.id),
    [widget.html, widget.id],
  );
  const height = expanded ? MAX_CHAT_WIDGET_HEIGHT : contentHeight;
  const expandLabel = expanded ? t("Collapse") : t("Maximize");

  return (
    <article
      data-testid="chat-widget-card"
      data-widget-id={widget.id}
      className="flex w-full min-w-0 flex-col overflow-hidden rounded-2xl border border-fill-divider bg-fill-primary shadow-sm"
    >
      <header className="flex items-center justify-between gap-2 border-b border-fill-divider bg-fill-secondary px-3 py-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
            <Sparkles className="size-3.5" aria-hidden="true" />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span
              data-testid="chat-widget-title"
              className="truncate text-footnote-medium text-text-primary"
            >
              {widget.title}
            </span>
            {widget.caption ? (
              <span
                data-testid="chat-widget-caption"
                className="truncate text-caption-1 text-text-tertiary"
              >
                {widget.caption}
              </span>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            data-testid="chat-widget-toggle-expand"
            aria-label={expandLabel}
            aria-expanded={expanded}
            title={expandLabel}
            onClick={() => setExpanded((current) => !current)}
            className="text-text-secondary hover:text-text-primary"
          >
            {expanded ? <Minimize2 /> : <Maximize2 />}
          </Button>
          {onDelete ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              data-testid="chat-widget-delete"
              aria-label={`${t("Delete")} ${widget.title}`}
              title={t("Delete")}
              disabled={deleting}
              onClick={onDelete}
              className="text-text-secondary hover:text-text-destructive"
            >
              {deleting ? <Spinner /> : <Trash2 />}
            </Button>
          ) : null}
        </div>
      </header>
      <iframe
        ref={iframeRef}
        data-testid="chat-widget-iframe"
        sandbox="allow-scripts allow-forms"
        referrerPolicy="no-referrer"
        srcDoc={srcDoc}
        title={widget.title}
        style={{ height }}
        className="block w-full border-0 bg-fill-primary"
      />
    </article>
  );
}
