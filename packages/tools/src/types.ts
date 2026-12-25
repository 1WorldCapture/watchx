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

export type TwitterSearchMode =
  | "search"
  | "user_statuses"
  | "profile"
  | "thread"
  | "conversation"
  | "trends";

export type TwitterSearchFeed = "latest" | "top" | "media";

export interface TwitterRequest {
  /**
   * Operation mode:
   * - "search": Search posts by keyword (FxTwitter /2/search with resilient fallback on 503).
   * - "user_statuses": Fetch recent posts from a specific X/Twitter user timeline (/2/profile/{handle}/statuses).
   * - "profile": Fetch an X/Twitter user's profile metadata (/2/profile/{handle}).
   * - "thread": Fetch a single post and its unrolled author thread (/2/thread/{id}).
   * - "conversation": Fetch a post, its thread, and replies (/2/conversation/{id}).
   * - "trends": Fetch current trending topics on X/Twitter (/2/trends).
   */
  mode?: TwitterSearchMode;
  /** Search keywords (for mode="search", or optional text filter for mode="user_statuses"). */
  query?: string;
  /** X/Twitter username/handle (with or without leading @, or profile URL) for user_statuses/profile. */
  handle?: string;
  /** Tweet snowflake ID or full x.com/twitter.com status URL for thread/conversation. */
  tweetId?: string;
  /** Search tab for mode="search": latest (default), top, or media. */
  feed?: TwitterSearchFeed;
  /** Maximum number of items to return (default 10, max 50). */
  count?: number;
  /** Pagination cursor (pass prior response's cursor.bottom). */
  cursor?: string;
  /** Optional language hint (ISO 639-1, e.g. "en", "zh"). */
  lang?: string;
  /** Optional Unix timestamp (seconds or ms) for incremental user_statuses polling (HTTP 204 when unchanged). */
  since?: number;
  /** Include replies in user_statuses timeline. */
  withReplies?: boolean;
  /** Optional freshness window in minutes (used when fallback search is triggered). */
  recencyMinutes?: number;
}

export interface TwitterAuthor {
  id?: string;
  screenName: string;
  name: string;
  url: string;
  description?: string;
  followers?: number;
  following?: number;
  statusesCount?: number;
  likesCount?: number;
  verified?: boolean;
  verificationType?: string;
  joined?: string;
  location?: string;
  website?: string;
}

export interface TwitterMediaItem {
  type: string;
  url: string;
  altText?: string;
}

export interface TwitterQuotedStatus {
  id: string;
  url: string;
  text: string;
  authorScreenName?: string;
  authorName?: string;
}

export interface TwitterStatusItem {
  id: string;
  url: string;
  text: string;
  createdAt?: string;
  createdTimestamp?: number;
  lang?: string;
  author?: TwitterAuthor;
  likes?: number;
  reposts?: number;
  replies?: number;
  quotes?: number;
  views?: number;
  bookmarks?: number;
  replyingTo?: {
    screenName?: string;
    postId?: string;
  };
  quotedStatus?: TwitterQuotedStatus;
  media?: TwitterMediaItem[];
  articleTitle?: string;
}

export interface TwitterTrendItem {
  name: string;
  rank?: string | null;
  context?: string | null;
  groupedTopics?: string[];
}

export interface TwitterCursor {
  top?: string | null;
  bottom?: string | null;
}

export interface TwitterResponse {
  provider: string;
  mode: TwitterSearchMode;
  query?: string;
  handle?: string;
  tweetId?: string;
  statuses: TwitterStatusItem[];
  profile?: TwitterAuthor;
  trends?: TwitterTrendItem[];
  cursor?: TwitterCursor;
  notModified?: boolean;
  fallbackUsed?: string;
  note?: string;
  usageUnits: number;
  durationMs: number;
  cached?: boolean;
}

export interface TwitterProvider {
  readonly name: string;
  query(request: TwitterRequest, signal?: AbortSignal): Promise<TwitterResponse>;
}

export type ToolCapability = "search" | "fetch" | "twitter";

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
