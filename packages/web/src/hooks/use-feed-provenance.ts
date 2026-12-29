import { useCallback, useEffect, useRef, useState } from "react";
import type { FeedPostDto, FeedPostProvenanceDto } from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";

export interface FeedWhyState {
  post: FeedPostDto;
  provenance: FeedPostProvenanceDto | null;
  loading: boolean;
  error: string | null;
}

export function useFeedProvenance() {
  const [why, setWhy] = useState<FeedWhyState | null>(null);
  const mountedRef = useRef(true);
  const whySeqRef = useRef(0);
  const whyPostIdRef = useRef<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      whySeqRef.current += 1;
    };
  }, []);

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

  const invalidateWhyForPost = useCallback((postId: string) => {
    if (whyPostIdRef.current !== postId) return;
    whySeqRef.current += 1;
    whyPostIdRef.current = null;
    setWhy(null);
  }, []);

  return {
    why,
    openWhy,
    closeWhy,
    invalidateWhyForPost,
  };
}
