import type Database from "better-sqlite3";
import { z } from "zod";

export const TODO_ITEM_STATUSES = [
  "pending",
  "in_progress",
  "completed",
  "cancelled",
] as const;

export type TodoItemStatus = (typeof TODO_ITEM_STATUSES)[number];

export const MAX_TODO_ITEMS = 50;
export const MAX_TODO_ID_LENGTH = 100;
export const MAX_TODO_CONTENT_LENGTH = 500;

export const todoItemStatusSchema = z.enum(TODO_ITEM_STATUSES);

export const todoItemSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1, "Todo item id is required")
    .max(MAX_TODO_ID_LENGTH, "Todo item id is too long"),
  content: z
    .string()
    .trim()
    .min(1, "Todo item content is required")
    .max(MAX_TODO_CONTENT_LENGTH, "Todo item content is too long"),
  status: todoItemStatusSchema,
});

export type TodoItem = z.infer<typeof todoItemSchema>;

export const todoItemsListSchema = z
  .array(todoItemSchema)
  .max(MAX_TODO_ITEMS, `At most ${MAX_TODO_ITEMS} todo items are allowed`);

export interface ThreadTodoList {
  threadId: string;
  items: TodoItem[];
  updatedAt: string | null;
}

export interface TodoStoreOptions {
  sqlite: Database.Database;
  clock?: () => Date;
  onUpdated?: (list: ThreadTodoList) => void;
}

export type TodoStoreInput = Database.Database | TodoStoreOptions;

function isSqliteDatabase(value: TodoStoreInput): value is Database.Database {
  return (
    typeof value === "object" &&
    value !== null &&
    "prepare" in value &&
    typeof value.prepare === "function" &&
    "exec" in value &&
    typeof value.exec === "function"
  );
}

function parseStoredItems(raw: string): TodoItem[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const items: TodoItem[] = [];
    for (const entry of parsed) {
      const checked = todoItemSchema.safeParse(entry);
      if (checked.success) items.push(checked.data);
      if (items.length >= MAX_TODO_ITEMS) break;
    }
    return items;
  } catch {
    return [];
  }
}

export class TodoStore {
  private readonly sqlite: Database.Database;
  private readonly clock: () => Date;
  private readonly onUpdated?: (list: ThreadTodoList) => void;

  constructor(input: TodoStoreInput) {
    if (isSqliteDatabase(input)) {
      this.sqlite = input;
      this.clock = () => new Date();
    } else {
      this.sqlite = input.sqlite;
      this.clock = input.clock ?? (() => new Date());
      this.onUpdated = input.onUpdated;
    }
    this.sqlite.exec(`
      CREATE TABLE IF NOT EXISTS thread_todos (
        thread_id TEXT PRIMARY KEY,
        items TEXT NOT NULL DEFAULT '[]',
        updated_at INTEGER NOT NULL,
        FOREIGN KEY (thread_id) REFERENCES threads(id) ON DELETE CASCADE
      )
    `);
  }

  get(threadId: string): ThreadTodoList {
    const normalizedThreadId = threadId.trim();
    if (!normalizedThreadId) {
      throw new Error("threadId is required");
    }
    const row = this.sqlite
      .prepare(
        "SELECT items, updated_at FROM thread_todos WHERE thread_id = ?",
      )
      .get(normalizedThreadId) as
      | { items: string; updated_at: number }
      | undefined;
    if (!row) {
      return { threadId: normalizedThreadId, items: [], updatedAt: null };
    }
    return {
      threadId: normalizedThreadId,
      items: parseStoredItems(row.items),
      updatedAt: new Date(row.updated_at).toISOString(),
    };
  }

  replace(threadId: string, rawItems: readonly TodoItem[]): ThreadTodoList {
    const normalizedThreadId = threadId.trim();
    if (!normalizedThreadId) {
      throw new Error("threadId is required");
    }
    const parsed = todoItemsListSchema.safeParse(rawItems);
    if (!parsed.success) {
      throw new Error(
        parsed.error.issues[0]?.message ?? "Invalid todo items list",
      );
    }
    const seenIds = new Set<string>();
    for (const item of parsed.data) {
      if (seenIds.has(item.id)) {
        throw new Error(`Duplicate todo item id: "${item.id}"`);
      }
      seenIds.add(item.id);
    }
    const nowMs = this.clock().getTime();
    this.sqlite
      .prepare(
        `INSERT INTO thread_todos (thread_id, items, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(thread_id) DO UPDATE SET
           items = excluded.items,
           updated_at = excluded.updated_at`,
      )
      .run(normalizedThreadId, JSON.stringify(parsed.data), nowMs);

    const list: ThreadTodoList = {
      threadId: normalizedThreadId,
      items: parsed.data,
      updatedAt: new Date(nowMs).toISOString(),
    };
    this.onUpdated?.(list);
    return list;
  }
}
