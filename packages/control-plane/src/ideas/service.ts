import { randomUUID } from "node:crypto";
import { desc, eq, ne } from "drizzle-orm";
import {
  IDEA_SOURCES,
  IDEA_STATUSES,
  type GoalDto,
  type IdeaCreateRequest,
  type IdeaDto,
  type IdeaGenerateRequest,
  type IdeaGenerateResponse,
  type IdeaSource,
  type IdeaStatus,
  type IdeaUpdateRequest,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { ideas } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { LlmGateway } from "../llm/gateway.js";
import type { ModelSettingsService } from "../llm/settings.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { UsageService } from "../usage/service.js";
import { STARTER_IDEAS, generateIdeasWithLlm } from "./ideas-generator.js";

type IdeaRow = typeof ideas.$inferSelect;

export interface IdeasServiceOptions {
  db: MuseDatabase;
  realtime?: RealtimeHub;
  clock?: () => Date;
  models?: ModelSettingsService;
  gateway?: LlmGateway;
  usage?: UsageService;
  memory?: { exportMarkdown(): string };
  goals?: { list(): GoalDto[] };
}

function isStatus(value: string): value is IdeaStatus {
  return (IDEA_STATUSES as readonly string[]).includes(value);
}

function isSource(value: string): value is IdeaSource {
  return (IDEA_SOURCES as readonly string[]).includes(value);
}

function toDto(row: IdeaRow): IdeaDto {
  return {
    id: row.id,
    category: row.category,
    title: row.title,
    description: row.description,
    prompt: row.prompt,
    status: isStatus(row.status) ? row.status : "active",
    source: isSource(row.source) ? row.source : "default",
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

export class IdeasService {
  private readonly db: MuseDatabase;
  private readonly realtime?: RealtimeHub;
  private readonly clock: () => Date;
  private readonly models?: ModelSettingsService;
  private readonly gateway?: LlmGateway;
  private readonly usage?: UsageService;
  private readonly memory?: { exportMarkdown(): string };
  private readonly goals?: { list(): GoalDto[] };

  constructor(options: IdeasServiceOptions) {
    this.db = options.db;
    this.realtime = options.realtime;
    this.clock = options.clock ?? (() => new Date());
    this.models = options.models;
    this.gateway = options.gateway;
    this.usage = options.usage;
    this.memory = options.memory;
    this.goals = options.goals;
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  private ensureSeeded(): void {
    const existing = this.db
      .select({ id: ideas.id })
      .from(ideas)
      .limit(1)
      .get();
    if (existing) return;
    const now = this.nowMs();
    for (const [index, seed] of STARTER_IDEAS.entries()) {
      const timestamp = now - index * 1_000;
      this.db
        .insert(ideas)
        .values({
          id: `idea_seed_${index + 1}`,
          category: seed.category,
          title: seed.title,
          description: seed.description,
          prompt: seed.prompt,
          status: "active",
          source: "default",
          createdAt: timestamp,
          updatedAt: timestamp,
        })
        .run();
    }
  }

  list(options: { status?: IdeaStatus | "all" } = {}): IdeaDto[] {
    this.ensureSeeded();
    const status = options.status ?? "active";
    const rows =
      status === "all"
        ? this.db
            .select()
            .from(ideas)
            .orderBy(desc(ideas.updatedAt), desc(ideas.createdAt), desc(ideas.id))
            .all()
        : this.db
            .select()
            .from(ideas)
            .where(eq(ideas.status, status))
            .orderBy(desc(ideas.updatedAt), desc(ideas.createdAt), desc(ideas.id))
            .all();
    return rows.map(toDto);
  }

  get(id: string): IdeaDto {
    const row = this.db.select().from(ideas).where(eq(ideas.id, id)).get();
    if (!row) {
      throw new AppError(404, "IDEA_NOT_FOUND", "Idea not found");
    }
    return toDto(row);
  }

  create(
    request: IdeaCreateRequest,
    options: { source?: IdeaSource } = {},
  ): IdeaDto {
    const title = request.title.trim();
    if (!title) {
      throw new AppError(400, "VALIDATION_ERROR", "Idea title is required");
    }
    const description = (request.description ?? "").trim();
    const prompt = (request.prompt ?? "").trim() || title;
    const now = this.nowMs();
    const row = this.db
      .insert(ideas)
      .values({
        id: `idea_${randomUUID().replaceAll("-", "").slice(0, 16)}`,
        category: (request.category ?? "个性化推荐").trim() || "个性化推荐",
        title,
        description,
        prompt,
        status: request.status ?? "active",
        source: options.source ?? request.source ?? "default",
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();
    const dto = toDto(row);
    this.realtime?.broadcast({ type: "idea.created", idea: dto });
    return dto;
  }

  update(id: string, patch: IdeaUpdateRequest): IdeaDto {
    this.get(id);
    const values: Partial<IdeaRow> = { updatedAt: this.nowMs() };
    if (patch.category !== undefined) {
      values.category = patch.category.trim() || "个性化推荐";
    }
    if (patch.title !== undefined) values.title = patch.title.trim();
    if (patch.description !== undefined) {
      values.description = (patch.description ?? "").trim();
    }
    if (patch.prompt !== undefined) {
      const prompt = (patch.prompt ?? "").trim();
      if (prompt) values.prompt = prompt;
    }
    if (patch.status !== undefined) values.status = patch.status;
    this.db.update(ideas).set(values).where(eq(ideas.id, id)).run();
    const dto = this.get(id);
    this.realtime?.broadcast({ type: "idea.updated", idea: dto });
    return dto;
  }

  delete(id: string): void {
    this.get(id);
    this.db.delete(ideas).where(eq(ideas.id, id)).run();
    this.realtime?.broadcast({ type: "idea.deleted", ideaId: id });
  }

  async generate(
    request: IdeaGenerateRequest = {},
  ): Promise<IdeaGenerateResponse> {
    if (!this.models || !this.gateway) {
      throw new AppError(
        400,
        "MODEL_NOT_CONFIGURED",
        "No model is configured for the reasoning role. Add a provider key and model route in Settings.",
      );
    }
    const route = this.models.resolveRoute("reasoning");
    this.ensureSeeded();
    const existingIdeas = this.db
      .select({ title: ideas.title })
      .from(ideas)
      .where(ne(ideas.status, "dismissed"))
      .all();
    const candidates = await generateIdeasWithLlm({
      route,
      gateway: this.gateway,
      usage: this.usage,
      request,
      memoriesMarkdown: this.memory?.exportMarkdown().trim() ?? "",
      goals: this.goals?.list() ?? [],
      existingTitles: existingIdeas.map((item) => item.title),
    });
    const created = candidates.map((candidate) =>
      this.create(candidate, { source: "agent" }),
    );
    return { ideas: created, generated: created.length };
  }
}
