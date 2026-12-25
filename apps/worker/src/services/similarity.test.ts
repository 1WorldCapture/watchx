import { describe, expect, it } from "vitest";
import { scoreTopicSimilarity } from "./similarity.js";

describe("scoreTopicSimilarity", () => {
  it("detects overlap for English and entity-based queries", () => {
    const high = scoreTopicSimilarity("NVIDIA H200 export control updates", {
      title: "US AI Chip Export Controls",
      summary: "Track Commerce Department rules affecting GPU shipments to China.",
      entities: ["NVIDIA", "AMD"],
      keywords: ["export control", "H200"],
    });

    const low = scoreTopicSimilarity("Premier League transfer news", {
      title: "US AI Chip Export Controls",
      summary: "Track Commerce Department rules affecting GPU shipments to China.",
      entities: ["NVIDIA"],
    });

    expect(high.score).toBeGreaterThan(0.4);
    expect(low.score).toBe(0);
  });

  it("detects overlap for Chinese CJK queries via character bigrams", () => {
    const match = scoreTopicSimilarity("我想关注美国芯片出口管制的最新进展", {
      title: "美国 AI 芯片出口管制追踪",
      summary: "持续关注半导体出口限制政策变化与头部厂商动态。",
      entities: ["NVIDIA", "商务部"],
      keywords: ["芯片出口管制", "半导体"],
    });

    expect(match.score).toBeGreaterThan(0.25);
    expect(match.matchedTerms.length).toBeGreaterThanOrEqual(2);
  });
});
