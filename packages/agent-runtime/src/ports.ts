import type {
  TopicPortfolioItem,
  TopicProposalPayload,
  TopicSignalType,
  TopicSpec,
  TopicState,
  TopicStatus,
  TopicUpdate,
  UpdateImportance,
  UpdateSource,
} from "@watchx/shared";

export interface SimilarTopicMatch {
  topic: TopicPortfolioItem;
  score: number;
  matchedTerms: string[];
}

export interface TopicDetailRecord {
  topic: TopicPortfolioItem;
  spec: TopicSpec;
  state: TopicState;
  recentUpdates: TopicUpdate[];
}

export interface TopicProposalRecord {
  id: string;
  userId: string;
  actionType: TopicProposalPayload["actionType"];
  payload: TopicProposalPayload;
  diffSummary: string;
  status: "pending" | "confirmed" | "rejected" | "expired";
  createdAt: string;
  resolvedAt: string | null;
}

export interface AppliedProposalResult {
  proposalId: string;
  actionType: TopicProposalPayload["actionType"];
  affectedTopicIds: string[];
  summary: string;
}

export interface TopicSignalRecord {
  id: string;
  topicId: string;
  topicTitle: string;
  signalType: TopicSignalType;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface TopicRunOutcomeInput {
  runId: string;
  hasNewUpdate: boolean;
  update?: {
    title: string;
    summaryMd: string;
    importance: UpdateImportance;
    sources: UpdateSource[];
  };
  updatedKnownSummary: string;
  newlySeenUrls: string[];
  newlySeenFingerprints?: string[];
  updatedPageEtags?: Record<string, { etag?: string; lastModified?: string }>;
  signal?: {
    signalType: TopicSignalType;
    reason: string;
  };
}

/**
 * Storage port decoupling @watchx/agent-runtime from Cloudflare D1 (or Postgres).
 */
export interface TopicRepositoryPort {
  listTopics(userId: string): Promise<TopicPortfolioItem[]>;
  findSimilarTopics(userId: string, query: string, limit?: number): Promise<SimilarTopicMatch[]>;
  getTopicDetail(userId: string, topicId: string): Promise<TopicDetailRecord | null>;
  getRecentUpdates(
    userId: string,
    options?: { topicId?: string; limit?: number },
  ): Promise<TopicUpdate[]>;
  listPendingProposals(userId: string): Promise<TopicProposalRecord[]>;
  listOpenSignals(userId: string): Promise<TopicSignalRecord[]>;
  createProposal(userId: string, payload: TopicProposalPayload): Promise<TopicProposalRecord>;
  applyProposal(userId: string, proposalId: string): Promise<AppliedProposalResult>;
  setTopicStatus(
    userId: string,
    topicId: string,
    status: TopicStatus,
  ): Promise<TopicPortfolioItem | null>;
  saveTopicRunOutcome(
    userId: string,
    topicId: string,
    outcome: TopicRunOutcomeInput,
  ): Promise<{ updateId?: string; signalId?: string }>;
  listDueActiveTopics(userId: string, nowIso: string): Promise<TopicPortfolioItem[]>;
  getNextScheduledRunAt(userId: string): Promise<string | null>;
}

/**
 * Runtime execution hook allowing Master Agent tools to trigger or reschedule Topic Agents.
 */
export interface TopicExecutionPort {
  triggerTopicRunNow(userId: string, topicId: string): Promise<{ runId: string; hasNewUpdate: boolean; summary: string }>;
  syncSchedule(userId: string): Promise<void>;
}
