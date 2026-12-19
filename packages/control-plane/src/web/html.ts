export function decodeHtmlEntities(text: string): string {
  const named: Record<string, string> = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    nbsp: " ",
    '#39': "'",
  };
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_match, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&#(\d+);/g, (_match, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&([a-z#0-9]+);/gi, (match, name: string) => named[name] ?? match);
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

export function extractHtmlTitle(html: string): string | null {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!match?.[1]) return null;
  const title = stripTags(match[1]);
  return title.length > 0 ? title : null;
}

/**
 * Lightweight readability pass that turns HTML into clean Markdown without
 * pulling in a heavyweight DOM parser. Scripts, styles and noise are removed
 * before headings, paragraphs, lists, links and inline emphasis are mapped.
 */
export function htmlToMarkdown(html: string): {
  title: string | null;
  markdown: string;
  text: string;
} {
  const title = extractHtmlTitle(html);
  let body = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|template|svg|canvas|iframe)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(script|style|noscript|template|svg|canvas|iframe)[^>]*\/>/gi, " ");
  const bodyMatch = body.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  if (bodyMatch?.[1]) body = bodyMatch[1];
  else body = body.replace(/<head[^>]*>[\s\S]*?<\/head>/i, " ");

  body = body
    .replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, (_match, code: string) => {
      const decoded = decodeHtmlEntities(code.replace(/<[^>]+>/g, ""));
      return `\n\n\`\`\`\n${decoded.trim()}\n\`\`\`\n\n`;
    })
    .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, (_match, code: string) => {
      return `\`${decodeHtmlEntities(code.replace(/<[^>]+>/g, ""))}\``;
    })
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_match, level: string, content: string) => {
      return `\n\n${"#".repeat(Number(level))} ${stripTags(content)}\n\n`;
    })
    .replace(/<strong[^>]*>([\s\S]*?)<\/strong>/gi, (_match, content: string) => {
      return `**${stripTags(content)}**`;
    })
    .replace(/<b[^>]*>([\s\S]*?)<\/b>/gi, (_match, content: string) => {
      return `**${stripTags(content)}**`;
    })
    .replace(/<em[^>]*>([\s\S]*?)<\/em>/gi, (_match, content: string) => {
      return `*${stripTags(content)}*`;
    })
    .replace(/<i[^>]*>([\s\S]*?)<\/i>/gi, (_match, content: string) => {
      return `*${stripTags(content)}*`;
    })
    .replace(/<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_match, href: string, label: string) => {
      const text = stripTags(label);
      return text ? `[${text}](${href})` : href;
    })
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_match, content: string) => {
      return `\n- ${stripTags(content)}`;
    })
    .replace(/<\/(p|div|section|article|header|footer|tr|ul|ol|table|blockquote)>/gi, "\n\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ");

  const markdown = decodeHtmlEntities(body)
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const text = markdown
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/```/g, ""))
    .replace(/[#*_>`[\]]/g, " ")
    .replace(/\n+/g, "\n")
    .trim();
  return { title, markdown, text };
}
