import { describe, expect, it } from "vitest";
import {
  GOAL_CATEGORIES,
  type GoalDto,
  type ModelSettingsResponse,
  type RoutineDto,
} from "@muse/shared";
import { translateText, type Translate } from "../src/lib/i18n";
import {
  buildCustomProviderCreateRequest,
  buildCustomProviderUpdateRequest,
  defaultRouteDrafts,
  parseHeadersInput,
  resolveRouteSelection,
  validateCustomProviderDraft,
} from "../src/lib/model-providers-draft";
import {
  DEFAULT_ROUTINE_CRON,
  buildRoutineCreateRequest,
  buildRoutineUpdateRequest,
  emptyRoutineDraft,
  parseFailureThreshold,
  routineToEditDraft,
  serializeRoutineSchedule,
} from "../src/lib/routine-draft";
import {
  GOAL_CATEGORY_META,
  buildGoalCategoryOptions,
  buildGoalCreateLabels,
  buildGoalMenuItems,
  buildGoalQuickStartLabels,
  buildGoalQuickStartTitle,
  emptyGoalQuickForm,
  formatGoalCheckIn,
  goalCategoryLabel,
} from "../src/components/goals/goal-view-meta";

const en: Translate = (key, vars) => translateText("en", key, vars);
const zh: Translate = (key, vars) => translateText("zh-CN", key, vars);

const PROVIDER = {
  id: "anthropic",
  kind: "builtin" as const,
  label: "Anthropic",
  protocol: "anthropic" as const,
  baseUrl: null,
  configured: false,
  keyMasked: null,
  headerNames: [],
  updatedAt: null,
  models: ["claude-sonnet-4"],
  defaultModel: "claude-sonnet-4",
  supportsEmbedding: false,
};

function modelSettings(
  providers: ModelSettingsResponse["providers"],
  routes: Partial<ModelSettingsResponse["routes"]> = {},
): ModelSettingsResponse {
  const emptyRoute = (role: "reasoning" | "vision" | "memory") => ({
    role,
    provider: null,
    model: null,
    configured: false,
  });
  return {
    providers,
    routes: {
      reasoning: emptyRoute("reasoning"),
      vision: emptyRoute("vision"),
      memory: emptyRoute("memory"),
      ...routes,
    },
  };
}

describe("Ticket 04 v12 model provider draft helpers", () => {
  it("fills route drafts from explicit routes and configured provider defaults", () => {
    const settings = modelSettings(
      [
        PROVIDER,
        {
          ...PROVIDER,
          id: "openai",
          label: "OpenAI",
          protocol: "openai",
          configured: true,
          defaultModel: "gpt-5",
          models: ["gpt-5", "gpt-5-mini"],
        },
      ],
      {
        reasoning: {
          role: "reasoning",
          provider: "gemini",
          model: "gemini-2.5-pro",
          configured: true,
        },
      },
    );

    const drafts = defaultRouteDrafts(settings);
    expect(drafts.reasoning).toEqual({
      provider: "gemini",
      model: "gemini-2.5-pro",
    });
    expect(drafts.vision).toEqual({ provider: "openai", model: "gpt-5" });
    expect(drafts.memory).toEqual({ provider: "openai", model: "gpt-5" });
  });

  it("falls back to the first provider model when none are configured or listed", () => {
    const first = {
      ...PROVIDER,
      defaultModel: "",
      models: ["fallback-model"],
    };
    expect(defaultRouteDrafts(modelSettings([first])).vision).toEqual({
      provider: "anthropic",
      model: "fallback-model",
    });
    expect(defaultRouteDrafts(modelSettings([])).vision).toEqual({
      provider: "anthropic",
      model: "",
    });
  });

  it("serializes route selections with trimmed custom models and rejects blank selections", () => {
    expect(
      resolveRouteSelection(
        "reasoning",
        { provider: "openai", model: "gpt-5" },
        "  gpt-5-mini  ",
      ),
    ).toEqual({ role: "reasoning", provider: "openai", model: "gpt-5-mini" });
    expect(
      resolveRouteSelection(
        "vision",
        { provider: "openai", model: "gpt-5" },
        "   ",
      ),
    ).toEqual({ role: "vision", provider: "openai", model: "gpt-5" });
    expect(
      resolveRouteSelection("memory", { provider: "openai", model: "" }, ""),
    ).toBeNull();
  });

  it("parses header JSON objects and line-oriented headers", () => {
    expect(parseHeadersInput("   ", en)).toEqual({});
    expect(
      parseHeadersInput('{"Authorization":"Bearer token","X-Trace":"1"}', en),
    ).toEqual({ Authorization: "Bearer token", "X-Trace": "1" });
    expect(
      parseHeadersInput(
        "Authorization: Bearer token\nX-Empty-Key:\n\nX-Url: https://a:b/c",
        en,
      ),
    ).toEqual({
      Authorization: "Bearer token",
      "X-Empty-Key": "",
      "X-Url": "https://a:b/c",
    });
  });

  it("rejects malformed header lines, JSON and non-string header values", () => {
    expect(() => parseHeadersInput("Ignored line", en)).toThrow(
      "Each header line must use Name: Value format",
    );
    expect(() => parseHeadersInput("Ignored line", zh)).toThrow(
      "每行请求头必须使用 名称: 值 格式",
    );
    expect(() => parseHeadersInput(": missing-name", en)).toThrow(
      "Each header line must use Name: Value format",
    );
    expect(() => parseHeadersInput('["not", "an", "object"]', en)).toThrow(
      "Headers JSON must be an object",
    );
    expect(() => parseHeadersInput('{"X-Count": 3}', en)).toThrow(
      "Header X-Count must be a string",
    );
    expect(() => parseHeadersInput('{"X-Count": 3}', zh)).toThrow(
      "请求头 X-Count 的值必须是字符串",
    );
    expect(() => parseHeadersInput("{not json", en)).toThrow(SyntaxError);
  });

  it("validates custom provider drafts and builds update/create payloads", () => {
    const createValidation = validateCustomProviderDraft(
      {
        editingProviderId: null,
        name: "  My Gateway  ",
        baseUrl: "  https://api.example.com/v1  ",
        apiKey: "  sk-secret  ",
        headersInput: '{"X-Api":"token"}',
      },
      en,
    );
    expect(createValidation.ok).toBe(true);
    if (!createValidation.ok) return;
    expect(buildCustomProviderCreateRequest(createValidation, "openai-compatible")).toEqual({
      name: "My Gateway",
      protocol: "openai-compatible",
      baseUrl: "https://api.example.com/v1",
      apiKey: "sk-secret",
      headers: { "X-Api": "token" },
    });

    const updateValidation = validateCustomProviderDraft(
      {
        editingProviderId: "p1",
        name: "My Gateway",
        baseUrl: "https://api.example.com/v1",
        apiKey: "   ",
        headersInput: "   ",
      },
      en,
    );
    expect(updateValidation.ok).toBe(true);
    if (!updateValidation.ok) return;
    const updateRequest = buildCustomProviderUpdateRequest(
      updateValidation,
      "anthropic-compatible",
    );
    expect(updateRequest).toEqual({
      name: "My Gateway",
      protocol: "anthropic-compatible",
      baseUrl: "https://api.example.com/v1",
    });
    expect(updateRequest).not.toHaveProperty("headers");

    const badHeaders = validateCustomProviderDraft(
      {
        editingProviderId: "p1",
        name: "My Gateway",
        baseUrl: "https://api.example.com/v1",
        apiKey: "sk-new",
        headersInput: '{"X-Count": 2}',
      },
      en,
    );
    expect(badHeaders).toEqual({
      ok: false,
      errorText: "Header X-Count must be a string",
    });

    expect(
      validateCustomProviderDraft(
        {
          editingProviderId: null,
          name: "",
          baseUrl: "https://api.example.com/v1",
          apiKey: "sk-secret",
          headersInput: "",
        },
        en,
      ),
    ).toEqual({
      ok: false,
      errorText: "Name, Base URL and API key are required.",
    });
    expect(
      validateCustomProviderDraft(
        {
          editingProviderId: "p1",
          name: "  ",
          baseUrl: "https://api.example.com/v1",
          apiKey: "",
          headersInput: "",
        },
        zh,
      ),
    ).toEqual({ ok: false, errorText: "请填写名称和 Base URL。" });
  });
});

const ROUTINE: RoutineDto = {
  id: "r1",
  name: "Morning brief",
  scheduleType: "cron",
  cronExpression: "0 8 * * *",
  runAt: null,
  timezone: "Asia/Shanghai",
  instruction: "Brief me",
  threadId: "main",
  enabled: true,
  consecutiveFailures: 0,
  failureThreshold: 3,
  pausedReason: null,
  lastRunId: null,
  lastRunAt: null,
  lastStatus: null,
  lastError: null,
  nextRunAt: null,
  completedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

describe("Ticket 04 v12 routine draft helpers", () => {
  it("exposes default create/edit drafts and converts one-shot times", () => {
    expect(DEFAULT_ROUTINE_CRON).toBe("0 8 * * *");
    expect(emptyRoutineDraft()).toEqual({
      name: "",
      scheduleType: "cron",
      cronExpression: "0 8 * * *",
      runAt: "",
      timezone: "",
      instruction: "",
      threadId: "main",
      failureThreshold: "3",
    });

    const oneShot: RoutineDto = {
      ...ROUTINE,
      scheduleType: "once",
      cronExpression: null,
      runAt: "2026-03-16T00:30:00.000Z",
      timezone: null,
    };
    expect(routineToEditDraft(oneShot, "Asia/Tokyo")).toEqual({
      name: "Morning brief",
      scheduleType: "once",
      cronExpression: "",
      runAt: "2026-03-16T09:30",
      timezone: "",
      instruction: "Brief me",
      threadId: "main",
      failureThreshold: "3",
    });
    expect(routineToEditDraft(ROUTINE, "UTC").runAt).toBe("");
    expect(routineToEditDraft(ROUTINE, "UTC").timezone).toBe("Asia/Shanghai");
  });

  it("validates failure thresholds and serializes schedule payloads", () => {
    expect(parseFailureThreshold("1")).toBe(1);
    expect(parseFailureThreshold("50")).toBe(50);
    expect(parseFailureThreshold(" 5 ")).toBe(5);
    for (const raw of ["0", "51", "1.5", "", "abc", "-1"]) {
      expect(parseFailureThreshold(raw), raw).toBeNull();
    }
    expect(serializeRoutineSchedule("cron", "0 8 * * *", null)).toEqual({
      cronExpression: "0 8 * * *",
    });
    expect(
      serializeRoutineSchedule("once", "", "2026-03-16T00:30:00.000Z"),
    ).toEqual({ runAt: "2026-03-16T00:30:00.000Z" });
  });

  it("builds trimmed create and update requests with timezone-aware one-shots", () => {
    const cronDraft = {
      ...emptyRoutineDraft(),
      name: "  Morning brief  ",
      instruction: "  Brief me  ",
      cronExpression: " 0 8 * * * ",
      timezone: "  ",
      failureThreshold: "5",
    };
    const createResult = buildRoutineCreateRequest(
      cronDraft,
      "Asia/Shanghai",
      en,
    );
    expect(createResult).toEqual({
      ok: true,
      request: {
        name: "Morning brief",
        scheduleType: "cron",
        cronExpression: "0 8 * * *",
        instruction: "Brief me",
        threadId: "main",
        failureThreshold: 5,
      },
    });
    if (createResult.ok) {
      expect(createResult.request).not.toHaveProperty("runAt");
      expect(createResult.request).not.toHaveProperty("timezone");
    }

    const onceDraft = {
      ...emptyRoutineDraft(),
      name: "Reminder",
      instruction: "Mail the package",
      scheduleType: "once" as const,
      runAt: "2026-03-16T08:30",
      timezone: "Asia/Shanghai",
    };
    const onceResult = buildRoutineCreateRequest(
      onceDraft,
      "Asia/Shanghai",
      en,
    );
    expect(onceResult).toEqual({
      ok: true,
      request: {
        name: "Reminder",
        scheduleType: "once",
        runAt: "2026-03-16T00:30:00.000Z",
        timezone: "Asia/Shanghai",
        instruction: "Mail the package",
        threadId: "main",
        failureThreshold: 3,
      },
    });

    const updateResult = buildRoutineUpdateRequest(
      {
        ...emptyRoutineDraft(),
        name: "Morning brief",
        instruction: "Brief me",
        cronExpression: "0 9 * * 1",
        timezone: "",
        failureThreshold: "4",
      },
      "Asia/Shanghai",
      en,
    );
    expect(updateResult).toEqual({
      ok: true,
      request: {
        name: "Morning brief",
        scheduleType: "cron",
        cronExpression: "0 9 * * 1",
        timezone: null,
        instruction: "Brief me",
        threadId: "main",
        failureThreshold: 4,
      },
    });
  });

  it("reports localized validation errors before calling the API", () => {
    expect(
      buildRoutineCreateRequest(
        { ...emptyRoutineDraft(), name: " ", instruction: "x" },
        "Asia/Shanghai",
        en,
      ),
    ).toEqual({ ok: false, errorText: "Name and instruction are required." });
    expect(
      buildRoutineCreateRequest(
        { ...emptyRoutineDraft(), name: "x", instruction: "y", cronExpression: " " },
        "Asia/Shanghai",
        zh,
      ),
    ).toEqual({ ok: false, errorText: "请填写 Cron 表达式。" });
    expect(
      buildRoutineCreateRequest(
        {
          ...emptyRoutineDraft(),
          name: "x",
          instruction: "y",
          scheduleType: "once",
          runAt: "",
        },
        "Asia/Shanghai",
        en,
      ),
    ).toEqual({
      ok: false,
      errorText: "A valid one-shot reminder time is required.",
    });
    expect(
      buildRoutineUpdateRequest(
        {
          ...emptyRoutineDraft(),
          name: "x",
          instruction: "y",
          failureThreshold: "99",
        },
        "Asia/Shanghai",
        en,
      ),
    ).toEqual({
      ok: false,
      errorText: "Failure threshold must be an integer between 1 and 50.",
    });
  });
});

const GOAL: GoalDto = {
  id: "g1",
  title: "Weekly run",
  description: null,
  kind: "tracking",
  category: "health",
  status: "active",
  checkInCron: "0 9 * * 1",
  routineId: null,
  progress: 20,
  lastCheckInAt: "2026-12-18T09:00:00.000Z",
  createdAt: "2026-12-18T08:00:00.000Z",
  updatedAt: "2026-12-18T08:00:00.000Z",
};

describe("Ticket 04 v12 goal view meta helpers", () => {
  it("keeps metadata for all seven Goal categories", () => {
    expect(GOAL_CATEGORIES).toHaveLength(7);
    expect(Object.keys(GOAL_CATEGORY_META).sort()).toEqual(
      [...GOAL_CATEGORIES].sort(),
    );
    expect(
      GOAL_CATEGORIES.map((category) => goalCategoryLabel(en, category)),
    ).toEqual([
      "Health",
      "Relationships",
      "Finance",
      "Career",
      "Interests",
      "Productivity",
      "Something else",
    ]);
    expect(buildGoalCategoryOptions(en)).toEqual(
      GOAL_CATEGORIES.map((category) => ({
        value: category,
        label: goalCategoryLabel(en, category),
      })),
    );
    for (const category of GOAL_CATEGORIES) {
      expect(GOAL_CATEGORY_META[category].icon).toBeTruthy();
    }
  });

  it("formats check-in timestamps bilingually and yields empty text for invalid dates", () => {
    expect(formatGoalCheckIn("not-a-date", "en")).toBe("");
    const english = formatGoalCheckIn("2026-12-18T09:00:00.000Z", "en");
    expect(english).toMatch(/^Dec \d{1,2}, \d{2}:\d{2} (AM|PM)$/);
    expect(english).not.toMatch(/[\u3400-\u9fff]/);
    const chinese = formatGoalCheckIn("2026-12-18T09:00:00.000Z", "zh-CN");
    expect(chinese).toMatch(/^12月\d{1,2}日 \d{2}:\d{2}$/);
    expect(chinese).not.toBe(english);
  });

  it("builds dialog labels, quick-start titles and context menus", () => {
    expect(emptyGoalQuickForm()).toEqual({
      title: "",
      description: "",
      checkInCron: "",
    });

    expect(buildGoalCreateLabels(en, false).title).toBe("Create a goal");
    expect(buildGoalCreateLabels(en, false).submit).toBe("Create goal");
    expect(buildGoalCreateLabels(en, true).title).toBe("Edit goal");
    expect(buildGoalCreateLabels(en, true).submit).toBe("Save changes");
    expect(buildGoalQuickStartLabels(en).start).toBe("Start now");
    expect(buildGoalQuickStartLabels(zh).start).toBe("立即开始");

    expect(buildGoalQuickStartTitle(en, "health")).toBe("Create Health goal");
    expect(buildGoalQuickStartTitle(en, null)).toBe("Create a goal");
    expect(buildGoalQuickStartTitle(zh, "health")).toBe("创建健康目标");

    const activeItems = buildGoalMenuItems(en, GOAL);
    expect(activeItems.map((item) => item.id)).toEqual([
      "edit",
      "pause",
      "track",
      "delete",
    ]);
    expect(activeItems.map((item) => item.testId)).toEqual([
      "goal-menu-edit",
      "goal-menu-pause",
      "goal-menu-track",
      "goal-menu-delete",
    ]);
    expect(activeItems[3]?.danger).toBe(true);

    const pausedItems = buildGoalMenuItems(en, {
      ...GOAL,
      status: "paused",
      routineId: "r1",
    });
    expect(pausedItems.map((item) => item.id)).toEqual([
      "edit",
      "pause",
      "delete",
    ]);
    expect(pausedItems[1]?.label).toBe("Resume goal");

    const completedItems = buildGoalMenuItems(zh, {
      ...GOAL,
      status: "completed",
    });
    expect(completedItems.map((item) => item.id)).toEqual(["edit", "delete"]);
    expect(completedItems[0]?.label).toBe("编辑目标");
  });
});
