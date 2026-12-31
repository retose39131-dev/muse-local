import { useEffect, useMemo, useRef, useState } from "react";
import type { ChatMessageDto } from "@muse/shared";
import { useI18n } from "../lib/i18n";
import {
  matchSlashCommands,
  parseSlashInput,
  slashCommandCategoryKey,
  slashCommandDescriptionKey,
  type SlashCommandName,
} from "../lib/slash-commands";
import type { SlashCommandMenuEntry } from "../components/common/slash-command-menu";
import { useAttachmentUpload } from "./use-attachments";
import { useStopStreamingEvent } from "./use-stop-streaming-event";
import type { ThreadChatController } from "./use-thread-chat";
import type { UsageDisplayPreference } from "./use-usage-display";

export interface MainChatComposerNotice {
  tone: "info" | "error" | "ok";
  text: string;
}

export interface UseMainChatComposerOptions {
  threadId: string;
  chat: ThreadChatController;
  usageDisplay: UsageDisplayPreference;
  prefillDraft?: { id: number; text: string } | null;
  onPrefillDraftConsumed?: () => void;
  onOpenActivity?: () => void;
  onJumpToLatest: () => void;
}

export function useMainChatComposer({
  threadId,
  chat,
  usageDisplay,
  prefillDraft = null,
  onPrefillDraftConsumed,
  onOpenActivity,
  onJumpToLatest,
}: UseMainChatComposerOptions) {
  const { t } = useI18n();
  useStopStreamingEvent(chat.cancelActiveRun);
  const [draft, setDraft] = useState("");
  const [slashActiveIndex, setSlashActiveIndex] = useState(0);
  const [slashDismissed, setSlashDismissed] = useState(false);
  const [commandNotice, setCommandNotice] =
    useState<MainChatComposerNotice | null>(null);
  const [replyTarget, setReplyTarget] = useState<ChatMessageDto | null>(null);
  const [composerFocused, setComposerFocused] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const consumedPrefillRef = useRef<number | null>(null);
  const focusTimerRef = useRef<number | null>(null);
  const focusFrameRef = useRef<number | null>(null);
  const submitInFlightRef = useRef(false);

  const refocusComposerIfIdle = () => {
    if (focusFrameRef.current !== null) {
      window.cancelAnimationFrame(focusFrameRef.current);
    }
    focusFrameRef.current = window.requestAnimationFrame(() => {
      focusFrameRef.current = null;
      const el = textareaRef.current;
      if (!el || el.disabled) return;
      const active = document.activeElement;
      if (
        active &&
        active !== document.body &&
        active !== document.documentElement &&
        active !== el &&
        !el.form?.contains(active)
      ) {
        return;
      }
      el.focus({ preventScroll: true });
    });
  };

  useEffect(() => {
    return () => {
      if (focusTimerRef.current !== null) {
        window.clearTimeout(focusTimerRef.current);
        focusTimerRef.current = null;
      }
      if (focusFrameRef.current !== null) {
        window.cancelAnimationFrame(focusFrameRef.current);
        focusFrameRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!prefillDraft) {
      consumedPrefillRef.current = null;
      return;
    }
    if (consumedPrefillRef.current === prefillDraft.id) return;
    consumedPrefillRef.current = prefillDraft.id;
    setDraft(prefillDraft.text);
    setSlashActiveIndex(0);
    setSlashDismissed(false);
    setCommandNotice(null);
    onPrefillDraftConsumed?.();
    if (focusTimerRef.current !== null) {
      window.clearTimeout(focusTimerRef.current);
    }
    focusTimerRef.current = window.setTimeout(() => {
      focusTimerRef.current = null;
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      const end = el.value.length;
      el.setSelectionRange?.(end, end);
    }, 20);
  }, [onPrefillDraftConsumed, prefillDraft]);
  const {
    pendingAttachments,
    setPendingAttachments,
    uploading,
    attachmentError,
    setAttachmentError,
    uploadFiles,
  } = useAttachmentUpload(threadId);

  const messages = chat.state?.messages ?? [];
  const activeRun = chat.state?.activeRun ?? null;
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
    if (!replyTarget) return;
    if (!messages.some((message) => message.id === replyTarget.id)) {
      setReplyTarget(null);
    }
  }, [messages, replyTarget]);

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
      refocusComposerIfIdle();
      return;
    }
    if (parsed.type === "invalid-usage") {
      setCommandNotice({
        tone: "error",
        text: t("Usage: /usage on or /usage off"),
      });
      refocusComposerIfIdle();
      return;
    }
    if (parsed.type === "invalid-args") {
      setCommandNotice({
        tone: "error",
        text: t("Command {command} does not take arguments", {
          command: parsed.command,
        }),
      });
      refocusComposerIfIdle();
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
      refocusComposerIfIdle();
      return;
    }
    const name: Exclude<SlashCommandName, "usage"> = parsed.name;
    resetComposerAfterCommand();
    setCommandNotice(null);
    if (name === "activity") {
      if (onOpenActivity) onOpenActivity();
      else window.dispatchEvent(new CustomEvent("muse-open-activity"));
      return;
    }
    refocusComposerIfIdle();
    if (name === "stop") {
      if (!activeRun) {
        setCommandNotice({
          tone: "info",
          text: t("No active Run to stop."),
        });
        return;
      }
      await chat.stopRun(activeRun.id, "cancel");
      refocusComposerIfIdle();
      return;
    }
    if (name === "latest") {
      onJumpToLatest();
      return;
    }
    if (name === "status" || name === "compact" || name === "clear") {
      await chat.sendThreadCommand(`/${name}`, usageDisplay.enabled);
      refocusComposerIfIdle();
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
    if (
      !draft.trim() ||
      submitInFlightRef.current ||
      chat.sending ||
      chat.commandBusy ||
      uploading
    ) {
      return;
    }
    const content = draft;
    if (content.trim().startsWith("/")) {
      await executeSlashCommand(content);
      return;
    }
    submitInFlightRef.current = true;
    const attachmentsToSend = pendingAttachments;
    const replyToMessageId = replyTarget?.id ?? null;
    setCommandNotice(null);
    setDraft("");
    setSlashActiveIndex(0);
    setSlashDismissed(false);
    setPendingAttachments([]);
    setAttachmentError(null);
    refocusComposerIfIdle();
    try {
      const ok = await chat.sendMessage(
        content,
        attachmentsToSend.map((attachment) => attachment.id),
        replyToMessageId,
      );
      if (ok) {
        setReplyTarget(null);
      } else {
        setDraft((current) => (current.trim().length === 0 ? content : current));
        setPendingAttachments(attachmentsToSend);
      }
    } finally {
      submitInFlightRef.current = false;
      refocusComposerIfIdle();
    }
  };

  const handleReply = (message: ChatMessageDto) => {
    setReplyTarget(message);
    textareaRef.current?.focus();
  };

  const clearReply = () => setReplyTarget(null);

  const removePendingAttachment = (attachmentId: string) => {
    setPendingAttachments((current) =>
      current.filter((item) => item.id !== attachmentId),
    );
  };

  const handleComposerFocus = () => {
    setComposerFocused(true);
    window.dispatchEvent(
      new CustomEvent("muse-composer-focus", {
        detail: { focused: true },
      }),
    );
  };

  const handleComposerBlur = () => {
    setComposerFocused(false);
    window.dispatchEvent(
      new CustomEvent("muse-composer-focus", {
        detail: { focused: false },
      }),
    );
  };

  return {
    draft,
    handleDraftChange,
    handleSuggestion,
    handleSubmit,
    slashMenu: {
      open: slashMenuOpen,
      itemCount: slashMatches.length,
      activeIndex: slashActive,
      onActiveIndexChange: setSlashActiveIndex,
      onSelect: handleSlashSelect,
      onDismiss: () => setSlashDismissed(true),
    },
    slashMenuEntries,
    commandNotice,
    textareaRef,
    pendingAttachments,
    removePendingAttachment,
    uploadFiles,
    uploading,
    attachmentError,
    replyTarget,
    handleReply,
    clearReply,
    composerFocused,
    handleComposerFocus,
    handleComposerBlur,
  };
}
