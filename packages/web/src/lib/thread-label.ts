import type { ThreadDto } from "@muse/shared";
import { translateError } from "./i18n";

export function threadDisplayLabel(thread: ThreadDto): string {
  if (thread.kind === "main") return translateError("Main Chat");
  return thread.title?.trim() || translateError("Side Chat");
}

export function resolveThreadDisplayLabel(
  threadOptions: ThreadDto[],
  threadId: string,
): string {
  const thread = threadOptions.find((item) => item.id === threadId);
  return thread ? threadDisplayLabel(thread) : threadId;
}
