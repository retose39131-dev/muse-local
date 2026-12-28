import { inArray } from "drizzle-orm";
import type { MuseDatabase } from "../db/client.js";
import { runSteps } from "../db/schema.js";
import {
  collectBrowserScreenshotPaths,
  type BrowserScreenshotPaths,
} from "./artifact-paths.js";

export function loadBrowserScreenshotPaths(
  db: MuseDatabase,
  runIds: Iterable<string | null>,
): Map<string, BrowserScreenshotPaths> {
  const ids = [...new Set([...runIds].filter((id): id is string => Boolean(id)))];
  if (ids.length === 0) return new Map();
  const rows = db
    .select({
      runId: runSteps.runId,
      toolName: runSteps.toolName,
      output: runSteps.output,
    })
    .from(runSteps)
    .where(inArray(runSteps.runId, ids))
    .all();
  return collectBrowserScreenshotPaths(rows);
}
