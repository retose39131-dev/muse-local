import { eq } from "drizzle-orm";
import type { MuseDatabase } from "../db/client.js";
import { spaceDefinitions } from "../db/schema.js";
import type { SpaceDefinitionRow } from "./space-runtime-dto.js";

export function findSpaceDefinitionRow(
  db: MuseDatabase,
  artifactId: string,
): SpaceDefinitionRow | undefined {
  return db
    .select()
    .from(spaceDefinitions)
    .where(eq(spaceDefinitions.artifactId, artifactId))
    .get();
}

export function insertSpaceDefinitionRow(
  db: MuseDatabase,
  values: typeof spaceDefinitions.$inferInsert,
): SpaceDefinitionRow {
  return db.insert(spaceDefinitions).values(values).returning().get();
}
