import { useCallback, useEffect, useRef, useState } from "react";
import type {
  ChatMessageDto,
  FeedPostDto,
  FeedPostProvenanceDto,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { tr } from "../lib/i18n";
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
  const [discuss, setDiscuss] = useState<FeedDiscussState | null>(null);
  const discussThreadRef = useRef<string | null>(null);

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

  const reloadDiscussThread = useCallback(async (threadId: string) => {
    try {
      const state = await api.threadState(threadId);
      if (discussThreadRef.current !== threadId) return;
      setDiscuss((current) =>
        current
          ? { ...current, messages: state.messages, loading: false, error: null }
          : current,
      );
    } catch (caught) {
      if (discussThreadRef.current !== threadId) return;
      setDiscuss((current) =>
        current ? { ...current, loading: false, error: errorMessage(caught) } : current,
      );
    }
  }, []);

  useRealtimeEvents(
    [
      "feed.created",
      "feed.updated",
      "feed.deleted",
      "thread.message.created",
      "thread.message.delta",
      "thread.message.updated",
    ],
    (event) => {
      if (event.type.startsWith("feed.")) {
        if (
          event.type === "feed.deleted" &&
          discuss &&
          event.postId === discuss.post.id
        ) {
          discussThreadRef.current = null;
          setDiscuss(null);
        }
        if (event.type === "feed.deleted" && why?.post.id === event.postId) {
          setWhy(null);
        }
        void loadPosts();
        return;
      }
      const threadId =
        typeof event.threadId === "string" ? event.threadId : null;
      if (!threadId || discussThreadRef.current !== threadId) return;
      if (event.type === "thread.message.delta") {
        const messageId = typeof event.messageId === "number" ? event.messageId : null;
        const delta = typeof event.delta === "string" ? event.delta : "";
        if (messageId === null || !delta) return;
        setDiscuss((current) =>
          current
            ? {
                ...current,
                messages: current.messages.map((message) =>
                  message.id === messageId
                    ? { ...message, content: message.content + delta }
                    : message,
                ),
              }
            : current,
        );
        return;
      }
      void reloadDiscussThread(threadId);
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
      setError(null);
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }, []);

  const deletePost = useCallback(async (post: FeedPostDto) => {
    try {
      await api.deleteFeedPost(post.id);
      setPosts((current) => current.filter((item) => item.id !== post.id));
      if (discussThreadRef.current !== null && discuss?.post.id === post.id) {
        discussThreadRef.current = null;
        setDiscuss(null);
      }
      setWhy((current) => (current?.post.id === post.id ? null : current));
      setError(null);
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }, [discuss]);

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

  const openDiscuss = useCallback(async (post: FeedPostDto) => {
    discussThreadRef.current = post.threadId;
    setDiscuss({
      post,
      threadId: post.threadId,
      messages: [],
      loading: true,
      sending: false,
      error: null,
    });
    try {
      let threadId = post.threadId;
      let messages: ChatMessageDto[] = [];
      if (threadId) {
        try {
          const state = await api.threadState(threadId);
          messages = state.messages;
        } catch {
          threadId = null;
          messages = [];
        }
      }
      if (!threadId) {
        const title = tr("Discuss: {title}", { title: post.title }).slice(0, 120);
        const created = await api.createThread(title);
        threadId = created.thread.id;
        const updated = await api.updateFeedPost(post.id, { threadId });
        setPosts((current) =>
          current.map((item) =>
            item.id === updated.post.id ? updated.post : item,
          ),
        );
      }
      discussThreadRef.current = threadId;
      setDiscuss((current) =>
        current && current.post.id === post.id
          ? {
              ...current,
              post: current.post.threadId === threadId
                ? current.post
                : { ...current.post, threadId },
              threadId,
              messages,
              loading: false,
              error: null,
            }
          : current,
      );
    } catch (caught) {
      setDiscuss((current) =>
        current && current.post.id === post.id
          ? { ...current, loading: false, error: errorMessage(caught) }
          : current,
      );
    }
  }, []);

  const closeDiscuss = useCallback(() => {
    discussThreadRef.current = null;
    setDiscuss(null);
  }, []);

  const sendDiscuss = useCallback(async (content: string) => {
    const text = content.trim();
    if (!text) return;
    const currentThread = discussThreadRef.current;
    setDiscuss((current) =>
      current ? { ...current, sending: true, error: null } : current,
    );
    if (!currentThread) {
      setDiscuss((current) =>
        current ? { ...current, sending: false, error: tr("Discussion is not ready yet") } : current,
      );
      return;
    }
    try {
      const sent = await api.sendThreadMessage(currentThread, text);
      setDiscuss((current) =>
        current
          ? {
              ...current,
              sending: false,
              messages: current.messages.some(
                (message) => message.id === sent.message.id,
              )
                ? current.messages
                : [...current.messages, sent.message],
              error: null,
            }
          : current,
      );
    } catch (caught) {
      setDiscuss((current) =>
        current
          ? { ...current, sending: false, error: errorMessage(caught) }
          : current,
      );
    }
  }, []);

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
    sendDiscuss,
  };
}
