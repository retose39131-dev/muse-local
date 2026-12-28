export interface MarkdownHeadingItem {
  id: string;
  level: 1 | 2 | 3;
  text: string;
  line: number;
  occurrence: number;
}

const FENCE_OPEN_RE = /^\s{0,3}(?:(`{3,})[^`]*$|(~{3,}).*$)/;
const ATX_HEADING_RE = /^(#{1,3})[ \t]+(.+?)[ \t]*$/;
const CODE_PLACEHOLDER_PREFIX = "\uE000OUTLINE_CODE_";
const CODE_PLACEHOLDER_SUFFIX = "\uE001";

function stripInlineMarkdown(raw: string): string {
  const codeSpans: string[] = [];
  let text = raw.replace(/`([^`]+)`/g, (_match, code: string) => {
    const index = codeSpans.length;
    codeSpans.push(code);
    return `${CODE_PLACEHOLDER_PREFIX}${index}${CODE_PLACEHOLDER_SUFFIX}`;
  });
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1");
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  text = text.replace(/\*\*([^*]+)\*\*/g, "$1");
  text = text.replace(/(?<![\p{L}\p{N}])__([^_\n]+)__(?![\p{L}\p{N}])/gu, "$1");
  text = text.replace(/~~([^~]+)~~/g, "$1");
  text = text.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1$2");
  text = text.replace(/(?<![\p{L}\p{N}])_([^_\n]+)_(?![\p{L}\p{N}])/gu, "$1");
  text = text.replace(
    new RegExp(`${CODE_PLACEHOLDER_PREFIX}(\\d+)${CODE_PLACEHOLDER_SUFFIX}`, "g"),
    (_match, index: string) => codeSpans[Number(index)] ?? "",
  );
  return text.replace(/\s+/g, " ").trim();
}

function slugifyHeading(text: string): string {
  const slug = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "heading";
}

function isFenceClose(line: string, marker: string): boolean {
  const match = line.match(/^\s*(`{3,}|~{3,})\s*$/);
  if (!match) return false;
  const candidate = match[1] ?? "";
  return candidate[0] === marker[0] && candidate.length >= marker.length;
}

/**
 * Extracts H1-H3 ATX headings from Markdown in document order while ignoring
 * heading-like lines inside fenced code blocks.
 */
export function extractMarkdownOutline(markdown: string): MarkdownHeadingItem[] {
  const lines = markdown.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const headings: MarkdownHeadingItem[] = [];
  const slugCounts = new Map<string, number>();
  const textCounts = new Map<string, number>();
  const usedIds = new Set<string>();
  let fenceMarker: string | null = null;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";

    if (fenceMarker) {
      if (isFenceClose(line, fenceMarker)) fenceMarker = null;
      continue;
    }
    const fence = line.match(FENCE_OPEN_RE);
    const marker = fence?.[1] ?? fence?.[2];
    if (marker) {
      fenceMarker = marker;
      continue;
    }

    const heading = line.match(ATX_HEADING_RE);
    if (!heading) continue;
    const level = heading[1]?.length as 1 | 2 | 3;
    const content = (heading[2] ?? "").replace(/[ \t]+#+[ \t]*$/, "");
    const text = stripInlineMarkdown(content);
    if (!text) continue;

    const slug = slugifyHeading(text);
    const slugOccurrence = slugCounts.get(slug) ?? 0;
    slugCounts.set(slug, slugOccurrence + 1);
    const occurrence = textCounts.get(text) ?? 0;
    textCounts.set(text, occurrence + 1);

    let id = slugOccurrence === 0 ? slug : `${slug}-${slugOccurrence + 1}`;
    let suffix = slugOccurrence + 2;
    while (usedIds.has(id)) {
      id = `${slug}-${suffix}`;
      suffix += 1;
    }
    usedIds.add(id);

    headings.push({
      id,
      level,
      text,
      line: index + 1,
      occurrence,
    });
  }

  return headings;
}
