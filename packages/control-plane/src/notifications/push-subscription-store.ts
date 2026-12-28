import { randomUUID } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import type {
  PushSubscriptionDto,
  PushSubscriptionRequest,
  PushSubscriptionUpdateRequest,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { pushSubscriptions } from "../db/schema.js";
import { AppError } from "../errors.js";
import { toSubscriptionDto, type SubscriptionRow } from "./payload-builder.js";

export interface PushSubscriptionStoreOptions {
  db: MuseDatabase;
  clock: () => Date;
}

/** Persistence module for Web Push subscriptions and delivery bookkeeping. */
export class PushSubscriptionStore {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;

  constructor(options: PushSubscriptionStoreOptions) {
    this.db = options.db;
    this.clock = options.clock;
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  listSubscriptions(): PushSubscriptionDto[] {
    return this.db
      .select()
      .from(pushSubscriptions)
      .orderBy(desc(pushSubscriptions.updatedAt))
      .all()
      .map(toSubscriptionDto);
  }

  listEnabledSubscriptionRows(): SubscriptionRow[] {
    return this.db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.enabled, true))
      .all();
  }

  getSubscriptionRow(id: string): SubscriptionRow | undefined {
    return this.db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.id, id))
      .get();
  }

  subscribe(input: PushSubscriptionRequest): PushSubscriptionDto {
    const now = this.nowMs();
    const existing = this.db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.endpoint, input.endpoint))
      .get();
    if (existing) {
      this.db
        .update(pushSubscriptions)
        .set({
          p256dh: input.keys.p256dh,
          auth: input.keys.auth,
          expirationTime: input.expirationTime ?? null,
          userAgent: input.userAgent ?? existing.userAgent,
          enabled: true,
          updatedAt: now,
        })
        .where(eq(pushSubscriptions.id, existing.id))
        .run();
    } else {
      this.db
        .insert(pushSubscriptions)
        .values({
          id: randomUUID(),
          endpoint: input.endpoint,
          p256dh: input.keys.p256dh,
          auth: input.keys.auth,
          expirationTime: input.expirationTime ?? null,
          userAgent: input.userAgent ?? null,
          enabled: true,
          createdAt: now,
          updatedAt: now,
          lastSuccessAt: null,
          lastFailureAt: null,
        })
        .run();
    }
    const row = this.db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.endpoint, input.endpoint))
      .get();
    if (!row) throw new Error("Unable to persist push subscription");
    return toSubscriptionDto(row);
  }

  updateSubscription(
    id: string,
    request: PushSubscriptionUpdateRequest,
  ): PushSubscriptionDto {
    const existing = this.db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.id, id))
      .get();
    if (!existing) {
      throw new AppError(
        404,
        "SUBSCRIPTION_NOT_FOUND",
        `Push subscription ${id} was not found`,
      );
    }
    this.db
      .update(pushSubscriptions)
      .set({ enabled: request.enabled, updatedAt: this.nowMs() })
      .where(eq(pushSubscriptions.id, id))
      .run();
    const row = this.db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.id, id))
      .get();
    return toSubscriptionDto(row ?? existing);
  }

  deleteSubscription(id: string): void {
    const result = this.db
      .delete(pushSubscriptions)
      .where(eq(pushSubscriptions.id, id))
      .run();
    if (result.changes === 0) {
      throw new AppError(
        404,
        "SUBSCRIPTION_NOT_FOUND",
        `Push subscription ${id} was not found`,
      );
    }
  }

  unsubscribe(input: { id?: string; endpoint?: string }): void {
    if (input.id) {
      const existing = this.db
        .select()
        .from(pushSubscriptions)
        .where(eq(pushSubscriptions.id, input.id))
        .get();
      if (existing) {
        this.db
          .delete(pushSubscriptions)
          .where(eq(pushSubscriptions.id, input.id))
          .run();
      }
      return;
    }
    if (input.endpoint) {
      this.db
        .delete(pushSubscriptions)
        .where(eq(pushSubscriptions.endpoint, input.endpoint))
        .run();
    }
  }

  markPushSuccess(subscriptionId: string, nowMs: number): void {
    this.db
      .update(pushSubscriptions)
      .set({ lastSuccessAt: nowMs })
      .where(eq(pushSubscriptions.id, subscriptionId))
      .run();
  }

  markPushFailure(subscriptionId: string, nowMs: number): void {
    try {
      this.db
        .update(pushSubscriptions)
        .set({ lastFailureAt: nowMs })
        .where(eq(pushSubscriptions.id, subscriptionId))
        .run();
    } catch {
      // Ignore bookkeeping errors.
    }
  }
}
