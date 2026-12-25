import { ToolProviderError } from "../../errors.js";
import type {
  FetchLike,
  SearchProvider,
  SearchRequest,
  SearchResponse,
  SearchResultItem,
} from "../../types.js";
import { buildTinyFishHttpError } from "./http.js";

const DEFAULT_TINYFISH_SEARCH_URL = "https://api.search.tinyfish.ai";

export interface TinyFishSearchConfig {
  apiKey: string;
  baseUrl?: string;
  fetchFn?: FetchLike;
}

interface TinyFishSearchApiResultItem {
  position?: number;
  site_name?: string;
  title?: string;
  snippet?: string;
  url?: string;
  date?: string;
  publisher?: string;
  authors?: string[];
  venue?: string;
  year?: number;
  cited_by_count?: number;
  pdf_url?: string;
}

interface TinyFishSearchApiResponse {
  query?: string;
  results?: TinyFishSearchApiResultItem[];
  total_results?: number;
  page?: number;
}

export class TinyFishSearchProvider implements SearchProvider {
  readonly name = "tinyfish";
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly fetchFn: FetchLike;

  constructor(config: TinyFishSearchConfig) {
    if (!config.apiKey.trim()) {
      throw new ToolProviderError("TINYFISH_API_KEY is required for TinyFishSearchProvider", {
        provider: "tinyfish",
        capability: "search",
        code: "PROVIDER_NOT_CONFIGURED",
      });
    }
    this.apiKey = config.apiKey.trim();
    this.baseUrl = (config.baseUrl ?? DEFAULT_TINYFISH_SEARCH_URL).replace(/\/+$/, "");
    this.fetchFn = config.fetchFn ?? ((input, init) => fetch(input, init));
  }

  async search(request: SearchRequest, signal?: AbortSignal): Promise<SearchResponse> {
    const query = request.query.trim();
    if (!query) {
      throw new ToolProviderError("Search query must not be empty", {
        provider: this.name,
        capability: "search",
        code: "INVALID_REQUEST",
      });
    }

    const url = new URL(this.baseUrl);
    url.searchParams.set("query", query.slice(0, 2000));

    if (request.purpose?.trim()) {
      url.searchParams.set("purpose", request.purpose.trim().slice(0, 2000));
    }
    if (request.domainType) {
      url.searchParams.set("domain_type", request.domainType);
    }
    if (request.location?.trim()) {
      url.searchParams.set("location", request.location.trim());
    }
    if (request.language?.trim()) {
      url.searchParams.set("language", request.language.trim());
    }
    if (request.includeDomains?.length) {
      url.searchParams.set("include_domains", request.includeDomains.join(","));
    }
    if (request.excludeDomains?.length) {
      url.searchParams.set("exclude_domains", request.excludeDomains.join(","));
    }
    if (request.page !== undefined) {
      url.searchParams.set("page", String(Math.max(0, Math.min(10, Math.trunc(request.page)))));
    }

    // TinySearch forbids recency_minutes/after_date/before_date for research_paper,
    // and forbids combining recency_minutes with after_date/before_date.
    if (request.domainType === "research_paper") {
      if (request.pubYearMin !== undefined) {
        url.searchParams.set("pub_year_min", String(Math.trunc(request.pubYearMin)));
      }
      if (request.pubYearMax !== undefined) {
        url.searchParams.set("pub_year_max", String(Math.trunc(request.pubYearMax)));
      }
    } else if (request.recencyMinutes !== undefined) {
      const clamped = Math.max(1, Math.min(5_256_000, Math.trunc(request.recencyMinutes)));
      url.searchParams.set("recency_minutes", String(clamped));
    } else {
      if (request.afterDate) {
        url.searchParams.set("after_date", request.afterDate);
      }
      if (request.beforeDate) {
        url.searchParams.set("before_date", request.beforeDate);
      }
    }

    const startedAt = Date.now();
    let response: Response;
    try {
      response = await this.fetchFn(url.toString(), {
        method: "GET",
        headers: {
          "X-API-Key": this.apiKey,
          Accept: "application/json",
        },
        signal,
      });
    } catch (err) {
      throw new ToolProviderError(
        err instanceof Error ? err.message : "Network error calling TinyFish Search",
        {
          provider: this.name,
          capability: "search",
          code: "NETWORK_ERROR",
          retryable: true,
          cause: err,
        },
      );
    }

    const durationMs = Math.max(0, Date.now() - startedAt);
    if (!response.ok) {
      throw await buildTinyFishHttpError(response, "search");
    }

    const payload = (await response.json()) as TinyFishSearchApiResponse;
    const rawItems = payload.results ?? [];

    const mapped: SearchResultItem[] = rawItems
      .filter((item): item is TinyFishSearchApiResultItem & { url: string } => Boolean(item.url))
      .map((item, idx) => {
        const metadata: Record<string, unknown> = {};
        if (item.authors) metadata.authors = item.authors;
        if (item.venue) metadata.venue = item.venue;
        if (item.year !== undefined) metadata.year = item.year;
        if (item.cited_by_count !== undefined) metadata.citedByCount = item.cited_by_count;
        if (item.pdf_url) metadata.pdfUrl = item.pdf_url;

        return {
          position: item.position ?? idx + 1,
          title: item.title ?? item.url,
          url: item.url,
          snippet: item.snippet ?? "",
          siteName: item.site_name,
          publishedDate: item.date,
          publisher: item.publisher,
          metadata: Object.keys(metadata).length > 0 ? metadata : undefined,
        };
      });

    const results =
      request.maxResults !== undefined && request.maxResults > 0
        ? mapped.slice(0, request.maxResults)
        : mapped;

    return {
      provider: this.name,
      query: payload.query ?? query,
      results,
      totalResults: payload.total_results ?? results.length,
      page: payload.page ?? request.page ?? 0,
      usageUnits: 1,
      durationMs,
    };
  }
}
