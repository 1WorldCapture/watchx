import { ToolProviderError, type ToolErrorCode } from "../../errors.js";
import type {
  FetchLike,
  TwitterAuthor,
  TwitterCursor,
  TwitterMediaItem,
  TwitterProvider,
  TwitterQuotedStatus,
  TwitterRequest,
  TwitterResponse,
  TwitterSearchMode,
  TwitterStatusItem,
  TwitterTrendItem,
} from "../../types.js";

export const DEFAULT_FXTWITTER_BASE_URL = "https://api.fxtwitter.com";
const DEFAULT_USER_AGENT = "WatchX/1.0 (+https://watchx.app)";
const DEFAULT_COUNT = 10;
const MAX_COUNT = 50;

export interface FxTwitterConfig {
  baseUrl?: string;
  userAgent?: string;
  fetchFn?: FetchLike;
}

interface RawFxUser {
  id?: string;
  screen_name?: string;
  name?: string;
  url?: string;
  description?: string;
  followers?: number;
  following?: number;
  statuses?: number;
  likes?: number;
  joined?: string;
  location?: string;
  verification?: {
    verified?: boolean;
    type?: string | null;
  } | null;
  website?: {
    url?: string;
    display_url?: string;
  } | null;
}

interface RawFxMediaItem {
  type?: string;
  url?: string;
  altText?: string;
  alt_text?: string;
}

interface RawFxStatus {
  type?: string;
  id?: string;
  url?: string;
  text?: string;
  created_at?: string;
  created_timestamp?: number;
  lang?: string;
  author?: RawFxUser | null;
  likes?: number;
  reposts?: number;
  retweets?: number;
  replies?: number;
  quotes?: number;
  views?: number;
  bookmarks?: number;
  replying_to?: {
    screen_name?: string;
    post?: string;
  } | null;
  quote?: RawFxStatus | null;
  media?: {
    all?: RawFxMediaItem[];
    photos?: RawFxMediaItem[];
    videos?: RawFxMediaItem[];
  } | null;
  article?: {
    title?: string;
  } | null;
}

interface RawFxCursor {
  top?: string | null;
  bottom?: string | null;
}

interface RawFxSearchOrListPayload {
  code?: number;
  message?: string;
  results?: RawFxStatus[];
  cursor?: RawFxCursor | null;
}

interface RawFxProfilePayload {
  code?: number;
  message?: string;
  user?: RawFxUser | null;
}

interface RawFxThreadPayload {
  code?: number;
  message?: string;
  status?: RawFxStatus | null;
  thread?: RawFxStatus[] | null;
  replies?: RawFxStatus[] | null;
  author?: RawFxUser | null;
  cursor?: RawFxCursor | null;
}

interface RawFxTrendsPayload {
  code?: number;
  message?: string;
  timeline_type?: string;
  trends?: Array<{
    name?: string;
    rank?: string | null;
    context?: string | null;
    grouped_topics?: Array<{ name?: string }> | null;
  }>;
  cursor?: RawFxCursor | null;
}

const RESERVED_PATH_SEGMENTS = new Set([
  "i",
  "home",
  "explore",
  "search",
  "hashtag",
  "notifications",
  "messages",
  "settings",
  "compose",
  "intent",
  "share",
]);

/**
 * Extracts a clean X/Twitter handle from `@handle`, `handle`, or a profile URL.
 */
export function normalizeTwitterHandle(raw: string): string | null {
  let value = raw.trim();
  if (!value) return null;

  if (/^https?:\/\//i.test(value)) {
    try {
      const parsed = new URL(value);
      const segments = parsed.pathname.split("/").filter(Boolean);
      if (segments.length === 0) return null;
      const first = segments[0]!;
      if (RESERVED_PATH_SEGMENTS.has(first.toLowerCase())) return null;
      value = first;
    } catch {
      return null;
    }
  }

  value = value.replace(/^@+/, "").trim();
  if (!/^[A-Za-z0-9_]{1,30}$/.test(value)) {
    return null;
  }
  return value;
}

/**
 * Extracts a numeric tweet snowflake ID from a raw ID or X/Twitter/FxTwitter URL.
 */
export function extractTweetId(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;

  if (/^\d{1,25}$/.test(value)) {
    return value;
  }

  try {
    const parsed = new URL(value);
    const match = parsed.pathname.match(/\/status(?:es)?\/(\d{1,25})(?:\/|$)/i);
    return match?.[1] ?? null;
  } catch {
    const fallbackMatch = value.match(/status(?:es)?\/(\d{1,25})/i);
    return fallbackMatch?.[1] ?? null;
  }
}

/**
 * Parses an optional `from:handle` operator inside a search query.
 */
export function parseFromOperator(query: string): { handle: string; remainingQuery: string } | null {
  const match = query.match(/(?:^|\s)from:@?([A-Za-z0-9_]{1,30})(?=\s|$)/i);
  if (!match?.[1]) return null;
  const remainingQuery = query.replace(match[0], " ").replace(/\s+/g, " ").trim();
  return { handle: match[1], remainingQuery };
}

/**
 * Infers the most suitable Twitter mode when caller omits `mode`.
 */
export function inferTwitterMode(request: TwitterRequest): TwitterSearchMode {
  if (request.mode) return request.mode;
  if (request.tweetId?.trim()) return "thread";
  if (request.handle?.trim()) return "user_statuses";
  if (request.query?.trim()) return "search";
  return "trends";
}

function clampCount(count?: number): number {
  if (count === undefined || !Number.isFinite(count)) return DEFAULT_COUNT;
  return Math.max(1, Math.min(MAX_COUNT, Math.trunc(count)));
}

function mapUser(raw?: RawFxUser | null): TwitterAuthor | undefined {
  if (!raw?.screen_name) return undefined;
  return {
    id: raw.id,
    screenName: raw.screen_name,
    name: raw.name ?? raw.screen_name,
    url: raw.url ?? `https://x.com/${raw.screen_name}`,
    description: raw.description || undefined,
    followers: raw.followers,
    following: raw.following,
    statusesCount: raw.statuses,
    likesCount: raw.likes,
    verified: raw.verification?.verified,
    verificationType: raw.verification?.type ?? undefined,
    joined: raw.joined || undefined,
    location: raw.location || undefined,
    website: raw.website?.url || undefined,
  };
}

function mapMedia(raw?: RawFxStatus["media"]): TwitterMediaItem[] | undefined {
  const list = raw?.all ?? [...(raw?.photos ?? []), ...(raw?.videos ?? [])];
  if (!list.length) return undefined;
  const mapped: TwitterMediaItem[] = [];
  for (const item of list) {
    if (!item?.url) continue;
    mapped.push({
      type: item.type ?? "media",
      url: item.url,
      altText: item.altText ?? item.alt_text ?? undefined,
    });
  }
  return mapped.length > 0 ? mapped : undefined;
}

function mapQuotedStatus(raw?: RawFxStatus | null): TwitterQuotedStatus | undefined {
  if (!raw?.id) return undefined;
  return {
    id: raw.id,
    url:
      raw.url ??
      (raw.author?.screen_name
        ? `https://x.com/${raw.author.screen_name}/status/${raw.id}`
        : `https://x.com/i/status/${raw.id}`),
    text: raw.text ?? "",
    authorScreenName: raw.author?.screen_name,
    authorName: raw.author?.name,
  };
}

function mapStatus(raw?: RawFxStatus | null): TwitterStatusItem | null {
  if (!raw || !raw.id) return null;
  if (raw.type && raw.type !== "status") return null;

  const author = mapUser(raw.author);
  const url =
    raw.url ??
    (author?.screenName
      ? `https://x.com/${author.screenName}/status/${raw.id}`
      : `https://x.com/i/status/${raw.id}`);

  return {
    id: raw.id,
    url,
    text: raw.text ?? "",
    createdAt: raw.created_at,
    createdTimestamp: raw.created_timestamp,
    lang: raw.lang,
    author,
    likes: raw.likes,
    reposts: raw.reposts ?? raw.retweets,
    replies: raw.replies,
    quotes: raw.quotes,
    views: raw.views,
    bookmarks: raw.bookmarks,
    replyingTo:
      raw.replying_to && (raw.replying_to.screen_name || raw.replying_to.post)
        ? {
            screenName: raw.replying_to.screen_name,
            postId: raw.replying_to.post,
          }
        : undefined,
    quotedStatus: mapQuotedStatus(raw.quote),
    media: mapMedia(raw.media),
    articleTitle: raw.article?.title || undefined,
  };
}

function mapCursor(raw?: RawFxCursor | null): TwitterCursor | undefined {
  if (!raw) return undefined;
  if (raw.top == null && raw.bottom == null) return undefined;
  return { top: raw.top ?? null, bottom: raw.bottom ?? null };
}

function filterStatusesByQuery(statuses: TwitterStatusItem[], query: string): TwitterStatusItem[] {
  const terms = query
    .toLowerCase()
    .replace(/["']/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0 && !t.startsWith("-"));

  if (terms.length === 0) return statuses;

  return statuses.filter((s) => {
    const haystack = [
      s.text,
      s.author?.screenName ?? "",
      s.author?.name ?? "",
      s.quotedStatus?.text ?? "",
      s.articleTitle ?? "",
    ]
      .join("\n")
      .toLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
}

function mapHttpStatusToErrorCode(status: number): { code: ToolErrorCode; retryable: boolean } {
  if (status === 400 || status === 404 || status === 422) {
    return { code: "INVALID_REQUEST", retryable: false };
  }
  if (status === 401 || status === 403) {
    return { code: "UNAUTHORIZED", retryable: false };
  }
  if (status === 429) {
    return { code: "RATE_LIMITED", retryable: true };
  }
  if (status === 503) {
    return { code: "SERVICE_UNAVAILABLE", retryable: false };
  }
  return { code: "UPSTREAM_ERROR", retryable: status >= 500 };
}

/**
 * FxEmbed / FxTwitter API v2 provider (https://docs.fxembed.com/api/introduction/).
 *
 * Uses Web Standard `fetch()` (Cloudflare Workers + Node.js compatible) with zero API keys required.
 * Supports self-hosted FxEmbed instances via `FXTWITTER_BASE_URL`.
 */
export class FxTwitterProvider implements TwitterProvider {
  readonly name = "fxtwitter";
  private readonly baseUrl: string;
  private readonly userAgent: string;
  private readonly fetchFn: FetchLike;

  constructor(config: FxTwitterConfig = {}) {
    this.baseUrl = (config.baseUrl?.trim() || DEFAULT_FXTWITTER_BASE_URL).replace(/\/+$/, "");
    this.userAgent = config.userAgent?.trim() || DEFAULT_USER_AGENT;
    this.fetchFn = config.fetchFn ?? ((input, init) => fetch(input, init));
  }

  async query(request: TwitterRequest, signal?: AbortSignal): Promise<TwitterResponse> {
    const mode = inferTwitterMode(request);
    const startedAt = Date.now();

    switch (mode) {
      case "search":
        return this.executeSearch(request, startedAt, signal);
      case "user_statuses":
        return this.executeUserStatuses(request, startedAt, signal);
      case "profile":
        return this.executeProfile(request, startedAt, signal);
      case "thread":
        return this.executeThread(request, startedAt, signal);
      case "conversation":
        return this.executeConversation(request, startedAt, signal);
      case "trends":
        return this.executeTrends(request, startedAt, signal);
    }
  }

  private async requestJson<T extends { code?: number; message?: string }>(
    url: URL,
    signal?: AbortSignal,
    options: { allow204?: boolean } = {},
  ): Promise<{ status: number; data: T | null }> {
    let response: Response;
    try {
      response = await this.fetchFn(url.toString(), {
        method: "GET",
        headers: {
          Accept: "application/json",
          "User-Agent": this.userAgent,
        },
        signal,
      });
    } catch (err) {
      throw new ToolProviderError(
        err instanceof Error ? err.message : "Network error calling FxTwitter API",
        {
          provider: this.name,
          capability: "twitter",
          code: "NETWORK_ERROR",
          retryable: true,
          cause: err,
        },
      );
    }

    if (options.allow204 && response.status === 204) {
      return { status: 204, data: null };
    }

    const retryAfterRaw = response.headers.get("retry-after");
    const retryAfterSeconds = retryAfterRaw ? Number.parseInt(retryAfterRaw, 10) : undefined;

    let parsed: T | null = null;
    let fallbackText = "";
    try {
      const text = await response.text();
      fallbackText = text.slice(0, 300);
      parsed = text ? (JSON.parse(text) as T) : null;
    } catch {
      parsed = null;
    }

    const effectiveStatus =
      !response.ok
        ? response.status
        : typeof parsed?.code === "number" && parsed.code >= 400
          ? parsed.code
          : response.status;

    if (effectiveStatus >= 400) {
      const { code, retryable } = mapHttpStatusToErrorCode(effectiveStatus);
      const message =
        parsed?.message ??
        (fallbackText || `FxTwitter request failed with status ${effectiveStatus}`);
      throw new ToolProviderError(message, {
        provider: this.name,
        capability: "twitter",
        code,
        status: effectiveStatus,
        retryable,
        retryAfterSeconds: Number.isFinite(retryAfterSeconds) ? retryAfterSeconds : undefined,
      });
    }

    return { status: response.status, data: parsed };
  }

  private async executeSearch(
    request: TwitterRequest,
    startedAt: number,
    signal?: AbortSignal,
  ): Promise<TwitterResponse> {
    const query = request.query?.trim() ?? "";
    if (!query) {
      throw new ToolProviderError("Twitter search query must not be empty", {
        provider: this.name,
        capability: "twitter",
        code: "INVALID_REQUEST",
      });
    }

    const count = clampCount(request.count);
    const url = new URL(`${this.baseUrl}/2/search`);
    url.searchParams.set("q", query.slice(0, 500));
    url.searchParams.set("feed", request.feed ?? "latest");
    url.searchParams.set("count", String(count));
    if (request.cursor?.trim()) {
      url.searchParams.set("cursor", request.cursor.trim());
    }
    if (request.lang?.trim()) {
      url.searchParams.set("lang", request.lang.trim());
    }

    try {
      const { data } = await this.requestJson<RawFxSearchOrListPayload>(url, signal);
      const statuses = (data?.results ?? [])
        .map((item) => mapStatus(item))
        .filter((s): s is TwitterStatusItem => s !== null)
        .slice(0, count);

      return {
        provider: this.name,
        mode: "search",
        query,
        statuses,
        cursor: mapCursor(data?.cursor),
        usageUnits: 1,
        durationMs: Math.max(0, Date.now() - startedAt),
      };
    } catch (err) {
      // If FxTwitter /2/search returns 503 and the query targets `from:handle`,
      // transparently serve fresh posts from `/2/profile/{handle}/statuses`.
      if (err instanceof ToolProviderError && err.code === "SERVICE_UNAVAILABLE") {
        const fromParsed = parseFromOperator(query);
        if (fromParsed) {
          const timeline = await this.executeUserStatuses(
            {
              ...request,
              mode: "user_statuses",
              handle: fromParsed.handle,
              query: fromParsed.remainingQuery || undefined,
              count,
            },
            startedAt,
            signal,
          );
          return {
            ...timeline,
            mode: "search",
            query,
            fallbackUsed: "fxtwitter_user_statuses",
            note: `FxTwitter /2/search is currently unavailable (503); fulfilled via /2/profile/${fromParsed.handle}/statuses.`,
          };
        }
      }
      throw err;
    }
  }

  private async executeUserStatuses(
    request: TwitterRequest,
    startedAt: number,
    signal?: AbortSignal,
  ): Promise<TwitterResponse> {
    const handle = request.handle ? normalizeTwitterHandle(request.handle) : null;
    if (!handle) {
      throw new ToolProviderError("A valid X/Twitter handle is required for user_statuses mode", {
        provider: this.name,
        capability: "twitter",
        code: "INVALID_REQUEST",
      });
    }

    const count = clampCount(request.count);
    const url = new URL(`${this.baseUrl}/2/profile/${encodeURIComponent(handle)}/statuses`);
    url.searchParams.set("count", String(count));
    if (request.cursor?.trim()) {
      url.searchParams.set("cursor", request.cursor.trim());
    }
    if (request.since !== undefined && Number.isFinite(request.since)) {
      url.searchParams.set("since", String(Math.trunc(request.since)));
    }
    if (request.withReplies) {
      url.searchParams.set("with_replies", "1");
    }
    if (request.lang?.trim()) {
      url.searchParams.set("lang", request.lang.trim());
    }

    const { status, data } = await this.requestJson<RawFxSearchOrListPayload>(url, signal, {
      allow204: true,
    });

    if (status === 204) {
      return {
        provider: this.name,
        mode: "user_statuses",
        handle,
        query: request.query?.trim() || undefined,
        statuses: [],
        notModified: true,
        usageUnits: 1,
        durationMs: Math.max(0, Date.now() - startedAt),
      };
    }

    let statuses = (data?.results ?? [])
      .map((item) => mapStatus(item))
      .filter((s): s is TwitterStatusItem => s !== null);

    if (request.query?.trim()) {
      statuses = filterStatusesByQuery(statuses, request.query.trim());
    }

    return {
      provider: this.name,
      mode: "user_statuses",
      handle,
      query: request.query?.trim() || undefined,
      statuses: statuses.slice(0, count),
      cursor: mapCursor(data?.cursor),
      usageUnits: 1,
      durationMs: Math.max(0, Date.now() - startedAt),
    };
  }

  private async executeProfile(
    request: TwitterRequest,
    startedAt: number,
    signal?: AbortSignal,
  ): Promise<TwitterResponse> {
    const handle = request.handle ? normalizeTwitterHandle(request.handle) : null;
    if (!handle) {
      throw new ToolProviderError("A valid X/Twitter handle is required for profile mode", {
        provider: this.name,
        capability: "twitter",
        code: "INVALID_REQUEST",
      });
    }

    const url = new URL(`${this.baseUrl}/2/profile/${encodeURIComponent(handle)}`);
    const { data } = await this.requestJson<RawFxProfilePayload>(url, signal);
    const profile = mapUser(data?.user);

    return {
      provider: this.name,
      mode: "profile",
      handle,
      statuses: [],
      profile,
      usageUnits: 1,
      durationMs: Math.max(0, Date.now() - startedAt),
    };
  }

  private async executeThread(
    request: TwitterRequest,
    startedAt: number,
    signal?: AbortSignal,
  ): Promise<TwitterResponse> {
    const tweetId = request.tweetId ? extractTweetId(request.tweetId) : null;
    if (!tweetId) {
      throw new ToolProviderError("A valid tweet ID or status URL is required for thread mode", {
        provider: this.name,
        capability: "twitter",
        code: "INVALID_REQUEST",
      });
    }

    const url = new URL(`${this.baseUrl}/2/thread/${encodeURIComponent(tweetId)}`);
    const { data } = await this.requestJson<RawFxThreadPayload>(url, signal);

    const rawThread =
      data?.thread && data.thread.length > 0
        ? data.thread
        : data?.status
          ? [data.status]
          : [];
    const statuses = rawThread
      .map((item) => mapStatus(item))
      .filter((s): s is TwitterStatusItem => s !== null);

    const profile = mapUser(data?.author) ?? statuses[0]?.author;

    return {
      provider: this.name,
      mode: "thread",
      tweetId,
      statuses,
      profile,
      usageUnits: 1,
      durationMs: Math.max(0, Date.now() - startedAt),
    };
  }

  private async executeConversation(
    request: TwitterRequest,
    startedAt: number,
    signal?: AbortSignal,
  ): Promise<TwitterResponse> {
    const tweetId = request.tweetId ? extractTweetId(request.tweetId) : null;
    if (!tweetId) {
      throw new ToolProviderError(
        "A valid tweet ID or status URL is required for conversation mode",
        {
          provider: this.name,
          capability: "twitter",
          code: "INVALID_REQUEST",
        },
      );
    }

    const count = clampCount(request.count);
    const url = new URL(`${this.baseUrl}/2/conversation/${encodeURIComponent(tweetId)}`);
    if (request.cursor?.trim()) {
      url.searchParams.set("cursor", request.cursor.trim());
    }

    const { data } = await this.requestJson<RawFxThreadPayload>(url, signal);

    const threadStatuses = (
      data?.thread && data.thread.length > 0 ? data.thread : data?.status ? [data.status] : []
    )
      .map((item) => mapStatus(item))
      .filter((s): s is TwitterStatusItem => s !== null);

    const replyStatuses = (data?.replies ?? [])
      .map((item) => mapStatus(item))
      .filter((s): s is TwitterStatusItem => s !== null)
      .slice(0, count);

    const seenIds = new Set<string>();
    const combined: TwitterStatusItem[] = [];
    for (const item of [...threadStatuses, ...replyStatuses]) {
      if (seenIds.has(item.id)) continue;
      seenIds.add(item.id);
      combined.push(item);
    }

    return {
      provider: this.name,
      mode: "conversation",
      tweetId,
      statuses: combined,
      profile: mapUser(data?.author) ?? combined[0]?.author,
      cursor: mapCursor(data?.cursor),
      usageUnits: 1,
      durationMs: Math.max(0, Date.now() - startedAt),
    };
  }

  private async executeTrends(
    request: TwitterRequest,
    startedAt: number,
    signal?: AbortSignal,
  ): Promise<TwitterResponse> {
    const count = clampCount(request.count ?? 20);
    const url = new URL(`${this.baseUrl}/2/trends`);
    url.searchParams.set("type", "trending");
    url.searchParams.set("count", String(count));

    const { data } = await this.requestJson<RawFxTrendsPayload>(url, signal);
    const trends: TwitterTrendItem[] = (data?.trends ?? [])
      .filter((t): t is { name: string; rank?: string | null; context?: string | null; grouped_topics?: Array<{ name?: string }> | null } => Boolean(t?.name))
      .slice(0, count)
      .map((t) => ({
        name: t.name,
        rank: t.rank ?? null,
        context: t.context ?? null,
        groupedTopics: t.grouped_topics
          ?.map((g) => g.name)
          .filter((n): n is string => Boolean(n)),
      }));

    return {
      provider: this.name,
      mode: "trends",
      statuses: [],
      trends,
      cursor: mapCursor(data?.cursor),
      usageUnits: 1,
      durationMs: Math.max(0, Date.now() - startedAt),
    };
  }
}
