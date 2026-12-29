import type { Context, Hono } from "hono";
import {
  AUDIT_SOURCES,
  POLICY_EFFECTS,
  SENTINEL_REASON_CODES,
  sentinelSimulateRequestSchema,
  type AuditLogListResponse,
  type AuditSource,
  type PolicyEffect,
  type SentinelReasonCode,
  type SentinelSimulateResponse,
} from "@muse/shared";
import {
  AUDIT_EXPORT_FORMATS,
  serializeAuditExportCsv,
  serializeAuditExportJson,
  type AuditExportFormat,
} from "../../sentinel/audit-export.js";
import type { AuditQuery } from "../../sentinel/audit-service.js";
import type { SentinelService } from "../../sentinel/service.js";
import { apiError, readValidatedBody, type MuseAppEnv } from "../context.js";
import { registerNoStorePaths } from "../no-store.js";

export interface SentinelAuditRouteDeps {
  sentinel: SentinelService;
}

type AuditQueryParseResult =
  | { ok: true; query: AuditQuery }
  | { ok: false; response: Response };

function parseAuditQuery(
  c: Context<MuseAppEnv>,
  options: { maxLimit: number },
): AuditQueryParseResult {
  const parseTime = (raw: string | undefined): number | undefined | "invalid" => {
    if (!raw) return undefined;
    const numeric = Number(raw);
    if (Number.isFinite(numeric) && raw.trim() !== "") return numeric;
    const parsed = Date.parse(raw);
    return Number.isNaN(parsed) ? "invalid" : parsed;
  };
  const from = parseTime(c.req.query("from"));
  const to = parseTime(c.req.query("to"));
  if (from === "invalid" || to === "invalid") {
    return {
      ok: false,
      response: apiError(
        c,
        400,
        "VALIDATION_ERROR",
        "from and to must be valid timestamps",
      ),
    };
  }
  const decisionRaw = c.req.query("decision");
  let decision: PolicyEffect | undefined;
  if (decisionRaw) {
    if (!(POLICY_EFFECTS as readonly string[]).includes(decisionRaw)) {
      return {
        ok: false,
        response: apiError(
          c,
          400,
          "VALIDATION_ERROR",
          `Unsupported audit decision: ${decisionRaw}`,
        ),
      };
    }
    decision = decisionRaw as PolicyEffect;
  }
  const sourceRaw = c.req.query("source");
  let source: AuditSource | undefined;
  if (sourceRaw) {
    if (!(AUDIT_SOURCES as readonly string[]).includes(sourceRaw)) {
      return {
        ok: false,
        response: apiError(
          c,
          400,
          "VALIDATION_ERROR",
          `Unsupported audit source: ${sourceRaw}`,
        ),
      };
    }
    source = sourceRaw as AuditSource;
  }
  const reasonCodeRaw = c.req.query("reasonCode");
  let reasonCode: SentinelReasonCode | undefined;
  if (reasonCodeRaw) {
    if (!(SENTINEL_REASON_CODES as readonly string[]).includes(reasonCodeRaw)) {
      return {
        ok: false,
        response: apiError(
          c,
          400,
          "VALIDATION_ERROR",
          `Unsupported audit reasonCode: ${reasonCodeRaw}`,
        ),
      };
    }
    reasonCode = reasonCodeRaw as SentinelReasonCode;
  }
  const limitRaw = c.req.query("limit");
  const offsetRaw = c.req.query("offset");
  const limitValid = limitRaw === undefined || /^\d+$/.test(limitRaw);
  const offsetValid = offsetRaw === undefined || /^\d+$/.test(offsetRaw);
  const limit =
    limitRaw !== undefined && limitValid ? Number(limitRaw) : undefined;
  const offset =
    offsetRaw !== undefined && offsetValid ? Number(offsetRaw) : undefined;
  if (
    !limitValid ||
    !offsetValid ||
    (limit !== undefined &&
      (!Number.isInteger(limit) || limit < 1 || limit > options.maxLimit)) ||
    (offset !== undefined && (!Number.isInteger(offset) || offset < 0))
  ) {
    return {
      ok: false,
      response: apiError(
        c,
        400,
        "VALIDATION_ERROR",
        `limit must be an integer between 1 and ${options.maxLimit} and offset must be a non-negative integer`,
      ),
    };
  }
  return {
    ok: true,
    query: {
      from,
      to,
      runId: c.req.query("runId") || undefined,
      target: c.req.query("target") || undefined,
      decision,
      source,
      reasonCode,
      threadId: c.req.query("threadId") || undefined,
      limit,
      offset,
    },
  };
}

export function registerSentinelAuditRoutes(
  app: Hono<MuseAppEnv>,
  deps: SentinelAuditRouteDeps,
): void {
  const { sentinel } = deps;

  registerNoStorePaths(app, [
    "/api/sentinel/audit",
    "/api/sentinel/audit/*",
    "/api/sentinel/simulate",
  ]);

  app.post("/api/sentinel/simulate", async (c) => {
    const parsed = await readValidatedBody(c, sentinelSimulateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: SentinelSimulateResponse = sentinel.simulate(parsed.data);
    return c.json(body, 200);
  });

  app.get("/api/sentinel/audit", (c) => {
    const parsed = parseAuditQuery(c, { maxLimit: 200 });
    if (!parsed.ok) return parsed.response;
    const body: AuditLogListResponse = sentinel.listAudit(parsed.query);
    return c.json(body, 200);
  });

  app.get("/api/sentinel/audit/export", (c) => {
    const formatRaw = c.req.query("format");
    let format: AuditExportFormat = "json";
    if (formatRaw) {
      if (!(AUDIT_EXPORT_FORMATS as readonly string[]).includes(formatRaw)) {
        return apiError(
          c,
          400,
          "VALIDATION_ERROR",
          `Unsupported audit export format: ${formatRaw}`,
        );
      }
      format = formatRaw as AuditExportFormat;
    }
    const parsed = parseAuditQuery(c, { maxLimit: 1000 });
    if (!parsed.ok) return parsed.response;
    const payload = sentinel.exportAudit(parsed.query);
    const offset = parsed.query.offset ?? 0;
    const truncated = offset + payload.entries.length < payload.total;
    const body =
      format === "csv"
        ? serializeAuditExportCsv(payload.entries)
        : serializeAuditExportJson(payload);
    const contentType =
      format === "csv"
        ? "text/csv; charset=utf-8"
        : "application/json; charset=utf-8";
    return c.body(body, 200, {
      "content-type": contentType,
      "content-disposition": `attachment; filename="sentinel-audit-export.${format}"`,
      "cache-control": "no-store",
      "x-audit-total": String(payload.total),
      "x-audit-truncated": String(truncated),
    });
  });
}
