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
import type { LlmConversationMessage, LlmGateway } from "../llm/gateway.js";
import type { ModelSettingsService } from "../llm/settings.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { UsageService } from "../usage/service.js";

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

interface SeedIdea {
  category: string;
  title: string;
  description: string;
  prompt: string;
}

const STARTER_IDEAS: SeedIdea[] = [
  {
    category: "日常生活",
    title: "把每周账单整理成清晰清单",
    description:
      "把邮件里的账单、订阅和到期提醒汇总成一份每周清单，避免遗漏扣费。",
    prompt: "帮我把本周的账单、订阅和到期提醒整理成清晰清单。",
  },
  {
    category: "日常生活",
    title: "规划一周健康晚餐",
    description: "结合冰箱食材与饮食偏好，生成一周晚餐计划与购物清单。",
    prompt: "帮我根据饮食偏好规划一周健康晚餐，并整理购物清单。",
  },
  {
    category: "效率提升",
    title: "把收件箱整理成每日行动清单",
    description: "每天早上汇总邮件、日程与待办，标出需要优先回复的事项。",
    prompt: "每天早上帮我整理收件箱，并生成今日行动清单。",
  },
  {
    category: "效率提升",
    title: "每周复盘时间都花在哪里",
    description: "汇总本周任务与日程，找出可以压缩或自动化的重复事项。",
    prompt: "帮我复盘本周时间分配，并提出可以自动化的重复事项。",
  },
  {
    category: "学习成长",
    title: "为想学的主题生成一周学习计划",
    description: "把零散资料整理成循序渐进的每日学习任务与复盘问题。",
    prompt: "帮我为一个感兴趣的主题制定一周学习计划。",
  },
  {
    category: "财务管理",
    title: "追踪固定订阅与续费日期",
    description: "整理所有周期性订阅，提前提醒即将续费的项目。",
    prompt: "帮我整理所有周期性订阅，并在续费前提醒我。",
  },
  {
    category: "健康生活",
    title: "建立可持续的运动与睡眠节奏",
    description: "根据目标与日程安排轻量运动、拉伸和规律作息提醒。",
    prompt: "帮我制定可持续的运动与睡眠节奏，并定期回顾执行情况。",
  },
];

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

function extractJsonArray(text: string): unknown[] {
  let source = text.trim();
  const fenced = source.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) source = fenced[1].trim();
  const start = source.indexOf("[");
  const end = source.lastIndexOf("]");
  if (start !== -1 && end > start) {
    source = source.slice(start, end + 1);
  }
  const parsed: unknown = JSON.parse(source);
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === "object") {
    const record = parsed as Record<string, unknown>;
    if (Array.isArray(record.ideas)) return record.ideas;
  }
  return [];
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
    const count = request.count ?? 4;
    this.ensureSeeded();
    const existingIdeas = this.db
      .select({ title: ideas.title })
      .from(ideas)
      .where(ne(ideas.status, "dismissed"))
      .all();
    const memories = this.memory?.exportMarkdown().trim() ?? "";
    const goalList = this.goals?.list() ?? [];
    const goalSummary = goalList
      .map(
        (goal) =>
          `- [${goal.status}/${goal.category}] ${goal.title}${goal.description ? `：${goal.description}` : ""}`,
      )
      .join("\n");
    const existingSummary = existingIdeas
      .map((item) => `- ${item.title}`)
      .join("\n");
    const messages: LlmConversationMessage[] = [
      {
        role: "system",
        content:
          `你是 Muse，主人的个人 AI 助理。请结合主人的长期记忆与目标，用简体中文提出 ${count} 个新的、可立即着手执行的个性化点子。\n` +
          "只返回 JSON 数组，不要解释。每个元素包含 category、title、description、prompt 四个字符串字段。\n" +
          "不要重复已有点子，不要使用英文模板，每个点子都要具体且贴合主人的记忆或目标。",
      },
      {
        role: "user",
        content: [
          `请生成 ${count} 个新点子。`,
          request.category ? `偏好分类：${request.category}` : "",
          request.focus ? `参考方向：${request.focus}` : "",
          memories ? `关于主人的记忆：\n${memories}` : "目前还没有长期记忆。",
          goalSummary ? `主人的目标：\n${goalSummary}` : "目前还没有设定目标。",
          existingSummary ? `已有点子（避免重复）：\n${existingSummary}` : "",
        ]
          .filter((part) => part.trim().length > 0)
          .join("\n\n"),
      },
    ];
    const runId = `ideas_${randomUUID()}`;
    let text = "";
    let inputTokens = 0;
    let outputTokens = 0;
    try {
      for await (const event of this.gateway.stream({
        role: route.role,
        provider: route.provider,
        model: route.model,
        threadId: "main",
        runId,
        step: 0,
        messages,
      })) {
        if (event.type === "text-delta") text += event.text;
        else if (event.type === "done") {
          inputTokens = event.usage.inputTokens;
          outputTokens = event.usage.outputTokens;
        }
      }
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(
        502,
        "IDEA_GENERATION_FAILED",
        `Unable to generate ideas: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    this.usage?.record({
      provider: route.provider,
      model: route.model,
      role: "reasoning",
      threadId: "main",
      runId,
      inputTokens,
      outputTokens,
    });
    let parsed: unknown[];
    try {
      parsed = extractJsonArray(text);
    } catch {
      throw new AppError(
        502,
        "IDEA_GENERATION_FAILED",
        "The model returned an invalid ideas payload.",
      );
    }
    const created: IdeaDto[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const record = item as Record<string, unknown>;
      const title = typeof record.title === "string" ? record.title.trim() : "";
      if (!title) continue;
      const description =
        typeof record.description === "string" ? record.description.trim() : "";
      const prompt =
        typeof record.prompt === "string" && record.prompt.trim()
          ? record.prompt.trim()
          : title;
      const category =
        typeof record.category === "string" && record.category.trim()
          ? record.category.trim()
          : (request.category ?? "个性化推荐");
      created.push(
        this.create(
          {
            category,
            title,
            description,
            prompt,
          },
          { source: "agent" },
        ),
      );
      if (created.length >= count) break;
    }
    if (created.length === 0) {
      throw new AppError(
        502,
        "IDEA_GENERATION_FAILED",
        "The model did not return any usable ideas.",
      );
    }
    return { ideas: created, generated: created.length };
  }
}
