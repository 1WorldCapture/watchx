import { calculateCredits, DEFAULT_RATE_CARD, type RateCard } from "@watchx/shared";
import { canonicalizeForCache, MemoryToolCache, type ToolCacheStore } from "./cache.js";
import { ToolProviderError } from "./errors.js";
import { extractTweetId, inferTwitterMode } from "./providers/fxtwitter/fxtwitter.js";
import type {
  FetchProvider,
  FetchRequest,
  FetchResponse,
  SearchProvider,
  SearchRequest,
  SearchResponse,
  ToolCapability,
  ToolUsageRecord,
  TwitterProvider,
  TwitterRequest,
  TwitterResponse,
  TwitterStatusItem,
} from "./types.js";

export type UsageListener = (record: ToolUsageRecord) => void | Promise<void>;

export interface ToolRouterOptions {
  searchProvider: SearchProvider;
  fetchProvider: FetchProvider;
  twitterProvider?: TwitterProvider;
  cache?: ToolCacheStore;
  /** Default cache TTL in milliseconds for search results (default: 3 minutes). */
  searchCacheTtlMs?: number;
  /** Default cache TTL in milliseconds for fetch results (default: 5 minutes). */
  fetchCacheTtlMs?: number;
  /** Default cache TTL in milliseconds for Twitter results (default: 2 minutes). */
  twitterCacheTtlMs?: number;
  rateCard?: RateCard;
  onUsage?: UsageListener;
}

const DEFAULT_SEARCH_CACHE_TTL_MS = 3 * 60 * 1000;
const DEFAULT_FETCH_CACHE_TTL_MS = 5 * 60 * 1000;
const DEFAULT_TWITTER_CACHE_TTL_MS = 2 * 60 * 1000;
const MAX_HYDRATE_TWEETS = 6;

/**
 * Central middleware sitting between Agents and external collection providers.
 *
 * Responsibilities:
 * 1. Capability routing (search / fetch / twitter -> active configured provider).
 * 2. Short-TTL idempotent caching (prevents double-billing on pi-durable crash replays
 *    and prepares for cross-user hot-topic shared caching).
 * 3. Automatic Credits-ready usage metering on every invocation.
 */
export class ToolRouter {
  private readonly searchProvider: SearchProvider;
  private readonly fetchProvider: FetchProvider;
  private readonly twitterProvider?: TwitterProvider;
  private readonly cache: ToolCacheStore;
  private readonly searchCacheTtlMs: number;
  private readonly fetchCacheTtlMs: number;
  private readonly twitterCacheTtlMs: number;
  private readonly rateCard: RateCard;
  private readonly onUsage?: UsageListener;

  constructor(options: ToolRouterOptions) {
    this.searchProvider = options.searchProvider;
    this.fetchProvider = options.fetchProvider;
    this.twitterProvider = options.twitterProvider;
    this.cache = options.cache ?? new MemoryToolCache();
    this.searchCacheTtlMs = options.searchCacheTtlMs ?? DEFAULT_SEARCH_CACHE_TTL_MS;
    this.fetchCacheTtlMs = options.fetchCacheTtlMs ?? DEFAULT_FETCH_CACHE_TTL_MS;
    this.twitterCacheTtlMs = options.twitterCacheTtlMs ?? DEFAULT_TWITTER_CACHE_TTL_MS;
    this.rateCard = options.rateCard ?? DEFAULT_RATE_CARD;
    this.onUsage = options.onUsage;
  }

  get activeProviders(): { search: string; fetch: string; twitter?: string } {
    return {
      search: this.searchProvider.name,
      fetch: this.fetchProvider.name,
      ...(this.twitterProvider ? { twitter: this.twitterProvider.name } : {}),
    };
  }

  async search(request: SearchRequest, signal?: AbortSignal): Promise<SearchResponse> {
    const cacheKey = `search:${this.searchProvider.name}:${canonicalizeForCache(request)}`;
    const startedAt = Date.now();

    if (this.searchCacheTtlMs > 0) {
      const cached = await this.cache.get<SearchResponse>(cacheKey);
      if (cached) {
        const durationMs = Math.max(0, Date.now() - startedAt);
        await this.emitUsage({
          capability: "search",
          provider: this.searchProvider.name,
          units: 0,
          durationMs,
          cached: true,
          success: true,
        });
        return { ...cached, cached: true, durationMs };
      }
    }

    try {
      const response = await this.searchProvider.search(request, signal);
      if (this.searchCacheTtlMs > 0) {
        await this.cache.set(cacheKey, response, this.searchCacheTtlMs);
      }
      await this.emitUsage({
        capability: "search",
        provider: response.provider,
        units: response.usageUnits,
        durationMs: response.durationMs,
        cached: false,
        success: true,
      });
      return { ...response, cached: false };
    } catch (err) {
      await this.emitUsage({
        capability: "search",
        provider: this.searchProvider.name,
        units: 0,
        durationMs: Math.max(0, Date.now() - startedAt),
        cached: false,
        success: false,
        errorCode: err instanceof ToolProviderError ? err.code : "UNKNOWN_ERROR",
      });
      throw err;
    }
  }

  async fetch(request: FetchRequest, signal?: AbortSignal): Promise<FetchResponse> {
    const bypassCache =
      this.fetchCacheTtlMs <= 0 ||
      request.ttlSeconds === 0 ||
      Boolean(request.conditional?.ifNoneMatch || request.conditional?.ifModifiedSince);

    const cacheKey = `fetch:${this.fetchProvider.name}:${canonicalizeForCache(request)}`;
    const startedAt = Date.now();

    if (!bypassCache) {
      const cached = await this.cache.get<FetchResponse>(cacheKey);
      if (cached) {
        const durationMs = Math.max(0, Date.now() - startedAt);
        await this.emitUsage({
          capability: "fetch",
          provider: this.fetchProvider.name,
          units: 0,
          durationMs,
          cached: true,
          success: true,
        });
        return { ...cached, cached: true, durationMs };
      }
    }

    try {
      const response = await this.fetchProvider.fetch(request, signal);
      if (!bypassCache && response.results.length > 0 && response.errors.length === 0) {
        const effectiveTtlMs =
          request.ttlSeconds !== undefined
            ? Math.min(this.fetchCacheTtlMs, request.ttlSeconds * 1000)
            : this.fetchCacheTtlMs;
        if (effectiveTtlMs > 0) {
          await this.cache.set(cacheKey, response, effectiveTtlMs);
        }
      }
      await this.emitUsage({
        capability: "fetch",
        provider: response.provider,
        units: response.usageUnits,
        durationMs: response.durationMs,
        cached: false,
        success: true,
      });
      return { ...response, cached: false };
    } catch (err) {
      await this.emitUsage({
        capability: "fetch",
        provider: this.fetchProvider.name,
        units: 0,
        durationMs: Math.max(0, Date.now() - startedAt),
        cached: false,
        success: false,
        errorCode: err instanceof ToolProviderError ? err.code : "UNKNOWN_ERROR",
      });
      throw err;
    }
  }

  async twitter(request: TwitterRequest, signal?: AbortSignal): Promise<TwitterResponse> {
    if (!this.twitterProvider) {
      throw new ToolProviderError("No Twitter provider is configured on ToolRouter", {
        provider: "none",
        capability: "twitter",
        code: "PROVIDER_NOT_CONFIGURED",
      });
    }

    const mode = inferTwitterMode(request);
    const normalizedRequest: TwitterRequest = { ...request, mode };
    const bypassCache = this.twitterCacheTtlMs <= 0 || normalizedRequest.since !== undefined;
    const cacheKey = `twitter:${this.twitterProvider.name}:${canonicalizeForCache(normalizedRequest)}`;
    const startedAt = Date.now();

    if (!bypassCache) {
      const cached = await this.cache.get<TwitterResponse>(cacheKey);
      if (cached) {
        const durationMs = Math.max(0, Date.now() - startedAt);
        await this.emitUsage({
          capability: "twitter",
          provider: this.twitterProvider.name,
          units: 0,
          durationMs,
          cached: true,
          success: true,
        });
        return { ...cached, cached: true, durationMs };
      }
    }

    try {
      const response = await this.twitterProvider.query(normalizedRequest, signal);
      if (!bypassCache) {
        await this.cache.set(cacheKey, response, this.twitterCacheTtlMs);
      }
      await this.emitUsage({
        capability: "twitter",
        provider: response.provider,
        units: response.usageUnits,
        durationMs: response.durationMs,
        cached: false,
        success: true,
      });
      return { ...response, cached: false };
    } catch (err) {
      // Resilient fallback: when FxTwitter /2/search is unavailable (HTTP 503),
      // discover X/Twitter posts via the configured SearchProvider and hydrate them via FxTwitter /2/thread/{id}.
      if (
        mode === "search" &&
        normalizedRequest.query?.trim() &&
        err instanceof ToolProviderError &&
        err.code === "SERVICE_UNAVAILABLE"
      ) {
        const fallbackResponse = await this.executeTwitterSearchFallback(
          normalizedRequest,
          startedAt,
          signal,
        );
        if (!bypassCache) {
          await this.cache.set(cacheKey, fallbackResponse, this.twitterCacheTtlMs);
        }
        await this.emitUsage({
          capability: "twitter",
          provider: fallbackResponse.provider,
          units: fallbackResponse.usageUnits,
          durationMs: fallbackResponse.durationMs,
          cached: false,
          success: true,
        });
        return { ...fallbackResponse, cached: false };
      }

      await this.emitUsage({
        capability: "twitter",
        provider: this.twitterProvider.name,
        units: 0,
        durationMs: Math.max(0, Date.now() - startedAt),
        cached: false,
        success: false,
        errorCode: err instanceof ToolProviderError ? err.code : "UNKNOWN_ERROR",
      });
      throw err;
    }
  }

  private async executeTwitterSearchFallback(
    request: TwitterRequest,
    startedAt: number,
    signal?: AbortSignal,
  ): Promise<TwitterResponse> {
    const query = request.query!.trim();
    const maxCount = Math.max(1, Math.min(20, Math.trunc(request.count ?? 10)));

    const webRes = await this.search(
      {
        query,
        purpose: "Find recent X/Twitter posts matching query",
        includeDomains: ["x.com", "twitter.com"],
        recencyMinutes: request.recencyMinutes,
        language: request.lang,
        maxResults: Math.min(12, Math.max(maxCount, 6)),
      },
      signal,
    );

    const statusCandidates: Array<{ tweetId: string; item: SearchResponse["results"][number] }> = [];
    const seenTweetIds = new Set<string>();
    const otherItems: SearchResponse["results"] = [];

    for (const item of webRes.results) {
      const tweetId = extractTweetId(item.url);
      if (tweetId) {
        if (!seenTweetIds.has(tweetId)) {
          seenTweetIds.add(tweetId);
          statusCandidates.push({ tweetId, item });
        }
      } else {
        otherItems.push(item);
      }
    }

    const toHydrate = statusCandidates.slice(0, Math.min(maxCount, MAX_HYDRATE_TWEETS));
    const provider = this.twitterProvider!;

    const hydratedSettled = await Promise.allSettled(
      toHydrate.map(async ({ tweetId }) => {
        const threadRes = await provider.query({ mode: "thread", tweetId }, signal);
        const primary =
          threadRes.statuses.find((s) => s.id === tweetId) ?? threadRes.statuses[0] ?? null;
        return primary;
      }),
    );

    const statuses: TwitterStatusItem[] = [];
    let hydratedCount = 0;

    hydratedSettled.forEach((res, idx) => {
      const candidate = toHydrate[idx]!;
      if (res.status === "fulfilled" && res.value) {
        statuses.push(res.value);
        hydratedCount += 1;
      } else {
        statuses.push({
          id: candidate.tweetId,
          url: candidate.item.url,
          text: candidate.item.snippet || candidate.item.title,
          createdAt: candidate.item.publishedDate,
        });
      }
    });

    for (const extra of statusCandidates.slice(toHydrate.length)) {
      if (statuses.length >= maxCount) break;
      statuses.push({
        id: extra.tweetId,
        url: extra.item.url,
        text: extra.item.snippet || extra.item.title,
        createdAt: extra.item.publishedDate,
      });
    }

    if (statuses.length === 0) {
      for (const other of otherItems.slice(0, maxCount)) {
        statuses.push({
          id: other.url,
          url: other.url,
          text: `${other.title}${other.snippet ? ` — ${other.snippet}` : ""}`,
          createdAt: other.publishedDate,
        });
      }
    }

    return {
      provider: provider.name,
      mode: "search",
      query,
      statuses: statuses.slice(0, maxCount),
      fallbackUsed: `${this.searchProvider.name}+${provider.name}_hydrate`,
      note:
        "FxTwitter /2/search returned 503 (currently unavailable on public API). " +
        `Discovered X/Twitter posts via ${this.searchProvider.name} and hydrated ${hydratedCount} tweet(s) via FxTwitter /2/thread/{id}.`,
      usageUnits: hydratedCount,
      durationMs: Math.max(0, Date.now() - startedAt),
    };
  }

  private async emitUsage(input: {
    capability: ToolCapability;
    provider: string;
    units: number;
    durationMs: number;
    cached: boolean;
    success: boolean;
    errorCode?: string;
  }): Promise<void> {
    if (!this.onUsage) return;

    const estimatedCredits = input.cached
      ? 0
      : calculateCredits(
          {
            category: "tool",
            provider: input.provider,
            modelOrTool: input.capability,
            inputTokens: 0,
            cachedTokens: 0,
            outputTokens: 0,
            toolUnits: input.units,
            durationMs: input.durationMs,
          },
          this.rateCard,
        );

    const record: ToolUsageRecord = {
      ...input,
      estimatedCredits,
      timestamp: new Date().toISOString(),
    };

    try {
      await this.onUsage(record);
    } catch (err) {
      console.warn("[watchx/tools] usage listener threw error:", err);
    }
  }
}
