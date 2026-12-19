import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlertCircle,
  CalendarDays,
  Check,
  ChevronDown,
  Copy,
  FileSpreadsheet,
  Inbox,
  MoreHorizontal,
  Paperclip,
  Reply,
  Smile,
  Trash2,
  X,
} from "lucide-react";
import type {
  ArtifactDto,
  ChatMessageDto,
  ReplyPreviewDto,
  RunDto,
} from "@muse/shared";
import { artifactsByMessage } from "../../lib/chat-artifacts";
import { useAttachmentUpload } from "../../hooks/use-attachments";
import { deriveBrowserTaskState } from "../../lib/browser-activity";
import { useBrowserThumbnail } from "../../hooks/use-browser-thumbnail";
import { useMediaQuery } from "../../hooks/use-media-query";
import { translateError, useI18n } from "../../lib/i18n";
import { formatBytes, formatCompactTokens } from "../../lib/format";
import {
  matchSlashCommands,
  parseSlashInput,
  slashCommandCategoryKey,
  slashCommandDescriptionKey,
  type SlashCommandName,
} from "../../lib/slash-commands";
import { formatDateSeparator } from "../../lib/time";
import { useThreadChat } from "../../hooks/use-thread-chat";
import { useUsageDisplay } from "../../hooks/use-usage-display";
import { cn } from "../../lib/utils";
import {
  ArtifactCard,
  ArtifactPreviewModal,
} from "../artifact-preview";
import { ApprovalCard } from "../approval-card";
import { RichMessageContent } from "../rich-cards";
import { TaskDetailModal } from "../task-detail-modal";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import { EmojiPicker } from "../ui/emoji-picker";
import { FloatingMenu, type FloatingMenuItem } from "../ui/floating-menu";
import { AttachmentGallery } from "../common/attachment-gallery";
import { BrowserTaskCard } from "../common/browser-task-card";
import { ChatBubble, type BubbleGroupPosition } from "../common/chat-bubble";
import { ChatComposer } from "../common/chat-composer";
import { DateSeparator } from "../common/date-separator";
import { MessageActions } from "../common/message-actions";
import { QuickOptionList } from "../common/quick-option-list";
import {
  SlashCommandMenu,
  type SlashCommandMenuEntry,
} from "../common/slash-command-menu";
import { LiveBrowserPanel } from "./live-browser-panel";

interface MainChatViewProps {
  ownerName?: string;
  threadId?: string;
  assistantOpen?: boolean;
  browserOpenNonce?: number;
  onBrowserOpenNonceConsumed?: () => void;
  pendingSend?: { id: number; threadId: string; text: string } | null;
  onPendingSendConsumed?: () => void;
  onBrowserDockChange?: (visible: boolean) => void;
  onOpenActivity?: () => void;
}

const SUGGESTIONS = [
  {
    title: "Plan my week",
    prompt: "Review my calendar for next week and suggest a balanced plan.",
    icon: CalendarDays,
  },
  {
    title: "Triage my inbox",
    prompt: "Summarize the important emails from today and draft replies for approval.",
    icon: Inbox,
  },
  {
    title: "Build a deliverable",
    prompt: "Turn these notes into a clean report and publish it to the Library.",
    icon: FileSpreadsheet,
  },
] as const;

function greetingForNow(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

function runStatusLabel(status: RunDto["status"]): string {
  switch (status) {
    case "queued":
      return "Queued";
    case "running":
      return "Running";
    case "waiting_approval":
      return "Waiting for approval";
    case "waiting_takeover":
      return "Owner takeover";
    case "budget_exceeded":
      return "Budget exceeded";
    case "paused":
      return "Paused";
    case "completed":
      return "Completed";
    case "failed":
      return "Failed";
    case "cancelled":
      return "Cancelled";
  }
}

function runStatusStyles(status: RunDto["status"]): {
  label: string;
  dot: string;
} {
  switch (status) {
    case "queued":
      return {
        label: runStatusLabel(status),
        dot: "bg-text-warning",
      };
    case "running":
      return {
        label: runStatusLabel(status),
        dot: "bg-accent animate-pulse-soft",
      };
    case "waiting_approval":
    case "waiting_takeover":
      return {
        label: runStatusLabel(status),
        dot: "bg-text-warning animate-pulse-soft",
      };
    case "budget_exceeded":
    case "paused":
      return {
        label: runStatusLabel(status),
        dot: "bg-text-warning",
      };
    case "completed":
      return {
        label: runStatusLabel(status),
        dot: "bg-text-success",
      };
    case "failed":
      return {
        label: runStatusLabel(status),
        dot: "bg-text-destructive",
      };
    case "cancelled":
      return {
        label: runStatusLabel(status),
        dot: "bg-fill-divider",
      };
  }
}

function RunIndicator({
  run,
  onOpenDetail,
  onRelax,
  actionPending,
}: {
  run: RunDto;
  onOpenDetail: () => void;
  onRelax: () => void;
  actionPending: boolean;
}) {
  const { t } = useI18n();
  const styles = runStatusStyles(run.status);
  return (
    <div
      data-testid="run-status-minimal"
      data-status={run.status}
      className="animate-fade-up mt-4 flex flex-wrap items-center gap-2 rounded-full border border-fill-divider bg-fill-secondary/70 px-3 py-1.5 text-caption-1 text-text-secondary"
    >
      <span className={cn("size-1.5 shrink-0 rounded-full", styles.dot)} />
      <span className="font-medium text-text-primary">{t(styles.label)}</span>
      {run.status === "budget_exceeded" ? (
        <Button
          type="button"
          size="sm"
          data-testid="relax-budget"
          disabled={actionPending}
          onClick={onRelax}
          className="h-7 rounded-lg px-2.5 text-[11px]"
        >
          {t("Temporarily raise limits & continue")}
        </Button>
      ) : null}
      <button
        type="button"
        data-testid="open-task-detail"
        onClick={onOpenDetail}
        className="ml-auto inline-flex items-center rounded-full px-2 py-0.5 text-caption-1 font-medium text-accent transition-colors duration-150 hover:bg-fill-secondary-elevated"
      >
        {t("Task details")}
      </button>
    </div>
  );
}

function MessageBubble({
  message,
  groupPosition,
  sending,
  copied,
  highlighted,
  onQuickOption,
  artifacts = [],
  onOpenArtifact,
  onDeleteArtifact,
  onReply,
  onCopy,
  onToggleReaction,
  onDeleteMessage,
  onJumpToMessage,
  showUsage,
}: {
  message: ChatMessageDto;
  groupPosition: BubbleGroupPosition;
  sending: boolean;
  copied: boolean;
  highlighted: boolean;
  showUsage: boolean;
  onQuickOption: (messageId: number, sendText: string) => void;
  artifacts?: ArtifactDto[];
  onOpenArtifact?: (artifact: ArtifactDto) => void;
  onDeleteArtifact?: (artifact: ArtifactDto) => void;
  onReply: (message: ChatMessageDto) => void;
  onCopy: (message: ChatMessageDto) => void;
  onToggleReaction: (messageId: number, emoji: string) => void;
  onDeleteMessage: (messageId: number) => void;
  onJumpToMessage: (messageId: number) => void;
}) {
  const { t } = useI18n();
  const [emojiPosition, setEmojiPosition] = useState<{ x: number; y: number } | null>(
    null,
  );
  const [menuPosition, setMenuPosition] = useState<{ x: number; y: number } | null>(
    null,
  );
  const isOwner = message.role === "owner";
  if (!isOwner && message.status === "failed" && message.content.length === 0) {
    return null;
  }
  const attachments = message.attachments ?? [];
  const options = message.options ?? [];
  const replyTo: ReplyPreviewDto | null = message.replyTo;
  const openEmojiPicker = (event: React.MouseEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setEmojiPosition({
      x: rect.left - 190,
      y: rect.bottom + 6,
    });
  };
  const openMoreMenu = (event: React.MouseEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setMenuPosition({
      x: rect.right - 224,
      y: rect.bottom + 4,
    });
  };
  const menuItems: FloatingMenuItem[] = [
    {
      id: "copy",
      label: copied ? t("Copied") : t("Copy"),
      icon: Copy,
      testId: "message-menu-copy",
    },
    {
      id: "reply",
      label: t("Reply"),
      icon: Reply,
      testId: "message-menu-reply",
    },
    {
      id: "delete",
      label: t("Delete message"),
      icon: Trash2,
      danger: true,
      disabled: message.status === "streaming",
      testId: "message-menu-delete",
    },
  ];
  const actions = (
    <div className="mt-0.5 flex shrink-0 flex-col items-start gap-0.5">
      <MessageActions
        visible={false}
        items={
          isOwner
            ? [
                {
                  id: "reply",
                  label: t("Reply"),
                  icon: Reply,
                  onClick: () => onReply(message),
                },
                {
                  id: "more",
                  label: t("More options"),
                  icon: MoreHorizontal,
                  onClick: openMoreMenu,
                },
              ]
            : [
                {
                  id: "mood",
                  label: t("Leave a reaction"),
                  icon: Smile,
                  onClick: openEmojiPicker,
                },
                {
                  id: "reply",
                  label: t("Reply"),
                  icon: Reply,
                  onClick: () => onReply(message),
                },
                {
                  id: "more",
                  label: t("More options"),
                  icon: MoreHorizontal,
                  onClick: openMoreMenu,
                },
              ]
        }
        className="mt-0.5 shrink-0"
      />
      {copied ? (
        <span
          data-testid="copy-feedback"
          role="status"
          className="inline-flex items-center gap-1 rounded-full bg-text-primary px-2 py-0.5 text-caption-2 text-fill-primary"
        >
          <Check className="size-3" />
          {t("Copied")}
        </span>
      ) : null}
    </div>
  );
  return (
    <div
      data-testid="chat-message"
      data-message-id={message.id}
      data-role={message.role}
      data-status={message.status}
      data-highlighted={highlighted ? "true" : "false"}
      className={cn(
        "group animate-fade-up flex gap-1 rounded-16 transition-shadow",
        isOwner ? "flex-row items-start justify-end" : "items-start justify-start",
        highlighted && "ring-2 ring-accent/40",
      )}
    >
      {isOwner ? actions : null}
      <div
        className={cn(
          "flex min-w-0 flex-col",
          isOwner ? "items-end" : "w-full items-start",
        )}
      >
        {message.content || attachments.length > 0 ? (
          <ChatBubble role={isOwner ? "owner" : "assistant"} groupPosition={groupPosition}>
            {replyTo ? (
              <button
                type="button"
                data-testid="message-reply-quote"
                data-reply-to-id={replyTo.id}
                onClick={() => onJumpToMessage(replyTo.id)}
                className={cn(
                  "mb-1.5 flex w-full max-w-full items-center gap-1.5 rounded-8 border-l-2 px-2 py-1 text-left text-caption-1",
                  isOwner
                    ? "border-chat-user-text/20 bg-chat-user-text/10 text-chat-user-text/70"
                    : "border-fill-divider bg-fill-secondary text-text-secondary",
                )}
              >
                <span className="min-w-0 truncate">
                  <span className="font-medium">
                    {replyTo.role === "owner" ? t("You") : "Muse"}：
                  </span>
                  {replyTo.content}
                </span>
              </button>
            ) : null}
            <RichMessageContent
              content={message.content}
              streaming={message.status === "streaming"}
            />
            {attachments.length > 0 ? (
              <AttachmentGallery attachments={attachments} />
            ) : null}
            {!isOwner && message.status === "failed" && message.content ? (
              <p className="mt-1.5 flex items-center gap-1.5 text-caption-1 text-text-destructive">
                <AlertCircle className="size-3" />
                {t("Response interrupted")}
              </p>
            ) : null}
          </ChatBubble>
        ) : null}

        {!isOwner &&
        showUsage &&
        (message.inputTokens > 0 || message.outputTokens > 0) ? (
          <span
            data-testid="message-token-stats"
            className="mt-1 px-1 text-caption-2 tabular-nums text-text-tertiary"
          >
            {formatCompactTokens(message.inputTokens)} in /{" "}
            {formatCompactTokens(message.outputTokens)} out
          </span>
        ) : null}

        {message.reactions && message.reactions.length > 0 ? (
          <div
            data-testid="message-reactions"
            className={cn(
              "mt-1 flex flex-wrap gap-1",
              isOwner ? "justify-end" : "justify-start",
            )}
          >
            {message.reactions.map((reaction) => (
              <button
                key={reaction.emoji}
                type="button"
                data-testid="message-reaction-pill"
                data-emoji={reaction.emoji}
                aria-label={t("Remove reaction {emoji}", { emoji: reaction.emoji })}
                onClick={() => onToggleReaction(message.id, reaction.emoji)}
                className="inline-flex h-6 items-center gap-1 rounded-full border border-fill-divider bg-fill-secondary px-2 text-caption-1 text-text-secondary transition-colors duration-150 hover:bg-fill-secondary-elevated"
              >
                <span>{reaction.emoji}</span>
              </button>
            ))}
          </div>
        ) : null}

        {!isOwner && artifacts.length > 0 ? (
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

        {!isOwner && options.length > 0 ? (
          <div className="mt-3 w-full max-w-[720px]">
            <QuickOptionList
              options={options}
              selectedValue={message.selectedOption}
              onSelect={(sendText) => onQuickOption(message.id, sendText)}
              disabled={sending || Boolean(message.selectedOption)}
            />
          </div>
        ) : null}
      </div>
      {!isOwner ? actions : null}
      <EmojiPicker
        position={emojiPosition}
        ariaLabel={t("Reactions")}
        onClose={() => setEmojiPosition(null)}
        onSelect={(emoji) => {
          setEmojiPosition(null);
          onToggleReaction(message.id, emoji);
        }}
      />
      <FloatingMenu
        position={menuPosition}
        testId="message-more-menu"
        items={menuItems}
        onClose={() => setMenuPosition(null)}
        onSelect={(id) => {
          setMenuPosition(null);
          if (id === "copy") onCopy(message);
          else if (id === "reply") onReply(message);
          else if (id === "delete") onDeleteMessage(message.id);
        }}
      />
    </div>
  );
}

export function MainChatView({
  ownerName,
  threadId = "main",
  assistantOpen = false,
  browserOpenNonce = 0,
  onBrowserOpenNonceConsumed,
  pendingSend = null,
  onPendingSendConsumed,
  onBrowserDockChange,
  onOpenActivity,
}: MainChatViewProps) {
  const { t, locale } = useI18n();
  const chat = useThreadChat(threadId);
  const usageDisplay = useUsageDisplay();
  const [showScrollDown, setShowScrollDown] = useState(false);
  const [draft, setDraft] = useState("");
  const [slashActiveIndex, setSlashActiveIndex] = useState(0);
  const [slashDismissed, setSlashDismissed] = useState(false);
  const [commandNotice, setCommandNotice] = useState<{
    tone: "info" | "error" | "ok";
    text: string;
  } | null>(null);
  const [replyTarget, setReplyTarget] = useState<ChatMessageDto | null>(null);
  const [copiedMessageId, setCopiedMessageId] = useState<number | null>(null);
  const [highlightMessageId, setHighlightMessageId] = useState<number | null>(null);
  const [taskDetailRunId, setTaskDetailRunId] = useState<string | null>(null);
  const {
    pendingAttachments,
    setPendingAttachments,
    uploading,
    attachmentError,
    setAttachmentError,
    uploadFiles,
  } = useAttachmentUpload(threadId);
  const [dragActive, setDragActive] = useState(false);
  const [composerFocused, setComposerFocused] = useState(false);
  const [browserPanelOpen, setBrowserPanelOpen] = useState(false);
  const [browserModalOpen, setBrowserModalOpen] = useState(false);
  const [pendingBrowserOpen, setPendingBrowserOpen] = useState(false);
  const isDesktopDock = useMediaQuery("(min-width: 1280px)");
  const [previewArtifact, setPreviewArtifact] = useState<ArtifactDto | null>(
    null,
  );
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const sentPendingRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const displayOwner = ownerName ?? t("Owner");

  const messages = chat.state?.messages ?? [];
  const thread = chat.state?.thread ?? null;
  const isSideChat = thread ? thread.kind === "side" : threadId !== "main";
  const activeRun = chat.state?.activeRun ?? null;
  const latestRun = chat.state?.latestRun ?? null;
  const displayRun = activeRun ?? latestRun;
  const pendingApprovals = (chat.state?.approvals ?? []).filter(
    (approval) => approval.status === "pending",
  );
  const artifacts = chat.state?.artifacts ?? [];
  const lastMessage = messages[messages.length - 1];
  const isRunning = activeRun !== null;
  const browser = chat.browser;
  const browserTask = deriveBrowserTaskState({
    browser,
    run: activeRun ?? latestRun,
    threadId,
    assistantOpen,
  });
  const browserTaskKey = browserTask.visible
    ? `${browserTask.runId ?? "none"}:${browserTask.takeover ? "takeover" : "run"}`
    : null;
  const showDockedBrowser =
    browserTask.visible &&
    isDesktopDock &&
    browserPanelOpen &&
    !browserModalOpen;
  const browserThumbnail = useBrowserThumbnail(
    browserTask.runId,
    browserTask.visible && !browserTask.unavailable,
  );
  const artifactsForMessages = artifactsByMessage(messages, artifacts);
  const slashMatches = useMemo(() => matchSlashCommands(draft), [draft]);
  const slashMenuOpen =
    !slashDismissed &&
    slashMatches.length > 0 &&
    !chat.sending &&
    !chat.commandBusy &&
    !uploading;
  const slashActive = slashMatches.length
    ? Math.min(slashActiveIndex, slashMatches.length - 1)
    : 0;
  const slashMenuEntries = useMemo<SlashCommandMenuEntry[]>(
    () =>
      slashMatches.map((definition) => ({
        name: definition.name,
        command: definition.command,
        ...(definition.argsHint ? { argsHint: definition.argsHint } : {}),
        description: t(slashCommandDescriptionKey(definition.name)),
        categoryLabel: t(slashCommandCategoryKey(definition.name)),
        categoryTone: definition.category === "View" ? "accent" : "neutral",
      })),
    [slashMatches, t],
  );

  useEffect(() => {
    if (messages.length === 0) return;
    bottomRef.current?.scrollIntoView?.({ block: "end" });
  }, [messages.length, lastMessage?.content, lastMessage?.status]);

  useEffect(() => {
    const scroller = document.querySelector<HTMLElement>('[data-testid="main-scroll"]');
    if (!scroller) return;
    const onScroll = () => {
      const distance =
        scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
      setShowScrollDown(distance > 260 && messages.length > 0);
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => scroller.removeEventListener("scroll", onScroll);
  }, [messages.length]);

  useEffect(() => {
    const onStop = () => {
      if (activeRun) void chat.stopRun(activeRun.id, "cancel");
    };
    window.addEventListener("muse-stop-streaming", onStop);
    return () => window.removeEventListener("muse-stop-streaming", onStop);
  }, [activeRun, chat]);

  useEffect(() => {
    if (!pendingSend) {
      sentPendingRef.current = null;
      return;
    }
    if (sentPendingRef.current === pendingSend.id) return;
    if (chat.loading || chat.sending || chat.connection !== "online") return;
    sentPendingRef.current = pendingSend.id;
    void chat.sendMessage(pendingSend.text).then((ok) => {
      if (ok) {
        onPendingSendConsumed?.();
      } else {
        sentPendingRef.current = null;
      }
    });
  }, [
    pendingSend,
    chat.loading,
    chat.sending,
    chat.connection,
    chat.sendMessage,
    onPendingSendConsumed,
  ]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const focusApprovalId = new URLSearchParams(window.location.search).get(
      "approval",
    );
    if (!focusApprovalId) return;
    const element = document.querySelector(
      `[data-approval-id="${focusApprovalId}"]`,
    );
    if (element instanceof HTMLElement) {
      element.setAttribute("data-focused", "true");
      element.scrollIntoView?.({ block: "center" });
    }
  }, [pendingApprovals.length]);

  const browserEntryContextRef = useRef({
    desktopDock: isDesktopDock,
    hasSession: browserTask.visible,
  });
  browserEntryContextRef.current = {
    desktopDock: isDesktopDock,
    hasSession: browserTask.visible,
  };
  const openBrowserEntry = useCallback(() => {
    const { desktopDock, hasSession } = browserEntryContextRef.current;
    if (desktopDock && hasSession) {
      setBrowserPanelOpen(true);
      setBrowserModalOpen(false);
      return;
    }
    setBrowserModalOpen(true);
  }, []);

  useEffect(() => {
    if (browserOpenNonce <= 0) return;
    setPendingBrowserOpen(true);
    onBrowserOpenNonceConsumed?.();
  }, [browserOpenNonce, onBrowserOpenNonceConsumed]);

  useEffect(() => {
    if (browserTaskKey !== null) return;
    setBrowserPanelOpen(false);
    setBrowserModalOpen(false);
  }, [browserTaskKey]);

  useEffect(() => {
    if (!pendingBrowserOpen || !chat.browserLoaded) return;
    setPendingBrowserOpen(false);
    openBrowserEntry();
  }, [pendingBrowserOpen, chat.browserLoaded, openBrowserEntry]);

  useEffect(() => {
    if (isDesktopDock) return;
    setBrowserPanelOpen(false);
  }, [isDesktopDock]);

  useEffect(() => {
    onBrowserDockChange?.(showDockedBrowser);
    return () => onBrowserDockChange?.(false);
  }, [onBrowserDockChange, showDockedBrowser]);

  const handleSuggestion = (prompt: string) => {
    setDraft(prompt);
    setSlashActiveIndex(0);
    setSlashDismissed(false);
    setCommandNotice(null);
    textareaRef.current?.focus();
  };

  const handleDraftChange = (value: string) => {
    setDraft(value);
    setSlashActiveIndex(0);
    setSlashDismissed(false);
    if (commandNotice) setCommandNotice(null);
  };

  const resetComposerAfterCommand = () => {
    setDraft("");
    setSlashActiveIndex(0);
    setSlashDismissed(false);
  };

  const executeSlashCommand = async (input: string): Promise<void> => {
    const parsed = parseSlashInput(input);
    if (parsed.type === "message") return;
    if (parsed.type === "unknown") {
      setCommandNotice({
        tone: "error",
        text: t("Unknown command: {command}", { command: parsed.raw }),
      });
      return;
    }
    if (parsed.type === "invalid-usage") {
      setCommandNotice({
        tone: "error",
        text: t("Usage: /usage on or /usage off"),
      });
      return;
    }
    if (parsed.type === "invalid-args") {
      setCommandNotice({
        tone: "error",
        text: t("Command {command} does not take arguments", {
          command: parsed.command,
        }),
      });
      return;
    }
    if (parsed.type === "usage") {
      usageDisplay.setEnabled(parsed.enabled);
      resetComposerAfterCommand();
      setCommandNotice({
        tone: "ok",
        text: parsed.enabled
          ? t("Usage display enabled.")
          : t("Usage display disabled."),
      });
      return;
    }
    const name: Exclude<SlashCommandName, "usage"> = parsed.name;
    if (name === "stop") {
      resetComposerAfterCommand();
      if (!activeRun) {
        setCommandNotice({
          tone: "info",
          text: t("No active Run to stop."),
        });
        return;
      }
      setCommandNotice(null);
      await chat.stopRun(activeRun.id, "cancel");
      return;
    }
    if (name === "latest") {
      resetComposerAfterCommand();
      setCommandNotice(null);
      setShowScrollDown(false);
      bottomRef.current?.scrollIntoView?.({ block: "end" });
      return;
    }
    if (name === "activity") {
      resetComposerAfterCommand();
      setCommandNotice(null);
      if (onOpenActivity) onOpenActivity();
      else window.dispatchEvent(new CustomEvent("muse-open-activity"));
      return;
    }
    resetComposerAfterCommand();
    setCommandNotice(null);
    if (
      name === "status" ||
      name === "compact" ||
      name === "clear"
    ) {
      await chat.sendThreadCommand(
        `/${name}`,
        usageDisplay.enabled,
      );
    }
  };

  const handleSlashSelect = (index: number) => {
    const definition = slashMatches[index];
    if (!definition) return;
    setCommandNotice(null);
    if (definition.name === "usage") {
      setDraft("/usage ");
      setSlashActiveIndex(0);
      setSlashDismissed(false);
      textareaRef.current?.focus();
      return;
    }
    setSlashActiveIndex(0);
    void executeSlashCommand(definition.command);
  };

  const handleSubmit = async () => {
    if (!draft.trim() || chat.sending || chat.commandBusy || uploading) return;
    const content = draft;
    if (content.trim().startsWith("/")) {
      await executeSlashCommand(content);
      return;
    }
    const attachmentsToSend = pendingAttachments;
    const replyToMessageId = replyTarget?.id ?? null;
    setCommandNotice(null);
    setDraft("");
    setSlashActiveIndex(0);
    setSlashDismissed(false);
    setPendingAttachments([]);
    setAttachmentError(null);
    const ok = await chat.sendMessage(
      content,
      attachmentsToSend.map((attachment) => attachment.id),
      replyToMessageId,
    );
    if (ok) {
      setReplyTarget(null);
    } else {
      setDraft(content);
      setPendingAttachments(attachmentsToSend);
    }
  };

  const handleQuickOption = (messageId: number, sendText: string) => {
    if (chat.sending || chat.connection !== "online") return;
    const target = messages.find((message) => message.id === messageId);
    if (target?.selectedOption) return;
    void chat.answerQuickOption(messageId, sendText);
  };

  const handleReply = (message: ChatMessageDto) => {
    setReplyTarget(message);
    textareaRef.current?.focus();
  };

  const handleCopy = (message: ChatMessageDto) => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(message.content).catch(() => undefined);
    }
    setCopiedMessageId(message.id);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedMessageId(null);
      copyTimerRef.current = null;
    }, 1600);
  };

  const handleDeleteMessage = (messageId: number) => {
    if (replyTarget?.id === messageId) setReplyTarget(null);
    void chat.deleteMessage(messageId);
  };

  const handleJumpToMessage = (messageId: number) => {
    const element = document.querySelector(
      `[data-message-id="${messageId}"]`,
    );
    if (element instanceof HTMLElement) {
      element.scrollIntoView?.({ block: "center" });
    }
    setHighlightMessageId(messageId);
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightMessageId(null);
      highlightTimerRef.current = null;
    }, 1600);
  };

  useEffect(() => {
    if (!replyTarget) return;
    if (!messages.some((message) => message.id === replyTarget.id)) {
      setReplyTarget(null);
    }
  }, [messages, replyTarget]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const connectionLabel =
    chat.connection === "online"
      ? "Live"
      : chat.connection === "connecting"
        ? "Connecting…"
        : "Reconnecting…";
  const browserRun =
    activeRun ?? (browserTask.visible ? latestRun : null);
  const browserHostSuffix = browserTask.host ? ` · ${browserTask.host}` : "";
  const browserTaskSubtitle = browserTask.unavailable
    ? t("浏览器不可用")
    : browserTask.takeover
      ? `${t("人工接管中")}${browserHostSuffix}`
      : browserTask.active
        ? `${t("正在工作")}${browserHostSuffix}`
        : browserTask.actionTitle || t("浏览器");
  const browserPanelSubtitle = browserTask.unavailable
    ? t("浏览器不可用")
    : browserTask.takeover
      ? `${t("人工接管中")}${browserHostSuffix}`
      : browserTask.active
        ? `${t("正在工作")}${browserHostSuffix}`
        : `${t("已就绪")}${browserHostSuffix}`;
  const showBrowserPanel = showDockedBrowser || browserModalOpen;

  return (
    <div className="relative flex min-h-full bg-bg-primary">
      <div className="relative flex min-w-0 flex-1 flex-col">
        <div className="mx-auto flex w-full max-w-[816px] flex-1 flex-col px-6 pb-4 pt-20 sm:pt-24">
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

          {messages.length === 0 && !chat.loading ? (
            <>
              <section className="animate-fade-up mt-6">
                <p className="text-[12px] font-medium uppercase tracking-[0.16em] text-text-tertiary">
                  {t(isSideChat ? "Side Chat" : "Main Chat")}
                </p>
                <h1 className="mt-2 text-[30px] font-semibold leading-[1.15] tracking-[-0.035em] text-text-primary sm:text-[38px]">
                  {t(greetingForNow())}，{displayOwner}
                </h1>
                <p className="mt-4 max-w-2xl text-[14.5px] leading-7 text-text-secondary">
                  {t(
                    isSideChat
                      ? "This Side Chat keeps one topic focused while sharing your global Memory with Main Chat and every other Thread."
                      : "This is your continuous thread with Muse. Delegate research, files, browser work and follow-ups — your Memory follows you across every conversation.",
                  )}
                </p>
              </section>

              <section
                aria-label={t("Example requests")}
                className="mt-8 grid gap-3 sm:grid-cols-3"
              >
                {SUGGESTIONS.map((suggestion, index) => {
                  const Icon = suggestion.icon;
                  return (
                    <button
                      key={suggestion.title}
                      type="button"
                      onClick={() => handleSuggestion(t(suggestion.prompt))}
                      style={{ animationDelay: `${90 + index * 70}ms` }}
                      className="animate-fade-up group rounded-2xl border border-transparent bg-fill-secondary p-4 text-left transition hover:-translate-y-0.5 hover:bg-fill-secondary-elevated-hover"
                    >
                      <span className="inline-flex size-8 items-center justify-center rounded-xl bg-fill-secondary-elevated text-text-secondary transition group-hover:bg-text-primary group-hover:text-fill-primary">
                        <Icon className="size-4" />
                      </span>
                      <span className="mt-3 block text-[13px] font-semibold text-text-primary">
                        {t(suggestion.title)}
                      </span>
                      <span className="mt-1 block text-[11.5px] leading-5 text-text-secondary">
                        {t(suggestion.prompt)}
                      </span>
                    </button>
                  );
                })}
              </section>
            </>
          ) : null}

          {chat.loading && messages.length === 0 ? (
            <div className="mt-10 flex items-center gap-2 text-sm text-text-tertiary">
              <span className="size-4 animate-spin rounded-full border-2 border-fill-divider border-t-text-primary" />
              {t(
                isSideChat
                  ? "Restoring your Side Chat…"
                  : "Restoring your Main Chat…",
              )}
            </div>
          ) : null}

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

          {messages.length > 0 ? (
            <div
              data-testid="chat-messages"
              className="mt-7 flex flex-col gap-5 pb-4"
            >
              {messages.map((message, index) => {
                const prev = messages[index - 1];
                const next = messages[index + 1];
                const samePrev = prev?.role === message.role;
                const sameNext = next?.role === message.role;
                const groupPosition: BubbleGroupPosition =
                  samePrev && sameNext
                    ? "middle"
                    : samePrev
                      ? "last"
                      : sameNext
                        ? "first"
                        : "single";
                const currentDay = new Date(message.createdAt).toDateString();
                const previousDay = prev
                  ? new Date(prev.createdAt).toDateString()
                  : null;
                const showDate = index === 0 || currentDay !== previousDay;
                return (
                  <Fragment key={message.id}>
                    {showDate ? (
                      <DateSeparator
                        label={formatDateSeparator(
                          message.createdAt,
                          new Date(),
                          locale,
                        )}
                      />
                    ) : null}
                    <MessageBubble
                      message={message}
                      groupPosition={groupPosition}
                      sending={chat.sending}
                      copied={copiedMessageId === message.id}
                      highlighted={highlightMessageId === message.id}
                      showUsage={usageDisplay.enabled}
                      onQuickOption={handleQuickOption}
                      onReply={handleReply}
                      onCopy={handleCopy}
                      onToggleReaction={(messageId, emoji) => {
                        void chat.toggleReaction(messageId, emoji);
                      }}
                      onDeleteMessage={handleDeleteMessage}
                      onJumpToMessage={handleJumpToMessage}
                      artifacts={artifactsForMessages.get(message.id)}
                      onOpenArtifact={(artifact) => setPreviewArtifact(artifact)}
                      onDeleteArtifact={(artifact) => {
                        void chat.deleteArtifact(artifact.id);
                      }}
                    />
                  </Fragment>
                );
              })}
              {isRunning &&
              (lastMessage?.role !== "assistant" ||
                lastMessage.status !== "streaming") ? (
                <div className="flex items-center gap-2 text-xs text-text-tertiary">
                  <span className="size-3.5 animate-spin rounded-full border-2 border-fill-divider border-t-text-primary" />
                  {t("Muse is thinking…")}
                </div>
              ) : null}
              <div ref={bottomRef} className="scroll-mb-36" />
            </div>
          ) : null}

          {browserTask.visible ? (
            <div className="mt-4">
              <BrowserTaskCard
                title={t(browserTask.title)}
                subtitle={browserTaskSubtitle}
                openLabel={t("打开浏览器")}
                thumbnailSrc={
                  browserThumbnail.failed ? undefined : browserThumbnail.src
                }
                thumbnailFailed={browserThumbnail.failed}
                onThumbnailError={browserThumbnail.onError}
                unavailable={browserTask.unavailable}
                availability={browserTask.availability}
                detail={browserTask.detail}
                onOpen={openBrowserEntry}
              />
            </div>
          ) : null}

          {pendingApprovals.length > 0 ? (
            <div
              data-testid="approval-cards"
              className="mt-4 flex flex-col gap-3 pb-2"
            >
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
                onClick={() => {
                  bottomRef.current?.scrollIntoView?.({ behavior: "smooth", block: "end" });
                  setShowScrollDown(false);
                }}
                className="absolute -top-2 left-1/2 inline-flex -translate-x-1/2 items-center gap-1 rounded-full bg-fill-blur-thick px-3.5 py-1.5 text-caption-1 font-medium text-accent shadow-elevation-1 backdrop-blur-[36px]"
              >
                {t("View more")}
                <ChevronDown className="size-3.5" />
              </button>
            ) : null}
            <ChatComposer
              value={draft}
              onChange={handleDraftChange}
              onSubmit={() => void handleSubmit()}
              menuOverlay={
                slashMenuOpen ? (
                  <SlashCommandMenu
                    open
                    items={slashMenuEntries}
                    activeIndex={slashActive}
                    onSelect={handleSlashSelect}
                    onHover={setSlashActiveIndex}
                    ariaLabel={t("Slash commands")}
                  />
                ) : null
              }
              slashMenu={{
                open: slashMenuOpen,
                itemCount: slashMatches.length,
                activeIndex: slashActive,
                onActiveIndexChange: setSlashActiveIndex,
                onSelect: handleSlashSelect,
                onDismiss: () => setSlashDismissed(true),
              }}
              placeholder={
                isRunning
                  ? t("Send a message to steer the running Run…")
                  : t("Message")
              }
              disabled={chat.sending || chat.commandBusy}
              sending={chat.sending || chat.commandBusy}
              uploading={uploading}
              inputId={`thread-composer-${threadId}`}
              inputTestId="chat-composer"
              formTestId="chat-composer-form"
              inputRef={textareaRef}
              attachLabel={t("Attach files")}
              attachTestId="attach-files"
              onAttach={() => fileInputRef.current?.click()}
              sendLabel={t("Send message")}
              sendTestId="send-message"
              running={isRunning}
              onStop={
                activeRun
                  ? () => void chat.stopRun(activeRun.id, "cancel")
                  : undefined
              }
              stopLabel={t("Stop Run")}
              quote={
                replyTarget
                  ? {
                      label: `${replyTarget.role === "owner" ? displayOwner : "Muse"}: ${replyTarget.content.replace(/\s+/g, " ").trim().slice(0, 140)}`,
                      dismissLabel: t("Cancel reply"),
                      onDismiss: () => setReplyTarget(null),
                    }
                  : null
              }
              dragging={dragActive}
              onDragEnter={(event) => {
                event.preventDefault();
                setDragActive(true);
              }}
              onDragOver={(event) => {
                event.preventDefault();
                if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
                setDragActive(true);
              }}
              onDragLeave={(event) => {
                if (
                  event.currentTarget.contains(
                    event.relatedTarget as Node | null,
                  )
                ) {
                  return;
                }
                setDragActive(false);
              }}
              onDrop={(event) => {
                event.preventDefault();
                setDragActive(false);
                const files = Array.from(event.dataTransfer?.files ?? []);
                void uploadFiles(files);
              }}
              onFocus={() => {
                setComposerFocused(true);
                window.dispatchEvent(
                  new CustomEvent("muse-composer-focus", {
                    detail: { focused: true },
                  }),
                );
              }}
              onBlur={() => {
                setComposerFocused(false);
                window.dispatchEvent(
                  new CustomEvent("muse-composer-focus", {
                    detail: { focused: false },
                  }),
                );
              }}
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
                      void uploadFiles(files);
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
                            onClick={() =>
                              setPendingAttachments((current) =>
                                current.filter((item) => item.id !== attachment.id),
                              )
                            }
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
                          <span className="size-3 animate-spin rounded-full border-2 border-fill-divider border-t-text-primary" />
                          {t("Uploading…")}
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                </>
              }
              footer={
                attachmentError || chat.error || commandNotice ? (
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
                    {chat.error ? (
                      <AlertBanner
                        tone="error"
                        testId="chat-error"
                        className="mx-2 mb-1 mt-2"
                      >
                        {translateError(chat.error)}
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

          </div>
        </div>
      </div>

      {showBrowserPanel ? (
        <LiveBrowserPanel
          browser={browser}
          modal={browserModalOpen}
          actionPending={chat.browserActionPending}
          error={chat.error}
          onToggleModal={() =>
            setBrowserModalOpen((open) => !open)
          }
          onClose={() => {
            if (browserModalOpen) setBrowserModalOpen(false);
            else setBrowserPanelOpen(false);
          }}
          onTakeover={chat.takeoverBrowser}
          onRelease={chat.releaseBrowser}
          onRetry={() => void chat.refreshBrowser()}
          runTitle={browserRun?.title ?? null}
          subtitle={browserPanelSubtitle}
          host={browserTask.host || undefined}
          onStop={
            activeRun
              ? () => void chat.stopRun(activeRun.id, "cancel")
              : undefined
          }
          stopLabel={t("停止任务")}
          stopDisabled={chat.actionPending !== null}
        />
      ) : null}
      {previewArtifact ? (
        <ArtifactPreviewModal
          artifact={previewArtifact}
          onClose={() => setPreviewArtifact(null)}
        />
      ) : null}
      {taskDetailRunId ? (
        <TaskDetailModal
          runId={taskDetailRunId}
          onClose={() => setTaskDetailRunId(null)}
        />
      ) : null}
    </div>
  );
}
