import {
  createToolRouterFromEnv,
  type ToolRouter,
  type ToolsProviderEnv,
  type ToolUsageRecord,
} from "@watchx/tools";
import { drizzle } from "drizzle-orm/d1";
import { usageEvents } from "../db/schema.js";
import type { Env } from "../env.js";

export interface ToolMeteringContext {
  userId: string;
  topicId?: string | null;
  runId?: string | null;
}

/**
 * Creates a tenant-scoped ToolRouter backed by the configured Search/Fetch/Twitter providers
 * with automatic persistence of every invocation into D1 `usage_events`.
 */
export function createMeteredToolRouter(
  env: Env,
  context: ToolMeteringContext,
  toolEnv?: ToolsProviderEnv,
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

  const resolved = toolEnv ?? env;

  return createToolRouterFromEnv(
    {
      SEARCH_PROVIDER: resolved.SEARCH_PROVIDER,
      FETCH_PROVIDER: resolved.FETCH_PROVIDER,
      TWITTER_PROVIDER: resolved.TWITTER_PROVIDER,
      TINYFISH_API_KEY: resolved.TINYFISH_API_KEY,
      TINYFISH_SEARCH_BASE_URL: resolved.TINYFISH_SEARCH_BASE_URL,
      TINYFISH_FETCH_BASE_URL: resolved.TINYFISH_FETCH_BASE_URL,
      FXTWITTER_BASE_URL: resolved.FXTWITTER_BASE_URL,
      FXTWITTER_USER_AGENT: resolved.FXTWITTER_USER_AGENT,
    },
    { onUsage },
  );
}
