"use client";

import type { TopicPortfolioItem, UserProfile } from "@watchx/shared";
import {
  Activity,
  Clock,
  Layers,
  LogOut,
  MessageSquare,
  PanelRight,
  Radar,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { AuthGate } from "./auth-gate";

type ActiveView = "chat" | "topics" | "feed";

interface FeedUpdateItem {
  id: string;
  topicId: string;
  topicTitle: string;
  title: string;
  summaryMd: string;
  importance: "low" | "medium" | "high";
  createdAt: string;
}

interface UsageSummary {
  totalCredits: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalToolUnits: number;
  totalDurationMs: number;
  eventCount: number;
}

export function WorkspaceShell() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [topics, setTopics] = useState<TopicPortfolioItem[]>([]);
  const [updates, setUpdates] = useState<FeedUpdateItem[]>([]);
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [activeView, setActiveView] = useState<ActiveView>("chat");
  const [selectedTopicId, setSelectedTopicId] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [chatDraft, setChatDraft] = useState("");

  const loadWorkspaceData = useCallback(async () => {
    const [topicsRes, updatesRes, usageRes] = await Promise.all([
      fetch("/api/topics"),
      fetch("/api/updates"),
      fetch("/api/usage/summary"),
    ]);

    if (topicsRes.ok) {
      const data = (await topicsRes.json()) as { topics: TopicPortfolioItem[] };
      setTopics(data.topics);
    }
    if (updatesRes.ok) {
      const data = (await updatesRes.json()) as { updates: FeedUpdateItem[] };
      setUpdates(data.updates);
    }
    if (usageRes.ok) {
      const data = (await usageRes.json()) as { usage: UsageSummary };
      setUsage(data.usage);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function checkSession() {
      try {
        const res = await fetch("/api/auth/me");
        if (!cancelled && res.ok) {
          const data = (await res.json()) as { user: UserProfile };
          setUser(data.user);
          await loadWorkspaceData();
        }
      } finally {
        if (!cancelled) setAuthLoading(false);
      }
    }
    void checkSession();
    return () => {
      cancelled = true;
    };
  }, [loadWorkspaceData]);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
    setTopics([]);
    setUpdates([]);
    setUsage(null);
  }

  if (authLoading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-50 text-sm text-slate-500">
        正在加载 WatchX 工作台...
      </div>
    );
  }

  if (!user) {
    return (
      <AuthGate
        onAuthenticated={(u) => {
          setUser(u);
          void loadWorkspaceData();
        }}
      />
    );
  }

  const selectedTopic = topics.find((t) => t.id === selectedTopicId) ?? null;

  const sidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white">
            <Radar className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-semibold text-slate-900">WatchX</div>
            <div className="text-[11px] text-slate-500">{user.displayName}</div>
          </div>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          title="退出登录"
          className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-1 p-3">
        <button
          type="button"
          onClick={() => {
            setSelectedTopicId(null);
            setActiveView("chat");
          }}
          className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
            activeView === "chat" && !selectedTopicId
              ? "bg-slate-900 text-white"
              : "text-slate-700 hover:bg-slate-100"
          }`}
        >
          <MessageSquare className="h-4 w-4" />
          主助手对话
        </button>
        <button
          type="button"
          onClick={() => {
            setSelectedTopicId(null);
            setActiveView("feed");
          }}
          className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
            activeView === "feed" && !selectedTopicId
              ? "bg-slate-900 text-white"
              : "text-slate-700 hover:bg-slate-100"
          }`}
        >
          <Activity className="h-4 w-4" />
          最新动态
          {updates.length > 0 && (
            <span className="ml-auto rounded-full bg-slate-200 px-2 py-0.5 text-[11px] text-slate-700">
              {updates.length}
            </span>
          )}
        </button>
      </div>

      <div className="mt-2 flex items-center justify-between px-4 pb-2 text-xs font-medium tracking-wide text-slate-400 uppercase">
        <span>关注主题 ({topics.length})</span>
      </div>

      <div className="flex-1 space-y-1 overflow-y-auto px-3 pb-4">
        {topics.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-500">
            还没有追踪主题。直接在右侧和主助手聊聊你想关注的人、公司或事件。
          </div>
        ) : (
          topics.map((topic) => (
            <button
              key={topic.id}
              type="button"
              onClick={() => {
                setSelectedTopicId(topic.id);
                setActiveView("topics");
              }}
              className={`w-full rounded-lg border px-3 py-2.5 text-left transition ${
                selectedTopicId === topic.id
                  ? "border-slate-900 bg-slate-50"
                  : "border-transparent hover:bg-slate-100"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-medium text-slate-900">
                  {topic.title}
                </span>
                {topic.unreadCount > 0 && (
                  <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                    {topic.unreadCount}
                  </span>
                )}
              </div>
              <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-500">
                <Clock className="h-3 w-3" />
                <span>每 {topic.cadenceMinutes} 分钟</span>
                <span>·</span>
                <span>{topic.status}</span>
              </div>
            </button>
          ))
        )}
      </div>

      <div className="border-t border-slate-200 px-4 py-3 text-xs text-slate-500">
        <div className="flex items-center justify-between">
          <span>估算消耗（观测中）</span>
          <span className="font-mono font-medium text-slate-800">
            {(usage?.totalCredits ?? 0).toFixed(2)} cr
          </span>
        </div>
      </div>
    </div>
  );

  const inspectorContent = (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5">
        <span className="text-sm font-semibold text-slate-900">
          {selectedTopic ? "Topic 规格与状态" : "工作台运行状态"}
        </span>
        <button
          type="button"
          onClick={() => setInspectorOpen(false)}
          className="rounded-md p-1 text-slate-500 hover:bg-slate-100 lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs text-slate-600">
        {selectedTopic ? (
          <>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="font-medium text-slate-900">{selectedTopic.title}</div>
              <p className="mt-1 leading-relaxed text-slate-600">{selectedTopic.summary}</p>
            </div>
            <div className="space-y-2 rounded-xl border border-slate-200 p-3">
              <div className="flex justify-between">
                <span>Spec 版本</span>
                <span className="font-mono text-slate-900">v{selectedTopic.currentSpecVersion}</span>
              </div>
              <div className="flex justify-between">
                <span>巡检周期</span>
                <span className="font-mono text-slate-900">
                  {selectedTopic.cadenceMinutes} 分钟
                </span>
              </div>
              <div className="flex justify-between">
                <span>状态</span>
                <span className="font-medium text-slate-900">{selectedTopic.status}</span>
              </div>
            </div>
          </>
        ) : (
          <div className="space-y-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="font-medium text-slate-900">双层 Agent 运行底座</div>
              <p className="mt-1 leading-relaxed text-slate-500">
                Cloudflare Durable Objects + PiHarness 已就绪。每位用户独享隔离的工作区与定时唤醒闹钟，空闲自动休眠。
              </p>
            </div>
            <div className="space-y-2 rounded-xl border border-slate-200 p-3">
              <div className="flex justify-between">
                <span>搜索 / 抓取引擎</span>
                <span className="font-mono text-slate-900">TinyFish</span>
              </div>
              <div className="flex justify-between">
                <span>累计记录事件</span>
                <span className="font-mono text-slate-900">{usage?.eventCount ?? 0}</span>
              </div>
              <div className="flex justify-between">
                <span>Token 输入 / 输出</span>
                <span className="font-mono text-slate-900">
                  {usage?.totalInputTokens ?? 0} / {usage?.totalOutputTokens ?? 0}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-slate-50">
      {/* Desktop (>=1024px) & Tablet (>=768px) Left Navigation / Topics Column */}
      <aside className="hidden w-72 shrink-0 border-r border-slate-200 bg-white md:block">
        {sidebarContent}
      </aside>

      {/* Center Primary Pane (Mobile full-width / Tablet right / Desktop middle) */}
      <main className="flex min-w-0 flex-1 flex-col bg-white pb-16 md:pb-0">
        <header className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-slate-700" />
            <h2 className="truncate text-sm font-semibold text-slate-900">
              {selectedTopic
                ? selectedTopic.title
                : activeView === "feed"
                  ? "全部主题最新进展"
                  : activeView === "topics"
                    ? "我的关注主题"
                    : "WatchX 主助手"}
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setInspectorOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 lg:hidden"
            >
              <PanelRight className="h-3.5 w-3.5" />
              详情
            </button>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {/* Mobile Topics Directory View */}
          {activeView === "topics" && !selectedTopic ? (
            <div className="space-y-2 md:hidden">
              {topics.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-sm text-slate-500">
                  暂无关注主题，去「对话」标签页告诉主助手你想追踪的内容。
                </p>
              ) : (
                topics.map((topic) => (
                  <button
                    key={topic.id}
                    type="button"
                    onClick={() => setSelectedTopicId(topic.id)}
                    className="w-full rounded-xl border border-slate-200 bg-white p-4 text-left"
                  >
                    <div className="font-medium text-slate-900">{topic.title}</div>
                    <div className="mt-1 text-xs text-slate-500">{topic.summary}</div>
                  </button>
                ))
              )}
            </div>
          ) : activeView === "feed" || selectedTopic ? (
            <div className="mx-auto max-w-2xl space-y-4">
              {updates.filter((u) => !selectedTopic || u.topicId === selectedTopic.id).length ===
              0 ? (
                <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-8 text-center">
                  <Activity className="mx-auto mb-2 h-6 w-6 text-slate-400" />
                  <div className="text-sm font-medium text-slate-800">暂无增量进展简报</div>
                  <p className="mt-1 text-xs text-slate-500">
                    创建 Topic 后，后台 Topic Agent 会按周期自动检索、去重并在这里生成增量时间线。
                  </p>
                </div>
              ) : (
                updates
                  .filter((u) => !selectedTopic || u.topicId === selectedTopic.id)
                  .map((item) => (
                    <article
                      key={item.id}
                      className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs"
                    >
                      <div className="flex items-center justify-between text-xs text-slate-500">
                        <span className="font-medium text-slate-700">{item.topicTitle}</span>
                        <span>{new Date(item.createdAt).toLocaleString()}</span>
                      </div>
                      <h3 className="mt-1.5 text-sm font-semibold text-slate-900">{item.title}</h3>
                      <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-600">
                        {item.summaryMd}
                      </p>
                    </article>
                  ))
              )}
            </div>
          ) : (
            <div className="mx-auto flex h-full max-w-2xl flex-col justify-between">
              <div className="space-y-4">
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5">
                  <div className="text-sm font-semibold text-slate-900">
                    你好，{user.displayName}。想让我帮你持续盯什么？
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                    你可以直接说想关注的人物、事件或行业进展。我会先检查你已有的关注主题是否重叠，并做一次快速调研，再给出精准的创建、合并或拆分建议。
                  </p>
                  <div className="mt-3 text-[11px] text-slate-400">
                    M1 底座已就绪 — M2/M3 接入 TinyFish 工具与 PiHarness 主助手后即可实时对话。
                  </div>
                </div>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                }}
                className="mt-4 flex items-center gap-2 rounded-2xl border border-slate-300 bg-white p-2 shadow-2xs"
              >
                <input
                  type="text"
                  value={chatDraft}
                  onChange={(e) => setChatDraft(e.target.value)}
                  placeholder="例如：帮我关注 AI 芯片出口管制的最新动态，每天汇总一次..."
                  className="flex-1 bg-transparent px-2 py-1.5 text-sm outline-none"
                />
                <button
                  type="submit"
                  disabled={!chatDraft.trim()}
                  className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-slate-800 disabled:opacity-40"
                >
                  <Send className="h-3.5 w-3.5" />
                  发送
                </button>
              </form>
            </div>
          )}
        </div>
      </main>

      {/* Desktop (>=1024px) Right Inspector Column */}
      <aside className="hidden w-80 shrink-0 border-l border-slate-200 bg-white lg:block">
        {inspectorContent}
      </aside>

      {/* Tablet & Mobile Slide-over Inspector Drawer */}
      {inspectorOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/30 lg:hidden">
          <div className="h-full w-80 max-w-[85vw] bg-white shadow-xl">{inspectorContent}</div>
        </div>
      )}

      {/* Mobile (<768px) Bottom Tab Navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-3 border-t border-slate-200 bg-white md:hidden">
        <button
          type="button"
          onClick={() => {
            setSelectedTopicId(null);
            setActiveView("chat");
          }}
          className={`flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-medium ${
            activeView === "chat" ? "text-slate-900" : "text-slate-500"
          }`}
        >
          <MessageSquare className="h-4 w-4" />
          对话
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveView("topics");
          }}
          className={`flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-medium ${
            activeView === "topics" ? "text-slate-900" : "text-slate-500"
          }`}
        >
          <Layers className="h-4 w-4" />
          主题 ({topics.length})
        </button>
        <button
          type="button"
          onClick={() => {
            setSelectedTopicId(null);
            setActiveView("feed");
          }}
          className={`flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-medium ${
            activeView === "feed" ? "text-slate-900" : "text-slate-500"
          }`}
        >
          <Activity className="h-4 w-4" />
          动态
        </button>
      </nav>
    </div>
  );
}
