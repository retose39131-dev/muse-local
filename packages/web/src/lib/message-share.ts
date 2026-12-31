import { escapeHtml, markdownToHtml } from "./markdown-editor";
import { normalizeHttpSourceUrl, type MessageSourceItem } from "./message-sources";

function escapeMarkdownLinkLabel(label: string): string {
  return label.replace(/\s+/g, " ").trim().replace(/[[\]\\]/g, "\\$&");
}

function escapeMarkdownLinkUrl(url: string): string {
  return url.replace(/\(/g, "%28").replace(/\)/g, "%29");
}

function sanitizeShareSources(
  sources: readonly MessageSourceItem[],
): Array<{ url: string; title: string; host: string }> {
  const result: Array<{ url: string; title: string; host: string }> = [];
  for (const source of sources) {
    const normalized = normalizeHttpSourceUrl(source.url);
    if (!normalized) continue;
    result.push({
      url: normalized.url,
      title: source.title.trim() || normalized.host,
      host: normalized.host,
    });
  }
  return result;
}

export function buildShareableMessageMarkdown(input: {
  content: string;
  createdAtLabel: string;
  sources: readonly MessageSourceItem[];
}): string {
  const parts: string[] = [input.content.trim()];
  const safeSources = sanitizeShareSources(input.sources);
  if (safeSources.length > 0) {
    const sourceLines = safeSources.map(
      (source) =>
        `- [${escapeMarkdownLinkLabel(source.title)}](${escapeMarkdownLinkUrl(source.url)})`,
    );
    parts.push("", "## Sources", ...sourceLines);
  }
  if (input.createdAtLabel) {
    parts.push("", `— Muse · ${input.createdAtLabel}`);
  }
  return parts.join("\n").trim();
}

export function buildShareableMessageHtml(input: {
  title: string;
  content: string;
  createdAtLabel: string;
  sources: readonly MessageSourceItem[];
  locale?: string;
}): string {
  const safeTitle = escapeHtml(input.title || "Muse");
  const safeDate = escapeHtml(input.createdAtLabel);
  const lang = input.locale === "en" ? "en" : "zh-CN";
  const bodyHtml = markdownToHtml(input.content.trim());
  const safeSources = sanitizeShareSources(input.sources);
  const sourcesHtml =
    safeSources.length > 0
      ? `<section class="sources"><h2>Sources</h2><ul>${safeSources
          .map(
            (source) =>
              `<li><a href="${escapeHtml(source.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(source.title)}</a> <span>(${escapeHtml(source.host)})</span></li>`,
          )
          .join("")}</ul></section>`
      : "";

  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${safeTitle}</title>
<style>
  :root { color-scheme: light dark; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; max-width: 720px; margin: 40px auto; padding: 0 20px; line-height: 1.7; }
  header { margin-bottom: 24px; opacity: 0.65; font-size: 13px; }
  article p { margin: 0 0 14px; word-break: break-word; }
  article h1, article h2, article h3, article h4 { margin: 20px 0 10px; line-height: 1.35; }
  article pre { padding: 12px 14px; border-radius: 10px; background: rgba(128,128,128,0.12); overflow-x: auto; }
  article code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.9em; }
  article blockquote { margin: 0 0 14px; padding-left: 14px; border-left: 3px solid rgba(128,128,128,0.35); opacity: 0.85; }
  article ul, article ol { margin: 0 0 14px; padding-left: 22px; }
  article table { width: 100%; border-collapse: collapse; margin: 0 0 14px; }
  article th, article td { border: 1px solid rgba(128,128,128,0.25); padding: 6px 10px; text-align: left; }
  .sources { margin-top: 28px; padding-top: 16px; border-top: 1px solid rgba(128,128,128,0.25); font-size: 14px; }
  .sources h2 { font-size: 14px; margin: 0 0 10px; opacity: 0.75; }
  .sources ul { margin: 0; padding-left: 18px; }
  .sources li { margin-bottom: 6px; }
</style>
</head>
<body>
  <header>Muse · ${safeDate}</header>
  <article>${bodyHtml}</article>
  ${sourcesHtml}
</body>
</html>`;
}

export function messageShareFilename(messageId: number): string {
  return `muse-message-${messageId}.html`;
}
