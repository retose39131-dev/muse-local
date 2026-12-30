import { isTableStart, renderTable } from "./markdown-table";

export { htmlToMarkdown } from "./html-to-markdown";

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function unescapeHtml(text: string): string {
  return text.replace(/&quot;/g, '"').replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&amp;/g, "&");
}

const HTML_TOKEN_PREFIX = "\uE000HTML";
const HTML_TOKEN_SUFFIX = "\uE001";
const HTML_TOKEN_RE = new RegExp(`${HTML_TOKEN_PREFIX}(\\d+)${HTML_TOKEN_SUFFIX}`, "g");
const ASCII_CONTROL_RE = /[\u0000-\u001F\u007F\uE000\uE001]/;

function sanitizeUrl(raw: string, allowLinksOnly: boolean): string | null {
  if (!raw || ASCII_CONTROL_RE.test(raw)) return null;
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  if (trimmed.startsWith("//") || trimmed.startsWith("/\\")) return null;
  if (
    /^\/(?![/\\])/.test(trimmed) ||
    trimmed.startsWith("./") ||
    trimmed.startsWith("../") ||
    (allowLinksOnly && trimmed.startsWith("#"))
  ) return trimmed;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if ((parsed.protocol === "http:" || parsed.protocol === "https:") && /^https?:\/\//i.test(trimmed)) {
    return parsed.hostname.trim().length > 0 ? trimmed : null;
  }
  if (allowLinksOnly && parsed.protocol === "mailto:") {
    const recipient = parsed.pathname.trim();
    return recipient.length > 0 && !recipient.startsWith("//") ? trimmed : null;
  }
  return null;
}

export function sanitizeMarkdownUrl(raw: string): string | null {
  return sanitizeUrl(raw, true);
}

export function sanitizeMarkdownImageUrl(raw: string): string | null {
  return sanitizeUrl(raw, false);
}

function renderInline(text: string): string {
  const tokens: string[] = [];
  const stash = (html: string): string => `${HTML_TOKEN_PREFIX}${tokens.push(html) - 1}${HTML_TOKEN_SUFFIX}`;
  let working = text.replace(/[\uE000\uE001]/g, "").replace(/`([^`]+)`/g, (_match, code: string) =>
    stash(`<code>${escapeHtml(code)}</code>`),
  );
  working = escapeHtml(working)
    .replace(/!\[([^\]]*)\]\(([^)\r\n]+)\)/g, (_match, alt: string, url: string) => {
      const safe = sanitizeMarkdownImageUrl(unescapeHtml(url));
      return safe ? stash(`<img src="${escapeHtml(safe)}" alt="${alt}">`) : alt;
    })
    .replace(/\[([^\]]+)\]\(([^)\r\n]+)\)/g, (_match, label: string, url: string) => {
      const safe = sanitizeMarkdownUrl(unescapeHtml(url));
      return safe ? `${stash(`<a href="${escapeHtml(safe)}">`)}${label}${stash("</a>")}` : label;
    })
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(?<![\p{L}\p{N}])__([^_\n]+)__(?![\p{L}\p{N}])/gu, "<strong>$1</strong>")
    .replace(/~~([^~]+)~~/g, "<del>$1</del>")
    .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
    .replace(/(?<![\p{L}\p{N}])_([^_\n]+)_(?![\p{L}\p{N}])/gu, "<em>$1</em>");
  for (let pass = 0; pass < 3 && working.includes(HTML_TOKEN_PREFIX); pass += 1) {
    working = working.replace(HTML_TOKEN_RE, (_match, index: string) => tokens[Number(index)] ?? "");
  }
  return working;
}

function isHorizontalRule(line: string): boolean {
  return /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line);
}

function isBlockStart(lines: string[], cursor: number): boolean {
  const line = lines[cursor] ?? "";
  return (
    /^(#{1,6})\s+/.test(line) || /^\s*(```|~~~)/.test(line) || /^\s*>\s?/.test(line) ||
    /^\s*[-*+]\s+/.test(line) || /^\s*\d+[.)]\s+/.test(line) ||
    isHorizontalRule(line) || isTableStart(lines, cursor)
  );
}

export function markdownToHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const blocks: string[] = [];
  let cursor = 0;
  while (cursor < lines.length) {
    const line = lines[cursor] ?? "";
    if (line.trim() === "") {
      cursor += 1;
      continue;
    }
    const fence = line.match(/^\s*(```|~~~)([^\s`~]*)\s*$/);
    if (fence) {
      const fenceMarker = fence[1] ?? "```";
      const language = fence[2] ?? "";
      const codeLines: string[] = [];
      cursor += 1;
      while (cursor < lines.length) {
        const current = lines[cursor] ?? "";
        if (new RegExp(`^\\s*${fenceMarker}\\s*$`).test(current)) {
          cursor += 1;
          break;
        }
        codeLines.push(current);
        cursor += 1;
      }
      const content = codeLines.join("\n");
      const attrs = language
        ? ` class="language-${escapeHtml(language)}" data-language="${escapeHtml(language)}"`
        : "";
      blocks.push(`<pre><code${attrs}>${escapeHtml(content)}</code></pre>`);
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      const level = heading[1]?.length ?? 1;
      const content = (heading[2] ?? "").replace(/[ \t]+#+[ \t]*$/, "");
      blocks.push(`<h${level}>${renderInline(content)}</h${level}>`);
      cursor += 1;
      continue;
    }
    if (isHorizontalRule(line)) {
      blocks.push("<hr>");
      cursor += 1;
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (cursor < lines.length && /^\s*>\s?/.test(lines[cursor] ?? "")) {
        quoteLines.push((lines[cursor] ?? "").replace(/^\s*>\s?/, ""));
        cursor += 1;
      }
      blocks.push(`<blockquote>${markdownToHtml(quoteLines.join("\n"))}</blockquote>`);
      continue;
    }
    if (isTableStart(lines, cursor)) {
      const headerLine = lines[cursor] ?? "";
      const separatorLine = lines[cursor + 1] ?? "";
      cursor += 2;
      const bodyLines: string[] = [];
      while (cursor < lines.length && (lines[cursor] ?? "").trim() !== "" && (lines[cursor] ?? "").includes("|")) {
        bodyLines.push(lines[cursor] ?? "");
        cursor += 1;
      }
      blocks.push(renderTable(headerLine, separatorLine, bodyLines, renderInline));
      continue;
    }
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (cursor < lines.length && /^\s*[-*+]\s+/.test(lines[cursor] ?? "")) {
        items.push((lines[cursor] ?? "").replace(/^\s*[-*+]\s+/, ""));
        cursor += 1;
      }
      blocks.push(`<ul>${items.map((item) => `<li>${renderInline(item)}</li>`).join("")}</ul>`);
      continue;
    }
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      let start = 1;
      const first = line.match(/^\s*(\d+)[.)]\s+/);
      if (first?.[1]) start = Number(first[1]);
      while (cursor < lines.length && /^\s*\d+[.)]\s+/.test(lines[cursor] ?? "")) {
        items.push((lines[cursor] ?? "").replace(/^\s*\d+[.)]\s+/, ""));
        cursor += 1;
      }
      const startAttr = start !== 1 ? ` start="${start}"` : "";
      blocks.push(`<ol${startAttr}>${items.map((item) => `<li>${renderInline(item)}</li>`).join("")}</ol>`);
      continue;
    }
    const paragraph: string[] = [line];
    cursor += 1;
    while (cursor < lines.length && (lines[cursor] ?? "").trim() !== "" && !isBlockStart(lines, cursor)) {
      paragraph.push(lines[cursor] ?? "");
      cursor += 1;
    }
    blocks.push(`<p>${paragraph.map(renderInline).join("<br>")}</p>`);
  }
  return blocks.join("\n");
}
