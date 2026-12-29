import { randomBytes } from "node:crypto";
import type { PasskeyDeviceType, PasskeyDto } from "@muse/shared";
import type { passkeys } from "../db/schema.js";
import { AppError } from "../errors.js";

export const PASSKEY_CHALLENGE_TTL_MS = 5 * 60 * 1000;
export const MAX_PENDING_PASSKEY_CHALLENGES = 128;

export type PasskeyRow = typeof passkeys.$inferSelect;
export type PasskeyChallengeKind = "registration" | "authentication";

export interface PasskeyChallenge {
  challenge: string;
  kind: PasskeyChallengeKind;
  ownerId: number;
  expiresAt: number;
}

export class PasskeyChallengeStore {
  private readonly challenges = new Map<string, PasskeyChallenge>();
  private readonly clock: () => Date;
  private readonly ttlMs: number;
  private readonly maxPending: number;

  constructor(
    clock: () => Date,
    ttlMs = PASSKEY_CHALLENGE_TTL_MS,
    maxPending = MAX_PENDING_PASSKEY_CHALLENGES,
  ) {
    this.clock = clock;
    this.ttlMs = ttlMs;
    this.maxPending = Math.max(1, maxPending);
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  prune(nowMs = this.nowMs()): void {
    for (const [flowId, record] of this.challenges) {
      if (record.expiresAt <= nowMs) {
        this.challenges.delete(flowId);
      }
    }
  }

  store(
    kind: PasskeyChallengeKind,
    challenge: string,
    ownerId: number,
  ): string {
    const now = this.nowMs();
    this.prune(now);
    while (this.challenges.size >= this.maxPending) {
      const oldestKey = this.challenges.keys().next().value;
      if (oldestKey === undefined) break;
      this.challenges.delete(oldestKey);
    }
    const flowId = randomBytes(18).toString("base64url");
    this.challenges.set(flowId, {
      challenge,
      kind,
      ownerId,
      expiresAt: now + this.ttlMs,
    });
    return flowId;
  }

  consume(
    flowId: string,
    kind: PasskeyChallengeKind,
    expectedOwnerId?: number,
  ): PasskeyChallenge {
    const now = this.nowMs();
    this.prune(now);
    const record = this.challenges.get(flowId);
    this.challenges.delete(flowId);
    if (
      !record ||
      record.kind !== kind ||
      (expectedOwnerId !== undefined && record.ownerId !== expectedOwnerId)
    ) {
      throw new AppError(
        400,
        "PASSKEY_CHALLENGE_INVALID",
        "Passkey ceremony challenge is missing, expired or already used",
      );
    }
    return record;
  }
}

export function parseTransports(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((item): item is string => typeof item === "string");
    }
  } catch {
    // Ignore malformed persisted transports.
  }
  return [];
}

export function toPasskeyDto(row: PasskeyRow): PasskeyDto {
  return {
    id: row.id,
    name: row.name,
    transports: parseTransports(row.transports),
    deviceType: (row.deviceType === "multiDevice"
      ? "multiDevice"
      : "singleDevice") as PasskeyDeviceType,
    backedUp: row.backedUp,
    createdAt: new Date(row.createdAt).toISOString(),
    lastUsedAt:
      row.lastUsedAt !== null ? new Date(row.lastUsedAt).toISOString() : null,
  };
}
