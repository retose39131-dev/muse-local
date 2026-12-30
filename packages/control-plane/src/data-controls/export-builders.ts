import { asc } from "drizzle-orm";
import {
  normalizeSafeFeedUrl,
  type ExportMessageDto,
  type ExportSystemFileDto,
  type FeedPostDto,
  type IdeaDto,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { feedPosts, ideas, messages, systemFiles } from "../db/schema.js";

function iso(value: number): string {
  return new Date(value).toISOString();
}

function baseName(filePath: string): string {
  return filePath.replace(/\\/g, "/").split("/").pop() || filePath;
}

export function safeTags(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string");
  } catch {
    return [];
  }
}

export function exportMessages(db: MuseDatabase): ExportMessageDto[] {
  return db
    .select()
    .from(messages)
    .orderBy(asc(messages.id))
    .all()
    .map((row) => ({
      id: row.id,
      threadId: row.threadId,
      role: row.role,
      content: row.content,
      status: row.status,
      runId: row.runId,
      toolCallId: row.toolCallId,
      toolName: row.toolName,
      toolCalls: row.toolCalls,
      inputTokens: row.inputTokens,
      outputTokens: row.outputTokens,
      options: row.options,
      selectedOption: row.selectedOption,
      replyToMessageId: row.replyToMessageId,
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
    }));
}

export function exportSystemFiles(db: MuseDatabase): ExportSystemFileDto[] {
  return db
    .select()
    .from(systemFiles)
    .orderBy(asc(systemFiles.path))
    .all()
    .map((row) => ({
      path: row.path,
      name: baseName(row.path),
      content: row.content,
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
    }));
}

/** Pure read of persisted ideas without triggering starter-idea seeding. */
export function exportIdeas(db: MuseDatabase): IdeaDto[] {
  return db
    .select()
    .from(ideas)
    .orderBy(asc(ideas.id))
    .all()
    .map((row) => {
      const status: IdeaDto["status"] =
        row.status === "dismissed" || row.status === "started"
          ? row.status
          : "active";
      return {
        id: row.id,
        category: row.category,
        title: row.title,
        description: row.description,
        prompt: row.prompt,
        status,
        source: row.source === "agent" ? "agent" : "default",
        createdAt: iso(row.createdAt),
        updatedAt: iso(row.updatedAt),
      };
    });
}

/** Pure read of persisted feed posts without truncation. */
export function exportFeed(db: MuseDatabase): FeedPostDto[] {
  return db
    .select()
    .from(feedPosts)
    .orderBy(asc(feedPosts.createdAt), asc(feedPosts.id))
    .all()
    .map((row) => ({
      id: row.id,
      title: row.title,
      content: row.content,
      summary: row.summary,
      url: normalizeSafeFeedUrl(row.url),
      source: row.source,
      category: row.category,
      tags: safeTags(row.tags),
      threadId: row.threadId,
      runId: row.runId,
      liked: row.liked,
      createdAt: iso(row.createdAt),
    }));
}
