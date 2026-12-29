const ASCII_CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;

function parseCleanUrl(raw: string): URL | null {
  if (!raw || ASCII_CONTROL_CHAR_RE.test(raw)) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    return new URL(trimmed);
  } catch {
    return null;
  }
}

export function sanitizeMarkdownImageSrc(raw: string): string | null {
  const parsed = parseCleanUrl(raw);
  if (!parsed) return null;
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return null;
  }
  return parsed.hostname.trim().length > 0 ? parsed.toString() : null;
}

export function sanitizeMarkdownHref(raw: string): string | null {
  const parsed = parseCleanUrl(raw);
  if (!parsed) return null;
  if (parsed.protocol === "http:" || parsed.protocol === "https:") {
    return parsed.hostname.trim().length > 0 ? parsed.toString() : null;
  }
  if (parsed.protocol === "mailto:") {
    const recipient = parsed.pathname.trim();
    return recipient.length > 0 && !recipient.startsWith("//")
      ? parsed.toString()
      : null;
  }
  return null;
}
