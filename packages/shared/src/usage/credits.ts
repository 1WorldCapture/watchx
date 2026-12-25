import { z } from "zod";

export const UsageCategorySchema = z.enum(["llm", "tool", "runtime"]);
export type UsageCategory = z.infer<typeof UsageCategorySchema>;

export interface UsageSummary {
  totalCredits: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalToolUnits: number;
  totalDurationMs: number;
  eventCount: number;
}

export const UsageEventInputSchema = z.object({
  userId: z.string(),
  topicId: z.string().nullable().default(null),
  runId: z.string().nullable().default(null),
  category: UsageCategorySchema,
  provider: z.string(),
  modelOrTool: z.string(),
  inputTokens: z.number().int().min(0).default(0),
  cachedTokens: z.number().int().min(0).default(0),
  outputTokens: z.number().int().min(0).default(0),
  toolUnits: z.number().min(0).default(0),
  durationMs: z.number().int().min(0).default(0),
});
export type UsageEventInput = z.infer<typeof UsageEventInputSchema>;

/**
 * Configurable credit conversion table.
 * Phase 1 uses this for non-blocking cost observability; Phase 3 billing enforces balances.
 */
export interface RateCard {
  /** Credits per 1,000 uncached input tokens */
  llmInputPer1k: number;
  /** Credits per 1,000 cached input tokens */
  llmCachedInputPer1k: number;
  /** Credits per 1,000 output tokens */
  llmOutputPer1k: number;
  /** Credits per active runtime second of agent execution */
  runtimePerSecond: number;
  /** Credits per unit for named tools/capabilities, falling back to defaultToolUnit */
  toolUnitRates: Record<string, number>;
  defaultToolUnit: number;
}

export const DEFAULT_RATE_CARD: RateCard = {
  llmInputPer1k: 0.5,
  llmCachedInputPer1k: 0.1,
  llmOutputPer1k: 2.0,
  runtimePerSecond: 0.02,
  toolUnitRates: {
    "search:tinyfish": 0.2,
    "fetch:tinyfish": 0.1,
    "twitter:fxtwitter": 0.05,
    "search:exa": 0.5,
    "search:tavily": 0.5,
  },
  defaultToolUnit: 0.25,
};

/**
 * Pure deterministic converter from raw usage metrics (LLM tokens, tool units, runtime ms)
 * into platform Credits rounded to 6 decimal places.
 */
export function calculateCredits(
  usage: Pick<
    UsageEventInput,
    | "category"
    | "provider"
    | "modelOrTool"
    | "inputTokens"
    | "cachedTokens"
    | "outputTokens"
    | "toolUnits"
    | "durationMs"
  >,
  rateCard: RateCard = DEFAULT_RATE_CARD,
): number {
  let credits = 0;

  if (usage.category === "llm") {
    const uncachedInput = Math.max(0, usage.inputTokens - usage.cachedTokens);
    credits += (uncachedInput / 1000) * rateCard.llmInputPer1k;
    credits += (usage.cachedTokens / 1000) * rateCard.llmCachedInputPer1k;
    credits += (usage.outputTokens / 1000) * rateCard.llmOutputPer1k;
  } else if (usage.category === "tool") {
    const key = `${usage.modelOrTool}:${usage.provider}`;
    const unitRate = rateCard.toolUnitRates[key] ?? rateCard.defaultToolUnit;
    credits += usage.toolUnits * unitRate;
  } else if (usage.category === "runtime") {
    credits += (usage.durationMs / 1000) * rateCard.runtimePerSecond;
  }

  return Math.round(credits * 1_000_000) / 1_000_000;
}
