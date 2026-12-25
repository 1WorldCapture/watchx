import { ToolProviderError } from "../../errors.js";
import type {
  FetchedPage,
  FetchErrorItem,
  FetchLike,
  FetchOutputFormat,
  FetchProvider,
  FetchRequest,
  FetchResponse,
} from "../../types.js";
import { buildTinyFishHttpError } from "./http.js";

const DEFAULT_TINYFISH_FETCH_URL = "https://api.fetch.tinyfish.ai";
const TINYFISH_MAX_URLS_PER_BATCH = 10;

export interface TinyFishFetchConfig {
  apiKey: string;
  baseUrl?: string;
  fetchFn?: FetchLike;
}

interface TinyFishFetchApiResult {
  url: string;
  final_url?: string;
  title?: string;
  text: string | Record<string, unknown> | null;
  format?: FetchOutputFormat;
  language?: string;
  author?: string;
  published_date?: string;
  not_modified?: boolean;
  etag?: string;
  last_modified?: string;
}

interface TinyFishFetchApiError {
  url: string;
  error?: string;
  code?: string;
  message?: string;
  status?: number;
}

interface TinyFishFetchApiResponse {
  results?: TinyFishFetchApiResult[];
  errors?: TinyFishFetchApiError[];
}

function chunkUrls(urls: string[], size: number): string[][] {
  const chunks: string[][] = [];
  for (let i = 0; i < urls.length; i += size) {
    chunks.push(urls.slice(i, i + size));
  }
  return chunks;
}

export class TinyFishFetchProvider implements FetchProvider {
  readonly name = "tinyfish";
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly fetchFn: FetchLike;

  constructor(config: TinyFishFetchConfig) {
    if (!config.apiKey.trim()) {
      throw new ToolProviderError("TINYFISH_API_KEY is required for TinyFishFetchProvider", {
        provider: "tinyfish",
        capability: "fetch",
        code: "PROVIDER_NOT_CONFIGURED",
      });
    }
    this.apiKey = config.apiKey.trim();
    this.baseUrl = (config.baseUrl ?? DEFAULT_TINYFISH_FETCH_URL).replace(/\/+$/, "");
    this.fetchFn = config.fetchFn ?? ((input, init) => fetch(input, init));
  }

  async fetch(request: FetchRequest, signal?: AbortSignal): Promise<FetchResponse> {
    const uniqueUrls = Array.from(
      new Set(request.urls.map((u) => u.trim()).filter((u) => u.length > 0)),
    );
    if (uniqueUrls.length === 0) {
      throw new ToolProviderError("Fetch request requires at least one valid URL", {
        provider: this.name,
        capability: "fetch",
        code: "INVALID_REQUEST",
      });
    }

    const format: FetchOutputFormat = request.format ?? "markdown";
    const batches = chunkUrls(uniqueUrls, TINYFISH_MAX_URLS_PER_BATCH);

    const startedAt = Date.now();
    const allResults: FetchedPage[] = [];
    const allErrors: FetchErrorItem[] = [];

    for (const batch of batches) {
      const body: Record<string, unknown> = {
        urls: batch,
        format,
      };

      if (request.purpose?.trim()) {
        body.purpose = request.purpose.trim();
      }
      if (request.ttlSeconds !== undefined) {
        body.ttl = Math.max(0, Math.trunc(request.ttlSeconds));
      }
      if (request.includeSelectors?.length) {
        body.include_selectors = request.includeSelectors;
      }
      if (request.excludeSelectors?.length) {
        body.exclude_selectors = request.excludeSelectors;
      }

      const useConditional =
        batch.length === 1 &&
        uniqueUrls.length === 1 &&
        Boolean(request.conditional?.ifNoneMatch || request.conditional?.ifModifiedSince);

      if (request.includeEtagAndLastModified || useConditional) {
        body.include_etag_and_last_modified = true;
      }
      if (useConditional && request.conditional?.ifNoneMatch) {
        body.if_none_match = request.conditional.ifNoneMatch;
      }
      if (useConditional && request.conditional?.ifModifiedSince) {
        body.if_modified_since = request.conditional.ifModifiedSince;
      }

      let response: Response;
      try {
        response = await this.fetchFn(this.baseUrl, {
          method: "POST",
          headers: {
            "X-API-Key": this.apiKey,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify(body),
          signal,
        });
      } catch (err) {
        throw new ToolProviderError(
          err instanceof Error ? err.message : "Network error calling TinyFish Fetch",
          {
            provider: this.name,
            capability: "fetch",
            code: "NETWORK_ERROR",
            retryable: true,
            cause: err,
          },
        );
      }

      if (!response.ok) {
        throw await buildTinyFishHttpError(response, "fetch");
      }

      const payload = (await response.json()) as TinyFishFetchApiResponse;

      for (const item of payload.results ?? []) {
        const normalizedText =
          item.text === null || item.text === undefined
            ? null
            : typeof item.text === "string"
              ? item.text
              : JSON.stringify(item.text);

        allResults.push({
          url: item.url,
          finalUrl: item.final_url ?? item.url,
          title: item.title,
          text: normalizedText,
          format: item.format ?? format,
          language: item.language,
          author: item.author,
          publishedDate: item.published_date,
          notModified: item.not_modified,
          etag: item.etag,
          lastModified: item.last_modified,
        });
      }

      for (const errItem of payload.errors ?? []) {
        const code = errItem.code ?? errItem.error ?? "FETCH_FAILED";
        allErrors.push({
          url: errItem.url,
          code,
          message: errItem.message ?? errItem.error ?? "Failed to fetch URL",
          status: errItem.status,
        });
      }
    }

    const durationMs = Math.max(0, Date.now() - startedAt);

    return {
      provider: this.name,
      results: allResults,
      errors: allErrors,
      // TinyFish bills per successfully fetched URL (failed URLs are free).
      usageUnits: allResults.length,
      durationMs,
    };
  }
}
