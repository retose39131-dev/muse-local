import type { Hono } from "hono";
import {
  MAX_ATTACHMENT_BYTES,
  messageOptionSelectionRequestSchema,
  messageReactionRequestSchema,
  normalizeMimeType,
  sendMessageRequestSchema,
  threadArchiveFilterSchema,
  threadCommandRequestSchema,
  threadCreateRequestSchema,
  threadUpdateRequestSchema,
  type ActivitiesResponse,
  type AttachmentListResponse,
  type AttachmentResponse,
  type MainChatStateResponse,
  type MessageReactionResponse,
  type RunDetailResponse,
  type SelectMessageOptionResponse,
  type SendMessageResponse,
  type ThreadCommandResponse,
  type ThreadListResponse,
  type ThreadResponse,
} from "@muse/shared";
import type { AttachmentService } from "../../chat/attachment-service.js";
import type { ChatOrchestrator } from "../../chat/orchestrator.js";
import type { DatabaseHandle } from "../../db/client.js";
import {
  apiError,
  parsePositiveMessageId,
  readOptionalValidatedBody,
  readValidatedBody,
  type MuseAppEnv,
} from "../context.js";

export interface ChatRouteDeps {
  chat: ChatOrchestrator;
  attachments: AttachmentService;
  sqlite: DatabaseHandle["sqlite"];
}

export function registerChatRoutes(
  app: Hono<MuseAppEnv>,
  deps: ChatRouteDeps,
): void {
  const { chat, attachments, sqlite } = deps;
  app.get("/api/threads", (c) => {
    const archivedParsed = threadArchiveFilterSchema.safeParse(
      c.req.query("archived") || undefined,
    );
    if (!archivedParsed.success) {
      return apiError(
        c,
        400,
        "VALIDATION_ERROR",
        "archived must be active, archived or all",
      );
    }
    const kindRaw = c.req.query("kind");
    let kind: "main" | "side" | undefined;
    if (kindRaw) {
      if (kindRaw !== "main" && kindRaw !== "side") {
        return apiError(
          c,
          400,
          "VALIDATION_ERROR",
          "kind must be main or side",
        );
      }
      kind = kindRaw;
    }
    const listedThreads = chat.listThreads({
      q: c.req.query("q") || undefined,
      archived: archivedParsed.data,
      kind,
    });
    const previews = new Map<string, string>();
    if (listedThreads.length > 0) {
      const placeholders = listedThreads.map(() => "?").join(",");
      const rows = sqlite
        .prepare(
          `SELECT m.thread_id AS threadId, m.content AS content
           FROM messages m
           JOIN (
             SELECT thread_id, MAX(id) AS maxId
             FROM messages
             WHERE content != '' AND thread_id IN (${placeholders})
             GROUP BY thread_id
           ) latest ON latest.maxId = m.id`,
        )
        .all(...listedThreads.map((thread) => thread.id)) as Array<{
        threadId: string;
        content: string;
      }>;
      for (const row of rows) {
        const preview = row.content.replace(/\s+/g, " ").trim().slice(0, 120);
        if (preview) previews.set(row.threadId, preview);
      }
    }
    const body: ThreadListResponse = {
      threads: listedThreads.map((thread) => ({
        ...thread,
        preview: previews.get(thread.id) ?? null,
      })),
    };
    return c.json(body, 200);
  });

  app.post("/api/threads", async (c) => {
    const parsed = await readOptionalValidatedBody(
      c,
      threadCreateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: ThreadResponse = {
      thread: chat.createSideThread(parsed.data.title),
    };
    return c.json(body, 201);
  });

  app.get("/api/threads/:threadId", (c) => {
    const body: MainChatStateResponse = chat.getThreadState(
      c.req.param("threadId"),
    );
    return c.json(body, 200);
  });

  app.patch("/api/threads/:threadId", async (c) => {
    const parsed = await readValidatedBody(c, threadUpdateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: ThreadResponse = {
      thread: chat.updateThread(c.req.param("threadId"), parsed.data),
    };
    return c.json(body, 200);
  });

  app.delete("/api/threads/:threadId", (c) => {
    chat.deleteThread(c.req.param("threadId"));
    return c.body(null, 204);
  });

  app.get("/api/threads/:threadId/attachments", (c) => {
    const body: AttachmentListResponse = {
      attachments: attachments.listForThread(c.req.param("threadId")),
    };
    return c.json(body, 200);
  });

  app.get("/api/attachments/:attachmentId/raw", async (c) => {
    const raw = await attachments.readRaw(c.req.param("attachmentId"));
    const download = ["1", "true"].includes(
      (c.req.query("download") ?? "").toLowerCase(),
    );
    const mimeType =
      normalizeMimeType(raw.attachment.mimeType) || "application/octet-stream";
    const inlineSafe =
      mimeType === "image/png" ||
      mimeType === "image/jpeg" ||
      mimeType === "image/webp" ||
      mimeType === "image/gif" ||
      mimeType === "image/bmp" ||
      mimeType === "application/pdf" ||
      mimeType.startsWith("audio/") ||
      mimeType.startsWith("video/");
    const disposition = download || !inlineSafe ? "attachment" : "inline";
    const headerSafeName =
      raw.attachment.name.replace(/[^A-Za-z0-9._-]+/g, "_") || "attachment";
    const contentType =
      mimeType.startsWith("text/") || mimeType === "application/json"
        ? `${mimeType}; charset=utf-8`
        : mimeType;
    return c.body(new Uint8Array(raw.bytes), 200, {
      "content-type": contentType,
      "content-length": String(raw.bytes.byteLength),
      "content-disposition": `${disposition}; filename="${headerSafeName}"; filename*=UTF-8''${encodeURIComponent(raw.attachment.name)}`,
      "cache-control": "private, no-store",
    });
  });

  app.post("/api/threads/:threadId/attachments", async (c) => {
    const threadId = c.req.param("threadId");
    const contentType = (c.req.header("content-type") ?? "").toLowerCase();
    let upload: { name: string; mimeType: string | null; bytes: Uint8Array };
    if (contentType.includes("multipart/form-data")) {
      let form: FormData;
      try {
        form = await c.req.formData();
      } catch {
        return apiError(
          c,
          400,
          "INVALID_UPLOAD",
          "Attachment upload must be valid multipart form data",
        );
      }
      const entry = form.get("file");
      if (!entry || typeof entry === "string") {
        return apiError(
          c,
          400,
          "INVALID_UPLOAD",
          'Multipart upload must include a "file" field',
        );
      }
      const file = entry as File;
      const buffer = new Uint8Array(await file.arrayBuffer());
      upload = {
        name: file.name,
        mimeType: file.type || null,
        bytes: buffer,
      };
    } else {
      let raw: unknown;
      try {
        raw = await c.req.json();
      } catch {
        return apiError(
          c,
          400,
          "INVALID_JSON",
          "Request body must be valid JSON",
        );
      }
      const record =
        raw && typeof raw === "object" && !Array.isArray(raw)
          ? (raw as Record<string, unknown>)
          : {};
      if (typeof record.name !== "string" || !record.name.trim()) {
        return apiError(
          c,
          400,
          "VALIDATION_ERROR",
          "Attachment name is required",
        );
      }
      const mimeType =
        typeof record.mimeType === "string" ? record.mimeType : null;
      if (typeof record.contentBase64 === "string") {
        upload = {
          name: record.name,
          mimeType,
          bytes: new Uint8Array(Buffer.from(record.contentBase64, "base64")),
        };
      } else if (typeof record.content === "string") {
        upload = {
          name: record.name,
          mimeType,
          bytes: new Uint8Array(Buffer.from(record.content, "utf8")),
        };
      } else {
        return apiError(
          c,
          400,
          "VALIDATION_ERROR",
          "Either content or contentBase64 is required",
        );
      }
    }
    if (upload.bytes.byteLength > MAX_ATTACHMENT_BYTES) {
      return apiError(
        c,
        413,
        "ATTACHMENT_TOO_LARGE",
        `Attachment exceeds the ${MAX_ATTACHMENT_BYTES}-byte limit`,
      );
    }
    const attachment = await attachments.upload(threadId, upload);
    const body: AttachmentResponse = { attachment };
    return c.json(body, 201);
  });

  app.post("/api/threads/:threadId/messages", async (c) => {
    const parsed = await readValidatedBody(c, sendMessageRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: SendMessageResponse = chat.sendOwnerMessage(
      c.req.param("threadId"),
      parsed.data.content,
      parsed.data.attachmentIds ?? [],
      parsed.data.replyToMessageId ?? null,
    );
    return c.json(body, 201);
  });

  app.post("/api/threads/:threadId/commands", async (c) => {
    const parsed = await readValidatedBody(c, threadCommandRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: ThreadCommandResponse = await chat.executeThreadCommand(
      c.req.param("threadId"),
      parsed.data,
    );
    return c.json(body, 200);
  });

  app.post("/api/threads/:threadId/read", (c) => {
    const body: ThreadResponse = {
      thread: chat.markThreadRead(c.req.param("threadId")),
    };
    return c.json(body, 200);
  });

  app.post(
    "/api/threads/:threadId/messages/:messageId/selected-option",
    async (c) => {
      const messageId = parsePositiveMessageId(c.req.param("messageId"));
      if (messageId === null) {
        return apiError(c, 400, "VALIDATION_ERROR", "messageId must be a positive integer");
      }
      const parsed = await readValidatedBody(
        c,
        messageOptionSelectionRequestSchema,
      );
      if (!parsed.ok) return parsed.response;
      const body: SelectMessageOptionResponse = chat.selectMessageOption(
        c.req.param("threadId"),
        messageId,
        parsed.data.option,
      );
      return c.json(body, 200);
    },
  );

  app.post("/api/threads/:threadId/messages/:messageId/reactions", async (c) => {
    const messageId = parsePositiveMessageId(c.req.param("messageId"));
    if (messageId === null) {
      return apiError(c, 400, "VALIDATION_ERROR", "messageId must be a positive integer");
    }
    const parsed = await readValidatedBody(c, messageReactionRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: MessageReactionResponse = {
      message: chat.addMessageReaction(
        c.req.param("threadId"),
        messageId,
        parsed.data.emoji,
      ),
    };
    return c.json(body, 200);
  });

  app.delete("/api/threads/:threadId/messages/:messageId/reactions", async (c) => {
    const messageId = parsePositiveMessageId(c.req.param("messageId"));
    if (messageId === null) {
      return apiError(c, 400, "VALIDATION_ERROR", "messageId must be a positive integer");
    }
    let raw: unknown = { emoji: c.req.query("emoji") ?? "" };
    const text = await c.req.text();
    if (text.trim().length > 0) {
      try {
        raw = JSON.parse(text);
      } catch {
        return apiError(c, 400, "INVALID_JSON", "Request body must be valid JSON");
      }
    }
    const parsed = messageReactionRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return apiError(c, 400, "VALIDATION_ERROR", "Request validation failed", {
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
    }
    const body: MessageReactionResponse = {
      message: chat.removeMessageReaction(
        c.req.param("threadId"),
        messageId,
        parsed.data.emoji,
      ),
    };
    return c.json(body, 200);
  });

  app.delete("/api/threads/:threadId/messages/:messageId", (c) => {
    const messageId = parsePositiveMessageId(c.req.param("messageId"));
    if (messageId === null) {
      return apiError(c, 400, "VALIDATION_ERROR", "messageId must be a positive integer");
    }
    chat.deleteMessage(c.req.param("threadId"), messageId);
    return c.body(null, 204);
  });

  app.get("/api/runs/:runId", (c) => {
    return c.json(chat.getRun(c.req.param("runId")), 200);
  });

  app.get("/api/runs/:runId/detail", async (c) => {
    const body: RunDetailResponse = await chat.getRunDetail(
      c.req.param("runId"),
    );
    return c.json(body, 200);
  });

  app.get("/api/activities", (c) => {
    const limitRaw = c.req.query("limit");
    const limit = limitRaw ? Number(limitRaw) : undefined;
    if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) {
      return apiError(
        c,
        400,
        "VALIDATION_ERROR",
        "limit must be a positive integer",
      );
    }
    const body: ActivitiesResponse = chat.listActivities({
      ...(c.req.query("threadId")
        ? { threadId: c.req.query("threadId") }
        : {}),
      ...(limit !== undefined ? { limit } : {}),
    });
    return c.json(body, 200);
  });

  app.post("/api/runs/:runId/pause", (c) => {
    return c.json(chat.pauseRun(c.req.param("runId")), 200);
  });

  app.post("/api/runs/:runId/cancel", (c) => {
    return c.json(chat.cancelRun(c.req.param("runId")), 200);
  });

  app.post("/api/runs/:runId/takeover", (c) => {
    return c.json(chat.enterTakeover(c.req.param("runId")), 200);
  });

  app.post("/api/runs/:runId/release-takeover", (c) => {
    return c.json(chat.releaseTakeover(c.req.param("runId")), 200);
  });
}
