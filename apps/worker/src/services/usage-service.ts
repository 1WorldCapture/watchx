import type { ExtractedLlmUsage } from "@watchx/agent-runtime";
import { calculateCredits, type AgentType, type UsageSummary } from "@watchx/shared";
import { and, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { agentRuns, usageEvents } from "../db/schema.js";

interface Run {
  id: string;
  userId: string;
  topicId: string | null;
  agentType: AgentType;
  startedAt: string;
}

export class D1UsageService {
  private readonly db: ReturnType<typeof drizzle>;

  constructor(d1: D1Database) {
    this.db = drizzle(d1);
  }

  async startRun(userId: string, topicId: string | null): Promise<Run> {
    const run: Run = {
      id: crypto.randomUUID(), userId, topicId,
      agentType: topicId === null ? "master" : "topic",
      startedAt: new Date().toISOString(),
    };
    await this.db.insert(agentRuns).values({ ...run, status: "running" });
    return run;
  }

  async finishRun(
    run: Run,
    result: { status: "done" | "unanswered" | "failed"; reason?: string },
    llm: ExtractedLlmUsage | null,
    hasNewUpdate = false,
  ): Promise<void> {
    const finishedAt = new Date();
    const durationMs = Math.max(0, finishedAt.getTime() - Date.parse(run.startedAt));
    const [finished] = await this.db.update(agentRuns).set({
      status: result.status === "done" ? "succeeded" : "failed",
      finishedAt: finishedAt.toISOString(), durationMs, hasNewUpdate,
      errorMessage: result.status === "done" ? null : (result.reason ?? "unanswered"),
    }).where(and(eq(agentRuns.id, run.id), eq(agentRuns.status, "running")))
      .returning({ id: agentRuns.id });
    // Thrown errors have no settled agent response to meter.
    if (!finished || result.status === "failed") return;

    const context = {
      userId: run.userId, topicId: run.topicId, runId: run.id, createdAt: finishedAt.toISOString(),
    };
    const runtime = {
      category: "runtime" as const,
      provider: "cloudflare-do",
      modelOrTool: `${run.agentType}-agent`,
      inputTokens: 0,
      cachedTokens: 0,
      outputTokens: 0,
      toolUnits: 0,
      durationMs,
    };
    const events: (typeof usageEvents.$inferInsert)[] = [
      { ...context, ...runtime, id: crypto.randomUUID(), estimatedCredits: calculateCredits(runtime) },
    ];
    if (llm) {
      events.push({
        ...context, id: crypto.randomUUID(), category: "llm", provider: llm.provider,
        modelOrTool: llm.model, inputTokens: llm.inputTokens, cachedTokens: llm.cachedTokens,
        outputTokens: llm.outputTokens, estimatedCredits: llm.estimatedCredits,
      });
    }
    // As with tool usage, a metering failure must not turn a completed run into a failed one.
    await this.db.insert(usageEvents).values(events).catch((err) => {
      console.warn("[watchx] failed to record run usage", run.id, err);
    });
  }

  async failRun(run: Run, error: unknown): Promise<void> {
    const reason = error instanceof Error ? error.message : String(error);
    await this.finishRun(run, { status: "failed", reason }, null);
  }

  async getSummary(userId: string): Promise<UsageSummary> {
    const [totals] = await this.db.select({
      totalCredits: sql<number>`coalesce(sum(${usageEvents.estimatedCredits}), 0)`,
      totalInputTokens: sql<number>`coalesce(sum(${usageEvents.inputTokens}), 0)`,
      totalOutputTokens: sql<number>`coalesce(sum(${usageEvents.outputTokens}), 0)`,
      totalToolUnits: sql<number>`coalesce(sum(${usageEvents.toolUnits}), 0)`,
      // Tool latency and legacy LLM durations overlap the enclosing agent run.
      totalDurationMs: sql<number>`coalesce(sum(${usageEvents.durationMs}) filter (where ${usageEvents.category} = 'runtime'), 0)`,
      eventCount: sql<number>`count(*)`,
    }).from(usageEvents).where(eq(usageEvents.userId, userId));
    return totals!;
  }
}
