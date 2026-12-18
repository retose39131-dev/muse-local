import type { SandboxClientLike } from "./client.js";

const MIME_BY_EXTENSION: Record<string, string> = {
  ".md": "text/markdown",
  ".markdown": "text/markdown",
  ".mdx": "text/markdown",
  ".txt": "text/plain",
  ".text": "text/plain",
  ".log": "text/plain",
  ".json": "application/json",
  ".jsonl": "application/x-ndjson",
  ".yaml": "text/yaml",
  ".yml": "text/yaml",
  ".toml": "text/plain",
  ".ini": "text/plain",
  ".conf": "text/plain",
  ".env": "text/plain",
  ".xml": "application/xml",
  ".html": "text/html",
  ".htm": "text/html",
  ".css": "text/css",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".cjs": "text/javascript",
  ".jsx": "text/jsx",
  ".ts": "text/typescript",
  ".tsx": "text/tsx",
  ".py": "text/x-python",
  ".rb": "text/x-ruby",
  ".go": "text/x-go",
  ".rs": "text/x-rust",
  ".java": "text/x-java",
  ".c": "text/x-c",
  ".h": "text/x-c",
  ".cpp": "text/x-c++",
  ".sh": "text/x-shellscript",
  ".bash": "text/x-shellscript",
  ".zsh": "text/x-shellscript",
  ".csv": "text/csv",
  ".tsv": "text/tab-separated-values",
  ".sql": "text/plain",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
  ".ico": "image/x-icon",
  ".avif": "image/avif",
  ".tif": "image/tiff",
  ".tiff": "image/tiff",
  ".pdf": "application/pdf",
  ".zip": "application/zip",
  ".gz": "application/gzip",
  ".tgz": "application/gzip",
  ".tar": "application/x-tar",
  ".7z": "application/x-7z-compressed",
  ".rar": "application/vnd.rar",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".m4a": "audio/mp4",
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".exe": "application/octet-stream",
  ".bin": "application/octet-stream",
  ".sqlite": "application/vnd.sqlite3",
  ".sqlite3": "application/vnd.sqlite3",
  ".db": "application/vnd.sqlite3",
};

const BINARY_EXTENSIONS = new Set(
  Object.entries(MIME_BY_EXTENSION)
    .filter(([extension, mime]) => {
      if (extension === ".svg") return false;
      return (
        !mime.startsWith("text/") &&
        mime !== "application/json" &&
        mime !== "application/xml" &&
        mime !== "application/x-ndjson"
      );
    })
    .map(([extension]) => extension),
);

export function extensionOf(filePath: string): string {
  const base = filePath.replace(/\\/g, "/").split("/").pop() ?? filePath;
  const dot = base.lastIndexOf(".");
  if (dot <= 0) return "";
  return base.slice(dot).toLowerCase();
}

function isValidUtf8Sample(sample: Uint8Array): boolean {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const tryDecode = (length: number): boolean => {
    try {
      decoder.decode(sample.subarray(0, length));
      return true;
    } catch {
      return false;
    }
  };
  if (tryDecode(sample.length)) return true;
  // A 8KB sample can end in the middle of a multi-byte character. Trim up to
  // three trailing bytes before declaring the payload invalid UTF-8.
  if (sample.length > 3) {
    for (let trim = 1; trim <= 3; trim += 1) {
      if (tryDecode(sample.length - trim)) return true;
    }
  }
  return false;
}

export interface DetectedFileKind {
  isBinary: boolean;
  mimeType: string;
}

export function detectFileKind(
  filePath: string,
  bytes: Uint8Array,
): DetectedFileKind {
  const extension = extensionOf(filePath);
  const byExtension = MIME_BY_EXTENSION[extension];
  if (byExtension && BINARY_EXTENSIONS.has(extension)) {
    return { isBinary: true, mimeType: byExtension };
  }
  const sample = bytes.subarray(0, Math.min(bytes.length, 8 * 1024));
  const hasNullByte = sample.includes(0);
  const validUtf8 = isValidUtf8Sample(sample);
  if (hasNullByte || !validUtf8) {
    return {
      isBinary: true,
      mimeType: byExtension ?? "application/octet-stream",
    };
  }
  if (byExtension) {
    return { isBinary: false, mimeType: byExtension };
  }
  return { isBinary: false, mimeType: "text/plain" };
}

export function isTextMimeType(mimeType: string): boolean {
  const normalized = mimeType.toLowerCase();
  return (
    normalized.startsWith("text/") ||
    normalized === "application/json" ||
    normalized === "application/xml" ||
    normalized === "application/x-ndjson" ||
    normalized === "image/svg+xml" ||
    normalized === "text/javascript"
  );
}

export function contentTypeForMime(mimeType: string): string {
  return isTextMimeType(mimeType) ? `${mimeType}; charset=utf-8` : mimeType;
}

export interface SandboxFileBytes {
  path: string;
  bytes: Buffer;
  size: number;
  truncated: boolean;
}

export async function readSandboxFileBytes(
  client: SandboxClientLike,
  filePath: string,
  options: { signal?: AbortSignal } = {},
): Promise<SandboxFileBytes> {
  if (client.readFileRaw) {
    const raw = await client.readFileRaw(filePath, options);
    return {
      path: raw.path,
      bytes: Buffer.from(raw.contentBase64, "base64"),
      size: raw.size,
      truncated: raw.truncated,
    };
  }
  const text = await client.readFile(filePath, options);
  return {
    path: text.path,
    bytes: Buffer.from(text.content, "utf8"),
    size: text.size,
    truncated: text.truncated,
  };
}
