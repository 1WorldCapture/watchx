import { calculateCredits, DEFAULT_RATE_CARD, type RateCard } from "@watchx/shared";
import { canonicalizeForCache, MemoryToolCache, type ToolCacheStore } from "./cache.js";
import { ToolProviderError } from "./errors.js";
import type {
  FetchProvider,
  FetchRequest,
  FetchResponse,
  SearchProvider,
  SearchRequest,
  SearchResponse,
  ToolCapability,
  ToolUsageRecord,
} from "./types.js";

export type UsageListener = (record: ToolUsageRecord) => void | Promise<void>;

export interface ToolRouterOptions {
  searchProvider: SearchProvider;
  fetchProvider: FetchProvider;
  cache?: ToolCacheStore;
  /** Default cache TTL in milliseconds for search results (default: 3 minutes). */
  searchCacheTtlMs?: number;
  /** Default cache TTL in milliseconds for fetch results (default: 5 minutes). */
  fetchCacheTtlMs?: number;
  rateCard?: RateCard;
  onUsage?: UsageListener;
}

const DEFAULT_SEARCH_CACHE_TTL_MS = 3 * 60 * 1000;
const DEFAULT_FETCH_CACHE_TTL_MS = 5 * 60 * 1000;

/**
 * Central middleware sitting between Agents and external collection providers.
 *
 * Responsibilities:
 * 1. Capability routing (search / fetch -> active configured provider).
 * 2. Short-TTL idempotent caching (prevents double-billing on pi-durable crash replays
 *    and prepares for cross-user hot-topic shared caching).
 * 3. Automatic Credits-ready usage metering on every invocation.
 */
export class ToolRouter {
  private readonly searchProvider: SearchProvider;
  private readonly fetchProvider: FetchProvider;
  private readonly cache: ToolCacheStore;
  private readonly searchCacheTtlMs: number;
  private readonly fetchCacheTtlMs: number;
  private readonly rateCard: RateCard;
  private readonly onUsage?: UsageListener;

  constructor(options: ToolRouterOptions) {
    this.searchProvider = options.searchProvider;
    this.fetchProvider = options.fetchProvider;
    this.cache = options.cache ?? new MemoryToolCache();
    this.searchCacheTtlMs = options.searchCacheTtlMs ?? DEFAULT_SEARCH_CACHE_TTL_MS;
    this.fetchCacheTtlMs = options.fetchCacheTtlMs ?? DEFAULT_FETCH_CACHE_TTL_MS;
    this.rateCard = options.rateCard ?? DEFAULT_RATE_CARD;
    this.onUsage = options.onUsage;
  }

  get activeProviders(): { search: string; fetch: string } {
    return {
      search: this.searchProvider.name,
      fetch: this.fetchProvider.name,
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
