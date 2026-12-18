import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import type { Context } from "hono";

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

async function safeStat(filePath: string) {
  try {
    return await stat(filePath);
  } catch {
    return null;
  }
}

function contentTypeFor(filePath: string): string {
  return (
    MIME_TYPES[path.extname(filePath).toLowerCase()] ??
    "application/octet-stream"
  );
}

export async function serveWebDist(
  c: Context,
  webDistDir: string,
): Promise<Response> {
  if (c.req.method !== "GET" && c.req.method !== "HEAD") {
    return c.json(
      { error: { code: "NOT_FOUND", message: "Route not found" } },
      404,
    );
  }

  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(c.req.url).pathname);
  } catch {
    return c.text("Bad Request", 400);
  }
  if (pathname.includes("\0")) {
    return c.text("Bad Request", 400);
  }

  const root = path.resolve(webDistDir);
  const relative = pathname.replace(/^\/+/, "");
  const candidate = path.resolve(
    root,
    relative.length === 0 ? "index.html" : relative,
  );
  const withinRoot =
    candidate === root || candidate.startsWith(`${root}${path.sep}`);

  if (!withinRoot) {
    return c.text("Not Found", 404);
  }

  let filePath = candidate;
  let info = await safeStat(filePath);

  if (!info || info.isDirectory()) {
    // Never rewrite missing static assets to the SPA shell.
    if (path.extname(pathname) !== "") {
      return c.text("Not Found", 404);
    }
    filePath = path.join(root, "index.html");
    info = await safeStat(filePath);
    if (!info || !info.isFile()) {
      return c.text("Web UI build not found", 404);
    }
  }

  if (!info.isFile()) {
    return c.text("Not Found", 404);
  }

  const body = await readFile(filePath);
  const headers = new Headers({
    "content-type": contentTypeFor(filePath),
    "content-length": String(body.byteLength),
    "cache-control": pathname.startsWith("/assets/")
      ? "public, max-age=31536000, immutable"
      : "no-cache",
  });

  return new Response(c.req.method === "HEAD" ? null : body, {
    status: 200,
    headers,
  });
}
