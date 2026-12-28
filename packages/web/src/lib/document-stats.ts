export interface DocumentStats {
  words: number;
  characters: number;
  readingMinutes: number;
}

const CJK_IDEOGRAPH_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g;
const NON_CJK_WORD_RE =
  /[\p{L}\p{N}]+(?:(?:['’-][\p{L}\p{N}]+)|(?:\.\p{N}+))*/gu;
const FENCE_OPEN_RE = /^\s{0,3}(?:(`{3,})[^`]*$|(~{3,}).*$)/;
const HORIZONTAL_RULE_RE = /^[ \t]{0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const TABLE_SEPARATOR_RE =
  /^[ \t]*\|?(?:[ \t]*:?-{3,}:?[ \t]*\|)+[ \t]*(?:[ \t]*:?-{3,}:?[ \t]*\|?)?[ \t]*$/;

function isFenceClose(line: string, marker: string): boolean {
  const match = line.match(/^\s*(`{3,}|~{3,})\s*$/);
  if (!match) return false;
  const candidate = match[1] ?? "";
  return candidate[0] === marker[0] && candidate.length >= marker.length;
}

function stripFenceDelimiters(markdown: string): string {
  const kept: string[] = [];
  let fenceMarker: string | null = null;
  for (const line of markdown.replace(/\r\n?/g, "\n").split("\n")) {
    if (fenceMarker) {
      if (isFenceClose(line, fenceMarker)) fenceMarker = null;
      else kept.push(line);
      continue;
    }
    const fence = line.match(FENCE_OPEN_RE);
    const marker = fence?.[1] ?? fence?.[2];
    if (marker) fenceMarker = marker;
    else kept.push(line);
  }
  return kept.join("\n");
}

function stripInlineMarkdown(text: string): string {
  return text
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<\/?[A-Za-z][A-Za-z0-9-]*(?:\s[^<>]*?)?\/?>/g, " ")
    .replace(/!\[([^\]]*)\]\((?:[^()\s]+|\([^)]*\))*\)/g, "$1")
    .replace(/\[([^\]]+)\]\((?:[^()\s]+|\([^)]*\))*\)/g, "$1")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/(?<![\p{L}\p{N}])__([^_\n]+)__(?![\p{L}\p{N}])/gu, "$1")
    .replace(/~~([^~]+)~~/g, "$1")
    .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1$2")
    .replace(/(?<![\p{L}\p{N}])_([^_\n]+)_(?![\p{L}\p{N}])/gu, "$1")
    .replace(/[`*~]/g, "");
}

function toVisibleText(markdown: string): string {
  const withoutFences = stripFenceDelimiters(markdown);
  const blocks = withoutFences
    .replace(/^[ \t]{0,3}#{1,6}[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/gm, "$1")
    .replace(/^[ \t]{0,3}(?:>[ \t]?)+/gm, "")
    .replace(/^[ \t]*(?:[-*+]|\d+[.)])[ \t]+/gm, "")
    .replace(/^[ \t]*\|?[ \t:|-]+\|[ \t]*$/gm, (line) =>
      TABLE_SEPARATOR_RE.test(line) ? "" : line,
    )
    .replace(/^.*$/gm, (line) => (HORIZONTAL_RULE_RE.test(line) ? "" : line));
  return stripInlineMarkdown(blocks).replace(/\|/g, " ");
}

/**
 * Computes deterministic document word/character counts and reading time.
 * Fenced-code delimiters and Markdown syntax are stripped before counting;
 * CJK ideographs count individually and Latin/numeric runs count as words.
 */
export function computeDocumentStats(markdown: string): DocumentStats {
  const visibleText = toVisibleText(markdown);
  const cjkCount = visibleText.match(CJK_IDEOGRAPH_RE)?.length ?? 0;
  const nonCjkText = visibleText.replace(CJK_IDEOGRAPH_RE, " ");
  const latinCount = nonCjkText.match(NON_CJK_WORD_RE)?.length ?? 0;
  const words = cjkCount + latinCount;
  const characters = Array.from(visibleText.replace(/\s+/g, "")).length;
  const readingMinutes =
    words === 0 ? 0 : Math.max(1, Math.ceil(words / 220));
  return { words, characters, readingMinutes };
}
