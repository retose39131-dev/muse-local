import { eq } from "drizzle-orm";
import type {
  OwnerProfile,
  OwnerSessionDto,
  PasskeyDto,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { owners } from "../db/schema.js";
import { hashPassword, verifyPassword } from "./password.js";
import {
  PasskeyService,
  type PasskeyLoginInput,
  type PasskeyRegistrationInput,
} from "./passkey-service.js";
import {
  OwnerSessionStore,
  type OwnerRecord,
  type SessionBundle,
  type SessionRecord,
} from "./session-store.js";

const OWNER_ID = 1;
export const DEFAULT_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export type { OwnerRecord, SessionBundle, SessionRecord };

export class AlreadySetupError extends Error {
  constructor() {
    super("Owner setup has already been completed");
    this.name = "AlreadySetupError";
  }
}

export interface AuthServiceOptions {
  clock?: () => Date;
  sessionTtlMs?: number;
}

export class AuthService {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;
  private readonly sessionTtlMs: number;
  private readonly passkeys: PasskeyService;
  private readonly sessionStore: OwnerSessionStore;

  constructor(db: MuseDatabase, options: AuthServiceOptions = {}) {
    this.db = db;
    this.clock = options.clock ?? (() => new Date());
    this.sessionTtlMs = options.sessionTtlMs ?? DEFAULT_SESSION_TTL_MS;
    this.sessionStore = new OwnerSessionStore({
      db,
      clock: this.clock,
      sessionTtlMs: this.sessionTtlMs,
    });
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

    return this.sessionStore.issue(owner, userAgent);
  }

  login(password: string, userAgent?: string): SessionBundle | null {
    const owner = this.getOwner();
    if (!owner) return null;
    if (!verifyPassword(password, owner.passwordHash)) return null;
    return this.sessionStore.issue(owner, userAgent);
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
    return this.sessionStore.issue(owner, input.userAgent);
  }

  validateSession(
    token: string | undefined,
  ): { owner: OwnerRecord; session: SessionRecord } | null {
    return this.sessionStore.validate(token);
  }

  listSessions(currentToken?: string): OwnerSessionDto[] {
    return this.sessionStore.list(currentToken);
  }

  isCurrentSession(sessionId: string, token: string | undefined): boolean {
    return this.sessionStore.isCurrent(sessionId, token);
  }

  revokeSessionById(sessionId: string): boolean {
    return this.sessionStore.revokeById(sessionId);
  }

  revokeSession(token: string | undefined): boolean {
    return this.sessionStore.revokeByToken(token);
  }

  revokeOtherSessions(currentToken: string): number {
    return this.sessionStore.revokeOthers(currentToken);
  }

  cleanupExpiredSessions(): void {
    this.sessionStore.cleanupExpired();
  }

  toProfile(owner: OwnerRecord): OwnerProfile {
    return {
      id: owner.id,
      createdAt: new Date(owner.createdAt).toISOString(),
    };
  }
}
