import { index, integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  displayName: text("display_name").notNull(),
  createdAt: text("created_at").notNull(),
});

export const authSessions = sqliteTable(
  "auth_sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: text("expires_at").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (table) => [index("idx_auth_sessions_user_id").on(table.userId)],
);

export const appSettings = sqliteTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const invites = sqliteTable(
  "invites",
  {
    id: text("id").primaryKey(),
    code: text("code").notNull().unique(),
    email: text("email"),
    note: text("note").notNull().default(""),
    createdByUserId: text("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: text("created_at").notNull(),
    usedAt: text("used_at"),
    usedByUserId: text("used_by_user_id").references(() => users.id, { onDelete: "set null" }),
    revokedAt: text("revoked_at"),
  },
  (table) => [index("idx_invites_created").on(table.createdAt)],
);

export const waitlistEntries = sqliteTable(
  "waitlist_entries",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull().unique(),
    note: text("note").notNull().default(""),
    createdAt: text("created_at").notNull(),
  },
  (table) => [index("idx_waitlist_entries_created").on(table.createdAt)],
);

export const topics = sqliteTable(
  "topics",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    summary: text("summary").notNull(),
    status: text("status", {
      enum: ["active", "paused", "archived", "merged"],
    })
      .notNull()
      .default("active"),
    mergedIntoTopicId: text("merged_into_topic_id"),
    currentSpecVersion: integer("current_spec_version").notNull().default(1),
    cadenceMinutes: integer("cadence_minutes").notNull().default(60),
    nextRunAt: text("next_run_at"),
    lastRunAt: text("last_run_at"),
    piSessionId: text("pi_session_id"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    index("idx_topics_user_status").on(table.userId, table.status),
    index("idx_topics_next_run").on(table.status, table.nextRunAt),
  ],
);

export const topicSpecVersions = sqliteTable(
  "topic_spec_versions",
  {
    id: text("id").primaryKey(),
    topicId: text("topic_id")
      .notNull()
      .references(() => topics.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    specJson: text("spec_json").notNull(),
    changeReason: text("change_reason").notNull().default(""),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    index("idx_topic_spec_versions_topic_ver").on(table.topicId, table.version),
  ],
);

export const topicStates = sqliteTable("topic_states", {
  topicId: text("topic_id")
    .primaryKey()
    .references(() => topics.id, { onDelete: "cascade" }),
  knownSummary: text("known_summary").notNull().default(""),
  seenUrlsJson: text("seen_urls_json").notNull().default("[]"),
  seenFingerprintsJson: text("seen_fingerprints_json").notNull().default("[]"),
  pageEtagsJson: text("page_etags_json").notNull().default("{}"),
  consecutiveEmptyRuns: integer("consecutive_empty_runs").notNull().default(0),
  lastCheckedAt: text("last_checked_at"),
  updatedAt: text("updated_at").notNull(),
});

export const topicProposals = sqliteTable(
  "topic_proposals",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    actionType: text("action_type", {
      enum: ["create", "expand", "merge", "split", "update_schedule", "archive"],
    }).notNull(),
    payloadJson: text("payload_json").notNull(),
    diffSummary: text("diff_summary").notNull(),
    status: text("status", {
      enum: ["pending", "confirmed", "rejected", "expired"],
    })
      .notNull()
      .default("pending"),
    createdAt: text("created_at").notNull(),
    resolvedAt: text("resolved_at"),
  },
  (table) => [index("idx_topic_proposals_user_status").on(table.userId, table.status)],
);

export const agentRuns = sqliteTable(
  "agent_runs",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    topicId: text("topic_id").references(() => topics.id, { onDelete: "set null" }),
    agentType: text("agent_type", { enum: ["master", "topic"] }).notNull(),
    status: text("status", {
      enum: ["queued", "running", "succeeded", "failed", "aborted"],
    }).notNull(),
    startedAt: text("started_at").notNull(),
    finishedAt: text("finished_at"),
    durationMs: integer("duration_ms").notNull().default(0),
    hasNewUpdate: integer("has_new_update", { mode: "boolean" }).notNull().default(false),
    errorMessage: text("error_message"),
  },
  (table) => [
    index("idx_agent_runs_user_started").on(table.userId, table.startedAt),
    index("idx_agent_runs_topic_started").on(table.topicId, table.startedAt),
  ],
);

export const updates = sqliteTable(
  "updates",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    topicId: text("topic_id")
      .notNull()
      .references(() => topics.id, { onDelete: "cascade" }),
    runId: text("run_id").references(() => agentRuns.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    summaryMd: text("summary_md").notNull(),
    importance: text("importance", { enum: ["low", "medium", "high"] })
      .notNull()
      .default("medium"),
    sourcesJson: text("sources_json").notNull().default("[]"),
    isRead: integer("is_read", { mode: "boolean" }).notNull().default(false),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    index("idx_updates_user_created").on(table.userId, table.createdAt),
    index("idx_updates_topic_created").on(table.topicId, table.createdAt),
  ],
);

export const topicSignals = sqliteTable(
  "topic_signals",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    topicId: text("topic_id")
      .notNull()
      .references(() => topics.id, { onDelete: "cascade" }),
    signalType: text("signal_type", {
      enum: ["STALE", "HIGH_NOISE", "TOOL_ERROR", "EMERGING_BRANCH"],
    }).notNull(),
    payloadJson: text("payload_json").notNull().default("{}"),
    status: text("status", { enum: ["open", "acknowledged"] })
      .notNull()
      .default("open"),
    createdAt: text("created_at").notNull(),
  },
  (table) => [index("idx_topic_signals_user_status").on(table.userId, table.status)],
);

export const usageEvents = sqliteTable(
  "usage_events",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    topicId: text("topic_id").references(() => topics.id, { onDelete: "set null" }),
    runId: text("run_id").references(() => agentRuns.id, { onDelete: "set null" }),
    category: text("category", { enum: ["llm", "tool", "runtime"] }).notNull(),
    provider: text("provider").notNull(),
    modelOrTool: text("model_or_tool").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    cachedTokens: integer("cached_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    toolUnits: real("tool_units").notNull().default(0),
    durationMs: integer("duration_ms").notNull().default(0),
    estimatedCredits: real("estimated_credits").notNull().default(0),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    index("idx_usage_events_user_created").on(table.userId, table.createdAt),
    index("idx_usage_events_topic").on(table.topicId),
  ],
);
