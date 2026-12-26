"use client";

import {
  CopilotChat,
  CopilotKitProvider,
  useAgent,
  useConfigureSuggestions,
  useCopilotKit,
  useDefaultRenderTool,
} from "@copilotkit/react-core/v2";
import type { TopicProposalRecord } from "@watchx/shared";
import { AlertTriangle, Check, CheckCircle2, Loader2 } from "lucide-react";
import { useEffect, useMemo } from "react";
import {
  CHAT_DISCLAIMER, CHAT_SUGGESTIONS, MASTER_AGENT_ID, TOOL_LABELS, greeting, latestUserMessageFilter, masterThreadId,
  parseProposalToolResult, summarizeToolParameters,
} from "@watchx/client";
import { ProposalCard } from "./proposal-card";

interface MasterChatPaneProps {
  userId: string;
  displayName: string;
  pendingProposals: TopicProposalRecord[];
  llmConfigured: boolean;
  onSyncProposals: (proposals: TopicProposalRecord[], llmConfigured?: boolean) => void;
  onRunFinished: () => void;
  onConfirmProposal: (proposalId: string, runNow: boolean) => Promise<void>;
  onRejectProposal: (proposalId: string) => Promise<void>;
  /** A message to send on the user's behalf, such as a question asked from an update's page. */
  prompt: string | null;
  onPromptSent: () => void;
}

export function MasterChatPane(props: MasterChatPaneProps) {
  return (
    <CopilotKitProvider
      runtimeUrl="/api/copilotkit"
      agentId={MASTER_AGENT_ID}
      credentials="include"
      messageFilter={latestUserMessageFilter}
      enableInspector={false}
    >
      <MasterChat {...props} />
    </CopilotKitProvider>
  );
}

function MasterChat({
  userId,
  displayName,
  pendingProposals,
  llmConfigured,
  onSyncProposals,
  onRunFinished,
  onConfirmProposal,
  onRejectProposal,
  prompt,
  onPromptSent,
}: MasterChatPaneProps) {
  const threadId = masterThreadId(userId);
  const { agent, isReady } = useAgent({ agentId: MASTER_AGENT_ID });
  const { copilotkit } = useCopilotKit();

  // Send it the way CopilotChat's own input does, after any run in progress settles.
  useEffect(() => {
    if (!isReady || !prompt) return;
    onPromptSent();
    void (async () => {
      if (agent.isRunning) {
        await new Promise<void>((resolve) => {
          const subscription = agent.subscribe({ onRunFinalized: () => { subscription.unsubscribe(); resolve(); } });
        });
      }
      agent.addMessage({ id: crypto.randomUUID(), role: "user", content: prompt });
      // Same object; pnpm installs @ag-ui/client once per zod peer, so its type is declared twice.
      await copilotkit.runAgent({ agent: agent as unknown as Parameters<typeof copilotkit.runAgent>[0]["agent"] });
    })().catch((error) => console.error("[watchx] handoff failed", error));
  }, [agent, copilotkit, isReady, prompt, onPromptSent]);

  // Subscribe to AG-UI state snapshots (pendingProposals) and run completions to keep sidebar & Credits fresh
  useEffect(() => {
    if (!isReady) return;
    const subscription = agent.subscribe({
      onStateChanged: ({ state }) => {
        if (!state || typeof state !== "object") return;
        const snapshot = state as {
          pendingProposals?: TopicProposalRecord[];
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
      suggestions: CHAT_SUGGESTIONS,
      available: "before-first-message",
    },
    [],
  );

  const proposalsById = useMemo(() => {
    const map = new Map<string, TopicProposalRecord>();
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
              <div className="my-1 flex min-h-[26px] items-center gap-2 text-body-sm text-fg">
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-fg-3 motion-reduce:animate-none" />
                <span className="font-medium">正在生成提案…</span>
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
            <div className="my-2 flex items-center gap-2 rounded-card bg-subtle px-3.5 py-2.5 text-body-sm text-fg-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>已处理提案{parsed?.diffSummary ? `：${parsed.diffSummary}` : ""}</span>
            </div>
          );
        }

        const label = TOOL_LABELS[name] ?? name;
        const detail = summarizeToolParameters(name, parameters);
        const running = status !== "complete";

        return (
          // Agent step row: muted "action · argument"; the running step is darker.
          <div className="flex min-h-[26px] max-w-full items-center gap-2 text-body-sm text-fg-3">
            {running ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin motion-reduce:animate-none" />
            ) : (
              <Check className="h-3.5 w-3.5 shrink-0" />
            )}
            <span className={`shrink-0 font-medium ${running ? "text-fg" : "text-fg-2"}`}>{label}</span>
            {detail && <span className="truncate">· {detail}</span>}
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
        <div className="mb-3 flex items-start gap-2.5 rounded-control bg-warning-bg px-3 py-2.5 text-body-sm text-warning-fg">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <span className="font-semibold">平台模型密钥未配置，主助手暂时无法回复。</span>
            在管理后台（<code className="rounded-[4px] bg-white/60 px-1 font-mono text-caption">/admin</code>）或 Worker 环境变量中配置{" "}
            <code className="rounded-[4px] bg-white/60 px-1 font-mono text-caption">LLM_BASE_URL</code>、
            <code className="rounded-[4px] bg-white/60 px-1 font-mono text-caption">LLM_API_KEY</code> 和{" "}
            <code className="rounded-[4px] bg-white/60 px-1 font-mono text-caption">LLM_MODEL</code> 后即可对话。
          </div>
        </div>
      )}

      {fallbackPendingProposals.length > 0 && (
        <div className="mb-3 space-y-3">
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
          agentId={MASTER_AGENT_ID}
          threadId={threadId}
          className="h-full"
          labels={{
            welcomeMessageText: `你好，${displayName}。想让我帮你持续盯什么？`,
            chatInputPlaceholder:
              "告诉我你想持续关注的人、公司或事件，或调整已有主题（Enter 发送）",
            chatInputToolbarSendButtonLabel: "发送",
            chatInputToolbarStopButtonLabel: "停止生成",
            chatConnectingLabel: "正在恢复主助手对话记录...",
            chatDisclaimerText: CHAT_DISCLAIMER,
          }}
          welcomeScreen={({ input, suggestionView }) => (
            <div className="flex h-full flex-col justify-between gap-4 px-1 py-4">
              <div className="my-auto space-y-3 text-center">
                <h3 className="text-display font-semibold tracking-[-0.01em] text-fg">
                  {greeting()}，{displayName}
                </h3>
                <p className="mx-auto max-w-md text-body-sm text-fg-2">
                  告诉我你想持续关注的人、公司或事件。我会先查重、做一次快速调研，再给你提案，你确认后才会开始巡检。
                </p>
                <div className="pt-2">{suggestionView}</div>
              </div>
              {input}
            </div>
          )}
        />
      </div>
    </div>
  );
}
