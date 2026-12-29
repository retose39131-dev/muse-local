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
  ".svg",
  ".xml",
]);

export interface SafeDownloadHeadersInput {
  fileName: string;
  mimeType: string;
  byteLength: number;
  download?: boolean;
}

function baseMimeType(mimeType: string): string {
  return mimeType.split(";", 1)[0]?.trim().toLowerCase() ?? "";
}

function normalizedBasename(fileName: string): string {
  return fileName.replaceAll("\\", "/").split("/").pop()?.trim() || "file";
}

function contentTypeWithCharset(mimeType: string): string {
  const trimmed = mimeType.trim() || "application/octet-stream";
  const base = baseMimeType(trimmed);
  const needsCharset =
    base.startsWith("text/") ||
    base === "application/json" ||
    base === "application/x-ndjson" ||
    base === "image/svg+xml" ||
    base === "application/xml" ||
    base === "application/xhtml+xml";
  if (needsCharset && !/;\s*charset\s*=/i.test(trimmed)) {
    return `${trimmed}; charset=utf-8`;
  }
  return trimmed;
}

export function isActiveContentDownload(
  fileName: string,
  mimeType: string,
): boolean {
  if (ACTIVE_CONTENT_MIME_TYPES.has(baseMimeType(mimeType))) {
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
    "content-disposition": `${disposition}; filename="${headerSafeName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    "x-content-type-options": "nosniff",
    "content-security-policy": "sandbox; default-src 'none'",
    "cache-control": "no-store",
  };
}
