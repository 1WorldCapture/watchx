import { calculateCredits } from "@watchx/shared";
import { drizzle } from "drizzle-orm/d1";
import { usageEvents } from "../db/schema.js";

export interface RecordLlmUsageParams {
  userId: string;
  topicId?: string | null;
  runId?: string | null;
  provider: string;
  model: string;
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  durationMs?: number;
}

export interface RecordRuntimeUsageParams {
  userId: string;
  topicId?: string | null;
  runId?: string | null;
  agentType: "master" | "topic";
  durationMs: number;
}

export class D1UsageService {
  private readonly db: ReturnType<typeof drizzle>;

  constructor(d1: D1Database) {
    this.db = drizzle(d1);
  }

  async recordLlmUsage(params: RecordLlmUsageParams): Promise<void> {
    const estimatedCredits = calculateCredits({
      category: "llm",
      provider: params.provider,
      modelOrTool: params.model,
      inputTokens: params.inputTokens,
      cachedTokens: params.cachedTokens,
      outputTokens: params.outputTokens,
      toolUnits: 0,
      durationMs: params.durationMs ?? 0,
    });

    await this.db.insert(usageEvents).values({
      id: crypto.randomUUID(),
      userId: params.userId,
      topicId: params.topicId ?? null,
      runId: params.runId ?? null,
      category: "llm",
      provider: params.provider,
      modelOrTool: params.model,
      inputTokens: params.inputTokens,
      cachedTokens: params.cachedTokens,
      outputTokens: params.outputTokens,
      toolUnits: 0,
      durationMs: params.durationMs ?? 0,
      estimatedCredits,
      createdAt: new Date().toISOString(),
    });
  }

  async recordRuntimeUsage(params: RecordRuntimeUsageParams): Promise<void> {
    const durationMs = Math.max(0, Math.round(params.durationMs));
    const estimatedCredits = calculateCredits({
      category: "runtime",
      provider: "cloudflare-do",
      modelOrTool: `${params.agentType}-agent`,
      inputTokens: 0,
      cachedTokens: 0,
      outputTokens: 0,
      toolUnits: 0,
      durationMs,
    });

    await this.db.insert(usageEvents).values({
      id: crypto.randomUUID(),
      userId: params.userId,
      topicId: params.topicId ?? null,
      runId: params.runId ?? null,
      category: "runtime",
      provider: "cloudflare-do",
      modelOrTool: `${params.agentType}-agent`,
      inputTokens: 0,
      cachedTokens: 0,
      outputTokens: 0,
      toolUnits: 0,
      durationMs,
      estimatedCredits,
      createdAt: new Date().toISOString(),
    });
  }
}
