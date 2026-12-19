import { useCallback, useEffect, useRef, useState } from "react";
import type { ThreadDto, ThreadUpdateRequest } from "@muse/shared";
import { ApiError, api } from "../lib/api";
import { errorMessage } from "../lib/errors";

function sortThreads(threads: ThreadDto[]): ThreadDto[] {
  return [...threads].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "main" ? -1 : 1;
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (a.updatedAt !== b.updatedAt) return a.updatedAt < b.updatedAt ? 1 : -1;
    if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
    return a.id.localeCompare(b.id);
  });
}

function upsertThread(threads: ThreadDto[], thread: ThreadDto): ThreadDto[] {
  const index = threads.findIndex((item) => item.id === thread.id);
  if (index === -1) return sortThreads([...threads, thread]);
  const next = [...threads];
  next[index] = thread;
  return sortThreads(next);
}

export interface ThreadsController {
  threads: ThreadDto[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  createSideThread: (title?: string) => Promise<ThreadDto | null>;
  updateThread: (
    threadId: string,
    request: ThreadUpdateRequest,
  ) => Promise<ThreadDto | null>;
  markRead: (threadId: string) => Promise<ThreadDto | null>;
  deleteThread: (threadId: string) => Promise<boolean>;
}

export function useThreads(): ThreadsController {
  const [threads, setThreads] = useState<ThreadDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  const refresh = useCallback(async () => {
    try {
      const response = await api.threads({ archived: "all" });
      if (!mountedRef.current) return;
      setThreads(sortThreads(response.threads));
      setError(null);
    } catch (caught) {
      if (!mountedRef.current) return;
      if (caught instanceof ApiError && caught.status === 401) return;
      setError(
        errorMessage(caught, "Unable to load Side Chats"),
      );
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    let disposed = false;
    let socket: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let attempt = 0;

    const handleEvent = (payload: unknown) => {
      if (!payload || typeof payload !== "object") return;
      const event = payload as {
        type?: string;
        thread?: ThreadDto;
        threadId?: string;
      };
      if (event.type === "thread.created" || event.type === "thread.updated") {
        if (!event.thread) return;
        setThreads((current) => upsertThread(current, event.thread!));
      } else if (event.type === "thread.deleted") {
        if (!event.threadId) return;
        setThreads((current) =>
          current.filter((thread) => thread.id !== event.threadId),
        );
      }
    };

    const connect = () => {
      if (disposed) return;
      const protocol = window.location.protocol === "https:" ? "wss" : "ws";
      socket = new WebSocket(`${protocol}://${window.location.host}/api/ws`);
      socket.onopen = () => {
        if (disposed) return;
        attempt = 0;
        void refresh();
      };
      socket.onmessage = (messageEvent) => {
        try {
          handleEvent(JSON.parse(String(messageEvent.data)));
        } catch {
          // Ignore malformed frames.
        }
      };
      socket.onerror = () => {
        socket?.close();
      };
      socket.onclose = () => {
        if (disposed) return;
        const delay = Math.min(3_000, 400 * 2 ** Math.min(attempt, 3));
        attempt += 1;
        reconnectTimer = window.setTimeout(connect, delay);
      };
    };

    void refresh();
    connect();

    return () => {
      disposed = true;
      mountedRef.current = false;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, [refresh]);

  const createSideThread = useCallback(async (title?: string) => {
    try {
      const response = await api.createThread(title);
      setThreads((current) => upsertThread(current, response.thread));
      setError(null);
      return response.thread;
    } catch (caught) {
      setError(
        errorMessage(caught, "Unable to create Side Chat"),
      );
      return null;
    }
  }, []);

  const updateThread = useCallback(
    async (threadId: string, request: ThreadUpdateRequest) => {
      try {
        const response = await api.updateThread(threadId, request);
        setThreads((current) => upsertThread(current, response.thread));
        setError(null);
        return response.thread;
      } catch (caught) {
        setError(
          errorMessage(caught, "Unable to update Side Chat"),
        );
        return null;
      }
    },
    [],
  );

  const markRead = useCallback(async (threadId: string) => {
    try {
      const response = await api.markThreadRead(threadId);
      if (!mountedRef.current) return response.thread;
      setThreads((current) => upsertThread(current, response.thread));
      setError(null);
      return response.thread;
    } catch (caught) {
      if (mountedRef.current) {
        setError(errorMessage(caught, "Unable to mark Side Chat as read"));
      }
      return null;
    }
  }, []);

  const deleteThread = useCallback(async (threadId: string) => {
    try {
      await api.deleteThread(threadId);
      setThreads((current) => current.filter((thread) => thread.id !== threadId));
      setError(null);
      return true;
    } catch (caught) {
      setError(
        errorMessage(caught, "Unable to delete Side Chat"),
      );
      return false;
    }
  }, []);

  return {
    threads,
    loading,
    error,
    refresh,
    createSideThread,
    updateThread,
    markRead,
    deleteThread,
  };
}
