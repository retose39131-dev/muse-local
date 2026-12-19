import { createHash, randomBytes } from "node:crypto";
import { and, eq, lte } from "drizzle-orm";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import type {
  OwnerProfile,
  OwnerSessionDto,
  PasskeyDeviceType,
  PasskeyDto,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { owners, passkeys, sessions } from "../db/schema.js";
import { AppError } from "../errors.js";
import { hashPassword, verifyPassword } from "./password.js";

const OWNER_ID = 1;
const SESSION_TOKEN_BYTES = 32;
export const DEFAULT_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export type OwnerRecord = typeof owners.$inferSelect;
export type SessionRecord = typeof sessions.$inferSelect;
type PasskeyRow = typeof passkeys.$inferSelect;

const PASSKEY_CHALLENGE_TTL_MS = 5 * 60 * 1000;
const PASSKEY_RP_NAME = "Muse Local";
const PASSKEY_USER_ID = "muse-local-owner-1";

interface PasskeyChallenge {
  challenge: string;
  kind: "registration" | "authentication";
  ownerId: number;
  expiresAt: number;
}

function parseTransports(raw: string): string[] {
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

function toPasskeyDto(row: PasskeyRow): PasskeyDto {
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
  private readonly passkeyChallenges = new Map<string, PasskeyChallenge>();
  private readonly sessionUserAgents = new Map<string, string>();

  constructor(db: MuseDatabase, options: AuthServiceOptions = {}) {
    this.db = db;
    this.clock = options.clock ?? (() => new Date());
    this.sessionTtlMs = options.sessionTtlMs ?? DEFAULT_SESSION_TTL_MS;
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

  private prunePasskeyChallenges(nowMs: number): void {
    for (const [flowId, record] of this.passkeyChallenges) {
      if (record.expiresAt <= nowMs) {
        this.passkeyChallenges.delete(flowId);
      }
    }
  }

  private storePasskeyChallenge(
    kind: PasskeyChallenge["kind"],
    challenge: string,
    ownerId: number,
  ): string {
    const now = this.nowMs();
    this.prunePasskeyChallenges(now);
    const flowId = randomBytes(18).toString("base64url");
    this.passkeyChallenges.set(flowId, {
      challenge,
      kind,
      ownerId,
      expiresAt: now + PASSKEY_CHALLENGE_TTL_MS,
    });
    return flowId;
  }

  private consumePasskeyChallenge(
    flowId: string,
    kind: PasskeyChallenge["kind"],
  ): PasskeyChallenge {
    const now = this.nowMs();
    this.prunePasskeyChallenges(now);
    const record = this.passkeyChallenges.get(flowId);
    this.passkeyChallenges.delete(flowId);
    if (!record || record.kind !== kind) {
      throw new AppError(
        400,
        "PASSKEY_CHALLENGE_INVALID",
        "Passkey ceremony challenge is missing, expired or already used",
      );
    }
    return record;
  }

  passkeyAvailability(): { available: boolean; count: number } {
    if (this.getOwner() === undefined) {
      return { available: false, count: 0 };
    }
    const rows = this.db
      .select({ id: passkeys.id })
      .from(passkeys)
      .where(eq(passkeys.ownerId, OWNER_ID))
      .all();
    return { available: rows.length > 0, count: rows.length };
  }

  listPasskeys(): PasskeyDto[] {
    return this.db
      .select()
      .from(passkeys)
      .where(eq(passkeys.ownerId, OWNER_ID))
      .orderBy(passkeys.createdAt, passkeys.id)
      .all()
      .map(toPasskeyDto);
  }

  private getPasskeyRow(id: string): PasskeyRow | undefined {
    return this.db
      .select()
      .from(passkeys)
      .where(and(eq(passkeys.id, id), eq(passkeys.ownerId, OWNER_ID)))
      .get();
  }

  async startPasskeyRegistration(
    rpID: string,
  ): Promise<{ flowId: string; options: Record<string, unknown> }> {
    if (this.getOwner() === undefined) {
      throw new AppError(
        409,
        "SETUP_REQUIRED",
        "Owner setup must be completed before registering a Passkey",
      );
    }
    const existing = this.listPasskeys();
    const options = await generateRegistrationOptions({
      rpName: PASSKEY_RP_NAME,
      rpID,
      userName: "owner",
      userDisplayName: "Owner",
      userID: new TextEncoder().encode(PASSKEY_USER_ID),
      attestationType: "none",
      excludeCredentials: existing.map((passkey) => ({
        id: passkey.id,
        transports: passkey.transports,
      })),
      authenticatorSelection: {
        residentKey: "preferred",
        userVerification: "preferred",
      },
    });
    const flowId = this.storePasskeyChallenge(
      "registration",
      options.challenge,
      OWNER_ID,
    );
    return { flowId, options: options as unknown as Record<string, unknown> };
  }

  async verifyPasskeyRegistration(input: {
    flowId: string;
    response: RegistrationResponseJSON;
    origin: string;
    rpID: string;
    name?: string;
  }): Promise<PasskeyDto> {
    const challenge = this.consumePasskeyChallenge(
      input.flowId,
      "registration",
    );
    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response: input.response,
        expectedChallenge: challenge.challenge,
        expectedOrigin: input.origin,
        expectedRPID: input.rpID,
        requireUserPresence: true,
        requireUserVerification: false,
      });
    } catch (error) {
      throw new AppError(
        400,
        "PASSKEY_VERIFICATION_FAILED",
        error instanceof Error
          ? `Passkey registration could not be verified: ${error.message}`
          : "Passkey registration could not be verified",
      );
    }
    if (!verification.verified || !verification.registrationInfo) {
      throw new AppError(
        400,
        "PASSKEY_VERIFICATION_FAILED",
        "Passkey registration could not be verified",
      );
    }
    const credential = verification.registrationInfo.credential;
    if (this.getPasskeyRow(credential.id)) {
      throw new AppError(
        409,
        "PASSKEY_EXISTS",
        "A Passkey with this credential already exists",
      );
    }
    const now = this.nowMs();
    const count = this.listPasskeys().length;
    const requestedName = input.name?.trim();
    const row: PasskeyRow = {
      id: credential.id,
      ownerId: OWNER_ID,
      name: requestedName || `Passkey ${count + 1}`,
      publicKey: Buffer.from(credential.publicKey).toString("base64url"),
      counter: credential.counter ?? 0,
      transports: JSON.stringify(credential.transports ?? []),
      deviceType: verification.registrationInfo.credentialDeviceType,
      backedUp: verification.registrationInfo.credentialBackedUp,
      createdAt: now,
      lastUsedAt: null,
    };
    try {
      this.db.insert(passkeys).values(row).run();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/UNIQUE|PRIMARY KEY/i.test(message)) {
        throw new AppError(
          409,
          "PASSKEY_EXISTS",
          "A Passkey with this credential already exists",
        );
      }
      throw error;
    }
    return toPasskeyDto(row);
  }

  renamePasskey(id: string, name: string): PasskeyDto {
    const existing = this.getPasskeyRow(id);
    if (!existing) {
      throw new AppError(404, "PASSKEY_NOT_FOUND", "Passkey was not found");
    }
    const trimmed = name.trim();
    if (!trimmed) {
      throw new AppError(400, "VALIDATION_ERROR", "Passkey name is required");
    }
    this.db
      .update(passkeys)
      .set({ name: trimmed })
      .where(eq(passkeys.id, id))
      .run();
    return toPasskeyDto({ ...existing, name: trimmed });
  }

  deletePasskey(id: string): void {
    const result = this.db
      .delete(passkeys)
      .where(and(eq(passkeys.id, id), eq(passkeys.ownerId, OWNER_ID)))
      .run();
    if (result.changes === 0) {
      throw new AppError(404, "PASSKEY_NOT_FOUND", "Passkey was not found");
    }
  }

  async startPasskeyLogin(
    rpID: string,
  ): Promise<{ flowId: string; options: Record<string, unknown> }> {
    if (this.getOwner() === undefined) {
      throw new AppError(
        409,
        "SETUP_REQUIRED",
        "Owner setup must be completed before logging in",
      );
    }
    const existing = this.listPasskeys();
    if (existing.length === 0) {
      throw new AppError(
        409,
        "NO_PASSKEYS",
        "No Passkey is registered for this Owner yet",
      );
    }
    const options = await generateAuthenticationOptions({
      rpID,
      allowCredentials: existing.map((passkey) => ({
        id: passkey.id,
        transports: passkey.transports,
      })),
      userVerification: "preferred",
    });
    const flowId = this.storePasskeyChallenge(
      "authentication",
      options.challenge,
      OWNER_ID,
    );
    return { flowId, options: options as unknown as Record<string, unknown> };
  }

  async verifyPasskeyLogin(input: {
    flowId: string;
    response: AuthenticationResponseJSON;
    origin: string;
    rpID: string;
    userAgent?: string;
  }): Promise<SessionBundle> {
    const challenge = this.consumePasskeyChallenge(
      input.flowId,
      "authentication",
    );
    const owner = this.getOwner();
    if (!owner) {
      throw new AppError(409, "SETUP_REQUIRED", "Owner setup is required");
    }
    const row = this.getPasskeyRow(input.response.id);
    if (!row) {
      throw new AppError(
        401,
        "PASSKEY_AUTH_FAILED",
        "Unknown Passkey credential",
      );
    }
    let verification;
    try {
      verification = await verifyAuthenticationResponse({
        response: input.response,
        expectedChallenge: challenge.challenge,
        expectedOrigin: input.origin,
        expectedRPID: input.rpID,
        credential: {
          id: row.id,
          publicKey: new Uint8Array(Buffer.from(row.publicKey, "base64url")),
          counter: row.counter,
          transports: parseTransports(row.transports),
        },
        requireUserVerification: false,
      });
    } catch (error) {
      throw new AppError(
        401,
        "PASSKEY_AUTH_FAILED",
        error instanceof Error
          ? `Passkey login could not be verified: ${error.message}`
          : "Passkey login could not be verified",
      );
    }
    if (!verification.verified) {
      throw new AppError(
        401,
        "PASSKEY_AUTH_FAILED",
        "Passkey login could not be verified",
      );
    }
    const now = this.nowMs();
    this.db
      .update(passkeys)
      .set({
        counter: verification.authenticationInfo.newCounter,
        lastUsedAt: now,
        deviceType: verification.authenticationInfo.credentialDeviceType,
        backedUp: verification.authenticationInfo.credentialBackedUp,
      })
      .where(eq(passkeys.id, row.id))
      .run();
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
