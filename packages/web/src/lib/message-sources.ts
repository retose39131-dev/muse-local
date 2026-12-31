import type { RunDetailResponse, RunStepDetailDto } from "@muse/shared";
import { sanitizeMarkdownUrl } from "./markdown-url";

export interface MessageSourceItem {
  url: string;
  title: string;
  host: string;
  snippet?: string;
  toolName?: string;
}

const FENCED_CODE_RE = /(^|\n)[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n[ \t]*\2[ \t]*(?=\n|$)|$)/g;
const INLINE_CODE_RE = /`[^`\n]+`/g;
const BARE_URL_RE = /https?:\/\/[^\s<>"'`）)】」》]+/g;
const TRAILING_PUNCT_RE = /[.,;:!?。，；：！？]+$/;
const UNTRUSTED_OPEN_RE = /^<untrusted_tool_output\b[^>]*>\s*/i;
const UNTRUSTED_CLOSE_RE = /\s*<\/untrusted_tool_output>\s*$/i;
const TRUNCATED_SUFFIX_RE = /\n…\[output truncated for storage\]\s*$/;

function stripUnbalancedClosers(raw: string): string {
  let value = raw.replace(TRAILING_PUNCT_RE, "");
  while (value.length > 0) {
    const last = value[value.length - 1];
    if (last === ")") {
      const opens = (value.match(/\(/g) ?? []).length;
      const closes = (value.match(/\)/g) ?? []).length;
      if (closes > opens) {
        value = value.slice(0, -1).replace(TRAILING_PUNCT_RE, "");
        continue;
      }
    } else if (last === "]") {
      const opens = (value.match(/\[/g) ?? []).length;
      const closes = (value.match(/\]/g) ?? []).length;
      if (closes > opens) {
        value = value.slice(0, -1).replace(TRAILING_PUNCT_RE, "");
        continue;
      }
    } else if (last === "}") {
      const opens = (value.match(/\{/g) ?? []).length;
      const closes = (value.match(/\}/g) ?? []).length;
      if (closes > opens) {
        value = value.slice(0, -1).replace(TRAILING_PUNCT_RE, "");
        continue;
      }
    }
    break;
  }
  return value;
}

export function normalizeHttpSourceUrl(
  raw: unknown,
): { url: string; host: string } | null {
  if (typeof raw !== "string") return null;
  const cleaned = stripUnbalancedClosers(raw.trim());
  const safe = sanitizeMarkdownUrl(cleaned);
  if (!safe) return null;
  try {
    const parsed = new URL(safe);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    parsed.hash = "";
    return {
      url: parsed.toString(),
      host: parsed.hostname.replace(/^www\./i, ""),
    };
  } catch {
    return null;
  }
}

function asNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function scanMarkdownLinksAndStripImages(content: string): {
  links: Array<{ label: string; url: string }>;
  remainder: string;
} {
  const links: Array<{ label: string; url: string }> = [];
  let remainder = "";
  let i = 0;

  while (i < content.length) {
    const isImage = content[i] === "!" && content[i + 1] === "[";
    if (!isImage && content[i] !== "[") {
      remainder += content[i];
      i += 1;
      continue;
    }

    const labelStart = isImage ? i + 2 : i + 1;
    const labelEnd = content.indexOf("]", labelStart);
    if (
      labelEnd === -1 ||
      content[labelEnd + 1] !== "(" ||
      content.slice(labelStart, labelEnd).includes("\n")
    ) {
      remainder += content[i];
      i += 1;
      continue;
    }

    let cursor = labelEnd + 2;
    let depth = 1;
    let inQuote: '"' | "'" | null = null;
    while (cursor < content.length && depth > 0) {
      const ch = content[cursor];
      if (ch === "\n") break;
      if (inQuote) {
        if (ch === "\\" && cursor + 1 < content.length) {
          cursor += 2;
          continue;
        }
        if (ch === inQuote) inQuote = null;
      } else if (ch === '"' || ch === "'") {
        inQuote = ch;
      } else if (ch === "(") {
        depth += 1;
      } else if (ch === ")") {
        depth -= 1;
        if (depth === 0) break;
      }
      cursor += 1;
    }

    if (depth !== 0) {
      remainder += content[i];
      i += 1;
      continue;
    }

    const label = content.slice(labelStart, labelEnd).trim();
    const rawTarget = content.slice(labelEnd + 2, cursor).trim();
    const urlToken = rawTarget.startsWith("<")
      ? rawTarget.slice(1, rawTarget.indexOf(">") === -1 ? rawTarget.length : rawTarget.indexOf(">"))
      : (rawTarget.split(/\s+/)[0] ?? "");
    if (!isImage && urlToken) {
      links.push({ label, url: urlToken });
    }
    remainder += " ";
    i = cursor + 1;
  }

  return { links, remainder };
}

/**
 * Extracts sanitized http/https sources referenced inline inside a message's
 * Markdown links or bare URLs, skipping code blocks and Markdown images.
 */
export function extractSourcesFromContent(content: string): MessageSourceItem[] {
  const withoutCode = content
    .replace(FENCED_CODE_RE, "\n")
    .replace(INLINE_CODE_RE, " ");
  const { links, remainder } = scanMarkdownLinksAndStripImages(withoutCode);
  const collected: MessageSourceItem[] = [];

  for (const link of links) {
    const parsed = normalizeHttpSourceUrl(link.url);
    if (!parsed) continue;
    collected.push({
      url: parsed.url,
      title: asNonEmptyString(link.label) ?? parsed.host,
      host: parsed.host,
    });
  }

  for (const match of remainder.matchAll(BARE_URL_RE)) {
    const parsed = normalizeHttpSourceUrl(match[0]);
    if (!parsed) continue;
    collected.push({
      url: parsed.url,
      title: parsed.host,
      host: parsed.host,
    });
  }

  return mergeMessageSources(collected);
}

function unwrapToolOutput(raw: string): string {
  return raw
    .trim()
    .replace(UNTRUSTED_OPEN_RE, "")
    .replace(UNTRUSTED_CLOSE_RE, "")
    .replace(TRUNCATED_SUFFIX_RE, "")
    .trim();
}

function decodeJsonStringLiteral(raw: string): string | undefined {
  try {
    const parsed = JSON.parse(`"${raw}"`) as unknown;
    return typeof parsed === "string" ? parsed : undefined;
  } catch {
    return raw;
  }
}

function extractFallbackStructuredSources(
  text: string,
  pushItem: (rawUrl: unknown, rawTitle?: unknown, rawSnippet?: unknown) => void,
): void {
  const urlFieldRe = /"(?:finalUrl|url|href)"\s*:\s*"((?:[^"\\]|\\.)+)"/g;
  for (const match of text.matchAll(urlFieldRe)) {
    const url = decodeJsonStringLiteral(match[1] ?? "");
    if (!url) continue;
    const start = Math.max(0, (match.index ?? 0) - 240);
    const end = Math.min(text.length, (match.index ?? 0) + match[0].length + 480);
    const windowSlice = text.slice(start, end);
    const titleMatch = /"(?:title|name)"\s*:\s*"((?:[^"\\]|\\.)+)"/.exec(windowSlice);
    const snippetMatch = /"(?:snippet|summary|excerpt)"\s*:\s*"((?:[^"\\]|\\.)+)"/.exec(windowSlice);
    pushItem(
      url,
      titleMatch ? decodeJsonStringLiteral(titleMatch[1] ?? "") : undefined,
      snippetMatch ? decodeJsonStringLiteral(snippetMatch[1] ?? "") : undefined,
    );
  }
}

function collectFromStepOutput(
  step: RunStepDetailDto,
  out: MessageSourceItem[],
): void {
  const toolName = step.toolName ?? undefined;
  const pushItem = (rawUrl: unknown, rawTitle?: unknown, rawSnippet?: unknown) => {
    const parsed = normalizeHttpSourceUrl(rawUrl);
    if (!parsed) return;
    const title = asNonEmptyString(rawTitle) ?? parsed.host;
    const snippet = asNonEmptyString(rawSnippet);
    out.push({
      url: parsed.url,
      title,
      host: parsed.host,
      ...(snippet ? { snippet } : {}),
      ...(toolName ? { toolName } : {}),
    });
  };

  if (step.browserSnapshot?.url) {
    pushItem(step.browserSnapshot.url, step.browserSnapshot.title);
  }
  if (!step.output) return;
  const unwrapped = unwrapToolOutput(step.output);
  if (!unwrapped) return;

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(unwrapped);
  } catch {
    extractFallbackStructuredSources(unwrapped, pushItem);
    return;
  }
  if (!parsedJson || typeof parsedJson !== "object") return;
  const record = parsedJson as Record<string, unknown>;
  pushItem(
    record.finalUrl ?? record.url ?? record.href,
    record.title ?? record.name,
    record.snippet ?? record.summary ?? record.excerpt,
  );
  for (const listKey of ["results", "sources", "pages", "citations"] as const) {
    const list = record[listKey];
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      if (!entry || typeof entry !== "object") continue;
      const item = entry as Record<string, unknown>;
      pushItem(
        item.finalUrl ?? item.url ?? item.href,
        item.title ?? item.name,
        item.snippet ?? item.summary ?? item.excerpt,
      );
    }
  }
}

/**
 * Extracts deduplicated web/browser sources from a Run's main and sub-agent
 * tool execution steps.
 */
export function extractSourcesFromRunDetail(
  detail: RunDetailResponse | null | undefined,
): MessageSourceItem[] {
  if (!detail) return [];
  const collected: MessageSourceItem[] = [];
  for (const step of detail.mainSteps ?? []) {
    collectFromStepOutput(step, collected);
  }
  for (const subagent of detail.subagents ?? []) {
    for (const step of subagent.steps ?? []) {
      collectFromStepOutput(step, collected);
    }
  }
  return mergeMessageSources(collected);
}

/**
 * Deduplicates sources by normalized URL while preferring richer titles and
 * snippets when the same URL appears in both Run tool steps and prose.
 */
export function mergeMessageSources(
  ...lists: ReadonlyArray<readonly MessageSourceItem[]>
): MessageSourceItem[] {
  const byUrl = new Map<string, MessageSourceItem>();
  for (const list of lists) {
    for (const item of list) {
      const existing = byUrl.get(item.url);
      if (!existing) {
        byUrl.set(item.url, { ...item });
        continue;
      }
      const nextTitle =
        item.title &&
        item.title !== item.host &&
        (existing.title === existing.host || item.title.length > existing.title.length)
          ? item.title
          : existing.title;
      const nextSnippet = existing.snippet ?? item.snippet;
      const nextTool = existing.toolName ?? item.toolName;
      byUrl.set(item.url, {
        ...existing,
        title: nextTitle,
        ...(nextSnippet ? { snippet: nextSnippet } : {}),
        ...(nextTool ? { toolName: nextTool } : {}),
      });
    }
  }
  return [...byUrl.values()];
}
