"use client";

import { AlertTriangle, Loader2, Send, Sparkles, Wrench } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import type { ChatMessage, TopicProposalItem } from "@/lib/api";
import { ProposalCard } from "./proposal-card";

interface MasterChatPaneProps {
  displayName: string;
  messages: ChatMessage[];
  pendingProposals: TopicProposalItem[];
  llmConfigured: boolean;
  loadingHistory: boolean;
  onSendMessage: (message: string) => Promise<void>;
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
  propose_topic_action: "生成变更提案",
  confirm_topic_proposal: "执行主题变更",
  pause_or_resume_topic: "调整运行状态",
  trigger_topic_run: "触发立即巡检",
};

const STARTER_PROMPTS = [
  "帮我持续关注 NVIDIA 和美国 AI 芯片出口管制的最新进展",
  "每天盯一下 OpenAI 和 Anthropic 最新的 API 或模型发布",
  "帮我跟踪 Cloudflare Agents 和 Pi Durable 的版本更新",
];

export function MasterChatPane({
  displayName,
  messages,
  pendingProposals,
  llmConfigured,
  loadingHistory,
  onSendMessage,
  onConfirmProposal,
  onRejectProposal,
}: MasterChatPaneProps) {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [optimisticText, setOptimisticText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, pendingProposals.length, optimisticText]);

  async function submitText(text: string) {
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    setError(null);
    setDraft("");
    setOptimisticText(trimmed);
    setSending(true);
    try {
      await onSendMessage(trimmed);
    } catch (err) {
      setError(err instanceof Error ? err.message : "发送失败，请重试");
      setDraft(trimmed);
    } finally {
      setOptimisticText(null);
      setSending(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void submitText(draft);
  }

  return (
    <div className="mx-auto flex h-full w-full max-w-3xl flex-col">
      {!llmConfigured && !loadingHistory && (
        <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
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

      <div className="flex-1 space-y-4 overflow-y-auto pr-1">
        {loadingHistory ? (
          <div className="flex items-center justify-center py-12 text-xs text-slate-400">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            正在恢复主助手对话记录...
          </div>
        ) : messages.length === 0 && !optimisticText ? (
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5 sm:p-6">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Sparkles className="h-4 w-4 text-slate-700" />
              你好，{displayName}。想让我帮你持续盯什么？
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              直接用自然语言告诉我你想关注的人、公司或事件。我会先查你已有的关注主题是否重叠，并做一次快速调研，再给你精准的新建、合并或拆分建议。
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={sending}
                  onClick={() => void submitText(prompt)}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-left text-xs text-slate-700 transition hover:border-slate-400 hover:text-slate-900"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-relaxed sm:max-w-[80%] ${
                    msg.role === "user"
                      ? "bg-slate-900 text-white"
                      : "border border-slate-200 bg-slate-50 text-slate-800"
                  }`}
                >
                  {msg.role === "assistant" && msg.toolNames && msg.toolNames.length > 0 && (
                    <div className="mb-2 flex flex-wrap gap-1.5">
                      {Array.from(new Set(msg.toolNames)).map((tool) => (
                        <span
                          key={tool}
                          className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 text-[11px] text-slate-500 ring-1 ring-slate-200"
                        >
                          <Wrench className="h-2.5 w-2.5" />
                          {TOOL_LABELS[tool] ?? tool}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="whitespace-pre-wrap break-words">{msg.text}</div>
                </div>
              </div>
            ))}

            {optimisticText && (
              <>
                <div className="flex justify-end">
                  <div className="max-w-[88%] rounded-2xl bg-slate-900 px-4 py-3 text-sm leading-relaxed text-white sm:max-w-[80%]">
                    <div className="whitespace-pre-wrap break-words">{optimisticText}</div>
                  </div>
                </div>
                <div className="flex justify-start">
                  <div className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-500">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-600" />
                    主助手正在检索已有主题并调研分析...
                  </div>
                </div>
              </>
            )}
          </>
        )}

        {pendingProposals.length > 0 && (
          <div className="space-y-3 pt-2">
            {pendingProposals.map((proposal) => (
              <ProposalCard
                key={proposal.id}
                proposal={proposal}
                onConfirm={onConfirmProposal}
                onReject={onRejectProposal}
              />
            ))}
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {error && (
        <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700">
          {error}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="mt-3 flex items-end gap-2 rounded-2xl border border-slate-300 bg-white p-2 shadow-2xs focus-within:border-slate-900"
      >
        <textarea
          rows={1}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void submitText(draft);
            }
          }}
          placeholder="告诉我你想持续关注什么，或调整已有主题（Enter 发送，Shift+Enter 换行）"
          className="max-h-32 flex-1 resize-none bg-transparent px-2 py-1.5 text-sm outline-none"
        />
        <button
          type="submit"
          disabled={sending || !draft.trim()}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-slate-800 disabled:opacity-40"
        >
          {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
          发送
        </button>
      </form>
    </div>
  );
}
