import { defineTool } from "@earendil-works/pi-durable";
import { bool, int, lit, obj, opt, str, union } from "@earendil-works/pi-schema";
import type { ToolRouter } from "@watchx/tools";

const MAX_STATUS_TEXT_CHARS = 1_500;

export interface TwitterToolBudgetConfig {
  /** Identifies the current run; counters automatically reset when the key changes. */
  getRunKey: () => string;
  maxCalls?: number;
  exhaustedInstruction?: string;
}

export interface TwitterToolsContext {
  getToolRouter: () => ToolRouter;
  budget?: TwitterToolBudgetConfig;
}

const TwitterSearchParams = obj({
  mode: opt(
    union(
      [
        lit("search"),
        lit("user_statuses"),
        lit("profile"),
        lit("thread"),
        lit("conversation"),
        lit("trends"),
      ],
      {
        description:
          "Operation mode: 'search' (keyword search on X/Twitter), 'user_statuses' (recent posts from a handle), 'profile' (user bio & stats), 'thread' (unroll a post/thread), 'conversation' (thread + replies), or 'trends' (trending topics). Auto-inferred from tweetId/handle/query if omitted.",
      },
    ),
  ),
  query: opt(
    str({
      description:
        "Search keywords (supports operators like 'from:OpenAI') for mode='search', or optional text filter for mode='user_statuses'.",
    }),
  ),
  handle: opt(
    str({
      description:
        "X/Twitter username/handle (with or without '@', or profile URL) for mode='user_statuses' or mode='profile'.",
    }),
  ),
  tweetId: opt(
    str({
      description:
        "Tweet snowflake ID or full x.com/twitter.com status URL for mode='thread' or mode='conversation'.",
    }),
  ),
  feed: opt(
    union([lit("latest"), lit("top"), lit("media")], {
      description: "Search ranking tab for mode='search': latest (default), top, or media.",
    }),
  ),
  count: opt(
    int({
      minimum: 1,
      maximum: 50,
      description: "Maximum number of tweets/trends/replies to return (default 10).",
    }),
  ),
  cursor: opt(
    str({
      description: "Pagination cursor from a previous twitter_search response (cursor.bottom).",
    }),
  ),
  lang: opt(
    str({
      description: "Optional ISO 639-1 language hint (e.g., 'en', 'zh').",
    }),
  ),
  since: opt(
    int({
      minimum: 0,
      description:
        "Optional Unix timestamp (seconds or milliseconds) for incremental mode='user_statuses' polling.",
    }),
  ),
  withReplies: opt(
    bool({
      description: "Include replies when fetching mode='user_statuses' (default false).",
    }),
  ),
  recencyMinutes: opt(
    int({
      minimum: 1,
      maximum: 5_256_000,
      description: "Optional freshness window in minutes for mode='search'.",
    }),
  ),
});

function truncateText(text: string): string {
  if (text.length <= MAX_STATUS_TEXT_CHARS) return text;
  return `${text.slice(0, MAX_STATUS_TEXT_CHARS)}\n[...truncated ${text.length - MAX_STATUS_TEXT_CHARS} chars]`;
}

/**
 * Builds replay-safe `twitter_search` Pi Durable tool backed by ToolRouter (FxEmbed / FxTwitter API v2).
 */
export function createTwitterTools(ctx: TwitterToolsContext) {
  let trackedRunKey: string | null = null;
  let callCount = 0;

  function consumeBudget(): { allowed: boolean; used: number; limit?: number } {
    if (!ctx.budget) return { allowed: true, used: 0 };
    const runKey = ctx.budget.getRunKey();
    if (trackedRunKey !== runKey) {
      trackedRunKey = runKey;
      callCount = 0;
    }

    const limit = ctx.budget.maxCalls;
    if (limit !== undefined && callCount >= limit) {
      return { allowed: false, used: callCount, limit };
    }
    callCount += 1;
    return { allowed: true, used: callCount, limit };
  }

  const twitterSearch = defineTool({
    name: "twitter_search",
    description:
      "Search and inspect public X/Twitter data via FxEmbed (FxTwitter API v2): keyword search (with resilient fallback + tweet hydration), user timeline posts (user_statuses), user profiles, unrolled threads, conversations with replies, and trending topics.",
    parameters: TwitterSearchParams,
    replay: "safe",
    async execute(args, _api, context) {
      const budgetCheck = consumeBudget();
      if (!budgetCheck.allowed) {
        return {
          output: [
            {
              type: "text",
              text: JSON.stringify({
                budgetReached: true,
                capability: "twitter",
                used: budgetCheck.used,
                limit: budgetCheck.limit,
                instruction:
                  ctx.budget?.exhaustedInstruction ??
                  "Twitter tool budget reached for this run. Do NOT call twitter_search again; synthesize your findings and finish now.",
              }),
            },
          ],
        };
      }

      const router = ctx.getToolRouter();
      const response = await router.twitter(
        {
          mode: args.mode,
          query: args.query,
          handle: args.handle,
          tweetId: args.tweetId,
          feed: args.feed,
          count: args.count ?? 10,
          cursor: args.cursor,
          lang: args.lang,
          since: args.since,
          withReplies: args.withReplies,
          recencyMinutes: args.recencyMinutes,
        },
        context.abortSignal,
      );

      const summary = {
        provider: response.provider,
        mode: response.mode,
        query: response.query,
        handle: response.handle,
        tweetId: response.tweetId,
        cached: Boolean(response.cached),
        notModified: response.notModified,
        fallbackUsed: response.fallbackUsed,
        note: response.note,
        budgetRemaining:
          budgetCheck.limit !== undefined
            ? Math.max(0, budgetCheck.limit - budgetCheck.used)
            : undefined,
        profile: response.profile,
        trends: response.trends,
        cursor: response.cursor,
        statuses: response.statuses.map((s) => ({
          id: s.id,
          url: s.url,
          text: truncateText(s.text),
          createdAt: s.createdAt,
          createdTimestamp: s.createdTimestamp,
          lang: s.lang,
          author: s.author
            ? {
                screenName: s.author.screenName,
                name: s.author.name,
                url: s.author.url,
                followers: s.author.followers,
                verified: s.author.verified,
              }
            : undefined,
          metrics: {
            likes: s.likes,
            reposts: s.reposts,
            replies: s.replies,
            quotes: s.quotes,
            views: s.views,
            bookmarks: s.bookmarks,
          },
          replyingTo: s.replyingTo,
          quotedStatus: s.quotedStatus
            ? {
                ...s.quotedStatus,
                text: truncateText(s.quotedStatus.text),
              }
            : undefined,
          media: s.media,
          articleTitle: s.articleTitle,
        })),
      };

      return {
        output: [{ type: "text", text: JSON.stringify(summary, null, 2) }],
      };
    },
  });

  return [twitterSearch] as const;
}
