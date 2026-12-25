import { defineExtension, defineTool, section } from "@earendil-works/pi-durable";
import { arr, bool, lit, obj, opt, str, union } from "@earendil-works/pi-schema";
import { TopicSignalTypeSchema, UpdateImportanceSchema, UpdateSourceSchema } from "@watchx/shared";
import type { ToolRouter } from "@watchx/tools";
import type { TopicDetailRecord, TopicRepositoryPort } from "../ports.js";
import { createTwitterTools } from "../tools/twitter-tools.js";
import { createWebTools } from "../tools/web-tools.js";

export const TOPIC_EXTENSION_NAME = "watchx.topic";

export interface ActiveTopicRunContext {
  userId: string;
  topicId: string;
  runId: string;
}

export interface TopicExtensionDeps {
  getRunContext: () => ActiveTopicRunContext;
  repo: TopicRepositoryPort;
  getToolRouter: () => ToolRouter;
  onCheckCompleted?: (result: { hasNewUpdate: boolean; updateId?: string; summary: string }) => void;
}

const SourceParam = obj({
  title: str(),
  url: str(),
  siteName: opt(str()),
  publishedDate: opt(str()),
});

const CompleteTopicCheckParams = obj({
  hasNewUpdate: bool({
    description:
      "True ONLY if genuinely new, meaningful developments occurred since knownSummary matching updateCriteria.",
  }),
  updateTitle: opt(str({ description: "Concise headline for the new update (required if hasNewUpdate=true)." })),
  updateSummaryMd: opt(
    str({
      description:
        "Clear Markdown delta briefing explaining WHAT CHANGED since last check, with key facts and context.",
    }),
  ),
  importance: opt(union([lit("low"), lit("medium"), lit("high")])),
  sources: opt(arr(SourceParam, { description: "Cited source articles/pages supporting this update." })),
  updatedKnownSummary: str({
    description:
      "Compact rolling summary of ALL known facts about this topic after this run (replaces previous knownSummary).",
  }),
  newlySeenUrls: arr(str(), {
    description: "All new URLs inspected during this run so future runs skip them cleanly.",
  }),
  signalType: opt(
    union([lit("STALE"), lit("HIGH_NOISE"), lit("TOOL_ERROR"), lit("EMERGING_BRANCH")]),
  ),
  signalReason: opt(str({ description: "Explanation when emitting an upward signal to Master Agent." })),
});

const TOPIC_AGENT_INSTRUCTIONS = `You are a dedicated WatchX Topic Monitoring Agent.
Your sole mission is to check ONE specific Topic against the live web and X/Twitter, filter out already-seen items and noise, determine whether genuine NEW progress occurred since the last check, and persist your result via \`complete_topic_check\`.

Strict execution & cost-control protocol (aim to finish in 3–4 turns total):
1. Read the TopicSpec and TopicState provided in the run prompt carefully.
2. BUDGET CAP: You have at most **4 \`web_search\` calls**, **2 \`web_fetch\` calls**, and **4 \`twitter_search\` calls** per run. Prefer high-signal queries (issued together in 1 turn when possible) rather than many small sequential searches.
   - Use \`twitter_search\` when monitoring X/Twitter handles (\`mode: "user_statuses"\`), keyword discussions (\`mode: "search"\`), full threads (\`mode: "thread"\`), or trending topics (\`mode: "trends"\`).
3. Ignore URLs already listed in \`seenUrls\`. Ignore directions listed in \`exclusions\`.
4. Select the 2–5 strongest new web URLs and fetch them together in a single batch \`web_fetch\` call (or unroll key tweet URLs via \`twitter_search\` \`mode: "thread"\`) to verify real facts instead of guessing from search snippets. Do not keep looping for marginal articles.
5. Compare verified facts against \`knownSummary\` and \`updateCriteria\`:
   - If nothing genuinely new happened, set \`hasNewUpdate: false\`. Never fabricate or recycle old news!
   - If real delta occurred, set \`hasNewUpdate: true\` with a crisp, factual, cited Markdown briefing (matching the language of TopicSpec).
6. ALWAYS finish by calling \`complete_topic_check\` exactly once with the updated rolling \`updatedKnownSummary\` and \`newlySeenUrls\`. If a tool returns \`budgetReached: true\`, IMMEDIATELY call \`complete_topic_check\` on the very next turn using the facts already gathered.
7. Emit an optional upward signal only when warranted (e.g., \`STALE\` if many consecutive runs are empty, \`HIGH_NOISE\` if spec needs tightening, \`EMERGING_BRANCH\` if a major spin-off topic warrants splitting).`;

/**
 * Builds the Pi Durable extension for autonomous Topic Monitoring Agents.
 */
export function createTopicExtension(deps: TopicExtensionDeps) {
  const webTools = createWebTools({
    getToolRouter: deps.getToolRouter,
    budget: {
      getRunKey: () => deps.getRunContext().runId,
      maxSearches: 4,
      maxFetches: 2,
      exhaustedInstruction:
        "Per-run tool budget reached. Do NOT call web_search or web_fetch again. Immediately call complete_topic_check now with the facts and URLs already gathered.",
    },
  });

  const twitterTools = createTwitterTools({
    getToolRouter: deps.getToolRouter,
    budget: {
      getRunKey: () => deps.getRunContext().runId,
      maxCalls: 4,
      exhaustedInstruction:
        "Per-run twitter_search budget reached. Do NOT call twitter_search again. Immediately call complete_topic_check now with the facts and URLs already gathered.",
    },
  });

  const completeTopicCheckTool = defineTool({
    name: "complete_topic_check",
    description:
      "Commit the outcome of this monitoring run (optional Update briefing, refreshed rolling memory, newly seen URLs, and optional upward signal to Master Agent).",
    parameters: CompleteTopicCheckParams,
    replay: "unsafe",
    async execute(args) {
      if (args.hasNewUpdate && (!args.updateTitle?.trim() || !args.updateSummaryMd?.trim())) {
        return {
          isError: true,
          output: [{ type: "text", text: "A new update requires both updateTitle and updateSummaryMd." }],
        };
      }
      const ctx = deps.getRunContext();
      const validatedSources = (args.sources ?? [])
        .map((s) => UpdateSourceSchema.safeParse(s))
        .filter((r) => r.success)
        .map((r) => r.data);

      const importance = args.importance
        ? UpdateImportanceSchema.parse(args.importance)
        : "medium";

      const signal =
        args.signalType && args.signalReason
          ? {
              signalType: TopicSignalTypeSchema.parse(args.signalType),
              reason: args.signalReason,
            }
          : undefined;

      const saved = await deps.repo.saveTopicRunOutcome(ctx.userId, ctx.topicId, {
        runId: ctx.runId,
        hasNewUpdate: args.hasNewUpdate,
        update:
          args.hasNewUpdate && args.updateTitle && args.updateSummaryMd
            ? {
                title: args.updateTitle,
                summaryMd: args.updateSummaryMd,
                importance,
                sources: validatedSources,
              }
            : undefined,
        updatedKnownSummary: args.updatedKnownSummary,
        newlySeenUrls: args.newlySeenUrls,
        signal,
      });

      const summary = args.hasNewUpdate
        ? `Published update: ${args.updateTitle ?? "New update"}`
        : "No new developments detected.";

      deps.onCheckCompleted?.({
        hasNewUpdate: args.hasNewUpdate,
        updateId: saved.updateId,
        summary,
      });

      return {
        output: [
          {
            type: "text",
            text: JSON.stringify({ ok: true, ...saved, summary }),
          },
        ],
        control: { terminate: true },
      };
    },
  });

  return defineExtension({
    name: TOPIC_EXTENSION_NAME,
    sections: [section("watchx_topic_role", () => TOPIC_AGENT_INSTRUCTIONS)],
    tools: [...webTools, ...twitterTools, completeTopicCheckTool],
  });
}

/**
 * Generates the self-contained prompt injected into a Topic Agent session on each scheduled or manual wake.
 */
export function buildTopicCheckPrompt(detail: TopicDetailRecord, runId: string): string {
  const recommendedRecencyMinutes = Math.max(
    60,
    Math.min(10_080, Math.round(detail.spec.cadenceMinutes * 1.5)),
  );
  const recentSeen = detail.state.seenUrls.slice(-80);

  return [
    `Scheduled monitoring check (runId: ${runId})`,
    `Current UTC time: ${new Date().toISOString()}`,
    `Recommended search recencyMinutes: ${recommendedRecencyMinutes} (use wider window on first-ever check when knownSummary is empty).`,
    "",
    "## TopicSpec (Contract)",
    JSON.stringify(detail.spec, null, 2),
    "",
    "## TopicState (Incremental Memory)",
    JSON.stringify(
      {
        knownSummary: detail.state.knownSummary || "(Initial run — no prior summary yet)",
        consecutiveEmptyRuns: detail.state.consecutiveEmptyRuns,
        lastCheckedAt: detail.state.lastCheckedAt,
        seenUrlsCount: detail.state.seenUrls.length,
        recentSeenUrls: recentSeen,
      },
      null,
      2,
    ),
    "",
    "Execute your search/fetch delta check now and finish by calling complete_topic_check.",
  ].join("\n");
}
