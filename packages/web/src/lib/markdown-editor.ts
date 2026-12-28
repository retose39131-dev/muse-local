export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const CODE_TOKEN_PREFIX = "\uE000CODE";
const CODE_TOKEN_SUFFIX = "\uE001";

export function sanitizeMarkdownUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const cleaned = trimmed.replace(/[\u0000-\u001F\u007F\s]+/g, "");
  const lower = cleaned.toLowerCase();
  if (
    lower.startsWith("http://") ||
    lower.startsWith("https://") ||
    lower.startsWith("mailto:") ||
    lower.startsWith("/") ||
    lower.startsWith("#") ||
    lower.startsWith("./") ||
    lower.startsWith("../")
  ) {
    return trimmed;
  }
  return null;
}

function renderInline(text: string): string {
  const codeSpans: string[] = [];
  let working = text.replace(/`([^`]+)`/g, (_match, code: string) => {
    const index = codeSpans.length;
    codeSpans.push(`<code>${escapeHtml(code)}</code>`);
    return `${CODE_TOKEN_PREFIX}${index}${CODE_TOKEN_SUFFIX}`;
  });
  working = escapeHtml(working);
  working = working
    .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_match, alt: string, url: string) => {
      const safe = sanitizeMarkdownUrl(url);
      return safe ? `<img src="${safe}" alt="${alt}">` : alt;
    })
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_match, label: string, url: string) => {
      const safe = sanitizeMarkdownUrl(url);
      return safe ? `<a href="${safe}">${label}</a>` : label;
    })
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(
      /(?<![\p{L}\p{N}])__([^_\n]+)__(?![\p{L}\p{N}])/gu,
      "<strong>$1</strong>",
    )
    .replace(/~~([^~]+)~~/g, "<del>$1</del>")
    .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
    .replace(
      /(?<![\p{L}\p{N}])_([^_\n]+)_(?![\p{L}\p{N}])/gu,
      "<em>$1</em>",
    );
  return working.replace(
    new RegExp(`${CODE_TOKEN_PREFIX}(\\d+)${CODE_TOKEN_SUFFIX}`, "g"),
    (_match, index: string) => codeSpans[Number(index)] ?? "",
  );
}

function splitTableCells(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  if (trimmed.endsWith("|")) trimmed = trimmed.slice(0, -1);
  const cells: string[] = [];
  let current = "";
  let escaped = false;
  for (const char of trimmed) {
    if (escaped) {
      if (char === "|") current += "|";
      else {
        current += "\\";
        current += char;
      }
      escaped = false;
      continue;
    }
    if (char === "\\") {
      escaped = true;
      continue;
    }
    if (char === "|") {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  if (escaped) current += "\\";
  cells.push(current.trim());
  return cells;
}

function isTableSeparator(line: string): boolean {
  if (!line.includes("-")) return false;
  const cells = splitTableCells(line);
  return (
    cells.length > 0 &&
    cells.every((cell) => /^:?-{3,}:?$/.test(cell.trim()))
  );
}

function parseTableAlignment(cell: string): "left" | "center" | "right" | null {
  const trimmed = cell.trim();
  if (!/^:?-{3,}:?$/.test(trimmed)) return null;
  const left = trimmed.startsWith(":");
  const right = trimmed.endsWith(":");
  if (left && right) return "center";
  if (right) return "right";
  if (left) return "left";
  return null;
}

function isTableStart(lines: string[], cursor: number): boolean {
  const header = lines[cursor] ?? "";
  const separator = lines[cursor + 1] ?? "";
  if (!header.includes("|")) return false;
  return isTableSeparator(separator);
}

function isHorizontalRule(line: string): boolean {
  return /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line);
}

function isBlockStart(lines: string[], cursor: number): boolean {
  const line = lines[cursor] ?? "";
  return (
    /^(#{1,6})\s+/.test(line) ||
    /^\s*(```|~~~)/.test(line) ||
    /^\s*>\s?/.test(line) ||
    /^\s*[-*+]\s+/.test(line) ||
    /^\s*\d+[.)]\s+/.test(line) ||
    isHorizontalRule(line) ||
    isTableStart(lines, cursor)
  );
}

function renderTable(
  headerLine: string,
  separatorLine: string,
  bodyLines: string[],
): string {
  const headerCells = splitTableCells(headerLine);
  const separators = splitTableCells(separatorLine);
  const alignments = separators.map(parseTableAlignment);
  const headerHtml = headerCells
    .map((cell, index) => {
      const align = alignments[index];
      return `<th${align ? ` align="${align}"` : ""}>${renderInline(cell)}</th>`;
    })
    .join("");
  const bodyHtml = bodyLines
    .map((line) => {
      const cells = splitTableCells(line);
      const columns = Math.max(headerCells.length, cells.length);
      const row = Array.from({ length: columns }, (_, index) => {
        const align = alignments[index];
        return `<td${align ? ` align="${align}"` : ""}>${renderInline(cells[index] ?? "")}</td>`;
      }).join("");
      return `<tr>${row}</tr>`;
    })
    .join("");
  return `<table><thead><tr>${headerHtml}</tr></thead><tbody>${bodyHtml}</tbody></table>`;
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
      while (
        cursor < lines.length &&
        (lines[cursor] ?? "").trim() !== "" &&
        (lines[cursor] ?? "").includes("|")
      ) {
        bodyLines.push(lines[cursor] ?? "");
        cursor += 1;
      }
      blocks.push(renderTable(headerLine, separatorLine, bodyLines));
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
    while (
      cursor < lines.length &&
      (lines[cursor] ?? "").trim() !== "" &&
      !isBlockStart(lines, cursor)
    ) {
      paragraph.push(lines[cursor] ?? "");
      cursor += 1;
    }
    blocks.push(`<p>${paragraph.map(renderInline).join("<br>")}</p>`);
  }
  return blocks.join("\n");
}

function inlineMarkdown(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  const element = node as HTMLElement;
  const tag = element.tagName.toLowerCase();
  if (tag === "br") return "\n";
  if (tag === "img") {
    const alt = element.getAttribute("alt") ?? "";
    const src = element.getAttribute("src") ?? "";
    return `![${alt}](${src})`;
  }
  const inner = [...element.childNodes].map(inlineMarkdown).join("");
  if (tag === "strong" || tag === "b") return `**${inner}**`;
  if (tag === "em" || tag === "i") return `*${inner}*`;
  if (tag === "del" || tag === "s") return `~~${inner}~~`;
  if (tag === "code") {
    if (inner.includes("`")) return `\`\`${inner}\`\``;
    return `\`${inner}\``;
  }
  if (tag === "a") {
    const href = element.getAttribute("href") ?? "";
    return `[${inner}](${href})`;
  }
  return inner;
}

function alignmentMarker(alignment: "left" | "center" | "right" | null): string {
  if (alignment === "right") return "---:";
  if (alignment === "center") return ":---:";
  if (alignment === "left") return ":---";
  return "---";
}

function tableMarkdown(element: HTMLElement): string {
  const headerRow =
    element.querySelector("thead tr") ?? element.querySelector("tr");
  const bodyRows = [...element.querySelectorAll("tbody tr")];
  const headerCells = headerRow
    ? [...headerRow.children].map((cell) => inlineMarkdown(cell).trim())
    : [];
  const alignments: Array<"left" | "center" | "right" | null> = headerRow
    ? [...headerRow.children].map((cell) => {
        const align = cell.getAttribute("align");
        return align === "left" || align === "center" || align === "right"
          ? align
          : null;
      })
    : [];
  const escapeCell = (cell: string) => cell.replace(/\|/g, "\\|");
  const formatRow = (cells: string[]) =>
    `| ${cells.map(escapeCell).join(" | ")} |`;
  const separator = `| ${alignments.map(alignmentMarker).join(" | ")} |`;
  const rows = bodyRows.map((row) =>
    formatRow(
      [...row.children].map((cell) => inlineMarkdown(cell).trim()),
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
  if (/^h[1-6]$/.test(tag)) {
    const level = Number(tag.slice(1));
    return `${"#".repeat(level)} ${inlineMarkdown(element).trim()}`;
  }
  if (tag === "pre") {
    const codeElement = element.querySelector("code");
    const content = (codeElement ?? element).textContent ?? "";
    const className = codeElement?.className ?? "";
    const language =
      codeElement?.getAttribute("data-language") ??
      className.match(/language-([\w+-]+)/)?.[1] ??
      "";
    if (content.length === 0) return `\`\`\`${language}\n\`\`\``;
    const closingNewline = content.endsWith("\n") ? "" : "\n";
    return `\`\`\`${language}\n${content}${closingNewline}\`\`\``;
  }
  if (tag === "blockquote") {
    const innerBlocks = [...element.children]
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
      .map((child) => `- ${inlineMarkdown(child).trim()}`)
      .join("\n");
  }
  if (tag === "ol") {
    const startAttr = Number(element.getAttribute("start") ?? "1");
    const start = Number.isFinite(startAttr) && startAttr > 0 ? startAttr : 1;
    return [...element.children]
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
    .map((child) => blockMarkdown(child))
    .filter((value) => value.length > 0);
  if (nestedBlocks.length > 0) return nestedBlocks.join("\n\n");
  return inlineMarkdown(element).trim();
}

export function htmlToMarkdown(html: string): string {
  if (typeof document === "undefined") return html;
  const container = document.createElement("div");
  container.innerHTML = html;
  const blocks: string[] = [];
  for (const node of [...container.childNodes]) {
    const markdown = blockMarkdown(node);
    if (markdown.length > 0) blocks.push(markdown);
  }
  return blocks.join("\n\n").trim();
}
