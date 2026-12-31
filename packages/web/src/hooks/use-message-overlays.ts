import { useCallback, useEffect, useRef, useState } from "react";
import type { ArtifactDto, ChatMessageDto } from "@muse/shared";
import { api } from "../lib/api";
import { copyTextToClipboard } from "../lib/clipboard";
import { downloadTextFile } from "../lib/download";
import { errorMessage } from "../lib/errors";
import { useI18n } from "../lib/i18n";
import {
  buildShareableMessageHtml,
  buildShareableMessageMarkdown,
  messageShareFilename,
} from "../lib/message-share";
import {
  extractSourcesFromContent,
  extractSourcesFromRunDetail,
  mergeMessageSources,
  type MessageSourceItem,
} from "../lib/message-sources";
import { formatDateSeparator } from "../lib/time";

export interface UseMessageOverlaysOptions {
  threadId: string;
}

export function useMessageOverlays({ threadId }: UseMessageOverlaysOptions) {
  const { locale } = useI18n();
  const [previewArtifact, setPreviewArtifact] = useState<ArtifactDto | null>(null);
  const [taskDetailRunId, setTaskDetailRunId] = useState<string | null>(null);
  const [sourcesTarget, setSourcesTarget] = useState<ChatMessageDto | null>(null);
  const [sources, setSources] = useState<MessageSourceItem[]>([]);
  const [sourcesLoading, setSourcesLoading] = useState(false);
  const [sourcesError, setSourcesError] = useState<string | null>(null);

  const [shareTarget, setShareTarget] = useState<ChatMessageDto | null>(null);
  const [shareSources, setShareSources] = useState<MessageSourceItem[]>([]);
  const [shareLoading, setShareLoading] = useState(false);
  const [shareCopied, setShareCopied] = useState<"markdown" | "link" | null>(null);

  const sourcesSeqRef = useRef(0);
  const shareSeqRef = useRef(0);
  const shareTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const clearShareTimer = useCallback(() => {
    if (shareTimerRef.current !== null) {
      window.clearTimeout(shareTimerRef.current);
      shareTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      sourcesSeqRef.current += 1;
      shareSeqRef.current += 1;
      clearShareTimer();
    };
  }, [clearShareTimer]);

  useEffect(() => {
    sourcesSeqRef.current += 1;
    shareSeqRef.current += 1;
    clearShareTimer();
    setPreviewArtifact(null);
    setTaskDetailRunId(null);
    setSourcesTarget(null);
    setSources([]);
    setSourcesLoading(false);
    setSourcesError(null);
    setShareTarget(null);
    setShareSources([]);
    setShareLoading(false);
    setShareCopied(null);
  }, [threadId, clearShareTimer]);

  const loadRunSources = useCallback(
    (
      message: ChatMessageDto,
      seqRef: { current: number },
      callbacks: {
        onResolved: (merged: MessageSourceItem[]) => void;
        onError?: (caught: unknown) => void;
        onSettled: () => void;
      },
    ): boolean => {
      const seq = ++seqRef.current;
      const inlineSources = extractSourcesFromContent(message.content);
      callbacks.onResolved(inlineSources);
      if (!message.runId) {
        callbacks.onSettled();
        return false;
      }
      void api
        .runDetail(message.runId)
        .then((detail) => {
          if (!mountedRef.current || seqRef.current !== seq) return;
          callbacks.onResolved(
            mergeMessageSources(
              extractSourcesFromRunDetail(detail),
              inlineSources,
            ),
          );
        })
        .catch((caught) => {
          if (!mountedRef.current || seqRef.current !== seq) return;
          callbacks.onError?.(caught);
        })
        .finally(() => {
          if (!mountedRef.current || seqRef.current !== seq) return;
          callbacks.onSettled();
        });
      return true;
    },
    [],
  );

  const openSources = useCallback(
    (message: ChatMessageDto) => {
      setSourcesTarget(message);
      setSourcesError(null);
      const fetching = loadRunSources(message, sourcesSeqRef, {
        onResolved: setSources,
        onError: (caught) => {
          setSourcesError(
            errorMessage(caught, "Unable to load sources for this Run"),
          );
        },
        onSettled: () => setSourcesLoading(false),
      });
      setSourcesLoading(fetching);
    },
    [loadRunSources],
  );

  const closeSources = useCallback(() => {
    sourcesSeqRef.current += 1;
    setSourcesTarget(null);
    setSourcesLoading(false);
    setSourcesError(null);
  }, []);

  const openSourcesTaskDetail = useCallback(() => {
    const runId = sourcesTarget?.runId;
    if (!runId) return;
    closeSources();
    setTaskDetailRunId(runId);
  }, [closeSources, sourcesTarget]);

  const openShare = useCallback(
    (message: ChatMessageDto) => {
      clearShareTimer();
      setShareTarget(message);
      setShareCopied(null);
      const fetching = loadRunSources(message, shareSeqRef, {
        onResolved: setShareSources,
        onSettled: () => setShareLoading(false),
      });
      setShareLoading(fetching);
    },
    [clearShareTimer, loadRunSources],
  );

  const closeShare = useCallback(() => {
    shareSeqRef.current += 1;
    clearShareTimer();
    setShareTarget(null);
    setShareLoading(false);
    setShareCopied(null);
  }, [clearShareTimer]);

  const markShareCopied = useCallback(
    (kind: "markdown" | "link") => {
      setShareCopied(kind);
      clearShareTimer();
      shareTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) setShareCopied(null);
        shareTimerRef.current = null;
      }, 1800);
    },
    [clearShareTimer],
  );

  const copyShareMarkdown = useCallback(() => {
    if (!shareTarget) return;
    const seq = shareSeqRef.current;
    const markdown = buildShareableMessageMarkdown({
      content: shareTarget.content,
      createdAtLabel: formatDateSeparator(shareTarget.createdAt, new Date(), locale),
      sources: shareSources,
    });
    void copyTextToClipboard(markdown)
      .then(() => {
        if (mountedRef.current && shareSeqRef.current === seq) {
          markShareCopied("markdown");
        }
      })
      .catch(() => undefined);
  }, [locale, markShareCopied, shareSources, shareTarget]);

  const copyShareLink = useCallback(() => {
    if (!shareTarget) return;
    const seq = shareSeqRef.current;
    const url =
      typeof window !== "undefined"
        ? `${window.location.origin}/?thread=${encodeURIComponent(threadId)}`
        : `/?thread=${encodeURIComponent(threadId)}`;
    void copyTextToClipboard(url)
      .then(() => {
        if (mountedRef.current && shareSeqRef.current === seq) {
          markShareCopied("link");
        }
      })
      .catch(() => undefined);
  }, [markShareCopied, shareTarget, threadId]);

  const downloadShareHtml = useCallback(() => {
    if (!shareTarget) return;
    const createdAtLabel = formatDateSeparator(
      shareTarget.createdAt,
      new Date(),
      locale,
    );
    const title = shareTarget.content.replace(/\s+/g, " ").trim().slice(0, 60) || "Muse";
    const html = buildShareableMessageHtml({
      title,
      content: shareTarget.content,
      createdAtLabel,
      sources: shareSources,
      locale,
    });
    downloadTextFile(
      messageShareFilename(shareTarget.id),
      html,
      "text/html;charset=utf-8",
    );
  }, [locale, shareSources, shareTarget]);

  const closeArtifact = useCallback(() => setPreviewArtifact(null), []);
  const closeTaskDetail = useCallback(() => setTaskDetailRunId(null), []);

  return {
    previewArtifact,
    openArtifact: setPreviewArtifact,
    closeArtifact,
    taskDetailRunId,
    openTaskDetail: setTaskDetailRunId,
    closeTaskDetail,
    sourcesTarget,
    sources,
    sourcesLoading,
    sourcesError,
    openSources,
    closeSources,
    openSourcesTaskDetail,
    shareTarget,
    shareSources,
    shareLoading,
    shareCopied,
    openShare,
    closeShare,
    copyShareMarkdown,
    copyShareLink,
    downloadShareHtml,
  };
}

export type MessageOverlaysController = ReturnType<typeof useMessageOverlays>;
