import { createToolRouterFromEnv, type ToolRouter, type ToolUsageRecord } from "@watchx/tools";
import { drizzle } from "drizzle-orm/d1";
import { usageEvents } from "../db/schema.js";
import type { Env } from "../env.js";

export interface ToolMeteringContext {
  userId: string;
  topicId?: string | null;
  runId?: string | null;
}

/**
 * Creates a tenant-scoped ToolRouter backed by the configured Search/Fetch providers
 * (TinyFish in Phase 1) with automatic persistence of every invocation into D1 `usage_events`.
 */
export function createMeteredToolRouter(
  env: Env,
  context: ToolMeteringContext,
): ToolRouter {
  const db = drizzle(env.DB);

  const onUsage = async (record: ToolUsageRecord) => {
    await db.insert(usageEvents).values({
      id: crypto.randomUUID(),
      userId: context.userId,
      topicId: context.topicId ?? null,
      runId: context.runId ?? null,
      category: "tool",
      provider: record.provider,
      modelOrTool: record.capability,
      inputTokens: 0,
      cachedTokens: 0,
      outputTokens: 0,
      toolUnits: record.units,
      durationMs: record.durationMs,
      estimatedCredits: record.estimatedCredits,
      createdAt: record.timestamp,
    });
  };

  return createToolRouterFromEnv(
    {
      SEARCH_PROVIDER: env.SEARCH_PROVIDER,
      FETCH_PROVIDER: env.FETCH_PROVIDER,
      TWITTER_PROVIDER: env.TWITTER_PROVIDER,
      TINYFISH_API_KEY: env.TINYFISH_API_KEY,
      FXTWITTER_BASE_URL: env.FXTWITTER_BASE_URL,
    },
    { onUsage },
  );
}
