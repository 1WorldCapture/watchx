import { DurableObject } from "cloudflare:workers";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createRegistry, Harness, ROOT_CONVERSATION_ID } from "@earendil-works/pi-durable";
import {
  type ActiveTopicRunContext,
  buildTopicCheckPrompt,
  type ChatTranscriptMessage,
  createMasterExtension,
  createOpenAICompatibleModels,
  createSchedulerExtension,
  createTopicExtension,
  extractLlmUsageFromEntries,
  isPiModelConfigured,
  projectChatTranscript,
  ScheduleWakeSignal,
  type TopicProposalRecord,
  USER_TOPIC_SCHEDULER_TASK_NAME,
} from "@watchx/agent-runtime";
import { PiHarness } from "agents/harness/pi";
import { Lifecycle } from "agents/lifecycle";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { agentRuns } from "../db/schema.js";
import type { Env } from "../env.js";
import { D1TopicService } from "../services/topic-service.js";
import { D1UsageService } from "../services/usage-service.js";
import { createMeteredToolRouter } from "../tools/create-tools.js";

export interface MasterChatResult {
  reply: string;
  status: "done" | "unanswered";
  reason?: string;
  messages: ChatTranscriptMessage[];
  pendingProposals: TopicProposalRecord[];
}

export interface TopicRunSummaryResult {
  runId: string;
  hasNewUpdate: boolean;
  summary: string;
}

/**
 * Per-user Durable Object hosting WatchX's dual-layer PiHarness runtime.
 *
 * - 1 User = 1 Durable Object (`env.USER_WORKSPACE.getByName(userId)`).
 * - Root Session ("1"): Master Coordinator Agent (continuous chat + silent reconnaissance + proposals).
 * - Per-Topic Sessions: Dedicated Topic Agents running structured delta monitoring.
 * - Single Durable Scheduler Task (`watchx.user_topic_scheduler`): Sleeps via DO Alarms at $0 idle cost.
 */
export class UserWorkspace extends DurableObject<Env> {
  private readonly topicService = new D1TopicService(this.env.DB);
  private readonly usageService = new D1UsageService(this.env.DB);
  private cachedUserId: string | null = null;
  private activeTopicRun: ActiveTopicRunContext | null = null;
  private lastCompletedTopicCheck: { hasNewUpdate: boolean; updateId?: string; summary: string } | null =
    null;

  private readonly modelsBundle = createOpenAICompatibleModels({
    baseUrl: this.env.LLM_BASE_URL,
    apiKey: this.env.LLM_API_KEY,
    model: this.env.LLM_MODEL,
    fastModel: this.env.LLM_FAST_MODEL,
  });

  private readonly masterExtension = createMasterExtension({
    getUserId: () => this.requireUserId(),
    repo: this.topicService,
    execution: {
      triggerTopicRunNow: (userId, topicId) => this.runTopicNow(userId, topicId),
      syncSchedule: (userId) => this.syncSchedule(userId),
    },
    getToolRouter: () =>
      createMeteredToolRouter(this.env, {
        userId: this.requireUserId(),
        topicId: null,
        runId: null,
      }),
  });

  private readonly topicExtension = createTopicExtension({
    getRunContext: () => {
      if (!this.activeTopicRun) {
        throw new Error("No active Topic Agent run context");
      }
      return this.activeTopicRun;
    },
    repo: this.topicService,
    getToolRouter: () =>
      createMeteredToolRouter(this.env, {
        userId: this.activeTopicRun?.userId ?? this.requireUserId(),
        topicId: this.activeTopicRun?.topicId ?? null,
        runId: this.activeTopicRun?.runId ?? null,
      }),
    onCheckCompleted: (result) => {
      this.lastCompletedTopicCheck = result;
    },
  });

  private readonly schedulerBundle = createSchedulerExtension({
    repo: this.topicService,
    executeTopicCheck: async (userId, topicId) => {
      await this.runTopicNow(userId, topicId);
    },
  });

  registry = this.buildRegistry();

  harness = new PiHarness({
    harness: ({ storage, context, instrument }) => {
      return Harness.open(
        storage,
        instrument({
          models: this.modelsBundle.models,
          registry: this.registry,
          settings: {
            afterFailedRun: "withdraw",
            retry: { enabled: true, maxRetries: 2, baseDelayMs: 500 },
          },
        }),
        context,
      );
    },
    defaults: isPiModelConfigured(this.modelsBundle)
      ? {
          model: this.modelsBundle.defaultModel,
          maxTurns: 10,
        }
      : {
          maxTurns: 10,
        },
    agentName: "watchx-workspace",
  });

  lifecycle = Lifecycle.install(this).use(this.harness);

  private buildRegistry() {
    const registry = createRegistry();
    registry.install(this.masterExtension);
    registry.install(this.topicExtension);
    registry.install(this.schedulerBundle.extension);
    return registry;
  }

  private ensureOwnerUserId(userId: string): void {
    if (this.cachedUserId === userId) return;
    this.cachedUserId = userId;
    this.ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS _watchx_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
    );
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO _watchx_meta (key, value) VALUES ('user_id', ?)",
      userId,
    );
  }

  private requireUserId(): string {
    if (this.cachedUserId) return this.cachedUserId;
    this.ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS _watchx_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
    );
    const rows = this.ctx.storage.sql
      .exec<{ value: string }>("SELECT value FROM _watchx_meta WHERE key = 'user_id' LIMIT 1")
      .toArray();
    const persisted = rows[0]?.value;
    if (!persisted) {
      throw new Error("UserWorkspace owner userId has not been initialized");
    }
    this.cachedUserId = persisted;
    return persisted;
  }

  private async ensureMasterRootSession(): Promise<void> {
    const { session, created } = await this.harness.root({
      agent: {
        extensions: [this.masterExtension],
        maxTurns: 10,
        ...(this.modelsBundle.defaultModelRef ? { model: this.modelsBundle.defaultModelRef } : {}),
      },
    });
    if (!created && isPiModelConfigured(this.modelsBundle)) {
      await session.setModel(this.modelsBundle.defaultModel);
    }
  }

  async getStatus(userId?: string): Promise<{
    ok: true;
    sessionCount: number;
    llmConfigured: boolean;
  }> {
    if (userId) this.ensureOwnerUserId(userId);
    const sessions = await this.harness.sessions.list();
    return {
      ok: true,
      sessionCount: sessions.length,
      llmConfigured: this.modelsBundle.configured,
    };
  }

  async getMasterHistory(userId: string): Promise<{
    messages: ChatTranscriptMessage[];
    pendingProposals: TopicProposalRecord[];
    llmConfigured: boolean;
  }> {
    this.ensureOwnerUserId(userId);
    await this.ensureMasterRootSession();
    const entries = await this.harness.session().messages();
    const pendingProposals = await this.topicService.listPendingProposals(userId);
    return {
      messages: projectChatTranscript(entries),
      pendingProposals,
      llmConfigured: this.modelsBundle.configured,
    };
  }

  /**
   * Sends a user message to the Master Coordinator Agent and awaits the completed turn.
   * Persists both LLM token usage and DO runtime duration into D1 `usage_events`.
   */
  async chatMaster(
    userId: string,
    message: string,
    requestId?: string,
  ): Promise<MasterChatResult> {
    this.ensureOwnerUserId(userId);
    if (!isPiModelConfigured(this.modelsBundle)) {
      throw new Error(
        "Platform LLM is not configured yet (set LLM_BASE_URL, LLM_API_KEY, and LLM_MODEL).",
      );
    }

    await this.ensureMasterRootSession();
    const rootSession = this.harness.session();
    const beforeEntries = await rootSession.messages();
    const lastBeforeId = beforeEntries[beforeEntries.length - 1]?.id;

    const db = drizzle(this.env.DB);
    const runId = crypto.randomUUID();
    const startedAtMs = Date.now();

    await db.insert(agentRuns).values({
      id: runId,
      userId,
      topicId: null,
      agentType: "master",
      status: "running",
      startedAt: new Date(startedAtMs).toISOString(),
      finishedAt: null,
      durationMs: 0,
      hasNewUpdate: false,
      errorMessage: null,
    });

    try {
      const response = await rootSession.prompt(message, {
        operationId: requestId,
      });

      const durationMs = Math.max(0, Date.now() - startedAtMs);
      const llmUsage = extractLlmUsageFromEntries(response.messages, lastBeforeId);

      await db
        .update(agentRuns)
        .set({
          status: response.status === "done" ? "succeeded" : "failed",
          finishedAt: new Date().toISOString(),
          durationMs,
          errorMessage: response.status === "done" ? null : (response.reason ?? "unanswered"),
        })
        .where(eq(agentRuns.id, runId));

      await this.usageService.recordRuntimeUsage({
        userId,
        topicId: null,
        runId,
        agentType: "master",
        durationMs,
      });

      if (llmUsage) {
        await this.usageService.recordLlmUsage({
          userId,
          topicId: null,
          runId,
          provider: llmUsage.provider,
          model: llmUsage.model,
          inputTokens: llmUsage.inputTokens,
          cachedTokens: llmUsage.cachedTokens,
          outputTokens: llmUsage.outputTokens,
          durationMs,
        });
      }

      const pendingProposals = await this.topicService.listPendingProposals(userId);

      return {
        reply: response.text ?? "",
        status: response.status,
        reason: response.reason,
        messages: projectChatTranscript(response.messages),
        pendingProposals,
      };
    } catch (err) {
      const durationMs = Math.max(0, Date.now() - startedAtMs);
      const errMsg = err instanceof Error ? err.message : String(err);
      await db
        .update(agentRuns)
        .set({
          status: "failed",
          finishedAt: new Date().toISOString(),
          durationMs,
          errorMessage: errMsg,
        })
        .where(eq(agentRuns.id, runId));
      throw err;
    }
  }

  /**
   * Executes one autonomous delta-monitoring check for a specific Topic Agent.
   */
  async runTopicNow(userId: string, topicId: string): Promise<TopicRunSummaryResult> {
    this.ensureOwnerUserId(userId);
    if (!isPiModelConfigured(this.modelsBundle)) {
      throw new Error(
        "Platform LLM is not configured yet (set LLM_BASE_URL, LLM_API_KEY, and LLM_MODEL).",
      );
    }

    const detail = await this.topicService.getTopicDetail(userId, topicId);
    if (!detail) {
      throw new Error(`Topic ${topicId} not found`);
    }

    let piSessionId = await this.topicService.getTopicPiSessionId(userId, topicId);
    let topicSession;
    if (piSessionId) {
      const existing = (await this.harness.sessions.list()).find((s) => s.id === piSessionId);
      if (existing) {
        topicSession = this.harness.session(piSessionId);
        await topicSession.setModel(this.modelsBundle.defaultModel);
      }
    }

    if (!topicSession) {
      topicSession = await this.harness.sessions.create({
        agent: {
          model: this.modelsBundle.defaultModelRef,
          extensions: [this.topicExtension],
          maxTurns: 8,
        },
      });
      piSessionId = topicSession.id;
      await this.topicService.setTopicPiSessionId(userId, topicId, piSessionId);
    }

    const beforeEntries = await topicSession.messages();
    const lastBeforeId = beforeEntries[beforeEntries.length - 1]?.id;

    const db = drizzle(this.env.DB);
    const runId = crypto.randomUUID();
    const startedAtMs = Date.now();

    await db.insert(agentRuns).values({
      id: runId,
      userId,
      topicId,
      agentType: "topic",
      status: "running",
      startedAt: new Date(startedAtMs).toISOString(),
      finishedAt: null,
      durationMs: 0,
      hasNewUpdate: false,
      errorMessage: null,
    });

    this.activeTopicRun = { userId, topicId, runId };
    this.lastCompletedTopicCheck = null;

    try {
      const promptText = buildTopicCheckPrompt(detail, runId);
      const response = await topicSession.prompt(promptText, {
        operationId: `topic-run:${runId}`,
        entry: {
          kind: "app.topic_check",
          data: { topicId, runId },
        },
      });

      const durationMs = Math.max(0, Date.now() - startedAtMs);
      const completed = this.lastCompletedTopicCheck as {
        hasNewUpdate: boolean;
        updateId?: string;
        summary: string;
      } | null;

      // Ensure schedule advances even if model terminated without calling complete_topic_check
      if (!completed) {
        await this.topicService.touchTopicScheduleAfterFallback(userId, topicId);
      }

      const hasNewUpdate = Boolean(completed?.hasNewUpdate);
      const summary =
        completed?.summary ??
        (response.status === "done"
          ? "Check finished without structured update."
          : `Check ended unanswered: ${response.reason ?? "unknown"}`);

      await db
        .update(agentRuns)
        .set({
          status: response.status === "done" ? "succeeded" : "failed",
          finishedAt: new Date().toISOString(),
          durationMs,
          hasNewUpdate,
          errorMessage: response.status === "done" ? null : (response.reason ?? "unanswered"),
        })
        .where(eq(agentRuns.id, runId));

      await this.usageService.recordRuntimeUsage({
        userId,
        topicId,
        runId,
        agentType: "topic",
        durationMs,
      });

      const llmUsage = extractLlmUsageFromEntries(response.messages, lastBeforeId);
      if (llmUsage) {
        await this.usageService.recordLlmUsage({
          userId,
          topicId,
          runId,
          provider: llmUsage.provider,
          model: llmUsage.model,
          inputTokens: llmUsage.inputTokens,
          cachedTokens: llmUsage.cachedTokens,
          outputTokens: llmUsage.outputTokens,
          durationMs,
        });
      }

      return { runId, hasNewUpdate, summary };
    } catch (err) {
      const durationMs = Math.max(0, Date.now() - startedAtMs);
      const errMsg = err instanceof Error ? err.message : String(err);
      await this.topicService.touchTopicScheduleAfterFallback(userId, topicId);
      await db
        .update(agentRuns)
        .set({
          status: "failed",
          finishedAt: new Date().toISOString(),
          durationMs,
          errorMessage: errMsg,
        })
        .where(eq(agentRuns.id, runId));
      throw err;
    } finally {
      this.activeTopicRun = null;
    }
  }

  /**
   * Ensures the durable per-user scheduler task exists and wakes it to recalculate the DO Alarm.
   */
  async syncSchedule(userId: string): Promise<void> {
    this.ensureOwnerUserId(userId);
    await this.ensureMasterRootSession();

    const pi = await this.harness.pi();
    const inspection = await pi.inspect(BACKGROUND_CONTEXT);
    const existing = inspection.tasks.find(
      (t) => t.record.kind === USER_TOPIC_SCHEDULER_TASK_NAME,
    );

    if (!existing) {
      const rootConv = await pi.conversation(ROOT_CONVERSATION_ID, BACKGROUND_CONTEXT);
      if (!rootConv) return;
      await rootConv.commit(
        async (tx) => {
          await tx.createTask(
            this.schedulerBundle.UserTopicSchedulerTask,
            { userId },
            { ownership: { kind: "conversation" } },
          );
        },
        BACKGROUND_CONTEXT,
      );
      pi.resume();
      return;
    }

    if (existing.record.state.status === "sleeping") {
      const checkpoint = existing.record.state.checkpoint as { seq?: number } | undefined;
      const seq = checkpoint?.seq ?? 0;
      await this.harness.signal(
        existing.record.id,
        ScheduleWakeSignal,
        `reschedule:${seq}`,
        { reason: "schedule_updated" },
      );
    }
  }
}
