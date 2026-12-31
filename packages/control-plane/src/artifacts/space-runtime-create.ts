import { randomUUID } from "node:crypto";
import {
  MAX_ARTIFACT_TITLE_LENGTH,
  MAX_SPACE_ACTIONS_PER_SPACE,
  MAX_SPACE_SCHEMA_SQL_CHARS,
  MAX_SPACE_STATE_BYTES,
  SPACE_ICON_IDS,
  spaceActionSourceSchema,
  type SpaceActionSourceDto,
  type SpaceIconId,
} from "@muse/shared";
import { AppError } from "../errors.js";
import { publishWorkspaceArtifact } from "./artifact-workspace-publish.js";
import type {
  CreateFullstackSpaceInput,
  CreateFullstackSpaceResult,
  SpaceRuntimeContext,
} from "./space-runtime-contract.js";
import { insertSpaceDefinitionRow } from "./space-runtime-definition.js";
import {
  decorateArtifactWithDefinition,
  isRecord,
  toDefinitionDto,
} from "./space-runtime-dto.js";
import { validateSpaceSql } from "./space-db.js";

const MAX_FULLSTACK_HTML_CHARS = 2_000_000;
const VALID_ICON_SET = new Set<string>(SPACE_ICON_IDS);

export interface ValidatedCreateSpaceInput {
  title: string;
  html: string;
  actions: SpaceActionSourceDto[];
  schemaSql: string | null;
  initialState?: Record<string, unknown>;
  icon?: SpaceIconId;
}

export function validateCreateSpaceInput(
  input: CreateFullstackSpaceInput,
): ValidatedCreateSpaceInput {
  const title = typeof input.title === "string" ? input.title.trim() : "";
  if (!title || title.length > MAX_ARTIFACT_TITLE_LENGTH) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `title must be between 1 and ${MAX_ARTIFACT_TITLE_LENGTH} characters`,
    );
  }
  const html = typeof input.html === "string" ? input.html : "";
  if (!html || html.length > MAX_FULLSTACK_HTML_CHARS) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `html must be between 1 and ${MAX_FULLSTACK_HTML_CHARS} characters`,
    );
  }
  if (
    !Array.isArray(input.actions) ||
    input.actions.length < 1 ||
    input.actions.length > MAX_SPACE_ACTIONS_PER_SPACE
  ) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `actions must contain between 1 and ${MAX_SPACE_ACTIONS_PER_SPACE} entries`,
    );
  }
  const validatedActions: SpaceActionSourceDto[] = [];
  const seenNames = new Set<string>();
  for (const rawAction of input.actions) {
    const parsed = spaceActionSourceSchema.safeParse(rawAction);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        `Invalid Space action definition: ${issue?.path.join(".") || "action"} ${issue?.message ?? ""}`.trim(),
      );
    }
    if (seenNames.has(parsed.data.name)) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        `Duplicate Space action name "${parsed.data.name}"`,
      );
    }
    seenNames.add(parsed.data.name);
    validatedActions.push(parsed.data);
  }

  let schemaSql: string | null = null;
  if (input.schemaSql !== undefined) {
    if (typeof input.schemaSql !== "string") {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "schemaSql must be a string",
      );
    }
    if (input.schemaSql.length > MAX_SPACE_SCHEMA_SQL_CHARS) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        `schemaSql exceeds maximum length of ${MAX_SPACE_SCHEMA_SQL_CHARS} characters`,
      );
    }
    const trimmedSql = input.schemaSql.trim();
    if (trimmedSql.length > 0) {
      schemaSql = validateSpaceSql(trimmedSql, { allowMultiStatement: true });
    }
  }

  let initialState: Record<string, unknown> | undefined;
  if (input.initialState !== undefined) {
    if (!isRecord(input.initialState)) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "initialState must be a plain JSON object",
      );
    }
    const serialized = JSON.stringify(input.initialState);
    if (Buffer.byteLength(serialized, "utf8") > MAX_SPACE_STATE_BYTES) {
      throw new AppError(
        413,
        "SPACE_STATE_TOO_LARGE",
        `initialState exceeds maximum size of ${MAX_SPACE_STATE_BYTES} bytes`,
      );
    }
    initialState = input.initialState;
  }

  let icon: SpaceIconId | undefined;
  if (input.icon !== undefined) {
    if (!VALID_ICON_SET.has(input.icon)) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        `Unsupported Space icon "${String(input.icon)}"`,
      );
    }
    icon = input.icon;
  }

  return {
    title,
    html,
    actions: validatedActions,
    schemaSql,
    initialState,
    icon,
  };
}

export async function createFullstackSpace(
  context: SpaceRuntimeContext,
  input: CreateFullstackSpaceInput,
): Promise<CreateFullstackSpaceResult> {
  const validated = validateCreateSpaceInput(input);

  const published = await publishWorkspaceArtifact({
    artifacts: context.artifacts,
    sandbox: context.sandbox,
    threadId: input.threadId,
    runId: input.runId,
    signal: input.signal ?? new AbortController().signal,
    title: validated.title,
    body: validated.html,
    rawFileName: input.fileName ?? null,
    fallbackBase: `space-${randomUUID().slice(0, 8)}.html`,
    extension: ".html",
    kindLabel: "Fullstack Space",
  });

  try {
    let currentArtifact = published;
    if (validated.icon !== undefined || input.pinned !== undefined) {
      currentArtifact = context.artifacts.updateMetadata(published.id, {
        ...(validated.icon !== undefined ? { icon: validated.icon } : {}),
        ...(input.pinned !== undefined ? { pinned: input.pinned } : {}),
      });
    }

    const now = context.clock().getTime();
    const defRow = insertSpaceDefinitionRow(context.db, {
      artifactId: published.id,
      runtimeKind: "fullstack",
      actionsJson: JSON.stringify(validated.actions),
      schemaSql: validated.schemaSql,
      createdAt: now,
      updatedAt: now,
    });

    if (validated.schemaSql) {
      await context.spaceDb.initSchemaAsync(published.id, validated.schemaSql);
    }

    if (validated.initialState !== undefined) {
      await context.spaceStates.write(published.id, validated.initialState);
    }

    const definition = toDefinitionDto(
      defRow,
      context.spaceDb.hasDb(defRow.artifactId),
    );
    const decorated = decorateArtifactWithDefinition(currentArtifact, definition);
    context.realtime?.broadcast({
      type: "artifact.updated",
      threadId: decorated.threadId,
      artifact: decorated,
    });

    return { artifact: decorated, definition };
  } catch (error) {
    await context.spaceDb.remove(published.id).catch(() => undefined);
    await context.spaceStates.remove(published.id).catch(() => undefined);
    await context.artifacts.delete(published.id).catch(() => undefined);
    throw error;
  }
}
