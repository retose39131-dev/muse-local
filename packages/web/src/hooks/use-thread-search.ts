import { useEffect, useState } from "react";
import type { ThreadDto } from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";

export interface ThreadSearchResult {
  results: ThreadDto[];
  searching: boolean;
  error: string | null;
}

/**
 * Debounced server-side Thread search. The Control Plane matches both thread
 * titles and message contents through `GET /api/threads?q=...`.
 */
export function useThreadSearch(query: string, delayMs = 250): ThreadSearchResult {
  const trimmed = query.trim();
  const [results, setResults] = useState<ThreadDto[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!trimmed) {
      setResults([]);
      setSearching(false);
      setError(null);
      return;
    }
    let cancelled = false;
    setSearching(true);
    setError(null);
    const timer = window.setTimeout(() => {
      api
        .threads({ q: trimmed, archived: "all" })
        .then((response) => {
          if (cancelled) return;
          setResults(response.threads);
        })
        .catch((caught) => {
          if (cancelled) return;
          setResults([]);
          setError(errorMessage(caught, "Unable to search Side Chats"));
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, delayMs);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [trimmed, delayMs]);

  return { results, searching, error };
}
