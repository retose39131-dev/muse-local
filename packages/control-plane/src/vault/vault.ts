import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import type { MuseDatabase } from "../db/client.js";
import { vaultSecrets } from "../db/schema.js";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;
const KEY_LENGTH = 32;
const KEY_VERSION = 1;

export interface SealedSecret {
  ciphertext: string;
  iv: string;
  authTag: string;
  keyVersion: number;
}

export interface SealedSecretInput {
  ciphertext: string;
  iv: string;
  authTag: string;
  keyVersion?: number;
}

export class VaultDecryptionError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "VaultDecryptionError";
  }
}

export class Vault {
  private readonly key: Buffer;
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;

  constructor(
    db: MuseDatabase,
    masterKey: Buffer,
    options: { clock?: () => Date } = {},
  ) {
    if (masterKey.length !== KEY_LENGTH) {
      throw new Error("Vault master key must be exactly 32 bytes");
    }
    this.db = db;
    this.key = Buffer.from(masterKey);
    this.clock = options.clock ?? (() => new Date());
  }

  private aad(scope: string, name: string, keyVersion: number): Buffer {
    return Buffer.from(
      `muse-vault:v${keyVersion}:${scope}\u0000${name}`,
      "utf8",
    );
  }

  seal(scope: string, name: string, value: string): SealedSecret {
    const iv = randomBytes(IV_LENGTH);
    const cipher = createCipheriv(ALGORITHM, this.key, iv, {
      authTagLength: AUTH_TAG_LENGTH,
    });
    cipher.setAAD(this.aad(scope, name, KEY_VERSION));
    const ciphertext = Buffer.concat([
      cipher.update(value, "utf8"),
      cipher.final(),
    ]);
    return {
      ciphertext: ciphertext.toString("base64"),
      iv: iv.toString("base64"),
      authTag: cipher.getAuthTag().toString("base64"),
      keyVersion: KEY_VERSION,
    };
  }

  open(scope: string, name: string, sealed: SealedSecretInput): string {
    try {
      const keyVersion = sealed.keyVersion ?? KEY_VERSION;
      const decipher = createDecipheriv(
        ALGORITHM,
        this.key,
        Buffer.from(sealed.iv, "base64"),
        { authTagLength: AUTH_TAG_LENGTH },
      );
      decipher.setAAD(this.aad(scope, name, keyVersion));
      decipher.setAuthTag(Buffer.from(sealed.authTag, "base64"));
      const plaintext = Buffer.concat([
        decipher.update(Buffer.from(sealed.ciphertext, "base64")),
        decipher.final(),
      ]);
      return plaintext.toString("utf8");
    } catch (error) {
      throw new VaultDecryptionError(
        `Unable to decrypt sealed secret "${scope}/${name}"`,
        { cause: error },
      );
    }
  }

  putSecret(scope: string, name: string, value: string): void {
    const trimmedScope = scope.trim();
    const trimmedName = name.trim();
    if (!trimmedScope || !trimmedName) {
      throw new Error("Vault secret scope and name must be non-empty");
    }
    const sealed = this.seal(trimmedScope, trimmedName, value);
    const now = this.clock().getTime();
    this.db
      .insert(vaultSecrets)
      .values({
        scope: trimmedScope,
        name: trimmedName,
        ciphertext: sealed.ciphertext,
        iv: sealed.iv,
        authTag: sealed.authTag,
        keyVersion: sealed.keyVersion,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [vaultSecrets.scope, vaultSecrets.name],
        set: {
          ciphertext: sealed.ciphertext,
          iv: sealed.iv,
          authTag: sealed.authTag,
          keyVersion: sealed.keyVersion,
          updatedAt: now,
        },
      })
      .run();
  }

  getSecret(scope: string, name: string): string | null {
    const row = this.db
      .select()
      .from(vaultSecrets)
      .where(
        and(
          eq(vaultSecrets.scope, scope.trim()),
          eq(vaultSecrets.name, name.trim()),
        ),
      )
      .get();
    if (!row) return null;
    try {
      return this.open(row.scope, row.name, {
        ciphertext: row.ciphertext,
        iv: row.iv,
        authTag: row.authTag,
        keyVersion: row.keyVersion,
      });
    } catch (error) {
      if (error instanceof VaultDecryptionError) {
        throw new VaultDecryptionError(
          `Unable to decrypt Vault secret "${row.scope}/${row.name}"`,
          { cause: error.cause ?? error },
        );
      }
      throw error;
    }
  }

  deleteSecret(scope: string, name: string): boolean {
    const result = this.db
      .delete(vaultSecrets)
      .where(
        and(
          eq(vaultSecrets.scope, scope.trim()),
          eq(vaultSecrets.name, name.trim()),
        ),
      )
      .run();
    return result.changes > 0;
  }

  listSecretNames(scope: string): string[] {
    return this.db
      .select({ name: vaultSecrets.name })
      .from(vaultSecrets)
      .where(eq(vaultSecrets.scope, scope.trim()))
      .orderBy(asc(vaultSecrets.name))
      .all()
      .map((row) => row.name);
  }
}
