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
  ) {
    return trimmed;
  }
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
