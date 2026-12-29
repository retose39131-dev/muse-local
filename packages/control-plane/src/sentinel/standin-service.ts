import { createHash, randomBytes, randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import type {
  StandInTokenCreateRequest,
  StandInTokenCreatedDto,
  StandInTokenDto,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { sentinelStandInTokens } from "../db/schema.js";
import { AppError } from "../errors.js";
import { normalizeHostPattern } from "./host-match.js";

type StandInRow = typeof sentinelStandInTokens.$inferSelect;

export const STANDIN_TOKEN_PREFIX = "muse_st_";
export const STANDIN_TOKEN_PATTERN = /muse_st_[A-Za-z0-9_-]{16,}/g;

export interface StandInTokenRecord {
  id: string;
  label: string;
  tokenPrefix: string;
  allowedHosts: string[];
  allowedMethods: string[] | null;
  vaultScope: string;
  vaultName: string;
  createdAt: string;
}

function parseJsonStringArray(raw: string | null): string[] | null {
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const values = parsed.filter((item): item is string => typeof item === "string");
    return values;
  } catch {
    return null;
  }
}

function toDto(row: StandInRow): StandInTokenDto {
  return {
    id: row.id,
    label: row.label,
    tokenPrefix: row.tokenPrefix,
    allowedHosts: parseJsonStringArray(row.allowedHosts) ?? [],
    allowedMethods: parseJsonStringArray(row.allowedMethods),
    vaultScope: row.vaultScope,
    vaultName: row.vaultName,
    createdAt: new Date(row.createdAt).toISOString(),
  };
}

function toRecord(row: StandInRow): StandInTokenRecord {
  return {
    ...toDto(row),
  };
}

function requireTrimmedField(raw: string, message: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new AppError(400, "VALIDATION_ERROR", message);
  }
  return trimmed;
}

function normalizeHostListOrThrow(rawHosts: readonly string[]): string[] {
  const normalized: string[] = [];
  for (const raw of rawHosts) {
    try {
      const host = normalizeHostPattern(raw);
      if (!normalized.includes(host)) normalized.push(host);
    } catch (error) {
      throw new AppError(
        400,
        "INVALID_STANDIN_HOST",
        error instanceof Error ? error.message : String(error),
      );
    }
  }
  if (normalized.length === 0) {
    throw new AppError(
      400,
      "INVALID_STANDIN_HOST",
      "At least one allowed host is required",
    );
  }
  return normalized;
}

function normalizeMethods(rawMethods: readonly string[] | undefined): string[] | null {
  if (!rawMethods || rawMethods.length === 0) return null;
  const methods = rawMethods.map((method) => {
    const normalized = method.trim().toUpperCase();
    if (!/^[A-Z]+$/.test(normalized)) {
      throw new AppError(
        400,
        "INVALID_STANDIN_METHOD",
        `Invalid HTTP method: ${method}`,
      );
    }
    return normalized;
  });
  return [...new Set(methods)];
}

export function hashStandInToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export class StandInTokenService {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;

  constructor(db: MuseDatabase, options: { clock?: () => Date } = {}) {
    this.db = db;
    this.clock = options.clock ?? (() => new Date());
  }

  list(): StandInTokenDto[] {
    return this.db
      .select()
      .from(sentinelStandInTokens)
      .orderBy(
        asc(sentinelStandInTokens.createdAt),
        asc(sentinelStandInTokens.id),
      )
      .all()
      .map(toDto);
  }

  get(id: string): StandInTokenDto | null {
    const row = this.db
      .select()
      .from(sentinelStandInTokens)
      .where(eq(sentinelStandInTokens.id, id))
      .get();
    return row ? toDto(row) : null;
  }

  create(input: StandInTokenCreateRequest): StandInTokenCreatedDto {
    const label = requireTrimmedField(input.label, "Label is required");
    const vaultScope = requireTrimmedField(
      input.vaultScope,
      "Vault scope is required",
    );
    const vaultName = requireTrimmedField(
      input.vaultName,
      "Vault secret name is required",
    );
    const allowedHosts = normalizeHostListOrThrow(input.allowedHosts);
    const allowedMethods = normalizeMethods(input.allowedMethods);
    const token = `${STANDIN_TOKEN_PREFIX}${randomBytes(24).toString("base64url")}`;
    const tokenHash = hashStandInToken(token);
    const tokenPrefix = token.slice(0, STANDIN_TOKEN_PREFIX.length + 6);
    const row: StandInRow = {
      id: randomUUID(),
      label,
      tokenHash,
      tokenPrefix,
      allowedHosts: JSON.stringify(allowedHosts),
      allowedMethods: allowedMethods ? JSON.stringify(allowedMethods) : null,
      vaultScope,
      vaultName,
      createdAt: this.clock().getTime(),
    };
    this.db.insert(sentinelStandInTokens).values(row).run();
    return { ...toDto(row), token };
  }

  delete(id: string): void {
    const result = this.db
      .delete(sentinelStandInTokens)
      .where(eq(sentinelStandInTokens.id, id))
      .run();
    if (result.changes === 0) {
      throw new AppError(
        404,
        "STANDIN_TOKEN_NOT_FOUND",
        `Stand-in Token ${id} was not found`,
      );
    }
  }

  findByToken(token: string): StandInTokenRecord | null {
    const tokenHash = hashStandInToken(token);
    const row = this.db
      .select()
      .from(sentinelStandInTokens)
      .where(eq(sentinelStandInTokens.tokenHash, tokenHash))
      .get();
    return row ? toRecord(row) : null;
  }
}
