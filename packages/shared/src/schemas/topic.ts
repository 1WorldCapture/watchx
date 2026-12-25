import { z } from "zod";

export const TopicStatusSchema = z.enum(["active", "paused", "archived", "merged"]);
export type TopicStatus = z.infer<typeof TopicStatusSchema>;

/**
 * Versioned contract between the Master Coordinator Agent and a Topic Agent.
 */
export const TopicSpecSchema = z.object({
  title: z.string().trim().min(1).max(120),
  goal: z.string().trim().min(1).max(2000),
  entities: z.array(z.string().trim().min(1)).default([]),
  keywords: z.array(z.string().trim().min(1)).default([]),
  preferredDomains: z.array(z.string().trim().min(1)).default([]),
  exclusions: z.array(z.string().trim().min(1)).default([]),
  cadenceMinutes: z.number().int().min(15).max(10080).default(60),
  updateCriteria: z.string().trim().min(1).max(1000),
  enabledCapabilities: z.array(z.string().trim().min(1)).default(["search", "fetch"]),
});
export type TopicSpec = z.infer<typeof TopicSpecSchema>;

export const PageEtagSchema = z.object({
  etag: z.string().optional(),
  lastModified: z.string().optional(),
});

/**
 * Persistent incremental memory for a Topic Agent so it never re-reports old news.
 */
export const TopicStateSchema = z.object({
  knownSummary: z.string().default(""),
  seenUrls: z.array(z.string()).default([]),
  seenFingerprints: z.array(z.string()).default([]),
  pageEtags: z.record(z.string(), PageEtagSchema).default({}),
  consecutiveEmptyRuns: z.number().int().min(0).default(0),
  lastCheckedAt: z.string().nullable().default(null),
});
export type TopicState = z.infer<typeof TopicStateSchema>;

export const ProposalActionTypeSchema = z.enum([
  "create",
  "expand",
  "merge",
  "split",
  "update_schedule",
  "archive",
]);
export type ProposalActionType = z.infer<typeof ProposalActionTypeSchema>;

export const ProposalStatusSchema = z.enum([
  "pending",
  "confirmed",
  "rejected",
  "expired",
]);
export type ProposalStatus = z.infer<typeof ProposalStatusSchema>;

export const TopicProposalPayloadSchema = z.object({
  actionType: ProposalActionTypeSchema,
  targetTopicId: z.string().optional(),
  sourceTopicIds: z.array(z.string()).optional(),
  proposedSpecs: z.array(TopicSpecSchema).min(1).optional(),
  cadenceMinutes: z.number().int().min(15).max(10080).optional(),
  rationale: z.string().trim().min(1).max(2000),
  diffSummary: z.string().trim().min(1).max(2000),
});
export type TopicProposalPayload = z.infer<typeof TopicProposalPayloadSchema>;

export interface TopicProposalRecord {
  id: string;
  userId: string;
  actionType: ProposalActionType;
  payload: TopicProposalPayload;
  diffSummary: string;
  status: ProposalStatus;
  createdAt: string;
  resolvedAt: string | null;
}

export interface AppliedProposalResult {
  proposalId: string;
  actionType: ProposalActionType;
  affectedTopicIds: string[];
  summary: string;
}

export const UpdateImportanceSchema = z.enum(["low", "medium", "high"]);
export type UpdateImportance = z.infer<typeof UpdateImportanceSchema>;

export const UpdateSourceSchema = z.object({
  title: z.string(),
  url: z.url(),
  siteName: z.string().optional(),
  publishedDate: z.string().optional(),
});
export type UpdateSource = z.infer<typeof UpdateSourceSchema>;

export const TopicUpdateSchema = z.object({
  id: z.string(),
  topicId: z.string(),
  runId: z.string().nullable(),
  title: z.string(),
  summaryMd: z.string(),
  importance: UpdateImportanceSchema,
  sources: z.array(UpdateSourceSchema),
  isRead: z.boolean(),
  createdAt: z.string(),
});
export type TopicUpdate = z.infer<typeof TopicUpdateSchema>;

export const TopicSignalTypeSchema = z.enum([
  "STALE",
  "HIGH_NOISE",
  "TOOL_ERROR",
  "EMERGING_BRANCH",
]);
export type TopicSignalType = z.infer<typeof TopicSignalTypeSchema>;

export const AgentTypeSchema = z.enum(["master", "topic"]);
export type AgentType = z.infer<typeof AgentTypeSchema>;

export const AgentRunStatusSchema = z.enum([
  "queued",
  "running",
  "succeeded",
  "failed",
  "aborted",
]);
export type AgentRunStatus = z.infer<typeof AgentRunStatusSchema>;

/**
 * Lightweight portfolio entry injected into Master Agent context so it stays aware
 * of all user topics without blowing up the context window.
 */
export const TopicPortfolioItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  summary: z.string(),
  status: TopicStatusSchema,
  cadenceMinutes: z.number().int(),
  currentSpecVersion: z.number().int(),
  unreadCount: z.number().int().min(0).default(0),
  lastRunAt: z.string().nullable(),
  nextRunAt: z.string().nullable(),
  updatedAt: z.string(),
});
export type TopicPortfolioItem = z.infer<typeof TopicPortfolioItemSchema>;
