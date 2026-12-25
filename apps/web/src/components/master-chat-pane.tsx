"use client";

import {
  CopilotChat,
  useAgent,
  useConfigureSuggestions,
  useDefaultRenderTool,
} from "@copilotkit/react-core/v2";
import { AlertTriangle, CheckCircle2, FileCheck2, Loader2, Sparkles } from "lucide-react";
import { useEffect, useMemo } from "react";
import type { TopicProposalItem } from "@/lib/api";
import { ProposalCard } from "./proposal-card";

interface MasterChatPaneProps {
  userId: string;
  displayName: string;
  pendingProposals: TopicProposalItem[];
  llmConfigured: boolean;
  onSyncProposals: (proposals: TopicProposalItem[], llmConfigured?: boolean) => void;
  onRunFinished: () => void;
  onConfirmProposal: (proposalId: string, runNow: boolean) => Promise<void>;
  onRejectProposal: (proposalId: string) => Promise<void>;
}

const TOOL_LABELS: Record<string, string> = {
  list_topics: "查看主题列表",
  find_similar_topics: "查重比对",
  get_topic_detail: "读取主题详情",
  get_recent_updates: "查看近期简报",
  web_search: "网络调研",
  web_fetch: "读取网页正文",
  twitter_search: "X/Twitter 检索",
  propose_topic_action: "生成变更提案",
  confirm_topic_proposal: "执行主题变更",
  pause_or_resume_topic: "调整运行状态",
  trigger_topic_run: "触发立即巡检",
};

function summarizeToolParameters(name: string, params: unknown): string | null {
  if (!params || typeof params !== "object") return null;
  const obj = params as Record<string, unknown>;
  if (name === "web_search" && typeof obj.query === "string" && obj.query.trim()) {
    return obj.query.trim();
  }
  if (name === "twitter_search") {
    if (typeof obj.handle === "string" && obj.handle.trim()) {
      const clean = obj.handle.trim().replace(/^@+/, "");
      return `@${clean}`;
    }
    if (typeof obj.query === "string" && obj.query.trim()) {
      return obj.query.trim();
    }
    if (typeof obj.tweetId === "string" && obj.tweetId.trim()) {
      return obj.tweetId.trim();
    }
    if (obj.mode === "trends") {
      return "热搜趋势";
    }
  }
  if (name === "find_similar_topics" && typeof obj.query === "string" && obj.query.trim()) {
    return obj.query.trim();
  }
  if (name === "web_fetch" && Array.isArray(obj.urls) && obj.urls.length > 0) {
    return `${obj.urls.length} 个网页`;
  }
  return null;
}

function parseProposalToolResult(raw: string | undefined): {
  proposalId?: string;
  diffSummary?: string;
  actionType?: string;
} | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      proposalId: typeof parsed.proposalId === "string" ? parsed.proposalId : undefined,
      diffSummary: typeof parsed.diffSummary === "string" ? parsed.diffSummary : undefined,
      actionType: typeof parsed.actionType === "string" ? parsed.actionType : undefined,
    };
  } catch {
    return null;
  }
}

export function MasterChatPane({
  userId,
  displayName,
  pendingProposals,
  llmConfigured,
  onSyncProposals,
  onRunFinished,
  onConfirmProposal,
  onRejectProposal,
}: MasterChatPaneProps) {
  const threadId = `user:${userId}`;
  const { agent, isReady } = useAgent({ agentId: "watchx_master" });

  // Subscribe to AG-UI state snapshots (pendingProposals) and run completions to keep sidebar & Credits fresh
  useEffect(() => {
    if (!isReady) return;
    const subscription = agent.subscribe({
      onStateChanged: ({ state }) => {
        if (!state || typeof state !== "object") return;
        const snapshot = state as {
          pendingProposals?: TopicProposalItem[];
          llmConfigured?: boolean;
        };
        if (Array.isArray(snapshot.pendingProposals)) {
          onSyncProposals(snapshot.pendingProposals, snapshot.llmConfigured);
        }
      },
      onRunFinalized: () => {
        onRunFinished();
      },
    });
    return () => {
      subscription.unsubscribe();
    };
  }, [agent, isReady, onSyncProposals, onRunFinished]);

  // Starter suggestions shown natively before first message
  useConfigureSuggestions(
    {
      suggestions: [
        {
          title: "追踪 NVIDIA 与 AI 芯片管制",
          message: "帮我持续关注 NVIDIA 和美国 AI 芯片出口管制的最新进展",
        },
        {
          title: "每天盯 OpenAI / Anthropic 发布",
          message: "每天盯一下 OpenAI 和 Anthropic 最新的 API 或模型发布",
        },
        {
          title: "跟踪 Cloudflare Agents 更新",
          message: "帮我跟踪 Cloudflare Agents 和 Pi Durable 的版本更新",
        },
      ],
      available: "before-first-message",
    },
    [],
  );

  const proposalsById = useMemo(() => {
    const map = new Map<string, TopicProposalItem>();
    for (const p of pendingProposals) {
      map.set(p.id, p);
    }
    return map;
  }, [pendingProposals]);

  // Unified live tool renderer: inline interactive ProposalCard for propose_topic_action,
  // and crisp real-time status chips for all other Master Agent tools.
  useDefaultRenderTool(
    {
      render: ({ name, parameters, status, result }) => {
        if (name === "propose_topic_action") {
          if (status !== "complete") {
            return (
              <div className="my-2 flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
                <Loader2 className="h-4 w-4 animate-spin text-slate-700" />
                <span>正在为你生成结构化主题变更提案...</span>
              </div>
            );
          }

          const parsed = parseProposalToolResult(result);
          const liveProposal = parsed?.proposalId
            ? proposalsById.get(parsed.proposalId)
            : undefined;

          if (liveProposal) {
            return (
              <div className="my-2">
                <ProposalCard
                  proposal={liveProposal}
                  onConfirm={onConfirmProposal}
                  onReject={onRejectProposal}
                />
              </div>
            );
          }

          return (
            <div className="my-1.5 inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-xs text-emerald-800">
              <FileCheck2 className="h-3.5 w-3.5 shrink-0" />
              <span>
                已处理变更提案{parsed?.diffSummary ? `：${parsed.diffSummary}` : ""}
              </span>
            </div>
          );
        }

        const label = TOOL_LABELS[name] ?? name;
        const detail = summarizeToolParameters(name, parameters);
        const running = status !== "complete";

        return (
          <div className="my-1 inline-flex max-w-full items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-600">
            {running ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-blue-600" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
            )}
            <span className="font-medium text-slate-800">{label}</span>
            {detail && <span className="truncate text-slate-500">· {detail}</span>}
          </div>
        );
      },
    },
    [proposalsById, onConfirmProposal, onRejectProposal],
  );

  // Check if any pending proposals are not currently rendered via a tool call message
  const visibleToolProposalIds = useMemo(() => {
    const ids = new Set<string>();
    for (const msg of agent.messages ?? []) {
      if (msg.role === "tool" && typeof msg.content === "string") {
        const parsed = parseProposalToolResult(msg.content);
        if (parsed?.proposalId) ids.add(parsed.proposalId);
      }
    }
    return ids;
  }, [agent.messages]);

  const fallbackPendingProposals = pendingProposals.filter((p) => !visibleToolProposalIds.has(p.id));

  return (
    <div className="watchx-copilot-chat mx-auto flex h-full w-full max-w-3xl flex-col">
      {!llmConfigured && (
        <div className="mb-3 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div>
            <span className="font-semibold">模型接口尚未配置：</span>
            请在 Worker 环境变量中配置{" "}
            <code className="rounded bg-amber-100 px-1 py-0.5 font-mono">LLM_BASE_URL</code>、
            <code className="rounded bg-amber-100 px-1 py-0.5 font-mono">LLM_API_KEY</code> 与{" "}
            <code className="rounded bg-amber-100 px-1 py-0.5 font-mono">LLM_MODEL</code>{" "}
            后即可开启真实对话。
          </div>
        </div>
      )}

      {fallbackPendingProposals.length > 0 && (
        <div className="mb-3 space-y-2">
          {fallbackPendingProposals.map((proposal) => (
            <ProposalCard
              key={proposal.id}
              proposal={proposal}
              onConfirm={onConfirmProposal}
              onReject={onRejectProposal}
            />
          ))}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-hidden">
        <CopilotChat
          agentId="watchx_master"
          threadId={threadId}
          className="h-full"
          labels={{
            welcomeMessageText: `你好，${displayName}。想让我帮你持续盯什么？`,
            chatInputPlaceholder:
              "告诉我你想持续关注的人、公司或事件，或调整已有主题（Enter 发送）",
            chatInputToolbarSendButtonLabel: "发送",
            chatInputToolbarStopButtonLabel: "停止生成",
            chatConnectingLabel: "正在恢复主助手对话记录...",
            chatDisclaimerText:
              "WatchX 主助手会自动查重并做轻量调研，所有主题变更均需你确认后执行。",
          }}
          welcomeScreen={({ input, suggestionView }) => (
            <div className="flex h-full flex-col justify-between gap-4 px-1 py-4">
              <div className="my-auto space-y-4">
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5 sm:p-6">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <Sparkles className="h-4 w-4 text-slate-700" />
                    <span>你好，{displayName}。想让我帮你持续盯什么？</span>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-slate-600">
                    直接用自然语言告诉我你想关注的人、公司或事件。我会先查你已有的关注主题是否重叠，并实时调用网络检索做一次快速调研，再给你精准的新建、合并或拆分提案。
                  </p>
                </div>
                {suggestionView}
              </div>
              {input}
            </div>
          )}
        />
      </div>
    </div>
  );
}
