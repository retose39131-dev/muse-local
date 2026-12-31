import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

/**
 * Singleton Owner record. The schema enforces id = 1 at the application layer;
 * the single-row invariant keeps this instance self-hosted and single-tenant.
 */
export const owners = sqliteTable("owners", {
  id: integer("id").primaryKey(),
  passwordHash: text("password_hash").notNull(),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const sessions = sqliteTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    ownerId: integer("owner_id")
      .notNull()
      .references(() => owners.id, { onDelete: "cascade" }),
    createdAt: integer("created_at").notNull(),
    expiresAt: integer("expires_at").notNull(),
    lastSeenAt: integer("last_seen_at").notNull(),
  },
  (table) => [index("sessions_expires_at_idx").on(table.expiresAt)],
);

export const passkeys = sqliteTable(
  "passkeys",
  {
    id: text("id").primaryKey(),
    ownerId: integer("owner_id")
      .notNull()
      .references(() => owners.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    publicKey: text("public_key").notNull(),
    counter: integer("counter").notNull().default(0),
    transports: text("transports").notNull().default("[]"),
    deviceType: text("device_type").notNull().default("singleDevice"),
    backedUp: integer("backed_up", { mode: "boolean" })
      .notNull()
      .default(false),
    createdAt: integer("created_at").notNull(),
    lastUsedAt: integer("last_used_at"),
  },
  (table) => [index("passkeys_owner_idx").on(table.ownerId)],
);

export const vaultSecrets = sqliteTable(
  "vault_secrets",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    scope: text("scope").notNull(),
    name: text("name").notNull(),
    ciphertext: text("ciphertext").notNull(),
    iv: text("iv").notNull(),
    authTag: text("auth_tag").notNull(),
    keyVersion: integer("key_version").notNull().default(1),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("vault_secrets_scope_name_unique").on(table.scope, table.name),
  ],
);

export const providerSettings = sqliteTable("provider_settings", {
  provider: text("provider").primaryKey(),
  keyLast4: text("key_last4").notNull(),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const customProviders = sqliteTable("custom_providers", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  protocol: text("protocol").notNull(),
  baseUrl: text("base_url").notNull(),
  headerNames: text("header_names").notNull().default("[]"),
  keyLast4: text("key_last4").notNull(),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const providerModels = sqliteTable(
  "provider_models",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("provider_models_provider_model_unique").on(
      table.provider,
      table.model,
    ),
    index("provider_models_provider_idx").on(table.provider),
  ],
);

export const modelRoutes = sqliteTable("model_routes", {
  role: text("role").primaryKey(),
  provider: text("provider").notNull(),
  model: text("model").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const assistantProfile = sqliteTable("assistant_profile", {
  id: integer("id").primaryKey(),
  name: text("name").notNull().default("Phoenix"),
  locale: text("locale").notNull().default("zh-CN"),
  avatarKind: text("avatar_kind").notNull().default("preset"),
  avatarPreset: text("avatar_preset").notNull().default("phoenix"),
  avatarFile: text("avatar_file"),
  avatarMimeType: text("avatar_mime_type"),
  soulMarkdown: text("soul_markdown").notNull().default(""),
  updatedAt: integer("updated_at").notNull(),
});

export const threads = sqliteTable("threads", {
  id: text("id").primaryKey(),
  kind: text("kind").notNull(),
  title: text("title"),
  pinned: integer("pinned", { mode: "boolean" }).notNull().default(false),
  titleManuallySet: integer("title_manually_set", { mode: "boolean" })
    .notNull()
    .default(false),
  archived: integer("archived", { mode: "boolean" }).notNull().default(false),
  lastReadAt: integer("last_read_at"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const systemFiles = sqliteTable("system_files", {
  path: text("path").primaryKey(),
  content: text("content").notNull().default(""),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const ownerSettings = sqliteTable("owner_settings", {
  id: integer("id").primaryKey(),
  timezone: text("timezone").notNull().default("Asia/Shanghai"),
  updatedAt: integer("updated_at").notNull(),
});

export const routines = sqliteTable(
  "routines",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    scheduleType: text("schedule_type").notNull().default("cron"),
    cronExpression: text("cron_expression"),
    runAt: integer("run_at"),
    timezone: text("timezone"),
    instruction: text("instruction").notNull(),
    threadId: text("thread_id")
      .notNull()
      .references(() => threads.id, { onDelete: "cascade" }),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    consecutiveFailures: integer("consecutive_failures").notNull().default(0),
    failureThreshold: integer("failure_threshold").notNull().default(3),
    pausedReason: text("paused_reason"),
    lastRunId: text("last_run_id"),
    lastRunAt: integer("last_run_at"),
    lastStatus: text("last_status"),
    lastError: text("last_error"),
    nextRunAt: integer("next_run_at"),
    completedAt: integer("completed_at"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    index("routines_enabled_next_run_idx").on(table.enabled, table.nextRunAt),
    index("routines_thread_idx").on(table.threadId),
  ],
);

export const heartbeatSettings = sqliteTable("heartbeat_settings", {
  id: integer("id").primaryKey(),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  intervalMinutes: integer("interval_minutes").notNull().default(30),
  nextCheckAt: integer("next_check_at"),
  lastCheckedAt: integer("last_checked_at"),
  updatedAt: integer("updated_at").notNull(),
});

export const goals = sqliteTable(
  "goals",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    description: text("description"),
    kind: text("kind").notNull().default("goal"),
    category: text("category").notNull().default("other"),
    status: text("status").notNull().default("active"),
    checkInCron: text("check_in_cron"),
    routineId: text("routine_id").references(() => routines.id, {
      onDelete: "set null",
    }),
    progress: integer("progress").notNull().default(0),
    lastCheckInAt: integer("last_check_in_at"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    index("goals_kind_status_idx").on(table.kind, table.status),
    index("goals_routine_idx").on(table.routineId),
  ],
);

export const runs = sqliteTable(
  "runs",
  {
    id: text("id").primaryKey(),
    threadId: text("thread_id")
      .notNull()
      .references(() => threads.id, { onDelete: "cascade" }),
    status: text("status").notNull(),
    title: text("title").notNull().default(""),
    activitySummary: text("activity_summary"),
    statusPhrase: text("status_phrase"),
    summary: text("summary"),
    triggerMessageId: integer("trigger_message_id"),
    routineId: text("routine_id").references(() => routines.id, {
      onDelete: "set null",
    }),
    eventHookId: text("event_hook_id").references(() => eventHooks.id, {
      onDelete: "set null",
    }),
    runKind: text("run_kind").notNull().default("chat"),
    error: text("error"),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    createdAt: integer("created_at").notNull(),
    startedAt: integer("started_at"),
    completedAt: integer("completed_at"),
  },
  (table) => [
    index("runs_thread_created_idx").on(table.threadId, table.createdAt),
    index("runs_routine_idx").on(table.routineId),
  ],
);

export const messages = sqliteTable(
  "messages",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    threadId: text("thread_id")
      .notNull()
      .references(() => threads.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    content: text("content").notNull().default(""),
    status: text("status").notNull().default("complete"),
    runId: text("run_id"),
    toolCallId: text("tool_call_id"),
    toolName: text("tool_name"),
    toolCalls: text("tool_calls"),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    options: text("options"),
    selectedOption: text("selected_option"),
    selectedOptionAt: integer("selected_option_at"),
    replyToMessageId: integer("reply_to_message_id"),
    command: text("command"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    index("messages_thread_idx").on(table.threadId, table.id),
    index("messages_run_idx").on(table.runId),
    index("messages_reply_to_idx").on(table.replyToMessageId),
  ],
);

export const threadContextState = sqliteTable("thread_context_state", {
  threadId: text("thread_id")
    .primaryKey()
    .references(() => threads.id, { onDelete: "cascade" }),
  clearedAfterMessageId: integer("cleared_after_message_id"),
  summary: text("summary"),
  summaryThroughMessageId: integer("summary_through_message_id"),
  updatedAt: integer("updated_at").notNull(),
});

export const messageReactions = sqliteTable(
  "message_reactions",
  {
    messageId: integer("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    emoji: text("emoji").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.messageId, table.emoji] }),
    index("message_reactions_message_idx").on(table.messageId),
  ],
);

export const attachments = sqliteTable(
  "attachments",
  {
    id: text("id").primaryKey(),
    threadId: text("thread_id")
      .notNull()
      .references(() => threads.id, { onDelete: "cascade" }),
    messageId: integer("message_id").references(() => messages.id, {
      onDelete: "set null",
    }),
    name: text("name").notNull(),
    workspacePath: text("workspace_path").notNull(),
    mimeType: text("mime_type").notNull(),
    size: integer("size").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    index("attachments_thread_idx").on(table.threadId, table.createdAt),
    index("attachments_message_idx").on(table.messageId),
  ],
);

export const runSteps = sqliteTable(
  "run_steps",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    runId: text("run_id")
      .notNull()
      .references(() => runs.id, { onDelete: "cascade" }),
    stepIndex: integer("step_index").notNull(),
    kind: text("kind").notNull(),
    status: text("status").notNull(),
    provider: text("provider"),
    model: text("model"),
    toolName: text("tool_name"),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    detail: text("detail"),
    output: text("output"),
    error: text("error"),
    subagentIndex: integer("subagent_index"),
    subagentLabel: text("subagent_label"),
    iconKind: text("icon_kind").notNull().default("tool"),
    startedAt: integer("started_at").notNull(),
    completedAt: integer("completed_at"),
  },
  (table) => [
    index("run_steps_run_idx").on(table.runId, table.stepIndex),
  ],
);

export const runSubagents = sqliteTable(
  "run_subagents",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    runId: text("run_id")
      .notNull()
      .references(() => runs.id, { onDelete: "cascade" }),
    subagentIndex: integer("subagent_index").notNull(),
    label: text("label").notNull(),
    task: text("task").notNull(),
    status: text("status").notNull().default("running"),
    statusPhrase: text("status_phrase"),
    summary: text("summary"),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    startedAt: integer("started_at").notNull(),
    completedAt: integer("completed_at"),
  },
  (table) => [
    uniqueIndex("run_subagents_run_index_unique").on(
      table.runId,
      table.subagentIndex,
    ),
    index("run_subagents_run_idx").on(table.runId, table.subagentIndex),
  ],
);

export const runSteering = sqliteTable(
  "run_steering",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    runId: text("run_id")
      .notNull()
      .references(() => runs.id, { onDelete: "cascade" }),
    messageId: integer("message_id").notNull(),
    content: text("content").notNull(),
    status: text("status").notNull().default("pending"),
    createdAt: integer("created_at").notNull(),
    consumedAt: integer("consumed_at"),
  },
  (table) => [
    index("run_steering_run_status_idx").on(table.runId, table.status),
  ],
);


export const sentinelPolicies = sqliteTable(
  "sentinel_policies",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    effect: text("effect").notNull(),
    target: text("target"),
    connector: text("connector"),
    action: text("action"),
    host: text("host"),
    method: text("method"),
    path: text("path"),
    description: text("description"),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    priority: integer("priority").notNull().default(100),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    index("sentinel_policies_priority_idx").on(table.priority, table.createdAt),
  ],
);

export const sentinelApprovals = sqliteTable(
  "sentinel_approvals",
  {
    id: text("id").primaryKey(),
    runId: text("run_id").references(() => runs.id, { onDelete: "cascade" }),
    threadId: text("thread_id"),
    toolCallId: text("tool_call_id"),
    toolName: text("tool_name").notNull(),
    actionKind: text("action_kind").notNull(),
    target: text("target").notNull(),
    method: text("method").notNull(),
    path: text("path"),
    params: text("params").notNull(),
    editedParams: text("edited_params"),
    status: text("status").notNull().default("pending"),
    feedback: text("feedback"),
    remember: integer("remember", { mode: "boolean" }).notNull().default(false),
    decisionScope: text("decision_scope"),
    policyId: text("policy_id"),
    policyDomain: text("policy_domain"),
    sourceKind: text("source_kind"),
    sourceId: text("source_id"),
    sourceName: text("source_name"),
    createdAt: integer("created_at").notNull(),
    expiresAt: integer("expires_at").notNull(),
    decidedAt: integer("decided_at"),
  },
  (table) => [
    index("sentinel_approvals_status_expires_idx").on(
      table.status,
      table.expiresAt,
    ),
    index("sentinel_approvals_run_idx").on(table.runId),
    index("sentinel_approvals_thread_idx").on(table.threadId, table.createdAt),
  ],
);

export const sentinelAuditLogs = sqliteTable(
  "sentinel_audit_logs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    createdAt: integer("created_at").notNull(),
    threadId: text("thread_id"),
    runId: text("run_id"),
    toolCallId: text("tool_call_id"),
    toolName: text("tool_name"),
    actionKind: text("action_kind").notNull(),
    target: text("target").notNull(),
    method: text("method").notNull(),
    path: text("path"),
    params: text("params").notNull(),
    decision: text("decision").notNull(),
    source: text("source").notNull(),
    policyId: text("policy_id"),
    policyName: text("policy_name"),
    reason: text("reason").notNull(),
    reasonCode: text("reason_code"),
    reasonParams: text("reason_params"),
    approvalId: text("approval_id"),
  },
  (table) => [
    index("sentinel_audit_created_idx").on(table.createdAt),
    index("sentinel_audit_run_idx").on(table.runId),
    index("sentinel_audit_decision_idx").on(table.decision),
    index("sentinel_audit_target_idx").on(table.target),
  ],
);

export const runTaints = sqliteTable("run_taints", {
  runId: text("run_id").primaryKey(),
  sources: text("sources").notNull(),
  taintedAt: integer("tainted_at").notNull(),
});

export const memories = sqliteTable(
  "memories",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    content: text("content").notNull(),
    category: text("category").notNull().default("fact"),
    pinned: integer("pinned", { mode: "boolean" }).notNull().default(false),
    sourceThreadId: text("source_thread_id"),
    sourceRunId: text("source_run_id"),
    embedding: text("embedding"),
    embeddingModel: text("embedding_model"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    index("memories_pinned_updated_idx").on(table.pinned, table.updatedAt),
    index("memories_category_idx").on(table.category),
  ],
);

export const memorySettings = sqliteTable("memory_settings", {
  id: integer("id").primaryKey(),
  autoExtract: integer("auto_extract", { mode: "boolean" })
    .notNull()
    .default(true),
  embeddingProvider: text("embedding_provider"),
  embeddingModel: text("embedding_model"),
  updatedAt: integer("updated_at").notNull(),
});

export const sentinelPassthroughDomains = sqliteTable(
  "sentinel_passthrough_domains",
  {
    id: text("id").primaryKey(),
    domain: text("domain").notNull(),
    description: text("description"),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("sentinel_passthrough_domains_domain_unique").on(table.domain),
  ],
);

export const sentinelStandInTokens = sqliteTable(
  "sentinel_standin_tokens",
  {
    id: text("id").primaryKey(),
    label: text("label").notNull(),
    tokenHash: text("token_hash").notNull(),
    tokenPrefix: text("token_prefix").notNull(),
    allowedHosts: text("allowed_hosts").notNull(),
    allowedMethods: text("allowed_methods"),
    vaultScope: text("vault_scope").notNull(),
    vaultName: text("vault_name").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("sentinel_standin_tokens_hash_unique").on(table.tokenHash),
  ],
);

export const usageRecords = sqliteTable(
  "usage_records",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    role: text("role").notNull(),
    threadId: text("thread_id"),
    runId: text("run_id"),
    routineId: text("routine_id"),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    costMicros: integer("cost_micros").notNull().default(0),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    index("usage_records_created_idx").on(table.createdAt),
    index("usage_records_model_idx").on(table.provider, table.model),
    index("usage_records_thread_idx").on(table.threadId, table.createdAt),
    index("usage_records_run_idx").on(table.runId),
    index("usage_records_routine_idx").on(table.routineId),
    index("usage_records_role_idx").on(table.role),
  ],
);

export const budgetSettings = sqliteTable("budget_settings", {
  id: integer("id").primaryKey(),
  maxStepsPerRun: integer("max_steps_per_run").notNull().default(16),
  maxCostPerRunMicros: integer("max_cost_per_run_micros")
    .notNull()
    .default(5_000_000),
  dailyBudgetMicros: integer("daily_budget_micros").notNull().default(25_000_000),
  monthlyBudgetMicros: integer("monthly_budget_micros")
    .notNull()
    .default(200_000_000),
  updatedAt: integer("updated_at").notNull(),
});

export const artifacts = sqliteTable(
  "artifacts",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    fileName: text("file_name").notNull(),
    sourcePath: text("source_path"),
    storagePath: text("storage_path").notNull(),
    kind: text("kind").notNull().default("other"),
    mimeType: text("mime_type").notNull(),
    size: integer("size").notNull(),
    threadId: text("thread_id"),
    runId: text("run_id"),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    index("artifacts_created_idx").on(table.createdAt),
    index("artifacts_thread_idx").on(table.threadId, table.createdAt),
    index("artifacts_run_idx").on(table.runId),
    index("artifacts_kind_idx").on(table.kind),
  ],
);

export const feedPosts = sqliteTable(
  "feed_posts",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    content: text("content").notNull(),
    summary: text("summary"),
    url: text("url"),
    source: text("source"),
    category: text("category"),
    tags: text("tags"),
    threadId: text("thread_id"),
    runId: text("run_id"),
    liked: integer("liked", { mode: "boolean" }).notNull().default(false),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    index("feed_posts_created_idx").on(table.createdAt),
    index("feed_posts_thread_idx").on(table.threadId),
  ],
);

export const feedSettings = sqliteTable("feed_settings", {
  id: integer("id").primaryKey(),
  guidance: text("guidance").notNull().default(""),
  updatedAt: integer("updated_at").notNull(),
});

export const ideas = sqliteTable(
  "ideas",
  {
    id: text("id").primaryKey(),
    category: text("category").notNull().default("日常生活"),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    prompt: text("prompt").notNull(),
    status: text("status").notNull().default("active"),
    source: text("source").notNull().default("default"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    index("ideas_status_updated_idx").on(table.status, table.updatedAt),
    index("ideas_category_idx").on(table.category),
  ],
);

export const searchSettings = sqliteTable("search_settings", {
  id: integer("id").primaryKey(),
  provider: text("provider").notNull().default("duckduckgo"),
  searxngUrl: text("searxng_url"),
  updatedAt: integer("updated_at").notNull(),
});

export const runBudgetOverrides = sqliteTable("run_budget_overrides", {
  runId: text("run_id")
    .primaryKey()
    .references(() => runs.id, { onDelete: "cascade" }),
  maxSteps: integer("max_steps"),
  maxCostMicros: integer("max_cost_micros"),
  dailyBudgetMicros: integer("daily_budget_micros"),
  monthlyBudgetMicros: integer("monthly_budget_micros"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const pushSubscriptions = sqliteTable(
  "push_subscriptions",
  {
    id: text("id").primaryKey(),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    expirationTime: integer("expiration_time"),
    userAgent: text("user_agent"),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    lastSuccessAt: integer("last_success_at"),
    lastFailureAt: integer("last_failure_at"),
  },
  (table) => [
    uniqueIndex("push_subscriptions_endpoint_unique").on(table.endpoint),
  ],
);

export const notificationWebhooks = sqliteTable(
  "notification_webhooks",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    url: text("url").notNull(),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    template: text("template"),
    headerNames: text("header_names"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
);

export const notificationSettings = sqliteTable("notification_settings", {
  id: integer("id").primaryKey(),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  webPushEnabled: integer("web_push_enabled", { mode: "boolean" })
    .notNull()
    .default(true),
  webhookEnabled: integer("webhook_enabled", { mode: "boolean" })
    .notNull()
    .default(true),
  approvalCreated: integer("approval_created", { mode: "boolean" })
    .notNull()
    .default(true),
  waitingTakeover: integer("waiting_takeover", { mode: "boolean" })
    .notNull()
    .default(true),
  budgetExceeded: integer("budget_exceeded", { mode: "boolean" })
    .notNull()
    .default(true),
  runCompleted: integer("run_completed", { mode: "boolean" })
    .notNull()
    .default(true),
  routinePaused: integer("routine_paused", { mode: "boolean" })
    .notNull()
    .default(true),
  quietHoursEnabled: integer("quiet_hours_enabled", { mode: "boolean" })
    .notNull()
    .default(false),
  quietStart: text("quiet_start").notNull().default("23:00"),
  quietEnd: text("quiet_end").notNull().default("08:00"),
  dedupWindowMinutes: integer("dedup_window_minutes").notNull().default(5),
  updatedAt: integer("updated_at").notNull(),
});

export const notificationDedups = sqliteTable(
  "notification_dedups",
  {
    key: text("key").primaryKey(),
    lastDispatchedAt: integer("last_dispatched_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    index("notification_dedups_updated_idx").on(table.updatedAt),
  ],
);

export const notificationLogs = sqliteTable(
  "notification_logs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    channel: text("channel").notNull(),
    event: text("event").notNull(),
    target: text("target").notNull(),
    status: text("status").notNull(),
    statusCode: integer("status_code"),
    error: text("error"),
    deepLink: text("deep_link"),
    threadId: text("thread_id"),
    runId: text("run_id"),
    approvalId: text("approval_id"),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    index("notification_logs_created_idx").on(table.createdAt),
    index("notification_logs_status_idx").on(table.status),
    index("notification_logs_channel_idx").on(table.channel),
  ],
);

export const connectorConnections = sqliteTable("connector_connections", {
  provider: text("provider").primaryKey(),
  status: text("status").notNull().default("disconnected"),
  redirectUri: text("redirect_uri"),
  clientIdLast4: text("client_id_last4"),
  accountEmail: text("account_email"),
  scopes: text("scopes"),
  accessTokenExpiresAt: integer("access_token_expires_at"),
  connectedAt: integer("connected_at"),
  lastRefreshAt: integer("last_refresh_at"),
  lastError: text("last_error"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const connectorMcpServers = sqliteTable("connector_mcp_servers", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  transport: text("transport").notNull(),
  url: text("url"),
  command: text("command"),
  args: text("args").notNull().default("[]"),
  headerNames: text("header_names").notNull().default("[]"),
  envNames: text("env_names").notNull().default("[]"),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  status: text("status").notNull().default("disconnected"),
  lastError: text("last_error"),
  serverName: text("server_name"),
  serverVersion: text("server_version"),
  protocolVersion: text("protocol_version"),
  restartCount: integer("restart_count").notNull().default(0),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const connectorOAuthStates = sqliteTable(
  "connector_oauth_states",
  {
    state: text("state").primaryKey(),
    provider: text("provider").notNull(),
    redirectUri: text("redirect_uri").notNull(),
    createdAt: integer("created_at").notNull(),
    expiresAt: integer("expires_at").notNull(),
  },
  (table) => [
    index("connector_oauth_states_expires_idx").on(table.expiresAt),
  ],
);

export const connectorPermissionSettings = sqliteTable(
  "connector_permission_settings",
  {
    connector: text("connector").notNull(),
    access: text("access").notNull(),
    effect: text("effect").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("connector_permission_settings_unique").on(
      table.connector,
      table.access,
    ),
  ],
);

export const connectorMcpTools = sqliteTable(
  "connector_mcp_tools",
  {
    id: text("id").primaryKey(),
    serverId: text("server_id")
      .notNull()
      .references(() => connectorMcpServers.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    agentToolName: text("agent_tool_name").notNull(),
    description: text("description"),
    inputSchema: text("input_schema").notNull().default("{}"),
    annotations: text("annotations"),
    readOnly: integer("read_only", { mode: "boolean" }).notNull().default(false),
    defaultEffect: text("default_effect").notNull().default("ask"),
    policyId: text("policy_id"),
    discoveredAt: integer("discovered_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("connector_mcp_tools_server_name_unique").on(
      table.serverId,
      table.name,
    ),
    index("connector_mcp_tools_server_idx").on(table.serverId),
    index("connector_mcp_tools_agent_name_idx").on(table.agentToolName),
  ],
);


export const websiteCredentials = sqliteTable("website_credentials", {
  id: text("id").primaryKey(),
  url: text("url").notNull(),
  name: text("name").notNull(),
  username: text("username").notNull(),
  passwordCiphertext: text("password_ciphertext").notNull(),
  passwordIv: text("password_iv").notNull(),
  passwordAuthTag: text("password_auth_tag").notNull(),
  passwordKeyVersion: integer("password_key_version").notNull().default(1),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const browserPermissionSettings = sqliteTable(
  "browser_permission_settings",
  {
    id: integer("id").primaryKey(),
    visit: text("visit").notNull().default("allow"),
    form: text("form").notNull().default("ask"),
    download: text("download").notNull().default("allow"),
    upload: text("upload").notNull().default("ask"),
    credentials: text("credentials").notNull().default("ask"),
    updatedAt: integer("updated_at").notNull(),
  },
);

export const permissionPresetSettings = sqliteTable(
  "permission_preset_settings",
  {
    id: integer("id").primaryKey(),
    connectorDefault: text("connector_default").notNull().default("partial"),
    networkDefault: text("network_default").notNull().default("partial"),
    updatedAt: integer("updated_at").notNull(),
  },
);

export const eventHooks = sqliteTable(
  "event_hooks",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    kind: text("kind").notNull().default("http"),
    url: text("url").notNull(),
    scriptPath: text("script_path"),
    scriptCommand: text("script_command"),
    method: text("method").notNull().default("GET"),
    headers: text("headers"),
    body: text("body"),
    cronExpression: text("cron_expression").notNull(),
    timezone: text("timezone"),
    extractMode: text("extract_mode").notNull().default("json_items"),
    itemsPath: text("items_path"),
    idField: text("id_field"),
    titleField: text("title_field"),
    urlField: text("url_field"),
    urlTemplate: text("url_template"),
    summaryField: text("summary_field"),
    regexMatch: text("regex_match"),
    actionMode: text("action_mode").notNull().default("run"),
    instruction: text("instruction").notNull().default(""),
    threadId: text("thread_id")
      .notNull()
      .references(() => threads.id, { onDelete: "cascade" }),
    seedOnFirstRun: integer("seed_on_first_run", { mode: "boolean" })
      .notNull()
      .default(true),
    disableAfterRun: integer("disable_after_run", { mode: "boolean" })
      .notNull()
      .default(false),
    baselineStatus: text("baseline_status").notNull().default("unseeded"),
    seenIds: text("seen_ids").notNull().default("[]"),
    lastDigest: text("last_digest"),
    lastSnapshot: text("last_snapshot"),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    consecutiveFailures: integer("consecutive_failures").notNull().default(0),
    failureThreshold: integer("failure_threshold").notNull().default(5),
    pausedReason: text("paused_reason"),
    backoffUntil: integer("backoff_until"),
    pendingApprovalId: text("pending_approval_id"),
    triggerCount: integer("trigger_count").notNull().default(0),
    lastCheckedAt: integer("last_checked_at"),
    lastTriggeredAt: integer("last_triggered_at"),
    lastRunId: text("last_run_id"),
    lastStatus: text("last_status"),
    lastError: text("last_error"),
    nextCheckAt: integer("next_check_at"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    index("event_hooks_enabled_next_check_idx").on(
      table.enabled,
      table.nextCheckAt,
    ),
    index("event_hooks_thread_idx").on(table.threadId),
  ],
);

export const eventHookEvents = sqliteTable(
  "event_hook_events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    hookId: text("hook_id")
      .notNull()
      .references(() => eventHooks.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    newItemCount: integer("new_item_count").notNull().default(0),
    items: text("items").notNull().default("[]"),
    runId: text("run_id"),
    summary: text("summary"),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    index("event_hook_events_hook_created_idx").on(
      table.hookId,
      table.createdAt,
    ),
  ],
);

export const threadTodos = sqliteTable("thread_todos", {
  threadId: text("thread_id")
    .primaryKey()
    .references(() => threads.id, { onDelete: "cascade" }),
  items: text("items").notNull().default("[]"),
  updatedAt: integer("updated_at").notNull(),
});

export const spaceDefinitions = sqliteTable("space_definitions", {
  artifactId: text("artifact_id")
    .primaryKey()
    .references(() => artifacts.id, { onDelete: "cascade" }),
  runtimeKind: text("runtime_kind").notNull().default("fullstack"),
  actionsJson: text("actions_json").notNull().default("[]"),
  schemaSql: text("schema_sql"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const spacesActions = sqliteTable(
  "spaces_actions",
  {
    id: text("id").primaryKey(),
    artifactId: text("artifact_id")
      .notNull()
      .references(() => artifacts.id, { onDelete: "cascade" }),
    action: text("action").notNull(),
    caller: text("caller").notNull().default("agent"),
    runId: text("run_id"),
    threadId: text("thread_id"),
    inputJson: text("input_json").notNull().default("{}"),
    resultJson: text("result_json"),
    status: text("status").notNull().default("ok"),
    error: text("error"),
    durationMs: integer("duration_ms").notNull().default(0),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    index("spaces_actions_artifact_created_idx").on(
      table.artifactId,
      table.createdAt,
    ),
    index("spaces_actions_run_idx").on(table.runId),
  ],
);

export const chatWidgets = sqliteTable(
  "chat_widgets",
  {
    id: text("id").primaryKey(),
    threadId: text("thread_id")
      .notNull()
      .references(() => threads.id, { onDelete: "cascade" }),
    runId: text("run_id"),
    messageId: integer("message_id"),
    title: text("title").notNull(),
    caption: text("caption"),
    html: text("html").notNull(),
    height: integer("height").notNull().default(360),
    kind: text("kind").notNull().default("html"),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    index("chat_widgets_thread_created_idx").on(
      table.threadId,
      table.createdAt,
    ),
    index("chat_widgets_run_idx").on(table.runId),
  ],
);

export const backgroundSubagents = sqliteTable(
  "background_subagents",
  {
    id: text("id").primaryKey(),
    threadId: text("thread_id")
      .notNull()
      .references(() => threads.id, { onDelete: "cascade" }),
    parentRunId: text("parent_run_id"),
    workerRunId: text("worker_run_id"),
    label: text("label").notNull(),
    task: text("task").notNull(),
    kind: text("kind").notNull().default("general"),
    status: text("status").notNull().default("queued"),
    statusPhrase: text("status_phrase"),
    summary: text("summary"),
    resultJson: text("result_json"),
    error: text("error"),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    handoffMode: text("handoff_mode").notNull().default("followup_run"),
    handoffRunId: text("handoff_run_id"),
    createdAt: integer("created_at").notNull(),
    startedAt: integer("started_at"),
    completedAt: integer("completed_at"),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    index("background_subagents_thread_created_idx").on(
      table.threadId,
      table.createdAt,
    ),
    index("background_subagents_status_idx").on(table.status, table.updatedAt),
    index("background_subagents_parent_run_idx").on(table.parentRunId),
  ],
);

export const apiAccessRequests = sqliteTable(
  "api_access_requests",
  {
    id: text("id").primaryKey(),
    threadId: text("thread_id").references(() => threads.id, {
      onDelete: "set null",
    }),
    runId: text("run_id"),
    serviceName: text("service_name").notNull(),
    providerKind: text("provider_kind").notNull().default("bearer_token"),
    allowedHostsJson: text("allowed_hosts_json").notNull().default("[]"),
    allowedMethodsJson: text("allowed_methods_json"),
    headerName: text("header_name").notNull().default("Authorization"),
    headerPrefix: text("header_prefix"),
    vaultScope: text("vault_scope").notNull().default("api_access"),
    vaultName: text("vault_name").notNull(),
    description: text("description").notNull(),
    docsUrl: text("docs_url"),
    status: text("status").notNull().default("pending"),
    standInTokenId: text("standin_token_id"),
    tokenPrefix: text("token_prefix"),
    rejectionReason: text("rejection_reason"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    fulfilledAt: integer("fulfilled_at"),
  },
  (table) => [
    index("api_access_requests_status_updated_idx").on(
      table.status,
      table.updatedAt,
    ),
    index("api_access_requests_service_idx").on(table.serviceName),
  ],
);

export const forgetPlans = sqliteTable(
  "forget_plans",
  {
    id: text("id").primaryKey(),
    threadId: text("thread_id"),
    runId: text("run_id"),
    query: text("query").notNull(),
    domainsJson: text("domains_json").notNull().default("[]"),
    targetsJson: text("targets_json").notNull().default("[]"),
    countsJson: text("counts_json").notNull().default("{}"),
    status: text("status").notNull().default("pending"),
    expiresAt: integer("expires_at").notNull(),
    createdAt: integer("created_at").notNull(),
    confirmedAt: integer("confirmed_at"),
    resultJson: text("result_json"),
  },
  (table) => [
    index("forget_plans_status_created_idx").on(table.status, table.createdAt),
  ],
);

export const goalSubgoals = sqliteTable(
  "goal_subgoals",
  {
    id: text("id").primaryKey(),
    goalId: text("goal_id")
      .notNull()
      .references(() => goals.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    completed: integer("completed", { mode: "boolean" })
      .notNull()
      .default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    completedAt: integer("completed_at"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    index("goal_subgoals_goal_order_idx").on(table.goalId, table.sortOrder),
  ],
);

export const goalProgressEntries = sqliteTable(
  "goal_progress_entries",
  {
    id: text("id").primaryKey(),
    goalId: text("goal_id")
      .notNull()
      .references(() => goals.id, { onDelete: "cascade" }),
    entryDate: text("entry_date").notNull(),
    note: text("note").notNull(),
    deltaPercent: integer("delta_percent"),
    progressPercent: integer("progress_percent"),
    subgoalId: text("subgoal_id").references(() => goalSubgoals.id, {
      onDelete: "set null",
    }),
    source: text("source").notNull().default("agent"),
    runId: text("run_id"),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    index("goal_progress_entries_goal_date_idx").on(
      table.goalId,
      table.entryDate,
      table.createdAt,
    ),
  ],
);

export const selfImprovementSettings = sqliteTable("self_improvement_settings", {
  id: integer("id").primaryKey(),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  intervalMinutes: integer("interval_minutes").notNull().default(360),
  memoryConsolidationEnabled: integer("memory_consolidation_enabled", {
    mode: "boolean",
  })
    .notNull()
    .default(true),
  peopleDossiersEnabled: integer("people_dossiers_enabled", { mode: "boolean" })
    .notNull()
    .default(true),
  feedIdeasCurationEnabled: integer("feed_ideas_curation_enabled", {
    mode: "boolean",
  })
    .notNull()
    .default(true),
  skillReviewEnabled: integer("skill_review_enabled", { mode: "boolean" })
    .notNull()
    .default(true),
  lastRunAt: integer("last_run_at"),
  nextRunAt: integer("next_run_at"),
  updatedAt: integer("updated_at").notNull(),
});

export const selfImprovementRuns = sqliteTable(
  "self_improvement_runs",
  {
    id: text("id").primaryKey(),
    trigger: text("trigger").notNull().default("manual"),
    tasksJson: text("tasks_json").notNull().default("[]"),
    status: text("status").notNull().default("running"),
    summary: text("summary"),
    detailsJson: text("details_json").notNull().default("{}"),
    error: text("error"),
    startedAt: integer("started_at").notNull(),
    completedAt: integer("completed_at"),
  },
  (table) => [
    index("self_improvement_runs_started_idx").on(table.startedAt),
  ],
);
