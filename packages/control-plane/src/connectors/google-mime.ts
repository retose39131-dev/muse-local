import type { EmailRedactionSummary } from "../sentinel/email-filter.js";
import { asRecord, asString } from "./google-transport.js";

export interface GmailMessageSummary {
  id: string;
  threadId: string | null;
  subject: string | null;
  from: string | null;
  date: string | null;
  snippet: string | null;
  labelIds: string[];
  redactions?: EmailRedactionSummary;
}

export interface GmailMessageDetail extends GmailMessageSummary {
  to: string | null;
  cc: string | null;
  body: string;
}

export interface GmailMessagePayloadInput {
  to: string;
  subject: string;
  body: string;
  cc?: string;
  bcc?: string;
}

export interface CalendarEventSummary {
  id: string | null;
  summary: string | null;
  status: string | null;
  htmlLink: string | null;
  description: string | null;
  location: string | null;
  start: unknown;
  end: unknown;
  attendees: unknown;
  redactions?: EmailRedactionSummary;
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

export function buildGmailRawMessage(input: GmailMessagePayloadInput): string {
  const headers = [`To: ${sanitizeHeaderValue(input.to)}`];
  if (input.cc?.trim()) headers.push(`Cc: ${sanitizeHeaderValue(input.cc)}`);
  if (input.bcc?.trim()) headers.push(`Bcc: ${sanitizeHeaderValue(input.bcc)}`);
  headers.push(`Subject: ${sanitizeHeaderValue(input.subject)}`);
  headers.push("MIME-Version: 1.0");
  headers.push('Content-Type: text/plain; charset="UTF-8"');
  headers.push("Content-Transfer-Encoding: 8bit");
  headers.push("");
  headers.push(input.body);
  return Buffer.from(headers.join("\r\n"), "utf8").toString("base64url");
}

export function decodeBase64Url(value: string): string {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(
    normalized.length + ((4 - (normalized.length % 4)) % 4),
    "=",
  );
  return Buffer.from(padded, "base64").toString("utf8");
}

export function extractPayloadBody(payload: unknown): string {
  const record = asRecord(payload);
  const mimeType = asString(record.mimeType);
  const body = asRecord(record.body);
  const data = asString(body.data);
  if (data && (!record.parts || mimeType === "text/plain")) {
    return decodeBase64Url(data);
  }
  const parts = Array.isArray(record.parts) ? record.parts : [];
  for (const part of parts) {
    const partRecord = asRecord(part);
    if (asString(partRecord.mimeType) === "text/plain") {
      const text = extractPayloadBody(partRecord);
      if (text) return text;
    }
  }
  for (const part of parts) {
    const text = extractPayloadBody(part);
    if (text) return text;
  }
  if (data) return decodeBase64Url(data);
  return "";
}

export function parseGmailHeaders(rawPayload: unknown): Record<string, string> {
  const payload = asRecord(rawPayload);
  const headers = Array.isArray(payload.headers) ? payload.headers : [];
  const result: Record<string, string> = {};
  for (const header of headers) {
    const record = asRecord(header);
    const name = asString(record.name)?.toLowerCase();
    const value = asString(record.value);
    if (name && value !== null) result[name] = value;
  }
  return result;
}

export function normalizeGmailSummary(raw: unknown): GmailMessageSummary {
  const record = asRecord(raw);
  const headers = parseGmailHeaders(record.payload);
  const labelIds = Array.isArray(record.labelIds)
    ? record.labelIds.filter((item): item is string => typeof item === "string")
    : [];
  return {
    id: asString(record.id) ?? "",
    threadId: asString(record.threadId),
    subject: headers.subject ?? null,
    from: headers.from ?? null,
    date: headers.date ?? null,
    snippet: asString(record.snippet),
    labelIds,
  };
}

export function normalizeGmailDetail(raw: unknown): GmailMessageDetail {
  const summary = normalizeGmailSummary(raw);
  const record = asRecord(raw);
  const headers = parseGmailHeaders(record.payload);
  return {
    ...summary,
    to: headers.to ?? null,
    cc: headers.cc ?? null,
    body: extractPayloadBody(record.payload),
  };
}

export function normalizeCalendarEvent(raw: unknown): CalendarEventSummary {
  const record = asRecord(raw);
  return {
    id: asString(record.id),
    summary: asString(record.summary),
    status: asString(record.status),
    htmlLink: asString(record.htmlLink),
    description: asString(record.description),
    location: asString(record.location),
    start: record.start ?? null,
    end: record.end ?? null,
    attendees: record.attendees ?? [],
  };
}
