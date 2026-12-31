import { randomUUID } from "node:crypto";
import { desc, eq, inArray } from "drizzle-orm";
import {
  MAX_ARTIFACT_TITLE_LENGTH,
  MAX_SPACE_ACTIONS_PER_SPACE,
  MAX_SPACE_ACTION_INPUT_BYTES,
  MAX_SPACE_SCHEMA_SQL_CHARS,
  MAX_SPACE_STATE_BYTES,
  SPACE_ACTION_CALLERS,
  SPACE_ACTION_NAME_RE,
  SPACE_ICON_IDS,
  normalizeMimeType,
  spaceActionSourceSchema,
  type ArtifactDto,
  type SpaceActionCaller,
  type SpaceActionDeclarationDto,
  type SpaceActionInvocationDto,
  type SpaceActionInvokeResponse,
  type SpaceActionListResponse,
  type SpaceActionSourceDto,
  type SpaceDefinitionDto,
  type SpaceIconId,
  type SpaceRuntimeKind,
} from "@muse/shared";
import type { AgentToolRegistry } from "../agent/tools.js";
import type { MuseDatabase } from "../db/client.js";
import { runs, spaceDefinitions, spacesActions } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { LlmGateway } from "../llm/gateway.js";
import type { ModelSettingsService } from "../llm/settings.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { SandboxClientLike } from "../sandbox/client.js";
import type { SentinelService } from "../sentinel/service.js";
import type { UsageService } from "../usage/service.js";
import { publishWorkspaceArtifact } from "./artifact-workspace-publish.js";
import type { ArtifactService } from "./service.js";
import {
  SpaceActionExecutionError,
  runSpaceAction,
  type SpaceEmittedEvent,
} from "./space-action-runner.js";
import { SpaceDbManager, validateSpaceSql } from "./space-db.js";
import type { SpaceStateStore } from "./space-state-store.js";

const MAX_FULLSTACK_HTML_CHARS = 2_000_000;
const MAX_PERSISTED_ACTION_RESULT_BYTES = 64 * 1024;
const BUILTIN_STATE_ACTIONS = new Set([
  "get_state",
  "set_state",
  "patch_state",
]);
const VALID_ICON_SET = new Set<string>(SPACE_ICON_IDS);

type SpaceDefinitionRow = typeof spaceDefinitions.$inferSelect;
type SpaceActionRow = typeof spacesActions.$inferSelect;

export interface SpaceRuntimeServiceOptions {
  db: MuseDatabase;
  artifacts: ArtifactService;
  sandbox: SandboxClientLike;
  spaceStates: SpaceStateStore;
  spaceDb?: SpaceDbManager;
  dataDir?: string;
  realtime?: RealtimeHub;
  sentinel?: SentinelService;
  tools?: AgentToolRegistry;
  llmGateway?: LlmGateway;
  models?: ModelSettingsService;
  usage?: UsageService;
  clock?: () => Date;
  actionTimeoutMs?: number;
}

export interface CreateFullstackSpaceInput {
  title: string;
  html: string;
  actions: readonly SpaceActionSourceDto[];
  schemaSql?: string;
  initialState?: Record<string, unknown>;
  fileName?: string;
  icon?: SpaceIconId;
  pinned?: boolean;
  threadId: string;
  runId: string;
  signal?: AbortSignal;
}

export interface CreateFullstackSpaceResult {
  artifact: ArtifactDto;
  definition: SpaceDefinitionDto;
}

export interface InvokeSpaceActionInput {
  artifactId: string;
  action: string;
  input?: Record<string, unknown>;
  caller: SpaceActionCaller;
  runId?: string | null;
  threadId?: string | null;
  signal?: AbortSignal;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isHtmlSpace(
  artifact: Pick<ArtifactDto, "mimeType" | "fileName">,
): boolean {
  return (
    normalizeMimeType(artifact.mimeType) === "text/html" ||
    /\.html?$/i.test(artifact.fileName.trim())
  );
}

function isSpaceActionCaller(value: string): value is SpaceActionCaller {
  return (SPACE_ACTION_CALLERS as readonly string[]).includes(value);
}

function toActionDeclaration(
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

function parseStoredActions(actionsJson: string): SpaceActionSourceDto[] {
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

function safeParseRecord(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function safeParseJson(raw: string | null): unknown {
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function safeSerializeResult(value: unknown): string {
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

function formatActionError(error: unknown): string {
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

function mergeEmittedEvents(
  result: unknown,
  emittedEvents: readonly SpaceEmittedEvent[],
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

function toInvocationDto(row: SpaceActionRow): SpaceActionInvocationDto {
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

export class SpaceRuntimeService {
  private readonly db: MuseDatabase;
  private readonly artifacts: ArtifactService;
  private readonly sandbox: SandboxClientLike;
  private readonly spaceStates: SpaceStateStore;
  private readonly spaceDb: SpaceDbManager;
  private readonly realtime?: RealtimeHub;
  private readonly sentinel?: SentinelService;
  private readonly tools?: AgentToolRegistry;
  private readonly llmGateway?: LlmGateway;
  private readonly models?: ModelSettingsService;
  private readonly usage?: UsageService;
  private readonly clock: () => Date;
  private readonly actionTimeoutMs?: number;

  constructor(options: SpaceRuntimeServiceOptions) {
    this.db = options.db;
    this.artifacts = options.artifacts;
    this.sandbox = options.sandbox;
    this.spaceStates = options.spaceStates;
    if (options.spaceDb) {
      this.spaceDb = options.spaceDb;
    } else if (options.dataDir) {
      this.spaceDb = new SpaceDbManager(options.dataDir);
    } else {
      throw new Error("SpaceRuntimeService requires either spaceDb or dataDir");
    }
    this.realtime = options.realtime;
    this.sentinel = options.sentinel;
    this.tools = options.tools;
    this.llmGateway = options.llmGateway;
    this.models = options.models;
    this.usage = options.usage;
    this.clock = options.clock ?? (() => new Date());
    this.actionTimeoutMs = options.actionTimeoutMs;
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  private getDefinitionRow(artifactId: string): SpaceDefinitionRow | undefined {
    return this.db
      .select()
      .from(spaceDefinitions)
      .where(eq(spaceDefinitions.artifactId, artifactId))
      .get();
  }

  private toDefinitionDto(row: SpaceDefinitionRow): SpaceDefinitionDto {
    const actions = parseStoredActions(row.actionsJson).map(toActionDeclaration);
    const runtimeKind: SpaceRuntimeKind =
      row.runtimeKind === "fullstack" ? "fullstack" : "static";
    return {
      artifactId: row.artifactId,
      runtimeKind,
      hasDb: this.spaceDb.hasDb(row.artifactId),
      actions,
      updatedAt: new Date(row.updatedAt).toISOString(),
    };
  }

  private validateCreateInput(input: CreateFullstackSpaceInput): {
    title: string;
    html: string;
    actions: SpaceActionSourceDto[];
    schemaSql: string | null;
    initialState?: Record<string, unknown>;
    icon?: SpaceIconId;
  } {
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

  async createFullstackSpace(
    input: CreateFullstackSpaceInput,
  ): Promise<CreateFullstackSpaceResult> {
    const validated = this.validateCreateInput(input);

    const published = await publishWorkspaceArtifact({
      artifacts: this.artifacts,
      sandbox: this.sandbox,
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
        currentArtifact = this.artifacts.updateMetadata(published.id, {
          ...(validated.icon !== undefined ? { icon: validated.icon } : {}),
          ...(input.pinned !== undefined ? { pinned: input.pinned } : {}),
        });
      }

      const now = this.nowMs();
      const defRow = this.db
        .insert(spaceDefinitions)
        .values({
          artifactId: published.id,
          runtimeKind: "fullstack",
          actionsJson: JSON.stringify(validated.actions),
          schemaSql: validated.schemaSql,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();

      if (validated.schemaSql) {
        await this.spaceDb.initSchemaAsync(published.id, validated.schemaSql);
      }

      if (validated.initialState !== undefined) {
        await this.spaceStates.write(published.id, validated.initialState);
      }

      const definition = this.toDefinitionDto(defRow);
      const decorated = this.decorateArtifact(currentArtifact);
      this.realtime?.broadcast({
        type: "artifact.updated",
        threadId: decorated.threadId,
        artifact: decorated,
      });

      return { artifact: decorated, definition };
    } catch (error) {
      await this.spaceDb.remove(published.id).catch(() => undefined);
      await this.spaceStates.remove(published.id).catch(() => undefined);
      await this.artifacts.delete(published.id).catch(() => undefined);
      throw error;
    }
  }

  private async runBuiltinStateAction(
    artifactId: string,
    actionName: string,
    input: Record<string, unknown>,
  ): Promise<{
    result: unknown;
    state: Record<string, unknown>;
    stateMutated: boolean;
    stateUpdatedAt: string | null;
  }> {
    if (actionName === "get_state") {
      const current = await this.spaceStates.read(artifactId);
      return {
        result: current.state,
        state: current.state,
        stateMutated: false,
        stateUpdatedAt: current.updatedAt,
      };
    }

    if (actionName === "set_state") {
      let nextState: Record<string, unknown>;
      if ("state" in input) {
        if (!isRecord(input.state)) {
          throw new SpaceActionExecutionError(
            "INVALID_SPACE_STATE",
            "INVALID_SPACE_STATE: set_state requires input.state to be a plain JSON object",
          );
        }
        nextState = input.state;
      } else {
        nextState = input;
      }
      const written = await this.spaceStates.write(artifactId, nextState);
      return {
        result: written.state,
        state: written.state,
        stateMutated: true,
        stateUpdatedAt: written.updatedAt,
      };
    }

    // patch_state
    let patch: Record<string, unknown>;
    if ("patch" in input) {
      if (!isRecord(input.patch)) {
        throw new SpaceActionExecutionError(
          "INVALID_SPACE_STATE",
          "INVALID_SPACE_STATE: patch_state requires input.patch to be a plain JSON object",
        );
      }
      patch = input.patch;
    } else {
      patch = input;
    }
    const written = await this.spaceStates.patch(artifactId, patch);
    return {
      result: written.state,
      state: written.state,
      stateMutated: true,
      stateUpdatedAt: written.updatedAt,
    };
  }

  async invokeAction(
    input: InvokeSpaceActionInput,
  ): Promise<SpaceActionInvokeResponse> {
    const artifact = this.artifacts.get(input.artifactId);
    const actionName = typeof input.action === "string" ? input.action.trim() : "";
    if (!actionName || !SPACE_ACTION_NAME_RE.test(actionName)) {
      throw new AppError(
        400,
        "INVALID_ACTION_NAME",
        `Invalid Space action name "${actionName}"`,
      );
    }

    const actionInput = input.input ?? {};
    if (!isRecord(actionInput)) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "Action input must be a plain JSON object",
      );
    }
    const inputJson = JSON.stringify(actionInput);
    if (Buffer.byteLength(inputJson, "utf8") > MAX_SPACE_ACTION_INPUT_BYTES) {
      throw new AppError(
        413,
        "SPACE_ACTION_INPUT_TOO_LARGE",
        `Action input exceeds maximum size of ${MAX_SPACE_ACTION_INPUT_BYTES} bytes`,
      );
    }

    const defRow = this.getDefinitionRow(artifact.id);
    const declaredActions = defRow ? parseStoredActions(defRow.actionsJson) : [];
    const customAction = declaredActions.find((item) => item.name === actionName);
    const isBuiltinFallback =
      !customAction && BUILTIN_STATE_ACTIONS.has(actionName);

    if (!customAction && !isBuiltinFallback) {
      throw new AppError(
        404,
        "SPACE_ACTION_NOT_FOUND",
        `Space action "${actionName}" was not found on Artifact ${artifact.id}`,
      );
    }
    if (isBuiltinFallback && !isHtmlSpace(artifact)) {
      throw new AppError(
        400,
        "SPACE_ACTION_NOT_SUPPORTED",
        `Built-in state action "${actionName}" is only supported on HTML Spaces`,
      );
    }

    const invocationId = randomUUID();
    const startedAt = Date.now();

    try {
      let finalResult: unknown;
      let finalState: Record<string, unknown> | undefined;

      if (customAction) {
        const outcome = await runSpaceAction({
          artifact,
          code: customAction.code,
          input: actionInput,
          spaceDb: this.spaceDb,
          spaceStates: this.spaceStates,
          sentinel: this.sentinel,
          tools: this.tools,
          llmGateway: this.llmGateway,
          models: this.models,
          usage: this.usage,
          threadId: input.threadId ?? artifact.threadId,
          runId: input.runId ?? null,
          timeoutMs: this.actionTimeoutMs,
          signal: input.signal,
        });
        finalResult = mergeEmittedEvents(outcome.result, outcome.emittedEvents);
        finalState = outcome.state;
      } else {
        const outcome = await this.runBuiltinStateAction(
          artifact.id,
          actionName,
          actionInput,
        );
        finalResult = outcome.result;
        finalState = outcome.state;
      }

      const durationMs = Math.max(0, Date.now() - startedAt);
      const createdAt = this.nowMs();
      const invokedAt = new Date(createdAt).toISOString();

      this.db
        .insert(spacesActions)
        .values({
          id: invocationId,
          artifactId: artifact.id,
          action: actionName,
          caller: input.caller,
          runId: input.runId ?? null,
          threadId: input.threadId ?? artifact.threadId,
          inputJson,
          resultJson: safeSerializeResult(finalResult),
          status: "ok",
          error: null,
          durationMs,
          createdAt,
        })
        .run();

      this.realtime?.broadcast({
        type: "space.action.invoked",
        artifactId: artifact.id,
        action: actionName,
        caller: input.caller,
        invocationId,
        input: actionInput,
        result: finalResult,
        ...(finalState !== undefined ? { state: finalState } : {}),
        invokedAt,
      });

      return {
        ok: true,
        artifactId: artifact.id,
        action: actionName,
        invocationId,
        result: finalResult,
        ...(finalState !== undefined ? { state: finalState } : {}),
        durationMs,
        invokedAt,
      };
    } catch (error) {
      const durationMs = Math.max(0, Date.now() - startedAt);
      const createdAt = this.nowMs();
      const invokedAt = new Date(createdAt).toISOString();
      const errorText = formatActionError(error);

      this.db
        .insert(spacesActions)
        .values({
          id: invocationId,
          artifactId: artifact.id,
          action: actionName,
          caller: input.caller,
          runId: input.runId ?? null,
          threadId: input.threadId ?? artifact.threadId,
          inputJson,
          resultJson: null,
          status: "error",
          error: errorText,
          durationMs,
          createdAt,
        })
        .run();

      if (
        error instanceof SpaceActionExecutionError &&
        error.stateMutated &&
        error.state !== undefined
      ) {
        this.realtime?.broadcast({
          type: "space.state.updated",
          artifactId: artifact.id,
          state: error.state,
          updatedAt: error.stateUpdatedAt ?? invokedAt,
        });
      }

      return {
        ok: false,
        artifactId: artifact.id,
        action: actionName,
        invocationId,
        result: null,
        error: errorText,
        durationMs,
        invokedAt,
      };
    }
  }

  getDefinition(artifactId: string): SpaceDefinitionDto | null {
    const row = this.getDefinitionRow(artifactId);
    return row ? this.toDefinitionDto(row) : null;
  }

  getResolvedDefinition(artifactId: string): SpaceDefinitionDto {
    const artifact = this.artifacts.get(artifactId);
    const existing = this.getDefinition(artifact.id);
    if (existing) return existing;
    return {
      artifactId: artifact.id,
      runtimeKind: "static",
      hasDb: this.spaceDb.hasDb(artifact.id),
      actions: [],
      updatedAt: artifact.updatedAt ?? artifact.createdAt,
    };
  }

  listActions(
    artifactId: string,
    options: { limit?: number } = {},
  ): SpaceActionListResponse {
    const artifact = this.artifacts.get(artifactId);
    const def = this.getDefinition(artifact.id);
    const rawLimit = options.limit ?? 50;
    const limit = Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(100, Math.floor(rawLimit)))
      : 50;
    const rows = this.db
      .select()
      .from(spacesActions)
      .where(eq(spacesActions.artifactId, artifact.id))
      .orderBy(desc(spacesActions.createdAt), desc(spacesActions.id))
      .limit(limit)
      .all();

    return {
      artifactId: artifact.id,
      runtimeKind: def?.runtimeKind ?? "static",
      hasDb: def?.hasDb ?? this.spaceDb.hasDb(artifact.id),
      actions: def?.actions ?? [],
      invocations: rows.map(toInvocationDto),
    };
  }

  resolveCallerForRun(runId: string | null | undefined): SpaceActionCaller {
    const key = typeof runId === "string" ? runId.trim() : "";
    if (!key) return "agent";
    const row = this.db
      .select({ routineId: runs.routineId, runKind: runs.runKind })
      .from(runs)
      .where(eq(runs.id, key))
      .get();
    if (row && (row.routineId !== null || row.runKind === "routine")) {
      return "routine";
    }
    return "agent";
  }

  decorateArtifact(dto: ArtifactDto): ArtifactDto {
    const def = this.getDefinition(dto.id);
    if (!def || def.runtimeKind !== "fullstack") return dto;
    return {
      ...dto,
      runtimeKind: "fullstack",
      actions: def.actions,
    };
  }

  decorateArtifacts(dtos: readonly ArtifactDto[]): ArtifactDto[] {
    if (dtos.length === 0) return [];
    const ids = dtos.map((dto) => dto.id);
    const rows = this.db
      .select()
      .from(spaceDefinitions)
      .where(inArray(spaceDefinitions.artifactId, ids))
      .all();
    if (rows.length === 0) return [...dtos];
    const byId = new Map<string, SpaceDefinitionRow>();
    for (const row of rows) {
      byId.set(row.artifactId, row);
    }
    return dtos.map((dto) => {
      const row = byId.get(dto.id);
      if (!row || row.runtimeKind !== "fullstack") return dto;
      return {
        ...dto,
        runtimeKind: "fullstack",
        actions: parseStoredActions(row.actionsJson).map(toActionDeclaration),
      };
    });
  }

  async deleteSpaceData(artifactId: string): Promise<void> {
    await this.spaceDb.remove(artifactId);
  }

  async resetAllSpaceData(): Promise<void> {
    await this.spaceDb.removeAll();
    await this.spaceStates.clearAll();
    this.artifacts.clearMetadata();
  }

  close(): void {
    this.spaceDb.closeAll();
  }
}
