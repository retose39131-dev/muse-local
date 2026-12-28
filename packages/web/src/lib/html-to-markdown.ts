import { alignmentMarker, type TableAlignment } from "./markdown-table";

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

function tableMarkdown(element: HTMLElement): string {
  const headerRow =
    element.querySelector("thead tr") ?? element.querySelector("tr");
  const bodyRows = [...element.querySelectorAll("tbody tr")];
  const headerCells = headerRow
    ? [...headerRow.children].map((cell) => inlineMarkdown(cell).trim())
    : [];
  const alignments: TableAlignment[] = headerRow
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
