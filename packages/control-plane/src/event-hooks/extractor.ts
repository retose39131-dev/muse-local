import { createHash } from "node:crypto";
import type { EventHookDetectedItem, EventHookExtractMode } from "@muse/shared";
import { htmlToMarkdown } from "../web/html.js";
import type { EventHookExtractedPayload } from "./baseline.js";

export {
  diffBaseline,
  formatEventHookNotifyMessage,
  formatEventHookTriggerPrompt,
  type EventHookBaselineDiff,
  type EventHookBaselineState,
  type EventHookExtractedPayload,
} from "./baseline.js";

export interface EventHookExtractConfig {
  url: string;
  extractMode: EventHookExtractMode;
  itemsPath: string | null;
  idField: string | null;
  titleField: string | null;
  urlField: string | null;
  urlTemplate: string | null;
  summaryField: string | null;
  regexMatch: string | null;
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function readPath(value: unknown, pathSpec: string | null): unknown {
  if (!pathSpec || !pathSpec.trim()) return value;
  const parts = pathSpec
    .trim()
    .replace(/\[(\d+)\]/g, ".$1")
    .split(".")
    .map((segment) => segment.trim())
    .filter(Boolean);
  let cursor: unknown = value;
  for (const part of parts) {
    if (cursor === null || cursor === undefined) return undefined;
    if (Array.isArray(cursor)) {
      const idx = Number(part);
      if (!Number.isInteger(idx) || idx < 0 || idx >= cursor.length) {
        return undefined;
      }
      cursor = cursor[idx];
      continue;
    }
    if (typeof cursor === "object") {
      cursor = (cursor as Record<string, unknown>)[part];
      continue;
    }
    return undefined;
  }
  return cursor;
}

function asTrimmedString(value: unknown, maxLen = 500): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    return trimmed.length > maxLen ? `${trimmed.slice(0, maxLen - 1)}…` : trimmed;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return null;
}

function renderUrlTemplate(template: string, item: unknown): string | null {
  const rendered = template.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_match, expr: string) => {
    const val = asTrimmedString(readPath(item, expr), 300);
    return val ?? "";
  });
  const trimmed = rendered.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : null;
}

function safeCodePoint(codePoint: number, fallback: string): string {
  return Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff
    ? String.fromCodePoint(codePoint)
    : fallback;
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (m, dec: string) => safeCodePoint(Number(dec), m))
    .replace(/&#x([0-9a-fA-F]+);/g, (m, hex: string) =>
      safeCodePoint(parseInt(hex, 16), m),
    )
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function xmlTagText(block: string, tags: readonly string[]): string | null {
  for (const tag of tags) {
    const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i");
    const match = block.match(re);
    if (match?.[1] !== undefined) {
      const cleaned = decodeXmlEntities(match[1]);
      if (cleaned) return cleaned;
    }
  }
  return null;
}

function xmlAtomLink(block: string): string | null {
  const alternate = block.match(
    /<link\b[^>]*\brel=["']alternate["'][^>]*\bhref=["']([^"']+)["'][^>]*\/?>/i,
  );
  if (alternate?.[1]) return decodeXmlEntities(alternate[1]);
  const anyHref = block.match(/<link\b[^>]*\bhref=["']([^"']+)["'][^>]*\/?>/i);
  if (anyHref?.[1]) return decodeXmlEntities(anyHref[1]);
  return xmlTagText(block, ["link"]);
}

function extractRssAtomItems(body: string): EventHookDetectedItem[] {
  const blocks: string[] = [];
  const itemMatches = body.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi);
  for (const m of itemMatches) {
    if (m[1]) blocks.push(m[1]);
  }
  if (blocks.length === 0) {
    const entryMatches = body.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/gi);
    for (const m of entryMatches) {
      if (m[1]) blocks.push(m[1]);
    }
  }
  const seen = new Set<string>();
  const items: EventHookDetectedItem[] = [];
  for (const block of blocks) {
    const title = xmlTagText(block, ["title"]);
    const link = xmlAtomLink(block);
    const id =
      xmlTagText(block, ["guid", "id"]) ??
      link ??
      (title ? sha256(title).slice(0, 16) : null);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const summary = xmlTagText(block, ["description", "summary", "content"]);
    const publishedAt = xmlTagText(block, ["pubDate", "published", "updated"]);
    items.push({
      id,
      title: title ? title.slice(0, 240) : null,
      url: link && /^https?:\/\//i.test(link) ? link : null,
      summary: summary ? summary.slice(0, 400) : null,
      ...(publishedAt ? { publishedAt } : {}),
    });
  }
  return items;
}

function extractJsonItems(
  config: EventHookExtractConfig,
  body: string,
): EventHookDetectedItem[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch (error) {
    throw new Error(
      `Failed to parse JSON response: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const target = readPath(parsed, config.itemsPath);
  if (!Array.isArray(target)) {
    throw new Error(
      `JSON path "${config.itemsPath ?? "(root)"}" did not resolve to an array`,
    );
  }
  const seen = new Set<string>();
  const items: EventHookDetectedItem[] = [];
  for (const entry of target) {
    const idCandidate = config.idField
      ? asTrimmedString(readPath(entry, config.idField), 240)
      : asTrimmedString(
          readPath(entry, "id") ??
            readPath(entry, "bvid") ??
            readPath(entry, "guid") ??
            readPath(entry, "tag_name") ??
            readPath(entry, "sha") ??
            readPath(entry, "url") ??
            readPath(entry, "link"),
          240,
        );
    const id = idCandidate ?? sha256(JSON.stringify(entry)).slice(0, 16);
    if (seen.has(id)) continue;
    seen.add(id);
    const title = config.titleField
      ? asTrimmedString(readPath(entry, config.titleField), 240)
      : asTrimmedString(
          readPath(entry, "title") ?? readPath(entry, "name"),
          240,
        );
    const rawUrl =
      (config.urlTemplate ? renderUrlTemplate(config.urlTemplate, entry) : null) ??
      (config.urlField
        ? asTrimmedString(readPath(entry, config.urlField), 1_000)
        : asTrimmedString(
            readPath(entry, "url") ??
              readPath(entry, "html_url") ??
              readPath(entry, "link"),
            1_000,
          ));
    const url = rawUrl && /^https?:\/\//i.test(rawUrl) ? rawUrl : null;
    const summary = config.summaryField
      ? asTrimmedString(readPath(entry, config.summaryField), 400)
      : asTrimmedString(
          readPath(entry, "summary") ?? readPath(entry, "description"),
          400,
        );
    items.push({ id, title, url, summary });
  }
  return items;
}

export function extractFromResponse(
  config: EventHookExtractConfig,
  body: string,
  contentType: string,
): EventHookExtractedPayload {
  if (config.extractMode === "json_items") {
    return { kind: "items", items: extractJsonItems(config, body) };
  }
  if (config.extractMode === "rss_atom") {
    return { kind: "items", items: extractRssAtomItems(body) };
  }
  if (config.extractMode === "json_value") {
    let parsed: unknown;
    try {
      parsed = JSON.parse(body);
    } catch (error) {
      throw new Error(
        `Failed to parse JSON response: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    const value = readPath(parsed, config.itemsPath);
    const serialized = JSON.stringify(value ?? null);
    const digest = sha256(serialized);
    const preview = serialized.length > 300 ? `${serialized.slice(0, 299)}…` : serialized;
    return {
      kind: "digest",
      digest,
      preview,
      item: {
        id: digest.slice(0, 16),
        title: preview.slice(0, 160),
        url: config.url,
        summary: preview,
      },
    };
  }
  const looksHtml =
    contentType.includes("html") ||
    /^\s*<!doctype html/i.test(body) ||
    /^\s*<html/i.test(body);
  let text = looksHtml ? htmlToMarkdown(body).text : body;
  text = text.replace(/\s+/g, " ").trim();
  if (config.regexMatch && config.regexMatch.trim()) {
    const sample = text.slice(0, 65_536);
    const re = new RegExp(config.regexMatch.trim(), "g");
    const matches: string[] = [];
    let match: RegExpExecArray | null;
    while ((match = re.exec(sample)) !== null && matches.length < 200) {
      matches.push(match[0]);
      if (match[0].length === 0) re.lastIndex += 1;
    }
    text = matches.join("\n").trim();
  }
  const digest = sha256(text);
  const preview = text.length > 300 ? `${text.slice(0, 299)}…` : text;
  return {
    kind: "digest",
    digest,
    preview,
    item: {
      id: digest.slice(0, 16),
      title: preview.slice(0, 160) || "Page content updated",
      url: config.url,
      summary: preview || null,
    },
  };
}
