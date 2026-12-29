import { and, eq } from "drizzle-orm";
import type {
  AuthenticationResponseJSON,
  RegistrationResponseJSON,
} from "@simplewebauthn/server";
import type { PasskeyDto } from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { owners, passkeys } from "../db/schema.js";
import { AppError } from "../errors.js";
import {
  PasskeyChallengeStore,
  toPasskeyDto,
  type PasskeyRow,
} from "./passkey-challenges.js";
import {
  createAuthenticationChallengeOptions,
  createRegistrationChallengeOptions,
  verifyPasskeyAuthenticationPayload,
  verifyPasskeyRegistrationPayload,
} from "./passkey-webauthn.js";

type OwnerRecord = typeof owners.$inferSelect;

const OWNER_ID = 1;

export interface PasskeyServiceDependencies {
  db: MuseDatabase;
  clock: () => Date;
  getOwner: () => OwnerRecord | undefined;
}

export interface PasskeyRegistrationInput {
  flowId: string;
  response: RegistrationResponseJSON;
  origin: string;
  rpID: string;
  name?: string;
}

export interface PasskeyLoginInput {
  flowId: string;
  response: AuthenticationResponseJSON;
  origin: string;
  rpID: string;
  userAgent?: string;
}

export class PasskeyService {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;
  private readonly getOwner: () => OwnerRecord | undefined;
  private readonly challenges: PasskeyChallengeStore;

  constructor(dependencies: PasskeyServiceDependencies) {
    this.db = dependencies.db;
    this.clock = dependencies.clock;
    this.getOwner = dependencies.getOwner;
    this.challenges = new PasskeyChallengeStore(dependencies.clock);
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  availability(): { available: boolean; count: number } {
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

  list(): PasskeyDto[] {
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

  async startRegistration(
    rpID: string,
  ): Promise<{ flowId: string; options: Record<string, unknown> }> {
    if (this.getOwner() === undefined) {
      throw new AppError(
        409,
        "SETUP_REQUIRED",
        "Owner setup must be completed before registering a Passkey",
      );
    }
    const options = await createRegistrationChallengeOptions(rpID, this.list());
    const flowId = this.challenges.store(
      "registration",
      options.challenge,
      OWNER_ID,
    );
    return { flowId, options: options as unknown as Record<string, unknown> };
  }

  async verifyRegistration(
    input: PasskeyRegistrationInput,
  ): Promise<PasskeyDto> {
    const challenge = this.challenges.consume(input.flowId, "registration", OWNER_ID);
    const registrationInfo = await verifyPasskeyRegistrationPayload({
      response: input.response,
      expectedChallenge: challenge.challenge,
      expectedOrigin: input.origin,
      expectedRPID: input.rpID,
    });
    const credential = registrationInfo.credential;
    if (this.getPasskeyRow(credential.id)) {
      throw new AppError(
        409,
        "PASSKEY_EXISTS",
        "A Passkey with this credential already exists",
      );
    }
    const now = this.nowMs();
    const count = this.list().length;
    const requestedName = input.name?.trim();
    const row: PasskeyRow = {
      id: credential.id,
      ownerId: OWNER_ID,
      name: requestedName || `Passkey ${count + 1}`,
      publicKey: Buffer.from(credential.publicKey).toString("base64url"),
      counter: credential.counter ?? 0,
      transports: JSON.stringify(credential.transports ?? []),
      deviceType: registrationInfo.credentialDeviceType,
      backedUp: registrationInfo.credentialBackedUp,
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

  rename(id: string, name: string): PasskeyDto {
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

  delete(id: string): void {
    const result = this.db
      .delete(passkeys)
      .where(and(eq(passkeys.id, id), eq(passkeys.ownerId, OWNER_ID)))
      .run();
    if (result.changes === 0) {
      throw new AppError(404, "PASSKEY_NOT_FOUND", "Passkey was not found");
    }
  }

  async startLogin(
    rpID: string,
  ): Promise<{ flowId: string; options: Record<string, unknown> }> {
    if (this.getOwner() === undefined) {
      throw new AppError(
        409,
        "SETUP_REQUIRED",
        "Owner setup must be completed before logging in",
      );
    }
    const existing = this.list();
    if (existing.length === 0) {
      throw new AppError(
        409,
        "NO_PASSKEYS",
        "No Passkey is registered for this Owner yet",
      );
    }
    const options = await createAuthenticationChallengeOptions(rpID, existing);
    const flowId = this.challenges.store(
      "authentication",
      options.challenge,
      OWNER_ID,
    );
    return { flowId, options: options as unknown as Record<string, unknown> };
  }

  async verifyLogin(input: PasskeyLoginInput): Promise<OwnerRecord> {
    const challenge = this.challenges.consume(input.flowId, "authentication", OWNER_ID);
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
    const authenticationInfo = await verifyPasskeyAuthenticationPayload({
      response: input.response,
      expectedChallenge: challenge.challenge,
      expectedOrigin: input.origin,
      expectedRPID: input.rpID,
      row,
    });
    const now = this.nowMs();
    this.db
      .update(passkeys)
      .set({
        counter: authenticationInfo.newCounter,
        lastUsedAt: now,
        deviceType: authenticationInfo.credentialDeviceType,
        backedUp: authenticationInfo.credentialBackedUp,
      })
      .where(eq(passkeys.id, row.id))
      .run();
    return owner;
  }
}
