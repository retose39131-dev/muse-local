import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChatMessageDto, FeedPostDto } from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { useDockedDiscussion } from "./use-docked-discussion";
import { useFeedGuidance } from "./use-feed-guidance";
import { useFeedProvenance } from "./use-feed-provenance";
import { useRealtimeEvents } from "./use-realtime-events";

export type { FeedWhyState } from "./use-feed-provenance";

export interface FeedDiscussState {
  post: FeedPostDto;
  threadId: string | null;
  messages: ChatMessageDto[];
  loading: boolean;
  sending: boolean;
  error: string | null;
}

export function useFeed() {
  const [posts, setPosts] = useState<FeedPostDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [discussPost, setDiscussPost] = useState<FeedPostDto | null>(null);
  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const discussPostRef = useRef<FeedPostDto | null>(null);
  const mutatingPostsRef = useRef(new Set<string>());
  const { invalidateWhyForPost, ...provenance } = useFeedProvenance();
  const { beginPromptSync, applySyncedPrompt, ...guidance } = useFeedGuidance({
    onError: setError,
  });

  const docked = useDockedDiscussion({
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
    const promptRequestId = beginPromptSync();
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
      applySyncedPrompt(promptRequestId, settingsResult.settings.guidance);
    } catch (caught) {
      if (!mountedRef.current || requestId !== loadSeqRef.current) return;
      setError(errorMessage(caught));
    } finally {
      if (mountedRef.current && requestId === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [applySyncedPrompt, beginPromptSync]);

  useEffect(() => {
    mountedRef.current = true;
    void load();
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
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
          docked.close();
        }
        if (deletedPostId) {
          invalidateWhyForPost(deletedPostId);
        }
      }
      void loadPosts();
    },
  );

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
          docked.close();
        }
        invalidateWhyForPost(post.id);
        setError(null);
      } catch (caught) {
        if (!mountedRef.current) return;
        setError(errorMessage(caught));
      } finally {
        mutatingPostsRef.current.delete(post.id);
      }
    },
    [docked.close, invalidateWhyForPost],
  );

  const openDiscuss = useCallback(
    async (post: FeedPostDto) => {
      discussPostRef.current = post;
      setDiscussPost(post);
      await docked.open({
        key: post.id,
        title: post.title,
        summary: post.summary ?? post.content ?? "",
        threadId: post.threadId,
      });
    },
    [docked.open],
  );

  const closeDiscuss = useCallback(() => {
    discussPostRef.current = null;
    setDiscussPost(null);
    docked.close();
  }, [docked.close]);

  const discuss = useMemo<FeedDiscussState | null>(() => {
    if (!docked.target || !discussPost) return null;
    return {
      post: discussPost,
      threadId: docked.threadId,
      messages: docked.messages,
      loading: docked.loading,
      sending: docked.sending,
      error: docked.error,
    };
  }, [
    docked.target,
    discussPost,
    docked.threadId,
    docked.messages,
    docked.loading,
    docked.sending,
    docked.error,
  ]);

  return {
    ...guidance,
    posts,
    loading,
    error,
    load,
    toggleLike,
    deletePost,
    ...provenance,
    discuss,
    openDiscuss,
    closeDiscuss,
    sendDiscuss: docked.send,
    discussQuoteDismissed: docked.quoteDismissed,
    dismissDiscussQuote: docked.dismissQuote,
    discussDraft: docked.draft,
    setDiscussDraft: docked.setDraft,
    submitDiscussDraft: docked.submitDraft,
  };
}
