export type SearchDomainType = "web" | "news" | "research_paper";

export interface SearchRequest {
  query: string;
  /** Short intent statement to guide semantic ranking (supported by TinyFish, Exa, etc.). */
  purpose?: string;
  domainType?: SearchDomainType;
  /** Relative freshness window in minutes (ideal for periodic Topic Agent runs). */
  recencyMinutes?: number;
  /** Inclusive lower date bound in YYYY-MM-DD format (mutually exclusive with recencyMinutes). */
  afterDate?: string;
  /** Inclusive upper date bound in YYYY-MM-DD format (mutually exclusive with recencyMinutes). */
  beforeDate?: string;
  includeDomains?: string[];
  excludeDomains?: string[];
  language?: string;
  location?: string;
  pubYearMin?: number;
  pubYearMax?: number;
  maxResults?: number;
  page?: number;
}

export interface SearchResultItem {
  position: number;
  title: string;
  url: string;
  snippet: string;
  siteName?: string;
  publishedDate?: string;
  publisher?: string;
  metadata?: Record<string, unknown>;
}

export interface SearchResponse {
  provider: string;
  query: string;
  results: SearchResultItem[];
  totalResults?: number;
  page?: number;
  usageUnits: number;
  durationMs: number;
  cached?: boolean;
}

export interface SearchProvider {
  readonly name: string;
  search(request: SearchRequest, signal?: AbortSignal): Promise<SearchResponse>;
}

export type FetchOutputFormat = "markdown" | "html" | "json";

export interface FetchConditionalOptions {
  ifNoneMatch?: string;
  ifModifiedSince?: string;
}

export interface FetchRequest {
  /** One or more URLs to fetch; providers handle batching transparently. */
  urls: string[];
  format?: FetchOutputFormat;
  purpose?: string;
  /** Provider-side cache freshness bound in seconds (0 = live fetch). */
  ttlSeconds?: number;
  includeSelectors?: string[];
  excludeSelectors?: string[];
  includeEtagAndLastModified?: boolean;
  /** Conditional fetch headers (only applies when urls.length === 1). */
  conditional?: FetchConditionalOptions;
}

export interface FetchedPage {
  url: string;
  finalUrl: string;
  title?: string;
  /** Clean extracted content, or null when notModified is true. */
  text: string | null;
  format: FetchOutputFormat;
  language?: string;
  author?: string;
  publishedDate?: string;
  notModified?: boolean;
  etag?: string;
  lastModified?: string;
}

export interface FetchErrorItem {
  url: string;
  code: string;
  message: string;
  status?: number;
}

export interface FetchResponse {
  provider: string;
  results: FetchedPage[];
  errors: FetchErrorItem[];
  usageUnits: number;
  durationMs: number;
  cached?: boolean;
}

export interface FetchProvider {
  readonly name: string;
  fetch(request: FetchRequest, signal?: AbortSignal): Promise<FetchResponse>;
}

export type ToolCapability = "search" | "fetch";

export interface ToolUsageRecord {
  capability: ToolCapability;
  provider: string;
  units: number;
  durationMs: number;
  cached: boolean;
  success: boolean;
  errorCode?: string;
  estimatedCredits: number;
  timestamp: string;
}

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
