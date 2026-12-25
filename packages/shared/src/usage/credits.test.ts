import { describe, expect, it } from "vitest";
import { TopicSpecSchema } from "../schemas/topic.js";
import { calculateCredits } from "./credits.js";

describe("calculateCredits", () => {
  it("calculates LLM token credits accounting for cached input tokens", () => {
    const credits = calculateCredits({
      category: "llm",
      provider: "openai-compatible",
      modelOrTool: "default-model",
      inputTokens: 2000,
      cachedTokens: 1000,
      outputTokens: 500,
      toolUnits: 0,
      durationMs: 0,
    });
    // 1000 uncached * 0.5/1k (0.5) + 1000 cached * 0.1/1k (0.1) + 500 output * 2.0/1k (1.0) = 1.6
    expect(credits).toBe(1.6);
  });

  it("calculates tool credits using provider-specific rate card", () => {
    const credits = calculateCredits({
      category: "tool",
      provider: "tinyfish",
      modelOrTool: "fetch",
      inputTokens: 0,
      cachedTokens: 0,
      outputTokens: 0,
      toolUnits: 5,
      durationMs: 0,
    });
    expect(credits).toBe(0.5);

    const twitterCredits = calculateCredits({
      category: "tool",
      provider: "fxtwitter",
      modelOrTool: "twitter",
      inputTokens: 0,
      cachedTokens: 0,
      outputTokens: 0,
      toolUnits: 2,
      durationMs: 0,
    });
    expect(twitterCredits).toBe(0.1);
  });

  it("calculates runtime credits from durationMs", () => {
    const credits = calculateCredits({
      category: "runtime",
      provider: "cloudflare-do",
      modelOrTool: "topic-agent",
      inputTokens: 0,
      cachedTokens: 0,
      outputTokens: 0,
      toolUnits: 0,
      durationMs: 15_000,
    });
    expect(credits).toBe(0.3);
  });
});

describe("TopicSpecSchema", () => {
  it("applies sensible defaults for cadence and enabledCapabilities", () => {
    const parsed = TopicSpecSchema.parse({
      title: "AI Chip Export Controls",
      goal: "Track US export control updates affecting GPU shipments.",
      updateCriteria: "Policy announcements, license changes, or official filings.",
    });
    expect(parsed.cadenceMinutes).toBe(60);
    expect(parsed.enabledCapabilities).toEqual(["search", "fetch"]);
    expect(parsed.entities).toEqual([]);
  });
});
