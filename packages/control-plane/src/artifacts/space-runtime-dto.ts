import {
  normalizeMimeType,
  SPACE_ACTION_CALLERS,
  spaceActionSourceSchema,
  type ArtifactDto,
  type SpaceActionCaller,
  type SpaceActionDeclarationDto,
  type SpaceActionInvocationDto,
  type SpaceActionSourceDto,
  type SpaceDefinitionDto,
  type SpaceRuntimeKind,
} from "@muse/shared";
import { spaceDefinitions, spacesActions } from "../db/schema.js";
import { AppError } from "../errors.js";
import { SpaceActionExecutionError } from "./space-action-contract.js";

export const MAX_PERSISTED_ACTION_RESULT_BYTES = 64 * 1024;

export type SpaceDefinitionRow = typeof spaceDefinitions.$inferSelect;
export type SpaceActionRow = typeof spacesActions.$inferSelect;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isHtmlSpace(
  artifact: Pick<ArtifactDto, "mimeType" | "fileName">,
): boolean {
  return (
    normalizeMimeType(artifact.mimeType) === "text/html" ||
    /\.html?$/i.test(artifact.fileName.trim())
  );
}

export function isSpaceActionCaller(value: string): value is SpaceActionCaller {
  return (SPACE_ACTION_CALLERS as readonly string[]).includes(value);
}

export function toActionDeclaration(
  action: SpaceActionSourceDto,
): SpaceActionDeclarationDto {
  return {
    name: action.name,
    description: action.description,
    ...(action.inputSchema !== undefined
      ? { inputSchema: action.inputSchema }
      : {}),
  };
}

export function parseStoredActions(actionsJson: string): SpaceActionSourceDto[] {
  try {
    const parsed: unknown = JSON.parse(actionsJson);
    if (!Array.isArray(parsed)) return [];
    const out: SpaceActionSourceDto[] = [];
    for (const item of parsed) {
      const checked = spaceActionSourceSchema.safeParse(item);
      if (checked.success) out.push(checked.data);
    }
    return out;
  } catch {
    return [];
  }
}

export function safeParseRecord(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function safeParseJson(raw: string | null): unknown {
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function safeSerializeResult(value: unknown): string {
  try {
    const serialized = JSON.stringify(value === undefined ? null : value);
    const bytes = Buffer.byteLength(serialized, "utf8");
    if (bytes <= MAX_PERSISTED_ACTION_RESULT_BYTES) {
      return serialized;
    }
    return JSON.stringify({
      truncated: true,
      byteLength: bytes,
      preview: serialized.slice(0, 4_096),
    });
  } catch {
    return "null";
  }
}

export function formatActionError(error: unknown): string {
  if (error instanceof SpaceActionExecutionError) {
    return error.message;
  }
  if (error instanceof AppError) {
    return `${error.code}: ${error.message}`;
  }
  if (error instanceof Error) {
    return error.message || error.name || "Space action failed";
  }
  return String(error);
}

export function mergeEmittedEvents(
  result: unknown,
  emittedEvents: readonly { event: string; payload: unknown }[],
): unknown {
  if (emittedEvents.length === 0) return result;
  if (isRecord(result)) {
    if ("events" in result) return result;
    return { ...result, events: [...emittedEvents] };
  }
  if (result === null || result === undefined) {
    return { events: [...emittedEvents] };
  }
  return { value: result, events: [...emittedEvents] };
}

export function toInvocationDto(row: SpaceActionRow): SpaceActionInvocationDto {
  return {
    id: row.id,
    artifactId: row.artifactId,
    action: row.action,
    caller: isSpaceActionCaller(row.caller) ? row.caller : "agent",
    runId: row.runId,
    threadId: row.threadId,
    input: safeParseRecord(row.inputJson),
    result: safeParseJson(row.resultJson),
    status: row.status === "error" ? "error" : "ok",
    error: row.error,
    durationMs: row.durationMs,
    createdAt: new Date(row.createdAt).toISOString(),
  };
}

export function toDefinitionDto(
  row: SpaceDefinitionRow,
  hasDb: boolean,
): SpaceDefinitionDto {
  const actions = parseStoredActions(row.actionsJson).map(toActionDeclaration);
  const runtimeKind: SpaceRuntimeKind =
    row.runtimeKind === "fullstack" ? "fullstack" : "static";
  return {
    artifactId: row.artifactId,
    runtimeKind,
    hasDb,
    actions,
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

export function decorateArtifactWithDefinition(
  dto: ArtifactDto,
  definition: SpaceDefinitionDto | null,
): ArtifactDto {
  if (!definition || definition.runtimeKind !== "fullstack") return dto;
  return {
    ...dto,
    runtimeKind: "fullstack",
    actions: definition.actions,
  };
}
