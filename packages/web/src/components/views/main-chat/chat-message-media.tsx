import type { ArtifactDto, ChatWidgetDto } from "@muse/shared";
import { ArtifactCard } from "../../artifact-preview";
import { ChatWidgetCard } from "../../chat/chat-widget-card";

export interface ChatMessageMediaProps {
  artifacts?: ArtifactDto[];
  widgets?: ChatWidgetDto[];
  deletingWidgetIds?: ReadonlySet<string>;
  onOpenArtifact?: (artifact: ArtifactDto) => void;
  onDeleteArtifact?: (artifact: ArtifactDto) => void;
  onDeleteWidget?: (widget: ChatWidgetDto) => void;
}

/**
 * Pure presentational stack rendering inline Chat Widgets and Artifacts
 * beneath an assistant message bubble.
 */
export function ChatMessageMedia({
  artifacts = [],
  widgets = [],
  deletingWidgetIds,
  onOpenArtifact,
  onDeleteArtifact,
  onDeleteWidget,
}: ChatMessageMediaProps) {
  if (widgets.length === 0 && artifacts.length === 0) return null;

  return (
    <>
      {widgets.length > 0 ? (
        <div
          data-testid="message-widgets"
          className="mt-2 flex w-full max-w-[720px] flex-col gap-2.5"
        >
          {widgets.map((widget) => (
            <ChatWidgetCard
              key={widget.id}
              widget={widget}
              deleting={Boolean(deletingWidgetIds?.has(widget.id))}
              onDelete={
                onDeleteWidget ? () => onDeleteWidget(widget) : undefined
              }
            />
          ))}
        </div>
      ) : null}

      {artifacts.length > 0 ? (
        <div
          data-testid="message-artifacts"
          className="mt-2 flex w-full max-w-[720px] flex-col gap-2"
        >
          {artifacts.map((artifact) => (
            <ArtifactCard
              key={artifact.id}
              artifact={artifact}
              testId="chat-artifact-card"
              onOpen={() => onOpenArtifact?.(artifact)}
              onDelete={
                onDeleteArtifact ? () => onDeleteArtifact(artifact) : undefined
              }
            />
          ))}
        </div>
      ) : null}
    </>
  );
}
