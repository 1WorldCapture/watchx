import type {
  AppliedProposalResult,
  SimilarTopicMatch,
  TopicDetailRecord,
  TopicProposalRecord,
  TopicRepositoryPort,
  TopicRunOutcomeInput,
  TopicSignalRecord,
} from "@watchx/agent-runtime";
import {
  TopicProposalPayloadSchema,
  TopicSpecSchema,
  TopicStateSchema,
  type TopicPortfolioItem,
  type TopicProposalPayload,
  type TopicSpec,
  type TopicState,
  type TopicStatus,
  type TopicUpdate,
} from "@watchx/shared";
import { and, asc, desc, eq, gte, inArray, isNotNull, lt, lte, or, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { drizzle } from "drizzle-orm/d1";
import {
  topicProposals,
  topics,
  topicSignals,
  topicSpecVersions,
  topicStates,
  updates,
} from "../db/schema.js";
import { scoreTopicSimilarity } from "./similarity.js";

const MAX_SEEN_URLS = 500;
const MAX_SEEN_FINGERPRINTS = 500;
const STALE_EMPTY_RUNS_THRESHOLD = 10;

function computeNextRunAt(cadenceMinutes: number, fromMs = Date.now()): string {
  const clampedMinutes = Math.max(15, Math.min(10_080, cadenceMinutes));
  return new Date(fromMs + clampedMinutes * 60_000).toISOString();
}

function summarizeSpec(spec: TopicSpec): string {
  const compact = spec.goal.replace(/\s+/g, " ").trim();
  return compact.length > 180 ? `${compact.slice(0, 177)}...` : compact;
}

function dedupeTail(items: string[], maxLen: number): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const item of items) {
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    ordered.push(trimmed);
  }
  return ordered.length > maxLen ? ordered.slice(ordered.length - maxLen) : ordered;
}

function parseTopicState(row: typeof topicStates.$inferSelect | undefined): TopicState {
  if (!row) {
    return TopicStateSchema.parse({});
  }
  return TopicStateSchema.parse({
    knownSummary: row.knownSummary,
    seenUrls: JSON.parse(row.seenUrlsJson),
    seenFingerprints: JSON.parse(row.seenFingerprintsJson),
    pageEtags: JSON.parse(row.pageEtagsJson),
    consecutiveEmptyRuns: row.consecutiveEmptyRuns,
    lastCheckedAt: row.lastCheckedAt,
  });
}

// Drizzle renders a bare column as "id" in single-table selects, which inside this
// subquery would resolve to updates.id, so the outer topics table must be named explicitly.
const portfolioFields = {
  id: topics.id,
  title: topics.title,
  summary: topics.summary,
  status: topics.status,
  cadenceMinutes: topics.cadenceMinutes,
  currentSpecVersion: topics.currentSpecVersion,
  lastRunAt: topics.lastRunAt,
  nextRunAt: topics.nextRunAt,
  updatedAt: topics.updatedAt,
  unreadCount: sql<number>`(select count(*) from updates u where u.topic_id = topics.id and u.user_id = topics.user_id and u.is_read = 0)`,
};

export class D1TopicService implements TopicRepositoryPort {
  private readonly db: ReturnType<typeof drizzle>;

  constructor(d1: D1Database) {
    this.db = drizzle(d1);
  }

  async listTopics(userId: string): Promise<TopicPortfolioItem[]> {
    return this.db
      .select(portfolioFields)
      .from(topics)
      .where(eq(topics.userId, userId))
      .orderBy(desc(topics.updatedAt));
  }

  async findSimilarTopics(
    userId: string,
    query: string,
    limit = 5,
  ): Promise<SimilarTopicMatch[]> {
    const candidates = await this.db
      .select({ ...portfolioFields, specJson: topicSpecVersions.specJson })
      .from(topics)
      .leftJoin(topicSpecVersions, and(
        eq(topicSpecVersions.topicId, topics.id),
        eq(topicSpecVersions.version, topics.currentSpecVersion),
      ))
      .where(and(eq(topics.userId, userId), inArray(topics.status, ["active", "paused"])))
      .orderBy(desc(topics.updatedAt));

    const scored: SimilarTopicMatch[] = [];
    for (const { specJson, ...item } of candidates) {
      const spec = specJson ? (JSON.parse(specJson) as TopicSpec) : undefined;
      const { score, matchedTerms } = scoreTopicSimilarity(query, {
        title: item.title,
        summary: item.summary,
        entities: spec?.entities,
        keywords: spec?.keywords,
      });

      if (score > 0.08) {
        scored.push({ topic: item, score, matchedTerms });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit);
  }

  async getTopicSnapshot(userId: string, topicId: string) {
    const [row] = await this.db
      .select({ topic: portfolioFields, specJson: topicSpecVersions.specJson, state: topicStates })
      .from(topics)
      .innerJoin(topicSpecVersions, and(
        eq(topicSpecVersions.topicId, topics.id),
        eq(topicSpecVersions.version, topics.currentSpecVersion),
      ))
      .leftJoin(topicStates, eq(topicStates.topicId, topics.id))
      .where(and(eq(topics.id, topicId), eq(topics.userId, userId)))
      .limit(1);

    if (!row) return null;
    return {
      topic: row.topic,
      spec: TopicSpecSchema.parse(JSON.parse(row.specJson)),
      state: parseTopicState(row.state ?? undefined),
    };
  }

  async getTopicDetail(userId: string, topicId: string): Promise<TopicDetailRecord | null> {
    const snapshot = await this.getTopicSnapshot(userId, topicId);
    if (!snapshot) return null;
    const recentUpdates = await this.getRecentUpdates(userId, { topicId, limit: 15 });
    return { ...snapshot, recentUpdates };
  }

  async getRecentUpdates(
    userId: string,
    options: { topicId?: string; limit?: number } = {},
  ): Promise<TopicUpdate[]> {
    return (await this.searchUpdates(userId, options)).updates;
  }

  async searchUpdates(userId: string, options: {
    topicId?: string; query?: string; from?: string; until?: string; unreadOnly?: boolean;
    cursor?: { createdAt: string; id: string }; limit?: number;
  }) {
    const { topicId, query, from, until, unreadOnly, cursor } = options;
    const limit = Math.max(1, Math.min(50, options.limit ?? 20));
    const rows = await this.db
      .select()
      .from(updates)
      .where(and(
        eq(updates.userId, userId),
        topicId !== undefined ? eq(updates.topicId, topicId) : undefined,
        from ? gte(updates.createdAt, from) : undefined,
        until ? lt(updates.createdAt, until) : undefined,
        unreadOnly ? eq(updates.isRead, false) : undefined,
        query ? or(
          sql`instr(lower(${updates.title}), lower(${query})) > 0`,
          sql`instr(lower(${updates.summaryMd}), lower(${query})) > 0`,
        ) : undefined,
        cursor ? or(lt(updates.createdAt, cursor.createdAt), and(
          eq(updates.createdAt, cursor.createdAt), lt(updates.id, cursor.id),
        )) : undefined,
      ))
      .orderBy(desc(updates.createdAt), desc(updates.id))
      .limit(limit + 1);

    const last = rows[limit - 1];
    const nextCursor = rows.length > limit && last ? { createdAt: last.createdAt, id: last.id } : null;
    const results: TopicUpdate[] = rows.slice(0, limit).map((row) => ({
      id: row.id,
      topicId: row.topicId,
      runId: row.runId,
      title: row.title,
      summaryMd: row.summaryMd,
      importance: row.importance,
      sources: JSON.parse(row.sourcesJson),
      isRead: row.isRead,
      createdAt: row.createdAt,
    }));
    return { updates: results, nextCursor };
  }

  /** Explicitly delegated writes use the same atomic version/state changes as web proposals. */
  async saveDelegatedTopic(userId: string, spec: TopicSpec, target?: { topicId: string; version: number }) {
    const writes: BatchItem<"sqlite">[] = [];
    let topicId: string;
    if (target) {
      topicId = target.topicId;
      const current = await this.getTopicSnapshot(userId, topicId);
      if (!current || current.topic.status === "merged" || current.topic.currentSpecVersion !== target.version) {
        return null;
      }
      this.queueSpecChange(writes, userId, current.topic, spec, "Updated via MCP");
    } else {
      topicId = this.queueNewTopic(writes, userId, spec, "Created via MCP");
    }
    await this.db.batch([writes[0]!, ...writes.slice(1)]);
    return { topicId, version: (target?.version ?? 0) + 1 };
  }

  async listPendingProposals(userId: string): Promise<TopicProposalRecord[]> {
    const rows = await this.db
      .select()
      .from(topicProposals)
      .where(and(eq(topicProposals.userId, userId), eq(topicProposals.status, "pending")))
      .orderBy(desc(topicProposals.createdAt));

    return rows.map((row) => ({
      id: row.id,
      userId: row.userId,
      actionType: row.actionType,
      payload: TopicProposalPayloadSchema.parse(JSON.parse(row.payloadJson)),
      diffSummary: row.diffSummary,
      status: row.status,
      createdAt: row.createdAt,
      resolvedAt: row.resolvedAt,
    }));
  }

  async listOpenSignals(userId: string): Promise<TopicSignalRecord[]> {
    const rows = await this.db
      .select({
        id: topicSignals.id,
        topicId: topicSignals.topicId,
        topicTitle: topics.title,
        signalType: topicSignals.signalType,
        payloadJson: topicSignals.payloadJson,
        createdAt: topicSignals.createdAt,
      })
      .from(topicSignals)
      .innerJoin(topics, eq(topicSignals.topicId, topics.id))
      .where(and(eq(topicSignals.userId, userId), eq(topicSignals.status, "open")))
      .orderBy(desc(topicSignals.createdAt))
      .limit(20);

    return rows.map((row) => ({
      id: row.id,
      topicId: row.topicId,
      topicTitle: row.topicTitle,
      signalType: row.signalType,
      payload: JSON.parse(row.payloadJson),
      createdAt: row.createdAt,
    }));
  }

  async createProposal(
    userId: string,
    payload: TopicProposalPayload,
  ): Promise<TopicProposalRecord> {
    const validated = TopicProposalPayloadSchema.parse(payload);
    const id = crypto.randomUUID();
    const nowIso = new Date().toISOString();

    await this.db.insert(topicProposals).values({
      id,
      userId,
      actionType: validated.actionType,
      payloadJson: JSON.stringify(validated),
      diffSummary: validated.diffSummary,
      status: "pending",
      createdAt: nowIso,
      resolvedAt: null,
    });

    return {
      id,
      userId,
      actionType: validated.actionType,
      payload: validated,
      diffSummary: validated.diffSummary,
      status: "pending",
      createdAt: nowIso,
      resolvedAt: null,
    };
  }

  async rejectProposal(userId: string, proposalId: string): Promise<boolean> {
    const [rejected] = await this.db
      .update(topicProposals)
      .set({ status: "rejected", resolvedAt: new Date().toISOString() })
      .where(
        and(
          eq(topicProposals.id, proposalId),
          eq(topicProposals.userId, userId),
          eq(topicProposals.status, "pending"),
        ),
      )
      .returning({ id: topicProposals.id });
    return Boolean(rejected);
  }

  /**
   * Deterministic execution of an approved TopicProposal (create / expand / merge / split /
   * update_schedule / archive) with proper TopicSpec versioning and TopicState migration.
   */
  async applyProposal(userId: string, proposalId: string): Promise<AppliedProposalResult> {
    const [proposalRow] = await this.db
      .select()
      .from(topicProposals)
      .where(and(eq(topicProposals.id, proposalId), eq(topicProposals.userId, userId)))
      .limit(1);

    if (!proposalRow) {
      throw new Error(`Proposal ${proposalId} not found`);
    }
    if (proposalRow.status !== "pending") {
      throw new Error(`Proposal ${proposalId} is already ${proposalRow.status}`);
    }

    const payload = TopicProposalPayloadSchema.parse(JSON.parse(proposalRow.payloadJson));
    const nowIso = new Date().toISOString();
    const writes: BatchItem<"sqlite">[] = [];
    const affectedTopicIds: string[] = [];
    let summary = "";

    if (payload.actionType === "create") {
      const specs = payload.proposedSpecs ?? [];
      if (specs.length === 0) {
        throw new Error("Create proposal requires at least one proposedSpec");
      }
      for (const spec of specs) {
        const topicId = this.queueNewTopic(writes, userId, spec, payload.rationale);
        affectedTopicIds.push(topicId);
      }
      summary = `Created ${affectedTopicIds.length} topic(s): ${specs.map((s) => s.title).join(", ")}`;
    } else if (payload.actionType === "expand") {
      const targetId = payload.targetTopicId;
      const newSpec = payload.proposedSpecs?.[0];
      if (!targetId || !newSpec) {
        throw new Error("Expand proposal requires targetTopicId and proposedSpecs[0]");
      }
      const target = await this.getTopicSnapshot(userId, targetId);
      if (!target) throw new Error(`Topic ${targetId} not found`);
      this.queueSpecChange(writes, userId, target.topic, newSpec, payload.rationale);
      affectedTopicIds.push(targetId);
      summary = `Expanded topic "${newSpec.title}" with updated spec.`;
    } else if (payload.actionType === "merge") {
      const targetId = payload.targetTopicId;
      const mergedSpec = payload.proposedSpecs?.[0];
      const sourceIds = [...new Set(payload.sourceTopicIds)].filter((id) => id !== targetId);
      if (!targetId || !mergedSpec || !sourceIds.length) {
        throw new Error("Merge proposal requires a target, source topics and a merged spec");
      }

      // Union seenUrls, seenFingerprints, pageEtags, and combine knownSummary across merged topics
      const targetDetail = await this.getTopicSnapshot(userId, targetId);
      if (!targetDetail) {
        throw new Error(`Target topic ${targetId} not found`);
      }

      const mergedUrls = [...targetDetail.state.seenUrls];
      const mergedFingerprints = [...targetDetail.state.seenFingerprints];
      const mergedEtags = { ...targetDetail.state.pageEtags };
      const summaryParts = targetDetail.state.knownSummary ? [targetDetail.state.knownSummary] : [];

      for (const srcId of sourceIds) {
        const srcDetail = await this.getTopicSnapshot(userId, srcId);
        if (!srcDetail) throw new Error(`Source topic ${srcId} not found`);
        mergedUrls.push(...srcDetail.state.seenUrls);
        mergedFingerprints.push(...srcDetail.state.seenFingerprints);
        Object.assign(mergedEtags, srcDetail.state.pageEtags);
        if (srcDetail.state.knownSummary) {
          summaryParts.push(`[Merged from ${srcDetail.topic.title}] ${srcDetail.state.knownSummary}`);
        }
        affectedTopicIds.push(srcId);
      }

      writes.push(this.db.update(topics)
        .set({ status: "merged", mergedIntoTopicId: targetId, nextRunAt: null, updatedAt: nowIso })
        .where(and(inArray(topics.id, sourceIds), eq(topics.userId, userId))));
      this.queueSpecChange(writes, userId, targetDetail.topic, mergedSpec, payload.rationale);
      writes.push(this.db
        .update(topicStates)
        .set({
          knownSummary: summaryParts.join("\n\n").slice(0, 6_000),
          seenUrlsJson: JSON.stringify(dedupeTail(mergedUrls, MAX_SEEN_URLS)),
          seenFingerprintsJson: JSON.stringify(dedupeTail(mergedFingerprints, MAX_SEEN_FINGERPRINTS)),
          pageEtagsJson: JSON.stringify(mergedEtags),
          updatedAt: nowIso,
        })
        .where(eq(topicStates.topicId, targetId)));

      affectedTopicIds.unshift(targetId);
      summary = `Merged ${sourceIds.length} topic(s) into "${mergedSpec.title}".`;
    } else if (payload.actionType === "split") {
      const parentId = payload.targetTopicId;
      const childSpecs = payload.proposedSpecs ?? [];
      if (!parentId || childSpecs.length < 2) {
        throw new Error("Split proposal requires targetTopicId and at least 2 proposedSpecs");
      }
      const parentDetail = await this.getTopicSnapshot(userId, parentId);
      if (!parentDetail) {
        throw new Error(`Topic ${parentId} not found`);
      }

      // First child updates the original topic in-place; remaining become new topics inheriting seenUrls
      const [firstSpec, ...otherSpecs] = childSpecs;
      if (firstSpec) {
        this.queueSpecChange(writes, userId, parentDetail.topic, firstSpec, payload.rationale);
        affectedTopicIds.push(parentId);
      }
      for (const spec of otherSpecs) {
        const newId = this.queueNewTopic(writes, userId, spec, payload.rationale, parentDetail.state);
        affectedTopicIds.push(newId);
      }
      summary = `Split into ${childSpecs.length} focused topics: ${childSpecs.map((s) => s.title).join(", ")}`;
    } else if (payload.actionType === "update_schedule") {
      const targetId = payload.targetTopicId;
      const newCadence = payload.cadenceMinutes ?? payload.proposedSpecs?.[0]?.cadenceMinutes;
      if (!targetId || !newCadence) {
        throw new Error("update_schedule proposal requires targetTopicId and cadenceMinutes");
      }
      const detail = await this.getTopicSnapshot(userId, targetId);
      if (!detail) throw new Error(`Topic ${targetId} not found`);

      const updatedSpec: TopicSpec = { ...detail.spec, cadenceMinutes: newCadence };
      this.queueSpecChange(writes, userId, detail.topic, updatedSpec, payload.rationale);
      affectedTopicIds.push(targetId);
      summary = `Updated schedule for "${detail.topic.title}" to every ${newCadence} minutes.`;
    } else if (payload.actionType === "archive") {
      const targetId = payload.targetTopicId;
      if (!targetId) throw new Error("Archive proposal requires targetTopicId");
      if (!(await this.getTopicSnapshot(userId, targetId))) throw new Error(`Topic ${targetId} not found`);
      writes.push(this.db.update(topics)
        .set({ status: "archived", nextRunAt: null, updatedAt: nowIso })
        .where(and(eq(topics.id, targetId), eq(topics.userId, userId))));
      affectedTopicIds.push(targetId);
      summary = `Archived topic ${targetId}.`;
    }

    // Migration 0003 aborts this entire batch if another request resolved the
    // proposal or advanced its target version while we were preparing writes.
    await this.db.batch([
      this.db.update(topicProposals)
        .set({ status: "confirmed", resolvedAt: nowIso })
        .where(and(eq(topicProposals.id, proposalId), eq(topicProposals.userId, userId))),
      ...writes,
    ]);

    return {
      proposalId,
      actionType: payload.actionType,
      affectedTopicIds,
      summary,
    };
  }

  async setTopicStatus(
    userId: string,
    topicId: string,
    status: TopicStatus,
  ): Promise<TopicPortfolioItem | null> {
    const [existing] = await this.db
      .select()
      .from(topics)
      .where(and(eq(topics.id, topicId), eq(topics.userId, userId)))
      .limit(1);

    if (!existing) return null;

    const nowIso = new Date().toISOString();
    const nextRunAt =
      status === "active" ? computeNextRunAt(existing.cadenceMinutes) : null;

    await this.db
      .update(topics)
      .set({
        status,
        nextRunAt,
        updatedAt: nowIso,
      })
      .where(and(eq(topics.id, topicId), eq(topics.userId, userId)));

    const [updated] = await this.db.select(portfolioFields).from(topics)
      .where(and(eq(topics.id, topicId), eq(topics.userId, userId)));
    return updated ?? null;
  }

  async saveTopicRunOutcome(
    userId: string,
    topicId: string,
    outcome: TopicRunOutcomeInput,
  ): Promise<{ updateId?: string; signalId?: string }> {
    const detail = await this.getTopicSnapshot(userId, topicId);
    if (!detail) {
      throw new Error(`Topic ${topicId} not found for user ${userId}`);
    }

    const nowIso = new Date().toISOString();
    const writes: BatchItem<"sqlite">[] = [];
    let updateId: string | undefined;
    let signalId: string | undefined;

    if (outcome.hasNewUpdate && outcome.update) {
      updateId = crypto.randomUUID();
      writes.push(this.db.insert(updates).values({
        id: updateId,
        userId,
        topicId,
        runId: outcome.runId,
        title: outcome.update.title,
        summaryMd: outcome.update.summaryMd,
        importance: outcome.update.importance,
        sourcesJson: JSON.stringify(outcome.update.sources),
        isRead: false,
        createdAt: nowIso,
      }));
    }

    const mergedUrls = dedupeTail(
      [...detail.state.seenUrls, ...outcome.newlySeenUrls],
      MAX_SEEN_URLS,
    );
    const mergedFingerprints = dedupeTail(
      [...detail.state.seenFingerprints, ...(outcome.newlySeenFingerprints ?? [])],
      MAX_SEEN_FINGERPRINTS,
    );
    const mergedEtags = {
      ...detail.state.pageEtags,
      ...(outcome.updatedPageEtags ?? {}),
    };
    const nextEmptyRuns = outcome.hasNewUpdate
      ? 0
      : detail.state.consecutiveEmptyRuns + 1;

    const saveState = this.db
      .update(topicStates)
      .set({
        knownSummary: outcome.updatedKnownSummary,
        seenUrlsJson: JSON.stringify(mergedUrls),
        seenFingerprintsJson: JSON.stringify(mergedFingerprints),
        pageEtagsJson: JSON.stringify(mergedEtags),
        consecutiveEmptyRuns: nextEmptyRuns,
        lastCheckedAt: nowIso,
        updatedAt: nowIso,
      })
      .where(eq(topicStates.topicId, topicId));

    const saveSchedule = this.db
      .update(topics)
      .set({
        lastRunAt: nowIso,
        nextRunAt: sql`case when ${topics.status} = 'active' then ${computeNextRunAt(detail.topic.cadenceMinutes)} end`,
        updatedAt: nowIso,
      })
      .where(and(eq(topics.id, topicId), eq(topics.userId, userId)));

    // Upward signal: explicit signal from Topic Agent, or auto-STALE threshold
    const signalToEmit =
      outcome.signal ??
      (nextEmptyRuns === STALE_EMPTY_RUNS_THRESHOLD
        ? {
            signalType: "STALE" as const,
            reason: `Topic has had ${nextEmptyRuns} consecutive checks with no new developments.`,
          }
        : undefined);

    if (signalToEmit) {
      signalId = crypto.randomUUID();
      writes.push(this.db.insert(topicSignals).values({
        id: signalId,
        userId,
        topicId,
        signalType: signalToEmit.signalType,
        payloadJson: JSON.stringify({
          reason: signalToEmit.reason,
          consecutiveEmptyRuns: nextEmptyRuns,
        }),
        status: "open",
        createdAt: nowIso,
      }));
    }

    await this.db.batch([saveState, saveSchedule, ...writes]);
    return { updateId, signalId };
  }

  async markUpdateRead(userId: string, updateId: string): Promise<boolean> {
    const [updated] = await this.db
      .update(updates)
      .set({ isRead: true })
      .where(and(eq(updates.id, updateId), eq(updates.userId, userId)))
      .returning({ id: updates.id });
    return Boolean(updated);
  }

  async listDueActiveTopics(userId: string, nowIso: string): Promise<TopicPortfolioItem[]> {
    const rows = await this.db
      .select({ ...portfolioFields, unreadCount: sql<number>`0` })
      .from(topics)
      .where(
        and(
          eq(topics.userId, userId),
          eq(topics.status, "active"),
          lte(topics.nextRunAt, nowIso),
        ),
      )
      .orderBy(asc(topics.nextRunAt));

    return rows;
  }

  async getNextScheduledRunAt(userId: string): Promise<string | null> {
    const [row] = await this.db
      .select({ nextRunAt: topics.nextRunAt })
      .from(topics)
      .where(and(eq(topics.userId, userId), eq(topics.status, "active"), isNotNull(topics.nextRunAt)))
      .orderBy(asc(topics.nextRunAt))
      .limit(1);

    return row?.nextRunAt ?? null;
  }

  async setTopicPiSessionId(userId: string, topicId: string, piSessionId: string): Promise<void> {
    await this.db
      .update(topics)
      .set({ piSessionId, updatedAt: new Date().toISOString() })
      .where(and(eq(topics.id, topicId), eq(topics.userId, userId)));
  }

  async getTopicPiSessionId(userId: string, topicId: string): Promise<string | null> {
    const [row] = await this.db
      .select({ piSessionId: topics.piSessionId })
      .from(topics)
      .where(and(eq(topics.id, topicId), eq(topics.userId, userId)))
      .limit(1);
    return row?.piSessionId ?? null;
  }

  async touchTopicScheduleAfterFallback(userId: string, topicId: string): Promise<void> {
    const [row] = await this.db
      .select({ cadenceMinutes: topics.cadenceMinutes, status: topics.status })
      .from(topics)
      .where(and(eq(topics.id, topicId), eq(topics.userId, userId)))
      .limit(1);
    if (!row) return;
    const nowIso = new Date().toISOString();
    await this.db
      .update(topics)
      .set({
        lastRunAt: nowIso,
        nextRunAt: row.status === "active" ? computeNextRunAt(row.cadenceMinutes) : null,
        updatedAt: nowIso,
      })
      .where(and(eq(topics.id, topicId), eq(topics.userId, userId)));
  }

  private queueNewTopic(
    writes: BatchItem<"sqlite">[],
    userId: string,
    spec: TopicSpec,
    changeReason: string,
    seedState?: Partial<TopicState>,
  ): string {
    const topicId = crypto.randomUUID();
    const nowIso = new Date().toISOString();

    writes.push(this.db.insert(topics).values({
      id: topicId,
      userId,
      title: spec.title,
      summary: summarizeSpec(spec),
      status: "active",
      mergedIntoTopicId: null,
      currentSpecVersion: 1,
      cadenceMinutes: spec.cadenceMinutes,
      nextRunAt: computeNextRunAt(spec.cadenceMinutes),
      lastRunAt: null,
      piSessionId: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    }));

    writes.push(this.db.insert(topicSpecVersions).values({
      id: crypto.randomUUID(),
      topicId,
      version: 1,
      specJson: JSON.stringify(spec),
      changeReason,
      createdAt: nowIso,
    }));

    writes.push(this.db.insert(topicStates).values({
      topicId,
      knownSummary: seedState?.knownSummary ?? "",
      seenUrlsJson: JSON.stringify(dedupeTail(seedState?.seenUrls ?? [], MAX_SEEN_URLS)),
      seenFingerprintsJson: JSON.stringify(
        dedupeTail(seedState?.seenFingerprints ?? [], MAX_SEEN_FINGERPRINTS),
      ),
      pageEtagsJson: JSON.stringify(seedState?.pageEtags ?? {}),
      consecutiveEmptyRuns: 0,
      lastCheckedAt: null,
      updatedAt: nowIso,
    }));

    return topicId;
  }

  private queueSpecChange(
    writes: BatchItem<"sqlite">[],
    userId: string,
    existing: TopicPortfolioItem,
    newSpec: TopicSpec,
    changeReason: string,
  ): void {
    const topicId = existing.id;
    const nextVersion = existing.currentSpecVersion + 1;
    const nowIso = new Date().toISOString();

    writes.push(this.db.insert(topicSpecVersions).values({
      id: crypto.randomUUID(),
      topicId,
      version: nextVersion,
      specJson: JSON.stringify(newSpec),
      changeReason,
      createdAt: nowIso,
    }));

    writes.push(this.db
      .update(topics)
      .set({
        title: newSpec.title,
        summary: summarizeSpec(newSpec),
        currentSpecVersion: nextVersion,
        cadenceMinutes: newSpec.cadenceMinutes,
        nextRunAt: sql`case when ${topics.status} = 'active' then ${computeNextRunAt(newSpec.cadenceMinutes)} end`,
        updatedAt: nowIso,
      })
      .where(and(eq(topics.id, topicId), eq(topics.userId, userId))));
  }
}
