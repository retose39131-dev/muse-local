import { createHash, randomBytes } from "node:crypto";
import { and, eq, lte } from "drizzle-orm";
import type {
  OwnerProfile,
  OwnerSessionDto,
  PasskeyDto,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { owners, sessions } from "../db/schema.js";
import { hashPassword, verifyPassword } from "./password.js";
import {
  PasskeyService,
  type PasskeyLoginInput,
  type PasskeyRegistrationInput,
} from "./passkey-service.js";

const OWNER_ID = 1;
const SESSION_TOKEN_BYTES = 32;
export const DEFAULT_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export type OwnerRecord = typeof owners.$inferSelect;
export type SessionRecord = typeof sessions.$inferSelect;

export class AlreadySetupError extends Error {
  constructor() {
    super("Owner setup has already been completed");
    this.name = "AlreadySetupError";
  }
}

export interface SessionBundle {
  owner: OwnerRecord;
  token: string;
  expiresAt: number;
}

export interface AuthServiceOptions {
  clock?: () => Date;
  sessionTtlMs?: number;
}

function hashSessionToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export class AuthService {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;
  private readonly sessionTtlMs: number;
  private readonly passkeys: PasskeyService;
  private readonly sessionUserAgents = new Map<string, string>();

  constructor(db: MuseDatabase, options: AuthServiceOptions = {}) {
    this.db = db;
    this.clock = options.clock ?? (() => new Date());
    this.sessionTtlMs = options.sessionTtlMs ?? DEFAULT_SESSION_TTL_MS;
    this.passkeys = new PasskeyService({
      db,
      clock: this.clock,
      getOwner: () => this.getOwner(),
    });
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  getOwner(): OwnerRecord | undefined {
    return this.db.select().from(owners).where(eq(owners.id, OWNER_ID)).get();
  }

  isSetupRequired(): boolean {
    return this.getOwner() === undefined;
  }

  setupOwner(password: string, userAgent?: string): SessionBundle {
    if (this.getOwner()) {
      throw new AlreadySetupError();
    }
    const now = this.nowMs();
    const owner: OwnerRecord = {
      id: OWNER_ID,
      passwordHash: hashPassword(password),
      createdAt: now,
      updatedAt: now,
    };

    try {
      this.db.insert(owners).values(owner).run();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/UNIQUE|PRIMARY KEY/i.test(message)) {
        throw new AlreadySetupError();
      }
      throw error;
    }

    return this.issueSession(owner, userAgent);
  }

  login(password: string, userAgent?: string): SessionBundle | null {
    const owner = this.getOwner();
    if (!owner) return null;
    if (!verifyPassword(password, owner.passwordHash)) return null;
    return this.issueSession(owner, userAgent);
  }

  passkeyAvailability(): { available: boolean; count: number } {
    return this.passkeys.availability();
  }

  listPasskeys(): PasskeyDto[] {
    return this.passkeys.list();
  }

  startPasskeyRegistration(
    rpID: string,
  ): Promise<{ flowId: string; options: Record<string, unknown> }> {
    return this.passkeys.startRegistration(rpID);
  }

  verifyPasskeyRegistration(
    input: PasskeyRegistrationInput,
  ): Promise<PasskeyDto> {
    return this.passkeys.verifyRegistration(input);
  }

  renamePasskey(id: string, name: string): PasskeyDto {
    return this.passkeys.rename(id, name);
  }

  deletePasskey(id: string): void {
    this.passkeys.delete(id);
  }

  startPasskeyLogin(
    rpID: string,
  ): Promise<{ flowId: string; options: Record<string, unknown> }> {
    return this.passkeys.startLogin(rpID);
  }

  async verifyPasskeyLogin(input: PasskeyLoginInput): Promise<SessionBundle> {
    const owner = await this.passkeys.verifyLogin(input);
    return this.issueSession(owner, input.userAgent);
  }

  private issueSession(owner: OwnerRecord, userAgent?: string): SessionBundle {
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

  validateSession(
    token: string | undefined,
  ): { owner: OwnerRecord; session: SessionRecord } | null {
    if (!token) return null;
    const sessionId = hashSessionToken(token);
    const row = this.db
      .select({ session: sessions, owner: owners })
      .from(sessions)
      .innerJoin(owners, eq(sessions.ownerId, owners.id))
      .where(
        and(
          eq(sessions.id, sessionId),
          eq(owners.id, OWNER_ID),
        ),
      )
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

  listSessions(currentToken?: string): OwnerSessionDto[] {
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

  revokeSessionById(sessionId: string): boolean {
    const result = this.db
      .delete(sessions)
      .where(
        and(eq(sessions.id, sessionId), eq(sessions.ownerId, OWNER_ID)),
      )
      .run();
    this.sessionUserAgents.delete(sessionId);
    return result.changes > 0;
  }

  revokeSession(token: string | undefined): boolean {
    if (!token) return false;
    const sessionId = hashSessionToken(token);
    const result = this.db
      .delete(sessions)
      .where(eq(sessions.id, sessionId))
      .run();
    this.sessionUserAgents.delete(sessionId);
    return result.changes > 0;
  }

  cleanupExpiredSessions(): void {
    this.db
      .delete(sessions)
      .where(lte(sessions.expiresAt, this.nowMs()))
      .run();
  }

  toProfile(owner: OwnerRecord): OwnerProfile {
    return {
      id: owner.id,
      createdAt: new Date(owner.createdAt).toISOString(),
    };
  }
}
