import { defineTool } from "@earendil-works/pi-durable";
import { arr, int, lit, obj, opt, str, union } from "@earendil-works/pi-schema";
import type { ToolRouter } from "@watchx/tools";

const MAX_PAGE_TEXT_CHARS = 8_000;

export interface WebToolsContext {
  getToolRouter: () => ToolRouter;
}

const WebSearchParams = obj({
  query: str({ description: "Search query keywords or natural-language question." }),
  purpose: opt(
    str({
      description: "Short explanation of why you are searching to improve ranking relevance.",
    }),
  ),
  domainType: opt(
    union([lit("web"), lit("news"), lit("research_paper")], {
      description: "Content category: web (default), news, or research_paper.",
    }),
  ),
  recencyMinutes: opt(
    int({
      minimum: 1,
      maximum: 5_256_000,
      description: "Freshness window in minutes (e.g., 60 for last hour, 1440 for last 24h).",
    }),
  ),
  includeDomains: opt(
    arr(str(), { description: "Optional list of domains to restrict search results to." }),
  ),
  excludeDomains: opt(
    arr(str(), { description: "Optional list of domains to exclude from search results." }),
  ),
  maxResults: opt(
    int({
      minimum: 1,
      maximum: 20,
      description: "Maximum number of results to return (default 8).",
    }),
  ),
});

const WebFetchParams = obj({
  urls: arr(str(), {
    minItems: 1,
    maxItems: 10,
    description: "One or more URLs (up to 10) to fetch and extract clean Markdown from.",
  }),
  purpose: opt(str({ description: "Why these pages are being fetched." })),
  ttlSeconds: opt(
    int({
      minimum: 0,
      description: "Cache freshness bound in seconds (0 forces live fetch).",
    }),
  ),
  ifNoneMatch: opt(
    str({
      description:
        "Optional ETag for single-URL conditional fetch; returns notModified=true if unchanged.",
    }),
  ),
});

/**
 * Builds replay-safe `web_search` and `web_fetch` Pi Durable tools backed by ToolRouter.
 */
export function createWebTools(ctx: WebToolsContext) {
  const webSearch = defineTool({
    name: "web_search",
    description:
      "Search the live web, news, or research papers. Returns ranked titles, URLs, snippets, and publication dates.",
    parameters: WebSearchParams,
    replay: "safe",
    async execute(args, _api, context) {
      const router = ctx.getToolRouter();
      const response = await router.search(
        {
          query: args.query,
          purpose: args.purpose,
          domainType: args.domainType,
          recencyMinutes: args.recencyMinutes,
          includeDomains: args.includeDomains,
          excludeDomains: args.excludeDomains,
          maxResults: args.maxResults ?? 8,
        },
        context.abortSignal,
      );

      const summary = {
        provider: response.provider,
        query: response.query,
        totalResults: response.totalResults ?? response.results.length,
        cached: Boolean(response.cached),
        results: response.results.map((r) => ({
          position: r.position,
          title: r.title,
          url: r.url,
          snippet: r.snippet,
          siteName: r.siteName,
          publishedDate: r.publishedDate,
          publisher: r.publisher,
        })),
      };

      return {
        output: [{ type: "text", text: JSON.stringify(summary, null, 2) }],
      };
    },
  });

  const webFetch = defineTool({
    name: "web_fetch",
    description:
      "Fetch up to 10 web pages and extract clean Markdown content. Supports conditional ETag checks on a single URL.",
    parameters: WebFetchParams,
    replay: "safe",
    async execute(args, _api, context) {
      const router = ctx.getToolRouter();
      const response = await router.fetch(
        {
          urls: args.urls,
          format: "markdown",
          purpose: args.purpose,
          ttlSeconds: args.ttlSeconds,
          includeEtagAndLastModified: Boolean(args.ifNoneMatch),
          conditional: args.ifNoneMatch ? { ifNoneMatch: args.ifNoneMatch } : undefined,
        },
        context.abortSignal,
      );

      const payload = {
        provider: response.provider,
        cached: Boolean(response.cached),
        pages: response.results.map((p) => ({
          url: p.url,
          finalUrl: p.finalUrl,
          title: p.title,
          notModified: Boolean(p.notModified),
          etag: p.etag,
          lastModified: p.lastModified,
          publishedDate: p.publishedDate,
          text:
            p.text && p.text.length > MAX_PAGE_TEXT_CHARS
              ? `${p.text.slice(0, MAX_PAGE_TEXT_CHARS)}\n\n[...truncated ${p.text.length - MAX_PAGE_TEXT_CHARS} chars]`
              : p.text,
        })),
        errors: response.errors,
      };

      return {
        output: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
      };
    },
  });

  return [webSearch, webFetch];
}
