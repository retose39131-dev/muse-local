import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  ChatMessageDto,
  FeedPostDto,
  FeedPostProvenanceDto,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { tr } from "../lib/i18n";
import { useDockedDiscussion } from "./use-docked-discussion";
import { useRealtimeEvents } from "./use-realtime-events";

const DEFAULT_PROMPT_KEY =
  "Make me a feed about my interests. Keep the tone clear and direct. Ensure that it is quick to skim. Try to avoid clickbait.";

export interface FeedWhyState {
  post: FeedPostDto;
  provenance: FeedPostProvenanceDto | null;
  loading: boolean;
  error: string | null;
}

export interface FeedDiscussState {
  post: FeedPostDto;
  threadId: string | null;
  messages: ChatMessageDto[];
  loading: boolean;
  sending: boolean;
  error: string | null;
}

export function useFeed() {
  const [prompt, setPrompt] = useState(() => tr(DEFAULT_PROMPT_KEY));
  const [promptDraft, setPromptDraft] = useState(() => tr(DEFAULT_PROMPT_KEY));
  const [editingPrompt, setEditingPrompt] = useState(false);
  const [savingPrompt, setSavingPrompt] = useState(false);
  const [posts, setPosts] = useState<FeedPostDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [why, setWhy] = useState<FeedWhyState | null>(null);
  const [discussPost, setDiscussPost] = useState<FeedPostDto | null>(null);
  const {
    target: discussTarget,
    threadId: discussThreadId,
    messages: discussMessages,
    loading: discussLoading,
    sending: discussSending,
    error: discussError,
    quoteDismissed: discussQuoteDismissed,
    draft: discussDraft,
    setDraft: setDiscussDraft,
    open: openDiscussion,
    close: closeDiscussion,
    dismissQuote: dismissDiscussQuote,
    send: sendDiscussion,
    submitDraft: submitDiscussDraft,
  } = useDockedDiscussion({
    onThreadLinked: async (target, threadId) => {
      const updated = await api.updateFeedPost(target.key, { threadId });
      setPosts((current) =>
        current.map((item) =>
          item.id === updated.post.id ? updated.post : item,
        ),
      );
      setDiscussPost((current) =>
        current && current.id === updated.post.id ? updated.post : current,
      );
    },
  });

  const loadPosts = useCallback(async () => {
    try {
      const result = await api.feedPosts();
      setPosts(result.posts);
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }, []);

  const load = useCallback(async () => {
    try {
      const [postsResult, settingsResult] = await Promise.all([
        api.feedPosts(),
        api.feedSettings(),
      ]);
      setPosts(postsResult.posts);
      setPrompt(settingsResult.settings.guidance);
      setPromptDraft(settingsResult.settings.guidance);
      setError(null);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useRealtimeEvents(
    ["feed.created", "feed.updated", "feed.deleted"],
    (event) => {
      if (event.type === "feed.deleted") {
        const deletedPostId =
          typeof event.postId === "string" ? event.postId : null;
        if (deletedPostId && discussPost?.id === deletedPostId) {
          setDiscussPost(null);
          closeDiscussion();
        }
        if (deletedPostId && why?.post.id === deletedPostId) {
          setWhy(null);
        }
      }
      void loadPosts();
    },
  );

  const savePrompt = useCallback(async () => {
    const next = promptDraft.trim() || tr(DEFAULT_PROMPT_KEY);
    setSavingPrompt(true);
    try {
      const result = await api.updateFeedSettings({ guidance: next });
      setPrompt(result.settings.guidance);
      setPromptDraft(result.settings.guidance);
      setEditingPrompt(false);
      setError(null);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSavingPrompt(false);
    }
  }, [promptDraft]);

  const cancelPromptEdit = useCallback(() => {
    setPromptDraft(prompt);
    setEditingPrompt(false);
  }, [prompt]);

  const toggleLike = useCallback(async (post: FeedPostDto) => {
    try {
      const result = await api.likeFeedPost(post.id, !post.liked);
      setPosts((current) =>
        current.map((item) => (item.id === post.id ? result.post : item)),
      );
      setDiscussPost((current) =>
        current && current.id === post.id ? result.post : current,
      );
      setError(null);
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }, []);

  const deletePost = useCallback(
    async (post: FeedPostDto) => {
      try {
        await api.deleteFeedPost(post.id);
        setPosts((current) => current.filter((item) => item.id !== post.id));
        if (discussPost?.id === post.id) {
          setDiscussPost(null);
          closeDiscussion();
        }
        setWhy((current) => (current?.post.id === post.id ? null : current));
        setError(null);
      } catch (caught) {
        setError(errorMessage(caught));
      }
    },
    [closeDiscussion, discussPost?.id],
  );

  const openWhy = useCallback(async (post: FeedPostDto) => {
    setWhy({ post, provenance: null, loading: true, error: null });
    try {
      const result = await api.feedProvenance(post.id);
      setWhy((current) =>
        current && current.post.id === post.id
          ? {
              post,
              provenance: result.provenance,
              loading: false,
              error: null,
            }
          : current,
      );
    } catch (caught) {
      setWhy((current) =>
        current && current.post.id === post.id
          ? {
              post,
              provenance: null,
              loading: false,
              error: errorMessage(caught),
            }
          : current,
      );
    }
  }, []);

  const closeWhy = useCallback(() => setWhy(null), []);

  const openDiscuss = useCallback(
    async (post: FeedPostDto) => {
      setDiscussPost(post);
      await openDiscussion({
        key: post.id,
        title: post.title,
        summary: post.summary ?? post.content ?? "",
        threadId: post.threadId,
      });
    },
    [openDiscussion],
  );

  const closeDiscuss = useCallback(() => {
    setDiscussPost(null);
    closeDiscussion();
  }, [closeDiscussion]);

  const discuss = useMemo<FeedDiscussState | null>(() => {
    if (!discussTarget || !discussPost) return null;
    return {
      post: discussPost,
      threadId: discussThreadId,
      messages: discussMessages,
      loading: discussLoading,
      sending: discussSending,
      error: discussError,
    };
  }, [
    discussTarget,
    discussPost,
    discussThreadId,
    discussMessages,
    discussLoading,
    discussSending,
    discussError,
  ]);

  return {
    prompt,
    promptDraft,
    setPromptDraft,
    editingPrompt,
    setEditingPrompt,
    cancelPromptEdit,
    savePrompt,
    savingPrompt,
    posts,
    loading,
    error,
    load,
    toggleLike,
    deletePost,
    why,
    openWhy,
    closeWhy,
    discuss,
    openDiscuss,
    closeDiscuss,
    sendDiscuss: sendDiscussion,
    discussQuoteDismissed,
    dismissDiscussQuote,
    discussDraft,
    setDiscussDraft,
    submitDiscussDraft,
  };
}
