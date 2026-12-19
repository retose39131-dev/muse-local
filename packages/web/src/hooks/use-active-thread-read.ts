import { useEffect } from "react";
import type { ThreadDto } from "@muse/shared";

/**
 * Marks the currently viewed Thread as read whenever it has unread messages
 * and the document is visible, including after returning to the tab.
 */
export function useActiveThreadRead(input: {
  active: boolean;
  thread: ThreadDto | undefined;
  markRead: (threadId: string) => Promise<unknown>;
}): void {
  const { active, thread, markRead } = input;
  const threadId = thread?.id;
  const unreadCount = thread?.unreadCount ?? 0;

  useEffect(() => {
    if (!active || !threadId || unreadCount <= 0) return;
    if (typeof document === "undefined") return;
    const mark = () => {
      if (document.visibilityState === "hidden") return;
      void markRead(threadId);
    };
    mark();
    document.addEventListener("visibilitychange", mark);
    return () => document.removeEventListener("visibilitychange", mark);
  }, [active, threadId, unreadCount, markRead]);
}
