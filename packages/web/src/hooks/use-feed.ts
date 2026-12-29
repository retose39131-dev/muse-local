import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const promptSeqRef = useRef(0);
  const whySeqRef = useRef(0);
  const whyPostIdRef = useRef<string | null>(null);
  const discussPostRef = useRef<FeedPostDto | null>(null);
  const savingPromptRef = useRef(false);
  const mutatingPostsRef = useRef(new Set<string>());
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
      if (!mountedRef.current) return;
      loadSeqRef.current += 1;
      setLoading(false);
      setPosts((current) =>
        current.map((item) =>
          item.id === updated.post.id ? updated.post : item,
        ),
      );
      if (discussPostRef.current?.id === updated.post.id) {
        discussPostRef.current = updated.post;
      }
      setDiscussPost((current) =>
        current && current.id === updated.post.id ? updated.post : current,
      );
    },
  });

  const loadPosts = useCallback(async () => {
    const requestId = ++loadSeqRef.current;
    try {
      const result = await api.feedPosts();
      if (!mountedRef.current || requestId !== loadSeqRef.current) return;
      setPosts(result.posts);
    } catch (caught) {
      if (!mountedRef.current || requestId !== loadSeqRef.current) return;
      setError(errorMessage(caught));
    } finally {
      if (mountedRef.current && requestId === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  const load = useCallback(async () => {
    const requestId = ++loadSeqRef.current;
    const promptRequestId = ++promptSeqRef.current;
    try {
      const [postsResult, settingsResult] = await Promise.all([
        api.feedPosts(),
        api.feedSettings(),
      ]);
      if (!mountedRef.current) return;
      if (requestId === loadSeqRef.current) {
        setPosts(postsResult.posts);
        setError(null);
      }
      if (promptRequestId === promptSeqRef.current) {
        setPrompt(settingsResult.settings.guidance);
        setPromptDraft(settingsResult.settings.guidance);
      }
    } catch (caught) {
      if (!mountedRef.current || requestId !== loadSeqRef.current) return;
      setError(errorMessage(caught));
    } finally {
      if (mountedRef.current && requestId === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void load();
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
      promptSeqRef.current += 1;
      whySeqRef.current += 1;
    };
  }, [load]);

  useRealtimeEvents(
    ["feed.created", "feed.updated", "feed.deleted"],
    (event) => {
      if (!mountedRef.current) return;
      if (event.type === "feed.deleted") {
        const deletedPostId =
          typeof event.postId === "string" ? event.postId : null;
        if (deletedPostId && discussPostRef.current?.id === deletedPostId) {
          discussPostRef.current = null;
          setDiscussPost(null);
          closeDiscussion();
        }
        if (deletedPostId && whyPostIdRef.current === deletedPostId) {
          whySeqRef.current += 1;
          whyPostIdRef.current = null;
          setWhy(null);
        }
      }
      void loadPosts();
    },
  );

  const savePrompt = useCallback(async () => {
    if (savingPromptRef.current) return;
    savingPromptRef.current = true;
    const next = promptDraft.trim() || tr(DEFAULT_PROMPT_KEY);
    setSavingPrompt(true);
    try {
      const result = await api.updateFeedSettings({ guidance: next });
      if (!mountedRef.current) return;
      promptSeqRef.current += 1;
      setPrompt(result.settings.guidance);
      setPromptDraft(result.settings.guidance);
      setEditingPrompt(false);
      setError(null);
    } catch (caught) {
      if (!mountedRef.current) return;
      setError(errorMessage(caught));
    } finally {
      savingPromptRef.current = false;
      if (mountedRef.current) setSavingPrompt(false);
    }
  }, [promptDraft]);

  const cancelPromptEdit = useCallback(() => {
    setPromptDraft(prompt);
    setEditingPrompt(false);
  }, [prompt]);

  const toggleLike = useCallback(async (post: FeedPostDto) => {
    if (mutatingPostsRef.current.has(post.id)) return;
    mutatingPostsRef.current.add(post.id);
    try {
      const result = await api.likeFeedPost(post.id, !post.liked);
      if (!mountedRef.current) return;
      loadSeqRef.current += 1;
      setLoading(false);
      setPosts((current) =>
        current.map((item) => (item.id === post.id ? result.post : item)),
      );
      if (discussPostRef.current?.id === post.id) {
        discussPostRef.current = result.post;
      }
      setDiscussPost((current) =>
        current && current.id === post.id ? result.post : current,
      );
      setError(null);
    } catch (caught) {
      if (!mountedRef.current) return;
      setError(errorMessage(caught));
    } finally {
      mutatingPostsRef.current.delete(post.id);
    }
  }, []);

  const deletePost = useCallback(
    async (post: FeedPostDto) => {
      if (mutatingPostsRef.current.has(post.id)) return;
      mutatingPostsRef.current.add(post.id);
      try {
        await api.deleteFeedPost(post.id);
        if (!mountedRef.current) return;
        loadSeqRef.current += 1;
        setLoading(false);
        setPosts((current) => current.filter((item) => item.id !== post.id));
        if (discussPostRef.current?.id === post.id) {
          discussPostRef.current = null;
          setDiscussPost(null);
          closeDiscussion();
        }
        if (whyPostIdRef.current === post.id) {
          whySeqRef.current += 1;
          whyPostIdRef.current = null;
          setWhy(null);
        }
        setError(null);
      } catch (caught) {
        if (!mountedRef.current) return;
        setError(errorMessage(caught));
      } finally {
        mutatingPostsRef.current.delete(post.id);
      }
    },
    [closeDiscussion],
  );

  const openWhy = useCallback(async (post: FeedPostDto) => {
    const requestId = ++whySeqRef.current;
    whyPostIdRef.current = post.id;
    setWhy({ post, provenance: null, loading: true, error: null });
    try {
      const result = await api.feedProvenance(post.id);
      if (!mountedRef.current || requestId !== whySeqRef.current) return;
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
      if (!mountedRef.current || requestId !== whySeqRef.current) return;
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

  const closeWhy = useCallback(() => {
    whySeqRef.current += 1;
    whyPostIdRef.current = null;
    setWhy(null);
  }, []);

  const openDiscuss = useCallback(
    async (post: FeedPostDto) => {
      discussPostRef.current = post;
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
    discussPostRef.current = null;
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
