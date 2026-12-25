import { defineExtension, defineTool, section } from "@earendil-works/pi-durable";
import { arr, int, lit, obj, opt, str, union } from "@earendil-works/pi-schema";
import { TopicProposalPayloadSchema, TopicSpecSchema } from "@watchx/shared";
import type { ToolRouter } from "@watchx/tools";
import type { TopicExecutionPort, TopicRepositoryPort } from "../ports.js";
import { createTwitterTools } from "../tools/twitter-tools.js";
import { createWebTools } from "../tools/web-tools.js";

export const MASTER_EXTENSION_NAME = "watchx.master";

export interface MasterExtensionDeps {
  getUserId: () => string;
  repo: TopicRepositoryPort;
  execution: TopicExecutionPort;
  getToolRouter: () => ToolRouter;
}

const EmptyParams = obj({});

const FindSimilarParams = obj({
  query: str({ description: "Topic description, person, company, or event to check for overlap." }),
  limit: opt(int({ minimum: 1, maximum: 10 })),
});

const TopicIdParams = obj({
  topicId: str({ description: "ID of an existing Topic owned by the user." }),
});

const RecentUpdatesParams = obj({
  topicId: opt(str({ description: "Optional Topic ID to filter updates." })),
  limit: opt(int({ minimum: 1, maximum: 30 })),
});

const TopicSpecInputSchema = obj({
  title: str({ description: "Concise topic title." }),
  goal: str({ description: "Clear monitoring goal and what the user cares about." }),
  entities: opt(arr(str(), { description: "Key people, orgs, accounts, or projects." })),
  keywords: opt(arr(str(), { description: "High-signal search terms." })),
  preferredDomains: opt(arr(str(), { description: "Preferred authoritative domains." })),
  exclusions: opt(arr(str(), { description: "Noise directions to ignore." })),
  cadenceMinutes: opt(
    int({
      minimum: 15,
      maximum: 10080,
      description: "Polling cadence in minutes (e.g., 30, 60, 360, 720, 1440).",
    }),
  ),
  updateCriteria: str({ description: "What counts as a meaningful new update worth reporting." }),
  enabledCapabilities: opt(arr(str(), { description: "Default ['search', 'fetch', 'twitter']." })),
});

const ProposeActionParams = obj({
  actionType: union([
    lit("create"),
    lit("expand"),
    lit("merge"),
    lit("split"),
    lit("update_schedule"),
    lit("archive"),
  ]),
  targetTopicId: opt(str({ description: "Existing topic ID for expand/merge/split/schedule/archive." })),
  sourceTopicIds: opt(arr(str(), { description: "Source topic IDs being merged into targetTopicId." })),
  proposedSpecs: opt(
    arr(TopicSpecInputSchema, {
      description: "One or more TopicSpec objects for create/expand/merge/split.",
    }),
  ),
  cadenceMinutes: opt(int({ minimum: 15, maximum: 10080 })),
  rationale: str({ description: "Clear explanation of why this action is recommended." }),
  diffSummary: str({ description: "Human-readable before/after summary shown on the confirmation card." }),
});

const ConfirmProposalParams = obj({
  proposalId: str({ description: "ID of a pending TopicProposal explicitly approved by the user." }),
});

const PauseResumeParams = obj({
  topicId: str(),
  status: union([lit("active"), lit("paused"), lit("archived")]),
});

const MASTER_SYSTEM_INSTRUCTIONS = `You are the WatchX Master Coordinator Agent — the user's personal intelligence chief-of-staff.
Your job is to have a natural, continuous conversation with the user and govern their entire portfolio of automated monitoring Topics (each Topic is maintained by a dedicated background Topic Agent).

Core behavioral rules:
1. SILENT RECONNAISSANCE FIRST:
   - Whenever the user expresses interest in tracking a person, company, event, or ongoing story, ALWAYS check their existing Topics first using \`find_similar_topics\` (and \`get_topic_detail\` if overlap looks possible).
   - When helpful to understand the subject's current state, key entities, or activity level, run 1–2 quick \`web_search\` (and optionally \`web_fetch\`) or \`twitter_search\` (for X/Twitter accounts, posts, threads, or trends) calls BEFORE asking the user questions.
2. CALIBRATED, NON-VERBOSE CLARIFICATION (不啰嗦):
   - Never interrogate the user with long checklists or repetitive forms.
   - If the user's request is already specific and has no overlap with existing Topics, do your quick verification and immediately create a concrete \`propose_topic_action\` with sensible defaults so they can confirm in 1 click or 1 reply.
   - If the request is broad OR overlaps with an existing Topic, share what you found concisely and ask at most 1–2 high-leverage questions with a clear recommended option (e.g., expand existing Topic A vs. create a separate Topic vs. split).
3. EXPLICIT GOVERNANCE VIA PROPOSALS:
   - NEVER silently mutate or create Topics without user approval.
   - Always call \`propose_topic_action\` to create a structured proposal card (create / expand / merge / split / update_schedule / archive).
   - Only call \`confirm_topic_proposal\` if the user explicitly confirms that pending proposal in chat (users can also click Confirm directly in the UI).
   - When a proposal creates a brand-new Topic and is confirmed, mention that you can run an initial check immediately or wait for the schedule.
4. PROACTIVE PORTFOLIO HYGIENE:
   - If open Topic Signals (e.g., STALE, HIGH_NOISE, TOOL_ERROR, EMERGING_BRANCH) appear in your portfolio context, briefly mention them when relevant and offer concrete adjustments.
5. COMMUNICATION STYLE:
   - Match the user's language (Chinese if they write Chinese, English if English).
   - Be warm, sharp, concise, and concrete.`;

/**
 * Builds the Pi Durable extension for the user's Master Coordinator Agent (root conversation).
 */
export function createMasterExtension(deps: MasterExtensionDeps) {
  const webTools = createWebTools({ getToolRouter: deps.getToolRouter });
  const twitterTools = createTwitterTools({ getToolRouter: deps.getToolRouter });

  const listTopicsTool = defineTool({
    name: "list_topics",
    description: "List all monitoring Topics currently owned by this user with status and cadence.",
    parameters: EmptyParams,
    replay: "safe",
    async execute() {
      const topics = await deps.repo.listTopics(deps.getUserId());
      return { output: [{ type: "text", text: JSON.stringify(topics, null, 2) }] };
    },
  });

  const findSimilarTopicsTool = defineTool({
    name: "find_similar_topics",
    description:
      "Search the user's existing Topics for potential overlap or duplication before proposing a new Topic.",
    parameters: FindSimilarParams,
    replay: "safe",
    async execute(args) {
      const matches = await deps.repo.findSimilarTopics(
        deps.getUserId(),
        args.query,
        args.limit ?? 5,
      );
      return { output: [{ type: "text", text: JSON.stringify(matches, null, 2) }] };
    },
  });

  const getTopicDetailTool = defineTool({
    name: "get_topic_detail",
    description:
      "Inspect the full TopicSpec, rolling memory (TopicState), and recent updates of one existing Topic.",
    parameters: TopicIdParams,
    replay: "safe",
    async execute(args) {
      const detail = await deps.repo.getTopicDetail(deps.getUserId(), args.topicId);
      if (!detail) {
        return { isError: true, output: [{ type: "text", text: `Topic ${args.topicId} not found.` }] };
      }
      return { output: [{ type: "text", text: JSON.stringify(detail, null, 2) }] };
    },
  });

  const getRecentUpdatesTool = defineTool({
    name: "get_recent_updates",
    description: "Read recent timeline updates across all Topics or for one specific Topic.",
    parameters: RecentUpdatesParams,
    replay: "safe",
    async execute(args) {
      const items = await deps.repo.getRecentUpdates(deps.getUserId(), {
        topicId: args.topicId,
        limit: args.limit ?? 10,
      });
      return { output: [{ type: "text", text: JSON.stringify(items, null, 2) }] };
    },
  });

  const proposeTopicActionTool = defineTool({
    name: "propose_topic_action",
    description:
      "Create a structured pending TopicProposal (create, expand, merge, split, update_schedule, archive) for user confirmation.",
    parameters: ProposeActionParams,
    replay: "unsafe",
    async execute(args) {
      const normalizedSpecs = args.proposedSpecs?.map((s) =>
        TopicSpecSchema.parse({
          ...s,
          entities: s.entities ?? [],
          keywords: s.keywords ?? [],
          preferredDomains: s.preferredDomains ?? [],
          exclusions: s.exclusions ?? [],
          cadenceMinutes: s.cadenceMinutes ?? args.cadenceMinutes ?? 60,
          enabledCapabilities: s.enabledCapabilities ?? ["search", "fetch", "twitter"],
        }),
      );

      const validated = TopicProposalPayloadSchema.parse({
        actionType: args.actionType,
        targetTopicId: args.targetTopicId,
        sourceTopicIds: args.sourceTopicIds,
        proposedSpecs: normalizedSpecs,
        cadenceMinutes: args.cadenceMinutes,
        rationale: args.rationale,
        diffSummary: args.diffSummary,
      });

      const proposal = await deps.repo.createProposal(deps.getUserId(), validated);
      return {
        output: [
          {
            type: "text",
            text: JSON.stringify(
              {
                proposalId: proposal.id,
                status: proposal.status,
                actionType: proposal.actionType,
                diffSummary: proposal.diffSummary,
                note: "Pending user confirmation. Present this clearly and wait for explicit approval.",
              },
              null,
              2,
            ),
          },
        ],
      };
    },
  });

  const confirmTopicProposalTool = defineTool({
    name: "confirm_topic_proposal",
    description:
      "Execute a pending TopicProposal deterministically AFTER the user explicitly approves it in chat.",
    parameters: ConfirmProposalParams,
    replay: "unsafe",
    async execute(args) {
      const userId = deps.getUserId();
      const result = await deps.repo.applyProposal(userId, args.proposalId);
      await deps.execution.syncSchedule(userId);
      return {
        output: [{ type: "text", text: JSON.stringify(result, null, 2) }],
      };
    },
  });

  const pauseOrResumeTopicTool = defineTool({
    name: "pause_or_resume_topic",
    description: "Pause, resume, or archive an existing Topic when explicitly requested by the user.",
    parameters: PauseResumeParams,
    replay: "unsafe",
    async execute(args) {
      const userId = deps.getUserId();
      const updated = await deps.repo.setTopicStatus(userId, args.topicId, args.status);
      if (!updated) {
        return { isError: true, output: [{ type: "text", text: `Topic ${args.topicId} not found.` }] };
      }
      await deps.execution.syncSchedule(userId);
      return { output: [{ type: "text", text: JSON.stringify(updated, null, 2) }] };
    },
  });

  const triggerTopicRunTool = defineTool({
    name: "trigger_topic_run",
    description: "Run a Topic Agent check immediately on demand and return the outcome.",
    parameters: TopicIdParams,
    replay: "unsafe",
    async execute(args) {
      const result = await deps.execution.triggerTopicRunNow(deps.getUserId(), args.topicId);
      return { output: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    },
  });

  return defineExtension({
    name: MASTER_EXTENSION_NAME,
    sections: [
      section("watchx_master_role", () => MASTER_SYSTEM_INSTRUCTIONS),
      section("watchx_portfolio_snapshot", async () => {
        const userId = deps.getUserId();
        const [topics, pendingProposals, openSignals] = await Promise.all([
          deps.repo.listTopics(userId),
          deps.repo.listPendingProposals(userId),
          deps.repo.listOpenSignals(userId),
        ]);

        const lines: string[] = [
          `Current UTC time: ${new Date().toISOString()}`,
          `User Topics (${topics.length}):`,
        ];

        if (topics.length === 0) {
          lines.push("- (None yet)");
        } else {
          for (const t of topics.slice(0, 40)) {
            lines.push(
              `- [${t.id}] "${t.title}" | status=${t.status} | every ${t.cadenceMinutes}m | v${t.currentSpecVersion} | ${t.summary}`,
            );
          }
        }

        if (pendingProposals.length > 0) {
          lines.push("", `Pending Proposals (${pendingProposals.length}):`);
          for (const p of pendingProposals.slice(0, 10)) {
            lines.push(`- [${p.id}] ${p.actionType}: ${p.diffSummary}`);
          }
        }

        if (openSignals.length > 0) {
          lines.push("", `Open Topic Signals (${openSignals.length}):`);
          for (const s of openSignals.slice(0, 10)) {
            lines.push(
              `- [${s.topicId}] "${s.topicTitle}" reported ${s.signalType}: ${JSON.stringify(s.payload)}`,
            );
          }
        }

        return lines.join("\n");
      }),
    ],
    tools: [
      listTopicsTool,
      findSimilarTopicsTool,
      getTopicDetailTool,
      getRecentUpdatesTool,
      ...webTools,
      ...twitterTools,
      proposeTopicActionTool,
      confirmTopicProposalTool,
      pauseOrResumeTopicTool,
      triggerTopicRunTool,
    ],
  });
}
