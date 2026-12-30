import { alignmentMarker, type TableAlignment } from "./markdown-table";
import { sanitizeMarkdownImageUrl, sanitizeMarkdownUrl } from "./markdown-url";

const DROPPED_TAGS = new Set([
  "script",
  "style",
  "noscript",
  "iframe",
  "object",
  "embed",
  "svg",
  "template",
]);

const DROPPED_TAGS_SELECTOR = [...DROPPED_TAGS].join(",");
const DROPPED_BLOCK_RE =
  /<(script|style|noscript|iframe|object|embed|svg|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const SAFE_LANGUAGE_RE = /^[\w+-]+$/;

function escapeMarkdownBrackets(text: string): string {
  return text.replace(/[[\]]/g, (ch) => `\\${ch}`);
}

function escapeInlineTextLinkSyntax(text: string): string {
  return text.replace(/\[([^\]]*)\]\(/g, "\\[$1\\](");
}

function encodeMarkdownUrlParens(url: string): string {
  return url.replace(/\(/g, "%28").replace(/\)/g, "%29");
}

function stripHtmlFallback(html: string): string {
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

const INLINE_TAGS = new Set([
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

function isDroppedElement(node: Node): boolean {
  return (
    node.nodeType === Node.ELEMENT_NODE &&
    DROPPED_TAGS.has((node as HTMLElement).tagName.toLowerCase())
  );
}

function parseHtmlBody(html: string): HTMLElement | null {
  if (typeof DOMParser !== "undefined") {
    const documentHtml = /<(?:!doctype|html|head|body)\b/i.test(html)
      ? html
      : `<!doctype html><html><head></head><body>${html}</body></html>`;
    return new DOMParser().parseFromString(documentHtml, "text/html").body;
  }
  if (
    typeof document !== "undefined" &&
    typeof document.implementation?.createHTMLDocument === "function"
  ) {
    const inertDoc = document.implementation.createHTMLDocument("");
    inertDoc.body.innerHTML = html;
    return inertDoc.body;
  }
  return null;
}

function extractCodeText(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  const element = node as HTMLElement;
  if (DROPPED_TAGS.has(element.tagName.toLowerCase())) return "";
  return [...element.childNodes].map(extractCodeText).join("");
}

function inlineMarkdown(node: Node, escapeBrackets = false): string {
  if (node.nodeType === Node.TEXT_NODE) {
    const raw = node.textContent ?? "";
    return escapeBrackets
      ? escapeMarkdownBrackets(raw)
      : escapeInlineTextLinkSyntax(raw);
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  const element = node as HTMLElement;
  const tag = element.tagName.toLowerCase();
  if (DROPPED_TAGS.has(tag)) return "";
  if (tag === "br") return "\n";
  if (tag === "img") {
    const alt = escapeMarkdownBrackets(element.getAttribute("alt") ?? "");
    const safeSrc = sanitizeMarkdownImageUrl(element.getAttribute("src") ?? "");
    return safeSrc ? `![${alt}](${encodeMarkdownUrlParens(safeSrc)})` : alt;
  }
  if (tag === "code") {
    const codeText = extractCodeText(element);
    if (codeText.includes("`")) return `\`\`${codeText}\`\``;
    return `\`${codeText}\``;
  }
  if (tag === "a") {
    const inner = [...element.childNodes]
      .map((child) => inlineMarkdown(child, true))
      .join("");
    const safeHref = sanitizeMarkdownUrl(element.getAttribute("href") ?? "");
    if (!safeHref) return inner;
    return inner ? `[${inner}](${encodeMarkdownUrlParens(safeHref)})` : "";
  }
  const inner = [...element.childNodes]
    .map((child) => inlineMarkdown(child, escapeBrackets))
    .join("");
  if (tag === "strong" || tag === "b") return `**${inner}**`;
  if (tag === "em" || tag === "i") return `*${inner}*`;
  if (tag === "del" || tag === "s") return `~~${inner}~~`;
  return inner;
}

function tableMarkdown(element: HTMLElement): string {
  const theadRow = element.querySelector("thead tr");
  const allRows = [...element.querySelectorAll("tr")];
  const headerRow = theadRow ?? allRows[0] ?? null;
  const bodyRows = theadRow
    ? [...element.querySelectorAll("tbody tr")].filter(
        (row) => row !== headerRow,
      )
    : allRows.slice(1);
  const headerElements = headerRow
    ? [...headerRow.children].filter((cell) => !isDroppedElement(cell))
    : [];
  if (headerElements.length === 0 && bodyRows.length === 0) return "";
  const headerCells = headerElements.map((cell) => inlineMarkdown(cell).trim());
  const alignments: TableAlignment[] = headerElements.map((cell) => {
    const align = cell.getAttribute("align");
    return align === "left" || align === "center" || align === "right"
      ? align
      : null;
  });
  const escapeCell = (cell: string) => cell.replace(/\|/g, "\\|");
  const formatRow = (cells: string[]) =>
    `| ${cells.map(escapeCell).join(" | ")} |`;
  const separator = `| ${alignments.map(alignmentMarker).join(" | ")} |`;
  const rows = bodyRows.map((row) =>
    formatRow(
      [...row.children]
        .filter((cell) => !isDroppedElement(cell))
        .map((cell) => inlineMarkdown(cell).trim()),
    ),
  );
  return [formatRow(headerCells), separator, ...rows].join("\n");
}

function blockMarkdown(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = (node.textContent ?? "").trim();
    return text ? text : "";
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  const element = node as HTMLElement;
  const tag = element.tagName.toLowerCase();
  if (DROPPED_TAGS.has(tag)) return "";
  if (INLINE_TAGS.has(tag)) return inlineMarkdown(element).trim();
  if (/^h[1-6]$/.test(tag)) {
    const level = Number(tag.slice(1));
    return `${"#".repeat(level)} ${inlineMarkdown(element).trim()}`;
  }
  if (tag === "pre") {
    const codeElement = element.querySelector("code");
    const content = extractCodeText(codeElement ?? element);
    if (content.length === 0 && !codeElement) return "";
    const className = codeElement?.className ?? "";
    const rawDataLang = codeElement?.getAttribute("data-language")?.trim() ?? "";
    const language = SAFE_LANGUAGE_RE.test(rawDataLang)
      ? rawDataLang
      : (className.match(/language-([\w+-]+)/)?.[1] ?? "");
    const maxTicks = Math.max(
      2,
      ...[...content.matchAll(/`+/g)].map((match) => match[0].length),
    );
    const fence = "`".repeat(Math.max(3, maxTicks + 1));
    if (content.length === 0) return `${fence}${language}\n${fence}`;
    const closingNewline = content.endsWith("\n") ? "" : "\n";
    return `${fence}${language}\n${content}${closingNewline}${fence}`;
  }
  if (tag === "blockquote") {
    const innerBlocks = [...element.children]
      .filter((child) => !isDroppedElement(child))
      .map((child) => blockMarkdown(child))
      .filter((value) => value.length > 0);
    const inner =
      innerBlocks.length > 0
        ? innerBlocks.join("\n\n")
        : inlineMarkdown(element).trim();
    return inner
      .split("\n")
      .map((line) => (line.length > 0 ? `> ${line}` : ">"))
      .join("\n");
  }
  if (tag === "table") return tableMarkdown(element);
  if (tag === "hr") return "---";
  if (tag === "ul") {
    return [...element.children]
      .filter((child) => !isDroppedElement(child))
      .map((child) => `- ${inlineMarkdown(child).trim()}`)
      .join("\n");
  }
  if (tag === "ol") {
    const startAttr = Number(element.getAttribute("start") ?? "1");
    const start = Number.isFinite(startAttr) && startAttr > 0 ? startAttr : 1;
    return [...element.children]
      .filter((child) => !isDroppedElement(child))
      .map((child, index) => `${start + index}. ${inlineMarkdown(child).trim()}`)
      .join("\n");
  }
  if (tag === "p" || tag === "div") {
    return [...element.childNodes]
      .map((child) => inlineMarkdown(child))
      .join("")
      .trim();
  }
  const nestedBlocks = [...element.children]
    .filter((child) => !isDroppedElement(child))
    .map((child) => blockMarkdown(child))
    .filter((value) => value.length > 0);
  if (nestedBlocks.length > 0) return nestedBlocks.join("\n\n");
  return inlineMarkdown(element).trim();
}

export function htmlToMarkdown(html: string): string {
  const body = parseHtmlBody(html);
  if (!body) return stripHtmlFallback(html);
  for (const dropped of [...body.querySelectorAll(DROPPED_TAGS_SELECTOR)]) {
    dropped.remove();
  }
  const blocks: string[] = [];
  let inlineBuffer = "";
  const flushInline = () => {
    const trimmed = inlineBuffer.trim();
    if (trimmed.length > 0) blocks.push(trimmed);
    inlineBuffer = "";
  };
  for (const node of [...body.childNodes]) {
    if (isDroppedElement(node)) continue;
    if (
      node.nodeType === Node.TEXT_NODE ||
      (node.nodeType === Node.ELEMENT_NODE &&
        INLINE_TAGS.has((node as HTMLElement).tagName.toLowerCase()))
    ) {
      inlineBuffer += inlineMarkdown(node);
      continue;
    }
    flushInline();
    const markdown = blockMarkdown(node);
    if (markdown.length > 0) blocks.push(markdown);
  }
  flushInline();
  return blocks.join("\n\n").trim();
}
