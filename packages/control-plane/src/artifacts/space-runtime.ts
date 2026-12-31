import { desc, eq, inArray } from "drizzle-orm";
import type {
  ArtifactDto,
  SpaceActionCaller,
  SpaceActionInvokeResponse,
  SpaceActionListResponse,
  SpaceDefinitionDto,
} from "@muse/shared";
import { runs, spaceDefinitions, spacesActions } from "../db/schema.js";
import {
  createFullstackSpace as createFullstackSpaceWithContext,
} from "./space-runtime-create.js";
import type {
  CreateFullstackSpaceInput,
  CreateFullstackSpaceResult,
  InvokeSpaceActionInput,
  SpaceRuntimeContext,
  SpaceRuntimeServiceOptions,
} from "./space-runtime-contract.js";
import { findSpaceDefinitionRow } from "./space-runtime-definition.js";
import {
  decorateArtifactWithDefinition,
  parseStoredActions,
  toActionDeclaration,
  toDefinitionDto,
  toInvocationDto,
  type SpaceDefinitionRow,
} from "./space-runtime-dto.js";
import { invokeRuntimeAction } from "./space-runtime-invoke.js";
import { SpaceDbManager } from "./space-db.js";

export type {
  CreateFullstackSpaceInput,
  CreateFullstackSpaceResult,
  InvokeSpaceActionInput,
  SpaceRuntimeServiceOptions,
} from "./space-runtime-contract.js";

export class SpaceRuntimeService {
  private readonly context: SpaceRuntimeContext;

  constructor(options: SpaceRuntimeServiceOptions) {
    let spaceDb: SpaceDbManager;
    if (options.spaceDb) {
      spaceDb = options.spaceDb;
    } else if (options.dataDir) {
      spaceDb = new SpaceDbManager(options.dataDir);
    } else {
      throw new Error("SpaceRuntimeService requires either spaceDb or dataDir");
    }
    this.context = {
      db: options.db,
      artifacts: options.artifacts,
      sandbox: options.sandbox,
      spaceStates: options.spaceStates,
      spaceDb,
      realtime: options.realtime,
      sentinel: options.sentinel,
      tools: options.tools,
      llmGateway: options.llmGateway,
      models: options.models,
      usage: options.usage,
      clock: options.clock ?? (() => new Date()),
      actionTimeoutMs: options.actionTimeoutMs,
    };
  }

  private getDefinitionRow(artifactId: string): SpaceDefinitionRow | undefined {
    return findSpaceDefinitionRow(this.context.db, artifactId);
  }

  private toDefinitionDto(row: SpaceDefinitionRow): SpaceDefinitionDto {
    return toDefinitionDto(
      row,
      this.context.spaceDb.hasDb(row.artifactId),
    );
  }

  async createFullstackSpace(
    input: CreateFullstackSpaceInput,
  ): Promise<CreateFullstackSpaceResult> {
    return await createFullstackSpaceWithContext(this.context, input);
  }

  async invokeAction(
    input: InvokeSpaceActionInput,
  ): Promise<SpaceActionInvokeResponse> {
    return await invokeRuntimeAction(this.context, input);
  }

  getDefinition(artifactId: string): SpaceDefinitionDto | null {
    const row = this.getDefinitionRow(artifactId);
    return row ? this.toDefinitionDto(row) : null;
  }

  getResolvedDefinition(artifactId: string): SpaceDefinitionDto {
    const artifact = this.context.artifacts.get(artifactId);
    const existing = this.getDefinition(artifact.id);
    if (existing) return existing;
    return {
      artifactId: artifact.id,
      runtimeKind: "static",
      hasDb: this.context.spaceDb.hasDb(artifact.id),
      actions: [],
      updatedAt: artifact.updatedAt ?? artifact.createdAt,
    };
  }

  listActions(
    artifactId: string,
    options: { limit?: number } = {},
  ): SpaceActionListResponse {
    const artifact = this.context.artifacts.get(artifactId);
    const def = this.getDefinition(artifact.id);
    const rawLimit = options.limit ?? 50;
    const limit = Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(100, Math.floor(rawLimit)))
      : 50;
    const rows = this.context.db
      .select()
      .from(spacesActions)
      .where(eq(spacesActions.artifactId, artifact.id))
      .orderBy(desc(spacesActions.createdAt), desc(spacesActions.id))
      .limit(limit)
      .all();

    return {
      artifactId: artifact.id,
      runtimeKind: def?.runtimeKind ?? "static",
      hasDb: def?.hasDb ?? this.context.spaceDb.hasDb(artifact.id),
      actions: def?.actions ?? [],
      invocations: rows.map(toInvocationDto),
    };
  }

  resolveCallerForRun(runId: string | null | undefined): SpaceActionCaller {
    const key = typeof runId === "string" ? runId.trim() : "";
    if (!key) return "agent";
    const row = this.context.db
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
    return decorateArtifactWithDefinition(dto, this.getDefinition(dto.id));
  }

  decorateArtifacts(dtos: readonly ArtifactDto[]): ArtifactDto[] {
    if (dtos.length === 0) return [];
    const ids = dtos.map((dto) => dto.id);
    const rows = this.context.db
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
    await this.context.spaceDb.remove(artifactId);
  }

  async resetAllSpaceData(): Promise<void> {
    await this.context.spaceDb.removeAll();
    await this.context.spaceStates.clearAll();
    this.context.artifacts.clearMetadata();
  }

  close(): void {
    this.context.spaceDb.closeAll();
  }
}
