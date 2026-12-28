import type { ChatMessageDto } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { AlertBanner } from "../ui/alert-banner";
import { MarkdownContent } from "../ui/markdown-content";
import { ChatBubble } from "./chat-bubble";
import { ChatComposer } from "./chat-composer";
import { ChatDockPane } from "./chat-dock-pane";

export interface DockedDiscussionPaneProps {
  open: boolean;
  targetTitle: string | null;
  targetSummary?: string | null;
  messages: ChatMessageDto[];
  loading: boolean;
  sending: boolean;
  error: string | null;
  quoteDismissed?: boolean;
  onDismissQuote?: () => void;
  draft: string;
  onDraftChange: (value: string) => void;
  onSubmit: () => void;
  onClose: () => void;
  inputId: string;
  formTestId: string;
  messageTestId: string;
  testId?: string;
}

/**
 * Shared 378px docked discussion surface for Feed, Ideas and Goals.
 * Pure presentation: view hooks own the Side Thread lifecycle and message state.
 */
export function DockedDiscussionPane({
  open,
  targetTitle,
  targetSummary,
  messages,
  loading,
  sending,
  error,
  quoteDismissed = false,
  onDismissQuote,
  draft,
  onDraftChange,
  onSubmit,
  onClose,
  inputId,
  formTestId,
  messageTestId,
  testId,
}: DockedDiscussionPaneProps) {
  const { t } = useI18n();
  const replyContext =
    targetTitle && !quoteDismissed
      ? {
          eyebrow: t("Replying to Muse"),
          title: targetTitle,
          snippet: (targetSummary ?? "")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 160),
          ignoreLabel: t("Ignore quote"),
          onIgnore: () => onDismissQuote?.(),
        }
      : null;

  return (
    <ChatDockPane
      open={open}
      onClose={onClose}
      title={t("Discuss")}
      closeLabel={t("Close")}
      replyContext={replyContext}
      testId={testId}
      composer={
        <ChatComposer
          value={draft}
          onChange={onDraftChange}
          onSubmit={onSubmit}
          sending={sending}
          placeholder={t("Message")}
          inputId={inputId}
          formTestId={formTestId}
          attachLabel={t("Attach files")}
          sendLabel={t("Send message")}
          className="text-[15px]"
        />
      }
    >
      {open && targetTitle ? (
        <div className="flex flex-col gap-3">
          {loading ? (
            <p className="text-footnote text-text-secondary">
              {t("Loading…")}
            </p>
          ) : messages.length === 0 ? (
            <p className="text-footnote text-text-secondary">
              {t("Ask Muse anything about this.")}
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {messages.map((message) => (
                <ChatBubble
                  key={message.id}
                  role={message.role === "owner" ? "owner" : "assistant"}
                >
                  <MarkdownContent
                    content={message.content}
                    testId={messageTestId}
                  />
                </ChatBubble>
              ))}
            </div>
          )}
          {error ? <AlertBanner tone="error">{error}</AlertBanner> : null}
        </div>
      ) : null}
    </ChatDockPane>
  );
}
