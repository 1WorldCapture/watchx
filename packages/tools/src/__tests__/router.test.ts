import { describe, expect, it, vi } from "vitest";
import { MemoryToolCache } from "../cache.js";
import { createDefaultProviderRegistry, createToolRouterFromEnv } from "../registry.js";
import { ToolRouter } from "../router.js";
import type { FetchProvider, SearchProvider, ToolUsageRecord } from "../types.js";

describe("ToolRouter & ToolProviderRegistry", () => {
  it("caches identical search queries across crash replays and emits zero credits on cache hit", async () => {
    const searchFn = vi.fn(async () => ({
      provider: "tinyfish",
      query: "ai agents",
      results: [{ position: 1, title: "Pi Durable", url: "https://pi.dev/durable", snippet: "..." }],
      usageUnits: 1,
      durationMs: 120,
    }));

    const searchProvider: SearchProvider = { name: "tinyfish", search: searchFn };
    const fetchProvider: FetchProvider = {
      name: "tinyfish",
      fetch: vi.fn(async () => ({
        provider: "tinyfish",
        results: [],
        errors: [],
        usageUnits: 0,
        durationMs: 10,
      })),
    };

    const usageEvents: ToolUsageRecord[] = [];
    const router = new ToolRouter({
      searchProvider,
      fetchProvider,
      cache: new MemoryToolCache(),
      onUsage: (record) => {
        usageEvents.push(record);
      },
    });

    // Call 1: cache miss
    const r1 = await router.search({ query: "ai agents", recencyMinutes: 60 });
    // Call 2: equivalent object with reversed property order -> cache hit
    const r2 = await router.search({ recencyMinutes: 60, query: "ai agents" });

    expect(searchFn).toHaveBeenCalledTimes(1);
    expect(r1.cached).toBe(false);
    expect(r2.cached).toBe(true);
    expect(usageEvents).toHaveLength(2);
    expect(usageEvents[0]).toMatchObject({
      capability: "search",
      provider: "tinyfish",
      units: 1,
      cached: false,
      estimatedCredits: 0.2,
    });
    expect(usageEvents[1]).toMatchObject({
      capability: "search",
      provider: "tinyfish",
      units: 0,
      cached: true,
      estimatedCredits: 0,
    });
  });

  it("bypasses router cache when ttlSeconds === 0", async () => {
    const fetchFn = vi.fn(async () => ({
      provider: "tinyfish",
      results: [
        {
          url: "https://example.com",
          finalUrl: "https://example.com",
          text: "live",
          format: "markdown" as const,
        },
      ],
      errors: [],
      usageUnits: 1,
      durationMs: 80,
    }));

    const router = new ToolRouter({
      searchProvider: {
        name: "tinyfish",
        search: vi.fn(),
      },
      fetchProvider: { name: "tinyfish", fetch: fetchFn },
    });

    await router.fetch({ urls: ["https://example.com"], ttlSeconds: 0 });
    await router.fetch({ urls: ["https://example.com"], ttlSeconds: 0 });

    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("allows plugging in custom providers (e.g. Exa) via ToolProviderRegistry and env", async () => {
    const registry = createDefaultProviderRegistry();
    registry.registerSearch("exa", (env) => ({
      name: "exa",
      async search(req) {
        return {
          provider: "exa",
          query: `${req.query}:${env.EXA_API_KEY}`,
          results: [],
          usageUnits: 1,
          durationMs: 5,
        };
      },
    }));

    const router = createToolRouterFromEnv(
      {
        SEARCH_PROVIDER: "exa",
        FETCH_PROVIDER: "tinyfish",
        EXA_API_KEY: "exa-secret",
        TINYFISH_API_KEY: "tf-secret",
      },
      { registry },
    );

    expect(router.activeProviders).toEqual({
      search: "exa",
      fetch: "tinyfish",
      twitter: "fxtwitter",
    });
    const res = await router.search({ query: "semiconductors" });
    expect(res.provider).toBe("exa");
    expect(res.query).toBe("semiconductors:exa-secret");
  });
});
