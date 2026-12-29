export const ACTIVE_CONTENT_MIME_TYPES: ReadonlySet<string> = new Set([
  "text/html",
  "application/xhtml+xml",
  "image/svg+xml",
  "application/xml",
  "text/xml",
]);

export const ACTIVE_CONTENT_EXTENSIONS: ReadonlySet<string> = new Set([
  ".html",
  ".htm",
  ".xhtml",
  ".xht",
  ".svg",
  ".svgz",
  ".xml",
  ".xsl",
  ".xslt",
  ".mhtml",
  ".mht",
]);

export interface SafeDownloadHeadersInput {
  fileName: string;
  mimeType: string;
  byteLength: number;
  download?: boolean;
}

function baseMimeType(mimeType: string): string {
  return mimeType.replace(/[\r\n]+/g, "").split(";", 1)[0]?.trim().toLowerCase() ?? "";
}

function normalizedBasename(fileName: string): string {
  const cleaned = fileName
    .replace(/[\r\n]+/g, "")
    .replaceAll("\\", "/")
    .replace(/\/+$/, "");
  const leaf = cleaned.split("/").pop()?.trim() || "";
  if (!leaf || leaf === "." || leaf === "..") return "file";
  return leaf;
}

function encodeRfc5987ValueChars(value: string): string {
  return encodeURIComponent(value).replace(
    /['()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function contentTypeWithCharset(mimeType: string): string {
  const trimmed = mimeType.replace(/[\r\n]+/g, "").trim() || "application/octet-stream";
  const base = baseMimeType(trimmed);
  const needsCharset =
    base.startsWith("text/") ||
    base === "application/json" ||
    base === "application/x-ndjson" ||
    base === "image/svg+xml" ||
    base === "application/xml" ||
    base === "application/xhtml+xml" ||
    base.endsWith("+xml");
  if (needsCharset && !/;\s*charset\s*=/i.test(trimmed)) {
    return `${trimmed}; charset=utf-8`;
  }
  return trimmed;
}

export function isActiveContentDownload(
  fileName: string,
  mimeType: string,
): boolean {
  const base = baseMimeType(mimeType);
  if (ACTIVE_CONTENT_MIME_TYPES.has(base) || base.endsWith("+xml")) {
    return true;
  }
  const baseName = normalizedBasename(fileName);
  const dot = baseName.lastIndexOf(".");
  if (dot >= 0) {
    const ext = baseName.slice(dot).toLowerCase();
    if (ACTIVE_CONTENT_EXTENSIONS.has(ext)) {
      return true;
    }
  }
  return false;
}

export function sanitizeHttpHeaderValue(value: string): string {
  const stripped = value.replace(/[\u0000-\u001F\u007F]+/g, "").trim();
  if (!stripped) return "";
  try {
    return encodeURI(stripped).replace(/[^\x20-\x7E]+/g, "");
  } catch {
    return stripped.replace(/[^\x20-\x7E]+/g, "");
  }
}

export function buildSafeDownloadHeaders(
  input: SafeDownloadHeadersInput,
): Record<string, string> {
  const fileName = normalizedBasename(input.fileName);
  const headerSafeName = fileName.replace(/[^A-Za-z0-9._-]+/g, "_") || "file";
  const disposition =
    input.download === true || isActiveContentDownload(fileName, input.mimeType)
      ? "attachment"
      : "inline";
  return {
    "content-type": contentTypeWithCharset(input.mimeType),
    "content-length": String(input.byteLength),
    "content-disposition": `${disposition}; filename="${headerSafeName}"; filename*=UTF-8''${encodeRfc5987ValueChars(fileName)}`,
    "x-content-type-options": "nosniff",
    "content-security-policy": "sandbox; default-src 'none'",
    "cache-control": "no-store",
  };
}
