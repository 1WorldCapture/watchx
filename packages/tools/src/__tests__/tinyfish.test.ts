import { describe, expect, it, vi } from "vitest";
import { ToolProviderError } from "../errors.js";
import { TinyFishFetchProvider } from "../providers/tinyfish/fetch.js";
import { TinyFishSearchProvider } from "../providers/tinyfish/search.js";

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json", ...init.headers },
    ...init,
  });
}

describe("TinyFishSearchProvider", () => {
  it("maps WatchX search parameters to TinySearch query params and parses results", async () => {
    const mockFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input));
      expect(url.origin).toBe("https://api.search.tinyfish.ai");
      expect(url.searchParams.get("query")).toBe("NVIDIA export controls");
      expect(url.searchParams.get("purpose")).toBe("Track new US semiconductor policy updates");
      expect(url.searchParams.get("domain_type")).toBe("news");
      expect(url.searchParams.get("recency_minutes")).toBe("120");
      expect(url.searchParams.get("include_domains")).toBe("reuters.com,bloomberg.com");
      expect((init?.headers as Record<string, string>)["X-API-Key"]).toBe("tf-test-key");

      return jsonResponse({
        query: "NVIDIA export controls",
        total_results: 2,
        page: 0,
        results: [
          {
            position: 1,
            site_name: "reuters.com",
            title: "US updates chip export guidance",
            snippet: "Commerce department issued clarified rules...",
            url: "https://reuters.com/tech/chip-rules",
            date: "2026-12-25",
            publisher: "Reuters",
          },
          {
            position: 2,
            site_name: "bloomberg.com",
            title: "Chip stocks react to guidance",
            snippet: "Semiconductor shares moved...",
            url: "https://bloomberg.com/news/chips",
          },
        ],
      });
    });

    const provider = new TinyFishSearchProvider({
      apiKey: "tf-test-key",
      fetchFn: mockFetch,
    });

    const res = await provider.search({
      query: "NVIDIA export controls",
      purpose: "Track new US semiconductor policy updates",
      domainType: "news",
      recencyMinutes: 120,
      includeDomains: ["reuters.com", "bloomberg.com"],
      maxResults: 1,
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(res.provider).toBe("tinyfish");
    expect(res.usageUnits).toBe(1);
    expect(res.results).toHaveLength(1);
    expect(res.results[0]).toMatchObject({
      title: "US updates chip export guidance",
      url: "https://reuters.com/tech/chip-rules",
      publisher: "Reuters",
    });
  });

  it("distinguishes per-minute rate limit from daily free quota exhaustion", async () => {
    const rateLimitedProvider = new TinyFishSearchProvider({
      apiKey: "tf-key",
      fetchFn: async () =>
        jsonResponse(
          { error: { code: "RATE_LIMIT_EXCEEDED", message: "Too many requests" } },
          { status: 429, headers: { "Retry-After": "15" } },
        ),
    });

    await expect(rateLimitedProvider.search({ query: "test" })).rejects.toMatchObject({
      name: "ToolProviderError",
      code: "RATE_LIMITED",
      retryable: true,
      retryAfterSeconds: 15,
    });

    const exhaustedProvider = new TinyFishSearchProvider({
      apiKey: "tf-key",
      fetchFn: async () =>
        jsonResponse(
          {
            error: {
              code: "RATE_LIMIT_EXCEEDED",
              message: "Daily allowance used",
              details: { reason: "free_allowance_exhausted", window_seconds: 86400 },
            },
          },
          { status: 429 },
        ),
    });

    await expect(exhaustedProvider.search({ query: "test" })).rejects.toMatchObject({
      name: "ToolProviderError",
      code: "QUOTA_EXHAUSTED",
      retryable: false,
    });
  });
});

describe("TinyFishFetchProvider", () => {
  it("deduplicates and chunks >10 URLs into batches of 10 and isolates per-URL errors", async () => {
    const receivedBatches: string[][] = [];
    const mockFetch = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { urls: string[]; format: string };
      receivedBatches.push(body.urls);
      expect(body.format).toBe("markdown");

      return jsonResponse({
        results: body.urls
          .filter((u) => !u.endsWith("/broken"))
          .map((u) => ({
            url: u,
            final_url: u,
            title: `Page ${u}`,
            text: `# Content for ${u}`,
            format: "markdown",
          })),
        errors: body.urls
          .filter((u) => u.endsWith("/broken"))
          .map((u) => ({
            url: u,
            error: "page_not_found",
            status: 404,
          })),
      });
    });

    const urls = Array.from({ length: 11 }, (_, i) => `https://example.com/p/${i}`);
    urls.push("https://example.com/p/0"); // duplicate
    urls.push("https://example.com/broken"); // 12th unique URL

    const provider = new TinyFishFetchProvider({ apiKey: "tf-key", fetchFn: mockFetch });
    const res = await provider.fetch({ urls });

    expect(receivedBatches).toHaveLength(2);
    expect(receivedBatches[0]).toHaveLength(10);
    expect(receivedBatches[1]).toHaveLength(2);
    expect(res.results).toHaveLength(11);
    expect(res.errors).toHaveLength(1);
    expect(res.errors[0]).toMatchObject({
      url: "https://example.com/broken",
      code: "page_not_found",
      status: 404,
    });
    // Only successful fetches count as billable units
    expect(res.usageUnits).toBe(11);
  });

  it("supports conditional ETag fetch returning notModified=true", async () => {
    const mockFetch = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      expect(body.if_none_match).toBe('W/"abc123"');
      expect(body.include_etag_and_last_modified).toBe(true);

      return jsonResponse({
        results: [
          {
            url: "https://example.com/changelog",
            final_url: "https://example.com/changelog",
            text: null,
            format: "markdown",
            not_modified: true,
            etag: 'W/"abc123"',
          },
        ],
        errors: [],
      });
    });

    const provider = new TinyFishFetchProvider({ apiKey: "tf-key", fetchFn: mockFetch });
    const res = await provider.fetch({
      urls: ["https://example.com/changelog"],
      conditional: { ifNoneMatch: 'W/"abc123"' },
    });

    expect(res.results[0]).toMatchObject({
      notModified: true,
      text: null,
      etag: 'W/"abc123"',
    });
  });

  it("rejects empty API key during construction", () => {
    expect(() => new TinyFishFetchProvider({ apiKey: "" })).toThrow(ToolProviderError);
  });
});
