import { randomUUID } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import type {
  WebhookCreateRequest,
  WebhookDto,
  WebhookUpdateRequest,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { notificationWebhooks } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { Vault } from "../vault/vault.js";
import {
  parseHeaderNames,
  toWebhookDto,
  type WebhookRow,
} from "./payload-builder.js";

const WEBHOOK_SECRET_SCOPE = "notification_webhook";

export interface WebhookStoreOptions {
  db: MuseDatabase;
  vault: Vault;
  clock: () => Date;
}

/** Persistence module for notification webhooks and encrypted Vault headers. */
export class WebhookStore {
  private readonly db: MuseDatabase;
  private readonly vault: Vault;
  private readonly clock: () => Date;

  constructor(options: WebhookStoreOptions) {
    this.db = options.db;
    this.vault = options.vault;
    this.clock = options.clock;
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  listWebhooks(): WebhookDto[] {
    return this.db
      .select()
      .from(notificationWebhooks)
      .orderBy(desc(notificationWebhooks.createdAt))
      .all()
      .map(toWebhookDto);
  }

  getWebhook(id: string): WebhookDto | null {
    const row = this.getWebhookRow(id);
    return row ? toWebhookDto(row) : null;
  }

  getWebhookRow(id: string): WebhookRow | undefined {
    return this.db
      .select()
      .from(notificationWebhooks)
      .where(eq(notificationWebhooks.id, id))
      .get();
  }

  listEnabledWebhookRows(): WebhookRow[] {
    return this.db
      .select()
      .from(notificationWebhooks)
      .where(eq(notificationWebhooks.enabled, true))
      .all();
  }

  private storeWebhookHeaders(
    webhookId: string,
    headers: Record<string, string> | undefined | null,
  ): string[] {
    if (!headers) {
      this.vault.deleteSecret(WEBHOOK_SECRET_SCOPE, webhookId);
      return [];
    }
    const entries = Object.entries(headers)
      .map(([key, value]) => [key.trim(), value] as const)
      .filter(([key, value]) => key.length > 0 && value.trim().length > 0);
    if (entries.length === 0) {
      this.vault.deleteSecret(WEBHOOK_SECRET_SCOPE, webhookId);
      return [];
    }
    const normalized = Object.fromEntries(entries);
    this.vault.putSecret(
      WEBHOOK_SECRET_SCOPE,
      webhookId,
      JSON.stringify(normalized),
    );
    return Object.keys(normalized);
  }

  readWebhookHeaders(webhookId: string): Record<string, string> {
    const raw = this.vault.getSecret(WEBHOOK_SECRET_SCOPE, webhookId);
    if (!raw) return {};
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const result: Record<string, string> = {};
        for (const [key, value] of Object.entries(parsed)) {
          if (typeof value === "string") result[key] = value;
        }
        return result;
      }
    } catch {
      // Ignore malformed Vault payloads.
    }
    return {};
  }

  createWebhook(request: WebhookCreateRequest): WebhookDto {
    const id = randomUUID();
    const now = this.nowMs();
    return this.db.transaction(() => {
      const headerNames = this.storeWebhookHeaders(id, request.headers);
      this.db
        .insert(notificationWebhooks)
        .values({
          id,
          name: request.name.trim(),
          url: request.url.trim(),
          enabled: request.enabled ?? true,
          template: request.template?.length ? request.template : null,
          headerNames: JSON.stringify(headerNames),
          createdAt: now,
          updatedAt: now,
        })
        .run();
      const row = this.getWebhookRow(id);
      if (!row) throw new Error("Unable to persist webhook");
      return toWebhookDto(row);
    });
  }

  updateWebhook(id: string, request: WebhookUpdateRequest): WebhookDto {
    const now = this.nowMs();
    return this.db.transaction(() => {
      const existing = this.getWebhookRow(id);
      if (!existing) {
        throw new AppError(
          404,
          "WEBHOOK_NOT_FOUND",
          `Webhook ${id} was not found`,
        );
      }
      let headerNames = parseHeaderNames(existing.headerNames);
      if (request.headers !== undefined) {
        headerNames = this.storeWebhookHeaders(id, request.headers);
      }
      this.db
        .update(notificationWebhooks)
        .set({
          name: request.name?.trim() ?? existing.name,
          url: request.url?.trim() ?? existing.url,
          enabled: request.enabled ?? existing.enabled,
          template:
            request.template !== undefined
              ? request.template?.length
                ? request.template
                : null
              : existing.template,
          headerNames: JSON.stringify(headerNames),
          updatedAt: now,
        })
        .where(eq(notificationWebhooks.id, id))
        .run();
      const row = this.getWebhookRow(id);
      if (!row) throw new Error("Unable to update webhook");
      return toWebhookDto(row);
    });
  }

  deleteWebhook(id: string): void {
    this.db.transaction(() => {
      const result = this.db
        .delete(notificationWebhooks)
        .where(eq(notificationWebhooks.id, id))
        .run();
      if (result.changes === 0) {
        throw new AppError(
          404,
          "WEBHOOK_NOT_FOUND",
          `Webhook ${id} was not found`,
        );
      }
      this.vault.deleteSecret(WEBHOOK_SECRET_SCOPE, id);
    });
  }
}
