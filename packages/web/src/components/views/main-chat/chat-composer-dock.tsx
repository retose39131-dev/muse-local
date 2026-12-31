import { useRef, useState, type DragEvent, type RefObject } from "react";
import type { AttachmentDto } from "@muse/shared";
import { ChevronDown, Paperclip, X } from "lucide-react";
import { formatBytes } from "../../../lib/format";
import { useI18n } from "../../../lib/i18n";
import { cn } from "../../../lib/utils";
import { AlertBanner } from "../../ui/alert-banner";
import { Spinner } from "../../ui/spinner";
import { ChatComposer, type SlashMenuBinding } from "../../common/chat-composer";
import {
  SlashCommandMenu,
  type SlashCommandMenuEntry,
} from "../../common/slash-command-menu";
import { ChatApprovalTray } from "./chat-approval-tray";

export interface ChatComposerDockProps {
  inputId: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  disabled?: boolean;
  sending: boolean;
  uploading: boolean;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  running: boolean;
  onStop?: () => void;
  slashMenu: SlashMenuBinding;
  slashMenuEntries: SlashCommandMenuEntry[];
  quote: { label: string; dismissLabel: string; onDismiss: () => void } | null;
  pendingAttachments: AttachmentDto[];
  onRemoveAttachment: (attachmentId: string) => void;
  onUploadFiles: (files: File[]) => void;
  attachmentError: string | null;
  errorMessage: string | null;
  commandNotice: { tone: "info" | "error" | "ok"; text: string } | null;
  composerFocused: boolean;
  showScrollDown: boolean;
  onScrollToBottom: () => void;
  onFocus: () => void;
  onBlur: () => void;
  approvalTray?: {
    pendingCount: number;
    reviewActive?: boolean;
    onReview: () => void;
  } | null;
}

export function ChatComposerDock({
  inputId,
  value,
  onChange,
  onSubmit,
  disabled = false,
  sending,
  uploading,
  inputRef,
  running,
  onStop,
  slashMenu,
  slashMenuEntries,
  quote,
  pendingAttachments,
  onRemoveAttachment,
  onUploadFiles,
  attachmentError,
  errorMessage,
  commandNotice,
  composerFocused,
  showScrollDown,
  onScrollToBottom,
  onFocus,
  onBlur,
  approvalTray = null,
}: ChatComposerDockProps) {
  const { t } = useI18n();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const handleDragEnter = (event: DragEvent<HTMLFormElement>) => {
    event.preventDefault();
    setDragActive(true);
  };
  const handleDragOver = (event: DragEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    setDragActive(true);
  };
  const handleDragLeave = (event: DragEvent<HTMLFormElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
      return;
    }
    setDragActive(false);
  };
  const handleDrop = (event: DragEvent<HTMLFormElement>) => {
    event.preventDefault();
    setDragActive(false);
    const files = Array.from(event.dataTransfer?.files ?? []);
    onUploadFiles(files);
  };

  const hasFooter = Boolean(attachmentError || errorMessage || commandNotice);

  return (
    <div
      data-testid="composer-dock"
      className={cn(
        "sticky bottom-0 z-10 mt-auto bg-gradient-to-t from-bg-primary via-bg-primary/95 to-transparent pt-6",
        composerFocused ? "pb-3" : "pb-3 max-md:pb-[76px]",
      )}
    >
      {showScrollDown ? (
        <button
          type="button"
          data-testid="scroll-to-bottom"
          onClick={onScrollToBottom}
          className="absolute -top-2 left-1/2 inline-flex -translate-x-1/2 items-center gap-1 rounded-full bg-fill-blur-thick px-3.5 py-1.5 text-caption-1 font-medium text-accent shadow-elevation-1 backdrop-blur-[36px]"
        >
          {t("View more")}
          <ChevronDown className="size-3.5" />
        </button>
      ) : null}
      <ChatApprovalTray
        pendingCount={approvalTray?.pendingCount ?? 0}
        reviewActive={approvalTray?.reviewActive}
        onReview={approvalTray?.onReview ?? (() => undefined)}
      >
      <ChatComposer
        value={value}
        onChange={onChange}
        onSubmit={onSubmit}
        menuOverlay={
          slashMenu.open ? (
            <SlashCommandMenu
              open
              items={slashMenuEntries}
              activeIndex={slashMenu.activeIndex}
              onSelect={slashMenu.onSelect}
              onHover={slashMenu.onActiveIndexChange}
              ariaLabel={t("Slash commands")}
            />
          ) : null
        }
        slashMenu={slashMenu}
        placeholder={
          running
            ? t("Send a message to steer the running Run…")
            : t("Message")
        }
        disabled={disabled}
        sending={sending}
        uploading={uploading}
        inputId={inputId}
        inputTestId="chat-composer"
        formTestId="chat-composer-form"
        inputRef={inputRef}
        attachLabel={t("Attach files")}
        attachTestId="attach-files"
        onAttach={() => fileInputRef.current?.click()}
        sendLabel={t("Send message")}
        sendTestId="send-message"
        running={running}
        onStop={onStop}
        stopLabel={t("Stop Run")}
        quote={quote}
        dragging={dragActive}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onFocus={onFocus}
        onBlur={onBlur}
        topSlot={
          <>
            <input
              ref={fileInputRef}
              data-testid="attachment-input"
              type="file"
              multiple
              className="sr-only"
              onChange={(event) => {
                const files = Array.from(event.target.files ?? []);
                event.target.value = "";
                onUploadFiles(files);
              }}
            />
            {pendingAttachments.length > 0 || uploading ? (
              <div
                data-testid="pending-attachments"
                className="flex flex-wrap items-center gap-1.5 px-3 pb-1 pt-1.5"
              >
                {pendingAttachments.map((attachment) => (
                  <span
                    key={attachment.id}
                    data-testid="pending-attachment"
                    data-attachment-id={attachment.id}
                    className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-fill-secondary-elevated px-2.5 py-1 text-caption-1 text-text-secondary"
                  >
                    <Paperclip className="size-3 shrink-0" />
                    <span className="truncate">{attachment.name}</span>
                    <span className="shrink-0 opacity-60">
                      {formatBytes(attachment.size)}
                    </span>
                    <button
                      type="button"
                      data-testid="remove-attachment"
                      aria-label={t("Remove {name}", { name: attachment.name })}
                      onClick={() => onRemoveAttachment(attachment.id)}
                      className="ml-0.5 inline-flex size-4 items-center justify-center rounded-full text-text-tertiary transition-colors duration-150 hover:bg-fill-secondary hover:text-text-primary"
                    >
                      <X className="size-3" />
                    </button>
                  </span>
                ))}
                {uploading ? (
                  <span
                    data-testid="attachment-uploading"
                    className="inline-flex items-center gap-1.5 text-caption-1 text-text-tertiary"
                  >
                    <Spinner className="size-3" />
                    {t("Uploading…")}
                  </span>
                ) : null}
              </div>
            ) : null}
          </>
        }
        footer={
          hasFooter ? (
            <>
              {attachmentError ? (
                <AlertBanner
                  tone="error"
                  testId="attachment-error"
                  className="mx-2 mb-1 mt-2"
                >
                  {attachmentError}
                </AlertBanner>
              ) : null}
              {errorMessage ? (
                <AlertBanner
                  tone="error"
                  testId="chat-error"
                  className="mx-2 mb-1 mt-2"
                >
                  {errorMessage}
                </AlertBanner>
              ) : null}
              {commandNotice ? (
                <AlertBanner
                  tone={commandNotice.tone}
                  testId="slash-command-notice"
                  className="mx-2 mb-1 mt-2"
                >
                  {commandNotice.text}
                </AlertBanner>
              ) : null}
            </>
          ) : undefined
        }
      />
      </ChatApprovalTray>
    </div>
  );
}
