import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import type {
  PassthroughDomainCreateRequest,
  PassthroughDomainDto,
  PassthroughDomainUpdateRequest,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { sentinelPassthroughDomains } from "../db/schema.js";
import { AppError } from "../errors.js";
import { hostMatchesAny, normalizeHostPattern } from "./host-match.js";

type PassthroughRow = typeof sentinelPassthroughDomains.$inferSelect;

function toDto(row: PassthroughRow): PassthroughDomainDto {
  return {
    id: row.id,
    domain: row.domain,
    description: row.description,
    enabled: row.enabled,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

function normalizePatternOrThrow(raw: string): string {
  try {
    return normalizeHostPattern(raw);
  } catch (error) {
    throw new AppError(
      400,
      "INVALID_PASSTHROUGH_DOMAIN",
      error instanceof Error ? error.message : String(error),
    );
  }
}

export class PassthroughService {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;

  constructor(db: MuseDatabase, options: { clock?: () => Date } = {}) {
    this.db = db;
    this.clock = options.clock ?? (() => new Date());
  }

  list(): PassthroughDomainDto[] {
    return this.db
      .select()
      .from(sentinelPassthroughDomains)
      .orderBy(
        asc(sentinelPassthroughDomains.domain),
        asc(sentinelPassthroughDomains.id),
      )
      .all()
      .map(toDto);
  }

  get(id: string): PassthroughDomainDto | null {
    const row = this.db
      .select()
      .from(sentinelPassthroughDomains)
      .where(eq(sentinelPassthroughDomains.id, id))
      .get();
    return row ? toDto(row) : null;
  }

  isPassthrough(host: string): boolean {
    const enabled = this.db
      .select({ domain: sentinelPassthroughDomains.domain })
      .from(sentinelPassthroughDomains)
      .where(eq(sentinelPassthroughDomains.enabled, true))
      .all()
      .map((row) => row.domain);
    return hostMatchesAny(host, enabled);
  }

  create(input: PassthroughDomainCreateRequest): PassthroughDomainDto {
    const domain = normalizePatternOrThrow(input.domain);
    const existing = this.db
      .select()
      .from(sentinelPassthroughDomains)
      .where(eq(sentinelPassthroughDomains.domain, domain))
      .get();
    if (existing) {
      throw new AppError(
        409,
        "PASSTHROUGH_DOMAIN_EXISTS",
        `Passthrough domain ${domain} already exists`,
      );
    }
    const now = this.clock().getTime();
    const row: PassthroughRow = {
      id: randomUUID(),
      domain,
      description: input.description?.trim() ? input.description.trim() : null,
      enabled: input.enabled ?? true,
      createdAt: now,
      updatedAt: now,
    };
    this.db.insert(sentinelPassthroughDomains).values(row).run();
    return toDto(row);
  }

  update(id: string, input: PassthroughDomainUpdateRequest): PassthroughDomainDto {
    const existing = this.get(id);
    if (!existing) {
      throw new AppError(
        404,
        "PASSTHROUGH_DOMAIN_NOT_FOUND",
        `Passthrough domain ${id} was not found`,
      );
    }
    const nextDomain =
      input.domain !== undefined
        ? normalizePatternOrThrow(input.domain)
        : existing.domain;
    if (nextDomain !== existing.domain) {
      const duplicate = this.db
        .select()
        .from(sentinelPassthroughDomains)
        .where(eq(sentinelPassthroughDomains.domain, nextDomain))
        .get();
      if (duplicate) {
        throw new AppError(
          409,
          "PASSTHROUGH_DOMAIN_EXISTS",
          `Passthrough domain ${nextDomain} already exists`,
        );
      }
    }
    const now = this.clock().getTime();
    this.db
      .update(sentinelPassthroughDomains)
      .set({
        domain: nextDomain,
        description:
          input.description !== undefined
            ? input.description?.trim()
              ? input.description.trim()
              : null
            : existing.description,
        enabled: input.enabled ?? existing.enabled,
        updatedAt: now,
      })
      .where(eq(sentinelPassthroughDomains.id, id))
      .run();
    return this.get(id)!;
  }

  delete(id: string): void {
    const result = this.db
      .delete(sentinelPassthroughDomains)
      .where(eq(sentinelPassthroughDomains.id, id))
      .run();
    if (result.changes === 0) {
      throw new AppError(
        404,
        "PASSTHROUGH_DOMAIN_NOT_FOUND",
        `Passthrough domain ${id} was not found`,
      );
    }
  }
}
