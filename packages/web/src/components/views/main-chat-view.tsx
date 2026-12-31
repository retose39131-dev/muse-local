import { useEffect, useRef, useState } from "react";
import type { ArtifactDto } from "@muse/shared";
import { isHtmlArtifact } from "../../lib/artifacts";
import { artifactsByMessage, partitionWidgetsForMessages } from "../../lib/chat-artifacts";
import { translateError, useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { useMainChatBrowserDock } from "../../hooks/use-main-chat-browser-dock";
import { useMainChatComposer } from "../../hooks/use-main-chat-composer";
import { useMainChatMessages } from "../../hooks/use-main-chat-messages";
import type { PrefillDraftRequest } from "../../hooks/use-shell-space-stage";
import { useThreadChat } from "../../hooks/use-thread-chat";
import { useThreadWidgets } from "../../hooks/use-thread-widgets";
import { useUsageDisplay } from "../../hooks/use-usage-display";
import { ArtifactPreviewModal } from "../artifact-preview";
import { ApprovalCard } from "../approval-card";
import { TaskDetailModal } from "../task-detail-modal";
import { ChatBrowserPanel, ChatBrowserTaskCard } from "./main-chat/chat-browser-dock";
import { ChatComposerDock } from "./main-chat/chat-composer-dock";
import { ChatEmptyState, ChatLoadingState } from "./main-chat/chat-empty-state";
import { ChatMessageList } from "./main-chat/chat-message-list";
import { RunIndicator } from "./main-chat/run-indicator";

interface MainChatViewProps {
  ownerName?: string;
  threadId?: string;
  assistantOpen?: boolean;
  sidePane?: boolean;
  reviewActive?: boolean;
  globalPendingApprovalCount?: number;
  browserOpenNonce?: number;
  onBrowserOpenNonceConsumed?: () => void;
  pendingSend?: { id: number; threadId: string; text: string } | null;
  onPendingSendConsumed?: () => void;
  prefillDraft?: PrefillDraftRequest | null;
  onPrefillDraftConsumed?: () => void;
  onBrowserDockChange?: (visible: boolean) => void;
  onOpenActivity?: () => void;
  onOpenApprovals?: () => void;
  onOpenSpace?: (artifact: ArtifactDto) => void;
}

export function MainChatView({
  ownerName,
  threadId = "main",
  assistantOpen = false,
  sidePane = false,
  reviewActive = false,
  globalPendingApprovalCount = 0,
  browserOpenNonce = 0,
  onBrowserOpenNonceConsumed,
  pendingSend = null,
  onPendingSendConsumed,
  prefillDraft = null,
  onPrefillDraftConsumed,
  onBrowserDockChange,
  onOpenActivity,
  onOpenApprovals,
  onOpenSpace,
}: MainChatViewProps) {
  const { t } = useI18n();
  const chat = useThreadChat(threadId);
  const usageDisplay = useUsageDisplay();
  const bottomRef = useRef<HTMLDivElement>(null);
  const messageActions = useMainChatMessages({ chat, bottomRef });
  const composer = useMainChatComposer({
    threadId,
    chat,
    usageDisplay,
    prefillDraft,
    onPrefillDraftConsumed,
    onOpenActivity,
    onJumpToLatest: () => messageActions.scrollToBottom(),
  });
  const browserDock = useMainChatBrowserDock({
    threadId,
    chat,
    assistantOpen,
    browserOpenNonce,
    onBrowserOpenNonceConsumed,
    onBrowserDockChange,
  });
  const threadWidgets = useThreadWidgets(chat.refresh);
  const [previewArtifact, setPreviewArtifact] = useState<ArtifactDto | null>(null);
  const [taskDetailRunId, setTaskDetailRunId] = useState<string | null>(null);
  const sentPendingRef = useRef<number | null>(null);

  const displayOwner = ownerName ?? t("Owner");
  const messages = chat.state?.messages ?? [];
  const thread = chat.state?.thread ?? null;
  const isSideChat = thread ? thread.kind === "side" : threadId !== "main";
  const activeRun = chat.state?.activeRun ?? null;
  const latestRun = chat.state?.latestRun ?? null;
  const displayRun = activeRun ?? latestRun;
  const pendingApprovals = (chat.state?.approvals ?? []).filter((a) => a.status === "pending");
  const effectivePendingCount = Math.max(pendingApprovals.length, globalPendingApprovalCount ?? 0);
  const isRunning = activeRun !== null;
  const artifactsForMessages = artifactsByMessage(messages, chat.state?.artifacts ?? []);
  const { byMessage: widgetsForMessages, orphanWidgets } = partitionWidgetsForMessages(messages, chat.state?.widgets ?? []);
  const error = chat.error ?? threadWidgets.error;

  useEffect(() => {
    if (!pendingSend) { sentPendingRef.current = null; return; }
    if (sentPendingRef.current === pendingSend.id) return;
    if (chat.loading || chat.sending || chat.connection !== "online") return;
    sentPendingRef.current = pendingSend.id;
    void chat.sendMessage(pendingSend.text).then((ok) => {
      if (ok) onPendingSendConsumed?.();
      else sentPendingRef.current = null;
    });
  }, [pendingSend, chat.loading, chat.sending, chat.connection, chat.sendMessage, onPendingSendConsumed]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const focusApprovalId = new URLSearchParams(window.location.search).get("approval");
    if (!focusApprovalId) return;
    if (onOpenApprovals && effectivePendingCount > 0) { onOpenApprovals(); return; }
    const element = document.querySelector(`[data-approval-id="${focusApprovalId}"]`);
    if (element instanceof HTMLElement) {
      element.setAttribute("data-focused", "true");
      element.scrollIntoView?.({ block: "center" });
    }
  }, [effectivePendingCount, onOpenApprovals]);

  const connectionLabel =
    chat.connection === "online" ? "Live" : chat.connection === "connecting" ? "Connecting…" : "Reconnecting…";
  const quote = composer.replyTarget
    ? {
        label: `${composer.replyTarget.role === "owner" ? displayOwner : "Muse"}: ${composer.replyTarget.content.replace(/\s+/g, " ").trim().slice(0, 140)}`,
        dismissLabel: t("Cancel reply"),
        onDismiss: composer.clearReply,
      }
    : null;

  const handleDeleteMessage = (messageId: number) => {
    if (composer.replyTarget?.id === messageId) composer.clearReply();
    messageActions.handleDeleteMessage(messageId);
  };
  const browserCard = browserDock.browserTask.visible ? (
    <ChatBrowserTaskCard task={browserDock.browserTask} thumbnail={browserDock.browserThumbnail} onOpen={browserDock.openBrowserEntry} inline={browserDock.anchorMessageId !== null} />
  ) : null;
  return (
    <div className="relative flex min-h-full bg-bg-primary">
      <div className="relative flex min-w-0 flex-1 flex-col">
        <div
          className={cn(
            "mx-auto flex w-full flex-1 flex-col",
            sidePane
              ? "px-4 pb-3 pt-20"
              : "max-w-[816px] px-6 pb-4 pt-20 sm:pt-24",
          )}
        >
          <span
            data-testid="connection-status"
            data-state={chat.connection}
            aria-label={connectionLabel}
            className={cn(
              "sr-only",
              chat.connection === "online"
                ? "text-text-success"
                : "text-text-warning",
            )}
          >
            {t(connectionLabel)}
          </span>

          {messages.length === 0 && orphanWidgets.length === 0 && !chat.loading ? (
            <ChatEmptyState isSideChat={isSideChat} sidePane={sidePane} ownerName={displayOwner} onSuggestion={composer.handleSuggestion} />
          ) : null}
          {chat.loading && messages.length === 0 ? <ChatLoadingState isSideChat={isSideChat} /> : null}

          <ChatMessageList
            messages={messages}
            sending={chat.sending}
            copiedMessageId={messageActions.copiedMessageId}
            highlightMessageId={messageActions.highlightMessageId}
            showUsage={usageDisplay.enabled}
            isRunning={isRunning}
            artifactsForMessages={artifactsForMessages}
            widgetsForMessages={widgetsForMessages}
            orphanWidgets={orphanWidgets}
            deletingWidgetIds={threadWidgets.deletingWidgetIds}
            browserAnchorMessageId={browserDock.anchorMessageId}
            browserCard={browserCard}
            bottomRef={bottomRef}
            onQuickOption={messageActions.handleQuickOption}
            onReply={composer.handleReply}
            onCopy={messageActions.handleCopy}
            onToggleReaction={messageActions.handleToggleReaction}
            onDeleteMessage={handleDeleteMessage}
            onJumpToMessage={messageActions.handleJumpToMessage}
            onOpenArtifact={(artifact) => {
              if (isHtmlArtifact(artifact) && onOpenSpace) onOpenSpace(artifact);
              else setPreviewArtifact(artifact);
            }}
            onDeleteArtifact={(artifact) => void chat.deleteArtifact(artifact.id)}
            onDeleteWidget={(widget) => void threadWidgets.deleteWidget(widget.id)}
          />

          {displayRun &&
          (activeRun !== null ||
            displayRun.status === "failed" ||
            displayRun.status === "paused" ||
            displayRun.status === "budget_exceeded" ||
            displayRun.status === "waiting_approval" ||
            displayRun.status === "waiting_takeover") ? (
            <RunIndicator
              run={displayRun}
              onOpenDetail={() => setTaskDetailRunId(displayRun.id)}
              onRelax={() => void chat.relaxRunBudget(displayRun.id)}
              actionPending={chat.actionPending !== null}
            />
          ) : null}

          {browserDock.anchorMessageId === null ? browserCard : null}

          {!onOpenApprovals && pendingApprovals.length > 0 ? (
            <div data-testid="approval-cards" className="mt-4 flex flex-col gap-3 pb-2">
              {pendingApprovals.map((approval) => (
                <ApprovalCard
                  key={approval.id}
                  approval={approval}
                  pending={chat.approvalPendingId === approval.id}
                  onDecide={chat.decideApproval}
                  density="compact"
                />
              ))}
            </div>
          ) : null}

          <ChatComposerDock
            inputId={`thread-composer-${sidePane ? "side-" : ""}${threadId}`}
            value={composer.draft}
            onChange={composer.handleDraftChange}
            onSubmit={() => void composer.handleSubmit()}
            disabled={chat.sending || chat.commandBusy}
            sending={chat.sending || chat.commandBusy}
            uploading={composer.uploading}
            inputRef={composer.textareaRef}
            running={isRunning}
            onStop={activeRun ? () => void chat.stopRun(activeRun.id, "cancel") : undefined}
            slashMenu={composer.slashMenu}
            slashMenuEntries={composer.slashMenuEntries}
            quote={quote}
            pendingAttachments={composer.pendingAttachments}
            onRemoveAttachment={composer.removePendingAttachment}
            onUploadFiles={(files) => void composer.uploadFiles(files)}
            attachmentError={composer.attachmentError}
            errorMessage={error ? translateError(error) : null}
            commandNotice={composer.commandNotice}
            composerFocused={composer.composerFocused}
            showScrollDown={messageActions.showScrollDown}
            onScrollToBottom={() => messageActions.scrollToBottom("smooth")}
            onFocus={composer.handleComposerFocus}
            onBlur={composer.handleComposerBlur}
            approvalTray={
              onOpenApprovals && effectivePendingCount > 0
                ? { pendingCount: effectivePendingCount, reviewActive, onReview: onOpenApprovals }
                : null
            }
          />
        </div>
      </div>

      <ChatBrowserPanel
        show={browserDock.showBrowserPanel}
        task={browserDock.browserTask}
        browser={chat.browser}
        modal={browserDock.browserModalOpen}
        actionPending={chat.browserActionPending}
        error={chat.error}
        runTitle={browserDock.browserRun?.title ?? null}
        onToggleModal={browserDock.handleToggleModal}
        onClose={browserDock.handleClosePanel}
        onTakeover={chat.takeoverBrowser}
        onRelease={chat.releaseBrowser}
        onRetry={() => void chat.refreshBrowser()}
        onStop={activeRun && browserDock.browserTask.active ? () => void chat.stopRun(activeRun.id, "cancel") : undefined}
        stopDisabled={chat.actionPending !== null}
      />
      {previewArtifact ? (
        <ArtifactPreviewModal artifact={previewArtifact} onClose={() => setPreviewArtifact(null)} />
      ) : null}
      {taskDetailRunId ? (
        <TaskDetailModal runId={taskDetailRunId} onClose={() => setTaskDetailRunId(null)} />
      ) : null}
    </div>
  );
}
