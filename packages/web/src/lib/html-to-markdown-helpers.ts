import { alignmentMarker, type TableAlignment } from "./markdown-table";

const DROPPED_BLOCK_RE =
  /<(script|style|noscript|iframe|object|embed|svg|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;

export const SAFE_LANGUAGE_RE = /^[\w+-]+$/;

export function escapeMarkdownBrackets(text: string): string {
  return text.replace(/[[\]]/g, (ch) => `\\${ch}`);
}

export function escapeInlineTextLinkSyntax(text: string): string {
  return text.replace(/\[([^\]]*)\]\(/g, "\\[$1\\](");
}

export function encodeMarkdownUrlParens(url: string): string {
  return url.replace(/\(/g, "%28").replace(/\)/g, "%29");
}

export function stripHtmlFallback(html: string): string {
  return html
    .replace(DROPPED_BLOCK_RE, "")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&")
    .trim();
}

export const INLINE_TAGS = new Set([
  "a",
  "abbr",
  "b",
  "bdi",
  "bdo",
  "br",
  "cite",
  "code",
  "data",
  "del",
  "dfn",
  "em",
  "i",
  "img",
  "ins",
  "kbd",
  "mark",
  "q",
  "s",
  "samp",
  "small",
  "span",
  "strong",
  "sub",
  "sup",
  "time",
  "u",
  "var",
  "wbr",
]);

export interface MarkdownTableSerialization {
  headerCells: string[];
  alignments: TableAlignment[];
  bodyRows: string[][];
}

function escapeMarkdownTableCell(cell: string): string {
  return cell.replace(/\|/g, "\\|");
}

export function formatMarkdownTableRow(cells: string[]): string {
  return `| ${cells.map(escapeMarkdownTableCell).join(" | ")} |`;
}

export function serializeTableMarkdown(
  table: MarkdownTableSerialization,
): string {
  const separator = `| ${table.alignments.map(alignmentMarker).join(" | ")} |`;
  return [
    formatMarkdownTableRow(table.headerCells),
    separator,
    ...table.bodyRows.map(formatMarkdownTableRow),
  ].join("\n");
}
