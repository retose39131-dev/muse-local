import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import type {
  WebsiteCredentialCreateRequest,
  WebsiteCredentialDto,
  WebsiteCredentialSummary,
  WebsiteCredentialUpdateRequest,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { websiteCredentials } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { Vault } from "../vault/vault.js";

const VAULT_SCOPE = "website_credential";

type CredentialRow = typeof websiteCredentials.$inferSelect;

function hostFromUrl(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new AppError(400, "INVALID_CREDENTIAL_URL", "Website URL is invalid");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new AppError(
      400,
      "INVALID_CREDENTIAL_URL",
      "Website URL must use http or https",
    );
  }
  return parsed.toString();
}

function requireTrimmedField(raw: string, message: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new AppError(400, "VALIDATION_ERROR", message);
  }
  return trimmed;
}

function requireNonBlankPassword(raw: string): string {
  if (raw.trim().length === 0) {
    throw new AppError(400, "VALIDATION_ERROR", "Password is required");
  }
  return raw;
}

function toDto(row: CredentialRow): WebsiteCredentialDto {
  return {
    id: row.id,
    url: row.url,
    host: hostFromUrl(row.url),
    name: row.name,
    username: row.username,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

function toSummary(row: CredentialRow): WebsiteCredentialSummary {
  const dto = toDto(row);
  return {
    id: dto.id,
    name: dto.name,
    url: dto.url,
    host: dto.host,
    username: dto.username,
  };
}

export class WebsiteCredentialService {
  private readonly db: MuseDatabase;
  private readonly vault: Vault;
  private readonly clock: () => Date;

  constructor(options: {
    db: MuseDatabase;
    vault: Vault;
    clock?: () => Date;
  }) {
    this.db = options.db;
    this.vault = options.vault;
    this.clock = options.clock ?? (() => new Date());
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  private requireRow(id: string): CredentialRow {
    const row = this.db
      .select()
      .from(websiteCredentials)
      .where(eq(websiteCredentials.id, id))
      .get();
    if (!row) {
      throw new AppError(
        404,
        "CREDENTIAL_NOT_FOUND",
        `Website credential ${id} was not found`,
      );
    }
    return row;
  }

  list(): WebsiteCredentialDto[] {
    return this.db
      .select()
      .from(websiteCredentials)
      .orderBy(asc(websiteCredentials.createdAt), asc(websiteCredentials.id))
      .all()
      .map(toDto);
  }

  listSummaries(): WebsiteCredentialSummary[] {
    return this.db
      .select()
      .from(websiteCredentials)
      .orderBy(asc(websiteCredentials.createdAt), asc(websiteCredentials.id))
      .all()
      .map(toSummary);
  }

  get(id: string): WebsiteCredentialDto | null {
    const row = this.db
      .select()
      .from(websiteCredentials)
      .where(eq(websiteCredentials.id, id))
      .get();
    return row ? toDto(row) : null;
  }

  getSummary(id: string): WebsiteCredentialSummary | null {
    const row = this.db
      .select()
      .from(websiteCredentials)
      .where(eq(websiteCredentials.id, id))
      .get();
    return row ? toSummary(row) : null;
  }

  private sealPassword(id: string, password: string) {
    return this.vault.seal(VAULT_SCOPE, id, password);
  }

  private openPassword(row: CredentialRow): string {
    return this.vault.open(VAULT_SCOPE, row.id, {
      ciphertext: row.passwordCiphertext,
      iv: row.passwordIv,
      authTag: row.passwordAuthTag,
      keyVersion: row.passwordKeyVersion,
    });
  }

  create(input: WebsiteCredentialCreateRequest): WebsiteCredentialDto {
    const id = randomUUID();
    const now = this.nowMs();
    const url = normalizeUrl(input.url);
    const name = requireTrimmedField(input.name, "Credential name is required");
    const username = requireTrimmedField(
      input.username,
      "Username is required",
    );
    const password = requireNonBlankPassword(input.password);
    const sealed = this.sealPassword(id, password);
    const row: CredentialRow = {
      id,
      url,
      name,
      username,
      passwordCiphertext: sealed.ciphertext,
      passwordIv: sealed.iv,
      passwordAuthTag: sealed.authTag,
      passwordKeyVersion: sealed.keyVersion,
      createdAt: now,
      updatedAt: now,
    };
    this.db.insert(websiteCredentials).values(row).run();
    return toDto(row);
  }

  update(
    id: string,
    input: WebsiteCredentialUpdateRequest,
  ): WebsiteCredentialDto {
    const existing = this.requireRow(id);
    const now = this.nowMs();
    const nextUrl =
      input.url !== undefined ? normalizeUrl(input.url) : existing.url;
    const nextName =
      input.name !== undefined
        ? requireTrimmedField(input.name, "Credential name is required")
        : existing.name;
    const nextUsername =
      input.username !== undefined
        ? requireTrimmedField(input.username, "Username is required")
        : existing.username;
    let passwordFields = {
      passwordCiphertext: existing.passwordCiphertext,
      passwordIv: existing.passwordIv,
      passwordAuthTag: existing.passwordAuthTag,
      passwordKeyVersion: existing.passwordKeyVersion,
    };
    if (input.password !== undefined) {
      const nextPassword = requireNonBlankPassword(input.password);
      const sealed = this.sealPassword(id, nextPassword);
      passwordFields = {
        passwordCiphertext: sealed.ciphertext,
        passwordIv: sealed.iv,
        passwordAuthTag: sealed.authTag,
        passwordKeyVersion: sealed.keyVersion,
      };
    }
    this.db
      .update(websiteCredentials)
      .set({
        url: nextUrl,
        name: nextName,
        username: nextUsername,
        ...passwordFields,
        updatedAt: now,
      })
      .where(eq(websiteCredentials.id, id))
      .run();
    return this.get(id)!;
  }

  delete(id: string): boolean {
    this.requireRow(id);
    this.db
      .delete(websiteCredentials)
      .where(eq(websiteCredentials.id, id))
      .run();
    return true;
  }

  reveal(id: string): { credentialId: string; password: string } {
    const row = this.requireRow(id);
    return { credentialId: row.id, password: this.openPassword(row) };
  }

  /** Resolves credentials for the browser fill tool without exposing the password to logs. */
  getWebsiteCredentialWithPassword(id: string): {
    summary: WebsiteCredentialSummary;
    password: string;
  } {
    const row = this.requireRow(id);
    return { summary: toSummary(row), password: this.openPassword(row) };
  }
}
