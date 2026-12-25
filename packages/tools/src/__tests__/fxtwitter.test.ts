import { describe, expect, it, vi } from "vitest";
import { MemoryToolCache } from "../cache.js";
import { ToolProviderError } from "../errors.js";
import {
  extractTweetId,
  FxTwitterProvider,
  inferTwitterMode,
  normalizeTwitterHandle,
  parseFromOperator,
} from "../providers/fxtwitter/fxtwitter.js";
import { ToolRouter } from "../router.js";
import type { FetchProvider, SearchProvider, ToolUsageRecord } from "../types.js";

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json", ...init.headers },
    ...init,
  });
}

describe("FxTwitter helpers", () => {
  it("normalizes handles from raw names, @mentions, and x.com URLs", () => {
    expect(normalizeTwitterHandle("OpenAI")).toBe("OpenAI");
    expect(normalizeTwitterHandle("@OpenAI")).toBe("OpenAI");
    expect(normalizeTwitterHandle("https://x.com/OpenAI/status/12345")).toBe("OpenAI");
    expect(normalizeTwitterHandle("https://twitter.com/jack/")).toBe("jack");
    expect(normalizeTwitterHandle("https://x.com/search?q=ai")).toBeNull();
    expect(normalizeTwitterHandle("   ")).toBeNull();
  });

  it("extracts tweet snowflake IDs from raw IDs and status URLs", () => {
    expect(extractTweetId("2135793003688288338")).toBe("2135793003688288338");
    expect(extractTweetId("https://x.com/OpenAI/status/2135793003688288338?s=20")).toBe(
      "2135793003688288338",
    );
    expect(extractTweetId("https://fxtwitter.com/jack/status/20")).toBe("20");
    expect(extractTweetId("https://x.com/OpenAI")).toBeNull();
  });

  it("parses from:handle operators and infers request modes", () => {
    expect(parseFromOperator("from:OpenAI GPT-5")).toEqual({
      handle: "OpenAI",
      remainingQuery: "GPT-5",
    });
    expect(parseFromOperator("ai safety from:@AnthropicAI")).toEqual({
      handle: "AnthropicAI",
      remainingQuery: "ai safety",
    });
    expect(parseFromOperator("NVIDIA chips")).toBeNull();

    expect(inferTwitterMode({ tweetId: "20" })).toBe("thread");
    expect(inferTwitterMode({ handle: "OpenAI" })).toBe("user_statuses");
    expect(inferTwitterMode({ query: "AI agents" })).toBe("search");
    expect(inferTwitterMode({})).toBe("trends");
  });
});

describe("FxTwitterProvider", () => {
  it("calls /2/search with feed, count, cursor, and lang and maps statuses", async () => {
    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      expect(url.pathname).toBe("/2/search");
      expect(url.searchParams.get("q")).toBe("Cloudflare Agents");
      expect(url.searchParams.get("feed")).toBe("top");
      expect(url.searchParams.get("count")).toBe("5");
      expect(url.searchParams.get("lang")).toBe("en");

      return jsonResponse({
        code: 200,
        results: [
          {
            type: "status",
            id: "1001",
            url: "https://x.com/CloudflareDev/status/1001",
            text: "Shipping new Durable Object features for Agents!",
            created_at: "Thu Dec 24 10:00:00 +0000 2026",
            created_timestamp: 1798106400,
            lang: "en",
            likes: 420,
            reposts: 88,
            replies: 15,
            quotes: 7,
            views: 15000,
            bookmarks: 32,
            author: {
              id: "42",
              screen_name: "CloudflareDev",
              name: "Cloudflare Developers",
              url: "https://x.com/CloudflareDev",
              followers: 120000,
              verification: { verified: true, type: "organization" },
            },
            media: {
              all: [{ type: "photo", url: "https://pbs.twimg.com/media/1.jpg", altText: "Diagram" }],
            },
          },
        ],
        cursor: { top: "t1", bottom: "b1" },
      });
    });

    const provider = new FxTwitterProvider({ fetchFn: mockFetch });
    const res = await provider.query({
      mode: "search",
      query: "Cloudflare Agents",
      feed: "top",
      count: 5,
      lang: "en",
    });

    expect(res.provider).toBe("fxtwitter");
    expect(res.mode).toBe("search");
    expect(res.statuses).toHaveLength(1);
    expect(res.statuses[0]).toMatchObject({
      id: "1001",
      likes: 420,
      reposts: 88,
      author: { screenName: "CloudflareDev", verified: true },
    });
    expect(res.cursor).toEqual({ top: "t1", bottom: "b1" });
    expect(res.usageUnits).toBe(1);
  });

  it("handles 503 on /2/search by fulfilling from:handle queries via /2/profile/{handle}/statuses", async () => {
    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (url.pathname === "/2/search") {
        return jsonResponse(
          { code: 503, message: "X/Twitter search is unavailable due to current API limitations." },
          { status: 503 },
        );
      }
      if (url.pathname === "/2/profile/OpenAI/statuses") {
        return jsonResponse({
          code: 200,
          results: [
            {
              type: "status",
              id: "2001",
              url: "https://x.com/OpenAI/status/2001",
              text: "Introducing GPT-Ada Voyager model",
              author: { screen_name: "OpenAI", name: "OpenAI" },
            },
            {
              type: "status",
              id: "2002",
              url: "https://x.com/OpenAI/status/2002",
              text: "Happy holidays everyone!",
              author: { screen_name: "OpenAI", name: "OpenAI" },
            },
          ],
        });
      }
      throw new Error(`Unexpected URL: ${url.toString()}`);
    });

    const provider = new FxTwitterProvider({ fetchFn: mockFetch });
    const res = await provider.query({ mode: "search", query: "from:OpenAI Voyager" });

    expect(res.fallbackUsed).toBe("fxtwitter_user_statuses");
    expect(res.statuses).toHaveLength(1);
    expect(res.statuses[0]?.id).toBe("2001");
  });

  it("throws SERVICE_UNAVAILABLE when /2/search returns 503 for general keyword query", async () => {
    const provider = new FxTwitterProvider({
      fetchFn: async () =>
        jsonResponse(
          { code: 503, message: "X/Twitter search is unavailable due to current API limitations." },
          { status: 503 },
        ),
    });

    await expect(provider.query({ mode: "search", query: "semiconductors" })).rejects.toMatchObject({
      name: "ToolProviderError",
      code: "SERVICE_UNAVAILABLE",
      status: 503,
      retryable: false,
    });
  });

  it("handles HTTP 204 No Content on incremental user_statuses polling with since", async () => {
    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      expect(url.pathname).toBe("/2/profile/OpenAI/statuses");
      expect(url.searchParams.get("since")).toBe("1798047707");
      expect(url.searchParams.get("with_replies")).toBe("1");
      return new Response(null, { status: 204 });
    });

    const provider = new FxTwitterProvider({ fetchFn: mockFetch });
    const res = await provider.query({
      mode: "user_statuses",
      handle: "@OpenAI",
      since: 1798047707,
      withReplies: true,
    });

    expect(res.notModified).toBe(true);
    expect(res.statuses).toEqual([]);
    expect(res.handle).toBe("OpenAI");
  });

  it("fetches profile, unrolled thread, conversation, and trends", async () => {
    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (url.pathname === "/2/profile/OpenAI") {
        return jsonResponse({
          code: 200,
          user: {
            id: "4398626122",
            screen_name: "OpenAI",
            name: "OpenAI",
            followers: 5771657,
            description: "AGI mission",
            website: { url: "https://openai.com" },
          },
        });
      }
      if (url.pathname === "/2/thread/20") {
        return jsonResponse({
          code: 200,
          status: { type: "status", id: "20", text: "just setting up my twttr" },
          thread: [
            { type: "status", id: "20", text: "just setting up my twttr" },
            { type: "status", id: "21", text: "part two" },
          ],
          author: { screen_name: "jack", name: "jack" },
        });
      }
      if (url.pathname === "/2/conversation/20") {
        return jsonResponse({
          code: 200,
          thread: [{ type: "status", id: "20", text: "root" }],
          replies: [
            { type: "status", id: "20", text: "duplicate root" },
            { type: "status", id: "22", text: "nice reply" },
          ],
          cursor: { bottom: "next-page" },
        });
      }
      if (url.pathname === "/2/trends") {
        expect(url.searchParams.get("type")).toBe("trending");
        return jsonResponse({
          code: 200,
          trends: [
            { name: "AI Agents", rank: "1", context: "Technology", grouped_topics: [{ name: "LLM" }] },
          ],
        });
      }
      throw new Error(`Unexpected path: ${url.pathname}`);
    });

    const provider = new FxTwitterProvider({ fetchFn: mockFetch });

    const profileRes = await provider.query({ mode: "profile", handle: "https://x.com/OpenAI" });
    expect(profileRes.profile).toMatchObject({
      screenName: "OpenAI",
      followers: 5771657,
      website: "https://openai.com",
    });

    const threadRes = await provider.query({
      mode: "thread",
      tweetId: "https://x.com/jack/status/20",
    });
    expect(threadRes.statuses.map((s) => s.id)).toEqual(["20", "21"]);
    expect(threadRes.profile?.screenName).toBe("jack");

    const convRes = await provider.query({ mode: "conversation", tweetId: "20" });
    expect(convRes.statuses.map((s) => s.id)).toEqual(["20", "22"]);
    expect(convRes.cursor?.bottom).toBe("next-page");

    const trendsRes = await provider.query({ mode: "trends", count: 5 });
    expect(trendsRes.trends).toEqual([
      { name: "AI Agents", rank: "1", context: "Technology", groupedTopics: ["LLM"] },
    ]);
  });

  it("treats JSON body error codes >= 400 as ToolProviderError even on HTTP 200", async () => {
    const provider = new FxTwitterProvider({
      fetchFn: async () => jsonResponse({ code: 404, message: "User not found" }, { status: 200 }),
    });

    await expect(provider.query({ mode: "profile", handle: "doesnotexist" })).rejects.toThrow(
      ToolProviderError,
    );
  });
});

describe("ToolRouter.twitter caching, metering & 503 search fallback hydration", () => {
  it("falls back to SearchProvider on x.com and hydrates tweets via FxTwitter /2/thread/{id} on 503", async () => {
    const searchMock = vi.fn(async (req) => {
      expect(req.includeDomains).toEqual(["x.com", "twitter.com"]);
      return {
        provider: "tinyfish",
        query: req.query,
        results: [
          {
            position: 1,
            title: "OpenAI on X",
            url: "https://x.com/OpenAI/status/2135793003688288338",
            snippet: "Generic bio snippet",
            publishedDate: "2026-12-23",
          },
          {
            position: 2,
            title: "Duplicate with query string",
            url: "https://x.com/OpenAI/status/2135793003688288338?s=20",
            snippet: "Duplicate",
          },
        ],
        usageUnits: 1,
        durationMs: 50,
      };
    });

    const fxFetch = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (url.pathname === "/2/search") {
        return jsonResponse(
          { code: 503, message: "X/Twitter search is unavailable due to current API limitations." },
          { status: 503 },
        );
      }
      if (url.pathname === "/2/thread/2135793003688288338") {
        return jsonResponse({
          code: 200,
          status: {
            type: "status",
            id: "2135793003688288338",
            url: "https://x.com/OpenAI/status/2135793003688288338",
            text: "Full hydrated tweet text from FxTwitter!",
            likes: 19110,
            views: 3941637,
            author: { screen_name: "OpenAI", name: "OpenAI" },
          },
          thread: [
            {
              type: "status",
              id: "2135793003688288338",
              url: "https://x.com/OpenAI/status/2135793003688288338",
              text: "Full hydrated tweet text from FxTwitter!",
              likes: 19110,
              views: 3941637,
              author: { screen_name: "OpenAI", name: "OpenAI" },
            },
          ],
        });
      }
      throw new Error(`Unexpected URL: ${url.toString()}`);
    });

    const searchProvider: SearchProvider = { name: "tinyfish", search: searchMock };
    const fetchProvider: FetchProvider = { name: "tinyfish", fetch: vi.fn() };
    const twitterProvider = new FxTwitterProvider({ fetchFn: fxFetch });

    const usageEvents: ToolUsageRecord[] = [];
    const router = new ToolRouter({
      searchProvider,
      fetchProvider,
      twitterProvider,
      cache: new MemoryToolCache(),
      onUsage: (r) => {
        usageEvents.push(r);
      },
    });

    const first = await router.twitter({ mode: "search", query: "GPT-Ada" });
    expect(first.cached).toBe(false);
    expect(first.fallbackUsed).toBe("tinyfish+fxtwitter_hydrate");
    expect(first.statuses).toHaveLength(1);
    expect(first.statuses[0]).toMatchObject({
      id: "2135793003688288338",
      text: "Full hydrated tweet text from FxTwitter!",
      likes: 19110,
      author: { screenName: "OpenAI" },
    });

    // Second identical call should hit router cache with zero additional upstream calls or credits
    const second = await router.twitter({ query: "GPT-Ada", mode: "search" });
    expect(second.cached).toBe(true);
    expect(searchMock).toHaveBeenCalledTimes(1);
    expect(fxFetch).toHaveBeenCalledTimes(2); // 1x /2/search (503) + 1x /2/thread/{id} (200)

    const twitterUsage = usageEvents.filter((e) => e.capability === "twitter");
    expect(twitterUsage).toHaveLength(2);
    expect(twitterUsage[0]).toMatchObject({
      provider: "fxtwitter",
      units: 1,
      cached: false,
      estimatedCredits: 0.05,
    });
    expect(twitterUsage[1]).toMatchObject({
      provider: "fxtwitter",
      units: 0,
      cached: true,
      estimatedCredits: 0,
    });
  });
});

const testEnv =
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};

describe.runIf(testEnv.WATCHX_LIVE_TESTS === "1")("FxTwitter live API integration", () => {
  it("fetches live user_statuses, profile, thread, trends, and keyword search fallback", async () => {
    const { createToolRouterFromEnv } = await import("../registry.js");
    const router = createToolRouterFromEnv({
      SEARCH_PROVIDER: "tinyfish",
      FETCH_PROVIDER: "tinyfish",
      TWITTER_PROVIDER: "fxtwitter",
      TINYFISH_API_KEY: testEnv.TINYFISH_API_KEY,
    });

    const [statusesRes, profileRes, threadRes, trendsRes] = await Promise.all([
      router.twitter({ mode: "user_statuses", handle: "OpenAI", count: 3 }),
      router.twitter({ mode: "profile", handle: "OpenAI" }),
      router.twitter({ mode: "thread", tweetId: "20" }),
      router.twitter({ mode: "trends", count: 5 }),
    ]);

    expect(statusesRes.statuses.length).toBeGreaterThan(0);
    expect(statusesRes.statuses.length).toBeLessThanOrEqual(3);
    expect(profileRes.profile?.screenName.toLowerCase()).toBe("openai");
    expect(threadRes.statuses[0]?.id).toBe("20");
    expect(trendsRes.trends?.length).toBeGreaterThan(0);

    // Test from:handle search (fulfilled via FxTwitter user_statuses on 503)
    const fromSearchRes = await router.twitter({
      mode: "search",
      query: "from:OpenAI",
      count: 2,
    });
    expect(fromSearchRes.statuses.length).toBeGreaterThan(0);

    // Test general keyword search (direct /2/search or TinyFish + FxTwitter hydration fallback on 503)
    if (testEnv.TINYFISH_API_KEY) {
      const kwSearchRes = await router.twitter({
        mode: "search",
        query: "OpenAI",
        count: 3,
      });
      expect(kwSearchRes.statuses.length).toBeGreaterThan(0);
    }
  }, 30_000);
});
