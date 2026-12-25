import type { RateCard } from "@watchx/shared";
import type { ToolCacheStore } from "./cache.js";
import { ToolProviderError } from "./errors.js";
import { FxTwitterProvider } from "./providers/fxtwitter/index.js";
import { TinyFishFetchProvider, TinyFishSearchProvider } from "./providers/tinyfish/index.js";
import { ToolRouter, type UsageListener } from "./router.js";
import type { FetchLike, FetchProvider, SearchProvider, TwitterProvider } from "./types.js";

export interface ToolsProviderEnv {
  SEARCH_PROVIDER?: string;
  FETCH_PROVIDER?: string;
  TWITTER_PROVIDER?: string;
  TINYFISH_API_KEY?: string;
  TINYFISH_SEARCH_BASE_URL?: string;
  TINYFISH_FETCH_BASE_URL?: string;
  FXTWITTER_BASE_URL?: string;
  FXTWITTER_USER_AGENT?: string;
  /** Extensible slots for future providers (EXA_API_KEY, TAVILY_API_KEY, etc.). */
  [key: string]: string | undefined;
}

export type SearchProviderFactory = (
  env: ToolsProviderEnv,
  fetchFn?: FetchLike,
) => SearchProvider;

export type FetchProviderFactory = (
  env: ToolsProviderEnv,
  fetchFn?: FetchLike,
) => FetchProvider;

export type TwitterProviderFactory = (
  env: ToolsProviderEnv,
  fetchFn?: FetchLike,
) => TwitterProvider;

/**
 * Extensible provider registry allowing search/fetch/twitter providers (TinyFish, FxTwitter, Exa, Tavily, etc.)
 * to be registered and selected purely via environment configuration.
 */
export class ToolProviderRegistry {
  private readonly searchFactories = new Map<string, SearchProviderFactory>();
  private readonly fetchFactories = new Map<string, FetchProviderFactory>();
  private readonly twitterFactories = new Map<string, TwitterProviderFactory>();

  registerSearch(name: string, factory: SearchProviderFactory): this {
    this.searchFactories.set(name.toLowerCase(), factory);
    return this;
  }

  registerFetch(name: string, factory: FetchProviderFactory): this {
    this.fetchFactories.set(name.toLowerCase(), factory);
    return this;
  }

  registerTwitter(name: string, factory: TwitterProviderFactory): this {
    this.twitterFactories.set(name.toLowerCase(), factory);
    return this;
  }

  listSearchProviders(): string[] {
    return Array.from(this.searchFactories.keys());
  }

  listFetchProviders(): string[] {
    return Array.from(this.fetchFactories.keys());
  }

  listTwitterProviders(): string[] {
    return Array.from(this.twitterFactories.keys());
  }

  createSearchProvider(
    providerName: string,
    env: ToolsProviderEnv,
    fetchFn?: FetchLike,
  ): SearchProvider {
    const normalized = providerName.trim().toLowerCase();
    const factory = this.searchFactories.get(normalized);
    if (!factory) {
      throw new ToolProviderError(
        `Unknown search provider "${providerName}". Registered: ${this.listSearchProviders().join(", ")}`,
        {
          provider: providerName,
          capability: "search",
          code: "PROVIDER_NOT_CONFIGURED",
        },
      );
    }
    return factory(env, fetchFn);
  }

  createFetchProvider(
    providerName: string,
    env: ToolsProviderEnv,
    fetchFn?: FetchLike,
  ): FetchProvider {
    const normalized = providerName.trim().toLowerCase();
    const factory = this.fetchFactories.get(normalized);
    if (!factory) {
      throw new ToolProviderError(
        `Unknown fetch provider "${providerName}". Registered: ${this.listFetchProviders().join(", ")}`,
        {
          provider: providerName,
          capability: "fetch",
          code: "PROVIDER_NOT_CONFIGURED",
        },
      );
    }
    return factory(env, fetchFn);
  }

  createTwitterProvider(
    providerName: string,
    env: ToolsProviderEnv,
    fetchFn?: FetchLike,
  ): TwitterProvider {
    const normalized = providerName.trim().toLowerCase();
    const factory = this.twitterFactories.get(normalized);
    if (!factory) {
      throw new ToolProviderError(
        `Unknown twitter provider "${providerName}". Registered: ${this.listTwitterProviders().join(", ")}`,
        {
          provider: providerName,
          capability: "twitter",
          code: "PROVIDER_NOT_CONFIGURED",
        },
      );
    }
    return factory(env, fetchFn);
  }
}

export function createDefaultProviderRegistry(): ToolProviderRegistry {
  const registry = new ToolProviderRegistry();

  registry.registerSearch("tinyfish", (env, fetchFn) => {
    return new TinyFishSearchProvider({
      apiKey: env.TINYFISH_API_KEY ?? "",
      baseUrl: env.TINYFISH_SEARCH_BASE_URL,
      fetchFn,
    });
  });

  registry.registerFetch("tinyfish", (env, fetchFn) => {
    return new TinyFishFetchProvider({
      apiKey: env.TINYFISH_API_KEY ?? "",
      baseUrl: env.TINYFISH_FETCH_BASE_URL,
      fetchFn,
    });
  });

  registry.registerTwitter("fxtwitter", (env, fetchFn) => {
    return new FxTwitterProvider({
      baseUrl: env.FXTWITTER_BASE_URL,
      userAgent: env.FXTWITTER_USER_AGENT,
      fetchFn,
    });
  });

  return registry;
}

export interface CreateToolRouterFromEnvOptions {
  registry?: ToolProviderRegistry;
  fetchFn?: FetchLike;
  cache?: ToolCacheStore;
  searchCacheTtlMs?: number;
  fetchCacheTtlMs?: number;
  twitterCacheTtlMs?: number;
  rateCard?: RateCard;
  onUsage?: UsageListener;
}

export function createToolRouterFromEnv(
  env: ToolsProviderEnv,
  options: CreateToolRouterFromEnvOptions = {},
): ToolRouter {
  const registry = options.registry ?? createDefaultProviderRegistry();
  const searchName = env.SEARCH_PROVIDER?.trim() || "tinyfish";
  const fetchName = env.FETCH_PROVIDER?.trim() || "tinyfish";
  const twitterName = env.TWITTER_PROVIDER?.trim() || "fxtwitter";

  const searchProvider = registry.createSearchProvider(searchName, env, options.fetchFn);
  const fetchProvider = registry.createFetchProvider(fetchName, env, options.fetchFn);
  const twitterProvider = registry.createTwitterProvider(twitterName, env, options.fetchFn);

  return new ToolRouter({
    searchProvider,
    fetchProvider,
    twitterProvider,
    cache: options.cache,
    searchCacheTtlMs: options.searchCacheTtlMs,
    fetchCacheTtlMs: options.fetchCacheTtlMs,
    twitterCacheTtlMs: options.twitterCacheTtlMs,
    rateCard: options.rateCard,
    onUsage: options.onUsage,
  });
}
