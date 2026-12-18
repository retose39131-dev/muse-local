import { cp, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const packageRoot = fileURLToPath(new URL("..", import.meta.url));
const source = path.join(packageRoot, "drizzle");
const destination = path.join(packageRoot, "dist", "drizzle");

await mkdir(destination, { recursive: true });
await cp(source, destination, { recursive: true });
console.log(`[muse-control] copied SQL migrations to ${destination}`);
