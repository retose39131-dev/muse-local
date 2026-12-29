import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, lte, ne } from "drizzle-orm";
import type { OwnerSessionDto } from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { owners, sessions } from "../db/schema.js";

const OWNER_ID = 1;
const SESSION_TOKEN_BYTES = 32;

export type OwnerRecord = typeof owners.$inferSelect;
export type SessionRecord = typeof sessions.$inferSelect;

export interface SessionBundle {
  owner: OwnerRecord;
  token: string;
  expiresAt: number;
}

export interface OwnerSessionStoreOptions {
  db: MuseDatabase;
  clock: () => Date;
  sessionTtlMs: number;
}

function hashSessionToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export class OwnerSessionStore {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;
  private readonly sessionTtlMs: number;
  private readonly sessionUserAgents = new Map<string, string>();

  constructor(options: OwnerSessionStoreOptions) {
    this.db = options.db;
    this.clock = options.clock;
    this.sessionTtlMs = options.sessionTtlMs;
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  issue(owner: OwnerRecord, userAgent?: string): SessionBundle {
    const token = randomBytes(SESSION_TOKEN_BYTES).toString("base64url");
    const now = this.nowMs();
    const expiresAt = now + this.sessionTtlMs;
    const id = hashSessionToken(token);
    this.db
      .insert(sessions)
      .values({
        id,
        ownerId: owner.id,
        createdAt: now,
        expiresAt,
        lastSeenAt: now,
      })
      .run();
    const trimmedAgent = userAgent?.trim();
    if (trimmedAgent) this.sessionUserAgents.set(id, trimmedAgent);
    return { owner, token, expiresAt };
  }

  validate(
    token: string | undefined,
  ): { owner: OwnerRecord; session: SessionRecord } | null {
    if (!token) return null;
    const sessionId = hashSessionToken(token);
    const row = this.db
      .select({ session: sessions, owner: owners })
      .from(sessions)
      .innerJoin(owners, eq(sessions.ownerId, owners.id))
      .where(and(eq(sessions.id, sessionId), eq(owners.id, OWNER_ID)))
      .get();

    if (!row) return null;

    const now = this.nowMs();
    if (row.session.expiresAt <= now) {
      this.db.delete(sessions).where(eq(sessions.id, sessionId)).run();
      this.sessionUserAgents.delete(sessionId);
      return null;
    }
    if (now - row.session.lastSeenAt >= 30_000) {
      this.db
        .update(sessions)
        .set({ lastSeenAt: now })
        .where(eq(sessions.id, sessionId))
        .run();
      row.session = { ...row.session, lastSeenAt: now };
    }
    return { owner: row.owner, session: row.session };
  }

  list(currentToken?: string): OwnerSessionDto[] {
    const now = this.nowMs();
    const currentId = currentToken ? hashSessionToken(currentToken) : null;
    const rows = this.db
      .select()
      .from(sessions)
      .where(eq(sessions.ownerId, OWNER_ID))
      .all();
    for (const row of rows) {
      if (row.expiresAt <= now) {
        this.sessionUserAgents.delete(row.id);
      }
    }
    return rows
      .filter((row) => row.expiresAt > now)
      .sort((a, b) => {
        if (a.lastSeenAt !== b.lastSeenAt) return b.lastSeenAt - a.lastSeenAt;
        return b.createdAt - a.createdAt;
      })
      .map((row) => ({
        id: row.id,
        createdAt: new Date(row.createdAt).toISOString(),
        lastSeenAt: new Date(row.lastSeenAt).toISOString(),
        expiresAt: new Date(row.expiresAt).toISOString(),
        current: currentId !== null && row.id === currentId,
        userAgent: this.sessionUserAgents.get(row.id) ?? null,
      }));
  }

  isCurrent(sessionId: string, token: string | undefined): boolean {
    return Boolean(token && hashSessionToken(token) === sessionId);
  }

  revokeById(sessionId: string): boolean {
    const result = this.db
      .delete(sessions)
      .where(and(eq(sessions.id, sessionId), eq(sessions.ownerId, OWNER_ID)))
      .run();
    this.sessionUserAgents.delete(sessionId);
    return result.changes > 0;
  }

  revokeByToken(token: string | undefined): boolean {
    if (!token) return false;
    const sessionId = hashSessionToken(token);
    const result = this.db
      .delete(sessions)
      .where(eq(sessions.id, sessionId))
      .run();
    this.sessionUserAgents.delete(sessionId);
    return result.changes > 0;
  }

  revokeOthers(currentToken: string): number {
    if (!currentToken) return 0;
    const currentId = hashSessionToken(currentToken);
    const now = this.nowMs();
    return this.db.transaction(() => {
      this.cleanupExpired();
      const activeCurrent = this.db
        .select({ id: sessions.id })
        .from(sessions)
        .where(
          and(
            eq(sessions.id, currentId),
            eq(sessions.ownerId, OWNER_ID),
            gt(sessions.expiresAt, now),
          ),
        )
        .get();
      if (!activeCurrent) return 0;
      const result = this.db
        .delete(sessions)
        .where(and(eq(sessions.ownerId, OWNER_ID), ne(sessions.id, currentId)))
        .run();
      for (const id of this.sessionUserAgents.keys()) {
        if (id !== currentId) {
          this.sessionUserAgents.delete(id);
        }
      }
      return result.changes;
    });
  }

  cleanupExpired(): void {
    const now = this.nowMs();
    const expiredRows = this.db
      .select({ id: sessions.id })
      .from(sessions)
      .where(lte(sessions.expiresAt, now))
      .all();
    this.db.delete(sessions).where(lte(sessions.expiresAt, now)).run();
    for (const row of expiredRows) {
      this.sessionUserAgents.delete(row.id);
    }
  }
}
