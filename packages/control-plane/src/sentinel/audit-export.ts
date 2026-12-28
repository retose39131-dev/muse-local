import type {
  AuditLogEntryDto,
  AuditLogListResponse,
} from "@muse/shared";

export const AUDIT_EXPORT_FORMATS = ["json", "csv"] as const;
export type AuditExportFormat = (typeof AUDIT_EXPORT_FORMATS)[number];

const CSV_HEADER = [
  "id",
  "createdAt",
  "decision",
  "source",
  "actionKind",
  "target",
  "method",
  "path",
  "reasonCode",
  "reason",
  "policyName",
  "runId",
  "approvalId",
  "approvalStatus",
] as const;

const CSV_FORMULA_TRIGGER = /^(?:[\t\r\n]|[\s\u0000-\u001f]*[=+\-@])/;

export function sanitizeCsvCell(value: unknown): string {
  const raw =
    value === null || value === undefined
      ? ""
      : typeof value === "string"
        ? value
        : String(value);
  const neutralized = CSV_FORMULA_TRIGGER.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(neutralized)) {
    return `"${neutralized.replaceAll('"', '""')}"`;
  }
  return neutralized;
}

export function serializeAuditExportCsv(
  entries: readonly AuditLogEntryDto[],
): string {
  const rows: string[] = [CSV_HEADER.join(",")];
  for (const entry of entries) {
    rows.push(
      [
        entry.id,
        entry.createdAt,
        entry.decision,
        entry.source,
        entry.actionKind,
        entry.target,
        entry.method,
        entry.path,
        entry.reasonCode,
        entry.reason,
        entry.policyName,
        entry.runId,
        entry.approvalId,
        entry.approvalStatus,
      ]
        .map(sanitizeCsvCell)
        .join(","),
    );
  }
  return rows.join("\n");
}

export function serializeAuditExportJson(
  payload: AuditLogListResponse,
): string {
  return JSON.stringify(payload, null, 2);
}
